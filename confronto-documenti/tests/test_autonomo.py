# "><(((º> sabusabu <º)))><"
"""Versione autonoma di Confronto Documenti (autonomo.py + busta_autonoma.py, richiesta del 27/11/2026).

  - busta_autonoma: estrae il documento da una busta .p7m, .tsd o .m7m (voce 122) senza verificare la firma
    né la marca temporale. Le buste di prova si costruiscono qui con asn1crypto (senza firmatari e con marche
    non firmate: per l'estrazione non servono); quelle con un firmatario e una marca veri le fa l'ente di prova
    del motore shared/firma (saltate se il suo .venv manca). I PDF firmati dentro restano PDF qualunque;
  - server.apri_busta e il confronto intero con busta_autonoma al posto del motore: esito "non verificata" in
    pagina e nei tre report;
  - autonomo: riconoscere il programma già aperto, scegliere la porta, cartella dei dati.
L'exe vero si prova a mano dopo build-autonomo.bat (vedi INSTALLAZIONE.md, "Versione autonoma").
"""
import base64
import os
import socket
import subprocess
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest

pytest.importorskip("asn1crypto", reason="serve asn1crypto (requirements-dev.txt)")
from asn1crypto import cms, tsp  # noqa: E402

os.environ.setdefault("SUITE_TOKEN", "token-di-prova")
RADICE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RADICE))

import autonomo  # noqa: E402
import busta_autonoma  # noqa: E402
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


def _busta(contenuto: bytes | None) -> bytes:
    """Busta CMS SignedData in DER con dentro `contenuto` e nessun firmatario (None = firma staccata)."""
    eci = {"content_type": "data"}
    if contenuto is not None:
        eci["content"] = contenuto
    return cms.ContentInfo({"content_type": "signed_data", "content": cms.SignedData({
        "version": "v1", "digest_algorithms": [], "encap_content_info": eci, "signer_infos": []})}).dump()


# ---------------------------------------------------------------------------------------------------------------
# busta_autonoma
# ---------------------------------------------------------------------------------------------------------------
def test_riconosce_la_busta():
    # documento vero: una busta sotto i 128 byte in base64 non comincia per "MI"/"MC" come quelle reali
    der = _busta(_pdf("prova"))
    assert busta_autonoma.e_busta_firmata(der[:64])                       # dal contenuto, anche solo la testa
    assert busta_autonoma.e_busta_firmata(b"qualunque", "offerta.pdf.P7M")  # dal nome
    assert busta_autonoma.e_busta_firmata(base64.b64encode(der))          # base64
    assert not busta_autonoma.e_busta_firmata(b"%PDF-1.7", "offerta.pdf")
    assert not busta_autonoma.e_busta_firmata(b"MI non e' base64 valido!!")


def test_estrae_il_documento_senza_verifica():
    pdf = _pdf("Offerta economica")
    contenuto, nome, rapporto = busta_autonoma.apri(_busta(pdf), "offerta.pdf.p7m")
    assert contenuto == pdf and nome == "offerta.pdf"
    assert rapporto["esito"] is None and rapporto["livelli"] == 1 and rapporto["firme"] == []
    assert "non verificata" in rapporto["riepilogo"]


def test_busta_annidata_base64_e_nome_senza_estensione():
    pdf = _pdf("Contratto")
    doppia = _busta(_busta(pdf))                                          # contratto.pdf.p7m.p7m
    contenuto, nome, rapporto = busta_autonoma.apri(doppia, "contratto.pdf.p7m.p7m")
    assert contenuto == pdf and nome == "contratto.pdf" and rapporto["livelli"] == 2
    pem = b"-----BEGIN PKCS7-----\n" + base64.encodebytes(_busta(pdf)) + b"-----END PKCS7-----\n"
    contenuto, nome, _ = busta_autonoma.apri(pem, "busta.p7m")            # il nome non dice il formato: dal contenuto
    assert contenuto == pdf and nome == "busta.pdf"


def test_buste_illeggibili():
    with pytest.raises(busta_autonoma.BustaIllegibile, match="Firma staccata"):
        busta_autonoma.apri(_busta(None), "offerta.pdf.p7m")
    with pytest.raises(busta_autonoma.BustaIllegibile, match="non contiene una busta"):
        busta_autonoma.apri(b"questo non e' un p7m", "offerta.pdf.p7m")
    with pytest.raises(busta_autonoma.BustaIllegibile, match="illeggibile"):
        busta_autonoma.apri(_busta(b"x" * 200)[:60], "offerta.pdf.p7m")   # troncata


