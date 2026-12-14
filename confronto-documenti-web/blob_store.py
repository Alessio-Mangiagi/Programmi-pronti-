# "><(((º> sabusabu <º)))><"
"""Store Vercel Blob privato di Confronto Documenti online: l'unico posto dove i dati durano fra una richiesta e
l'altra, perché su Vercel ogni richiesta può finire su un'istanza diversa e il disco (/tmp) è solo dell'istanza.

Cosa ci sta (pathname nello store `confronto-documenti-file`, regione fra1, accesso privato):

  caricati/<32 esadecimali>/<nome file>   i due documenti, mandati dal browser direttamente allo store (client
                                          upload: le funzioni Vercel accettano al massimo 4,5 MB per richiesta);
                                          si cancellano a fine confronto, quelli rimasti li toglie /api/pulizia
  storico/<job_id>/job.json               il confronto finito, come storico/<id>/job.json della versione da PC
  storico/<job_id>/riassunto.json         solo i campi dell'elenco Storico: l'elenco non scarica i job interi
  storico/<job_id>/anteprime.zip          tutte le anteprime JPEG in un file solo (vedi storico.py)

Perché pochi file grossi invece di tanti piccoli: sul piano Hobby le operazioni "avanzate" (put, list) sono 2.000
al mese e le "semplici" (download) 10.000; un'anteprima per file costerebbe centinaia di put a confronto.

Credenziali: BLOB_READ_WRITE_TOKEN, che Vercel mette da solo nelle variabili del progetto quando lo store è
collegato (in locale sta in .env.local, scaricato da `npx vercel env pull`, mai in git).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import time
from collections.abc import Iterator
from pathlib import Path

# Pathname ammessi per i file caricati dal browser: cartella casuale di 32 esadecimali (la sceglie ui/js/carica.js)
# e un nome senza "/" né caratteri di controllo. Il server legge SOLO pathname così, e solo dal suo store: un
# browser non può fargli scaricare altro (niente URL arbitrari, niente storico altrui spacciato per un caricamento).
CARICATI_RE = re.compile(r"^caricati/[0-9a-f]{32}/[^/\x00-\x1f]{1,200}$")
# Dimensione massima di un documento caricato: la stessa MAX_CONTENT_LENGTH (200 MB) della versione da PC.
MAX_CARICAMENTO = 200 * 1024 * 1024
ACCESSO = "private"


class BlobNonConfigurato(RuntimeError):
    """Manca BLOB_READ_WRITE_TOKEN: lo store non è collegato al progetto (o, in locale, manca .env.local)."""


def _token() -> str:
    token = os.environ.get("BLOB_READ_WRITE_TOKEN", "")
    if not token:
        raise BlobNonConfigurato("BLOB_READ_WRITE_TOKEN non impostata: collegare lo store Blob al progetto Vercel.")
    return token


def attivo() -> bool:
    """Vero se lo store è configurato. Senza, storico.py usa il disco come la versione da PC (prove in locale)."""
    return bool(os.environ.get("BLOB_READ_WRITE_TOKEN"))


def _sdk():
    """Il modulo sincrono dell'SDK ufficiale (pacchetto vercel-blob), importato solo quando serve: i test senza
    store non lo caricano."""
    from vercel.blob import sync as sdk
    return sdk


def metti(pathname: str, dati: bytes, tipo: str = "application/octet-stream", cache_secondi: int | None = None) -> None:
    """Scrive (o riscrive) un blob privato. È un'operazione "avanzata" del piano: usarla con parsimonia.
    cache_secondi: quanto la rete di Vercel può servire la copia vecchia dopo una riscrittura (minimo 60); None =
    valore dello store. Lo usa utenti.py, perché l'elenco degli utenti cambia (cambio password) e va visto presto."""
    _token()
    extra = {"cache_control_max_age": cache_secondi} if cache_secondi else {}
    _sdk().put_blob(pathname, dati, access=ACCESSO, content_type=tipo,
                    add_random_suffix=False, allow_overwrite=True, **extra)


def leggi(pathname: str) -> bytes | None:
    """Contenuto di un blob privato, None se non c'è (cancellato, scaduto, mai scritto)."""
    _token()
    sdk = _sdk()
    try:
        return sdk.get_blob(pathname, access=ACCESSO).body
    except sdk.BlobNotFoundError:
        return None


class CopiaVecchia(RuntimeError):
    """Lo store non dà la copia di adesso di un blob appena riscritto (vedi leggi_fresco): chi doveva modificarlo
    rinuncia e riprova più tardi, invece di riscriverlo partendo dalla copia vecchia."""


