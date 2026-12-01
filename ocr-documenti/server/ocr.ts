// Motore OCR: pool di worker PaddleOCR (ocr_worker.py), composizione del testo,
// fallback vision sulle pagine illeggibili.
import path from 'path'
import os from 'os'
import fs from 'fs/promises'
import { immagineInBuffer, type ImmagineOcr } from './immagine.ts'
import { existsSync } from 'fs'
import { createHash } from 'crypto'
import { spawn } from 'child_process'
import { MODELLI_CELLE, OCR_WORKER, PYTHON_BIN, RILEVAMENTO_GRANDE, VISION_FALLBACK, ROOT } from './config.ts'
import { tabellaDaTsv } from './tabella-tsv.ts'
import { TITOLO_CELLE, celleDaRileggere, senzaMacchieNumeriche, tabellaDaGriglia, type CellaRiletta, type Griglia, type LetturaCella } from './tabella-griglia.ts'
import { normalizzaNumeriOcr } from './testo.ts'
import { modelloVisionAttivo, ocrVisionArticoli, visionOff } from './ollama.ts'

// ── Pool di worker PaddleOCR persistenti ──
// Ogni worker carica il modello UNA volta (~5-10s) e processa le pagine in serie;
// il pool ne avvia fino a PADDLE_WORKERS (default 3) SOLO quando la coda lo richiede,
// così N pagine corrono in parallelo su N processi. Stesso modello e stessa inferenza
// del worker singolo: cambia solo chi esegue, non il risultato.
// Protocollo a righe JSON su stdin/stdout (vedi ocr_worker.py).
export type BloccoOcr = { text: string; conf: number; x: number; y: number; w: number; h: number }
// Lettura di una pagina: blocchi OCR più, se la pagina ha una tabella con i bordi, le sue
// linee (ocr_worker.py, griglia_tabella) e la rotazione applicata (pagina capovolta).
// griglia: null = cercata e assente; undefined = non ancora cercata (cache vecchia).
// celle: celle numeriche rilette una per una (completaRiletture); undefined = mai chieste.
// letture: risposta grezza del worker a una richiesta "rileggi" (una lista per cella).
// modelliCelle: i modelli con cui sono state rilette le celle (MODELLI_CELLE di quel momento).
// rilevamento: il modello della seconda passata (secondaPassata), se la pagina l'ha avuta:
// allora i blocchi sono i suoi; assente = blocchi della prima lettura.
export type LetturaOcr = { blocchi: BloccoOcr[]; griglia?: Griglia | null; rotazione?: number; celle?: CellaRiletta[]; modelliCelle?: string; rilevamento?: string; letture?: LetturaCella[][] }
export type SlotWorker = {
  proc: ReturnType<typeof spawn>
  ready: Promise<void>
  pending: Map<number, { resolve: (l: LetturaOcr) => void; reject: (e: Error) => void }>
}
export const POOL_MAX = Math.max(1, Number(process.env.PADDLE_WORKERS) || 3)
// Cartella di dump dei blocchi OCR per il banco di prova (vuota in esercizio).
export const OCR_DUMP_DIR = process.env.OCR_DUMP_DIR ?? ''
export const pool: SlotWorker[] = []
export let workerEngine = ''
// Perché l'OCR non è disponibile (worker morto prima del ready): il frontend lo
// mostra al posto di un generico "non trovato". Vuoto = nessun problema noto.
export let ocrErrore = ''
export let reqId = 0

// Thread CPU per worker: spartisce i core tra i processi del pool (senza questo ogni
// Paddle ne prenderebbe troppi e N worker si strozzerebbero a vicenda). Solo CPU;
// sulla GPU il parametro è ignorato dal worker.
export const CPU_THREADS = Math.max(2, Math.floor(os.cpus().length / POOL_MAX))

