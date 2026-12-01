# "><(((º> sabusabu <º)))><"
"""PDF firmati digitalmente in busta .p7m (CAdES) dentro SkyTower (ADR-55, migrazione 0044).

Ponte verso il motore comune della suite `shared/firma` (README lì, contratto §10 di shared/suite/CONTRATTI.md):
il client `busta.py` esegue `firma.py` con l'ambiente Python del motore (`shared/firma/.venv`, oppure
FIRMA_PYTHON nell'immagine Docker), così le librerie di verifica (pyhanko-certvalidator, asn1crypto) non entrano
nell'ambiente dell'API. `shared/` si trova accanto a `skytower/` (in sviluppo) o montato in `/shared` (Docker),
come per suite_link e cosedil_sso.

Regole di SkyTower:
- la revisione conserva il .p7m originale (valore legale): il download "allegato" dà quel file;
- il worker apre la busta e mette il documento contenuto in un derivato P7M, con il rapporto della verifica;
- motore assente o busta rotta non fanno mai fallire il caricamento: il derivato resta FAILED con il motivo.

Dal 01/12/2026 (voce 122, migrazione 0048) "busta" vuol dire anche .tsd e .m7m (marca temporale accanto) e .p7s
(firma staccata: il documento è il file con lo stesso nome senza ".p7s" nello stesso contenitore). I PDF con la
firma dentro (PAdES) non sono buste: si leggono com'erano, il derivato P7M porta solo il rapporto.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ESITI = ("valida", "non valida", "da verificare")
_CARTELLA = Path(__file__).resolve().parents[4] / "shared" / "firma"
# buste firmate riconosciute dal nome della revisione: il documento contenuto va nel derivato P7M
_BUSTA = re.compile(r"\.(p7m|tsd|m7m|p7s)$", re.IGNORECASE)
_P7S = re.compile(r"\.p7s$", re.IGNORECASE)
_BYTERANGE = re.compile(rb"/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]")


class FirmaNonInstallata(RuntimeError):
    """Manca il motore della firma (shared/firma assente o senza .venv)."""


class BustaIllegibile(ValueError):
    """Il .p7m non si apre (rotto, troncato, firma staccata)."""


def e_p7m(filename: str | None) -> bool:
    """Una busta firmata, riconosciuta dal nome della revisione: "X.pdf.p7m" (anche "X.pdf.p7m.p7m"), "X.pdf.tsd",
    "X.pdf.m7m", "X.pdf.p7s". Il nome resta e_p7m perché tutto il modulo documenti lo usa già così: per tutte vale
    "si legge il documento del derivato P7M, si scarica il file originale"."""
    return bool(filename and _BUSTA.search(filename.strip()))


def e_p7s(filename: str | None) -> bool:
    """Firma staccata: il documento firmato è un altro file del contenitore (cde.firma_documento_staccato)."""
    return bool(filename and _P7S.search(filename.strip()))


def pdf_firmato(dati: bytes) -> bool:
    """PDF con la firma dentro (PAdES): c'è un dizionario di firma con /ByteRange. Solo regex, niente motore."""
    return b"%PDF-" in dati[:1024] and _BYTERANGE.search(dati) is not None


def nome_contenuto(filename: str) -> str:
    """"PRJ01-…-0812.pdf.p7m" → "PRJ01-…-0812.pdf" (il nome del documento dentro la busta, o firmato dal .p7s)."""
    nome = filename.strip()
    while _BUSTA.search(nome):
        nome = nome[:-4]
    return nome or "documento.pdf"


def _busta():
    """Il client Python del motore (import pigro: senza shared/firma SkyTower funziona lo stesso)."""
    if str(_CARTELLA) not in sys.path:
        sys.path.insert(0, str(_CARTELLA))
    try:
        import busta
    except ImportError as exc:
        raise FirmaNonInstallata(f"Motore della firma digitale non trovato in {_CARTELLA}") from exc
    return busta


def apri(dati: bytes, filename: str, *, documento: bytes | None = None, rete: bool = True,
         timeout: float = 180) -> tuple[bytes, str, dict]:
    """(documento contenuto, suo nome, rapporto della verifica). documento = il file firmato per un .p7s; un PDF
    firmato dentro torna com'è. Solleva FirmaNonInstallata o BustaIllegibile."""
    busta = _busta()
    try:
        contenuto, nome, rapporto = busta.apri(dati, filename, documento=documento, rete=rete, timeout=timeout)
    except busta.FirmaNonInstallata as exc:
        raise FirmaNonInstallata(str(exc)) from exc
    except busta.BustaIllegibile as exc:
        raise BustaIllegibile(str(exc)) from exc
    return contenuto, nome or nome_contenuto(filename), rapporto


def motore_installato() -> bool:
    """Vero se il client e l'interprete del motore ci sono (per riprendere le buste rimaste in attesa)."""
    try:
        return _busta().python_firma().exists()
    except FirmaNonInstallata:
        return False


def rapporto_errore(motivo: str) -> dict:
    """Rapporto di una busta che non si apre: per il visualizzatore è una firma "non valida" con il motivo."""
    return {"firmato": True, "esito": "non valida", "riepilogo": f"Busta firmata illeggibile: {motivo}", "firme": [],
            "livelli": 0, "errore": motivo}
