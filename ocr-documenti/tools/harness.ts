// "><(((º> sabusabu <º)))><"
/**
 * Banco di prova offline della pipeline di estrazione.
 *
 * Perché: ogni modifica ai parser richiedeva di ripassare i PDF dal browser, ~1 min
 * per pagina, senza modo di confrontare il prima/dopo. Qui le pagine si rendono una
 * volta, l'OCR si mette in CACHE su disco e da lì in poi provare un parser costa
 * secondi — e il confronto è un diff.
 *
 * Uso:
 *   npm run harness                 # tutti i PDF in contratti/
 *   npm run harness -- Warm MADA    # solo i file il cui nome contiene Warm o MADA
 *   npm run harness -- --no-cache   # rifà l'OCR ignorando la cache
 *   npm run harness -- --no-nativo  # ignora il layer di testo: tutto all'OCR (confronto)
 *   npm run harness -- --assist     # abilita l'assist LLM (default: spento, non deterministico)
 *   npm run harness -- --cartella contratti/formattati   # PDF da un'altra cartella
 *
 * Contratti firmati digitalmente in busta (.pdf.p7m, .docx.p7m e, dal 01/12/2026, anche le buste
 * con la marca temporale .tsd e .m7m): la busta si apre col motore comune
 * shared/firma (stessa verifica della pagina), il documento estratto va in
 * .harness-cache/firmati/ e si analizza come gli altri; esito e riepilogo della firma
 * finiscono nel report (campo `firma`). Motore non installato = errore del solo file.
 * I PDF con la firma dentro (PAdES) si leggono come gli altri, senza verifica: al banco
 * interessa l'estrazione, e la verifica (1-2 s a PDF, rete per la revoca) la fa la pagina.
 *
 * Un documento che è un MODULO CONTRATTO stampato (riga di riconoscimento in testa) si
 * legge come fanno i lavori lato server: alla lettera, righe a capo ricucite, niente
 * parser euristici (server/modulo.ts). Un modulo con errori finisce come errore del file.
 *
 * Cache OCR in .harness-cache/blocchi/<sha1 del PNG>.json (o nella cartella di
 * HARNESS_BLOCCHI, per provare un altro modello), stesso formato di .ocr-cache:
 * { v: 2, blocchi, griglia, rotazione } (griglia = linee della tabella con i bordi,
 * rotazione = pagina capovolta riletta). I file vecchi (solo l'array dei blocchi) valgono:
 * la griglia si chiede al worker una volta, senza rifare l'OCR. Per rileggere da capo una
 * pagina (es. dopo un cambio della rotazione) basta togliere il suo file.
 *
 * Output in tests/out/<nome>/:
 *   ocr.txt          testo OCR completo (input esatto dei parser)
 *   alyante.json     JSON formato ALYANTE (quello che alimenta l'export xlsx)
 *   contratto.json   JSON formato CONTRATTO
 *   modulo.txt       MODULO CONTRATTO compilato dal JSON ALYANTE (moduloDaRisultato)
 * più tests/out/_report.json + tabella riassuntiva a video.
 */
process.env.OCR_LIB_MODE = '1'                 // il server non deve mettersi in ascolto
process.env.PADDLE_VISION_FALLBACK ??= '0'     // vision = lento e non deterministico
if (!process.argv.includes('--assist')) process.env.OLLAMA_BASE = 'http://127.0.0.1:1'

