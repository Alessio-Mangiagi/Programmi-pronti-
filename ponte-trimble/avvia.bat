@echo off
rem avvia.bat - Ponte Trimble (PDF -> Trimble).
rem NOTA per chi edita: ASCII puro e righe CRLF, come gli altri launcher della suite.
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Ponte Trimble

echo ============================================================
echo  Ponte Trimble
echo ============================================================
echo.

rem -- 1. Node.js ---------------------------------------------
node -v >nul 2>&1
if not errorlevel 1 goto node_ok
echo  [SETUP] Node.js non trovato - installazione in corso...
winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements
call :refresh_path
node -v >nul 2>&1
if errorlevel 1 (
    echo  [ERRORE] Installa Node.js manualmente: https://nodejs.org  poi riavvia.
    pause & exit /b 1
)
:node_ok
for /f %%v in ('node -v') do echo  [OK] Node.js %%v

rem -- 2. Configurazione --------------------------------------
if not exist ".env" (
    echo  [SETUP] Creo .env da .env.example - le credenziali Trimble vanno compilate a mano.
    copy /y ".env.example" ".env" >nul
)

rem -- 3. Dipendenze npm --------------------------------------
if not exist "node_modules" (
    echo  [SETUP] Installazione dipendenze npm...
    npm install
    if errorlevel 1 ( echo  [ERRORE] npm install fallito & pause & exit /b 1 )
) else (
    echo  [OK] Dipendenze presenti
)

rem -- 4. Firma digitale -----------------------------------------
rem PDF firmati .p7m (shared\firma, CONTRATTI 10): il motore si installa una volta sola, in sottofondo,
rem cosi' l'avvio non aspetta pip. Finche' non e' pronto un .p7m da' "componente non installato".
rem Pronto = c'e' l'ambiente Python di questo PC (.venv-NOMEPC) oppure .venv parte davvero: con la cartella
rem della suite su due PC il .venv dell'altro esiste ma risponde "No Python at ..." (percorsi assoluti).
rem In quel caso installa.bat crea .venv-NOMEPC senza toccare .venv (shared\firma\README.md).
set "FIRMA_PRONTA="
if exist "%~dp0..\shared\firma\.venv-%COMPUTERNAME%\Scripts\python.exe" set "FIRMA_PRONTA=1"
if not defined FIRMA_PRONTA if exist "%~dp0..\shared\firma\.venv\Scripts\python.exe" call :prova_python "%~dp0..\shared\firma\.venv\Scripts\python.exe"
if not defined FIRMA_PRONTA (
    echo  [SETUP] Motore della firma digitale in installazione in sottofondo...
    start "" /b cmd /c call "%~dp0..\shared\firma\installa.bat" ^>nul 2^>^&1
)

rem -- 5. Avvio ------------------------------------------------
echo.
echo ============================================================
REM "><(((º> sabusabu <º)))><"
echo  Interfaccia: http://localhost:3011
echo  Chiudi questa finestra per spegnere il programma.
echo ============================================================
echo.
call "%~dp0..\shared\avvia\libera-porta.bat" 3011
rem Il browser si apre solo se il Ponte lo lancia una persona: quando lo accende il portale o un'altra app
rem (suite_link.accendi, per i dati dei gestionali) PORTALE_APRE_BROWSER=1 e la pagina non si apre.
if not defined PORTALE_APRE_BROWSER start "" http://localhost:3011
npm start
goto :eof

rem FIRMA_PRONTA=1 se il Python indicato parte (un .venv creato su un altro PC esiste ma non parte).
:prova_python
"%~1" -c "pass" >nul 2>&1
if not errorlevel 1 set "FIRMA_PRONTA=1"
exit /b

:refresh_path
for /f "tokens=*" %%p in ('powershell -NoProfile -Command "[System.Environment]::GetEnvironmentVariable(\"PATH\",\"Machine\")+\";\"+ [System.Environment]::GetEnvironmentVariable(\"PATH\",\"User\")"') do set "PATH=%%p"
exit /b
