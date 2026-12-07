# "><(((º> sabusabu <º)))><"
"""Ricevere file da clienti e fornitori con un link (ADR-61, migrazione 0050).

Il contrario delle cartelle condivise (ADR-60): chi riceve il link CARICA documenti senza account.

- La richiesta indica la cartella del CDE dove i file finiranno una volta accettati.
- Chi carica scrive il proprio nome (email e nota facoltative). Ogni file passa dall'antivirus appena arriva: se è
  infetto non si salva. I file puliti vanno nella casella «Ricevuti» (prefisso ``inbox/`` dell'archivio), fuori dal
  CDE: nessuno li vede nelle cartelle finché non vengono accettati.
- «Accetta» importa il file come documento WIP della cartella scelta, con il naming della commessa (rinomina
  automatica se attiva, altrimenti primo progressivo libero, come i documenti dalla suite), a nome di chi accetta.
  Il file nuovo ripassa dalla verifica di sempre (impronta e antivirus del worker).
- Il link agisce con i permessi di chi l'ha creato: se non può più scrivere nella cartella, il link non riceve più.
- Corpo della richiesta = il file (come il caricamento dalla suite): nessuna dipendenza multipart.
"""
from __future__ import annotations

import base64
import hashlib
import mimetypes
import re
import tempfile
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from urllib.parse import quote, unquote

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..deps import Ctx, Services, ctx, require_container, require_project, services
from ..errors import ApiError, not_found
from ..events import security_event
from ..scanner import build_scanner
from . import documents as docs
from .shares import PUBLIC_RATE, TOKEN_RE, _check_expiry, _hash, _ip, _link_status, _new_token, _ua

router = APIRouter(tags=["file-requests"])
public = APIRouter(prefix="/public/request", tags=["file-request-public"])

MAX_FILES_PER_REQUEST = 500             # file ricevuti in tutto da un link
UPLOAD_RATE_IP = "60/hour"              # file caricati per IP
CHUNK = 1024 * 1024
# Formati che si possono mandare: documenti di cantiere, disegni, modelli, immagini, archivi. Niente eseguibili,
# script, pagine web o SVG (che il browser eseguirebbe).
ALLOWED_EXT = {
    "pdf", "p7m", "tsd", "m7m", "doc", "docx", "xls", "xlsx", "xlsm", "ppt", "pptx", "odt", "ods", "odp", "rtf", "txt",
    "csv", "xml", "dwg", "dxf", "dwf", "ifc", "ifczip", "rvt", "nwc", "nwd", "skp", "glb", "gltf", "jpg", "jpeg", "png",
    "tif", "tiff", "heic", "webp", "bmp", "zip", "7z", "rar", "eml", "msg", "mpp", "xer", "bcf", "bcfzip",
}
TYPE_BY_EXT = {"dwg": "DR", "dxf": "DR", "dwf": "DR", "ifc": "M3", "ifczip": "M3", "rvt": "M3", "nwc": "M3", "nwd": "M3",
               "skp": "M3", "glb": "M3", "gltf": "M3", "xls": "SH", "xlsx": "SH", "xlsm": "SH", "ods": "SH", "csv": "SH"}


def _ext(filename: str) -> str:
    name = filename.lower()
    if name.endswith(".pdf.p7m"):
        return "p7m"
    return name.rsplit(".", 1)[-1] if "." in name else ""


def _clean_name(raw: str) -> str:
    """Nome del file come l'ha mandato il browser, senza percorso né caratteri di controllo."""
    name = re.sub(r"[\x00-\x1f\x7f]", "", unquote(raw or "")).replace("\\", "/").rsplit("/", 1)[-1].strip()
    return name[:255]


# ---------------------------------------------------------------- gestione (utenti del programma)
class RequestIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=2000)
    container_id: uuid.UUID
    expires_at: datetime | None = None


class RequestPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=2000)
    container_id: uuid.UUID | None = None
    expires_at: datetime | None = None
    clear_expiry: bool = False
    link_enabled: bool | None = None
    notify_on_upload: bool | None = None


class AcceptIn(BaseModel):
    container_id: uuid.UUID | None = None        # default: la cartella della richiesta
    title: str | None = Field(default=None, max_length=300)
    type: str = Field(default="", max_length=2)  # tipo informativo ISO 19650 (DR, RP, M3…); vuoto = dal formato