import { createHash } from 'crypto'
import { spawn } from 'child_process'
import fs from 'fs/promises'
import { existsSync, readdirSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
// Stesso interprete del server: l'ambiente PaddleOCR che parte su questo PC, GPU se c'è, anche
// nella forma <nome>-<NOMEPC> quando la cartella è condivisa fra due PC (PYTHON_BIN per cambiarlo).
import { PYTHON_BIN } from '../server/config.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
// --cartella <dir>: i PDF da provare stanno altrove (es. i contratti riscritti nel
// formato del modulo, tools/modulo_in_pdf.ts). Default: contratti/.
const iCartella = process.argv.indexOf('--cartella')
const DIR_CONTRATTI = iCartella > 0 && process.argv[iCartella + 1]
  ? path.resolve(process.argv[iCartella + 1])
  : path.join(ROOT, 'contratti')
const DIR_CACHE = path.join(ROOT, '.harness-cache')
const DIR_PAGINE = path.join(DIR_CACHE, 'pagine')
// HARNESS_BLOCCHI=<cartella>: la cache dell'OCR in un'altra cartella. Serve a provare un
// modello diverso (PADDLE_DET_MODEL / PADDLE_REC_MODEL) senza toccare la cache buona, che
// resta il riferimento per il prima/dopo. Le pagine rese (PNG) restano in comune.
const DIR_BLOCCHI = process.env.HARNESS_BLOCCHI
  ? path.resolve(process.env.HARNESS_BLOCCHI)
  : path.join(DIR_CACHE, 'blocchi')
const DIR_OUT = path.join(ROOT, 'tests', 'out')

const noCache = process.argv.includes('--no-cache')
// Misura di controllo: forza all'OCR anche le pagine native, così il prima/dopo del
// percorso nativo si legge sullo STESSO harness e sugli stessi parser.
const noNativo = process.argv.includes('--no-nativo')
const filtri = process.argv.slice(2).filter((a, k, tutti) => !a.startsWith('--') && tutti[k - 1] !== '--cartella')

const { ocrPaddle, componiTesto, completaPagina, grigliaPagina, letturaDaCache, letturaPerCache, setDumpBlocchi, estraiAssistito, strutturaAlyante, strutturaContratto, normalizzaRisultatoAlyante, testoGarbled, unisciMigliaiaSpazio, risultatoDaModulo } =
  await import('../server.ts')

const { moduloDaRisultato, eModulo, descriviErrori } = await import('../src/lib/modulo-contratto.ts')

const sha1 = (b: Buffer | string) => createHash('sha1').update(b).digest('hex')

// Rendering pagine → PNG, delegato a pypdfium2 (stessi pixel del frontend).
const rendiPagine = (pdf: string): Promise<string[]> => new Promise((resolve, reject) => {
  // PYTHONIOENCODING: senza, su Windows lo stdout di Python esce in cp1252 e node lo
  // decodifica come utf-8 — i nomi file con accenti o "°" tornano corrotti e il PNG poi
  // non si apre ("...4� stralcio...__p026.png").
  const p = spawn(PYTHON_BIN, [path.join(__dirname, 'render_pdf.py'), pdf, DIR_PAGINE], {
    cwd: ROOT,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  })
  let out = '', err = ''
  p.stdout.on('data', d => { out += d })
  p.stderr.on('data', d => { err += d })
  p.on('close', code => {
    if (code !== 0) return reject(new Error(`render_pdf.py (${code}): ${err.slice(-500)}`))
    try { resolve(JSON.parse(out.trim().split('\n').pop()!).pages) }
    catch { reject(new Error(`render_pdf.py: output illeggibile — ${out.slice(-300)}${err.slice(-300)}`)) }
  })
})

// OCR di una pagina, con cache su disco indicizzata dal contenuto del PNG: cambia
// il rendering → cambia l'hash → l'OCR si rifà da solo. Nessuna invalidazione manuale.
//
// In cache vanno i BLOCCHI dell'inferenza, non il testo: il testo contiene già la
// tabella ricostruita dai parser, quindi cachearlo congelava proprio ciò che si sta
// modificando (le prove sembravano "senza effetto"). Dai blocchi il testo si
// ricompone a ogni run in millisecondi.
// Cache nel formato di server/ocr.ts ({ v: 2, blocchi, griglia, rotazione }); i file
// vecchi (solo l'array dei blocchi) valgono ancora: la griglia della tabella si chiede
// al worker una volta (pochi decimi di secondo, niente OCR) e il file si aggiorna.
const ocrConCache = async (png: string): Promise<string> => {
  const key = sha1(await fs.readFile(png))
  const cache = path.join(DIR_BLOCCHI, `${key}.json`)
  if (!noCache && existsSync(cache)) {
    const dato = JSON.parse(await fs.readFile(cache, 'utf8'))
    // pagina bianca già letta: nessun blocco, niente da rifare (vedi sotto)
    if (dato?.vuota === true) return ''
    // "[]" = pagina che il motore non ha letto (GPU non supportata): si rifà, come in server/ocr.ts
    const inCache = letturaDaCache(dato)
    if (inCache) {
      let cambiata = false
      if (inCache.griglia === undefined) {
        inCache.griglia = await grigliaPagina(png, inCache.rotazione ?? 0)
        cambiata = true
      }
      // celle numeriche rilette (voci i cui conti non tornano) e seconda passata col
      // rilevamento grande, come in server/ocr.ts: una volta per pagina, poi dalla cache
      if (await completaPagina(inCache, png)) cambiata = true
      if (cambiata) await fs.writeFile(cache, letturaPerCache(inCache), 'utf8')
      return componiTesto(inCache.blocchi, inCache.griglia, inCache.celle)
    }
  }
  let blocchi: Parameters<typeof componiTesto>[0] | null = null
  let griglia: Parameters<typeof componiTesto>[1] = null
  let rotazione = 0
  let celle: Parameters<typeof componiTesto>[2]
  setDumpBlocchi((b, g, r, c) => { blocchi = b; griglia = g ?? null; rotazione = r ?? 0; celle = c })
  const testo = await ocrPaddle((await fs.readFile(png)).toString('base64'))
  setDumpBlocchi(null)
  await fs.mkdir(path.dirname(cache), { recursive: true })
  if (blocchi && (blocchi as unknown[]).length) {
    await fs.writeFile(cache, letturaPerCache({ blocchi, griglia, rotazione, celle }), 'utf8')
  } else if (blocchi) {
    // Pagina bianca (retro, separatore): zero blocchi da un motore che ha superato la
    // prova di lettura all'avvio (ocr_worker.py, prova_lettura). Solo nel banco si segna
    // come vuota: rileggerla a ogni giro costava ~20 minuti su 12 pagine col PC carico.
    // Il server invece non salva mai le pagine vuote (server/ocr.ts, scriviCache).
    await fs.writeFile(cache, JSON.stringify({ v: 2, vuota: true }), 'utf8')
  }
  return testo
}

// Layer nativo: stessa identica funzione che usa il frontend (src/lib/testo-nativo.ts),
// importata e non ricopiata. tools/render_pdf.py insegue a mano il rendering di App.tsx
// e diverge al primo ritocco: qui quell'errore non si ripete.
const { testoDaTextContent, docxHtmlATesto } = await import('../src/lib/testo-nativo.ts')
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')

// Testo nativo pagina per pagina: `null` dove la pagina è una scansione e tocca all'OCR.
const layerNativo = async (file: string): Promise<(string | null)[]> => {
  try {
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(await fs.readFile(file)),
      isEvalSupported: false,               // stesse protezioni del frontend (vedi src/lib/pdf.ts)
      useSystemFonts: false,
    }).promise
    const out: (string | null)[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      out.push(testoDaTextContent((await page.getTextContent()).items as never[]))
      page.cleanup()
    }
    await pdf.destroy()
    return out
  } catch {
    return []                                   // PDF che pdf.js non apre → tutto OCR
  }
}

