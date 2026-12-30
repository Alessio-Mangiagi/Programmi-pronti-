# "><(((º> sabusabu <º)))><"
"""PDF firmati digitalmente in Confronto Documenti (richiesta del 06/11/2026, CONTRATTI.md §10; .tsd, .m7m,
PDF firmati dentro e .p7s dalla voce 122 del 01/12/2026).

Il server apre la busta col motore comune shared/firma (server.apri_busta), confronta il PDF contenuto come
gli altri e mette nel job firma_a / firma_b / firma_nota. Qui:
  - con il motore finto (monkeypatch): busta valida, non firmato, motore non installato, busta rotta, verifica
    fallita (si estrae lo stesso, "da verificare"), contenuto non ammesso, upload .p7m, frase di confronto;
    buste .tsd e .m7m come le .p7m; PDF firmato dentro (torna com'è col riassunto) e motore in errore su un PDF
    firmato dentro (il confronto non si blocca); .p7s rifiutato con un messaggio che dice cosa caricare;
  - con il motore vero (shared/firma/.venv, saltato se manca): un PDF firmato dall'ente di prova del motore
    (.p7m, .tsd, .m7m, firma dentro il PDF) confrontato con lo stesso PDF non firmato, fino al job "done" con la
    firma nel risultato e nei report.
"""
import io
import json
import os
import re
import subprocess
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest

# stesso token di test_suite_token.py: /api/compare si prova come la chiamano SkyTower e VFP Transfer
os.environ.setdefault("SUITE_TOKEN", "token-di-prova")
RADICE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RADICE))

import server  # noqa: E402
from confronta_pdf import DocumentError  # noqa: E402

FIRMA = RADICE.parent / "shared" / "firma"
# Interprete del motore: l'ambiente di questo PC (.venv-<NOMEPC>) se c'è, altrimenti .venv, come python_firma in
# shared/firma/busta.py. Con la cartella della suite su due PC il .venv dell'altro esiste ma non parte.
_PY_VENV = "Scripts/python.exe" if os.name == "nt" else "bin/python"
FIRMA_PY = FIRMA / f".venv-{os.environ.get('COMPUTERNAME', '').upper()}" / _PY_VENV
if not FIRMA_PY.exists():
    FIRMA_PY = FIRMA / ".venv" / _PY_VENV


def _pdf(testo: str) -> bytes:
    """PDF vero di una pagina con testo incorporato (niente OCR nel confronto)."""
    import pymupdf
    doc = pymupdf.open()
    pagina = doc.new_page()
    y = 72
    for riga in testo.splitlines():
        pagina.insert_text((72, y), riga, fontsize=11)
        y += 16
    dati = doc.tobytes()
    doc.close()
    return dati


RAPPORTO_VALIDO = {
    "firmato": True, "esito": "valida", "livelli": 1, "nome_contenuto": "offerta.pdf",
    "riepilogo": "Firma valida: Mario Rossi (InfoCert S.p.A.), 12/03/2026",
    "firme": [{"firmatario": "Mario Rossi", "codice_fiscale": "RSSMRA80A01H501U", "ente_certificatore": "InfoCert S.p.A.",
               "tipo": "firma digitale", "esito": "valida", "motivi": [], "data_firma_dichiarata": "2026-03-12T10:00:00+00:00",
               "marca_temporale": None, "certificato_valido_al": "2028-01-01T00:00:00+00:00"}],
    "elenchi": {"aggiornati_il": "2026-11-06T10:00:00+00:00"},
}


