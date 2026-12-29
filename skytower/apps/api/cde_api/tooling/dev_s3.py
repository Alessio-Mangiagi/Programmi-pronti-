# "><(((º> sabusabu <º)))><"
"""S3 emulato (moto) per `cde dev` con i file conservati su disco tra un avvio e l'altro.

moto tiene tutto in memoria: chiusa la finestra, i file sparivano mentre il database (Postgres embedded)
restava, e i documenti si ritrovavano senza file. Qui lo stato dei bucket (oggetti, versioni, Object Lock,
upload multipart in corso) si salva con pickle in un file della cartella dati ogni secondo, solo se qualcosa è
cambiato, e si ricarica all'avvio: identificativi di versione e date restano quelli salvati nel DB.

Il CONTENUTO degli oggetti non sta nel pickle ma in un file ciascuno (cartella ``s3-oggetti`` accanto, dal
29/12/2026): prima ogni salvataggio riscriveva tutti i documenti e il processo li teneva tutti in memoria, cosa
impossibile con gli allegati del DMS, che arrivano a 1,9 GB. Un file di contenuto non si modifica mai dopo
scritto; si cancella quando nessun oggetto lo usa più. Un pickle vecchio, coi contenuti dentro, si legge ancora
e al primo salvataggio passa alla forma nuova.

Il file lo scrive e lo legge solo questo processo, nella cartella dati locale (.devdata): pickle va bene qui,
non per dati che arrivano da fuori. Solo sviluppo: in produzione c'è S3 vero.
"""
from __future__ import annotations

import contextlib
import hashlib
import os
import pickle
import shutil
import threading
import uuid
from pathlib import Path

SAVE_EVERY_S = 1.0            # quanto si può perdere se il processo muore di colpo
PEZZO = 16 * 1024 * 1024


class _SuDisco:
    """Il contenuto di un oggetto in un file. Prende il posto del buffer in memoria di moto (``_value_buffer``) con
    le sole operazioni che moto usa. Il file si apre a ogni lettura: con migliaia di oggetti non restano aperti."""

    def __init__(self, cartella: Path, nome: str):
        self.cartella, self.nome, self._pos = cartella, nome, 0

    def seek(self, pos: int, da: int = 0) -> int:
        fine = (self.cartella / self.nome).stat().st_size if da == 2 else 0
        self._pos = {0: 0, 1: self._pos, 2: fine}[da] + pos
        return self._pos

    def tell(self) -> int:
        return self._pos

    def read(self, n: int = -1) -> bytes:
        with (self.cartella / self.nome).open("rb") as f:
            f.seek(self._pos)
            dati = f.read(n)
        self._pos += len(dati)
        return dati

    def truncate(self) -> None:
        """moto sta per scrivere un contenuto nuovo: va in un file nuovo, il vecchio può servire a una copia."""
        self.nome = uuid.uuid4().hex
        (self.cartella / self.nome).touch()

    def write(self, dati: bytes) -> int:
        with (self.cartella / self.nome).open("r+b") as f:
            f.seek(self._pos)
            n = f.write(dati)
        self._pos += n
        return n

    def close(self) -> None:
        """Il file lo cancella ``save``, quando il pickle nuovo non lo nomina più."""


def _prepara(cartella: Path) -> None:
    """Insegna agli oggetti di moto a salvare il nome del file al posto del contenuto. Una volta per processo."""
    from moto.s3.models import FakeKey

    cartella.mkdir(parents=True, exist_ok=True)
    FakeKey._cartella_dev = cartella
    if hasattr(FakeKey, "_setstate_moto"):
        return
    FakeKey._getstate_moto, FakeKey._setstate_moto = FakeKey.__getstate__, FakeKey.__setstate__

    def getstate(self):
        if not isinstance(self._value_buffer, _SuDisco):
            return self._getstate_moto()
        stato = {k: v for k, v in self.__dict__.items() if k not in ("_value_buffer", "lock")}
        return {**stato, "_file_dev": self._value_buffer.nome}

    def setstate(self, stato):
        nome = stato.pop("_file_dev", None)
        if nome is None:
            self._setstate_moto(stato)
            return
        self.__dict__.update(stato)
        self._value_buffer = _SuDisco(FakeKey._cartella_dev, nome)
        self.lock = threading.Lock()

    FakeKey.__getstate__, FakeKey.__setstate__ = getstate, setstate


def _oggetti():
    """Tutti gli oggetti di tutti i bucket: ogni versione, e le parti degli upload multipart in corso."""
    from moto.s3.models import FakeKey

    for regioni in list(_backends().values()):
        for backend in list(regioni.values()):
            for bucket in list(dict(backend.buckets).values()):
                for _, versioni in list(bucket.keys.lists()):
                    yield from (v for v in list(versioni) if isinstance(v, FakeKey))
                for caricamento in list(bucket.multiparts.values()):
                    yield from list(caricamento.parts.values())


