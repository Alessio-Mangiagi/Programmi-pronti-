# "><(((º> sabusabu <º)))><"
"""Pagina «Moduli» (voce 63, 01/12/2026): le API di vfp_gui.py sopra moduli.py, con un server HTTP vero su una porta
libera e sessioni finte. Si usano i moduli di esempio della cartella moduli/ (le maschere vere arriveranno come altri
file JSON): caricamento dal browser, allegati della posta per riferimento, bozza, conferma con il PDF, permessi."""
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
        cls.settings = dict(env_config.DEFAULTS, MAIL_ARCHIVE_DIR=str(d / "arch"), MODULI_ARCHIVIO=str(d / "archivio"),
                            MODULI_DIR=str(ROOT / "moduli"), MODULI_AI="conferma", ANTHROPIC_API_KEY="")
        cls.patches = [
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