def test_server_apri_busta_con_il_motore_autonomo(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "firma_busta", busta_autonoma)
    p = tmp_path / "cmp_x_a.p7m"
    p.write_bytes(_busta(_pdf("Offerta")))
    estratto, firma = server.apri_busta(p, "offerta.pdf.p7m")
    assert estratto.suffix == ".pdf" and estratto.read_bytes().startswith(b"%PDF")
    assert firma["esito"] is None and firma["documento"] == "offerta.pdf"
    semplice = tmp_path / "cmp_x_b.pdf"
    semplice.write_bytes(_pdf("ciao"))
    assert server.apri_busta(semplice, "relazione.pdf") == (semplice, None)   # non firmato: resta com'è
    rotta = tmp_path / "cmp_x_c.p7m"
    rotta.write_bytes(b"non una busta")
    with pytest.raises(DocumentError, match="non contiene una busta"):
        server.apri_busta(rotta, "rotta.pdf.p7m")
    exe = tmp_path / "cmp_x_d.p7m"
    exe.write_bytes(_busta(b"MZ programma"))
    with pytest.raises(DocumentError, match=".exe"):
        server.apri_busta(exe, "programma.exe.p7m")


def _confronta(tmp_path, monkeypatch, busta: bytes, pdf: bytes, nome: str = "contratto.pdf.p7m") -> dict:
    """Confronto intero (worker run_compare) fra la busta (caricata col nome `nome`) e il PDF non firmato, col
    motore autonomo."""
    monkeypatch.setattr(server, "firma_busta", busta_autonoma)
    monkeypatch.setattr(server.storico, "CARTELLA", tmp_path / "storico")
    job_id = uuid.uuid4().hex[:12]
    a, b = tmp_path / f"cmp_{job_id}_a{Path(nome).suffix}", tmp_path / f"cmp_{job_id}_b.pdf"
    a.write_bytes(busta)
    b.write_bytes(pdf)
    with server.JOBS_LOCK:
        server.JOBS[job_id] = {"id": job_id, "status": "queued", "message": "", "cancel": False, "results": [],
                               "name_a": nome, "name_b": "contratto.pdf"}
    try:
        server.run_compare(job_id, a, b, nome, "contratto.pdf", "tesseract", 150, "ita+eng",
                           False, True, [], True)
        job = server.get_job(job_id)
        assert job["status"] == "done", job["message"]
        # i tre report si costruiscono anche con la firma non verificata (esito None)
        assert server.build_report_pdf(job)[:4] == b"%PDF"
        assert server.build_report_docx(job)[:2] == b"PK"
        assert server.build_report_xlsx(job)[:2] == b"PK"
        return job
    finally:
        with server.JOBS_LOCK:
            server.JOBS.pop(job_id, None)
            server.PREVIEWS.pop(job_id, None)


def test_confronto_intero_con_busta_senza_firmatari(tmp_path, monkeypatch):
    pdf = _pdf("Contratto di fornitura\nImporto complessivo 1.250,00 euro")
    job = _confronta(tmp_path, monkeypatch, _busta(pdf), pdf)
    assert job["diff_count"] == 0
    assert job["firma_a"]["esito"] is None and job["firma_b"] is None
    assert job["firma_nota"].startswith("Solo A è firmato digitalmente (firma non verificata)")


@pytest.mark.skipif(not FIRMA_PY.exists(), reason="motore della firma non installato (shared/firma/installa.bat)")
def test_confronto_intero_con_firma_vera(tmp_path, monkeypatch):
    """Busta firmata dall'ente di prova del motore (test_firma.py): il motore autonomo ne legge il firmatario."""
    pdf = _pdf("Contratto di fornitura\nImporto complessivo 1.250,00 euro")
    (tmp_path / "originale.pdf").write_bytes(pdf)
    script = ("import sys; sys.path.insert(0, sys.argv[1]); import test_firma as t\n"
              "from pathlib import Path\n"
              "ca, k = t.ente(); c, ck = t.titolare(ca, k)\n"
              "Path(sys.argv[3]).write_bytes(t.p7m(Path(sys.argv[2]).read_bytes(), c, ck))\n")
    subprocess.run([str(FIRMA_PY), "-c", script, str(FIRMA), str(tmp_path / "originale.pdf"),
                    str(tmp_path / "busta.p7m")], check=True, timeout=120)
    job = _confronta(tmp_path, monkeypatch, (tmp_path / "busta.p7m").read_bytes(), pdf)
    firma = job["firma_a"]
    assert job["diff_count"] == 0 and firma["esito"] is None
    assert firma["firme"][0]["firmatario"] == "Mario Rossi"
    assert "non verificata" in firma["firme"][0]["motivi"][0]
    assert "Mario Rossi" in firma["riepilogo"]


