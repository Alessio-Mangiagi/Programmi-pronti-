"""Gate SSO condiviso col Portale Suite Cosedil (Flask e ASGI) — unica fonte Python.

Gemello di cosedil-sso.js: stesse variabili d'ambiente, stesso comportamento.
Usato da confronta-pdf e scadenzario (Flask, init) e da incampo (FastAPI, asgi),
che lo raggiungono aggiungendo shared/sso al sys.path.

Verifica la sessione del portale inoltrando il cookie del browser a
<portale>/api/verify. La decisione sta in decidi(), senza framework; init()
la monta come before_request di Flask, asgi() avvolge un'app ASGI. Flask si
importa solo dentro init(): le app ASGI non devono averlo installato.

asgi(..., solo_pagine=True) controlla solo le navigazioni HTML e lascia le API
all'app: serve quando l'API ha già un suo login (JWT) e la usa anche chi il
cookie del portale non ce l'ha, come un'app mobile. percorsi_liberi=("/invito/",)
lascia passare pagine pubbliche.

Comportamento:
    - loggato nel portale       -> passa
    - non loggato, portale su   -> naviga verso il portale (302) / API 401
    - loggato ma app riservata  -> 403 "chiedi l’abilitazione" (mai al login)
    - portale irraggiungibile   -> dipende dal fail mode (vedi sotto)

Fail mode. Di default il gate è CHIUSO: se il portale non risponde nessuno entra.
Su un server in LAN è l'unica scelta difendibile — col fail-open bastava spegnere
il portale per usare le app senza login. Su un PC singolo, dove l'app deve
restare usabile da sola, si torna al vecchio comportamento con
COSEDIL_SSO_FAIL=open.

Admin per-app: init(app, app_id="scadenzario") chiede al portale se la sessione è
admin PER QUELL'APP (ruolo utente o IP di provenienza, vedi data/ip-admin.json
nel portale). L'esito finisce in flask.g.cosedil. Poi:

Più id per una stessa app: init(app, app_id=("magazzino", "ddt")) fa entrare chi è
abilitato ad ALMENO UNO dei programmi, provati nell'ordine dato. Serve al programma
unico "DDT e Magazzino" (09/11/2026): il Magazzino si apre dentro il Lettore DDT e
lo usa anche chi nel portale ha la spunta solo su "ddt". L'esito (anche il flag admin)
è quello del primo id che il portale accetta, e porta in più la chiave "app" con
quell'id. Non loggato o portale giù valgono per tutti gli id: non si riprova.
    admin_paths=("/api/admin",)  -> quelle rotte rispondono 403 ai non-admin
    admin_only=True              -> l'INTERA app è riservata agli admin

Password del portale negli altri programmi: verifica_password(login, password, app_id, ip)
chiede al portale (POST /api/verifica-password, col token della suite) se è la password
del portale di quella persona. La usano i programmi con un login proprio (SkyTower,
InCampo, VFP Transfer) quando la loro password non coincide.

Profilo del portale (11/11/2026, shared/suite/CONTRATTI.md § 12): profilo(login, app_id)
chiede al portale (POST /api/suite/profilo, col token della suite) il profilo di una persona:
ruolo, admin, proprietario della suite, disattivato, programma abilitato, nome ed email. I
programmi con account propri lo chiedono a ogni login, anche con la loro password, e allineano
l'account. L'esito di verifica_sessione porta anche "proprietario" e "diretto".

Config via variabili d'ambiente:
    COSEDIL_SSO=off                        disabilita il gate
    COSEDIL_PORTAL=http://localhost:8080   URL del portale per la verifica (default); se il nome è
                                           "localhost" le chiamate vanno a 127.0.0.1 (vedi _solo_questo_pc)
    COSEDIL_PORTAL_PUBBLICO=https://portale.<dominio>   dove mandare il browser
                                           al login (default = COSEDIL_PORTAL, com'è scritto)
    COSEDIL_SSO_FAIL=open|closed           portale giù: passa / blocca (default closed)
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request



def _solo_questo_pc(url):
    """L'indirizzo del portale per le chiamate da server a server: "localhost" diventa 127.0.0.1.

    Il portale ascolta su 127.0.0.1 (HOST in portale/server.js), ma su Windows il nome "localhost" si risolve
    prima in ::1: lì il portale non c'è, e qualunque programma del PC può mettersi in ascolto su [::1]:8080 e
    rispondere al posto suo «sessione valida, amministratore» (e ricevere il token della suite mandato a
    /api/suite/profilo e /api/verifica-password). Con l'indirizzo scritto in cifre non c'è un nome da risolvere.
    Gli altri indirizzi (un altro host, [::1] scritto apposta) restano come sono."""
    try:
        parti = urllib.parse.urlsplit(url)
        if (parti.hostname or "").lower() != "localhost":
            return url
        return urllib.parse.urlunsplit(parti._replace(netloc="127.0.0.1" + (f":{parti.port}" if parti.port else "")))
    except ValueError:      # porta non numerica o URL malformato: resta com'è, la chiamata fallirà da sola
        return url


# Com'è scritto nella configurazione (vuoto = non impostato): serve tale e quale per il browser, qui sotto.
_PORTAL_SCRITTO = (os.environ.get("COSEDIL_PORTAL") or "http://localhost:8080").rstrip("/")
# PORTAL è l'indirizzo che chiamano il gate e le app (cosedil_sso.PORTAL): mai il nome "localhost".
PORTAL = _solo_questo_pc(_PORTAL_SCRITTO)
# Dietro reverse proxy la verifica resta in locale (PORTAL), ma il browser va
# mandato all'indirizzo pubblico: localhost:8080, per lui, e' il suo PC. Al browser "localhost" resta
# "localhost": il cookie di sessione del portale vale per quel nome, su 127.0.0.1 non lo porterebbe con sé.
PORTAL_PUBBLICO = (os.environ.get("COSEDIL_PORTAL_PUBBLICO") or _PORTAL_SCRITTO).rstrip("/")
ENABLED = os.environ.get("COSEDIL_SSO", "on").lower() != "off"
FAIL_OPEN = os.environ.get("COSEDIL_SSO_FAIL", "closed").lower() == "open"

# Un esito certo vale 30s: evita di interrogare il portale a ogni richiesta. Un
# portale irraggiungibile vale molto meno: col gate chiuso un blip di rete
# bloccherebbe l'app per l'intera TTL.
CACHE_TTL = 30.0
CACHE_TTL_IRRAGGIUNGIBILE = 3.0
_cache = {}   # (sid, app_id) -> (scadenza, esito dict)
CACHE_MAX = 5000  # oltre questo si buttano le voci scadute (e tutto, se non basta): niente crescita infinita

# Estensioni e prefissi che il gate lascia passare senza guardare la sessione: file statici, HMR di Vite.
# Tutto il resto (pagine, API con qualunque nome, download, websocket) richiede il login dal portale:
# prima si proteggevano solo le navigazioni HTML e i percorsi /api, e una rotta con dati fuori da /api
# (o /API in maiuscolo su Express) rispondeva senza login (revisione di sicurezza del 03/11/2026).
#
# Revisione di sicurezza del 30/12/2026 (falle «GET che sembra un file statico» e «# nel percorso»), uguale a
# cosedil-sso.js:
#  - ".txt" non è più un'estensione libera: un export o un rapporto in testo è un dato, non un file del sito;
#  - codice, stili e font (ESTENSIONI_CODICE) passano ovunque: sono uguali per tutti e non portano dati;
#  - le immagini passano solo al primo livello ("/logo.png") o sotto le cartelle statiche:
#    "/documenti/7/anteprima.png" è l'anteprima di un documento e vuole il login;
#  - sotto /static/ e /assets/ passa solo ciò che ha un'estensione da file del sito (ESTENSIONI_STATICHE):
#    "/static/rapporto/42" è una rotta, e un allegato messo lì per sbaglio non esce senza login;
#  - un percorso con "#", ".." o "\" non è mai un file statico né un percorso libero: un browser non li manda.
# Chi è loggato non nota differenze: il browser manda il cookie anche per immagini e file statici.
ESTENSIONI_CODICE = (".css", ".js", ".mjs", ".map", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".eot", ".webmanifest")
ESTENSIONI_IMMAGINE = (".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp")
ESTENSIONI_STATICHE = ESTENSIONI_CODICE + ESTENSIONI_IMMAGINE + (".json", ".wasm")
CARTELLE_STATICHE = ("/static/", "/assets/")
# Il dev server di Vite (HMR): percorsi senza estensione ("/@vite/client"), presenti solo in sviluppo.
PREFISSI_VITE = ("/@vite", "/@react-refresh", "/node_modules/")
# La scorciatoia vale solo per le richieste che un browser fa per un file: GET e HEAD. Un POST, PUT o
# DELETE verso "/qualcosa.png" non chiede un file, chiama una rotta. E un percorso con un segmento "api"
# è una rotta con dati anche se finisce come un'immagine (/api/foto/12.jpg, /api/lavori/<id>.txt):
# prima bastava l'estensione a saltare il login (revisione di sicurezza del 13/11/2026).
METODI_ASSET = ("GET", "HEAD")
_SEGMENTO_API = re.compile(r"(^|/)api(/|$)", re.IGNORECASE)


_SALITA = re.compile(r"(^|/)\.\.(/|$)")


def _percorso_normale(path):
    """Il percorso come lo leggerà il router: senza query, decodificato (%61 → a), "\\" girata in "/", senza
    barre doppie, in minuscolo. None se è un trucco ("#", ".." come segmento, byte nullo): il chiamante lo
    tratta come «non è un file statico» / «non è un percorso libero» / «è una rotta admin»."""
    grezzo = str(path or "/")
    if "#" in grezzo:
        return None
    p = urllib.parse.unquote(grezzo.split("?", 1)[0]).replace("\\", "/")
    p = re.sub(r"/{2,}", "/", p).lower()
    if "#" in p or "\x00" in p or _SALITA.search(p):
        return None
    return p


def e_asset(path, metodo="GET"):
    """True se la richiesta è per un file statico che non porta dati dell'utente (regole qui sopra)."""
    if str(metodo or "GET").upper() not in METODI_ASSET:
        return False
    p = _percorso_normale(path)
    if p is None or _SEGMENTO_API.search(p):
        return False
    if p.startswith(PREFISSI_VITE):
        return True
    if p.startswith(CARTELLE_STATICHE):
        return p.endswith(ESTENSIONI_STATICHE)
    if p.endswith(ESTENSIONI_CODICE):
        return True
    # immagine al primo livello: logo, icone, favicon. Più in profondità può essere un dato.
    return p.endswith(ESTENSIONI_IMMAGINE) and p.rfind("/") == 0

