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
  utenti/utenti.json                      gli utenti in più (utenti.py), l'unico file che si riscrive spesso
  utenti/versioni/<impronta>.json         la sua copia di adesso, con l'impronta nel nome (vedi leggi_di_adesso)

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


def metti(pathname: str, dati: bytes, tipo: str = "application/octet-stream", cache_secondi: int | None = None) -> str:
    """Scrive (o riscrive) un blob privato e ritorna la sua impronta nello store (etag, senza virgolette). È
    un'operazione "avanzata" del piano: usarla con parsimonia.
    cache_secondi: quanto la rete di Vercel può servire la copia vecchia dopo una riscrittura (minimo 60); None =
    valore dello store. ATTENZIONE: è un minimo, non una promessa. Misurato il 14/12/2026: dopo una riscrittura la
    lettura normale ha dato la copia di prima per oltre due minuti e mezzo. Chi deve leggere il contenuto di
    adesso di un blob che si riscrive usa metti_con_copia e leggi_di_adesso."""
    _token()
    extra = {"cache_control_max_age": cache_secondi} if cache_secondi else {}
    esito = _sdk().put_blob(pathname, dati, access=ACCESSO, content_type=tipo,
                            add_random_suffix=False, allow_overwrite=True, **extra)
    return _impronta(getattr(esito, "etag", ""))


def metti_se_nuovo(pathname: str, dati: bytes, tipo: str = "text/plain") -> bool:
    """Scrive un blob SOLO se con quel nome non ce n'è già uno: True se l'ha scritto, False se c'era.
    Fa da arbitro fra le istanze (revisione di sicurezza del 18/12/2026): due richieste con lo stesso biglietto
    d'ingresso finite su due istanze diverse provano tutte e due a scrivere biglietti/<numero>, e lo store ne
    lascia passare una. Costa un'operazione "avanzata" a ingresso dal Portale.
    Se la scrittura fallisce si chiede allo store se il blob c'è (head_blob, sempre di adesso): c'è = False;
    non c'è = il guasto era un altro, e l'errore risale a chi chiama (che non deve far entrare nessuno)."""
    _token()
    sdk = _sdk()
    try:
        sdk.put_blob(pathname, dati, access=ACCESSO, content_type=tipo,
                     add_random_suffix=False, allow_overwrite=False)
        return True
    except Exception:  # noqa: BLE001 - l'SDK non ha un errore suo per «esiste già»: lo si chiede allo store
        try:
            sdk.head_blob(pathname)
        except sdk.BlobNotFoundError:
            pass
        else:
            return False
        raise


def pulisci_vecchi(prefisso: str, piu_vecchi_di_s: int) -> int:
    """Cancella i blob con quel prefisso scritti da più di `piu_vecchi_di_s` secondi; ritorna quanti. Per i
    segni che servono poco (biglietti d'ingresso già usati). Una pagina di elenco = un'operazione avanzata: lo
    chiama solo la pulizia giornaliera."""
    limite = time.time() - piu_vecchi_di_s
    vecchi = [b.pathname for b in elenca(prefisso)
              if getattr(b, "uploaded_at", None) is None or b.uploaded_at.timestamp() < limite]
    elimina(vecchi)
    return len(vecchi)


def leggi(pathname: str) -> bytes | None:
    """Contenuto di un blob privato, None se non c'è (cancellato, scaduto, mai scritto)."""
    _token()
    sdk = _sdk()
    try:
        return sdk.get_blob(pathname, access=ACCESSO).body
    except sdk.BlobNotFoundError:
        return None


# ---------------------------------------------------------------------------
# Blob che si riscrivono (utenti/utenti.json): leggere il contenuto di ADESSO.
#
# Il problema, misurato sullo store vero il 14/12/2026 (revisione di sicurezza, punto G): dopo una riscrittura la
# rete di Vercel serve ancora la copia di prima, per oltre due minuti e mezzo (x-vercel-cache: HIT, age 157), a
# ogni istanza e anche dal PC. Parametri in più nell'indirizzo (?nc=...) e intestazioni no-cache non la scavalcano.
# Effetti visti: un utente appena creato non entra, uno appena tolto risulta ancora nell'elenco; e, peggio, chi
# riscrive il file partendo dalla copia di prima annulla la modifica precedente.
#
# Due cose invece sono sempre di adesso: head_blob (chiede allo store, non alla rete delle copie) e la lettura
# di un nome mai scritto prima (non può averne una copia). E l'impronta che lo store dichiara (etag) è l'MD5 del
# contenuto. Quindi: a ogni scrittura si mette anche una copia in <cartella>/versioni/<md5>.<estensione>; per
# leggere si chiede a head_blob l'impronta di adesso e si scarica la copia con quel nome. Costo: una scrittura
# in più a ogni modifica (operazione "avanzata"), nessuna lettura in più (head_blob al posto della lettura, e il
# contenuto si scarica solo quando l'impronta è cambiata).

class CopiaVecchia(RuntimeError):
    """Lo store non dà il contenuto di adesso di un blob appena riscritto (vedi leggi_di_adesso): chi doveva
    modificarlo rinuncia e riprova più tardi, invece di riscriverlo partendo dalla copia vecchia."""


