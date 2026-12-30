# "><(((º> sabusabu <º)))><"
"""Dialogo fra le app della suite Cosedil: InCampo, SkyTower, Magazzino Operativo.

Ogni app espone rotte ``/api/suite/...`` (o ``/suite/...`` su SkyTower) riservate
alle altre app della suite e chiama le altre con ``chiama()``. La chiave comune
è il **codice commessa aziendale** (es. ``101-003``): InCampo lo ha in
``Commessa.code``, SkyTower nelle impostazioni del progetto (``settings.commessa``),
il Magazzino sull'ubicazione (``ubicazioni.commessa``).

Autenticazione server-to-server: un token di servizio condiviso.
  * ``SUITE_TOKEN`` nell'ambiente, oppure
  * il file indicato da ``SUITE_TOKEN_FILE`` (un file di questo PC fuori dalla cartella sincronizzata), oppure
  * il file ``shared/suite/.token`` (creato alla prima richiesta da chi lo legge:
    tutte le app girano sullo stesso server e sulla stessa cartella, quindi lo
    condividono senza configurare nulla; è escluso da git).
Chi chiama manda anche chi è l'utente del portale (``X-Suite-Utente`` /
``X-Suite-Nome``): l'app chiamata lo usa per attribuire l'azione e, dove ha i
suoi utenti (InCampo, SkyTower), per cercare l'utente corrispondente.

Indirizzi: stesso server, porte del registro del portale. Si cambiano con
``SUITE_URL_INCAMPO``, ``SUITE_URL_SKYTOWER`` (API, non la pagina web) e
``SUITE_URL_MAGAZZINO``. I link che si mostrano all'utente usano l'indirizzo
pubblico (sottodomini di ``SUITE_DOMINIO`` dietro Caddy, altrimenti localhost).

Nessuna dipendenza oltre la libreria standard, come cosedil_sso.
"""
import hmac
import json
import os
import re
import secrets
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

NOMI = {
    "incampo": "InCampo", "skytower": "SkyTower", "magazzino": "Magazzino Operativo",
    "portale": "Portale", "ddt": "Lettore DDT", "scadenzario": "Scadenzario",
    "confronto": "Confronto Documenti", "verifica": "Verifica Requisiti",
    "analista": "Analista Dati", "trimble": "Ponte Trimble", "vfp": "VFP Transfer",
    "ocr": "OCR Documenti",
}

# (sottodominio dietro Caddy, porta pubblica, API interna di default)
# SkyTower: l'API FastAPI sta sulla 8100, la 5195 è il frontend che le inoltra sotto /api.
_APP = {
    "incampo": ("incampo", 5190, "http://127.0.0.1:5190/api"),
    "skytower": ("skytower", 5195, "http://127.0.0.1:8100"),
    "magazzino": ("magazzino-operativo", 5200, "http://127.0.0.1:5200/api"),
    "portale": ("portale", 8080, "http://127.0.0.1:8080/api"),
    "ddt": ("lettore-ddt", 5050, "http://127.0.0.1:5050/api"),
    "scadenzario": ("scadenzario", 5180, "http://127.0.0.1:5180/api"),
    "confronto": ("confronto-documenti", 5001, "http://127.0.0.1:5001"),
    "verifica": ("verifica-requisiti", 5185, "http://127.0.0.1:5185/api"),
    # 5170 dal 10/12/2026 (prima 5173, porta predefinita di Vite: collideva con i dev server sullo stesso PC)
    "analista": ("analista-dati", 5170, "http://127.0.0.1:5170/api"),
    "trimble": ("ponte-trimble", 3011, "http://127.0.0.1:3011/api"),
    "vfp": ("vfp-transfer", 8770, "http://127.0.0.1:8770/api"),
    # OCR per le altre app: POST /api/suite/ocr (CONTRATTI §13); in sviluppo SUITE_URL_OCR=http://127.0.0.1:3007
    "ocr": ("ocr-documenti", 5179, "http://127.0.0.1:5179"),
}

# API interne (dove si fanno le chiamate): SUITE_URL_<APP> le cambia.
URL_API = {app: os.environ.get(f"SUITE_URL_{app.upper()}", v[2]).rstrip("/") for app, v in _APP.items()}

