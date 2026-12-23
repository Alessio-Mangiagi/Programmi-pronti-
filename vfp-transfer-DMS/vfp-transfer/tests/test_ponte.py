# "><(((º> sabusabu <º)))><"
"""
Test di ponte.py: ditte e commesse di Alyante chieste al Ponte Trimble (suite_link.gestionali). Il Ponte e' finto
(FintoPonte): risponde come le rotte /api/suite/gestionali di ponte-trimble/src/rotte/suite-gestionali.js.
"""

import unittest

from tests import ROOT  # noqa: F401
import env_config
import ponte

PIVA = "01234567897"


class ErroreSuite(Exception):
    """Come suite_link.SuiteError: il codice HTTP sta in .stato."""

    def __init__(self, msg, stato):
        super().__init__(msg)
        self.stato = stato


ANAGRAFICHE = [
    {"codice": 10, "ragione_sociale": "NOLI ETNA SRL (cliente)", "partita_iva": PIVA, "indirizzo": "Via Roma 1",
     "cap": "95100", "citta": "Catania", "provincia": "CT", "pec": "", "email": "", "fornitore": False, "cliente": True},
    {"codice": 11, "ragione_sociale": "Noli Etna S.r.l.", "partita_iva": PIVA, "codice_fiscale": PIVA,
     "indirizzo": "Via Etnea 10", "cap": "95100", "citta": "Catania", "provincia": "CT", "pec": "noli@pec.it",
     "email": None, "telefono": "095 000000", "fornitore": True, "cliente": False},
]
COMMESSE = {"150-110": [{"ditta": 2, "codice": "150-110", "codice_suite": "150-110", "descrizione": "",
                         "cliente": "RFI S.p.A.", "inizio_lavori": "2025-03-12T00:00:00.000Z"},
                        {"ditta": 31, "codice": "150-110", "codice_suite": "150-110",
                         "descrizione": "RFI Sottopasso Trapani", "cliente": "RFI"}]}
ELENCO = [{"codice": "101-003", "codice_suite": "101-003", "descrizione": "Ponte Agro"},
          {"codice": "150-110", "codice_suite": "150-110", "descrizione": "RFI Sottopasso Trapani"},
          {"codice": "150-110", "codice_suite": "150-110", "descrizione": "RFI Sottopasso Trapani"},
          {"codice": "195-137_4", "codice_suite": "195-137-4", "descrizione": "Lotto 4"}]


class FintoPonte:
    """Al posto di suite_link.gestionali: registra le richieste e risponde con i dati qui sopra."""

    def __init__(self, guasto=None):
        self.guasto = guasto  # (messaggio, stato HTTP) da sollevare a ogni richiesta
        self.richieste = []

    def __call__(self, percorso, parametri=None):
        self.richieste.append((percorso, parametri))
        if self.guasto:
            raise ErroreSuite(*self.guasto)
        if percorso == "anagrafiche":
            return {"anagrafiche": [a for a in ANAGRAFICHE if a["partita_iva"] == parametri["piva"]], "troncato": False}
        if percorso == "commesse":
            return {"commesse": ELENCO, "troncato": False}
        codice = percorso.removeprefix("commesse/")
        if codice not in COMMESSE:
            raise ErroreSuite("commessa non trovata in Alyante: " + codice, 404)
        return {"codice": codice, "ditte": COMMESSE[codice]}


def impostazioni(**extra):
    return dict(env_config.DEFAULTS, **extra)


