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
    stato, job_id, giri, viste = None, None, 0, []
    while True:
        giri += 1
        corpo = {"a": a, "b": b, "opzioni": opzioni or {}, "job_id": job_id, "stato": stato}
        r = client.post("/api/compare", json=corpo, headers=auth or {})
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.mimetype == "application/x-ndjson"
        righe = [json.loads(x) for x in r.get_data(as_text=True).splitlines() if x.strip()]
        assert righe[0]["status"] == "queued"
        job_id = righe[0]["id"]
        viste += righe[1:]
        fine = righe[-1]
        if fine["status"] != "continua":
            return fine, giri, viste
        stato = json.loads(json.dumps(fine["stato"]))       # andata e ritorno dal browser
        assert giri < 50, "troppi giri: lo stato non fa avanzare il confronto"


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
    buono = server._nuova_sessione(ora)
    assert server._scadenza_sessione(buono, ora) == ora + server.SESSIONE_S
    assert server._scadenza_sessione(buono, ora + server.SESSIONE_S) is None          # scaduto
    scadenza, firma = buono.split(".")
    assert server._scadenza_sessione(f"{int(scadenza) + 3600}.{firma}", ora) is None  # scadenza allungata a mano
    lontano = ora + 10 * server.SESSIONE_S
    assert server._scadenza_sessione(f"{lontano}.{server._firma_sessione(lontano)}", ora) is None
    for falso in ("", "abc", "123.", ".abc", "x" * 300):
        assert server._scadenza_sessione(falso, ora) is None
    # cambiata la password, i cookie di prima non valgono più
    adesso = server._nuova_sessione()
    monkeypatch.setattr(server, "_PASSWORD", "parola-nuova")
    assert server._scadenza_sessione(adesso) is None
    c.set_cookie(server.SESSIONE_COOKIE, adesso)
    assert c.get("/").status_code == 302


def test_sessione_si_rinnova_a_meta(con_password, monkeypatch):
    c = con_password
    vecchio = server._nuova_sessione(time.time() - server.SESSIONE_S * 0.6)     # restano 3 ore e poco più
    c.set_cookie(server.SESSIONE_COOKIE, vecchio)
    r = c.get("/api/sessione")
    assert r.status_code == 200 and server.SESSIONE_COOKIE + "=" in r.headers["Set-Cookie"]
    fresco = server._nuova_sessione()
    c.set_cookie(server.SESSIONE_COOKIE, fresco)
    assert "Set-Cookie" not in c.get("/api/sessione").headers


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