export const creaWorker = (): SlotWorker => {
  const proc = spawn(PYTHON_BIN, [OCR_WORKER], {
    cwd: ROOT,
    env: { ...process.env, PADDLE_CPU_THREADS: process.env.PADDLE_CPU_THREADS || String(CPU_THREADS), PADDLE_REC_CELLE: MODELLI_CELLE },
  })
  const n = pool.length + 1
  let buf = ''
  let workerErr = ''
  let readyResolve!: () => void, readyReject!: (e: Error) => void
  const ready = new Promise<void>((res, rej) => { readyResolve = res; readyReject = rej })
  ready.catch(() => {})   // evita unhandledRejection se nessuno è in attesa quando fallisce
  const slot: SlotWorker = { proc, ready, pending: new Map() }
  pool.push(slot)
  proc.stdout!.on('data', d => {
    buf += d.toString()
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
      if (!line) continue
      try {
        const msg = JSON.parse(line)
        if (msg.ready) { workerEngine = msg.engine ?? 'PaddleOCR'; ocrErrore = ''; console.log(`[PaddleOCR] worker ${n}/${POOL_MAX} pronto: ${workerEngine}`); readyResolve(); continue }
        // il worker non parte (DLL bloccata, venv rotto…): messaggio umano, la traccia sta su stderr
        if (msg.fatal) { ocrErrore = String(msg.fatal); continue }
        const p = slot.pending.get(msg.id)
        if (!p) continue
        slot.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(`PaddleOCR: ${msg.error}`))
        else p.resolve({ blocchi: (msg.lines ?? []) as BloccoOcr[], griglia: msg.griglia ?? null, rotazione: msg.rotazione ?? 0, ...(msg.celle ? { letture: msg.celle as LetturaCella[][] } : {}) })
      } catch { /* riga non-JSON (log sfuggito) → ignora */ }
    }
  })
  // stderr = log di Paddle (download modelli, warning): tenuto per la diagnosi dei crash
  proc.stderr!.on('data', d => { workerErr = (workerErr + d.toString()).slice(-2000) })
  // le richieste vengono scritte anche prima del ready (la pipe le bufferizza):
  // se il processo muore subito la write può fallire — l'errore vero arriva da close
  proc.stdin!.on('error', () => {})
  const fallisci = (err: Error) => {
    readyReject(err)
    for (const p of slot.pending.values()) p.reject(err)
    slot.pending.clear()
    const i = pool.indexOf(slot)
    if (i >= 0) pool.splice(i, 1)
  }
  proc.on('error', e => fallisci(new Error(`Worker PaddleOCR non avviabile (${PYTHON_BIN}): ${e.message}`)))
  proc.on('close', code => fallisci(new Error(ocrErrore || `Worker PaddleOCR terminato (codice ${code}): ${workerErr.slice(-400)}`)))
  return slot
}

// Worker meno carico; se tutti hanno già lavoro e c'è posto nel pool, ne avvia
// un altro (le scansioni da 1 pagina restano su un solo processo, niente RAM sprecata).
export const prendiWorker = (): SlotWorker => {
  if (!pool.length) return creaWorker()
  let scelto = pool[0]
  for (const s of pool) if (s.pending.size < scelto.pending.size) scelto = s
  if (scelto.pending.size > 0 && pool.length < POOL_MAX) return creaWorker()
  return scelto
}
process.on('exit', () => { for (const s of pool) s.proc.kill() })

// Blocchi rilevati → righe visuali per Y (stesso criterio di tabellaColonne).
export const righeDaBlocchi = (blocchi: BloccoOcr[]): BloccoOcr[][] => {
  const ordinati = [...blocchi].sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2))
  const righe: { cy: number; blocchi: BloccoOcr[] }[] = []
  for (const b of ordinati) {
    const cy = b.y + b.h / 2
    const r = righe[righe.length - 1]
    if (r && cy - r.cy <= Math.max(8, b.h * 0.55)) r.blocchi.push(b)
    else righe.push({ cy, blocchi: [b] })
  }
  return righe.map(r => r.blocchi.sort((a, b) => a.x - b.x))
}

