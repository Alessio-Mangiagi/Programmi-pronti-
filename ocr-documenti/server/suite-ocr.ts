// "><(((º> sabusabu <º)))><"
/**
 * Rotta di suite POST /api/suite/ocr (01/12/2026, scelta 1a dell'utente): l'OCR di OCR Documenti per le altre app
 * della suite (Verifica Requisiti, Ponte Trimble, Scadenzario), così PaddleOCR gira una volta sola sulla scheda
 * video invece che in ogni programma. Contratto in shared/suite/CONTRATTI.md §13.
 *
 * Richiesta: corpo = il file così com'è (PDF, PNG o JPEG), header X-Suite-Token (token di servizio della suite,
 * shared/suite/suite_link.js) e X-Suite-Nome-File; ?pagine=N legge al massimo le prime N pagine (default 30).
 * Risposta: { motore, nome, pagine: [{ numero, nativa, testo, conf, larghezza, altezza, rotazione, blocchi }] }.
 *   - pagine con il testo dentro il PDF: `nativa: true`, testo dal PDF, nessun blocco (non serve l'OCR);
 *   - pagine scansionate: blocchi {testo, conf 0-1, x, y, w, h} in pixel dell'immagine (≈300 dpi, la stessa
 *     resa del flusso lavori) già raddrizzata della `rotazione`; `larghezza`/`altezza` dell'immagine raddrizzata.
 * Non passa dal gate SSO (lo scavalca server.ts solo per questo percorso): entra solo chi ha il token.
 */
import type { Express, Request, RequestHandler, Response } from 'express'
import fs from 'fs/promises'
import { createRequire } from 'node:module'
import os from 'os'
import path from 'path'
import { layerNativo, rendiPagine } from './lavori.ts'
import { ocrPaddleRighe, type BloccoPagina } from './ocr.ts'

export const PERCORSO_SUITE_OCR = '/api/suite/ocr'
const PAGINE_DEFAULT = 30
const PAGINE_MAX = 200

export interface PaginaSuite {
  numero: number
  nativa: boolean
  testo: string
  conf: number | null
  larghezza: number | null
  altezza: number | null
  rotazione: number
  blocchi: BloccoPagina[]
}

/** Quello che la rotta usa, sostituibile nei test (motore OCR finto, niente pypdfium2 né scheda video). */
export interface DipendenzeSuiteOcr {
  verifica: (token: string) => boolean
  nativo: (file: string) => Promise<(string | null)[]>
  rendi: (pdf: string, dir: string) => Promise<string[]>
  leggi: (png: Buffer) => Promise<{ blocchi: BloccoPagina[]; testo: string; rotazione: number }>
}

const richiedi = createRequire(import.meta.url)
const predefinite = (): DipendenzeSuiteOcr => ({
  verifica: (t: string) => (richiedi('../../shared/suite/suite_link.js') as { verifica: (v: string) => boolean }).verifica(t),
  nativo: layerNativo,
  rendi: rendiPagine,
  leggi: ocrPaddleRighe,
})

/** Larghezza e altezza di un PNG dall'intestazione IHDR (null se non è un PNG). */
export const dimensioniPng = (png: Buffer): { w: number; h: number } | null =>
  png.length > 24 && png.readUInt32BE(0) === 0x89504e47 ? { w: png.readUInt32BE(16), h: png.readUInt32BE(20) } : null

/** Confidenza della pagina: media dei blocchi pesata sulla lunghezza del testo (null senza blocchi). */
const confPagina = (blocchi: BloccoPagina[]): number | null => {
  const peso = blocchi.reduce((t, b) => t + b.testo.length, 0)
  return peso ? Math.round((blocchi.reduce((t, b) => t + b.conf * b.testo.length, 0) / peso) * 1000) / 1000 : null
}

async function paginaOcr(numero: number, png: Buffer, dip: DipendenzeSuiteOcr): Promise<PaginaSuite> {
  const { blocchi, testo, rotazione } = await dip.leggi(png)
  const dim = dimensioniPng(png)
  const girata = rotazione === 90 || rotazione === 270           // coordinate dell'immagine raddrizzata
  return {
    numero, nativa: false, testo, conf: confPagina(blocchi), rotazione, blocchi,
    larghezza: dim ? (girata ? dim.h : dim.w) : null, altezza: dim ? (girata ? dim.w : dim.h) : null,
  }
}

export function montaRottaSuiteOcr(app: Express, corpoGrezzo: RequestHandler, dip: DipendenzeSuiteOcr = predefinite()): void {
  app.post(PERCORSO_SUITE_OCR, corpoGrezzo, async (req: Request, res: Response) => {
    if (!dip.verifica(String(req.get('X-Suite-Token') || ''))) {
      res.status(401).json({ error: 'Token di servizio della suite mancante o non valido' })
      return
    }
    const dati = req.body as unknown
    if (!Buffer.isBuffer(dati) || dati.length === 0) {
      res.status(400).json({ error: 'Corpo vuoto: mandare il PDF o l\'immagine così com\'è' })
      return
    }
    const nome = (() => { try { return decodeURIComponent(String(req.get('X-Suite-Nome-File') || 'documento')) } catch { return 'documento' } })()
    const limite = Math.min(PAGINE_MAX, Math.max(1, Number(req.query.pagine) || PAGINE_DEFAULT))
    const pdf = dati.subarray(0, 1024).includes('%PDF-')
    const immagine = dati.readUInt32BE(0) === 0x89504e47 || (dati[0] === 0xff && dati[1] === 0xd8)
    if (!pdf && !immagine) {
      res.status(415).json({ error: 'Formato non gestito: PDF, PNG o JPEG' })
      return
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'suite-ocr-'))
    try {
      const pagine: PaginaSuite[] = []
      if (immagine) {
        pagine.push(await paginaOcr(1, dati, dip))
      } else {
        const file = path.join(dir, 'documento.pdf')
        await fs.writeFile(file, dati)
        const nativi = (await dip.nativo(file)).slice(0, limite)
        // pdfjs non apre il PDF (nativi vuoto) o almeno una pagina è scansionata: si rendono le pagine
        const servePng = nativi.length === 0 || nativi.some(t => t === null)
        const png = servePng ? (await dip.rendi(file, dir)).slice(0, limite) : []
        const totale = Math.max(nativi.length, png.length)
        for (let i = 0; i < totale; i++) {
          const nativo = nativi[i]
          if (typeof nativo === 'string') {
            pagine.push({ numero: i + 1, nativa: true, testo: nativo, conf: 1, larghezza: null, altezza: null, rotazione: 0, blocchi: [] })
          } else if (png[i]) {
            pagine.push(await paginaOcr(i + 1, await fs.readFile(png[i]), dip))
          }
        }
      }
      res.json({ motore: 'paddle', nome, pagine })
    } catch (e: unknown) {
      // worker di PaddleOCR assente o caduto: 503 (il chiamante può ripiegare su un altro OCR)
      res.status(503).json({ error: `OCR non riuscito: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  })
}
