# "><(((º> sabusabu <º)))><"
"""Prove del confronto sul SOLO TESTO (solo_testo.py e l'opzione «Solo il testo» di server.run_compare).

L'idea da non rompere: due documenti con lo stesso testo e un'altra forma (righe a capo altrove, pagine che
finiscono in un altro punto, sillabazione, virgolette tipografiche, intestazioni, un .docx contro il suo PDF)
devono risultare IDENTICI; ogni parola, numero o segno cambiato deve restare una differenza.

Le prime prove chiamano il motore con le righe già pronte (veloci, dicono esattamente cosa si controlla); quelle
in fondo passano da /api/compare con PDF e .docx veri, come fa la pagina.
"""
import io
import json
import os
import sys
import tempfile
from pathlib import Path

import pytest

os.environ.pop("BLOB_READ_WRITE_TOKEN", None)
os.environ.pop("VERCEL", None)
os.environ.setdefault("CONFRONTO_DATI", tempfile.mkdtemp(prefix="confronto-web-test-"))   # di solito già da conftest.py
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pymupdf  # noqa: E402

import confronta_pdf  # noqa: E402
import server  # noqa: E402
import solo_testo  # noqa: E402

DATI = Path(os.environ["CONFRONTO_DATI"])

CONTRATTO = (
    "L'Appaltatore si obbliga a eseguire i lavori di ristrutturazione dell'edificio sito in via Roma 12 "
    "secondo il progetto esecutivo approvato dalla Committente. L'importo contrattuale è di euro 385.649,80 "
    "oltre IVA di legge. I lavori dovranno essere ultimati entro 240 giorni naturali e consecutivi dalla data "
    "del verbale di consegna. Per ogni giorno di ritardo si applica una penale dello 0,5 per mille. "
    "La Direzione Lavori verifica la contabilità ogni mese e redige lo stato di avanzamento. Il pagamento "
    "avviene entro trenta giorni dal certificato emesso dal Responsabile del procedimento. Le varianti in "
    "corso d'opera devono essere autorizzate per iscritto prima della loro esecuzione. Il collaudo si conclude "
    "entro sei mesi dal termine dei lavori con il rilascio del certificato definitivo."
).split()


def impagina(parole: list[str], larghezza: int, righe_per_pagina: int, testa: str | None = None) -> list[list[str]]:
    """Le parole messe in righe di `larghezza` caratteri e in pagine di `righe_per_pagina` righe: lo stesso
    testo esce con un'altra forma cambiando i due numeri. Con `testa` ogni pagina ha un'intestazione uguale in
    cima e il suo numero in fondo, come un documento vero."""
    righe, riga = [], ""
    for p in parole:
        if riga and len(riga) + len(p) + 1 > larghezza:
            righe.append(riga)
            riga = p
        else:
            riga = (riga + " " + p).strip()
    righe.append(riga)
    pagine = [righe[i:i + righe_per_pagina] for i in range(0, len(righe), righe_per_pagina)]
    if testa:
        pagine = [[testa] + pagina + [str(n + 1)] for n, pagina in enumerate(pagine)]
    return pagine


def diverse(esito: dict) -> list[dict]:
    """Le ops che non sono righe uguali, di tutte le pagine."""
    return [op for pagina in esito["pagine"] for op in pagina["ops"] if op["type"] != "equal"]


# --------------------------------------------------------------------------- la forma non conta

def test_stesso_testo_altra_impaginazione_nessuna_differenza():
    a = impagina(CONTRATTO, 60, 5, "COSEDIL S.p.A. - Contratto n. 5")
    b = impagina(CONTRATTO, 95, 9, "COSEDIL S.p.A. - Contratto n. 5")
    assert len(a) != len(b)                                   # davvero un altro numero di pagine
    esito = solo_testo.confronta(a, b)
    assert diverse(esito) == []
    assert len(esito["pagine"]) == len(a)                     # una voce per pagina di A
    # intestazione e numero di pagina tolti da ogni pagina dei due documenti
    assert esito["tolte"] == 2 * (len(a) + len(b))
    assert not any(p["stessa_forma"] for p in esito["pagine"])


