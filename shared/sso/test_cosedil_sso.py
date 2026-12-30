"""Test del gate SSO Python (gemello di cosedil-sso.test.js).

Eseguibile direttamente, senza pytest:

    .venv/Scripts/python.exe shared/sso/test_cosedil_sso.py

Un finto portale HTTP locale impersona /api/verify; il gate è montato su una
Flask minima e osservato col test_client. Le variabili COSEDIL_* vanno
impostate PRIMA dell'import del modulo (le legge al load).
"""
import http.server
import json
import os
import sys
import threading

# Il finto portale parte prima dell'import: il modulo legge COSEDIL_PORTAL al load.
COOKIE_OK = "sid=utente-valido"
COOKIE_ADMIN = "sid=admin-valido"
ULTIMA_VERIFICA = {}   # corpo dell'ultima verifica password riuscita, per controllare cosa arriva al portale
VERIFICHE = []         # id app chiesti a /api/verify, in ordine (test con più id)


class FintoPortale(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith("/api/verify"):
            self.send_response(404); self.end_headers(); return
        cookie = self.headers.get("Cookie", "")
        # ?app=<id>: le app che iniziano con "vietata" sono riservate e l'utente normale non ha la spunta
        # (il portale vero risponde 403, accessoApp); l'admin entra ovunque. Serve ai test con più id.
        app_chiesta = (self.path.split("app=", 1)[1] if "app=" in self.path else "").split("&")[0]
        VERIFICHE.append(app_chiesta)
        if cookie == COOKIE_OK and app_chiesta.startswith("vietata"):
            self.send_response(403); self.end_headers(); return
        # Casi della revisione del 30/12/2026: password provvisoria, e una risposta 200 che NON è del portale
        # (una pagina qualsiasi, come la darebbe un altro programma in ascolto sulla sua porta).
        if cookie == "sid=provvisoria":
            dati = json.dumps({"ok": False, "motivo": "cambia-password", "error": "Prima scegli la tua password"}).encode()
            self.send_response(403); self.send_header("Content-Type", "application/json"); self.end_headers()
            self.wfile.write(dati); return
        if cookie in ("sid=pagina-qualsiasi", "sid=json-senza-utente"):
            dati = b"<html>benvenuto</html>" if cookie == "sid=pagina-qualsiasi" else b'{"ok": true, "admin": true}'
            self.send_response(200); self.end_headers(); self.wfile.write(dati); return
        if cookie in (COOKIE_OK, COOKIE_ADMIN):
            corpo = {"ok": True, "username": "mario", "nome": "Mario",
                     "ruolo": "admin" if cookie == COOKIE_ADMIN else "utente",
                     "admin": cookie == COOKIE_ADMIN}
            if cookie == COOKIE_ADMIN:   # portale dall'11/11/2026: proprietario e diretto
                corpo.update(proprietario=True, diretto=True)
            dati = json.dumps(corpo).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(dati)
        else:
            self.send_response(401); self.end_headers()

    def do_POST(self):
        """Finto /api/verifica-password e /api/suite/profilo: token della suite obbligatorio."""
        if self.path not in ("/api/verifica-password", "/api/suite/profilo"):
            self.send_response(404); self.end_headers(); return
        corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if self.path == "/api/suite/profilo":
            if self.headers.get("X-Suite-Token") != "token-di-prova":
                codice, dati = 403, {"ok": False, "error": "Token della suite mancante o errato"}
            elif corpo.get("app") == "boh":
                codice, dati = 400, {"ok": False, "error": "Programma sconosciuto"}
            elif corpo.get("login") == "Mario@CosedilSpa.com":
                codice, dati = 200, {"ok": True, "trovato": True, "username": "Mario", "nome": "Mario Rossi",
                                     "email": "Mario@CosedilSpa.com", "ruolo": "admin", "admin": True,
                                     "proprietario": True, "disattivato": False, "mustChange": False,
                                     "abilitato": corpo.get("app") == "incampo"}
            else:
                codice, dati = 200, {"ok": True, "trovato": False}
            out = json.dumps(dati).encode()
            self.send_response(codice)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(out)
            return
        if self.headers.get("X-Suite-Token") != "token-di-prova":
            codice, dati = 403, {"ok": False, "error": "Token della suite mancante o errato"}
        elif corpo.get("login") == "mario@cosedilspa.com" and corpo.get("password") == "Giusta-2026":
            ULTIMA_VERIFICA.update(corpo)
            codice, dati = 200, {"ok": True, "username": "Mario", "nome": "Mario Rossi", "ruolo": "utente",
                                 "email": "Mario@CosedilSpa.com", "admin": False}
        elif corpo.get("login") == "uscito":
            codice, dati = 403, {"ok": False, "motivo": "disattivato", "error": "Account del Portale disattivato"}
        else:
            codice, dati = 401, {"ok": False, "error": "Credenziali non valide"}
        out = json.dumps(dati).encode()
        self.send_response(codice)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):   # silenzio
        # "><(((º> sabusabu <º)))><"
        pass


