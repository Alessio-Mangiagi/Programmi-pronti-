# "><(((º> sabusabu <º)))><"
"""Worker asincrono (Procrastinate su PostgreSQL, ruolo cde_worker).

Pipeline post-upload (G15): lettura in streaming dell'oggetto S3 → SHA-256 confrontato con quello
dichiarato → antivirus → tipo MIME reale. Esito su cde.file_objects; file non conformi in quarantena
(download bloccato dal DB, oggetto S3 marcato con tag).

Dopo la verifica: testo per la ricerca (ADR-26) e, per gli IFC pesanti, il derivato .glb per il viewer (ADR-31);
per i disegni CAD l'SVG (ADR-41); per le buste firmate .p7m il documento contenuto e la verifica della firma (ADR-55).

Avvio: ``cde worker``.
"""
from __future__ import annotations

import contextlib
import hashlib
import logging
import mimetypes
import tempfile
import threading
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from uuid import UUID

import filetype
import procrastinate
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import ocr as ocr_mod
from . import textextract
from .anchoring import publish_pending
from .config import Settings, get_settings
from .events import security_event
from .mail import build_mailer
from .notifier import send_daily_digests, send_notification_email, send_team_task_digests
from .scanner import build_scanner
from .storage import Storage

log = logging.getLogger("cde.worker")


@dataclass
class VerifyOutcome:
    status: str
    sha256_ok: bool | None
    detail: str


class _Tap:
    """Calcola l'hash e conserva l'intestazione mentre lo scanner consuma lo stream."""

    def __init__(self, chunks: Iterable[bytes]):
        self._chunks = iter(chunks)
        self.hasher = hashlib.sha256()
        self.head = b""
        self.size = 0
        self.exhausted = False

    def __iter__(self) -> Iterator[bytes]:
        for chunk in self._chunks:
            self.hasher.update(chunk)
            self.size += len(chunk)
            if len(self.head) < 8192:
                self.head += chunk[: 8192 - len(self.head)]
            yield chunk
        self.exhausted = True

    def drain(self) -> None:
        for _ in self:
            pass


GRANDE = 200 * 1024 ** 2
_GRANDI = threading.Lock()