def test_sillabazione_virgolette_legature_e_puntini_non_sono_differenze():
    a = [["Il contrat-", "to prevede l'uso di ma-", "teriali italo-", "francesi e la “certificazione” di con-",
          "formità – salvo diverso accordo… per m² 12.", "• Prima voce", "• Seconda voce"]]
    b = [["Il contratto prevede l’uso di materiali italo-francesi", 'e la "certiﬁcazione" di conformità - salvo',
          "diverso accordo... per m2 12.", "- Prima voce", " Seconda voce"]]
    assert diverse(solo_testo.confronta(a, b)) == []


def test_parola_spezzata_a_cavallo_di_due_pagine():
    a = [["Riga uno del documento", "la respon-"], ["sabilità resta all'impresa", "fine del testo"]]
    b = [["Riga uno del documento la responsabilità resta", "all'impresa fine del testo"]]
    assert diverse(solo_testo.confronta(a, b, ripetute=False)) == []


def test_docx_contro_il_suo_pdf_intestazioni_e_numeri_degli_elenchi():
    """A = .docx (un foglio solo, senza intestazioni né numeri degli elenchi automatici); B = il suo PDF."""
    a = [["Articolo primo", "L'importo è di euro 100,00 oltre IVA.", "Secondo comma del contratto firmato oggi."]]
    b = [["Ditta Rossi S.r.l. - pag. 1", "1. Articolo primo", "L'importo è di"],
         ["Ditta Rossi S.r.l. - pag. 2", "euro 100,00 oltre IVA."],
         ["Ditta Rossi S.r.l. - pag. 3", "2. Secondo comma del", "contratto firmato oggi."]]
    assert diverse(solo_testo.confronta(a, b, numerazione_auto=True)) == []
    # fra due documenti che non sono .docx il numero dell'elenco è testo: se manca si vede
    senza = diverse(solo_testo.confronta(a, b, numerazione_auto=False))
    assert {s["s"] for op in senza if op["type"] == "change" for s in op["b"] if not s["eq"]} == {"1.", "2."}


def test_intestazione_cambiata_fra_due_documenti_impaginati_resta_una_differenza():
    """Regola di confronta_pdf.righe_ripetute, da tenere anche qui: un'intestazione si toglie solo se c'è uguale
    in tutti e due. «Rev. 2» diventata «Rev. 3» in testa a ogni pagina è una modifica vera."""
    a = impagina(CONTRATTO, 60, 5, "Capitolato - Rev. 2 del 01/10/2026")
    b = impagina(CONTRATTO, 60, 5, "Capitolato - Rev. 3 del 15/10/2026")
    cambiate = diverse(solo_testo.confronta(a, b))
    assert cambiate and all("Rev." in json.dumps(op, ensure_ascii=False) for op in cambiate)


def test_numero_in_fondo_alla_pagina_che_non_e_il_numero_di_pagina_resta():
    """Un importo da solo sull'ultima riga non cresce con le pagine: non si toglie, e se cambia si vede."""
    a = [["Totale lavori", "120"], ["Totale sicurezza", "45"], ["Totale generale", "165"]]
    b = [["Totale lavori", "120"], ["Totale sicurezza", "54"], ["Totale generale", "165"]]
    esito = solo_testo.confronta(a, b)
    assert esito["tolte"] == 0
    assert len(diverse(esito)) >= 1 and "45" in json.dumps(diverse(esito))


# --------------------------------------------------------------------------- il testo conta sempre

