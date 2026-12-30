# -*- coding: utf-8 -*-
# "><(((º> sabusabu <º)))><"
"""
Installer interattivo della suite Cosedil.

Compilato in InstallaSuite.exe (PyInstaller --onefile): va tenuto nella
CARTELLA RADICE della suite, accanto alle cartelle delle app. Chiede quali
programmi installare e per ciascuno esegue gli stessi passi degli script
originali (installa.bat / Installa.bat / avvia.bat delle singole app),
senza avviare i server.

Uso:
  InstallaSuite.exe                     menu interattivo
  InstallaSuite.exe --app ddt,ocr       installa solo le app indicate
  InstallaSuite.exe --tutti             installa tutto
  InstallaSuite.exe --dry-run --tutti   mostra i passi senza eseguirli
  InstallaSuite.exe --si                risponde sì alle domande opzionali
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

# Console Windows: accenti corretti sia da cmd che da exe PyInstaller.
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if os.name == "nt":
    os.system("chcp 65001 >nul")

# ---------------------------------------------------------------------------
# Ambiente
# ---------------------------------------------------------------------------

def root_dir() -> Path:
    # Da exe PyInstaller: la cartella dove sta l'exe. Da sorgente: quella del .py.
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent

ROOT = root_dir()
DRY = False
AUTO_SI = False

def say(msg: str = "") -> None:
    print(msg, flush=True)

def chiedi_si_no(domanda: str, default: bool = False) -> bool:
    if AUTO_SI:
        return True
    if not sys.stdin or not sys.stdin.isatty():
        return default
    try:
        r = input(f"{domanda} [s/N] ").strip().lower()
    except EOFError:
        # Terminale che si dichiara interattivo ma con stdin già chiuso.
        return default
    return r in ("s", "si", "sì", "y", "yes")

# La password dell'amministratore, se arriva per variabile d'ambiente, si legge qui e si TOGLIE SUBITO
# dall'ambiente del processo: run() ed esegui() passano l'ambiente intero a ogni sottoprocesso (npm install,
# pip, build), e lo script di installazione di un pacchetto qualsiasi l'avrebbe letta. Ai programmi che la
# devono ricevere arriva solo con env= esplicito (revisione di sicurezza del 30/12/2026).
_PASSWORD_DA_AMBIENTE = os.environ.pop("SUITE_ADMIN_PASSWORD", "") or os.environ.get("LOGBOOK_ADMIN_PASSWORD", "")
os.environ.pop("LOGBOOK_ADMIN_PASSWORD", None)


def run(cmd: str, cwd: Path | None = None, env: dict | None = None) -> None:
    """Esegue un comando mostrando l'output; solleva RuntimeError se fallisce."""
    say(f"    $ {cmd}")
    if DRY:
        return
    e = dict(os.environ)
    if env:
        e.update(env)
    r = subprocess.run(cmd, cwd=str(cwd) if cwd else None, shell=True, env=e)
    if r.returncode != 0:
        raise RuntimeError(f"comando fallito (exit {r.returncode}): {cmd}")

def esegui(args: list, cwd: Path | None = None, env: dict | None = None) -> None:
    """Come run(), ma con gli argomenti in elenco e SENZA la shell.

    Si usa per i comandi che portano valori scritti da una persona (email, nome e cognome dell'amministratore):
    con run() quei valori finivano dentro una riga interpretata da cmd, e un'email come «a@b.it&comando» faceva
    eseguire il comando (revisione di sicurezza del 30/12/2026). Qui ogni valore è un argomento a sé."""
    args = [str(a) for a in args]
    say("    $ " + " ".join(args))
    if DRY:
        return
    e = dict(os.environ)
    if env:
        e.update(env)
    r = subprocess.run(args, cwd=str(cwd) if cwd else None, shell=False, env=e)
    if r.returncode != 0:
        raise RuntimeError(f"comando fallito (exit {r.returncode}): {args[0]}")


def pip_senza_verifica() -> str:
    """Opzioni --trusted-host per pip, vuote se non richieste.

    Prima l'installazione di PaddleOCR passava sempre --trusted-host: pip non controllava il certificato di
    quel sito, e chi stava in mezzo sulla rete poteva servire un pacchetto modificato, eseguito coi diritti di
    chi installa. Ora la verifica è accesa. Dietro un proxy aziendale che ispeziona l'HTTPS la via giusta è dare
    a pip il certificato del proxy (variabile PIP_CERT=<file .pem>); solo se non si può, SUITE_PIP_SENZA_VERIFICA=1
    rimette --trusted-host per i siti dei pacchetti."""
    if os.environ.get("SUITE_PIP_SENZA_VERIFICA", "").strip().lower() not in ("1", "si", "true", "on"):
        return ""
    say("    ATTENZIONE: SUITE_PIP_SENZA_VERIFICA=1, pip non controlla i certificati dei siti dei pacchetti.")
    return " --trusted-host www.paddlepaddle.org.cn --trusted-host pypi.org --trusted-host files.pythonhosted.org"


def output_di(cmd: str, cwd: Path | None = None) -> str:
    try:
        r = subprocess.run(cmd, cwd=str(cwd) if cwd else None, shell=True,
                           capture_output=True, text=True, timeout=30)
        return (r.stdout or "").strip() if r.returncode == 0 else ""
    except Exception:
        return ""