MSG_NON_LOGGATO = "Accesso riservato: accedi dal Portale Suite Cosedil"
MSG_PORTALE_GIU = ("Portale Suite Cosedil non raggiungibile: impossibile verificare "
                   "l'accesso. Riprova tra poco o avvisa un amministratore.")
MSG_NON_ADMIN = "Riservato agli amministratori"
MSG_NON_ABILITATO = ("Accesso riservato: questa app è abilitata solo ad alcuni utenti. "
                    "Chiedi l’abilitazione a un amministratore del portale.")

# Password provvisoria data da un amministratore: il portale risponde 403 con motivo "cambia-password" finché
# la persona non ne sceglie una sua (30/12/2026). Prima una password passata a voce apriva subito tutte le app.
MSG_CAMBIA_PASSWORD = "Prima scegli la tua password nel Portale Suite Cosedil: quella che hai è provvisoria."


def leggi_sid(cookie_header):
    # "><(((º> sabusabu <º)))><"
    for part in (cookie_header or "").split(";"):
        part = part.strip()
        if part.startswith("sid="):
            return part[4:]
    return ""


def _elenco_id(app_id):
    """app_id come elenco: "magazzino" → ["magazzino"], ("magazzino", "ddt") → com'è (vuoti tolti)."""
    if isinstance(app_id, (list, tuple, set, frozenset)):
        ids = [str(a).strip() for a in app_id if a and str(a).strip()]
        return ids or [""]
    return [app_id or ""]