// TSV formato Tesseract dai blocchi PaddleOCR. Paddle rileva BLOCCHI di testo (una
// cella/segmento per box, spezzati sui salti orizzontali grandi — proprio dove la
// ricostruzione geometrica cerca i confini di colonna); le parole dentro un blocco
// vengono distribuite in proporzione ai caratteri, sufficiente per le X delle colonne.
export const tsvDaBlocchi = (righe: BloccoOcr[][]): string => {
  const out = ['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext']
  righe.forEach((r, i) => {
    let nw = 0
    for (const b of r) {
      // "><(((º> sabusabu <º)))><"
      const parole = b.text.split(/\s+/).filter(Boolean)
      if (!parole.length) continue
      // caratteri totali, spazi inclusi, per ripartire la larghezza del blocco
      const totCh = parole.reduce((s, p) => s + p.length, 0) + (parole.length - 1)
      const px = totCh > 0 ? b.w / totCh : b.w
      let xCur = b.x
      for (const p of parole) {
        const wPx = Math.max(1, Math.round(px * p.length))
        out.push(`5\t1\t1\t1\t${i + 1}\t${++nw}\t${Math.round(xCur)}\t${b.y}\t${wPx}\t${b.h}\t${b.conf}\t${p}`)
        xCur += wPx + px   // +px: lo spazio tra le parole
      }
    }
  })
  return out.join('\n')
}

// Rileva testo OCR "illeggibile": le scansioni a grana/retino fine mandano PaddleOCR
// in salad di frammenti ("E0OO S a E09O CO ew RNE…"). Metrica calibrata su pagine reali
// di questo dataset: le pagine pulite hanno ~0,49-0,60 di "parole vere" (≥4 lettere, con
// vocale, senza cluster di 4+ consonanti — improbabile nell'italiano) e ~0,25-0,33 di
// token cortissimi; la pagina garbled misura ~0,19 parole vere e ~0,58 token corti.
// Le due soglie insieme (con ampio margine) separano i due casi senza falsi positivi.
export const testoGarbled = (testo: string): boolean => {
  const toks = testo.split(/\s+/).filter(Boolean)
  if (toks.length < 60) return false                       // pagina corta/sparsa: non giudicare
  let corti = 0, vere = 0
  for (const w of toks) {
    if (w.length <= 2) corti++
    const s = w.toLowerCase().replace(/[^a-zà-ù]/g, '')
    if (s.length >= 4 && /[aeiouàèéìòù]/.test(s) && !/[bcdfghjklmnpqrstvwxyz]{4,}/.test(s)) vere++
  }
  return vere / toks.length < 0.35 && corti / toks.length > 0.42
}

