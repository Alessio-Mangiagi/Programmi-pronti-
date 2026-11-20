/**
 * Archivio dei mezzi (20/11/2026): registro degli interventi fatti e documenti del mezzo.
 *
 * Registro (come manutenzioni.py della suite, stesse colonne Excel così lo stesso file va bene in tutti e
 * due): ogni intervento ha data, tipo, descrizione e, se si sanno, ore motore, km, officina, chi l'ha
 * fatto, costo e note. Si scrive a mano dalla scheda del mezzo, si carica da Excel/CSV (storico passato)
 * o nasce da una scadenza segnata "fatta". Lo stesso intervento non entra due volte (colonna chiave).
 *
 * Documenti: libretto, assicurazione, certificati, manuali, fatture... in PDF, JPEG o PNG, nel database
 * (su Vercel non c'è un disco). Il tipo lo decidono i primi byte del file, non il nome. Viaggiano in
 * base64 dentro il JSON (le scritture accettano solo JSON): al massimo DOC_MAX_BYTE a file.
 *
 *   POST   /api/mezzi/:id/interventi     { data, tipo, descrizione, ore, km, officina, eseguita_da, costo, note }
 *   PUT    /api/interventi/:id           stessi campi
 *   DELETE /api/interventi/:id           solo amministratori
 *   GET    /api/interventi/modello       modello Excel (?mezzo_id= lo precompila con il codice del mezzo)
 *   POST   /api/interventi/importa       { nome, dati (base64), mezzo_id?, conferma? } anteprima, poi salvataggio
 *   POST   /api/mezzi/:id/documenti      { nome, dati (base64), categoria, titolo?, scade_il?, intervento_id? }
 *   GET    /api/documenti/:id            il file (?scarica=1 come allegato)
 *   DELETE /api/documenti/:id            solo amministratori
 */
import crypto from 'crypto';
import ExcelJS from 'exceljs';
import express, { Request, Response } from 'express';
import path from 'path';
import { db, type Db } from '../db/index';
import { registra } from '../attivita';
import { ApiError, corpo, dataIso } from './aiuti';
import { controllaMezzo } from './limitati';

const router = express.Router();

export const TIPI_INTERVENTO = {
  ordinaria: 'Tagliando / ordinaria',
  straordinaria: 'Riparazione / straordinaria',
  revisione: 'Revisione / collaudo',
  verifica: 'Verifica periodica',
  gomme: 'Gomme / cingoli',
  altro: 'Altro',
} as const;
export type TipoIntervento = keyof typeof TIPI_INTERVENTO;

export const CATEGORIE_DOCUMENTO = {
  libretto: 'Libretto / carta di circolazione',
  assicurazione: 'Assicurazione',
  revisione: 'Revisione / collaudo',
  certificato: 'Certificato / dichiarazione CE',
  manuale: "Manuale d'uso e manutenzione",
  fattura: 'Fattura / preventivo',
  rapporto: "Rapporto d'intervento",
  altro: 'Altro',
} as const;
type Categoria = keyof typeof CATEGORIE_DOCUMENTO;

/** Un documento grezzo al massimo: in base64 diventa ~3,9 MB, sotto i 4 MB del corpo JSON. */
export const DOC_MAX_BYTE = 2_900_000;
/** Spazio totale dei documenti: il piano gratuito di Neon ha 512 MB per tutto il database. */
const DOC_MAX_TOTALE = Number(process.env.DOCUMENTI_MAX_MB || 300) * 1_000_000;
const IMPORT_MAX_RIGHE = 2000;
const MAXLEN = { descrizione: 500, officina: 120, eseguita_da: 80, note: 500 } as const;

// Parole che chi compila l'Excel scrive davvero nella colonna Tipo (normalizzate con norm()).
const SINONIMI_TIPO: Record<string, TipoIntervento> = {
  ordinaria: 'ordinaria', 'manutenzione ordinaria': 'ordinaria', tagliando: 'ordinaria', 'tagliando ordinaria': 'ordinaria',
  programmata: 'ordinaria', periodica: 'ordinaria',
  straordinaria: 'straordinaria', 'manutenzione straordinaria': 'straordinaria', riparazione: 'straordinaria',
  'riparazione straordinaria': 'straordinaria', guasto: 'straordinaria', intervento: 'straordinaria',
  revisione: 'revisione', 'revisione collaudo': 'revisione', collaudo: 'revisione',
  verifica: 'verifica', 'verifica periodica': 'verifica', verifiche: 'verifica', controllo: 'verifica', ispezione: 'verifica',
  gomme: 'gomme', 'gomme cingoli': 'gomme', pneumatici: 'gomme', cingoli: 'gomme', gomma: 'gomme',
  altro: 'altro', varie: 'altro',
};