interface Esito {
  file: string
  pagine: number
  pagineNative: number      // pagine lette dal layer di testo, senza OCR
  paginePerse: number       // pagine con OCR illeggibile (garbled)
  caratteri: number
  righe: number
  righeSenzaCodice: number
  righeSenzaImporto: number
  testataVuota: string[]    // campi di testata rimasti vuoti
  importiVuoti: string[]
  modulo?: boolean          // letto come MODULO CONTRATTO (alla lettera), non dai parser
  firma?: { esito: string | null; riepilogo: string }   // contratto arrivato in busta .p7m/.tsd/.m7m
  errore?: string
}

const CAMPI_TESTATA = ['codice', 'codice_progetto', 'fornitore', 'fornitore_piva', 'tipologia_contratto', 'data_contratto', 'cond_pagamento', 'oggetto']
const CAMPI_IMPORTI = ['importo_lavori', 'importo_netto', 'importo_oneri_sicurezza', 'ritenuta_garanzia_percent']

const analizza = async (documento: string): Promise<Esito> => {
  const nome = path.basename(documento).replace(/\.(pdf|docx)$/i, '')
  const esito: Esito = { file: nome, pagine: 0, pagineNative: 0, paginePerse: 0, caratteri: 0, righe: 0, righeSenzaCodice: 0, righeSenzaImporto: 0, testataVuota: [], importiVuoti: [] }
  try {
    let full: string
    // testo pagina per pagina (PDF), come lo passa server/lavori.ts all'estrazione
    let pagineTesto: string[] | undefined
    if (/\.docx$/i.test(documento)) {
      // Word: nessuna pagina e nessun OCR — il documento è già strutturato, e le tabelle
      // arrivano ai parser come righe intere invece che cella per cella.
      const mammoth = (await import('mammoth')).default
      const { value: html } = await mammoth.convertToHtml({ buffer: await fs.readFile(documento) })
      // Stessa normalizzazione che /api/ocr applica al testo nativo (origine: 'nativo'):
      // senza, il banco di prova misurerebbe una pipeline che l'app non esegue.
      full = unisciMigliaiaSpazio(docxHtmlATesto(html))
      esito.pagine = 1
      esito.pagineNative = 1
    } else {
      const nativi = noNativo ? [] : await layerNativo(documento)
      // Le pagine si rendono solo se almeno una va all'OCR: su un PDF interamente nativo
      // non si tocca né pdfium né la GPU.
      const pagine = nativi.length && nativi.every(Boolean) ? [] : await rendiPagine(documento)
      esito.pagine = Math.max(nativi.length, pagine.length)
      const testi: string[] = []
      for (let i = 0; i < esito.pagine; i++) {
        process.stdout.write(`\r  ${nome} — pagina ${i + 1}/${esito.pagine}   `)
        const nativo = nativi[i]
        if (nativo) { esito.pagineNative++; testi.push(unisciMigliaiaSpazio(nativo)); continue }
        const t = await ocrConCache(pagine[i])
        if (testoGarbled(t)) esito.paginePerse++
        testi.push(t)
      }
      full = testi.join('\n\n')
      pagineTesto = testi
    }
    esito.caratteri = full.length

    // Modulo contratto stampato: lettura alla lettera (stessa strada di server/lavori.ts)
    let alyante: string, contratto: string
    // voci contate: quelle estratte dai parser; per il modulo quelle del JSON (le stesse)
    let voci: Record<string, string>[] | null = null
    const modulo = eModulo(full)
    if (modulo) {
      const a = risultatoDaModulo(full, 'contratti', { aCapo: true })
      const c = risultatoDaModulo(full, 'contract', { aCapo: true })
      if (a.errori.length || !a.result || !c.result) {
        // il testo letto resta su disco: è lì che si vede perché il modulo non torna
        const dir = path.join(DIR_OUT, nome)
        await fs.mkdir(dir, { recursive: true })
        await fs.writeFile(path.join(dir, 'ocr.txt'), full, 'utf8')
        throw new Error(`modulo contratto non valido:\n${descriviErrori(a.errori)}`)
      }
      alyante = a.result
      contratto = c.result
    } else {
      const e = await estraiAssistito(full, pagineTesto)
      voci = e.righe as Record<string, string>[]
      alyante = normalizzaRisultatoAlyante(strutturaAlyante(e))
      contratto = strutturaContratto(e, full)
    }

    // i campi si contano sul JSON FINALE: la normalizzazione sugli elenchi ufficiali
    // riempie ancora campi (commessa, divisione…), quindi leggerli prima dava per
    // mancanti campi che nell'export ci sono
    const fin = JSON.parse(alyante) as { testata: Record<string, string>; importi: Record<string, string>; righe?: Record<string, string>[] }
    const righe = voci ?? fin.righe ?? []
    esito.modulo = modulo
    esito.righe = righe.length
    esito.righeSenzaCodice = righe.filter(r => !String(r.codice_epu ?? '').trim()).length
    esito.righeSenzaImporto = righe.filter(r => !String(r.importo ?? '').trim()).length
    esito.testataVuota = CAMPI_TESTATA.filter(k => !String(fin.testata?.[k] ?? '').trim())
    esito.importiVuoti = CAMPI_IMPORTI.filter(k => !String(fin.importi?.[k] ?? '').trim())

    const dir = path.join(DIR_OUT, nome)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, 'ocr.txt'), full, 'utf8')
    await fs.writeFile(path.join(dir, 'alyante.json'), alyante, 'utf8')
    await fs.writeFile(path.join(dir, 'contratto.json'), contratto, 'utf8')
    // lo stesso giro del menu ⋮ «Converti in modulo contratto»: si vede subito che cosa il
    // modulo riporterebbe e che cosa resterebbe "# DA VERIFICARE". Un'estrazione vuota non
    // d\u00E0 modulo: il file manca, ma l'esito del documento resta quello dell'estrazione.
    try {
      await fs.writeFile(path.join(dir, 'modulo.txt'), '\uFEFF' + moduloDaRisultato(alyante, { origine: path.basename(documento) }).testo, 'utf8')
    } catch { /* nessun dato estratto: niente modulo */ }
  } catch (err) {
    esito.errore = err instanceof Error ? err.message : String(err)
  }
  return esito
}

