# "><(((º> sabusabu <º)))><"
"""Voce 19 (01/12/2026): lettura di un attestato per precompilare la «Nuova scadenza».

Proposta dal testo (tipo, persona, date, numero), ordine dei motori di lettura (testo del PDF, OCR Documenti,
Tesseract) e la rotta POST /api/scadenze/leggi-attestato sui tipi veri del database di prova. I programmi
esterni (pdftotext, Tesseract) e OCR Documenti sono sostituiti dove servono: si prova lo Scadenzario.
"""
import io
from datetime import date

import pytest

import app as modulo_app
import attestati


@pytest.fixture()
def client():
    modulo_app.app.config["TESTING"] = True
    with modulo_app.app.test_client() as c:
        yield c

TIPI = [
    {"id": 1, "nome": "Formazione generale + specifica lavoratori (agg.)", "soggetto": "dipendente", "validita_mesi": 60},
    {"id": 2, "nome": "Aggiornamento Preposto", "soggetto": "dipendente", "validita_mesi": 24},
    {"id": 3, "nome": "Visita medica idoneità", "soggetto": "dipendente", "validita_mesi": 12},
    {"id": 4, "nome": "Patentino PLE", "soggetto": "dipendente", "validita_mesi": 60},
]
ROSSI = {"id": 7, "nome": "Mario", "cognome": "Rossi", "codice_fiscale": "RSSMRA80E12G273X"}
OGGI = date(2026, 12, 1)

PREPOSTO = """ATTESTATO DI FREQUENZA n. 2025/0418
Si attesta che il Sig. ROSSI MARIO nato a Palermo il 12/05/1980 C.F. RSSMRA80E12G273X
ha frequentato il corso di AGGIORNAMENTO PER PREPOSTI (art. 37 D.Lgs. 81/08) della durata di 6 ore
svolto dal 03/03/2025 al 04/03/2025. Palermo, li 05/03/2025"""


def test_preposto_con_scadenza_calcolata_dalla_validita():
    p = attestati.proponi(PREPOSTO, TIPI, [ROSSI], oggi=OGGI)
    assert (p["tipo_id"], p["soggetto_id"], p["persona"], p["codice_fiscale"]) == (2, 7, "Rossi Mario", "RSSMRA80E12G273X")
    # la data di nascita non è il rilascio; il rilascio è la data in fondo, la scadenza = rilascio + 24 mesi
    assert (p["data_rilascio"], p["data_scadenza"], p["scadenza_calcolata"]) == ("2025-03-05", "2027-03-05", True)
    assert p["documento_rif"] == "2025/0418"
    assert p["mancano"] == []


def test_scadenza_scritta_vince_e_persona_dal_nome():
    testo = ("GIUDIZIO DI IDONEITÀ ALLA MANSIONE - Lavoratore: Mario Rossi. Visita del 10 giugno 2026. "
             "Esito: idoneo. Prossima visita entro il 15/06/2027")
    p = attestati.proponi(testo, TIPI, [{**ROSSI, "codice_fiscale": None}], oggi=OGGI)
    assert (p["tipo_id"], p["soggetto_id"]) == (3, 7)
    assert (p["data_rilascio"], p["data_scadenza"], p["scadenza_calcolata"]) == ("2026-06-10", "2027-06-15", False)


def test_cosa_manca_quando_il_testo_non_basta():
    p = attestati.proponi("Documento qualsiasi senza date né nomi", TIPI, [ROSSI], oggi=OGGI)
    assert p["tipo_id"] is None and p["soggetto_id"] is None
    assert p["mancano"] == ["tipo di scadenza", "persona", "data di rilascio", "data di scadenza"]


def test_aggiungi_mesi_fine_mese():
    assert attestati.aggiungi_mesi(date(2024, 1, 31), 1) == date(2024, 2, 29)
    assert attestati.aggiungi_mesi(date(2025, 3, 5), 24) == date(2027, 3, 5)


def test_ordine_dei_motori(monkeypatch, tmp_path):
    monkeypatch.setattr(attestati, "_testo_pdf", lambda percorso: PREPOSTO)            # PDF col testo dentro
    assert attestati.leggi_testo(b"%PDF-1.7", "a.pdf") == (PREPOSTO, "testo del PDF")
    monkeypatch.setattr(attestati, "_testo_pdf", lambda percorso: "")                   # scansione
    letti = []
    ocr = lambda dati, nome: letti.append(nome) or "letto da OCR Documenti"            # noqa: E731
    assert attestati.leggi_testo(b"%PDF-1.7", "scansione.pdf", ocr) == ("letto da OCR Documenti", "OCR Documenti")
    assert attestati.leggi_testo(b"\x89PNG....", "foto.png", ocr)[1] == "OCR Documenti"
    assert letti == ["scansione.pdf", "foto.png"]
    # OCR Documenti spento (None) o in errore: Tesseract sul PC
    monkeypatch.setattr(attestati, "_tesseract_su", lambda percorso, cartella: "letto da Tesseract")
    assert attestati.leggi_testo(b"%PDF-1.7", "s.pdf", lambda d, n: None) == ("letto da Tesseract", "Tesseract")

    def rotto(d, n):
        raise ConnectionError("giù")
    assert attestati.leggi_testo(b"%PDF-1.7", "s.pdf", rotto)[1] == "Tesseract"
    with pytest.raises(attestati.AttestatoErrore):
        attestati.leggi_testo(b"MZ", "programma.exe")


def test_rotta_propone_i_campi_sui_tipi_veri(client, monkeypatch):
    d = client.post("/api/dipendenti", json={"nome": "Mario", "cognome": "Rossi",
                                             "codice_fiscale": "RSSMRA80E12G273X"}).get_json()
    monkeypatch.setattr(attestati, "leggi_testo", lambda dati, nome, ocr_documenti=None: (PREPOSTO, "OCR Documenti"))
    r = client.post("/api/scadenze/leggi-attestato",
                    data={"file": (io.BytesIO(b"%PDF-1.7 attestato"), "attestato preposto.pdf")},
                    content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    j = r.get_json()
    assert j["motore"] == "OCR Documenti"
    assert j["proposta"]["tipo_nome"] == "Aggiornamento Preposto"
    assert j["proposta"]["soggetto_id"] == d["id"]
    assert j["proposta"]["data_rilascio"] == "2025-03-05"
    assert "PREPOSTI" in j["estratto"]
    assert client.post("/api/scadenze/leggi-attestato", data={}, content_type="multipart/form-data").status_code == 400


def test_rotta_formato_non_gestito(client):
    r = client.post("/api/scadenze/leggi-attestato", data={"file": (io.BytesIO(b"MZ"), "virus.exe")},
                    content_type="multipart/form-data")
    assert r.status_code == 400
    assert "Formato non gestito" in r.get_json()["errore"]
