// "><(((º> sabusabu <º)))><"
/**
 * cellaSicura.ts — cosa può finire in una cella di un Excel generato dal Lettore DDT.
 *
 * Perché esiste (revisione di sicurezza del 30/12/2026, falla n. 3): le righe di un'estrazione arrivano
 * dal browser (POST /paniere, POST /claude-to-excel) o da un file JSON, e i writer facevano
 * `cell.value = valore` senza guardare il tipo. Per exceljs una cella-OGGETTO non è testo:
 * `{ "formula": "HYPERLINK(...)" }` diventa una formula vera, `{ "hyperlink": ... }` un collegamento,
 * `{ "richText": ... }` testo formattato. Un utente normale metteva una riga così nel paniere condiviso
 * della commessa e il collega (o l'amministratore) che premeva «Unisci» scaricava un .xlsx con dentro
 * una formula attiva. La protezione «le stringhe che cominciano con = restano testo» c'era già, ma
 * valeva solo per le stringhe.
 *
 * Regola unica, usata da TUTTI i writer (excelService.ts, registroFirExcel.ts), da mergeSheets.ts e
 * all'ingresso dei dati (paniere.ts, claude.routes.ts): in una cella entrano solo stringhe, numeri
 * finiti, booleani e null. Qualunque altra cosa (oggetti, array, date, numeri non finiti) diventa il
 * suo TESTO, così chi controlla l'Excel vede cosa era arrivato invece di una formula.
 *
 * Qui sta anche la forma dei fogli: `rows` deve essere un elenco di elenchi. Un "foglio" con
 * `rows: [{ "length": 1000000000 }]` faceva girare il writer per un miliardo di celle (memoria
 * esaurita) con una sola richiesta di un utente qualunque.
 */

/** I soli valori ammessi in una cella. */
export type Cella = string | number | boolean | null;

/** Limite di Excel per il testo di una cella: oltre, il file si apre con la richiesta di "riparazione". */
export const MAX_TESTO_CELLA = 32767;

/** Testo di qualcosa che testo non è: il JSON per oggetti e array (si legge cosa c'era), String() per il resto. */
function comeTesto(v: unknown): string {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString();
  if (typeof v === 'object' && v !== null) {
    try {
      const json = JSON.stringify(v);
      if (typeof json === 'string') return json.slice(0, MAX_TESTO_CELLA);
    } catch {
      /* riferimenti circolari o toJSON che lancia: sotto c'è String() */
    }
  }
  try {
    return String(v).slice(0, MAX_TESTO_CELLA);
  } catch {
    return ''; // oggetto senza toString utilizzabile
  }
}

/**
 * Valore da scrivere in una cella. Stringhe, numeri finiti, booleani e null passano come sono;
 * undefined diventa null (cella vuota); tutto il resto diventa testo e non può più essere una formula.
 */
export function valoreCella(v: unknown): Cella {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  return comeTesto(v);
}

/** Testo per nomi di foglio, intestazioni, descrizioni e riepilogo ('' se manca). */
export function testoSicuro(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v : comeTesto(v);
}

/** Righe come elenco di elenchi di celle ammesse: ciò che non è un elenco si scarta. */
export function righeSicure(rows: unknown): Cella[][] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(Array.isArray).map((riga: unknown[]) => riga.map(valoreCella));
}

/** Foglio nella forma che i writer si aspettano, qualunque cosa sia arrivata. */
export interface FoglioSicuro {
  name: string;
  description: string;
  headers: string[];
  rows: Cella[][];
}

/**
 * Fogli pronti per essere scritti o impilati. Ciò che non è un oggetto-foglio si scarta; nome mancante
 * = 'Foglio' (come hanno sempre fatto writer e unione). I nomi restano interi: il taglio a 31 caratteri
 * lo fa chi scrive.
 */
export function fogliSicuri(sheets: unknown): FoglioSicuro[] {
  if (!Array.isArray(sheets)) return [];
  const fogli: FoglioSicuro[] = [];
  for (const s of sheets) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const f = s as Record<string, unknown>;
    fogli.push({
      name: testoSicuro(f.name) || 'Foglio',
      description: testoSicuro(f.description),
      headers: Array.isArray(f.headers) ? f.headers.map(testoSicuro) : [],
      rows: righeSicure(f.rows),
    });
  }
  return fogli;
}

/**
 * Ripulisce SUL POSTO un'estrazione appena arrivata (dal browser o da un file), prima che venga
 * salvata nel paniere o in archivio: da lì la leggono anche il registro consegne, SkyTower e il
 * Magazzino, non solo i writer Excel. Tocca soltanto ciò che finisce in una cella (`summary` e, per
 * ogni foglio, `name`, `description`, `headers`, `rows`) e solo se c'è: gli altri campi
 * (fileName, firmaDigitale, …) restano come sono, e un'estrazione già ben formata esce identica.
 * `sheets` che non è un elenco diventa un elenco vuoto (come un'estrazione senza fogli).
 */
export function ripulisciEstrazione<T>(parsed: T): T {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const dati = parsed as Record<string, unknown>;
  if (dati.summary !== undefined && typeof dati.summary !== 'string') {
    dati.summary = testoSicuro(dati.summary);
  }
  if (dati.sheets === undefined) return parsed;
  if (!Array.isArray(dati.sheets)) {
    dati.sheets = [];
    return parsed;
  }
  dati.sheets = dati.sheets.filter(
    (s: unknown) => !!s && typeof s === 'object' && !Array.isArray(s)
  );
  for (const f of dati.sheets as Record<string, unknown>[]) {
    if (f.name !== undefined && typeof f.name !== 'string') f.name = testoSicuro(f.name);
    if (f.description !== undefined && typeof f.description !== 'string') {
      f.description = testoSicuro(f.description);
    }
    if (f.headers !== undefined) {
      f.headers = Array.isArray(f.headers) ? f.headers.map(testoSicuro) : [];
    }
    if (f.rows !== undefined) f.rows = righeSicure(f.rows);
  }
  return parsed;
}
