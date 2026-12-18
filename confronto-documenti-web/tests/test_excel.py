# "><(((º> sabusabu <º)))><"
"""Excel nel confronto online (18/12/2026): i .xlsx si leggono come testo (un foglio = una pagina, una riga del
foglio = una riga, celle separate da tabulazione: confronta_pdf._xlsx_text) e il job dice quali lati non hanno
l'immagine delle pagine (testo_a / testo_b), così l'anteprima mostra il testo invece di un'immagine che non c'è.
Prima un .xlsx era «formato non supportato» e l'anteprima di Word e testo restava con l'immagine rotta."""
from __future__ import annotations

import datetime
import io
import json

from openpyxl import Workbook

import confronta_pdf
from test_solo_testo import _carica, _confronta, _pdf, client  # noqa: F401 - client è la fixture


def _xlsx(fogli: dict[str, list[list]]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for nome, righe in fogli.items():
        ws = wb.create_sheet(nome)
        for r in righe:
            ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


COMPUTO = [
    ["Voce", "Descrizione", "Quantità", "Prezzo", "Importo"],
    ["A.01", "Scavo di sbancamento in terreno di qualsiasi natura", 1250, 12.5, 15625],
    ["A.02", "Calcestruzzo per fondazioni classe C25/30", 340.75, 142, 48386.5],
    [None, None, None, None, None],
    ["A.03", "Acciaio per armature B450C", 28000, 1.35, 37800, None, None],
    ["Consegna", datetime.datetime(2026, 12, 18), True],
]


def test_xlsx_letto_come_testo(tmp_path):
    f = tmp_path / "computo.xlsx"
    f.write_bytes(_xlsx({"Computo": COMPUTO, "Vuoto": [], "Note": [["Prezzi  al netto\ndi IVA"]]}))
    doc = confronta_pdf.open_document(f)
    assert doc.count == 2 and doc.has_images is False        # il foglio vuoto non è una pagina
    righe = doc.embedded_text(0).split("\n")
    assert righe[1] == "A.01\tScavo di sbancamento in terreno di qualsiasi natura\t1250\t12.5\t15625"
    assert righe[2].endswith("340.75\t142\t48386.5")
    assert len(righe) == 5                                    # la riga vuota non c'è
    assert righe[3].endswith("37800")                         # celle vuote in coda tolte
    assert righe[4] == "Consegna\t18/12/2026\tVERO"
    assert doc.embedded_text(1) == "Prezzi al netto di IVA"   # a capo dentro la cella = spazio
    assert doc.render_preview(0) is None


def test_api_due_excel(client):
    cambiato = [list(r) for r in COMPUTO]
    cambiato[2][3] = 148                                       # prezzo del calcestruzzo
    a = _carica("computo.xlsx", _xlsx({"Computo": COMPUTO, "Riepilogo": [["Totale", 101811.5]]}))
    b = _carica("computo-rev.xlsx", _xlsx({"Computo": cambiato, "Riepilogo": [["Totale", 101811.5]]}))
    fine = _confronta(client, a, b)
    assert fine["testo_a"] is True and fine["testo_b"] is True
    assert fine["diff_count"] == 1 and len(fine["results"]) == 2
    assert len(fine["riepilogo"]) == 1
    assert " 142 " in fine["riepilogo"][0]["a"] and " 148 " in fine["riepilogo"][0]["b"]
    # niente immagini per questi documenti: l'interfaccia lo sa da testo_a/testo_b e non le chiede
    assert client.get(f"/api/jobs/{fine['id']}/page/1/a").status_code == 404
    for est in ("docx", "xlsx", "pdf"):
        assert client.get(f"/api/jobs/{fine['id']}/report.{est}").status_code == 200, est

    uguale = _confronta(client, _carica("x.xlsx", _xlsx({"Computo": COMPUTO})), _carica("y.xlsx", _xlsx({"Altro nome": COMPUTO})))
    assert uguale["diff_count"] == 0                           # il nome del foglio non è testo


def test_api_excel_contro_il_suo_pdf(client):
    righe = [" ".join("" if v is None else confronta_pdf._xlsx_cella(v) for v in r) for r in COMPUTO if any(v is not None for v in r)]
    fine = _confronta(client, _carica("computo.xlsx", _xlsx({"Computo": COMPUTO})), _carica("computo.pdf", _pdf([righe])))
    assert fine["diff_count"] == 0, [op for p in fine["results"] for op in p["ops"] if op["type"] != "equal"]
    assert fine["testo_a"] is True and fine["testo_b"] is False
    assert client.get(f"/api/jobs/{fine['id']}/page/1/b").mimetype == "image/jpeg"


def test_api_xls_vecchio_dice_cosa_fare(client):
    a = _carica("vecchio.xls", b"\xd0\xcf\x11\xe0 non importa")
    b = _carica("nuovo.xlsx", _xlsx({"F": [["a"]]}))
    r = client.post("/api/compare", json={"a": a, "b": b, "opzioni": {}})
    fine = json.loads(r.get_data(as_text=True).splitlines()[-1])
    assert fine["status"] == "error" and "salvarlo come .xlsx" in fine["message"]
    r = client.post("/api/compare", json={"a": _carica("x.exe", b"MZ"), "b": b, "opzioni": {}})
    assert r.status_code == 400


def test_api_excel_righe_con_le_celle_per_la_griglia(client):
    """Anteprima a griglia (18/12/2026): ogni riga del risultato dice quante parole ha ogni cella, per lato
    (server._metti_celle). Le celle vuote in mezzo contano zero; un documento che non è una tabella non ha niente."""
    righe = [["Voce", "Descrizione dei lavori", "Q.tà", "Prezzo"], ["A.01", "Scavo di sbancamento", 1250, 12.5],
             ["A.02", None, 340, 142], ["A.03", "Acciaio B450C", 28000, 1.35]]
    rev = [list(r) for r in righe]
    rev[1][3] = 13                                   # cambiata
    rev[2][1] = "Calcestruzzo C25/30"                # cella vuota riempita
    rev.append(["A.04", "Voce nuova", 1, 1])         # aggiunta
    fine = _confronta(client, _carica("a.xlsx", _xlsx({"F": righe})), _carica("b.xlsx", _xlsx({"F": rev})))
    ops = fine["results"][0]["ops"]
    assert ops[0]["type"] == "equal" and ops[0]["ca"] == [1, 3, 1, 1] and ops[0]["cb"] == [1, 3, 1, 1]
    cambiata = next(op for op in ops if op["type"] == "change" and any("12.5" in s["s"] for s in op["a"]))
    assert cambiata["ca"] == [1, 3, 1, 1] and cambiata["cb"] == [1, 3, 1, 1]
    vuota = next(op for op in ops if op["type"] == "change" and any("A.02" in s["s"] for s in op["a"]))
    assert vuota["ca"] == [1, 0, 1, 1] and vuota["cb"] == [1, 2, 1, 1]
    nuova = next(op for op in ops if op["type"] == "add")
    assert nuova["cb"] == [1, 2, 1, 1] and "ca" not in nuova
    # per ogni riga con le celle, il conto torna con le parole: l'interfaccia ci si affida
    for op in ops:
        for lato, chiave in (("a", "ca"), ("b", "cb")):
            if chiave in op:
                parole = " ".join(s["s"] for s in op[lato]).split() if op["type"] == "change" else op["text"].split()
                assert sum(op[chiave]) == len(parole), op

    testo = _confronta(client, _carica("a.txt", b"riga uno\nriga due\n"), _carica("b.txt", b"riga uno\nriga tre\n"))
    assert all("ca" not in op and "cb" not in op for p in testo["results"] for op in p["ops"])
