# "><(((º> sabusabu <º)))><"
"""Prove dell'accesso con le credenziali del Portale della suite (18/12/2026): portale_online.py,
utenti.applica_elenco_portale e le rotte /accesso/portale e /api/portale/utenti di server.py.

Qui il "Portale" è una chiave Ed25519 creata dal test, che firma le buste con lo stesso formato di
portale/online.js della suite ("v1.<contenuto>.<firma>"): si prova tutto il giro senza il Portale.
Quello che deve restare vero: si accetta solo ciò che ha firmato quella chiave, per questo programma, da poco e
(il biglietto) una volta sola; chi il Portale toglie dall'elenco resta fuori; gli utenti creati qui restano.
"""
import base64
import hashlib
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

os.environ.pop("BLOB_READ_WRITE_TOKEN", None)
os.environ.pop("VERCEL", None)
os.environ.setdefault("CONFRONTO_DATI", tempfile.mkdtemp(prefix="confronto-web-test-"))   # di solito già da conftest.py
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import portale_online  # noqa: E402
import server  # noqa: E402
import utenti  # noqa: E402

PRIVATA = Ed25519PrivateKey.generate()
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()   # noqa: E731
PUBBLICA = b64(PRIVATA.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw))


def busta(contenuto: dict, chiave: Ed25519PrivateKey = PRIVATA) -> str:
    """Busta firmata come fa il Portale (portale/online.js, funzione firma)."""
    corpo = f"v1.{b64(json.dumps(contenuto).encode())}"
    return f"{corpo}.{b64(chiave.sign(corpo.encode()))}"


def biglietto(sub: str, **extra) -> str:
    ora = int(time.time())
    return busta({"tipo": "biglietto", "aud": "confronta", "iat": ora, "exp": ora + 60, "jti": os.urandom(12).hex(),
                  "sub": sub, "nome": f"Nome di {sub}", "email": f"{sub}@cosedilspa.com", "admin": False, **extra})


def voce(username: str, password: str, **extra) -> dict:
    """Voce dell'elenco con l'impronta calcolata come hashPw del Portale: scrypt(password, salt) a 64 byte."""
    salt = os.urandom(16).hex()
    calcolato = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64).hex()
    return {"username": username, "nome": f"Nome di {username}", "email": f"{username}@cosedilspa.com",
            "admin": False, "salt": salt, "hash": calcolato, **extra}


_serie = [int(time.time() * 1000)]


def elenco(voci: list, **extra) -> str:
    _serie[0] += 1000
    ora = int(time.time())
    return busta({"tipo": "utenti", "aud": "confronta", "iat": ora, "exp": ora + 600, "serie": _serie[0],
                  "utenti": voci, **extra})


@pytest.fixture()
def c(monkeypatch, tmp_path):
    """Programma con il login acceso (utente principale "cosedil"), la chiave del Portale configurata e un elenco
    degli utenti vuoto in una cartella del test."""
    monkeypatch.setenv("PORTALE_CHIAVE_PUBBLICA", PUBBLICA)
    monkeypatch.setattr(utenti, "FILE_LOCALE", tmp_path / "utenti.json")
    monkeypatch.setattr(server, "_PASSWORD", "parola-di-prova")
    monkeypatch.setattr(server, "_PASSWORD_SCRYPT", "")
    monkeypatch.setattr(server, "_UTENTE", "cosedil")
    monkeypatch.setattr(server, "_SV_PRINCIPALE_NOTA", 0)
    monkeypatch.setattr(server, "_TENTATIVI", {}, raising=False)
    monkeypatch.setattr(server, "_BIGLIETTI_USATI", {})
    utenti.svuota_cache()
    server.app.config["TESTING"] = True
    yield server.app.test_client()
    utenti.svuota_cache()


def consegna(c, b):
    return c.post("/api/portale/utenti", json={"busta": b})


def entra(c, username: str, password: str):
    return c.post("/api/accesso", json={"username": username, "password": password})


def dentro(c) -> dict | None:
    r = c.get("/api/sessione")
    return r.get_json() if r.status_code == 200 else None


# --------------------------------------------------------------------------- buste

