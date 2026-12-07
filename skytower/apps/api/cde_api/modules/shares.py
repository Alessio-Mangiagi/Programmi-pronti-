# "><(((º> sabusabu <º)))><"
"""Cartelle condivise con un link (ADR-60, migrazione 0048).

Una cartella condivisa raccoglie COLLEGAMENTI a documenti della commessa (nessuna copia) e ha un link che chiunque
apre senza account: vede l'elenco e scarica i file, uno alla volta o tutti in uno ZIP.

- Il collegamento è al documento: il link dà l'ultima revisione CONDIVISA o PUBBLICATA (il WIP non esce dal gruppo
  di lavoro, ISO 19650). Una revisione nuova approvata arriva da sola a chi ha il link.
- Il link agisce a nome di chi ha creato la cartella: ogni richiesta apre una transazione con il suo utente, sotto
  la RLS di sempre, e ricontrolla il download come se lo chiedesse lui (``_downloadable``). Utente disattivato,
  uscito dalla commessa o senza più il permesso = il link non dà più quei file. Le aree riservate restano fuori.
- PDF negli stati con la filigrana: si scaricano timbrati con il nome della cartella, di chi l'ha condivisa,
  la data e l'IP di chi scarica.
- Nel database c'è l'impronta SHA-256 del segreto (per trovarlo) e il segreto cifrato con la KMS (perché chi l'ha
  creato possa ricopiare il link). Ogni apertura e download dal link finisce nel registro attività.
"""
from __future__ import annotations

import hashlib
import ipaddress
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field, field_validator

from .. import firma
from ..deps import Ctx, Services, client_ip, ctx, require_project, services
from ..errors import ApiError, not_found
from ..events import security_event
from ..notifier import render
from ..watermark import WatermarkError, stamp
from .bundles import revision_meta, zip_chunks
from .documents import _downloadable, _firma_pronta, _too_large, _watermarked, contenuto_p7m, nome_interno

router = APIRouter(tags=["share-folders"])

MAX_ITEMS = 500                         # documenti collegati a una cartella
MAX_FOLDERS_PER_USER = 200              # cartelle condivise di una persona in una commessa
MAX_EXPIRY = timedelta(days=366)
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")       # secrets.token_urlsafe(32)
PUBLIC_RATE = "120/minute"              # richieste dal link per IP: pagina, file, ZIP
SHAREABLE_STATES = ("SHARED", "PUBLISHED")
PASS_COOKIE = "cde_share"               # permesso di un link con password, solo sul percorso di quel link
PASS_TTL = 12 * 3600
UNLOCK_RATE_IP = "10/minute"            # tentativi di password per IP
UNLOCK_RATE_FOLDER = "50/hour"          # e per link, da qualsiasi IP
SEND_RATE = "20/hour"                   # invii del link per email, per persona
ph = PasswordHasher()


def _pv(password_hash: str) -> str:
    """Versione della password: un permesso dato con la password di prima non vale più."""
    return hashlib.sha256(password_hash.encode()).hexdigest()[:16]


def _password(value: str | None) -> str | None:
    if value is None:
        return None
    if len(value) < 6:
        raise ApiError(422, "password_too_short", "La password del link deve avere almeno 6 caratteri")
    return ph.hash(value)


def _hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def _new_token(svc: Services) -> tuple[str, bytes, bytes]:
    token = secrets.token_urlsafe(32)
    return token, _hash(token), svc.kms.encrypt(token.encode())


def _check_expiry(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    now = datetime.now(UTC)
    if value <= now:
        raise ApiError(422, "expiry_past", "La scadenza deve essere nel futuro")
    if value > now + MAX_EXPIRY:
        raise ApiError(422, "expiry_too_far", "La scadenza può essere al massimo fra un anno")
    return value


class FolderIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=2000)
    expires_at: datetime | None = None
    document_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_ITEMS)
    password: str | None = Field(default=None, max_length=128)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Il nome non può essere vuoto")
        return v.strip()


class FolderPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=2000)
    expires_at: datetime | None = None
    clear_expiry: bool = False                  # true = nessuna scadenza (expires_at null non basta: è il default)
    link_enabled: bool | None = None
    password: str | None = Field(default=None, max_length=128)   # nuova password (la vecchia smette di valere)
    clear_password: bool = False                                   # true = link senza password
    notify_on_access: bool | None = None                           # avvisami quando qualcuno apre o scarica


class SendIn(BaseModel):
    emails: list[EmailStr] = Field(min_length=1, max_length=20)
    message: str = Field(default="", max_length=2000)


