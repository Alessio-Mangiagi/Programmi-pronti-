# "><(((º> sabusabu <º)))><"
"""Variabili d'ambiente di Confronto Documenti online, impostate PRIMA che server.py importi il resto.

confronta_pdf.py, storico.py e il motore della firma (firma/busta.py) leggono le loro cartelle all'import; qui si
decide come girano su Vercel (e nelle prove in locale), con setdefault: una variabile già impostata da chi avvia
(o nelle impostazioni del progetto Vercel) vince sempre.

  COSEDIL_SSO=off       programma singolo: niente portale della suite, il login è utente/password
                        (CONFRONTO_PASSWORD, vedi server.py)
  CONFRONTO_DATI        /tmp/confronto-documenti: su Vercel solo /tmp è scrivibile (cache OCR, zip delle anteprime
                        già scaricati, documenti in lavorazione); dura quanto l'istanza
  PADDLE_APP_DIR        questa cartella, dove non c'è ocr_worker.py: PaddleOCR non si offre (online non c'è; in
                        locale la cartella sorella ocr-documenti lo farebbe comparire solo qui)
  FIRMA_DIR             firma/ (copia di shared/firma)
  FIRMA_PYTHON          l'interprete stesso: online le librerie della firma stanno nello stesso pacchetto, non in
                        un .venv a parte come sul PC; PYTHONPATH gli passa i percorsi dove Vercel le ha installate
  FIRMA_CACHE_DIR       <DATI>/firma-cache, con dentro la copia di firma/cache/elenchi.json (elenchi eIDAS degli
                        enti fiduciari, aggiornata a ogni pubblicazione da strumenti/prepara.py)
  FIRMA_ELENCHI_ORE     720: oltre questa età il motore riscarica gli elenchi in disparte; online un processo in
                        disparte può essere congelato a metà, quindi meglio la copia della pubblicazione
  FIRMA_SOLO_INTERNET   1: il motore della firma si collega solo a indirizzi pubblici di internet (firma/firma.py,
                        _solo_internet). Per verificare una firma scarica revoche e certificati dagli indirizzi
                        scritti DENTRO il documento caricato: senza questo limite un documento preparato ad arte
                        farebbe chiamare al server indirizzi interni (revisione di sicurezza del 14/12/2026)
"""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
from pathlib import Path

QUI = Path(__file__).resolve().parent
ONLINE = bool(os.environ.get("VERCEL"))          # Vercel la imposta in ogni funzione

os.environ.setdefault("COSEDIL_SSO", "off")
os.environ.setdefault("CONFRONTO_DATI", str(Path(tempfile.gettempdir()) / "confronto-documenti"))
DATI = Path(os.environ["CONFRONTO_DATI"])
DATI.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("PADDLE_APP_DIR", str(QUI))

os.environ.setdefault("FIRMA_DIR", str(QUI / "firma"))
os.environ.setdefault("FIRMA_PYTHON", sys.executable)
os.environ.setdefault("FIRMA_ELENCHI_ORE", "720")
os.environ.setdefault("FIRMA_SOLO_INTERNET", "1")
os.environ.setdefault("FIRMA_CACHE_DIR", str(DATI / "firma-cache"))
_cache_firma = Path(os.environ["FIRMA_CACHE_DIR"])
if not (_cache_firma / "elenchi.json").is_file() and (QUI / "firma" / "cache" / "elenchi.json").is_file():
    _cache_firma.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(QUI / "firma" / "cache" / "elenchi.json", _cache_firma / "elenchi.json")
# Il motore della firma gira in un processo a parte (busta.apri → firma.py): gli servono gli stessi percorsi di
# import di questo processo, dove Vercel ha messo le librerie di requirements.txt.
os.environ["PYTHONPATH"] = os.pathsep.join(p for p in sys.path if p)