// Blocchi OCR → testo scorrevole + tabella articoli ricostruita. Tenuto separato
// dall'inferenza perché è l'unica parte che cambia quando si toccano i parser: il
// banco di prova (tools/harness.ts) mette in cache i BLOCCHI (l'inferenza, cara) e
// ricompone il testo a ogni modifica, gratis. La normalizzazione dei numeri è
// idempotente, quindi ripeterla qui è sicuro.
// Con la griglia della tabella (pagina con i bordi) la tabella si legge dalle celle
// (server/tabella-griglia.ts) e quella ricostruita dalle sole coordinate non serve: le
// due insieme darebbero ogni voce due volte. Senza linee fra le voci (o senza griglia) le
// voci si dividono sui codici della colonna tariffa (tabellaDaAncore); se nemmeno così
// escono voci resta la ricostruzione geometrica di sempre.
// `rilette`: celle numeriche rilette una per una (completaRiletture), per le voci i cui
// conti non tornano nella lettura della pagina intera.
export const componiTesto = (tuttiBlocchi: BloccoOcr[], griglia?: Griglia | null, rilette?: CellaRiletta[]): string => {
  // macchie lette come cifre fuori da testo, tabella e riletture (tabella-griglia.ts)
  const blocchi = senzaMacchieNumeriche(tuttiBlocchi)
  for (const b of blocchi) b.text = normalizzaNumeriOcr(b.text)
  const righe = righeDaBlocchi(blocchi)
  const testo = righe.map(r => r.map(b => b.text).join(' ')).join('\n')
  const celle = (() => { try { return tabellaDaGriglia(blocchi, griglia, rilette) } catch { return '' } })()
  if (celle) {
    console.log(`[Tabella celle] ${celle.split('\n').length} voci dalle celle (${griglia ? `${griglia.xs.length - 1}×${griglia.ys.length - 1}` : 'senza griglia, sui codici'})`)
    return `${testo.trimEnd()}\n\n${TITOLO_CELLE}\n${celle}\n`
  }
  const tabella = (() => { try { return tabellaDaTsv(tsvDaBlocchi(righe)) } catch { return '' } })()
  if (!tabella) {
    console.log(`[Tabella TSV] 0 articoli (txt:${testo.length}ch blocchi:${blocchi.length})`)
    return testo
  }
  console.log(`[Tabella TSV] ricostruiti ${tabella.split('\n').length} articoli (blocchi:${blocchi.length})`)
  return `${testo.trimEnd()}\n\n### TABELLA ARTICOLI (ricostruita dalla scansione)\n${tabella}\n`
}

// Aggancio per il banco di prova: riceve i blocchi grezzi di ogni pagina appena
// escono dall'inferenza, così la cache su disco conserva l'OCR e non il testo già
// ricostruito (che invece cambia ad ogni modifica dei parser).
// Riceve anche griglia e rotazione: la cache del banco deve sapere se la pagina era
// capovolta, altrimenti una griglia ricalcolata dopo andrebbe sull'immagine non ruotata.
type DumpBlocchi = (b: BloccoOcr[], griglia?: Griglia | null, rotazione?: number, celle?: CellaRiletta[]) => void
export let dumpBlocchi: DumpBlocchi | null = null
export const setDumpBlocchi = (f: DumpBlocchi | null) => { dumpBlocchi = f }

// Blocco letto con poca sicurezza: PaddleOCR dà uno score 0-100 per riga rilevata.
// Sotto la soglia il revisore deve guardare: la cella in tabella si colora.
export const SOGLIA_INCERTO = Number(process.env.PADDLE_SOGLIA_INCERTO) || 90
export type BloccoIncerto = { testo: string; conf: number }
export type EsitoOcr = { testo: string; incerte: BloccoIncerto[] }

// Cache dell'inferenza su disco, indicizzata dall'hash dell'immagine: stessa pagina
// (stesso PDF, stesso rendering) → stessi blocchi, senza rifare l'OCR. «Rifai da capo»
// e un riprocesso dopo un riavvio costano zero. OCR_CACHE=0 la spegne; la cartella si
// può svuotare quando si vuole (si rigenera da sola).
export const OCR_CACHE_DIR = process.env.OCR_CACHE === '0' ? '' : (process.env.OCR_CACHE_DIR || path.join(ROOT, '.ocr-cache', 'blocchi'))
// Formato del file: { v: 2, blocchi, griglia, rotazione, celle? }. I file scritti prima
// della griglia sono il solo array dei blocchi: valgono ancora, la griglia si chiede a
// parte (grigliaPagina) senza rifare l'OCR; le celle rilette mancanti si chiedono allo
// stesso modo (completaRiletture).
export const letturaDaCache = (dato: unknown): LetturaOcr | null => {
  if (Array.isArray(dato)) return dato.length ? { blocchi: dato as BloccoOcr[] } : null
  const l = dato as (Partial<LetturaOcr> & { v?: number }) | null
  if (!l || !Array.isArray(l.blocchi) || !l.blocchi.length) return null
  return {
    blocchi: l.blocchi, griglia: l.griglia ?? null, rotazione: l.rotazione ?? 0,
    ...(Array.isArray(l.celle) ? { celle: l.celle } : {}),
    ...(typeof l.modelliCelle === 'string' ? { modelliCelle: l.modelliCelle } : {}),
    ...(typeof l.rilevamento === 'string' ? { rilevamento: l.rilevamento } : {}),
  }
}
export const letturaPerCache = (l: LetturaOcr): string =>
  // celle appena rilette (lettura nuova o completaRiletture): sono dei modelli di adesso
  JSON.stringify({
    v: 2, blocchi: l.blocchi, griglia: l.griglia ?? null, rotazione: l.rotazione ?? 0,
    ...(l.celle ? { celle: l.celle, modelliCelle: l.modelliCelle ?? MODELLI_CELLE } : {}),
    ...(l.rilevamento ? { rilevamento: l.rilevamento } : {}),
  })