# ---------------------------------------------------------------------------------------------------------------
# busta_autonoma, voce 122: buste .tsd e .m7m, PDF firmati dentro, .p7s
# ---------------------------------------------------------------------------------------------------------------
QUANDO = datetime(2026, 11, 30, 9, 0, tzinfo=UTC)


def _token(quando=QUANDO) -> cms.ContentInfo:
    """Token di marca temporale (SignedData con TSTInfo) senza firma dell'ente: qui la marca si legge e basta."""
    tst = tsp.TSTInfo({"version": "v1", "policy": "1.2.3.4.5", "serial_number": 7, "gen_time": quando,
                       "message_imprint": {"hash_algorithm": {"algorithm": "sha256"}, "hashed_message": b"\0" * 32}})
    return cms.ContentInfo({"content_type": "signed_data", "content": cms.SignedData({
        "version": "v3", "digest_algorithms": [], "encap_content_info": {"content_type": "tst_info", "content": tst},
        "signer_infos": []})})


def _tsd(contenuto: bytes, nome: str | None = "contratto.pdf.p7m", token=None) -> bytes:
    """Busta .tsd (RFC 5544): `contenuto` con la marca accanto. nome None = senza metadati (campo facoltativo)."""
    valori = {"version": "v1", "content": contenuto, "temporal_evidence": tsp.Evidence({"tst_evidence": [
        {"time_stamp": cms.EncapsulatedContentInfo.load((token or _token()).dump())}]})}
    if nome is not None:
        valori["meta_data"] = {"hash_protected": False, "file_name": nome}
    return cms.ContentInfo({"content_type": "timestamped_data", "content": tsp.TimeStampedData(valori)}).dump()


def _m7m(p7m: bytes | None, token=None) -> bytes:
    """Busta .m7m come la scrive Dike: messaggio MIME col .p7m e la risposta del servizio di marcatura (.tsr).
    p7m None = messaggio con la sola marca (busta incompleta)."""
    risposta = tsp.TimeStampResp({"status": {"status": "granted"}, "time_stamp_token": token or _token()}).dump()
    b = "----=_Parte_0_prova"
    righe = ["MIME-Version: 1.0", f'Content-Type: multipart/mixed; boundary="{b}"', ""]
    if p7m is not None:
        righe += [f"--{b}", 'Content-Type: application/pkcs7-mime; name="contratto.pdf.p7m"',
                  "Content-Transfer-Encoding: base64", "", base64.encodebytes(p7m).decode().strip()]
    righe += [f"--{b}", 'Content-Type: application/timestamp-reply; name="contratto.tsr"',
              "Content-Transfer-Encoding: base64", "", base64.encodebytes(risposta).decode().strip(), f"--{b}--", ""]
    return "\r\n".join(righe).encode()


def test_riconosce_tsd_m7m_p7s_e_lascia_stare_i_pdf_firmati():
    p7m = _busta(_pdf("prova"))
    assert busta_autonoma.e_busta_firmata(_tsd(p7m)[:64])                 # .tsd dal contenuto, anche solo la testa
    assert busta_autonoma.e_busta_firmata(_m7m(p7m))                      # .m7m dal contenuto (MIME con la marca)
    assert busta_autonoma.e_busta_firmata(b"qualunque", "offerta.pdf.p7m.TSD")
    assert busta_autonoma.e_busta_firmata(b"qualunque", "offerta.pdf.m7m")
    # un messaggio di posta qualunque col .p7m allegato ma senza marca non è un .m7m
    eml = _m7m(p7m).replace(b"timestamp-reply", b"octet-stream").replace(b"contratto.tsr", b"allegato.bin")
    assert not busta_autonoma.e_busta_firmata(eml)
    assert busta_autonoma.e_firma_staccata("contratto.pdf.P7S") and not busta_autonoma.e_firma_staccata("a.pdf")
    # PDF firmati dentro: qui restano PDF qualunque (nessuna verifica nella versione autonoma)
    assert busta_autonoma.e_pdf_firmato(_pdf("x") + b"/ByteRange [0 10 20 30]") is False