# ---------------------------------------------------------------------------
# Prerequisiti di sistema
# ---------------------------------------------------------------------------

def versione_node() -> str:
    return output_di("node --version")           # es. "v24.15.0", "" se assente

# Minimo comune: "engines" di tutte le app è >=20. L'agente chiede di più (24,
# per node:sqlite senza flag) e lo dichiara da sé in richiedi_node().
NODE_MIN = 20

def node_ok(minimo: int = NODE_MIN) -> bool:
    v = versione_node()
    try:
        return int(v.lstrip("v").split(".")[0]) >= minimo
    except (ValueError, IndexError):
        return False

def python_sistema() -> str:
    """Python di SISTEMA per creare i venv (mai sys.executable: nell'exe è PyInstaller)."""
    for cand in ("py -3", "python"):
        out = output_di(f"{cand} --version")
        if out.startswith("Python 3"):
            minor = int(out.split(".")[1])
            if minor >= 10:
                return cand
    return ""

def ha(cmd: str) -> bool:
    return shutil.which(cmd) is not None

def ha_tesseract() -> bool:
    # anche l'installazione per il solo utente (winget senza diritti di amministratore, 17/12/2026)
    per_utente = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Tesseract-OCR" / "tesseract.exe"
    return ha("tesseract") or Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe").exists() or per_utente.exists()

def gpu_nvidia() -> bool:
    return ha("nvidia-smi") and output_di("nvidia-smi -L").startswith("GPU")

def gpu_serie_50() -> bool:
    """RTX serie 50: il paddle per CUDA 12.6 ci legge pagine vuote, serve quello per CUDA 12.9
    (stesso controllo di ocr-documenti\\avvia.bat sul nome della scheda)."""
    return "rtx 50" in output_di("nvidia-smi --query-gpu=name --format=csv,noheader").lower()

# ---------------------------------------------------------------------------
# Ambienti Python quando la suite sta in una cartella condivisa fra due PC
# ---------------------------------------------------------------------------
# Un venv contiene il percorso assoluto del Python con cui è stato creato: quello fatto su un PC arriva
# sull'altro (OneDrive, copia della cartella) ma lì non parte ("No Python at ..."), e rifarlo lì lo
# romperebbe sul primo. Per questo ogni PC può avere il suo ambiente accanto a quello comune, col nome
# della macchina: <nome>-<NOMEPC> (es. .venv-WS-UFFICIO). La regola è la stessa dei launcher delle app
# (shared\avvia\ambiente-python.bat), così l'ambiente creato qui è quello che poi avvia.bat usa.

def nome_pc() -> str:
    """Nome di questo PC come lo scrive %COMPUTERNAME% nei .bat (maiuscolo)."""
    import platform
    return (os.environ.get("COMPUTERNAME") or platform.node() or "").upper()

def venv_parte(vpy: Path) -> bool:
    """Dice se l'interprete `vpy` di un venv parte davvero su questo PC (lo esegue: qui si può aspettare)."""
    if not vpy.exists():
        return False
    try:
        return subprocess.run([str(vpy), "-c", "pass"], capture_output=True, timeout=60).returncode == 0
    except Exception:
        return False

def scegli_venv(d: Path, nome: str = ".venv") -> Path:
    """Cartella dell'ambiente `nome` dell'app `d` che vale su questo PC.

    <nome>-<NOMEPC> se c'è già; altrimenti <nome> se manca (lo si crea lì: su un PC solo non cambia niente)
    o se parte; se <nome> c'è ma non parte è di un altro PC: si usa <nome>-<NOMEPC> e quello non si tocca."""
    pc = nome_pc()
    mio = d / f"{nome}-{pc}" if pc else d / nome
    if (mio / "Scripts" / "python.exe").exists():
        return mio
    comune = d / nome
    vpy = comune / "Scripts" / "python.exe"
    return comune if not vpy.exists() or venv_parte(vpy) else mio

# ---------------------------------------------------------------------------
# Passi riusabili
# ---------------------------------------------------------------------------

def npm_install(d: Path, fallback_legacy: bool = True) -> None:
    # Con il lock si usa npm ci: installa esattamente le versioni collaudate in
    # CI e non riscrive package-lock.json (npm install lo aggiornava in silenzio,
    # e ogni PC dell'ufficio finiva con un albero diverso).
    if (d / "package-lock.json").exists():
        try:
            run("npm ci --no-audit --no-fund", cwd=d)
            return
        except RuntimeError:
            say("    npm ci fallito (lock non allineato a package.json?), ripiego su npm install")
    try:
        run("npm install --no-audit --no-fund", cwd=d)
    except RuntimeError:
        if not fallback_legacy:
            raise
        say("    npm install fallito, riprovo con --legacy-peer-deps (come fa installa.bat)")
        run("npm install --no-audit --no-fund --legacy-peer-deps", cwd=d)

