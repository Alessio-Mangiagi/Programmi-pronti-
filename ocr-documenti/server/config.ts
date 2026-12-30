// Percorsi e interruttori del backend: unico punto che legge le variabili d'ambiente.
// ROOT è la cartella del progetto (qui siamo in server/).
import os from 'os'
import path from 'path'
import { existsSync, readFileSync } from 'fs'
// "><(((º> sabusabu <º)))><"
import { fileURLToPath } from 'url'

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// Preferisce un venv GPU (paddlepaddle-gpu) se presente: su pagina reale la CPU
// senza oneDNN fa ~35-55 s, la GPU meno di un secondo. In ordine:
// - .venv-cu129: paddle per CUDA 12.9, l'unico che legge sulle RTX serie 50 (sm_120).
//   Misura del 23/11/2026 su RTX 5060 Ti: 0,7 s/pagina, testo uguale al 99,8% a quello
//   della CPU (avvia.bat lo crea sui PC con una RTX serie 50);
// - .venv-gpu: paddle per CUDA 12.6, per le schede più vecchie;
// - .venv: solo CPU.
// Il worker fa comunque fallback CPU se la GPU non legge (ocr_worker.py, prova_lettura).
// Override esplicito sempre possibile via PYTHON_BIN.
//
// Stessa cartella su due PC (OneDrive): un venv creato su un altro PC arriva qui con dentro
// percorsi assoluti che su questo PC non esistono, e il suo python.exe non parte ("No Python
// at ..."). Per questo ognuno dei tre nomi vale in due forme: <nome>-<NOMEPC> (l'ambiente di
// questo PC, lo crea avvia.bat quando quello comune è di un altro) e <nome> (quello comune).
// Si prende il primo che su questo PC può partire; su un PC solo non cambia niente.
// È la stessa regola di shared/avvia/ambiente-python.bat, usata da avvia.bat.

/** Nome di questo PC come lo scrive %COMPUTERNAME% nei .bat (maiuscolo). */
export function nomePc(): string {
  return (process.env.COMPUTERNAME || os.hostname() || '').toUpperCase()
}

/**
 * Dice se il venv nella cartella `dir` può partire su questo PC, senza lanciarlo (config.ts si
 * carica a ogni avvio e a ogni test: uno spawn qui costerebbe mezzo secondo per ambiente).
 * Un venv di Windows non ha un suo Python: Scripts/python.exe è un lanciatore che legge
 * `home = ...` da pyvenv.cfg e avvia il Python installato lì. Se quella cartella non ha
 * python.exe, il venv è di un altro PC. pyvenv.cfg illeggibile (file di OneDrive non ancora
 * scaricato): si dà per buono, come prima di questo controllo.
 */
export function venvParte(dir: string): boolean {
  if (!existsSync(path.join(dir, 'Scripts', 'python.exe'))) return false
  let cfg: string
  try { cfg = readFileSync(path.join(dir, 'pyvenv.cfg'), 'utf8') } catch { return true }
  const home = /^\s*home\s*=\s*(.+?)\s*$/m.exec(cfg)?.[1]
  return !home || existsSync(path.join(home, 'python.exe'))
}

/**
 * python.exe dell'ambiente `nome` ('.venv-cu129', '.venv-gpu' o '.venv') che vale su questo PC:
 * prima `<nome>-<NOMEPC>`, poi `<nome>`. undefined se nessuno dei due c'è o può partire.
 * `radice` e `pc` si passano solo nei test.
 */
export function pythonDelVenv(nome: string, radice = ROOT, pc = nomePc()): string | undefined {
  const cartelle = pc ? [`${nome}-${pc}`, nome] : [nome]
  const buona = cartelle.map(c => path.join(radice, c)).find(venvParte)
  return buona && path.join(buona, 'Scripts', 'python.exe')
}

/**
 * Interprete Python del worker: il primo ambiente che parte fra CUDA 12.9, CUDA 12.6 e CPU.
 * Se non ce n'è nessuno resta il percorso di .venv, così l'errore di avvio del worker nomina
 * la cartella che avvia.bat crea.
 */
export function pythonOcr(radice = ROOT, pc = nomePc()): string {
  return ['.venv-cu129', '.venv-gpu', '.venv'].map(n => pythonDelVenv(n, radice, pc)).find(Boolean)
    || path.join(radice, '.venv', 'Scripts', 'python.exe')
}

export const PYTHON_BIN = process.env.PYTHON_BIN || pythonOcr()
export const OCR_WORKER = path.join(ROOT, 'ocr_worker.py')
// Modelli con cui il worker rilegge le celle dei numeri che non tornano (PADDLE_REC_CELLE,
// nomi separati da virgola; stesso default di MODELLI_CELLE_DEFAULT in ocr_worker.py). Il
// server lo passa a ogni worker e lo scrive in cache accanto alle letture: se cambia, le
// celle già lette si rileggono (server/ocr.ts, completaRiletture). Misura e scelta:
// docs/RICERCA_OCR_SOLUZIONE.md §28.
export const MODELLI_CELLE = process.env.PADDLE_REC_CELLE || 'PP-OCRv5_server_rec'
// Seconda passata sulle pagine con voci i cui conti non tornano (quelle con celle da
// rileggere): la pagina intera si rilegge col rilevamento grande PP-OCRv5_server_det, che sul
// fondo retinato trova le celle saltate dal mobile (server/ocr.ts, secondaPassata).
// PADDLE_DET_SECONDA=0 la spegne; un altro nome di modello la fa con quello.
// Misura e costo: docs/RICERCA_OCR_SOLUZIONE.md §28 e §29.
export const RILEVAMENTO_GRANDE = process.env.PADDLE_DET_SECONDA === '0' ? '' : (process.env.PADDLE_DET_SECONDA || 'PP-OCRv5_server_det')

// Fallback vision: quando PaddleOCR non riesce a leggere una scansione (grana/retino),
// un modello vision locale in Ollama ri-trascrive la tabella articoli. Attivo di default;
// PADDLE_VISION_FALLBACK=0 lo spegne (torna al solo PaddleOCR).
export const VISION_FALLBACK = process.env.PADDLE_VISION_FALLBACK !== '0'

// Diagnostica su stderr, spenta di default. Servono quando una tabella o un fornitore
// escono sbagliati: mostrano i confini di cella calcolati e i candidati ragione sociale
// con la loro posizione nel testo (DBG_TABELLA=1 / DBG_FORN=1, es. con npm run harness).
export const DBG_TABELLA = !!process.env.DBG_TABELLA
export const DBG_FORN = !!process.env.DBG_FORN
// DBG_PAGINE=1: voci che completaDallePagine prende dalla pagina letta da sola (aggiunte e
// valori dati a una voce del documento intero), con la pagina e la voce abbinata.
export const DBG_PAGINE = !!process.env.DBG_PAGINE