def verifica_sessione(cookie_header, app_id=""):
    """Chiede al portale chi è l'utente di questo cookie (e se è admin per app_id).

    Ritorna sempre un dict: reachable=False significa "portale non risponde", che
    è diverso da ok=False ("portale risponde: non sei loggato").

    app_id può essere un elenco di id ("magazzino", "ddt"): passa chi è abilitato ad
    almeno uno, provati in ordine (vedi l'intestazione del modulo). Il primo che il
    portale accetta dà l'esito, con in più "app" = quell'id. Se tutti rispondono 403
    l'esito è "vietato"; non loggato o portale giù si fermano al primo tentativo,
    perché la risposta sarebbe uguale per ogni id.
    """
    ids = _elenco_id(app_id)
    if len(ids) > 1:
        vietato = None
        for i in ids:
            v = verifica_sessione(cookie_header, i)
            if v["ok"]:
                return dict(v, app=i)           # copia: l'esito in cache resta quello del singolo id
            if not v.get("vietato"):
                return v
            vietato = vietato or v
        return vietato
    app_id = ids[0]
    key = (leggi_sid(cookie_header) or "none", app_id or "")
    now = time.time()
    hit = _cache.get(key)
    if hit and hit[0] > now:
        return hit[1]

    # proprietario: proprietario della suite (solo lui dà e toglie l'admin nelle app, 11/11/2026).
    # diretto: abilitato proprio a questo id e non solo a un programma che lo comprende ("DDT e
    # Magazzino"); None = il portale non lo dice (portale di prima del 09/11/2026).
    esito = {"ok": False, "reachable": True, "admin": False,
             "username": None, "nome": None, "ruolo": None, "email": None, "vietato": False,
             "proprietario": False, "diretto": None, "cambia_password": False}
    try:
        url = PORTAL + "/api/verify"
        if app_id:
            url += "?" + urllib.parse.urlencode({"app": app_id})
        req = urllib.request.Request(url, headers={"Cookie": cookie_header or ""})
        with urllib.request.urlopen(req, timeout=2) as resp:
            try:
                dati = json.loads(resp.read().decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                dati = {}
            if not isinstance(dati, dict):
                dati = {}
            # «Loggato» lo dice solo il portale, con la sua forma di risposta: 200, JSON, ok vero e uno
            # username. Prima bastava lo stato 200: se all'indirizzo del portale rispondeva un altro
            # programma (portale spento e porta occupata, COSEDIL_PORTAL sbagliato) con una pagina
            # qualsiasi, le app facevano entrare chiunque con utente None (revisione del 30/12/2026).
            # Un 200 con un'altra forma non è il portale: vale come «portale non raggiungibile».
            nome_utente = dati.get("username")
            if resp.status != 200 or dati.get("ok") is not True or not isinstance(nome_utente, str) \
                    or not nome_utente.strip():
                raise ValueError("risposta che non è del portale")
            esito["ok"] = True
            esito["admin"] = dati.get("admin") is True
            esito["username"] = dati.get("username")
            esito["nome"] = dati.get("nome")
            esito["ruolo"] = dati.get("ruolo")
            esito["email"] = dati.get("email")   # per le app con utenti propri (InCampo, SkyTower)
            esito["proprietario"] = bool(dati.get("proprietario"))
            esito["diretto"] = dati["diretto"] if isinstance(dati.get("diretto"), bool) else None
    except urllib.error.HTTPError as errore:
        # 403: sessione valida ma app riservata a cui l’utente non ha accesso.
        # Rimandarlo al login non servirebbe: il login lo ha già fatto.
        esito["vietato"] = errore.code == 403
        if errore.code == 403:
            # motivo "cambia-password": la sessione c'è, ma la password è ancora quella provvisoria
            try:
                corpo = json.loads(errore.read().decode("utf-8") or "{}")
            except (ValueError, UnicodeDecodeError, OSError):
                corpo = {}
            esito["cambia_password"] = isinstance(corpo, dict) and corpo.get("motivo") == "cambia-password"
    except Exception:
        esito["reachable"] = False  # portale spento / irraggiungibile

    ttl = CACHE_TTL if esito["reachable"] else CACHE_TTL_IRRAGGIUNGIBILE
    if len(_cache) >= CACHE_MAX:
        # un client che manda cookie sempre diversi non deve far crescere la memoria per sempre
        for k in [k for k, (scad, _) in _cache.items() if scad <= now]:
            del _cache[k]
        if len(_cache) >= CACHE_MAX:
            _cache.clear()
    _cache[key] = (now + ttl, esito)
    return esito


def _token_suite():
    """Token di servizio della suite (shared/suite/suite_link.py), letto al momento: il file può nascere dopo."""
    cartella = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "suite")
    if cartella not in sys.path:
        sys.path.insert(0, cartella)
    import suite_link
    return suite_link.token()


