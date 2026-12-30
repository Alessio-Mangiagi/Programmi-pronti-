@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title OCR Documenti (parallelo)

echo ============================================================
echo  OCR Documenti — Configurazione automatica
echo ============================================================
echo.

:: ── 1. Node.js ──────────────────────────────────────────────
node -v >nul 2>&1
if not errorlevel 1 goto node_ok
echo  [SETUP] Node.js non trovato — installazione in corso...
winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements
call :refresh_path
node -v >nul 2>&1
if errorlevel 1 (
    echo  [ERRORE] Installa Node.js manualmente: https://nodejs.org  poi riavvia.
    pause & exit /b 1
)
:node_ok
for /f %%v in ('node -v') do echo  [OK] Node.js %%v

:: ── 2. Ollama ───────────────────────────────────────────────
ollama --version >nul 2>&1
if not errorlevel 1 goto ollama_ok
echo  [SETUP] Ollama non trovato — installazione in corso...
winget install -e --id Ollama.Ollama --silent --accept-package-agreements --accept-source-agreements
call :refresh_path
timeout /t 4 /nobreak >nul
ollama --version >nul 2>&1
if errorlevel 1 (
    echo  [ERRORE] Installa Ollama manualmente: https://ollama.ai  poi riavvia.
    pause & exit /b 1
)
:ollama_ok
echo  [OK] Ollama trovato

