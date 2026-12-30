@echo off
title Verifica Requisiti
cd /d "%~dp0"

echo.
echo  Verifica Requisiti - ricerca e controllo su documenti scansionati
echo.

node --version > nul 2>&1
if errorlevel 1 goto no_node

if not exist "node_modules" (
    echo Installazione dipendenze...
    npm install
    if errorlevel 1 goto errore
    echo.
)

rem Il server parte dal codice compilato in dist\, che non sta nel repo: dopo un aggiornamento dei sorgenti
rem (git pull, cartella sincronizzata) va ricostruito, altrimenti gira ancora il codice vecchio, correzioni di
rem sicurezza comprese. scripts\build-se-serve.js confronta le impronte di src\ e di dist\ e ricompila solo
rem quando serve; se la build fallisce qui ci si ferma, il server non parte con il codice di prima.
node scripts\build-se-serve.js
if errorlevel 1 goto errore

echo  Server in avvio. Il browser si apre da solo.
echo.

rem Motore della firma digitale per i PDF firmati .p7m (shared\firma, CONTRATTI 10): se manca si installa una
rem volta sola, in sottofondo, cosi' l'avvio non aspetta pip. Finche' non e' pronto i .p7m danno "Rielabora".
rem Pronto = il motore ha un ambiente che parte su questo PC (.venv o .venv-NOMEPC, lo dice
rem shared\avvia\ambiente-python.bat): se .venv c'e' ma arriva da un altro PC (cartella condivisa),
rem installa.bat gli crea accanto quello di questo PC.
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0..\shared\firma"
if not defined VENV_PRONTO (
    start "" /b cmd /c call "%~dp0..\shared\firma\installa.bat" ^>nul 2^>^&1
)

rem Istanza precedente rimasta appesa sulla porta? Chiusura forzata, poi avvio pulito.
call "%~dp0..\shared\avvia\libera-porta.bat" 5185
npm start
goto fine

:no_node
echo ERRORE: Node.js non trovato. Scaricalo da https://nodejs.org
goto fine

REM "><(((º> sabusabu <º)))><"
:errore
echo.
echo ERRORE - controlla i messaggi sopra.

:fine
echo.
rem Lanciato nascosto (portale o .vbs): niente pause, o resta una cmd zombie.
if defined PORTALE_APRE_BROWSER exit /b 0
if defined LANCIO_NASCOSTO exit /b 0
pause
