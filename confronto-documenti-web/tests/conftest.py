# "><(((º> sabusabu <º)))><"
"""Ambiente comune dei test: cartella dei dati temporanea e niente store Vercel, impostati PRIMA che un test
importi confronta_pdf o server (leggono CONFRONTO_DATI all'import). Senza, test_confronta.py importava
confronta_pdf per primo e storico e cache OCR finivano nella cartella del progetto."""
import os
import tempfile

os.environ.pop("BLOB_READ_WRITE_TOKEN", None)
os.environ.pop("VERCEL", None)
os.environ.setdefault("CONFRONTO_DATI", tempfile.mkdtemp(prefix="confronto-web-test-"))