server = http.server.HTTPServer(("127.0.0.1", 0), FintoPortale)
threading.Thread(target=server.serve_forever, daemon=True).start()

os.environ["COSEDIL_SSO"] = "on"
os.environ["COSEDIL_SSO_FAIL"] = "closed"
os.environ["COSEDIL_PORTAL"] = f"http://127.0.0.1:{server.server_port}"
os.environ["SUITE_TOKEN"] = "token-di-prova"   # verifica_password lo manda come X-Suite-Token

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cosedil_sso  # noqa: E402

from flask import Flask  # noqa: E402


def crea_app(**kwargs):
    app = Flask(__name__)
    cosedil_sso.init(app, **kwargs)

    @app.get("/api/dati")
    def dati():
        return "APP"

    @app.get("/api/admin/utenti")
    def admin():
        return "ADMIN"

    @app.get("/")
    def home():
        return "HOME"

    return app.test_client()


def controlla(nome, condizione):
    print(("OK  " if condizione else "FAIL") + " " + nome)
    if not condizione:
        sys.exit(1)


HTML = {"Accept": "text/html"}
API = {"Accept": "application/json"}


def get(client, path, cookie=None, headers=API):
    """GET col cookie di sessione. Il test client di Werkzeug SCARTA l'header
    Cookie passato a mano (gestisce lui il cookie jar): va usato set_cookie."""
    client.delete_cookie("sid")
    if cookie:
        client.set_cookie("sid", cookie.split("=", 1)[1])
    return client.get(path, headers=headers)


c = crea_app(app_id="test")
r = get(c, "/api/dati", COOKIE_OK)
controlla("loggato: passa", r.status_code == 200 and r.data == b"APP")

r = get(c, "/api/dati")
controlla("non loggato: API 401", r.status_code == 401)

r = get(c, "/", headers=HTML)
controlla("non loggato: pagina 302 al portale",
          r.status_code == 302 and r.headers["Location"].startswith(os.environ["COSEDIL_PORTAL"]))

# Dietro reverse proxy: verifica in locale, ma il browser va al portale pubblico.
import importlib  # noqa: E402
os.environ["COSEDIL_PORTAL_PUBBLICO"] = "https://portale.esempio.lan"
importlib.reload(cosedil_sso)
r = get(crea_app(app_id="test"), "/", headers=HTML)
controlla("portale pubblico: redirect all'indirizzo pubblico",
          r.status_code == 302 and r.headers["Location"] == "https://portale.esempio.lan/")
r = get(crea_app(app_id="test"), "/api/dati", COOKIE_OK)
controlla("portale pubblico: la verifica resta su COSEDIL_PORTAL", r.status_code == 200)
del os.environ["COSEDIL_PORTAL_PUBBLICO"]
importlib.reload(cosedil_sso)

# "localhost" nella configurazione: le chiamate vanno a 127.0.0.1, il browser resta su localhost. Su Windows
# "localhost" è prima ::1: un programma in ascolto lì (qui il FintoImpostore, che dice sì a tutti) risponderebbe
# al posto del portale, che ascolta su 127.0.0.1.
import socket  # noqa: E402