:: ── 3. Parallelismo + ottimizzazioni VRAM (8GB) ─────────────
:: Structuring solo testo con qwen2.5:3b (~1.9GB): NUM_PARALLEL=2 struttura 2 richieste insieme.
:: FLASH_ATTENTION + KV q8_0 riducono la VRAM della cache -> stanno in 8GB.
:: setx = persistente; set = sessione corrente (così l'ollama serve qui sotto le eredita).
echo  [INFO] Configuro parallelismo Ollama (NUM_PARALLEL=2, flash attn, KV q8)...
setx OLLAMA_NUM_PARALLEL 2 >nul
setx OLLAMA_FLASH_ATTENTION 1 >nul
setx OLLAMA_KV_CACHE_TYPE q8_0 >nul
set "OLLAMA_NUM_PARALLEL=2"
set "OLLAMA_FLASH_ATTENTION=1"
set "OLLAMA_KV_CACHE_TYPE=q8_0"

:: ── 3b. PaddleOCR (motore OCR immagine -> testo, worker Python) ──
:: Con GPU NVIDIA: venv dedicato .venv-gpu con paddlepaddle-gpu (misurato su pagina
:: reale: 0,65s/pagina contro i ~63s della CPU, stessa identica qualita').
:: Il server preferisce .venv-cu129, poi .venv-gpu, altrimenti usa .venv (CPU).
:: RTX serie 50 (Blackwell, sm_120): il paddle per CUDA 12.6 legge pagine VUOTE senza errori
:: e il worker ripiega sulla CPU (~35 s/pagina). Serve il paddle per CUDA 12.9, in un venv a
:: parte (.venv-cu129) per non toccare quello delle schede piu' vecchie. Misurato il 23/11/2026
:: su RTX 5060 Ti: 0,7 s/pagina, testo uguale al 99,8% a quello letto dalla CPU.
:: Stessa cartella su due PC (OneDrive): un ambiente creato sull'altro PC esiste ma qui non parte
:: ("No Python at ...", ha dentro percorsi assoluti). Per ognuno dei tre ambienti si chiede a
:: shared\avvia\ambiente-python.bat quale vale su questo PC: quello comune (.venv-gpu) o, se quello e'
:: di un altro PC, .venv-gpu-NOMEPC accanto. VENV_PY e' il suo python.exe, VENV_PRONTO=1 se parte.
:: Il server fa la stessa scelta in server\config.ts.
nvidia-smi >nul 2>&1
if errorlevel 1 goto venv_cpu
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0" .venv-cu129
if defined VENV_PRONTO goto venv_cu129_ok
set "GPU_NOME="
for /f "delims=" %%g in ('nvidia-smi --query-gpu^=name --format^=csv^,noheader 2^>nul') do if not defined GPU_NOME set "GPU_NOME=%%g"
echo %GPU_NOME% | findstr /i /c:"RTX 50" >nul && goto crea_cu129
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0" .venv-gpu
if defined VENV_PRONTO goto venv_gpu_ok
python --version >nul 2>&1
if errorlevel 1 (
    echo  [ERRORE] Python non trovato. Installalo da https://www.python.org (>= 3.10^) e riavvia.
    pause & exit /b 1
)
echo  [SETUP] GPU NVIDIA rilevata: creo %VENV% con PaddleOCR GPU (prima volta, ~3GB)...
python -m venv --clear "%VENV_DIR%"
"%VENV_PY%" -m pip install paddlepaddle-gpu==3.3.1 -i https://www.paddlepaddle.org.cn/packages/stable/cu126/ --trusted-host www.paddlepaddle.org.cn
if errorlevel 1 goto venv_gpu_fallita
"%VENV_PY%" -m pip install paddleocr==3.7.0 --trusted-host pypi.org --trusted-host files.pythonhosted.org
if errorlevel 1 goto venv_gpu_fallita
:venv_gpu_ok
"%VENV_PY%" -c "import paddle, paddleocr; assert paddle.device.is_compiled_with_cuda()" >nul 2>&1
if errorlevel 1 goto venv_gpu_fallita
echo  [OK] PaddleOCR GPU pronto: %VENV%\Scripts\python.exe
goto paddle_ok
:venv_gpu_fallita
echo  [AVVISO] Setup GPU non riuscito — uso la CPU (piu' lenta). Per ritentare: cancella %VENV% e riavvia.
goto venv_cpu

:crea_cu129
python --version >nul 2>&1
if errorlevel 1 (
    echo  [ERRORE] Python non trovato. Installalo da https://www.python.org (>= 3.10^) e riavvia.
    pause & exit /b 1
)
:: qui VENV e' ancora quello scelto sopra per .venv-cu129 (comune o di questo PC)
echo  [SETUP] %GPU_NOME%: creo %VENV% con PaddleOCR per CUDA 12.9 (prima volta, ~3GB)...
python -m venv --clear "%VENV_DIR%"
"%VENV_PY%" -m pip install --retries 10 --timeout 120 paddlepaddle-gpu==3.3.1 -i https://www.paddlepaddle.org.cn/packages/stable/cu129/ --trusted-host www.paddlepaddle.org.cn
if errorlevel 1 goto venv_cu129_fallita
"%VENV_PY%" -m pip install paddleocr==3.7.0 opencv-contrib-python pypdfium2 --trusted-host pypi.org --trusted-host files.pythonhosted.org
if errorlevel 1 goto venv_cu129_fallita
:venv_cu129_ok
"%VENV_PY%" -c "import paddle, paddleocr; assert paddle.device.is_compiled_with_cuda()" >nul 2>&1
if errorlevel 1 goto venv_cu129_fallita
echo  [OK] PaddleOCR GPU (CUDA 12.9) pronto: %VENV%\Scripts\python.exe
goto paddle_ok
:venv_cu129_fallita
echo  [AVVISO] Setup GPU CUDA 12.9 non riuscito — uso la CPU (piu' lenta). Per ritentare: cancella %VENV% e riavvia.
:venv_cpu
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
if defined VENV_PRONTO goto venv_ok
python --version >nul 2>&1
if errorlevel 1 (
    echo  [ERRORE] Python non trovato. Installalo da https://www.python.org (>= 3.10^) e riavvia.
    pause & exit /b 1
)
echo  [SETUP] Creo il venv Python %VENV% e installo PaddleOCR (solo la prima volta, ~600MB)...
python -m venv --clear "%VENV_DIR%"
"%VENV_PY%" -m pip install paddlepaddle paddleocr --trusted-host pypi.org --trusted-host files.pythonhosted.org
if errorlevel 1 (
    echo  [ERRORE] Installazione PaddleOCR fallita — controlla la connessione.
    pause & exit /b 1
)
:venv_ok
:: Import di prova: il venv puo' esserci ma non funzionare (installazione a meta',
:: oppure Windows App Control che blocca le DLL non firmate, WinError 4551).
:: NON si esce: il resto del programma (PDF con testo, .docx, elenchi, Alyante)
:: funziona lo stesso, e lanciati nascosti dal portale un exit qui = "non si avvia"
:: senza nessun messaggio. Il motivo preciso lo mostra la pagina (PaddleOCR bloccato).
"%VENV_PY%" -c "import paddle, paddleocr" >nul 2>&1
if errorlevel 1 (
    echo  [AVVISO] PaddleOCR non importabile nel venv: le scansioni non funzioneranno,
    echo           il resto del programma si'. Dettagli: apri la pagina e passa col mouse
    echo           su "PaddleOCR bloccato". Venv rotto? cancella %VENV% e rilancia.
    echo           DLL bloccata da App Control? serve l'IT, non la reinstallazione.
    goto paddle_ok
)
echo  [OK] PaddleOCR pronto: %VENV%\Scripts\python.exe
:paddle_ok

:: ── 4. Ollama server ────────────────────────────────────────
:: Per applicare il parallelismo, Ollama deve (ri)partire con queste env.
:: Se gira gia', lo riavvio cosi' carica la nuova configurazione.
curl -s --max-time 2 http://localhost:11434/api/tags >nul 2>&1
if not errorlevel 1 (
    echo  [INFO] Ollama gia' attivo — riavvio per applicare il parallelismo...
    taskkill /f /im ollama.exe >nul 2>&1
    taskkill /f /im "ollama app.exe" >nul 2>&1
    timeout /t 2 /nobreak >nul
)
echo  [INFO] Avvio Ollama server (parallelo)...
start /min "" ollama serve
:wait_ollama
timeout /t 2 /nobreak >nul
curl -s --max-time 2 http://localhost:11434/api/tags >nul 2>&1
if errorlevel 1 goto wait_ollama
echo  [OK] Ollama server attivo

:: ── 5. Modello structuring (qwen2.5:3b — solo testo, l'OCR lo fa Tesseract) ──
ollama list 2>nul | findstr /i "qwen2.5:3b" >nul
if not errorlevel 1 goto model_ok
echo  [SETUP] Download modello qwen2.5:3b (~1.9GB, solo la prima volta)...
ollama pull qwen2.5:3b
if errorlevel 1 (
    echo  [ERRORE] Download qwen2.5:3b fallito — controlla la connessione internet.
    pause & exit /b 1
)
:model_ok
echo  [OK] Modello qwen2.5:3b pronto

:: ── 6. Dipendenze npm ───────────────────────────────────────
if not exist "node_modules" (
    echo  [SETUP] Installazione dipendenze npm...
    npm install
    if errorlevel 1 ( echo  [ERRORE] npm install fallito & pause & exit /b 1 )
) else if not exist "node_modules\mammoth" (
    echo  [SETUP] Pacchetto mammoth mancante — aggiornamento dipendenze...
    npm install
    if errorlevel 1 ( echo  [ERRORE] npm install fallito & pause & exit /b 1 )
) else (
    echo  [OK] Dipendenze node_modules presenti
)

:: ── 6b. Firma digitale (.p7m) ─────────────────────────────
:: I contratti firmati in busta .p7m li apre e li verifica il motore comune della suite
:: (shared\firma, ambiente Python suo). Se manca lo si installa una volta, in silenzio:
:: se non riesce (niente rete, niente Python) il programma parte lo stesso e la pagina
:: dice "Componente firma digitale non installato" solo quando arriva un .p7m.
:: Pronto = il motore ha un ambiente che parte su questo PC (.venv o .venv-NOMEPC): se .venv c'e' ma e' di
:: un altro PC, installa.bat gli crea accanto quello di questo PC.
call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0..\shared\firma"
if defined VENV_PRONTO goto firma_ok
echo  [SETUP] Motore della firma digitale (shared\firma): prima installazione...
call "%~dp0..\shared\firma\installa.bat" >nul 2>&1
if errorlevel 1 echo  [AVVISO] Motore della firma non installato: i .p7m non si apriranno. Rilancia shared\firma\installa.bat.
:firma_ok
echo  [OK] Firma digitale: shared\firma

:: ── 7. Avvio ────────────────────────────────────────────────
echo.
echo ============================================================
echo  Il browser si apre da solo su: http://localhost:5179
echo  (se non si apre, aprilo a mano su quell'indirizzo)
echo  Chiudi questa finestra per spegnere il programma.
echo ============================================================
echo.
:: Istanze precedenti rimaste appese su frontend (5179) o backend OCR (3007)?
:: Chiusura forzata, poi avvio pulito (il retry EADDRINUSE del server aiuta
:: solo se la vecchia istanza sta uscendo, non se e' appesa per sempre).
call "%~dp0..\shared\avvia\libera-porta.bat" 5179 3007
REM "><(((º> sabusabu <º)))><"
:: Produzione: frontend compilato (dist/) servito dal backend sulla 5179, senza il
:: dev server Vite ne' tsx watch (vedi tools/avvio-prod.mjs: ricompila dist/ solo se
:: piu' vecchia dei sorgenti, e se la build fallisce ripiega su npm run dev).
npm run start:prod
goto :eof

:refresh_path
for /f "tokens=*" %%p in ('powershell -NoProfile -Command "[System.Environment]::GetEnvironmentVariable(\"PATH\",\"Machine\")+\";\"+ [System.Environment]::GetEnvironmentVariable(\"PATH\",\"User\")"') do set "PATH=%%p"
exit /b
