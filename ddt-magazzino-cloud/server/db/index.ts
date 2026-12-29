/**
 * Accesso al database: un'unica interfaccia, due motori.
 *
 *  - DATABASE_URL impostata (Vercel + Neon, o qualunque Postgres): driver `pg` con un pool piccolo,
 *    riusato fra le invocazioni della stessa istanza della funzione.
 *  - senza DATABASE_URL (sviluppo in locale, test): PGlite, cioè Postgres compilato in WebAssembly,
 *    in .dati-locali/pglite (o in memoria con DB_MEMORIA=1). Stesso SQL, nessuna installazione.
 *
 * Tipi: interi a 64 bit (COUNT, SUM di interi) tornano come number, le date (tipo date) come testo
 * "AAAA-MM-GG", i timestamp come Date (in JSON escono in ISO con la Z). Il "giorno" di un timestamp
 * si calcola sempre all'ora italiana: vedi GIORNO().
 */
import path from 'path';
import { SCHEMA_SQL, dopoSchema } from './schema';

export type Riga = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Db {
  /** Righe del risultato. Parametri posizionali $1, $2... */
  q<T = Riga>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Prima riga o null. */
  uno<T = Riga>(sql: string, params?: unknown[]): Promise<T | null>;
  /** Primo valore della prima riga (es. COUNT(*)). */
  valore<T = unknown>(sql: string, params?: unknown[]): Promise<T | null>;
  /** Righe toccate da INSERT/UPDATE/DELETE. */
  esegui(sql: string, params?: unknown[]): Promise<number>;
  /** Più istruzioni senza parametri (schema). */
  script(sql: string): Promise<void>;
  /** Transazione: tutto o niente. Dentro, `db` è la connessione della transazione. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  chiudi(): Promise<void>;
  motore: 'postgres' | 'pglite';
}

/** Giorno (data) di un timestamp all'ora italiana, per raggruppare e filtrare "oggi". */
export const GIORNO = (col: string) => `((${col}) AT TIME ZONE 'Europe/Rome')::date`;
/** Oggi all'ora italiana. */
export const OGGI = `(now() AT TIME ZONE 'Europe/Rome')::date`;

const INT8 = 20;
const NUMERIC = 1700;
const DATE = 1082;

// --------------------------------------------------------------------------- Postgres (pg)
async function creaPostgres(url: string): Promise<Db> {
  const pg = await import('pg');
  const { Pool, types } = pg.default || pg;
  types.setTypeParser(INT8, (v: string) => Number(v));
  types.setTypeParser(NUMERIC, (v: string) => Number(v));
  types.setTypeParser(DATE, (v: string) => v);
  const locale = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_MAX || 3),
    idleTimeoutMillis: 10_000,
    ssl: locale || /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: true },
  });
  const sopra = (esec: { query: typeof pool.query }): Db => ({
    motore: 'postgres',
    async q(sql, params) {
      return (await esec.query(sql, params as unknown[])).rows;
    },
    async uno(sql, params) {
      return (await esec.query(sql, params as unknown[])).rows[0] ?? null;
    },
    async valore(sql, params) {
      const r = (await esec.query(sql, params as unknown[])).rows[0];
      return r ? (Object.values(r)[0] as never) : null;
    },
    async esegui(sql, params) {
      return (await esec.query(sql, params as unknown[])).rowCount ?? 0;
    },
    async script(sql) {
      await esec.query(sql);
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await fn(sopra(client as unknown as { query: typeof pool.query }));
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    chiudi: () => pool.end(),
  });
  return sopra(pool);
}

// --------------------------------------------------------------------------- PGlite
async function creaPglite(cartella: string | null): Promise<Db> {
  // nome in una variabile: il tracciatore dei file di Vercel non deve portarsi dietro PGlite
  const nome = '@electric-sql/pglite';
  const { PGlite } = (await import(nome)) as typeof import('@electric-sql/pglite');
  const parsers = { [INT8]: (v: string) => Number(v), [NUMERIC]: (v: string) => Number(v), [DATE]: (v: string) => v };
  // PGlite crea l'ultima cartella ma non quelle sopra: su una copia appena scaricata .dati-locali/ non c'è
  if (cartella) (await import('fs')).mkdirSync(path.dirname(cartella), { recursive: true });
  const pg = cartella ? new PGlite(cartella, { parsers }) : new PGlite({ parsers });
  await pg.waitReady;
  // PGlite serve una connessione sola: le transazioni si mettono in fila, e le query fuori da una
  // transazione aspettano che finisca (altrimenti entrerebbero nella transazione altrui).
  let coda: Promise<unknown> = Promise.resolve();
  const inFila = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = coda.then(fn, fn);
    coda = p.catch(() => undefined);
    return p;
  };
  type Esec = { query: (s: string, p?: unknown[]) => Promise<{ rows: Riga[]; affectedRows?: number }>; exec: (s: string) => Promise<unknown> };
  const sopra = (esec: Esec, diretto: boolean): Db => {
    const run = <T>(fn: () => Promise<T>) => (diretto ? fn() : inFila(fn));
    return {
      motore: 'pglite',
      q: (sql, params) => run(async () => (await esec.query(sql, params)).rows as never),
      uno: (sql, params) => run(async () => ((await esec.query(sql, params)).rows[0] ?? null) as never),
      valore: (sql, params) =>
        run(async () => {
          const r = (await esec.query(sql, params)).rows[0];
          return (r ? Object.values(r)[0] : null) as never;
        }),
      esegui: (sql, params) => run(async () => (await esec.query(sql, params)).affectedRows ?? 0),
      script: (sql) => run(async () => void (await esec.exec(sql))),
      tx: (fn) =>
        diretto
          ? fn(sopra(esec, true)) // transazione già aperta: si annida nella stessa
          : inFila(() => pg.transaction((t) => fn(sopra(t as unknown as Esec, true)))),
      chiudi: () => pg.close(),
    };
  };
  return sopra(pg as unknown as Esec, false);
}

// --------------------------------------------------------------------------- istanza unica
let promessa: Promise<Db> | null = null;

/** Il database pronto all'uso, con lo schema applicato (una volta per processo). */
export function db(): Promise<Db> {
  if (!promessa) {
    promessa = (async () => {
      const url = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
      // i test non toccano mai un database vero: nella build di Vercel le variabili di produzione ci sono
      if (url && (process.env.VITEST || process.env.DB_MEMORIA === '1')) {
        throw new Error('Test o database in memoria con DATABASE_URL impostata: rifiutato per non toccare il database vero');
      }
      const d = url
        ? await creaPostgres(url)
        : await creaPglite(
            process.env.DB_MEMORIA === '1' ? null : path.resolve(process.env.DATI_LOCALI || '.dati-locali', 'pglite')
          );
      await d.script(SCHEMA_SQL);
      await dopoSchema(d);
      return d;
    })();
    promessa.catch(() => {
      promessa = null; // al prossimo tentativo si riprova (database non raggiungibile, password errata)
    });
  }
  return promessa;
}

/** Solo per i test: chiude e dimentica il database (il prossimo db() ne crea uno nuovo). */
export async function _azzeraDb(): Promise<void> {
  if (promessa) {
    const d = await promessa.catch(() => null);
    promessa = null;
    if (d) await d.chiudi();
  }
}
