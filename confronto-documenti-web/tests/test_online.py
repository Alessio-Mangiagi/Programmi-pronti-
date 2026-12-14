# "><(((º> sabusabu <º)))><"
"""Test di Confronto Documenti online (confronto-documenti-web): le parti che la versione da PC non ha.

  - token di caricamento per Vercel Blob (stessa costruzione di @vercel/blob 2.4.0) e controlli su pathname;
  - /api/compare in JSON + streaming, a giri forzati (BUDGET_S piccolo): stato rimandato come fa carica.js,
    confronto finito uguale a quello fatto in un giro solo, anteprime a parti, report e revisione;
  - login obbligatorio online (CONFRONTO_PASSWORD): pagina /accesso, cookie di sessione, «Esci», blocco dopo 15
    tentativi sbagliati, HTTP Basic per gli script e passaggio del cron con CRON_SECRET;
  - pulizia di storico e caricamenti.
Gira senza store Vercel (BLOB_READ_WRITE_TOKEN tolta): storico su disco e documenti "caricati" in
<DATI>/caricati-locali, come prevede server._procura per le prove in locale.

Uso:  .venv\\Scripts\\python.exe -m pytest tests -q
"""
import base64
import hashlib
import hmac
import io
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

import pytest

os.environ.pop("BLOB_READ_WRITE_TOKEN", None)
os.environ.pop("VERCEL", None)
os.environ.setdefault("CONFRONTO_DATI", tempfile.mkdtemp(prefix="confronto-web-test-"))   # di solito già da conftest.py
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pymupdf  # noqa: E402

import blob_store  # noqa: E402
import server  # noqa: E402
import storico  # noqa: E402
import utenti  # noqa: E402

DATI = Path(os.environ["CONFRONTO_DATI"])


def _pdf(righe_per_pagina: list[list[str]]) -> bytes:
    """PDF nativo (testo selezionabile) con le righe date, una lista per pagina."""
    doc = pymupdf.open()
    for righe in righe_per_pagina:
        pagina = doc.new_page()
        y = 72
        for r in righe:
            pagina.insert_text((72, y), r, fontsize=11)
            y += 16
    dati = doc.tobytes()
    doc.close()
    return dati


def _pdf_scansione(righe: list[str]) -> bytes:
    """PDF di una pagina fatta solo di immagine (come una scansione): richiede l'OCR."""
    nativo = pymupdf.open(stream=_pdf([righe]), filetype="pdf")
    pix = nativo[0].get_pixmap(dpi=200)
    doc = pymupdf.open()
    pagina = doc.new_page(width=nativo[0].rect.width, height=nativo[0].rect.height)
    pagina.insert_image(pagina.rect, stream=pix.tobytes("png"))
    dati = doc.tobytes()
    doc.close()
    nativo.close()
    return dati


def _carica(nome: str, dati: bytes) -> dict:
    """Simula il caricamento nello store: il file va dove _procura lo cerca senza store."""
    cartella = os.urandom(16).hex()
    pathname = f"caricati/{cartella}/{nome}"
    f = DATI / "caricati-locali" / pathname
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(dati)
    return {"pathname": pathname, "nome": nome}


def _giri(client, a: dict, b: dict, opzioni: dict | None = None, auth=None):
    """Fa il confronto come ui/js/carica.js: /api/compare, righe in streaming, "continua" → giro dopo con lo
    stato ricevuto. Ritorna (ultima riga, numero di giri, righe viste: avanzamento e "continua")."""
    # l'id lo sceglie la pagina fin dal primo giro (carica.js nuovoId): 12 esadecimali
    stato, job_id, giri, viste = None, os.urandom(6).hex(), 0, []
    while True:
        giri += 1
        corpo = {"a": a, "b": b, "opzioni": opzioni or {}, "job_id": job_id, "stato": stato}
        r = client.post("/api/compare", json=corpo, headers=auth or {})
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.mimetype == "application/x-ndjson"
        righe = [json.loads(x) for x in r.get_data(as_text=True).splitlines() if x.strip()]
        assert righe[0]["status"] == "queued"
        assert righe[0]["id"] == job_id
        viste += righe[1:]
        fine = righe[-1]
        if fine["status"] != "continua":
            return fine, giri, viste
        stato = json.loads(json.dumps(fine["stato"]))       # andata e ritorno dal browser
        assert giri < 50, "troppi giri: lo stato non fa avanzare il confronto"


@pytest.fixture(autouse=True)
def _stato_pulito_per_ogni_test(monkeypatch, tmp_path):
    """Elenco degli utenti in una cartella del test (dal 14/12/2026 ci scrive anche «Esci» dell'utente principale,
    con la versione delle sue sessioni: senza, un test lascerebbe la sua versione a quello dopo) e contatori in
    memoria azzerati."""
    monkeypatch.setattr(utenti, "FILE_LOCALE", tmp_path / "utenti.json")
    monkeypatch.setattr(server, "_SV_PRINCIPALE_NOTA", 0)
    monkeypatch.setattr(server, "_CARICAMENTI", {})
    utenti.svuota_cache()
    yield
    utenti.svuota_cache()


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(server, "_PASSWORD", "")
    server.app.config["TESTING"] = True
    return server.app.test_client()


# --------------------------------------------------------------------------- token di caricamento

def test_token_cliente_come_vercel_blob(monkeypatch):
    """Il token ha la forma di generateClientTokenFromReadWriteToken: firma HMAC verificabile col token rw."""
    rw = "vercel_blob_rw_STOREID123_segretoDiProva"
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", rw)
    tok = blob_store.token_cliente("caricati/" + "a" * 32 + "/x.pdf")
    assert tok.startswith("vercel_blob_client_STOREID123_")
    firma, payload = base64.b64decode(tok.split("_", 4)[4]).decode().split(".", 1)
    assert hmac.new(rw.encode(), payload.encode(), hashlib.sha256).hexdigest() == firma
    dati = json.loads(base64.b64decode(payload))
    assert dati["pathname"].endswith("/x.pdf") and dati["maximumSizeInBytes"] == blob_store.MAX_CARICAMENTO
    assert dati["allowOverwrite"] is False and dati["validUntil"] > 0


@pytest.mark.parametrize("pathname,codice", [
    ("caricati/" + "a" * 32 + "/offerta.pdf", 200),
    ("caricati/" + "a" * 32 + "/offerta.pdf.p7m", 200),
    ("storico/abcdefabcdef/job.json", 400),              # lo storico dal browser non si tocca
    ("caricati/" + "a" * 32 + "/../storico/x.pdf", 400),
    ("caricati/corta/x.pdf", 400),
    ("caricati/" + "a" * 32 + "/firme.p7s", 400),       # firma staccata: serve il documento
    ("caricati/" + "a" * 32 + "/programma.exe", 400),
])
def test_rotta_token(client, monkeypatch, pathname, codice):
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_STORE_segreto")
    r = client.post("/api/blob/token", json={"type": "blob.generate-client-token", "payload": {"pathname": pathname}})
    assert r.status_code == codice
    if codice == 200:
        assert r.get_json()["clientToken"].startswith("vercel_blob_client_STORE_")


# --------------------------------------------------------------------------- confronto a giri

RIGHE_A = [[f"Voce {p}.{i} computo metrico importo {100 * p + i},00 euro" for i in range(12)] for p in range(1, 5)]
RIGHE_B = [list(p) for p in RIGHE_A]
RIGHE_B[1][3] = "Voce 2.3 computo metrico importo 999,00 euro"
RIGHE_B[3].append("Riga aggiunta in fondo alla quarta pagina")


def test_confronto_a_giri_uguale_a_un_giro(client, monkeypatch):
    """Con un giro piccolissimo il confronto si spezza (una coppia di pagine per giro) e alla fine dà lo stesso
    risultato e le stesse anteprime del confronto fatto in un giro solo."""
    a, b = _pdf(RIGHE_A), _pdf(RIGHE_B)
    fine1, giri1, _ = _giri(client, _carica("a.pdf", a), _carica("b.pdf", b))
    assert fine1["status"] == "done" and giri1 == 1

    monkeypatch.setattr(server, "BUDGET_S", 0.0)
    monkeypatch.setattr(server, "RISERVA_FINE_S", 0.0)
    fine2, giri2, viste = _giri(client, _carica("a.pdf", a), _carica("b.pdf", b))
    assert fine2["status"] == "done" and giri2 == 4          # 4 coppie di pagine, una per giro
    # ogni giro ha fatto le anteprime di una coppia di pagine in più, in una parte nuova dello store
    assert [v["stato"]["fatte"] for v in viste if v["status"] == "continua"] == [1, 2, 3]
    assert [v["stato"]["parti"] for v in viste if v["status"] == "continua"] == [1, 2, 3]

    for campo in ("results", "diff_count", "riepilogo", "message"):
        assert fine1[campo] == fine2[campo], campo
    assert fine2["diff_count"] == 2
    assert storico._indice(fine1["id"]).keys() == storico._indice(fine2["id"]).keys()
    for chiave in storico._indice(fine1["id"]):
        assert storico.anteprima(fine1["id"], chiave) == storico.anteprima(fine2["id"], chiave)
    # i documenti caricati non restano: il confronto finito li toglie (_lavora, appena dopo l'ultima riga)
    import time
    for _ in range(40):
        if not any((DATI / "documenti").glob("*.pdf")):
            break
        time.sleep(0.05)
    assert not any((DATI / "documenti").glob("*.pdf"))


