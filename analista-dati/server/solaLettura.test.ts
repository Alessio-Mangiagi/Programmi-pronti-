// "><(((º> sabusabu <º)))><"
/**
 * Seconda barriera SOTTO il guard SQL (server/sqlGuard.ts), aggiunta dopo le prove di sicurezza del
 * 30/12/2026: anche se una scrittura superasse il guard, il connettore non deve eseguirla.
 *
 *  - Excel caricato e sorgente multipla: la SQLite in memoria diventa di sola lettura appena finito il
 *    caricamento (bloccaScritture in db.ts). Nelle prove «WITH x AS (SELECT '--' AS a) UPDATE fatture
 *    SET importo = 999999 -- limit 1» aveva davvero cambiato i dati del foglio.
 *  - PostgreSQL: ogni query gira in «BEGIN TRANSACTION READ ONLY … ROLLBACK» (inSolaLettura in db.ts).
 *    Qui il pool è finto (nessun database di rete nei test): si controlla che cosa viene mandato.
 */
import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { createConnector, createConnectorAsync, type Connector } from './db.ts'
import { guardSelect } from './sqlGuard.ts'

/** Excel di un foglio «fatture» con tre righe, in base64 come lo manda il browser. */
function fattureBase64(): string {
  const wb = XLSX.utils.book_new()
  const righe = [{ nome: 'Rossi', importo: 10 }, { nome: 'Bianchi', importo: 20 }, { nome: 'Verdi', importo: 30 }]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(righe), 'fatture')
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })).toString('base64')
}

const AGGIRAMENTO_UPDATE = "WITH x AS (SELECT '--' AS a) UPDATE fatture SET importo = 999999 -- limit 1"

/** Somma degli importi: cambia se una scrittura è passata. */
async function totale(conn: Connector, tabella: string): Promise<number> {
  const r = await conn.query(`SELECT SUM(CAST(importo AS INTEGER)) AS tot, COUNT(*) AS n FROM ${tabella}`)
  expect(r.rows[0].n).toBe(3)
  return Number(r.rows[0].tot)
}

describe('Excel caricato: sola lettura dopo il caricamento', () => {
  it('una scrittura mandata direttamente al connettore (guard saltato) è rifiutata da SQLite', async () => {
    const conn = await createConnectorAsync({ kind: 'excel', xlsxBase64: fattureBase64() })
    try {
      for (const scrittura of [
        AGGIRAMENTO_UPDATE,
        "WITH x AS (SELECT '--' AS a) DELETE FROM fatture -- limit 1",
        'DROP TABLE fatture -- x',
        "INSERT INTO fatture (nome, importo) VALUES ('Neri', '1') -- x",
        'CREATE TABLE nuova (a TEXT) -- x',
        // il commento in coda serve solo a neutralizzare il LIMIT che capFetch (db.ts) accoda
      ]) await expect(conn.query(scrittura)).rejects.toThrow(/readonly/)
      expect(await totale(conn, 'fatture')).toBe(60)
    } finally { await conn.close() }
  })

  it('letture, schema e anteprime funzionano come prima', async () => {
    const conn = await createConnectorAsync({ kind: 'excel', xlsxBase64: fattureBase64() })
    try {
      const schema = await conn.introspect()
      expect(schema.tables.map(t => t.name)).toEqual(['fatture'])
      expect(schema.tables[0].sample).toHaveLength(3)
      const r = await conn.query("SELECT nome FROM fatture WHERE importo = '20'")
      expect(r.rows).toEqual([{ nome: 'Bianchi' }])
      await conn.validate!('SELECT nome FROM fatture')
    } finally { await conn.close() }
  })

  it("stessa catena di POST /api/query: l'UPDATE delle prove è fermato già dal guard", async () => {
    const conn = await createConnectorAsync({ kind: 'excel', xlsxBase64: fattureBase64() })
    try {
      const g = guardSelect(AGGIRAMENTO_UPDATE)
      expect(g.ok).toBe(false)
      expect(g.reason).toMatch(/UPDATE/)
      expect(await totale(conn, 'fatture')).toBe(60)
    } finally { await conn.close() }
  })
})