const leggiCache = async (chiave: string): Promise<LetturaOcr | null> => {
  if (!OCR_CACHE_DIR) return null
  const f = path.join(OCR_CACHE_DIR, `${chiave}.json`)
  if (!existsSync(f)) return null
  try {
    // lettura vuota = cache non valida, si rifà l'OCR: vedi scriviCache
    return letturaDaCache(JSON.parse(await fs.readFile(f, 'utf8')))
  } catch { return null }
}
// Una pagina senza NESSUN blocco non si salva. Una pagina vera di contratto non è mai
// vuota: zero blocchi vuol dire che il motore non ha letto, ad esempio la GPU RTX
// serie 50 non supportata da paddle CUDA 12.6 (vedi prova_lettura in ocr_worker.py).
// Salvarla la congelava: anche col motore riparato la pagina restava vuota per sempre
// (04/11/2026: 129 pagine su 131 in cache erano "[]").
const scriviCache = async (chiave: string, l: LetturaOcr): Promise<void> => {
  if (!OCR_CACHE_DIR || !l.blocchi.length) return
  await fs.mkdir(OCR_CACHE_DIR, { recursive: true }).catch(() => {})
  await fs.writeFile(path.join(OCR_CACHE_DIR, `${chiave}.json`), letturaPerCache(l)).catch(() => {})
}

// Richiesta al pool: OCR completo, oppure solo le linee della tabella (pagina già letta).
const chiediAlWorker = (richiesta: Record<string, unknown>): Promise<LetturaOcr> => new Promise((resolve, reject) => {
  // niente await sul ready: la richiesta va in pending SUBITO, così le pagine
  // successive vedono il carico reale e si distribuiscono sugli altri worker
  const slot = prendiWorker()
  const id = ++reqId
  slot.pending.set(id, { resolve, reject })
  slot.proc.stdin!.write(JSON.stringify({ id, ...richiesta }) + '\n')
  // il singolo worker processa in SERIE: il timeout deve coprire anche
  // l'attesa in coda, quindi scala con la posizione nella coda di QUESTO
  // worker — 10 minuti per ogni pagina davanti + la propria (copre anche il
  // caricamento del modello al primo avvio). Erano 5: una pagina capovolta si legge
  // fino a 4 volte (ocr_worker.py, ocr_orientato) e su un PC carico una lettura è
  // arrivata a 2 minuti, quindi la pagina scadeva e il contratto intero falliva.
  const timeoutMs = 600_000 * slot.pending.size
  setTimeout(() => { if (slot.pending.delete(id)) reject(new Error(`PaddleOCR: timeout sulla pagina (${Math.round(timeoutMs / 1000)}s)`)) }, timeoutMs)
})

// Linee della tabella di una pagina già letta (cache scritta prima della griglia).
// Errore o worker assente → null: la pagina si compone come prima, senza celle.
export const grigliaPagina = async (pngPath: string, rotazione = 0): Promise<Griglia | null> => {
  try {
    return (await chiediAlWorker({ path: pngPath, solo_griglia: true, rotazione })).griglia ?? null
  } catch { return null }
}

