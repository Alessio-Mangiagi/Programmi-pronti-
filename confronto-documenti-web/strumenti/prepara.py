# "><(((º> sabusabu <º)))><"
"""Prepara la cartella confronto-documenti-web prima di pubblicarla su Vercel (lo lancia pubblica.bat).

Copia o genera i file che servono online ma non stanno in git (vedi .gitignore):
  1. tessdata/{ita,eng,osd}.traineddata  dai modelli del Tesseract installato su questo PC (TESSDATA_SORGENTE per
     un'altra cartella): gli stessi che usa la versione da PC, così l'OCR online legge allo stesso modo;
  2. firma/  i sorgenti del motore della firma da shared/firma (busta.py, firma.py, firma_digitale.py,
     elenchi_fiduciari.py) e la cache degli elenchi eIDAS (cache/elenchi.json, aggiornata da shared/firma);
     i .py stanno anche in git: se shared/firma è cambiato, git status lo mostra e la copia va committata;
  3. ui/js/vendor/vercel-blob-client.js  il client di caricamento di Vercel Blob (@vercel/blob 2.4.0,
     upload()) impacchettato con esbuild da strumenti/blob-client-entry.js (npm install la prima volta).
Controlla poi che ci sia tutto. Esce con codice 1 e un messaggio se manca qualcosa.

Uso:  .venv\\Scripts\\python.exe strumenti\\prepara.py      (o pubblica.bat, che lo fa da solo)
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

QUI = Path(__file__).resolve().parent              # strumenti/
WEB = QUI.parent                                   # confronto-documenti-web/
REPO = WEB.parent
FIRMA_SUITE = REPO / "shared" / "firma"
TESSDATA_SORGENTE = Path(os.environ.get("TESSDATA_SORGENTE") or r"C:\Program Files\Tesseract-OCR\tessdata")
MODELLI = ("ita", "eng", "osd")
SORGENTI_FIRMA = ("busta.py", "firma.py", "firma_digitale.py", "elenchi_fiduciari.py", "requirements.txt")
CLIENT_BLOB = WEB / "ui" / "js" / "vendor" / "vercel-blob-client.js"


def copia_se_diverso(da: Path, a: Path) -> bool:
    """Copia solo se il contenuto è cambiato (niente modifiche inutili per git). Vero se ha copiato."""
    if a.is_file() and a.read_bytes() == da.read_bytes():
        return False
    a.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(da, a)
    return True


def modelli_ocr() -> list[str]:
    errori = []
    for m in MODELLI:
        da = TESSDATA_SORGENTE / f"{m}.traineddata"
        if da.is_file():
            if copia_se_diverso(da, WEB / "tessdata" / da.name):
                print(f"  tessdata/{da.name} aggiornato")
        elif not (WEB / "tessdata" / da.name).is_file():
            errori.append(f"manca {da} (installare Tesseract o impostare TESSDATA_SORGENTE)")
    return errori


def motore_firma() -> list[str]:
    if not FIRMA_SUITE.is_dir():
        return [] if (WEB / "firma" / "busta.py").is_file() else [f"manca {FIRMA_SUITE}"]
    for nome in SORGENTI_FIRMA:
        if copia_se_diverso(FIRMA_SUITE / nome, WEB / "firma" / nome):
            print(f"  firma/{nome} aggiornato da shared/firma: va committato")
    cache = FIRMA_SUITE / "cache" / "elenchi.json"
    if cache.is_file():
        if copia_se_diverso(cache, WEB / "firma" / "cache" / "elenchi.json"):
            print("  firma/cache/elenchi.json aggiornato")
    elif not (WEB / "firma" / "cache" / "elenchi.json").is_file():
        return ["manca shared/firma/cache/elenchi.json: lanciare shared\\firma\\installa.bat (scarica gli elenchi)"]
    return []


def client_blob() -> list[str]:
    npm = shutil.which("npm") or shutil.which("npm.cmd")
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if not npm or not npx:
        return [] if CLIENT_BLOB.is_file() else ["manca Node.js (npm/npx) per impacchettare il client di Vercel Blob"]
    if not (QUI / "node_modules" / "@vercel" / "blob").is_dir():
        subprocess.run([npm, "install", "--no-audit", "--no-fund"], cwd=QUI, check=True)
    CLIENT_BLOB.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([npx, "esbuild", "blob-client-entry.js", "--bundle", "--format=esm", "--platform=browser",
                    "--minify", "--target=es2020", f"--outfile={CLIENT_BLOB}", "--log-level=warning"],
                   cwd=QUI, check=True)
    return []


def main() -> int:
    print("Preparazione di confronto-documenti-web...")
    errori = modelli_ocr() + motore_firma() + client_blob()
    for f in [WEB / "tessdata" / f"{m}.traineddata" for m in MODELLI] + [
            WEB / "firma" / "cache" / "elenchi.json", CLIENT_BLOB]:
        if not f.is_file():
            errori.append(f"manca {f.relative_to(WEB)}")
    for e in dict.fromkeys(errori):
        print("ERRORE:", e)
    if errori:
        return 1
    print("Pronto.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
