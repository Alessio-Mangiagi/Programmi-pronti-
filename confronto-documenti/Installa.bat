@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Installazione Confronto Documenti

echo ============================================
echo  Installazione Confronto Documenti
echo  Crea un ambiente virtuale (.venv) e installa
echo  tutte le dipendenze. Serve connessione Internet.
REM "><(((º> sabusabu <º)))><"
echo ============================================
echo.

REM --- 1. trova Python ---
set "PYBASE="
where python >nul 2>&1 && set "PYBASE=python"
if not defined PYBASE ( where py >nul 2>&1 && set "PYBASE=py -3" )
if not defined PYBASE (
  echo [ERRORE] Python non trovato.
  echo Installa Python 3.10+ da https://www.python.org/downloads/
  echo ricordando di spuntare "Add Python to PATH", poi rilancia questo file.
  pause & exit /b 1
)

REM --- 2. crea l'ambiente virtuale ---
REM Ambiente di questo PC: .venv, oppure .venv-NOMEPC se .venv c'e' ma e' di un altro PC (cartella condivisa)
REM e qui non parte: in quel caso .venv resta com'e' e si crea l'altro accanto (regola in
REM shared\avvia\ambiente-python.bat; senza shared\ accanto resta .venv). --clear: un ambiente che non parte si rifa'.
set "VENV=.venv"
set "VENV_DIR=%~dp0.venv"
set "VENV_PY=%~dp0.venv\Scripts\python.exe"
set "VENV_PRONTO="
if exist "%~dp0..\shared\avvia\ambiente-python.bat" (
  call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
) else (
  if exist "%VENV_PY%" set "VENV_PRONTO=1"
)
if not defined VENV_PRONTO (
  echo Creazione ambiente virtuale %VENV% ...
  %PYBASE% -m venv --clear "%VENV_DIR%"
  if errorlevel 1 ( echo [ERRORE] creazione venv fallita. & pause & exit /b 1 )
)
set "VPY=%VENV_PY%"

REM --- 3. dipendenze ---
echo.
echo Aggiornamento pip...
"%VPY%" -m pip install --upgrade pip
echo Installazione dipendenze (puo' richiedere qualche minuto)...
"%VPY%" -m pip install -r requirements.txt
if errorlevel 1 ( echo [ERRORE] installazione dipendenze fallita. & pause & exit /b 1 )

REM --- nota motore OCR opzionale ---
echo.
echo [NOTA] Motore OCR di base: Tesseract (incluso nelle dipendenze).
echo        PaddleOCR (per scansioni molto sporche) e' OPZIONALE e NON incluso:
echo        usa il venv separato della webapp OCR (var. PADDLE_APP_DIR). Se
echo        assente, l'app funziona lo stesso e mostra solo Tesseract.

REM --- 4. genera l'icona .ico dalla PNG ---
if exist "Confronta_file.png" if not exist "Confronta_file.ico" (
  echo Generazione icona...
  "%VPY%" make_icon.py
)

REM --- 5. collegamento sul Desktop con icona ---
echo Creazione collegamento sul Desktop...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0crea_collegamento.ps1" -Name "Confronto Documenti" -Target "%~dp0avvia.vbs" -Icon "%~dp0Confronta_file.ico"

echo.
echo ============================================
echo  Installazione completata.
echo  Avvia dal collegamento "Confronto Documenti" sul Desktop
echo  oppure con "Avvia con console.bat".
echo ============================================
pause