@pytest.mark.parametrize("formato", ["tsd", "m7m"])
def test_estrae_da_tsd_e_m7m_senza_verifica(formato):
    pdf = _pdf("Offerta economica")
    busta = _tsd(_busta(pdf)) if formato == "tsd" else _m7m(_busta(pdf))
    nome = "offerta.pdf.p7m.tsd" if formato == "tsd" else "offerta.pdf.m7m"
    contenuto, nome_doc, rapporto = busta_autonoma.apri(busta, nome)
    assert contenuto == pdf and nome_doc == "offerta.pdf"
    assert rapporto["formato"] == formato and rapporto["livelli"] == 1 and rapporto["esito"] is None
    marca = rapporto["marche"][0]
    assert marca["data"].startswith("2026-11-30T09:00") and marca["esito"] is None and marca["valida"] is None
    assert "marca temporale del 30/11/2026 (non verificata)" in rapporto["riepilogo"]
    # anche senza nome utile: il formato lo dice il contenuto
    assert busta_autonoma.apri(busta, "busta")[2]["formato"] == formato


@pytest.mark.parametrize("nome", [None, "a.p7m", "contratto.pdf.p7m"])
def test_tsd_col_nome_corto_non_e_un_p7m(nome):
    """Con un nome corto (o senza metadati) l'OID SignedData del .p7m dentro cade nei primi 64 byte della .tsd:
    la si deve riconoscere lo stesso come .tsd, non come .p7m da aprire (che fallirebbe)."""
    pdf = _pdf("Contratto")
    contenuto, _, rapporto = busta_autonoma.apri(_tsd(_busta(pdf), nome), "contratto.pdf.p7m.tsd")
    assert contenuto == pdf and rapporto["formato"] == "tsd" and rapporto["livelli"] == 1


def test_tsd_col_documento_solo_marcato():
    pdf = _pdf("Verbale")
    contenuto, nome, rapporto = busta_autonoma.apri(_tsd(pdf, "verbale.pdf"), "verbale.pdf.tsd")
    assert contenuto == pdf and nome == "verbale.pdf"
    assert rapporto["livelli"] == 0 and rapporto["firme"] == []
    assert rapporto["riepilogo"] == "Documento con marca temporale del 30/11/2026 (non verificata)"


def test_buste_marcate_illeggibili():
    with pytest.raises(busta_autonoma.BustaIllegibile, match="non contiene un documento firmato"):
        busta_autonoma.apri(_m7m(None), "offerta.pdf.m7m")
    with pytest.raises(busta_autonoma.BustaIllegibile, match="illeggibile"):
        busta_autonoma.apri(_tsd(_busta(_pdf("x")))[:200], "offerta.pdf.p7m.tsd")    # troncata
    with pytest.raises(busta_autonoma.BustaIllegibile, match=r"Il file \.m7m non contiene una busta"):
        busta_autonoma.apri(b"non sono una busta", "offerta.pdf.m7m")
    with pytest.raises(busta_autonoma.BustaIllegibile, match="Firma staccata .p7s"):
        busta_autonoma.apri(_busta(None), "offerta.pdf.p7s")


def test_server_col_motore_autonomo_tsd_pdf_firmato_e_p7s(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "firma_busta", busta_autonoma)
    p = tmp_path / "cmp_x_a.tsd"
    p.write_bytes(_tsd(_busta(_pdf("Offerta"))))
    estratto, firma = server.apri_busta(p, "offerta.pdf.p7m.tsd")
    assert estratto.suffix == ".pdf" and estratto.read_bytes().startswith(b"%PDF")
    assert firma["formato"] == "tsd" and firma["esito"] is None and firma["documento"] == "offerta.pdf"
    assert firma["marche"][0]["data"].startswith("2026-11-30") and firma["marche"][0]["esito"] is None
    # PDF firmato dentro: nella versione autonoma è un PDF qualunque (niente scheda della firma)
    pades = tmp_path / "cmp_x_b.pdf"
    pades.write_bytes(_pdf("Contratto") + b"\n9 0 obj\n<< /Type /Sig /ByteRange [0 10 20 30] >>\nendobj\n")
    assert server.apri_busta(pades, "contratto.pdf") == (pades, None)
    p7s = tmp_path / "cmp_x_c.p7s"
    p7s.write_bytes(_busta(None))
    with pytest.raises(DocumentError, match="Firma staccata .p7s: serve anche il documento firmato"):
        server.apri_busta(p7s, "contratto.pdf.p7s")