type Campo = 'mezzo' | 'data' | 'tipo' | 'descrizione' | 'ore' | 'km' | 'officina' | 'eseguita_da' | 'costo' | 'note';
/** Colonne del modello Excel: (campo, intestazione del modello, altre intestazioni accettate). */
export const COLONNE: ReadonlyArray<readonly [Campo, string, readonly string[]]> = [
  ['mezzo', 'Mezzo (codice, targa o matricola)', ['mezzo', 'codice mezzo', 'codice', 'targa', 'matricola', 'targa matricola', 'targa o matricola', 'codice o targa', 'mezzo codice targa o matricola']],
  ['data', 'Data', ['data', 'data intervento', 'data manutenzione', 'data lavori', 'giorno']],
  ['tipo', 'Tipo', ['tipo', 'tipo intervento', 'tipo manutenzione', 'tipologia', 'categoria']],
  ['descrizione', 'Descrizione lavori', ['descrizione', 'descrizione lavori', 'lavori', 'lavori eseguiti', 'intervento', 'descrizione intervento', 'operazioni', 'operazioni eseguite']],
  ['ore', 'Ore motore', ['ore', 'ore motore', 'contaore', 'ore lavoro', 'ore di lavoro', 'ore macchina']],
  ['km', 'Km', ['km', 'chilometri', 'contachilometri', 'contakm', 'km percorsi']],
  ['officina', 'Officina / fornitore', ['officina', 'fornitore', 'officina fornitore', 'ditta', 'officina ditta']],
  ['eseguita_da', 'Eseguita da', ['eseguita da', 'eseguito da', 'meccanico', 'tecnico', 'operatore']],
  ['costo', 'Costo €', ['costo', 'costo euro', 'importo', 'spesa', 'prezzo', 'costo totale', 'totale']],
  ['note', 'Note', ['note', 'annotazioni', 'osservazioni']],
];

export interface DatiIntervento {
  data: string;
  tipo: TipoIntervento;
  descrizione: string;
  ore: number | null;
  km: number | null;
  officina: string | null;
  eseguita_da: string | null;
  costo: number | null;
  note: string | null;
}

