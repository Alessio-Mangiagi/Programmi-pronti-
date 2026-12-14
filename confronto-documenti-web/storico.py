# "><(((º> sabusabu <º)))><"
"""
Storico dei confronti di Confronto Documenti ONLINE: ogni confronto finito resta consultabile (report, anteprime,
revisione) per CONFRONTO_STORICO_GIORNI giorni (30), come nella versione da PC. I file caricati NON si conservano:
solo il risultato (testo estratto, differenze) e le anteprime JPEG.

Stesse funzioni di confronto-documenti/storico.py (salva, carica, anteprima, aggiorna, elimina, riassunti, pulisci),
che server.py chiama senza sapere dove stanno i dati. Due posti possibili:

  - store Vercel Blob (blob_store.attivo(), cioè online): storico/<id>/job.json, storico/<id>/riassunto.json e
    storico/<id>/anteprime-<n>.zip. Le anteprime stanno in pochi zip per confronto (un'operazione invece di una
    per pagina, vedi blob_store.py): uno per ogni giro di /api/compare che le ha fatte (server._fase_anteprime),
    di solito uno solo. L'istanza che li scarica li tiene in <DATI>/anteprime-cache per le pagine dopo.
    riassunto.json c'è perché l'elenco Storico chiede fino a 100 confronti insieme: scaricare 100 job.json interi
    (il testo di ogni pagina) sarebbe lento e consumerebbe il traffico del piano.
  - disco (<DATI>/storico/<id>/job.json + anteprime-<n>.zip): solo per le prove in locale senza store (tests/).

Riservatezza: chi conosce l'id (12 caratteri casuali) può aprire il confronto, come un link condiviso, ma solo dopo
il login dell'app. L'elenco dello storico lo tiene il browser di chi ha fatto i confronti. Dal 14/12/2026 gli utenti
normali (utenti.py) aprono solo i confronti loro, anche conoscendo l'id (server._puo_vedere).

Confronti "effimeri" (utenti con senza_storico, dal 14/12/2026): per ognuno c'è un segnalino vuoto
effimeri/<utente>/<scadenza>-<sessione>/<id> (su disco: <DATI>/effimeri/...). Quando la sessione finisce (Esci, o
scadenza passata: la controllano l'accesso, l'uscita e il cron giornaliero) togli_effimeri cancella confronto,
anteprime e segnalino: di quell'utente non resta storico.
"""

import io
import json
import os
import re
import shutil
import threading
import time
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import blob_store
from confronta_pdf import DATA_DIR

DATI = DATA_DIR
CARTELLA = DATI / "storico"                        # solo senza store (prove in locale)
CACHE_ANTEPRIME = DATI / "anteprime-cache"         # zip delle anteprime già scaricati da questa istanza
CACHE_ANTEPRIME_MAX = 30                           # zip tenuti in /tmp (il disco dell'istanza è limitato)
MAX_PARTI = 1000                                   # parti di anteprime di un confronto (limite di sicurezza)
GIORNI = int(os.environ.get("CONFRONTO_STORICO_GIORNI", "30"))
# File caricati dal browser e mai usati (pagina chiusa durante il caricamento o il confronto): via dopo un giorno.
ORE_CARICATI = 24

_ID = re.compile(r"^[0-9a-f]{12}$")
_CHIAVE = re.compile(r"^\d{1,5}[ab]p?$")
_LOCK = threading.Lock()
# "proprietario" (dal 14/12/2026, utenti in più: utenti.py): l'elenco Storico di un utente normale mostra solo i
# confronti suoi (server.storico_lista). I riassunti scritti prima non l'hanno: li vede solo l'amministratore.
_CAMPI_RIASSUNTO = ("id", "name_a", "name_b", "message", "diff_count", "creato", "status", "proprietario")


def _valido(job_id: str) -> bool:
    """Solo id generati dal server (12 esadecimali): niente percorsi o pathname arbitrari."""
    return bool(_ID.match(job_id or ""))


def _dir(job_id: str) -> Path | None:
    """Cartella del job su disco (modalità senza store), solo per id validi."""
    return CARTELLA / job_id if _valido(job_id) else None


def _riassunto(job: dict) -> dict:
    return {k: job.get(k) for k in _CAMPI_RIASSUNTO}