def test_confronto_intero_con_busta_m7m(tmp_path, monkeypatch):
    pdf = _pdf("Contratto di fornitura\nImporto complessivo 1.250,00 euro")
    job = _confronta(tmp_path, monkeypatch, _m7m(_busta(pdf)), pdf, "contratto.pdf.m7m")
    assert job["diff_count"] == 0
    assert job["firma_a"]["formato"] == "m7m" and job["firma_a"]["esito"] is None
    # busta di prova senza firmatari: come nel motore, il riepilogo parla della sola marca
    assert server._righe_firme(job)[0] == ("Firma digitale A (busta .m7m con marca temporale): Documento con marca "
                                           "temporale del 30/11/2026 (non verificata)")


@pytest.mark.skipif(not FIRMA_PY.exists(), reason="motore della firma non installato (shared/firma/installa.bat)")
def test_tsd_m7m_e_pdf_firmato_veri(tmp_path, monkeypatch):
    """Buste .tsd/.m7m e PDF firmato dentro fatti dall'ente di prova del motore (firma e marca vere): il motore
    autonomo legge firmatario e data della marca senza verificarle; il PDF firmato resta un PDF qualunque."""
    pdf = _pdf("Contratto di fornitura\nImporto complessivo 1.250,00 euro")
    (tmp_path / "originale.pdf").write_bytes(pdf)
    script = ("import hashlib, sys; sys.path.insert(0, sys.argv[1]); import test_firma as t\n"
              "from datetime import timedelta\n"
              "from pathlib import Path\n"
              "c = Path(sys.argv[2]); pdf = (c / 'originale.pdf').read_bytes()\n"
              "ca, k = t.ente(); f, fk = t.titolare(ca, k); tsa, tk = t.titolare(ca, k, tsa=True, cn='Marca di Prova')\n"
              "der = t.p7m(pdf, f, fk)\n"
              "tok = t.token_marca(hashlib.sha256(der).digest(), tsa, tk, t.ADESSO - timedelta(minutes=1))\n"
              "(c / 'busta.tsd').write_bytes(t.busta_tsd(der, tok))\n"
              "(c / 'busta.m7m').write_bytes(t.busta_m7m(der, tok))\n"
              "(c / 'pades.pdf').write_bytes(t.aggiungi_firma_pdf(pdf, 900, t.firmatore_cades(f, fk)))\n")
    subprocess.run([str(FIRMA_PY), "-c", script, str(FIRMA), str(tmp_path)], check=True, timeout=120)
    for file, nome in (("busta.tsd", "contratto.pdf.p7m.tsd"), ("busta.m7m", "contratto.pdf.m7m")):
        contenuto, nome_doc, rapporto = busta_autonoma.apri((tmp_path / file).read_bytes(), nome)
        assert contenuto == pdf and nome_doc == "contratto.pdf"
        assert rapporto["firme"][0]["firmatario"] == "Mario Rossi" and rapporto["esito"] is None
        assert rapporto["marche"][0]["data"] and rapporto["marche"][0]["ente"] == "Prova Costruzioni"
    job = _confronta(tmp_path, monkeypatch, (tmp_path / "busta.tsd").read_bytes(), pdf, "contratto.pdf.p7m.tsd")
    assert job["diff_count"] == 0 and job["firma_a"]["firme"][0]["firmatario"] == "Mario Rossi"
    pades = tmp_path / "cmp_x_b.pdf"
    pades.write_bytes((tmp_path / "pades.pdf").read_bytes())
    assert server.apri_busta(pades, "contratto.pdf") == (pades, None)


# ---------------------------------------------------------------------------------------------------------------
# autonomo
# ---------------------------------------------------------------------------------------------------------------
def test_porta_occupata_si_passa_alla_successiva(monkeypatch):
    with socket.socket() as occupata:
        occupata.bind(("127.0.0.1", 0))
        occupata.listen(1)
        porta = occupata.getsockname()[1]
        assert not autonomo.porta_libera(porta)
        monkeypatch.setattr(autonomo, "PORTA_PREFERITA", porta)
        scelta = autonomo.scegli_porta()
        assert scelta is not None and porta < scelta <= porta + autonomo.PORTE_DI_RISERVA
        # sulla porta risponde qualcosa che non è Confronto Documenti (non parla nemmeno HTTP): non è "già aperto"
        assert not autonomo.gia_aperto(porta)


def test_cartella_dati(monkeypatch, tmp_path):
    monkeypatch.delenv("CONFRONTO_DATI", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert autonomo.cartella_dati() == tmp_path / "Confronto Documenti"
    monkeypatch.setenv("CONFRONTO_DATI", str(tmp_path / "altrove"))
    assert autonomo.cartella_dati() == tmp_path / "altrove"