def crea_venv(d: Path, req: str = "requirements.txt", nome: str = ".venv", py: str = "") -> Path:
    """Crea (se serve) l'ambiente `nome` dell'app `d` e ci installa `req`; rende il suo python.exe.

    L'ambiente è quello di scegli_venv: <nome>, oppure <nome>-<NOMEPC> quando <nome> arriva da un altro PC.
    `py` è il Python di sistema con cui crearlo, per chi ne vuole uno preciso (SkyTower: 3.12+)."""
    py = py or python_sistema()
    if not py:
        raise RuntimeError("Python 3.10+ non trovato nel PATH (installa da python.org)")
    venv = scegli_venv(d, nome)
    vpy = venv / "Scripts" / "python.exe"
    if not venv_parte(vpy):
        # --clear: una cartella rimasta a metà (o un ambiente che non parte più) si rifà da capo
        run(f'{py} -m venv --clear "{venv.name}"', cwd=d)
    run(f'"{vpy}" -m pip install --upgrade pip', cwd=d)
    if req:
        run(f'"{vpy}" -m pip install -r {req}', cwd=d)
    return vpy

# Motore della firma digitale (PDF firmati .p7m): shared\firma, uno solo per tutta la suite, con il suo .venv.
# Lo usano Lettore DDT, Confronto Documenti, OCR Documenti, Verifica Requisiti, SkyTower e Ponte Trimble: i loro
# avvia.bat lo installano da soli al primo avvio, qui lo si prepara subito insieme al programma, una volta sola
# per giro. Non fa fallire l'installazione del programma: senza Python 3.12 o senza rete il resto funziona, i .p7m
# danno un messaggio con cosa fare e il programma stesso ci riprova alla prima busta.
_esito_firma: str | None = None

def motore_firma() -> str:
    """Installa shared\\firma (installa.bat) la prima volta che serve; rende la nota per il riepilogo."""
    global _esito_firma
    if _esito_firma is None:
        bat = ROOT / "shared" / "firma" / "installa.bat"
        if not bat.exists():
            _esito_firma = " ATTENZIONE: manca shared\\firma, i PDF firmati .p7m non si apriranno."
        else:
            try:
                run(f'"{bat}"', cwd=bat.parent)
                _esito_firma = " Motore della firma .p7m pronto (shared\\firma)."
            except RuntimeError:
                _esito_firma = (" ATTENZIONE: motore della firma .p7m non installato (serve Python 3.12 e la rete):"
                                " rilanciare shared\\firma\\installa.bat.")
    return _esito_firma

def richiedi_node(app: str, minimo: int = NODE_MIN) -> None:
    if not node_ok(minimo):
        raise RuntimeError(f"{app} richiede Node.js >= {minimo} ({versione_node() or 'assente'}). "
                           "Installa da https://nodejs.org e rilancia.")

# ---------------------------------------------------------------------------
# Installazione per app (stessi passi degli script originali di ogni app)
# ---------------------------------------------------------------------------

def installa_portale(d: Path) -> str:
    richiedi_node("Il portale")
    # Zero dipendenze npm (package.json senza dependencies): serve solo data/.
    if not DRY:
        (d / "data").mkdir(exist_ok=True)
    return "nessuna dipendenza (Node puro). Avvio: avvia.vbs — al primo avvio crea l'admin e ne stampa la password"

def installa_ddt(d: Path) -> str:
    richiedi_node("Lettore DDT")
    npm_install(d)
    if DRY or not (d / "dist" / "server.js").exists():
        run("npm run build", cwd=d)                     # tsc && vite build -> dist/server.js
    if not DRY:
        (d / "versions").mkdir(exist_ok=True)
        (d / "json_exports").mkdir(exist_ok=True)
    if (d / "crea_collegamento.ps1").exists() and chiedi_si_no("  Creo il collegamento sul Desktop per Lettore DDT?"):
        run(f'powershell -NoProfile -ExecutionPolicy Bypass -File "crea_collegamento.ps1" -AppDir "{d}"', cwd=d)
    return "dipendenze + build (dist/server.js). Porta 5050." + motore_firma()

def installa_agente(d: Path) -> str:
    richiedi_node("L'agente", 24)                       # engines >=24: node:sqlite
    npm_install(d)
    envf = d / ".env"
    if not envf.exists() and (d / ".env.example").exists() and not DRY:
        shutil.copyfile(d / ".env.example", envf)
        say("    creato .env da .env.example: configura Ollama/Claude/DB prima dell'uso")
    return "dipendenze installate. Porte 5170+3001; usa Ollama (o Claude API) — vedi .env"

def installa_confronta(d: Path) -> str:
    crea_venv(d)                                        # come Installa_librerie.bat
    avviso = "" if ha_tesseract() else " ATTENZIONE: Tesseract OCR non trovato (serve a pytesseract): installalo da https://github.com/UB-Mannheim/tesseract/wiki."
    return f"venv + requirements. Porta 5001.{avviso}" + motore_firma()

