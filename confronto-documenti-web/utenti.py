# "><(((º> sabusabu <º)))><"
"""Utenti in più di Confronto Documenti ONLINE, oltre a quello principale delle variabili del progetto.

L'utente principale (CONFRONTO_UTENTE, con la password del Portale o CONFRONTO_PASSWORD: vedi server.py) è
l'amministratore e non sta qui. Qui stanno le persone a cui si dà accesso solo a questo programma, senza un account
nel Portale (dal 14/12/2026, la prima è Antonino Vecchio). Le crea e le gestisce chi amministra, dal PC, con
strumenti/utenti_online.py; il server le legge per l'accesso e le riscrive solo quando un utente cambia la password.

Dove stanno: un file JSON nello store Vercel Blob privato (PERCORSO_BLOB), lo stesso dello storico, perché le
variabili del progetto il programma non le può scrivere e il cambio password al primo accesso deve restare. Senza
store (prove in locale, tests/) il file sta in <DATI>/utenti.json.

Formato: {"utenti": [ {utente}, ... ]}, ogni utente:
  username       minuscolo, [a-z0-9._-], come nel Portale (USERNAME_RE)
  nome, email    per la barra in alto; si entra con lo username o con l'email
  impronta       "<salt>:<hash>" scrypt come portale/server.js hashPw (N=16384 r=8 p=1, 64 byte, salt usato come
                 stringa): la password in chiaro non si salva da nessuna parte
  mustChange     true finché non sceglie una password sua (pagina /accesso/password)
  sv             versione della sessione: sale a ogni cambio password, e i cookie con la versione vecchia
                 smettono di valere (come "sv" del Portale)
  senza_storico  true: i suoi confronti si cancellano alla fine della sessione (server.py, "effimeri")
  creato         data ISO di creazione
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import threading
import time
from datetime import datetime, timezone

import blob_store
from confronta_pdf import DATA_DIR

PERCORSO_BLOB = "utenti/utenti.json"
FILE_LOCALE = DATA_DIR / "utenti.json"
USERNAME_RE = re.compile(r"^[a-z0-9._-]{1,40}$")      # come portale/server.js USERNAME_RE
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
MIN_PW_LEN = 8                                        # come portale/server.js MIN_PW_LEN
# Quanto un'istanza riusa l'elenco già letto prima di rileggerlo dallo store: l'elenco serve a ogni richiesta (il
# cookie si controlla contro la versione "sv" dell'utente), leggerlo ogni volta rallenterebbe tutto.
CACHE_S = 30
# Durata in cache del blob nella rete di Vercel (minimo consentito 60 s): dopo un cambio password le altre istanze
# vedono il file nuovo entro un minuto. Nel frattempo vale la regola di server._utente_della_sessione sull'sv.
CACHE_BLOB_S = 60

_LOCK = threading.Lock()
_cache: dict = {"quando": 0.0, "utenti": None}
# Salt fisso per lo scrypt "a vuoto" quando l'utente non esiste: stessa durata di una password sbagliata, così dal
# cronometro non si capisce quali utenti esistono (come SALT_FINTO del Portale).
_SALT_FINTO = "0" * 32


def _leggi_grezzo() -> list[dict]:
    if blob_store.attivo():
        dati = blob_store.leggi(PERCORSO_BLOB)
    else:
        dati = FILE_LOCALE.read_bytes() if FILE_LOCALE.is_file() else None
    if not dati:
        return []
    try:
        contenuto = json.loads(dati)
    except ValueError:
        return []
    lista = contenuto.get("utenti") if isinstance(contenuto, dict) else None
    return [u for u in (lista or []) if isinstance(u, dict) and USERNAME_RE.match(str(u.get("username", "")))]


def elenco(fresco: bool = False) -> list[dict]:
    """Gli utenti in più (copie: modificarle non cambia niente finché non si chiama salva). fresco=True rilegge
    dallo store anche se la copia in memoria è recente (prima di una scrittura)."""
    with _LOCK:
        if fresco or _cache["utenti"] is None or time.time() - _cache["quando"] > CACHE_S:
            _cache["utenti"] = _leggi_grezzo()
            _cache["quando"] = time.time()
        return [dict(u) for u in _cache["utenti"]]


def salva(lista: list[dict]) -> None:
    """Riscrive l'elenco (store o disco) e aggiorna subito la copia di questa istanza."""
    dati = json.dumps({"utenti": lista}, ensure_ascii=False, indent=1).encode("utf-8")
    if blob_store.attivo():
        blob_store.metti(PERCORSO_BLOB, dati, "application/json", cache_secondi=CACHE_BLOB_S)
    else:
        FILE_LOCALE.parent.mkdir(parents=True, exist_ok=True)
        FILE_LOCALE.write_bytes(dati)
    with _LOCK:
        _cache["utenti"] = [dict(u) for u in lista]
        _cache["quando"] = time.time()