const documenti = readdirSync(DIR_CONTRATTI)
  .filter(f => /\.(pdf|docx)(\.(p7m|tsd|m7m))*$/i.test(f))
  .filter(f => !filtri.length || filtri.some(x => f.toLowerCase().includes(x.toLowerCase())))
  .map(f => path.join(DIR_CONTRATTI, f))

if (!documenti.length) {
  console.error(`Nessun .pdf o .docx in ${DIR_CONTRATTI}${filtri.length ? ` per il filtro ${filtri.join(', ')}` : ''}`)
  process.exit(1)
}

console.log(`Banco di prova su ${documenti.length} contratti — cache: ${noCache ? 'IGNORATA' : DIR_BLOCCHI}\n`)
const esiti: Esito[] = []
// Busta .p7m/.tsd/.m7m → documento estratto in .harness-cache/firmati/ (stesso motore della
// pagina, server/firma.ts → shared/firma). Il nome resta quello del contratto senza la busta.
const firma = (await import('../../shared/firma/firma.mjs')).default
const { RX_BUSTA } = await import('../src/lib/formati-firma.ts')   // .p7m, .tsd, .m7m: le stesse della pagina
const apriBusta = async (documento: string): Promise<{ file: string; firma?: Esito['firma']; errore?: string }> => {
  if (!RX_BUSTA.test(documento)) return { file: documento }
  try {
    const { contenuto, nomeContenuto, rapporto } = await firma.apri(await fs.readFile(documento), path.basename(documento))
    const dir = path.join(DIR_CACHE, 'firmati')
    await fs.mkdir(dir, { recursive: true })
    const file = path.join(dir, nomeContenuto)
    await fs.writeFile(file, contenuto)
    return { file, firma: { esito: rapporto.esito, riepilogo: rapporto.riepilogo } }
  } catch (err) {
    return { file: documento, errore: err instanceof Error ? err.message : String(err) }
  }
}