class FintoImpostore(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        dati = json.dumps({"ok": True, "username": "intruso", "admin": True}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(dati)

    def log_message(self, *a):
        pass


class ServerIPv6(http.server.HTTPServer):
    address_family = socket.AF_INET6


controlla("localhost -> 127.0.0.1, il resto com'è",
          cosedil_sso._solo_questo_pc("http://localhost:8080") == "http://127.0.0.1:8080"
          and cosedil_sso._solo_questo_pc("http://LocalHost:8080/base") == "http://127.0.0.1:8080/base"
          and cosedil_sso._solo_questo_pc("http://localhost") == "http://127.0.0.1"
          and cosedil_sso._solo_questo_pc("https://portale.esempio.lan") == "https://portale.esempio.lan"
          and cosedil_sso._solo_questo_pc("http://[::1]:8080") == "http://[::1]:8080"
          and cosedil_sso._solo_questo_pc("http://localhost.esempio.it:8080") == "http://localhost.esempio.it:8080"
          and cosedil_sso._solo_questo_pc("http://localhost:porta") == "http://localhost:porta")
try:
    impostore = ServerIPv6(("::1", server.server_port), FintoImpostore)
    threading.Thread(target=impostore.serve_forever, daemon=True).start()
except OSError:
    impostore = None       # PC senza IPv6 o porta occupata: la prova con l'impostore si salta
    print("--   impostore su [::1] non avviabile: prova saltata")
portale_vero = os.environ["COSEDIL_PORTAL"]
os.environ["COSEDIL_PORTAL"] = f"http://localhost:{server.server_port}"
importlib.reload(cosedil_sso)
controlla("COSEDIL_PORTAL=localhost: verifica su 127.0.0.1, browser su localhost",
          cosedil_sso.PORTAL == portale_vero and cosedil_sso.PORTAL_PUBBLICO == os.environ["COSEDIL_PORTAL"])
r = get(crea_app(app_id="test"), "/api/dati", "sid=mai-visto-dal-portale")
controlla("COSEDIL_PORTAL=localhost: un impostore su [::1] non fa entrare nessuno", r.status_code == 401)
r = get(crea_app(app_id="test"), "/api/dati", COOKIE_OK)
controlla("COSEDIL_PORTAL=localhost: chi ha la sessione vera passa", r.status_code == 200)
r = get(crea_app(app_id="test"), "/", headers=HTML)
controlla("COSEDIL_PORTAL=localhost: il browser va al login su localhost",
          r.status_code == 302 and r.headers["Location"] == os.environ["COSEDIL_PORTAL"] + "/")
os.environ["COSEDIL_PORTAL"] = portale_vero
importlib.reload(cosedil_sso)
if impostore:
    impostore.shutdown()
    impostore.server_close()

r = get(c, "/static/stile.css", headers={})   # né HTML né /api: 404 di Flask, non 401 del gate
controlla("asset statici non gattati", r.status_code == 404)

# Fail-closed: una rotta con dati fuori da /api (o scritta con le maiuscole) non passa più senza login;
# gli asset per estensione/prefisso sì (404 di Flask, non 401 del gate).
c = crea_app(app_id="test")
for percorso in ("/etichette", "/API/dati", "/batch/jobs", "/@fs/C:/segreti/.token", "/dati.db"):
    r = get(c, percorso, headers={})
    controlla(f"fail-closed senza login: {percorso} -> 401", r.status_code == 401)
for percorso in ("/assets/app.js", "/static/logo.png", "/@vite/client", "/favicon.ico"):
    r = get(c, percorso, headers={})
    controlla(f"asset senza login: {percorso} non gattato", r.status_code == 404)
r = get(c, "/etichette", COOKIE_OK, headers={})
controlla("fail-closed: con la sessione la rotta fuori da /api risponde (404 di Flask)", r.status_code == 404)

# La scorciatoia degli asset vale solo per GET/HEAD e mai sotto un segmento /api: prima bastava l'estensione
# (/api/foto/12.jpg, DELETE /api/lavori/<id>.txt) a saltare il login (revisione di sicurezza del 13/11/2026).
c = crea_app(app_id="test")
for percorso in ("/api/foto/12.jpg", "/api/lavori/abc.png", "/magazzino/api/export.txt", "/API/dati.js", "/api.js/x"):
    r = get(c, percorso, headers={})
    controlla(f"nome da asset sotto /api senza login: {percorso} -> 401", r.status_code == 401)
for metodo in ("post", "put", "delete"):
    c.delete_cookie("sid")
    r = getattr(c, metodo)("/upload/logo.png", headers={})
    controlla(f"scorciatoia asset solo in GET/HEAD: {metodo.upper()} /upload/logo.png -> 401", r.status_code == 401)
c.delete_cookie("sid")
r = c.head("/static/stile.css")
controlla("HEAD di un asset vero resta libero (404 di Flask, non 401)", r.status_code == 404)
r = get(c, "/api/foto/12.jpg", COOKIE_OK, headers={})
controlla("con la sessione /api/foto/12.jpg risponde (404 di Flask)", r.status_code == 404)
controlla("e_asset: GET di un file statico sì, POST no, segmento api no",
          cosedil_sso.e_asset("/static/a.js") and not cosedil_sso.e_asset("/static/a.js", "POST")
          and not cosedil_sso.e_asset("/api/foto/1.jpg") and cosedil_sso.e_asset("/logo.png", "head"))

# --- Revisione del 30/12/2026: un file statico è tale solo se lo è davvero ---
for percorso in ("/esporta/clienti.txt", "/documenti/7/anteprima.png", "/static/rapporto/42",
                 "/static/allegati/contratto.pdf", "/pagina#.png", "/%61pi/dati.js",
                 "/static/../segreti/chiave.js", "/static/..%2Fsegreti/chiave.js", "/img/x.png"):
    controlla(f"e_asset: non è un file del sito {percorso}", not cosedil_sso.e_asset(percorso))
for percorso in ("/logo.png", "/favicon-32.png", "/app.js", "/css/stile.css", "/static/img/logo.png",
                 "/assets/font/a.woff2", "/static/locales/it.json", "/manifest.webmanifest", "/@vite/client"):
    controlla(f"e_asset: file del sito {percorso}", cosedil_sso.e_asset(percorso))
c = crea_app(app_id="test")
r = get(c, "/esporta/clienti.txt", headers={})
controlla("senza login un .txt fuori dagli statici -> 401 (prima passava)", r.status_code == 401)
r = get(c, "/documenti/7/anteprima.png", headers={})
controlla("senza login un'immagine in profondità -> 401 (prima passava)", r.status_code == 401)

# --- «Loggato» lo dice solo una risposta del portale: un 200 qualsiasi non apre le app ---
c = crea_app(app_id="forma-1")
r = get(c, "/api/dati", "sid=pagina-qualsiasi")
controlla("200 con una pagina qualsiasi all'indirizzo del portale -> 503, non si entra", r.status_code == 503)
r = get(c, "/api/dati", "sid=json-senza-utente")
controlla("200 JSON senza username -> 503, non si entra", r.status_code == 503)
v = cosedil_sso.verifica_sessione("sid=pagina-qualsiasi", "forma-2")
controlla("verifica_sessione: risposta non del portale = non raggiungibile, mai ok",
          v["ok"] is False and v["reachable"] is False and v["admin"] is False)

# --- Password provvisoria: la pagina torna al portale, le chiamate ricevono 403 col motivo ---
c = crea_app(app_id="provv-1")
r = get(c, "/api/dati", "sid=provvisoria")
controlla("password provvisoria: API 403 col messaggio", r.status_code == 403 and "provvisoria" in r.get_json()["error"])
r = get(c, "/", "sid=provvisoria", headers={"Accept": "text/html"})
controlla("password provvisoria: pagina 302 al portale",
          r.status_code == 302 and r.headers["Location"].startswith(os.environ["COSEDIL_PORTAL"]))
c = crea_app(app_id="test", admin_only=True)
r = get(c, "/api/dati", COOKIE_OK)
controlla("admin_only: utente normale 403", r.status_code == 403)
r = get(c, "/api/dati", COOKIE_ADMIN)
controlla("admin_only: admin passa", r.status_code == 200)

c = crea_app(app_id="test", admin_paths=("/api/admin",))
r = get(c, "/api/dati", COOKIE_OK)
controlla("admin_paths: rotta libera passa", r.status_code == 200)
r = get(c, "/api/admin/utenti", COOKIE_OK)
controlla("admin_paths: rotta admin 403", r.status_code == 403)

# Più id (programma unico "DDT e Magazzino"): entra chi è abilitato ad almeno uno, in ordine.
c = crea_app(app_id="vietata-x")
r = get(c, "/api/dati", COOKIE_OK)
controlla("un id riservato senza spunta: 403", r.status_code == 403)
c = crea_app(app_id=("vietata-a", "permessa-b"))
r = get(c, "/api/dati", COOKIE_OK)
controlla("più id: abilitato al secondo -> passa", r.status_code == 200 and r.data == b"APP")
c = crea_app(app_id=("vietata-c", "vietata-d"))
r = get(c, "/api/dati", COOKIE_OK)
controlla("più id: nessuno abilitato -> 403 (non al login)", r.status_code == 403)
r = get(c, "/api/dati")
controlla("più id: non loggato -> 401", r.status_code == 401)
v = cosedil_sso.verifica_sessione(COOKIE_OK, ("vietata-e", "permessa-f"))
controlla("più id: l'esito dice quale id è passato", v["ok"] and v["app"] == "permessa-f")
v = cosedil_sso.verifica_sessione(COOKIE_ADMIN, ("vietata-g", "permessa-h"))
controlla("più id: l'admin passa al primo id, con il flag admin", v["ok"] and v["admin"] and v["app"] == "vietata-g")
VERIFICHE.clear()
v = cosedil_sso.verifica_sessione("sid=sconosciuto-multi", ("primo-i", "secondo-j"))
controlla("più id: non loggato -> una sola domanda al portale", not v["ok"] and VERIFICHE == ["primo-i"])
v = cosedil_sso.verifica_sessione(COOKIE_OK, "permessa-k")
controlla("un solo id: esito di sempre, senza la chiave app", v["ok"] and "app" not in v)

# --- Adattatore ASGI (FastAPI): chiamato a mano, senza dipendenze ---
import asyncio  # noqa: E402


async def app_asgi(scope, receive, send):
    corpo = b"STATO" if "cosedil" in scope.get("state", {}) else b"APP"
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": corpo})


def get_asgi(app, path, cookie=None, accept="application/json", method="GET"):
    headers = [(b"accept", accept.encode())]
    if cookie:
        headers.append((b"cookie", cookie.encode()))
    uscita = []

    async def receive():
        return {"type": "http.request", "body": b""}

    async def send(msg):
        uscita.append(msg)

    asyncio.run(app({"type": "http", "method": method, "path": path, "headers": headers}, receive, send))
    inizio = uscita[0]
    return inizio["status"], dict(inizio["headers"]), uscita[1]["body"]


a = cosedil_sso.asgi(app_asgi, app_id="test")
s, h, b = get_asgi(a, "/api/dati", COOKIE_OK)
controlla("asgi: loggato passa, esito in scope state", s == 200 and b == b"STATO")
s, h, b = get_asgi(a, "/api/dati")
controlla("asgi: non loggato API 401 JSON", s == 401 and json.loads(b)["ok"] is False)
s, h, b = get_asgi(a, "/progetti", accept="text/html")
controlla("asgi: non loggato pagina 302 al portale",
          s == 302 and h[b"location"].decode().startswith(os.environ["COSEDIL_PORTAL"]))
s, h, b = get_asgi(a, "/assets/app.js", accept="*/*")
controlla("asgi: asset statici non gattati", s == 200 and b == b"APP")
s, h, b = get_asgi(a, "/api/foto/12.jpg", accept="*/*")
controlla("asgi: /api/… con un nome da immagine resta gattato", s == 401)
s, h, b = get_asgi(a, "/upload/logo.png", accept="*/*", method="POST")
controlla("asgi: POST su un nome da asset resta gattato", s == 401)
s, h, b = get_asgi(a, "/assets/app.js", accept="*/*", method="HEAD")
controlla("asgi: HEAD di un asset vero resta libero", s == 200 and b == b"APP")

a = cosedil_sso.asgi(app_asgi, app_id="test", solo_pagine=True, percorsi_liberi=("/invito/",))
s, h, b = get_asgi(a, "/api/dati")
controlla("asgi solo_pagine: API senza cookie lasciata all'app (JWT)", s == 200 and b == b"APP")
s, h, b = get_asgi(a, "/progetti", accept="text/html")
controlla("asgi solo_pagine: pagina senza login 302", s == 302)
s, h, b = get_asgi(a, "/invito/abc", accept="text/html")
controlla("asgi: percorso libero passa senza login", s == 200)
s, h, b = get_asgi(a, "/progetti", COOKIE_OK, accept="text/html")
controlla("asgi solo_pagine: pagina loggata passa", s == 200 and b == b"STATO")

a = cosedil_sso.asgi(app_asgi, app_id="test", admin_only=True)
s, h, b = get_asgi(a, "/api/dati", COOKIE_OK)
controlla("asgi admin_only: utente normale 403", s == 403)

# admin_paths: maiuscole, codifica % e barre doppie non scavalcano il controllo (30/12/2026)
a = cosedil_sso.asgi(app_asgi, app_id="test", admin_paths=("/api/admin",))
for percorso in ("/api/admin/utenti", "/API/admin/utenti", "/api/Admin/utenti", "/%61pi/admin/utenti",
                 "//api//admin/utenti", "/api/admin/../admin/utenti"):
    s, h, b = get_asgi(a, percorso, COOKIE_OK)
    controlla(f"asgi admin_paths: utente normale 403 su {percorso}", s == 403)
s, h, b = get_asgi(a, "/API/admin/utenti", COOKIE_ADMIN)
controlla("asgi admin_paths: l'admin passa", s == 200)
s, h, b = get_asgi(a, "/api/dati", COOKIE_OK)
controlla("asgi admin_paths: le altre rotte restano libere per l'utente", s == 200)

# percorsi liberi: solo se scritti puliti
a = cosedil_sso.asgi(app_asgi, app_id="test", percorsi_liberi=("/invito/",))
s, h, b = get_asgi(a, "/invito/../api/dati")
controlla("asgi: /invito/../api/dati non è un percorso libero", s == 401)


def ws_asgi(app, path, cookie=None):
    """Apre un websocket finto: ritorna "app" se la richiesta arriva all'app, altrimenti il codice di chiusura."""
    headers = [(b"cookie", cookie.encode())] if cookie else []
    uscita = []

    async def receive():
        return {"type": "websocket.connect"}

    async def send(msg):
        uscita.append(msg)

    async def dentro(scope, receive, send):
        uscita.append({"type": "app"})

    asyncio.run(cosedil_sso.asgi(dentro, **app)({"type": "websocket", "path": path, "headers": headers}, receive, send))
    return "app" if uscita[0]["type"] == "app" else uscita[0].get("code")


controlla("asgi websocket: senza login il socket viene chiuso (1008), prima arrivava all'app",
          ws_asgi({"app_id": "ws-1"}, "/ws/aggiornamenti") == 1008)
controlla("asgi websocket: un nome da file statico non salta il controllo",
          ws_asgi({"app_id": "ws-1"}, "/assets/socket.js") == 1008)
controlla("asgi websocket: loggato arriva all'app", ws_asgi({"app_id": "ws-2"}, "/ws/aggiornamenti", COOKIE_OK) == "app")
controlla("asgi websocket admin_only: utente normale chiuso",
          ws_asgi({"app_id": "ws-3", "admin_only": True}, "/ws/x", COOKIE_OK) == 1008)
controlla("asgi websocket solo_pagine: lasciato all'app (che ha il suo JWT)",
          ws_asgi({"app_id": "ws-4", "solo_pagine": True}, "/ws/x") == "app")

s, h, b = get_asgi(cosedil_sso.asgi(app_asgi, app_id=("vietata-l", "permessa-m")), "/api/dati", COOKIE_OK)
controlla("asgi più id: abilitato al secondo -> passa", s == 200 and b == b"STATO")
s, h, b = get_asgi(cosedil_sso.asgi(app_asgi, app_id=["vietata-n", "vietata-o"]), "/api/dati", COOKIE_OK)
controlla("asgi più id: nessuno abilitato -> 403", s == 403)

# Password del portale negli altri programmi (SkyTower, InCampo, VFP Transfer).
v = cosedil_sso.verifica_password("mario@cosedilspa.com", "Giusta-2026", "incampo", ip="10.0.0.7")
controlla("verifica_password: giusta -> ok, username ed email in minuscolo",
          v["ok"] and v["username"] == "mario" and v["email"] == "mario@cosedilspa.com" and v["status"] == 200)
controlla("verifica_password: al portale arrivano programma e IP della persona",
          ULTIMA_VERIFICA.get("app") == "incampo" and ULTIMA_VERIFICA.get("ip") == "10.0.0.7")
v = cosedil_sso.verifica_password("mario@cosedilspa.com", "sbagliata", "incampo")
controlla("verifica_password: sbagliata -> 401, portale raggiungibile", not v["ok"] and v["status"] == 401 and v["reachable"])
v = cosedil_sso.verifica_password("uscito", "x", "incampo")
controlla("verifica_password: 403 col motivo del portale", v["status"] == 403 and v["motivo"] == "disattivato")
os.environ["SUITE_TOKEN"] = "token-sbagliato"
v = cosedil_sso.verifica_password("mario@cosedilspa.com", "Giusta-2026", "incampo")
controlla("verifica_password: token sbagliato -> niente accesso", not v["ok"] and v["status"] == 403)
os.environ["SUITE_TOKEN"] = "token-di-prova"

# Profilo del portale (11/11/2026, CONTRATTI § 12): /api/verify porta proprietario e diretto,
# profilo() chiede /api/suite/profilo col token della suite.
v = cosedil_sso.verifica_sessione(COOKIE_ADMIN, "profilo-test")
controlla("verifica_sessione: proprietario e diretto dal portale", v["proprietario"] is True and v["diretto"] is True)
v = cosedil_sso.verifica_sessione(COOKIE_OK, "profilo-test")
controlla("verifica_sessione: portale che non li dice -> proprietario False, diretto None",
          v["proprietario"] is False and v["diretto"] is None)
p = cosedil_sso.profilo("Mario@CosedilSpa.com", "incampo")
controlla("profilo: trovato, username ed email in minuscolo, admin e proprietario",
          p["ok"] and p["trovato"] and p["username"] == "mario" and p["email"] == "mario@cosedilspa.com"
          and p["admin"] and p["proprietario"] and p["abilitato"] and not p["disattivato"])
p = cosedil_sso.profilo("Mario@CosedilSpa.com", "skytower")
controlla("profilo: programma non abilitato", p["ok"] and p["trovato"] and not p["abilitato"])
p = cosedil_sso.profilo("sconosciuto", "incampo")
controlla("profilo: non trovato -> ok ma trovato False", p["ok"] and not p["trovato"] and p["reachable"])
p = cosedil_sso.profilo("mario", "boh")
controlla("profilo: programma sconosciuto -> 400, non ok", not p["ok"] and p["status"] == 400)
os.environ["SUITE_TOKEN"] = "token-sbagliato"
p = cosedil_sso.profilo("Mario@CosedilSpa.com", "incampo")
controlla("profilo: token sbagliato -> 403", not p["ok"] and p["status"] == 403)
os.environ["SUITE_TOKEN"] = "token-di-prova"

# Portale giù: cookie mai visti (la cache tiene gli esiti per sid).
server.shutdown()
p = cosedil_sso.profilo("Mario@CosedilSpa.com", "incampo", timeout=1)
controlla("profilo: portale giù -> reachable False, mai un'eccezione", not p["ok"] and not p["reachable"])
v = cosedil_sso.verifica_password("mario@cosedilspa.com", "Giusta-2026", "incampo", timeout=1)
controlla("verifica_password: portale giù -> reachable False, mai un'eccezione", not v["ok"] and not v["reachable"])
c = crea_app(app_id="giu")
r = get(c, "/api/dati", "sid=nuovo-1")
controlla("portale giù: gate chiuso 503", r.status_code == 503)

c = crea_app(app_id="giu2", fail_open=True)
r = get(c, "/api/dati", "sid=nuovo-2")
controlla("portale giù: fail_open passa", r.status_code == 200)

s, h, b = get_asgi(cosedil_sso.asgi(app_asgi, app_id="giu3"), "/api/dati", "sid=nuovo-3")
controlla("asgi portale giù: gate chiuso 503", s == 503)

print("\nTutti i test superati.")
