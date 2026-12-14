# "><(((º> sabusabu <º)))><"
"""Utenti in più di Confronto Documenti ONLINE, oltre a quello principale delle variabili del progetto.

L'utente principale (CONFRONTO_UTENTE, con la password del Portale o CONFRONTO_PASSWORD: vedi server.py) è
l'amministratore e non sta qui. Qui stanno le persone a cui si dà accesso solo a questo programma, senza un account
nel Portale (dal 14/12/2026, la prima è Antonino Vecchio). Le crea e le gestisce chi amministra, dal PC, con
strumenti/utenti_online.py; il server le legge per l'accesso e le riscrive solo quando un utente cambia la password.

Dove stanno: un file JSON nello store Vercel Blob privato (PERCORSO_BLOB), lo stesso dello storico, perché le
variabili del progetto il programma non le può scrivere e il cambio password al primo accesso deve restare. Senza
store (prove in locale, tests/) il file sta in <DATI>/utenti.json.
Lo store, dopo una riscrittura, serve per qualche minuto la copia di prima: per questo il file si scrive con
blob_store.metti_con_copia e si legge con blob_store.leggi_di_adesso (lì è spiegato come), e l'elenco è quello
di adesso a ogni rilettura, su ogni istanza.

Formato: {"utenti": [ {utente}, ... ], "principale_sv": N}. principale_sv è la versione della sessione dell'utente
principale (vedi chiudi_sessioni: sale quando preme «Esci», e i suoi cookie di prima smettono di valere); manca
nei file scritti prima del 14/12/2026 e allora vale 0. Ogni utente:
  username       minuscolo, [a-z0-9._-], come nel Portale (USERNAME_RE)
  nome, email    per la barra in alto; si entra con lo username o con l'email
  impronta       "<salt>:<hash>" scrypt come portale/server.js hashPw (N=16384 r=8 p=1, 64 byte, salt usato come
                 stringa): la password in chiaro non si salva da nessuna parte
  mustChange     true finché non sceglie una password sua (pagina /accesso/password)
  sv             versione della sessione: sale a ogni cambio password e a ogni «Esci», e i cookie con la versione
                 vecchia smettono di valere (come "sv" del Portale)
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
# Durata in cache del blob nella rete di Vercel (minimo consentito 60 s; in pratica di più, vedi blob_store.metti).
# Conta solo per chi legge il file senza leggi_di_adesso (un'istanza appena partita mentre lo store è in ritardo).
CACHE_BLOB_S = 60

# Per l'utente principale la copia in memoria può essere più vecchia: a lui l'elenco serve solo per sapere se ha
# premuto «Esci» da un'altra parte (principale_sv), e rileggere lo store ogni 30 secondi mentre lavora costerebbe
# letture del piano (10.000 al mese) per niente. Effetto: dopo il suo «Esci» le altre istanze smettono di
# accettare i cookie di prima entro 5 minuti.
CACHE_PRINCIPALE_S = 300

_LOCK = threading.Lock()
# "impronta" = quella del contenuto letto dallo store (None in locale): se lo store dichiara ancora quella, non c'è
# niente da riscaricare.
_cache: dict = {"quando": 0.0, "utenti": None, "principale_sv": 0, "impronta": None}
# Salt fisso per lo scrypt "a vuoto" quando l'utente non esiste: stessa durata di una password sbagliata, così dal
# cronometro non si capisce quali utenti esistono (come SALT_FINTO del Portale).
_SALT_FINTO = "0" * 32


def _sullo_store() -> bool:
    """True se l'elenco sta nello store Vercel Blob, False se sta nel file locale (prove in locale, tests/)."""
    return blob_store.attivo()


