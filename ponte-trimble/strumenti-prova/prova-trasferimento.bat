@echo off
REM "><(((º> sabusabu <º)))><"
REM Prova completa del trasferimento verso un Viewpoint finto, senza credenziali:
REM avvia il server di prova, travasa i documenti di esempio e apre la pagina con l'archivio.
REM Node portabile: stessa cartella usata da avvia.bat.
title Ponte Trimble - prova di trasferimento
cd /d "%~dp0.."
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
where node >nul 2>nul || (echo Node non trovato. & pause & exit /b 1)
start "" /b cmd /c "timeout /t 4 >nul & start http://127.0.0.1:8790"
node strumenti-prova\prova-trasferimento.mjs
pause