def _su_disco(cartella: Path) -> None:
    """Sposta in un file i contenuti ancora in memoria (oggetti arrivati dopo l'ultimo salvataggio)."""
    for k in _oggetti():
        with k.lock:
            if isinstance(k._value_buffer, _SuDisco) or k.disposed:
                continue
            nuovo = _SuDisco(cartella, uuid.uuid4().hex)
            k._value_buffer.seek(0)
            with (cartella / nuovo.nome).open("wb") as f:
                shutil.copyfileobj(k._value_buffer, f, PEZZO)
            vecchio, k._value_buffer = k._value_buffer, nuovo
            vecchio.close()


def cartella_oggetti(state_file: Path) -> Path:
    return state_file.with_name("s3-oggetti")


def _backends():
    from moto.s3.models import s3_backends

    return s3_backends


def _fingerprint() -> str:
    """Impronta di oggetti e versioni: cambia a ogni scrittura, cancellazione o upload multipart."""
    h = hashlib.sha256()
    for acc, regions in sorted(_backends().items()):
        for part, backend in sorted(regions.items()):
            for name, bucket in sorted(dict(backend.buckets).items()):
                h.update(f"{acc}/{part}/{name}".encode())
                for key, versions in sorted(bucket.keys.lists()):
                    for v in versions:
                        h.update(f"{key}|{getattr(v, 'version_id', '')}|{getattr(v, 'size', '')}".encode())
                h.update(",".join(sorted(bucket.multiparts)).encode())
    return h.hexdigest()


def save(path: Path) -> None:
    s3 = _backends()
    cartella = cartella_oggetti(path)
    _prepara(cartella)
    presenti = {f.name for f in cartella.iterdir()}      # prima: ciò che nasce durante il salvataggio non si tocca
    _su_disco(cartella)
    state = {"buckets": {acc: {part: dict(be.buckets) for part, be in regions.items() if be.buckets}
                         for acc, regions in s3.items()},
             "accounts": dict(s3.bucket_accounts)}
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(pickle.dumps(state, protocol=pickle.HIGHEST_PROTOCOL))
    os.replace(tmp, path)                     # mai un file a metà, anche se il processo muore qui
    # Contenuti che nessun oggetto usa più. Dopo il pickle: se si muore prima, quello vecchio trova ancora i suoi.
    usati = {k._value_buffer.nome for k in _oggetti() if isinstance(k._value_buffer, _SuDisco)}
    for nome in presenti - usati:
        with contextlib.suppress(OSError):    # in lettura in questo momento: al prossimo giro
            (cartella / nome).unlink()


def load(path: Path) -> int:
    _prepara(cartella_oggetti(path))
    if not path.exists():
        return 0
    state = pickle.loads(path.read_bytes())  # noqa: S301 - file locale scritto da save()
    s3 = _backends()
    n = 0
    for acc, regions in state["buckets"].items():
        for part, buckets in regions.items():
            s3[acc][part].buckets.update(buckets)
            n += sum(len(b.keys) for b in buckets.values())
    s3.bucket_accounts.update(state["accounts"])
    return n


def start(port: int, state_file: Path | None) -> str:
    """Avvia moto su 127.0.0.1:port; con state_file i bucket si ricaricano e si salvano su disco."""
    from moto.server import ThreadedMotoServer

    for k, v in {"AWS_ACCESS_KEY_ID": "dev", "AWS_SECRET_ACCESS_KEY": "dev", "AWS_DEFAULT_REGION": "eu-south-1"}.items():
        os.environ.setdefault(k, v)
    if state_file is not None:
        print(f"S3 emulato: {load(state_file)} oggetti ricaricati da {state_file}")
    ThreadedMotoServer(ip_address="127.0.0.1", port=port, verbose=False).start()
    if state_file is not None:
        threading.Thread(target=_saver, args=(state_file,), name="dev-s3-saver", daemon=True).start()
    return f"http://127.0.0.1:{port}"


def _saver(path: Path) -> None:  # pragma: no cover - ciclo di lunga durata
    last = _fingerprint() if path.exists() else ""
    stop = threading.Event()
    while not stop.wait(SAVE_EVERY_S):
        try:
            now = _fingerprint()
            if now != last:
                save(path)
                last = now
        except RuntimeError:
            pass                              # una richiesta ha modificato i bucket durante la lettura: al giro dopo
        except OSError as e:
            # Disco pieno o file bloccato dall'antivirus: si riprova, ma si dice. Se il thread morisse qui, i file
            # caricati da quel momento sparirebbero al riavvio senza che nessuno lo sappia.
            print(f"S3 emulato: salvataggio non riuscito, riprovo: {e}", flush=True)