class PonteTest(unittest.TestCase):
    def test_collegati_senza_chiamate(self):
        self.assertEqual(ponte.collegati(impostazioni()), {"fornitori": ["Alyante"], "commesse": ["Alyante"]})
        spento = impostazioni(GESTIONALI_PONTE="false")
        self.assertEqual(ponte.collegati(spento), {"fornitori": [], "commesse": []})
        p = FintoPonte()
        self.assertFalse(ponte.ditta(spento, PIVA, p)["trovato"])
        self.assertEqual(ponte.commesse(spento, p), {"commesse": [], "errori": []})
        self.assertEqual(p.richieste, [])  # spento = nessuna richiesta al Ponte

    def test_ditta_preferisce_il_fornitore(self):
        p = FintoPonte()
        r = ponte.ditta(impostazioni(), f"IT {PIVA}", p)
        self.assertEqual(p.richieste, [("anagrafiche", {"piva": PIVA})])
        self.assertTrue(r["trovato"])
        v = r["valori"]
        self.assertEqual(v["ragione_sociale"], "Noli Etna S.r.l.")
        self.assertEqual(v["piva"], PIVA)
        self.assertEqual(v["sede"], "Via Etnea 10, 95100 Catania (CT)")
        self.assertEqual(v["pec"], "noli@pec.it")
        self.assertNotIn("email", v)  # vuoto in Alyante: non compila niente
        self.assertEqual(r["fonti"]["pec"], "Alyante")
        self.assertEqual(r["errori"], [])

    def test_ditta_non_trovata(self):
        r = ponte.ditta(impostazioni(), "09876543210", FintoPonte())
        self.assertEqual((r["trovato"], r["valori"], r["errori"]), (False, {}, []))

    def test_valori_con_formato_chiuso(self):
        p = FintoPonte()
        for bad in ("0123456789'", "1' OR '1'='1", "123", ""):
            with self.subTest(bad=bad), self.assertRaises(ponte.PonteError):
                ponte.ditta(impostazioni(), bad, p)
        for bad in ("150-110'; DROP TABLE x--", "", "a" * 41, "-x"):
            with self.subTest(bad=bad), self.assertRaises(ponte.PonteError):
                ponte.commessa(impostazioni(), bad, p)
        self.assertEqual(p.richieste, [])  # rifiutati prima di chiedere
        ponte.commessa(impostazioni(), "UFFICI ROMA", p)
        self.assertEqual(p.richieste[-1][0], "commesse/UFFICI%20ROMA")  # pezzo del percorso codificato

    def test_commessa(self):
        r = ponte.commessa(impostazioni(), "150-110", FintoPonte())
        self.assertTrue(r["trovato"])
        self.assertEqual(r["valori"], {"committente": "RFI S.p.A.", "oggetto_appalto": "RFI Sottopasso Trapani"})
        self.assertEqual(r["fonti"]["committente"], "Alyante")

    def test_commessa_sconosciuta_non_e_un_errore(self):
        r = ponte.commessa(impostazioni(), "999-999", FintoPonte())
        self.assertEqual((r["trovato"], r["errori"]), (False, []))

    def test_elenco_commesse_senza_doppioni(self):
        p = FintoPonte()
        r = ponte.commesse(impostazioni(), p)
        self.assertEqual([c["codice"] for c in r["commesse"]], ["101-003", "150-110", "195-137-4"])
        self.assertEqual(r["commesse"][1]["fonte"], "Alyante")
        self.assertEqual(p.richieste, [("commesse", {"max": ponte.MAX_COMMESSE})])

    def test_ponte_che_non_risponde_non_blocca(self):
        guasto = FintoPonte(guasto=("Ponte Trimble non raggiungibile", 503))
        r = ponte.ditta(impostazioni(), PIVA, guasto)
        self.assertFalse(r["trovato"])
        self.assertEqual(r["errori"], ["Ponte Trimble: Ponte Trimble non raggiungibile"])
        self.assertEqual(len(ponte.commessa(impostazioni(), "150-110", guasto)["errori"]), 1)
        self.assertEqual(len(ponte.commesse(impostazioni(), guasto)["errori"]), 1)
        r = ponte.ditta(impostazioni(), PIVA, lambda *a, **k: (_ for _ in ()).throw(OSError("connessione rifiutata")))
        self.assertEqual(r["errori"], ["Ponte Trimble: connessione rifiutata"])

    def test_solo_campi_della_maschera(self):
        r = ponte.solo_campi(ponte.ditta(impostazioni(), PIVA, FintoPonte()), ["ragione_sociale", "iban_dedicato"])
        self.assertEqual(set(r["valori"]), {"ragione_sociale"})
        self.assertEqual(set(r["fonti"]), {"ragione_sociale"})

    def test_niente_impostazioni_dei_database(self):
        # dal 23/12/2026 i gestionali passano dal Ponte: VFP Transfer non tiene server ne' credenziali di CPM/Alyante
        for k in env_config.DEFAULTS:
            self.assertFalse(k.startswith(("CPM_", "ALYANTE_")), k)
        self.assertFalse({k for k in env_config.VAULT_KEYS if k.startswith(("CPM_", "ALYANTE_"))})

    def test_chiedi_usa_suite_link(self):
        import suite_cosedil
        from unittest import mock

        with mock.patch.object(suite_cosedil.suite_link, "gestionali", return_value={"ok": 1}) as g:
            self.assertEqual(ponte.chiedi("commesse", {"max": 5}), {"ok": 1})
        g.assert_called_once_with("commesse", parametri={"max": 5})


if __name__ == "__main__":
    unittest.main()