def verifica_password(login, password, app_id, ip=None, timeout=4):
    """Chiede al portale se ``password`` è la password del portale di chi ha scritto ``login``.

    Serve ai programmi con un login proprio (SkyTower, InCampo anche per l'app del telefono,
    VFP Transfer): quando la loro password non coincide provano questa, così a ogni persona
    basta la password del portale. ``login`` è lo username del portale o la sua email
    (quella impostata dall'admin o username@SUITE_EMAIL_DOMINIO). ``ip`` è l'indirizzo della
    persona, visto dal programma: il portale ci conta i tentativi falliti e blocca come al
    suo login (15 errori per utente da quel PC, 50 per PC). Contratto: shared/suite/CONTRATTI.md.

    Non solleva mai. Ritorna un dict:
      ok=True  → username, nome, email, ruolo, admin (ruolo admin nel portale);
      ok=False → status (401 credenziali, 403 con ``motivo`` disattivato / cambia-password /
                 non-abilitato, 429 bloccato), ``errore`` da mostrare; reachable=False se il
                 portale non risponde o lo SSO è spento (COSEDIL_SSO=off): il programma resta
                 con la sua password e basta.
    """
    esito = {"ok": False, "reachable": True, "status": 0, "errore": "", "motivo": "",
             "username": None, "nome": None, "email": None, "ruolo": None, "admin": False, "proprietario": False}
    if not ENABLED:
        esito.update(reachable=False, errore="Verifica col portale spenta (COSEDIL_SSO=off)")
        return esito
    corpo = json.dumps({"login": login or "", "password": password or "", "app": app_id,
                        "ip": ip or ""}).encode("utf-8")
    try:
        req = urllib.request.Request(PORTAL + "/api/verifica-password", data=corpo, method="POST",
                                     headers={"Content-Type": "application/json", "Accept": "application/json",
                                              "X-Suite-Token": _token_suite()})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            dati = json.loads(resp.read().decode("utf-8") or "{}")
            esito["status"] = resp.status
    except urllib.error.HTTPError as errore:
        try:
            dati = json.loads(errore.read().decode("utf-8") or "{}")
        except (ValueError, UnicodeDecodeError, OSError):
            dati = {}
        esito.update(status=errore.code, errore=str(dati.get("error") or ""), motivo=str(dati.get("motivo") or ""))
        return esito
    except Exception:
        esito.update(reachable=False, errore="Portale non raggiungibile")
        return esito
    if not dati.get("ok") or not dati.get("username"):
        esito["errore"] = str(dati.get("error") or "Risposta del portale non valida")
        return esito
    esito.update(ok=True, username=str(dati["username"]).strip().lower(), nome=dati.get("nome"),
                 email=str(dati.get("email") or "").strip().lower() or None, ruolo=dati.get("ruolo"),
                 admin=bool(dati.get("admin")), proprietario=bool(dati.get("proprietario")))
    return esito