def _interpreta(dati: bytes | None) -> tuple[list[dict], int]:
    """(utenti, principale_sv) dal contenuto del file; un file che manca o non si legge vale come vuoto."""
    if not dati:
        return [], 0
    try:
        contenuto = json.loads(dati)
    except ValueError:
        return [], 0
    if not isinstance(contenuto, dict):
        return [], 0
    lista = contenuto.get("utenti")
    try:
        principale_sv = max(0, int(contenuto.get("principale_sv") or 0))
    except (TypeError, ValueError):
        principale_sv = 0
    return ([u for u in (lista or []) if isinstance(u, dict) and USERNAME_RE.match(str(u.get("username", "")))],
            principale_sv)


def _aggiorna_cache(fresco: bool, eta_max: float) -> None:
    """Rilegge il file se serve (chiamare con _LOCK preso).
    Con lo store si chiede sempre il contenuto di adesso (blob_store.leggi_di_adesso): se l'impronta è quella che
    si ha già non si scarica niente. Quando lo store non riesce a darlo (CopiaVecchia):
      - fresco=True (prima di una scrittura, a ogni accesso riuscito): l'errore passa a chi chiama, che rinuncia.
        L'elenco si riscrive tutto intero, e partire dalla copia vecchia annullerebbe la modifica fatta un attimo
        prima da un'altra istanza (un cambio password, un utente tolto);
      - rilettura periodica: si tiene quello che si ha e si riprova al prossimo giro; un'istanza che non ha
        ancora niente prende la lettura normale, anche se può essere la copia di prima."""
    if not (fresco or _cache["utenti"] is None or time.time() - _cache["quando"] > eta_max):
        return
    if not _sullo_store():
        dati = FILE_LOCALE.read_bytes() if FILE_LOCALE.is_file() else None
        _cache["utenti"], _cache["principale_sv"] = _interpreta(dati)
        _cache["impronta"] = None
    else:
        nota = _cache["impronta"] if _cache["utenti"] is not None else None
        try:
            esito = blob_store.leggi_di_adesso(PERCORSO_BLOB, nota)
        except blob_store.CopiaVecchia:
            if fresco:
                raise
            esito = blob_store.INVARIATO
            if _cache["utenti"] is None:
                _cache["utenti"], _cache["principale_sv"] = _interpreta(blob_store.leggi(PERCORSO_BLOB))
                _cache["impronta"] = None
        if esito is None:
            _cache["utenti"], _cache["principale_sv"], _cache["impronta"] = [], 0, None
        elif esito is not blob_store.INVARIATO:
            _cache["utenti"], _cache["principale_sv"] = _interpreta(esito[0])
            _cache["impronta"] = esito[1]
    _cache["quando"] = time.time()


def elenco(fresco: bool = False) -> list[dict]:
    """Gli utenti in più (copie: modificarle non cambia niente finché non si chiama salva). fresco=True rilegge
    dallo store anche se la copia in memoria è recente, e pretende il contenuto di adesso (prima di una scrittura
    e a ogni accesso riuscito): solleva blob_store.CopiaVecchia se lo store non lo dà."""
    with _LOCK:
        _aggiorna_cache(fresco, CACHE_S)
        return [dict(u) for u in _cache["utenti"]]


def sv_principale() -> int:
    """Versione della sessione dell'utente principale (0 finché non ha mai premuto «Esci»). Usa la copia in memoria
    fino a CACHE_PRINCIPALE_S: vedi la nota sulla costante."""
    with _LOCK:
        _aggiorna_cache(False, CACHE_PRINCIPALE_S)
        return int(_cache["principale_sv"] or 0)