def verify_file(conn: psycopg.Connection, storage: Storage, scanner, file_id: UUID, *,
                derivative_min_bytes: int | None = None, ocr: ocr_mod.OcrConfig | None = None,
                dwg_converter: str | None = None, cad: bool = True, firma: dict | None = None) -> VerifyOutcome | None:
    """Idempotente: un file già verificato viene ignorato. Nessun lock tenuto durante la scansione.
    Con ``derivative_min_bytes`` un IFC verificato di almeno quella dimensione riceve subito il derivato .glb.
    Con ``cad`` (default) un DWG/DXF verificato riceve subito il derivato SVG per il viewer (G44, ADR-41).
    Con ``firma`` ({"rete": bool, "max_bytes": int}) una busta .p7m verificata viene aperta subito: documento
    contenuto nel derivato P7M e rapporto della verifica della firma (ADR-55)."""
    f = conn.execute(
        "SELECT id, project_id, storage_key, storage_version_id, size_bytes, content_type, sha256, scan_status "
        "FROM cde.file_objects WHERE id = %s", [file_id],
    ).fetchone()
    conn.commit()
    if f is None or f["scan_status"] != "PENDING":
        return None

    # I file grandi uno per volta: con quattro job in parallelo l'S3 emulato li terrebbe tutti in memoria insieme
    with _GRANDI if f["size_bytes"] > GRANDE else contextlib.nullcontext():
        tap = _Tap(storage.iter_object(f["storage_key"], f["storage_version_id"]))
        scan = scanner.scan(tap)
        tap.drain()  # lo scanner può fermarsi alla prima firma trovata

    kind = filetype.guess(tap.head)
    detected = kind.mime if kind else None
    sha_ok = tap.hasher.digest() == bytes(f["sha256"]) and tap.size == f["size_bytes"]
    if not scan.clean:
        outcome = VerifyOutcome("INFECTED", sha_ok, f"Antivirus: {scan.detail}")
    elif not sha_ok:
        outcome = VerifyOutcome("ERROR", False, "SHA-256 o dimensione non corrispondenti a quanto dichiarato")
    else:
        mismatch = detected and detected != f["content_type"] and not f["content_type"].startswith("application/octet")
        outcome = VerifyOutcome("CLEAN", True, f"MIME rilevato: {detected}" + (" (diverso dal dichiarato)" if mismatch else "")
                                if detected else "OK")

    with conn.transaction():
        n = conn.execute(
            """UPDATE cde.file_objects SET scan_status = %s, sha256_verified = %s, scan_detail = %s, scanned_at = now()
               WHERE id = %s AND scan_status = 'PENDING'""",
            [outcome.status, outcome.sha256_ok, outcome.detail, file_id],
        ).rowcount
        if n and outcome.status != "CLEAN":
            security_event(conn, "FILE_QUARANTINED", project_id=f["project_id"], file=file_id,
                           status=outcome.status, detail=outcome.detail)
        elif n:                                 # revisione scaricabile: avviso a chi segue il documento
            conn.execute("SELECT cde.notify_followers_of_file(%s)", [file_id])
    if n and outcome.status != "CLEAN":
        storage.tag_object(f["storage_key"], f["storage_version_id"], {"cde-quarantine": outcome.status.lower()})
    log.info("file %s → %s (%s)", file_id, outcome.status, outcome.detail)
    if n and outcome.status == "CLEAN":
        try:
            index_text(conn, storage, file_id, ocr=ocr)
        except Exception:                   # noqa: BLE001 - la ricerca non deve mai far ripetere la verifica
            conn.rollback()
            log.exception("testo del file %s non indicizzato: ci riprova il job periodico", file_id)
        if derivative_min_bytes is not None:
            with conn.transaction():
                wanted = conn.execute("SELECT cde.derivative_request(%s, %s) AS w",
                                      [file_id, derivative_min_bytes]).fetchone()["w"]
            if wanted:
                make_derivatives(conn, storage)
        if cad:
            with conn.transaction():
                wanted = conn.execute("SELECT cde.derivative_request_svg(%s) AS w", [file_id]).fetchone()["w"]
            if wanted:
                make_svg_derivatives(conn, storage, converter=dwg_converter)
        if firma is not None:
            with conn.transaction():
                wanted = conn.execute("SELECT cde.derivative_request_p7m(%s) AS w", [file_id]).fetchone()["w"]
            # PDF con la firma dentro (PAdES, migrazione 0048): si riconosce dai byte, non dal nome. Si leggono solo
            # i PDF entro il limite della firma; il derivato porterà soltanto il rapporto
            if not wanted and detected == "application/pdf" and f["size_bytes"] <= firma["max_bytes"]:
                from . import firma as firma_mod
                if firma_mod.pdf_firmato(b"".join(storage.iter_object(f["storage_key"], f["storage_version_id"]))):
                    with conn.transaction():
                        wanted = conn.execute("SELECT cde.derivative_request_firma_pdf(%s) AS w",
                                              [file_id]).fetchone()["w"]
            if wanted:
                make_p7m_derivatives(conn, storage, ocr=ocr, **firma)
    return outcome


def make_p7m_derivatives(conn: psycopg.Connection, storage: Storage, limit: int = 2, stale: str = "30 minutes", *,
                         rete: bool = True, max_bytes: int = 200 * 1024 ** 2,
                         ocr: ocr_mod.OcrConfig | None = None) -> int:
    """Buste .p7m in attesa (ADR-55): apre la busta con il motore comune (shared/firma), mette il documento
    contenuto nel derivato P7M, salva il rapporto della firma e il testo per la ricerca. Busta illeggibile, file
    troppo grande o motore assente: FAILED subito con il motivo (il caricamento resta valido, il .p7m si scarica)."""
    with conn.transaction():
        rows = conn.execute("SELECT * FROM cde.derivatives_claim_p7m(%s, %s::interval)", [limit, stale]).fetchall()
    for r in rows:
        try:
            _convert_p7m(conn, storage, r, rete=rete, max_bytes=max_bytes, ocr=ocr)
        except Exception as exc:  # noqa: BLE001 - un errore di rete o di S3 si ritenta (3 volte), gli altri no
            conn.rollback()
            log.exception("busta firmata del file %s non aperta (tentativo %s)", r["file_id"], r["attempts"])
            from . import firma as firma_mod
            definitivo = isinstance(exc, (firma_mod.FirmaNonInstallata, firma_mod.BustaIllegibile, _BustaTroppoGrande))
            rapporto = firma_mod.rapporto_errore(str(exc)) if isinstance(exc, firma_mod.BustaIllegibile) else None
            with conn.transaction():
                conn.execute("SELECT cde.derivative_done_p7m(%s, false, NULL, NULL, NULL, %s, %s, %s)",
                             [r["file_id"], f"{type(exc).__name__}: {exc}", Jsonb(rapporto) if rapporto else None,
                              definitivo])
    return len(rows)