# Risposta di leggi_di_adesso quando il blob ha ancora l'impronta che chi chiama conosce già: niente da scaricare.
INVARIATO = object()
_IMPRONTA_RE = re.compile(r"^[0-9a-f]{32}$")


def _impronta(etag) -> str:
    """L'etag dello store senza virgolette e in minuscolo ('"9A09..."' → '9a09...')."""
    return str(etag or "").strip().strip('"').lower()


def percorso_copia(pathname: str, impronta: str) -> str:
    """Dove sta la copia con l'impronta nel nome: utenti/utenti.json → utenti/versioni/<impronta>.json."""
    cartella, _, nome = pathname.rpartition("/")
    estensione = "." + nome.rsplit(".", 1)[1] if "." in nome else ""
    return f"{cartella + '/' if cartella else ''}versioni/{impronta}{estensione}"


def metti_con_copia(pathname: str, dati: bytes, tipo: str = "application/octet-stream",
                    cache_secondi: int | None = None, precedente: str | None = None) -> str:
    """Riscrive un blob che poi va letto «di adesso» (leggi_di_adesso) e ritorna la sua impronta.
    Prima la copia con l'impronta nel nome, poi il blob: quando head_blob comincia a dichiarare l'impronta nuova
    la copia c'è già. precedente = impronta della versione che si sta sostituendo: la sua copia si cancella (le
    cancellazioni non costano); quelle rimaste per un guasto le toglie pulisci_copie."""
    impronta = hashlib.md5(dati).hexdigest()
    metti(percorso_copia(pathname, impronta), dati, tipo)
    dichiarata = metti(pathname, dati, tipo, cache_secondi)
    if dichiarata != impronta and _IMPRONTA_RE.match(dichiarata):
        # lo store non ha usato l'MD5 (non succede, ma non dipende da noi): la copia va dove la si cercherà
        metti(percorso_copia(pathname, dichiarata), dati, tipo)
        elimina([percorso_copia(pathname, impronta)])
        impronta = dichiarata
    if precedente and precedente != impronta and _IMPRONTA_RE.match(precedente):
        try:
            elimina([percorso_copia(pathname, precedente)])
        except Exception as exc:  # noqa: BLE001 - la modifica è già scritta; la copia vecchia la toglie la pulizia
            print(f"copia vecchia di {pathname} non cancellata ({exc})", flush=True)
    return impronta


def leggi_di_adesso(pathname: str, nota: str | None = None):
    """Il contenuto di ADESSO di un blob scritto con metti_con_copia.
    Ritorna (contenuto, impronta); None se il blob non c'è; INVARIATO se l'impronta è ancora `nota` (quella del
    contenuto che chi chiama ha già: non si scarica niente). Solleva CopiaVecchia se il contenuto di adesso non
    si riesce ad avere.
    Passi: head_blob dice l'impronta di adesso; si scarica la copia con quel nome e si controlla che il suo MD5
    sia proprio quello. Se la copia manca (file scritto prima del 14/12/2026, o da un'istanza con il programma di
    prima) si prova la lettura normale e poi l'indirizzo di scarico, che nella rete di Vercel è un'altra copia:
    valgono solo se hanno l'impronta di adesso."""
    _token()
    sdk = _sdk()
    try:
        testa = sdk.head_blob(pathname)
    except sdk.BlobNotFoundError:
        return None
    impronta = _impronta(testa.etag)
    if nota and impronta == nota:
        return INVARIATO
    if _IMPRONTA_RE.match(impronta):
        try:
            copia = sdk.get_blob(percorso_copia(pathname, impronta), access=ACCESSO).body
            if hashlib.md5(copia).hexdigest() == impronta:
                return copia, impronta
        except sdk.BlobNotFoundError:
            pass
    for dove in (pathname, getattr(testa, "download_url", None)):
        if not dove:
            continue
        try:
            letto = sdk.get_blob(dove, access=ACCESSO)
        except sdk.BlobNotFoundError:
            continue
        if _impronta(letto.metadata.etag) == impronta:
            return letto.body, impronta
    raise CopiaVecchia(f"{pathname}: lo store sta ancora servendo la copia di prima. Riprovare tra qualche minuto.")


def pulisci_copie(pathname: str, piu_vecchie_di_s: int = 3600) -> int:
    """Toglie le copie con l'impronta nel nome che non sono quella di adesso (rimaste da una scrittura interrotta o
    da una cancellazione non riuscita). Le più recenti di un'ora si lasciano: qualcuno potrebbe star leggendo.
    Un'operazione avanzata (l'elenco): la chiama solo la pulizia giornaliera. Ritorna quante ne ha tolte."""
    _token()
    sdk = _sdk()
    try:
        adesso = percorso_copia(pathname, _impronta(sdk.head_blob(pathname).etag))
    except sdk.BlobNotFoundError:
        adesso = ""
    limite = time.time() - piu_vecchie_di_s
    vecchie = []
    for b in elenca(percorso_copia(pathname, "").rsplit("/", 1)[0] + "/"):
        caricato = getattr(b, "uploaded_at", None)
        if b.pathname != adesso and (caricato is None or caricato.timestamp() < limite):
            vecchie.append(b.pathname)
    elimina(vecchie)
    return len(vecchie)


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
