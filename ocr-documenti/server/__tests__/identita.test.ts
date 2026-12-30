// "><(((º> sabusabu <º)))><"
// Identità del chiamante (server/identita.ts, prove di sicurezza del 30/12/2026): «senza
// identità = tutto permesso» vale solo nello sviluppo locale. Prima valeva dovunque il gate SSO
// lasciasse passare la richiesta senza `req.cosedil` (COSEDIL_SSO=off, COSEDIL_SSO_FAIL=open col
// portale giù): GET /api/utente rispondeva admin:true e PUT /api/cartella passava.
// Tre livelli: la regola pura (quale avvio è «esposto»), il middleware `richiediIdentita` su un
// Express vero con un gate finto che fa passare senza identità come il gate vero in quei due
// casi, e le rotte riservate (cartella, riferimenti, lavori) caricate come su un server in
// produzione, SENZA il middleware davanti: da sole non devono più trattare da admin chi non ha
// identità. Nessun portale, nessun OCR, dati in cartelle temporanee.
import express from 'express'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { MSG_SENZA_IDENTITA, bindHost, chiDa, comeAdmin, eIndirizzoLocale, esposto, richiediIdentita, senzaIdentitaPermesso } from '../identita.ts'

describe('quando il backend è esposto (e l\'identità obbligatoria)', () => {
  it('sviluppo locale: non esposto, senza identità resta tutto permesso', () => {
    for (const env of [{}, { NODE_ENV: 'development' }, { NODE_ENV: 'test' }, { OCR_BIND_HOST: '127.0.0.1' }, { OCR_BIND_HOST: 'localhost' }, { OCR_BIND_HOST: '::1' }, { HOST: 'localhost' }]) {
      expect(esposto(env), JSON.stringify(env)).toBe(false)
      expect(senzaIdentitaPermesso(env), JSON.stringify(env)).toBe(true)
    }
  })

  it('produzione: esposto anche se ascolta solo in locale (serve lui le pagine)', () => {
    expect(esposto({ NODE_ENV: 'production' })).toBe(true)
    expect(senzaIdentitaPermesso({ NODE_ENV: 'production', OCR_BIND_HOST: '127.0.0.1' })).toBe(false)
  })

  it('ascolto non locale: esposto anche in sviluppo', () => {
    for (const host of ['0.0.0.0', '::', '192.168.1.20', 'ws-sviluppoia', '127.0.0.1.evil.example']) {
      expect(senzaIdentitaPermesso({ OCR_BIND_HOST: host }), host).toBe(false)
    }
  })

  it('HOST=0.0.0.0: il dev server di Vite è in rete e inoltra qui le /api → esposto', () => {
    expect(senzaIdentitaPermesso({ NODE_ENV: 'development', OCR_BIND_HOST: '127.0.0.1', HOST: '0.0.0.0' })).toBe(false)
  })

  it('indirizzi locali riconosciuti e interfaccia di default', () => {
    expect(['127.0.0.1', 'localhost', 'LOCALHOST', '::1', ' 127.0.0.1 '].every(eIndirizzoLocale)).toBe(true)
    expect(['', undefined, '0.0.0.0', '10.0.0.5', 'localhost.evil.example'].some(eIndirizzoLocale)).toBe(false)
    expect(bindHost({})).toBe('127.0.0.1')
    expect(bindHost({ OCR_BIND_HOST: '0.0.0.0' })).toBe('0.0.0.0')
  })
})