class _BustaTroppoGrande(Exception):
    """Busta oltre CDE_FIRMA_MAX_BYTES: si scarica soltanto (aprirla vorrebbe dire leggerla tutta in memoria)."""


def _convert_p7m(conn: psycopg.Connection, storage: Storage, r: dict, *, rete: bool, max_bytes: int,
                 ocr: ocr_mod.OcrConfig | None) -> None:
    from . import firma as firma_mod

    if r["size_bytes"] > max_bytes:
        raise _BustaTroppoGrande(f"busta di {r['size_bytes'] // 1024 ** 2} MB oltre il limite di {max_bytes // 1024 ** 2} MB")
    dati = b"".join(storage.iter_object(r["storage_key"], r["storage_version_id"]))
    nome_file = r["filename"] or "documento.pdf.p7m"
    if not firma_mod.e_p7m(nome_file):
        # PDF firmato dentro (0048): nessuna copia, il derivato punta all'originale e porta il rapporto. Il testo
        # per la ricerca l'ha già estratto l'indicizzazione normale (il PDF si legge com'è)
        _, _, rapporto = firma_mod.apri(dati, nome_file, rete=rete)
        rapporto.pop("file_estratto", None)
        rapporto["verificato_il"] = datetime.now(UTC).isoformat(timespec="seconds")
        with conn.transaction():
            conn.execute("SELECT cde.derivative_done_p7m(%s, true, %s, %s, %s, %s, %s)",
                         [r["file_id"], r["storage_key"], r["storage_version_id"], r["size_bytes"],
                          rapporto.get("riepilogo"), Jsonb(rapporto)])
        log.info("PDF firmato %s verificato: %s", r["file_id"], rapporto.get("esito"))
        return
    documento = None
    if firma_mod.e_p7s(nome_file):
        # firma staccata: il documento firmato è il file con lo stesso nome senza ".p7s" nello stesso contenitore
        doc = conn.execute("SELECT * FROM cde.firma_documento_staccato(%s)", [r["file_id"]]).fetchone()
        conn.commit()
        if doc is None:
            raise firma_mod.BustaIllegibile(
                f"Firma staccata: nel contenitore manca il documento «{firma_mod.nome_contenuto(nome_file)}». "
                "Caricarlo e poi usare «Verifica di nuovo»")
        if doc["size_bytes"] > max_bytes:
            raise _BustaTroppoGrande(f"documento firmato di {doc['size_bytes'] // 1024 ** 2} MB oltre il limite")
        documento = b"".join(storage.iter_object(doc["storage_key"], doc["storage_version_id"]))
    contenuto, nome, rapporto = firma_mod.apri(dati, nome_file, documento=documento, rete=rete)
    rapporto.pop("file_estratto", None)                    # percorso temporaneo del motore: non serve a nessuno
    rapporto["verificato_il"] = datetime.now(UTC).isoformat(timespec="seconds")
    key = f"projects/{r['project_id']}/derivatives/{r['file_id']}.contenuto"
    tipo = mimetypes.guess_type(nome)[0] or "application/octet-stream"
    with tempfile.TemporaryDirectory() as tmp:
        dst = Path(tmp) / "contenuto"
        dst.write_bytes(contenuto)
        version = storage.put_file(key, str(dst), tipo)
    with conn.transaction():
        conn.execute("SELECT cde.derivative_done_p7m(%s, true, %s, %s, %s, %s, %s)",
                     [r["file_id"], key, version, len(contenuto), rapporto.get("riepilogo"), Jsonb(rapporto)])
    # testo per la ricerca dal documento contenuto: l'indicizzazione normale ha visto solo la busta (testo vuoto)
    if textextract.wants(nome) and len(contenuto) <= textextract.MAX_FILE:
        try:
            body = textextract.extract(nome, contenuto, ocr)
            with conn.transaction():
                conn.execute("SELECT cde.store_revision_text(%s, %s, %s)", [r["file_id"], body, ocr is not None])
        except Exception:                                    # noqa: BLE001 - la ricerca non blocca la firma
            conn.rollback()
            log.exception("testo del documento firmato %s non indicizzato", r["file_id"])
    log.info("busta firmata del file %s aperta: %s (%s)", r["file_id"], nome, rapporto.get("esito"))