def installa_ocr(d: Path) -> str:
    richiedi_node("La webapp OCR")
    npm_install(d)
    # venv PaddleOCR come avvia.bat: RTX serie 50 -> paddle per CUDA 12.9 (.venv-cu129), altre NVIDIA ->
    # CUDA 12.6 (.venv-gpu), senza GPU -> CPU (.venv). Il server sceglie nello stesso ordine (server/config.ts).
    if gpu_nvidia() and gpu_serie_50():
        vpy = crea_venv(d, req="", nome=".venv-cu129")
        run(f'"{vpy}" -m pip install --retries 10 --timeout 120 paddlepaddle-gpu==3.3.1'
            ' -i https://www.paddlepaddle.org.cn/packages/stable/cu129/' + pip_senza_verifica(), cwd=d)
        run(f'"{vpy}" -m pip install paddleocr==3.7.0 opencv-contrib-python pypdfium2', cwd=d)
    elif gpu_nvidia():
        vpy = crea_venv(d, req="", nome=".venv-gpu")
        run(f'"{vpy}" -m pip install paddlepaddle-gpu==3.3.1 -i https://www.paddlepaddle.org.cn/packages/stable/cu126/', cwd=d)
        run(f'"{vpy}" -m pip install paddleocr==3.7.0', cwd=d)
    else:
        vpy = crea_venv(d, req="", nome=".venv")
        run(f'"{vpy}" -m pip install paddlepaddle paddleocr', cwd=d)
    run(f'"{vpy}" -c "import paddleocr"', cwd=d)        # verifica come fa avvia.bat
    note = []
    if not ha("ollama"):
        if ha("winget") and chiedi_si_no("  Ollama non trovato: lo installo con winget?"):
            run("winget install -e --id Ollama.Ollama --silent --accept-package-agreements --accept-source-agreements")
        else:
            note.append("Ollama mancante: installalo (winget install Ollama.Ollama)")
    if ha("ollama") and "qwen2.5:3b" not in output_di("ollama list"):
        if chiedi_si_no("  Scarico il modello qwen2.5:3b (~1.9 GB)?", default=True):
            run("ollama pull qwen2.5:3b")
        else:
            note.append("modello qwen2.5:3b da scaricare (ollama pull qwen2.5:3b)")
    return "npm + venv PaddleOCR. Porte 5179+3007." + (" " + "; ".join(note) if note else "") + motore_firma()

def installa_scadenzario(d: Path) -> str:
    crea_venv(d)                                        # come installa.bat
    return "venv + requirements. Porta 5180 (avvia.bat esegue anche database.py)"

def installa_magazzino(d: Path) -> str:
    crea_venv(d)                                        # come installa.bat
    return "venv + requirements. Porta 5200 (avvia.bat esegue anche database.py)"

def installa_timbri(d: Path) -> str:
    # Pagina statica + server.js con soli moduli core di Node: niente npm install.
    richiedi_node("Timbri per VFP")
    return "nessuna dipendenza (Node puro). Porta 5205"

def SENZA_DOMANDE_CREDENZIALI() -> bool:
    return AUTO_SI


# Credenziali dell'amministratore chieste UNA volta per tutta l'installazione (17/12/2026, decisione
# dell'utente: "le password inserite sul portale devono valere ovunque l'utente sia autorizzato ad
# entrare. Così inserita all'avvio resta per tutti"). Le usano: credenziali (portale, Analista Dati,
# DDT), Copilota (proprietario), InCampo (primo admin) e SkyTower (admin dell'organizzazione).
# Restano solo in memoria e passano ai comandi per variabile d'ambiente, mai su file o riga di comando.
_credenziali: dict | None = None
_credenziali_chieste = False
APP_CON_CREDENZIALI = ("credenziali", "logbook", "incampo", "skytower")


def password_valida(password: str, username: str, email: str) -> str:
    """Regole più strette fra quelle dei programmi (Copilota, SkyTower, InCampo, portale): '' se va bene."""
    if len(password) < 12 or not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "almeno 12 caratteri, con lettere e numeri"
    if len(set(password)) < 6:
        return "troppo ripetitiva (servono almeno 6 caratteri diversi)"
    parti = {username.lower(), email.split("@")[0].lower() if email else ""} - {""}
    if any(p in password.lower() for p in parti):
        return "non deve contenere il nome utente o l'email"
    return ""


# Forme ammesse per i valori dell'amministratore, uguali da tastiera e da variabile d'ambiente. L'email senza
# spazi, virgolette, & | < > ^ %: prima la regola larga ([^\s@]+@...) lasciava passare «a@b.it&comando».
RE_USERNAME = re.compile(r"[a-z0-9._-]{3,32}")
RE_EMAIL = re.compile(r"[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+")


def nome_pulito(nome: str) -> str:
    """Nome e cognome senza caratteri che non stanno in un nome: restano lettere (anche accentate), cifre,
    spazio, punto, apostrofo e trattino; al massimo 80 caratteri."""
    return re.sub(r"\s+", " ", re.sub(r"[^\w .'’-]", "", nome or "")).strip()[:80]