def profilo(login, app_id, timeout=4):
    """Profilo del portale di chi ha scritto ``login`` (username o email), per il programma ``app_id``.

    Contratto shared/suite/CONTRATTI.md § 12 (11/11/2026, "il profilo del portale vale in ogni
    programma"): i programmi con account propri (SkyTower, InCampo, VFP Transfer, Analista Dati) lo
    chiedono a ogni login o ingresso, anche quando la persona entra con la password del programma, e:
    rifiutano chi è ``disattivato`` o non ``abilitato``; danno e tolgono l'admin come ``admin`` (ruolo
    admin del portale, mai la regola IP); aggiornano nome ed email. Prima di dare o togliere l'admin
    dentro il programma guardano ``proprietario`` di chi agisce: solo il proprietario della suite lo fa.

    Non solleva mai. Ritorna un dict:
      ok=True, trovato=True  → username, nome, email, ruolo, admin, proprietario, disattivato,
                               mustChange, abilitato;
      ok=True, trovato=False → nessun utente del portale con quel login (o email di due utenti):
                               account solo del programma, si lascia com'è;
      ok=False → reachable=False se il portale non risponde o lo SSO è spento (il programma usa
                 l'account com'è e scrive una riga di log: scelta 3b), altrimenti status/errore.
    """
    esito = {"ok": False, "reachable": True, "status": 0, "errore": "", "trovato": False,
             "username": None, "nome": None, "email": None, "ruolo": None, "admin": False,
             "proprietario": False, "disattivato": False, "mustChange": False, "abilitato": False}
    if not ENABLED:
        esito.update(reachable=False, errore="Verifica col portale spenta (COSEDIL_SSO=off)")
        return esito
    corpo = json.dumps({"login": login or "", "app": app_id}).encode("utf-8")
    try:
        req = urllib.request.Request(PORTAL + "/api/suite/profilo", data=corpo, method="POST",
                                     headers={"Content-Type": "application/json", "Accept": "application/json",
                                              "X-Suite-Token": _token_suite()})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            dati = json.loads(resp.read().decode("utf-8") or "{}")
            esito["status"] = resp.status
    except urllib.error.HTTPError as errore:
        try:
            dati = json.loads(errore.read().decode("utf-8") or "{}")
        except (ValueError, UnicodeDecodeError, OSError):
            dati = {}
        esito.update(status=errore.code, errore=str(dati.get("error") or ""))
        return esito
    except Exception:
        esito.update(reachable=False, errore="Portale non raggiungibile")
        return esito
    if not dati.get("ok"):
        esito["errore"] = str(dati.get("error") or "Risposta del portale non valida")
        return esito
    esito["ok"] = True
    if not dati.get("trovato") or not dati.get("username"):
        return esito
    esito.update(trovato=True, username=str(dati["username"]).strip().lower(), nome=dati.get("nome"),
                 email=str(dati.get("email") or "").strip().lower() or None, ruolo=dati.get("ruolo"),
                 admin=bool(dati.get("admin")), proprietario=bool(dati.get("proprietario")),
                 disattivato=bool(dati.get("disattivato")), mustChange=bool(dati.get("mustChange")),
                 abilitato=bool(dati.get("abilitato")))
    return esito