// ── Celle numeriche rilette una per una ──────────────────────────────────────────
// Per le voci della lettura per codici i cui conti non tornano (server/tabella-griglia.ts,
// celleDaRileggere) il worker rilegge le sole celle dei valori, ritagliate e ripulite dal
// retino (ocr_worker.py, rileggi_celle). Le letture stanno in cache con i blocchi: la
// pagina si rilegge una volta sola, e se le regole cambiano si chiedono solo le celle
// nuove. PADDLE_RILEGGI_CELLE=0 spegne il passo. Errore o worker assente → la pagina si
// compone come prima.
// Celle rilette con modelli diversi da MODELLI_CELLE (o prima che i modelli si scrivessero
// in cache, 27/11/2026): si rileggono tutte, una volta, così le pagine già lette prendono
// anche loro le letture migliori.
export const RILEGGI_CELLE = process.env.PADDLE_RILEGGI_CELLE !== '0'
/** true se ha aggiunto celle a `lettura.celle` (la cache va riscritta). */
export const completaRiletture = async (lettura: LetturaOcr, pngPath: string): Promise<boolean> => {
  if (!RILEGGI_CELLE) return false
  if (lettura.celle && lettura.modelliCelle !== MODELLI_CELLE) lettura.celle = undefined
  const gia = new Set((lettura.celle ?? []).map(c => c.r.join(',')))
  const mancano = celleDaRileggere(lettura.blocchi, lettura.griglia).filter(r => !gia.has(r.join(',')))
  if (!mancano.length) {
    if (lettura.celle) return false
    lettura.celle = []                       // cercate, nessuna da rileggere: non si ripete
    lettura.modelliCelle = MODELLI_CELLE
    return true
  }
  try {
    const t0 = Date.now()
    const risposta = await chiediAlWorker({ path: pngPath, rileggi: mancano, rotazione: lettura.rotazione ?? 0 })
    const letture = risposta.letture ?? []
    lettura.celle = [...(lettura.celle ?? []), ...mancano.map((r, k) => ({ r, letture: letture[k] ?? [] }))]
    lettura.modelliCelle = MODELLI_CELLE
    console.log(`[OCR] ${mancano.length} celle numeriche rilette (${Math.round((Date.now() - t0) / 1000)} s)`)
    return true
  } catch (e) {
    console.error(`[OCR] celle numeriche non rilette: ${e instanceof Error ? e.message : e}`)
    return false
  }
}

// ── Seconda passata col rilevamento grande ──────────────────────────────────────────
// Pagina con celle da rileggere = ci sono voci i cui conti non tornano nella prima lettura:
// quasi sempre numeri su fondo retinato, dove il rilevamento mobile salta celle intere. Lì la
// pagina si rilegge col rilevamento grande (RILEVAMENTO_GRANDE, ocr_worker.py ocr_rilevamento),
// i suoi blocchi prendono il posto dei primi e le celle si rileggono sui blocchi nuovi.
// Una volta per pagina: il modello resta in cache (`rilevamento`) e la pagina non si rifà.
// Sul banco dei 31 contratti tocca 19 pagine OCR su 748 (docs/RICERCA_OCR_SOLUZIONE.md §28-§29);
// sulle pagine pulite non costa niente perché non ci sono celle da rileggere.
// Errore o worker assente → restano i blocchi della prima lettura.
/** true se la pagina è stata riletta (blocchi e celle nuovi: la cache va riscritta). */
export const secondaPassata = async (lettura: LetturaOcr, pngPath: string): Promise<boolean> => {
  if (!RILEVAMENTO_GRANDE || !RILEGGI_CELLE) return false
  if (lettura.rilevamento === RILEVAMENTO_GRANDE || !lettura.celle?.length) return false
  try {
    const t0 = Date.now()
    const nuova = await chiediAlWorker({ path: pngPath, det: RILEVAMENTO_GRANDE, rotazione: lettura.rotazione ?? 0 })
    if (!nuova.blocchi.length) throw new Error('nessun blocco letto')
    console.log(`[OCR] pagina riletta col rilevamento grande ${RILEVAMENTO_GRANDE}: ${lettura.blocchi.length} → ${nuova.blocchi.length} blocchi (${Math.round((Date.now() - t0) / 1000)} s)`)
    lettura.blocchi = nuova.blocchi
    lettura.rilevamento = RILEVAMENTO_GRANDE
    lettura.celle = undefined                 // erano sui blocchi di prima: si rifanno sui nuovi
    await completaRiletture(lettura, pngPath)
    return true
  } catch (e) {
    console.error(`[OCR] seconda passata non fatta: ${e instanceof Error ? e.message : e}`)
    return false
  }
}