for (const documento of documenti) {
  const busta = await apriBusta(documento)
  const e: Esito = busta.errore
    ? { file: path.basename(documento), pagine: 0, pagineNative: 0, paginePerse: 0, caratteri: 0, righe: 0, righeSenzaCodice: 0, righeSenzaImporto: 0, testataVuota: [], importiVuoti: [], errore: busta.errore }
    : await analizza(busta.file)
  if (busta.firma) e.firma = busta.firma
  esiti.push(e)
  process.stdout.write('\r' + ' '.repeat(70) + '\r')
  console.log(e.errore
    ? `✗ ${e.file} — ${e.errore}`
    : `✓ ${e.file}${e.modulo ? ' [modulo]' : ''}${e.firma ? ` [${e.firma.riepilogo}]` : ''} — ${e.pagine}pp${e.pagineNative ? ` (${e.pagineNative} native)` : ''}${e.paginePerse ? ` (${e.paginePerse} illeggibili)` : ''}, ${e.righe} righe, testata mancante: ${e.testataVuota.join(',') || '—'}, importi mancanti: ${e.importiVuoti.join(',') || '—'}`)
}

await fs.mkdir(DIR_OUT, { recursive: true })
await fs.writeFile(path.join(DIR_OUT, '_report.json'), JSON.stringify(esiti, null, 2), 'utf8')
console.log(`\nReport → ${path.relative(ROOT, path.join(DIR_OUT, '_report.json'))}`)
process.exit(0)