def make_derivatives(conn: psycopg.Connection, storage: Storage, limit: int = 2, stale: str = "30 minutes") -> int:
    """Converte gli IFC in attesa di derivato (.glb). Un errore non blocca: dopo tre tentativi resta FAILED e il
    viewer apre l'IFC originale con web-ifc."""
    with conn.transaction():
        rows = conn.execute("SELECT * FROM cde.derivatives_claim(%s, %s::interval)", [limit, stale]).fetchall()
    for r in rows:
        try:
            _convert(conn, storage, r)
        except Exception as exc:  # noqa: BLE001 - IFC malformati o non supportati: il viewer usa l'originale
            conn.rollback()
            log.exception("derivato .glb del file %s non riuscito (tentativo %s)", r["file_id"], r["attempts"])
            with conn.transaction():
                conn.execute("SELECT cde.derivative_done(%s, false, NULL, NULL, NULL, %s)",
                             [r["file_id"], f"{type(exc).__name__}: {exc}"])
    return len(rows)


def make_svg_derivatives(conn: psycopg.Connection, storage: Storage, limit: int = 2, stale: str = "30 minutes",
                         converter: str | None = None) -> int:
    """Disegni CAD in attesa di derivato SVG (G44, ADR-41): DWG → DXF (ODA File Converter) → SVG (ezdxf). Un errore
    non blocca: dopo tre tentativi resta FAILED e il viewer propone il download; se manca ODA il motivo lo dice."""
    with conn.transaction():
        rows = conn.execute("SELECT * FROM cde.derivatives_claim_svg(%s, %s::interval)", [limit, stale]).fetchall()
    for r in rows:
        try:
            _convert_svg(conn, storage, r, converter)
        except Exception as exc:  # noqa: BLE001 - DWG protetti, DXF rotti o ODA assente: si registra il motivo
            conn.rollback()
            log.exception("derivato SVG del file %s non riuscito (tentativo %s)", r["file_id"], r["attempts"])
            # senza ODA File Converter ritentare non serve: FAILED subito, cosi' il viewer mostra il motivo e il
            # download invece di "in preparazione" per tre giri del job (UAT U45, migrazione 0037)
            # idem per un disegno oltre i limiti del viewer: rifarlo darebbe lo stesso esito (M8)
            from .dxf2svg import DisegnoTroppoGrande, DwgConverterMissing
            definitivo = isinstance(exc, (DwgConverterMissing, DisegnoTroppoGrande))
            with conn.transaction():
                conn.execute("SELECT cde.derivative_done_svg(%s, false, NULL, NULL, NULL, %s, NULL, %s)",
                             [r["file_id"], f"{type(exc).__name__}: {exc}", definitivo])
    return len(rows)