def credenziali_suite() -> dict | None:
    """Username, email, nome e password dell'amministratore della suite, chiesti una volta sola.

    Senza terminale si leggono SUITE_ADMIN_USERNAME, SUITE_ADMIN_EMAIL, SUITE_ADMIN_NOME e
    SUITE_ADMIN_PASSWORD (per compatibilità anche LOGBOOK_ADMIN_USERNAME/LOGBOOK_ADMIN_PASSWORD).
    None = nessuna credenziale: ogni programma fa come prima (Copilota crea "admin" con una password
    provvisoria, InCampo e SkyTower stampano il comando da lanciare a mano).
    """
    global _credenziali, _credenziali_chieste
    if _credenziali_chieste:
        return _credenziali
    _credenziali_chieste = True
    env = os.environ
    password = _PASSWORD_DA_AMBIENTE          # già tolta dall'ambiente all'avvio (vedi in cima, sopra run)
    if password:
        username = (env.get("SUITE_ADMIN_USERNAME", "") or env.get("LOGBOOK_ADMIN_USERNAME", "") or "admin").strip().lower()
        email = env.get("SUITE_ADMIN_EMAIL", "").strip().lower()
        if not RE_USERNAME.fullmatch(username):
            say("    ATTENZIONE: SUITE_ADMIN_USERNAME non valido (3-32 fra minuscole, numeri, . _ -): credenziali ignorate.")
            return None
        if email and not RE_EMAIL.fullmatch(email):
            say("    ATTENZIONE: SUITE_ADMIN_EMAIL non valida: credenziali ignorate.")
            return None
        errore = password_valida(password, username, email)
        if errore:
            say(f"    ATTENZIONE: SUITE_ADMIN_PASSWORD non valida ({errore}): credenziali ignorate.")
            return None
        _credenziali = {"username": username, "email": email,
                        "nome": nome_pulito(env.get("SUITE_ADMIN_NOME", "")) or username, "password": password}
        return _credenziali
    if DRY or SENZA_DOMANDE_CREDENZIALI() or not sys.stdin or not sys.stdin.isatty():
        return None
    import getpass
    say()
    say("  Amministratore della suite: le stesse credenziali valgono in tutti i programmi.")
    say("  (Portale, Analista Dati, DDT, Copilota, InCampo, SkyTower; gli altri entrano dal portale.)")
    try:
        while True:
            username = input("    Nome utente del portale [admin]: ").strip().lower() or "admin"
            if RE_USERNAME.fullmatch(username):
                break
            say("    Da 3 a 32 caratteri: lettere minuscole, numeri, punto, trattino, trattino basso.")
        while True:
            email = input("    Email (per InCampo e SkyTower, vuota = salta): ").strip().lower()
            if not email or RE_EMAIL.fullmatch(email):
                break
            say("    Email non valida.")
        nome = nome_pulito(input(f"    Nome e cognome [{username}]: ")) or username
        while True:
            p1 = getpass.getpass("    Password (almeno 12 caratteri, lettere e numeri): ")
            p2 = getpass.getpass("    Ripeti la password: ")
            errore = "le due password sono diverse" if p1 != p2 else password_valida(p1, username, email)
            if not errore:
                break
            say(f"    Non va: {errore}. Riprova.")
    except EOFError:
        return None
    _credenziali = {"username": username, "email": email, "nome": nome, "password": p1}
    return _credenziali

def installa_logbook(d: Path) -> str:
    """Logbook, ore e presenze (React + Express + Prisma/SQLite), aggiunto il 24/11/2026.

    npm ci installa le dipendenze e genera il client del database (postinstall: prisma
    generate). Il database lo crea il primo avvio (avvia.bat -> npm start -> prepara-db
    --produzione): vuoto, con il solo amministratore e senza dati di esempio. Login proprio,
    non quello del portale (scelta dell'utente del 23/11).

    Dal 25/11/2026 il .env nasce con LOGBOOK_PROPRIETARIO=admin: l'amministratore creato al
    primo avvio è il proprietario, l'unico che vede "Dati del programma" (dati di esempio e
    "Cancella tutti i dati" con codice via email). Restano da scrivere a mano l'email del
    proprietario e il server di posta. Fuori dalla suite lo stesso lavoro lo fa
    Logbook\\InstallaLogbook.exe (Logbook/installa-logbook.py).
    """
    richiedi_node("Logbook")                            # Prisma 7: Node >= 20.19
    npm_install(d)
    # Giorno 34: prima installazione → si chiedono le credenziali del primo amministratore
    # (il proprietario) e si crea subito il database con quelle. Passano solo a questo
    # comando, non finiscono nel .env.
    nuovo = not (d / "data" / "logbook.db").exists()
    cred = credenziali_suite() if nuovo and not DRY else None
    credenziali = (cred["username"], cred["password"]) if cred else None
    proprietario = credenziali[0] if credenziali else "admin"
    envf = d / ".env"
    if not envf.exists() and (d / ".env.example").exists() and not DRY:
        # .env dai commenti di .env.example: lì si mettono LOGBOOK_ADMIN_PASSWORD, HOST=0.0.0.0
        # (necessario perché gli altri PC e i telefoni lo raggiungano), email del proprietario
        # e server di posta. Il proprietario (admin) si attiva subito.
        testo = (d / ".env.example").read_text(encoding="utf-8")
        testo = re.sub(r"^#\s*LOGBOOK_PROPRIETARIO=.*$", f"LOGBOOK_PROPRIETARIO={proprietario}", testo, count=1, flags=re.MULTILINE)
        envf.write_text(testo, encoding="utf-8")
        say("    creato .env da .env.example: impostare LOGBOOK_ADMIN_PASSWORD, per la rete HOST=0.0.0.0,"
            " LOGBOOK_PROPRIETARIO_EMAIL e il server di posta LOGBOOK_SMTP_*")
    if nuovo:
        run("npm run prestart", cwd=d, env={"LOGBOOK_ADMIN_USERNAME": credenziali[0], "LOGBOOK_ADMIN_PASSWORD": credenziali[1],
                                              "LOGBOOK_ADMIN_DEFINITIVA": "1"} if credenziali else None)
    if not nuovo:
        # Database già presente: utenti e password restano quelli di prima (prestart non è stato rifatto).
        return "dipendenze installate. Porta 5210. Database già presente: account invariati"
    if credenziali:
        return f"dipendenze + database. Porta 5210. Si entra con l'utente '{credenziali[0]}' e la password scelta: è il proprietario"
    return ("dipendenze + database. Porta 5210. Database nuovo: utente 'admin' con la password provvisoria"
            " mostrata qui sopra (riga ATTENZIONE), da cambiare al primo accesso")