def test_busta_del_portale_aperta_solo_se_firmata_per_noi_e_da_poco(monkeypatch):
    monkeypatch.setenv("PORTALE_CHIAVE_PUBBLICA", PUBBLICA)
    ora = int(time.time())
    b = biglietto("mario.rossi")
    assert portale_online.apri_busta(b, "biglietto")["sub"] == "mario.rossi"
    assert portale_online.apri_busta(b, "utenti") is None                       # tipo sbagliato
    assert portale_online.apri_busta(b, "biglietto", ora=ora + 61) is None      # scaduto
    assert portale_online.apri_busta(biglietto("x", aud="ddt"), "biglietto") is None
    assert portale_online.apri_busta(biglietto("x", iat=ora + 600, exp=ora + 660), "biglietto") is None
    assert portale_online.apri_busta(biglietto("x", **{"exp": "domani"}), "biglietto") is None
    v, corpo, firma = b.split(".")
    ritoccato = b64(json.dumps({**json.loads(base64.urlsafe_b64decode(corpo + "==")), "sub": "cosedil"}).encode())
    assert portale_online.apri_busta(f"{v}.{ritoccato}.{firma}", "biglietto") is None
    assert portale_online.apri_busta(biglietto("x"), "biglietto") is not None
    assert portale_online.apri_busta(busta({"tipo": "biglietto", "aud": "confronta", "iat": ora, "exp": ora + 60},
                                           Ed25519PrivateKey.generate()), "biglietto") is None
    for robaccia in ("", None, "v1.a", "v2.a.b", "v1..", 12):
        assert portale_online.apri_busta(robaccia, "biglietto") is None
    # senza la chiave (o con una chiave scritta male) è tutto spento
    for valore in ("", "non-una-chiave", b64(b"corta")):
        monkeypatch.setenv("PORTALE_CHIAVE_PUBBLICA", valore)
        assert portale_online.attivo() is False and portale_online.apri_busta(b, "biglietto") is None


# --------------------------------------------------------------------------- copia degli utenti

def test_elenco_del_portale_username_o_email_e_password_del_portale(c):
    r = consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026"), voce("luca.neri", "Portale-Luca-2026")]))
    assert r.status_code == 200 and r.get_json() == {"ok": True, "utenti": 2}
    assert entra(c, "anna.verdi", "Portale-Anna-2026").status_code == 200
    chi = dentro(c)
    assert chi["utente"] == "anna.verdi" and chi["nome"] == "Nome di anna.verdi"
    c.post("/api/esci")
    assert entra(c, "Anna.Verdi@cosedilspa.com", "Portale-Anna-2026").status_code == 200       # anche con l'email
    c.post("/api/esci")
    assert entra(c, "anna.verdi", "Portale-Luca-2026").status_code == 401                      # la password di un altro
    # nato dal Portale: niente password di questo programma, niente cambio obbligatorio, con lo storico
    u = utenti.trova("anna.verdi")
    assert u["portale"] is True and u["impronta"] == "" and u["mustChange"] is False and u["senza_storico"] is False
    assert "Portale-Anna-2026" not in (server.utenti.FILE_LOCALE.read_text(encoding="utf-8"))


def test_tolto_dall_elenco_o_password_cambiata_nel_portale(c):
    consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026"), voce("luca.neri", "Portale-Luca-2026")]))
    assert entra(c, "anna.verdi", "Portale-Anna-2026").status_code == 200
    assert dentro(c) is not None
    # il Portale le cambia la password e toglie Luca
    assert consegna(c, elenco([voce("anna.verdi", "Portale-Nuova-2026")])).get_json() == {"ok": True, "utenti": 1}
    assert dentro(c) is None                                    # la sessione di prima non vale più
    assert entra(c, "anna.verdi", "Portale-Anna-2026").status_code == 401
    assert entra(c, "anna.verdi", "Portale-Nuova-2026").status_code == 200
    assert utenti.trova("luca.neri") is None
    assert entra(c, "luca.neri", "Portale-Luca-2026").status_code == 401


def test_utente_creato_qui_resta_e_ha_tutte_e_due_le_password(c):
    utenti.crea("ospite.esterno", "Ospite Esterno", "ospite@altro.it", "Betoniera-Nord-7788", cambio_obbligatorio=False)
    utenti.crea("mario.rossi", "Mario Rossi", "mario.rossi@cosedilspa.com", "Betoniera-Sud-7788", cambio_obbligatorio=False)
    consegna(c, elenco([voce("mario.rossi", "Portale-Mario-2026")]))
    assert utenti.trova("ospite.esterno") is not None           # chi non è nel Portale non viene toccato
    for password in ("Betoniera-Sud-7788", "Portale-Mario-2026"):
        assert entra(c, "mario.rossi", password).status_code == 200
        c.post("/api/esci")
    # il Portale lo toglie: resta l'utente creato qui con la sua password, quella del Portale non vale più
    consegna(c, elenco([]))
    u = utenti.trova("mario.rossi")
    assert u is not None and "impronta_portale" not in u and not u.get("portale")
    assert entra(c, "mario.rossi", "Portale-Mario-2026").status_code == 401
    assert entra(c, "mario.rossi", "Betoniera-Sud-7788").status_code == 200


