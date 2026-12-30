@echo off
title Scadenzario - Server (porta 5180)
cd /d "%~dp0"

echo ============================================
REM "><(((º> sabusabu <º)))><"
echo  Scadenzario - Avvio
echo ============================================
echo.

REM Attiva l'ambiente virtuale di questo PC: .venv, oppure .venv-NOMEPC se .venv arriva da un altro
REM PC con la cartella condivisa e qui non parte (regola in shared\avvia\ambiente-python.bat).
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
if defined VENV_PRONTO (
    call "%VENV_DIR%\Scripts\activate.bat"
    echo Ambiente virtuale %VENV% attivato.
) else (
    echo ATTENZIONE: ambiente virtuale %VENV% non trovato, o non parte su questo PC.
    echo Eseguire prima installa.bat. Provo con il Python di sistema...
)
echo.

REM Impostazioni di questa installazione (amministratori, percorso del database, posta...):
REM impostazioni-locali.bat accanto a questo file, fuori da git. Modello commentato in
REM impostazioni-locali.esempio.bat. Prima di "python database.py", cosi' SCADENZARIO_DB vale
REM anche per la preparazione del database.
if exist "%~dp0impostazioni-locali.bat" call "%~dp0impostazioni-locali.bat"

REM Crea/aggiorna il database
echo Preparazione database ...
python database.py
if errorlevel 1 (
    echo.
    echo ERRORE: preparazione database fallita.
    echo.
    pause
    exit /b 1
)

REM Apre il browser dopo un breve ritardo, poi avvia il server.
REM Se e' il portale ad avviarci, la scheda la apre lui: non aprirne una seconda.
echo.
echo Avvio server su http://127.0.0.1:5180 ...
echo Per fermare l'applicazione chiudere questa finestra o premere CTRL+C.
echo.
if not defined PORTALE_APRE_BROWSER (
    start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:5180"
)
REM Amministratori dello Scadenzario: SCADENZARIO_ADMIN (username del portale, separati da
REM virgola) in impostazioni-locali.bat; vuota = basta essere admin per l'app nel portale.
REM Nessun nome di persona di default qui (guida 04/11).
REM Istanza precedente rimasta appesa sulla porta? Chiusura forzata, avvio pulito.
call "%~dp0..\shared\avvia\libera-porta.bat" 5180
python app.py

REM Avviato nascosto dal portale (o dal .vbs): niente pause, la finestra deve
REM morire col server. Col pause restava uno zombie invisibile a ogni ciclo
REM di avvio/spegnimento (lo scadenzario si spegne da solo a schede chiuse).
if defined PORTALE_APRE_BROWSER exit /b 0
if defined LANCIO_NASCOSTO exit /b 0
pause
