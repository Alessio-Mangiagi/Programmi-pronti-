# "><(((º> sabusabu <º)))><"
"""Applicazione FastAPI (monolite modulare)."""
from __future__ import annotations

import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import __version__, errors
from .config import Settings, get_settings
from .db import Database
from .deps import Services
from .mail import build_mailer
from .modules import (
    access,
    audit,
    auth,
    bim,
    bundles,
    containers,
    dashboard,
    discussions,
    file_requests,
    documents,
    markups,
    me,
    naming_profiles,
    notifications,
    office,
    organizations,
    passkeys,
    portale,
    project_models,
    projects,
    reports,
    rfis,
    sessions,
    shares,
    sso,
    stamps,
    states,
    suite,
    team_tasks,
    transmittals,
    workflow_library,
    workflows,
)
from .security.kms import build_kms
from .security.ratelimit import RateLimiter
from .security.tokens import TokenService
from .storage import Storage

SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cache-Control": "no-store",
}
DOCS_CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https://fastapi.tiangolo.com")


def build_services(settings: Settings) -> Services:
    kms = build_kms(settings)
    return Services(
        settings=settings,
        db=Database(settings),
        kms=kms,
        tokens=TokenService(settings, kms.jwt_private_key_pem()),
        limiter=RateLimiter(settings.rate_limit_storage),
        mailer=build_mailer(settings),
        storage=Storage(settings),
    )


_SUITE_UPLOAD = re.compile(r"^/suite/commesse/[^/]+/documenti$")
_MODEL_IMPORT = re.compile(r"^/organizations/[^/]+/project-models/import$")   # file .cdemodello (ADR-52)
_FILE_REQUEST = re.compile(r"^/public/request/[^/]+/files$")                 # file da chi non ha un account (ADR-61)


def create_app(settings: Settings | None = None, services: Services | None = None) -> FastAPI:
    settings = settings or get_settings()
    svc = services or build_services(settings)
    logging.basicConfig(level=logging.INFO)
    if settings.insecure_cookies:
        # B8 (revisione di sicurezza del 03/11/2026): HTTP in LAN è una scelta temporanea, la strada giusta è
        # SUITE_DOMINIO + Caddy con TLS. Intanto il refresh dura poco (vedi Settings._refresh_breve_in_http).
        logging.getLogger("cde.security").warning(
            "ATTENZIONE: cookie di sessione senza Secure (CDE_COOKIE_SECURE=false) in ambiente %s: il refresh "
            "token viaggia in chiaro sulla rete. Durata della sessione ridotta a %s ore. Configurare HTTPS "
            "(SUITE_DOMINIO + Caddy) appena possibile.", settings.env, settings.refresh_token_ttl_s // 3600)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        svc.db.open()
        yield
        svc.db.close()

    app = FastAPI(title="CDE ISO 19650 API", version=__version__, lifespan=lifespan,
                  # documentazione interattiva solo in sviluppo: in staging e produzione (server della suite)
                  # lo schema completo dell'API non serve a nessuno e carica script da una CDN (B2)
                  docs_url="/docs" if settings.env in ("dev", "test") else None, redoc_url=None,
                  openapi_url="/openapi.json" if settings.env in ("dev", "test") else None)
    app.state.services = svc
    errors.install(app)

    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                       allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"])

    @app.middleware("http")
    async def body_limit(request: Request, call_next):
        """413 prima di leggere un corpo troppo grande (Content-Length dichiarato): Starlette lo terrebbe tutto in
        memoria. Il tetto è ``request_max_bytes``, tranne il caricamento dalla suite (``suite_upload_max_bytes``).
        Vale anche per chi parla direttamente con l'API saltando il limite di Caddy (M4, B12)."""
        dichiarato = request.headers.get("content-length")
        if dichiarato and dichiarato.isdigit():
            suite = request.method == "POST" and _SUITE_UPLOAD.match(request.url.path)
            modello = request.method == "POST" and _MODEL_IMPORT.match(request.url.path)
            ricevuto = request.method == "POST" and _FILE_REQUEST.match(request.url.path)
            limite = (settings.suite_upload_max_bytes if suite else settings.model_file_max_bytes if modello
                      else settings.file_request_max_bytes if ricevuto else settings.request_max_bytes)
            if int(dichiarato) > limite:
                return JSONResponse({"error": {"code": "too_large",
                                               "message": f"Richiesta oltre {limite // 1024 ** 2} MB"}}, status_code=413)
        return await call_next(request)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        for k, v in SECURITY_HEADERS.items():
            response.headers.setdefault(k, v)
        if request.url.path in ("/docs", "/openapi.json"):
            response.headers["Content-Security-Policy"] = DOCS_CSP
        return response

    @app.get("/health", tags=["ops"])
    def health():
        with svc.db.app_pool.connection() as conn:
            conn.execute("SELECT 1")
        return {"status": "ok", "version": __version__}

    @app.get("/.well-known/jwks.json", tags=["auth"])
    def jwks():
        return svc.tokens.jwks

    for module in (auth, me, organizations, projects, containers, access, documents, states, workflows, notifications,
                   rfis, audit, markups, dashboard, transmittals, reports, passkeys, sso, sessions, bundles, bim,
                   naming_profiles, office, suite, portale, workflow_library,   # libreria workflow (ADR-50)
                   project_models,                                               # modelli di commessa (ADR-52)
                   stamps,                                                       # timbri sui PDF (ADR-56)
                   discussions, team_tasks,                                      # discussioni e task (ADR-59)
                   shares,                                                       # cartelle condivise con un link (ADR-60)
                   file_requests):                                               # ricevere file con un link (ADR-61)
        app.include_router(module.router)
    app.include_router(passkeys.login_router)
    app.include_router(suite.revisioni)
    app.include_router(shares.public)                  # pagina del link, senza account (ADR-60)
    app.include_router(file_requests.public)           # link per mandare file, senza account (ADR-61)
    return app