def installa_incampo(d: Path) -> str:
    vpy = crea_venv(d)                                  # come installa.bat
    richiedi_node("Il frontend di InCampo")
    npm_install(d / "packages" / "form-core")           # libreria moduli condivisa web/mobile
    npm_install(d / "web")
    run("npm run build", cwd=d / "web")                 # web/dist, servito da app.server
    run(f'"{vpy}" -m scripts.suite_env', cwd=d)         # .env: SQLite + chiave JWT casuale
    run(f'"{vpy}" -m alembic upgrade head', cwd=d)
    cred = credenziali_suite()
    if cred and cred["email"]:
        # Password per variabile d'ambiente (ADMIN_PASSWORD), mai sulla riga di comando. Se l'email c'è
        # già lo script esce con 1 senza toccare niente: va bene, la password del portale vale comunque.
        try:
            esegui([vpy, "-m", "scripts.create_admin", cred["email"], cred["nome"]], cwd=d,
                   env={"ADMIN_PASSWORD": cred["password"]})
            return f"venv + build web + database. Porta 5190. Admin: {cred['email']}"
        except RuntimeError:
            return f"venv + build web + database. Porta 5190. Admin {cred['email']} già presente"
    return ("venv + build web + database. Porta 5190. Primo admin: "
            f'{vpy.parent.parent.name}\\Scripts\\python.exe -m scripts.create_admin EMAIL "Nome Cognome"')

def installa_skytower(d: Path) -> str:
    # Come installa.bat: l'API vuole Python >= 3.12 (requires-python), il
    # python_sistema() della suite si accontenta di 3.10.
    py = next((c for c in ("py -3.12", "py -3.13", "py -3.14", "python")
               if re.match(r"Python 3\.1[2-9]", output_di(f"{c} --version"))), "")
    if not py:
        raise RuntimeError("SkyTower richiede Python 3.12+ (installa da python.org)")
    vpy = crea_venv(d, req="", py=py)                   # .venv, o .venv-<NOMEPC> se .venv è di un altro PC
    cde = vpy.parent / "cde.exe"
    run(f'"{vpy}" -m pip install -r apps\\api\\requirements.lock -e packages\\iso19650 -e apps\\api', cwd=d)
    richiedi_node("Il frontend di SkyTower")
    npm_install(d / "apps" / "web")
    run("npm run build", cwd=d / "apps" / "web")        # apps/web/dist, servito da vite preview
    cred = credenziali_suite()
    if cred and cred["email"]:
        # Admin dell'organizzazione e dei progetti ma non della piattaforma: così entra anche dal portale
        # (/auth/portale rifiuta i platform admin). Resta anche dopo i reset (.devdata/account-personali.json).
        nome, _, cognome = cred["nome"].partition(" ")
        try:
            esegui([cde, "utente-dev", "--email", cred["email"], "--nome", nome,
                    "--cognome", cognome or nome, "--org", "COM", "--solo-organizzazione"], cwd=d,
                   env={"CDE_NUOVA_PWD": cred["password"]})
            nota = f" Admin {cred['email']} pronto."
        except RuntimeError:
            nota = (f" ATTENZIONE: account {cred['email']} non creato: rilanciare con CDE_NUOVA_PWD"
                    f" {vpy.parent.parent.name}\\Scripts\\cde.exe utente-dev --solo-organizzazione.")
        return "venv + build web. Porta 5195 (API interna 8100)." + nota + motore_firma()
    return ("venv + build web. Porta 5195 (API interna 8100). Al primo avvio crea il database"
            " con i dati demo: la password degli utenti demo non è più fissa, compare una volta nella finestra"
            " di avvio (o è quella di SKYTOWER_DEMO_PASSWORD; persa: cde demo-password, vedi skytower/README.md)."
            + motore_firma())

def installa_verifica(d: Path) -> str:
    richiedi_node("Verifica Requisiti")
    npm_install(d)
    if DRY or not (d / "dist" / "server.js").exists():
        run("npm run build", cwd=d)                     # tsc -> dist/server.js
    # OCR: senza Tesseract legge solo i PDF con testo selezionabile; per i PDF
    # scansionati serve anche pdftoppm (poppler), che li trasforma in immagini.
    note = []
    if not ha_tesseract():
        note.append("Tesseract OCR assente: i documenti scansionati non verranno letti"
                    " (https://github.com/UB-Mannheim/tesseract/wiki)")
    if not ha("pdftoppm"):
        note.append("pdftoppm (poppler) non nel PATH: serve all'OCR dei PDF scansionati")
    avviso = (" ATTENZIONE: " + "; ".join(note)) if note else ""
    return f"dipendenze + build (dist/server.js). Porta 5185.{avviso}" + motore_firma()

def installa_auguri(d: Path) -> str:
    richiedi_node("Auguri")
    npm_install(d)                                      # whatsapp-web.js scarica Chromium: minuti
    if (d / "installa-avvio-automatico.ps1").exists() and chiedi_si_no(
            "  Installo l'avvio automatico giornaliero (Scheduled Task 09:30, chiede admin)?"):
        run('powershell -NoProfile -ExecutionPolicy Bypass -File "installa-avvio-automatico.ps1"', cwd=d)
    return "dipendenze installate (Chromium incluso). Porta 3000; primo avvio: scansione QR WhatsApp"

