/**
 * Codici a barre e riconoscimento delle scansioni (porting di codici.py).
 *  - Code 128 (set B) disegnato in SVG con un encoder nostro;
 *  - QR in SVG con la libreria qrcode;
 *  - codici interni progressivi MAG-00001, MEZ-00001, UBI-00001;
 *  - risolvi: cosa c'è dietro un codice scansionato (codice interno, EAN, targa, matricola).
 */
import QRCode from 'qrcode';
import type { Db } from '../db/index';

const CODE128 = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 ' +
  '122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 ' +
  '322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 ' +
  '112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 ' +
  '331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 ' +
  '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 ' +
  '124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 ' +
  '411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ');
const START_B = 104;
const STOP = 106;

export class CodiceError extends Error {}

export function code128Valori(testo: string): number[] {
  if (!testo) throw new CodiceError('testo vuoto');
  const valori = [START_B];
  for (const ch of testo) {
    const v = ch.charCodeAt(0) - 32;
    if (v < 0 || v > 95 || ch.length !== 1) throw new CodiceError(`carattere non codificabile in Code 128 B: ${JSON.stringify(ch)}`);
    valori.push(v);
  }
  let somma = START_B;
  valori.slice(1).forEach((v, i) => (somma += (i + 1) * v));
  valori.push(somma % 103);
  return valori;
}

const xml = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function code128Svg(testo: string, altezza = 48, modulo = 2, quiet = 10, testoSotto = true): string {
  const valori = [...code128Valori(testo), STOP];
  let x = quiet;
  const barre: string[] = [];
  for (const v of valori) {
    [...CODE128[v]].forEach((w, i) => {
      const n = Number(w);
      if (i % 2 === 0) barre.push(`<rect x="${x * modulo}" y="0" width="${n * modulo}" height="${altezza}"/>`);
      x += n;
    });
  }
  x += quiet;
  const larghezza = x * modulo;
  const hTot = altezza + (testoSotto ? 14 : 0);
  const etichetta = testoSotto
    ? `<text x="${larghezza / 2}" y="${altezza + 11}" text-anchor="middle" font-family="monospace" font-size="11">${xml(testo)}</text>`
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${larghezza} ${hTot}" width="${larghezza}" height="${hTot}" ` +
    `shape-rendering="crispEdges" fill="#212326">${barre.join('')}${etichetta}</svg>`
  );
}

export async function qrSvg(testo: string): Promise<string> {
  const svg = await QRCode.toString(testo, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#212326', light: '#ffffff' } });
  return svg.replace('<svg ', '<svg class="qr" ');
}

/** Chiave di confronto delle descrizioni: minuscolo, senza accenti, spazi e punteggiatura compressi. */
export function normalizza(testo: unknown): string {
  return String(testo ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

/** Il lettore può aggiungere a capo o spazi; le targhe arrivano anche minuscole. */
export const normalizzaCodice = (c: unknown) => String(c ?? '').replace(/\s+/g, '').toUpperCase();

const TABELLE = new Set(['articoli', 'mezzi', 'ubicazioni']);

/** MAG-00001, MAG-00002...: il progressivo dopo il più alto già in tabella. */
export async function prossimoCodice(d: Db, tabella: 'articoli' | 'mezzi' | 'ubicazioni', prefisso: string): Promise<string> {
  if (!TABELLE.has(tabella)) throw new Error('tabella non ammessa');
  const n = await d.valore<number>(
    `SELECT COALESCE(MAX(CASE WHEN substr(codice, $2) ~ '^[0-9]+$' THEN substr(codice, $2)::int END), 0)
     FROM ${tabella} WHERE codice LIKE $1`,
    [`${prefisso}-%`, prefisso.length + 2]
  );
  return `${prefisso}-${String(Number(n || 0) + 1).padStart(5, '0')}`;
}

/**
 * Inserisce una riga con il prossimo codice libero. Due persone che creano insieme possono prendere lo
 * stesso numero: chi arriva secondo trova il vincolo UNIQUE e riprova col numero dopo.
 */
export async function inserisciConCodice<T>(
  d: Db,
  tabella: 'articoli' | 'mezzi' | 'ubicazioni',
  prefisso: string,
  inserisci: (codice: string) => Promise<T>
): Promise<T> {
  for (let i = 0; ; i++) {
    const codice = await prossimoCodice(d, tabella, prefisso);
    try {
      return await inserisci(codice);
    } catch (e) {
      const err = e as { code?: string; constraint?: string; message?: string };
      const suCodice = err.code === '23505' && /codice_key|\(codice\)/.test(`${err.constraint} ${err.message}`);
      if (!suCodice || i >= 5) throw e;
    }
  }
}

/** Cosa c'è dietro un codice: {tipo, id} oppure null. Ordine: codice interno, EAN, targa, matricola. */
export async function risolvi(d: Db, codice: unknown): Promise<{ tipo: 'articolo' | 'mezzo' | 'ubicazione'; id: number } | null> {
  const c = normalizzaCodice(codice);
  if (!c) return null;
  for (const [tabella, tipo] of [['articoli', 'articolo'], ['mezzi', 'mezzo'], ['ubicazioni', 'ubicazione']] as const) {
    const r = await d.uno<{ id: number }>(`SELECT id FROM ${tabella} WHERE upper(codice) = $1`, [c]);
    if (r) return { tipo, id: r.id };
  }
  let r = await d.uno<{ id: number }>('SELECT id FROM articoli WHERE upper(codice_esterno) = $1 AND attivo = 1', [c]);
  if (r) return { tipo: 'articolo', id: r.id };
  r = await d.uno<{ id: number }>(
    "SELECT id FROM mezzi WHERE (upper(replace(targa, ' ', '')) = $1 OR upper(matricola) = $1) AND attivo = 1 ORDER BY id DESC",
    [c]
  );
  return r ? { tipo: 'mezzo', id: r.id } : null;
}
