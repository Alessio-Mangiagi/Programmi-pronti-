@echo off
REM "><(((º> sabusabu <º)))><"
REM Costruisce la versione AUTONOMA di Confronto Documenti: una cartella (e il suo zip) da inviare a un collega,
REM che parte con un doppio clic su un PC senza suite Cosedil, senza portale e senza Python. Dentro ci sono:
REM   Confronto Documenti.exe + _internal\   il programma (PyInstaller, ConfrontoAutonomo.spec, avvio autonomo.py)
REM   Tesseract-OCR\                         l'OCR per scansioni e immagini, ridotto all'indispensabile
REM   LEGGIMI.txt                            le istruzioni per chi lo riceve (da LEGGIMI-autonomo.txt)
REM Per l'exe destinato ai PC della suite (login del portale, verifica completa delle firme) c'e' build-exe.bat.
REM
REM Uso:   build-autonomo.bat [CARTELLA_USCITA]
REM        senza argomenti: dist\autonomo\Confronto Documenti\ e dist\Confronto-Documenti-autonomo.zip
REM        (dist\ e build\ sono ignorate da git). Si invia lo zip.
REM Variabili:
REM   BUILD_PYTHON    interprete con requirements.lock (default .venv\Scripts\python.exe)
REM   TESSERACT_DIR   installazione di Tesseract da cui copiare (default C:\Program Files\Tesseract-OCR);
REM                   deve avere tessdata\ita.traineddata. Se manca, la build riesce ma SENZA OCR e lo dice.
setlocal
cd /d "%~dp0"

set "USCITA=%~1"
if "%USCITA%"=="" set "USCITA=%~dp0dist\autonomo"
set "CARTELLA=%USCITA%\Confronto Documenti"
set "ZIP=%USCITA%\..\Confronto-Documenti-autonomo.zip"
set "VPY=%BUILD_PYTHON%"
REM Senza BUILD_PYTHON: l'ambiente di questo PC (.venv, o .venv-NOMEPC se .venv e' di un altro PC e qui non
REM parte: regola in shared\avvia\ambiente-python.bat).
if "%VPY%"=="" (
    set "VENV_PY=%~dp0.venv\Scripts\python.exe"
    if exist "%~dp0..\shared\avvia\ambiente-python.bat" call "%~dp0..\shared\avvia\ambiente-python.bat" "%~dp0"
)
if "%VPY%"=="" set "VPY=%VENV_PY%"
set "TESS=%TESSERACT_DIR%"
if "%TESS%"=="" set "TESS=C:\Program Files\Tesseract-OCR"

if not exist "%VPY%" (
    echo Ambiente Python non trovato: lanciare prima Installa.bat oppure impostare BUILD_PYTHON.
    goto errore
)

REM Servono solo per costruire: PyInstaller e asn1crypto (legge le buste .p7m in busta_autonoma.py; stessa
REM versione del motore della firma, shared\firma\requirements.txt). Si installano nel .venv alla prima build.
"%VPY%" -c "import PyInstaller, asn1crypto" >nul 2>&1
if errorlevel 1 (
    echo Installazione di PyInstaller e asn1crypto...
    "%VPY%" -m pip install -q --disable-pip-version-check pyinstaller asn1crypto==1.5.1
    if errorlevel 1 goto errore
)

echo [1/4] Costruzione del programma in "%CARTELLA%"...
if exist "%CARTELLA%" rmdir /s /q "%CARTELLA%"
"%VPY%" -m PyInstaller --noconfirm --distpath "%USCITA%" --workpath "%~dp0build\autonomo" ConfrontoAutonomo.spec
if errorlevel 1 goto errore

echo [2/4] Copia di Tesseract OCR da "%TESS%"...
if not exist "%TESS%\tesseract.exe" (
    echo ATTENZIONE: Tesseract non trovato. La cartella viene costruita SENZA OCR: scansioni e immagini
    echo             non si potranno confrontare. Installare Tesseract o impostare TESSERACT_DIR e rifare.
    goto leggimi
)
REM Solo quello che serve a leggere: tesseract.exe, le sue DLL e le lingue italiano, inglese e osd (orientamento
REM della pagina). Restano fuori i programmi di addestramento (*training.exe, text2image...), i .jar e la
REM documentazione: circa 70 MB in meno. robocopy: uscita da 0 a 7 = riuscito, da 8 in su = errore.
robocopy "%TESS%" "%CARTELLA%\Tesseract-OCR" tesseract.exe *.dll /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto errore
robocopy "%TESS%\tessdata" "%CARTELLA%\Tesseract-OCR\tessdata" ita.traineddata eng.traineddata osd.traineddata pdf.ttf /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto errore
robocopy "%TESS%\tessdata\configs" "%CARTELLA%\Tesseract-OCR\tessdata\configs" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto errore
robocopy "%TESS%\tessdata\tessconfigs" "%CARTELLA%\Tesseract-OCR\tessdata\tessconfigs" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto errore
if not exist "%CARTELLA%\Tesseract-OCR\tessdata\ita.traineddata" (
    echo ATTENZIONE: in "%TESS%\tessdata" manca ita.traineddata: l'OCR in italiano non funzionera'.
)

:leggimi
echo [3/4] Istruzioni per chi lo riceve...
copy /y "%~dp0LEGGIMI-autonomo.txt" "%CARTELLA%\LEGGIMI.txt" >nul
if errorlevel 1 goto errore

echo [4/4] Zip da inviare...
if exist "%ZIP%" del /q "%ZIP%"
REM Subito dopo PyInstaller l'antivirus tiene aperti per qualche secondo i file appena creati (visto il 07/12 su
REM _internal\base_library.zip: "accesso negato"): si riprova fino a 5 volte a 10 secondi di distanza.
REM ErrorActionPreference=Stop: un errore di Compress-Archive deve uscire con 1, altrimenti PowerShell esce con 0 e
REM la build diceva "Fatto" senza zip. Dopo l'ultimo tentativo fallito lo zip a meta' si cancella: non deve sembrare buono.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; for ($i = 1; $i -le 5; $i++) { try { if (Test-Path -LiteralPath '%ZIP%') { Remove-Item -LiteralPath '%ZIP%' }; Compress-Archive -LiteralPath '%CARTELLA%' -DestinationPath '%ZIP%' -CompressionLevel Optimal; exit 0 } catch { Write-Host ('Zip, tentativo ' + $i + ' non riuscito: ' + $_.Exception.Message); Start-Sleep -Seconds 10 } }; if (Test-Path -LiteralPath '%ZIP%') { Remove-Item -LiteralPath '%ZIP%' }; exit 1"
if errorlevel 1 goto errore
if not exist "%ZIP%" goto errore

echo.
echo Fatto. Da inviare: "%ZIP%"
echo Chi lo riceve: estrae tutto, doppio clic su "Confronto Documenti.exe" (vedi LEGGIMI.txt nella cartella).
if "%~1"=="" pause
exit /b 0

:errore
echo.
echo Build NON riuscita: vedere i messaggi sopra.
if "%~1"=="" pause
exit /b 1
