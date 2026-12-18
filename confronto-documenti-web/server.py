# "><(((º> sabusabu <º)))><"
# -*- coding: utf-8 -*-
"""
Web app (Flask) per il confronto di documenti (PDF, immagini, Word, testo).
Il grosso della logica sta in confronta_pdf.py; qui c'è solo il layer HTTP:
serve la UI statica in ui/ e orchestra i confronti.

Modello di esecuzione (ASINCRONO):
  - POST /api/compare avvia il confronto in un THREAD separato e risponde subito
    con un job_id; il lavoro pesante (OCR, diff) non blocca la richiesta.
  - Lo stato di ogni job vive in RAM nel dict JOBS (protetto da JOBS_LOCK); il
    front-end fa polling su GET /api/jobs/<id> per avanzamento ed esito.
  - Le anteprime pagina (JPEG) stanno in PREVIEWS finché il job è in RAM.
  - A fine confronto job e anteprime vanno anche su disco (storico.py): dopo
    un riavvio, o quando escono dalla RAM (MAX_JOBS_KEPT), si rileggono da lì.
  - I file caricati vanno in una cartella temporanea e sono cancellati a fine job.

OCR: testo embedded quando c'è, altrimenti Tesseract o PaddleOCR (scelta via
campo 'model'), con preprocessing scansioni e confronto tollerante al rumore
OCR. I modelli vision via Ollama restano solo nella CLI di confronta_pdf.py.

Documenti firmati digitalmente: buste .p7m (CAdES), .tsd e .m7m (con la marca
temporale accanto) e PDF firmati dentro (PAdES). Il worker apre la busta col motore
comune shared/firma (apri_busta), confronta il documento contenuto (per i PDF
firmati dentro, il PDF stesso) e mette nel job firma_a / firma_b (esito, riepilogo,
firmatari, marche) e firma_nota (confronto fra le firme). Una firma non valida si
segnala, non blocca il confronto. Le firme staccate .p7s si rifiutano (serve il
documento a parte, e il confronto prende un file per lato).

Confronti contemporanei limitati (CONFRONTO_MAX_PARALLELI, default 2): l'OCR
usa già tutti i core, oltre si va in coda invece di rallentare tutti.

Avvio:
    python server.py
Poi apri http://localhost:5001

==========================================================================
VERSIONE ONLINE (Vercel): copia di confronto-documenti/server.py come
programma singolo, fuori dalla suite. Stesso confronto, stessa pagina,
stessi report; cambia solo come i dati arrivano e dove restano, perché su
Vercel una richiesta dura al massimo 300 s, accetta al massimo 4,5 MB e può
finire su un'istanza diversa dalla precedente (niente thread che lavorano
"dopo", niente RAM o disco condivisi):

  - i documenti il browser li manda allo store Vercel Blob (client upload,
    /api/blob/token) e /api/compare riceve solo i loro pathname;
  - /api/compare lavora DENTRO la richiesta e manda l'avanzamento in
    streaming (una riga JSON per aggiornamento, al posto del polling);
  - se il lavoro non sta in un giro (BUDGET_S), il giro finisce con
    "continua" e lo stato raggiunto (pagine già lette con l'OCR, anteprime
    già fatte); il browser rilancia con quello stato e il giro dopo riparte
    da lì (ui/js/carica.js);
  - storico e anteprime stanno nel Blob (storico.py), il login è utente e
    password (CONFRONTO_PASSWORD, obbligatoria online) nella pagina /accesso,
    con lo stesso aspetto dell'accesso del Portale, e un cookie di sessione.
Niente portale, niente token di suite, niente avvisi: le parti relative sono
tolte. Le modifiche rispetto all'originale sono marcate "ONLINE".
==========================================================================
"""

import ambiente  # noqa: F401  ONLINE: variabili d'ambiente prima di confronta_pdf/storico/firma (vedi ambiente.py)

import hashlib
import hmac
import io
import json
import os
import posixpath
import re
import shutil
import sys
import threading
import time
import uuid
from collections import deque
from datetime import datetime
from pathlib import Path
from urllib.parse import quote, urlsplit

import numpy as np
from flask import Flask, Response, g, jsonify, redirect, request, send_from_directory
from PIL import Image

import blob_store
import portale_online                     # buste firmate dal Portale della suite: biglietto d'ingresso, copia utenti
import solo_testo as confronto_testo      # confronto sul solo testo (impaginazione ignorata), vedi run_compare
import storico
import utenti

from confronta_pdf import (CACHE_DIR, DocumentError, OcrCancelled, MIN_EMBEDDED_CHARS,
                           PADDLE_WORKER, align_pages, apply_ignore,
                           collect_texts, compile_ignore, find_tesseract,
                           letture_in_cache, line_ops, nome_cache, normalize_lines,
                           numeri_cambiati, ocr_needed_count, righe_ripetute,
                           semina_cache, togli_ripetute, open_document,
                           preprocess_for_ocr, prune_cache, _needs_ocr,
                           _paddle_python)

if getattr(sys, "frozen", False):
    UI_DIR = Path(getattr(sys, "_MEIPASS", ".")) / "ui"   # bundle PyInstaller
else:
    UI_DIR = Path(__file__).parent / "ui"

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200 MB

# ONLINE: niente gate SSO del portale né token di servizio della suite (shared/sso, shared/suite): questo è un
# programma singolo, fuori dalla rete Cosedil. Il login è utente e password (_password_gate più sotto).
SSO_SPENTO = True
cosedil_sso = None
suite_link = None
PERCORSI_SUITE = ("/api/compare", "/api/jobs/")

# Documenti firmati digitalmente (.p7m, .tsd, .m7m, PDF firmati dentro): li apre e ne verifica la firma lo stesso
# motore della suite, copiato in firma/ (copia di shared/firma: README lì e CONTRATTI.md §10). busta.py lancia
# firma.py come processo separato con FIRMA_PYTHON, che online è questo stesso interprete (ambiente.py): le
# librerie di verifica stanno in requirements.txt insieme alle altre. Senza il modulo le buste danno un messaggio
# chiaro e i PDF firmati dentro si confrontano come PDF qualunque, come nell'originale.
sys.path.insert(0, os.environ.get("FIRMA_DIR") or str(Path(__file__).resolve().parent / "firma"))
try:
    import busta as firma_busta
except ImportError:
    firma_busta = None


def _token_suite_valido():
    return False                # ONLINE: nessuna altra app della suite chiama questa copia


# ---------------------------------------------------------------------------
# Chi sta chiamando e cosa può fare sui confronti (revisione di sicurezza del 03/11/2026).
# Prima chiunque avesse una sessione poteva annullare, cancellare o annotare qualunque confronto
# conoscendone l'id (passa negli URL e nei report): ora ogni job ricorda il proprietario.

CODA_MAX_PER_UTENTE = max(1, int(os.environ.get("CONFRONTO_CODA_MAX_PER_UTENTE", "3")))


def _identita() -> tuple[str, bool]:
    """(username, è admin) di chi chiama.

    ONLINE: l'utente principale (CONFRONTO_UTENTE, password del Portale o CONFRONTO_PASSWORD) è admin, come
    nell'originale con la password HTTP Basic o il login spento. Dal 14/12/2026 ci sono anche utenti normali
    (utenti.py, admin False): chi è lo mette _password_gate in g.chi. Senza g.chi (cron, login spento in locale)
    vale il principale.
    """
    chi = g.get("chi")
    if chi:
        return chi["username"], chi["admin"]
    return (_UTENTE if _login_configurato() else "locale"), True


def _puo_gestire(job: dict | None) -> bool:
    """Annullare, eliminare o annotare un confronto può farlo chi l'ha avviato o un admin.
    I confronti senza proprietario (fatti prima della revisione del 03/11/2026, solo nella versione da PC) li
    gestisce solo l'admin: dal 14/12/2026 online ci sono utenti normali, che non devono toccare quelli degli altri."""
    if job is None:
        return False
    username, admin = _identita()
    proprietario = job.get("proprietario")
    return admin or (bool(proprietario) and proprietario == username)


# Proprietario dei confronti già guardati da questa istanza, per non rileggere job.json (il testo di ogni pagina)
# a ogni anteprima chiesta da un utente normale. Il proprietario di un confronto non cambia mai.
_PROPRIETARI: dict[str, str] = {}
_PROPRIETARI_MAX = 500


def _proprietario(job_id: str) -> str:
    """Chi ha fatto il confronto ("" se non si sa o il confronto non c'è): RAM, poi cache, poi storico."""
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is not None:
            return job.get("proprietario") or ""
    if job_id in _PROPRIETARI:
        return _PROPRIETARI[job_id]
    job = storico.carica(job_id)
    if job is None:
        return ""
    if len(_PROPRIETARI) >= _PROPRIETARI_MAX:
        _PROPRIETARI.clear()
    _PROPRIETARI[job_id] = job.get("proprietario") or ""
    return _PROPRIETARI[job_id]


def _puo_vedere(job_id: str, job: dict | None = None) -> bool:
    """Aprire un confronto (risultato, report, anteprime): l'admin tutti, un utente normale solo i suoi, anche se
    conosce l'id di un altro (scelta dell'utente del 14/12/2026: «vede solo i confronti che fa lui»). A chi non
    può si risponde 404 come se non esistesse, così non scopre neanche che c'è."""
    username, admin = _identita()
    if admin:
        return True
    proprietario = (job.get("proprietario") or "") if job is not None else _proprietario(job_id)
    return bool(proprietario) and proprietario == username


def _coda_piena(username: str) -> bool:
    """Più di CODA_MAX_PER_UTENTE confronti in coda per lo stesso utente: si aspetta che finiscano.
    Senza questo tetto un utente intasa il motore (OCR su file da 200 MB) per tutti gli altri."""
    with JOBS_LOCK:
        in_coda = sum(1 for j in JOBS.values()
                      if j.get("status") == "queued" and j.get("proprietario") == username)
    return in_coda >= CODA_MAX_PER_UTENTE


def _controlla_esposizione(host: str, sso_spento: bool, password: bool) -> None:
    """In ascolto sulla rete (HOST diverso da loopback) senza alcun login l'app sarebbe aperta a
    chiunque in LAN: upload, storico e cancellazioni. Meglio non partire che partire così."""
    if host not in ("127.0.0.1", "localhost", "::1") and sso_spento and not password:
        raise SystemExit(
            f"HOST={host}: l'app sarebbe raggiungibile dalla rete senza login. Impostare CONFRONTO_PASSWORD "
            "oppure lasciare attivo il gate del portale (COSEDIL_SSO non a off), o ascoltare solo su 127.0.0.1.")


# Password semplice per l'uso fuori dall'ufficio (Docker / cloud, sempre dietro
# HTTPS): con CONFRONTO_PASSWORD impostata serve utente e password per entrare.
# Utente: CONFRONTO_UTENTE, default "cosedil".
# ONLINE: si entra dalla pagina /accesso (ui/accesso/, stesso aspetto dell'accesso del Portale) che dà un cookie di
# sessione; HTTP Basic resta valido per gli script, ma il browser non mostra più la sua finestra (vedi
# _password_gate). La password sta solo nelle variabili del progetto Vercel (sensitive) e, per chi amministra, nel
# .env.local di questa cartella; mai in git. Senza password online NON si serve niente (_password_gate risponde
# 503): su internet l'app aperta sarebbe di chiunque.
_PASSWORD = os.environ.get("CONFRONTO_PASSWORD", "")
_UTENTE = os.environ.get("CONFRONTO_UTENTE", "cosedil")
# ONLINE, password del Portale: CONFRONTO_PASSWORD_SCRYPT = "<salt>:<hash>" copiati da utenti.json del Portale
# (portale/server.js, hashPw: scrypt N=16384 r=8 p=1, 64 byte, salt usato come stringa). Così si entra con la
# STESSA password del Portale ("password unica" della suite) senza che il testo in chiaro stia su Vercel. La
# copia la fa strumenti/sincronizza_password.py; se la password cambia nel Portale va rilanciato.
# Vale insieme a CONFRONTO_PASSWORD: basta che una delle due corrisponda.
_PASSWORD_SCRYPT = os.environ.get("CONFRONTO_PASSWORD_SCRYPT", "")
# Password già verificate da questa istanza (HMAC con chiave casuale del processo, mai il testo): HTTP Basic
# rimanda la password a OGNI richiesta e lo scrypt costa ~50 ms, troppo per uno script che fa molte chiamate.
_CHIAVE_VERIFICATE = os.urandom(32)
_VERIFICATE: set[str] = set()


def _login_configurato() -> bool:
    return bool(_PASSWORD or _PASSWORD_SCRYPT)


def _password_giusta(password: str) -> bool:
    """True se la password è CONFRONTO_PASSWORD oppure quella del Portale (CONFRONTO_PASSWORD_SCRYPT)."""
    if _PASSWORD and hmac.compare_digest(password, _PASSWORD):
        return True
    # Password del Portale dell'utente principale secondo la copia degli utenti consegnata dal Portale
    # (utenti.applica_elenco_portale, 18/12/2026): si aggiorna da sola quando la cambia nel Portale, mentre
    # CONFRONTO_PASSWORD_SCRYPT resta quella dell'ultima sincronizzazione a mano. Se lo store non risponde si
    # prosegue con le variabili: il principale non deve restare chiuso fuori.
    try:
        if utenti.principale_password_portale(password):
            return True
    except Exception as exc:  # noqa: BLE001 - guasto dello store
        print(f"password del Portale del principale non controllata ({exc})", flush=True)
    if not _PASSWORD_SCRYPT or ":" not in _PASSWORD_SCRYPT:
        return False
    impronta = hmac.new(_CHIAVE_VERIFICATE, password.encode("utf-8"), "sha256").hexdigest()
    if impronta in _VERIFICATE:
        return True
    salt, atteso = _PASSWORD_SCRYPT.split(":", 1)
    calcolato = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"),
                               n=16384, r=8, p=1, dklen=64, maxmem=64 * 1024 * 1024).hex()
    if hmac.compare_digest(calcolato, atteso.strip().lower()):
        _VERIFICATE.add(impronta)
        return True
    return False
# Il cron giornaliero di Vercel (vercel.json → /api/pulizia) non conosce la password: si presenta con
# "Authorization: Bearer <CRON_SECRET>", variabile che Vercel stesso manda se è impostata nel progetto.
_CRON_SECRET = os.environ.get("CRON_SECRET", "")


def _e_il_cron() -> bool:
    attesa = f"Bearer {_CRON_SECRET}"
    return bool(_CRON_SECRET) and request.path == "/api/pulizia" and hmac.compare_digest(
        request.headers.get("Authorization", ""), attesa)


def _utente_giusto(utente: str) -> bool:
    """True se è l'utente principale (CONFRONTO_UTENTE). Si confronta senza maiuscole/minuscole e senza spazi ai
    lati, come nel Portale si scrive a mano (Alessio_Mangiagi = alessio_mangiagi); la password invece deve essere
    identica."""
    return hmac.compare_digest(utente.strip().casefold().encode("utf-8"),
                               _UTENTE.strip().casefold().encode("utf-8"))


# ---------------------------------------------------------------------------
# Chi è entrato: un dict in g.chi, messo da _password_gate e letto da _identita e dalle rotte.
#   username, nome   chi è (per la barra in alto)
#   admin            True solo per l'utente principale (variabili del progetto): vede e gestisce tutti i confronti
#   senza_storico    i suoi confronti si cancellano alla fine della sessione (utenti.py, storico.togli_effimeri)
#   deve_cambiare    deve scegliere una password sua prima di usare il programma (/accesso/password)
#   sv               versione della sessione dell'utente: sale a ogni cambio password e a ogni «Esci»
#                    (utenti.py: "sv" dell'utente, "principale_sv" per il principale, che parte da 0)
#   scadenza, sessione   dal cookie: fine della sessione (epoch) e "<scadenza>-<id casuale>", la chiave dei
#                    confronti effimeri; None con HTTP Basic

_SV_PRINCIPALE_NOTA = 0          # ultima versione di sessione del principale letta bene (vedi _sv_principale)


def _sv_principale() -> int:
    """Versione di sessione dell'utente principale (utenti.sv_principale: sale quando preme «Esci»). Se l'elenco
    non si riesce a leggere (store irraggiungibile) vale l'ultima letta bene: l'amministratore non deve restare
    chiuso fuori per un guasto dello store; nel caso peggiore un suo cookie di prima di «Esci» vale qualche minuto
    in più."""
    global _SV_PRINCIPALE_NOTA
    try:
        _SV_PRINCIPALE_NOTA = utenti.sv_principale()
    except Exception as exc:  # noqa: BLE001 - guasto dello store: si va avanti con l'ultima nota
        print(f"versione di sessione del principale non letta ({exc})", flush=True)
    return _SV_PRINCIPALE_NOTA


def _chi_principale() -> dict:
    return {"username": _UTENTE, "nome": _UTENTE, "admin": True, "principale": True, "senza_storico": False,
            "deve_cambiare": False, "sv": _sv_principale()}


def _chi_da_utente(u: dict) -> dict:
    # admin: solo chi è nato dalla copia del Portale ed è amministratore nel Portale (18/12/2026, "le credenziali
    # del Portale valgono ovunque": chi amministra la suite amministra anche qui). Non è l'utente principale: la
    # sua versione di sessione è la sua (vedi «Esci»), e la password la cambia nel Portale.
    return {"username": u["username"], "nome": u.get("nome") or u["username"],
            "admin": bool(u.get("portale") and u.get("admin") is True), "principale": False,
            "senza_storico": bool(u.get("senza_storico")), "deve_cambiare": bool(u.get("mustChange")),
            "sv": int(u.get("sv") or 1)}


def _verifica_credenziali(accesso: str, password: str) -> dict | None:
    """Chi entra con queste credenziali (g.chi senza i dati del cookie), None se sono sbagliate.
    Prima l'utente principale, poi gli utenti di utenti.py, per username o per email. Con un utente che non esiste
    lo scrypt si fa lo stesso (utenti.password_giusta): stessa durata, e dal cronometro non si capisce chi esiste."""
    if _utente_giusto(accesso):
        return _chi_principale() if _password_giusta(password) else None
    u = _utente_in_piu(accesso)
    return _chi_da_utente(u) if utenti.password_giusta(u, password) else None


def _conferma_accesso(accesso: str, password: str, chi: dict) -> dict | None:
    """Dopo credenziali giuste: rilegge l'elenco degli utenti dallo store e ricontrolla (revisione di sicurezza del
    14/12/2026). Senza, un'istanza con la copia in memoria di mezzo minuto prima avrebbe fatto entrare con una
    password appena cambiata o un utente appena tolto, e avrebbe dato un cookie con la versione di sessione
    vecchia, che le altre istanze rifiutano dopo un «Esci» (utenti.chiudi_sessioni). Si fa solo a credenziali
    giuste: chi tira a indovinare non fa leggere lo store a ogni tentativo. Se lo store non risponde si entra con
    quello che si sa (chi)."""
    try:
        utenti.elenco(fresco=True)
    except Exception as exc:  # noqa: BLE001 - store irraggiungibile o copia vecchia: vale la verifica già fatta
        print(f"accesso di {chi['username']}: elenco degli utenti non riletto ({exc})", flush=True)
        return chi
    return _verifica_credenziali(accesso, password)


def _utente_in_piu(accesso: str) -> dict | None:
    """L'utente di utenti.py con quello username o quella email, None se non c'è. Uno che avesse lo STESSO username
    dell'utente principale non vale (revisione di sicurezza del 14/12/2026): entrando con la sua email sarebbe un
    utente normale con il nome dell'amministratore, e i confronti si riconoscono dal nome di chi li ha fatti
    (_puo_vedere, _puo_gestire): vedrebbe quelli dell'amministratore."""
    u = utenti.trova(accesso)
    if u is not None and _utente_giusto(str(u.get("username", ""))):
        return None
    return u


# ---------------------------------------------------------------------------
# Sessione dopo l'accesso dalla pagina /accesso (ui/accesso/).
# Il cookie confronto_sessione vale "<username>:<scadenza>:<sv>:<id sessione>:<firma>": scadenza in secondi epoch,
# sv = versione della sessione dell'utente, id = 16 esadecimali casuali, firma = HMAC-SHA256 dei quattro campi
# con _chiave_sessione(). Niente sessioni salvate sul server: su Vercel ogni richiesta può finire su un'istanza
# diversa, quindi il cookie deve potersi controllare da solo su qualunque istanza. ":" non può stare in uno
# username (utenti.USERNAME_RE), quindi fa da separatore.
SESSIONE_COOKIE = "confronto_sessione"
# 8 ore come il Portale (portale/server.js SESSION_MS). Si rinnova da sola quando ne resta meno della metà
# (_rinnova_sessione), così chi lavora non viene buttato fuori a metà di un confronto lungo. Per gli utenti
# senza_storico NON si rinnova: la loro sessione finisce 8 ore dopo l'accesso e con lei i loro confronti.
SESSIONE_S = 8 * 3600
_SID_RE = re.compile(r"^[0-9a-f]{16}$")