HEADER_TOKEN = "X-Suite-Token"
HEADER_UTENTE = "X-Suite-Utente"
HEADER_NOME = "X-Suite-Nome"
HEADER_EMAIL = "X-Suite-Email"
FILE_TOKEN = Path(__file__).resolve().parent / ".token"
FILE_COMMESSE = Path(__file__).resolve().parent / "commesse.json"


def _magazzino_dentro_ddt():
    """True se il Magazzino si apre dentro il Lettore DDT (programma unico "DDT e Magazzino", 09/11/2026).
    MAGAZZINO_PROGRAMMA_UNICO=0 torna al Magazzino da solo, come in magazzino-operativo/config.py."""
    v = (os.environ.get("MAGAZZINO_PROGRAMMA_UNICO") or "1").strip().lower()
    return v not in ("0", "off", "no", "false")


def url_pubblico(app, magazzino_dentro_ddt=None, host=None):
    """Indirizzo che si può mostrare all'utente (link "Apri in InCampo").

    Il Magazzino sta dentro il Lettore DDT a <ddt>/magazzino: la sua porta 5200 ascolta solo sulla
    macchina (CONTRATTI § 11, C1-C2), quindi i link "Apri nel Magazzino" di InCampo, Analista ecc. vanno lì.
    ``magazzino_dentro_ddt`` lo decide chi chiama (il Magazzino passa la sua config); None = variabile
    MAGAZZINO_PROGRAMMA_UNICO. ``host`` = l'host con cui il browser sta usando la suite (header Host della
    richiesta): se c'è prende il posto di "localhost" (vedi con_host_richiesta); senza, resta localhost."""
    forzato = os.environ.get(f"SUITE_URL_PUBBLICO_{app.upper()}")
    if forzato:
        return con_host_richiesta(forzato.rstrip("/"), host)
    if magazzino_dentro_ddt is None:
        magazzino_dentro_ddt = _magazzino_dentro_ddt()
    if app == "magazzino" and magazzino_dentro_ddt:
        return url_pubblico("ddt", host=host) + "/magazzino"
    dominio = (os.environ.get("SUITE_DOMINIO") or "").strip()
    sotto, porta, _ = _APP[app]
    if dominio:
        return f"https://{sotto}.{dominio}"
    return con_host_richiesta(f"http://localhost:{porta}", host)


_HOST_LOOPBACK = re.compile(r"^(localhost|127\.0\.0\.1|\[::1\])$", re.IGNORECASE)
_HOST_VALIDO = re.compile(r"^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]{0,252}[a-z0-9])?)$", re.IGNORECASE)


def host_da_richiesta(host_header):
    """Hostname pulito da un header Host ("127.0.0.1:8080" → "127.0.0.1", "[::1]:8080" → "[::1]"); "" se non
    è un nome/IP valido, così un header strano non finisce mai dentro un link."""
    h = str(host_header or "").strip().split(",")[0].strip()
    if not h:
        return ""
    h = h[: h.index("]") + 1] if h.startswith("[") and "]" in h else h.split(":")[0]
    return h.lower() if _HOST_VALIDO.match(h) else ""


def con_host_richiesta(url, host):
    """Un link verso un'app della suite costruito con un host di loopback (localhost, 127.0.0.1, [::1]) prende
    l'host con cui il browser sta usando la suite. Il cookie del portale (sid) vale per l'host, non per la
    porta: aperto il portale come http://127.0.0.1:8080, un link http://localhost:5190 non lo porta con sé e il
    programma rimanda al login del portale; da un altro PC "localhost" è addirittura il PC di chi clicca.
    Si tocca solo un host di loopback: indirizzi forzati o con SUITE_DOMINIO restano come sono."""
    h = host_da_richiesta(host)
    if not h or not url:
        return url
    try:
        p = urllib.parse.urlsplit(url)
        vecchio = p.hostname or ""
        porta = p.port
    except ValueError:
        return url
    vecchio = f"[{vecchio}]" if ":" in vecchio else vecchio
    if not _HOST_LOOPBACK.match(vecchio) or vecchio.lower() == h:
        return url
    netloc = h + (f":{porta}" if porta else "")
    if "@" in p.netloc:                               # credenziali nel link: non si toccano, si lascia com'è
        return url
    return urllib.parse.urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment))