class ItemsIn(BaseModel):
    document_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_ITEMS)


# ---------------------------------------------------------------- stato dei file collegati
ITEMS_SQL = """
    SELECT i.document_id, i.added_at, d.id AS doc_id, d.title, d.identifier, d.archived_at, d.container_id,
           (d.container_id IN (SELECT cde.private_containers())) AS is_private,
           r.id AS revision_id, r.revision_code, r.state, r.created_at AS revision_at, r.original_filename,
           r.size_bytes,
           (SELECT max(w.sequence) FROM cde.document_revisions w WHERE w.document_id = d.id) AS last_sequence,
           r.sequence
    FROM cde.share_folder_items i
    LEFT JOIN cde.documents d ON d.id = i.document_id
    LEFT JOIN LATERAL (
        SELECT r.id, r.revision_code, r.state, r.created_at, r.original_filename, r.sequence, f.size_bytes
        FROM cde.document_revisions r JOIN cde.file_objects f ON f.id = r.file_object_id
        WHERE r.document_id = d.id AND r.state IN ('SHARED', 'PUBLISHED')
        ORDER BY r.sequence DESC LIMIT 1) r ON true
    WHERE i.folder_id = %s
    ORDER BY d.title NULLS LAST, d.identifier"""


def _items(conn, folder_id: uuid.UUID) -> list[dict]:
    """I documenti collegati, ciascuno con ``available`` e, se non si può scaricare dal link, il motivo.
    Si valuta con l'utente della transazione: chi ha creato la cartella (anche dal link pubblico)."""
    out = []
    for row in conn.execute(ITEMS_SQL, [folder_id]).fetchall():
        item = {"document_id": row["document_id"], "added_at": row["added_at"], "title": row["title"],
                "identifier": row["identifier"], "revision_id": row["revision_id"], "revision": row["revision_code"],
                "state": row["state"], "revision_at": row["revision_at"], "filename": row["original_filename"],
                "size_bytes": row["size_bytes"], "available": False, "reason": None,
                # c'è una revisione più nuova ancora in lavorazione: il link dà quella condivisa
                "newer_wip": bool(row["sequence"] and row["last_sequence"] and row["last_sequence"] > row["sequence"])}
        if row["doc_id"] is None:
            item["reason"] = "Documento non più visibile a chi ha creato la cartella"
        elif row["archived_at"] is not None:
            item["reason"] = "Documento archiviato"
        elif row["is_private"]:
            item["reason"] = "In un'area riservata: non si condivide con un link"
        elif row["revision_id"] is None:
            item["reason"] = "Solo in lavorazione (WIP): sarà scaricabile quando una revisione è condivisa o pubblicata"
        else:
            try:
                _downloadable(conn, row["revision_id"])
                item["available"] = True
            except ApiError as exc:
                item["reason"] = ("Antivirus in corso" if exc.status == 409 else
                                  "File in quarantena" if exc.status == 423 else
                                  "Chi ha creato la cartella non può più scaricarlo")
        out.append(item)
    return out


# ---------------------------------------------------------------- gestione (utenti del programma)
FOLDER_SQL = """
    SELECT f.id, f.project_id, f.name, f.note, f.created_by, f.created_at, f.updated_at, f.link_enabled, f.expires_at,
           f.disabled_at, f.download_count, f.last_download_at, f.token_encrypted, f.notify_on_access,
           f.password_hash IS NOT NULL AS has_password,
           u.first_name || ' ' || u.last_name AS created_by_name,
           (SELECT count(*) FROM cde.share_folder_items i WHERE i.folder_id = f.id) AS items
    FROM cde.share_folders f JOIN cde.users u ON u.id = f.created_by"""


def _link_status(f: dict) -> str:
    if not f["link_enabled"]:
        return "DISABLED"
    if f["expires_at"] is not None and f["expires_at"] <= datetime.now(UTC):
        return "EXPIRED"
    return "ACTIVE"


def _folder_out(c: Ctx, f: dict) -> dict:
    mine = f["created_by"] == c.user_id
    out = {k: f[k] for k in ("id", "project_id", "name", "note", "created_by", "created_by_name", "created_at",
                             "updated_at", "link_enabled", "expires_at", "download_count", "last_download_at", "items",
                             "has_password", "notify_on_access")}
    # il link lo ricopia solo chi l'ha creato: il Project Admin vede la cartella e può spegnerla, non riusarla
    out.update(mine=mine, link_status=_link_status(f),
               token=c.svc.kms.decrypt(f["token_encrypted"]).decode() if mine else None,
               # indirizzo per chi è fuori dall'ufficio (tunnel); null = quello con cui si usa SkyTower
               public_base=(c.svc.settings.share_public_url or "").rstrip("/") or None)
    return out