_CHIAVI_SESSIONE: dict[str, bytes] = {}      # SHA-256 del materiale -> chiave derivata (vedi _chiave_sessione)


def _chiave_sessione() -> bytes:
    """Chiave HMAC dei cookie di sessione (e del sigillo dello stato dei giri, _sigillo_stato), uguale su tutte le
    istanze di Vercel.

    CONFRONTO_SESSIONE_CHIAVE se impostata; altrimenti si ricava dalle password configurate (CONFRONTO_PASSWORD e
    l'impronta CONFRONTO_PASSWORD_SCRYPT), che sono già segrete e uguali ovunque: niente variabile in più da
    gestire. Effetto voluto: quando la password principale cambia (strumenti/sincronizza_password.py) tutte le
    sessioni aperte decadono. Per gli altri utenti decade solo la loro, con la versione sv (utenti.cambia_password).

    Revisione di sicurezza del 14/12/2026: la chiave si ricava con scrypt e non più con un solo SHA-256. Chi ha un
    cookie valido (qualunque utente normale) può provare a casa sua, senza passare dal server, quali password
    darebbero quella firma: con SHA-256 sono miliardi di prove al secondo, con scrypt qualche decina. Conta quando
    è configurata solo CONFRONTO_PASSWORD; con l'impronta del Portale o una chiave dedicata il materiale è già
    impossibile da indovinare. Si calcola una volta per istanza (~50 ms) e resta in memoria."""
    dedicata = os.environ.get("CONFRONTO_SESSIONE_CHIAVE")
    materiale = f"k\0{dedicata}" if dedicata else f"p\0{_PASSWORD}\0{_PASSWORD_SCRYPT}"
    indice = hashlib.sha256(materiale.encode("utf-8")).hexdigest()
    chiave = _CHIAVI_SESSIONE.get(indice)
    if chiave is None:
        chiave = hashlib.scrypt(materiale.encode("utf-8"), salt=b"confronto-documenti/sessione/v3",
                                n=16384, r=8, p=1, dklen=32, maxmem=64 * 1024 * 1024)
        if len(_CHIAVI_SESSIONE) >= 8:          # nei test il materiale cambia spesso: la memoria non cresce
            _CHIAVI_SESSIONE.clear()
        _CHIAVI_SESSIONE[indice] = chiave
    return chiave


def _firma_sessione(username: str, scadenza: int, sv: int, sid: str) -> str:
    testo = f"{username}|{scadenza}|{sv}|{sid}"
    return hmac.new(_chiave_sessione(), testo.encode("utf-8"), "sha256").hexdigest()


def _nuova_sessione(chi: dict, ora: float | None = None, scadenza: int | None = None, sid: str | None = None) -> str:
    """Valore del cookie per chi. scadenza e sid si passano per tenere la stessa sessione (cambio password di un
    utente senza_storico: i suoi confronti sono legati all'id della sessione)."""
    if scadenza is None:
        scadenza = int(ora if ora is not None else time.time()) + SESSIONE_S
    sid = sid or os.urandom(8).hex()
    username = chi["username"].strip().casefold() if chi["admin"] else chi["username"]
    return f"{username}:{scadenza}:{chi['sv']}:{sid}:{_firma_sessione(username, scadenza, chi['sv'], sid)}"


def _leggi_sessione(valore: str | None, ora: float | None = None) -> dict | None:
    """Campi del cookie se è firmato da noi e non ancora scaduto, altrimenti None. Un cookie con la scadenza
    allungata a mano non passa: la scadenza è dentro la firma."""
    if not valore or len(valore) > 300:
        return None
    parti = valore.split(":")
    if len(parti) != 5:
        return None
    username, testo_scadenza, testo_sv, sid, firma = parti
    if not (testo_scadenza.isdigit() and testo_sv.isdigit() and _SID_RE.match(sid)
            and utenti.USERNAME_RE.match(username)):
        return None
    scadenza, sv = int(testo_scadenza), int(testo_sv)
    adesso = ora if ora is not None else time.time()
    # Scaduto, oppure con una scadenza oltre la durata massima (non l'abbiamo emesso noi così).
    if scadenza <= adesso or scadenza > adesso + SESSIONE_S + 60:
        return None
    if not hmac.compare_digest(firma, _firma_sessione(username, scadenza, sv, sid)):
        return None
    return {"username": username, "scadenza": scadenza, "sv": sv, "sid": sid}


def _chi_dalla_sessione(valore: str | None, ora: float | None = None) -> dict | None:
    """g.chi dal cookie di sessione, None se il cookie non vale (o l'utente non c'è più).
    Versione sv: un cookie con sv più vecchia di quella dell'utente è di prima di un cambio password o di un
    «Esci» (utenti.chiudi_sessioni) e non vale. Uno con sv più NUOVA vuol dire che l'elenco degli utenti che
    questa istanza ha in memoria è quello di prima (lo rilegge ogni utenti.CACHE_S secondi): vale, e la password è
    già cambiata. Il principale si riconosce dal nome (nessun utente di utenti.py può averlo, vedi
    _utente_in_piu) e la sua versione è utenti.sv_principale."""
    s = _leggi_sessione(valore, ora)
    if s is None:
        return None
    if _utente_giusto(s["username"]):
        chi = _chi_principale()
        if s["sv"] < chi["sv"]:
            return None
        chi["sv"] = s["sv"]
    else:
        u = _utente_in_piu(s["username"])
        if s["sv"] < 1 or u is None or u["username"] != s["username"] or s["sv"] < int(u.get("sv") or 1):
            return None
        chi = _chi_da_utente(u)
        if s["sv"] > chi["sv"]:
            chi["deve_cambiare"] = False
        chi["sv"] = s["sv"]
    chi["scadenza"] = s["scadenza"]
    chi["sessione"] = f"{s['scadenza']}-{s['sid']}"
    return chi


def _scadenza_sessione(valore: str | None, ora: float | None = None) -> int | None:
    """Scadenza del cookie se vale, altrimenti None (per chi deve solo sapere se si è dentro)."""
    chi = _chi_dalla_sessione(valore, ora)
    return chi["scadenza"] if chi else None


def _cookie_sicuro() -> bool:
    """Secure sul cookie quando la pagina arriva in HTTPS: sempre online (Vercel serve solo HTTPS, e davanti c'è il
    suo proxy, quindi request.is_secure da solo non basta); in locale su http://127.0.0.1 no, o il browser lo
    scarterebbe e le prove non entrerebbero mai."""
    return ambiente.ONLINE or request.is_secure


def _metti_sessione(resp: Response, chi: dict, scadenza: int | None = None, sid: str | None = None) -> Response:
    # HttpOnly: gli script della pagina non lo leggono (un XSS non ruba la sessione). SameSite=Lax: un altro sito
    # non può fare richieste POST a nome di chi è entrato (CSRF), ma un link da un'email apre lo Storico.
    valore = _nuova_sessione(chi, scadenza=scadenza, sid=sid)
    durata = max(1, int(valore.split(":")[1]) - int(time.time()))
    resp.set_cookie(SESSIONE_COOKIE, valore, max_age=durata, path="/", httponly=True,
                    samesite="Lax", secure=_cookie_sicuro())
    return resp


@app.after_request
def _rinnova_sessione(resp):
    """Sessione valida ma con meno di metà della durata davanti (lo segna _password_gate in g): nuovo cookie da
    8 ore sulla risposta, così chi sta lavorando non viene interrotto. Non tocca le risposte che il cookie lo
    mettono o lo tolgono da sé (accesso, esci, password)."""
    if g.get("rinnova_sessione") and SESSIONE_COOKIE not in "".join(resp.headers.getlist("Set-Cookie")):
        _metti_sessione(resp, g.chi)
    return resp


# ---------------------------------------------------------------------------
# Freno ai tentativi sbagliati, come nel Portale (LOGIN_MAX_FAIL 15, LOGIN_LOCK_MS 15 minuti): senza, da internet
# si potrebbero provare password a raffica. I contatori stanno nella RAM dell'istanza: su Vercel ogni istanza ha i
# suoi, quindi è un freno e non un muro; il muro lo fanno le password e lo scrypt (~50 ms a tentativo). Vale per
# l'accesso, per HTTP Basic e per la password attuale nel cambio password.
# Si conta due volte, con la stessa soglia e la stessa durata:
#   - per indirizzo IP: ferma chi prova tante password da un posto solo;
#   - per ACCOUNT (revisione di sicurezza del 14/12/2026): ferma chi prova la password di una persona cambiando IP
#     a ogni tentativo. Il blocco dell'account NON vale per i dispositivi da cui quella persona è già entrata
#     (cookie DISPOSITIVO_COOKIE, vedi _dispositivo_noto): altrimenti chiunque potrebbe tenere fuori una persona
#     sbagliando apposta la sua password. Dai dispositivi noti resta il freno per IP.
TENTATIVI_MAX = 15
BLOCCO_S = 15 * 60
# chiave -> {"n": falliti, "fino": blocco fino a (epoch), "ts": ultimo}; la chiave è l'IP oppure "conto:<account>"
_TENTATIVI: dict[str, dict] = {}
_TENTATIVI_LOCK = threading.Lock()
# Oltre questo numero di voci (qualcuno prova migliaia di nomi diversi) si buttano quelle senza blocco in corso.
_TENTATIVI_VOCI_MAX = 20000

# Cookie del dispositivo noto: "<username>:<scadenza>:<firma>", messo a ogni accesso riuscito dalla pagina. Dice
# solo «da questo browser quella persona è già entrata con la password giusta»: non fa entrare, esenta soltanto
# dal blocco dell'account. Firma HMAC con la chiave delle sessioni (quando la password principale cambia decadono
# anche questi: si rifanno al primo accesso). Path /api: non viaggia con le pagine e i file, solo con le chiamate.
DISPOSITIVO_COOKIE = "confronto_dispositivo"
DISPOSITIVO_S = 180 * 24 * 3600


def _firma_dispositivo(username: str, scadenza: int) -> str:
    return hmac.new(_chiave_sessione(), f"dispositivo|{username}|{scadenza}".encode("utf-8"), "sha256").hexdigest()


def _conto(accesso: str) -> tuple[str, str]:
    """(chiave del contatore, username) dell'account a cui punta quello che è stato scritto nel campo utente.
    Username ed email della stessa persona danno la stessa chiave. Un nome che non esiste ha anche lui la sua
    chiave (un'impronta del testo, username vuoto) e si blocca allo stesso modo: dalla risposta non si capisce
    quali account esistono."""
    if _utente_giusto(accesso):
        username = _UTENTE.strip().casefold()
        return "conto:" + username, username
    u = _utente_in_piu(accesso)
    if u is not None:
        return "conto:" + u["username"], u["username"]
    return "conto:?" + hashlib.sha256(accesso.strip().casefold().encode("utf-8")).hexdigest()[:32], ""


def _dispositivo_noto(username: str, ora: float | None = None) -> bool:
    """True se la richiesta porta il cookie del dispositivo noto di quell'account, firmato da noi e non scaduto."""
    valore = request.cookies.get(DISPOSITIVO_COOKIE, "")
    parti = valore.split(":") if username and len(valore) <= 200 else []
    if len(parti) != 3 or not parti[1].isdigit():
        return False
    adesso = ora if ora is not None else time.time()
    return (parti[0] == username and int(parti[1]) > adesso
            and hmac.compare_digest(parti[2], _firma_dispositivo(username, int(parti[1]))))


def _metti_dispositivo(resp: Response, chi: dict) -> Response:
    """Segna questo browser come dispositivo noto di chi è appena entrato (stessi attributi del cookie di sessione)."""
    username = chi["username"].strip().casefold() if chi["admin"] else chi["username"]
    scadenza = int(time.time()) + DISPOSITIVO_S
    resp.set_cookie(DISPOSITIVO_COOKIE, f"{username}:{scadenza}:{_firma_dispositivo(username, scadenza)}",
                    max_age=DISPOSITIVO_S, path="/api", httponly=True, samesite="Lax", secure=_cookie_sicuro())
    return resp


def _freno(ip: str, accesso: str) -> tuple[int, str]:
    """(secondi di blocco che restano, chiave dell'account) per chi prova a entrare come `accesso` da `ip`.
    Blocco dell'IP, oppure blocco dell'account se la richiesta non arriva da un dispositivo noto di quell'account.
    Con l'IP bloccato l'account non si guarda nemmeno (chiave vuota): niente lettura dell'elenco degli utenti per
    chi sta già tirando a indovinare."""
    restante = _blocco_restante(ip)
    if restante:
        return restante, ""
    conto, username = _conto(accesso)
    if not _dispositivo_noto(username):
        restante = _blocco_restante(conto)
    return restante, conto


def _ip_chiamante() -> str:
    """IP di chi chiama. Online lo dice Vercel in X-Forwarded-For (Vercel lo riscrive: chi chiama non può
    falsarlo); in locale si usa l'indirizzo della connessione, perché lì l'intestazione la scrive chiunque."""
    if ambiente.ONLINE:
        inoltrato = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        if inoltrato:
            return inoltrato[:64]
    return (request.remote_addr or "?")[:64]


def _blocco_restante(ip: str, ora: float | None = None) -> int:
    """Secondi di blocco che restano per questo IP, o per questa chiave "conto:..." (0 = può provare)."""
    adesso = ora if ora is not None else time.time()
    with _TENTATIVI_LOCK:
        voce = _TENTATIVI.get(ip)
        return max(0, int(voce["fino"] - adesso)) if voce else 0


def _nota_fallimento(ip: str, ora: float | None = None) -> None:
    """Un tentativo sbagliato in più; al quindicesimo scatta il blocco e il contatore riparte da zero."""
    adesso = ora if ora is not None else time.time()
    with _TENTATIVI_LOCK:
        # Pulizia delle voci vecchie: la RAM non cresce con gli IP che hanno sbagliato una volta e basta.
        for vecchio in [k for k, v in _TENTATIVI.items() if adesso - v["ts"] > BLOCCO_S and v["fino"] <= adesso]:
            del _TENTATIVI[vecchio]
        if len(_TENTATIVI) >= _TENTATIVI_VOCI_MAX:
            for vecchio in [k for k, v in _TENTATIVI.items() if v["fino"] <= adesso]:
                del _TENTATIVI[vecchio]
        voce = _TENTATIVI.setdefault(ip, {"n": 0, "fino": 0.0, "ts": adesso})
        voce["n"] += 1
        voce["ts"] = adesso
        if voce["n"] >= TENTATIVI_MAX:
            voce["fino"] = adesso + BLOCCO_S
            voce["n"] = 0


def _azzera_tentativi(ip: str) -> None:
    with _TENTATIVI_LOCK:
        _TENTATIVI.pop(ip, None)