describe('chi è il chiamante', () => {
  it('con l\'identità del Portale vale quella, in qualunque avvio', () => {
    for (const regola of [true, false]) {
      expect(chiDa({ cosedil: { username: 'mrossi', admin: false } }, regola)).toEqual({ identificato: true, utente: 'mrossi', admin: false, tuttoPermesso: false })
      expect(comeAdmin(chiDa({ cosedil: { username: 'mrossi' } }, regola))).toBe(false)
      expect(comeAdmin(chiDa({ cosedil: { username: 'capo', admin: true } }, regola))).toBe(true)
    }
  })

  it('senza identità: come un admin solo nello sviluppo locale', () => {
    expect(chiDa({}, true)).toEqual({ identificato: false, admin: false, tuttoPermesso: true })
    expect(comeAdmin(chiDa({}, true))).toBe(true)
    // gate montato ma passato senza identità (SSO spento, fail-open col portale giù), produzione, ascolto in rete
    for (const req of [{}, { cosedil: {} }, { cosedil: { username: null, admin: true } }, { cosedil: { username: '', admin: true } }, null, undefined]) {
      const chi = chiDa(req, false)
      expect(chi).toEqual({ identificato: false, admin: false, tuttoPermesso: false })
      expect(comeAdmin(chi)).toBe(false)
    }
  })

  it('nei test (NODE_ENV=test, ascolto locale) la regola del processo è quella dello sviluppo locale', () => {
    expect(chiDa({}).tuttoPermesso).toBe(true)
  })
})

// ── Su un Express vero ───────────────────────────────────────────────────────
let server: Server | null = null
const chiudi = () => new Promise<void>(ok => { if (server) server.close(() => ok()); else ok(); server = null })
const ascolta = async (app: express.Express): Promise<string> => {
  server = app.listen(0, '127.0.0.1')
  await new Promise(ok => server!.once('listening', ok))
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}
// Gate finto: mette l'identità se la richiesta la porta (come il gate vero con un cookie buono),
// altrimenti lascia passare SENZA identità, come il gate vero con COSEDIL_SSO=off o con
// COSEDIL_SSO_FAIL=open a portale irraggiungibile.
const gateFinto: express.RequestHandler = (req, _res, next) => {
  const utente = req.get('X-Prova-Utente')
  if (utente) (req as unknown as { cosedil: object }).cosedil = { username: utente, admin: req.get('X-Prova-Admin') === '1' }
  next()
}
const come = (utente: string, admin = false) => ({ 'X-Prova-Utente': utente, ...(admin ? { 'X-Prova-Admin': '1' } : {}) })

