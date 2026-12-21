// "><(((º> sabusabu <º)))><"
/**
 * rispostaJson.ts — dalla risposta incollata (di Gemini) al JSON con i fogli.
 *
 * Perché esiste: Gemini mette spesso una frase prima o dopo il JSON, o lo chiude in un blocco ```json.
 * La vista classica (app.tsx) e la vista a lotti (components/ImportaLotti.tsx) devono leggere la
 * risposta allo stesso modo, quindi la regola sta qui una volta sola.
 */
import { parseItNum } from './ddtChecks';

/** Il JSON dentro la risposta incollata: via i ``` e il testo che l'assistente mette prima o dopo. */
export function soloJson(testo: string): string {
  const pulito = testo.replace(/```(?:json)?/gi, '').trim();
  const inizio = pulito.indexOf('{');
  const fine = pulito.lastIndexOf('}');
  return inizio >= 0 && fine > inizio ? pulito.slice(inizio, fine + 1) : pulito;
}

export interface RispostaLetta {
  /** Il JSON ripulito, com'è da mandare al server. */
  json: string;
  parsed: { fileName?: unknown; sheets: Array<{ name?: unknown; headers?: unknown; rows?: unknown }> };
}

/** Legge la risposta incollata; lancia un errore con un messaggio per l'utente se non è un JSON con "sheets". */
export function leggiRisposta(testo: string): RispostaLetta {
  if (!testo.trim()) throw new Error('la risposta è vuota');
  const json = soloJson(testo);
  let parsed: RispostaLetta['parsed'];
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    throw new Error(`non è un JSON valido (${(e as Error).message})`);
  }
  if (!parsed || !Array.isArray(parsed.sheets)) throw new Error('nel JSON manca "sheets"');
  return { json, parsed };
}

// Colonne che contengono la quantità nel foglio di dettaglio dei vari tipi di documento.
const COLONNE_QUANTITA = ['m³', 'Quantità', 'Quantità Mc', "Q.TA' [kg]", 'Importo'];

/** Riassunto di una risposta per l'elenco del lotto: fogli, righe del primo foglio, totale della quantità. */
export function riassuntoRisposta(parsed: RispostaLetta['parsed']): { fogli: number; righe: number; totale: string } {
  const primo = parsed.sheets[0];
  const righe = primo && Array.isArray(primo.rows) ? (primo.rows as unknown[][]) : [];
  const headers = primo && Array.isArray(primo.headers) ? (primo.headers as unknown[]).map(String) : [];
  const colonna = COLONNE_QUANTITA.find((c) => headers.includes(c));
  let totale = '';
  if (colonna) {
    const i = headers.indexOf(colonna);
    const somma = righe.reduce((s, r) => {
      const v = Array.isArray(r) ? r[i] : undefined;
      const n = typeof v === 'number' ? v : parseItNum(v);
      return Number.isFinite(n) ? s + n : s;
    }, 0);
    if (somma > 0) totale = `${colonna} ${somma.toLocaleString('it-IT', { maximumFractionDigits: 2 })}`;
  }
  return { fogli: parsed.sheets.length, righe: righe.length, totale };
}