def test_ocr_a_giri(client, monkeypatch):
    """Pagina scansionata: l'OCR (tesserocr) la legge; a giri forzati le letture passano da un giro all'altro e
    la fonte resta "ocr" come nell'originale (non "cache")."""
    if server.find_tesseract() is None:
        pytest.skip("OCR non disponibile")
    monkeypatch.setattr(server, "BUDGET_S", 0.0)
    monkeypatch.setattr(server, "RISERVA_FINE_S", 0.0)
    a = _pdf_scansione(["CAPITOLATO SPECIALE", "Articolo 12 importo lavori 45.000,00 euro"])
    b = _pdf_scansione(["CAPITOLATO SPECIALE", "Articolo 12 importo lavori 54.000,00 euro"])
    fine, giri, viste = _giri(client, _carica("a.pdf", a), _carica("b.pdf", b))
    assert fine["status"] == "done", fine.get("message")
    assert giri >= 2
    assert any(v.get("status") == "ocr" for v in viste)
    pagina = fine["results"][0]
    assert pagina["source_a"] == pagina["source_b"] == "ocr"
    assert "45.000" in pagina["text_a"] and "54.000" in pagina["text_b"]
    assert fine["diff_count"] == 1


def test_job_report_anteprime_revisione_storico(client):
    a, b = _pdf(RIGHE_A), _pdf(RIGHE_B)
    fine, _, _ = _giri(client, _carica("a.pdf", a), _carica("b.pdf", b))
    jid = fine["id"]
    j = client.get(f"/api/jobs/{jid}").get_json()
    assert j["status"] == "done" and "stato" not in j and "cancel" not in j
    assert client.get(f"/api/jobs/{jid}/page/2/b").mimetype == "image/jpeg"
    assert client.get(f"/api/jobs/{jid}/page/2/b?v=proc").status_code == 200   # niente vista OCR → originale
    for est in ("docx", "xlsx", "pdf"):
        assert client.get(f"/api/jobs/{jid}/report.{est}").status_code == 200, est
    r = client.put(f"/api/jobs/{jid}/revisione", json={"chiave": "1:3", "stato": "ok", "nota": "verificato"})
    assert r.status_code == 200
    assert storico.carica(jid)["revisione"]["1:3"]["stato"] == "ok"
    lista = client.get(f"/api/storico?ids={jid},ffffffffffff").get_json()["confronti"]
    assert [c["id"] for c in lista] == [jid] and lista[0]["status"] == "done"
    assert client.delete(f"/api/jobs/{jid}").status_code == 200
    assert client.get(f"/api/jobs/{jid}").status_code == 404


def test_errori_di_richiesta(client):
    ok = _carica("a.pdf", _pdf(RIGHE_A))
    assert client.post("/api/compare", data="non json").status_code == 400
    assert client.post("/api/compare", json={"a": ok}).status_code == 400
    assert client.post("/api/compare", json={"a": ok, "b": {"pathname": "storico/abcdefabcdef/job.json",
                                                             "nome": "x.pdf"}}).status_code == 400
    r = client.post("/api/compare", json={"a": ok, "b": _carica("f.p7s", b"x")})
    assert r.status_code == 400 and "staccata" in r.get_json()["error"]
    # documento non più nello store (scaduto, già usato): errore chiaro nello streaming
    sparito = {"pathname": "caricati/" + "b" * 32 + "/b.pdf", "nome": "b.pdf"}
    fine, _, _ = _giri(client, ok, sparito)
    assert fine["status"] == "error" and "non più disponibile" in fine["message"]


def test_stato_pulito_scarta_invii_artefatti():
    s = server._stato_pulito({"ocr": "no", "fatte": "3", "parti": 99999, "boxes": {"x": [], "1": [{"x": "a"}]},
                              "gia_in_cache": "no", "creato": "x" * 100})
    assert s["ocr"] == {} and s["fatte"] == 0 and s["parti"] == 1000 and s["boxes"] == {"1": []}
    assert s["gia_in_cache"] == set() and len(s["creato"]) <= 25
    json.dumps(server._stato_da_mandare(s))           # deve poter andare al browser


# --------------------------------------------------------------------------- accesso

def _basic(utente: str, password: str) -> dict:
    """Intestazione HTTP Basic, come la mandano gli script (curl -u)."""
    return {"Authorization": "Basic " + base64.b64encode(f"{utente}:{password}".encode()).decode()}


@pytest.fixture()
def con_password(monkeypatch):
    """Login attivo con CONFRONTO_PASSWORD = parola-di-prova, contatori dei tentativi azzerati (sono globali del
    modulo: senza, gli errori di un test farebbero scattare il blocco in quello dopo)."""
    monkeypatch.setattr(server, "_PASSWORD", "parola-di-prova")
    monkeypatch.setattr(server, "_PASSWORD_SCRYPT", "")
    monkeypatch.setattr(server, "_UTENTE", "cosedil")
    monkeypatch.setattr(server, "_TENTATIVI", {})
    monkeypatch.delenv("CONFRONTO_SESSIONE_CHIAVE", raising=False)
    return server.app.test_client()


def _entra(c, utente="cosedil", password="parola-di-prova", torna="/"):
    return c.post("/api/accesso", json={"username": utente, "password": password, "torna": torna})


def test_password_e_cron(con_password, monkeypatch):
    monkeypatch.setattr(server, "_CRON_SECRET", "segreto-cron")
    c = con_password
    assert c.get("/healthz").status_code == 200
    # HTTP Basic vale ancora per gli script, ma senza credenziali il 401 NON chiede la finestra del browser
    assert c.get("/api/sessione", headers=_basic("cosedil", "parola-di-prova")).status_code == 200
    r = c.get("/api/sessione", headers=_basic("cosedil", "sbagliata"))
    assert r.status_code == 401 and "WWW-Authenticate" not in r.headers
    assert c.get("/api/pulizia", headers={"Authorization": "Bearer segreto-cron"}).status_code == 200
    assert c.get("/api/pulizia", headers={"Authorization": "Bearer altro"}).status_code == 401
    # il segreto del cron apre solo la pulizia
    assert c.get("/api/storico", headers={"Authorization": "Bearer segreto-cron"}).status_code == 401


def test_password_del_portale(monkeypatch):
    """Con CONFRONTO_PASSWORD_SCRYPT (salt:hash copiati da utenti.json del Portale) si entra con la password del
    Portale; l'hash è calcolato come portale/server.js hashPw (scrypt, salt come stringa, 64 byte)."""
    salt = "0123456789abcdef0123456789abcdef"
    hash_portale = hashlib.scrypt(b"Portale-123", salt=salt.encode(), n=16384, r=8, p=1, dklen=64).hex()
    monkeypatch.setattr(server, "_PASSWORD", "")
    monkeypatch.setattr(server, "_UTENTE", "alessio_mangiagi")
    monkeypatch.setattr(server, "_PASSWORD_SCRYPT", f"{salt}:{hash_portale}")
    monkeypatch.setattr(server, "_VERIFICATE", set())
    monkeypatch.setattr(server, "_TENTATIVI", {})
    c = server.app.test_client()

    assert c.get("/api/sessione").status_code == 401
    assert c.get("/api/sessione", headers=_basic("alessio_mangiagi", "Portale-123")).status_code == 200
    assert len(server._VERIFICATE) == 1 and "Portale-123" not in str(server._VERIFICATE)   # solo l'HMAC
    assert c.get("/api/sessione", headers=_basic(" Alessio_Mangiagi ", "Portale-123")).status_code == 200
    assert c.get("/api/sessione", headers=_basic("alessio_mangiagi", "portale-123")).status_code == 401
    assert c.get("/api/sessione", headers=_basic("altro", "Portale-123")).status_code == 401
    # dalla pagina di accesso, con l'utente scritto con le maiuscole
    assert _entra(c, " Alessio_Mangiagi ", "Portale-123").status_code == 200
    assert c.get("/").status_code == 200
    # con anche CONFRONTO_PASSWORD valgono tutte e due
    monkeypatch.setattr(server, "_PASSWORD", "parola-di-prova")
    assert c.get("/api/sessione", headers=_basic("alessio_mangiagi", "parola-di-prova")).status_code == 200
    assert c.get("/api/sessione", headers=_basic("alessio_mangiagi", "Portale-123")).status_code == 200