describe('richiediIdentita: il 401 dopo il gate', () => {
  afterEach(chiudi)

  const avvia = (senzaIdentita: boolean) => {
    const app = express()
    app.use(gateFinto)
    app.use(richiediIdentita({ libere: ['/api/suite/ocr', '/api/health', '/api/ping'], senzaIdentita }))
    const eco = (nome: string): express.RequestHandler => (req, res) => { res.json({ rotta: nome, utente: chiDa(req, senzaIdentita).utente ?? null }) }
    app.get('/api/utente', eco('utente'))
    app.put('/api/cartella', eco('cartella'))
    app.get('/api/lavori/:id/file', eco('file'))
    app.get('/api/health', eco('health'))
    app.get('/api/ping', eco('ping'))
    app.post('/api/suite/ocr', eco('suite'))
    app.post('/fuori-da-api', eco('fuori'))
    app.get('/assets/app.js', eco('statico'))
    // come in server.ts: la radice la serve express.static (index.html), il resto il catchall della pagina
    app.get('/', eco('pagina'))
    app.get('/*catchall', eco('pagina'))
    return ascolta(app)
  }

  it('server esposto, nessuna identità: ogni /api risponde 401 col motivo', async () => {
    const base = await avvia(false)
    for (const [metodo, rotta] of [['GET', '/api/utente'], ['PUT', '/api/cartella'], ['GET', '/api/lavori/abc/file'], ['GET', '/api/non-esiste'], ['DELETE', '/api/lavori/abc']]) {
      const r = await fetch(base + rotta, { method: metodo })
      expect(r.status, `${metodo} ${rotta}`).toBe(401)
      expect(await r.json()).toEqual({ ok: false, error: MSG_SENZA_IDENTITA })
    }
  })

  it('maiuscole, barra finale e /api più in basso non scavalcano il controllo', async () => {
    const base = await avvia(false)
    for (const rotta of ['/API/utente', '/Api/Utente/', '/api/utente/', '/api', '/x/api/utente', '/api/pingx', '/api/health/altro', '/api/suite/ocr/altro']) {
      expect((await fetch(base + rotta)).status, rotta).toBe(401)
    }
    // un POST fuori da /api non è la richiesta di una pagina o di un file: 401 anche lui
    expect((await fetch(`${base}/fuori-da-api`, { method: 'POST' })).status).toBe(401)
  })

  it('restano libere le rotte con un\'autenticazione loro o senza dati, la pagina e i file statici', async () => {
    const base = await avvia(false)
    const rotta = async (percorso: string, metodo = 'GET') => {
      const r = await fetch(base + percorso, { method: metodo })
      return [r.status, r.status === 200 && metodo !== 'HEAD' ? ((await r.json()) as { rotta: string }).rotta : ''] as const
    }
    expect(await rotta('/api/health')).toEqual([200, 'health'])
    expect(await rotta('/api/ping')).toEqual([200, 'ping'])
    expect(await rotta('/API/Ping/')).toEqual([200, 'ping'])            // come la instrada Express
    expect(await rotta('/api/suite/ocr', 'POST')).toEqual([200, 'suite'])   // il token lo controlla la rotta
    expect(await rotta('/assets/app.js')).toEqual([200, 'statico'])
    expect(await rotta('/')).toEqual([200, 'pagina'])
    expect(await rotta('/una/pagina/qualsiasi')).toEqual([200, 'pagina'])
    expect((await rotta('/', 'HEAD'))[0]).toBe(200)
  })

  it('con l\'identità del Portale passa tutto, utente o admin', async () => {
    const base = await avvia(false)
    const r = await fetch(`${base}/api/utente`, { headers: come('mrossi') })
    expect([r.status, await r.json()]).toEqual([200, { rotta: 'utente', utente: 'mrossi' }])
    expect((await fetch(`${base}/api/cartella`, { method: 'PUT', headers: come('capo', true) })).status).toBe(200)
  })

  it('sviluppo locale: il middleware non ferma niente, come prima', async () => {
    const base = await avvia(true)
    const r = await fetch(`${base}/api/utente`)
    expect([r.status, await r.json()]).toEqual([200, { rotta: 'utente', utente: null }])
    expect((await fetch(`${base}/api/cartella`, { method: 'PUT' })).status).toBe(200)
  })
})