def _folder(conn, folder_id: uuid.UUID) -> dict:
    row = conn.execute(FOLDER_SQL + " WHERE f.id = %s", [folder_id]).fetchone()
    if row is None:
        raise not_found("Cartella condivisa")
    return row


def _mine(c: Ctx, f: dict) -> None:
    if f["created_by"] != c.user_id:
        raise ApiError(403, "not_owner", "Solo chi ha creato la cartella condivisa può cambiarne il contenuto o il link")


def _add_items(conn, c: Ctx, folder_id: uuid.UUID, project_id: uuid.UUID, ids: list[uuid.UUID]) -> int:
    ids = list(dict.fromkeys(ids))
    if not ids:
        return 0
    have = conn.execute("SELECT count(*) n FROM cde.share_folder_items WHERE folder_id = %s", [folder_id]).fetchone()["n"]
    visible = {r["id"] for r in conn.execute(
        "SELECT id FROM cde.documents WHERE id = ANY(%s) AND project_id = %s", [ids, project_id]).fetchall()}
    if missing := [str(i) for i in ids if i not in visible]:
        raise ApiError(404, "not_found", "Documento non trovato in questa commessa", extra={"documents": missing})
    added = conn.execute(
        """INSERT INTO cde.share_folder_items (folder_id, document_id, added_by)
           SELECT %s, d, %s FROM unnest(%s::uuid[]) d ON CONFLICT DO NOTHING""",
        [folder_id, c.user_id, ids]).rowcount
    if have + added > MAX_ITEMS:
        raise ApiError(422, "too_many_items", f"Una cartella condivisa può collegare al massimo {MAX_ITEMS} documenti")
    return added


def _detail(c: Ctx, conn, folder_id: uuid.UUID) -> dict:
    """La cartella con i file (e se si scaricano dal link) e gli ultimi invii per email."""
    sends = conn.execute(
        """SELECT s.sent_at, s.recipients, s.message, u.first_name || ' ' || u.last_name AS sent_by_name
           FROM cde.share_folder_sends s JOIN cde.users u ON u.id = s.sent_by
           WHERE s.folder_id = %s ORDER BY s.sent_at DESC LIMIT 20""", [folder_id]).fetchall()
    return {**_folder_out(c, _folder(conn, folder_id)), "files": _items(conn, folder_id), "sends": sends}


