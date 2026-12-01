# "><(((º> sabusabu <º)))><"
"""Lettura di un attestato per precompilare una scadenza (voce 19, 01/12/2026).

Dall'attestato (PDF o foto: corso di formazione, patentino, idoneità, DURC…) si ricavano tipo di scadenza,
persona, data di rilascio, data di scadenza e numero del documento. La scheda si apre precompilata e la
conferma la persona: niente viene salvato da qui. Niente AI: sono dati personali, anche sanitari (scelta
dell'utente del 01/12/2026).

Il testo, in quest'ordine (scelta 1a dell'utente):
  1. PDF con il testo dentro: `pdftotext` (poppler), il più veloce e senza errori di lettura;
  2. OCR Documenti (PaddleOCR sulla scheda video) con la rotta di suite /api/suite/ocr e il token di servizio;
  3. se OCR Documenti non risponde: Tesseract sul PC (`pdftoppm` per le pagine dei PDF, poi `tesseract`).
I programmi esterni si trovano con TESSERACT_EXE / PDFTOPPM_EXE / PDFTOTEXT_EXE o nel PATH (gli stessi nomi
di Verifica Requisiti). Nessuna libreria Python in più.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
import unicodedata
from datetime import date
from pathlib import Path

MIN_TESTO = 80                     # sotto questi caratteri il PDF è una scansione: serve l'OCR
MAX_PAGINE_OCR = 6                 # un attestato sta in poche pagine; oltre si legge solo l'inizio
TIMEOUT_S = 120
ESTENSIONI = {".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff"}

MESI = {m: i for i, m in enumerate(["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto",
                                     "settembre", "ottobre", "novembre", "dicembre"], 1)}
RX_DATA = re.compile(r"\b(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})\b|\b(\d{1,2})\s+(" + "|".join(MESI) + r")\s+(\d{4})\b",
                     re.I)
# codice fiscale, anche con le lettere di omocodia al posto delle cifre
RX_CF = re.compile(r"\b[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]\b")
RX_NUMERO = re.compile(r"(?:attestato|certificato|patentino|tessera|protocollo|prot\.?|registro)(?:\s+[a-zà-ù']+){0,3}?\s*"
                       r"(?:n\.|n°|nr\.?|numero)\s*[:.]?\s*"
                       r"([A-Z0-9][A-Z0-9/\-.]{1,30})", re.I)
# parole che, poco prima di una data, dicono cos'è
PRIMA_SCADENZA = ("scadenza", "scade", "valido fino", "valida fino", "validità fino", "valido sino", "valida sino",
                  "entro il", "rinnovo entro", "fino al")
PRIMA_RILASCIO = ("rilasciat", "rilascio", "in data", "conseguit", "superat", "emesso", "emessa", "data del",
                  "data:", "luogo e data", "lì", "li ", "data di fine", "concluso", "terminato")
PRIMA_NASCITA = ("nato", "nata", "nascita")
# sinonimi per riconoscere il tipo di scadenza dal testo: chiave = parola nel nome del tipo
SINONIMI = {
    "preposto": ("preposto", "preposti"),
    "primo soccorso": ("primo soccorso", "addetto al pronto soccorso", "addetti al primo soccorso"),
    "antincendio": ("antincendio", "prevenzione incendi", "lotta antincendio", "gestione delle emergenze"),
    "ponteggi": ("ponteggio", "ponteggi", "pi.m.u.s", "pimus"),
    "lavori in quota": ("lavori in quota", "dpi di terza categoria", "dpi di iii categoria", "anticaduta", "funi"),
    "visita medica": ("idoneità alla mansione", "idoneita alla mansione", "giudizio di idoneità", "sorveglianza sanitaria",
                      "visita medica", "medico competente"),
    "patentino gru": ("gru per autocarro", "gru a torre", "gru mobili", "gru "),
    "patentino ple": ("piattaforme di lavoro mobili elevabili", "piattaforme mobili elevabili", "p.l.e", " ple "),
    "carrello": ("carrelli elevatori", "carrello elevatore", "carrelli industriali semoventi"),
    "formazione generale": ("formazione generale", "formazione specifica", "formazione dei lavoratori",
                            "rischio basso", "rischio medio", "rischio alto"),   # non "art. 37": lo citano tutti i corsi
    "durc": ("durc", "regolarità contributiva", "regolarita contributiva"),
}


class AttestatoErrore(ValueError):
    """Il file non si legge (formato, programmi di lettura assenti): messaggio in italiano per la pagina."""


# --------------------------------------------------------------------------- testo

def _exe(var: str, nome: str, ripieghi=()) -> str | None:
    """Percorso di un programma esterno: variabile d'ambiente, PATH, poi posti noti di Windows."""
    da_env = os.environ.get(var)
    if da_env and Path(da_env).exists():
        return da_env
    trovato = shutil.which(nome)
    if trovato:
        return trovato
    return next((str(p) for p in ripieghi if Path(p).exists()), None)