def svuota_cache() -> None:
    """Per i test e per strumenti/utenti_online.py: la prossima lettura va allo store."""
    with _LOCK:
        _cache["utenti"] = None


def trova(accesso: str, lista: list[dict] | None = None) -> dict | None:
    """L'utente con quello username o quella email (senza maiuscole e spazi ai lati), None se non c'è."""
    chiave = str(accesso or "").strip().casefold()
    if not chiave:
        return None
    for u in (lista if lista is not None else elenco()):
        if chiave == str(u.get("username", "")).casefold() or chiave == str(u.get("email", "")).casefold():
            return u
    return None


def impronta(password: str, salt: str | None = None) -> str:
    """'<salt>:<hash>' come portale/server.js hashPw: salt = 16 byte casuali in esadecimale, usato come stringa."""
    salt = salt or os.urandom(16).hex()
    calcolato = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"),
                               n=16384, r=8, p=1, dklen=64, maxmem=64 * 1024 * 1024).hex()
    return f"{salt}:{calcolato}"


def password_giusta(utente: dict | None, password: str) -> bool:
    """True se la password corrisponde all'impronta dell'utente. Con utente None (o senza impronta) fa lo stesso
    lo scrypt su un salt finto e risponde False: stessa durata in tutti i casi."""
    salvata = str((utente or {}).get("impronta") or "")
    if ":" not in salvata:
        impronta(password, _SALT_FINTO)
        return False
    salt, atteso = salvata.split(":", 1)
    return hmac.compare_digest(impronta(password, salt).split(":", 1)[1], atteso.strip().lower())


def controlla_nuova_password(nuova: str, attuale: str | None = None) -> str | None:
    """Messaggio d'errore se la nuova password non va (regole del Portale), None se va bene."""
    if len(nuova) < MIN_PW_LEN:
        return f"La nuova password deve avere almeno {MIN_PW_LEN} caratteri."
    if len(nuova) > 500:
        return "La nuova password è troppo lunga."
    if attuale is not None and nuova == attuale:
        return "La nuova password deve essere diversa da quella attuale."
    return None


def crea(username: str, nome: str, email: str, password: str, *, senza_storico: bool = True,
         cambio_obbligatorio: bool = True) -> dict:
    """Aggiunge un utente e salva. Solleva ValueError con un messaggio chiaro se i dati non vanno o se lo username
    o l'email sono già usati. La password resta solo come impronta."""
    username = str(username or "").strip().lower()
    email = str(email or "").strip().lower()
    if not USERNAME_RE.match(username):
        raise ValueError("Username non valido: lettere minuscole, numeri, punto, trattino e underscore (max 40).")
    if email and not EMAIL_RE.match(email):
        raise ValueError("Email non valida.")
    errore = controlla_nuova_password(password)
    if errore:
        raise ValueError(errore)
    lista = elenco(fresco=True)
    if trova(username, lista) or (email and trova(email, lista)):
        raise ValueError(f"Esiste già un utente con username {username} o email {email}.")
    nuovo = {
        "username": username, "nome": str(nome or username).strip()[:80], "email": email,
        "impronta": impronta(password), "mustChange": bool(cambio_obbligatorio), "sv": 1,
        "senza_storico": bool(senza_storico), "creato": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    salva(lista + [nuovo])
    return nuovo


def cambia_password(username: str, nuova: str) -> dict:
    """Nuova impronta, mustChange tolto e versione di sessione +1 (i cookie di prima non valgono più). Rilegge
    l'elenco dallo store prima di scrivere, per non perdere modifiche fatte da altre istanze. Ritorna l'utente
    aggiornato; KeyError se non c'è più."""
    lista = elenco(fresco=True)
    u = trova(username, lista)
    if u is None:
        raise KeyError(username)
    u["impronta"] = impronta(nuova)
    u["mustChange"] = False
    u["sv"] = int(u.get("sv") or 1) + 1
    salva([u if x.get("username") == u["username"] else x for x in lista])
    return u


def elimina(username: str) -> bool:
    """Toglie un utente. I suoi cookie smettono di valere (server.py non lo trova più)."""
    lista = elenco(fresco=True)
    resto = [u for u in lista if u.get("username") != str(username).strip().lower()]
    if len(resto) == len(lista):
        return False
    salva(resto)
    return True