def test_senza_sessione_si_va_alla_pagina_di_accesso(con_password):
    """Chi apre il programma senza essere entrato va su /accesso (non la finestra HTTP Basic); il link a un
    confronto (?job=) se lo porta dietro in ?torna=. Le chiamate dei programmi ricevono 401 in JSON."""
    c = con_password
    r = c.get("/")
    assert r.status_code == 302 and r.headers["Location"] == "/accesso"
    r = c.get("/?job=abc123")
    assert r.status_code == 302 and r.headers["Location"] == "/accesso?torna=%2F%3Fjob%3Dabc123"
    r = c.get("/api/storico")
    assert r.status_code == 401 and r.get_json()["accesso"] == "/accesso"
    assert "WWW-Authenticate" not in r.headers
    assert c.post("/api/compare", json={}).status_code == 401
    # la pagina di accesso e i suoi file si aprono senza essere entrati; il resto della UI no
    r = c.get("/accesso")
    assert r.status_code == 200 and b'id="password"' in r.data and r.headers["Cache-Control"] == "no-store"
    for f in ("/accesso/accesso.css", "/accesso/accesso.js", "/accesso/fonts.css",
              "/accesso/marchio-96.png", "/accesso/fonts/ubuntu-400-latin.woff2", "/favicon.ico"):
        assert c.get(f).status_code == 200, f
    assert c.get("/js/app.js").status_code == 302
    assert c.get("/api/sessione").status_code == 401


def test_accesso_dalla_pagina_cookie_ed_esci(con_password):
    c = con_password
    r = _entra(c, torna="/?job=abc123")
    assert r.status_code == 200 and r.get_json() == {"ok": True, "vai": "/?job=abc123"}
    cookie = r.headers["Set-Cookie"]
    assert cookie.startswith(server.SESSIONE_COOKIE + "=")
    assert "HttpOnly" in cookie and "SameSite=Lax" in cookie and f"Max-Age={server.SESSIONE_S}" in cookie
    assert "Secure" not in cookie                       # http://127.0.0.1: col Secure il browser lo scarterebbe
    assert c.get("/").status_code == 200
    assert c.get("/api/sessione").get_json()["utente"] == "cosedil"
    # già entrati, /accesso porta al programma
    r = c.get("/accesso?torna=/%3Fjob%3Dx")
    assert r.status_code == 302 and r.headers["Location"] == "/?job=x"
    # Esci: il cookie va via e si torna alla pagina di accesso
    r = c.post("/api/esci")
    assert r.get_json()["vai"] == "/accesso?motivo=uscito" and "Max-Age=0" in r.headers["Set-Cookie"]
    assert c.get("/").status_code == 302


def test_accesso_online_cookie_secure(con_password, monkeypatch):
    monkeypatch.setattr(server.ambiente, "ONLINE", True)
    r = _entra(con_password)
    assert r.status_code == 200 and "Secure" in r.headers["Set-Cookie"]


def test_credenziali_sbagliate_e_blocco_dopo_15(con_password):
    c = con_password
    r = _entra(c, password="sbagliata")
    assert r.status_code == 401 and r.get_json()["error"] == "Credenziali non valide"
    assert "Set-Cookie" not in r.headers
    assert _entra(c, utente="altro").status_code == 401
    for _ in range(server.TENTATIVI_MAX - 3):
        assert _entra(c, password="sbagliata").status_code == 401
    r = _entra(c, password="sbagliata")                 # il quindicesimo errore fa scattare il blocco
    assert r.status_code == 429 and "Riprova tra 15 minuti" in r.get_json()["error"]
    # bloccato: neanche la password giusta passa, né dalla pagina né con HTTP Basic
    assert _entra(c).status_code == 429
    assert c.get("/api/sessione", headers=_basic("cosedil", "parola-di-prova")).status_code == 429
    # passato il blocco si rientra e il contatore riparte
    server._TENTATIVI["127.0.0.1"]["fino"] = 0
    assert _entra(c).status_code == 200
    assert "127.0.0.1" not in server._TENTATIVI


def test_cookie_falso_scaduto_o_di_un_altra_password(con_password, monkeypatch):
    c = con_password
    ora = 1_800_000_000
    principale = server._chi_principale()
    buono = server._nuova_sessione(principale, ora)
    assert server._scadenza_sessione(buono, ora) == ora + server.SESSIONE_S
    assert server._scadenza_sessione(buono, ora + server.SESSIONE_S) is None          # scaduto
    utente, scadenza, sv, sid, firma = buono.split(":")
    allungato = f"{utente}:{int(scadenza) + 3600}:{sv}:{sid}:{firma}"
    assert server._scadenza_sessione(allungato, ora) is None                        # scadenza allungata a mano
    lontano = ora + 10 * server.SESSIONE_S
    firmato_lontano = f"{utente}:{lontano}:{sv}:{sid}:{server._firma_sessione(utente, lontano, int(sv), sid)}"
    assert server._scadenza_sessione(firmato_lontano, ora) is None
    # un utente diverso con la firma di un altro non passa
    assert server._scadenza_sessione(f"altro:{scadenza}:{sv}:{sid}:{firma}", ora) is None
    for falso in ("", "abc", "123.", ".abc", "x" * 300, "a:b:c:d:e", f"{scadenza}.{firma}"):
        assert server._scadenza_sessione(falso, ora) is None
    # cambiata la password principale, i cookie di prima non valgono più
    adesso = server._nuova_sessione(principale)
    monkeypatch.setattr(server, "_PASSWORD", "parola-nuova")
    assert server._scadenza_sessione(adesso) is None
    c.set_cookie(server.SESSIONE_COOKIE, adesso)
    assert c.get("/").status_code == 302


def test_sessione_si_rinnova_a_meta(con_password, monkeypatch):
    c = con_password
    principale = server._chi_principale()
    vecchio = server._nuova_sessione(principale, time.time() - server.SESSIONE_S * 0.6)   # restano 3 ore e poco
    c.set_cookie(server.SESSIONE_COOKIE, vecchio)
    r = c.get("/api/sessione")
    assert r.status_code == 200 and server.SESSIONE_COOKIE + "=" in r.headers["Set-Cookie"]
    fresco = server._nuova_sessione(principale)
    c.set_cookie(server.SESSIONE_COOKIE, fresco)
    assert "Set-Cookie" not in c.get("/api/sessione").headers


# --------------------------------------------------------------------------- utenti in più (utenti.py)

# password data da chi amministra, da cambiare al primo accesso (non una delle "comuni" di utenti.PASSWORD_COMUNI)
PW_NUOVO = "Avvio-Lampada-26"


@pytest.fixture()
def con_utente(con_password, monkeypatch, tmp_path):
    """Login attivo (principale: cosedil / parola-di-prova) + un utente normale senza storico, con la password da
    cambiare al primo accesso, come quello creato da strumenti/utenti_online.py. Elenco utenti e segnalini dei
    confronti effimeri in una cartella del test."""
    monkeypatch.setattr(utenti, "FILE_LOCALE", tmp_path / "utenti.json")
    monkeypatch.setattr(storico, "CARTELLA_EFFIMERI", tmp_path / "effimeri")
    utenti.svuota_cache()
    utenti.crea("mario.rossi", "Mario Rossi", "mario.rossi@cosedilspa.com", PW_NUOVO)
    yield con_password
    utenti.svuota_cache()


def _confronto_finito(c) -> dict:
    a, b = _pdf(RIGHE_A[:1]), _pdf(RIGHE_B[:1])
    fine, _, _ = _giri(c, _carica("a.pdf", a), _carica("b.pdf", b))
    assert fine["status"] == "done"
    return fine


def test_utente_entra_con_email_e_deve_cambiare_password(con_utente):
    c = con_utente
    salvato = json.loads(utenti.FILE_LOCALE.read_text(encoding="utf-8"))["utenti"][0]
    assert PW_NUOVO not in json.dumps(salvato) and salvato["mustChange"] and salvato["senza_storico"]
    assert _entra(c, "mario.rossi", "sbagliata").status_code == 401
    r = _entra(c, " Mario.Rossi@CosedilSpa.com ", PW_NUOVO)
    assert r.status_code == 200 and r.get_json()["vai"] == "/accesso/password"
    # finché non cambia la password: il programma rimanda al cambio, le API rispondono 403
    assert c.get("/").headers["Location"] == "/accesso/password"
    r = c.get("/api/storico")
    assert r.status_code == 403 and r.get_json()["cambio_password"] is True
    assert c.get("/accesso/password").status_code == 200
    info = c.get("/api/sessione").get_json()
    assert info["utente"] == "mario.rossi" and info["deve_cambiare"] and info["senza_storico"] and not info["admin"]
    # regole del Portale
    assert c.post("/api/password", json={"attuale": "no", "nuova": "Nuova-12345"}).status_code == 403
    r = c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "corta"})
    assert r.status_code == 400 and "8 caratteri" in r.get_json()["error"]
    assert c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": PW_NUOVO}).status_code == 400
    vecchio_cookie = c.get_cookie(server.SESSIONE_COOKIE).value
    r = c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    assert r.status_code == 200 and r.get_json()["vai"] == "/"
    assert c.get("/").status_code == 200 and c.get("/api/storico").status_code == 200
    # stessa sessione (scadenza e id), versione nuova; il cookie di prima non vale più
    nuovo_cookie = c.get_cookie(server.SESSIONE_COOKIE).value
    assert nuovo_cookie.split(":")[1] == vecchio_cookie.split(":")[1]
    assert nuovo_cookie.split(":")[3] == vecchio_cookie.split(":")[3]
    assert server._chi_dalla_sessione(vecchio_cookie) is None
    # la password vecchia non entra più, la nuova sì e senza cambio
    altro = server.app.test_client()
    assert _entra(altro, "mario.rossi", PW_NUOVO).status_code == 401
    assert _entra(altro, "mario.rossi", "Nuova-12345").get_json()["vai"] == "/"


