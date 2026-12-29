# "><(((º> sabusabu <º)))><"
"""OCR dei PDF scansionati (ADR-33): le pagine senza testo si leggono con Tesseract, quelle con testo no; il testo
letto entra nella ricerca nel contenuto e in "Citato in" (anche con lo zero letto come O). Senza Tesseract nel
sistema i test che lo usano si saltano (la CI lo installa)."""
from __future__ import annotations

import asyncio
import subprocess
import sys

import procrastinate
import psycopg
import pytest
from psycopg.rows import dict_row
from test_api_documents import as_user, upload  # noqa: F401 - fixture

from cde_api import ocr, textextract
from cde_api.modules.bim import _ocr_variant
from cde_api.scanner import EicarScanner
from cde_api.tooling.demo_content import drawing_pdf, scanned_pdf
from cde_api.worker import MAX_RIPRESE, reocr_text, riprendi_verifiche, verify_file

TESSERACT = ocr.find_tesseract()
needs_tesseract = pytest.mark.skipif(TESSERACT is None, reason="Tesseract non installato")
LINES = ["Si rileva una fessura sul Muro perimetrale sud P0 vicino al pilastro.", "Il Solaio P1 risulta completato."]


def test_pdf_scansionato_senza_ocr_non_ha_testo():
    assert textextract.extract("verbale.pdf", scanned_pdf(1, "Verbale", LINES)) == ""


@needs_tesseract
def test_ocr_legge_le_pagine_scansionate():
    text = textextract.extract("verbale.pdf", scanned_pdf(1, "Verbale di sopralluogo", LINES), ocr.OcrConfig(TESSERACT))
    assert "fessura" in text and "Solaio P1" in text and "sopralluogo" in text


def test_solo_le_pagine_senza_testo(monkeypatch):
    asked: list[list[int]] = []

    def fake(data, pages, config):
        asked.append(pages)
        return {i: "testo letto" for i in pages}

    monkeypatch.setattr(textextract, "read_pages", fake)
    vector = drawing_pdf(3, "Pianta", "PRJ01-DES-ZZ-00-DR-A-0001", "P01")
    assert "Pianta" in textextract.extract("p.pdf", vector, ocr.OcrConfig("tesseract"))
    assert asked == []                                          # PDF vettoriale: niente OCR
    assert textextract.extract("s.pdf", scanned_pdf(2, "X", LINES), ocr.OcrConfig("tesseract")) == "testo letto"
    assert asked == [[0]]


def test_ocr_non_riuscito_non_perde_il_testo(monkeypatch):
    def broken(*_a, **_k):
        raise RuntimeError("tesseract esploso")

    monkeypatch.setattr(textextract, "read_pages", broken)
    assert textextract.extract("s.pdf", scanned_pdf(2, "X", LINES), ocr.OcrConfig("tesseract")) == ""


def test_variante_ocr_dei_codici():
    assert _ocr_variant("Muro perimetrale sud P0") == "Muro perimetrale sud PO"
    assert _ocr_variant("Solaio P1") == "Solaio P1"
    assert _ocr_variant("Pilastro P0-03") == "Pilastro PO-03"


def test_configurazione(monkeypatch):
    class S:
        ocr_enabled, tesseract_cmd, ocr_languages, ocr_max_pages = False, None, "ita", 5
    assert ocr.config_from(S()) is None
    S.ocr_enabled, S.tesseract_cmd = True, "/percorso/inesistente/tesseract"
    ocr.find_tesseract.cache_clear()
    monkeypatch.setattr(ocr.shutil, "which", lambda _c: None)
    monkeypatch.setattr(ocr, "WINDOWS_DEFAULT", "/non/esiste.exe")
    assert ocr.config_from(S()) is None                          # senza eseguibile l'OCR si salta
    ocr.find_tesseract.cache_clear()


# PDFium con più thread insieme fa cadere l'intero processo (SkyTower spenta il 29/12/2026): si prova in un processo
# a parte, così un ritorno del difetto fa fallire questo test e non tutta la suite.
QUATTRO_THREAD = """
import threading, types
from cde_api import ocr
from cde_api.tooling.demo_content import scanned_pdf
ocr.subprocess = types.SimpleNamespace(TimeoutExpired=TimeoutError,
    run=lambda *a, **k: types.SimpleNamespace(returncode=0, stdout=b"letto", stderr=b""))
pdf, letti = scanned_pdf(1, "Verbale", ["riga"] * 5), []
def giro():
    for _ in range(25):
        letti.append(ocr.read_pages(pdf, [0], ocr.OcrConfig("x", dpi=100)))
t = [threading.Thread(target=giro) for _ in range(4)]
[x.start() for x in t]; [x.join() for x in t]
assert letti == [{0: "letto"}] * 100
"""


def test_piu_pdf_insieme_non_fermano_il_processo():
    done = subprocess.run([sys.executable, "-c", QUATTRO_THREAD],  # noqa: S603 - programma fisso, scritto qui sopra
                          capture_output=True, timeout=120, check=False)
    assert done.returncode == 0, done.stderr.decode(errors="replace")[-2000:]