def salva(lista: list[dict], principale_sv: int | None = None) -> None:
    """Riscrive il file (store o disco) e aggiorna subito la copia di questa istanza. principale_sv None = resta
    quella letta per ultima: chi scrive rilegge sempre prima con elenco(fresco=True)."""
    with _LOCK:
        sv = int(_cache["principale_sv"] or 0) if principale_sv is None else int(principale_sv)
        precedente = _cache["impronta"]
    dati = json.dumps({"utenti": lista, "principale_sv": sv}, ensure_ascii=False, indent=1).encode("utf-8")
    impronta = None
    if _sullo_store():
        # con la copia che ha l'impronta nel nome: è quella che leggono le altre istanze (blob_store.leggi_di_adesso)
        impronta = blob_store.metti_con_copia(PERCORSO_BLOB, dati, "application/json",
                                              cache_secondi=CACHE_BLOB_S, precedente=precedente)
    else:
        FILE_LOCALE.parent.mkdir(parents=True, exist_ok=True)
        FILE_LOCALE.write_bytes(dati)
    with _LOCK:
        _cache["utenti"] = [dict(u) for u in lista]
        _cache["principale_sv"] = sv
        _cache["impronta"] = impronta
        _cache["quando"] = time.time()


def svuota_cache() -> None:
    """Per i test e per strumenti/utenti_online.py: la prossima lettura va allo store."""
    with _LOCK:
        _cache["utenti"] = None
        _cache["impronta"] = None


def pulisci_copie() -> int:
    """Per la pulizia giornaliera (server.pulizia): toglie dallo store le copie dell'elenco con l'impronta nel
    nome che non sono quella di adesso (dentro ci sono le impronte delle password di prima). 0 senza store."""
    return blob_store.pulisci_copie(PERCORSO_BLOB) if _sullo_store() else 0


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


# Password che si provano per prime quando si tira a indovinare (le più usate in Italia e nel mondo, quelle fatte
# con i tasti vicini, e il nome della ditta e del programma). Si confrontano senza maiuscole e senza le cifre e i
# segni in coda: "Password2026!" è sempre "password". Non è un elenco completo: toglie solo le prime della lista
# di chi attacca, senza obbligare nessuno a regole complicate (la lunghezza minima resta quella del Portale).
PASSWORD_COMUNI = frozenset("""
password passw0rd p@ssword p@ssw0rd parola parolachiave segreto segreta accesso benvenuto benvenuta welcome
iniziale provvisoria temporanea cambiami changeme letmein admin administrator amministratore utente user login
qwerty qwertyui qwertyuiop qwerty123 asdfgh asdfghjk asdfghjkl zxcvbnm qazwsx qazwsxedc 1q2w3e 1q2w3e4r 1qaz2wsx
abc abcd abcde abcdef abcdefg abcdefgh abc123 a1b2c3d4 iloveyou tiamo amore amoremio ciao ciaociao buongiorno
juventus juve inter milan napoli roma forzaroma forzanapoli forzajuve forzainter forzamilan ferrari italia
catania palermo sicilia messina siracusa cosedil cosedilspa confronto confrontodocumenti documenti documento
giuseppe francesco antonio alessandro andrea giovanni salvatore martina francesca giulia chiara
dragon monkey football baseball superman batman master sunshine princess shadow michael computer internet
estate inverno primavera autunno gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre
novembre dicembre lunedi martedi mercoledi giovedi venerdi sabato domenica
""".split())
_CODA_CIFRE_E_SEGNI = re.compile(r"[\W\d_]+$")
_SOLO_LETTERE_E_CIFRE = re.compile(r"[\W_]+")


def _pezzi_del_nome(utente: dict | None) -> list[str]:
    """Username, parte dell'email prima della chiocciola e parole del nome (da 4 lettere in su), in minuscolo:
    quello che una password non deve contenere, perché è la prima cosa che prova chi conosce la persona."""
    u = utente or {}
    grezzi = [str(u.get("username") or ""), str(u.get("email") or "").split("@", 1)[0]]
    grezzi += re.split(r"[\s._\-']+", " ".join(grezzi + [str(u.get("nome") or "")]))
    return sorted({g.casefold() for g in grezzi if len(g) >= 4})