def test_utente_principale_con_la_password_del_portale_dalla_copia(c):
    assert entra(c, "cosedil", "Portale-Capo-2026").status_code == 401
    consegna(c, elenco([voce("cosedil", "Portale-Capo-2026", admin=True)]))
    assert utenti.trova("cosedil") is None                      # non diventa un utente normale col nome dell'admin
    assert entra(c, "Cosedil", "Portale-Capo-2026").status_code == 200
    assert dentro(c)["admin"] is True
    c.post("/api/esci")
    assert entra(c, "cosedil", "parola-di-prova").status_code == 200     # quella delle variabili resta valida


def test_elenco_rifiutato(c):
    ora = int(time.time())
    assert consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")])).status_code == 200
    vecchio = busta({"tipo": "utenti", "aud": "confronta", "iat": ora, "exp": ora + 600, "serie": 1,
                     "utenti": [voce("intruso.uno", "Password-Intruso-1")]})
    assert consegna(c, vecchio).status_code == 409
    assert consegna(c, elenco([], aud="ddt")).status_code == 400
    falso = busta({"tipo": "utenti", "aud": "confronta", "iat": ora, "exp": ora + 600, "serie": _serie[0] * 2,
                   "utenti": [voce("intruso.due", "Password-Intruso-2")]}, Ed25519PrivateKey.generate())
    assert consegna(c, falso).status_code == 400
    assert consegna(c, biglietto("anna.verdi")).status_code == 400
    assert c.post("/api/portale/utenti", json={}).status_code == 400
    assert utenti.trova("intruso.uno") is None and utenti.trova("intruso.due") is None
    assert utenti.trova("anna.verdi") is not None
    # voci malfatte scartate una per una
    r = consegna(c, elenco([voce("va.bene", "Portale-Bene-2026"), voce("NO spazi", "x"), {"username": "senza.impronta"},
                            None, {**voce("hash.corto", "x"), "hash": "abcd"}]))
    assert r.get_json() == {"ok": True, "utenti": 1}


def test_senza_la_chiave_del_portale_tutto_spento(c, monkeypatch):
    monkeypatch.setenv("PORTALE_CHIAVE_PUBBLICA", "")
    assert consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")])).status_code == 503
    assert c.get("/accesso/portale", query_string={"b": biglietto("cosedil")}).status_code == 404
    assert utenti.trova("anna.verdi") is None