REQUEST_SQL = """
    SELECT r.id, r.project_id, r.container_id, c.name AS container_name, r.name, r.note, r.created_by, r.created_at,
           r.updated_at, r.link_enabled, r.expires_at, r.notify_on_upload, r.received_count, r.last_received_at,
           r.token_encrypted, u.first_name || ' ' || u.last_name AS created_by_name,
           (SELECT count(*) FROM cde.file_request_uploads x WHERE x.request_id = r.id AND x.status = 'RECEIVED') AS to_review
    FROM cde.file_requests r JOIN cde.users u ON u.id = r.created_by
    LEFT JOIN cde.containers c ON c.id = r.container_id"""


def _out(c: Ctx, r: dict) -> dict:
    mine = r["created_by"] == c.user_id
    out = {k: r[k] for k in ("id", "project_id", "container_id", "container_name", "name", "note", "created_by",
                             "created_by_name", "created_at", "updated_at", "link_enabled", "expires_at",
                             "notify_on_upload", "received_count", "last_received_at", "to_review")}
    out.update(mine=mine, link_status=_link_status(r),
               token=c.svc.kms.decrypt(r["token_encrypted"]).decode() if mine else None,
               public_base=(c.svc.settings.share_public_url or "").rstrip("/") or None)
    return out


def _request(conn, request_id: uuid.UUID) -> dict:
    row = conn.execute(REQUEST_SQL + " WHERE r.id = %s", [request_id]).fetchone()
    if row is None:
        raise not_found("Richiesta di file")
    return row


def _uploads(conn, request_id: uuid.UUID) -> list[dict]:
    return conn.execute(
        """SELECT x.id, x.uploader_name, x.uploader_email, x.uploader_note, x.original_filename, x.size_bytes,
                  x.content_type, encode(x.sha256, 'hex') AS sha256, x.received_at, x.status, x.decided_at,
                  x.document_id, d.identifier AS document_identifier,
                  du.first_name || ' ' || du.last_name AS decided_by_name
           FROM cde.file_request_uploads x
           LEFT JOIN cde.documents d ON d.id = x.document_id
           LEFT JOIN cde.users du ON du.id = x.decided_by
           WHERE x.request_id = %s ORDER BY x.received_at DESC""", [request_id]).fetchall()


def _detail(c: Ctx, conn, request_id: uuid.UUID) -> dict:
    return {**_out(c, _request(conn, request_id)), "uploads": _uploads(conn, request_id)}


@router.get("/projects/{project_id}/file-requests")
def list_requests(project_id: uuid.UUID, c: Ctx = Depends(ctx)):
    with c.tx() as conn:
        require_project(conn, project_id)
        rows = conn.execute(REQUEST_SQL + " WHERE r.project_id = %s ORDER BY r.created_by = %s DESC, r.created_at DESC",
                            [project_id, c.user_id]).fetchall()
    return {"items": [_out(c, r) for r in rows],
            "public_base": (c.svc.settings.share_public_url or "").rstrip("/") or None}