def test_cifra_cambiata_trovata_anche_con_un_altra_impaginazione():
    cambiato = ["385.949,80" if p == "385.649,80" else p for p in CONTRATTO]
    esito = solo_testo.confronta(impagina(CONTRATTO, 60, 5), impagina(cambiato, 95, 9))
    ops = diverse(esito)
    assert len(ops) == 1 and ops[0]["type"] == "change"
    assert [s["s"] for s in ops[0]["a"] if not s["eq"]] == ["385.649,80"]
    assert [s["s"] for s in ops[0]["b"] if not s["eq"]] == ["385.949,80"]
    assert ops[0]["pb"] == 1 and 0 < ops[0]["ya"] < 1 and 0 < ops[0]["yb"] < 1
    # entra nel riepilogo «numeri e date cambiati» come le differenze del confronto di sempre
    assert [n["tipo"] for n in confronta_pdf.numeri_cambiati(ops)] == ["numero"]


def test_frase_aggiunta_e_parola_tolta():
    con_frase = CONTRATTO[:40] + "Resta ferma la garanzia decennale dell'opera.".split() + CONTRATTO[40:]
    ops = diverse(solo_testo.confronta(impagina(CONTRATTO, 60, 50), impagina(con_frase, 95, 50)))
    aggiunto = " ".join(s["s"] for op in ops if op["type"] == "change" for s in op["b"] if not s["eq"])
    aggiunto += " ".join(op["text"] for op in ops if op["type"] == "add")
    assert "garanzia decennale" in aggiunto
    assert not any(not s["eq"] for op in ops if op["type"] == "change" for s in op["a"])      # da A niente tolto

    senza_non = [p for p in "il subappalto non è ammesso senza autorizzazione scritta".split() if p != "non"]
    ops = diverse(solo_testo.confronta([["il subappalto non è ammesso", "senza autorizzazione scritta"]],
                                       [[" ".join(senza_non)]]))
    assert len(ops) == 1 and [s["s"] for s in ops[0]["a"] if not s["eq"]] == ["non"]


@pytest.mark.parametrize("a, b", [
    ("consegna entro il 31/12/2026", "consegna entro il 31/12/2027"),      # data
    ("importo di euro 1 000", "importo di euro 1000"),                     # spazio dentro un numero
    ("i lavori, eseguiti", "i lavori eseguiti"),                           # punteggiatura
    ("la Committente paga", "la committente paga"),                        # maiuscola
    ("penale dello 0,5 per mille", "penale dello 0,5 per cento"),          # parola
])
def test_modifiche_al_testo_restano_differenze(a, b):
    ops = diverse(solo_testo.confronta([[a]], [[b]]))
    assert ops and not any(op.get("incerta") for op in ops)


def test_stesse_lettere_con_altri_spazi_sono_incerte():
    """"T otale" al posto di "Totale": di solito è come il programma ha scritto il PDF. Si mostra, in grigio."""
    ops = diverse(solo_testo.confronta([["Totale dei lavori a corpo"]], [["T otale dei lavori a corpo"]]))
    assert len(ops) == 1 and ops[0]["type"] == "change" and ops[0]["incerta"] is True


def test_paragrafo_spostato_non_e_una_differenza():
    uno = "Il direttore dei lavori firma ogni stato di avanzamento entro dieci giorni.".split()
    due = "La cauzione definitiva viene svincolata dopo il collaudo provvisorio.".split()
    tre = "Ogni controversia è devoluta al tribunale di Catania in via esclusiva.".split()
    ops = diverse(solo_testo.confronta(impagina(uno + due + tre, 40, 50), impagina(due + uno + tre, 70, 50)))
    assert ops and {op["type"] for op in ops} == {"moved"}


def test_modo_tollerante_segni_e_rumore_ocr():
    a = [["Importo dei lavori: euro 1.250,00 — vedi foglio 3"]]
    b = [["lmporto dei lavori euro 1.250,00 vedi toglio 3"]]          # l/I, segni persi, una lettera letta male
    assert diverse(solo_testo.confronta(a, b)) != []
    ops = diverse(solo_testo.confronta(a, b, tolerant=True))
    assert all(op.get("incerta") for op in ops)                       # resta solo "foglio/toglio", come incerta
    # una cifra diversa non è mai rumore, neanche in modo tollerante
    c = [["lmporto dei lavori euro 1.260,00 vedi toglio 3"]]
    assert any(not op.get("incerta") for op in diverse(solo_testo.confronta(a, c, tolerant=True)))