// ----------------------------------------------------------------------------- conversioni tolleranti
/** Testo per i confronti: minuscolo, senza accenti, solo lettere e cifre separate da uno spazio. */
export function norm(t: unknown): string {
  return String(t ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const isoDaDate = (d: Date) => d.toISOString().slice(0, 10);

/** Valore di una cella come testo pulito (interi senza ",0", date gg/mm/aaaa). */
export function testoCella(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'sì' : 'no';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (v instanceof Date) return isoDaDate(v).split('-').reverse().join('/');
  return String(v).trim();
}

/** Una data scritta in qualunque modo sensato (o una data/numero di serie di Excel) → AAAA-MM-GG; vuota → null. */
export function dataDa(v: unknown, campo = 'Data'): string | null {
  if (v === null || v === undefined || v === '') return null;
  let iso = '';
  if (v instanceof Date) iso = Number.isNaN(v.getTime()) ? '' : isoDaDate(v);
  else if (typeof v === 'number') iso = v > 0 && v < 100000 ? isoDaDate(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000)) : '';
  else {
    const t = String(v).trim();
    if (!t) return null;
    iso = dataIso(t.replace('T', ' ').split(' ')[0]);
  }
  const anno = Number(iso.slice(0, 4));
  if (!iso || anno < 1950 || anno > 2100) throw new ApiError(`${campo} non valida: «${testoCella(v)}». Scrivila come gg/mm/aaaa.`);
  return iso;
}

/**
 * Numero all'italiana o all'inglese → number; vuoto → null; negativo → errore. L'ultimo separatore
 * è quello dei decimali ("1.234,50", "1,234.50"); "1.500" (un punto e tre cifre) vale 1500, come lo
 * intende chi scrive in italiano; simboli e unità ("€ 300", "1.200 h", "80000 km") si ignorano.
 */
export function numeroDa(v: unknown, campo: string): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') throw new ApiError(`${campo}: serve un numero, non «${testoCella(v)}».`);
  let n: number;
  if (typeof v === 'number') n = v;
  else {
    let t = String(v).replace(/\s/g, '').replace(/[^0-9,.-]/g, '');
    if (!t || t === '-' || t === '.' || t === ',') {
      if (!String(v).trim()) return null;
      throw new ApiError(`${campo}: serve un numero, non «${testoCella(v)}».`);
    }
    if (t.includes(',') && t.includes('.')) {
      const decimali = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
      t = t.split(decimali === ',' ? '.' : ',').join('').replace(',', '.');
    } else if (t.includes(',')) {
      t = (t.match(/,/g) || []).length === 1 ? t.replace(',', '.') : t.split(',').join('');
    } else if ((t.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(t)) {
      t = t.split('.').join('');
    }
    n = Number(t);
    if (!Number.isFinite(n)) throw new ApiError(`${campo}: serve un numero, non «${testoCella(v)}».`);
  }
  if (!Number.isFinite(n)) throw new ApiError(`${campo}: numero non valido.`);
  if (n < 0) throw new ApiError(`${campo}: non può essere negativo.`);
  return n;
}

/** Tipo da un testo libero ("Tagliando 500h", "REVISIONE", "riparazione"). Vuoto → altro. */
export function tipoDa(v: unknown): TipoIntervento {
  const t = norm(testoCella(v));
  if (!t) return 'altro';
  if (t in TIPI_INTERVENTO) return t as TipoIntervento;
  for (const [k, nome] of Object.entries(TIPI_INTERVENTO)) if (t === norm(nome)) return k as TipoIntervento;
  if (SINONIMI_TIPO[t]) return SINONIMI_TIPO[t];
  const primo = t.split(' ')[0];
  if (SINONIMI_TIPO[primo]) return SINONIMI_TIPO[primo];
  throw new ApiError(`Tipo «${testoCella(v)}» non riconosciuto. Usa uno di: ${Object.values(TIPI_INTERVENTO).join(', ')}.`);
}

/** Dati di un intervento (dal form o da una riga Excel) → puliti. Errore con il primo problema. */
export function validaIntervento(d: Record<string, unknown>): DatiIntervento {
  const data = dataDa(d.data, 'Data');
  if (!data) throw new ApiError("Manca la data dell'intervento.");
  if (data > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new ApiError("La data dell'intervento è nel futuro: per i lavori da fare usa «Nuova scadenza».");
  const tipo = tipoDa(d.tipo);
  let descrizione = testoCella(d.descrizione);
  if (!descrizione) {
    if (!testoCella(d.tipo)) throw new ApiError('Manca la descrizione dei lavori.');
    descrizione = TIPI_INTERVENTO[tipo];
  }
  const t = (campo: keyof typeof MAXLEN) => testoCella(d[campo]).slice(0, MAXLEN[campo]) || null;
  return {
    data,
    tipo,
    descrizione: descrizione.slice(0, MAXLEN.descrizione),
    ore: numeroDa(d.ore, 'Ore motore'),
    km: numeroDa(d.km, 'Km'),
    officina: t('officina'),
    eseguita_da: t('eseguita_da'),
    costo: numeroDa(d.costo, 'Costo'),
    note: t('note'),
  };
}

/** Impronta per riconoscere i doppioni. Officina e note non contano: correggerle non fa un intervento nuovo. */
export function chiaveIntervento(mezzoId: number, d: DatiIntervento): string {
  const num = (n: number | null) => (n == null ? '' : n.toFixed(2));
  const pezzi = [String(mezzoId), d.data, d.tipo, norm(d.descrizione), num(d.ore), num(d.km), num(d.costo)];
  return crypto.createHash('sha1').update(pezzi.join('|')).digest('hex');
}

// ----------------------------------------------------------------------------- scrittura
async function aggiornaOre(d: Db, mezzoId: number, ore: number | null): Promise<void> {
  if (ore == null) return;
  // i contaore vanno solo avanti: un intervento vecchio con meno ore non tocca quello del mezzo
  await d.esegui('UPDATE mezzi SET ore_motore = $2, ore_aggiornate_il = now() WHERE id = $1 AND (ore_motore IS NULL OR ore_motore < $2)', [mezzoId, ore]);
}

async function inserisci(d: Db, mezzoId: number, dati: DatiIntervento, utente: string, origine: 'manuale' | 'excel', file?: string): Promise<number | null> {
  const r = await d.uno<{ id: number }>(
    `INSERT INTO interventi_mezzi (mezzo_id, data, tipo, descrizione, ore, km, officina, eseguita_da, costo, note, origine, file_origine, chiave, utente)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) ON CONFLICT (chiave) DO NOTHING RETURNING id`,
    [mezzoId, dati.data, dati.tipo, dati.descrizione, dati.ore, dati.km, dati.officina, dati.eseguita_da, dati.costo, dati.note, origine, file?.slice(0, 200) || null, chiaveIntervento(mezzoId, dati), utente]
  );
  if (r) await aggiornaOre(d, mezzoId, dati.ore);
  return r?.id ?? null;
}

const TIPO_DA_SCADENZA: Record<string, TipoIntervento> = { tagliando: 'ordinaria', revisione: 'revisione', verifica: 'verifica' };

/** Una scadenza segnata "fatta" entra nel registro degli interventi (chiamata da scadenze.ts, nella stessa transazione). */
export async function interventoDaScadenza(
  t: Db,
  s: { id: number; mezzo_id: number; tipo: string; descrizione: string | null },
  quando: string,
  ore: number | null,
  nota: string | null,
  utente: string
): Promise<void> {
  const descrizione = s.descrizione || s.tipo.charAt(0).toUpperCase() + s.tipo.slice(1);
  await t.esegui(
    `INSERT INTO interventi_mezzi (mezzo_id, data, tipo, descrizione, ore, note, scadenza_id, origine, chiave, utente)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'scadenza', $8, $9) ON CONFLICT (chiave) DO NOTHING`,
    [s.mezzo_id, quando, TIPO_DA_SCADENZA[s.tipo] || 'altro', descrizione, ore, nota, s.id, `scadenza-${s.id}`, utente]
  );
}

// ----------------------------------------------------------------------------- letture per la scheda
export async function interventiMezzo(d: Db, mezzoId: number) {
  return d.q(
    `SELECT i.id, to_char(i.data, 'YYYY-MM-DD') AS data, i.tipo, i.descrizione, i.ore, i.km, i.officina, i.eseguita_da, i.costo, i.note,
            i.origine, i.utente, (SELECT COUNT(*)::int FROM documenti_mezzi dm WHERE dm.intervento_id = i.id) AS documenti
     FROM interventi_mezzi i WHERE i.mezzo_id = $1 ORDER BY i.data DESC, i.id DESC LIMIT 500`,
    [mezzoId]
  );
}

export async function documentiMezzo(d: Db, mezzoId: number) {
  return d.q(
    `SELECT id, intervento_id, categoria, titolo, nome_file, tipo_file, byte, to_char(scade_il, 'YYYY-MM-DD') AS scade_il, utente, caricato_il
     FROM documenti_mezzi WHERE mezzo_id = $1 ORDER BY categoria, caricato_il DESC`,
    [mezzoId]
  );
}

// ----------------------------------------------------------------------------- Excel e CSV
/** Valore di una cella di exceljs → testo, numero, booleano o Date. */
function valoreCella(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v !== 'object') return v;
  const o = v as { richText?: Array<{ text: string }>; text?: unknown; result?: unknown; error?: unknown; hyperlink?: string };
  if (Array.isArray(o.richText)) return o.richText.map((p) => p.text).join('');
  if ('result' in o) return valoreCella(o.result);
  if ('text' in o) return valoreCella(o.text);
  if ('error' in o) return null;
  return String(v);
}

function righeCsv(buf: Buffer): unknown[][] {
  let testo = buf.toString('utf8').replace(/^\uFEFF/, '');
  if (testo.includes('\uFFFD')) testo = new TextDecoder('windows-1252').decode(buf); // CSV salvato da Excel italiano
  const prima = testo.split(/\r?\n/, 1)[0] || '';
  const conta = (c: string) => prima.split(c).length - 1;
  const sep = [';', '\t', ','].reduce((a, b) => (conta(b) > conta(a) ? b : a), ';');
  const righe: string[][] = [];
  let riga: string[] = [];
  let cella = '';
  let virgolette = false;
  for (let i = 0; i < testo.length; i++) {
    const c = testo[i];
    if (virgolette) {
      if (c === '"' && testo[i + 1] === '"') { cella += '"'; i++; }
      else if (c === '"') virgolette = false;
      else cella += c;
    } else if (c === '"') virgolette = true;
    else if (c === sep) { riga.push(cella); cella = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && testo[i + 1] === '\n') i++;
      riga.push(cella); righe.push(riga); riga = []; cella = '';
    } else cella += c;
  }
  if (cella || riga.length) { riga.push(cella); righe.push(riga); }
  return righe;
}

