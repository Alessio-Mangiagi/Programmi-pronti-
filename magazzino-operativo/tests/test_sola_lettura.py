# "><(((º> sabusabu <º)))><"
"""Ruolo "sola lettura" del Magazzino (17/12/2026, scelta dell'utente sulla revisione di sicurezza).

Chi compare in MAGAZZINO_SOLA_LETTURA (config.SOLA_LETTURA_UTENTI, "*" = tutti i non admin) consulta
ma non scrive: gate_admin in app.py risponde 403 a ogni /api che non sia GET/HEAD/OPTIONS, tranne il
battito /api/presenza e le rotte /api/suite/ col token di servizio. Gli admin non sono mai in sola
lettura. I test girano con COSEDIL_SSO=off (conftest): qui si simula il gate acceso e l'utente."""
import pytest

import app as modulo_app
import config

TOKEN = {"X-Suite-Token": "token-di-prova"}


@pytest.fixture
def utente(monkeypatch):
    """Gate SSO acceso e utente del portale scelto dal test (dict come quello di /api/verify)."""
    stato = {"u": {"username": "l.verdi", "nome": "Luca Verdi", "ruolo": "utente", "admin": False}}
    monkeypatch.setattr(modulo_app.cosedil_sso, "ENABLED", True)
    monkeypatch.setattr(modulo_app, "utente_corrente", lambda: stato["u"])
    return stato


def test_utente_in_elenco_legge_ma_non_scrive(client, utente, monkeypatch):
    monkeypatch.setattr(config, "SOLA_LETTURA_UTENTI", {"l.verdi"})
    me = client.get("/api/me").get_json()
    assert me["sola_lettura"] is True and me["admin"] is False
    assert client.get("/api/articoli").status_code == 200
    r = client.post("/api/articoli", json={"codice": "A1", "descrizione": "Cemento"})
    assert r.status_code == 403 and r.get_json()["sola_lettura"] is True
    assert "sola lettura" in r.get_json()["errore"]
    # il battito della pagina resta ammesso: non tocca i dati del magazzino
    assert client.post("/api/presenza", json={"vista": "articoli"}).status_code == 200


def test_chi_non_e_in_elenco_scrive_come_prima(client, utente, monkeypatch):
    monkeypatch.setattr(config, "SOLA_LETTURA_UTENTI", {"altro.utente"})
    assert client.get("/api/me").get_json()["sola_lettura"] is False
    assert client.post("/api/articoli", json={"codice": "A2", "descrizione": "Sabbia"}).status_code in (200, 201)


def test_asterisco_vale_per_tutti_tranne_gli_admin(client, utente, monkeypatch):
    monkeypatch.setattr(config, "SOLA_LETTURA_UTENTI", {"*"})
    assert client.post("/api/articoli", json={"codice": "A3", "descrizione": "Ghiaia"}).status_code == 403
    # amministratore del portale: admin anche qui, quindi mai in sola lettura
    utente["u"] = {"username": "l.verdi", "nome": "Luca Verdi", "ruolo": "admin", "admin": True}
    assert client.get("/api/me").get_json()["sola_lettura"] is False
    assert client.post("/api/articoli", json={"codice": "A3", "descrizione": "Ghiaia"}).status_code in (200, 201)


def test_elenco_vuoto_nessuno_in_sola_lettura(client, utente, monkeypatch):
    monkeypatch.setattr(config, "SOLA_LETTURA_UTENTI", set())
    assert client.get("/api/me").get_json()["sola_lettura"] is False


def test_rotte_della_suite_non_bloccate(client, utente, monkeypatch):
    """Le altre app parlano col token di servizio: il loro utente non è chi è collegato qui."""
    monkeypatch.setattr(config, "SOLA_LETTURA_UTENTI", {"*"})
    r = client.post("/api/suite/ddt/consegne", json={"righe": []}, headers=TOKEN)
    assert r.status_code != 403 or not (r.get_json() or {}).get("sola_lettura")


def test_sso_spento_mai_sola_lettura(client, monkeypatch):
    monkeypatch.setattr(config, "SOLA_LETTURA_UTENTI", {"*"})
    assert client.get("/api/me").get_json()["sola_lettura"] is False