@router.get("/projects/{project_id}/share-folders")
def list_folders(project_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """Le mie cartelle condivise della commessa; il Project Admin le vede tutte."""
    with c.tx() as conn:
        require_project(conn, project_id)
        rows = conn.execute(FOLDER_SQL + " WHERE f.project_id = %s ORDER BY f.created_by = %s DESC, f.created_at DESC",
                            [project_id, c.user_id]).fetchall()
        can_share = conn.execute("SELECT cde.has_project_permission(cde.current_app_user(), %s, 'DOWNLOAD', NULL) ok",
                                 [project_id]).fetchone()["ok"]
    return {"items": [_folder_out(c, r) for r in rows], "can_share": can_share,
            "public_base": (c.svc.settings.share_public_url or "").rstrip("/") or None}


@router.post("/projects/{project_id}/share-folders", status_code=201)
def create_folder(project_id: uuid.UUID, body: FolderIn, c: Ctx = Depends(ctx)):
    expires_at = _check_expiry(body.expires_at)
    password_hash = _password(body.password)
    token, token_hash, token_enc = _new_token(c.svc)
    with c.tx() as conn:
        require_project(conn, project_id, "DOWNLOAD")
        if conn.execute("SELECT count(*) n FROM cde.share_folders WHERE project_id = %s AND created_by = %s",
                        [project_id, c.user_id]).fetchone()["n"] >= MAX_FOLDERS_PER_USER:
            raise ApiError(422, "too_many_folders", "Troppe cartelle condivise: eliminare quelle che non servono più")
        folder_id = conn.execute(
            """INSERT INTO cde.share_folders (project_id, name, note, created_by, token_hash, token_encrypted, expires_at,
                                              password_hash)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            [project_id, body.name, body.note.strip(), c.user_id, token_hash, token_enc, expires_at,
             password_hash]).fetchone()["id"]
        added = _add_items(conn, c, folder_id, project_id, body.document_ids)
        security_event(conn, "SHARE_FOLDER_CREATED", user_id=c.user_id, project_id=project_id, ip=c.ip,
                       folder=folder_id, name=body.name, documents=added,
                       expires_at=expires_at.isoformat() if expires_at else None, password=password_hash is not None)
        return _detail(c, conn, folder_id)


@router.get("/share-folders/{folder_id}")
def get_folder(folder_id: uuid.UUID, c: Ctx = Depends(ctx)):
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        return {**_folder_out(c, f), "files": _items(conn, folder_id)}


@router.patch("/share-folders/{folder_id}")
def update_folder(folder_id: uuid.UUID, body: FolderPatch, c: Ctx = Depends(ctx)):
    """Chi l'ha creata cambia nome, messaggio, scadenza e accende/spegne il link. Il Project Admin può solo spegnerlo."""
    changes = body.model_dump(exclude_unset=True)
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        if f["created_by"] != c.user_id and (set(changes) - {"link_enabled"} or changes.get("link_enabled") is not False):
            raise ApiError(403, "not_owner", "Il Project Admin può spegnere il link; il resto lo cambia chi ha creato la cartella")
        sets, args = ["updated_at = now()"], []
        if body.name is not None:
            if not body.name.strip():
                raise ApiError(422, "invalid", "Il nome non può essere vuoto")
            sets.append("name = %s"), args.append(body.name.strip())
        if body.note is not None:
            sets.append("note = %s"), args.append(body.note.strip())
        if body.clear_expiry:
            sets.append("expires_at = NULL")
        elif "expires_at" in changes and body.expires_at is not None:
            sets.append("expires_at = %s"), args.append(_check_expiry(body.expires_at))
        if body.clear_password:
            sets.append("password_hash = NULL")
        elif body.password is not None:
            sets.append("password_hash = %s"), args.append(_password(body.password))
        if body.notify_on_access is not None:
            sets.append("notify_on_access = %s"), args.append(body.notify_on_access)
        if body.link_enabled is not None:
            sets.append("link_enabled = %s"), args.append(body.link_enabled)
            sets.append("disabled_by = %s"), args.append(None if body.link_enabled else c.user_id)
            sets.append("disabled_at = " + ("NULL" if body.link_enabled else "now()"))
        conn.execute(f"UPDATE cde.share_folders SET {', '.join(sets)} WHERE id = %s", [*args, folder_id])
        if body.link_enabled is not None and body.link_enabled != f["link_enabled"]:
            security_event(conn, "SHARE_LINK_ENABLED" if body.link_enabled else "SHARE_LINK_DISABLED",
                           user_id=c.user_id, project_id=f["project_id"], ip=c.ip, folder=folder_id, name=f["name"])
        if body.clear_password or body.password is not None:
            security_event(conn, "SHARE_LINK_PASSWORD_SET" if body.password and not body.clear_password
                           else "SHARE_LINK_PASSWORD_REMOVED", user_id=c.user_id, project_id=f["project_id"], ip=c.ip,
                           folder=folder_id, name=f["name"])
        return _detail(c, conn, folder_id)


@router.post("/share-folders/{folder_id}/send")
def send_link(folder_id: uuid.UUID, body: SendIn, c: Ctx = Depends(ctx)):
    """Manda il link per email a clienti e fornitori (indirizzi qualsiasi, nessun account). La password, se c'è,
    non viaggia nell'email: la comunica chi condivide a parte."""
    if not c.svc.limiter.hit(SEND_RATE, "share-send", str(c.user_id)):
        raise ApiError(429, "rate_limited", "Troppi invii in un'ora: riprovare più tardi", {"Retry-After": "600"})
    emails = list(dict.fromkeys(str(e).lower() for e in body.emails))
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        _mine(c, f)
        if _link_status(f) != "ACTIVE":
            raise ApiError(409, "link_not_active", "Il link è spento o scaduto: riattivarlo prima di mandarlo")
        token = c.svc.kms.decrypt(f["token_encrypted"]).decode()
        who = conn.execute(
            """SELECT u.first_name || ' ' || u.last_name AS name, o.legal_name AS org, p.code, p.name AS project
               FROM cde.users u JOIN cde.organizations o ON o.id = u.organization_id, cde.projects p
               WHERE u.id = %s AND p.id = %s""", [c.user_id, f["project_id"]]).fetchone()
        files = sum(1 for i in _items(conn, folder_id) if i["available"])
        conn.execute("INSERT INTO cde.share_folder_sends (folder_id, sent_by, recipients, message) VALUES (%s, %s, %s, %s)",
                     [folder_id, c.user_id, emails, body.message.strip()])
        security_event(conn, "SHARE_LINK_SENT", user_id=c.user_id, project_id=f["project_id"], ip=c.ip,
                       folder=folder_id, name=f["name"], recipients=len(emails))
        detail = _detail(c, conn, folder_id)
    base = (c.svc.settings.share_public_url or c.svc.settings.web_base_url).rstrip("/")
    text = render("share_link", "it", sender=who["name"], organization=who["org"], project_code=who["code"],
                  project_name=who["project"], folder=f["name"], files=files, message=body.message.strip(),
                  url=f"{base}/condiviso/{token}",
                  expires=f["expires_at"].astimezone(UTC).strftime("%d/%m/%Y") if f["expires_at"] else None,
                  password=f["has_password"])
    for email in emails:
        c.svc.mailer.send(email, f"Documenti da {who['name']} — {f['name']}", text)
    return {**detail, "sent": len(emails), "only_office": not c.svc.settings.share_public_url}


@router.post("/share-folders/{folder_id}/regenerate")
def regenerate_link(folder_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """Link nuovo: quello vecchio smette subito di funzionare (mandato alla persona sbagliata, girato troppo)."""
    _, token_hash, token_enc = _new_token(c.svc)
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        _mine(c, f)
        conn.execute("UPDATE cde.share_folders SET token_hash = %s, token_encrypted = %s, updated_at = now() "
                     "WHERE id = %s", [token_hash, token_enc, folder_id])
        security_event(conn, "SHARE_LINK_REGENERATED", user_id=c.user_id, project_id=f["project_id"], ip=c.ip,
                       folder=folder_id, name=f["name"])
        return _detail(c, conn, folder_id)


@router.delete("/share-folders/{folder_id}", status_code=204)
def delete_folder(folder_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """Elimina la cartella e il suo link. I documenti restano dove sono: la cartella aveva solo collegamenti."""
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        conn.execute("DELETE FROM cde.share_folders WHERE id = %s", [folder_id])
        security_event(conn, "SHARE_FOLDER_DELETED", user_id=c.user_id, project_id=f["project_id"], ip=c.ip,
                       folder=folder_id, name=f["name"])
    return Response(status_code=204)


@router.post("/share-folders/{folder_id}/documents")
def add_documents(folder_id: uuid.UUID, body: ItemsIn, c: Ctx = Depends(ctx)):
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        _mine(c, f)
        added = _add_items(conn, c, folder_id, f["project_id"], body.document_ids)
        conn.execute("UPDATE cde.share_folders SET updated_at = now() WHERE id = %s", [folder_id])
        if added:
            security_event(conn, "SHARE_FOLDER_DOCUMENTS_ADDED", user_id=c.user_id, project_id=f["project_id"],
                           ip=c.ip, folder=folder_id, name=f["name"], documents=added)
        return {**_detail(c, conn, folder_id), "added": added}


@router.delete("/share-folders/{folder_id}/documents/{document_id}", status_code=204)
def remove_document(folder_id: uuid.UUID, document_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """Toglie il collegamento: il documento non si tocca."""
    with c.tx() as conn:
        f = _folder(conn, folder_id)
        _mine(c, f)
        if not conn.execute("DELETE FROM cde.share_folder_items WHERE folder_id = %s AND document_id = %s",
                            [folder_id, document_id]).rowcount:
            raise not_found("Documento nella cartella")
        conn.execute("UPDATE cde.share_folders SET updated_at = now() WHERE id = %s", [folder_id])
        security_event(conn, "SHARE_FOLDER_DOCUMENT_REMOVED", user_id=c.user_id, project_id=f["project_id"],
                       ip=c.ip, folder=folder_id, name=f["name"], document=document_id)
    return Response(status_code=204)


@router.get("/documents/{document_id}/share-folders")
def document_folders(document_id: uuid.UUID, c: Ctx = Depends(ctx)):
    """In quali delle mie cartelle condivise è collegato il documento (spunte del dialogo "Condividi con un link")."""
    with c.tx() as conn:
        rows = conn.execute("SELECT folder_id FROM cde.share_folder_items i JOIN cde.share_folders f ON f.id = i.folder_id "
                            "WHERE i.document_id = %s AND f.created_by = %s", [document_id, c.user_id]).fetchall()
    return {"folder_ids": [r["folder_id"] for r in rows]}


# ---------------------------------------------------------------- link pubblico (senza account)
public = APIRouter(prefix="/public/share", tags=["share-public"])

# Da guardare nel browser senza scaricare: PDF (con il visualizzatore PDF.js della pagina) e immagini. Mai HTML,
# SVG o altro che il browser eseguirebbe: quelli si scaricano soltanto.
VIEWABLE = {".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
            ".gif": "image/gif", ".webp": "image/webp"}
CHUNK = 1024 * 1024


def _view_type(filename: str) -> str | None:
    name = filename.lower()
    return next((t for ext, t in VIEWABLE.items() if name.endswith(ext)), None)


def _ip(svc: Services, request: Request) -> str | None:
    """IP di chi apre il link. Dal tunnel (Cloudflare) l'IP vero è nell'header indicato da
    ``share_client_ip_header``; senza, quello di sempre (``client_ip``)."""
    header = svc.settings.share_client_ip_header
    if header and (value := request.headers.get(header, "").split(",")[0].strip()):
        try:
            return str(ipaddress.ip_address(value))
        except ValueError:
            pass
    return client_ip(request)


def _open_link(svc: Services, request: Request, token: str) -> dict:
    """La cartella del link, se vale. Si conta ogni richiesta per IP: il segreto è lungo, ma niente tentativi a
    raffica né download a ripetizione da uno stesso indirizzo."""
    if not svc.limiter.hit(PUBLIC_RATE, "share-public", _ip(svc, request) or "-"):
        raise ApiError(429, "rate_limited", "Troppe richieste: riprovare tra un minuto", {"Retry-After": "60"})
    if not TOKEN_RE.match(token):
        raise ApiError(404, "link_not_found", "Link non valido: controllare di averlo copiato per intero")
    with svc.db.app_tx(None) as conn:
        f = conn.execute("SELECT * FROM cde.share_link_resolve(%s)", [_hash(token)]).fetchone()
    if f is None:
        raise ApiError(404, "link_not_found", "Link non valido: controllare di averlo copiato per intero")
    if not f["link_enabled"]:
        raise ApiError(410, "link_disabled", "Link disattivato da chi l'ha condiviso")
    if f["expires_at"] is not None and f["expires_at"] <= datetime.now(UTC):
        raise ApiError(410, "link_expired", "Link scaduto: chiedere un link nuovo a chi l'ha condiviso")
    if not f["owner_active"]:
        raise ApiError(410, "link_owner_inactive", "Link non più valido: chiedere un link nuovo")
    return f


def _cookie_path(svc: Services, token: str) -> str:
    return f"{svc.settings.public_api_prefix.rstrip('/')}/public/share/{token}"


def _check_pass(svc: Services, request: Request, f: dict) -> None:
    """Link con password: serve il permesso dato da /unlock (cookie del solo link, 12 ore, per quella password)."""
    if not f["password_hash"]:
        return
    try:
        folder_id, pv = svc.tokens.share_pass(request.cookies.get(PASS_COOKIE, ""))
    except jwt.InvalidTokenError:
        folder_id, pv = None, ""
    if folder_id != f["id"] or pv != _pv(f["password_hash"]):
        raise ApiError(401, "password_required", "Per aprire questo link serve la password")


class UnlockIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)


def _owner_ok(conn, f: dict) -> dict:
    """Chi ha creato la cartella è ancora nella commessa: altrimenti il link non vale più."""
    project = conn.execute(
        """SELECT p.code, p.name, cde.is_project_member(cde.current_app_user(), p.id) AS member,
                  u.first_name || ' ' || u.last_name AS owner_name, o.legal_name AS owner_org, o.code AS owner_org_code
           FROM cde.projects p, cde.users u JOIN cde.organizations o ON o.id = u.organization_id
           WHERE p.id = %s AND u.id = %s""", [f["project_id"], f["created_by"]]).fetchone()
    if project is None or not project["member"]:
        raise ApiError(410, "link_owner_inactive", "Link non più valido: chiedere un link nuovo")
    return project


def _public_file(it: dict) -> dict:
    return {"id": it["document_id"], "title": it["title"], "identifier": it["identifier"], "revision": it["revision"],
            "state": it["state"], "date": it["revision_at"], "filename": it["filename"], "size_bytes": it["size_bytes"],
            "viewable": _view_type(it["filename"] or "") is not None}


def _ua(request: Request) -> str:
    return request.headers.get("user-agent", "")[:300]


@public.post("/{token}/unlock")
def unlock(token: str, body: UnlockIn, request: Request, response: Response, svc: Services = Depends(services)):
    """Password del link giusta: cookie con il permesso, valido 12 ore e solo sul percorso di questo link."""
    ip = _ip(svc, request) or "-"
    if not svc.limiter.hit(UNLOCK_RATE_IP, "share-unlock", ip):
        raise ApiError(429, "rate_limited", "Troppi tentativi: riprovare tra un minuto", {"Retry-After": "60"})
    f = _open_link(svc, request, token)
    if not f["password_hash"]:
        return {"ok": True}
    if not svc.limiter.hit(UNLOCK_RATE_FOLDER, "share-unlock-folder", str(f["id"])):
        raise ApiError(429, "rate_limited", "Troppi tentativi su questo link: riprovare più tardi", {"Retry-After": "600"})
    try:
        ph.verify(f["password_hash"], body.password)
    except (VerificationError, InvalidHashError):
        with svc.db.app_tx(f["created_by"]) as conn:
            security_event(conn, "SHARE_LINK_PASSWORD_WRONG", project_id=f["project_id"], ip=_ip(svc, request),
                           user_agent=_ua(request), folder=f["id"], name=f["name"], owner=f["created_by"])
        raise ApiError(401, "password_wrong", "Password sbagliata") from None
    response.set_cookie(PASS_COOKIE, svc.tokens.issue_share_pass(f["id"], _pv(f["password_hash"]), PASS_TTL),
                        max_age=PASS_TTL, httponly=True, secure=svc.settings.cookie_secure, samesite="strict",
                        path=_cookie_path(svc, token))
    return {"ok": True}


@public.get("/{token}")
def public_folder(token: str, request: Request, svc: Services = Depends(services)):
    f = _open_link(svc, request, token)
    _check_pass(svc, request, f)
    with svc.db.app_tx(f["created_by"]) as conn:
        p = _owner_ok(conn, f)
        files = [_public_file(i) for i in _items(conn, f["id"]) if i["available"]]
        security_event(conn, "SHARE_LINK_OPENED", project_id=f["project_id"], ip=_ip(svc, request),
                       user_agent=_ua(request), folder=f["id"], name=f["name"], owner=f["created_by"])
    return {"name": f["name"], "note": f["note"], "expires_at": f["expires_at"],
            "project": {"code": p["code"], "name": p["name"]},
            "shared_by": {"name": p["owner_name"], "organization": p["owner_org"]},
            "files": files, "total_bytes": sum(x["size_bytes"] or 0 for x in files)}


def _footer_who(f: dict, p: dict, when: datetime, ip: str) -> str:
    return (f"Scaricato dal link \"{f['name']}\" di {p['owner_name']} - {p['owner_org_code']} - "
            f"{when:%d/%m/%Y %H:%M} UTC - IP {ip}")


@public.get("/{token}/files/{document_id}")
def public_file(token: str, document_id: uuid.UUID, request: Request, view: bool = False,
                svc: Services = Depends(services)):
    """Un file del link, sempre passato dall'API: chi è fuori dall'ufficio raggiunge solo l'indirizzo del link, non
    l'archivio dei file (MinIO). ``view=true``: PDF e immagini da guardare nel browser; gli altri formati si
    scaricano comunque. PDF negli stati con la filigrana: timbrati. Una busta .p7m si scarica integra (valore legale)."""
    f = _open_link(svc, request, token)
    _check_pass(svc, request, f)
    ip = _ip(svc, request) or "n/d"
    settings = svc.settings
    with svc.db.app_tx(f["created_by"]) as conn:
        p = _owner_ok(conn, f)
        item = next((i for i in _items(conn, f["id"]) if i["document_id"] == document_id), None)
        if item is None or not item["available"]:
            raise ApiError(404, "file_not_available", "File non disponibile in questa cartella")
        rev = _downloadable(conn, item["revision_id"])
        wm = _watermarked(conn, rev)
        if wm and firma.e_p7m(rev["original_filename"]):
            busta = contenuto_p7m(conn, rev)            # si timbra il PDF contenuto (ADR-55)
            _firma_pronta(busta)
            rev = {**rev, "storage_key": busta["storage_key"], "storage_version_id": busta["storage_version_id"],
                   "size_bytes": busta["size_bytes"], "original_filename": nome_interno(rev, busta)}
        if wm and rev["size_bytes"] > settings.watermark_max_bytes:
            raise _too_large(settings, rev)
        inline = _view_type(rev["original_filename"]) if view else None
        security_event(conn, "SHARE_LINK_VIEW" if inline else "SHARE_LINK_DOWNLOAD", project_id=f["project_id"],
                       ip=_ip(svc, request), user_agent=_ua(request), folder=f["id"], name=f["name"],
                       owner=f["created_by"], revision=rev["id"], watermark=wm is not None)
        conn.execute("SELECT cde.share_link_count(%s, 1)", [f["id"]])
        conn.execute("SELECT cde.share_link_notify(%s, %s)", [f["id"], (
            f"{'Aperto' if inline else 'Scaricato'} «{item['title']}» il {datetime.now(UTC):%d/%m/%Y %H:%M} UTC "
            f"da IP {ip}.")])
    headers = {"Content-Disposition": f"{'inline' if inline else 'attachment'}; "
                                      f"filename*=UTF-8''{quote(rev['original_filename'])}",
               "Cache-Control": "private, no-store"}
    if wm is None:
        headers["Content-Length"] = str(rev["size_bytes"])
        return StreamingResponse(svc.storage.iter_object(rev["storage_key"], rev["storage_version_id"], CHUNK),
                                 media_type=inline or "application/octet-stream", headers=headers)
    when = datetime.now(UTC)
    data = b"".join(svc.storage.iter_object(rev["storage_key"], rev["storage_version_id"]))
    footer = [_footer_who(f, p, when, ip),
              f"{rev['identifier']} rev. {rev['revision_code']} - stato {rev['state']}" + (f" - {wm.text}" if wm.text else "")]
    try:
        body = stamp(data, f"{p['owner_name']} - {p['owner_org_code']} - {when:%d/%m/%Y}", footer)
    except WatermarkError as exc:
        raise ApiError(422, "watermark_failed", str(exc)) from None
    return Response(body, media_type="application/pdf", headers=headers)


@public.get("/{token}/zip")
def public_zip(token: str, request: Request, svc: Services = Depends(services)):
    """Tutti i file disponibili del link in uno ZIP, con elenco.csv (identificativi, revisioni, impronte)."""
    f = _open_link(svc, request, token)
    _check_pass(svc, request, f)
    ip = _ip(svc, request) or "n/d"
    settings = svc.settings
    with svc.db.app_tx(f["created_by"]) as conn:
        p = _owner_ok(conn, f)
        items = []
        for it in _items(conn, f["id"]):
            if it["available"]:
                rev = _downloadable(conn, it["revision_id"])
                items.append((rev, _watermarked(conn, rev)))
        if not items:
            raise ApiError(404, "empty", "Nessun file da scaricare in questa cartella")
        total = sum(r["size_bytes"] for r, _ in items)
        if total > settings.zip_max_bytes:
            raise ApiError(413, "zip_too_large", "Troppi dati per un solo ZIP: scaricare i file uno alla volta")
        if any(wm and r["size_bytes"] > settings.watermark_max_bytes for r, wm in items):
            raise ApiError(413, "watermark_too_large", "Un PDF è troppo grande per lo ZIP: scaricarlo da solo")
        meta = revision_meta(conn, [r["id"] for r, _ in items])
        security_event(conn, "SHARE_LINK_ZIP", project_id=f["project_id"], ip=_ip(svc, request),
                       user_agent=_ua(request), folder=f["id"], name=f["name"],
                       owner=f["created_by"], revisions=[str(r["id"]) for r, _ in items], files=len(items), bytes=total)
        conn.execute("SELECT cde.share_link_count(%s, %s)", [f["id"], len(items)])
        conn.execute("SELECT cde.share_link_notify(%s, %s)", [f["id"], (
            f"Scaricati tutti i file ({len(items)}) in uno ZIP il {datetime.now(UTC):%d/%m/%Y %H:%M} UTC da IP {ip}.")])
    when = datetime.now(UTC)
    chunks = zip_chunks(svc.storage, items, meta, when, lambda: _footer_who(f, p, when, ip),
                        f"{p['owner_name']} - {p['owner_org_code']} - {when:%d/%m/%Y}")
    safe = re.sub(r"[^\w\-]+", "-", f["name"]).strip("-")[:60] or "file"
    filename = f"{p['code']}-{safe}-{when:%Y%m%d}.zip"
    return StreamingResponse(chunks, media_type="application/zip", headers={
        "Content-Disposition": f"attachment; filename=\"{filename.encode('ascii', 'ignore').decode()}\"; "
                               f"filename*=UTF-8''{quote(filename)}",
        "Cache-Control": "private, no-store"})