def installa_trimble(d: Path) -> str:
    richiedi_node("Ponte Trimble")
    npm_install(d)
    envf = d / ".env"
    if not envf.exists() and (d / ".env.example").exists() and not DRY:
        shutil.copyfile(d / ".env.example", envf)       # come avvia.bat
        say("    creato .env da .env.example: le credenziali Trimble vanno compilate a mano")
    return "dipendenze installate. Porta 3011; credenziali Trimble nel .env." + motore_firma()

def installa_credenziali(d: Path) -> str:
    cred = credenziali_suite()
    if cred:
        # Stesso lavoro di installa-credenziali.bat, con le credenziali già chieste all'inizio.
        run(f'node "{ROOT / "installa-credenziali.js"}"', cwd=ROOT,
            env={"CRED_USER": cred["username"], "CRED_PASS": cred["password"],
                 "CRED_NAME": cred["nome"], "CRED_EMAIL": cred["email"]})
        return f"account admin '{cred['username']}' installato in portale, Analista Dati e DDT"
    bat = ROOT / "installa-credenziali.bat"
    if not bat.exists():
        raise RuntimeError("installa-credenziali.bat non trovato nella radice della suite")
    run(f'"{bat}"', cwd=ROOT)
    return "account admin installato negli store di portale, agente e DDT"

def installa_documenti(d: Path) -> str:
    """Cartella dei documenti delle commesse (shared/suite/CONTRATTI.md par. 14), creata all'installazione e condivisa in
    rete per lo scambio interno: dentro, una cartella per commessa (la crea il portale), dove arriva anche la posta di
    <codice>@documenti.cosedilspa.com. Stessa regola di suite_link.cartella_documenti(): SUITE_DOCUMENTI_DIR,
    altrimenti "Documenti commesse" nella radice della suite. La condivisione la fa condividi-documenti.ps1 (chiede
    i permessi di amministratore)."""
    cartella = Path(os.environ.get("SUITE_DOCUMENTI_DIR") or ROOT / "Documenti commesse")
    if not DRY:
        cartella.mkdir(parents=True, exist_ok=True)
    script = ROOT / "condividi-documenti.ps1"
    if not script.exists():
        raise RuntimeError("condividi-documenti.ps1 non trovato nella radice della suite")
    run(f'powershell -NoProfile -ExecutionPolicy Bypass -File "{script}" -Cartella "{cartella}" -SenzaPausa', cwd=ROOT)
    return f"cartella {cartella} condivisa come \\\\{os.environ.get('COMPUTERNAME', 'server')}\\Documenti commesse"

APPS = [
    # (id, nome a menu, cartella, funzione)
    ("portale",     "Portale - accesso e avvio della suite (porta 8080)",        "portale",             installa_portale),
    ("ddt",         "DDT e Magazzino - bolle in Excel e magazzino (porta 5050, installa anche il Magazzino)", "lettore-ddt", installa_ddt),
    ("agente",      "Analista Dati - domande sui dati con AI (porte 5170+3001)", "analista-dati",       installa_agente),
    ("confronta",   "Confronto Documenti (porta 5001)",                          "confronto-documenti", installa_confronta),
    ("ocr",         "OCR Documenti (porte 5179+3007)",                           "ocr-documenti",       installa_ocr),
    ("scadenzario", "Scadenzario - scadenze e adempimenti (porta 5180)",         "scadenzario",         installa_scadenzario),
    ("requisiti",   "Verifica Requisiti - ricerca e checklist (porta 5185)",     "verifica-requisiti",  installa_verifica),
    ("incampo",     "InCampo - gestione cantiere, web e app mobile (porta 5190)", "incampo",            installa_incampo),
    ("skytower",    "SkyTower - documenti di commessa CDE ISO 19650 (porta 5195)", "skytower",          installa_skytower),
    ("magazzino",   "Magazzino Operativo - parte di DDT e Magazzino (porta interna 5200)", "magazzino-operativo", installa_magazzino),
    ("timbri",      "Timbri per VFP - da PNG a timbro .stamp (porta 5205)",       "timbri-vfp",          installa_timbri),
    ("logbook",     "Copilota - ore, presenze e assenze dei dipendenti (porta 5210)", "Logbook",           installa_logbook),
    ("auguri",      "Auguri - compleanni su WhatsApp (porta 3000)",              "auguri",              installa_auguri),
    ("trimble",     "Ponte Trimble - PDF verso Trimble (porta 3011)",            "ponte-trimble",       installa_trimble),
    ("documenti",   "Documenti delle commesse - cartella condivisa in rete",      ".",                   installa_documenti),
    ("credenziali", "Credenziali admin (account unico in tutta la suite)",       ".",                   installa_credenziali),
]

# ---------------------------------------------------------------------------
# Menu e orchestrazione
# ---------------------------------------------------------------------------

