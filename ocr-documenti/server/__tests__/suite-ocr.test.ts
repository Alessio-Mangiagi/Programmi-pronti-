// "><(((º> sabusabu <º)))><"
// Rotta di suite POST /api/suite/ocr (server/suite-ocr.ts): token di servizio, PDF con pagine native e
// scansionate, immagine singola, limite di pagine, errori. Motore OCR, rendering e testo nativo finti: si prova
// il contratto con le altre app (CONTRATTI §13), non PaddleOCR.
import express from 'express'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { afterEach, describe, expect, it } from 'vitest'
import fs from 'fs/promises'
import path from 'path'
import { dimensioniPng, montaRottaSuiteOcr, type DipendenzeSuiteOcr, type PaginaSuite } from '../suite-ocr.ts'

/** Risposta della rotta, per leggere il JSON con i tipi (il typecheck di produzione include i test). */
type Risposta = { nome: string; motore: string; pagine: PaginaSuite[]; error?: string }

/** Intestazione PNG minima (firma + IHDR) con le dimensioni date: basta a dimensioniPng. */
const png = (w: number, h: number): Buffer => {
  const b = Buffer.alloc(33)
  b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12)
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20)
  return b
}
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n')

let server: Server | null = null
afterEach(() => new Promise<void>(ok => { if (server) server.close(() => ok()); else ok(); server = null }))

async function avvia(dip: Partial<DipendenzeSuiteOcr> = {}): Promise<string> {
  const app = express()
  const lette: string[] = []
  montaRottaSuiteOcr(app, express.raw({ type: () => true, limit: '10mb' }), {
    verifica: t => t === 'token-giusto',
    nativo: async () => ['Testo della pagina uno', null, null],
    rendi: async (_pdf, dir) => {
      const out = []
      for (let i = 1; i <= 3; i++) { const f = path.join(dir, `p${i}.png`); await fs.writeFile(f, png(2480, 3508)); out.push(f) }
      return out
    },
    leggi: async (img) => {
      lette.push(img.toString('hex').slice(0, 8))
      return { testo: 'DURC regolare', rotazione: 0, blocchi: [{ testo: 'DURC', conf: 0.9, x: 10, y: 20, w: 100, h: 30 }, { testo: 'regolare', conf: 0.6, x: 120, y: 20, w: 200, h: 30 }] }
    },
    ...dip,
  })
  server = app.listen(0, '127.0.0.1')
  await new Promise(ok => server!.once('listening', ok))
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api/suite/ocr`
}

const chiama = (url: string, corpo: Buffer, token = 'token-giusto', nome = 'durc%20firmato.pdf') =>
  fetch(url, { method: 'POST', body: corpo, headers: { 'Content-Type': 'application/octet-stream', 'X-Suite-Token': token, 'X-Suite-Nome-File': nome } })

describe('POST /api/suite/ocr', () => {
  it('senza il token giusto non legge niente', async () => {
    const url = await avvia()
    expect((await chiama(url, PDF, 'sbagliato')).status).toBe(401)
    expect((await fetch(url, { method: 'POST', body: PDF })).status).toBe(401)
  })

  it('PDF: pagine native dal testo del PDF, scansionate con blocchi, posizioni e confidenza', async () => {
    const r = await chiama(await avvia(), PDF)
    expect(r.status).toBe(200)
    const d = (await r.json()) as Risposta
    expect(d.nome).toBe('durc firmato.pdf')
    expect(d.pagine.map(p => [p.numero, p.nativa])).toEqual([[1, true], [2, false], [3, false]])
    expect(d.pagine[0]).toMatchObject({ testo: 'Testo della pagina uno', blocchi: [] })
    expect(d.pagine[1]).toMatchObject({ testo: 'DURC regolare', larghezza: 2480, altezza: 3508, rotazione: 0 })
    expect(d.pagine[1].blocchi[0]).toEqual({ testo: 'DURC', conf: 0.9, x: 10, y: 20, w: 100, h: 30 })
    // media pesata sulla lunghezza: (0.9*4 + 0.6*8) / 12
    expect(d.pagine[1].conf).toBe(0.7)
  })

  it('?pagine limita le pagine lette; pagina girata di 90° scambia larghezza e altezza', async () => {
    const url = await avvia({ leggi: async () => ({ testo: 'x', rotazione: 90, blocchi: [] }) })
    const d = (await (await fetch(`${url}?pagine=2`, { method: 'POST', body: PDF, headers: { 'X-Suite-Token': 'token-giusto' } })).json()) as Risposta
    expect(d.pagine).toHaveLength(2)
    expect(d.pagine[1]).toMatchObject({ larghezza: 3508, altezza: 2480, rotazione: 90, conf: null })
  })

  it('immagine: una pagina sola; formati diversi rifiutati; motore giù = 503', async () => {
    const d = (await (await chiama(await avvia(), png(800, 600), 'token-giusto', 'foto.png')).json()) as Risposta
    expect(d.pagine).toHaveLength(1)
    expect(d.pagine[0]).toMatchObject({ numero: 1, nativa: false, larghezza: 800, altezza: 600 })
    server!.close(); server = null
    expect((await chiama(await avvia(), Buffer.from('ciao a tutti'))).status).toBe(415)
    server!.close(); server = null
    const giu = await chiama(await avvia({ leggi: async () => { throw new Error('worker PaddleOCR non avviabile') } }), PDF)
    expect(giu.status).toBe(503)
    expect(((await giu.json()) as Risposta).error).toMatch(/PaddleOCR/)
  })

  it('dimensioniPng legge l\'intestazione e ignora ciò che non è PNG', () => {
    expect(dimensioniPng(png(10, 20))).toEqual({ w: 10, h: 20 })
    expect(dimensioniPng(Buffer.from('%PDF-1.7 ... non un png'))).toBeNull()
  })
})