def controlla_nuova_password(nuova: str, attuale: str | None = None, utente: dict | None = None) -> str | None:
    """Messaggio d'errore se la nuova password non va, None se va bene.
    Regole del Portale (almeno MIN_PW_LEN caratteri, diversa dall'attuale) e in più, dalla revisione di sicurezza
    del 14/12/2026, senza cambiare la lunghezza: non una delle password più comuni (PASSWORD_COMUNI), non fatta
    quasi di un solo carattere o di cifre in fila, e senza il nome, lo username o l'email di utente (dict con
    username/nome/email, se si sa per chi è)."""
    if len(nuova) < MIN_PW_LEN:
        return f"La nuova password deve avere almeno {MIN_PW_LEN} caratteri."
    if len(nuova) > 500:
        return "La nuova password è troppo lunga."
    if attuale is not None and nuova == attuale:
        return "La nuova password deve essere diversa da quella attuale."
    minuscola = nuova.casefold()
    radice = _CODA_CIFRE_E_SEGNI.sub("", minuscola)
    compatta = _SOLO_LETTERE_E_CIFRE.sub("", minuscola)
    in_fila = compatta.isdigit() and compatta in ("01234567890123456789" * 2 + "98765432109876543210" * 2)
    if (radice in PASSWORD_COMUNI or compatta in PASSWORD_COMUNI or _CODA_CIFRE_E_SEGNI.sub("", compatta)
            in PASSWORD_COMUNI or len(set(minuscola)) < 4 or in_fila):
        return "Questa password è tra le più facili da indovinare: scegline una meno comune."
    if any(pezzo in minuscola or pezzo in compatta for pezzo in _pezzi_del_nome(utente)):
        return "La password non deve contenere il tuo nome, il tuo username o la tua email."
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
    errore = controlla_nuova_password(password, utente={"username": username, "nome": nome, "email": email})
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


def cambia_password(username: str, nuova: str, deve_cambiare: bool = False) -> dict:
    """Nuova impronta, mustChange tolto e versione di sessione +1 (i cookie di prima non valgono più). Rilegge
    l'elenco dallo store prima di scrivere, per non perdere modifiche fatte da altre istanze. Ritorna l'utente
    aggiornato; KeyError se non c'è più. deve_cambiare=True è la password reimpostata da chi amministra
    (strumenti/utenti_online.py): l'utente la dovrà cambiare al primo accesso; tutto in una scrittura sola."""
    lista = elenco(fresco=True)
    u = trova(username, lista)
    if u is None:
        raise KeyError(username)
    u["impronta"] = impronta(nuova)
    u["mustChange"] = bool(deve_cambiare)
    u["sv"] = int(u.get("sv") or 1) + 1
    salva([u if x.get("username") == u["username"] else x for x in lista])
    return u


def chiudi_sessioni(username: str | None) -> int:
    """«Esci» che vale anche sul server (revisione di sicurezza del 14/12/2026): versione di sessione +1, così i
    cookie emessi finora per quell'account smettono di valere su ogni istanza (server._chi_dalla_sessione), anche
    una copia rimasta su un altro computer o rubata. username None = l'utente principale (principale_sv).
    Ritorna la versione nuova; KeyError se l'utente non c'è più. Vale per TUTTE le sessioni dell'account: chi è
    dentro da due dispositivi esce da entrambi."""
    lista = elenco(fresco=True)
    if username is None:
        with _LOCK:
            nuova = int(_cache["principale_sv"] or 0) + 1
        salva(lista, principale_sv=nuova)
        return nuova
    u = trova(username, lista)
    if u is None:
        raise KeyError(username)
    u["sv"] = int(u.get("sv") or 1) + 1
    salva([u if x.get("username") == u["username"] else x for x in lista])
    return u["sv"]


def elimina(username: str) -> bool:
    """Toglie un utente. I suoi cookie smettono di valere (server.py non lo trova più)."""
    lista = elenco(fresco=True)
    resto = [u for u in lista if u.get("username") != str(username).strip().lower()]
    if len(resto) == len(lista):
        return False
    salva(resto)
    return True