/** Il file caricato → righe di celle (.xlsx: foglio "Manutenzioni" se c'è, altrimenti il primo con le intestazioni). */
export async function righeDaFile(nome: string, buf: Buffer): Promise<unknown[][]> {
  const n = nome.toLowerCase();
  if (n.endsWith('.xls')) throw new ApiError('I file .xls (Excel 97-2003) non si leggono: aprilo in Excel e salvalo come .xlsx.');
  if (n.endsWith('.csv') || n.endsWith('.txt')) return righeCsv(buf);
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new ApiError('Il file non è un Excel .xlsx né un CSV.');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new ApiError('Il file Excel non si apre: salvalo di nuovo come .xlsx e riprova.');
  }
  const fogli: Array<{ nome: string; righe: unknown[][] }> = [];
  wb.eachSheet((ws) => {
    const righe: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, i) => {
      righe[i - 1] = (row.values as unknown[]).slice(1).map(valoreCella);
    });
    for (let i = 0; i < righe.length; i++) if (!righe[i]) righe[i] = [];
    fogli.push({ nome: ws.name, righe });
  });
  if (!fogli.length) throw new ApiError('Il file Excel non contiene fogli con dati.');
  const ordinati = [...fogli.filter((f) => norm(f.nome) === 'manutenzioni'), ...fogli.filter((f) => norm(f.nome) !== 'manutenzioni')];
  return (ordinati.find((f) => trovaIntestazioni(f.righe).riga != null) || ordinati[0]).righe;
}