# ----------------------------------------------------------------------------- registro commesse
# Un'anagrafica sola per tutta la suite: ``shared/suite/commesse.json`` (fuori da git).
# La cura il portale (pagina Commesse degli admin, importazione dalle app o da
# CPM/Alyante via VFP Transfer); le app la leggono per offrire un menu a tendina
# invece del testo libero, così il codice combacia davvero fra InCampo, SkyTower,
# Magazzino, DDT e Scadenzario.
STATI_COMMESSA = ("attiva", "sospesa", "chiusa")


def _pulisci_commessa(c):
    # max 40 caratteri: il registro lo leggono tutte le app a ogni tendina, un codice da megabyte le fermerebbe
    code = re.sub(r"\s+", " ", str(c.get("code") or c.get("codice") or "")).strip()[:40]
    if not code:
        return None
    stato = str(c.get("stato") or "attiva").strip().lower()
    return {
        "code": code,
        "nome": str(c.get("nome") or c.get("name") or "").strip()[:200],
        "stato": stato if stato in STATI_COMMESSA else "attiva",
        "cliente": str(c.get("cliente") or "").strip()[:200],
        "indirizzo": str(c.get("indirizzo") or c.get("address") or "").strip()[:300],
        "note": str(c.get("note") or "").strip()[:500],
        # documenti della commessa (CONTRATTI §14): indirizzo email che li riceve e cartella dove finiscono.
        # Qui solo ripuliti, mai rifiutati (leggere il registro non deve fallire): li valida il portale al salvataggio.
        "email": str(c.get("email") or "").strip().lower()[:254],
        "cartella": str(c.get("cartella") or "").strip()[:400],
    }


def commesse(solo_attive=False):
    """Registro delle commesse (lista di dict code/nome/stato/cliente/indirizzo/note), ordinato per codice."""
    try:
        dati = json.loads(FILE_COMMESSE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    lista = dati.get("commesse", dati) if isinstance(dati, dict) else dati
    out = []
    for c in lista or []:
        if isinstance(c, dict):
            p = _pulisci_commessa(c)
            if p and (not solo_attive or p["stato"] == "attiva"):
                out.append(p)
    out.sort(key=lambda c: c["code"])
    return out


def salva_commesse(lista, fonte="manuale"):
    """Riscrive il registro (doppioni per codice normalizzato: vince l'ultimo). Ritorna la lista salvata."""
    per_codice = {}
    for c in lista or []:
        p = _pulisci_commessa(c) if isinstance(c, dict) else None
        if p:
            k = normalizza_commessa(p["code"])
            if k in per_codice:   # unisce: i campi vuoti del nuovo non cancellano i vecchi
                vecchio = per_codice[k]
                for campo, v in p.items():
                    if v or campo == "stato":
                        vecchio[campo] = v
            else:
                per_codice[k] = p
    out = sorted(per_codice.values(), key=lambda c: c["code"])
    from datetime import datetime
    dati = {"aggiornato": datetime.now().isoformat(timespec="seconds"), "fonte": fonte, "commesse": out}
    tmp = FILE_COMMESSE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(dati, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, FILE_COMMESSE)
    return out


def trova_commessa(codice):
    """La commessa del registro con quel codice (confronto normalizzato), o None."""
    k = normalizza_commessa(codice)
    if not k:
        return None
    for c in commesse():
        if normalizza_commessa(c["code"]) == k:
            return c
    return None


# ----------------------------------------------------------------------------- documenti delle commesse
# CONTRATTI §14 (07/12/2026). Ogni commessa ha una cartella dei documenti sul server della suite (condivisa in rete
# dall'installatore, per lo scambio interno) e un indirizzo email che la alimenta: chi scrive a
# 101-003@documenti.cosedilspa.com, dall'esterno o dall'azienda, fa finire gli allegati nella cartella della 101-003.
# La posta la riceve il ricevitore di VFP Transfer (ricevitore_posta.py) sul sottodominio dell'azienda: nessuna
# casella presso un fornitore. Le stesse regole sono in suite_link.js: tenerle uguali.
RADICE_SUITE = Path(__file__).resolve().parent.parent.parent   # shared/suite -> shared -> radice (portale/, shared/...)
DOMINIO_DOCUMENTI_PREDEFINITO = "documenti.cosedilspa.com"
_LOCALE_EMAIL = re.compile(r"[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?")
_VIETATI_WINDOWS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RISERVATI_WINDOWS = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(10)), *(f"lpt{i}" for i in range(10))}


