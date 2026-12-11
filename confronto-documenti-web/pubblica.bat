@echo off
REM "><(((º> sabusabu <º)))><"
REM Pubblica Confronto Documenti ONLINE su Vercel (progetto confronto-documenti, regione fra1) da questa cartella.
REM Passi: ambiente Python di prova (.venv, la prima volta), strumenti\prepara.py (modelli OCR, motore della firma,
REM client di Vercel Blob), test, poi `npx vercel deploy --prod` (serve il login della CLI di Vercel, gia fatto su
REM questo PC). Se un passo fallisce non pubblica niente. Le variabili (CONFRONTO_PASSWORD, CRON_SECRET,
REM BLOB_READ_WRITE_TOKEN) stanno nel progetto Vercel e non si toccano da qui.
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  py -3.12 -m venv .venv || goto errore
  .venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt || goto errore
)
.venv\Scripts\python.exe strumenti\prepara.py || goto errore
.venv\Scripts\python.exe -m pytest tests -q || goto errore
call npx vercel deploy --prod --yes || goto errore
echo.
echo Pubblicato.
exit /b 0
:errore
echo.
echo Pubblicazione annullata: vedi il messaggio qui sopra.
exit /b 1