const ALIAS: Record<string, Campo> = Object.fromEntries(COLONNE.flatMap(([campo, intest, altri]) => [intest, ...altri].map((a) => [norm(a), campo])));

/** La riga delle intestazioni fra le prime 15: almeno due colonne riconosciute, fra cui la data o la descrizione. */
export function trovaIntestazioni(righe: unknown[][]): { riga: number | null; mappa: Map<number, Campo>; ignorate: string[] } {
  for (let i = 0; i < Math.min(righe.length, 15); i++) {
    const mappa = new Map<number, Campo>();
    const ignorate: string[] = [];
    (righe[i] || []).forEach((cella, j) => {
      const campo = ALIAS[norm(testoCella(cella))];
      if (campo && ![...mappa.values()].includes(campo)) mappa.set(j, campo);
      else if (testoCella(cella)) ignorate.push(testoCella(cella));
    });
    const campi = [...mappa.values()];
    if (mappa.size >= 2 && (campi.includes('data') || campi.includes('descrizione'))) return { riga: i, mappa, ignorate };
  }
  return { riga: null, mappa: new Map(), ignorate: [] };
}

const normId = (v: unknown) => testoCella(v).replace(/[\s\-./]/g, '').toUpperCase();
type MezzoBreve = { id: number; codice: string; targa: string | null; nome: string };

export interface RigaAnalisi {
  riga: number;
  mezzo: MezzoBreve | null;
  dati: DatiIntervento | null;
  esito: 'ok' | 'doppione' | 'errore';
  errore: string | null;
  grezzi: Record<string, string>;
}