class MotoreFinto:
    """Il client busta.py senza processi: dice "firmato" alle buste .p7m/.tsd/.m7m (per nome) e ai PDF con
    /ByteRange (firmati dentro), e restituisce un PDF e un rapporto. comportamento "errore": ogni apri fallisce."""
    class FirmaNonInstallata(RuntimeError):
        pass

    class BustaIllegibile(ValueError):
        pass

    def __init__(self, comportamento="valida", nome_doc="offerta.pdf"):
        self.comportamento, self.nome_doc, self.chiamate = comportamento, nome_doc, []

    def e_busta_firmata(self, dati, nome=None):
        return bool(nome and nome.lower().endswith((".p7m", ".tsd", ".m7m")))

    def e_pdf_firmato(self, dati):
        return b"%PDF-" in dati[:1024] and re.search(rb"/ByteRange\s*\[", dati) is not None

    def apri(self, dati, nome=None, *, documento=None, verifica=True, rete=True, timeout=180):
        self.chiamate.append(verifica)
        if self.comportamento == "non installato":
            raise self.FirmaNonInstallata("Componente firma digitale non installato: lanciare "
                                          r"C:\suite\shared\firma\installa.bat (serve Python 3.12 e la rete)")
        if self.comportamento == "in installazione":
            raise self.FirmaNonInstallata("Componente firma digitale in installazione (...): riprovare fra "
                                          "qualche minuto")
        if self.comportamento == "rotta":
            raise self.BustaIllegibile("Firma staccata: la busta non contiene il documento")
        if self.comportamento == "verifica fallita" and verifica:
            raise subprocess.TimeoutExpired("firma.py", 180)
        if self.comportamento == "errore":
            raise RuntimeError("processo del motore terminato male")
        rapporto = json.loads(json.dumps(RAPPORTO_VALIDO))
        if not verifica:
            rapporto.update(esito=None, riepilogo="Documento firmato (non verificato): Mario Rossi")
        if self.e_pdf_firmato(dati):                 # PAdES: il PDF torna com'è, il rapporto dice "pades"
            rapporto.update(formato="pades", nome_contenuto=nome, marche=[])
            rapporto["firme"][0]["note"] = ["Dopo la firma sono state aggiunte le informazioni per la verifica "
                                            "nel tempo (PAdES-LT)"]
            return dati, nome, rapporto
        estensione = Path(nome or "x.p7m").suffix.lower()
        rapporto["formato"] = estensione[1:] if estensione in (".tsd", ".m7m") else "p7m"
        if rapporto["formato"] != "p7m":             # la marca della busta, che vale anche per la firma dentro
            marca = {"data": "2026-11-30T09:00:00+00:00", "valida": True, "esito": "valida", "ente": "Marche S.p.A.",
                     "motivo": None, "formato": rapporto["formato"]}
            rapporto["marche"] = [marca]
            rapporto["firme"][0]["marca_temporale"] = {**marca, "esterna": True}
        return _pdf("Offerta economica\nImporto 100,00"), self.nome_doc, rapporto


@pytest.fixture
def motore(monkeypatch):
    def usa(comportamento="valida", nome_doc="offerta.pdf"):
        m = MotoreFinto(comportamento, nome_doc)
        monkeypatch.setattr(server, "firma_busta", m)
        return m
    return usa


def _busta(tmp_path, nome="cmp_x_a.p7m") -> Path:
    p = tmp_path / nome
    p.write_bytes(b"0\x82busta finta")
    return p


def test_busta_valida_estrae_il_pdf(tmp_path, motore):
    motore("valida")
    estratto, firma = server.apri_busta(_busta(tmp_path), "offerta.pdf.p7m")
    assert estratto.suffix == ".pdf" and estratto.read_bytes().startswith(b"%PDF")
    assert firma["esito"] == "valida" and firma["documento"] == "offerta.pdf"
    assert firma["firme"][0]["firmatario"] == "Mario Rossi" and firma["firme"][0]["ente"] == "InfoCert S.p.A."
    assert "Firma valida" in firma["riepilogo"]


def test_file_non_firmato_resta_com_e(tmp_path, motore):
    motore("valida")
    p = tmp_path / "cmp_x_a.pdf"
    p.write_bytes(_pdf("ciao"))
    assert server.apri_busta(p, "relazione.pdf") == (p, None)


def test_motore_non_installato_o_assente_messaggio_chiaro(tmp_path, motore, monkeypatch):
    motore("non installato")
    with pytest.raises(DocumentError, match="installa.bat"):
        server.apri_busta(_busta(tmp_path), "offerta.pdf.p7m")
    motore("in installazione")                                # prima busta: installa.bat partito in disparte
    with pytest.raises(DocumentError, match="riprovare fra qualche minuto"):
        server.apri_busta(_busta(tmp_path), "offerta.pdf.p7m")
    monkeypatch.setattr(server, "firma_busta", None)          # exe senza shared\firma accanto, Docker
    with pytest.raises(DocumentError, match="copiare la cartella shared"):
        server.apri_busta(_busta(tmp_path), "offerta.pdf.p7m")