def test_verifiche_interrotte_da_un_crash_ripartono(api_world):
    """Un worker caduto lascia i suoi job in ``doing``: le verifiche tornano in coda, finché non sono troppe."""
    urls, _ = api_world
    nuovo = ("INSERT INTO jobs.procrastinate_jobs (queue_name, task_name, args, status, attempts) "
             "VALUES ('prova-crash', %s, '{}', 'doing', %s) RETURNING id")
    with psycopg.connect(urls.owner, autocommit=True) as owner:
        ids = [owner.execute(nuovo, x).fetchone()[0] for x in
               [("cde.verify_file", 0), ("cde.verify_file", MAX_RIPRESE), ("cde.send_notification_email", 0)]]

    async def riprendi():
        async with procrastinate.App(connector=procrastinate.PsycopgConnector(conninfo=urls.worker)).open_async() as a:
            return await riprendi_verifiche(a.job_manager)

    try:
        with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:   # psycopg async su Windows
            assert runner.run(riprendi()) == 1
        with psycopg.connect(urls.owner) as owner:
            stati = [owner.execute("SELECT status::text FROM jobs.procrastinate_jobs WHERE id = %s", [i]).fetchone()[0]
                     for i in ids]
        assert stati == ["todo", "failed", "doing"]
    finally:
        with psycopg.connect(urls.owner, autocommit=True) as owner:
            owner.execute("SET search_path TO jobs, public")      # lo vuole il trigger di Procrastinate
            owner.execute("DELETE FROM jobs.procrastinate_jobs WHERE id = ANY(%s)", [ids])


def test_ri_ocr_dei_pdf_indicizzati_senza(client, api_app, api_world, as_user, monkeypatch):  # noqa: F811
    urls, w = api_world
    storage = api_app.state.services.storage
    storage.ensure_bucket()
    h = as_user("des_lead")
    name = "PRJ01-DES-ZZ-00-DR-A-7732.pdf"
    r = upload(client, h, w.containers["des_arch"], name, scanned_pdf(9, "Verbale", LINES), title="Prima dell'OCR")
    assert r.status_code == 200, r.text
    with psycopg.connect(urls.owner, row_factory=dict_row) as owner:
        fid = owner.execute("SELECT r.file_object_id FROM cde.document_revisions r WHERE r.original_filename = %s "
                            "ORDER BY r.created_at DESC LIMIT 1", [name]).fetchone()["file_object_id"]
    with psycopg.connect(urls.worker, row_factory=dict_row) as conn:
        verify_file(conn, storage, EicarScanner(), fid, ocr=None)              # come prima dell'OCR
        assert reocr_text(conn, storage, ocr=None) == 0                         # senza Tesseract non si fa nulla

        monkeypatch.setattr(textextract, "read_pages", lambda data, pages, config: {i: "fessura letta" for i in pages})
        # DB condiviso dalla suite intera: in coda ci sono anche i PDF degli altri test, 100 per giro, e quelli che
        # non si leggono passano in fondo (text_ocr_later). Si aspetta che il NOSTRO file sia letto: prima si usciva
        # appena non era più fra i primi 100 della coda, che con più di 100 PDF più vecchi succede prima che tocchi a
        # lui (falliva solo nella suite intera, il 09/12/2026).
        for _ in range(40):
            reocr_text(conn, storage, limit=100, ocr=ocr.OcrConfig("tesseract"))
            conn.commit()
            with psycopg.connect(urls.owner) as owner:
                if owner.execute("""SELECT NOT EXISTS (SELECT 1 FROM cde.revision_text t JOIN cde.document_revisions r
                                    ON r.id = t.revision_id WHERE r.file_object_id = %s AND t.ocr_at IS NULL)""",
                                 [fid]).fetchone()[0]:
                    break
    with psycopg.connect(urls.owner, row_factory=dict_row) as owner:
        row = owner.execute("SELECT t.body, t.ocr_at FROM cde.revision_text t JOIN cde.document_revisions r "
                            "ON r.id = t.revision_id WHERE r.file_object_id = %s", [fid]).fetchone()
    assert "fessura letta" in row["body"] and row["ocr_at"] is not None
    found = client.get(f"/projects/{w.project_id}/documents", headers=h, params={"q": "fessura", "content": True}).json()
    assert any(d["identifier"] == name[:-4] for d in found["items"])


@needs_tesseract
def test_ricerca_e_citato_in(client, api_app, api_world, as_user):  # noqa: F811
    urls, w = api_world
    api_app.state.services.storage.ensure_bucket()
    h = as_user("des_lead")
    name = "PRJ01-DES-ZZ-00-DR-A-7731.pdf"
    r = upload(client, h, w.containers["des_arch"], name, scanned_pdf(9, "Verbale di sopralluogo", LINES),
               title="Sopralluogo scansionato")
    assert r.status_code == 200, r.text
    with psycopg.connect(urls.worker, row_factory=dict_row) as conn:
        pending = [x["id"] for x in conn.execute("SELECT id FROM cde.file_objects WHERE scan_status = 'PENDING'").fetchall()]
        conn.commit()
        for fid in pending:
            verify_file(conn, api_app.state.services.storage, EicarScanner(), fid, ocr=ocr.OcrConfig(TESSERACT))
    found = client.get(f"/projects/{w.project_id}/documents", headers=h, params={"q": "fessura", "content": True}).json()
    assert any(d["identifier"] == name[:-4] for d in found["items"])
    cited = client.get(f"/projects/{w.project_id}/model-element/documents", headers=h,
                       params={"name": "Muro perimetrale sud P0"}).json()["cited"]
    assert any(d["identifier"] == name[:-4] for d in cited)