/** Controlla le righe senza salvare (anteprima). mezzoPredefinito vale per le righe con la colonna Mezzo vuota. */
export async function analizza(d: Db, righe: unknown[][], mezzoPredefinito: number | null) {
  const { riga: iInt, mappa, ignorate } = trovaIntestazioni(righe);
  if (iInt == null) throw new ApiError('Non trovo la riga delle intestazioni (Data, Tipo, Descrizione lavori...): scarica il modello Excel e copia lì gli interventi.');
  if (![...mappa.values()].includes('mezzo') && !mezzoPredefinito) {
    throw new ApiError('Nel file manca la colonna «Mezzo (codice, targa o matricola)»: aggiungila oppure carica il file dalla scheda del mezzo, così vale per quel mezzo.');
  }
  const corpoFile = righe.slice(iInt + 1);
  if (corpoFile.length > IMPORT_MAX_RIGHE) throw new ApiError(`Troppe righe (${corpoFile.length}): al massimo ${IMPORT_MAX_RIGHE} per file, dividilo.`);
  const mezzi = await d.q<{ id: number; codice: string; tipo_mezzo: string | null; marca: string | null; modello: string | null; targa: string | null; matricola: string | null }>(
    'SELECT id, codice, tipo_mezzo, marca, modello, targa, matricola FROM mezzi'
  );
  const breve = (m: (typeof mezzi)[number]): MezzoBreve => ({ id: m.id, codice: m.codice, targa: m.targa, nome: [m.tipo_mezzo, m.marca, m.modello].filter(Boolean).join(' ') });
  const indice = new Map<string, MezzoBreve[]>();
  for (const m of mezzi) {
    for (const k of new Set([normId(m.codice), normId(m.targa), normId(m.matricola)])) {
      if (!k) continue;
      if (!indice.has(k)) indice.set(k, []);
      indice.get(k)!.push(breve(m));
    }
  }
  const predefinito = mezzoPredefinito ? mezzi.find((m) => m.id === mezzoPredefinito) : null;
  if (mezzoPredefinito && !predefinito) throw new ApiError('Mezzo non trovato', 404);
  const gia = new Set((await d.q<{ chiave: string }>('SELECT chiave FROM interventi_mezzi')).map((r) => r.chiave));
  const visti = new Set<string>();
  const esiti: RigaAnalisi[] = [];
  corpoFile.forEach((r, k) => {
    const valori: Record<string, unknown> = {};
    for (const [j, campo] of mappa) valori[campo] = r[j] ?? null;
    const pieni = Object.entries(valori).filter(([, v]) => testoCella(v)).map(([c]) => c);
    if (!pieni.length || (pieni.length === 1 && pieni[0] === 'mezzo')) return;
    const voce: RigaAnalisi = {
      riga: iInt + k + 2,
      mezzo: null,
      dati: null,
      esito: 'ok',
      errore: null,
      grezzi: Object.fromEntries(['mezzo', 'data', 'tipo', 'descrizione', 'costo'].map((c) => [c, testoCella(valori[c])])),
    };
    try {
      const idMezzo = testoCella(valori.mezzo);
      if (idMezzo) {
        const trovati = indice.get(normId(idMezzo)) || [];
        if (!trovati.length) throw new ApiError(`Mezzo «${idMezzo}» non trovato: usa il codice MEZ-…, la targa o la matricola.`);
        if (new Set(trovati.map((t) => t.id)).size > 1) throw new ApiError(`«${idMezzo}» corrisponde a più mezzi: usa il codice MEZ-… del mezzo.`);
        voce.mezzo = trovati[0];
      } else if (predefinito) voce.mezzo = breve(predefinito);
      else throw new ApiError('Manca il mezzo (codice, targa o matricola).');
      voce.dati = validaIntervento(valori);
      const impronta = chiaveIntervento(voce.mezzo.id, voce.dati);
      if (gia.has(impronta)) Object.assign(voce, { esito: 'doppione', errore: 'Già registrato' });
      else if (visti.has(impronta)) Object.assign(voce, { esito: 'doppione', errore: 'Ripetuto nel file' });
      visti.add(impronta);
    } catch (e) {
      Object.assign(voce, { esito: 'errore', errore: (e as Error).message });
    }
    esiti.push(voce);
  });
  return {
    righe: esiti,
    valide: esiti.filter((e) => e.esito === 'ok').length,
    doppioni: esiti.filter((e) => e.esito === 'doppione').length,
    errori: esiti.filter((e) => e.esito === 'errore').length,
    colonne: { riconosciute: [...mappa.values()].map((c) => COLONNE.find((x) => x[0] === c)![1]), ignorate },
  };
}

// ----------------------------------------------------------------------------- aiuti delle rotte
const idDa = (req: Request, nome = 'id') => {
  const n = Number(req.params[nome]);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError('Identificativo non valido');
  return n;
};
const chi = (req: Request) => req.utente!.username;
const reg = (d: Db, req: Request, azione: string, mezzoId: number | null, descrizione: string) =>
  registra(d, req, { programma: 'magazzino', azione, oggetto: 'mezzo', oggettoId: mezzoId, descrizione });

async function mezzo(d: Db, id: number): Promise<{ id: number; codice: string }> {
  const m = await d.uno<{ id: number; codice: string }>('SELECT id, codice FROM mezzi WHERE id = $1', [id]);
  if (!m) throw new ApiError('Mezzo non trovato', 404);
  return m;
}

function base64(v: unknown, massimo: number, cosa: string): Buffer {
  const s = String(v ?? '').replace(/^data:[^;,]*;base64,/, '');
  if (!s || !/^[A-Za-z0-9+/=\s]+$/.test(s)) throw new ApiError(`${cosa}: dati non validi`);
  const buf = Buffer.from(s, 'base64');
  if (buf.length < 8) throw new ApiError(`${cosa}: file vuoto`);
  if (buf.length > massimo) throw new ApiError(`${cosa}: troppo grande (${(buf.length / 1e6).toFixed(1)} MB, massimo ${(massimo / 1e6).toFixed(1)} MB). Per un PDF, comprimilo o dividilo.`);
  return buf;
}