def test_consegna_da_un_browser_di_un_altro_sito_rifiutata(c):
    r = c.post("/api/portale/utenti", json={"busta": elenco([])}, headers={"Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 403


# --------------------------------------------------------------------------- biglietto d'ingresso

def test_biglietto_fa_entrare_chi_e_nell_elenco_una_volta_sola(c):
    consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")]))
    b = biglietto("anna.verdi")
    r = c.get("/accesso/portale", query_string={"b": b})
    assert r.status_code == 302 and r.headers["Location"] == "/"
    assert r.headers["Cache-Control"] == "no-store"
    assert dentro(c)["utente"] == "anna.verdi"
    # lo stesso biglietto da un altro browser: no
    altro = server.app.test_client()
    r = altro.get("/accesso/portale", query_string={"b": b})
    assert r.status_code == 403 and "Ingresso dal Portale non riuscito" in r.get_data(as_text=True)
    assert dentro(altro) is None


def test_biglietto_del_principale(c):
    r = c.get("/accesso/portale", query_string={"b": biglietto("cosedil", admin=True)})
    assert r.status_code == 302
    assert dentro(c)["admin"] is True


@pytest.mark.parametrize("caso", ["non-in-elenco", "altro-programma", "scaduto", "altra-chiave", "vuoto",
                                  "utente-senza-password-del-portale", "email-al-posto-dello-username"])
def test_biglietto_rifiutato(c, caso):
    ora = int(time.time())
    consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")]))
    utenti.crea("solo.qui", "Solo Qui", "solo.qui@altro.it", "Betoniera-Est-7788", cambio_obbligatorio=False)
    b = {
        "non-in-elenco": biglietto("mai.visto"),
        "altro-programma": biglietto("anna.verdi", aud="logbook"),
        "scaduto": biglietto("anna.verdi", iat=ora - 300, exp=ora - 240),
        "altra-chiave": busta({"tipo": "biglietto", "aud": "confronta", "iat": ora, "exp": ora + 60,
                               "jti": os.urandom(12).hex(), "sub": "anna.verdi"}, Ed25519PrivateKey.generate()),
        "vuoto": "",
        # creato qui e non nel Portale: un biglietto col suo nome non lo fa entrare
        "utente-senza-password-del-portale": biglietto("solo.qui"),
        "email-al-posto-dello-username": biglietto("anna.verdi@cosedilspa.com"),
    }[caso]
    r = c.get("/accesso/portale", query_string={"b": b})
    assert r.status_code == 403
    assert dentro(c) is None


def test_utente_del_portale_non_cambia_password_qui(c):
    consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")]))
    assert entra(c, "anna.verdi", "Portale-Anna-2026").status_code == 200
    r = c.post("/api/password", json={"attuale": "Portale-Anna-2026", "nuova": "Tutta-Un-Altra-2026"})
    assert r.status_code == 400 and "Portale" in r.get_json()["error"]
    assert utenti.trova("anna.verdi")["impronta"] == ""


def test_amministratore_del_portale_amministra_anche_qui(c):
    """Chi è admin nel Portale vede e gestisce tutti i confronti, senza essere l'utente principale: il suo «Esci»
    chiude le sue sessioni e non quelle del principale; tolto il ruolo nel Portale, torna un utente normale."""
    consegna(c, elenco([voce("capo.suite", "Portale-Capo-2026", admin=True), voce("anna.verdi", "Portale-Anna-2026")]))
    assert entra(c, "capo.suite", "Portale-Capo-2026").status_code == 200
    assert dentro(c)["admin"] is True
    principale = server.app.test_client()
    assert entra(principale, "cosedil", "parola-di-prova").status_code == 200
    assert c.post("/api/esci").status_code == 200
    assert dentro(principale) is not None and dentro(principale)["admin"] is True
    assert utenti.sv_principale() == 0
    # un utente creato qui non diventa admin nemmeno se il Portale lo dice per quel nome
    utenti.crea("mario.rossi", "Mario Rossi", "mario.rossi@cosedilspa.com", "Betoniera-Sud-7788", cambio_obbligatorio=False)
    consegna(c, elenco([voce("capo.suite", "Portale-Capo-2026"), voce("mario.rossi", "Portale-Mario-2026", admin=True)]))
    assert entra(c, "capo.suite", "Portale-Capo-2026").status_code == 200
    assert dentro(c)["admin"] is False
    c.post("/api/esci")
    assert entra(c, "mario.rossi", "Portale-Mario-2026").status_code == 200
    assert dentro(c)["admin"] is False


def test_biglietto_usato_su_un_altra_istanza_non_ripassa(c, monkeypatch):
    """Revisione di sicurezza del 18/12/2026: online l'arbitro dei biglietti usati è lo store, non la RAM
    dell'istanza. Qui lo store è finto (un insieme) e «l'altra istanza» è la RAM svuotata."""
    consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")]))
    scritti = set()

    def metti_se_nuovo(pathname, dati, tipo="text/plain"):
        if pathname in scritti:
            return False
        scritti.add(pathname)
        return True

    monkeypatch.setattr(server.blob_store, "attivo", lambda: True)
    monkeypatch.setattr(server.blob_store, "metti_se_nuovo", metti_se_nuovo)
    b = biglietto("anna.verdi")
    assert c.get("/accesso/portale", query_string={"b": b}).status_code == 302
    assert len(scritti) == 1 and next(iter(scritti)).startswith("biglietti/")
    server._BIGLIETTI_USATI.clear()                      # un'altra istanza: della prima non sa niente
    altro = server.app.test_client()
    assert altro.get("/accesso/portale", query_string={"b": b}).status_code == 403
    assert dentro(altro) is None


def test_biglietto_rifiutato_se_lo_store_non_risponde(c, monkeypatch):
    """Store irraggiungibile: non si sa se il biglietto è già stato usato, quindi non si entra."""
    consegna(c, elenco([voce("anna.verdi", "Portale-Anna-2026")]))

    def guasto(*a, **k):
        raise RuntimeError("store giù")

    monkeypatch.setattr(server.blob_store, "attivo", lambda: True)
    monkeypatch.setattr(server.blob_store, "metti_se_nuovo", guasto)
    assert c.get("/accesso/portale", query_string={"b": biglietto("anna.verdi")}).status_code == 403
    assert dentro(c) is None