def test_documento_vuoto_o_tutto_nuovo():
    assert diverse(solo_testo.confronta([[]], [[]])) == []
    ops = diverse(solo_testo.confronta([[]], [["testo solo nel secondo", "su due righe"]]))
    assert [op["type"] for op in ops] == ["add", "add"]
    ops = diverse(solo_testo.confronta([["testo solo nel primo"]], [[]]))
    assert [op["type"] for op in ops] == ["del"]


def test_stessa_forma_riconosciuta():
    """Stesse righe nelle due pagine: lì il confronto delle immagini ha senso (timbri, firme)."""
    a = impagina(CONTRATTO, 60, 50)
    cambiato = ["385.949,80" if p == "385.649,80" else p for p in CONTRATTO]
    esito = solo_testo.confronta(a, impagina(cambiato, 60, 50))
    assert esito["pagine"][0]["stessa_forma"] is True and len(diverse(esito)) == 1


def test_documento_lungo_in_tempi_da_un_giro():
    """300 pagine reimpaginate con qualche modifica: il confronto deve stare largamente nella riserva di fine
    giro (server.RISERVA_FINE_S, 35 s)."""
    import random
    import time
    rnd = random.Random(7)
    voci = [f"parola{i}" for i in range(3000)] + ["di", "e", "il", "la", "che", "per", "in", "del"] * 50
    base = [rnd.choice(voci) for _ in range(90_000)]
    altro = list(base)
    for k in rnd.sample(range(len(altro)), 300):
        altro[k] = "CAMBIATA"
    inizio = time.perf_counter()
    esito = solo_testo.confronta(impagina(base, 70, 45), impagina(altro, 95, 55))
    assert time.perf_counter() - inizio < 20
    # ogni parola cambiata è nel lato B di una riga modificata oppure in una riga aggiunta
    trovate = sum(s["s"].split().count("CAMBIATA") for op in diverse(esito) for s in op.get("b", []) if not s["eq"])
    trovate += sum(op["text"].split().count("CAMBIATA") for op in diverse(esito) if op["type"] == "add")
    assert trovate == 300


# --------------------------------------------------------------------------- Word in ordine

def test_docx_tabelle_al_loro_posto_e_maiuscolo_del_formato(tmp_path):
    from docx import Document
    d = Document()
    d.add_paragraph("Prima del prospetto")
    t = d.add_table(rows=2, cols=2)
    for r, riga in enumerate((("Voce", "Importo"), ("Scavi", "1.200,00"))):
        for c, testo in enumerate(riga):
            t.cell(r, c).text = testo
    p = d.add_paragraph()
    p.add_run("titolo ").font.all_caps = True               # in Word si legge TITOLO
    p.add_run("dopo il prospetto")
    f = tmp_path / "doc.docx"
    d.save(str(f))
    righe = confronta_pdf.open_document(f).embedded_text(0).splitlines()
    assert righe == ["Prima del prospetto", "Voce\tImporto", "Scavi\t1.200,00", "TITOLO dopo il prospetto"]


# --------------------------------------------------------------------------- dalla pagina: /api/compare

def _pdf(pagine: list[list[str]], corpo: float = 11, margine: float = 72) -> bytes:
    """PDF con testo selezionabile, una lista di righe per pagina."""
    doc = pymupdf.open()
    for righe in pagine:
        pagina = doc.new_page()
        y = margine
        for r in righe:
            pagina.insert_text((margine, y), r, fontsize=corpo)
            y += corpo + 5
    dati = doc.tobytes()
    doc.close()
    return dati


def _docx(paragrafi: list[str]) -> bytes:
    from docx import Document
    d = Document()
    for testo in paragrafi:
        d.add_paragraph(testo)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _carica(nome: str, dati: bytes) -> dict:
    pathname = f"caricati/{os.urandom(16).hex()}/{nome}"
    f = DATI / "caricati-locali" / pathname
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(dati)
    return {"pathname": pathname, "nome": nome}