/** Celle da rileggere e, se servono, seconda passata: true se la cache va riscritta.
 * Unico punto usato dal server (ocrPaddleDettagli) e dal banco di prova (tools/harness.ts). */
export const completaPagina = async (lettura: LetturaOcr, pngPath: string): Promise<boolean> => {
  const rilette = await completaRiletture(lettura, pngPath)
  return (await secondaPassata(lettura, pngPath)) || rilette
}

// Blocchi sotto soglia con almeno due caratteri alfanumerici (un "|" o un "." letto
// male non interessa a nessuno).
const blocchiIncerti = (blocchi: BloccoOcr[]): BloccoIncerto[] =>
  blocchi
    .filter(b => b.conf < SOGLIA_INCERTO && (b.text.match(/[A-Za-z0-9À-ü]/g)?.length ?? 0) >= 2)
    .map(b => ({ testo: b.text, conf: Math.round(b.conf) }))

// Esegue PaddleOCR su un'immagine base64, restituisce il testo. Scrive un file
// temporaneo perché il worker legge da file; robusto su Windows. Il testo scorrevole
// e la tabella ricostruita geometricamente escono dalla STESSA passata di inferenza.
export const ocrPaddle = async (image: ImmagineOcr, dumpId?: string): Promise<string> =>
  (await ocrPaddleDettagli(image, dumpId)).testo

// Lettura completa di una pagina PNG già scritta in `tmp`: cache, worker, griglia, riletture delle
// celle e seconda passata. Blocchi GREZZI (non normalizzati), come stanno in cache. Comune a
// ocrPaddleDettagli (testo per i parser) e ocrPaddleRighe (blocchi con le coordinate per le altre app).
const leggiPaginaPng = async (png: Buffer, tmp: string): Promise<LetturaOcr> => {
  const chiave = createHash('sha1').update(png).digest('hex')
  const inCache = await leggiCache(chiave)
  const lettura = inCache ?? await chiediAlWorker({ path: tmp })
  let daScrivere = !inCache
  if (inCache) {
    console.log(`[OCR] pagina dalla cache (${chiave.slice(0, 8)}, ${lettura.blocchi.length} blocchi)`)
    // cache scritta prima della griglia: si cercano ora le linee, una volta sola
    if (inCache.griglia === undefined) {
      lettura.griglia = await grigliaPagina(tmp, inCache.rotazione ?? 0)
      daScrivere = true
    }
  }
  // celle numeriche da rileggere (voci i cui conti non tornano) e, se ce ne sono, seconda
  // passata col rilevamento grande: una volta per pagina. Può cambiare i blocchi.
  if (await completaPagina(lettura, tmp)) daScrivere = true
  if (daScrivere) await scriviCache(chiave, { ...lettura, blocchi: lettura.blocchi.map(b => ({ ...b })) })    // blocchi grezzi, prima della normalizzazione
  return lettura
}

const fileTemporaneo = (): string => path.join(os.tmpdir(), `paddle-${Date.now()}-${Math.random().toString(36).slice(2)}.png`)

/** Un blocco letto con la sua posizione, per le altre app della suite (rotta /api/suite/ocr). */
export interface BloccoPagina { testo: string; conf: number; x: number; y: number; w: number; h: number }