/** Il tipo del file dai primi byte: solo PDF, JPEG e PNG. */
export function tipoFile(buf: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

const nomeFile = (v: unknown, ripiego: string) =>
  path.basename(String(v ?? '')).replace(/[\u0000-\u001f\u007f"\\]/g, '').trim().slice(0, 150) || ripiego;

// ----------------------------------------------------------------------------- rotte: interventi
router.post('/api/mezzi/:id/interventi', async (req: Request, res: Response) => {
  const d = await db();
  const m = await mezzo(d, idDa(req));
  await controllaMezzo(d, res, m.id);
  const dati = validaIntervento(corpo(req.body));
  const nuovo = await d.tx(async (t) => {
    const id = await inserisci(t, m.id, dati, chi(req), 'manuale');
    if (!id) throw new ApiError('Questo intervento è già registrato (stesso mezzo, data, tipo, descrizione, ore, km e costo).', 409);
    await reg(t, req, 'intervento', m.id, `${m.codice}: ${dati.descrizione} (${dati.data})`);
    return id;
  });
  res.status(201).json({ ok: true, id: nuovo });
});

router.put('/api/interventi/:id', async (req: Request, res: Response) => {
  const d = await db();
  const id = idDa(req);
  const prima = await d.uno<{ mezzo_id: number; origine: string }>('SELECT mezzo_id, origine FROM interventi_mezzi WHERE id = $1', [id]);
  if (!prima) throw new ApiError('Intervento non trovato', 404);
  const dati = validaIntervento(corpo(req.body));
  // quelli nati da una scadenza tengono la loro chiave (scadenza-N): la scadenza non si ripete
  const chiave = prima.origine === 'scadenza' ? null : chiaveIntervento(prima.mezzo_id, dati);
  try {
    await d.esegui(
      `UPDATE interventi_mezzi SET data = $2, tipo = $3, descrizione = $4, ore = $5, km = $6, officina = $7, eseguita_da = $8, costo = $9, note = $10,
              chiave = COALESCE($11, chiave) WHERE id = $1`,
      [id, dati.data, dati.tipo, dati.descrizione, dati.ore, dati.km, dati.officina, dati.eseguita_da, dati.costo, dati.note, chiave]
    );
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new ApiError('Con queste correzioni diventa uguale a un intervento già registrato.', 409);
    throw e;
  }
  await aggiornaOre(d, prima.mezzo_id, dati.ore);
  await reg(d, req, 'modifica_intervento', prima.mezzo_id, `${dati.descrizione} (${dati.data})`);
  res.json({ ok: true });
});

router.delete('/api/interventi/:id', async (req: Request, res: Response) => {
  const d = await db();
  const r = await d.uno<{ mezzo_id: number; descrizione: string }>('DELETE FROM interventi_mezzi WHERE id = $1 RETURNING mezzo_id, descrizione', [idDa(req)]);
  if (!r) throw new ApiError('Intervento non trovato', 404);
  await reg(d, req, 'elimina_intervento', r.mezzo_id, r.descrizione);
  res.json({ ok: true });
});

router.get('/api/interventi/modello', async (req: Request, res: Response) => {
  const d = await db();
  const mezzoId = req.query.mezzo_id ? Number(req.query.mezzo_id) : null;
  const m = mezzoId ? await mezzo(d, mezzoId) : null;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Manutenzioni');
  ws.columns = COLONNE.map(([campo, titolo]) => ({
    header: titolo,
    key: campo,
    width: { mezzo: 22, data: 12, tipo: 22, descrizione: 48, officina: 24, eseguita_da: 18, note: 36 }[campo as string] || 12,
  }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0C4577' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (m) for (let i = 0; i < 50; i++) ws.addRow({ mezzo: m.codice });
  ws.getColumn('data').numFmt = 'dd/mm/yyyy';
  ws.getColumn('costo').numFmt = '#,##0.00';
  // elenco a tendina dei tipi (righe 2-1000)
  const tipi = Object.values(TIPI_INTERVENTO).join(',');
  for (let r = 2; r <= 1000; r++) ws.getCell(r, 3).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${tipi}"`] };
  const guida = wb.addWorksheet('Come si compila');
  guida.columns = [{ width: 110 }];
  [
    'Una riga per intervento. Obbligatori: Data e Descrizione lavori (o almeno il Tipo).',
    'Mezzo: il codice MEZ-…, la targa o la matricola. Se carichi il file dalla scheda di un mezzo, la colonna può restare vuota.',
    `Tipo: ${Object.values(TIPI_INTERVENTO).join(' · ')} (vanno bene anche "tagliando", "riparazione", "collaudo", "pneumatici"...).`,
    'Date come gg/mm/aaaa; numeri all\'italiana (1.234,50). Ore, km e costo si possono lasciare vuoti.',
    'Lo stesso file caricato due volte non crea doppioni. Prima del salvataggio c\'è sempre l\'anteprima.',
  ].forEach((t) => guida.addRow([t]));
  const nome = `modello-interventi${m ? '-' + m.codice : ''}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(Buffer.from(await wb.xlsx.writeBuffer()));
});

router.post('/api/interventi/importa', async (req: Request, res: Response) => {
  const c = corpo(req.body);
  const nome = nomeFile(c.nome, 'interventi.xlsx');
  const buf = base64(c.dati, DOC_MAX_BYTE, 'File');
  const mezzoId = c.mezzo_id ? Number(c.mezzo_id) : null;
  if (mezzoId != null && (!Number.isInteger(mezzoId) || mezzoId <= 0)) throw new ApiError('Mezzo non valido');
  const d = await db();
  const analisi = await analizza(d, await righeDaFile(nome, buf), mezzoId);
  if (!c.conferma) return res.json({ ...analisi, salvate: 0 });
  let salvate = 0;
  await d.tx(async (t) => {
    for (const v of analisi.righe) if (v.esito === 'ok' && (await inserisci(t, v.mezzo!.id, v.dati!, chi(req), 'excel', nome))) salvate++;
    await reg(t, req, 'importa_interventi', mezzoId, `${nome}: ${salvate} interventi caricati`);
  });
  res.json({ ...analisi, salvate });
});

// ----------------------------------------------------------------------------- rotte: documenti
router.post('/api/mezzi/:id/documenti', async (req: Request, res: Response) => {
  const d = await db();
  const m = await mezzo(d, idDa(req));
  await controllaMezzo(d, res, m.id);
  const c = corpo(req.body);
  const buf = base64(c.dati, DOC_MAX_BYTE, 'Documento');
  const tipo = tipoFile(buf);
  if (!tipo) throw new ApiError('Si caricano solo PDF, JPEG e PNG.');
  const categoria = String(c.categoria || 'altro') as Categoria;
  if (!(categoria in CATEGORIE_DOCUMENTO)) throw new ApiError('Categoria del documento non valida');
  const nome = nomeFile(c.nome, tipo === 'application/pdf' ? 'documento.pdf' : 'documento.jpg');
  const titolo = String(c.titolo ?? '').trim().slice(0, 150) || nome.replace(/\.[a-z0-9]+$/i, '');
  const scade = c.scade_il ? dataDa(c.scade_il, 'Data di scadenza') : null;
  const interventoId = c.intervento_id ? Number(c.intervento_id) : null;
  if (interventoId != null && !(await d.uno('SELECT 1 FROM interventi_mezzi WHERE id = $1 AND mezzo_id = $2', [interventoId, m.id]))) {
    throw new ApiError("L'intervento indicato non è di questo mezzo");
  }
  const usato = Number(await d.valore('SELECT COALESCE(SUM(byte), 0) FROM documenti_mezzi'));
  if (usato + buf.length > DOC_MAX_TOTALE) {
    throw new ApiError(`Spazio per i documenti finito (${Math.round(usato / 1e6)} MB usati su ${Math.round(DOC_MAX_TOTALE / 1e6)}): avvisa l'amministratore.`, 507);
  }
  const r = await d.uno<{ id: number }>(
    `INSERT INTO documenti_mezzi (mezzo_id, intervento_id, categoria, titolo, nome_file, tipo_file, byte, dati, scade_il, utente)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [m.id, interventoId, categoria, titolo, nome, tipo, buf.length, buf, scade, chi(req)]
  );
  await reg(d, req, 'documento', m.id, `${m.codice}: ${CATEGORIE_DOCUMENTO[categoria]} · ${titolo}`);
  res.status(201).json({ ok: true, id: r!.id });
});

router.get('/api/documenti/:id', async (req: Request, res: Response) => {
  const d = await db();
  const r = await d.uno<{ mezzo_id: number; nome_file: string; tipo_file: string; dati: Buffer }>(
    'SELECT mezzo_id, nome_file, tipo_file, dati FROM documenti_mezzi WHERE id = $1',
    [idDa(req)]
  );
  if (!r) throw new ApiError('Documento non trovato', 404);
  await controllaMezzo(d, res, r.mezzo_id);
  const modo = req.query.scarica ? 'attachment' : 'inline';
  const ascii = r.nome_file.replace(/[^\x20-\x7e]/g, '_');
  res.setHeader('Content-Disposition', `${modo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(r.nome_file)}`);
  res.type(r.tipo_file).send(Buffer.from(r.dati));
});

router.delete('/api/documenti/:id', async (req: Request, res: Response) => {
  const d = await db();
  const r = await d.uno<{ mezzo_id: number; titolo: string }>('DELETE FROM documenti_mezzi WHERE id = $1 RETURNING mezzo_id, titolo', [idDa(req)]);
  if (!r) throw new ApiError('Documento non trovato', 404);
  await reg(d, req, 'elimina_documento', r.mezzo_id, r.titolo);
  res.json({ ok: true });
});

export default router;
