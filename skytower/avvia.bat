@echo off
REM "><(((º> sabusabu <º)))><"
title SkyTower - Server (porta 5195)
cd /d "%~dp0"

echo ============================================
echo  SkyTower - CDE ISO 19650 - Avvio
echo ============================================
echo.

REM Ambiente Python di questo PC: .venv, oppure .venv-NOMEPC se .venv arriva da un altro PC con la
REM cartella condivisa e qui non parte (shared\avvia\ambiente-python.bat spiega la regola).
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
set "PY=%VENV_PY%"
set "CDE=%VENV_DIR%\Scripts\cde.exe"
set "VITE=%~dp0apps\web\node_modules\.bin\vite.cmd"
if not defined VENV_PRONTO (
    echo ERRORE: ambiente %VENV% non trovato, o non parte su questo PC.
    echo Eseguire prima installa.bat.
    goto errore
)
if not exist "%CDE%" (
    echo ERRORE: ambiente %VENV% incompleto ^(manca cde.exe^).
    echo Eseguire prima installa.bat.
    goto errore
)
if not exist "%VITE%" (
    echo ERRORE: dipendenze web mancanti ^(apps\web\node_modules^).
    echo Eseguire prima installa.bat.
    goto errore
)
REM Il frontend si ricompila a ogni avvio: altrimenti "vite preview" servirebbe la
REM build vecchia e le modifiche al codice non si vedrebbero (l'API parte gia' dal
REM codice corrente e applica da sola le migrazioni nuove).
echo Compilo il frontend ^(apps\web\dist^) con il codice corrente ...
call npm --prefix apps\web run build
if errorlevel 1 goto errore

REM Indirizzo della SPA: link di email e inviti, CORS dell'API.
if not defined HOST set "HOST=127.0.0.1"
if defined SUITE_DOMINIO (
    set "CDE_WEB_BASE_URL=https://skytower.%SUITE_DOMINIO%"
) else (
    if not defined CDE_WEB_BASE_URL set "CDE_WEB_BASE_URL=http://localhost:5195"
)

REM Istanza precedente appesa? Web 5195, API 8100, S3 emulato 9100.
call "%~dp0..\shared\avvia\libera-porta.bat" 5195 8100 9100

REM Modifica di Word/Excel/PowerPoint: Document Server OnlyOffice in Docker, se c'e'.
call "%~dp0onlyoffice.bat"

REM PDF firmati .p7m (ADR-55): il worker apre le buste con il motore comune shared\firma. Al primo avvio se ne
REM crea l'ambiente (serve la rete); se non riesce SkyTower parte lo stesso e le buste restano "da aprire"
REM finche' il motore non c'e' (le riprende da solo il giro periodico del worker).
REM Pronto = il motore ha un ambiente che parte su questo PC (.venv o .venv-NOMEPC): un .venv arrivato da
REM un altro PC esiste ma non parte, e installa.bat gli crea accanto quello di questo PC.
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0..\shared\firma"
if not defined VENV_PRONTO (
    if exist "%~dp0..\shared\firma\installa.bat" (
        echo Preparo il motore della firma digitale ^(shared\firma^) ...
        call "%~dp0..\shared\firma\installa.bat" >nul 2>&1
    )
)

REM API in sviluppo locale: Postgres embedded (.devdata), S3 emulato, worker,
REM dati demo al primo avvio. Stessa console: muore con questa finestra.
REM SKYTOWER_RESET=1: database ricreato da zero (l'S3 emulato e' in memoria, i
REM file non sopravvivono al riavvio: cosi' non restano documenti senza file).
REM Password degli utenti demo (*.example), prove di sicurezza del 30/12/2026: non e' piu' una password fissa e
REM pubblica. "cde dev" usa SKYTOWER_DEMO_PASSWORD se e' impostata, altrimenti ne genera una casuale e la mostra
REM UNA volta in questa finestra (riquadro "PASSWORD DEGLI ACCOUNT DEMO"): al primo avvio, dopo un reset, e la
REM prima volta dopo l'aggiornamento se nel database c'era ancora la vecchia. Finestra nascosta (avvia.vbs, avvio
REM dal portale) o password persa: da questa cartella ".venv\Scripts\cde.exe demo-password" (o .venv-NOMEPC, lo
REM stesso ambiente scelto qui sopra) ne imposta una nuova e la stampa. Dettagli: README e
REM apps\api\cde_api\tooling\demo_password.py.
set "DEV_ARGS="
if defined SKYTOWER_RESET set "DEV_ARGS=--reset"
REM Utente tecnico della suite (apps\api\cde_api\modules\suite.py): le chiamate delle altre app (VFP Transfer,
REM InCampo, Magazzino) per un utente del portale che non ha un account SkyTower girano a nome suo e con i suoi
REM permessi, invece di rispondere 403. In sviluppo e' l'Information Manager della demo, che sta nell'organizzazione
REM COM, la stessa della suite: la variabile decide anche l'organizzazione della suite quando manca CDE_SUITE_ORG_ID
REM (modules\portale.py), quindi un utente di un'altra organizzazione la sposterebbe. Sul server: un account dedicato.
REM Gli e2e non passano da qui: li' resta vuota e una chiamata per un utente sconosciuto risponde 403 (U49).
if not defined CDE_SUITE_USER_EMAIL set "CDE_SUITE_USER_EMAIL=com.im@com.example"
REM Peso massimo di un file mandato dalle altre app (Ponte Trimble): 4 GB, perche' gli allegati del DMS arrivano a
REM 1,9 GB. Lo stesso numero sta nel Ponte, SKYTOWER_MAX_FILE_MB. Online resta il predefinito di config.py.
if not defined CDE_SUITE_UPLOAD_MAX_BYTES set "CDE_SUITE_UPLOAD_MAX_BYTES=4294967296"
echo Avvio API su http://127.0.0.1:8100 ...
start "" /b "%CDE%" dev %DEV_ARGS%

echo.
echo Avvio SkyTower su http://%HOST%:5195 ...
echo Per fermare l'applicazione chiudere questa finestra o premere CTRL+C.
echo.
REM Se e' il portale ad avviarci, la scheda la apre lui: non aprirne una seconda.
if not defined PORTALE_APRE_BROWSER (
    start "" /b cmd /c "timeout /t 8 /nobreak >nul & start http://127.0.0.1:5195"
)
cd /d "%~dp0apps\web"
call "%VITE%" preview --host %HOST%

REM Avviato nascosto dal portale (o dal .vbs): niente pause, la finestra deve
REM morire col server.
if defined PORTALE_APRE_BROWSER exit /b 0
if defined LANCIO_NASCOSTO exit /b 0
pause
exit /b 0

:errore
if defined PORTALE_APRE_BROWSER exit /b 1
if defined LANCIO_NASCOSTO exit /b 1
pause
exit /b 1