def _convert_svg(conn: psycopg.Connection, storage: Storage, r: dict, converter: str | None) -> None:
    """DWG/DXF → SVG con un gruppo per layer; l'elenco dei layer finisce in ``parts`` per il viewer."""
    from . import dxf2svg

    ext = ".dwg" if (r["filename"] or "").lower().endswith(".dwg") else ".dxf"
    key = f"projects/{r['project_id']}/derivatives/{r['file_id']}.svg"
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = Path(tmp) / f"disegno{ext}", Path(tmp) / "disegno.svg"
        with src.open("wb") as out:
            for chunk in storage.iter_object(r["storage_key"], r["storage_version_id"]):
                out.write(chunk)
        result = dxf2svg.convert(src, dst, converter=converter)
        version = storage.put_file(key, str(dst), "image/svg+xml")
    detail = f"{result.entities} entità, {len(result.layers)} layer, unità {result.units or 'n.d.'}"
    with conn.transaction():
        conn.execute("SELECT cde.derivative_done_svg(%s, true, %s, %s, %s, %s, %s)",
                     [r["file_id"], key, version, result.size_bytes, detail, Jsonb(result.layers_json())])
    log.info("derivato SVG del file %s: %s, %s byte", r["file_id"], detail, result.size_bytes)


def split_derivatives(conn: psycopg.Connection, storage: Storage, limit: int = 1) -> int:
    """Derivati in un solo file (fatti prima della divisione per piano) rifatti divisi per piano (ADR-40). Se la
    conversione non riesce resta il derivato intero: il tentativo è contato, dopo tre il file resta com'è."""
    with conn.transaction():
        rows = conn.execute("SELECT * FROM cde.derivatives_split_claim(%s)", [limit]).fetchall()
    done = 0
    for r in rows:
        try:
            _convert(conn, storage, r)
            done += 1
        except Exception:  # noqa: BLE001 - il derivato intero continua a valere
            conn.rollback()
            log.exception("divisione per piano del derivato del file %s non riuscita (tentativo %s)",
                          r["file_id"], r["attempts"])
    return done


def _convert(conn: psycopg.Connection, storage: Storage, r: dict) -> None:
    """IFC → indice .glb (albero e proprietà) + un .glb per piano, poi derivato pronto."""
    from . import ifc2glb

    base = f"projects/{r['project_id']}/derivatives/{r['file_id']}"
    key = f"{base}.glb"
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = Path(tmp) / "modello.ifc", Path(tmp) / "modello.glb"
        with src.open("wb") as out:
            for chunk in storage.iter_object(r["storage_key"], r["storage_version_id"]):
                out.write(chunk)
        result = ifc2glb.convert(src, dst, parts_dir=Path(tmp) / "piani")
        parts = []
        for k, part in enumerate(result.parts):
            part_key = f"{base}/{k}.glb"
            parts.append({"name": part.name, "key": part_key, "size_bytes": part.size_bytes,
                          "elements": part.elements,
                          "version": storage.put_file(part_key, str(part.path), "model/gltf-binary")})
        version = storage.put_file(key, str(dst), "model/gltf-binary")
    detail = f"{result.elements} elementi, {result.triangles} triangoli, {len(parts)} piani"
    with conn.transaction():
        conn.execute("SELECT cde.derivative_done(%s, true, %s, %s, %s, %s, %s)",
                     [r["file_id"], key, version, result.size_bytes, detail, Jsonb(parts)])
    log.info("derivato .glb del file %s: %s, %s byte", r["file_id"], detail, result.size_bytes)


def index_text(conn: psycopg.Connection, storage: Storage, file_id: UUID | None = None, limit: int = 20,
               ocr: ocr_mod.OcrConfig | None = None) -> int:
    """Testo per la ricerca nel contenuto: un file appena verificato, oppure quelli ancora senza testo."""
    if file_id:
        rows = conn.execute("SELECT * FROM cde.text_extraction_file(%s)", [file_id]).fetchall()
    else:
        conn.execute("SELECT cde.text_copy_siblings()")       # revisioni condivise/pubblicate: stesso file
        rows = conn.execute("SELECT * FROM cde.text_extraction_pending(%s)", [limit]).fetchall()
    conn.commit()
    return _store_text(conn, storage, rows, ocr)