def test_copia_vecchia_dell_elenco_dopo_il_cambio_password(con_utente):
    """Dopo il cambio password un'altra istanza può leggere per un minuto l'elenco di prima (sv vecchia): il cookie
    nuovo (sv più alta) vale lo stesso e non chiede di nuovo il cambio."""
    c = con_utente
    _entra(c, "mario.rossi", PW_NUOVO)
    vecchio_elenco = utenti.FILE_LOCALE.read_bytes()
    c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    utenti.FILE_LOCALE.write_bytes(vecchio_elenco)
    utenti.svuota_cache()
    chi = server._chi_dalla_sessione(c.get_cookie(server.SESSIONE_COOKIE).value)
    assert chi is not None and chi["deve_cambiare"] is False and chi["sv"] == 2


def test_utente_normale_vede_solo_i_suoi_confronti(con_utente):
    admin = server.app.test_client()
    assert _entra(admin).status_code == 200
    mio_admin = _confronto_finito(admin)
    mario = server.app.test_client()
    _entra(mario, "mario.rossi", PW_NUOVO)
    mario.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    mio = _confronto_finito(mario)
    # il suo lo vede; quello dell'admin no (404, come se non ci fosse), neanche anteprime, report e revisione
    assert mario.get(f"/api/jobs/{mio['id']}").status_code == 200
    for url in (f"/api/jobs/{mio_admin['id']}", f"/api/jobs/{mio_admin['id']}/report.pdf",
                f"/api/jobs/{mio_admin['id']}/page/1/a"):
        assert mario.get(url).status_code == 404, url
    assert mario.put(f"/api/jobs/{mio_admin['id']}/revisione",
                     json={"chiave": "1:0", "stato": "ok"}).status_code == 404
    assert mario.delete(f"/api/jobs/{mio_admin['id']}").status_code == 403
    ids = ",".join([mio["id"], mio_admin["id"]])
    assert [x["id"] for x in mario.get(f"/api/storico?ids={ids}").get_json()["confronti"]] == [mio["id"]]
    # l'admin vede tutti
    assert admin.get(f"/api/jobs/{mio['id']}").status_code == 200
    assert len(admin.get(f"/api/storico?ids={ids}").get_json()["confronti"]) == 2
    # la pulizia a mano è dell'admin
    assert mario.get("/api/pulizia").status_code == 403


def test_basic_solo_per_l_utente_principale(con_utente):
    assert con_utente.get("/api/sessione", headers=_basic("mario.rossi", PW_NUOVO)).status_code == 401


def test_esci_cancella_i_confronti_dell_utente_senza_storico(con_utente):
    c = con_utente
    admin = server.app.test_client()
    _entra(admin)
    dell_admin = _confronto_finito(admin)
    _entra(c, "mario.rossi", PW_NUOVO)
    c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    primo, secondo = _confronto_finito(c), _confronto_finito(c)
    assert storico.carica(primo["id"]) and storico.carica(secondo["id"])
    assert len([f for f in storico.CARTELLA_EFFIMERI.rglob("*") if f.is_file()]) == 2     # un segnalino ciascuno
    r = c.post("/api/esci")
    assert r.get_json()["storico_cancellato"] is True
    assert storico.carica(primo["id"]) is None and storico.carica(secondo["id"]) is None
    assert not [f for f in storico.CARTELLA_EFFIMERI.rglob("*") if f.is_file()]
    assert primo["id"] not in server.JOBS
    # i confronti dell'admin restano, e l'Esci dell'admin non cancella niente
    assert storico.carica(dell_admin["id"]) is not None
    assert admin.post("/api/esci").get_json()["storico_cancellato"] is False
    assert storico.carica(dell_admin["id"]) is not None


def test_sessione_scaduta_senza_esci_cancellata_dal_cron_e_dal_prossimo_accesso(con_utente, monkeypatch):
    c = con_utente
    _entra(c, "mario.rossi", PW_NUOVO)
    c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    fatto = _confronto_finito(c)
    # la sessione dell'utente senza storico non si rinnova: finisce 8 ore dopo l'accesso
    assert "Set-Cookie" not in c.get("/api/sessione").headers
    chi = server._chi_dalla_sessione(c.get_cookie(server.SESSIONE_COOKIE).value)
    # finché la sessione è aperta la pulizia non lo tocca
    assert storico.togli_effimeri() == [] and storico.carica(fatto["id"]) is not None
    # passata la scadenza sì (cron giornaliero o prossimo accesso di chiunque)
    assert storico.togli_effimeri(ora=chi["scadenza"] + 1) == [fatto["id"]]
    assert storico.carica(fatto["id"]) is None


def test_cache_ocr_del_confronto_effimero_cancellata(con_utente, monkeypatch):
    c = con_utente
    _entra(c, "mario.rossi", PW_NUOVO)
    c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    a, b = _pdf_scansione(["Contratto di appalto", "Importo lavori 1000 euro"]), _pdf_scansione(
        ["Contratto di appalto", "Importo lavori 2000 euro"])
    prima = set(server.CACHE_DIR.glob("*.txt")) if server.CACHE_DIR.is_dir() else set()
    fine, _, _ = _giri(c, _carica("a.pdf", a), _carica("b.pdf", b))
    assert fine["status"] == "done"
    # la cache la pulisce il thread del giro dopo aver mandato l'ultima riga: si aspetta un attimo
    for _ in range(50):
        dopo = set(server.CACHE_DIR.glob("*.txt")) if server.CACHE_DIR.is_dir() else set()
        if dopo <= prima:
            break
        time.sleep(0.1)
    assert dopo <= prima                          # nessuna lettura OCR nuova rimasta in cache


def test_strumento_utenti_online(con_utente, monkeypatch, capsys):
    """strumenti/utenti_online.py: crea, elenca ed elimina; la password arriva da una variabile d'ambiente."""
    sys.path.insert(0, str(Path(server.__file__).parent / "strumenti"))
    import utenti_online
    monkeypatch.setenv("NUOVA_PASSWORD", "Altra-pass-1")
    assert utenti_online.main(["crea", "anna.bianchi", "--nome", "Anna Bianchi",
                               "--email", "anna.bianchi@cosedilspa.com"]) == 0
    assert utenti.trova("anna.bianchi@cosedilspa.com")["nome"] == "Anna Bianchi"
    assert utenti_online.main(["crea", "anna.bianchi", "--nome", "Doppia"]) == 1
    assert utenti_online.main(["elenco"]) == 0
    uscita = capsys.readouterr().out
    assert "anna.bianchi" in uscita and "Altra-pass-1" not in uscita
    assert utenti_online.main(["elimina", "anna.bianchi"]) == 0
    assert utenti.trova("anna.bianchi") is None


@pytest.mark.parametrize("torna,atteso", [
    ("/", "/"), ("/?job=abc", "/?job=abc"), ("https://altro.it/", "/"), ("//altro.it", "/"),
    ("/\\altro.it", "/"), ("javascript:alert(1)", "/"), ("/accesso", "/"), ("/api/esci", "/"), (None, "/"),
    ("/\nX", "/"),
])
def test_torna_solo_su_questo_sito(torna, atteso):
    assert server._torna_sicuro(torna) == atteso


def test_login_spento_in_locale(client):
    """In locale senza password (prove): /accesso porta al programma, niente «Esci»."""
    assert client.get("/accesso").status_code == 302
    assert client.get("/api/sessione").get_json() == {"login": False}
    assert client.post("/api/accesso", json={}).get_json() == {"ok": True, "vai": "/"}


def test_online_senza_password_non_serve_niente(monkeypatch):
    monkeypatch.setattr(server, "_PASSWORD", "")
    monkeypatch.setattr(server, "_PASSWORD_SCRYPT", "")
    monkeypatch.setattr(server.ambiente, "ONLINE", True)
    c = server.app.test_client()
    assert c.get("/").status_code == 503
    assert c.get("/accesso").status_code == 503
    assert c.post("/api/accesso", json={}).status_code == 503
    assert c.get("/healthz").status_code == 200


def test_csp_permette_solo_lo_store_di_vercel(client):
    csp = client.get("/").headers["Content-Security-Policy"]
    assert "connect-src 'self' https://vercel.com;" in csp


# --------------------------------------------------------------------------- pulizia