def leggi_fresco(pathname: str) -> bytes | None:
    """Come leggi, ma solo se il contenuto è quello di ADESSO; None se il blob non c'è.

    A cosa serve (revisione di sicurezza del 14/12/2026): un blob riscritto può essere servito ancora per un po'
    nella versione di prima (la rete di Vercel tiene una copia, vedi cache_secondi in metti). Per i file che si
    leggono, si modificano e si riscrivono interi (utenti/utenti.json) partire dalla copia vecchia annulla la
    modifica precedente: un utente tolto che ricompare, una password cambiata che torna quella di prima.
    Come lo si capisce: head_blob chiede i dati del blob direttamente allo store e dice la sua impronta (etag) di
    adesso; il contenuto scaricato vale solo se ha la stessa impronta. Se non coincide si riprova dall'indirizzo
    del blob con un parametro casuale (una richiesta mai vista prima non ha copie da cui essere servita); se
    ancora non coincide, CopiaVecchia. Costa un'operazione semplice in più: usarla solo prima di scrivere."""
    _token()
    sdk = _sdk()
    try:
        testa = sdk.head_blob(pathname)
        letto = sdk.get_blob(pathname, access=ACCESSO)
        if letto.metadata.etag == testa.etag:
            return letto.body
        letto = sdk.get_blob(f"{testa.url}?nc={os.urandom(8).hex()}", access=ACCESSO)
    except sdk.BlobNotFoundError:
        return None
    if letto.metadata.etag == testa.etag:
        return letto.body
    raise CopiaVecchia(f"{pathname}: lo store sta ancora servendo la copia di prima. Riprovare tra un minuto.")


def scarica_in(pathname: str, destinazione: Path) -> None:
    """Scarica un blob su disco a pezzi (i documenti arrivano a 200 MB: niente copia intera in memoria).
    Solleva FileNotFoundError se il blob non c'è."""
    _token()
    sdk = _sdk()
    try:
        with sdk.stream_blob(pathname, access=ACCESSO) as flusso, open(destinazione, "wb") as fh:
            for pezzo in flusso:
                fh.write(pezzo)
    except sdk.BlobNotFoundError:
        destinazione.unlink(missing_ok=True)
        raise FileNotFoundError(pathname) from None


def elimina(pathnames: list[str]) -> None:
    """Cancella i blob indicati (le cancellazioni non costano operazioni). Quelli già spariti si ignorano."""
    if not pathnames:
        return
    _token()
    sdk = _sdk()
    for i in range(0, len(pathnames), 1000):          # l'API ne accetta al massimo 1.000 per richiesta
        try:
            sdk.delete_blob(pathnames[i:i + 1000])
        except sdk.BlobNotFoundError:
            pass


def elenca(prefisso: str) -> Iterator:
    """Tutti i blob con quel prefisso (oggetti ListBlob: pathname, size, uploaded_at). Ogni pagina da 1.000 è
    un'operazione avanzata: lo usa solo la pulizia giornaliera."""
    _token()
    return _sdk().query_blobs(prefix=prefisso, page_size=1000)


def token_cliente(pathname: str, max_byte: int = MAX_CARICAMENTO, valido_secondi: int = 3600) -> str:
    """Token con cui il browser carica UN file, a quel pathname, direttamente nello store.

    È la stessa costruzione di generateClientTokenFromReadWriteToken di @vercel/blob 2.4.0 (dist/client.js), che
    il client impacchettato in ui/js/vendor si aspetta: payload JSON in base64, firmato con HMAC-SHA256 usando il
    token di lettura/scrittura come chiave, e "vercel_blob_client_<storeId>_" + base64("<firma hex>.<payload>").
    Il token vale solo per quel pathname, fino a max_byte e per valido_secondi: chi lo intercetta non può
    scrivere altrove né leggere niente.
    """
    token = _token()
    parti = token.split("_")                          # vercel_blob_rw_<storeId>_<segreto>
    if len(parti) < 5 or not parti[3]:
        raise BlobNonConfigurato("BLOB_READ_WRITE_TOKEN non ha il formato atteso (vercel_blob_rw_<store>_...).")
    store_id = parti[3]
    payload = base64.b64encode(json.dumps({
        "pathname": pathname,
        "maximumSizeInBytes": max_byte,
        "addRandomSuffix": False,
        "allowOverwrite": False,
        "validUntil": int(time.time() * 1000) + valido_secondi * 1000,
    }, separators=(",", ":")).encode()).decode()
    firma = hmac.new(token.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"vercel_blob_client_{store_id}_" + base64.b64encode(f"{firma}.{payload}".encode()).decode()