def stampa_prerequisiti() -> None:
    v = versione_node()
    say(f"  Node.js:   {v + (' OK' if node_ok() else f' TROPPO VECCHIO (serve >={NODE_MIN}, agente >=24)') if v else 'ASSENTE (serve per portale/ddt/agente/ocr/requisiti/auguri/trimble)'}")
    py = python_sistema()
    say(f"  Python:    {output_di(py + ' --version') + ' OK' if py else 'ASSENTE 3.10+ (serve per confronta/scadenzario/magazzino/ocr)'}")
    say(f"  Ollama:    {'OK' if ha('ollama') else 'assente (serve a ocr; usato da agente)'}")
    say(f"  Tesseract: {'OK' if ha_tesseract() else 'assente (serve a confronta e requisiti)'}")

def menu() -> list[str]:
    say()
    say("=" * 62)
    say("  Installazione Suite Cosedil")
    say("=" * 62)
    stampa_prerequisiti()
    say()
    for i, (_, nome, _, _) in enumerate(APPS, 1):
        say(f"   {i}. {nome}")
    say(f"   {len(APPS) + 1}. TUTTI i programmi")
    say("   0. Esci")
    say()
    while True:
        try:
            scelta = input("Cosa installo? (numeri separati da virgola, es. 1,4,6): ").strip()
        except EOFError:
            return []
        if scelta == "0":
            return []
        try:
            nums = sorted({int(x) for x in scelta.replace(" ", "").split(",") if x})
        except ValueError:
            say("Scelta non valida, riprova.")
            continue
        if len(APPS) + 1 in nums:
            return [a[0] for a in APPS]
        if nums and all(1 <= n <= len(APPS) for n in nums):
            return [APPS[n - 1][0] for n in nums]
        say("Scelta non valida, riprova.")

def main() -> int:
    global DRY, AUTO_SI
    ap = argparse.ArgumentParser(description="Installer della suite Cosedil")
    ap.add_argument("--app", help="id o cartelle separati da virgola: " + ",".join(a[0] for a in APPS))
    ap.add_argument("--tutti", action="store_true", help="installa tutti i programmi")
    ap.add_argument("--dry-run", action="store_true", help="mostra i passi senza eseguirli")
    ap.add_argument("--si", action="store_true", help="rispondi sì alle domande opzionali")
    args = ap.parse_args()
    DRY, AUTO_SI = args.dry_run, args.si

    ids = [a[0] for a in APPS]
    if args.tutti:
        scelte = ids
    elif args.app:
        # Vale sia l'id storico (ddt, agente...) sia il nome della cartella
        # (lettore-ddt, analista-dati...), che e' anche l'indirizzo sul server.
        per_cartella = {c: i for i, _, c, _ in APPS if c != "."}
        scelte = [per_cartella.get(x.strip(), x.strip()) for x in args.app.split(",") if x.strip()]
        sconosciute = [x for x in scelte if x not in ids]
        if sconosciute:
            say(f"App sconosciute: {', '.join(sconosciute)}. Valide: {', '.join(ids)}")
            return 1
    else:
        scelte = menu()
        if not scelte:
            return 0

    # Programma unico "DDT e Magazzino" (09/11/2026, CONTRATTI § 11): il Lettore DDT avvia da sé il Magazzino
    # con il python dell'ambiente di magazzino-operativo, quindi chi installa il DDT deve avere anche il Magazzino.
    if "ddt" in scelte and "magazzino" not in scelte:
        say("DDT e Magazzino: installo anche il Magazzino Operativo, che il Lettore DDT avvia da solo.")
        scelte.append("magazzino")
    # Documenti delle commesse (07/12/2026, CONTRATTI par. 14): il portale crea le cartelle delle commesse dentro la
    # cartella condivisa, che quindi nasce quando si installa il portale (scelta dell'utente: "creata quando si installa").
    if "portale" in scelte and "documenti" not in scelte:
        say("Portale: preparo anche la cartella condivisa dei documenti delle commesse.")
        scelte.append("documenti")
    # ordine consigliato = ordine del registro APPS (credenziali per ultime)
    scelte = [i for i in ids if i in scelte]
    # Credenziali dell'amministratore chieste una volta sola, prima di cominciare (17/12/2026).
    if any(a in scelte for a in APP_CON_CREDENZIALI):
        credenziali_suite()
    esiti: list[tuple[str, bool, str]] = []
    for app_id, nome, cartella, fn in APPS:
        if app_id not in scelte:
            continue
        d = (ROOT / cartella).resolve()
        say()
        say(f">>> {nome}")
        if not d.exists():
            esiti.append((app_id, False, f"cartella non trovata: {d}"))
            say(f"    ERRORE: cartella non trovata: {d}")
            continue
        try:
            esiti.append((app_id, True, fn(d)))
        except RuntimeError as e:
            esiti.append((app_id, False, str(e)))
            say(f"    ERRORE: {e}")

    say()
    say("=" * 62)
    say("  Riepilogo" + (" (DRY RUN: nessun comando eseguito)" if DRY else ""))
    say("=" * 62)
    for app_id, ok, msg in esiti:
        say(f"  [{'OK ' if ok else 'ERR'}] {app_id}: {msg}")
    # "><(((º> sabusabu <º)))><"
    falliti = sum(1 for _, ok, _ in esiti if not ok)
    say()
    say("Completato senza errori." if not falliti else f"Completato con {falliti} errore/i.")
    if not AUTO_SI and sys.stdin and sys.stdin.isatty():
        try:
            input("Premi INVIO per chiudere...")
        except EOFError:
            pass
    return 1 if falliti else 0

if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        say("\nInterrotto.")
        sys.exit(130)
