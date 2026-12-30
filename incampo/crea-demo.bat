@echo off
REM "><(((º> sabusabu <º)))><"
REM Carica la demo parlante di InCampo (commesse 101-003 Sede Acireale e C-2024-015 Scuola Via Roma)
REM sull'istanza in uso: cantieri, WBS, planimetrie con pin, moduli, non conformità, task, diario.
REM Perché un .bat: con APP_ENV=production lo script scripts/crea_demo.py si rifiuta di partire
REM (crea utenti con password note) e va forzato a mano con SEED_ALLOW_PRODUCTION=1: qui lo fa
REM chi clicca, consapevolmente. Si può rilanciare: i dati già presenti non vengono duplicati.
REM Utenti demo: marta.colombo@demo.cosedil.local (admin), fabio.restivo@..., salvatore.grasso@...
REM Password: con APP_ENV=production NON è quella del repository ma INCAMPO_DEMO_PASSWORD se impostata,
REM altrimenti una casuale stampata qui sotto a fine caricamento (segnarla: non viene salvata da nessuna
REM parte; rilanciando il .bat la demo la rimette e la stampa di nuovo). L'API di InCampo deve essere accesa.
setlocal
title InCampo - demo
REM .venv, oppure .venv-NOMEPC se questo PC ha il suo ambiente (shared\avvia\ambiente-python.bat)
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
set "PY=%VENV_PY%"
if not defined VENV_PRONTO (
    echo ERRORE: ambiente virtuale %VENV% non trovato, o non parte su questo PC. Lanciare prima installa.bat.
    pause
    exit /b 1
)
cd /d "%~dp0"
set "SEED_ALLOW_PRODUCTION=1"
"%PY%" -m scripts.crea_demo %*
echo.
if errorlevel 1 (
    echo La demo NON e' stata caricata: leggere l'errore qui sopra.
) else (
    echo Demo caricata. Entra in InCampo e apri la commessa 101-003 o C-2024-015.
)
pause
