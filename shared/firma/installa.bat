@echo off
REM "><(((º> sabusabu <º)))><"
REM Installa il motore della firma digitale della suite (shared\firma): ambiente Python .venv con le librerie
REM di verifica e primo scaricamento degli elenchi ufficiali degli enti certificatori (serve la rete).
REM Lo chiamano da soli gli avvia.bat dei programmi che aprono i .p7m, solo se .venv manca; si puo' rilanciare
REM a mano senza danni. Uscita 0 = pronto.
REM Se .venv c'e' ma e' di un altro PC (cartella condivisa) l'ambiente si chiama .venv-NOMEPC: vedi piu' sotto.
setlocal
cd /d "%~dp0"

REM Una sola installazione alla volta: al primo avvio piu' programmi (OCR, Lettore DDT, Verifica Requisiti,
REM Ponte Trimble, Confronto...) possono chiamarlo insieme e due "pip install" nello stesso .venv si rompono a
REM vicenda. mkdir e' atomico: chi crea la cartella di lock installa, gli altri aspettano che la tolga.
REM Lock rimasto da un'installazione interrotta: dopo 5 minuti di attesa lo si considera abbandonato.
REM Per aspettare si usa ping e non timeout, che fallisce subito quando l'input e' rediretto (finestra nascosta).
set /a ATTESA=0
:prendi_lock
mkdir ".installazione.lock" 2>nul && goto lock_preso
if %ATTESA% GEQ 300 (
    rmdir ".installazione.lock" 2>nul
    set /a ATTESA=0
    goto prendi_lock
)
ping -n 6 127.0.0.1 >nul
set /a ATTESA+=5
goto prendi_lock
:lock_preso

REM Quale ambiente (30/12/2026). Un .venv contiene il percorso assoluto del Python con cui e' stato creato:
REM se la cartella della suite e' la stessa su due PC (OneDrive, copia) il .venv di uno sull'altro risponde
REM "No Python at ..." e non parte. Rifarlo qui lo romperebbe la', quindi:
REM   1. .venv-NOMEPC (ambiente di questo PC) se esiste: si usa quello, rifatto se non parte piu';
REM   2. altrimenti .venv, se manca (lo si crea, come sempre) o se parte;
REM   3. .venv c'e' ma non parte: e' di un altro PC, resta com'e' e si crea .venv-NOMEPC accanto.
REM I client (firma.js pythonFirma, busta.py python_firma) scelgono con la stessa regola: prima quello del PC.
set "AMBIENTE=.venv-%COMPUTERNAME%"
if exist "%AMBIENTE%\Scripts\python.exe" goto prova_ambiente
set "AMBIENTE=.venv"
if not exist ".venv\Scripts\python.exe" goto crea
".venv\Scripts\python.exe" -c "pass" >nul 2>&1
if not errorlevel 1 goto librerie
echo .venv non parte su questo PC ^(creato altrove^): preparo .venv-%COMPUTERNAME% e lascio .venv com'e'.
set "AMBIENTE=.venv-%COMPUTERNAME%"
goto crea
:prova_ambiente
"%AMBIENTE%\Scripts\python.exe" -c "pass" >nul 2>&1
if not errorlevel 1 goto librerie
:crea
REM Python 3.12 se c'e' (le librerie hanno le ruote pronte), altrimenti quello di default.
REM --clear: un ambiente di questo PC che non parte piu' (Python disinstallato o spostato) si rifa' da zero.
py -3.12 -m venv --clear "%AMBIENTE%" 2>nul || py -3 -m venv --clear "%AMBIENTE%" 2>nul || python -m venv --clear "%AMBIENTE%"
if not exist "%AMBIENTE%\Scripts\python.exe" (
    echo Python non trovato: installare Python 3.12 e rilanciare shared\firma\installa.bat
    rmdir ".installazione.lock" 2>nul
    exit /b 1
)
:librerie
"%AMBIENTE%\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt
if errorlevel 1 (
    rmdir ".installazione.lock" 2>nul
    exit /b 1
)
REM elenchi: se la rete manca la firma si verifica lo stesso, con esito "da verificare" finche' non si scaricano
"%AMBIENTE%\Scripts\python.exe" firma.py aggiorna-elenchi >nul 2>&1
rmdir ".installazione.lock" 2>nul
echo Motore della firma digitale pronto ^(%AMBIENTE%^).
exit /b 0