def reocr_text(conn: psycopg.Connection, storage: Storage, limit: int = 10,
               ocr: ocr_mod.OcrConfig | None = None) -> int:
    """PDF indicizzati prima dell'OCR (o con Tesseract assente): si rileggono con l'OCR, pochi per giro (ADR-34)."""
    if ocr is None:
        return 0
    rows = conn.execute("SELECT * FROM cde.text_ocr_pending(%s)", [limit]).fetchall()
    conn.commit()
    done = 0
    for r in rows:
        try:
            done += _store_text(conn, storage, [r], ocr)
        except Exception:                     # noqa: BLE001 - un file illeggibile non blocca gli altri
            conn.rollback()
            log.exception("ri-OCR del file %s non riuscito: riprova più tardi", r["file_id"])
            with conn.transaction():
                conn.execute("SELECT cde.text_ocr_later(%s)", [r["file_id"]])
    return done


def _store_text(conn: psycopg.Connection, storage: Storage, rows: list, ocr: ocr_mod.OcrConfig | None) -> int:
    for r in rows:
        body = ""
        if textextract.wants(r["filename"]) and r["size_bytes"] <= textextract.MAX_FILE:
            data = b"".join(storage.iter_object(r["storage_key"], r["storage_version_id"]))
            body = textextract.extract(r["filename"], data, ocr)
        with conn.transaction():              # ocr_at: letto con l'OCR attivo, il ri-OCR non lo riprende
            conn.execute("SELECT cde.store_revision_text(%s, %s, %s)", [r["file_id"], body, ocr is not None])
    return len(rows)


# ---------------------------------------------------------------------
# Applicazione Procrastinate
# ---------------------------------------------------------------------
@lru_cache
def _runtime(settings: Settings | None = None):
    settings = settings or get_settings()
    return Storage(settings), build_scanner(settings), settings, build_mailer(settings)


# conninfo letto all'import: `cde worker` imposta l'ambiente prima di importare il modulo
app = procrastinate.App(connector=procrastinate.PsycopgConnector(conninfo=get_settings().database_url_worker))


@app.task(name="cde.verify_file", queue="default",
          retry=procrastinate.RetryStrategy(max_attempts=5, exponential_wait=10))
def verify_file_task(file_id: str) -> None:
    storage, scanner, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        verify_file(conn, storage, scanner, UUID(file_id), derivative_min_bytes=settings.ifc_derivative_min_bytes,
                    dwg_converter=settings.dwg_converter_cmd,
                    ocr=ocr_mod.config_from(settings), firma=_firma(settings))


MAX_RIPRESE = 5              # oltre, il file stesso fa cadere il worker: si smette di riprovarlo


async def riprendi_verifiche(job_manager) -> int:
    """Rimette in coda le verifiche rimaste ``doing`` per un worker caduto (crash, PC spento): Procrastinate non lo
    fa da solo e quei file resterebbero PENDING, cioè non scaricabili, per sempre. Solo ``cde.verify_file``, che si
    può ripetere senza effetti doppi; le email no, e i job periodici ripartono comunque. Torna quante ne riprende."""
    n = 0
    for job in list(await job_manager.get_stalled_jobs(task_name="cde.verify_file")):
        if job.attempts >= MAX_RIPRESE:
            log.error("verifica %s interrotta %s volte: abbandonata (%s)", job.id, job.attempts, job.task_kwargs)
            await job_manager.finish_job(job, procrastinate.jobs.Status.FAILED, delete_job=False)
            continue
        await job_manager.retry_job(job)
        n += 1
    if n:
        log.warning("%s verifiche interrotte rimesse in coda", n)
    return n


@app.periodic(cron="* * * * *", periodic_id="riprendi-verifiche")
@app.task(name="cde.riprendi_verifiche", queue="default", pass_context=True)
async def riprendi_verifiche_task(context, timestamp: int) -> None:
    await riprendi_verifiche(context.app.job_manager)


def _firma(settings: Settings) -> dict:
    """Parametri dell'apertura delle buste .p7m (ADR-55) dalle impostazioni."""
    return {"rete": settings.firma_rete, "max_bytes": settings.firma_max_bytes}


def run_worker() -> None:  # pragma: no cover - processo di lunga durata
    import asyncio
    import sys

    logging.basicConfig(level=logging.INFO)
    in_main_thread = threading.current_thread() is threading.main_thread()

    async def main() -> None:
        async with app.open_async():
            await app.run_worker_async(queues=["default"], concurrency=4,
                                       install_signal_handlers=in_main_thread)

    # psycopg async su Windows richiede il selector loop (il Proactor non è supportato)
    factory = asyncio.SelectorEventLoop if sys.platform == "win32" else None
    with asyncio.Runner(loop_factory=factory) as runner:
        runner.run(main())