def _confronta(client, a: dict, b: dict, opzioni: dict | None = None) -> dict:
    r = client.post("/api/compare", json={"a": a, "b": b, "opzioni": opzioni or {}})
    assert r.status_code == 200, r.get_data(as_text=True)
    fine = json.loads(r.get_data(as_text=True).splitlines()[-1])
    assert fine["status"] == "done", fine.get("message")
    return fine


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(server, "_PASSWORD", "")
    server.app.config["TESTING"] = True
    return server.app.test_client()


def test_api_due_pdf_impaginati_diversamente(client):
    testo = CONTRATTO * 3
    cambiato = list(testo)
    cambiato[testo.index("385.649,80")] = "385.949,80"
    a = _carica("contratto-word.pdf", _pdf(impagina(testo, 60, 14, "COSEDIL S.p.A. - Contratto n. 5")))
    b_uguale = _carica("contratto-altro.pdf", _pdf(impagina(testo, 80, 22, "COSEDIL S.p.A. - Contratto n. 5"), 9))
    b_cambiato = _carica("contratto-rev.pdf", _pdf(impagina(cambiato, 80, 22, "COSEDIL S.p.A. - Contratto n. 5"), 9))

    uguale = _confronta(client, a, b_uguale)
    assert uguale["diff_count"] == 0 and uguale["riepilogo"] == []
    assert "impaginati in modo diverso" in uguale["message"]
    assert all(p["status"] == "equal" and p["solo_testo"] and p["boxes"] == [] for p in uguale["results"])

    # Spento, è il confronto riga per riga di sempre: con un'altra impaginazione trova differenze ovunque.
    a2 = _carica("contratto-word.pdf", _pdf(impagina(testo, 60, 14, "COSEDIL S.p.A. - Contratto n. 5")))
    b2 = _carica("contratto-altro.pdf", _pdf(impagina(testo, 80, 22, "COSEDIL S.p.A. - Contratto n. 5"), 9))
    assert _confronta(client, a2, b2, {"solo_testo": "0"})["diff_count"] > 1

    a3 = _carica("contratto-word.pdf", _pdf(impagina(testo, 60, 14, "COSEDIL S.p.A. - Contratto n. 5")))
    rev = _confronta(client, a3, b_cambiato)
    assert rev["diff_count"] == 1 and len(rev["riepilogo"]) == 1
    voce = rev["riepilogo"][0]
    assert "385.649,80" in voce["a"] and "385.949,80" in voce["b"] and voce["tipo"] == "numero"
    # l'anteprima c'è per ogni pagina dei due documenti, anche se non stanno più in coppia
    pagine_b = max(op["pb"] for p in rev["results"] for op in p["ops"])
    for n in range(1, pagine_b + 1):
        assert client.get(f"/api/jobs/{rev['id']}/page/{n}/b").mimetype == "image/jpeg"
    for est in ("docx", "xlsx", "pdf"):
        assert client.get(f"/api/jobs/{rev['id']}/report.{est}").status_code == 200, est


def test_api_docx_contro_pdf(client):
    paragrafi = [" ".join(CONTRATTO[i:i + 30]) for i in range(0, len(CONTRATTO), 30)]
    pdf = _pdf(impagina(CONTRATTO, 70, 6, "Bozza di contratto - Cosedil"))
    fine = _confronta(client, _carica("bozza.docx", _docx(paragrafi)), _carica("bozza.pdf", pdf))
    assert fine["diff_count"] == 0, [op for p in fine["results"] for op in p["ops"] if op["type"] != "equal"]
    assert len(fine["results"]) == 1                          # il .docx è un foglio solo: una voce

    paragrafi[1] = paragrafi[1].replace("240 giorni", "180 giorni")
    fine = _confronta(client, _carica("bozza.docx", _docx(paragrafi)), _carica("bozza.pdf", pdf))
    assert fine["diff_count"] == 1
    assert [(n["a"].count("180"), n["b"].count("240")) for n in fine["riepilogo"]] == [(1, 1)]
