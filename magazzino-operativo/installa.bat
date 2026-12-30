@echo off
title Magazzino Operativo - Installazione
REM "><(((º> sabusabu <º)))><"
cd /d "%~dp0"

echo ============================================
echo  Magazzino Operativo - Installazione
echo ============================================
echo.

REM Ambiente di questo PC: .venv, oppure .venv-NOMEPC se .venv c'e' ma e' di un altro PC (cartella
REM condivisa) e qui non parte: in quel caso .venv resta com'e' e si crea l'altro accanto.
REM Regola in shared\avvia\ambiente-python.bat. --clear: un ambiente che non parte piu' si rifa'.
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
if defined VENV_PRONTO (
    echo Ambiente virtuale %VENV% gia' presente, salto la creazione.
    goto :deps
)

echo Creazione ambiente virtuale %VENV% ...
py -3 -m venv --clear "%VENV_DIR%" 2>nul
if exist "%VENV_PY%" goto :deps

echo Comando 'py -3' non disponibile, provo con 'python' ...
python -m venv --clear "%VENV_DIR%"
if exist "%VENV_PY%" goto :deps

echo.
echo ERRORE: impossibile creare l'ambiente virtuale.
echo Verificare che Python 3.10 o superiore sia installato e nel PATH.
echo.
pause
exit /b 1

:deps
echo.
echo Installazione dipendenze da requirements.txt ...
"%VENV_PY%" -m pip install --upgrade pip
"%VENV_PY%" -m pip install -r requirements.txt
if errorlevel 1 (
    echo.
    echo ERRORE: installazione dipendenze fallita.
    echo Controllare la connessione internet e riprovare.
    echo.
    pause
    exit /b 1
)

echo.
echo ============================================
echo  Installazione completata con successo.
echo  Per avviare l'applicazione: avvia.bat
echo ============================================
echo.
pause