@app.task(name="cde.notify_state_changed", queue="default",
          retry=procrastinate.RetryStrategy(max_attempts=5, exponential_wait=10))
def notify_state_changed(document_id: str, revision_id: str, to_state: str) -> None:
    """Evento revision.state_changed (outbox): avviso a chi segue il documento e vede la nuova revisione."""
    _, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, autocommit=True) as conn:
        conn.execute("SELECT cde.text_copy_siblings(%s)", [document_id])   # la nuova revisione si trova subito
        n = conn.execute("SELECT cde.notify_followers_of_transition(%s, %s)", [revision_id, to_state]).fetchone()[0]
    log.info("documento %s: revisione %s → %s, %s follower avvisati", document_id, revision_id, to_state, n)


@app.task(name="cde.send_notification_email", queue="default",
          retry=procrastinate.RetryStrategy(max_attempts=8, exponential_wait=15))
def send_notification_email_task(notification_id: int) -> None:
    _, _, settings, mailer = _runtime()
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        send_notification_email(conn, mailer, settings.web_base_url, notification_id)


@app.periodic(cron="*/10 * * * *", periodic_id="text-index")
@app.task(name="cde.index_text", queue="default")
def index_text_task(timestamp: int) -> None:
    """Recupera il testo dei file verificati che ne sono ancora senza (caricamenti precedenti, job persi) e rilegge
    con l'OCR i PDF indicizzati senza."""
    storage, _, settings, _ = _runtime()
    ocr = ocr_mod.config_from(settings)
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        n = index_text(conn, storage, limit=50, ocr=ocr)
        again = reocr_text(conn, storage, limit=10, ocr=ocr)
    if n or again:
        log.info("testo indicizzato per %s file, %s PDF riletti con l'OCR", n, again)


@app.periodic(cron="*/5 * * * *", periodic_id="ifc-derivatives")
@app.task(name="cde.ifc_derivatives", queue="default")
def ifc_derivatives_task(timestamp: int) -> None:
    """Riprende i derivati .glb rimasti in attesa (worker fermato durante la conversione, errori temporanei) e divide
    per piano quelli in un solo file, uno per giro. Stesso giro per gli SVG dei disegni e le buste .p7m: quelle
    fermate perché il motore della firma mancava ripartono appena il motore c'è (ADR-55)."""
    from . import firma as firma_mod

    storage, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        make_derivatives(conn, storage, limit=4)
        make_svg_derivatives(conn, storage, limit=4, converter=settings.dwg_converter_cmd)
        if firma_mod.motore_installato():
            with conn.transaction():
                conn.execute("SELECT cde.derivatives_retry_p7m_motore()")
        make_p7m_derivatives(conn, storage, limit=4, ocr=ocr_mod.config_from(settings), **_firma(settings))
        split_derivatives(conn, storage, limit=1)


@app.periodic(cron="*/15 * * * *", periodic_id="deadlines")
@app.task(name="cde.check_deadlines", queue="default")
def check_deadlines(timestamp: int) -> None:
    """Promemoria −48h/−24h, scadenze superate ed escalation ai responsabili, ripetuta ogni
    deadline_escalation_repeat_hours finché il compito resta aperto (task e RFI; migrazione 0036). Nello stesso
    giro i task fra le persone (0047, ADR-59): "scade oggi/domani" e "in ritardo", una volta sola."""
    _, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, autocommit=True) as conn:
        n = conn.execute("SELECT cde.process_deadlines(to_timestamp(%s), %s)",
                         [timestamp, settings.deadline_escalation_repeat_hours]).fetchone()[0]
        squadra = conn.execute("SELECT cde.team_task_deadlines(to_timestamp(%s))", [timestamp]).fetchone()[0]
    log.info("scadenze elaborate: %s notifiche, %s task fra persone", n, squadra)