def test_pulizia_su_disco(client):
    a, b = _pdf(RIGHE_A[:1]), _pdf(RIGHE_B[:1])
    fine, _, _ = _giri(client, _carica("a.pdf", a), _carica("b.pdf", b))
    vecchio = storico.CARTELLA / fine["id"] / "job.json"
    os.utime(vecchio, (0, 0))
    esito = client.get("/api/pulizia").get_json()
    assert esito["ok"] and esito["storico"] >= 1
    assert not (storico.CARTELLA / fine["id"]).exists()


def teardown_module(_):
    shutil.rmtree(DATI, ignore_errors=True)


def test_zip_anteprime_non_compresso():
    """Le anteprime sono JPEG: lo zip le tiene senza ricomprimerle (ZIP_STORED)."""
    import zipfile
    dati = storico._zip_anteprime({"1a": b"\xff\xd8jpg", "nonvalida": b"x"})
    with zipfile.ZipFile(io.BytesIO(dati)) as z:
        assert z.namelist() == ["1a.jpg"]
        assert z.getinfo("1a.jpg").compress_type == zipfile.ZIP_STORED


# --------------------------------------------------------------------------- revisione di sicurezza del 14/12/2026
# Un test per ogni falla chiusa: ognuno fallisce sul codice di prima (vedi docs/sicurezza-2026-12-14.md).

def _entra_mario(c):
    """Mario (utente normale, senza storico) dentro e con la password già cambiata."""
    assert _entra(c, "mario.rossi", PW_NUOVO).status_code == 200
    assert c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"}).status_code == 200


def _ultima(risposta) -> dict:
    return json.loads(risposta.get_data(as_text=True).splitlines()[-1])


def _segnalini() -> list:
    return [f for f in storico.CARTELLA_EFFIMERI.rglob("*") if f.is_file()] if storico.CARTELLA_EFFIMERI.is_dir() else []


def test_senza_storico_anche_con_l_id_scelto_dalla_pagina(con_utente):
    """La pagina vera manda l'id del confronto fin dal primo giro. Prima ogni richiesta con un id era presa per una
    continuazione e il segnalino non veniva scritto: il confronto restava nello storico dopo «Esci»."""
    c = con_utente
    _entra_mario(c)
    jid = os.urandom(6).hex()
    a, b = _carica("a.pdf", _pdf(RIGHE_A[:1])), _carica("b.pdf", _pdf(RIGHE_B[:1]))
    fine = _ultima(c.post("/api/compare", json={"a": a, "b": b, "opzioni": {}, "job_id": jid, "stato": None}))
    assert fine["status"] == "done" and fine["id"] == jid
    assert [f.name for f in _segnalini()] == [jid]
    assert c.post("/api/esci").get_json()["storico_cancellato"] is True
    assert storico.carica(jid) is None and not _segnalini()


def test_stato_dei_giri_con_il_sigillo(con_utente, monkeypatch):
    """Lo stato che torna dal browser vale solo col sigillo del server: non ritoccato, dello stesso confronto,
    della stessa persona e (per chi è senza storico) della stessa sessione."""
    monkeypatch.setattr(server, "BUDGET_S", 0.0)
    monkeypatch.setattr(server, "RISERVA_FINE_S", 0.0)
    c = con_utente
    _entra_mario(c)
    jid = os.urandom(6).hex()
    corpo = {"a": _carica("a.pdf", _pdf(RIGHE_A[:2])), "b": _carica("b.pdf", _pdf(RIGHE_B[:2])), "opzioni": {},
             "job_id": jid, "stato": None}
    primo = _ultima(c.post("/api/compare", json=corpo))
    assert primo["status"] == "continua" and len(primo["stato"]["sigillo"]) == 64
    buono = primo["stato"]

    def giro(client, stato, job_id=jid):
        return client.post("/api/compare", json={**corpo, "job_id": job_id, "stato": stato})

    # ritoccato (una lettura OCR in più, un contatore cambiato), senza sigillo, per un altro confronto
    assert giro(c, {**buono, "ocr": {"f" * 64: "TESTO FALSO"}}).status_code == 400
    assert giro(c, {**buono, "fatte": 0}).status_code == 400
    assert giro(c, {k: v for k, v in buono.items() if k != "sigillo"}).status_code == 400
    assert giro(c, buono, job_id=os.urandom(6).hex()).status_code == 400
    assert not (server.CACHE_DIR / ("f" * 64 + ".txt")).is_file()
    # di un'altra persona: l'amministratore non può usare lo stato di Mario, né Mario quello di un altro
    admin = server.app.test_client()
    _entra(admin)
    assert giro(admin, buono).status_code == 400
    # quello giusto continua, e arriva in fondo
    secondo = _ultima(giro(c, buono))
    assert secondo["status"] == "done", secondo
    # dopo «Esci» e un nuovo accesso la sessione è un'altra: lo stato di prima non vale più
    c.post("/api/esci")
    assert _entra(c, "mario.rossi", "Nuova-12345").status_code == 200
    assert giro(c, buono).status_code == 400


def test_primo_giro_non_semina_la_cache_ocr(con_password):
    """Uno stato mandato senza essere una continuazione firmata si ignora: niente letture OCR inventate nella cache
    comune a tutti gli utenti (chi poi confronta lo stesso documento leggerebbe quel testo)."""
    c = con_password
    _entra(c)
    nome = "e" * 64
    a, b = _carica("a.pdf", _pdf(RIGHE_A[:1])), _carica("b.pdf", _pdf(RIGHE_B[:1]))
    fine = _ultima(c.post("/api/compare", json={"a": a, "b": b, "opzioni": {},
                                                "stato": {"ocr": {nome: "TESTO FALSO"}}}))
    assert fine["status"] == "done"
    assert not (server.CACHE_DIR / f"{nome}.txt").is_file()


def test_id_di_un_confronto_altrui_al_primo_giro(con_utente):
    """Un utente normale non può avviare un confronto con l'id di uno dell'amministratore (lo riscriverebbe)."""
    admin = server.app.test_client()
    _entra(admin)
    dell_admin = _confronto_finito(admin)
    mario = server.app.test_client()
    _entra_mario(mario)
    a, b = _carica("a.pdf", _pdf(RIGHE_A[:1])), _carica("b.pdf", _pdf(RIGHE_B[:1]))
    r = mario.post("/api/compare", json={"a": a, "b": b, "opzioni": {}, "job_id": dell_admin["id"]})
    assert r.status_code == 404
    assert storico.carica(dell_admin["id"])["proprietario"] == "cosedil"


def test_confronto_salvato_dopo_esci_non_resta(con_utente, monkeypatch):
    """Se l'utente senza storico esce mentre il giro lavora, il salvataggio che arriva dopo non resta nello storico:
    il segnalino non c'è più e _lavora cancella il confronto appena salvato."""
    c = con_utente
    _entra_mario(c)
    vero = storico.salva

    def salva_dopo_l_uscita(job_id, job, *args, **kw):
        # l'uscita arriva un attimo prima del salvataggio: toglie il segnalino (e il confronto, che ancora non c'è)
        chi = server._chi_dalla_sessione(c.get_cookie(server.SESSIONE_COOKIE).value)
        storico.togli_effimeri(chi["username"], chi["sessione"])
        return vero(job_id, job, *args, **kw)

    monkeypatch.setattr(storico, "salva", salva_dopo_l_uscita)
    jid = os.urandom(6).hex()
    a, b = _carica("a.pdf", _pdf(RIGHE_A[:1])), _carica("b.pdf", _pdf(RIGHE_B[:1]))
    c.post("/api/compare", json={"a": a, "b": b, "opzioni": {}, "job_id": jid}).get_data()
    for _ in range(50):                       # la cancellazione la fa il thread del giro, dopo l'ultima riga
        if storico.carica(jid) is None and jid not in server.JOBS:
            break
        time.sleep(0.1)
    assert storico.carica(jid) is None and jid not in server.JOBS


def test_excel_senza_formule_dal_testo_dei_documenti():
    """Una riga del documento che comincia con "=" resta testo nell'Excel scaricato, non diventa una formula."""
    import openpyxl
    cattiva = '=HYPERLINK("http://esempio.invalid";"clicca")'
    job = {"name_a": "=1+1.pdf", "name_b": "b.pdf", "message": "=2+2", "revisione": {"0:0": {"stato": "ok",
                                                                                          "nota": "=3+3"}},
           "results": [{"page_a": 1, "page_b": 1, "status": "diff", "ops": [{"type": "add", "text": cattiva}]}]}
    libro = openpyxl.load_workbook(io.BytesIO(server.build_report_xlsx(job)))
    formule = [c.coordinate for foglio in libro for riga in foglio.iter_rows() for c in riga if c.data_type == "f"]
    assert formule == []
    assert libro["Differenze"]["F2"].value == cattiva and libro["Differenze"]["J2"].value == "=3+3"
    assert libro["Confronto"]["B1"].value == "=1+1.pdf"


@pytest.mark.parametrize("percorso", ["/accesso/../js/app.js", "/accesso/../index.html", "/accesso/..%2Fjs/app.js",
                                      "/accesso/./../styles.css", "/accesso//../js/app.js"])
