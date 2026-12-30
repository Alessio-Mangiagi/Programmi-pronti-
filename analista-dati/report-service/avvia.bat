@echo off
cd /d "%~dp0"

:: Worker Python per gli elaborati Excel con grafici (opzionale).
:: Se non avviato, il backend TS ripiega su SheetJS (solo tabelle).

REM "><(((º> sabusabu <º)))><"
where python >nul 2>&1 || (
  echo ERRORE: Python non trovato. Installa da https://python.org
  pause & exit /b 1
)

:: Ambiente Python del worker: .venv, oppure .venv-NOMEPC quando la cartella e' condivisa fra due PC
:: (OneDrive) e .venv arriva dall'altro: quello esiste ma qui non parte ("No Python at ..."). Lo decide
:: shared\avvia\ambiente-python.bat (VENV, VENV_DIR, VENV_PY; VENV_PRONTO=1 se l'ambiente parte).
:: Senza l'helper (cartella copiata da sola) resta .venv, come prima.
set "VENV=.venv"
set "VENV_DIR=%~dp0.venv"
set "VENV_PY=%~dp0.venv\Scripts\python.exe"
set "VENV_PRONTO="
if exist "%VENV_PY%" set "VENV_PRONTO=1"
if exist "%~dp0..\..\shared\avvia\ambiente-python.bat" call "%~dp0..\..\shared\avvia\ambiente-python.bat" "%~dp0"

:: venv + dipendenze al primo avvio (--trusted-host serve dietro proxy aziendali con SSL-intercept;
:: innocuo altrove)
if not defined VENV_PRONTO (
  echo Creo ambiente Python %VENV% e installo dipendenze...
  python -m venv --clear "%VENV_DIR%"
  "%VENV_PY%" -m pip install --trusted-host pypi.org --trusted-host files.pythonhosted.org -r requirements.txt
  if errorlevel 1 ( echo ERRORE: pip install fallito. & pause & exit /b 1 )
)

echo Report worker su http://localhost:8000
"%VENV_PY%" -m uvicorn app:app --host 127.0.0.1 --port 8000
