# "><(((º> sabusabu <º)))><"
"""Pagina «Moduli» (voce 63, 01/12/2026): le API di vfp_gui.py sopra moduli.py, con un server HTTP vero su una porta
libera e sessioni finte. Si usano i moduli di esempio della cartella moduli/ (le maschere vere arriveranno come altri
file JSON): caricamento dal browser, allegati della posta per riferimento, bozza, conferma con il PDF, permessi.
Dal 07/12/2026 anche le origini «cartella» (MODULI_CARTELLE, con i tentativi di uscire dalla cartella) e «DMS»
(SkyTower finto di test_estrai_dms: sfoglia, compila, identita' di chi usa la pagina, formato controllato prima)."""
import _winapi
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from tests import ROOT  # noqa: F401
import auth
import env_config
import vfp_gui
from tests.test_estrai_dms import FintoSkyTower
from tests.test_moduli import DDT


class ModuliPaginaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        posta = d / "arch" / "20261005_100000_aaaaaaaaaa"
        posta.mkdir(parents=True)
        (posta / "ddt.txt").write_text(DDT, encoding="utf-8")
        (d / "segreto.txt").write_text("non leggibile")
        # cartella d'origine: un DDT in alto, uno in una sottocartella, file che l'elenco deve scartare e una junction
        # verso la cartella di sopra (dove c'e' segreto.txt), come potrebbe trovarsi su una cartella di rete
        scan = d / "scansioni"
        (scan / "2026").mkdir(parents=True)
        (scan / "ddt.txt").write_text(DDT, encoding="utf-8")
        (scan / "2026" / "ddt2.txt").write_text(DDT, encoding="utf-8")
        for n in (".nascosto.txt", "~$temp.docx", "virus.exe"):
            (scan / n).write_text("x")
        _winapi.CreateJunction(str(d), str(scan / "collegamento"))
        cls.settings = dict(env_config.DEFAULTS, MAIL_ARCHIVE_DIR=str(d / "arch"), MODULI_ARCHIVIO=str(d / "archivio"),
                            MODULI_DIR=str(ROOT / "moduli"), MODULI_AI="conferma", ANTHROPIC_API_KEY="",
                            MODULI_CARTELLE=f"Scansioni DDT={scan}", POSTA_DOCUMENTI_CODA=str(d / "coda"))
        # registro delle commesse della suite temporaneo (mai shared/suite/commesse.json): la 101-003 ha la cartella dei
        # documenti con una email gia' smistata (CONTRATTI §14), la C-9 e' chiusa, la Z-1 non ha ancora la cartella
        import suite_cosedil
        posta = d / "documenti" / "101-003" / "Posta" / "2026-12-07 10.00 - fornitore@esempio.it"
        posta.mkdir(parents=True)
        (posta / "ddt 470.txt").write_text(DDT.replace("458/2026", "470/2026"), encoding="utf-8")
        (d / "documenti" / "C-9").mkdir()
        registro = d / "commesse.json"
        registro.write_text(json.dumps({"commesse": [
            {"code": "101-003", "nome": "Sede Acireale"}, {"code": "C-9", "nome": "Chiusa", "stato": "chiusa"},
            {"code": "Z-1", "nome": "Senza cartella"}]}), encoding="utf-8")
        cls.patches = [
            mock.patch.object(suite_cosedil.suite_link, "FILE_COMMESSE", registro),
            mock.patch.dict("os.environ", {"SUITE_DOCUMENTI_DIR": str(d / "documenti")}),
            mock.patch.object(env_config, "load_settings", lambda *a, **k: dict(cls.settings)),
            mock.patch.object(auth, "session", lambda token: {
                "ok": {"user": "prova", "role": "admin", "area": "documenti"},
                "doc": {"user": "ufficio", "role": "utente", "area": "documenti"},
                "mz": {"user": "officina", "role": "utente", "area": "mezzi"},
            }.get(token)),
            mock.patch.object(auth, "get_user", lambda name: {"email": ""}),
            mock.patch.object(vfp_gui.attivita, "record", lambda *a, **k: None),
        ]
        for p in cls.patches:
            p.start()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), vfp_gui.Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        for p in cls.patches:
            p.stop()
        Path(cls.tmp.name, "scansioni", "collegamento").rmdir()   # toglie solo la junction, non la cartella a cui punta
        cls.tmp.cleanup()

    def call(self, path, body=None, cookie="doc", grezzo=None, ui=True):
        """GET, POST JSON (body) o POST del file così com'è (grezzo), come fa la pagina."""
        h = {"Cookie": f"{vfp_gui.SESSION_COOKIE}={cookie}"}
        if ui:
            h["X-VFP-UI"] = "1"
        dati = None
        if body is not None:
            h["Content-Type"] = "application/json"
            dati = json.dumps(body).encode()
        elif grezzo is not None:
            h["Content-Type"] = "application/octet-stream"
            dati = grezzo
        req = Request(f"http://127.0.0.1:{self.port}{path}", data=dati, headers=h,
                      method="POST" if dati is not None else "GET")
        try:
            with urlopen(req, timeout=20) as r:
                return r.status, r.read()
        except HTTPError as e:
            return e.code, e.read()

    def json(self, *a, **k):
        code, body = self.call(*a, **k)
        return code, json.loads(body or b"{}")

    def test_elenco_e_permessi(self):
        code, d = self.json("/api/moduli")
        self.assertEqual(code, 200)
        ids = [m["id"] for m in d["moduli"]]
        self.assertIn("esempio_ddt", ids)
        self.assertEqual(d["ai"], "conferma")
        self.assertFalse(d["ai_chiave"])                                   # senza chiave l'AI non si propone
        self.assertTrue(all("pdf" not in m for m in d["moduli"]))          # niente nomi di file del server
        # nome e chiave, mai il percorso; dopo MODULI_CARTELLE le cartelle delle commesse non chiuse che esistono
        self.assertEqual(d["cartelle"], [{"n": "0", "nome": "Scansioni DDT"}, {"n": "c:101-003", "nome": "101-003 Sede Acireale"}])
        self.assertEqual(d["dms"], "")                                     # SeedDMS senza credenziali: niente DMS
        for rotta in ("/api/moduli/cartella?n=0", "/api/moduli/dms"):
            self.assertEqual(self.call(rotta, cookie="mz")[0], 403)
        for rotta in ("/api/moduli/da-cartella", "/api/moduli/da-dms"):
            self.assertEqual(self.call(rotta, {"modulo": "esempio_ddt"}, cookie="mz")[0], 403)
        # posta delle commesse: solo admin; ricevitore spento e registro vuoto
        self.assertEqual(self.call("/api/posta-commesse")[0], 403)
        code, p = self.json("/api/posta-commesse", cookie="ok")
        self.assertEqual((code, p["attiva"], p["attivo"], p["registro"]), (200, False, False, []))
        self.assertEqual(p["dominio"], "documenti.cosedilspa.com")
        self.assertEqual(self.call("/api/moduli", cookie="mz")[0], 403)    # area mezzi: niente moduli
        self.assertEqual(self.call("/api/moduli/carica?modulo=esempio_ddt&nome=x.txt", grezzo=b"x", cookie="mz")[0], 403)
        self.assertEqual(self.call("/api/moduli/carica?modulo=esempio_ddt&nome=x.txt", grezzo=b"x", ui=False)[0], 403)

    def test_caricamento_bozza_conferma_e_pdf(self):
        code, d = self.json("/api/moduli/carica?modulo=esempio_ddt&nome=ddt%20458.txt", grezzo=DDT.encode("utf-8"))
        self.assertEqual(code, 200, d)
        rec = d["record"]
        self.assertEqual((rec["stato"], rec["modulo"]), ("bozza", "esempio_ddt"))
        self.assertEqual(rec["valori"]["numero"]["valore"], "458/2026")
        self.assertIn("fornitore", rec["mancanti"])                       # senza etichetta: da scrivere a mano
        self.assertTrue(d["esito"]["leggibile"])
        self.assertFalse(d["esito"]["ai_possibile"])
        self.assertEqual(rec["origine"]["nome_file"], "ddt 458.txt")
        # conferma senza un obbligatorio: errore leggibile, il record resta in bozza
        code, e = self.json("/api/moduli/salva", {"id": rec["id"], "modifiche": {}, "conferma": True})
        self.assertEqual(code, 400)
        self.assertIn("obbligatori", e["error"])
        code, d = self.json("/api/moduli/salva", {"id": rec["id"], "modifiche": {"fornitore": "Edil Forniture S.r.l."}})
        self.assertEqual((code, d["record"]["stato"]), (200, "bozza"))
        self.assertEqual(d["record"]["valori"]["fornitore"]["fonte"], "manuale")
        self.assertEqual(self.call(f"/api/moduli/file?id={rec['id']}&quale=pdf")[0], 404)   # PDF solo dopo la conferma
        code, d = self.json("/api/moduli/salva", {"id": rec["id"], "modifiche": {}, "conferma": True})
        self.assertEqual((code, d["record"]["stato"]), (200, "confermato"), d)
        code, pdf = self.call(f"/api/moduli/file?id={rec['id']}&quale=pdf")
        self.assertEqual(code, 200)
        self.assertTrue(pdf.startswith(b"%PDF"))
        code, doc = self.call(f"/api/moduli/file?id={rec['id']}&quale=documento")
        self.assertEqual((code, doc), (200, DDT.encode("utf-8")))
        recenti = self.json("/api/moduli")[1]["recenti"]
        self.assertIn(rec["id"], [r["id"] for r in recenti])              # stesso secondo: ordine non garantito
        self.assertEqual(self.json(f"/api/moduli/record?id={rec['id']}")[1]["record"]["stato"], "confermato")
        # confermato: non si modifica più
        self.assertEqual(self.call("/api/moduli/salva", {"id": rec["id"], "modifiche": {"note": "x"}})[0], 400)

    def test_allegati_della_posta_solo_per_riferimento(self):
        code, d = self.json("/api/moduli/posta")
        self.assertEqual(code, 200)
        self.assertEqual([a["nome"] for a in d["allegati"]], ["ddt.txt"])
        self.assertNotIn("file", d["allegati"][0])                         # il percorso sul disco non esce
        rif = d["allegati"][0]["rif"]
        code, d = self.json("/api/moduli/da-posta", {"modulo": "esempio_ddt", "rif": rif})
        self.assertEqual(code, 200, d)
        self.assertEqual(d["record"]["origine"]["tipo"], "posta")
        for falso in ("../segreto.txt", "20261005_100000_aaaaaaaaaa/../../segreto.txt", str(Path(self.tmp.name) / "segreto.txt")):
            self.assertEqual(self.call("/api/moduli/da-posta", {"modulo": "esempio_ddt", "rif": falso})[0], 400)

    def test_cartella_elenco_e_compilazione(self):
        code, d = self.json("/api/moduli/cartella?n=0")
        self.assertEqual(code, 200, d)
        self.assertEqual(d["nome"], "Scansioni DDT")
        # scartati nascosti, temporanei di Office, formati non gestiti e la junction che porta fuori
        self.assertEqual(sorted(f["rel"] for f in d["file"]), ["2026/ddt2.txt", "ddt.txt"])
        self.assertTrue(all(set(f) == {"rel", "byte", "modificato"} for f in d["file"]))   # nessun percorso del disco
        self.assertFalse(d["troncato"])
        self.assertEqual([f["rel"] for f in self.json("/api/moduli/cartella?n=0&cerca=2026")[1]["file"]], ["2026/ddt2.txt"])
        for n in ("1", "-1", "x"):
            self.assertEqual(self.call(f"/api/moduli/cartella?n={n}")[0], 400)
        code, d = self.json("/api/moduli/da-cartella", {"modulo": "esempio_ddt", "n": 0, "rel": "2026\\ddt2.txt"})
        self.assertEqual(code, 200, d)
        self.assertEqual({k: d["record"]["origine"][k] for k in ("tipo", "cartella", "rif", "nome_file")},
                         {"tipo": "cartella", "cartella": "Scansioni DDT", "rif": "2026/ddt2.txt", "nome_file": "ddt2.txt"})
        self.assertEqual(d["record"]["valori"]["numero"]["valore"], "458/2026")
        self.assertEqual(Path(self.tmp.name, "scansioni", "2026", "ddt2.txt").read_text(encoding="utf-8"), DDT)  # intatto

    def test_cartella_della_commessa(self):
        """La posta smistata dal ricevitore (Posta/<data> - <mittente>/) si compila dalla cartella della commessa."""
        code, d = self.json("/api/moduli/cartella?n=c:101-003")
        self.assertEqual(code, 200, d)
        self.assertEqual([f["rel"] for f in d["file"]], ["Posta/2026-12-07 10.00 - fornitore@esempio.it/ddt 470.txt"])
        code, d = self.json("/api/moduli/da-cartella", {"modulo": "esempio_ddt", "n": "c:101-003", "rel": "Posta/2026-12-07 10.00 - fornitore@esempio.it/ddt 470.txt"})
        self.assertEqual(code, 200, d)
        self.assertEqual((d["record"]["origine"]["cartella"], d["record"]["valori"]["numero"]["valore"]), ("101-003 Sede Acireale", "470/2026"))
        for chiusa in ("c:C-9", "c:Z-1", "c:../101-003"):                    # chiusa, senza cartella, inventata
            self.assertEqual(self.call(f"/api/moduli/cartella?n={chiusa}")[0], 400)

    def test_cartella_non_esce_dalla_cartella(self):
        d = Path(self.tmp.name)
        for falso in ("../segreto.txt", "2026/../../segreto.txt", str(d / "segreto.txt"), "C:/Windows/win.ini",
                      "//server/condivisa/x.pdf", "collegamento/segreto.txt", ".nascosto.txt", "~$temp.docx",
                      "virus.exe", "non_esiste.pdf", "", None):
            code, e = self.json("/api/moduli/da-cartella", {"modulo": "esempio_ddt", "n": 0, "rel": falso})
            self.assertEqual(code, 400, falso)
        self.assertEqual(self.call("/api/moduli/da-cartella", {"modulo": "esempio_ddt", "n": 3, "rel": "ddt.txt"})[0], 400)

    def test_dms_skytower(self):
        import suite_cosedil
        finto = FintoSkyTower()
        # il documento della 101-003 diventa un DDT in testo; quello della 102-001 un disegno (.dwg): non si legge
        finto.docs["101-003"][0].update(filename="ddt.txt", size_bytes=len(DDT.encode("utf-8")))
        finto.file["r1"] = DDT.encode("utf-8")
        finto.docs["102-001"][0].update(filename="pianta.dwg")
        utenti = []

        def chiama(*a, utente=None, email=None, **k):
            utenti.append((utente, email))
            return finto.chiama(*a, **k)
        self.settings["DMS_TIPO"] = "skytower"
        try:
            with mock.patch.object(suite_cosedil.suite_link, "chiama", chiama), \
                    mock.patch.object(auth, "get_user", lambda name: {"email": f"{name}@cosedilspa.com"}):
                self.assertEqual(self.json("/api/moduli")[1]["dms"], "SkyTower")
                code, d = self.json("/api/moduli/dms")
                self.assertEqual(code, 200, d)
                self.assertEqual([v["nome"] for v in d["voci"]], ["101-003 Porto di Augusta", "102-001 Scuola Messina"])
                self.assertTrue(all(v["tipo"] == "folder" for v in d["voci"]))
                cartelle = {v["nome"][:7]: v["id"] for v in d["voci"]}
                code, d = self.json(f"/api/moduli/dms?cartella={cartelle['101-003']}")
                self.assertEqual((code, [v["tipo"] for v in d["voci"]]), (200, ["document"]))
                self.assertEqual(d["voci"][0]["descrizione"], "Pianta piano terra")
                code, r = self.json("/api/moduli/da-dms", {"modulo": "esempio_ddt", "doc": d["voci"][0]["id"]})
                self.assertEqual(code, 200, r)
                self.assertEqual({k: r["record"]["origine"][k] for k in ("tipo", "dms", "doc", "nome_file")},
                                 {"tipo": "dms", "dms": "SkyTower", "doc": d["voci"][0]["id"], "nome_file": "ddt.txt"})
                self.assertEqual(r["record"]["valori"]["numero"]["valore"], "458/2026")
                # SkyTower applica i permessi di chi usa la pagina: username e email del profilo (dal Portale)
                self.assertEqual(set(utenti), {("ufficio", "ufficio@cosedilspa.com")})
                # formato non gestito: errore prima di scaricare (nessuna richiesta del file r2)
                doc2 = self.json(f"/api/moduli/dms?cartella={cartelle['102-001']}")[1]["voci"][0]["id"]
                code, e = self.json("/api/moduli/da-dms", {"modulo": "esempio_ddt", "doc": doc2})
                self.assertEqual(code, 400)
                self.assertIn("formato non gestito", e["error"])
                self.assertNotIn("/suite/revisioni/r2/file", [c[2] for c in finto.chiamate])
                for falso in ("abc", "0", -5, None, "1/../2"):
                    self.assertEqual(self.call("/api/moduli/da-dms", {"modulo": "esempio_ddt", "doc": falso})[0], 400)
                self.assertEqual(self.call("/api/moduli/da-dms", {"modulo": "esempio_ddt", "doc": 123})[0], 400)
                self.assertEqual(self.call("/api/moduli/dms?cartella=abc")[0], 400)
        finally:
            self.settings["DMS_TIPO"] = "seeddms"
        resti = list((Path(self.tmp.name) / "archivio" / ".caricamenti").glob("*"))
        self.assertEqual(resti, [])                                         # temporanee del DMS cancellate

    def test_errori(self):
        self.assertEqual(self.call("/api/moduli/carica?modulo=non_esiste&nome=x.txt", grezzo=b"testo")[0], 400)
        code, e = self.json("/api/moduli/carica?modulo=esempio_ddt&nome=virus.exe", grezzo=b"MZ")
        self.assertEqual(code, 400)
        self.assertIn("formato non gestito", e["error"])
        self.assertEqual(self.call("/api/moduli/record?id=../../x")[0], 400)
        self.assertEqual(self.call("/api/moduli/file?id=20260101-000000-abcdef")[0], 404)
        # nessuna cartella temporanea rimasta dopo i caricamenti
        resti = list((Path(self.tmp.name) / "archivio" / ".caricamenti").glob("*"))
        self.assertEqual(resti, [])


if __name__ == "__main__":
    unittest.main()