// ── Le rotte riservate, da sole, su un server «in produzione» ────────────────
// I moduli si ricaricano con NODE_ENV=production: la regola del processo (SENZA_IDENTITA_PERMESSO)
// diventa «identità obbligatoria», come dietro avvia.bat. Qui NON c'è richiediIdentita: se un
// domani una rotta saltasse il middleware, chi non ha identità non deve tornare amministratore.
describe('rotte riservate su un server esposto, senza il middleware davanti', () => {
  let tmp = ''
  let base = ''
  let idLavoro = ''
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'identita-'))
    vi.stubEnv('NODE_ENV', 'production')
    // i dati di questa prova non vanno accanto a quelli veri dell'app
    vi.stubEnv('OCR_CARTELLA_DIR', path.join(tmp, 'cartella'))
    vi.stubEnv('LAVORI_DIR', path.join(tmp, 'lavori'))
    vi.stubEnv('OCR_DIR_BANCO', path.join(tmp, 'banco'))
    vi.resetModules()
    const { montaRotteCartella } = await import('../cartella.ts')
    const { montaRotteRiferimenti } = await import('../riferimenti.ts')
    const { montaRotteLavori, creaLavoro } = await import('../lavori.ts')
    const identita = await import('../identita.ts')
    expect(identita.SENZA_IDENTITA_PERMESSO).toBe(false)
    idLavoro = (await creaLavoro({ nome: 'Contratto Rossi.pdf', chiaveFile: 'Contratto Rossi.pdf|1|1', formato: 'contratti', utente: 'mrossi' })).id
    const app = express()
    app.use(gateFinto)
    app.use(express.json())
    app.get('/api/utente', (req, res) => { const chi = identita.chiDa(req); res.json({ utente: chi.utente ?? null, admin: identita.comeAdmin(chi) }) })
    montaRotteCartella(app)
    montaRotteRiferimenti(app)
    montaRotteLavori(app, express.raw({ type: () => true }))
    base = await ascolta(app)
  }, 30_000)
  afterAll(async () => {
    await chiudi()
    vi.unstubAllEnvs()
    vi.resetModules()
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  const json = (corpo: unknown, intestazioni: Record<string, string> = {}) =>
    ({ headers: { 'Content-Type': 'application/json', ...intestazioni }, body: JSON.stringify(corpo) })

  it('senza identità non si è più amministratori', async () => {
    expect(await (await fetch(`${base}/api/utente`)).json()).toEqual({ utente: null, admin: false })
  })

  it('PUT /api/cartella e POST /api/cartella/avvia: 403 senza identità e a chi non è admin', async () => {
    const corpo = { contratti: path.join(tmp, 'a'), destinazione: path.join(tmp, 'b') }
    for (const chi of [{}, come('mrossi')]) {
      expect((await fetch(`${base}/api/cartella`, { method: 'PUT', ...json(corpo, chi) })).status).toBe(403)
      expect((await fetch(`${base}/api/cartella/avvia`, { method: 'POST', headers: chi })).status).toBe(403)
    }
    expect(fs.existsSync(path.join(tmp, 'cartella', 'impostazioni.json'))).toBe(false)
    // l'admin passa il controllo dell'identità e arriva a quello delle cartelle (che qui non esistono)
    expect((await fetch(`${base}/api/cartella`, { method: 'PUT', ...json(corpo, come('capo', true)) })).status).toBe(400)
  })

  it('GET /api/cartella: senza identità solo «attiva», mai percorsi né registro', async () => {
    const d = await (await fetch(`${base}/api/cartella`)).json() as Record<string, unknown>
    expect(d).toEqual({ admin: false, attiva: false, avvio: 'mano' })
    expect(((await (await fetch(`${base}/api/cartella`, { headers: come('capo', true) })).json()) as { admin: boolean }).admin).toBe(true)
  })

  it('POST /api/riferimenti: 403 senza identità (prima passava e scriveva nel banco di prova)', async () => {
    const corpo = { documento: 'Contratto Rossi.pdf', json: '{"testata":{},"importi":{},"righe":[]}' }
    expect((await fetch(`${base}/api/riferimenti`, { method: 'POST', ...json(corpo) })).status).toBe(403)
    expect((await fetch(`${base}/api/riferimenti`, { method: 'POST', ...json(corpo, come('mrossi')) })).status).toBe(403)
    // l'admin arriva al controllo del contenuto (risultato senza dati → 400), non al 403
    expect((await fetch(`${base}/api/riferimenti`, { method: 'POST', ...json(corpo, come('capo', true)) })).status).toBe(400)
    expect(fs.existsSync(path.join(tmp, 'banco'))).toBe(false)
  })

  it('lavori: senza identità non se ne vede nessuno; il proprietario e l\'admin sì', async () => {
    const elenco = async (chi: Record<string, string>) => ((await (await fetch(`${base}/api/lavori`, { headers: chi })).json()) as { id: string }[]).map(l => l.id)
    expect(await elenco({})).toEqual([])
    expect(await elenco(come('lbianchi'))).toEqual([])
    expect(await elenco(come('mrossi'))).toEqual([idLavoro])
    expect(await elenco(come('capo', true))).toEqual([idLavoro])
    for (const percorso of ['', '/file', '/eventi']) {
      expect((await fetch(`${base}/api/lavori/${idLavoro}${percorso}`)).status, percorso).toBe(404)
    }
    expect((await fetch(`${base}/api/lavori/${idLavoro}`, { method: 'DELETE' })).status).toBe(404)
    expect((await fetch(`${base}/api/lavori/${idLavoro}`, { headers: come('mrossi') })).status).toBe(200)
  })
})