def cartella_documenti():
    """Cartella base dei documenti delle commesse: SUITE_DOCUMENTI_DIR, altrimenti «Documenti commesse» nella radice
    della suite (accanto a portale/ e shared/; sul server la crea e la condivide l'installatore)."""
    v = (os.environ.get("SUITE_DOCUMENTI_DIR") or "").strip()
    return Path(v) if v else RADICE_SUITE / "Documenti commesse"


def dominio_documenti():
    """Dominio degli indirizzi delle commesse: SUITE_DOMINIO_DOCUMENTI, altrimenti documenti.cosedilspa.com
    (sottodominio con il record MX verso il server della suite, impostato dall'IT)."""
    return (os.environ.get("SUITE_DOMINIO_DOCUMENTI") or DOMINIO_DOCUMENTI_PREDEFINITO).strip().strip(".").lower()


def nome_cartella_commessa(codice):
    """Nome di cartella valido su Windows ricavato dal codice commessa ("101/003" -> "101-003")."""
    nome = _VIETATI_WINDOWS.sub("-", str(codice or "")).strip(" .")[:80] or "commessa"
    return "_" + nome if nome.split(".")[0].lower() in _RISERVATI_WINDOWS else nome


def email_proposta(codice):
    """Indirizzo proposto alla creazione della commessa: codice in minuscolo, altri caratteri -> '-'."""
    locale = re.sub(r"[^a-z0-9]+", "-", str(codice or "").lower()).strip("-")[:64].strip("-") or "commessa"
    return f"{locale}@{dominio_documenti()}"


def normalizza_email_documenti(valore):
    """Indirizzo dei documenti scritto dall'admin: '' se vuoto, minuscolo e completo se valido (basta anche la parte
    prima della @), ValueError con il motivo altrimenti. Solo il dominio dei documenti: altri indirizzi non
    arriverebbero mai al ricevitore della suite."""
    v = str(valore or "").strip().lower()
    if not v:
        return ""
    if "@" not in v:
        v = f"{v}@{dominio_documenti()}"
    locale, _, dominio = v.rpartition("@")
    if dominio != dominio_documenti():
        raise ValueError(f"l'indirizzo deve finire con @{dominio_documenti()}")
    if not _LOCALE_EMAIL.fullmatch(locale) or ".." in locale:
        raise ValueError(f"indirizzo non valido: {v} (lettere minuscole, cifre, punto, trattino e _)")
    return v


def email_commessa(c):
    """Indirizzo effettivo di una commessa del registro: quello scelto, altrimenti quello proposto."""
    return (c.get("email") or "").strip().lower() or email_proposta(c.get("code"))


def cartella_commessa(c):
    """Cartella effettiva dei documenti di una commessa del registro: quella scelta dall'admin del portale, altrimenti
    <cartella_documenti()>/<codice>."""
    scelta = str(c.get("cartella") or "").strip()
    return Path(scelta) if scelta else cartella_documenti() / nome_cartella_commessa(c.get("code"))


def commessa_per_email(indirizzo, lista=None):
    """La commessa non chiusa che riceve a quell'indirizzo (confronto senza maiuscole), o None."""
    a = str(indirizzo or "").strip().lower()
    if not a:
        return None
    for c in commesse() if lista is None else lista:
        if c.get("stato") != "chiusa" and email_commessa(c) == a:
            return c
    return None