def _risposta_bloccato(secondi: int):
    minuti = max(1, -(-secondi // 60))       # arrotondato per eccesso, come nel Portale
    return jsonify({"ok": False, "error": f"Troppi tentativi falliti. Riprova tra {minuti} "
                                          f"{'minuto' if minuti == 1 else 'minuti'}."}), 429


def _torna_sicuro(torna) -> str:
    """Dove mandare chi è appena entrato: solo un percorso di questo sito ("/", "/?job=..."). Un indirizzo di un
    altro sito ("https://...", "//altro.it", "/\\altro.it") diventa "/": altrimenti un link preparato ad arte
    potrebbe usare la nostra pagina di accesso per mandare la persona su un sito falso (open redirect)."""
    torna = str(torna or "/")
    if not torna.startswith("/") or torna.startswith("//") or "\\" in torna or len(torna) > 2000:
        return "/"
    if any(ord(c) < 32 for c in torna):
        return "/"
    parti = urlsplit(torna)
    if parti.scheme or parti.netloc or parti.path.startswith("/accesso") or parti.path.startswith("/api/"):
        return "/"
    return torna


def _togli_effimeri_scaduti() -> None:
    """Cancella i confronti degli utenti senza_storico le cui sessioni sono già finite (chiusi senza «Esci»).
    Si fa a ogni accesso e uscita e nel cron giornaliero: un errore dello store non deve impedire di entrare."""
    try:
        tolti = storico.togli_effimeri()
        if tolti:
            print(f"confronti di sessioni scadute cancellati: {len(tolti)}", flush=True)
    except Exception as exc:  # noqa: BLE001 - riprova il prossimo accesso o il cron
        print(f"pulizia dei confronti effimeri non riuscita: {exc}", flush=True)


# Percorsi che si aprono senza essere entrati: la pagina di accesso con i suoi file, l'icona e le rotte per
# entrare e uscire. Tutto il resto passa da _password_gate.
# /api/portale/utenti: la copia degli utenti consegnata dal Portale della suite; non c'è una persona che entra, a
# proteggerla è la firma del Portale (portale_online.apri_busta). /accesso/portale (ingresso col biglietto) è già
# pubblico come tutto /accesso/<...>.
_PERCORSI_PUBBLICI = {"/accesso", "/api/accesso", "/api/esci", "/favicon.ico", "/api/portale/utenti"}
# Cosa si può aprire mentre si deve ancora cambiare la password (deve_cambiare): la pagina del cambio e ciò che
# le serve. Il resto del programma risponde «prima scegli una password tua».
_PERCORSI_DURANTE_CAMBIO = {"/accesso/password", "/api/password", "/api/sessione"}


def _percorso_pubblico(percorso: str) -> bool:
    """True per i percorsi che si aprono senza essere entrati: _PERCORSI_PUBBLICI e i file della pagina di accesso
    (/accesso/<file>, tranne la pagina del cambio password). Revisione di sicurezza del 14/12/2026: il percorso deve
    essere già "pulito". Prima "/accesso/../js/app.js" cominciava con /accesso/ e passava, ma send_from_directory
    lo risolve in ui/js/app.js: si leggevano i file della pagina senza login (online lo ferma già la rete di
    Vercel, che normalizza i percorsi; in locale o dietro un altro proxy no)."""
    if percorso in _PERCORSI_PUBBLICI:
        return True
    if not percorso.startswith("/accesso/") or percorso == "/accesso/password":
        return False
    return "\\" not in percorso and posixpath.normpath(percorso) == percorso


def _da_un_altro_sito() -> bool:
    """True se una richiesta che cambia qualcosa (POST, PUT, DELETE) arriva da una pagina di un altro sito.
    Revisione di sicurezza del 14/12/2026, in più rispetto a SameSite=Lax del cookie (che copre solo chi è già
    entrato): senza, un sito qualunque poteva far mandare dal browser di una persona quindici accessi sbagliati a
    /api/accesso e farle scattare il blocco dei tentativi. I browser dicono da dove parte la richiesta in
    Sec-Fetch-Site (tutti quelli recenti) o in Origin; gli script (curl, strumenti/) non mandano né l'uno né
    l'altro e passano, perché lì non c'è un browser con una sessione da sfruttare."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return False
    provenienza = request.headers.get("Sec-Fetch-Site")
    if provenienza:
        return provenienza not in ("same-origin", "none")
    origine = request.headers.get("Origin")
    if not origine:
        return False
    # Browser vecchi, senza Sec-Fetch-Site: l'origine deve essere questo sito (X-Forwarded-Host: il nome con cui
    # il browser ci ha chiamati, se davanti c'è un proxy che cambia Host).
    return urlsplit(origine).netloc.lower() not in {request.host.lower(),
                                                    request.headers.get("X-Forwarded-Host", "").lower()}


@app.before_request
def _password_gate():
    if request.path == "/healthz":          # controllo di salute: niente dati
        return None
    if _da_un_altro_sito():
        return jsonify({"ok": False, "error": "Richiesta da un altro sito: rifiutata."}), 403
    if _e_il_cron():
        return None
    if not _login_configurato():
        if ambiente.ONLINE:
            return Response("Confronto Documenti online: manca CONFRONTO_PASSWORD nelle variabili del progetto.",
                            503)
        return None                          # prove in locale (127.0.0.1): come l'originale con il login spento
    if _percorso_pubblico(request.path):
        return None
    chi = _chi_dalla_sessione(request.cookies.get(SESSIONE_COOKIE))
    if chi is None:
        # HTTP Basic resta per gli script di chi amministra (curl, test, la pulizia a mano): solo l'utente
        # principale, con lo stesso freno ai tentativi. Gli altri utenti entrano dalla pagina, che dà la sessione
        # a cui sono legati i loro confronti. Il browser non propone la sua finestra: il 401 non ha WWW-Authenticate.
        auth = request.authorization
        if auth and auth.type == "basic":
            ip = _ip_chiamante()
            restante, conto = _freno(ip, (auth.username or "")[:200])
            if restante:
                return _risposta_bloccato(restante)
            if _utente_giusto(auth.username or "") and _password_giusta(auth.password or ""):
                g.chi = {**_chi_principale(), "scadenza": None, "sessione": None}
                return None
            _nota_fallimento(ip)
            _nota_fallimento(conto)
        # Non entrato. Chi apre una pagina va all'accesso e, una volta dentro, torna dov'era (es. /?job=<id> dallo
        # Storico); le chiamate dei programmi ricevono 401 in JSON, e ui/js/sessione.js porta la pagina all'accesso.
        if request.method == "GET" and not request.path.startswith("/api/"):
            destinazione = "/accesso"
            if request.path == "/" and request.query_string:
                destinazione += "?torna=" + quote(request.full_path, safe="")
            return redirect(destinazione, 302)
        return jsonify({"ok": False, "error": "Accesso scaduto o mancante: entra di nuovo.",
                        "accesso": "/accesso"}), 401
    g.chi = chi
    if not chi["senza_storico"] and chi["scadenza"] - time.time() < SESSIONE_S / 2:
        g.rinnova_sessione = True            # _rinnova_sessione mette il cookie nuovo sulla risposta
    if chi["deve_cambiare"] and request.path not in _PERCORSI_DURANTE_CAMBIO:
        if request.method == "GET" and not request.path.startswith("/api/"):
            return redirect("/accesso/password", 302)
        return jsonify({"ok": False, "error": "Prima di continuare scegli una password tua.",
                        "cambio_password": True, "accesso": "/accesso/password"}), 403
    return None


# Content Security Policy: l'app è interamente self-hosted (font, css, js locali),
# quindi 'self' basta. 'unsafe-inline' su style serve solo per gli attributi
# style="transition-delay" nel markup; img data: per le freccine SVG in CSS e le
# anteprime. Difesa in profondità contro XSS (il testo OCR è comunque escapato).
# ONLINE: connect-src apre https://vercel.com, dove il client di Vercel Blob (ui/js/vendor) manda i documenti.
_CSP = ("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; font-src 'self'; connect-src 'self' https://vercel.com; object-src 'none'; "
        # form-action (revisione di sicurezza del 14/12/2026): la pagina non ha moduli che spediscono altrove; se
        # in un punto dell'HTML finisse del markup non voluto, un modulo finto non potrebbe mandare dati fuori.
        "base-uri 'none'; frame-ancestors 'none'; form-action 'self'")


@app.after_request
def _security_headers(resp):
    resp.headers.setdefault("Content-Security-Policy", _CSP)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")   # niente MIME sniffing
    resp.headers.setdefault("X-Frame-Options", "DENY")             # anti-clickjacking (browser vecchi)
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    if request.path.startswith("/api/"):
        # Risultati, anteprime e report sono documenti riservati: né il browser né un proxy ne tengono copia
        # (revisione di sicurezza del 14/12/2026; conta soprattutto per gli utenti senza storico su un PC condiviso).
        resp.headers.setdefault("Cache-Control", "no-store")
    return resp

JOBS: dict[str, dict] = {}
PREVIEWS: dict[str, dict[str, bytes]] = {}  # job_id -> {"<pagina><a|b>[p]": jpeg}
JOBS_LOCK = threading.Lock()
# Confronti eseguiti insieme: gli altri aspettano in coda ("In coda...").
MAX_PARALLELI = max(1, int(os.environ.get("CONFRONTO_MAX_PARALLELI", "2")))
_SLOT_CONFRONTO = threading.BoundedSemaphore(MAX_PARALLELI)
MAX_JOBS_KEPT = 2   # job FINITI tenuti in RAM (sono comunque su disco)
PREVIEW_MAX_W = 1100

# ONLINE: tempo di un giro di /api/compare, contato dall'arrivo della richiesta. Vercel (piano Hobby) chiude la
# funzione a 300 s; 270 lasciano margine all'avvio a freddo e alla risposta. RISERVA_FINE_S è il tempo tenuto da
# parte per il calcolo delle differenze, il salvataggio nello storico e l'ultima riga: OCR e anteprime si
# fermano prima. Si possono cambiare dalle variabili del progetto (es. con un piano che concede di più).
BUDGET_S = float(os.environ.get("CONFRONTO_BUDGET_S", "270"))
RISERVA_FINE_S = float(os.environ.get("CONFRONTO_RISERVA_FINE_S", "35"))
# Ogni quanto lo streaming manda una riga anche se non è cambiato niente (OCR di una pagina lunga, verifica della
# firma che aspetta un ente di certificazione): una connessione muta troppo a lungo rischia di essere chiusa.
BATTITO_S = 8.0

# Stati di revisione di una differenza (revisione.js / PUT .../revisione).
_STATI_REVISIONE = {"vista": "vista", "ok": "accettata", "dubbio": "da chiarire"}

ALLOWED_EXTS = {".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp",
                ".webp", ".gif", ".docx", ".txt", ".md", ".csv",
                ".xlsx", ".xlsm",         # Excel (18/12/2026): un foglio = una pagina di testo, confronta_pdf._xlsx_text
                ".xls", ".xlsb", ".ods"}  # accettati per dire COSA fare (salvare come .xlsx) invece di «formato non supportato»
# Buste firmate col documento dentro: "contratto.pdf.p7m" (CAdES), "contratto.pdf.p7m.tsd" (RFC 5544: il .p7m, o
# il documento solo marcato, con la marca temporale accanto), "contratto.pdf.m7m" (messaggio MIME di Dike/ArubaSign
# col .p7m e la marca). Si accettano se dentro c'è un formato di ALLOWED_EXTS (o se il nome non lo dice: lo
# stabilisce il motore dal contenuto, dopo l'apertura). Stesso elenco di ESTENSIONI_BUSTA in shared/firma/busta.py.
EXT_BUSTE = (".p7m", ".tsd", ".m7m")
# Firma staccata: nel .p7s ci sono solo le firme, il documento firmato è un altro file. Il confronto prende UN file
# per lato e non ha dove mettere il secondo: si rifiuta subito dicendo cosa caricare al suo posto (stesso testo in
# ui/js/dropzones.js, che lo dice già quando si trascina il file).
EXT_STACCATA = ".p7s"
MSG_STACCATA = "Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF"
# Testa del file letta per riconoscere una busta anche senza estensione (DER, base64, MIME: vedi busta.py) e un PDF.
TESTA_BUSTA = 64 * 1024

# Codici lingua Tesseract validi: token minuscoli (es. ita, eng, chi_sim) uniti
# da '+'. Validare a monte evita che valori arbitrari dalla form finiscano nella
# riga di comando dell'OCR (difesa in profondità, la form ne offre già di fissi).
_LANG_RE = re.compile(r"^[a-z]{2,}(_[a-z]+)?(\+[a-z]{2,}(_[a-z]+)?)*$")


# --------------------------------------------------------------------------
# Validazione input dalla form (whitelist lato server)
# --------------------------------------------------------------------------

def _allowed_models() -> set[str]:
    """Motori OCR accettati: gli stessi esposti da /api/models."""
    engines = {"tesseract"}
    if PADDLE_WORKER.is_file() and _paddle_python() is not None:
        engines.add("paddle")
    return engines


def _clean_model(raw: str) -> str:
    """Riconduce il motore a uno consentito; sconosciuto -> 'tesseract'."""
    m = (raw or "").strip().lower()
    return m if m in _allowed_models() else "tesseract"


def _clean_lang(raw: str) -> str:
    """Valida il formato dei codici lingua; non valido -> 'ita+eng'."""
    lang = (raw or "").strip().lower()
    return lang if _LANG_RE.match(lang) else "ita+eng"


def _form_int(raw: str, default: int, lo: int, hi: int) -> int:
    """int robusto e limitato: input non numerico -> default, poi clamp [lo,hi]."""
    try:
        val = int(raw)
    except (TypeError, ValueError):
        val = default
    return max(lo, min(val, hi))


# --------------------------------------------------------------------------
# Anteprime e confronto visuale pixel
# --------------------------------------------------------------------------

def make_preview(png: bytes) -> Image.Image:
    """Anteprima ridotta di una pagina per la finestra di confronto visuale."""
    img = Image.open(io.BytesIO(png)).convert("RGB")
    if img.width > PREVIEW_MAX_W:
        ratio = PREVIEW_MAX_W / img.width
        img = img.resize((PREVIEW_MAX_W, int(img.height * ratio)),
                         Image.Resampling.LANCZOS)
    return img


def to_jpeg_bytes(img: Image.Image) -> bytes:
    """JPEG q85: ~5-10x più leggero del PNG per pagine scansionate."""
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def diff_boxes(img1: Image.Image, img2: Image.Image,
               tile: int = 18, thresh: int = 45, min_px: int = 25) -> list[dict]:
    """
    Confronto pixel tra due pagine: restituisce i riquadri (coordinate
    normalizzate 0-1) delle zone in cui le immagini differiscono.
    """
    if img2.size != img1.size:
        img2 = img2.resize(img1.size, Image.Resampling.LANCZOS)
    a = np.asarray(img1, dtype=np.int16)
    b = np.asarray(img2, dtype=np.int16)
    mask = (np.abs(a - b).sum(axis=2) // 3) > thresh

    h, w = mask.shape
    rows = (h + tile - 1) // tile
    cols = (w + tile - 1) // tile
    # somma per tile vettoriale: pad a multipli di tile, reshape 4D, sum
    padded = np.zeros((rows * tile, cols * tile), dtype=np.int32)
    padded[:h, :w] = mask
    tile_sums = padded.reshape(rows, tile, cols, tile).sum(axis=(1, 3))
    hot_np = tile_sums >= min_px
    hot = hot_np.tolist()

    # raggruppa i tile adiacenti in riquadri (BFS su griglia)
    boxes = []
    seen = [[False] * cols for _ in range(rows)]
    for r in range(rows):
        for c in range(cols):
            if not hot[r][c] or seen[r][c]:
                continue
            r0, r1, c0, c1 = r, r, c, c
            queue = deque([(r, c)])
            seen[r][c] = True
            while queue:
                cr, cc = queue.popleft()
                r0, r1 = min(r0, cr), max(r1, cr)
                c0, c1 = min(c0, cc), max(c1, cc)
                for dr in (-1, 0, 1):
                    for dc in (-1, 0, 1):
                        nr, nc = cr + dr, cc + dc
                        if (0 <= nr < rows and 0 <= nc < cols
                                and hot[nr][nc] and not seen[nr][nc]):
                            seen[nr][nc] = True
                            queue.append((nr, nc))
            pad = tile // 2
            x0 = max(0, c0 * tile - pad)
            y0 = max(0, r0 * tile - pad)
            x1 = min(w, (c1 + 1) * tile + pad)
            y1 = min(h, (r1 + 1) * tile + pad)
            boxes.append({"x": round(x0 / w, 4), "y": round(y0 / h, 4),
                          "w": round((x1 - x0) / w, 4), "h": round((y1 - y0) / h, 4)})
    return boxes


def prune_old_jobs():
    """Tiene in RAM solo gli ultimi MAX_JOBS_KEPT job finiti (anteprime
    incluse): quelli in coda o in corso restano sempre."""
    with JOBS_LOCK:
        # ONLINE: anche "continua" (giro finito, il resto lo fa un'altra richiesta, magari su un'altra istanza)
        finiti = [k for k, j in JOBS.items()
                  if j.get("status") in ("done", "error", "cancelled", "continua")]
        for k in finiti[:max(0, len(finiti) - MAX_JOBS_KEPT)]:
            JOBS.pop(k, None)
            PREVIEWS.pop(k, None)


def get_job(job_id: str) -> dict | None:
    """Copia del job: dalla RAM se c'è, altrimenti dallo storico su disco."""
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is not None:
            return dict(job)
    return storico.carica(job_id)


# --------------------------------------------------------------------------
# Job di confronto
# --------------------------------------------------------------------------

def update_job(job_id: str, **fields):
    with JOBS_LOCK:
        if job_id in JOBS:
            JOBS[job_id].update(fields)
        effimero = bool(JOBS.get(job_id, {}).get("effimero"))
    if "message" in fields:
        # Utenti senza storico: i messaggi possono contenere il nome dei documenti («Verifica della firma digitale
        # di ...», errori di apertura) e i log di Vercel restano per giorni. Di quei confronti nei log va solo lo
        # stato (revisione di sicurezza del 14/12/2026).
        testo = (fields.get("status") or "avanzamento") if effimero else fields["message"]
        print(f"[{job_id}] {testo}", flush=True)


def is_cancelled(job_id: str) -> bool:
    with JOBS_LOCK:
        return bool(JOBS.get(job_id, {}).get("cancel"))


def _scanned_page(doc, i: int) -> bool:
    """La pagina richiederà OCR (ha immagine e niente testo embedded utile)."""
    return doc.has_images and len(doc.embedded_text(i)) < MIN_EMBEDDED_CHARS


def _anteprime_pagina(doc, i: int, side: str, previews: dict[str, bytes]) -> Image.Image | None:
    """
    Genera le anteprime JPEG di UNA pagina (originale + 'vista OCR' per le
    scansioni) mettendole in previews, e restituisce l'immagine PIL per il
    confronto pixel. Pagina senza immagine (Word/testo) -> None.
    ONLINE: è il corpo del ciclo di _build_previews dell'originale, che qui
    va a pezzi: le anteprime di un documento lungo non stanno in un giro
    (vedi _fase_anteprime).
    """
    raw = doc.render_preview(i)
    if raw is None:
        return None
    pil = make_preview(raw)
    previews[f"{i + 1}{side}"] = to_jpeg_bytes(pil)
    if _scanned_page(doc, i):
        proc = preprocess_for_ocr(raw, upscale=False)
        previews[f"{i + 1}{side}p"] = to_jpeg_bytes(make_preview(proc))
    return pil


def _mappa_celle(testi: list[str]) -> list[dict[str, list[int]]] | None:
    """Per i documenti a tabella (Excel: celle separate da tabulazione, confronta_pdf._xlsx_text): per ogni
    pagina, {riga normalizzata: quante parole ha ogni cella}. None se nel documento non c'è nessuna tabulazione
    (non è una tabella). La chiave è la riga come la vede il confronto (normalize_lines: spazi singoli), così
    dalle righe del risultato si risale alle celle senza toccare il motore, che lavora sulle parole.
    Due righe uguali con le celle divise in modo diverso sulla stessa pagina: vale la prima (raro, e cambia
    solo come si incolonna quella riga nell'anteprima)."""
    if not any("\t" in t for t in testi):
        return None
    pagine = []
    for testo in testi:
        mappa: dict[str, list[int]] = {}
        for grezza in testo.splitlines():
            chiave = " ".join(grezza.split())
            if chiave:
                mappa.setdefault(chiave, [len(c.split()) for c in grezza.split("\t")])
        pagine.append(mappa)
    return pagine


def _metti_celle(results: list[dict], celle_a: list[dict] | None, celle_b: list[dict] | None) -> None:
    """Aggiunge alle righe del risultato come dividerle in celle: op["ca"] per il lato A, op["cb"] per il lato B
    = numero di parole di ogni cella (0 = cella vuota), presi da _mappa_celle. L'anteprima (ui/js/viewer.js) le
    usa per mostrare i fogli di Excel a griglia, celle incolonnate (richiesta del 18/12/2026).
    Una riga che non corrisponde a una riga intera del foglio (parole di due righe insieme, parola ricucita a
    fine riga) resta senza: l'anteprima la mostra su tutta la larghezza. Non cambia niente del confronto."""
    if not celle_a and not celle_b:
        return
    for p in results:
        for op in p.get("ops") or []:
            t = op.get("type")
            if t == "change":
                lati = {"a": " ".join(s["s"] for s in op.get("a") or []), "b": " ".join(s["s"] for s in op.get("b") or [])}
            else:
                testo = " ".join(str(op.get("text") or "").split())
                lati = {"a": testo if t != "add" else None, "b": testo if t != "del" else None}
            for lato, celle, pagina in (("a", celle_a, p.get("page_a")), ("b", celle_b, op.get("pb") or p.get("page_b"))):
                if not celle or not pagina or not lati[lato] or not (1 <= pagina <= len(celle)):
                    continue
                conti = celle[pagina - 1].get(lati[lato])
                if conti and len(conti) > 1:
                    op["c" + lato] = conti


def _posizioni(ops: list[dict], n_a: int, n_b: int):
    """Posizione verticale approssimata (0-1) di ogni riga sulle due pagine,
    per portare l'anteprima sul punto della differenza cliccata. Stima dalla
    posizione della riga nel testo, con i margini tipici di una pagina."""
    ia = ib = 0

    def y(i: int, n: int) -> float:
        return round(0.06 + 0.88 * (i + 0.5) / max(n, 1), 4)

    for op in ops:
        t = op["type"]
        if t in ("equal", "change"):
            op["ya"], op["yb"] = y(ia, n_a), y(ib, n_b)
            ia, ib = ia + 1, ib + 1
        elif t in ("del", "moved"):
            op["ya"], op["yb"] = y(ia, n_a), y(ib, n_b)
            ia += 1
        else:  # add
            op["ya"], op["yb"] = y(ia, n_a), y(ib, n_b)
            ib += 1


# --------------------------------------------------------------------------
# Documenti firmati digitalmente: buste .p7m / .tsd / .m7m e PDF firmati dentro (PAdES)
# --------------------------------------------------------------------------

def _e_busta_per_nome(nome: str) -> bool:
    """Vero se il nome finisce con l'estensione di una busta col documento dentro (.p7m, .tsd, .m7m)."""
    return (nome or "").lower().rstrip().endswith(EXT_BUSTE)


def _e_firma_staccata(nome: str) -> bool:
    """Vero per un .p7s (solo firme, senza il documento): il confronto lo rifiuta con MSG_STACCATA."""
    return (nome or "").lower().rstrip().endswith(EXT_STACCATA)


def _senza_busta(nome: str) -> str:
    """"offerta.pdf.p7m.p7m" → "offerta.pdf", "offerta.pdf.p7m.tsd" → "offerta.pdf" (buste annidate o marcate)."""
    base = Path(nome or "").name
    while _e_busta_per_nome(base):
        base = base.rstrip()[:-4]           # .p7m, .tsd e .m7m sono tutte di 4 caratteri
    return base


# Come si chiama, nei report, il modo in cui il documento è firmato. Il .p7m è il caso di sempre e resta senza
# etichetta (le righe dei report sono quelle di prima); gli altri si nominano perché chi legge sappia cosa ha
# davanti (la marca della .tsd/.m7m vale anche per le firme dentro, la firma PAdES sta nel PDF stesso).
# Stesse etichette in ui/js/render.js (FORMATI_FIRMA), per la scheda in pagina.
_FORMATI_FIRMA = {"tsd": "busta .tsd con marca temporale", "m7m": "busta .m7m con marca temporale",
                  "pades": "firma dentro il PDF"}


def _riassunto_firma(rapporto: dict) -> dict:
    """Il rapporto del motore ridotto a quello che serve a pagina, report e storico (niente dati superflui):
    esito della busta, riga di riepilogo, formato (p7m/tsd/m7m/pades), marche esterne (della busta .tsd/.m7m o del
    documento PDF) e, per ogni firmatario, chi è, ente, tipo, esito, motivi, note e date."""
    firme = []
    for f in rapporto.get("firme") or []:
        marca = f.get("marca_temporale") or {}
        firme.append({
            "firmatario": f.get("firmatario"), "codice_fiscale": f.get("codice_fiscale"),
            "organizzazione": f.get("organizzazione"), "ente": f.get("ente_certificatore"),
            "tipo": f.get("tipo"), "esito": f.get("esito"), "motivi": f.get("motivi") or [],
            # note = informazioni che non cambiano l'esito (PDF firmato di nuovo dopo, dati per la verifica nel
            # tempo aggiunti dopo la firma); i motivi invece spiegano perché l'esito non è "valida"
            "note": f.get("note") or [],
            "data_firma": f.get("data_firma_dichiarata"),
            "marca_temporale": marca.get("data") if marca.get("valida") else None,
            # la marca non è della firma ma della busta .tsd/.m7m o del documento PDF: vale anche per questa firma
            "marca_esterna": bool(marca.get("valida") and marca.get("esterna")),
            "certificato_valido_al": f.get("certificato_valido_al"),
        })
    marche = [{"data": m.get("data"), "esito": m.get("esito"), "ente": m.get("ente"), "motivo": m.get("motivo")}
              for m in rapporto.get("marche") or []]
    formato = rapporto.get("formato") or "p7m"      # motore di prima della voce 122: solo .p7m
    elenchi = rapporto.get("elenchi") or {}
    return {"esito": rapporto.get("esito"), "riepilogo": rapporto.get("riepilogo") or "",
            "livelli": rapporto.get("livelli") or 1, "formato": formato,
            # per un PDF firmato dentro il documento confrontato è il file stesso: niente "→ contenuto" in pagina
            "documento": None if formato == "pades" else rapporto.get("nome_contenuto"),
            "firme": firme, "marche": marche, "elenchi_del": elenchi.get("aggiornati_il"), "avviso": None}


def apri_busta(path: Path, nome: str, avvisa=None) -> tuple[Path, dict | None]:
    """Se il file caricato è una busta (.p7m, .tsd, .m7m) ne estrae il documento (accanto, nella stessa cartella
    temporanea) e rende (percorso del documento, riassunto della firma); un PDF firmato dentro (PAdES) torna com'è
    col riassunto; un file non firmato torna com'è con None. `avvisa(messaggio)`, facoltativo: per dire nel job
    che si sta verificando la firma (qualche secondo, di più se gli enti per la revoca rispondono piano).

    Una firma non valida NON blocca: il confronto si fa e la firma si segnala. Bloccano solo le buste che non si
    possono aprire (DocumentError con un messaggio per l'utente): motore non installato, busta rotta o con la
    firma staccata, contenuto in un formato che il confronto non legge, .p7s senza il documento. Se la sola
    verifica non riesce (rete, processo che non risponde) il documento si estrae senza verifica e la firma resta
    "da verificare". Per i PDF firmati dentro non blocca mai niente: il PDF si legge comunque (_firma_del_pdf)."""
    if _e_firma_staccata(nome):
        # di solito lo ferma già /api/compare (e la pagina, al trascinamento): qui per chi arriva al worker da altre vie
        raise DocumentError(f"«{nome}» — {MSG_STACCATA}.")
    with open(path, "rb") as fh:
        testa = fh.read(TESTA_BUSTA)
    if firma_busta is None:
        if _e_busta_per_nome(nome):
            # busta.py non importato: exe senza la cartella shared\firma accanto, o Docker fuori dalla suite
            raise DocumentError(f"«{nome}» è firmato digitalmente ({Path(nome.rstrip()).suffix.lower()}) ma questa "
                                "installazione non ha il componente della firma digitale: copiare la cartella "
                                "shared\\firma della suite accanto al programma (o indicarla con FIRMA_DIR) e "
                                "riavviarlo.")
        return path, None                   # anche un PDF firmato dentro: senza motore è un PDF qualunque
    if firma_busta.e_busta_firmata(testa, nome):
        return _apri_busta_col_documento(path, nome, avvisa)
    # PDF firmato dentro: la firma (/ByteRange) può stare ovunque nel file, di solito in fondo, quindi la testa non
    # basta e si legge tutto, ma solo per i PDF. getattr: un motore di prima della voce 122 (FIRMA_DIR verso
    # un'installazione vecchia) non ha e_pdf_firmato, e allora i PDF restano PDF qualunque come prima.
    e_pdf_firmato = getattr(firma_busta, "e_pdf_firmato", None)
    if e_pdf_firmato is not None and b"%PDF-" in testa[:1024]:
        dati = path.read_bytes()
        if e_pdf_firmato(dati):
            return path, _firma_del_pdf(dati, nome, avvisa)
    return path, None


def _apri_busta_col_documento(path: Path, nome: str, avvisa) -> tuple[Path, dict]:
    """Busta .p7m / .tsd / .m7m: estrae il documento accanto al file caricato e ne verifica la firma."""
    if avvisa:
        avvisa(f"Verifica della firma digitale di «{nome}»...")
    # per i messaggi: l'estensione vera, o .p7m se la busta è stata riconosciuta dal contenuto
    tipo = Path(nome.rstrip()).suffix.lower() if _e_busta_per_nome(nome) else ".p7m"
    dati = path.read_bytes()
    try:
        contenuto, nome_doc, rapporto = firma_busta.apri(dati, nome)
    except firma_busta.FirmaNonInstallata as exc:
        # il messaggio del client dice già cosa fare: "in installazione, riprovare fra qualche minuto" (la prima
        # busta avvia da sola installa.bat in disparte) oppure quale installa.bat lanciare a mano
        raise DocumentError(f"«{nome}» è firmato digitalmente ({tipo}) ma il componente della firma digitale non è "
                            f"pronto. {exc}") from None
    except firma_busta.BustaIllegibile as exc:
        raise DocumentError(f"«{nome}»: {exc}") from None
    except Exception as exc:                         # noqa: BLE001 - verifica fallita (rete, tempo scaduto)
        try:
            contenuto, nome_doc, rapporto = firma_busta.apri(dati, nome, verifica=False)
        except firma_busta.BustaIllegibile as exc2:
            raise DocumentError(f"«{nome}»: {exc2}") from None
        except Exception as exc2:                    # noqa: BLE001 - nemmeno l'estrazione: busta inservibile
            raise DocumentError(f"«{nome}»: busta firmata non apribile ({exc2}).") from None
        rapporto["esito"] = "da verificare"
        rapporto["riepilogo"] = f"Firma non verificata ({str(exc)[:120]}): " + (rapporto.get("riepilogo") or "")
    ext = Path(nome_doc).suffix.lower()
    if ext not in ALLOWED_EXTS:
        raise DocumentError(f"«{nome}» contiene un file {ext or 'senza estensione'} che il confronto non legge "
                            "(ammessi PDF, immagini, Word .docx, Excel .xlsx, testo).")
    estratto = path.with_name(f"{path.stem}_contenuto{ext}")
    estratto.write_bytes(contenuto)
    return estratto, _riassunto_firma(rapporto)


def _firma_del_pdf(dati: bytes, nome: str, avvisa) -> dict | None:
    """Riassunto della firma di un PDF firmato dentro (PAdES), None se il motore dice che non è firmato.

    Il PDF si confronta comunque, così com'è: qui un errore del motore non blocca mai il confronto (al contrario
    delle buste, dove senza motore il documento non si potrebbe nemmeno estrarre). Verifica non riuscita (rete,
    tempo scaduto): si rilegge senza verifica per avere almeno i firmatari, "da verificare". Motore non pronto,
    PDF che il motore non legge o altro errore: la scheda dice solo che il PDF è firmato e perché la firma non è
    stata letta (_firma_non_letta), senza firmatari."""
    if avvisa:
        avvisa(f"Verifica della firma digitale di «{nome}»...")
    try:
        _, _, rapporto = firma_busta.apri(dati, nome)
    except (firma_busta.FirmaNonInstallata, firma_busta.BustaIllegibile) as exc:
        return _firma_non_letta(exc)
    except Exception as exc:                         # noqa: BLE001 - verifica fallita (rete, tempo scaduto)
        try:
            _, _, rapporto = firma_busta.apri(dati, nome, verifica=False)
        except Exception:                            # noqa: BLE001 - nemmeno la lettura: si confronta senza
            return _firma_non_letta(exc)
        rapporto["esito"] = "da verificare"
        rapporto["riepilogo"] = f"Firma non verificata ({str(exc)[:120]}): " + (rapporto.get("riepilogo") or "")
    if not rapporto.get("firmato"):
        return None                                  # /ByteRange c'era ma nessuna firma leggibile: PDF qualunque
    return _riassunto_firma(rapporto)


def _firma_non_letta(exc: Exception) -> dict:
    """Riassunto di un PDF firmato dentro la cui firma il motore non ha potuto leggere: niente firmatari, esito
    None ("Firma non verificata" in pagina), il motivo in `avviso` (scheda in pagina) e nel riepilogo (report)."""
    motivo = str(exc)[:300] or exc.__class__.__name__
    return {"esito": None, "riepilogo": f"PDF firmato digitalmente, firma non verificata: {motivo}",
            "livelli": 1, "formato": "pades", "documento": None, "firme": [], "marche": [], "elenchi_del": None,
            "avviso": f"Firma non letta: {motivo}"}


def _chi_firma(firma: dict) -> set[str]:
    """Firmatari di una busta, per riconoscerli fra A e B: codice fiscale se c'è, altrimenti il nome."""
    return {(f.get("codice_fiscale") or f.get("firmatario") or "?").upper() for f in firma.get("firme") or []}


def nota_firme(firma_a: dict | None, firma_b: dict | None) -> str | None:
    """Una frase che mette a confronto le firme dei due documenti (None se nessuno dei due è firmato)."""
    if not firma_a and not firma_b:
        return None
    if firma_a and not firma_b:
        return f"Solo A è firmato digitalmente (firma {firma_a['esito'] or 'non verificata'}); B non è firmato."
    if firma_b and not firma_a:
        return f"Solo B è firmato digitalmente (firma {firma_b['esito'] or 'non verificata'}); A non è firmato."
    nomi = lambda f: ", ".join(x.get("firmatario") or "?" for x in f["firme"]) or "?"   # noqa: E731
    if not (firma_a.get("firme") and firma_b.get("firme")):
        # uno dei due senza firmatari letti (PDF firmato dentro che il motore non ha potuto leggere, busta senza
        # firmatari): due insiemi vuoti non vogliono dire "stessi firmatari"
        frase = "A e B firmati digitalmente (firmatari non confrontabili: di uno dei due non sono stati letti)"
    elif _chi_firma(firma_a) == _chi_firma(firma_b):
        frase = f"A e B firmati digitalmente dagli stessi firmatari ({nomi(firma_a)})"
    else:
        frase = f"Firmatari diversi: A da {nomi(firma_a)}, B da {nomi(firma_b)}"
    if firma_a["esito"] != firma_b["esito"]:
        frase += f"; firma di A {firma_a['esito'] or 'non verificata'}, di B {firma_b['esito'] or 'non verificata'}"
    return frase + "."


def _righe_firme(job: dict) -> list[str]:
    """Righe "firma digitale" per i report scaricabili (Word, PDF, Excel): una per documento firmato + la nota."""
    righe = []
    for lato in ("a", "b"):
        f = job.get(f"firma_{lato}")
        if f:
            # "Firma digitale A (firma dentro il PDF): …": il formato solo se non è il solito .p7m (vedi _FORMATI_FIRMA)
            etichetta = _FORMATI_FIRMA.get(f.get("formato"))
            formato = f" ({etichetta})" if etichetta else ""
            righe.append(f"Firma digitale {lato.upper()}{formato}: {f.get('riepilogo') or f.get('esito') or ''}")
    if job.get("firma_nota"):
        righe.append(job["firma_nota"])
    return righe


# ONLINE, utenti senza storico (dal 14/12/2026): nomi delle letture OCR messe nella cache di questa istanza da ogni
# giro di un confronto effimero. run_compare lavora su una sua copia dello stato, quindi i nomi passano da qui;
# _lavora li cancella da <DATI>/.ocr_cache a fine giro. Il giro dopo, se serve, le rimette dallo stato del browser.
_LETTURE_GIRO: dict[str, set[str]] = {}


def _ricorda_letture(job_id: str, letture: dict) -> None:
    with JOBS_LOCK:
        if JOBS.get(job_id, {}).get("effimero"):
            _LETTURE_GIRO.setdefault(job_id, set()).update(letture.keys())


class _FineGiro(Exception):
    """ONLINE: il giro ha esaurito il suo tempo (BUDGET_S) prima di finire il confronto. Non è un errore: il job
    passa a "continua" con lo stato raggiunto e il browser rilancia il giro dopo da lì."""


def _stato_pulito(grezzo) -> dict:
    """ONLINE: lo stato che il browser rimanda a ogni giro (vedi ui/js/carica.js), ripulito: solo i campi
    previsti, con i tipi giusti e limiti ragionevoli. Il browser lo tiene solo fra un giro e l'altro e lo
    rimanda così com'era; qui non ci si fida comunque di un invio artefatto.

      ocr    {nome file della cache OCR: testo} pagine già lette (confronta_pdf.letture_in_cache)
      fatte  quante coppie di pagine hanno già le anteprime (salvate nello store, zip "parti")
      boxes  {indice coppia: riquadri del confronto pixel} delle coppie fatte
      parti  quanti zip di anteprime sono già nello store per questo confronto
      creato data e ora del primo giro (quella che resta nello storico)
      gia_in_cache  nomi delle letture che erano in cache prima del confronto (per la fonte "cache")
    """
    s = grezzo if isinstance(grezzo, dict) else {}
    boxes = {}
    boxes_grezzi = s.get("boxes") if isinstance(s.get("boxes"), dict) else {}
    for k, v in boxes_grezzi.items():
        if str(k).isdigit() and isinstance(v, list):
            boxes[str(int(k))] = [{c: float(b[c]) for c in ("x", "y", "w", "h")}
                                  for b in v[:500] if isinstance(b, dict)
                                  and all(isinstance(b.get(c), (int, float)) for c in ("x", "y", "w", "h"))]
    creato = s.get("creato") if isinstance(s.get("creato"), str) and len(s.get("creato")) <= 25 else None
    return {
        "ocr": s.get("ocr") if isinstance(s.get("ocr"), dict) else {},
        "fatte": max(0, int(s["fatte"])) if isinstance(s.get("fatte"), int) else 0,
        "boxes": boxes,
        "parti": min(1000, max(0, int(s["parti"]))) if isinstance(s.get("parti"), int) else 0,
        "creato": creato or datetime.now().isoformat(timespec="seconds"),
        "gia_in_cache": {n for n in (s.get("gia_in_cache") or []) if isinstance(n, str)}
        if isinstance(s.get("gia_in_cache"), list) else set(),
    }


def _stato_da_mandare(stato: dict) -> dict:
    """ONLINE: lo stato com'è da mandare al browser (JSON: l'insieme gia_in_cache diventa una lista)."""
    return {**stato, "gia_in_cache": sorted(stato["gia_in_cache"])}


def _sigillo_stato(job_id: str, username: str, legame: str, stato: dict) -> str:
    """ONLINE: firma (HMAC-SHA256 con _chiave_sessione) dello stato che un giro manda al browser, da ricontrollare
    quando il browser lo rimanda per il giro dopo. `stato` è quello ripulito da _stato_pulito.

    Revisione di sicurezza del 14/12/2026. Lo stato passa dal browser, quindi senza firma chi è entrato poteva:
      - scrivere letture OCR inventate nella cache dell'istanza (semina_cache): la cache è comune a tutti gli
        utenti, e chi dopo confrontava lo stesso documento sulla stessa istanza riceveva quel testo falso al posto
        dell'OCR vero (una clausola cambiata che non risulta);
      - continuare un confronto non suo conoscendone l'id, o far passare per «continuazione» un confronto nuovo.
    La firma lega lo stato al confronto (job_id), a chi lo fa (username) e, per gli utenti senza storico, alla
    sessione (`legame`, "" per gli altri la cui sessione si rinnova): uno stato di un'altra persona, di un altro
    confronto, di una sessione chiusa o ritoccato non passa. Delle letture OCR si firma l'impronta SHA-256 del
    testo; i riquadri del confronto pixel (boxes) restano fuori: sono numeri con la virgola che il browser può
    riscrivere in un altro modo, e chi li ritocca cambia solo il proprio risultato."""
    letture = sorted((nome, hashlib.sha256(testo.encode("utf-8", "surrogatepass")).hexdigest())
                     for nome, testo in stato["ocr"].items() if isinstance(nome, str) and isinstance(testo, str))
    corpo = json.dumps([job_id, username, legame, stato["fatte"], stato["parti"], stato["creato"],
                        sorted(stato["gia_in_cache"]), letture], separators=(",", ":"))
    return hmac.new(_chiave_sessione(), b"giro\0" + corpo.encode("utf-8"), "sha256").hexdigest()


def run_compare_in_coda(job_id: str, path1: Path, path2: Path, *args, stato: dict, fine: float):
    """Aspetta uno slot libero (MAX_PARALLELI) e poi esegue run_compare.
    Annullato mentre è in coda: niente lavoro, file caricati cancellati.
    ONLINE: anche l'attesa consuma il tempo del giro (fine = istante monotonic oltre cui il giro chiude); se
    finisce in coda il giro chiude con "continua" e lo stato di prima, e il giro dopo riprova."""
    while not _SLOT_CONFRONTO.acquire(timeout=1):
        if is_cancelled(job_id):
            update_job(job_id, status="cancelled", message="Confronto annullato.")
            for p in (path1, path2):
                p.unlink(missing_ok=True)
            return
        if time.monotonic() > fine - RISERVA_FINE_S:
            update_job(job_id, status="continua", stato=_stato_da_mandare(_stato_pulito(stato)),
                       message="In coda: si riprova...")
            return
    try:
        run_compare(job_id, path1, path2, *args, stato=stato, fine=fine)
    finally:
        _SLOT_CONFRONTO.release()


def run_compare(job_id: str, path1: Path, path2: Path, name1: str, name2: str,
                model: str, dpi: int, lang: str, tolerant: bool,
                preprocess: bool, ignore_raw: list[str], ripetute: bool = True,
                solo_testo: bool = True,
                *, stato: dict | None = None, fine: float | None = None):
    """Worker del confronto, eseguito in un thread separato (vedi /api/compare).

    Non ritorna niente: comunica solo aggiornando il job via update_job()
    (status: rendering -> ocr -> done|error|cancelled), che il front-end legge in
    polling. Fasi: apri documenti -> anteprime -> OCR/estrazione testo ->
    allineamento pagine -> diff per riga/parola -> salva i risultati nel job.

    ONLINE: le fasi sono in un altro ordine e riprendibili, perché un giro dura al massimo BUDGET_S:
      1. apri documenti (e buste firmate) — a ogni giro, i documenti si riprendono dallo store;
      2. OCR delle pagine scansionate — le pagine lette nei giri prima arrivano in stato["ocr"] e tornano in
         cache (semina_cache), si leggono solo le altre; a tempo scaduto: status "continua";
      3. allineamento pagine (veloce, si rifà a ogni giro: con gli stessi testi viene uguale);
      4. anteprime e confronto pixel, coppia per coppia, dalla stato["fatte"]: ogni giro salva le sue in un zip
         dello store (storico.salva_parte) e passa i riquadri in stato["boxes"]; a tempo scaduto: "continua";
      5. differenze, riepilogo e salvataggio: come l'originale, con le anteprime già nello store.
    Lo stato aggiornato per il giro dopo va nel job (campo "stato"), che /api/compare manda al browser.
    `fine` = istante (time.monotonic) oltre cui il giro deve aver chiuso.

    `solo_testo` (opzione «Solo il testo», accesa di suo): i due documenti possono venire da fonti diverse e avere
    un'altra impaginazione (righe a capo altrove, pagine che finiscono in un altro punto, un .docx contro il suo
    PDF). Il confronto si fa allora sulle parole in fila di tutto il documento (solo_testo.confronta) e conta solo
    il testo; il risultato torna comunque una voce per pagina di A, con le stesse ops. Cambia questo:
      - fase 3: le pagine non si allineano per somiglianza, si accoppiano per numero (1 con 1, 2 con 2) solo per
        fare le anteprime di tutte; a quale pagina di B corrisponde ogni riga lo dice il confronto (op["pb"]);
      - niente pagine "missing": una pagina tolta o aggiunta è testo tolto o aggiunto, riga per riga;
      - i riquadri del confronto delle immagini valgono solo dove le due pagine hanno la stessa forma.
    Spenta, il confronto è quello dell'originale: riga per riga dentro coppie di pagine allineate.
    """
    stato = _stato_pulito(stato)
    fine = fine if fine is not None else time.monotonic() + 365 * 86400   # senza limite (prove in locale)
    scadenza = fine - RISERVA_FINE_S
    doc1 = doc2 = None
    estratti: list[Path] = []          # documenti tirati fuori dalle buste .p7m/.tsd/.m7m: da cancellare a fine job
    try:
        ignore = compile_ignore(ignore_raw)

        update_job(job_id, status="rendering", message="Apertura documenti...")
        try:
            # Documenti firmati (buste .p7m/.tsd/.m7m, PDF firmati dentro): prima si apre la busta e si verifica
            # la firma, poi si confronta il documento contenuto come qualunque altro. firma_a/firma_b restano nel
            # job (e nello storico). Il messaggio "Verifica della firma..." lo mette apri_busta solo se il file è
            # davvero firmato: un PDF firmato dentro non lo si riconosce dal nome.
            firme, documenti = {}, {"a": path1, "b": path2}
            for lato, nome in (("a", name1), ("b", name2)):
                nuovo, firme[lato] = apri_busta(documenti[lato], nome,
                                                avvisa=lambda m: update_job(job_id, message=m))
                if nuovo != documenti[lato]:
                    estratti.append(nuovo)
                    documenti[lato] = nuovo
            firma_nota = nota_firme(firme["a"], firme["b"])
            update_job(job_id, firma_a=firme["a"], firma_b=firme["b"], firma_nota=firma_nota)
            doc1 = open_document(documenti["a"])
            doc2 = open_document(documenti["b"])
        except DocumentError as exc:
            update_job(job_id, status="error", message=str(exc))
            return

        if is_cancelled(job_id):
            raise OcrCancelled()

        # --- fase 2: OCR. Le pagine lette nei giri prima tornano in cache; la barra conta tutte le pagine
        # scansionate, così l'avanzamento continua da un giro all'altro invece di ripartire da zero.
        seminate = semina_cache(stato["ocr"])
        # pagine che erano già nella cache di questa istanza prima del confronto (stessi file confrontati da
        # poco): per l'originale sono "cache"; quelle lette nei giri prima di questo confronto restano "ocr"
        for d in (doc1, doc2):
            for i in range(d.count):
                if _needs_ocr(d, i):
                    nome = nome_cache(d, i, dpi, model, lang, preprocess)
                    if nome not in seminate and (CACHE_DIR / f"{nome}.txt").is_file():
                        stato["gia_in_cache"].add(nome)
        tot_scansionate = sum(1 for d in (doc1, doc2) for i in range(d.count) if _needs_ocr(d, i))
        da_leggere = (ocr_needed_count(doc1, model, dpi, lang, preprocess)
                      + ocr_needed_count(doc2, model, dpi, lang, preprocess))
        gia_lette = tot_scansionate - da_leggere
        update_job(job_id, total_pages=tot_scansionate, current_page=gia_lette,
                   pages_a=doc1.count, pages_b=doc2.count, status="ocr",
                   message=("Lettura testo embedded..." if da_leggere == 0
                            else f"OCR di {da_leggere} pagina/e scansionate..."))
        progress_state = {"done": 0}

        def prog(_done, _total):
            progress_state["done"] += 1
            update_job(job_id, current_page=gia_lette + progress_state["done"],
                       message=f"OCR: pagina {gia_lette + progress_state['done']} di {tot_scansionate}...")

        def basta_ocr() -> bool:
            # tempo scaduto conta solo dopo almeno una pagina letta in questo giro: ogni giro fa un passo avanti
            # anche se l'apertura (verifica della firma, documenti grossi) si è mangiata quasi tutto il tempo
            return is_cancelled(job_id) or (time.monotonic() > scadenza and progress_state["done"] > 0)

        common = dict(timeout=600, dpi=dpi, lang=lang,
                      preprocess=preprocess, progress=prog, cancel=basta_ocr)
        try:
            texts1, src1 = collect_texts(doc1, model, **common)
            texts2, src2 = collect_texts(doc2, model, **common)
        except OcrCancelled:
            if is_cancelled(job_id):
                raise
            stato["ocr"] = {**letture_in_cache(doc1, model, dpi, lang, preprocess),
                            **letture_in_cache(doc2, model, dpi, lang, preprocess)}
            _ricorda_letture(job_id, stato["ocr"])
            raise _FineGiro() from None
        # pagine lette: da qui in poi lo stato le porta con sé (servono a ogni giro per rifare l'allineamento)
        stato["ocr"] = {**letture_in_cache(doc1, model, dpi, lang, preprocess),
                        **letture_in_cache(doc2, model, dpi, lang, preprocess)}
        _ricorda_letture(job_id, stato["ocr"])
        # fonte come nell'originale, che legge tutto in un colpo: "cache" solo per le pagine già in cache prima
        # del confronto, "ocr" per quelle lette in questo confronto anche se in un giro precedente
        for d, src in ((doc1, src1), (doc2, src2)):
            for i, fonte in enumerate(src):
                if fonte == "cache" and nome_cache(d, i, dpi, model, lang, preprocess) not in stato["gia_in_cache"]:
                    src[i] = "ocr"

        if solo_testo:
            # Coppie per numero di pagina: servono solo a fare l'anteprima di OGNI pagina dei due documenti (e i
            # riquadri delle immagini, usati più sotto dove le due pagine hanno la stessa forma). Sono le stesse
            # a ogni giro senza rifare il confronto, che si fa una volta sola a fine lavoro.
            pairs = [(i if i < doc1.count else None, i if i < doc2.count else None)
                     for i in range(max(doc1.count, doc2.count))]
        else:
            pairs = align_pages(texts1, texts2, tolerant=tolerant)

        # --- fase 4: anteprime e confronto pixel, a pezzi
        if stato["fatte"] < len(pairs):
            _fase_anteprime(job_id, doc1, doc2, pairs, stato, scadenza)

        update_job(job_id, message="Allineamento pagine e calcolo differenze...")

        # righe di ogni pagina dopo i filtri "ignora" dell'utente
        righe1 = [apply_ignore(normalize_lines(t), ignore) for t in texts1]
        righe2 = [apply_ignore(normalize_lines(t), ignore) for t in texts2]

        results = []
        diff_count = 0
        uncertain_count = 0   # pagine con sole differenze "incerte" (probabile rumore OCR)
        visual_count = 0      # pagine con testo uguale ma grafica diversa (PDF nativi)
        ripetute_tolte = 0
        # Intestazioni e piè di pagina esistono sui fogli stampati. Se NESSUNO dei due documenti ha pagine vere
        # (Excel contro Excel, testo contro testo) non c'è niente da togliere, e le prime righe uguali di ogni
        # foglio di Excel (le intestazioni delle colonne, le prime voci) sono dati (18/12/2026).
        ripetute = ripetute and (doc1.has_images or doc2.has_images)
        riepilogo = []        # numeri e date cambiati, per il riquadro in cima al report
        forma_diversa = False  # solo testo: almeno una pagina impaginata in un altro modo nei due documenti

        # --- confronto sul solo testo: una voce per pagina di A, il confronto è già fatto su tutto il documento
        if solo_testo:
            esito = confronto_testo.confronta(
                righe1, righe2, tolerant=tolerant, ripetute=ripetute,
                # numeri degli elenchi automatici di Word: nel .docx non sono testo, nel suo PDF sì
                numerazione_auto=any(d.name.lower().endswith(".docx") for d in (doc1, doc2)))
            ripetute_tolte = esito["tolte"]
            for idx_a, pagina in enumerate(esito["pagine"]):
                if is_cancelled(job_id):
                    raise OcrCancelled()
                ops = pagina["ops"]
                idx_b = min(pagina["pagina_b"], doc2.count) - 1
                has_diff = any(op["type"] not in ("equal", "moved") and not op.get("incerta") for op in ops)
                only_uncertain = not has_diff and any(op.get("incerta") for op in ops)
                # I riquadri delle immagini sono quelli della coppia per numero (idx_a con idx_a, _fase_anteprime):
                # valgono solo se il testo di questa pagina sta davvero sulla pagina di B con lo stesso numero e
                # con le stesse righe. Altrimenti ogni riga è in un altro punto e i riquadri coprirebbero tutto.
                stessa_forma = pagina["stessa_forma"] and idx_b == idx_a
                forma_diversa = forma_diversa or (bool(ops) and not stessa_forma)
                boxes = stato["boxes"].get(str(idx_a), []) if stessa_forma else []
                fonte_a = src1[idx_a] if idx_a < len(src1) else None
                fonte_b = src2[idx_b] if 0 <= idx_b < len(src2) else None
                only_visual = (not has_diff and not only_uncertain and bool(boxes)
                               and fonte_a == fonte_b == "testo")
                diff_count += has_diff
                uncertain_count += only_uncertain
                visual_count += only_visual
                label_pag = f"{idx_a + 1}" if idx_a == idx_b else f"{idx_a + 1}↔{idx_b + 1}"
                riepilogo += [dict(n, pagina=label_pag, risultato=len(results)) for n in numeri_cambiati(ops)]
                results.append({
                    "page_a": idx_a + 1, "page_b": idx_b + 1,
                    "status": ("diff" if has_diff else
                               "uncertain" if only_uncertain else
                               "visual" if only_visual else "equal"),
                    "ops": ops, "boxes": boxes,
                    "source_a": fonte_a, "source_b": fonte_b,
                    "text_a": texts1[idx_a] if idx_a < len(texts1) else "",
                    "text_b": texts2[idx_b] if 0 <= idx_b < len(texts2) else "",
                    # dice a pagina e report che page_b è solo la pagina di B dove COMINCIA il testo di questa
                    # pagina di A: la pagina giusta di ogni riga è op["pb"], e il lato B si legge dalle ops
                    "solo_testo": True,
                })
                print(f"[{job_id}]   pagina {label_pag}: "
                      f"{'DIFFERENZE' if has_diff else 'incerte' if only_uncertain else 'identica'}", flush=True)

        # --- confronto dell'originale: riga per riga dentro le coppie di pagine allineate
        chiavi = righe_ripetute(righe1, righe2) if ripetute and not solo_testo else set()
        for n_coppia, (idx_a, idx_b) in enumerate([] if solo_testo else pairs):
            if is_cancelled(job_id):
                raise OcrCancelled()

            if idx_a is None or idx_b is None:
                only_in = name2 if idx_a is None else name1
                results.append({
                    "page_a": None if idx_a is None else idx_a + 1,
                    "page_b": None if idx_b is None else idx_b + 1,
                    "status": "missing", "only_in": only_in,
                    "ops": [], "boxes": [],
                    "source_a": None if idx_a is None else src1[idx_a],
                    "source_b": None if idx_b is None else src2[idx_b],
                    "text_a": None if idx_a is None else texts1[idx_a],
                    "text_b": None if idx_b is None else texts2[idx_b],
                })
                diff_count += 1
                continue

            lines1, tolte1 = togli_ripetute(righe1[idx_a], chiavi)
            lines2, tolte2 = togli_ripetute(righe2[idx_b], chiavi)
            ripetute_tolte += tolte1 + tolte2
            ops = line_ops(lines1, lines2, tolerant=tolerant)
            _posizioni(ops, len(lines1), len(lines2))
            has_diff = any(op["type"] not in ("equal", "moved") and not op.get("incerta")
                           for op in ops)
            only_uncertain = not has_diff and any(op.get("incerta") for op in ops)

            # ONLINE: i riquadri li ha calcolati _fase_anteprime (anche in un giro prima), con le stesse immagini
            boxes = stato["boxes"].get(str(n_coppia), [])
            # Testo uguale ma immagine diversa: timbro, firma, disegno. Solo con
            # testo embedded da entrambe le parti: sulle scansioni i pixel
            # differiscono sempre un po' e sarebbe solo rumore.
            only_visual = (not has_diff and not only_uncertain and bool(boxes)
                           and src1[idx_a] == src2[idx_b] == "testo")
            if has_diff:
                diff_count += 1
            elif only_uncertain:
                uncertain_count += 1
            elif only_visual:
                visual_count += 1

            numeri = numeri_cambiati(ops)
            label_pag = (f"{idx_a + 1}" if idx_a == idx_b else f"{idx_a + 1}↔{idx_b + 1}")
            riepilogo += [dict(n, pagina=label_pag, risultato=len(results)) for n in numeri]
            results.append({
                "page_a": idx_a + 1, "page_b": idx_b + 1,
                "status": ("diff" if has_diff else
                           "uncertain" if only_uncertain else
                           "visual" if only_visual else "equal"),
                "ops": ops, "boxes": boxes,
                "source_a": src1[idx_a], "source_b": src2[idx_b],
                "text_a": texts1[idx_a], "text_b": texts2[idx_b],
            })
            label = (f"pagina {idx_a + 1}" if idx_a == idx_b
                     else f"pagina {idx_a + 1}<->{idx_b + 1}")
            print(f"[{job_id}]   {label}: "
                  f"{'DIFFERENZE' if has_diff else 'incerte' if only_uncertain else 'identica'}",
                  flush=True)

        message = ("Nessuna differenza rilevata." if diff_count == 0
                   else f"Differenze in {diff_count} pagina/e.")
        if uncertain_count:
            message += (f" {uncertain_count} pagina/e con sole differenze incerte"
                        " (probabili errori di lettura).")
        if visual_count:
            message += (f" {visual_count} pagina/e con testo uguale ma grafica diversa"
                        " (timbri, firme, disegni).")
        if forma_diversa:
            message += " I due documenti sono impaginati in modo diverso: confrontato solo il testo."
        if ripetute_tolte:
            message += f" Ignorate {ripetute_tolte} righe di intestazione/piè di pagina ripetute."
        if firma_nota:                  # anche nel riassunto dello storico, non solo nel riquadro delle firme
            message += f" {firma_nota}"
        # fogli di Excel: come dividere ogni riga in celle, per l'anteprima a griglia
        _metti_celle(results, _mappa_celle(texts1), _mappa_celle(texts2))
        update_job(job_id, results=results, diff_count=diff_count,
                   uncertain_count=uncertain_count, visual_count=visual_count,
                   riepilogo=riepilogo, message=message, creato=stato["creato"],
                   # documenti senza immagine delle pagine (Word, Excel, testo): l'anteprima (ui/js/viewer.js) ne
                   # mostra il testo invece di chiedere un'immagine che non c'è (18/12/2026)
                   testo_a=not doc1.has_images, testo_b=not doc2.has_images,
                   total_pages=tot_scansionate, current_page=tot_scansionate)
        with JOBS_LOCK:
            snap = {k: v for k, v in JOBS.get(job_id, {}).items() if k != "stato"}
        snap["status"] = "done"
        # ONLINE: lo storico sta nello store ed è l'unico modo di riaprire il confronto (report, anteprime,
        # revisione): se il salvataggio non riesce il confronto non si dà per fatto, a differenza dell'originale
        # dove il disco pieno lasciava comunque il risultato in RAM, sulla stessa macchina.
        try:
            storico.salva(job_id, snap, nuovo=True)
        except Exception as exc:  # noqa: BLE001 - store non raggiungibile, quota esaurita
            print(f"[{job_id}] storico non salvato: {exc}", flush=True)
            update_job(job_id, status="error",
                       message=f"Confronto fatto ma non salvato nello storico ({str(exc)[:200]}): riprovare.")
            return
        update_job(job_id, status="done")
        prune_old_jobs()
    except _FineGiro:
        update_job(job_id, status="continua", stato=_stato_da_mandare(stato),
                   message="Il confronto continua: documento lungo, si riparte da dove si era arrivati...")
    except OcrCancelled:
        update_job(job_id, status="cancelled", message="Confronto annullato.")
    except Exception as exc:  # pragma: no cover
        update_job(job_id, status="error", message=f"Errore: {exc}")
    finally:
        for d in (doc1, doc2):
            try:
                if d is not None:
                    d.close()
            except Exception:
                pass
        # ONLINE: solo i documenti estratti dalle buste. path1/path2 sono le copie su /tmp dei documenti caricati
        # (_procura): servono ai giri dopo se capitano su questa istanza; le toglie _lavora a confronto finito.
        for p in estratti:
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pass


def _fase_anteprime(job_id: str, doc1, doc2, pairs: list, stato: dict, scadenza: float):
    """ONLINE, fase 4 di run_compare: anteprime JPEG e confronto pixel coppia per coppia, da stato["fatte"].

    Le anteprime del giro vanno in UN zip nello store (storico.salva_parte, parte numero stato["parti"]), i
    riquadri in stato["boxes"]. Si ferma alla scadenza (dopo almeno una coppia, perché ogni giro avanzi) e allora
    solleva _FineGiro. Le anteprime sono le stesse dell'originale (_build_previews): stessa pagina, stesse
    dimensioni, stessi JPEG; cambia solo che si fanno in ordine di coppia invece che di documento."""
    parte: dict[str, bytes] = {}
    inizio = stato["fatte"]
    totale = len(pairs)
    update_job(job_id, status="rendering", total_pages=totale, current_page=inizio,
               message=f"Rendering anteprime: pagina {inizio + 1} di {totale}...")
    idx = inizio
    while idx < totale:
        if is_cancelled(job_id):
            raise OcrCancelled()
        if time.monotonic() > scadenza and idx > inizio:
            break
        idx_a, idx_b = pairs[idx]
        img_a = _anteprime_pagina(doc1, idx_a, "a", parte) if idx_a is not None else None
        img_b = _anteprime_pagina(doc2, idx_b, "b", parte) if idx_b is not None else None
        stato["boxes"][str(idx)] = diff_boxes(img_a, img_b) if (img_a and img_b) else []
        idx += 1
        update_job(job_id, current_page=idx, message=f"Rendering anteprime: pagina {idx} di {totale}...")
    if parte:
        storico.salva_parte(job_id, stato["parti"], parte)
        stato["parti"] += 1
    stato["fatte"] = idx
    if idx < totale:
        raise _FineGiro()


# --------------------------------------------------------------------------
# Report scaricabile (Word .docx)
# --------------------------------------------------------------------------

def _rows_a(p: dict, colors: dict) -> list:
    """Righe del lato A (originale): testo semplice, nessun markup."""
    INK, GREY = colors["INK"], colors["GREY"]
    if p.get("text_a") is None:
        return [[("(pagina non presente in A)", GREY, False)]]
    return [[(line, INK, False)] for line in (p["text_a"] or "").splitlines()]


def _rows_b(p: dict, colors: dict) -> list:
    """Righe del lato B con le differenze: verde modificato, rosso mancante,
    blu aggiunto."""
    INK, GREY = colors["INK"], colors["GREY"]
    RED, GREEN, BLUE = colors["RED"], colors["GREEN"], colors["BLUE"]

    if p["status"] == "missing" and p["page_b"] is None:
        return [[("- " + line, RED, True)]
                for line in (p.get("text_a") or "").splitlines()]
    if p["status"] == "missing":
        return [[("+ " + line, BLUE, True)]
                for line in (p.get("text_b") or "").splitlines()]
    # Solo testo (p["solo_testo"]): page_b è solo la pagina dove comincia il testo, che può proseguire sulla
    # seguente; il lato B si legge allora dalle ops anche quando la pagina è identica.
    if p["status"] == "equal" and not p.get("solo_testo"):
        return [[(line, GREY, False)] for line in (p.get("text_b") or "").splitlines()]

    rows = []
    for op in p["ops"]:
        if op["type"] == "equal":
            rows.append([("  " + op["text"], INK, False)])
        elif op["type"] == "del":
            rows.append([("- " + op["text"], RED, True)])
        elif op["type"] == "add":
            rows.append([("+ " + op["text"], BLUE, True)])
        elif op["type"] == "moved":                # stessa riga, altra posizione
            rows.append([("  " + op["text"] + "   [spostata]", GREY, False)])
        elif op.get("incerta"):                    # probabile errore di lettura
            row = [("? ", GREY, False)]
            row += [(s["s"] + " ", GREY if not s["eq"] else INK, not s["eq"])
                    for s in op["b"]]
            rows.append(row)
        else:
            row = [("~ ", INK, False)]
            row += [(s["s"] + " ", GREEN if not s["eq"] else INK, not s["eq"])
                    for s in op["b"]]
            rows.append(row)
    return rows


def _righe_riepilogo(job: dict) -> list[str]:
    """Righe del riepilogo "numeri e date cambiati" per i report scaricabili."""
    out = []
    for n in job.get("riepilogo") or []:
        a, b = n.get("a") or "(assente)", n.get("b") or "(assente)"
        out.append(f'Pag. {n["pagina"]} - {n["tipo"]}: {a}  ->  {b}')
    return out


def _side_titles(p: dict) -> tuple[str, str]:
    """Titolo della colonna sinistra (A) e destra (B) per una pagina."""
    left = ("pagina assente" if p.get("text_a") is None
            else f'pagina {p["page_a"]}')
    if p["status"] == "missing" and p["page_b"] is None:
        right = "pagina assente - mancante in B"
    elif p["status"] == "missing":
        right = f'pagina {p["page_b"]} - aggiunta'
    elif p["status"] == "equal":
        right = f'pagina {p["page_b"]} - identica'
    elif p["status"] == "uncertain":
        right = f'pagina {p["page_b"]} - solo differenze incerte'
    elif p["status"] == "visual":
        right = f'pagina {p["page_b"]} - testo uguale, grafica diversa'
    else:
        right = f'pagina {p["page_b"]} - differenze'
    return left, right


def build_report_docx(job: dict) -> bytes:
    """Report Word affiancato: tabella a due colonne, A originale | B differenze.

    Una riga di tabella per pagina confrontata. Colori del lato B: verde =
    parti modificate, rosso = parti mancanti (in A e non in B), blu = parti
    aggiunte (solo in B).
    """
    from io import BytesIO

    from docx import Document
    from docx.enum.section import WD_ORIENT
    from docx.enum.text import WD_BREAK
    from docx.shared import Pt, RGBColor

    RED, GREEN, BLUE, GREY, INK = (RGBColor(0xA0, 0x20, 0x40),
                                   RGBColor(0x1A, 0x7A, 0x50),
                                   RGBColor(0x1A, 0x4F, 0xBF),
                                   RGBColor(0x99, 0x99, 0x99),
                                   RGBColor(0x18, 0x22, 0x2E))
    colors = {"RED": RED, "GREEN": GREEN, "BLUE": BLUE, "GREY": GREY, "INK": INK}

    doc = Document()
    sec = doc.sections[0]                       # orizzontale: due colonne larghe
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width, sec.page_height = sec.page_height, sec.page_width
    sec.left_margin = sec.right_margin = Pt(28)

    doc.add_heading("Report confronto documenti", level=0)
    when = datetime.now().strftime("%d/%m/%Y %H:%M")
    meta = doc.add_paragraph()
    mr = meta.add_run(f'A: {job.get("name_a", "")}    B: {job.get("name_b", "")}    {when}')
    mr.italic = True
    mr.font.color.rgb = GREY
    doc.add_paragraph().add_run(job.get("message", "")).bold = True
    for riga in _righe_firme(job):                    # firma digitale dei documenti firmati (buste, PAdES)
        par = doc.add_paragraph(riga)
        par.paragraph_format.space_after = Pt(0)
        for run in par.runs:
            run.font.size = Pt(9)
    righe_num = _righe_riepilogo(job)
    if righe_num:
        doc.add_heading("Numeri e date cambiati", level=2)
        for riga in righe_num:
            par = doc.add_paragraph(riga)
            par.paragraph_format.space_after = Pt(0)
            for run in par.runs:
                run.font.size = Pt(9)

    leg = doc.add_paragraph()
    for text, color in (("modificato   ", GREEN), ("mancante   ", RED), ("aggiunto   ", BLUE),
                        ("? incerto (probabile errore di lettura)", GREY)):
        run = leg.add_run(text)
        run.font.size = Pt(9)
        run.font.color.rgb = color
        run.bold = True

    def fill(cell, rows, title, color):
        cell.text = ""
        head = cell.paragraphs[0]
        head.paragraph_format.space_after = Pt(4)
        hr = head.add_run(title)
        hr.bold = True
        hr.font.size = Pt(9)
        hr.font.color.rgb = color
        for row in rows:
            para = cell.add_paragraph()
            para.paragraph_format.space_after = Pt(0)
            for text, rgb, bold in row:
                run = para.add_run(text)
                run.font.name = "Consolas"
                run.font.size = Pt(8)
                run.font.color.rgb = rgb
                run.bold = bold

    results = job.get("results", [])
    for idx, p in enumerate(results):
        page = p["page_a"] or p["page_b"]
        doc.add_heading(f"Pagina {page}", level=2)

        table = doc.add_table(rows=1, cols=2)
        table.style = "Table Grid"
        left, right = table.rows[0].cells
        t_left, t_right = _side_titles(p)
        fill(left, _rows_a(p, colors), f'A - {job.get("name_a", "")} ({t_left})', INK)
        fill(right, _rows_b(p, colors), f'B - {job.get("name_b", "")} ({t_right})', INK)

        if idx < len(results) - 1:
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


# --------------------------------------------------------------------------
# Elenco differenze Excel (.xlsx)
# --------------------------------------------------------------------------

_TIPO_OP = {"change": "modificata", "del": "solo in A", "add": "solo in B",
            "moved": "spostata"}


def righe_differenze(job: dict) -> list[dict]:
    """Una riga per differenza (anche pagine mancanti), base dell'export Excel.
    Le righe uguali non ci sono; le spostate sì, segnate come tali."""
    numeri = {(n["risultato"], n["idx"]) for n in job.get("riepilogo") or []}
    out = []
    for r, p in enumerate(job.get("results", [])):
        base = {"pag_a": p.get("page_a"), "pag_b": p.get("page_b"), "risultato": r}
        if p["status"] == "missing":
            out.append(dict(base, op=None, tipo=f'pagina solo in {p.get("only_in", "")}',
                            a="", b="", parole_a="", parole_b="", numeri=False))
            continue
        if p["status"] == "visual":
            out.append(dict(base, op=None, tipo="grafica diversa (timbri, firme, disegni)",
                            a="", b="", parole_a="", parole_b="", numeri=False))
        for o, op in enumerate(p.get("ops", [])):
            if op["type"] == "equal":
                continue
            if op["type"] == "change":
                a = " ".join(s["s"] for s in op["a"])
                b = " ".join(s["s"] for s in op["b"])
                pa = " ".join(s["s"] for s in op["a"] if not s["eq"])
                pb = " ".join(s["s"] for s in op["b"] if not s["eq"])
                tipo = "incerta (probabile errore di lettura)" if op.get("incerta") else "modificata"
            else:
                a = op["text"] if op["type"] in ("del", "moved") else ""
                b = op["text"] if op["type"] in ("add", "moved") else ""
                pa = pb = ""
                tipo = _TIPO_OP[op["type"]]
            # solo testo: la riga può stare su una pagina di B diversa da quella dove comincia la pagina (op["pb"])
            out.append(dict(base, op=o, tipo=tipo, a=a, b=b, parole_a=pa, parole_b=pb,
                            numeri=(r, o) in numeri, pag_b=op.get("pb", base["pag_b"])))
    return out


def build_report_xlsx(job: dict) -> bytes:
    """Elenco Excel delle differenze: filtri attivi, intestazione bloccata,
    colonna "Numeri/date" per isolare gli importi cambiati."""
    from io import BytesIO

    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    def riga(foglio, valori):
        """Aggiunge una riga tenendo TESTO quello che è testo. Revisione di sicurezza del 14/12/2026: openpyxl
        scrive come formula ogni stringa che comincia con "=", e qui le stringhe sono il testo dei documenti
        confrontati (anche di terzi: un'offerta, un contratto ricevuto), i nomi dei file e le note. Una riga del
        documento come =HYPERLINK("http://...";"clicca") o un comando DDE diventava una formula viva nell'Excel
        scaricato. Le celle restano stringhe: in Excel si vede il testo com'è, col suo "=" davanti."""
        foglio.append(valori)
        for cella in foglio[foglio.max_row]:
            if cella.data_type == "f":
                cella.data_type = "s"

    revisione = job.get("revisione") or {}
    wb = Workbook()
    ws = wb.active
    ws.title = "Differenze"
    head = ["Pag. A", "Pag. B", "Tipo", "Numeri/date", "Testo A", "Testo B",
            "Parole cambiate A", "Parole cambiate B", "Revisione", "Nota"]
    ws.append(head)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="104070")
    for d in righe_differenze(job):
        rev = revisione.get(f'{d["risultato"]}:{d["op"]}', {}) if d["op"] is not None else {}
        riga(ws, [d["pag_a"], d["pag_b"], d["tipo"], "sì" if d["numeri"] else "",
                  d["a"], d["b"], d["parole_a"], d["parole_b"],
                  _STATI_REVISIONE.get(rev.get("stato"), ""), rev.get("nota", "")])
    for col, w in zip("ABCDEFGHIJ", (8, 8, 22, 12, 60, 60, 25, 25, 14, 40)):
        ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=2):
        for cell in row[4:8]:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions

    info = wb.create_sheet("Confronto")
    # firma digitale (buste .p7m/.tsd/.m7m, PDF firmati dentro): riepilogo per documento e confronto fra le firme
    # (vedi apri_busta); il formato nell'intestazione solo se non è il solito .p7m, come in _righe_firme
    firme = []
    for lato in ("a", "b"):
        f = job.get(f"firma_{lato}")
        if f:
            etichetta = _FORMATI_FIRMA.get(f.get("formato"))
            firme.append((f"Firma {lato.upper()}" + (f" ({etichetta})" if etichetta else ""), f.get("riepilogo", "")))
    if job.get("firma_nota"):
        firme.append(("Firme", job["firma_nota"]))
    for k, v in (("Documento A", job.get("name_a", "")), ("Documento B", job.get("name_b", "")),
                 ("Esito", job.get("message", "")), *firme,
                 ("Data", datetime.now().strftime("%d/%m/%Y %H:%M"))):
        riga(info, [k, v])
        info.cell(info.max_row, 1).font = Font(bold=True)
    info.column_dimensions["A"].width = 14
    info.column_dimensions["B"].width = 100

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_report_pdf(job: dict) -> bytes:
    """Report PDF affiancato (PyMuPDF): A4 orizzontale, due colonne per pagina.

    Colonna sinistra = pagina originale di A, colonna destra = stessa pagina di
    B con le differenze: verde = parti modificate, rosso = parti mancanti (in A
    e non in B), blu = parti aggiunte (solo in B).
    """
    import pymupdf as fitz

    RED, GREEN, GREY = (0.63, 0.13, 0.25), (0.10, 0.48, 0.31), (0.45, 0.50, 0.55)
    BLUE = (0.10, 0.31, 0.75)
    INK, NAVY = (0.09, 0.13, 0.18), (0.06, 0.25, 0.44)
    RULE = (0.80, 0.83, 0.86)
    colors = {"RED": RED, "GREEN": GREEN, "BLUE": BLUE, "GREY": GREY, "INK": INK}

    W, H, M = 842, 595, 34          # A4 orizzontale, margine
    GAP = 22                        # spazio fra le due colonne
    COLW = (W - 2 * M - GAP) / 2
    SIZE, LH = 7.4, 9.6             # corpo
    TOP = M + 46                    # prima riga di testo, sotto le intestazioni

    def latin(t: str) -> str:
        # i font base-14 coprono solo latin-1: traduco i simboli comuni
        t = (t.replace("—", "-").replace("–", "-").replace("−", "-")
              .replace("<->", "/").replace("↔", "/")
              .replace("‘", "'").replace("’", "'")
              .replace("“", '"').replace("”", '"'))
        return t.encode("latin-1", "replace").decode("latin-1")

    def wrap(rows) -> list:
        """Spezza le righe logiche in righe visive larghe al massimo COLW.

        rows: liste di run (testo, colore, bold) -> liste di parole
        (parola, colore, bold, larghezza).
        """
        out = []
        for row in rows:
            words = []
            for text, color, bold in row:
                font = "hebo" if bold else "helv"
                for wd in latin(text).split():
                    w = fitz.get_text_length(wd + " ", fontname=font, fontsize=SIZE)
                    words.append((wd, color, bold, w))
            if not words:
                out.append([])
                continue
            line, used, indent = [], 0.0, 0.0
            for wd in words:
                if line and used + wd[3] > COLW - indent:
                    out.append(line)
                    line, used, indent = [], 0.0, 10.0     # rientro del seguito
                line.append(wd)
                used += wd[3]
            out.append(line)
        return out

    doc = fitz.open()
    cap = int((H - M - TOP) // LH)                 # righe visive per colonna

    def draw_column(page, lines, x0: float):
        y = TOP
        for line in lines:
            x = x0
            for wd, color, bold, w in line:
                page.insert_text((x, y), wd, fontname="hebo" if bold else "helv",
                                 fontsize=SIZE, color=color)
                x += w
            y += LH

    def header(page, text: str, x0: float, color=NAVY, size=9.5):
        page.insert_text((x0, M + 22), latin(text), fontname="hebo",
                         fontsize=size, color=color)

    # ---- copertina --------------------------------------------------------
    cover = doc.new_page(width=W, height=H)
    when = datetime.now().strftime("%d/%m/%Y %H:%M")
    cover.insert_text((M, M + 30), latin("Report confronto documenti"),
                      fontname="hebo", fontsize=18, color=INK)
    cover.insert_text((M, M + 52),
                      latin(f'A: {job.get("name_a", "")}    '
                            f'B: {job.get("name_b", "")}    {when}'),
                      fontname="helv", fontsize=9, color=GREY)
    cover.insert_text((M, M + 72), latin(job.get("message", "")),
                      fontname="hebo", fontsize=10, color=INK)
    x = M
    for lbl, col in (("modificato", GREEN), ("mancante", RED), ("aggiunto", BLUE),
                     ("? incerto", GREY)):
        cover.insert_text((x, M + 94), lbl, fontname="hebo", fontsize=9, color=col)
        x += fitz.get_text_length(lbl + "     ", fontname="hebo", fontsize=9)
    cover.insert_text((M, M + 114),
                      latin("Sinistra: documento A originale. "
                            "Destra: documento B con le differenze."),
                      fontname="helv", fontsize=9, color=GREY)
    y_firme = M + 114
    for riga in _righe_firme(job):                    # firma digitale dei documenti firmati, sotto la legenda
        y_firme += 13
        cover.insert_text((M, y_firme), latin(riga[:170]), fontname="helv", fontsize=8.5, color=INK)
    righe_num = _righe_riepilogo(job)
    if righe_num:
        y = y_firme + 28
        cover.insert_text((M, y), latin("Numeri e date cambiati"),
                          fontname="hebo", fontsize=11, color=INK)
        massimo = int((H - M - y - 14) // 13)
        for riga in righe_num[:massimo]:
            y += 13
            cover.insert_text((M, y), latin(riga[:150]), fontname="helv",
                              fontsize=8.5, color=INK)
        if len(righe_num) > massimo:
            cover.insert_text((M, y + 13), latin(f"... e altre {len(righe_num) - massimo}"
                                                 " (vedi le pagine)"),
                              fontname="helv", fontsize=8.5, color=GREY)

    # ---- una pagina (o piu') per ogni pagina confrontata -------------------
    x_left, x_right = M, M + COLW + GAP
    for p in job.get("results", []):
        page_no = p["page_a"] or p["page_b"]
        t_left, t_right = _side_titles(p)
        col_a = wrap(_rows_a(p, colors))
        col_b = wrap(_rows_b(p, colors))
        sheets = max(1, -(-max(len(col_a), len(col_b)) // cap))

        for k in range(sheets):
            page = doc.new_page(width=W, height=H)
            suffix = "" if sheets == 1 else f" ({k + 1}/{sheets})"
            page.insert_text((M, M + 6), latin(f"Pagina {page_no}{suffix}"),
                             fontname="hebo", fontsize=11, color=INK)
            header(page, f'A - originale, {t_left}', x_left)
            header(page, f'B - da visionare, {t_right}', x_right)
            page.draw_line(fitz.Point(M + COLW + GAP / 2, M + 30),
                           fitz.Point(M + COLW + GAP / 2, H - M),
                           color=RULE, width=0.6)
            draw_column(page, col_a[k * cap:(k + 1) * cap], x_left)
            draw_column(page, col_b[k * cap:(k + 1) * cap], x_right)

    data = doc.tobytes()
    doc.close()
    return data


# --------------------------------------------------------------------------
# Endpoint
# --------------------------------------------------------------------------

@app.get("/")
def index():
    return send_from_directory(UI_DIR, "index.html")


@app.get("/accesso")
def pagina_accesso():
    """ONLINE: pagina di accesso (ui/accesso/index.html), con l'aspetto di quella del Portale. Chi è già entrato,
    o in locale con il login spento, va direttamente al programma (o a ?torna=, se è un percorso di questo sito)."""
    if not _login_configurato() or _scadenza_sessione(request.cookies.get(SESSIONE_COOKIE)) is not None:
        return redirect(_torna_sicuro(request.args.get("torna")), 302)
    resp = send_from_directory(UI_DIR / "accesso", "index.html")
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/accesso/password")
def pagina_password():
    """ONLINE: cambio password (ui/accesso/password.html), obbligatorio al primo accesso degli utenti di utenti.py.
    Ci si arriva già entrati (_password_gate rimanda qui finché deve_cambiare è vero); l'utente principale la
    password la cambia nel Portale, quindi per lui la pagina non serve e si torna al programma."""
    if not _login_configurato() or g.chi.get("admin"):
        return redirect("/", 302)
    resp = send_from_directory(UI_DIR / "accesso", "password.html")
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.post("/api/accesso")
def accesso():
    """ONLINE: entra con username (o email) e password (ui/accesso/accesso.js).
    Corpo JSON {username, password, torna}. Risposte: 200 {ok, vai} con il cookie di sessione (vai è la pagina del
    cambio password se l'utente deve ancora sceglierne una sua); 401 credenziali non valide (stesso messaggio del
    Portale, senza dire quale delle due); 429 dopo TENTATIVI_MAX errori dallo stesso IP o sullo stesso account
    (per l'account solo dai dispositivi da cui quella persona non è mai entrata: vedi _freno); 503 online senza
    password configurata. A credenziali giuste mette anche il cookie del dispositivo noto (_metti_dispositivo)."""
    if not _login_configurato():
        if ambiente.ONLINE:
            return jsonify({"ok": False, "error": "Accesso non configurato: avvisa chi gestisce i programmi."}), 503
        return jsonify({"ok": True, "vai": "/"})          # in locale col login spento si entra e basta
    ip = _ip_chiamante()
    dati = request.get_json(silent=True) or {}
    # Lunghezze tagliate: lo scrypt di una "password" da megabyte sarebbe un modo facile di tenere occupato il server.
    accesso_ = str(dati.get("username") or "")[:200]
    password = str(dati.get("password") or "")[:500]
    restante, conto = _freno(ip, accesso_)
    if restante:
        return _risposta_bloccato(restante)
    chi = _verifica_credenziali(accesso_, password)
    if chi is not None:
        chi = _conferma_accesso(accesso_, password, chi)
    if chi is None:
        _nota_fallimento(ip)
        _nota_fallimento(conto)
        restante = _freno(ip, accesso_)[0]
        if restante:                                       # questo era il quindicesimo errore
            return _risposta_bloccato(restante)
        return jsonify({"ok": False, "error": "Credenziali non valide"}), 401
    _azzera_tentativi(ip)
    _togli_effimeri_scaduti()
    vai = "/accesso/password" if chi["deve_cambiare"] else _torna_sicuro(dati.get("torna"))
    resp = jsonify({"ok": True, "vai": vai})
    resp.headers["Cache-Control"] = "no-store"
    return _metti_dispositivo(_metti_sessione(resp, chi), chi)


# ---------------------------------------------------------------------------
# Portale della suite → questo programma (18/12/2026): ingresso col biglietto firmato e copia degli utenti.
# Le buste le apre portale_online.apri_busta; senza PORTALE_CHIAVE_PUBBLICA nelle variabili è tutto spento.
# ---------------------------------------------------------------------------
# Biglietti già usati: un biglietto vale una volta sola. Due registri:
#   - la RAM di questa istanza ({numero del biglietto: scadenza}), che risponde subito e basta in locale;
#   - lo store (blob biglietti/<numero>, blob_store.metti_se_nuovo), che fa da arbitro fra le istanze di Vercel.
#     Revisione di sicurezza del 18/12/2026: con la sola RAM lo stesso biglietto, finito su un'altra istanza,
#     passava ancora per i 60 secondi che gli restavano. Se lo store non risponde NON si entra (si rientra dal
#     Portale o con la password): meglio un ingresso da rifare che un biglietto usato due volte.
# I segni nello store li toglie la pulizia giornaliera (/api/pulizia) quando hanno più di un'ora.
_BIGLIETTI_USATI: dict[str, int] = {}
_BIGLIETTI_PREFISSO = "biglietti/"
_BIGLIETTO_RE = re.compile(r"^[0-9a-f]{16,64}$")

_PAGINA_BIGLIETTO_NO = """<!doctype html><html lang="it"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Accesso dal Portale</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#1c2b3a">
<h1 style="font-size:1.3rem">Ingresso dal Portale non riuscito</h1>
<p>Il collegamento &egrave; scaduto o &egrave; gi&agrave; stato usato, oppure il tuo account non &egrave; ancora
arrivato qui (succede nel primo minuto dopo che ti &egrave; stato dato l'accesso). Riapri il programma dal Portale,
oppure entra con username e password del Portale.</p>
<p><a href="/accesso">Vai alla pagina di accesso</a></p></body></html>"""


def _chi_dal_biglietto(busta) -> dict | None:
    """g.chi (senza i dati del cookie) per chi presenta un biglietto d'ingresso del Portale, None se non vale:
    firma, scadenza, altro programma, già usato, oppure persona che in questo programma non c'è. Il biglietto dice
    CHI è; che possa entrare lo dice l'elenco degli utenti, dove il Portale l'ha messa con la copia (o è l'utente
    principale). Così chi è stato tolto dall'elenco non rientra con un biglietto, e il cookie che riceve si
    controlla come tutti gli altri (_chi_dalla_sessione)."""
    b = portale_online.apri_busta(busta, "biglietto")
    if b is None or not _BIGLIETTO_RE.match(str(b.get("jti") or "")):
        return None
    adesso = int(time.time())
    with JOBS_LOCK:
        for numero in [k for k, scade in _BIGLIETTI_USATI.items() if scade < adesso]:
            del _BIGLIETTI_USATI[numero]
        if b["jti"] in _BIGLIETTI_USATI:
            return None
        _BIGLIETTI_USATI[b["jti"]] = int(b["exp"]) + 60
    if blob_store.attivo():
        # online: l'arbitro è lo store, uguale per tutte le istanze (il numero è già controllato: solo esadecimali)
        try:
            if not blob_store.metti_se_nuovo(_BIGLIETTI_PREFISSO + b["jti"], str(int(b["exp"])).encode("ascii")):
                return None
        except Exception as exc:  # noqa: BLE001 - store irraggiungibile: non si sa se è già stato usato, quindi no
            print(f"ingresso dal Portale: biglietto non registrato nello store, rifiutato ({exc})", flush=True)
            return None
    nome = str(b.get("sub") or "")
    if _utente_giusto(nome):
        return _chi_principale()
    try:
        utenti.elenco(fresco=True)          # l'elenco di adesso: chi è stato appena tolto non deve entrare
    except Exception as exc:  # noqa: BLE001 - store irraggiungibile o copia vecchia: si guarda quello che si ha
        print(f"ingresso dal Portale di {nome[:40]}: elenco degli utenti non riletto ({exc})", flush=True)
    u = _utente_in_piu(nome)
    # solo con lo username esatto (trova accetta anche l'email) e solo chi ha la password del Portale qui
    if u is None or u.get("username") != nome.strip().lower() or not u.get("impronta_portale"):
        return None
    return _chi_da_utente(u)


@app.get("/accesso/portale")
def accesso_dal_portale():
    """ONLINE: ingresso dal Portale della suite, già entrati. Il Portale (rotta /api/online/apri/confronta) manda
    qui il browser con ?b=<biglietto firmato>, che vale 60 secondi e una volta sola. Se vale: cookie di sessione e
    rinvio alla pagina principale (l'indirizzo col biglietto non resta nella barra). Altrimenti una pagina che lo
    dice, con il collegamento alla pagina di accesso. 404 se la chiave del Portale non è configurata."""
    if not portale_online.attivo():
        return jsonify({"ok": False, "error": "Non trovato"}), 404
    chi = _chi_dal_biglietto(request.args.get("b"))
    if chi is None:
        resp = Response(_PAGINA_BIGLIETTO_NO, 403, mimetype="text/html")
    else:
        _togli_effimeri_scaduti()
        resp = _metti_dispositivo(_metti_sessione(redirect("/", 302), chi), chi)
        print(f"accesso dal Portale: {chi['username']}", flush=True)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.post("/api/portale/utenti")
def utenti_dal_portale():
    """ONLINE: il Portale consegna la copia degli utenti. Corpo JSON {"busta": "<elenco firmato>"}.
    Nessuna sessione: vale solo quello che il Portale ha firmato per questo programma, e solo se è più recente
    dell'ultimo elenco applicato (utenti.applica_elenco_portale).
      200 {ok, utenti}   applicato
      400                busta non valida (firma, scadenza, altro programma)
      409                elenco più vecchio di quello già applicato
      503                chiave del Portale non configurata, oppure lo store dà ancora la copia di prima
                         dell'elenco degli utenti (il Portale riprova da solo al giro dopo)"""
    if not portale_online.attivo():
        return jsonify({"ok": False, "error": "Chiave del Portale non configurata (PORTALE_CHIAVE_PUBBLICA)"}), 503
    elenco = portale_online.apri_busta((request.get_json(silent=True) or {}).get("busta"), "utenti")
    if elenco is None or not isinstance(elenco.get("utenti"), list):
        return jsonify({"ok": False, "error": "Elenco non valido"}), 400
    try:
        quanti = utenti.applica_elenco_portale(int(elenco.get("serie") or 0), elenco["utenti"], principale=_UTENTE)
    except blob_store.CopiaVecchia:
        return jsonify({"ok": False, "error": "Elenco degli utenti in aggiornamento: riprovare"}), 503
    if quanti is None:
        return jsonify({"ok": False, "error": "Elenco più vecchio di quello già applicato"}), 409
    print(f"copia degli utenti dal Portale: {quanti}", flush=True)
    return jsonify({"ok": True, "utenti": quanti})


@app.post("/api/password")
def cambia_password():
    """ONLINE: un utente di utenti.py sceglie una password sua (ui/accesso/password.js), obbligatorio al primo
    accesso. Corpo JSON {attuale, nuova}. Regole di utenti.controlla_nuova_password: almeno 8 caratteri, diversa
    dall'attuale, non tra le più comuni e senza il proprio nome; la password attuale sbagliata conta nel freno ai
    tentativi, per IP e per account (con una sessione rubata non la si scopre a raffica).
    Risposte: 200 {ok, vai} con un cookie nuovo (la versione sv sale: le altre sessioni di quell'utente decadono);
    400 regole o utente principale (la sua password è quella del Portale); 403 password attuale errata; 429;
    503 se lo store non dà la copia di adesso dell'elenco degli utenti (blob_store.CopiaVecchia: si riprova)."""
    chi = g.get("chi")
    if not chi or chi.get("sessione") is None:
        return jsonify({"ok": False, "error": "Entra dalla pagina di accesso per cambiare la password."}), 401
    if chi["admin"]:
        return jsonify({"ok": False, "error": "La tua password è quella del Portale: si cambia nel Portale."}), 400
    ip = _ip_chiamante()
    restante, conto = _freno(ip, chi["username"])
    if restante:
        return _risposta_bloccato(restante)
    dati = request.get_json(silent=True) or {}
    attuale = str(dati.get("attuale") or "")[:500]
    nuova = str(dati.get("nuova") or "")
    try:
        u = utenti.trova(chi["username"], utenti.elenco(fresco=True))
        if u is None:
            return jsonify({"ok": False, "error": "Utente non più presente."}), 401
        if u.get("portale"):
            # nato dalla copia del Portale: qui non ha una password sua, usa quella del Portale
            return jsonify({"ok": False, "error": "La tua password è quella del Portale: si cambia nel Portale."}), 400
        if not utenti.password_giusta(u, attuale):
            _nota_fallimento(ip)
            _nota_fallimento(conto)
            return jsonify({"ok": False, "error": "Password attuale errata"}), 403
        _azzera_tentativi(ip)
        errore = utenti.controlla_nuova_password(nuova, attuale, u)
        if errore:
            return jsonify({"ok": False, "error": errore}), 400
        nuovo = utenti.cambia_password(chi["username"], nuova)
    except blob_store.CopiaVecchia:
        # L'elenco degli utenti è stato appena riscritto e lo store dà ancora la copia di prima: cambiare la
        # password adesso annullerebbe quella modifica. Niente è stato scritto: basta riprovare.
        return jsonify({"ok": False, "error": "Il server è occupato: riprova tra un minuto."}), 503
    resp = jsonify({"ok": True, "vai": "/"})
    resp.headers["Cache-Control"] = "no-store"
    # Stessa sessione (scadenza e id) con la versione nuova: chi è senza_storico tiene legati i suoi confronti.
    scadenza, sid = chi["sessione"].split("-", 1)
    return _metti_sessione(resp, _chi_da_utente(nuovo), scadenza=int(scadenza), sid=sid)


@app.post("/api/esci")
def esci():
    """ONLINE: pulsante «Esci» della barra in alto (ui/js/sessione.js). Toglie il cookie di sessione; la pagina
    va poi su /accesso?motivo=uscito. POST e non GET: un link o un'immagine di un altro sito non fanno uscire.
    Revisione di sicurezza del 14/12/2026: l'uscita vale anche sul server. La versione di sessione dell'account
    sale (utenti.chiudi_sessioni), quindi una copia del cookie rimasta altrove non vale più (prima valeva fino a
    8 ore, e per chi ha lo storico si rinnovava a ogni uso). Vale per tutte le sessioni di quell'account; le altre
    istanze se ne accorgono alla prossima rilettura dell'elenco: entro mezzo minuto (utenti.CACHE_S), 5 minuti
    per l'utente principale (utenti.CACHE_PRINCIPALE_S). Se lo store non risponde si esce lo stesso da questo
    browser e il cookie di prima scade da solo.
    Per un utente senza_storico qui finisce la sessione: si cancellano subito i confronti fatti in questa sessione
    (storico.togli_effimeri; quelli in corso su questa istanza si fermano), e la risposta dice alla pagina di
    svuotare anche l'elenco Storico del browser (storico_cancellato)."""
    chi = _chi_dalla_sessione(request.cookies.get(SESSIONE_COOKIE)) if _login_configurato() else None
    cancellati = False
    if chi and chi["senza_storico"]:
        try:
            tolti = storico.togli_effimeri(chi["username"], chi["sessione"])
        except Exception as exc:  # noqa: BLE001 - li toglie comunque il cron, a sessione scaduta
            print(f"uscita di {chi['username']}: confronti non cancellati ({exc})", flush=True)
            tolti = []
        with JOBS_LOCK:
            for job_id, job in list(JOBS.items()):
                if job.get("proprietario") == chi["username"] and job.get("effimero"):
                    if job.get("status") in ("done", "error", "cancelled", "continua"):
                        JOBS.pop(job_id, None)
                        PREVIEWS.pop(job_id, None)
                    else:
                        job["cancel"] = True
        for job_id in tolti:
            _PROPRIETARI.pop(job_id, None)
        cancellati = True
    if chi:
        try:
            # None = l'utente principale (versione principale_sv); un amministratore arrivato dal Portale è un
            # utente dell'elenco e chiude le sue sessioni, non quelle del principale
            utenti.chiudi_sessioni(None if chi.get("principale") else chi["username"])
        except Exception as exc:  # noqa: BLE001 - store irraggiungibile, copia vecchia, utente tolto: si esce lo stesso
            print(f"uscita di {chi['username']}: sessioni non chiuse sul server ({exc})", flush=True)
    _togli_effimeri_scaduti()
    resp = jsonify({"ok": True, "vai": "/accesso?motivo=uscito", "storico_cancellato": cancellati})
    resp.delete_cookie(SESSIONE_COOKIE, path="/", httponly=True, samesite="Lax", secure=_cookie_sicuro())
    return resp


@app.get("/api/sessione")
def sessione():
    """ONLINE: chi è entrato, per la barra in alto (ui/js/sessione.js) e per la pagina del cambio password:
    {login: false} in locale col login spento (niente pulsante «Esci»), altrimenti {login: true, utente, nome,
    admin, senza_storico, deve_cambiare, scade} con la scadenza in secondi epoch (null con HTTP Basic, che non
    scade)."""
    if not _login_configurato():
        return jsonify({"login": False})
    chi = g.get("chi") or _chi_principale()
    return jsonify({"login": True, "utente": chi["username"], "nome": chi["nome"], "admin": chi["admin"],
                    "senza_storico": chi["senza_storico"], "deve_cambiare": chi["deve_cambiare"],
                    "scade": chi.get("scadenza")})


@app.get("/<path:filename>")
def ui_asset(filename: str):
    """Serve gli asset statici della UI (styles.css, js/*.js)."""
    resp = send_from_directory(UI_DIR, filename)
    if filename.endswith(".js"):
        resp.headers["Content-Type"] = "text/javascript; charset=utf-8"
    elif filename.endswith(".css"):
        resp.headers["Content-Type"] = "text/css; charset=utf-8"
    return resp


@app.get("/healthz")
def healthz():
    """Controllo di salute (Docker HEALTHCHECK, piattaforme cloud): niente dati."""
    return jsonify({"ok": True, "tesseract": find_tesseract() is not None})


@app.get("/api/models")
def models():
    """Motori OCR locali disponibili: Tesseract sempre, PaddleOCR se installato."""
    if find_tesseract() is None:
        return jsonify({"models": [], "error": "tesseract_missing"})
    engines = ["tesseract"]
    # PaddleOCR opzionale: mostrato solo se worker + venv sono presenti
    if PADDLE_WORKER.is_file() and _paddle_python() is not None:
        engines.append("paddle")
    return jsonify({"models": engines})


def _estensione_ammessa(nome: str) -> str | None:
    """L'estensione del documento se il confronto lo legge, altrimenti None. Stesse regole di _save_upload
    dell'originale: una busta firmata (.p7m, .tsd, .m7m) è ammessa se dentro c'è un formato ammesso o se il nome
    non lo dice ("documento.p7m", "busta.tsd"): la apre e la controlla apri_busta nel worker. I .p7s (firme
    staccate) li ferma prima compare() col messaggio che spiega cosa caricare."""
    ext = Path((nome or "").rstrip()).suffix.lower()
    if ext in EXT_BUSTE:
        # "contratto.pdf.p7m.tsd" → ".pdf"; "contratto.pdf.p7s.p7m" → ".p7s", che non è ammesso
        interna = Path(_senza_busta(nome)).suffix.lower()
        if interna and interna not in ALLOWED_EXTS:
            return None
        return ext
    return ext if ext in ALLOWED_EXTS else None


# ONLINE: copie su /tmp dei documenti caricati, per l'istanza che fa il giro. Un confronto lungo fa più giri e,
# se capitano sulla stessa istanza, il documento non si riscarica dallo store.
DOC_LOCALI = ambiente.DATI / "documenti"
DOC_LOCALI_ORE = 1          # copie più vecchie (confronti abbandonati a metà) si tolgono al giro successivo


def _procura(pathname: str, ext: str) -> Path:
    """ONLINE: il documento caricato dal browser, come file su /tmp di questa istanza. Lo scarica dallo store
    (blob_store.scarica_in) se l'istanza non l'ha già. Senza store (prove in locale) il pathname è relativo a
    <DATI>/caricati-locali, dove i test mettono i file. FileNotFoundError se il documento non c'è più."""
    DOC_LOCALI.mkdir(parents=True, exist_ok=True)
    limite = time.time() - DOC_LOCALI_ORE * 3600
    for f in DOC_LOCALI.iterdir():
        try:
            if f.stat().st_mtime < limite:
                f.unlink()
        except OSError:
            pass
    # nome della copia dall'hash del pathname: il nome del file caricato non finisce mai in un percorso locale
    copia = DOC_LOCALI / (hashlib.sha256(pathname.encode()).hexdigest()[:32] + ext)
    if copia.is_file():
        copia.touch()                      # in uso: non la toglie la pulizia qui sopra
        return copia
    tmp = copia.with_name(copia.name + ".tmp")
    if blob_store.attivo():
        blob_store.scarica_in(pathname, tmp)
    else:
        sorgente = ambiente.DATI / "caricati-locali" / pathname
        if not sorgente.is_file():
            raise FileNotFoundError(pathname)
        shutil.copyfile(sorgente, tmp)
    tmp.replace(copia)
    return copia


def _lavora(job_id: str, doc_a: dict, doc_b: dict, opzioni: tuple, stato: dict, fine: float,
            effimero: tuple[str, str] | None = None):
    """ONLINE: il thread di un giro. Prende i due documenti dallo store, fa il giro (run_compare_in_coda) e, se il
    confronto è finito (fatto, errore o annullato), cancella i documenti caricati: nello store restano solo
    risultato e anteprime, come la versione da PC tiene solo quelli nello storico.
    `effimero` = (utente, sessione) per i confronti degli utenti senza storico: vedi in fondo."""
    copie = []
    try:
        update_job(job_id, status="rendering", message="Lettura dei documenti caricati...")
        try:
            for d in (doc_a, doc_b):
                copie.append(_procura(d["pathname"], d["ext"]))
        except FileNotFoundError:
            update_job(job_id, status="error",
                       message="Documento caricato non più disponibile (scaduto o già usato): ricaricarlo.")
            return
        except Exception as exc:  # noqa: BLE001 - store non raggiungibile
            update_job(job_id, status="error", message=f"Documenti caricati non leggibili: {str(exc)[:200]}")
            return
        run_compare_in_coda(job_id, copie[0], copie[1], doc_a["nome"], doc_b["nome"], *opzioni,
                            stato=stato, fine=fine)
    except Exception as exc:  # noqa: BLE001 - il thread non deve morire senza dire niente al browser
        update_job(job_id, status="error", message=f"Errore: {exc}")
    finally:
        with JOBS_LOCK:
            finale = JOBS.get(job_id, {}).get("status") in ("done", "error", "cancelled")
        # Confronto di un utente senza storico: a ogni fine giro via il testo letto con l'OCR rimasto nella cache
        # di questa istanza (<DATI>/.ocr_cache, nomi da _ricorda_letture). Se il confronto continua, il giro dopo
        # rimette le letture dallo stato che tiene il browser.
        with JOBS_LOCK:
            letture = _LETTURE_GIRO.pop(job_id, set())
        for nome in letture:
            if re.fullmatch(r"[0-9A-Za-z_.-]{1,200}", nome):
                (CACHE_DIR / f"{nome}.txt").unlink(missing_ok=True)
        if finale:
            for c in copie:
                c.unlink(missing_ok=True)
            try:
                if blob_store.attivo():
                    blob_store.elimina([doc_a["pathname"], doc_b["pathname"]])
            except Exception as exc:  # noqa: BLE001 - li toglie comunque /api/pulizia entro un giorno
                print(f"[{job_id}] documenti caricati non cancellati: {exc}", flush=True)
            # Utente senza storico uscito («Esci») mentre il giro lavorava, magari su un'altra istanza: l'uscita
            # ha già cancellato il segnalino e quello che c'era del confronto, e il salvataggio arrivato dopo
            # sarebbe rimasto nello storico senza più niente che lo tolga (revisione di sicurezza del 14/12/2026).
            # Se il segnalino non c'è più, il confronto appena salvato si cancella qui.
            if effimero:
                try:
                    if not storico.effimero_segnato(effimero[0], effimero[1], job_id):
                        storico.elimina(job_id)
                        with JOBS_LOCK:
                            JOBS.pop(job_id, None)
                            PREVIEWS.pop(job_id, None)
                        print(f"[{job_id}] sessione già chiusa: confronto non tenuto", flush=True)
                except Exception as exc:  # noqa: BLE001 - store non raggiungibile: resta il caso raro di prima
                    print(f"[{job_id}] controllo del segnalino non riuscito: {exc}", flush=True)


# Campi del job mandati a ogni aggiornamento dello streaming: quelli che compare.js usava dal polling.
_CAMPI_AVANZAMENTO = ("status", "message", "total_pages", "current_page", "pages_a", "pages_b")


def _riga_finale(job_id: str, legame: str = "") -> dict:
    """L'ultima riga dello streaming: il job completo se fatto (come GET /api/jobs/<id>), lo stato per il giro
    dopo se "continua", stato e messaggio se errore o annullato. Lo stato parte con il suo sigillo
    (_sigillo_stato, `legame` = sessione per gli utenti senza storico): il giro dopo lo accetta solo così."""
    with JOBS_LOCK:
        job = dict(JOBS.get(job_id) or {})
    status = job.get("status")
    if status == "done":
        return {k: v for k, v in job.items() if k not in ("cancel", "stato")}
    if status == "continua":
        stato = job.get("stato") or {}
        sigillo = _sigillo_stato(job_id, job.get("proprietario") or "", legame, _stato_pulito(stato))
        return {"id": job_id, "status": "continua", "message": job.get("message"),
                "stato": {**stato, "sigillo": sigillo},
                "total_pages": job.get("total_pages"), "current_page": job.get("current_page")}
    return {"id": job_id, "status": status or "error", "message": job.get("message") or "Confronto interrotto."}


def _flusso(job_id: str, legame: str = ""):
    """ONLINE: la risposta di /api/compare, in streaming (NDJSON: una riga JSON per aggiornamento). Al posto del
    polling su /api/jobs/<id> dell'originale, che online non funziona: la richiesta dopo può arrivare a
    un'istanza che quel job non l'ha mai visto. Prima riga: {"id", "status": "queued"}; poi i campi di
    _CAMPI_AVANZAMENTO quando cambiano (o ogni BATTITO_S); ultima: _riga_finale.
    Se il browser chiude la connessione (Annulla, pagina chiusa) il generatore viene chiuso prima della fine e
    il lavoro si ferma (cancel), come con POST /api/jobs/<id>/cancel nell'originale."""
    finito = False
    try:
        yield json.dumps({"id": job_id, "status": "queued", "message": "In coda..."}) + "\n"
        ultimo, ultimo_invio = None, time.monotonic()
        while True:
            with JOBS_LOCK:
                job = JOBS.get(job_id)
                vista = {k: job.get(k) for k in _CAMPI_AVANZAMENTO} if job else None
            if vista is None or vista["status"] in ("done", "error", "cancelled", "continua"):
                finito = True
                yield json.dumps(_riga_finale(job_id, legame), ensure_ascii=False) + "\n"
                return
            adesso = time.monotonic()
            if vista != ultimo or adesso - ultimo_invio > BATTITO_S:
                yield json.dumps(vista, ensure_ascii=False) + "\n"
                ultimo, ultimo_invio = vista, adesso
            time.sleep(0.4)
    finally:
        if not finito:
            with JOBS_LOCK:
                if job_id in JOBS:
                    JOBS[job_id]["cancel"] = True


@app.post("/api/compare")
def compare():
    """ONLINE: avvia (o continua) un confronto e ne manda l'avanzamento in streaming (_flusso).

    Corpo JSON (lo scrive ui/js/carica.js):
      {"a": {"pathname": "caricati/<32 hex>/<nome>", "nome": "<nome originale>"}, "b": {...},
       "opzioni": {"model", "dpi", "lang", "tolerant", "preprocess", "ripetute", "ignore"},   stessi valori
                  della FormData dell'originale ('1'/'0' per le caselle), validati allo stesso modo;
                  in più "solo_testo" ('1' se manca): confronto sul solo testo, vedi run_compare;
       "job_id": "<12 hex>"   l'id del confronto: la pagina lo sceglie e lo manda fin dal primo giro;
       "stato": {...}         solo nei giri dopo il primo: lo stato della riga "continua" del giro prima, così
                              com'è, con il suo "sigillo" (_sigillo_stato). Senza stato è un primo giro.}
    I documenti li ha già caricati il browser nello store (/api/blob/token); qui arrivano solo i pathname, che
    devono essere quelli dei caricamenti (blob_store.CARICATI_RE): nessun altro file dello store è raggiungibile.
    Risposte prima dello streaming: 400 richiesta o stato non validi, 401 utente senza storico senza sessione,
    404 id di un confronto di un altro utente, 429 troppi confronti in coda.
    """
    inizio = time.monotonic()
    username, _ = _identita()
    if _coda_piena(username):
        return jsonify({"error": f"Hai già {CODA_MAX_PER_UTENTE} confronti in coda: aspetta che finiscano."}), 429
    dati = request.get_json(silent=True)
    if not isinstance(dati, dict):
        return jsonify({"error": "Richiesta non valida."}), 400
    documenti = []
    for lato in ("a", "b"):
        d = dati.get(lato) if isinstance(dati.get(lato), dict) else {}
        pathname, nome = str(d.get("pathname") or ""), str(d.get("nome") or "")[:255]
        if not blob_store.CARICATI_RE.match(pathname) or not nome.strip():
            return jsonify({"error": "Servono due documenti."}), 400
        documenti.append({"pathname": pathname, "nome": nome})

    # Firma staccata .p7s: non è un formato "sbagliato" ma un file incompleto. Lo si dice con le parole giuste
    # invece del generico "Formato non supportato".
    for d in documenti:
        if _e_firma_staccata(d["nome"]):
            return jsonify({"error": f"«{d['nome']}» — {MSG_STACCATA}."}), 400
        d["ext"] = _estensione_ammessa(d["nome"])
        if d["ext"] is None:
            return jsonify({"error": "Formato non supportato. Ammessi: PDF (anche firmati: .p7m, .tsd, .m7m o firma "
                                     "dentro il PDF), immagini, Word (.docx), Excel (.xlsx), testo."}), 400

    # Tutti i valori delle opzioni sono validati/whitelistati lato server: la UI ne
    # offre di fissi, ma una POST artigianale potrebbe inviarne di arbitrari.
    opz = dati.get("opzioni") if isinstance(dati.get("opzioni"), dict) else {}
    model = _clean_model(str(opz.get("model") or ""))
    dpi = _form_int(opz.get("dpi"), default=200, lo=72, hi=400)
    lang = _clean_lang(str(opz.get("lang") or ""))
    tolerant = str(opz.get("tolerant", "0")) in ("1", "true", "on")
    preprocess = str(opz.get("preprocess", "1")) not in ("0", "false", "off")
    ignore_raw = str(opz.get("ignore") or "").splitlines()
    ripetute = str(opz.get("ripetute", "1")) not in ("0", "false", "off")
    # «Solo il testo»: acceso se non detto, anche per chi chiama senza l'opzione (profili e script di prima)
    solo_testo = str(opz.get("solo_testo", "1")) not in ("0", "false", "off")

    # Primo giro o giro dopo? Revisione di sicurezza del 14/12/2026: lo dice lo STATO, non l'id. La pagina manda
    # l'id fin dal primo giro (lo sceglie lei, carica.js nuovoId, per metterlo subito nello Storico) e il codice di
    # prima prendeva ogni richiesta con un id per una continuazione: così per gli utenti senza storico il
    # segnalino del confronto non veniva mai scritto e i loro confronti restavano nello storico dopo «Esci».
    #   - giro dopo il primo: c'è lo stato del giro prima, con il sigillo messo dal server (_sigillo_stato);
    #   - primo giro: niente stato (uno stato senza id si ignora: niente letture OCR da seminare in cache).
    id_dato = dati.get("job_id") if isinstance(dati.get("job_id"), str) else ""
    id_dato = id_dato if re.fullmatch(r"[0-9a-f]{12}", id_dato) else ""
    stato_grezzo = dati.get("stato") if isinstance(dati.get("stato"), dict) else {}
    continua = bool(id_dato and stato_grezzo)
    job_id = id_dato or uuid.uuid4().hex[:12]
    chi = g.get("chi") or {}
    effimero = bool(chi.get("senza_storico"))
    # A cosa è legato il sigillo oltre che all'utente: per chi è senza storico alla sessione (non si rinnova mai,
    # e i suoi confronti finiscono con lei); per gli altri a niente, perché la loro sessione si rinnova a metà.
    legame = (chi.get("sessione") or "") if effimero else ""
    if effimero and not legame:
        return jsonify({"error": "Entra dalla pagina di accesso per fare un confronto."}), 401
    if continua:
        stato = _stato_pulito(stato_grezzo)
        sigillo = stato_grezzo.get("sigillo")
        if not (isinstance(sigillo, str)
                and hmac.compare_digest(sigillo, _sigillo_stato(job_id, username, legame, stato))):
            return jsonify({"error": "Il confronto non può continuare (stato non valido o di un'altra sessione): "
                                     "avviarlo di nuovo."}), 400
    else:
        stato = _stato_pulito(None)
        if id_dato and not chi.get("admin", True):
            # L'id proposto dal browser non deve essere quello di un confronto di qualcun altro: un utente normale
            # che ne conoscesse uno lo riscriverebbe. (L'admin gestisce comunque tutti i confronti: per lui niente
            # lettura dello storico in più.) Lo stesso utente può rifare un suo confronto con lo stesso id: è
            # quello che fa la pagina quando un primo giro cade a metà.
            esistente = get_job(job_id)
            if esistente is not None and not _puo_gestire(esistente):
                return jsonify({"error": "Confronto non trovato."}), 404
        if effimero:
            # Utente senza storico: il confronto si cancella alla fine della sessione (storico.togli_effimeri). Il
            # segnalino si scrive al primo giro, così anche un confronto lasciato a metà sparisce.
            storico.segna_effimero(username, legame, job_id)

    with JOBS_LOCK:
        JOBS[job_id] = {
            "id": job_id, "creato": stato["creato"],
            "status": "queued", "message": "In coda...", "cancel": False,
            "proprietario": username,   # chi può annullarlo, eliminarlo, annotarlo (oltre agli admin)
            "name_a": documenti[0]["nome"], "name_b": documenti[1]["nome"],
            "total_pages": 0, "current_page": 0, "results": [],
            **({"effimero": True} if effimero else {}),
        }
    prune_old_jobs()

    threading.Thread(
        target=_lavora,
        args=(job_id, documenti[0], documenti[1],
              (model, dpi, lang, tolerant, preprocess, ignore_raw, ripetute, solo_testo), stato, inizio + BUDGET_S,
              (username, legame) if effimero else None),
        daemon=True,
    ).start()
    return Response(_flusso(job_id, legame), mimetype="application/x-ndjson",
                    headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


# Tetto ai caricamenti di un utente normale (revisione di sicurezza del 14/12/2026): ogni documento caricato è
# un'operazione a pagamento dello store (2.000 al mese nel piano) e spazio occupato fino alla pulizia. Senza tetto
# un account (o chi ne ha preso il cookie) poteva consumare da solo la quota di tutti con uno script. 40 documenti
# l'ora sono 20 confronti: a mano non ci si arriva. Non vale per l'amministratore. I contatori stanno nella RAM
# dell'istanza, come il freno ai tentativi: è un freno, non un conto esatto.
CARICAMENTI_MAX_ORA = max(2, int(os.environ.get("CONFRONTO_CARICAMENTI_ORA", "40")))
_CARICAMENTI: dict[str, list[float]] = {}        # username -> momenti (epoch) dei permessi dati nell'ultima ora


def _troppi_caricamenti(username: str, ora: float | None = None) -> bool:
    """Segna un permesso di caricamento in più per l'utente; True se nell'ultima ora ne ha già avuti
    CARICAMENTI_MAX_ORA (e allora non lo segna)."""
    adesso = ora if ora is not None else time.time()
    with _TENTATIVI_LOCK:
        recenti = [t for t in _CARICAMENTI.get(username, []) if adesso - t < 3600]
        pieno = len(recenti) >= CARICAMENTI_MAX_ORA
        if not pieno:
            recenti.append(adesso)
        _CARICAMENTI[username] = recenti
        return pieno


@app.post("/api/blob/token")
def blob_token():
    """ONLINE: il client di Vercel Blob (upload() in ui/js/vendor, usato da ui/js/carica.js) chiede qui il permesso
    di caricare UN documento. Richiesta e risposta sono quelle di handleUpload di @vercel/blob 2.4.0:
    {"type": "blob.generate-client-token", "payload": {"pathname": ...}} → {"type": ..., "clientToken": ...}.
    Il token vale solo per un pathname caricati/<32 esadecimali>/<nome> con un formato che il confronto legge,
    fino a 200 MB e per un'ora: il resto dello store (lo storico) dal browser non si tocca. Chi chiama ha già
    passato _password_gate: è l'autorizzazione che la documentazione di Vercel chiede prima di dare il token."""
    dati = request.get_json(silent=True) or {}
    if dati.get("type") != "blob.generate-client-token" or not isinstance(dati.get("payload"), dict):
        return jsonify({"error": "Richiesta non valida."}), 400
    pathname = str(dati["payload"].get("pathname") or "")
    if not blob_store.CARICATI_RE.match(pathname):
        return jsonify({"error": "Percorso di caricamento non valido."}), 400
    nome = pathname.rsplit("/", 1)[1]
    if _e_firma_staccata(nome):
        return jsonify({"error": f"«{nome}» — {MSG_STACCATA}."}), 400
    if _estensione_ammessa(nome) is None:
        return jsonify({"error": "Formato non supportato."}), 400
    if not blob_store.attivo():
        return jsonify({"error": "Store dei documenti non configurato (BLOB_READ_WRITE_TOKEN)."}), 503
    username, admin = _identita()
    if not admin and _troppi_caricamenti(username):
        return jsonify({"error": f"Hai caricato {CARICAMENTI_MAX_ORA} documenti nell'ultima ora: è il massimo. "
                                 "Riprova più tardi."}), 429
    return jsonify({"type": "blob.generate-client-token", "clientToken": blob_store.token_cliente(pathname)})


@app.post("/api/blob/elimina")
def blob_elimina():
    """ONLINE: il browser cancella i documenti che ha caricato per un confronto che non parte o che annulla
    (quelli dei confronti finiti li cancella già _lavora). Solo pathname di caricamento, al massimo 10."""
    dati = request.get_json(silent=True) or {}
    pathnames = [p for p in (dati.get("pathnames") or []) if isinstance(p, str) and blob_store.CARICATI_RE.match(p)]
    pathnames = pathnames[:10]
    if pathnames and blob_store.attivo():
        blob_store.elimina(pathnames)
    return jsonify({"ok": True, "eliminati": len(pathnames)})


@app.get("/api/pulizia")
def pulizia():
    """ONLINE: toglie dallo store i confronti più vecchi di 30 giorni e i documenti caricati e abbandonati.
    La chiama ogni giorno il cron di Vercel (vercel.json, con CRON_SECRET); a mano solo l'admin (utente principale):
    gli utenti normali di utenti.py non c'entrano con la manutenzione dello store."""
    if not _e_il_cron() and not _identita()[1]:
        return jsonify({"error": "Riservato all'amministratore."}), 403
    esito = storico.pulisci()
    # confronti degli utenti senza storico usciti senza «Esci»: la loro sessione è scaduta
    esito["effimeri"] = len(storico.togli_effimeri())
    # copie vecchie dell'elenco degli utenti (blob_store.metti_con_copia), rimaste da una scrittura interrotta
    try:
        esito["copie_utenti"] = utenti.pulisci_copie()
    except Exception as exc:  # noqa: BLE001 - riprova domani; il resto della pulizia è fatto
        print(f"pulizia delle copie dell'elenco utenti non riuscita: {exc}", flush=True)
    # segni dei biglietti d'ingresso del Portale già usati (_chi_dal_biglietto): dopo un'ora non servono più,
    # un biglietto vale 60 secondi
    try:
        if blob_store.attivo():
            esito["biglietti"] = blob_store.pulisci_vecchi(_BIGLIETTI_PREFISSO, 3600)
    except Exception as exc:  # noqa: BLE001 - riprova domani
        print(f"pulizia dei biglietti del Portale non riuscita: {exc}", flush=True)
    print(f"pulizia dello store: {esito}", flush=True)
    return jsonify({"ok": True, **esito})


@app.post("/api/jobs/<job_id>/cancel")
def cancel_job(job_id: str):
    with JOBS_LOCK:
        if job_id not in JOBS:
            return jsonify({"error": "Job non trovato."}), 404
        if not _puo_gestire(JOBS[job_id]):
            return jsonify({"error": "Puoi annullare solo i confronti che hai avviato tu."}), 403
        JOBS[job_id]["cancel"] = True
    return jsonify({"ok": True})


def _done_snapshot(job_id: str) -> dict | None:
    """Il confronto finito, se chi chiama lo può vedere (_puo_vedere); altrimenti None (→ 404)."""
    job = get_job(job_id)
    return job if job and job.get("status") == "done" and _puo_vedere(job_id, job) else None


@app.get("/api/jobs/<job_id>/report.docx")
def job_report_docx(job_id: str):
    snap = _done_snapshot(job_id)
    if snap is None:
        return jsonify({"error": "Report non disponibile."}), 404
    try:
        data = build_report_docx(snap)
    except ImportError:
        return jsonify({"error": "Modulo 'python-docx' mancante. Esegui: pip install python-docx"}), 500
    return Response(data,
        mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="report_confronto.docx"'})


@app.get("/api/jobs/<job_id>/report.xlsx")
def job_report_xlsx(job_id: str):
    snap = _done_snapshot(job_id)
    if snap is None:
        return jsonify({"error": "Report non disponibile."}), 404
    try:
        data = build_report_xlsx(snap)
    except ImportError:
        return jsonify({"error": "Modulo 'openpyxl' mancante. Esegui: pip install openpyxl"}), 500
    return Response(data,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="differenze_confronto.xlsx"'})


@app.get("/api/jobs/<job_id>/report.pdf")
def job_report_pdf(job_id: str):
    snap = _done_snapshot(job_id)
    if snap is None:
        return jsonify({"error": "Report non disponibile."}), 404
    data = build_report_pdf(snap)
    return Response(data, mimetype="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="report_confronto.pdf"'})


@app.get("/api/jobs/<job_id>/page/<int:page>/<side>")
def page_preview(job_id: str, page: int, side: str):
    """Anteprima JPEG di una pagina (side: 'a' o 'b'; ?v=proc = vista OCR)."""
    if side not in ("a", "b"):
        return jsonify({"error": "side deve essere 'a' o 'b'."}), 400
    if not _puo_vedere(job_id):
        return jsonify({"error": "Anteprima non disponibile."}), 404
    key = f"{page}{side}" + ("p" if request.args.get("v") == "proc" else "")
    # ONLINE: le anteprime stanno solo nello store (zip a parti, storico.anteprima), mai nella RAM dell'istanza:
    # vista OCR assente (pagina non scansionata) → l'originale, come nella versione da PC
    img = (storico.anteprima(job_id, key)
           or (storico.anteprima(job_id, f"{page}{side}") if key.endswith("p") else None))
    if img is None:
        return jsonify({"error": "Anteprima non disponibile."}), 404
    return Response(img, mimetype="image/jpeg")


@app.get("/api/jobs/<job_id>")
def job_status(job_id: str):
    job = get_job(job_id)
    if job is None or not _puo_vedere(job_id, job):
        return jsonify({"error": "Confronto non trovato (forse eliminato o scaduto)."}), 404
    job.pop("stato", None)          # ONLINE: lo stato per il giro dopo (testi OCR) serve solo allo streaming
    job.pop("cancel", None)
    return jsonify(job)


@app.delete("/api/jobs/<job_id>")
def job_delete(job_id: str):
    """Elimina un confronto dallo storico (e dalla RAM se finito): solo chi l'ha avviato o un admin."""
    if not _puo_gestire(get_job(job_id)):
        return jsonify({"error": "Puoi eliminare solo i confronti che hai avviato tu."}), 403
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job and job.get("status") not in ("done", "error", "cancelled", "continua"):
            return jsonify({"error": "Confronto in corso: annullalo prima."}), 409
        JOBS.pop(job_id, None)
        PREVIEWS.pop(job_id, None)
    storico.elimina(job_id)
    return jsonify({"ok": True})


@app.get("/api/storico")
def storico_lista():
    """Riassunti dei confronti di cui il browser conosce l'id (?ids=a,b,c). Un utente normale riceve solo quelli
    suoi (proprietario nel riassunto, storico._CAMPI_RIASSUNTO); l'admin tutti."""
    ids = [i for i in request.args.get("ids", "").split(",") if i]
    username, admin = _identita()
    confronti = [r for r in storico.riassunti(ids) if admin or r.get("proprietario") == username]
    return jsonify({"confronti": confronti})


@app.put("/api/jobs/<job_id>/revisione")
def job_revisione(job_id: str):
    """Stato di revisione di una differenza: {"chiave": "r:o", "stato":
    "vista"|"ok"|"dubbio"|"", "nota": "..."}. Stato vuoto e nota vuota =
    tolta. Salvato nel job (RAM e storico), finisce nell'export Excel."""
    dati = request.get_json(silent=True) or {}
    chiave = str(dati.get("chiave", ""))
    stato = str(dati.get("stato") or "")
    nota = str(dati.get("nota") or "")[:1000]
    if not re.fullmatch(r"\d{1,5}:\d{1,6}", chiave) or (stato and stato not in _STATI_REVISIONE):
        return jsonify({"error": "Dati di revisione non validi."}), 400
    job = get_job(job_id)
    if job is None or job.get("status") != "done" or not _puo_vedere(job_id, job):
        return jsonify({"error": "Confronto non trovato."}), 404
    if not _puo_gestire(job):
        return jsonify({"error": "Puoi annotare solo i confronti che hai avviato tu."}), 403
    rev = dict(job.get("revisione") or {})
    if stato or nota:
        rev[chiave] = {"stato": stato, "nota": nota}
    else:
        rev.pop(chiave, None)
    with JOBS_LOCK:
        if job_id in JOBS:
            JOBS[job_id]["revisione"] = rev
    storico.aggiorna(job_id, revisione=rev)
    return jsonify({"ok": True, "revisione": rev})


def avvia():
    """Fa partire il server e non torna finché il processo non viene chiuso.

    È il corpo di `python server.py`, messo in una funzione perché lo richiama anche autonomo.py (la versione
    autonoma da inviare, costruita da build-autonomo.bat): quello prepara le variabili d'ambiente (login spento,
    porta, cartella dei dati) PRIMA di importare questo modulo, poi chiama avvia(). HOST e PORT si leggono qui e
    non all'import proprio per questo.
    """
    # Ascolto locale di default; in LAN il portale passa il proprio HOST alle app
    # che avvia, così i PC della rete raggiungono l'app invece di trovarsi un
    # link morto. L'accesso resta protetto dal gate SSO.
    HOST = os.environ.get("HOST", "127.0.0.1")
    _controlla_esposizione(HOST, SSO_SPENTO, _login_configurato())
    PORT = int(os.environ.get("PORT", "5001"))
    indirizzo = f"http://{'localhost' if HOST == '0.0.0.0' else HOST}:{PORT}"
    print(f"Confronta documenti — {indirizzo}" + (" (e in LAN)" if HOST == "0.0.0.0" else ""))
    if HOST == "0.0.0.0":
        # indirizzi da dare ai colleghi (server in rete, installa-server-rete.ps1)
        import socket
        try:
            ips = sorted({a for a in socket.gethostbyname_ex(socket.gethostname())[2]
                          if not a.startswith(("127.", "169.254."))})
        except OSError:
            ips = []
        for a in [socket.gethostname()] + ips:
            print(f"  in rete: http://{a}:{PORT}")
        login = ("password (CONFRONTO_PASSWORD)" if _login_configurato() else
                 "nessuno (rete interna)" if SSO_SPENTO else "portale Suite Cosedil")
        print(f"  login: {login}"
              f" · confronti in parallelo: {MAX_PARALLELI} · dati: {storico.DATI}", flush=True)
    prune_cache(max_age_days=30)
    storico.pulisci()
    if getattr(sys, "frozen", False) and os.environ.get("CONFRONTO_BROWSER", "on").lower() != "off":
        # exe standalone: apri il browser da solo dopo l'avvio (CONFRONTO_BROWSER=off per le prove automatiche)
        import webbrowser
        threading.Timer(1.5, lambda: webbrowser.open(indirizzo)).start()
    try:
        from waitress import serve
        serve(app, host=HOST, port=PORT, threads=8)
    except ImportError:
        app.run(host=HOST, port=PORT, debug=False)


if __name__ == "__main__":
    avvia()
