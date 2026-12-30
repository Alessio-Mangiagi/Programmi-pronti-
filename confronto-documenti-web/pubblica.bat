@echo off
REM "><(((º> sabusabu <º)))><"
REM Pubblica Confronto Documenti ONLINE su Vercel (progetto confronto-documenti, regione fra1) da questa cartella.
REM Passi: ambiente Python di prova (.venv o .venv-NOMEPC, la prima volta), strumenti\prepara.py (modelli OCR, motore della firma,
REM client di Vercel Blob), test, poi `npx vercel deploy --prod` (serve il login della CLI di Vercel, gia fatto su
REM questo PC). Se un passo fallisce non pubblica niente. Le variabili (CONFRONTO_PASSWORD, CRON_SECRET,
REM BLOB_READ_WRITE_TOKEN) stanno nel progetto Vercel e non si toccano da qui.
chcp 65001 >nul
cd /d "%~dp0"
REM Ambiente di prova che vale su questo PC: .venv, oppure .venv-NOMEPC quando la cartella e' condivisa
REM fra due PC e .venv arriva dall'altro (esiste ma qui non parte). Lo sceglie
REM shared\avvia\ambiente-python.bat: VENV_DIR, VENV_PY, VENV_PRONTO=1 se l'ambiente parte.
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
if not defined VENV_PRONTO (
  py -3.12 -m venv --clear "%VENV_DIR%" || goto errore
  "%VENV_PY%" -m pip install -r requirements.txt -r requirements-dev.txt || goto errore
)
"%VENV_PY%" strumenti\prepara.py || goto errore
"%VENV_PY%" -m pytest tests -q || goto errore
call npx vercel deploy --prod --yes || goto errore
echo.
echo Pubblicato.
exit /b 0
:errore
echo.
echo Pubblicazione annullata: vedi il messaggio qui sopra.
exit /b 1