def file_token():
    """Il file del token: quello indicato da SUITE_TOKEN_FILE, altrimenti shared/suite/.token.

    shared/suite sta nella cartella del repo, sincronizzata con OneDrive: chi legge la libreria (un altro PC, un
    backup, l'account compromesso) legge anche il token e può presentarsi alle app come qualunque utente
    (revisione di sicurezza del 30/12/2026). Con SUITE_TOKEN_FILE il token sta in un file di QUESTO PC fuori
    dalla sincronizzazione (es. %LOCALAPPDATA%\\CosedilSuite\\suite.token). Va impostata come variabile
    d'ambiente dell'utente o di sistema, così la vedono tutti i programmi. Stessa regola in suite_link.js."""
    scelto = (os.environ.get("SUITE_TOKEN_FILE") or "").strip()
    return Path(scelto).resolve() if scelto else FILE_TOKEN


def token():
    """Token di servizio: ambiente (SUITE_TOKEN), altrimenti il file di file_token() (creato se manca)."""
    t = (os.environ.get("SUITE_TOKEN") or "").strip()
    if t:
        return t
    file = file_token()
    try:
        t = file.read_text(encoding="utf-8").strip()
        if t:
            return t
    except OSError:
        pass
    # File nuovo in una posizione scelta con SUITE_TOKEN_FILE: se c'è ancora il vecchio shared/suite/.token si
    # parte dal suo valore, così lo spostamento non cambia il token ai programmi già accesi. Il file vecchio lo
    # cancella poi a mano chi amministra, a suite riavviata.
    t = ""
    if file != FILE_TOKEN:
        try:
            t = FILE_TOKEN.read_text(encoding="utf-8").strip()
        except OSError:
            t = ""
    t = t or secrets.token_urlsafe(32)
    try:
        if file != FILE_TOKEN:                      # la cartella si crea solo per il file scelto: shared/suite c'è già
            file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(t + "\n", encoding="utf-8")
        try:
            os.chmod(file, 0o600)
        except OSError:
            pass
    except OSError:
        # cartella non scrivibile: il token vale per questo processo e basta
        os.environ["SUITE_TOKEN"] = t
    return t


def verifica(valore):
    """True se ``valore`` (header X-Suite-Token) è il token di servizio."""
    # confronto in byte: con str, un header con caratteri non ASCII fa sollevare TypeError (500 invece di 401)
    return bool(valore) and hmac.compare_digest(str(valore).strip().encode("utf-8", "replace"),
                                                token().encode("utf-8"))


def normalizza_commessa(codice):
    """Confronto robusto del codice commessa: senza spazi, maiuscolo."""
    return re.sub(r"\s+", "", str(codice or "")).upper()


class SuiteError(Exception):
    """Errore di una chiamata a un'altra app: stato HTTP (503 = app non raggiungibile) e messaggio in italiano."""

    def __init__(self, app, stato, messaggio):
        super().__init__(messaggio)
        self.app = app
        self.stato = stato
        self.messaggio = messaggio


def intestazioni(utente=None, nome=None, email=None):
    h = {HEADER_TOKEN: token()}
    if utente:
        h[HEADER_UTENTE] = str(utente)[:120]
    if nome:
        h[HEADER_NOME] = str(nome)[:120].encode("latin-1", "replace").decode("latin-1")
    if email:
        h[HEADER_EMAIL] = str(email)[:160]
    return h


def _multipart(campi, file):
    """Corpo multipart/form-data: campi testo + un file (nome_campo, nome_file, byte, content_type)."""
    confine = "----suite" + uuid.uuid4().hex
    corpo = bytearray()
    for k, v in (campi or {}).items():
        if v is None:
            continue
        corpo += (f"--{confine}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n").encode("utf-8")
        corpo += (v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)).encode("utf-8") + b"\r\n"
    if file:
        campo, nome_file, dati, ctype = file
        nome_file = nome_file.replace('"', "'")
        corpo += (f"--{confine}\r\nContent-Disposition: form-data; name=\"{campo}\"; filename=\"{nome_file}\"\r\n"
                  f"Content-Type: {ctype or 'application/octet-stream'}\r\n\r\n").encode("utf-8")
        corpo += dati + b"\r\n"
    corpo += f"--{confine}--\r\n".encode("utf-8")
    return bytes(corpo), f"multipart/form-data; boundary={confine}"