def _tesseract():
    return _exe("TESSERACT_EXE", "tesseract", [r"C:\Program Files\Tesseract-OCR\tesseract.exe"])


def _poppler(nome: str, var: str):
    base = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    ripieghi = sorted(base.glob(f"oschwartz10612.Poppler*/poppler-*/Library/bin/{nome}.exe")) if base.is_dir() else []
    return _exe(var, nome, ripieghi)


def _testo_pdf(percorso: Path) -> str:
    exe = _poppler("pdftotext", "PDFTOTEXT_EXE")
    if not exe:
        return ""
    r = subprocess.run([exe, "-layout", "-enc", "UTF-8", "-l", str(MAX_PAGINE_OCR), str(percorso), "-"],
                       capture_output=True, timeout=TIMEOUT_S)
    return r.stdout.decode("utf-8", "replace") if r.returncode == 0 else ""


def _tesseract_su(percorso: Path, cartella: Path) -> str:
    """OCR sul PC: le pagine del PDF diventano PNG a 300 dpi, poi Tesseract italiano+inglese pagina per pagina."""
    tess = _tesseract()
    if not tess:
        raise AttestatoErrore("Attestato scansionato ma OCR non disponibile: OCR Documenti spento e Tesseract non "
                              "installato (impostare TESSERACT_EXE)")
    immagini = [percorso]
    if percorso.suffix.lower() == ".pdf":
        ppm = _poppler("pdftoppm", "PDFTOPPM_EXE")
        if not ppm:
            raise AttestatoErrore("Attestato scansionato: per leggerlo sul PC serve poppler (pdftoppm, PDFTOPPM_EXE)")
        subprocess.run([ppm, "-r", "300", "-png", "-l", str(MAX_PAGINE_OCR), str(percorso), str(cartella / "pagina")],
                       capture_output=True, timeout=TIMEOUT_S, check=False)
        immagini = sorted(cartella.glob("pagina*.png"))
    testi = []
    for img in immagini:
        r = subprocess.run([tess, str(img), "stdout", "-l", "ita+eng"], capture_output=True, timeout=TIMEOUT_S)
        testi.append(r.stdout.decode("utf-8", "replace"))
    return "\n".join(testi)


def leggi_testo(dati: bytes, nome: str, ocr_documenti=None) -> tuple[str, str]:
    """(testo, motore) dell'attestato. ocr_documenti(dati, nome) -> testo | None: la rotta di OCR Documenti
    (None = non risponde, si passa a Tesseract). Solleva AttestatoErrore se non si legge in nessun modo."""
    est = Path(nome or "").suffix.lower()
    if est not in ESTENSIONI:
        raise AttestatoErrore(f"Formato non gestito per la lettura: {est or 'senza estensione'} (PDF o foto)")
    with tempfile.TemporaryDirectory(prefix="attestato-") as tmp:
        percorso = Path(tmp) / f"attestato{est}"
        percorso.write_bytes(dati)
        if est == ".pdf":
            testo = _testo_pdf(percorso)
            if len(testo.strip()) >= MIN_TESTO:
                return testo, "testo del PDF"
        if ocr_documenti is not None:
            try:
                testo = ocr_documenti(dati, nome)
            except Exception:                                          # noqa: BLE001 - spento o in errore: Tesseract
                testo = None
            if testo and testo.strip():
                return testo, "OCR Documenti"
        return _tesseract_su(percorso, Path(tmp)), "Tesseract"


# --------------------------------------------------------------------------- proposta

def _semplice(s: str) -> str:
    """Minuscolo, senza accenti e con gli spazi compattati: per confrontare nomi e parole chiave."""
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", s)


def _data(m: re.Match) -> date | None:
    try:
        if m.group(1):
            g, mese, anno = int(m.group(1)), int(m.group(2)), int(m.group(3))
            anno += 2000 if anno < 100 else 0
        else:
            g, mese, anno = int(m.group(4)), MESI[m.group(5).lower()], int(m.group(6))
        return date(anno, mese, g)
    except (ValueError, KeyError):
        return None


def _date(testo: str) -> list[tuple[date, str]]:
    """Date del testo con le 40 lettere che le precedono (semplificate): servono a capire cosa sono."""
    out = []
    for m in RX_DATA.finditer(testo):
        d = _data(m)
        if d and 1950 <= d.year <= 2100:
            out.append((d, _semplice(testo[max(0, m.start() - 40):m.start()])))
    return out


