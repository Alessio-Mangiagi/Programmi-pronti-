# "><(((º> sabusabu <º)))><"
"""Client di Viewpoint (vfp_transfer.VfpClient): forma delle risposte delle liste.

Le risposte usate qui hanno la forma dichiarata dallo Swagger pubblico di Viewpoint For Projects
(/swagger/docs/latest): la ricerca dei documenti di una cartella restituisce un oggetto con
l'elenco sotto "Documents", non un array.
"""
import unittest

from tests import ROOT  # noqa: F401
import vfp_transfer as vt


class _Risposta:
    def __init__(self, dati):
        self._dati = dati

    def json(self):
        return self._dati


class _ClientFinto(vt.VfpClient):
    """VfpClient senza rete: _request restituisce le pagine preparate e ricorda le richieste."""

    def __init__(self, pagine):
        self.pagine = list(pagine)
        self.richieste = []

    def _request(self, method, path, headers=None, **kwargs):
        self.richieste.append((method, path, kwargs.get("params")))
        return _Risposta(self.pagine.pop(0))


class ElenchiTest(unittest.TestCase):
    def test_contenitori_riconosciuti(self):
        voce = [{"Id": "1", "Name": "A"}]
        self.assertEqual(vt._items(voce), voce)
        self.assertEqual(vt._items({"Documents": voce, "CurrentPage": 1, "TotalPages": 1}), voce)
        self.assertEqual(vt._items({"Items": voce}), voce)
        self.assertEqual(vt._items({"cosa": "strana"}), [])

    def test_find_document_vede_il_documento_gia_presente(self):
        # Il filtro "name" del servizio e' "contiene": torna anche "ST-010 Fondazioni bis".
        pagina = {"CurrentPage": 1, "PageSize": 100, "TotalPages": 1, "TotalRecords": 2, "Documents": [
            {"Id": "d-bis", "Name": "ST-010 Fondazioni bis"},
            {"Id": "d-1", "Name": "ST-010 Fondazioni"},
        ]}
        client = _ClientFinto([pagina])
        trovato = client.find_document("cartella-1", "st-010 fondazioni")
        self.assertEqual(trovato["Id"], "d-1")
        self.assertEqual(client.richieste[0][1], "/vfp/api/v1/documentfolders/cartella-1/documents")

    def test_find_document_assente(self):
        client = _ClientFinto([{"CurrentPage": 1, "TotalPages": 0, "TotalRecords": 0, "Documents": []}])
        self.assertIsNone(client.find_document("cartella-1", "Nuovo"))


if __name__ == "__main__":
    unittest.main()