def _messaggio_errore(app, codice, corpo):
    try:
        dati = json.loads(corpo.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        dati = None
    if isinstance(dati, dict):
        for chiave in ("errore", "detail", "message", "error"):
            v = dati.get(chiave)
            if isinstance(v, str) and v.strip():
                return v
            if isinstance(v, dict) and isinstance(v.get("message"), str):
                return v["message"]
            if isinstance(v, list) and v:
                return "; ".join(str(x.get("msg", x) if isinstance(x, dict) else x) for x in v)
    testo = corpo[:200].decode("utf-8", "replace").strip()
    return f"{NOMI[app]}: errore {codice}" + (f" ({testo})" if testo and len(testo) < 120 else "")


HEADER_NOME_FILE = "X-Suite-Nome-File"


def chiama(app, metodo, percorso, dati=None, parametri=None, utente=None, nome=None, timeout=10,
           file=None, corpo_file=None, grezzo=False, email=None):
    """Chiama un'altra app della suite.

    ``dati``: dict → JSON (o campi del multipart se c'è ``file``).
    ``file``: (nome_campo, nome_file, byte, content_type) → multipart/form-data.
    ``corpo_file``: (byte, content_type, nome_file) → il file è il corpo della richiesta
    (niente multipart: chi riceve non ha bisogno di python-multipart); il nome viaggia
    nell'header X-Suite-Nome-File, i metadati vanno in ``parametri``.
    ``grezzo``: ritorna (byte, content_type) invece del JSON decodificato.
    ``email``: email dell'utente del portale (X-Suite-Email), per le app con utenti propri.
    Solleva SuiteError con lo stato HTTP; 503 se l'app non risponde.
    """
    if app not in URL_API:
        raise SuiteError(app, 500, f"App sconosciuta: {app}")
    url = URL_API[app] + percorso
    if parametri:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode({k: v for k, v in parametri.items() if v not in (None, "")})
    testata = intestazioni(utente, nome, email)
    corpo = None
    if corpo_file is not None:
        corpo, ctype, nome_file = corpo_file
        testata["Content-Type"] = ctype or "application/octet-stream"
        testata[HEADER_NOME_FILE] = urllib.parse.quote(nome_file or "file")
    elif file is not None:
        corpo, ctype = _multipart(dati, file)
        testata["Content-Type"] = ctype
    elif dati is not None:
        corpo = json.dumps(dati, ensure_ascii=False).encode("utf-8")
        testata["Content-Type"] = "application/json"
    testata["Accept"] = "application/json, */*"
    req = urllib.request.Request(url, data=corpo, method=metodo.upper(), headers=testata)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            contenuto = resp.read()
            tipo = resp.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        raise SuiteError(app, e.code, _messaggio_errore(app, e.code, e.read() or b"")) from None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise SuiteError(app, 503, f"{NOMI[app]} non raggiungibile ({getattr(e, 'reason', e)}): è spenta? Aprila dal portale.") from None
    if grezzo:
        return contenuto, tipo
    if not contenuto:
        return None
    try:
        return json.loads(contenuto.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise SuiteError(app, 502, f"{NOMI[app]}: risposta non in JSON") from None


# Percorso di salute di ogni app (senza token né sessione). Basta che risponda:
# anche un 401 dice che l'app è accesa.
SALUTE = {
    "incampo": "/healthz", "skytower": "/health", "magazzino": "/api/health", "portale": "/api/verify",
    "ddt": "/status", "scadenzario": "/api/health", "confronto": "/healthz", "verifica": "/status",
    "analista": "/api/health", "trimble": "/api/salute", "vfp": "/api/info",
    # /api/ping: /api/health dà 503 senza worker e accendi() rilancerebbe un OCR Documenti già acceso
    "ocr": "/api/ping",
}


def raggiungibile(app, timeout=2):
    """True se l'app risponde (qualunque stato HTTP < 500: anche 401/403 vuol dire accesa)."""
    base = URL_API[app]
    if base.endswith("/api"):
        base = base[:-4]
    try:
        with urllib.request.urlopen(base + SALUTE[app], timeout=timeout) as r:
            return r.status < 500
    except urllib.error.HTTPError as e:
        return e.code < 500
    except Exception:
        return False


# ----------------------------------------------------------------------------- accensione su richiesta
# Gemella di accendi() in suite_link.js: le app di questo elenco un'altra app le accende da sola quando le servono
# (stesso PC/server della suite), lanciando il loro avvia.vbs come il portale, senza aprire il browser.
# dal 23/12/2026 anche il Ponte Trimble, che legge i gestionali (DMS, Alyante) per le altre app
AVVIABILI = {"ocr": "ocr-documenti", "trimble": "ponte-trimble"}
_RADICE_SUITE = Path(__file__).resolve().parent.parent.parent
# variabili passate al processo acceso: quelle di sistema e il token, NON quelle dell'app che chiama
_ENV_DI_SISTEMA = ("SystemRoot", "windir", "PATHEXT", "TEMP", "TMP",
                   "USERPROFILE", "USERNAME", "USERDOMAIN", "HOMEDRIVE", "HOMEPATH", "LOCALAPPDATA", "APPDATA",
                   "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "CommonProgramFiles",
                   "COMPUTERNAME", "ComSpec", "SystemDrive", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS",
                   "SUITE_TOKEN")


def _env_pulito():
    """Variabili per l'app accesa: quelle di sistema, il token, niente browser; un solo Path con System32 davanti
    (da Git Bash /usr/bin veniva prima e avvia.bat prendeva il `timeout` di Git, 07/12/2026)."""
    env = {k: os.environ[k] for k in _ENV_DI_SISTEMA if k in os.environ}
    sistema = os.environ.get("SystemRoot", r"C:\Windows")
    env["Path"] = ";".join(x for x in (sistema + r"\System32", sistema, os.environ.get("PATH", "")) if x)
    env["PORTALE_APRE_BROWSER"] = "1"
    return env


def accendi(app, attesa=120, ogni=2, lancia=None):
    """Accende l'app se è spenta e aspetta che risponda: True accesa (o già accesa), False se non si può da qui
    (app fuori elenco, non Windows, avvia.vbs assente) o se non risponde entro `attesa` secondi."""
    import time
    if raggiungibile(app):
        return True
    cartella = AVVIABILI.get(app)
    if not cartella or (os.name != "nt" and lancia is None):
        return False
    vbs = _RADICE_SUITE / cartella / "avvia.vbs"
    if lancia is None:
        if not vbs.is_file():
            return False
        import subprocess
        subprocess.Popen(["wscript.exe", str(vbs)], cwd=str(vbs.parent), env=_env_pulito(), stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         creationflags=0x00000008 | 0x08000000)          # DETACHED_PROCESS | CREATE_NO_WINDOW
    else:
        lancia(vbs)
    fine = time.monotonic() + attesa
    while time.monotonic() < fine:
        time.sleep(ogni)
        if raggiungibile(app):
            return True
    return False


# ----------------------------------------------------------------------------- dati dei gestionali
def gestionali(percorso, parametri=None, utente=None, nome=None, email=None, timeout=30, accendi_se_spento=True):
    """Dati del DMS e di Alyante letti dal Ponte Trimble (23/12/2026, CONTRATTI § 16), gemella di gestionali() in
    suite_link.js: il Ponte è l'unica app che si collega a SQL Server, le altre chiedono qui.

    ``percorso``: un dato del catalogo, es. "commesse", "commesse/195-137/documenti", "anagrafiche" (i pezzi
    variabili passati con urllib.parse.quote). ``parametri``: filtri (cerca, piva, max...). Accende il Ponte se è
    spento. Solleva SuiteError: 401 token, 400 richiesta sbagliata, 404 commessa sconosciuta, 502 database che non
    risponde, 503 Ponte o gestionale assente."""
    if accendi_se_spento:
        accendi("trimble")
    return chiama("trimble", "GET", "/suite/gestionali/" + str(percorso or "").lstrip("/"),
                  parametri=parametri, utente=utente, nome=nome, email=email, timeout=timeout)