describe('Sorgente multipla: sola lettura dopo la copia delle sorgenti', () => {
  it('la copia in memoria non è più scrivibile, le SELECT sì', async () => {
    const conn = await createConnectorAsync({ kind: 'multi', sources: [{ alias: 'xl', xlsxBase64: fattureBase64() }] })
    try {
      await expect(conn.query("WITH x AS (SELECT '--' AS a) DELETE FROM xl_fatture -- limit 1")).rejects.toThrow(/readonly/)
      await expect(conn.query('UPDATE xl_fatture SET importo = 0 -- x')).rejects.toThrow(/readonly/)
      expect(await totale(conn, 'xl_fatture')).toBe(60)
      expect((await conn.introspect()).tables.map(t => t.name)).toEqual(['xl_fatture'])
    } finally { await conn.close() }
  })
})

describe('PostgreSQL: ogni query in una transazione di sola lettura', () => {
  /** Connettore Postgres vero con il pool sostituito da uno finto che registra che cosa riceve. */
  async function conPoolFinto(esegui: (sql: string) => unknown) {
    const viste: string[] = []
    const rilasci: unknown[] = []
    const client = {
      query: async (sql: string) => { viste.push(sql); return esegui(sql) },
      release: (chiudi?: unknown) => { rilasci.push(chiudi) },
    }
    const conn = createConnector({ kind: 'postgres', host: '127.0.0.1', user: 'u', password: 'p', database: 'd' })
    const interno = conn as unknown as { pool: { end(): Promise<void>; connect?: unknown } }
    await interno.pool.end() // il pool vero non ha mai aperto connessioni: va solo chiuso
    interno.pool = { connect: async () => client, end: async () => {} }
    return { conn, viste, rilasci }
  }

  it('query: BEGIN READ ONLY, la query con il tetto di righe, ROLLBACK; la connessione torna nel pool', async () => {
    const { conn, viste, rilasci } = await conPoolFinto(sql => ({ rows: sql.startsWith('SELECT') ? [{ n: 1 }] : [] }))
    const r = await conn.query('SELECT 1 AS n')
    expect(r.rows).toEqual([{ n: 1 }])
    expect(viste).toEqual(['BEGIN TRANSACTION READ ONLY', 'SELECT 1 AS n LIMIT 1001', 'ROLLBACK'])
    expect(rilasci).toEqual([false])
  })

  it('validate: anche EXPLAIN gira in sola lettura', async () => {
    const { conn, viste } = await conPoolFinto(() => ({ rows: [] }))
    await conn.validate!('SELECT 1;')
    expect(viste).toEqual(['BEGIN TRANSACTION READ ONLY', 'EXPLAIN SELECT 1', 'ROLLBACK'])
  })

  it("errore della query: ROLLBACK comunque, l'errore arriva al chiamante, la connessione torna nel pool", async () => {
    const { conn, viste, rilasci } = await conPoolFinto(sql => {
      if (sql.startsWith('SELECT')) throw new Error('cannot execute DELETE in a read-only transaction')
      return { rows: [] }
    })
    await expect(conn.query('SELECT 1')).rejects.toThrow(/read-only transaction/)
    expect(viste).toEqual(['BEGIN TRANSACTION READ ONLY', 'SELECT 1 LIMIT 1001', 'ROLLBACK'])
    expect(rilasci).toEqual([false])
  })

  it('ROLLBACK fallito: la connessione viene chiusa invece di tornare nel pool', async () => {
    const { conn, rilasci } = await conPoolFinto(sql => {
      if (sql === 'ROLLBACK') throw new Error('connessione caduta')
      return { rows: [] }
    })
    await conn.query('SELECT 1')
    expect(rilasci).toEqual([true])
  })
})