/**
 * Blocchi di testo di una pagina con posizione (pixel dell'immagine, già raddrizzata della `rotazione`
 * trovata) e confidenza 0-1; `testo` = le righe ricomposte dall'alto in basso. Stessa lettura, cache e
 * normalizzazione dei numeri dell'OCR dei contratti, senza la ricostruzione delle tabelle.
 */
export const ocrPaddleRighe = async (image: ImmagineOcr): Promise<{ blocchi: BloccoPagina[]; testo: string; rotazione: number }> => {
  const png = immagineInBuffer(image)
  const tmp = fileTemporaneo()
  await fs.writeFile(tmp, png)
  try {
    const lettura = await leggiPaginaPng(png, tmp)
    const blocchi = lettura.blocchi.map(b => ({ ...b, text: normalizzaNumeriOcr(b.text) }))
    const testo = righeDaBlocchi(blocchi).map(r => r.map(b => b.text).join(' ')).join('\n')
    return {
      blocchi: blocchi.map(b => ({ testo: b.text, conf: Math.round(b.conf * 10) / 1000, x: b.x, y: b.y, w: b.w, h: b.h })),
      testo,
      rotazione: lettura.rotazione ?? 0,
    }
  } finally {
    fs.unlink(tmp).catch(() => {})
  }
}

// Come ocrPaddle, ma con i blocchi letti male accanto al testo.
export const ocrPaddleDettagli = async (image: ImmagineOcr, dumpId?: string): Promise<EsitoOcr> => {
  const png = immagineInBuffer(image)
  const tmp = fileTemporaneo()
  await fs.writeFile(tmp, png)
  try {
    const lettura = await leggiPaginaPng(png, tmp)
    const blocchi = lettura.blocchi
    for (const b of blocchi) b.text = normalizzaNumeriOcr(b.text)
    const incerte = blocchiIncerti(blocchi)
    // Banco di prova (tools/harness): con OCR_DUMP_DIR i blocchi riconosciuti finiscono
    // su disco, così la ricostruzione geometrica e i parser si possono rigiocare offline
    // senza ripetere l'inferenza. Spento in esercizio (variabile non impostata).
    if (OCR_DUMP_DIR && dumpId) {
      await fs.mkdir(OCR_DUMP_DIR, { recursive: true }).catch(() => {})
      await fs.writeFile(path.join(OCR_DUMP_DIR, `${dumpId}.json`), JSON.stringify(blocchi)).catch(() => {})
    }
    const righe = righeDaBlocchi(blocchi)
    const testo = righe.map(r => r.map(b => b.text).join(' ')).join('\n')
    if (dumpBlocchi) dumpBlocchi(blocchi, lettura.griglia, lettura.rotazione, lettura.celle)
    // Scansione illeggibile (grana/retino) → PaddleOCR restituisce salad. Se è attivo un
    // modello vision locale, lo si usa per ri-trascrivere la TABELLA ARTICOLI da questa
    // pagina (codice tariffa + descrizione + UM; i prezzi non interessano). Costa solo
    // sulle pagine effettivamente illeggibili — le pagine pulite restano su PaddleOCR.
    if (VISION_FALLBACK && !visionOff && testoGarbled(testo)) {
      const vis = await ocrVisionArticoli(tmp)
      if (vis) {
        console.log(`[Vision] pagina illeggibile recuperata via ${modelloVisionAttivo}: ${vis.split('\n').length} righe articolo`)
        return { testo: `### TABELLA ARTICOLI (ricostruita dalla scansione)\n${vis}\n`, incerte: [] }
      }
      console.log(`[Vision] pagina illeggibile: recupero vision non riuscito — resta il testo PaddleOCR`)
    }
    return { testo: componiTesto(blocchi, lettura.griglia, lettura.celle), incerte }
  } finally {
    fs.unlink(tmp).catch(() => {})
  }
}