def _zip_anteprime(anteprime: dict[str, bytes]) -> bytes:
    """Le anteprime JPEG in un zip senza compressione (il JPEG è già compresso: comprimerlo costa solo tempo)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
        for chiave, jpg in anteprime.items():
            if _CHIAVE.match(chiave):
                z.writestr(f"{chiave}.jpg", jpg)
    return buf.getvalue()


def salva_parte(job_id: str, numero: int, anteprime: dict[str, bytes]):
    """Salva le anteprime JPEG fatte in un giro come parte numero `numero` (0, 1, ...). Chiave = "3a", "3bp"..."""
    if not _valido(job_id) or not 0 <= numero < MAX_PARTI:
        return
    dati = _zip_anteprime(anteprime)
    if blob_store.attivo():
        blob_store.metti(f"storico/{job_id}/anteprime-{numero}.zip", dati, "application/zip")
        return
    d = _dir(job_id)
    d.mkdir(parents=True, exist_ok=True)
    (d / f"anteprime-{numero}.zip").write_bytes(dati)


def salva(job_id: str, job: dict, anteprime: dict[str, bytes] | None = None, nuovo: bool = False):
    """Salva il job. nuovo=True a fine confronto: scrive anche riassunto.json (elenco Storico e data da cui conta
    la scadenza). Senza, quando cambia solo la revisione (aggiorna). `anteprime`, se date, vanno nella parte 0
    (come lo storico dell'originale, che le riceveva qui: lo usano i test)."""
    if not _valido(job_id):
        return
    if anteprime:
        salva_parte(job_id, 0, anteprime)
    dati = {k: v for k, v in job.items() if k != "cancel"}
    if blob_store.attivo():
        blob_store.metti(f"storico/{job_id}/job.json",
                         json.dumps(dati, ensure_ascii=False).encode(), "application/json")
        if nuovo:
            blob_store.metti(f"storico/{job_id}/riassunto.json",
                             json.dumps(_riassunto(dati), ensure_ascii=False).encode(), "application/json")
        return
    d = _dir(job_id)
    with _LOCK:
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / "job.json.tmp"
        tmp.write_text(json.dumps(dati, ensure_ascii=False), encoding="utf-8")
        tmp.replace(d / "job.json")              # scrittura atomica


def carica(job_id: str) -> dict | None:
    """Il job salvato, None se non c'è (mai salvato, eliminato, scaduto). Online lo si rilegge ogni volta dallo
    store: la revisione può averlo cambiato un'altra istanza un attimo prima."""
    if not _valido(job_id):
        return None
    if blob_store.attivo():
        dati = blob_store.leggi(f"storico/{job_id}/job.json")
        try:
            return json.loads(dati) if dati is not None else None
        except ValueError:
            return None
    d = _dir(job_id)
    if not (d / "job.json").is_file():
        return None
    try:
        return json.loads((d / "job.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


# Per ogni confronto già aperto da questa istanza: {chiave anteprima: numero della parte}. Le parti non cambiano
# dopo il salvataggio, quindi l'indice resta buono finché l'istanza vive (al massimo INDICI_MAX confronti).
_INDICI: dict[str, dict[str, int]] = {}
INDICI_MAX = 200


def _parte_locale(job_id: str, numero: int) -> Path | None:
    """La parte `numero` delle anteprime del job come file locale, None se non esiste. Online la scarica dallo
    store la prima volta che questa istanza la chiede e la tiene in CACHE_ANTEPRIME (al massimo
    CACHE_ANTEPRIME_MAX zip: /tmp è piccolo e condiviso con i documenti in lavorazione)."""
    if not blob_store.attivo():
        f = _dir(job_id) / f"anteprime-{numero}.zip"
        return f if f.is_file() else None
    CACHE_ANTEPRIME.mkdir(parents=True, exist_ok=True)
    f = CACHE_ANTEPRIME / f"{job_id}-{numero}.zip"
    if f.is_file():
        return f
    dati = blob_store.leggi(f"storico/{job_id}/anteprime-{numero}.zip")
    if dati is None:
        return None
    with _LOCK:
        tmp = f.with_name(f.name + ".tmp")
        tmp.write_bytes(dati)
        tmp.replace(f)
        vecchi = sorted(CACHE_ANTEPRIME.glob("*.zip"), key=lambda p: p.stat().st_mtime)
        for p in vecchi[:max(0, len(vecchi) - CACHE_ANTEPRIME_MAX)]:
            p.unlink(missing_ok=True)
    return f


def _indice(job_id: str) -> dict[str, int]:
    """{chiave: parte} di tutte le anteprime del job: legge le parti 0, 1, ... fino alla prima che manca."""
    if job_id in _INDICI:
        return _INDICI[job_id]
    indice: dict[str, int] = {}
    for numero in range(MAX_PARTI):
        f = _parte_locale(job_id, numero)
        if f is None:
            break
        try:
            with zipfile.ZipFile(f) as z:
                for nome in z.namelist():
                    indice.setdefault(nome.removesuffix(".jpg"), numero)
        except zipfile.BadZipFile:           # copia rovinata (istanza fermata a metà scrittura): via, si riscarica
            f.unlink(missing_ok=True)
            return {}
    if indice:                               # un indice vuoto (store irraggiungibile, job appena cancellato) non si tiene
        if len(_INDICI) >= INDICI_MAX:
            _INDICI.pop(next(iter(_INDICI)))
        _INDICI[job_id] = indice
    return indice


def anteprima(job_id: str, chiave: str) -> bytes | None:
    """JPEG di una pagina ("3a", "3bp" = vista OCR), None se non c'è."""
    if not _valido(job_id) or not _CHIAVE.match(chiave):
        return None
    numero = _indice(job_id).get(chiave)
    if numero is None:
        return None
    f = _parte_locale(job_id, numero)
    if f is None:
        return None
    try:
        with zipfile.ZipFile(f) as z:
            return z.read(f"{chiave}.jpg")
    except (KeyError, zipfile.BadZipFile):
        return None


def aggiorna(job_id: str, **campi) -> dict | None:
    """Aggiorna campi del job salvato (es. revisione) e lo riscrive (solo job.json: anteprime e riassunto
    restano quelli del salvataggio)."""
    with _LOCK:
        job = carica(job_id)
    if job is None:
        return None
    job.update(campi)
    salva(job_id, job)
    return job


def elimina(job_id: str) -> bool:
    if not _valido(job_id):
        return False
    _INDICI.pop(job_id, None)
    if blob_store.attivo():
        # quante parti di anteprime ci sono lo dice solo l'elenco dello store (un'operazione: eliminare è raro)
        blob_store.elimina([b.pathname for b in blob_store.elenca(f"storico/{job_id}/")])
        for f in CACHE_ANTEPRIME.glob(f"{job_id}-*.zip"):
            f.unlink(missing_ok=True)
        return True
    d = _dir(job_id)
    if not d.is_dir():
        return False
    with _LOCK:
        shutil.rmtree(d, ignore_errors=True)
    return True


def riassunti(ids: list[str]) -> list[dict]:
    """Dati essenziali dei confronti richiesti (quelli ancora presenti), per l'elenco Storico."""
    out = []
    for job_id in [i for i in ids if _valido(i)][:200]:
        if blob_store.attivo():
            dati = blob_store.leggi(f"storico/{job_id}/riassunto.json")
            try:
                job = json.loads(dati) if dati is not None else None
            except ValueError:
                job = None
        else:
            job = carica(job_id)
        if job:
            out.append(_riassunto(job))
    return out


def pulisci() -> dict:
    """Toglie i confronti più vecchi di GIORNI giorni e i file caricati abbandonati da più di ORE_CARICATI ore.
    Su disco la chiama server.py all'avvio (come la versione da PC); online la chiama una volta al giorno il cron
    di Vercel (/api/pulizia, vercel.json). Ritorna quanti blob/cartelle ha tolto, per il log del cron."""
    if not blob_store.attivo():
        if not CARTELLA.is_dir():
            return {"storico": 0}
        limite = time.time() - GIORNI * 86400
        tolti = 0
        for d in CARTELLA.iterdir():
            f = d / "job.json"
            try:
                if d.is_dir() and (not f.is_file() or f.stat().st_mtime < limite):
                    shutil.rmtree(d, ignore_errors=True)
                    tolti += 1
            except OSError:
                pass
        return {"storico": tolti}

    adesso = datetime.now(timezone.utc)
    # Un confronto scade guardando il suo riassunto.json, scritto una volta sola a fine confronto (job.json si
    # riscrive a ogni revisione e la sua data non dice quando il confronto è stato fatto). Una cartella senza
    # riassunto è un confronto mai finito (anteprime dei primi giri, pagina chiusa a metà): scade come i documenti
    # caricati abbandonati, ORE_CARICATI ore dopo il suo blob più recente.
    tutti: dict[str, list[str]] = {}
    data_riassunto: dict[str, datetime] = {}
    data_ultimo: dict[str, datetime] = {}
    for b in blob_store.elenca("storico/"):
        parti = b.pathname.split("/")
        if len(parti) != 3:
            continue
        job_id = parti[1]
        tutti.setdefault(job_id, []).append(b.pathname)
        if parti[2] == "riassunto.json":
            data_riassunto[job_id] = b.uploaded_at
        data_ultimo[job_id] = max(data_ultimo.get(job_id, b.uploaded_at), b.uploaded_at)
    def scaduto(job_id: str) -> bool:
        if job_id in data_riassunto:
            return adesso - data_riassunto[job_id] > timedelta(days=GIORNI)
        return adesso - data_ultimo[job_id] > timedelta(hours=ORE_CARICATI)

    scaduti = [job_id for job_id in tutti if scaduto(job_id)]
    via = [p for job_id in scaduti for p in tutti[job_id]]
    caricati = [b.pathname for b in blob_store.elenca("caricati/")
                if adesso - b.uploaded_at > timedelta(hours=ORE_CARICATI)]
    blob_store.elimina(via + caricati)
    return {"storico": len(scaduti), "caricati": len(caricati)}


# --------------------------------------------------------------------------- confronti effimeri

_SESSIONE_RE = re.compile(r"^(\d{9,11})-([0-9a-f]{16})$")
_UTENTE_RE = re.compile(r"^[a-z0-9._-]{1,40}$")
CARTELLA_EFFIMERI = DATI / "effimeri"              # solo senza store (prove in locale)


def segna_effimero(utente: str, sessione: str, job_id: str) -> None:
    """Segna il confronto job_id come da cancellare alla fine della sessione `sessione` ("<scadenza>-<16 hex>",
    da server._sessione_corrente) di `utente`. Un segnalino vuoto: costa una scrittura per confronto."""
    if not (_valido(job_id) and _UTENTE_RE.match(utente or "") and _SESSIONE_RE.match(sessione or "")):
        return
    if blob_store.attivo():
        blob_store.metti(f"effimeri/{utente}/{sessione}/{job_id}", b"", "text/plain")
        return
    d = CARTELLA_EFFIMERI / utente / sessione
    d.mkdir(parents=True, exist_ok=True)
    (d / job_id).write_bytes(b"")


def _segnalini(prefisso: str) -> list[tuple[str, str, str, str]]:
    """(utente, sessione, job_id, riferimento da cancellare) dei segnalini sotto `prefisso` (relativo a
    effimeri/). Il riferimento è il pathname nello store o il percorso su disco."""
    out = []
    if blob_store.attivo():
        for b in blob_store.elenca("effimeri/" + prefisso):
            parti = b.pathname.split("/")
            if len(parti) == 4:
                out.append((parti[1], parti[2], parti[3], b.pathname))
        return out
    base = CARTELLA_EFFIMERI / prefisso if prefisso else CARTELLA_EFFIMERI
    if not base.is_dir():
        return out
    for f in base.rglob("*"):
        if f.is_file():
            rel = f.relative_to(CARTELLA_EFFIMERI).parts
            if len(rel) == 3:
                out.append((rel[0], rel[1], rel[2], str(f)))
    return out


def effimero_segnato(utente: str, sessione: str, job_id: str) -> bool:
    """True se il segnalino del confronto c'è ancora, cioè se la sessione che l'ha fatto non è stata chiusa.
    Lo chiede server._lavora dopo aver salvato un confronto di un utente senza storico: se intanto l'utente è
    uscito («Esci» ha già tolto segnalino e confronto), quello appena salvato va cancellato subito.
    Online si guarda l'ELENCO dello store e non il contenuto del segnalino: la lettura di un blob appena
    cancellato può ancora dare la copia in cache per un minuto, l'elenco no."""
    if not (_valido(job_id) and _UTENTE_RE.match(utente or "") and _SESSIONE_RE.match(sessione or "")):
        return False
    return any(s[2] == job_id for s in _segnalini(f"{utente}/{sessione}/"))


def togli_effimeri(utente: str | None = None, sessione: str | None = None, ora: float | None = None) -> list[str]:
    """Cancella i confronti effimeri e i loro segnalini; ritorna gli id cancellati.
      - utente e sessione dati: quelli di quella sessione (Esci), anche se non è ancora scaduta;
      - altrimenti: quelli di tutte le sessioni già scadute (accesso, uscita, cron giornaliero).
    Le sessioni non ancora scadute degli altri non si toccano: chi sta lavorando non perde il confronto aperto."""
    adesso = ora if ora is not None else time.time()
    if utente and sessione:
        if not (_UTENTE_RE.match(utente) and _SESSIONE_RE.match(sessione)):
            return []
        segnalini = _segnalini(f"{utente}/{sessione}/")
    else:
        segnalini = [s for s in _segnalini("")
                     if (m := _SESSIONE_RE.match(s[1])) and int(m.group(1)) <= adesso]
    tolti = []
    for _, _, job_id, rif in segnalini:
        if _valido(job_id):
            elimina(job_id)
            tolti.append(job_id)
    if blob_store.attivo():
        blob_store.elimina([s[3] for s in segnalini])
    else:
        for s in segnalini:
            try:
                os.remove(s[3])
            except OSError:
                pass
        # cartelle di sessione rimaste vuote
        for d in sorted(CARTELLA_EFFIMERI.rglob("*"), reverse=True) if CARTELLA_EFFIMERI.is_dir() else []:
            if d.is_dir() and not any(d.iterdir()):
                d.rmdir()
    return tolti