def decidi(path, accept, cookie, app_id="", admin_only=False, admin_paths=(),
           chiuso_se_giu=True, solo_pagine=False, percorsi_liberi=(), metodo="GET"):
    """Il cuore del gate, senza framework: (esito, rifiuto).

    rifiuto è None se la richiesta passa, altrimenti (codice, is_doc, messaggio)
    oppure ("redirect", url). esito è il dict di verifica_sessione (None se la
    richiesta non è stata nemmeno guardata: asset, percorsi liberi).
    metodo: il metodo HTTP; la scorciatoia degli asset vale solo per GET e HEAD.
    """
    is_doc = "text/html" in (accept or "")
    # Fail-closed: passano solo gli asset statici (in GET/HEAD) e i percorsi liberi dichiarati dall'app;
    # tutto il resto (pagine, API con qualunque nome o maiuscole, download) richiede la sessione del portale.
    # solo_pagine: le API le protegge l'app da sola (es. JWT per l'app mobile, che il cookie del portale
    # non ce l'ha): il gate guarda solo le navigazioni HTML.
    # Un percorso libero è tale solo se scritto pulito: "/invito/../api/dati" comincia per "/invito/" ma non
    # è una pagina d'invito (normale è None per "#", ".." e simili).
    normale = _percorso_normale(path)
    if percorsi_liberi and normale is not None and path.startswith(tuple(percorsi_liberi)):
        return None, None
    if e_asset(path, metodo) and not is_doc:
        return None, None
    if solo_pagine and not is_doc:
        return None, None

    v = verifica_sessione(cookie, app_id)
    if v["ok"]:
        # Confronto sul percorso normalizzato (minuscolo, decodificato, senza barre doppie), come in
        # cosedil-sso.js: "/API/admin" o "/%61pi/admin" non devono scavalcare admin_paths su un router che
        # non distingue. Un percorso-trucco (None) vale come rotta admin: si rifiuta.
        prefissi_admin = tuple(str(p).lower() for p in (admin_paths or ()))
        rotta_admin = admin_only or (bool(prefissi_admin) and (normale is None or normale.startswith(prefissi_admin)))
        if rotta_admin and not v["admin"]:
            return v, (403, is_doc, MSG_NON_ADMIN)
        return v, None

    if v.get("cambia_password"):
        # La pagina va al portale, che apre da sé il cambio password; le chiamate ricevono il motivo.
        if is_doc:
            return v, ("redirect", PORTAL_PUBBLICO + "/")
        return v, (403, is_doc, MSG_CAMBIA_PASSWORD)

    if v.get("vietato"):
        return v, (403, is_doc, MSG_NON_ABILITATO)

    if not v["reachable"]:
        # Portale giù: col gate aperto l'app resta usabile da sola (PC
        # singolo), col gate chiuso (default) non entra nessuno.
        if not chiuso_se_giu:
            return v, None
        return v, (503, is_doc, MSG_PORTALE_GIU)

    # Portale raggiungibile e sessione assente/scaduta: al login.
    if is_doc:
        return v, ("redirect", PORTAL_PUBBLICO + "/")
    return v, (401, is_doc, MSG_NON_LOGGATO)


