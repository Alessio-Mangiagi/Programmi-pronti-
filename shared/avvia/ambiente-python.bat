@echo off
rem "><(((º> sabusabu <º)))><"
rem ambiente-python.bat CARTELLA [NOME] - helper condiviso dei launcher della suite (30/12/2026).
rem
rem Dice quale ambiente Python (venv) di un programma va usato su QUESTO PC.
rem
rem Perche' esiste: un .venv contiene il percorso assoluto del Python con cui e' stato creato
rem (pyvenv.cfg e gli .exe in Scripts). Quando la cartella della suite e' la stessa su due PC
rem (OneDrive, copia) il .venv creato su uno, sull'altro risponde "No Python at ..." e il
rem programma non parte. Rifarlo sul secondo PC lo romperebbe sul primo: quindi ogni PC puo'
rem avere il suo ambiente, con il nome della macchina, accanto a quello comune.
rem
rem Regola (la stessa di shared\firma\installa.bat):
rem   1. .venv-NOMEPC se esiste                      -> quello;
rem   2. altrimenti .venv, se manca o se parte       -> .venv, come sempre;
rem   3. .venv c'e' ma non parte (e' di un altro PC) -> .venv-NOMEPC, da creare: .venv non si tocca.
rem NOMEPC e' %COMPUTERNAME%. Su un PC solo non cambia niente: resta .venv.
rem
rem NOME (facoltativo, predefinito .venv) e' il nome di base dell'ambiente, per i programmi che ne hanno
rem piu' d'uno: OCR Documenti tiene .venv-cu129, .venv-gpu e .venv, e la regola vale per ciascuno
rem (.venv-gpu oppure .venv-gpu-NOMEPC, e cosi' via).
rem
rem Uso, dagli avvia.bat / installa.bat dei programmi:
rem     call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
rem     call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0" .venv-gpu
rem Variabili che lascia a chi chiama (per questo qui NON c'e' setlocal):
rem     VENV         nome della cartella dell'ambiente: .venv oppure .venv-NOMEPC
rem     VENV_DIR     percorso completo di quella cartella (che puo' non esistere ancora)
rem     VENV_PY      percorso completo del suo python.exe
rem     VENV_PRONTO  1 se quel python.exe c'e' e parte; non definita se l'ambiente va creato
rem                  (o rifatto) con l'installa.bat del programma
rem
rem NOTA per chi edita: righe CRLF e solo ASCII fuori dai commenti, come libera-porta.bat.

set "VENV_BASE=%~1"
if not defined VENV_BASE set "VENV_BASE=%CD%"
if not "%VENV_BASE:~-1%"=="\" set "VENV_BASE=%VENV_BASE%\"
set "VENV_NOME=%~2"
if not defined VENV_NOME set "VENV_NOME=.venv"
set "VENV_PRONTO="

set "VENV=%VENV_NOME%-%COMPUTERNAME%"
if exist "%VENV_BASE%%VENV%\Scripts\python.exe" goto ap_prova
set "VENV=%VENV_NOME%"
if not exist "%VENV_BASE%%VENV_NOME%\Scripts\python.exe" goto ap_fine
rem l'ambiente comune c'e': se non parte e' di un altro PC e si passa a quello di questo
"%VENV_BASE%%VENV_NOME%\Scripts\python.exe" -c "pass" >nul 2>&1
if not errorlevel 1 goto ap_pronto
set "VENV=%VENV_NOME%-%COMPUTERNAME%"
goto ap_fine

:ap_prova
"%VENV_BASE%%VENV%\Scripts\python.exe" -c "pass" >nul 2>&1
if errorlevel 1 goto ap_fine
:ap_pronto
set "VENV_PRONTO=1"
:ap_fine
set "VENV_DIR=%VENV_BASE%%VENV%"
set "VENV_PY=%VENV_BASE%%VENV%\Scripts\python.exe"
set "VENV_BASE="
set "VENV_NOME="
exit /b 0