def test_busta_rotta(tmp_path, motore):
    motore("rotta")
    with pytest.raises(DocumentError, match="Firma staccata"):
        server.apri_busta(_busta(tmp_path), "offerta.pdf.p7m")


def test_verifica_fallita_si_legge_lo_stesso(tmp_path, motore):
    m = motore("verifica fallita")
    estratto, firma = server.apri_busta(_busta(tmp_path), "offerta.pdf.p7m")
    assert m.chiamate == [True, False]                          # prima con verifica, poi solo estrazione
    assert estratto.exists() and firma["esito"] == "da verificare"
    assert firma["riepilogo"].startswith("Firma non verificata")


def test_contenuto_non_ammesso(tmp_path, motore):
    motore("valida", nome_doc="programma.exe")
    with pytest.raises(DocumentError, match=".exe"):
        server.apri_busta(_busta(tmp_path), "programma.exe.p7m")


def test_upload_p7m_ammesso_solo_con_formato_buono(tmp_path):
    class File:
        def __init__(self, nome):
            self.filename = nome

        def save(self, path):
            Path(path).write_bytes(b"x")
    assert server._save_upload(File("offerta.pdf.p7m"), tmp_path, "abc", "a").suffix == ".p7m"
    assert server._save_upload(File("busta.p7m"), tmp_path, "abc", "b") is not None   # formato deciso dopo
    assert server._save_upload(File("virus.exe.p7m"), tmp_path, "abc", "a") is None
    assert server._save_upload(File("virus.exe"), tmp_path, "abc", "a") is None


def test_nota_firme():
    fa = {"esito": "valida", "firme": [{"firmatario": "Mario Rossi", "codice_fiscale": "RSSMRA80A01H501U"}]}
    fb = {"esito": "non valida", "firme": [{"firmatario": "Anna Bianchi", "codice_fiscale": "BNCNNA85B41F205X"}]}
    assert server.nota_firme(None, None) is None
    assert server.nota_firme(fa, None).startswith("Solo A è firmato")
    assert server.nota_firme(None, fb).startswith("Solo B è firmato")
    assert "stessi firmatari" in server.nota_firme(fa, dict(fa))
    nota = server.nota_firme(fa, fb)
    assert "Firmatari diversi" in nota and "firma di A valida, di B non valida" in nota