@app.periodic(cron="* * * * *", periodic_id="audit-seal")
@app.task(name="cde.audit_seal", queue="default")
def audit_seal(timestamp: int) -> None:
    """Sigilla nella hash chain gli eventi del registro non ancora sigillati."""
    _, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, autocommit=True) as conn:
        n = conn.execute("SELECT cde.audit_seal()").fetchone()[0]
    if n:
        log.info("registro: %s eventi sigillati", n)


@app.periodic(cron="5 0 * * *", periodic_id="audit-anchor")
@app.task(name="cde.audit_anchor", queue="default")
def audit_anchor(timestamp: int) -> None:
    """Ancora giornaliera dell'hash di testa della catena (giorno UTC appena concluso)."""
    _, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, autocommit=True) as conn:
        seq = conn.execute("SELECT cde.audit_anchor((to_timestamp(%s) AT TIME ZONE 'UTC')::date - 1)",
                           [timestamp]).fetchone()[0]
    log.info("registro: ancora giornaliera fino all'evento %s", seq)
    audit_publish_anchors(timestamp)


@app.periodic(cron="15 * * * *", periodic_id="audit-publish-anchors")
@app.task(name="cde.audit_publish_anchors", queue="default")
def audit_publish_anchors(timestamp: int) -> None:
    """Copia le ancore su S3 WORM con marca temporale; ritenta ogni ora quelle rimaste indietro (es. TSA giù)."""
    storage, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        n = publish_pending(conn, storage, settings)
    if n:
        log.info("registro: %s ancore pubblicate su S3", n)


@app.periodic(cron="20 * * * *", periodic_id="audit-verify")
@app.task(name="cde.audit_verify", queue="default")
def audit_verify(timestamp: int) -> None:
    """Verifica completa della hash chain del registro e salvataggio dell'esito (migrazione 0040).

    Revisione di sicurezza del 03/11/2026, B4: la verifica di tutta la catena (tutti i tenant) si fa qui, una
    volta l'ora, e non più a ogni GET /audit/verify o export: l'API legge l'esito e controlla solo gli eventi
    arrivati dopo. Una manomissione di un evento vecchio emerge al giro successivo."""
    _, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, autocommit=True, row_factory=dict_row) as conn:
        conn.execute("SELECT cde.audit_verify_full()")
        row = conn.execute("SELECT * FROM cde.audit_verify_latest()").fetchone()
    if row and row["first_broken_seq"] is not None:
        log.error("registro: hash chain ALTERATA dall'evento %s", row["first_broken_seq"])
    elif row:
        log.info("registro: catena integra fino all'evento %s", row["head_seq"])


@app.periodic(cron="40 2 * * *", periodic_id="naming-reservations-expiry")
@app.task(name="cde.naming_release_expired", queue="default")
def naming_release_expired(timestamp: int) -> None:
    """Rilascia le prenotazioni di identificativi scadute (auto_number.reservation_days della commessa)."""
    _, _, settings, _ = _runtime()
    with psycopg.connect(settings.database_url_worker, autocommit=True) as conn:
        n = conn.execute("SELECT cde.naming_release_expired(to_timestamp(%s))", [timestamp]).fetchone()[0]
    if n:
        log.info("naming: %s prenotazioni scadute rilasciate", n)


@app.periodic(cron="0 7 * * *", periodic_id="daily-digest")
@app.task(name="cde.daily_digest", queue="default")
def daily_digest(timestamp: int) -> None:
    _, _, settings, mailer = _runtime()
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        n = send_daily_digests(conn, mailer, settings.web_base_url)
    log.info("digest inviati: %s", n)


@app.periodic(cron="10 7 * * 1-5", periodic_id="team-task-digest")
@app.task(name="cde.team_task_digest", queue="default")
def team_task_digest(timestamp: int) -> None:
    """Riepilogo del mattino (giorni feriali) a chi ha assegnato task: stato e movimenti dall'ultimo riepilogo,
    quindi il lunedì anche il fine settimana (ADR-59)."""
    _, _, settings, mailer = _runtime()
    with psycopg.connect(settings.database_url_worker, row_factory=dict_row) as conn:
        n = send_team_task_digests(conn, mailer, settings.web_base_url)
    log.info("riepiloghi dei task assegnati inviati: %s", n)