@router.post("/projects/{project_id}/file-requests", status_code=201)
def create_request(project_id: uuid.UUID, body: RequestIn, c: Ctx = Depends(ctx)):
    if not body.name.strip():
        raise ApiError(422, "invalid", "Il nome non può essere vuoto")
    expires_at = _check_expiry(body.expires_at)
    _, token_hash, token_enc = _new_token(c.svc)
    with c.tx() as conn:
        require_project(conn, project_id)
        cont = require_container(conn, body.container_id, "WRITE")
        if cont["project_id"] != project_id:
            raise ApiError(404, "not_found", "Cartella non trovata in questa commessa")
        if cont["is_private"]:
            raise ApiError(422, "private_area", "In un'area riservata non si ricevono file con un link")
        request_id = conn.execute(
            """INSERT INTO cde.file_requests (project_id, container_id, name, note, created_by, token_hash, token_encrypted,
                                              expires_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            [project_id, body.container_id, body.name.strip(), body.note.strip(), c.user_id, token_hash, token_enc,
             expires_at]).fetchone()["id"]
        security_event(conn, "FILE_REQUEST_CREATED", user_id=c.user_id, project_id=project_id, ip=c.ip,
                       request=request_id, name=body.name.strip(), container=body.container_id)
        return _detail(c, conn, request_id)


@router.get("/file-requests/{request_id}")
def get_request(request_id: uuid.UUID, c: Ctx = Depends(ctx)):
    with c.tx() as conn:
        return _detail(c, conn, request_id)


@router.patch("/file-requests/{request_id}")
def update_request(request_id: uuid.UUID, body: RequestPatch, c: Ctx = Depends(ctx)):
    """Chi l'ha creata cambia tutto; il Project Admin può solo spegnere il link (come le cartelle condivise)."""
    changes = body.model_dump(exclude_unset=True)
    with c.tx() as conn:
        r = _request(conn, request_id)
        if r["created_by"] != c.user_id and (set(changes) - {"link_enabled"} or changes.get("link_enabled") is not False):
            raise ApiError(403, "not_owner", "Il Project Admin può spegnere il link; il resto lo cambia chi ha creato la richiesta")
        sets, args = ["updated_at = now()"], []
        if body.name is not None:
            if not body.name.strip():
                raise ApiError(422, "invalid", "Il nome non può essere vuoto")
            sets.append("name = %s"), args.append(body.name.strip())
        if body.note is not None:
            sets.append("note = %s"), args.append(body.note.strip())
        if body.container_id is not None:
            cont = require_container(conn, body.container_id, "WRITE")
            if cont["project_id"] != r["project_id"] or cont["is_private"]:
                raise ApiError(422, "invalid_container", "Cartella non valida per questa richiesta")
            sets.append("container_id = %s"), args.append(body.container_id)
        if body.clear_expiry:
            sets.append("expires_at = NULL")
        elif body.expires_at is not None:
            sets.append("expires_at = %s"), args.append(_check_expiry(body.expires_at))
        if body.notify_on_upload is not None:
            sets.append("notify_on_upload = %s"), args.append(body.notify_on_upload)
        if body.link_enabled is not None:
            sets.append("link_enabled = %s"), args.append(body.link_enabled)
            sets.append("disabled_by = %s"), args.append(None if body.link_enabled else c.user_id)
            sets.append("disabled_at = " + ("NULL" if body.link_enabled else "now()"))
        conn.execute(f"UPDATE cde.file_requests SET {', '.join(sets)} WHERE id = %s", [*args, request_id])
        if body.link_enabled is not None and body.link_enabled != r["link_enabled"]:
            security_event(conn, "FILE_REQUEST_ENABLED" if body.link_enabled else "FILE_REQUEST_DISABLED",
                           user_id=c.user_id, project_id=r["project_id"], ip=c.ip, request=request_id, name=r["name"])
        return _detail(c, conn, request_id)


@router.post("/file-requests/{request_id}/regenerate")
def regenerate(request_id: uuid.UUID, c: Ctx = Depends(ctx)):
    _, token_hash, token_enc = _new_token(c.svc)
    with c.tx() as conn:
        r = _request(conn, request_id)
        if r["created_by"] != c.user_id:
            raise ApiError(403, "not_owner", "Solo chi ha creato la richiesta può rigenerare il link")
        conn.execute("UPDATE cde.file_requests SET token_hash = %s, token_encrypted = %s, updated_at = now() WHERE id = %s",
                     [token_hash, token_enc, request_id])
        security_event(conn, "FILE_REQUEST_REGENERATED", user_id=c.user_id, project_id=r["project_id"], ip=c.ip,
                       request=request_id, name=r["name"])
        return _detail(c, conn, request_id)


@router.delete("/file-requests/{request_id}", status_code=204)
def delete_request(request_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """Elimina la richiesta e il link. I documenti già accettati restano nel CDE; i file non accettati spariscono
    dalla casella (nell'archivio restano fino alla scadenza del blocco, poi la pulizia li toglie)."""
    with c.tx() as conn:
        r = _request(conn, request_id)
        conn.execute("DELETE FROM cde.file_requests WHERE id = %s", [request_id])
        security_event(conn, "FILE_REQUEST_DELETED", user_id=c.user_id, project_id=r["project_id"], ip=c.ip,
                       request=request_id, name=r["name"])
    return Response(status_code=204)


def _upload(conn, upload_id: uuid.UUID) -> dict:
    row = conn.execute(
        """SELECT x.*, r.project_id, r.container_id AS request_container, r.name AS request_name, r.created_by
           FROM cde.file_request_uploads x JOIN cde.file_requests r ON r.id = x.request_id WHERE x.id = %s""",
        [upload_id]).fetchone()
    if row is None:
        raise not_found("File ricevuto")
    return row


@router.get("/file-request-uploads/{upload_id}/download")
def download_received(upload_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """Il file ricevuto, per guardarlo prima di accettarlo (già passato dall'antivirus all'arrivo)."""
    with c.tx() as conn:
        x = _upload(conn, upload_id)
        security_event(conn, "FILE_REQUEST_FILE_DOWNLOADED", user_id=c.user_id, project_id=x["project_id"], ip=c.ip,
                       request=x["request_id"], upload=upload_id)
    return StreamingResponse(c.svc.storage.iter_object(x["storage_key"], x["storage_version_id"], CHUNK),
                             media_type="application/octet-stream", headers={
                                 "Content-Disposition": f"attachment; filename*=UTF-8''{quote(x['original_filename'])}",
                                 "Content-Length": str(x["size_bytes"]), "Cache-Control": "private, no-store"})


def _parts(storage, key: str, version: str | None, part_size: int) -> Iterator[bytes]:
    """Il file della casella a pezzi della dimensione esatta delle parti S3 (l'ultimo può essere più corto)."""
    buf = bytearray()
    for chunk in storage.iter_object(key, version, CHUNK):
        buf += chunk
        while len(buf) >= part_size:
            yield bytes(buf[:part_size])
            del buf[:part_size]
    if buf:
        yield bytes(buf)


@router.post("/file-request-uploads/{upload_id}/accept")
def accept(upload_id: uuid.UUID, body: AcceptIn, c: Ctx = Depends(ctx)):
    """Il file ricevuto diventa un documento WIP della cartella, con il naming della commessa, a nome di chi accetta."""
    from .suite import CAMPI_DEFAULT, _nome_manuale       # stesso naming dei documenti che arrivano dalla suite

    with c.tx() as conn:
        x = _upload(conn, upload_id)
        if x["status"] != "RECEIVED":
            raise ApiError(409, "already_decided", "File già accettato o scartato")
        container_id = body.container_id or x["request_container"]
        cont = require_container(conn, container_id, "WRITE")
        if cont["project_id"] != x["project_id"]:
            raise ApiError(404, "not_found", "Cartella non trovata in questa commessa")
        project = require_project(conn, x["project_id"])
    tipo = (body.type or TYPE_BY_EXT.get(_ext(x["original_filename"]), "RP")).strip().upper()[:2]
    title = (body.title or "").strip() or x["original_filename"].rsplit(".", 1)[0][:300]
    base = {"container_id": container_id, "size_bytes": x["size_bytes"], "sha256": x["sha256"].hex(),
            "content_type": x["content_type"], "title": title,
            "description": f"Ricevuto da {x['uploader_name']}" + (f" <{x['uploader_email']}>" if x["uploader_email"] else "")
                           + f" con il link «{x['request_name']}» il {x['received_at']:%d/%m/%Y}"
                           + (f". Nota: {x['uploader_note']}" if x["uploader_note"] else ""),
            "attributes": {"ricevuto_da": x["uploader_name"], "ricevuto_il": x["received_at"].isoformat(),
                           "richiesta_file": str(x["request_id"])},
            "comment": "Ricevuto con un link di richiesta file"}
    try:
        avvio = docs.initiate_upload(docs.UploadInitIn(filename=x["original_filename"],
                                                       auto_name=docs.AutoNameIn(fields={**CAMPI_DEFAULT, "type": tipo}),
                                                       **base), c)
    except ApiError as e:
        if e.code != "auto_number_off":
            raise
        with c.tx() as conn:
            nome = _nome_manuale(conn, project, x["original_filename"], tipo, container_id)
        avvio = docs.initiate_upload(docs.UploadInitIn(filename=nome, **base), c)
    with c.tx() as conn:
        s = docs._session(conn, avvio["upload_id"])
    storage = c.svc.storage
    for n, piece in enumerate(_parts(storage, x["storage_key"], x["storage_version_id"], s["part_size"]), start=1):
        storage.client.upload_part(Bucket=storage.bucket, Key=s["storage_key"], UploadId=s["s3_upload_id"], PartNumber=n,
                                   Body=piece, ChecksumSHA256=base64.b64encode(hashlib.sha256(piece).digest()).decode(),
                                   ChecksumAlgorithm="SHA256")
    rev = docs.complete_upload(avvio["upload_id"], c)
    with c.tx() as conn:
        conn.execute("""UPDATE cde.file_request_uploads SET status = 'ACCEPTED', decided_by = %s, decided_at = now(),
                        document_id = %s WHERE id = %s""", [c.user_id, rev["document_id"], upload_id])
        security_event(conn, "FILE_REQUEST_ACCEPTED", user_id=c.user_id, project_id=x["project_id"], ip=c.ip,
                       request=x["request_id"], upload=upload_id, document=rev["document_id"], identifier=avvio["identifier"])
        return {**_detail(c, conn, x["request_id"]), "document_id": rev["document_id"], "identifier": avvio["identifier"]}


@router.post("/file-request-uploads/{upload_id}/reject")
def reject(upload_id: uuid.UUID, c: Ctx = Depends(ctx)):
    with c.tx() as conn:
        x = _upload(conn, upload_id)
        if x["status"] != "RECEIVED":
            raise ApiError(409, "already_decided", "File già accettato o scartato")
        conn.execute("UPDATE cde.file_request_uploads SET status = 'REJECTED', decided_by = %s, decided_at = now() "
                     "WHERE id = %s", [c.user_id, upload_id])
        security_event(conn, "FILE_REQUEST_REJECTED", user_id=c.user_id, project_id=x["project_id"], ip=c.ip,
                       request=x["request_id"], upload=upload_id, filename=x["original_filename"])
        return _detail(c, conn, x["request_id"])


# ---------------------------------------------------------------- link pubblico (senza account)
def _open(svc: Services, request: Request, token: str) -> dict:
    if not svc.limiter.hit(PUBLIC_RATE, "share-public", _ip(svc, request) or "-"):
        raise ApiError(429, "rate_limited", "Troppe richieste: riprovare tra un minuto", {"Retry-After": "60"})
    if not TOKEN_RE.match(token):
        raise ApiError(404, "link_not_found", "Link non valido: controllare di averlo copiato per intero")
    with svc.db.app_tx(None) as conn:
        r = conn.execute("SELECT * FROM cde.file_request_resolve(%s)", [_hash(token)]).fetchone()
    if r is None:
        raise ApiError(404, "link_not_found", "Link non valido: controllare di averlo copiato per intero")
    if not r["link_enabled"]:
        raise ApiError(410, "link_disabled", "Link disattivato da chi te l'ha mandato")
    if r["expires_at"] is not None and r["expires_at"] <= datetime.now(UTC):
        raise ApiError(410, "link_expired", "Link scaduto: chiedere un link nuovo a chi te l'ha mandato")
    if not r["owner_active"]:
        raise ApiError(410, "link_owner_inactive", "Link non più valido: chiedere un link nuovo")
    return r


def _owner_ok(conn, r: dict) -> dict:
    """Chi ha creato la richiesta può ancora scrivere nella cartella: altrimenti il link non riceve più."""
    info = conn.execute(
        """SELECT p.code, p.name, u.first_name || ' ' || u.last_name AS owner_name, o.legal_name AS owner_org,
                  cde.has_permission(cde.current_app_user(), %s, 'WRITE') AS can_write,
                  (SELECT count(*) FROM cde.file_request_uploads x WHERE x.request_id = %s) AS received
           FROM cde.projects p, cde.users u JOIN cde.organizations o ON o.id = u.organization_id
           WHERE p.id = %s AND u.id = %s""",
        [r["container_id"], r["id"], r["project_id"], r["created_by"]]).fetchone()
    if info is None or not info["can_write"]:
        raise ApiError(410, "link_owner_inactive", "Link non più valido: chiedere un link nuovo")
    return info


@public.get("/{token}")
def public_request(token: str, request: Request, svc: Services = Depends(services)):
    r = _open(svc, request, token)
    with svc.db.app_tx(r["created_by"]) as conn:
        p = _owner_ok(conn, r)
    limit = svc.settings.file_request_max_bytes
    return {"name": r["name"], "note": r["note"], "expires_at": r["expires_at"],
            "project": {"code": p["code"], "name": p["name"]},
            "requested_by": {"name": p["owner_name"], "organization": p["owner_org"]},
            "max_file_bytes": limit, "allowed": sorted(ALLOWED_EXT)}


@public.post("/{token}/files", status_code=201)
async def public_upload(token: str, request: Request, name: str = Query(min_length=1, max_length=200),
                        email: str | None = Query(default=None, max_length=254),
                        note: str = Query(default="", max_length=2000), filename: str | None = Query(default=None, max_length=1024),
                        x_file_name: str | None = Header(default=None), svc: Services = Depends(services)):
    """Un file mandato con il link: corpo della richiesta = il file. Antivirus subito: se è infetto non si salva."""
    ip = _ip(svc, request)
    if not svc.limiter.hit(UPLOAD_RATE_IP, "file-request-upload", ip or "-"):
        raise ApiError(429, "rate_limited", "Troppi file in un'ora da questo indirizzo: riprovare più tardi",
                       {"Retry-After": "600"})
    r = _open(svc, request, token)
    original = _clean_name(filename or x_file_name or "")
    if len(original) < 1 or "." not in original:
        raise ApiError(422, "filename", "Nome del file mancante")
    if _ext(original) not in ALLOWED_EXT:
        raise ApiError(415, "file_type", f"Formato .{_ext(original)} non accettato: mandare PDF, documenti Office, "
                                         "disegni, modelli, immagini o archivi ZIP")
    if not name.strip():
        raise ApiError(422, "name", "Scrivi il tuo nome o quello dell'azienda")
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()):
        raise ApiError(422, "email", "Email non valida")
    with svc.db.app_tx(r["created_by"]) as conn:
        info = _owner_ok(conn, r)
    if info["received"] >= MAX_FILES_PER_REQUEST:
        raise ApiError(409, "too_many_files", "Questo link ha già ricevuto il numero massimo di file: chiederne uno nuovo")

    limit = svc.settings.file_request_max_bytes
    sha = hashlib.sha256()
    size = 0
    with tempfile.SpooledTemporaryFile(max_size=8 * CHUNK) as tmp:
        async for piece in request.stream():         # anche senza Content-Length: ci si ferma al tetto
            size += len(piece)
            if size > limit:
                raise ApiError(413, "too_large", f"File oltre {limit // 1024 ** 2} MB: dividerlo o comprimerlo")
            sha.update(piece)
            tmp.write(piece)
        if size == 0:
            raise ApiError(422, "empty_file", "File vuoto")

        def chunks() -> Iterator[bytes]:
            tmp.seek(0)
            while piece := tmp.read(CHUNK):
                yield piece
        result = build_scanner(svc.settings).scan(chunks())
        if not result.clean:
            with svc.db.app_tx(r["created_by"]) as conn:
                security_event(conn, "FILE_REQUEST_INFECTED", project_id=r["project_id"], ip=ip, user_agent=_ua(request),
                               request=r["id"], filename=original, detail=result.detail, uploader=name.strip()[:200])
            raise ApiError(422, "infected", "Il file non ha passato il controllo antivirus e non è stato ricevuto")
        ctype = (request.headers.get("content-type", "").split(";")[0].strip()
                 or mimetypes.guess_type(original)[0] or "application/octet-stream")
        if ctype.startswith(("text/html", "image/svg")):
            ctype = "application/octet-stream"
        upload_id = uuid.uuid4()
        key = f"inbox/{r['project_id']}/{r['id']}/{upload_id}"
        tmp.seek(0)
        version = svc.storage.put_fileobj(key, tmp, ctype)
    with svc.db.app_tx(r["created_by"]) as conn:
        conn.execute(
            """INSERT INTO cde.file_request_uploads (id, request_id, uploader_name, uploader_email, uploader_note,
                   original_filename, size_bytes, content_type, sha256, storage_key, storage_version_id, scan_detail, ip)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            [upload_id, r["id"], name.strip()[:200], (email or "").strip().lower() or None, note.strip()[:2000], original,
             size, ctype, sha.digest(), key, version, result.detail[:200], ip])
        conn.execute("SELECT cde.file_request_received(%s, %s)", [r["id"], (
            f"{name.strip()[:100]} ha mandato «{original}» ({size // 1024 or 1} KB) il "
            f"{datetime.now(UTC):%d/%m/%Y %H:%M} UTC. Da accettare o scartare.")])
        security_event(conn, "FILE_REQUEST_RECEIVED", project_id=r["project_id"], ip=ip, user_agent=_ua(request),
                       request=r["id"], upload=upload_id, filename=original, bytes=size, uploader=name.strip()[:200],
                       owner=r["created_by"])
    return {"filename": original, "size_bytes": size}