def _chiuso_se_giu(fail_open):
    return not (FAIL_OPEN if fail_open is None else fail_open)


def init(app, app_id="", admin_only=False, admin_paths=(), fail_open=None, percorsi_liberi=()):
    """Registra il gate sull'app Flask. No-op se COSEDIL_SSO=off.

    app_id: un id ("scadenzario") o un elenco di id (("magazzino", "ddt")): entra chi è
    abilitato ad almeno uno (verifica_sessione).
    percorsi_liberi: prefissi che il gate non guarda (es. "/api/suite/", le rotte
    fra app della suite protette dal token di servizio di shared/suite)."""
    if not ENABLED:
        return
    # Import qui e non in cima: le app ASGI (FastAPI) usano il modulo senza Flask.
    from flask import g, jsonify, redirect, request

    chiuso_se_giu = _chiuso_se_giu(fail_open)

    @app.before_request
    def _cosedil_gate():
        v, rifiuto = decidi(request.path, request.headers.get("Accept", ""),
                            request.headers.get("Cookie", ""), app_id, admin_only,
                            admin_paths, chiuso_se_giu, percorsi_liberi=percorsi_liberi,
                            metodo=request.method)
        if v and v["ok"]:
            g.cosedil = v
        if rifiuto is None:
            return None
        if rifiuto[0] == "redirect":
            return redirect(rifiuto[1], code=302)
        codice, is_doc, messaggio = rifiuto
        if is_doc:
            return messaggio, codice, {"Content-Type": "text/plain; charset=utf-8"}
        return jsonify(ok=False, error=messaggio), codice