def _tipo(testo_s: str, tipi: list[dict]) -> tuple[dict | None, str]:
    """Il tipo di scadenza più probabile: sinonimi noti, poi parole del nome del tipo che compaiono nel testo."""
    migliore, punti_max, motivo = None, 0, ""
    for t in tipi:
        nome_s = _semplice(t["nome"])
        punti, perche = 0, ""
        for chiave, sinonimi in SINONIMI.items():
            if chiave in nome_s:
                trovati = [s for s in sinonimi if _semplice(s) in testo_s]
                if trovati:
                    punti += 10 * len(trovati)
                    perche = trovati[0].strip()
        parole = [p for p in re.findall(r"[a-z]{4,}", nome_s) if p not in ("aggiornamento", "teorico", "pratico")]
        punti += sum(2 for p in parole if p in testo_s)
        if punti > punti_max:
            migliore, punti_max, motivo = t, punti, perche or nome_s
    return (migliore, motivo) if punti_max >= 4 else (None, "")


def _persona(testo: str, testo_s: str, dipendenti: list[dict]) -> tuple[dict | None, str | None]:
    """(dipendente riconosciuto, codice fiscale letto). Prima il codice fiscale, poi nome e cognome nel testo."""
    cf = next(iter(RX_CF.findall(testo.upper().replace(" ", ""))), None) or next(iter(RX_CF.findall(testo.upper())), None)
    if cf:
        for d in dipendenti:
            if (d.get("codice_fiscale") or "").upper() == cf:
                return d, cf
    for d in dipendenti:
        nome, cognome = _semplice(d.get("nome") or ""), _semplice(d.get("cognome") or "")
        if nome and cognome and (f"{nome} {cognome}" in testo_s or f"{cognome} {nome}" in testo_s):
            return d, cf
    return None, cf


def aggiungi_mesi(d: date, mesi: int) -> date:
    """d + mesi, con l'ultimo giorno del mese se quel giorno non esiste (31/01 + 1 mese = 28 o 29/02)."""
    m = d.month - 1 + mesi
    anno, mese = d.year + m // 12, m % 12 + 1
    for giorno in (d.day, 30, 29, 28):
        try:
            return date(anno, mese, giorno)
        except ValueError:
            continue
    return date(anno, mese, 28)


def proponi(testo: str, tipi: list[dict], dipendenti: list[dict], oggi: date | None = None) -> dict:
    """Proposta per la scheda «Nuova scadenza»: tipo, dipendente, date, numero del documento e cosa non si è
    trovato. La scadenza letta nel testo vince; altrimenti rilascio + validità del tipo."""
    oggi = oggi or date.today()
    testo_s = _semplice(testo)
    tipo, perche_tipo = _tipo(testo_s, tipi)
    persona, cf = _persona(testo, testo_s, dipendenti)
    date_ = [(d, prima) for d, prima in _date(testo) if not any(p in prima[-15:] for p in PRIMA_NASCITA)]
    scadenza = next((d for d, prima in date_ if any(p in prima for p in PRIMA_SCADENZA)), None)
    rilasci = [d for d, prima in date_ if any(p in prima for p in PRIMA_RILASCIO) and d <= oggi]
    # senza parole chiave: la data più recente non futura (di solito la data del rilascio, in fondo all'attestato)
    rilascio = max(rilasci) if rilasci else max((d for d, _ in date_ if d <= oggi and d != scadenza), default=None)
    calcolata = False
    if scadenza is None and rilascio and tipo and tipo.get("validita_mesi"):
        scadenza, calcolata = aggiungi_mesi(rilascio, int(tipo["validita_mesi"])), True
    numero = RX_NUMERO.search(testo)
    mancano = [n for n, v in (("tipo di scadenza", tipo), ("persona", persona), ("data di rilascio", rilascio),
                                ("data di scadenza", scadenza)) if not v]
    return {
        "tipo_id": tipo["id"] if tipo else None, "tipo_nome": tipo["nome"] if tipo else None, "tipo_perche": perche_tipo,
        "soggetto_tipo": tipo["soggetto"] if tipo else None,
        "soggetto_id": persona["id"] if persona and (not tipo or tipo["soggetto"] == "dipendente") else None,
        "persona": f"{persona.get('cognome', '')} {persona.get('nome', '')}".strip() if persona else None,
        "codice_fiscale": cf,
        "data_rilascio": rilascio.isoformat() if rilascio else None,
        "data_scadenza": scadenza.isoformat() if scadenza else None,
        "scadenza_calcolata": calcolata,
        "documento_rif": numero.group(1).rstrip(".") if numero else None,
        "mancano": mancano,
    }