def test_compare_accetta_p7m_e_avvia_il_job(motore, monkeypatch):
    """La rotta /api/compare (anche per SkyTower e VFP Transfer col token) accetta il .p7m e passa il nome vero
    al worker; il worker non parte davvero (thread finto)."""
    import io
    partiti = []
    monkeypatch.setattr(server.threading, "Thread",
                        lambda target, args, daemon: type("T", (), {"start": lambda self: partiti.append(args)})())
    monkeypatch.setattr(server, "_identita", lambda: ("mrossi", False))
    client = server.app.test_client()
    r = client.post("/api/compare", headers={"X-Suite-Token": os.environ["SUITE_TOKEN"]}, data={
        "pdf1": (io.BytesIO(b"0\x82busta"), "offerta.pdf.p7m"),
        "pdf2": (io.BytesIO(_pdf("Offerta")), "offerta.pdf")}, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    job_id, path1, path2, nome1, nome2 = partiti[0][:5]
    assert path1.suffix == ".p7m" and nome1 == "offerta.pdf.p7m" and nome2 == "offerta.pdf"
    for p in (path1, path2):
        p.unlink(missing_ok=True)
    with server.JOBS_LOCK:
        server.JOBS.pop(job_id, None)


# ---------------------------------------------------------------------------------------------------------------
# Voce 122: buste .tsd e .m7m, PDF firmati dentro (PAdES), firme staccate .p7s (motore finto)
# ---------------------------------------------------------------------------------------------------------------
def _pdf_firmato_dentro(tmp_path, nome="cmp_x_a.pdf") -> Path:
    """Un PDF vero con in fondo un dizionario di firma (/ByteRange): per il motore finto è "firmato dentro"."""
    p = tmp_path / nome
    p.write_bytes(_pdf("Contratto firmato") + b"\n9 0 obj\n<< /Type /Sig /ByteRange [0 10 20 30] >>\nendobj\n")
    return p


@pytest.mark.parametrize("nome", ["offerta.pdf.p7m.tsd", "offerta.pdf.m7m", "OFFERTA.PDF.TSD"])
def test_buste_tsd_e_m7m_come_le_p7m(tmp_path, motore, nome):
    m = motore("valida")
    avvisi = []
    estratto, firma = server.apri_busta(_busta(tmp_path, "cmp_x_a" + Path(nome).suffix.lower()), nome,
                                        avvisa=avvisi.append)
    assert estratto.suffix == ".pdf" and estratto.read_bytes().startswith(b"%PDF")
    assert firma["formato"] == Path(nome).suffix.lower()[1:] and firma["esito"] == "valida"
    assert firma["marche"] == [{"data": "2026-11-30T09:00:00+00:00", "esito": "valida", "ente": "Marche S.p.A.",
                                "motivo": None}]
    assert firma["firme"][0]["marca_esterna"] is True and firma["firme"][0]["marca_temporale"].startswith("2026-11-30")
    assert avvisi == [f"Verifica della firma digitale di «{nome}»..."] and m.chiamate == [True]
    # nei report il formato si nomina (il .p7m no, come prima)
    riga = server._righe_firme({"firma_a": firma})[0]
    assert riga.startswith("Firma digitale A (busta .") and "con marca temporale): Firma valida" in riga


def test_busta_tsd_senza_motore_messaggio_chiaro(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "firma_busta", None)
    with pytest.raises(DocumentError, match=r"firmato digitalmente \(\.tsd\).*copiare la cartella shared"):
        server.apri_busta(_busta(tmp_path, "cmp_x_a.tsd"), "offerta.pdf.p7m.tsd")


def test_upload_tsd_m7m_e_nomi_senza_busta(tmp_path):
    class File:
        def __init__(self, nome):
            self.filename = nome

        def save(self, path):
            Path(path).write_bytes(b"x")
    assert server._save_upload(File("offerta.pdf.p7m.tsd"), tmp_path, "abc", "a").suffix == ".tsd"
    assert server._save_upload(File("offerta.pdf.m7m"), tmp_path, "abc", "b").suffix == ".m7m"
    assert server._save_upload(File("busta.tsd"), tmp_path, "abc", "a") is not None       # formato deciso dopo
    assert server._save_upload(File("virus.exe.p7m.tsd"), tmp_path, "abc", "a") is None
    assert server._save_upload(File("documento.pdf.p7s"), tmp_path, "abc", "a") is None   # e compare() lo spiega
    assert server._senza_busta("offerta.pdf.p7m.tsd") == "offerta.pdf"
    assert server._senza_busta("offerta.pdf.P7M.p7m") == "offerta.pdf"
    assert server._senza_busta("offerta.pdf.m7m") == "offerta.pdf"
    assert server._senza_busta("offerta.pdf") == "offerta.pdf"


def test_pdf_firmato_dentro_torna_com_e_col_riassunto(tmp_path, motore):
    m = motore("valida")
    p = _pdf_firmato_dentro(tmp_path)
    avvisi = []
    stesso, firma = server.apri_busta(p, "contratto.pdf", avvisa=avvisi.append)
    assert stesso == p and not list(tmp_path.glob("*_contenuto*"))        # niente estratto: il PDF è già lui
    assert firma["formato"] == "pades" and firma["esito"] == "valida" and firma["documento"] is None
    assert firma["firme"][0]["firmatario"] == "Mario Rossi" and "PAdES-LT" in firma["firme"][0]["note"][0]
    assert firma["avviso"] is None and m.chiamate == [True]
    assert avvisi == ["Verifica della firma digitale di «contratto.pdf»..."]
    assert server._righe_firme({"firma_a": firma})[0].startswith("Firma digitale A (firma dentro il PDF): Firma valida")


def test_pdf_non_firmato_non_chiama_il_motore(tmp_path, motore):
    m = motore("valida")
    p = tmp_path / "cmp_x_a.pdf"
    p.write_bytes(_pdf("Contratto non firmato"))
    assert server.apri_busta(p, "contratto.pdf") == (p, None) and m.chiamate == []


@pytest.mark.parametrize("comportamento, chiamate, nel_motivo", [
    ("non installato", [True], "installa.bat"),
    ("in installazione", [True], "riprovare fra qualche minuto"),
    ("rotta", [True], "Firma staccata"),
    ("errore", [True, False], "processo del motore terminato male"),
])
def test_pdf_firmato_dentro_motore_in_errore_non_blocca(tmp_path, motore, comportamento, chiamate, nel_motivo):
    """Al contrario delle buste, un PDF firmato dentro si legge anche senza motore: errore = scheda con l'avviso,
    nessun firmatario, e il confronto va avanti sul PDF com'è."""
    m = motore(comportamento)
    p = _pdf_firmato_dentro(tmp_path)
    stesso, firma = server.apri_busta(p, "contratto.pdf")
    assert stesso == p and m.chiamate == chiamate
    assert firma["esito"] is None and firma["firme"] == [] and firma["formato"] == "pades"
    assert nel_motivo in firma["avviso"] and nel_motivo in firma["riepilogo"]
    assert server.nota_firme(firma, None).startswith("Solo A è firmato digitalmente (firma non verificata)")


def test_pdf_firmato_dentro_verifica_fallita_firmatari_da_verificare(tmp_path, motore):
    m = motore("verifica fallita")
    stesso, firma = server.apri_busta(_pdf_firmato_dentro(tmp_path), "contratto.pdf")
    assert m.chiamate == [True, False]                          # prima con verifica, poi solo lettura
    assert firma["esito"] == "da verificare" and firma["firme"][0]["firmatario"] == "Mario Rossi"
    assert firma["riepilogo"].startswith("Firma non verificata")


def test_pdf_firmato_dentro_senza_motore_o_con_motore_vecchio(tmp_path, monkeypatch):
    p = _pdf_firmato_dentro(tmp_path)
    monkeypatch.setattr(server, "firma_busta", None)            # exe senza shared\firma: PDF qualunque
    assert server.apri_busta(p, "contratto.pdf") == (p, None)

    # motore di prima della voce 122 (FIRMA_DIR verso un'installazione vecchia): niente e_pdf_firmato
    finto = MotoreFinto()
    vecchio = SimpleNamespace(e_busta_firmata=finto.e_busta_firmata, apri=finto.apri,
                              FirmaNonInstallata=finto.FirmaNonInstallata, BustaIllegibile=finto.BustaIllegibile)
    monkeypatch.setattr(server, "firma_busta", vecchio)
    assert server.apri_busta(p, "contratto.pdf") == (p, None) and finto.chiamate == []


def test_nota_firme_senza_firmatari_letti():
    """Due PDF firmati dentro col motore non pronto: niente "stessi firmatari" fra due elenchi vuoti."""
    vuota = {"esito": None, "firme": []}
    assert "firmatari non confrontabili" in server.nota_firme(vuota, dict(vuota))


def test_p7s_rifiutato_con_messaggio_chiaro(tmp_path, motore, monkeypatch):
    motore("valida")
    atteso = "Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF"
    p = tmp_path / "cmp_x_a.p7s"
    p.write_bytes(b"0\x82firme")
    with pytest.raises(DocumentError, match=re.escape(atteso)):
        server.apri_busta(p, "contratto.pdf.p7s")
    # dalla rotta: subito 400 col messaggio, nessun job
    partiti = []
    monkeypatch.setattr(server.threading, "Thread",
                        lambda target, args, daemon: type("T", (), {"start": lambda self: partiti.append(args)})())
    monkeypatch.setattr(server, "_identita", lambda: ("mrossi", False))
    r = server.app.test_client().post("/api/compare", headers={"X-Suite-Token": os.environ["SUITE_TOKEN"]}, data={
        "pdf1": (io.BytesIO(b"0\x82firme"), "contratto.pdf.p7s"),
        "pdf2": (io.BytesIO(_pdf("Contratto")), "contratto.pdf")}, content_type="multipart/form-data")
    assert r.status_code == 400 and atteso in r.get_json()["error"] and "contratto.pdf.p7s" in r.get_json()["error"]
    assert partiti == []


def test_compare_accetta_tsd(motore, monkeypatch):
    partiti = []
    monkeypatch.setattr(server.threading, "Thread",
                        lambda target, args, daemon: type("T", (), {"start": lambda self: partiti.append(args)})())
    monkeypatch.setattr(server, "_identita", lambda: ("mrossi", False))
    r = server.app.test_client().post("/api/compare", headers={"X-Suite-Token": os.environ["SUITE_TOKEN"]}, data={
        "pdf1": (io.BytesIO(b"0\x82busta"), "offerta.pdf.p7m.tsd"),
        "pdf2": (io.BytesIO(b"MIME-Version: 1.0"), "offerta.pdf.m7m")}, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    job_id, path1, path2, nome1, nome2 = partiti[0][:5]
    assert (path1.suffix, path2.suffix, nome1, nome2) == (".tsd", ".m7m", "offerta.pdf.p7m.tsd", "offerta.pdf.m7m")
    for p in (path1, path2):
        p.unlink(missing_ok=True)
    with server.JOBS_LOCK:
        server.JOBS.pop(job_id, None)


# ---------------------------------------------------------------------------------------------------------------
# Motore vero (shared/firma/.venv, saltato se manca)
# ---------------------------------------------------------------------------------------------------------------
# Prepara col motore vero (test_firma.py di shared/firma, ente di prova creato al volo) lo stesso PDF in tutti i
# formati firmati della suite. La marca temporale delle buste .tsd/.m7m è di un minuto fa, dell'ente di prova.
SCRIPT_FIRME = """
import hashlib, sys
sys.path.insert(0, sys.argv[1])
import test_firma as t
from datetime import timedelta
from pathlib import Path
from cryptography.hazmat.primitives import serialization
cartella = Path(sys.argv[2])
pdf = (cartella / "originale.pdf").read_bytes()
ca, k = t.ente()
c, ck = t.titolare(ca, k)
tsa, tk = t.titolare(ca, k, tsa=True, cn="Marca di Prova")
der = t.p7m(pdf, c, ck)
token = t.token_marca(hashlib.sha256(der).digest(), tsa, tk, t.ADESSO - timedelta(minutes=1))
(cartella / "busta.p7m").write_bytes(der)
(cartella / "busta.tsd").write_bytes(t.busta_tsd(der, token))
(cartella / "busta.m7m").write_bytes(t.busta_m7m(der, token))
(cartella / "pades.pdf").write_bytes(t.aggiungi_firma_pdf(pdf, 900, t.firmatore_cades(c, ck)))
(cartella / "documento.pdf.p7s").write_bytes(t.p7s(pdf, c, ck))
(cartella / "ancore" / "ente.pem").write_bytes(ca.public_bytes(serialization.Encoding.PEM))
"""
TESTO = "Contratto di fornitura\nImporto complessivo 1.250,00 euro\nConsegna entro 30 giorni"


@pytest.fixture
def motore_vero(tmp_path, monkeypatch):
    """Il client vero busta.py al posto del motore finto, con l'ente di prova come unica fiducia e gli elenchi
    ufficiali vuoti in una cache temporanea (niente download). Rende la cartella con i file firmati."""
    if not FIRMA_PY.exists():
        pytest.skip("motore della firma non installato (shared/firma/installa.bat)")
    (tmp_path / "originale.pdf").write_bytes(_pdf(TESTO))
    (tmp_path / "ancore").mkdir()
    subprocess.run([str(FIRMA_PY), "-c", SCRIPT_FIRME, str(FIRMA), str(tmp_path)], check=True, timeout=120)
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / "elenchi.json").write_text(json.dumps({"aggiornato": datetime.now(UTC).isoformat(), "fonte": "prova",
                                                    "servizi": []}), encoding="utf-8")
    monkeypatch.setenv("FIRMA_ANCORE_EXTRA", str(tmp_path / "ancore"))
    monkeypatch.setenv("FIRMA_CACHE_DIR", str(cache))
    monkeypatch.setattr(server.storico, "CARTELLA", tmp_path / "storico")
    sys.path.insert(0, str(FIRMA))
    import busta
    monkeypatch.setattr(server, "firma_busta", busta)
    return tmp_path


def _confronta_vero(cartella: Path, file_firmato: str, nome: str) -> dict:
    """Confronto intero (worker run_compare) fra il file firmato, caricato col nome `nome`, e il PDF non firmato."""
    job_id = uuid.uuid4().hex[:12]
    a, b = cartella / f"cmp_{job_id}_a{Path(nome).suffix}", cartella / f"cmp_{job_id}_b.pdf"
    a.write_bytes((cartella / file_firmato).read_bytes())
    b.write_bytes((cartella / "originale.pdf").read_bytes())
    with server.JOBS_LOCK:
        server.JOBS[job_id] = {"id": job_id, "status": "queued", "message": "", "cancel": False, "results": [],
                               "name_a": nome, "name_b": "contratto.pdf"}
    try:
        server.run_compare(job_id, a, b, nome, "contratto.pdf", "tesseract", 150, "ita+eng", False, True, [], True)
        job = server.get_job(job_id)
        assert job["status"] == "done", job["message"]
        assert not a.exists() and not list(cartella.glob(f"cmp_{job_id}_a_contenuto*"))   # temporanei cancellati
        return job
    finally:
        with server.JOBS_LOCK:
            server.JOBS.pop(job_id, None)
            server.PREVIEWS.pop(job_id, None)


def test_confronto_vero_pdf_firmato_contro_non_firmato(motore_vero):
    job = _confronta_vero(motore_vero, "busta.p7m", "contratto.pdf.p7m")
    assert job["diff_count"] == 0                                    # stesso PDF: nessuna differenza
    assert job["firma_a"]["esito"] == "valida", job["firma_a"]
    assert job["firma_a"]["formato"] == "p7m" and job["firma_a"]["documento"] == "contratto.pdf"
    assert job["firma_a"]["firme"][0]["firmatario"] == "Mario Rossi"
    assert job["firma_b"] is None
    assert job["firma_nota"].startswith("Solo A è firmato digitalmente (firma valida)")
    assert "Solo A è firmato" in job["message"]
    # la firma finisce nei tre report scaricabili (riga del .p7m come prima, senza etichetta del formato)
    assert any("Firma digitale A: Firma valida" in r for r in server._righe_firme(job))
    import openpyxl                                                  # noqa: E401
    wb = openpyxl.load_workbook(io.BytesIO(server.build_report_xlsx(job)))
    assert any("Firma valida" in str(c.value) for row in wb["Confronto"].iter_rows() for c in row)
    assert server.build_report_pdf(job)[:4] == b"%PDF"
    assert server.build_report_docx(job)[:2] == b"PK"


@pytest.mark.parametrize("file_firmato, nome, formato, etichetta", [
    ("busta.tsd", "contratto.pdf.p7m.tsd", "tsd", "busta .tsd con marca temporale"),
    ("busta.m7m", "contratto.pdf.m7m", "m7m", "busta .m7m con marca temporale"),
    ("pades.pdf", "contratto.pdf", "pades", "firma dentro il PDF"),
])
def test_confronto_vero_tsd_m7m_e_pdf_firmato_dentro(motore_vero, file_firmato, nome, formato, etichetta):
    """Gli altri formati della voce 122 col motore vero: stessa scheda e stesse righe nei report dei .p7m."""
    job = _confronta_vero(motore_vero, file_firmato, nome)
    firma = job["firma_a"]
    assert job["diff_count"] == 0, job["message"]                   # il PDF firmato dentro si legge com'è
    assert firma["formato"] == formato and firma["esito"] == "valida", firma
    assert firma["firme"][0]["firmatario"] == "Mario Rossi"
    if formato == "pades":
        assert firma["documento"] is None and firma["marche"] == []
    else:                                                            # la marca della busta vale anche per la firma
        assert firma["documento"] == "contratto.pdf"
        assert firma["marche"][0]["esito"] == "valida" and firma["marche"][0]["data"]
        assert firma["firme"][0]["marca_esterna"] is True and firma["firme"][0]["marca_temporale"]
    righe = server._righe_firme(job)
    assert righe[0].startswith(f"Firma digitale A ({etichetta}): Firma valida")
    import openpyxl                                                  # noqa: E401
    wb = openpyxl.load_workbook(io.BytesIO(server.build_report_xlsx(job)))
    assert any(f"Firma A ({etichetta})" == str(c.value) for row in wb["Confronto"].iter_rows() for c in row)
    assert server.build_report_pdf(job)[:4] == b"%PDF"
    assert server.build_report_docx(job)[:2] == b"PK"


def test_p7s_vero_rifiutato_e_pdf_vero_non_firmato(motore_vero):
    """La firma staccata vera non arriva al motore (messaggio chiaro); il PDF non firmato resta com'è."""
    p7s = motore_vero / "cmp_x_a.p7s"
    p7s.write_bytes((motore_vero / "documento.pdf.p7s").read_bytes())
    with pytest.raises(DocumentError, match="Firma staccata .p7s: serve anche il documento firmato"):
        server.apri_busta(p7s, "documento.pdf.p7s")
    originale = motore_vero / "originale.pdf"
    assert server.apri_busta(originale, "contratto.pdf") == (originale, None)
