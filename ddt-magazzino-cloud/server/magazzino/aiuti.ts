/**
 * Aiuti comuni del Magazzino (porting di app.py e importa_ddt.py): validazione dei campi con messaggi
 * per l'utente, numeri e date all'italiana, errori del database tradotti in frasi.
 * Le risposte d'errore del Magazzino hanno la chiave "errore" (la pagina legge quella).
 */
export class ApiError extends Error {
  constructor(messaggio: string, public status = 400, public extra: Record<string, unknown> = {}) {
    super(messaggio);
  }
}

type Corpo = Record<string, unknown>;

export function corpo(b: unknown): Corpo {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ApiError('Corpo JSON mancante o non valido');
  return b as Corpo;
}

export function testo(d: Corpo, campo: string, obbligatorio = false, maxlen = 200): string | null {
  const v = String(d[campo] ?? '').trim();
  if (obbligatorio && !v) throw new ApiError(`Campo obbligatorio: ${campo}`);
  return v.slice(0, maxlen) || null;
}

/** '1.234,5' → 1234.5; '14' → 14; non numerico → null. */
export function numeroIt(v: unknown): number | null {
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = String(v).trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  t = t.replace(/[^0-9.-]/g, '');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

export function numero(d: Corpo, campo: string, obbligatorio = false, positivo = false): number | null {
  const v = d[campo];
  if (v === null || v === undefined || v === '') {
    if (obbligatorio) throw new ApiError(`Campo obbligatorio: ${campo}`);
    return null;
  }
  const n = numeroIt(v);
  if (n === null) throw new ApiError(`Numero non valido: ${campo}`);
  if (positivo && n <= 0) throw new ApiError(`${campo} deve essere maggiore di zero`);
  return n;
}

export function intero(d: Corpo, campo: string, obbligatorio = false): number | null {
  const v = d[campo];
  if (v === null || v === undefined || v === '') {
    if (obbligatorio) throw new ApiError(`Campo obbligatorio: ${campo}`);
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n)) throw new ApiError(`Valore non valido: ${campo}`);
  return n;
}

export function scelta<T extends string>(d: Corpo, campo: string, valori: readonly T[], predefinito?: T): T {
  const v = String(d[campo] || predefinito || '').trim();
  if (!valori.includes(v as T)) throw new ApiError(`${campo} deve essere uno tra: ${valori.join(', ')}`);
  return v as T;
}

/** 0 se il campo dice "spento" (0, false, "0"), altrimenti 1: gli interi 0/1 dell'originale. */
export const attivoDa = (v: unknown) => (v === 0 || v === false || v === '0' ? 0 : 1);

/** '03/03/2026', '3-3-26', '2026-03-03' → '2026-03-03'; altro → ''. */
export function dataIso(v: unknown): string {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return valida(m[1], m[2], m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (!m) return '';
  return valida(m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]);
}
function valida(a: string, me: string, g: string): string {
  const d = new Date(Date.UTC(Number(a), Number(me) - 1, Number(g)));
  if (d.getUTCMonth() !== Number(me) - 1 || d.getUTCDate() !== Number(g)) return '';
  return `${a}-${me.padStart(2, '0')}-${g.padStart(2, '0')}`;
}

/** Data di oggi all'ora italiana, 'AAAA-MM-GG'. */
export function oggiRoma(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(d);
}

/** Le date ISO degli ultimi n giorni, fino a oggi compreso (ora italiana). */
export function ultimiGiorni(n: number): string[] {
  const oggi = oggiRoma();
  const base = new Date(`${oggi}T12:00:00Z`);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(base.getTime() - i * 86400000).toISOString().slice(0, 10));
  return out;
}

/** "%testo%" per LIKE/ILIKE, con % e _ dell'utente presi alla lettera. */
export const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

const CAMPI_UNICI: Record<string, string> = {
  codice: 'codice',
  codice_esterno: 'codice esterno (EAN)',
  targa: 'targa',
  matricola: 'matricola',
  nome: 'nome',
  descrizione_norm: 'descrizione e unità di misura',
};

/** Errore del database → frase per l'utente (il testo grezzo resta nel log). */
export function messaggioDb(e: { code?: string; constraint?: string; message?: string }): { status: number; messaggio: string } | null {
  if (e.code === '23505') {
    const vincolo = String(e.constraint || e.message || '');
    const campo = Object.keys(CAMPI_UNICI).find((c) => vincolo.includes(`_${c}_`) || vincolo.includes(`_${c}`));
    return { status: 409, messaggio: `Esiste già un elemento con lo stesso ${campo ? CAMPI_UNICI[campo] : 'valore'}: controlla e cambialo.` };
  }
  if (e.code === '23503') return { status: 409, messaggio: "L'elemento collegato non esiste più (articolo, mezzo o ubicazione): ricarica la pagina e riprova." };
  if (e.code === '23502') return { status: 400, messaggio: 'Manca un dato obbligatorio: compila tutti i campi richiesti.' };
  if (e.code === '23514' || e.code === '22P02' || e.code === '22003') return { status: 400, messaggio: 'Dato non accettato: controlla i valori e riprova.' };
  return null;
}