def test_percorsi_con_due_punti_non_saltano_il_login(con_password, percorso):
    """/accesso/<file> è pubblico, ma /accesso/../<file> è un file del programma: senza login non si apre."""
    r = con_password.get(percorso)
    assert r.status_code != 200, percorso
    # i file veri della pagina di accesso si aprono ancora
    assert con_password.get("/accesso/accesso.js").status_code == 200


def test_richieste_da_un_altro_sito_rifiutate(con_password):
    """Un POST che parte dalla pagina di un altro sito non arriva nemmeno al controllo della password: non può far
    scattare il blocco dei tentativi a chi sta navigando, né agire a nome di chi è entrato."""
    c = con_password
    for _ in range(server.TENTATIVI_MAX + 2):
        r = c.post("/api/accesso", json={"username": "cosedil", "password": "sbagliata"},
                   headers={"Sec-Fetch-Site": "cross-site", "Origin": "https://altro.example"})
        assert r.status_code == 403
    assert server._TENTATIVI == {}                                     # nessun tentativo contato
    r = c.post("/api/accesso", json={"username": "cosedil", "password": "sbagliata"},
               headers={"Origin": "https://altro.example"})            # browser vecchio: solo Origin
    assert r.status_code == 403
    # dalla pagina stessa (stesso sito) e dagli script (nessuna intestazione) si entra come prima
    stesso = {"Sec-Fetch-Site": "same-origin", "Origin": "http://localhost"}
    assert c.post("/api/accesso", json={"username": "cosedil", "password": "parola-di-prova"},
                  headers=stesso).status_code == 200
    assert c.post("/api/esci", headers={"Origin": "http://localhost"}).status_code == 200
    assert _entra(c).status_code == 200
    # le letture (GET) non c'entrano: un link da un'email apre ancora lo Storico
    assert c.get("/api/sessione", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 200


def test_risposte_con_i_dati_senza_copia(con_password):
    c = con_password
    _entra(c)
    fatto = _confronto_finito(c)
    for url in ("/api/sessione", f"/api/jobs/{fatto['id']}", f"/api/jobs/{fatto['id']}/page/1/a",
                f"/api/jobs/{fatto['id']}/report.xlsx", f"/api/storico?ids={fatto['id']}"):
        assert c.get(url).headers.get("Cache-Control") == "no-store", url


def test_chiave_di_sessione_lenta_da_indovinare(con_password, monkeypatch):
    """La chiave dei cookie non è più un solo SHA-256 delle password (provabile a miliardi al secondo da chi ha un
    cookie valido): è derivata con scrypt, una volta per istanza."""
    chiave = server._chiave_sessione()
    materiale = f"{server._PASSWORD}\0{server._PASSWORD_SCRYPT}"
    assert chiave != hashlib.sha256(("confronto-documenti/sessione/v2\0" + materiale).encode()).digest()
    assert chiave == server._chiave_sessione() and len(chiave) == 32
    monkeypatch.setattr(server, "_PASSWORD", "un'altra")
    assert server._chiave_sessione() != chiave
    monkeypatch.setenv("CONFRONTO_SESSIONE_CHIAVE", "chiave-dedicata")
    dedicata = server._chiave_sessione()
    monkeypatch.setattr(server, "_PASSWORD", "parola-di-prova")
    assert server._chiave_sessione() == dedicata                       # con la chiave dedicata le password non contano


def test_utente_con_il_nome_del_principale_non_vale(con_utente):
    """Un utente di utenti.py con lo stesso username dell'amministratore non entra nemmeno con la sua email:
    sarebbe un utente normale che vede i confronti dell'amministratore."""
    utenti.crea("cosedil", "Finto", "finto@cosedilspa.com", "Password-finta-1", cambio_obbligatorio=False)
    c = server.app.test_client()
    assert _entra(c, "finto@cosedilspa.com", "Password-finta-1").status_code == 401
    assert _entra(c).status_code == 200                                # il principale entra come sempre
    assert c.get("/api/sessione").get_json()["admin"] is True


def test_nome_del_documento_mai_come_html_nella_pagina(client):
    """Il nome di un documento lo sceglie chi carica: nella pagina dei risultati deve passare da esc() prima di
    finire nell'HTML (prima il badge «solo in <nome>» lo scriveva com'era: markup e moduli finti nella pagina di
    chi apriva quel confronto, per esempio l'amministratore). In più la CSP vieta ai moduli di spedire altrove."""
    render = (server.UI_DIR / "js" / "render.js").read_text(encoding="utf-8")
    assert "esc(p.only_in" in render and "+ p.only_in" not in render
    assert "form-action 'self'" in client.get("/").headers["Content-Security-Policy"]


# --------------------------------------------------------------------------- punti A-G della revisione del 14/12/2026
# Le decisioni rimaste aperte nel resoconto, chiuse senza cambiare come si usa il programma. Anche qui ogni test
# fallisce sul codice di prima.

def _ip_sempre_diversi(monkeypatch):
    """Ogni richiesta arriva da un indirizzo IP nuovo, come chi attacca passando da tanti computer."""
    conta = iter(range(1, 100000))
    monkeypatch.setattr(server, "_ip_chiamante", lambda: f"203.0.113.{next(conta)}")


def test_blocco_dell_account_anche_cambiando_ip(con_utente, monkeypatch):
    """A. Quindici password sbagliate sulla stessa persona da quindici IP diversi: l'account si blocca per chi
    arriva da un dispositivo mai visto, anche con la password giusta. Prima il conto era solo per IP: cambiando IP
    si provava all'infinito."""
    _ip_sempre_diversi(monkeypatch)
    for _ in range(server.TENTATIVI_MAX - 1):
        assert _entra(server.app.test_client(), "mario.rossi", "sbagliata").status_code == 401
    r = _entra(server.app.test_client(), "mario.rossi@cosedilspa.com", "sbagliata")    # stessa persona, con l'email
    assert r.status_code == 429 and "Riprova tra 15 minuti" in r.get_json()["error"]
    assert _entra(server.app.test_client(), "mario.rossi", PW_NUOVO).status_code == 429
    # gli altri account non c'entrano; un nome che non esiste si blocca allo stesso modo (non si capisce chi esiste)
    assert _entra(server.app.test_client()).status_code == 200
    for _ in range(server.TENTATIVI_MAX - 1):
        assert _entra(server.app.test_client(), "nessuno", "sbagliata").status_code == 401
    assert _entra(server.app.test_client(), "nessuno", "sbagliata").status_code == 429
    # anche HTTP Basic (solo il principale) passa dal conto dell'account
    for _ in range(server.TENTATIVI_MAX):
        server.app.test_client().get("/api/sessione", headers=_basic("cosedil", "sbagliata"))
    assert server.app.test_client().get(
        "/api/sessione", headers=_basic("cosedil", "parola-di-prova")).status_code == 429
    # passato il blocco si rientra
    server._TENTATIVI["conto:mario.rossi"]["fino"] = 0
    assert _entra(server.app.test_client(), "mario.rossi", PW_NUOVO).status_code == 200


def test_dispositivo_noto_non_resta_chiuso_fuori(con_utente, monkeypatch):
    """A. Il blocco dell'account non vale per il browser da cui la persona è già entrata: sbagliando apposta la
    password di qualcuno non lo si tiene fuori dal programma. Il cookie del dispositivo non fa entrare da solo e
    vale solo per il suo account."""
    _ip_sempre_diversi(monkeypatch)
    suo = server.app.test_client()
    r = _entra(suo, "mario.rossi", PW_NUOVO)
    cookie = [c for c in r.headers.getlist("Set-Cookie") if c.startswith(server.DISPOSITIVO_COOKIE + "=")]
    assert len(cookie) == 1 and "HttpOnly" in cookie[0] and "SameSite=Lax" in cookie[0] and "Path=/api" in cookie[0]
    assert suo.post("/api/esci").status_code == 200                       # «Esci» non toglie il dispositivo noto
    for _ in range(server.TENTATIVI_MAX):
        _entra(server.app.test_client(), "mario.rossi", "sbagliata")
    assert _entra(server.app.test_client(), "mario.rossi", PW_NUOVO).status_code == 429     # dispositivo mai visto
    assert _entra(suo, "mario.rossi", "sbagliata").status_code == 401      # il suo: la password si controlla ancora
    assert _entra(suo, "mario.rossi", PW_NUOVO).status_code == 200
    # il cookie del dispositivo da solo non è una sessione
    solo = server.app.test_client()
    solo.set_cookie(server.DISPOSITIVO_COOKIE, suo.get_cookie(server.DISPOSITIVO_COOKIE, path="/api").value, path="/api")
    assert solo.get("/api/storico").status_code == 401
    # quello di Mario non esenta dal blocco di un altro account, e uno falso non esenta nessuno
    for _ in range(server.TENTATIVI_MAX):
        _entra(server.app.test_client(), "cosedil", "sbagliata")
    assert _entra(solo).status_code == 429
    falso = server.app.test_client()
    falso.set_cookie(server.DISPOSITIVO_COOKIE, f"mario.rossi:{int(time.time()) + 3600}:{'0' * 64}", path="/api")
    assert _entra(falso, "mario.rossi", PW_NUOVO).status_code == 429


def test_esci_chiude_le_sessioni_anche_sul_server(con_utente):
    """C. Dopo «Esci» una copia del cookie (rimasta su un altro computer, o rubata) non vale più: prima valeva
    fino a 8 ore. Vale per l'utente normale e per il principale; rientrando si ha una sessione buona."""
    for utente, password in (("mario.rossi", PW_NUOVO), ("cosedil", "parola-di-prova")):
        c, altro = server.app.test_client(), server.app.test_client()
        assert _entra(c, utente, password).status_code == 200
        assert _entra(altro, utente, password).status_code == 200
        copia = c.get_cookie(server.SESSIONE_COOKIE).value
        assert server._chi_dalla_sessione(copia) is not None
        assert c.post("/api/esci").status_code == 200
        assert server._chi_dalla_sessione(copia) is None, utente
        ladro = server.app.test_client()
        ladro.set_cookie(server.SESSIONE_COOKIE, copia)
        assert ladro.get("/api/sessione").status_code == 401
        assert altro.get("/api/sessione").status_code == 401                # tutte le sessioni dell'account
        assert _entra(c, utente, password).status_code == 200
        assert c.get("/api/sessione").get_json()["utente"] == utente
    # un «Esci» senza sessione valida (cookie falso) non chiude le sessioni di nessuno
    dentro = server.app.test_client()
    _entra(dentro)
    falso = server.app.test_client()
    falso.set_cookie(server.SESSIONE_COOKIE, "cosedil:9999999999:0:" + "a" * 16 + ":" + "0" * 64)
    assert falso.post("/api/esci").status_code == 200
    assert dentro.get("/api/sessione").status_code == 200


def test_rientro_dopo_esci_con_un_istanza_rimasta_indietro(con_utente):
    """C. Un'istanza che ha ancora l'elenco di prima dell'«Esci» (lo rilegge ogni mezzo minuto) accetta il cookie
    nuovo, che ha la versione più alta, e non butta fuori chi è appena rientrato."""
    for utente, password in (("mario.rossi", PW_NUOVO), ("cosedil", "parola-di-prova")):
        c = server.app.test_client()
        _entra(c, utente, password)
        prima = utenti.FILE_LOCALE.read_bytes()
        c.post("/api/esci")
        assert _entra(c, utente, password).status_code == 200
        nuovo = c.get_cookie(server.SESSIONE_COOKIE).value
        dopo = utenti.FILE_LOCALE.read_bytes()
        utenti.FILE_LOCALE.write_bytes(prima)                 # l'altra istanza: la copia di prima
        utenti.svuota_cache()
        assert server._chi_dalla_sessione(nuovo) is not None, utente
        utenti.FILE_LOCALE.write_bytes(dopo)
        utenti.svuota_cache()


def test_principale_non_resta_fuori_se_l_elenco_non_si_legge(con_password, monkeypatch):
    """C. La versione delle sessioni del principale sta nell'elenco degli utenti: se lo store non risponde vale
    l'ultima letta, e l'amministratore continua a entrare e a lavorare."""
    c = con_password
    assert _entra(c).status_code == 200

    def guasto():
        raise RuntimeError("store irraggiungibile")
    monkeypatch.setattr(utenti, "sv_principale", guasto)
    monkeypatch.setattr(utenti, "elenco", lambda fresco=False: guasto())
    assert c.get("/api/sessione").status_code == 200
    assert _entra(server.app.test_client()).status_code == 200


def test_accesso_ricontrollato_sull_elenco_di_adesso(con_utente):
    """C/G. Password cambiata da un'altra istanza mentre questa ha ancora l'elenco di prima in memoria: con la
    password VECCHIA non si entra più (prima, per mezzo minuto, sì)."""
    c = con_utente
    utenti.elenco()                                            # questa istanza ha in memoria l'elenco di adesso
    vecchi = [dict(u) for u in utenti._cache["utenti"]]
    utenti.cambia_password("mario.rossi", "Nuova-12345")       # "un'altra istanza" cambia la password...
    utenti._cache.update(utenti=vecchi, quando=time.time())    # ...e questa non lo sa ancora
    assert _entra(c, "mario.rossi", PW_NUOVO).status_code == 401
    assert _entra(c, "mario.rossi", "Nuova-12345").status_code == 200


def test_tetto_ai_caricamenti_dell_utente_normale(con_utente, monkeypatch):
    """D. Un utente normale ha un massimo di documenti caricabili in un'ora; l'amministratore no."""
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_STORE_segreto")
    monkeypatch.setattr(server, "CARICAMENTI_MAX_ORA", 3)
    # con il token dello store impostato utenti.py leggerebbe l'elenco dallo store vero: qui resta sul file del test
    monkeypatch.setattr(utenti, "_sullo_store", lambda: False)

    def chiedi(c):
        return c.post("/api/blob/token", json={"type": "blob.generate-client-token",
                                               "payload": {"pathname": f"caricati/{os.urandom(16).hex()}/a.pdf"}})
    mario = server.app.test_client()
    _entra_mario(mario)
    assert [chiedi(mario).status_code for _ in range(4)] == [200, 200, 200, 429]
    r = chiedi(mario)
    assert r.status_code == 429 and "massimo" in r.get_json()["error"]
    # una richiesta non valida non consuma il tetto, e dopo un'ora si riparte
    assert server._troppi_caricamenti("mario.rossi", time.time() + 3601) is False
    admin = server.app.test_client()
    _entra(admin)
    assert [chiedi(admin).status_code for _ in range(5)] == [200] * 5


def test_password_comuni_o_col_proprio_nome_rifiutate(con_utente, monkeypatch, capsys):
    """E. Stessa lunghezza minima del Portale, ma non le password che si provano per prime né il proprio nome."""
    c = con_utente
    assert _entra(c, "mario.rossi", PW_NUOVO).status_code == 200
    for nuova, parola in (("Password2026!", "facili"), ("Qwerty123", "facili"), ("12345678", "facili"),
                          ("aaaaaaaaaa", "facili"), ("Cosedil-2026", "facili"), ("Mario.Rossi77", "nome"),
                          ("il-ROSSI-di-casa", "nome")):
        r = c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": nuova})
        assert r.status_code == 400 and parola in r.get_json()["error"], nuova
    assert c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Tre-gatti-blu"}).status_code == 200
    # anche lo strumento di chi amministra: né alla creazione né reimpostando
    sys.path.insert(0, str(Path(server.__file__).parent / "strumenti"))
    import utenti_online
    monkeypatch.setenv("NUOVA_PASSWORD", "Benvenuto2026")
    assert utenti_online.main(["crea", "anna.bianchi", "--nome", "Anna Bianchi"]) == 1
    assert utenti_online.main(["reimposta", "mario.rossi"]) == 1
    assert utenti.password_giusta(utenti.trova("mario.rossi"), "Tre-gatti-blu")
    monkeypatch.setenv("NUOVA_PASSWORD", "Ripartenza-Verde-9")
    assert utenti_online.main(["reimposta", "mario.rossi"]) == 0
    assert utenti.trova("mario.rossi")["mustChange"] is True
    assert utenti_online.main(["reimposta", "chi.non.esiste"]) == 1
    assert "Benvenuto2026" not in capsys.readouterr().out


class _StoreFinto:
    """Uno store che si comporta come quello vero misurato il 14/12/2026 (blob_store, «leggere il contenuto di
    ADESSO»): head_blob dice sempre l'impronta di adesso (l'MD5 del contenuto); la lettura di un indirizzo già
    letto continua a dare la copia di prima; un nome mai letto è di adesso; un parametro in più nell'indirizzo
    non cambia niente, l'indirizzo di scarico (?download=1) è una copia a parte."""

    class BlobNotFoundError(Exception):
        pass

    def __init__(self):
        from types import SimpleNamespace
        self._ns = SimpleNamespace
        self.veri: dict[str, bytes] = {}          # quello che c'è davvero nello store
        self.copie: dict[str, bytes] = {}         # quello che la rete delle copie ha già servito
        self.scritti: list[str] = []
        self.quando: dict[str, float] = {}

    @staticmethod
    def _md5(dati: bytes) -> str:
        return hashlib.md5(dati).hexdigest()

    def put_blob(self, pathname, dati, **_):
        self.veri[pathname] = bytes(dati)
        self.scritti.append(pathname)
        self.quando[pathname] = time.time()
        return self._ns(etag=f'"{self._md5(dati)}"')

    def head_blob(self, pathname):
        if pathname not in self.veri:
            raise self.BlobNotFoundError(pathname)
        return self._ns(etag=f'"{self._md5(self.veri[pathname])}"', url="https://store.finto/" + pathname,
                        download_url=f"https://store.finto/{pathname}?download=1")

    def get_blob(self, cosa, access):
        pathname = cosa.removeprefix("https://store.finto/").split("?")[0]
        chiave = pathname + ("?download=1" if "download=1" in cosa else "")
        if chiave not in self.copie:
            if pathname not in self.veri:
                raise self.BlobNotFoundError(pathname)
            self.copie[chiave] = self.veri[pathname]
        corpo = self.copie[chiave]
        return self._ns(body=corpo, metadata=self._ns(etag=f'"{self._md5(corpo)}"'))

    def delete_blob(self, pathnames):
        for pathname in pathnames:
            self.veri.pop(pathname, None)
            self.copie.pop(pathname, None)

    def query_blobs(self, prefix, page_size):
        from datetime import datetime, timezone
        return [self._ns(pathname=p, uploaded_at=datetime.fromtimestamp(self.quando.get(p, 0), timezone.utc))
                for p in sorted(self.veri) if p.startswith(prefix)]


@pytest.fixture()
def store_finto(monkeypatch):
    finto = _StoreFinto()
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_STORE_segreto")
    monkeypatch.setattr(blob_store, "_sdk", lambda: finto)
    utenti.svuota_cache()
    return finto


def test_contenuto_di_adesso_anche_se_lo_store_da_la_copia_vecchia(store_finto):
    """G. Dopo una riscrittura la lettura normale dà ancora la copia di prima (misurato: oltre due minuti e mezzo).
    leggi_di_adesso no: chiede l'impronta di adesso e scarica la copia che ha quell'impronta nel nome."""
    P = "utenti/utenti.json"
    assert blob_store.leggi_di_adesso(P) is None                             # non c'è ancora
    uno = blob_store.metti_con_copia(P, b"versione 1", "application/json")
    assert uno == hashlib.md5(b"versione 1").hexdigest()
    assert store_finto.scritti == [f"utenti/versioni/{uno}.json", P]         # prima la copia, poi il file
    assert blob_store.leggi(P) == b"versione 1"
    assert blob_store.leggi_di_adesso(P) == (b"versione 1", uno)
    due = blob_store.metti_con_copia(P, b"versione 2", "application/json", precedente=uno)
    assert blob_store.leggi(P) == b"versione 1"                              # la lettura normale: copia di prima
    assert blob_store.leggi_di_adesso(P) == (b"versione 2", due)             # quella di adesso
    assert blob_store.leggi_di_adesso(P, nota=due) is blob_store.INVARIATO   # già nota: niente da scaricare
    assert blob_store.leggi_di_adesso(P, nota=uno) == (b"versione 2", due)
    assert f"utenti/versioni/{uno}.json" not in store_finto.veri             # la copia di prima è stata tolta
    # una copia che non corrisponde alla sua impronta non vale (si passa alle altre vie, e qui sono vecchie)
    store_finto.veri[f"utenti/versioni/{due}.json"] = store_finto.copie[f"utenti/versioni/{due}.json"] = b"manomessa"
    store_finto.copie[P + "?download=1"] = b"versione 1"
    with pytest.raises(blob_store.CopiaVecchia):
        blob_store.leggi_di_adesso(P)


def test_file_scritto_senza_copia_e_pulizia_delle_copie(store_finto):
    """G. Un file scritto dal programma di prima non ha la copia con l'impronta nel nome: vale la lettura normale o
    l'indirizzo di scarico solo se hanno l'impronta di adesso, altrimenti ci si ferma. La pulizia giornaliera
    toglie le copie rimaste (dentro ci sono le impronte delle password di prima)."""
    P = "utenti/utenti.json"
    store_finto.put_blob(P, b"vecchio programma 1")
    assert blob_store.leggi_di_adesso(P)[0] == b"vecchio programma 1"        # lettura normale, impronta giusta
    store_finto.put_blob(P, b"vecchio programma 2")
    assert blob_store.leggi(P) == b"vecchio programma 1"
    assert blob_store.leggi_di_adesso(P)[0] == b"vecchio programma 2"        # dall'indirizzo di scarico
    store_finto.put_blob(P, b"vecchio programma 3")
    with pytest.raises(blob_store.CopiaVecchia):                             # tutte e due le vie sono vecchie
        blob_store.leggi_di_adesso(P)
    adesso = blob_store.metti_con_copia(P, b"programma nuovo", "application/json")
    assert blob_store.leggi_di_adesso(P) == (b"programma nuovo", adesso)
    for nome, eta in (("a" * 32, 7200), ("b" * 32, 60)):                     # due copie rimaste: una vecchia, una fresca
        store_finto.put_blob(f"utenti/versioni/{nome}.json", b"rimasta")
        store_finto.quando[f"utenti/versioni/{nome}.json"] = time.time() - eta
    store_finto.quando[f"utenti/versioni/{adesso}.json"] = time.time() - 7200
    assert blob_store.pulisci_copie(P) == 1
    rimaste = sorted(p for p in store_finto.veri if p.startswith("utenti/versioni/"))
    assert rimaste == sorted([f"utenti/versioni/{adesso}.json", f"utenti/versioni/{'b' * 32}.json"])


def test_elenco_utenti_di_adesso_su_ogni_istanza(store_finto):
    """G. Con lo store che serve la copia vecchia: un utente tolto non rientra dalla finestra e una modifica non
    annulla quella di prima. «Un'altra istanza» è un secondo elenco in memoria che rilegge lo store."""
    utenti.crea("mario.rossi", "Mario Rossi", "", PW_NUOVO)
    utenti.crea("anna.bianchi", "Anna Bianchi", "", "Altra-pass-1")
    blob_store.leggi(utenti.PERCORSO_BLOB)                  # la rete delle copie ora ha l'elenco con tutti e due
    assert utenti.elimina("anna.bianchi") is True
    assert b"anna.bianchi" in blob_store.leggi(utenti.PERCORSO_BLOB)          # la lettura normale la vede ancora
    utenti.svuota_cache()                                   # un'altra istanza, appena partita
    assert [u["username"] for u in utenti.elenco()] == ["mario.rossi"]
    utenti.cambia_password("mario.rossi", "Nuova-12345")    # prima: riscriveva dalla copia vecchia, e Anna tornava
    utenti.svuota_cache()
    assert [u["username"] for u in utenti.elenco(fresco=True)] == ["mario.rossi"]
    assert utenti.password_giusta(utenti.trova("mario.rossi"), "Nuova-12345")
    # una rilettura periodica con l'impronta invariata non riscarica niente
    letture = len(store_finto.copie)
    utenti._cache["quando"] = 0
    utenti.elenco()
    assert len(store_finto.copie) == letture
    # nello store restano il file e UNA copia, quella di adesso
    assert len([p for p in store_finto.veri if p.startswith("utenti/versioni/")]) == 1


def test_con_la_copia_vecchia_non_si_scrive(con_utente, monkeypatch, capsys):
    """G. Se lo store dà la copia di prima, il cambio password si ferma con «riprova» e NON riscrive l'elenco
    (prima lo riscriveva dalla copia vecchia, annullando la modifica precedente). Entrare si può lo stesso."""
    c = con_utente
    scritture = []
    contenuto = utenti.FILE_LOCALE.read_bytes()

    def vecchia(pathname, nota=None):
        raise blob_store.CopiaVecchia("lo store sta ancora servendo la copia di prima")
    monkeypatch.setattr(blob_store, "attivo", lambda: True)
    monkeypatch.setattr(blob_store, "leggi", lambda pathname: contenuto)
    monkeypatch.setattr(blob_store, "leggi_di_adesso", vecchia)
    monkeypatch.setattr(blob_store, "metti_con_copia", lambda *a, **k: scritture.append(a[0]))
    utenti.svuota_cache()
    assert _entra(c, "mario.rossi", PW_NUOVO).status_code == 200
    r = c.post("/api/password", json={"attuale": PW_NUOVO, "nuova": "Nuova-12345"})
    assert r.status_code == 503 and "riprova" in r.get_json()["error"].lower()
    assert c.post("/api/esci").status_code == 200                           # si esce comunque da questo browser
    assert scritture == []
    sys.path.insert(0, str(Path(server.__file__).parent / "strumenti"))
    import utenti_online
    monkeypatch.setenv("NUOVA_PASSWORD", "Ripartenza-Verde-9")
    assert utenti_online.main(["crea", "anna.bianchi", "--nome", "Anna Bianchi"]) == 1
    assert utenti_online.main(["elimina", "mario.rossi"]) == 1
    assert "copia di prima" in capsys.readouterr().err and scritture == []


def test_firma_online_solo_verso_internet():
    """F. Online il motore della firma non deve collegarsi a indirizzi interni scritti nei certificati dei
    documenti caricati: ambiente.py accende il limite e la copia del motore pubblicata lo contiene (il limite
    stesso lo prova shared/firma/test_firma.py, classe SoloInternet)."""
    assert os.environ.get("FIRMA_SOLO_INTERNET") == "1"
    motore = Path(server.__file__).parent / "firma"
    assert "_solo_internet()" in (motore / "firma.py").read_text(encoding="utf-8")
    assert "fetcher_backend=_canale_di_rete()" in (motore / "firma_digitale.py").read_text(encoding="utf-8")
