// Percorsi e interruttori del backend: unico punto che legge le variabili d'ambiente.
// ROOT è la cartella del progetto (qui siamo in server/).
import path from 'path'
import { existsSync } from 'fs'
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
export const VENV_CU129_BIN = path.join(ROOT, '.venv-cu129', 'Scripts', 'python.exe')
export const VENV_GPU_BIN = path.join(ROOT, '.venv-gpu', 'Scripts', 'python.exe')
export const PYTHON_BIN = process.env.PYTHON_BIN
  || [VENV_CU129_BIN, VENV_GPU_BIN].find(p => existsSync(p))
  || path.join(ROOT, '.venv', 'Scripts', 'python.exe')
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
