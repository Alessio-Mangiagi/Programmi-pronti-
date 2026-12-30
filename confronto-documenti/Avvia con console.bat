@echo off
title Confronto Documenti - Server (log scansione)
cd /d "%~dp0"

REM "><(((º> sabusabu <º)))><"
REM Ambiente Python di questo PC: .venv, oppure .venv-NOMEPC se .venv arriva da un altro PC con la cartella
REM condivisa e qui non parte (regola in shared\avvia\ambiente-python.bat). La cartella si distribuisce
REM anche da sola: senza shared\ accanto resta .venv, come sempre.
set "VENV=.venv"
set "VENV_DIR=%~dp0.venv"
set "VENV_PY=%~dp0.venv\Scripts\python.exe"
if exist "%~dp0..\shared\avvia\ambiente-python.bat" call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
set "PYTHON=%VENV_PY%"
if not exist "%PYTHON%" set "PYTHON=python"

echo ============================================
echo  Confronto Documenti - server con log a console
echo  Browser: http://localhost:5001
echo  Chiudi questa finestra per fermare tutto.
echo ============================================
echo.

rem Istanza precedente rimasta appesa sulla porta? Chiusura forzata, avvio pulito.
call "%~dp0..\shared\avvia\libera-porta.bat" 5001

rem Motore della firma digitale (PDF firmati .p7m): se manca il suo ambiente Python lo installa
rem shared\firma\installa.bat in una finestra a parte, ridotta a icona, senza fermare l'avvio.
rem Manca = nessun ambiente del motore parte su questo PC (un .venv arrivato da un altro PC esiste ma non parte:
rem installa.bat gli crea accanto .venv-NOMEPC).
set "FIRMA_PRONTA="
if exist "%~dp0..\shared\firma\.venv-%COMPUTERNAME%\Scripts\python.exe" set "FIRMA_PRONTA=1"
if not defined FIRMA_PRONTA if exist "%~dp0..\shared\firma\.venv\Scripts\python.exe" "%~dp0..\shared\firma\.venv\Scripts\python.exe" -c "pass" >nul 2>&1 && set "FIRMA_PRONTA=1"
if not defined FIRMA_PRONTA if exist "%~dp0..\shared\firma\installa.bat" (
    start "Firma digitale - installazione" /min cmd /c call "%~dp0..\shared\firma\installa.bat"
)
start "" http://localhost:5001
"%PYTHON%" server.py
pause