def asgi(app, app_id="", admin_only=False, admin_paths=(), fail_open=None,
         solo_pagine=False, percorsi_liberi=()):
    """Avvolge un'app ASGI (FastAPI, Starlette) col gate. Ritorna l'app da servire.

    Nessuna dipendenza oltre la libreria standard. L'esito della verifica finisce
    in scope["state"]["cosedil"] (request.state.cosedil in FastAPI).
    No-op se COSEDIL_SSO=off: ritorna l'app così com'è.
    """
    if not ENABLED:
        return app
    import asyncio

    chiuso_se_giu = _chiuso_se_giu(fail_open)

    async def gate(scope, receive, send):
        if scope["type"] == "websocket":
            # I websocket non passano dal ramo HTTP: senza questo controllo chi apriva un socket parlava con
            # l'app senza aver fatto login (30/12/2026). Con solo_pagine l'app protegge da sé anche i socket
            # (JWT), come fa per le API. Il metodo "WEBSOCKET" tiene fuori la scorciatoia dei file statici.
            if solo_pagine:
                return await app(scope, receive, send)
            headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
            v, rifiuto = await asyncio.to_thread(
                decidi, scope.get("path", ""), "", headers.get("cookie", ""),
                app_id, admin_only, admin_paths, chiuso_se_giu, False, percorsi_liberi, "WEBSOCKET")
            if v and v["ok"]:
                scope.setdefault("state", {})["cosedil"] = v
            if rifiuto is None:
                return await app(scope, receive, send)
            await receive()                                             # "websocket.connect"
            return await send({"type": "websocket.close", "code": 1008})   # 1008 = violazione di policy
        if scope["type"] != "http":
            return await app(scope, receive, send)                      # lifespan e simili
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        # verifica_sessione è sincrona (urllib, timeout 2s): fuori dal loop.
        v, rifiuto = await asyncio.to_thread(
            decidi, scope.get("path", ""), headers.get("accept", ""), headers.get("cookie", ""),
            app_id, admin_only, admin_paths, chiuso_se_giu, solo_pagine, percorsi_liberi,
            scope.get("method", "GET"))
        if v and v["ok"]:
            scope.setdefault("state", {})["cosedil"] = v
        if rifiuto is None:
            return await app(scope, receive, send)
        if rifiuto[0] == "redirect":
            codice, tipo, corpo, extra = 302, "text/plain; charset=utf-8", b"", [(b"location", rifiuto[1].encode())]
        else:
            codice, is_doc, messaggio = rifiuto
            extra = []
            if is_doc:
                tipo, corpo = "text/plain; charset=utf-8", messaggio.encode("utf-8")
            else:
                tipo = "application/json"
                corpo = json.dumps({"ok": False, "error": messaggio}, ensure_ascii=False).encode("utf-8")
        await send({"type": "http.response.start", "status": codice,
                    "headers": [(b"content-type", tipo.encode()),
                                (b"content-length", str(len(corpo)).encode())] + extra})
        await send({"type": "http.response.body", "body": corpo})

    return gate
