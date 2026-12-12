/**
 * Connettore MongoDB (server/db.ts, MongoConnector): quanti documenti chiede al server e quanti
 * ne restituisce, con il driver finto (nessun MongoDB vero serve per questi casi).
 *
 * Cosa deve reggere davvero:
 *  - un "limit" sotto il tetto righe si legge ESATTO: «le 10 bolle più recenti» sono 10, non 11
 *    (difetto trovato l'11/12/2026 provando il driver mongodb 7.10 contro un MongoDB temporaneo);
 *  - quando si legge fino al tetto si chiede UN documento in più, così l'utente vede l'avviso
 *    «troncato» e la paginazione sa se c'è una pagina dopo;
 *  - limit 0 o negativo vale «nessun limite», come in MongoDB.
 * La prova con un MongoDB vero (login, introspezione, aggregazioni) è nello script di collaudo
 * descritto nel commit, non qui: richiede di scaricare il server.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest'

// "><(((º> sabusabu <º)))><"
// Driver finto: 30 documenti numerati, il cursore registra skip e limit che riceve.
const finto = vi.hoisted(() => {
  const DOCS = Array.from({ length: 30 }, (_, i) => ({ numero: i + 1 }))
  const chiamate: { skip: number; limit: number }[] = []
  function cursore() {
    const stato = { skip: 0, limit: 0 }
    const c = {
      sort() { return c },
      skip(n: number) { stato.skip = n; return c },
      limit(n: number) { stato.limit = n; return c },
      async toArray() {
        chiamate.push({ ...stato })
        const da = DOCS.slice(stato.skip)
        return stato.limit ? da.slice(0, stato.limit) : da
      },
    }
    return c
  }
  return { chiamate, cursore }
})

vi.mock('mongodb', () => ({
  MongoClient: class {
    async connect() {}
    db() { return { collection: () => ({ find: () => finto.cursore(), aggregate: () => finto.cursore() }) } }
    async close() {}
  },
}))

let db: typeof import('./db.ts')
beforeAll(async () => {
  db = await import('./db.ts')
// Timeout esplicito come in docs.test.ts: a freddo l'import di db.ts (tutti i driver) è lento.
}, 60_000)

function connettore() {
  return db.createConnector({ kind: 'mongodb', host: '127.0.0.1', port: 27017, database: 'cantieri' } as any)
}
const numeri = (r: { rows: Record<string, unknown>[] }) => r.rows.map(x => x.numero)

describe('MongoConnector: limit, tetto righe e paginazione', () => {
  it('un limit sotto il tetto restituisce esattamente quei documenti', async () => {
    const r = await connettore().query(JSON.stringify({ collection: 'bolle', limit: 3 }))
    expect(numeri(r)).toEqual([1, 2, 3])
    expect(r.truncated).toBe(false)
    expect(finto.chiamate.at(-1)!.limit).toBe(3)
  })

  it('skip + limit dello stesso valore del tetto (pagina di /api/query/page) avvisa se ce n\'è altro', async () => {
    const r = await connettore().query(JSON.stringify({ collection: 'bolle', skip: 5, limit: 10 }), 10)
    expect(numeri(r)).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    expect(r.truncated).toBe(true)
    expect(finto.chiamate.at(-1)).toEqual({ skip: 5, limit: 11 })
  })

  it('l\'ultima pagina non è troncata', async () => {
    const r = await connettore().query(JSON.stringify({ collection: 'bolle', skip: 25, limit: 10 }), 10)
    expect(numeri(r)).toEqual([26, 27, 28, 29, 30])
    expect(r.truncated).toBe(false)
  })

  it('senza limit si legge fino al tetto più uno e si segnala il taglio', async () => {
    const r = await connettore().query(JSON.stringify({ collection: 'bolle' }), 20)
    expect(r.rows).toHaveLength(20)
    expect(r.truncated).toBe(true)
    expect(finto.chiamate.at(-1)!.limit).toBe(21)
  })

  it('limit 0 o negativo vale "nessun limite" (come in MongoDB), non un solo documento', async () => {
    for (const limit of [0, -5]) {
      const r = await connettore().query(JSON.stringify({ collection: 'bolle', limit }), 20)
      expect(r.rows).toHaveLength(20)
      expect(r.truncated).toBe(true)
    }
  })

  it('un limit sopra il tetto resta fermo al tetto', async () => {
    const r = await connettore().query(JSON.stringify({ collection: 'bolle', limit: 50 }), 20)
    expect(r.rows).toHaveLength(20)
    expect(r.truncated).toBe(true)
    expect(finto.chiamate.at(-1)!.limit).toBe(21)
  })
})
