// "><(((º> sabusabu <º)))><"
/**
 * Excel del timesheet di un dipendente (12/12/2026, risposta 4: «questa configurazione deve esistere con tanto
 * di esportazione»). Stessi sette fogli del file dell'utente («timesheet progetti, quadratura e pagamenti»),
 * con le formule vive come gli altri Excel di Copilota (servizi/excel-formule.ts):
 *
 * 1. Timesheet Mensile   ore giornaliere da contratto meno le assenze (PRES, formula sulla cella C6 dal
 *                        12/12/2026 sera), ore per progetto con tariffa, totale progetti, quadratura
 *                        (PRES − progetti), assenze, totale giornata; totali e importi con SUM e ore × tariffa;
 * 2. Riepilogo Pagamento la stessa griglia in euro (ore del foglio 1 × tariffa) e il progressivo cumulato;
 * 3. Riepilogo Sintetico indicatori del mese e peso di ogni progetto sul pagamento;
 * 4. Andamento Mensile   costi e ore dei 12 mesi dell'anno (formule sull'Archivio Mesi);
 * 5. Riepilogo Annuale   importi per anno (formule sull'Archivio Anni);
 * 6. Archivio Mesi       ore e importi di ogni mese dell'anno, calcolati da Copilota; la colonna del mese del
 *                        timesheet è collegata al foglio 1, così una correzione lì si propaga;
 * 7. Archivio Anni       ore e importi per anno; la colonna dell'anno del timesheet somma l'Archivio Mesi.
 *
 * Nel foglio dell'utente gli archivi si compilavano a mano a fine mese e a fine anno; qui li riempie Copilota
 * (mesi inseriti a mano compresi). Ore in decimali come nel file dell'utente (7,50 = 7 ore e mezza), importi in
 * euro. Ogni formula porta anche il risultato già calcolato (conFormula).
 */
import type ExcelJS from 'exceljs';
import { FORMATO_EURO, FORMATO_EURO_SENZA_ZERO, conFormula, dataExcel, foglioFormula, nuovoLibro } from './excel-formule';
import { stileIntestazione } from './excel';
import { costruisciAnni, costruisciAnno, costruisciMese, minutiDelGiorno, voceSanitaria, type DatiTimesheet, type RiepilogoPeriodi, type RigaMese, type TimesheetMese } from '../../comune/timesheet';
import { formattaOre } from '../../comune/orari';
import type { DipendenteTimesheet } from './timesheet';

/** Nome del primo foglio: l'import (servizi/timesheet-import.ts) lo riconosce anche nel file esportato. */
export const F_TS = 'Timesheet Mensile';
const F_PAG = 'Riepilogo Pagamento';
const F_SINT = 'Riepilogo Sintetico';
const F_AND = 'Andamento Mensile';
const F_ANN = 'Riepilogo Annuale';
const F_ARC_M = 'Archivio Mesi';
const F_ARC_A = 'Archivio Anni';

/** Ore decimali con lo zero nascosto, come le celle vuote del foglio dell'utente. */
export const FORMATO_ORE_DEC = '#,##0.00;-#,##0.00;""';
/**
 * Ore decimali con lo zero scritto (14/12/2026, «sui mesi che non abbiamo a sistema nel riepilogo annuale deve
 * segnare 0»): nei fogli matrice (Andamento mensile, Riepilogo annuale) un periodo senza dati mostra 0,00.
 */
export const FORMATO_ORE_CON_ZERO = '#,##0.00';
/** Quadratura: lo zero si vede, perché vuol dire «giornata in ordine». */
const FORMATO_QUADRATURA = '#,##0.00;-#,##0.00;0.00';
export const FORMATO_PERCENTUALE = '0.0%';
/**
 * Percentuale con un decimale e lo zero nascosto (14/12/2026, colonna «% sul totale del mese» del Riepilogo Pagamento e
 * del timesheet del progetto): una riga senza importo resta vuota, come a schermo.
 */
export const FORMATO_PERCENTUALE_SENZA_ZERO = '0.0%;-0.0%;""';
const BLU = 'FF0C4577';
export const SFONDO_TOTALE = 'FFE8EEF5';
export const SFONDO_FESTIVO = 'FFFDE7D2';

export const GIORNI_BREVI = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
/** Maschera di import: celle da compilare (giallo chiaro) e celle che in quel mese non si importano (grigio). */
const SFONDO_DA_COMPILARE = 'FFFFFBEB';
const SFONDO_NON_SI_IMPORTA = 'FFF3F4F6';
/** Celle di un giorno con ore lavorate e anche ferie o permessi (formattazione condizionale della maschera). */
const SFONDO_INCONGRUENZA = 'FFF8C9C3';

/** "Rossi Mario (IND-0001)": cella B2 del timesheet, ripresa dagli altri fogli. */
const nomeCollaboratore = (dip: DipendenteTimesheet) => `${dip.cognome} ${dip.nome} (${dip.matricola})`;
/** Riga 5 del timesheet: giorno della settimana, o «Fest.» nei festivi. */
const etichettaGiorno = (g: TimesheetMese['giorni'][number]) => (g.festivita ? 'Fest.' : GIORNI_BREVI[g.giornoSettimana]);

/** 1 → "A", 27 → "AA". */
export function lettera(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}
export const cella = (col: number, riga: number) => `${lettera(col)}${riga}`;
/** Cella con riferimento assoluto: (5, 12) → "$E$12" (resta fermo se la formula si copia altrove). */
export const cellaFissa = (col: number, riga: number) => `$${lettera(col)}$${riga}`;
export const rif = (foglio: string, col: number, riga: number) => `${foglioFormula(foglio)}!${cella(col, riga)}`;
/**
 * Formula e risultato della quota di una riga sul totale del mese (colonna «% sul totale del mese», 14/12/2026):
 * importo della riga ÷ importo del mese, vuota se il mese non ha importi. `importoCent` e `totaleCent` danno il
 * risultato già calcolato (stessa regola di comune/timesheet.ts#quotaDelMese, che a schermo mostra la percentuale).
 */
export function quotaFormula(cImporto: number, riga: number, rigaTotale: number, importoCent: number | null, totaleCent: number) {
  const totale = cellaFissa(cImporto, rigaTotale);
  return { formula: `IF(${totale}>0,${cella(cImporto, riga)}/${totale},"")`, risultato: totaleCent > 0 ? (importoCent ?? 0) / totaleCent : '' };
}
const ore = (minuti: number) => minuti / 60;
const euro = (cent: number | null) => (cent == null ? null : cent / 100);

export function titolo(f: ExcelJS.Worksheet, testo: string) {
  const c = f.getCell('A1');
  c.value = testo;
  c.font = { bold: true, size: 14, color: { argb: BLU } };
}
export function etichetta(f: ExcelJS.Worksheet, indirizzo: string, testo: string) {
  const c = f.getCell(indirizzo);
  c.value = testo;
  c.font = { bold: true };
}
export function nota(f: ExcelJS.Worksheet, indirizzo: string, testo: string) {
  const c = f.getCell(indirizzo);
  c.value = testo;
  c.font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };
}
/** Riga di intestazione di tabella (sfondo blu, testo bianco) con i valori dati dalla colonna 1. */
export function intestazione(f: ExcelJS.Worksheet, riga: number, valori: (string | number | Date | null)[]) {
  const r = f.getRow(riga);
  valori.forEach((v, i) => (r.getCell(i + 1).value = v));
  stileIntestazione(r);
  return r;
}
/** Riga di totale: grassetto e sfondo chiaro sulle colonne usate. */
export function stileTotale(f: ExcelJS.Worksheet, riga: number, ultimaColonna: number) {
  for (let c = 1; c <= ultimaColonna; c++) {
    const x = f.getCell(riga, c);
    x.font = { bold: true };
    x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SFONDO_TOTALE } };
  }
}

/** Posizioni del foglio «Timesheet Mensile», per le formule degli altri fogli. */
type MappaTimesheet = {
  /** Prima colonna dei giorni (D) e colonne dei totali. */
  c0: number;
  cTot: number;
  cImp: number;
  rPres: number;
  /**
   * Riferimento alle ore da contratto del giorno della colonna `col`, per le formule (PRES, convalida, celle rosse):
   * «$C$6» se tutti i giorni hanno le stesse ore (40 → 8), altrimenti la cella della riga 3 di quella colonna («F$3»,
   * ripartizione lunedì → venerdì del 14/12/2026). La riga è fissa e la colonna relativa: vale anche nelle
   * formattazioni condizionali scritte per tutta la riga.
   */
  contratto: (col: number) => string;
  /** Riga di ogni voce (progetti e assenze) per chiave. */
  righe: Map<string, number>;
  progetti: { riga: number; r: RigaMese }[];
  assenze: { riga: number; r: RigaMese }[];
  rTotPrj: number;
  rQuad: number;
  rTot: number;
};

/** Riga del «Timesheet Mensile» con le ore da contratto di ogni giorno, quando i giorni non hanno tutti le stesse ore. */
const R_CONTRATTO = 3;

/**
 * Opzioni del foglio per la maschera di import (12/12/2026, servizi/timesheet-import.ts): stesso schema del
 * «Timesheet Mensile», così maschera ed esportazione si leggono con lo stesso codice.
 * - nome: nome del foglio ("AAAA-MM" nella maschera);
 * - maschera.calendario: mese gestito da Copilota (le ore dei progetti diventano fasce in calendario, assenze e
 *   tariffa della riga non si importano e sono in grigio) o mese inserito a mano (si importa tutto);
 * - maschera.righeVuote: righe senza codice sotto i progetti, per aggiungerne uno;
 * - maschera.nota: testo della riga 2, che dice all'utente come verrà importato il mese;
 * - maschera.oggi: nei mesi gestiti da Copilota i giorni dopo questa data sono bloccati (le ore future non si
 *   registrano).
 */
export type OpzioniFoglioTimesheet = { nome?: string; maschera?: { calendario: boolean; righeVuote: number; nota: string; oggi: string } };

// ── 1. Timesheet Mensile ─────────────────────────────────────────────────────────────────

export function foglioTimesheet(libro: ExcelJS.Workbook, dip: DipendenteTimesheet, m: TimesheetMese, opz: OpzioniFoglioTimesheet = {}): MappaTimesheet {
  const maschera = opz.maschera;
  const f = libro.addWorksheet(opz.nome ?? F_TS, { views: [{ state: 'frozen', xSplit: 3, ySplit: 5 }] });
  const c0 = 4;
  const cTot = c0 + m.giorni.length;
  const cImp = cTot + 1;
  f.getColumn(1).width = 15;
  f.getColumn(2).width = 44;
  f.getColumn(3).width = 13;
  for (let c = c0; c < cTot; c++) f.getColumn(c).width = 6.5;
  f.getColumn(cTot).width = 12;
  f.getColumn(cImp).width = 15;

  titolo(f, maschera ? `MASCHERA DI IMPORT – TIMESHEET MENSILE ${m.mese}` : 'TIMESHEET MENSILE – QUADRATURA ORE SU PROGETTI E PRESENZE');
  etichetta(f, 'A2', 'Collaboratore:');
  f.getCell('B2').value = nomeCollaboratore(dip);
  etichetta(f, 'C2', 'Mese:');
  f.getCell('D2').value = dataExcel(`${m.mese}-01`);
  f.getCell('D2').numFmt = 'mmmm yyyy';
  // le colonne dei giorni sono strette: il mese occupa D2:G2 (le formule degli altri fogli puntano a D2)
  f.mergeCells('D2:G2');
  f.getCell('D2').alignment = { horizontal: 'left' };
  nota(
    f,
    cella(c0 + 5, 2),
    maschera
      ? maschera.nota
      : m.origine === 'storico'
      ? 'Mese inserito a mano in Copilota (storico). PRES = ore giornaliere da contratto (C6, o riga 3) meno le assenze. Quadratura = PRES − ore progetti: a mese in ordine fa 0.'
      : 'Ore su progetti e assenze da Copilota. PRES = ore giornaliere da contratto (C6, o riga 3) meno le assenze. Quadratura = PRES − ore progetti: a mese in ordine fa 0.',
  );

  intestazione(f, 4, ['Codice', 'Progetto / Voce', 'Tariffa oraria (€)', ...m.giorni.map((g) => dataExcel(g.data)), 'Totale ore (h)', 'Importo mese (€)']);
  m.giorni.forEach((_, i) => (f.getCell(4, c0 + i).numFmt = 'dd'));
  const r5 = f.getRow(5);
  m.giorni.forEach((g, i) => {
    const c = r5.getCell(c0 + i);
    c.value = etichettaGiorno(g);
    c.alignment = { horizontal: 'center' };
    c.font = { italic: true, size: 9 };
    if (g.festivita) {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SFONDO_FESTIVO } };
      c.note = g.festivita;
    }
  });

  /** Una riga di ore: valori per giorno, totale = SUM, importo = totale × tariffa (se richiesto). */
  const rigaOre = (riga: number, codice: string, voce: string, tariffaCent: number | null, minuti: (d: string) => number, conImporto: boolean) => {
    const r = f.getRow(riga);
    // le righe vuote della maschera restano senza codice e nome: si scrivono per aggiungere un progetto
    r.getCell(1).value = codice || null;
    r.getCell(2).value = voce || null;
    if (conImporto) {
      r.getCell(3).value = euro(tariffaCent);
      r.getCell(3).numFmt = FORMATO_EURO;
    }
    let totale = 0;
    m.giorni.forEach((g, i) => {
      const x = minuti(g.data);
      totale += x;
      const c = r.getCell(c0 + i);
      c.value = x ? ore(x) : null;
      c.numFmt = FORMATO_ORE_DEC;
    });
    conFormula(r.getCell(cTot), `SUM(${cella(c0, riga)}:${cella(cTot - 1, riga)})`, ore(totale), FORMATO_ORE_DEC);
    if (conImporto) conFormula(r.getCell(cImp), `${cella(cTot, riga)}*C${riga}`, ore(totale) * ((tariffaCent ?? 0) / 100), FORMATO_EURO);
  };

  // Ore da contratto (14/12/2026, ripartizione lunedì → venerdì della scheda, comune/orario-contratto.ts): tutti i
  // giorni uguali (40 → 8) → in C6 come prima; giorni diversi (30 = 5+5+6+7+7) → la riga 3 ha le ore di ogni colonna e
  // le formule puntano lì (mappa.contratto). L'import legge solo le righe sotto «Codice» (riga 4): la riga 3 non conta.
  const uniforme = m.orario == null || m.orario.every((x) => x === m.orario![0]);
  const mappa: MappaTimesheet = {
    c0, cTot, cImp, rPres: 6, righe: new Map(), progetti: [], assenze: [], rTotPrj: 0, rQuad: 0, rTot: 0,
    contratto: (col) => (uniforme ? '$C$6' : `${lettera(col)}$${R_CONTRATTO}`),
  };
  // Riga PRES (12/12/2026 sera, «sostituiscile con le ore giornaliere da contratto»): in C6 (o nella riga 3) le ore del
  // giorno da contratto; i giorni lavorativi diventano una formula più sotto, quando le righe delle assenze hanno il
  // loro posto (PRES = ore da contratto del giorno − assenze del giorno).
  rigaOre(6, 'PRES', 'Ore giornaliere da contratto (meno assenze)', null, (d) => m.presenze[d] ?? 0, false);
  if (m.orario != null && uniforme) {
    f.getCell('C6').value = ore(m.orario[0]);
    f.getCell('C6').numFmt = FORMATO_ORE_DEC;
    f.getCell('C6').note = 'Ore giornaliere da contratto (le stesse da lunedì a venerdì). È il massimo di progetti + assenze in un giorno.';
  } else if (m.orario != null) {
    // C6 dice la ripartizione a parole; il numero di ogni giorno è nella riga 3, sopra la sua colonna
    f.getCell('C6').value = m.orario.map((x) => formattaOre(x).replace(/:00$/, '')).join('+');
    f.getCell('C6').alignment = { horizontal: 'right' };
    f.getCell('C6').note = 'Ore da contratto da lunedì a venerdì (ripartizione della scheda del dipendente): il numero di ogni giorno è nella riga 3. È il massimo di progetti + assenze in quel giorno.';
    f.getCell(R_CONTRATTO, 2).value = 'Ore da contratto del giorno (ripartizione lun-ven)';
    f.getCell(R_CONTRATTO, 2).font = { italic: true, size: 9 };
    m.giorni.forEach((g, i) => {
      const c = f.getCell(R_CONTRATTO, c0 + i);
      c.value = ore(minutiDelGiorno(m, g.data) ?? 0);
      c.numFmt = FORMATO_ORE_DEC;
      c.font = { italic: true, size: 9 };
      c.alignment = { horizontal: 'center' };
    });
  }
  let riga = 7;
  for (const r of m.progetti) {
    rigaOre(riga, r.codice, r.descrizione, r.tariffaCent, (d) => r.minuti[d] ?? 0, true);
    mappa.righe.set(r.chiave, riga);
    mappa.progetti.push({ riga, r });
    riga++;
  }
  // Maschera: righe vuote per i progetti da aggiungere (entrano nel totale progetti come le altre).
  for (let k = 0; k < (maschera?.righeVuote ?? 0); k++) rigaOre(riga++, '', '', null, () => 0, true);

  // Totale ore su progetti, per giorno e del mese.
  mappa.rTotPrj = riga;
  const primaPrj = 7;
  const ultimaPrj = riga - 1;
  const sommaPrj = (col: number) => (ultimaPrj >= primaPrj ? `SUM(${cella(col, primaPrj)}:${cella(col, ultimaPrj)})` : '0');
  f.getCell(riga, 1).value = 'TOT-PRJ';
  f.getCell(riga, 2).value = 'Totale ore allocate su progetti';
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), sommaPrj(c0 + i), ore(m.perGiorno[g.data].progetti), FORMATO_ORE_DEC));
  conFormula(f.getCell(riga, cTot), `SUM(${cella(c0, riga)}:${cella(cTot - 1, riga)})`, ore(m.totali.progetti), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, cImp), sommaPrj(cImp), euro(m.totali.importoProgetti), FORMATO_EURO);
  stileTotale(f, riga, cImp);
  riga++;

  // Quadratura: PRES (ore da contratto meno assenze) − ore su progetti (a mese in ordine fa 0).
  mappa.rQuad = riga;
  f.getCell(riga, 1).value = 'SUBTOT';
  f.getCell(riga, 2).value = 'Quadratura (PRES − ore progetti = 0)';
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), `${cella(c0 + i, 6)}-${cella(c0 + i, mappa.rTotPrj)}`, ore(m.perGiorno[g.data].quadratura), FORMATO_QUADRATURA));
  conFormula(f.getCell(riga, cTot), `${cella(cTot, 6)}-${cella(cTot, mappa.rTotPrj)}`, ore(m.totali.quadratura), FORMATO_QUADRATURA);
  stileTotale(f, riga, cImp);
  riga++;

  for (const r of m.assenze) {
    rigaOre(riga, r.codice, r.descrizione, r.tariffaCent, (d) => r.minuti[d] ?? 0, true);
    mappa.righe.set(r.chiave, riga);
    mappa.assenze.push({ riga, r });
    riga++;
  }
  const primaAss = mappa.assenze[0].riga;
  const ultimaAss = mappa.assenze[mappa.assenze.length - 1].riga;

  // PRES dei giorni lavorativi: ore da contratto del giorno (C6, o la riga 3) meno le assenze del giorno, mai sotto
  // zero. Nel file una correzione delle assenze (mese a mano) sposta subito PRES e quadratura; il risultato è quello di
  // Copilota.
  if (m.orario != null) {
    m.giorni.forEach((g, i) => {
      if (!g.lavorativo) return;
      const col = c0 + i;
      conFormula(f.getCell(6, col), `MAX(0,${mappa.contratto(col)}-SUM(${cella(col, primaAss)}:${cella(col, ultimaAss)}))`, ore(m.presenze[g.data] ?? 0), FORMATO_ORE_DEC);
    });
  }

  // Totale della giornata: progetti + assenze.
  mappa.rTot = riga;
  f.getCell(riga, 1).value = 'TOTALE';
  f.getCell(riga, 2).value = 'Totale generale giornata (progetti + assenze)';
  const totaleCol = (col: number) => `${cella(col, mappa.rTotPrj)}+SUM(${cella(col, primaAss)}:${cella(col, ultimaAss)})`;
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), totaleCol(c0 + i), ore(m.perGiorno[g.data].generale), FORMATO_ORE_DEC));
  conFormula(f.getCell(riga, cTot), totaleCol(cTot), ore(m.totali.generale), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, cImp), totaleCol(cImp), euro(m.totali.importoTotale), FORMATO_EURO);
  stileTotale(f, riga, cImp);

  if (maschera) {
    coloraMaschera(f, mappa, m, maschera);
    nota(f, `A${riga + 2}`, 'Celle in giallo: da compilare (8, 7,5 o 7:30), progetti + assenze del giorno fino alle ore da contratto (C6, o la riga 3 se i giorni hanno ore diverse). Un giorno di ferie, malattia o infortunio non prende ore lavorate; un permesso sì, ma insieme non oltre C6: in rosso se succede. Malattia (ASS-02) e infortunio (ASS-03) solo a giornata intera (C6 o 0), salvati con la password di HR all\'import. Cella vuota = il dato in Copilota resta com\'è; 0 = lo toglie. In grigio: bloccate. Istruzioni complete nel foglio «Istruzioni».');
    nota(f, `A${riga + 3}`, 'Non cambiare il nome del foglio, la colonna A (codici), la riga 4 (date) e la cella B2 (collaboratore): servono a Copilota per leggere il file.');
    return mappa;
  }
  nota(f, `A${riga + 2}`, 'Tariffa: quella del progetto nel periodo (scheda dipendente → Timesheet e pagamenti); dove manca, il costo orario lordo del mese. Ferie, malattia e infortunio valgono le ore del contratto del giorno, un permesso la sua durata.');
  nota(f, `A${riga + 3}`, 'Cambiando ore o tariffe in questo foglio si ricalcolano totali, quadratura, pagamenti, sintesi e archivi del mese.');
  nota(f, `A${riga + 4}`, 'Questo foglio si può reimportare (Timesheet e pagamenti → Importa da Excel): ore e, nei mesi inseriti a mano, assenze e tariffe della riga. La riga PRES è calcolata e non si importa.');
  return mappa;
}

/**
 * Colori, blocchi e controlli della maschera (colori dal 12/12/2026; blocchi e controlli dal 12/12/2026 sera,
 * «rendi impossibile inserire più ore di quelle masime e blocca le celle dei giorni festivi, sabati e domeniche»,
 * poi «fai le modifiche anche alla maschera excel che viene generata»):
 * - giallo e sbloccato dove si scrive: ore dei progetti e righe vuote (codice e nome compresi) nei giorni che si
 *   possono scrivere; nei mesi inseriti a mano anche le assenze e la tariffa della riga;
 * - grigio e bloccato dove il valore c'è ma non si scrive: riga PRES (calcolata), assenze e tariffa nei mesi gestiti
 *   da Copilota (vengono dalle richieste approvate e dal foglio «Tariffe») e i giorni bloccati: sabati, domeniche,
 *   festivi, giorni fuori rapporto e, nei mesi gestiti da Copilota, i giorni dopo oggi (le ore future non si
 *   registrano);
 * - foglio protetto senza password (in Excel: Revisione, Rimuovi protezione foglio, se serve): si scrive solo nelle
 *   celle gialle, colonne e righe si possono ancora allargare;
 * - convalida dei dati sulle celle gialle dei giorni: progetti + assenze del giorno non oltre C6 (ore giornaliere da
 *   contratto). Excel la applica a quello che si scrive, non a quello che si incolla: l'import ricontrolla comunque.
 *
 * Dal 12/12/2026 sera, più tardi («ferie anche nella maschera. se ho inserito ore lavorate non devo poter inserire
 * ferie o permessi. se nei file caricati appare questa incongruenza segnala la cella in rosso»):
 * - nei mesi gestiti da Copilota la riga ASS-01 (ferie e permessi) è gialla nei giorni lavorativi, anche futuri del
 *   mese (le ferie si programmano), e all'import diventa assenze approvate; la malattia restava grigia (fino alle
 *   righe ASS-02 e ASS-03 qui sotto);
 * - con la risposta 2b un giorno di ferie (C6 intere) non prende ore e un permesso con le ore resta entro C6: la
 *   convalida «progetti + assenze ≤ C6» lo copre già; senza ore da contratto (C6 vuota) la convalida rifiuta ore e
 *   ferie nello stesso giorno;
 * - formattazione condizionale: le celle di un giorno con ore e ferie/permessi oltre C6 (scritte, incollate o già
 *   così) sono rosse.
 *
 * Dal 12/12/2026 sera, ancora dopo («malattie e infortuni devono poter essere inseriti dal timesheet», risposte 3a e
 * 4b): nei mesi gestiti da Copilota anche ASS-02 (malattia) e ASS-03 (infortunio) sono gialle come ASS-01, con una
 * convalida in più: solo 0 o C6 (giornata intera). In rosso una cella di malattia o infortunio che non vale C6 o che
 * sta con ore o altre assenze nello stesso giorno, e le ore dei progetti in un giorno di malattia o infortunio.
 * All'import Copilota chiede la password di HR prima di salvarle (server/auth/convalida.ts).
 */
function coloraMaschera(f: ExcelJS.Worksheet, t: MappaTimesheet, m: TimesheetMese, maschera: NonNullable<OpzioniFoglioTimesheet['maschera']>) {
  const { calendario, oggi } = maschera;
  const sfondo = (riga: number, col: number, argb: string) => (f.getCell(riga, col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } });
  /** Cella da scrivere: gialla e fuori dalla protezione del foglio. */
  const daScrivere = (riga: number, col: number) => {
    sfondo(riga, col, SFONDO_DA_COMPILARE);
    f.getCell(riga, col).protection = { locked: false };
  };
  const bloccato = (g: TimesheetMese['giorni'][number]) => !g.lavorativo || (calendario && g.data > oggi);
  // Ferie e permessi nei mesi di Copilota: anche i giorni futuri del mese, ma niente mesi futuri (come la griglia).
  const bloccatoFerie = (g: TimesheetMese['giorni'][number]) => !g.lavorativo || (calendario && m.mese > oggi.slice(0, 7));
  const primaAss = t.assenze[0].riga;
  const ultimaAss = t.assenze[t.assenze.length - 1].riga;
  const rFerie = t.assenze.find((x) => x.r.voce === 'FERIE_PERMESSI')?.riga ?? null;
  /** Righe di malattia e infortunio (ASS-02, ASS-03). */
  const rSanitarie = t.assenze.filter((x) => voceSanitaria(x.r.voce)).map((x) => x.riga);
  /** Malattia e infortunio si scrivono a giornata intera: solo nei mesi di Copilota e con le ore da contratto (C6). */
  const sanitarieScrivibili = calendario && m.orario != null;
  const primaPrj = t.rPres + 1;
  const ultimaPrj = t.rTotPrj - 1;
  /**
   * Convalida di una cella di un giorno: la somma della colonna (progetti e assenze) entro C6. Con la regola del
   * 12/12/2026 sera (risposta 2b) basta questa: un giorno di ferie (C6 intere) più qualsiasi ora la passa, e un permesso
   * con le ore resta entro C6. Senza ore da contratto ogni ferie vale un giorno intero: ore e ferie nello stesso giorno
   * si rifiutano a parte (N() vale 0 sulle celle vuote).
   */
  const convalida = (riga: number, col: number): ExcelJS.DataValidation | null => {
    const l = lettera(col);
    // ore da contratto di questo giorno (14/12/2026: C6, o la riga 3 se i giorni non hanno tutti le stesse ore)
    const ctr = t.contratto(col);
    const minutiCtr = minutiDelGiorno(m, m.giorni[col - t.c0]?.data ?? '') ?? 0;
    const dove = ctr === `$${t.rPres}` ? `cella C${t.rPres}` : `riga ${R_CONTRATTO}`;
    let formula: string | null = null;
    if (m.orario != null) {
      formula = `SUM(${l}$${primaPrj}:${l}$${ultimaPrj})+SUM(${l}$${primaAss}:${l}$${ultimaAss})<=${ctr}`;
      // malattia e infortunio: in più la giornata intera, 0 o le ore da contratto del giorno
      if (sanitarieScrivibili && rSanitarie.includes(riga)) formula = `AND(${formula},OR(N(${l}${riga})=0,N(${l}${riga})=${ctr}))`;
    } else if (rFerie != null && riga === rFerie) formula = `OR(N(${l}${riga})=0,SUM(${l}$${primaPrj}:${l}$${ultimaPrj})=0)`;
    else if (rFerie != null && riga >= primaPrj && riga <= ultimaPrj) formula = `OR(N(${l}${riga})=0,N(${l}$${rFerie})=0)`;
    if (!formula) return null;
    return {
      type: 'custom',
      allowBlank: true,
      formulae: [formula],
      showErrorMessage: true,
      errorStyle: 'stop',
      errorTitle: 'Valore non accettato',
      error:
        sanitarieScrivibili && rSanitarie.includes(riga)
          ? `Malattia e infortunio valgono la giornata intera: scrivi ${formattaOre(minutiCtr)} (${dove}) o 0, e solo in un giorno senza ore sui progetti né altre assenze.`
          : m.orario != null
          ? `Progetti e assenze del giorno insieme arrivano al massimo alle ore da contratto del giorno (${dove}: ${formattaOre(minutiCtr)}): un giorno di ferie non prende ore lavorate, un permesso sì ma insieme non oltre.`
          : 'Un giorno di ferie non prende ore lavorate: o ore sui progetti o ferie e permessi (riga ASS-01).',
    };
  };
  const giorni = (riga: number, scrivibile: boolean, fermo = bloccato) =>
    m.giorni.forEach((g, i) => {
      const col = t.c0 + i;
      if (!scrivibile || fermo(g)) return sfondo(riga, col, SFONDO_NON_SI_IMPORTA);
      daScrivere(riga, col);
      const v = convalida(riga, col);
      if (v) f.getCell(riga, col).dataValidation = v;
    });
  const tariffa = (riga: number) => (calendario ? sfondo(riga, 3, SFONDO_NON_SI_IMPORTA) : daScrivere(riga, 3));

  giorni(t.rPres, false);
  for (let riga = primaPrj; riga <= ultimaPrj; riga++) {
    giorni(riga, true);
    tariffa(riga);
    // righe vuote: si scrivono anche codice e nome
    if (!f.getCell(riga, 1).value) [1, 2].forEach((c) => daScrivere(riga, c));
  }
  for (const { riga, r } of t.assenze) {
    // nei mesi di Copilota si scrivono ferie e permessi e (12/12/2026 sera) malattia e infortunio a giornata intera:
    // diventano assenze approvate, le ultime due con la password di HR all'import
    if (r.voce === 'FERIE_PERMESSI') giorni(riga, true, calendario ? bloccatoFerie : bloccato);
    else if (calendario) giorni(riga, sanitarieScrivibili, bloccatoFerie);
    else giorni(riga, true);
    tariffa(riga);
  }

  // Celle rosse: un giorno con ore sui progetti e ferie o permessi che insieme passano C6, cioè ferie intere con ore o
  // permesso oltre il contratto (scritti, incollati o già così in Copilota). Con C6 vuota (niente contratto) $C$6 vale
  // 0: basta avere tutte e due.
  if (rFerie != null && m.giorni.length && ultimaPrj >= primaPrj) {
    const da = lettera(t.c0);
    const a = lettera(t.c0 + m.giorni.length - 1);
    // ore da contratto della colonna: $C$6, o ${da}$3 (colonna relativa) con la ripartizione del 14/12/2026
    const ctr = t.contratto(t.c0);
    const oltre = `SUM(${da}$${primaPrj}:${da}$${ultimaPrj})+SUM(${da}$${primaAss}:${da}$${ultimaAss})>${ctr}`;
    const rosso = { fill: { type: 'pattern' as const, pattern: 'solid' as const, bgColor: { argb: SFONDO_INCONGRUENZA } }, font: { color: { argb: 'FF8E2A1F' }, bold: true } };
    f.addConditionalFormatting({ ref: `${da}${primaPrj}:${a}${ultimaPrj}`, rules: [{ type: 'expression', priority: 1, formulae: [`AND(N(${da}${primaPrj})>0,N(${da}$${rFerie})>0,${oltre})`], style: rosso }] });
    f.addConditionalFormatting({ ref: `${da}${rFerie}:${a}${rFerie}`, rules: [{ type: 'expression', priority: 2, formulae: [`AND(N(${da}${rFerie})>0,SUM(${da}$${primaPrj}:${da}$${ultimaPrj})>0,${oltre})`], style: rosso }] });
    if (sanitarieScrivibili && rSanitarie.length) {
      // malattia o infortunio non a giornata intera, o con ore e altre assenze nello stesso giorno (somma oltre C6)
      const sanitarie = rSanitarie.map((r) => `N(${da}$${r})`).join('+');
      for (const r of rSanitarie) {
        f.addConditionalFormatting({ ref: `${da}${r}:${a}${r}`, rules: [{ type: 'expression', priority: 3, formulae: [`AND(N(${da}${r})>0,OR(N(${da}${r})<>${ctr},${oltre}))`], style: rosso }] });
      }
      // ore dei progetti in un giorno di malattia o infortunio
      f.addConditionalFormatting({ ref: `${da}${primaPrj}:${a}${ultimaPrj}`, rules: [{ type: 'expression', priority: 4, formulae: [`AND(N(${da}${primaPrj})>0,${sanitarie}>0)`], style: rosso }] });
    }
  }
  // Senza password protect() lavora subito (la promessa serve solo per l'hash della password).
  void f.protect('', { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true });
}

// ── 2. Riepilogo Pagamento ───────────────────────────────────────────────────────────────

function foglioPagamento(libro: ExcelJS.Workbook, dip: DipendenteTimesheet, m: TimesheetMese, t: MappaTimesheet) {
  const f = libro.addWorksheet(F_PAG, { views: [{ state: 'frozen', xSplit: 3, ySplit: 5 }] });
  const { c0, cTot, cImp } = t;
  f.getColumn(1).width = 15;
  f.getColumn(2).width = 44;
  f.getColumn(3).width = 13;
  for (let c = c0; c < cTot; c++) f.getColumn(c).width = 9;
  f.getColumn(cTot).width = 12;
  f.getColumn(cImp).width = 16;
  // 14/12/2026 («dammi il tot in valore assoluto e %», risposte 1a 2a 3b): dopo il totale in € di ogni riga, la sua
  // quota sul totale del mese, con la formula (importo della riga ÷ totale pagamento maturato).
  const cPct = cImp + 1;
  f.getColumn(cPct).width = 12;
  // riga del «Totale pagamento maturato»: progetti, subtotale, assenze, poi il totale (vedi sotto)
  const rTot = 6 + t.progetti.length + 1 + t.assenze.length;
  const quota = (riga: number, importoCent: number | null) => {
    const q = quotaFormula(cImp, riga, rTot, importoCent, m.totali.importoTotale);
    conFormula(f.getCell(riga, cPct), q.formula, q.risultato, FORMATO_PERCENTUALE_SENZA_ZERO);
  };
  titolo(f, 'RIEPILOGO PAGAMENTO MENSILE – MATRICE IMPORTI GIORNALIERI (€)');
  etichetta(f, 'A2', 'Collaboratore:');
  conFormula(f.getCell('B2'), rif(F_TS, 2, 2), nomeCollaboratore(dip));
  etichetta(f, 'C2', 'Mese:');
  conFormula(f.getCell('D2'), rif(F_TS, 4, 2), dataExcel(`${m.mese}-01`), 'mmmm yyyy');
  f.mergeCells('D2:G2');
  f.getCell('D2').alignment = { horizontal: 'left' };
  intestazione(f, 4, ['Codice', 'Progetto / Voce retribuita', 'Tariffa (€/h)', ...m.giorni.map(() => null), 'Totale ore (h)', 'Totale pagamento (€)', '% sul totale del mese']);
  m.giorni.forEach((g, i) => conFormula(f.getCell(4, c0 + i), rif(F_TS, c0 + i, 4), dataExcel(g.data), 'dd'));
  m.giorni.forEach((g, i) => conFormula(f.getCell(5, c0 + i), rif(F_TS, c0 + i, 5), etichettaGiorno(g)));

  /** Una voce: importo del giorno = ore del giorno (foglio 1) × tariffa. */
  const voce = (riga: number, rTs: number, r: RigaMese) => {
    conFormula(f.getCell(riga, 1), rif(F_TS, 1, rTs), r.codice);
    conFormula(f.getCell(riga, 2), rif(F_TS, 2, rTs), r.descrizione);
    conFormula(f.getCell(riga, 3), rif(F_TS, 3, rTs), euro(r.tariffaCent), FORMATO_EURO);
    const tariffa = (r.tariffaCent ?? 0) / 100;
    m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), `${rif(F_TS, c0 + i, rTs)}*$C${riga}`, ore(r.minuti[g.data] ?? 0) * tariffa, FORMATO_EURO_SENZA_ZERO));
    conFormula(f.getCell(riga, cTot), rif(F_TS, cTot, rTs), ore(r.totaleMinuti), FORMATO_ORE_DEC);
    conFormula(f.getCell(riga, cImp), `SUM(${cella(c0, riga)}:${cella(cTot - 1, riga)})`, ore(r.totaleMinuti) * tariffa, FORMATO_EURO);
    quota(riga, r.importoCent);
  };
  let riga = 6;
  const primaPrj = riga;
  for (const { riga: rTs, r } of t.progetti) voce(riga++, rTs, r);
  const ultimaPrj = riga - 1;
  const rSub = riga++;
  const importoGiornoPrj = (d: string) => m.progetti.reduce((s, r) => s + ore(r.minuti[d] ?? 0) * ((r.tariffaCent ?? 0) / 100), 0);
  f.getCell(rSub, 1).value = 'SUBTOT';
  f.getCell(rSub, 2).value = 'Subtotale compensi su progetti (€)';
  const somma = (col: number) => (t.progetti.length ? `SUM(${cella(col, primaPrj)}:${cella(col, ultimaPrj)})` : '0');
  m.giorni.forEach((g, i) => conFormula(f.getCell(rSub, c0 + i), somma(c0 + i), importoGiornoPrj(g.data), FORMATO_EURO_SENZA_ZERO));
  conFormula(f.getCell(rSub, cTot), rif(F_TS, cTot, t.rTotPrj), ore(m.totali.progetti), FORMATO_ORE_DEC);
  conFormula(f.getCell(rSub, cImp), `SUM(${cella(c0, rSub)}:${cella(cTot - 1, rSub)})`, euro(m.totali.importoProgetti), FORMATO_EURO);
  quota(rSub, m.totali.importoProgetti);
  stileTotale(f, rSub, cPct);

  const primaAss = riga;
  for (const { riga: rTs, r } of t.assenze) voce(riga++, rTs, r);
  const ultimaAss = riga - 1;
  if (riga !== rTot) throw new Error(`Riepilogo Pagamento: riga del totale ${riga} invece di ${rTot}`);
  riga++;
  f.getCell(rTot, 1).value = 'TOTALE';
  f.getCell(rTot, 2).value = 'Totale pagamento maturato (€)';
  const totaleCol = (col: number) => `${cella(col, rSub)}+SUM(${cella(col, primaAss)}:${cella(col, ultimaAss)})`;
  m.giorni.forEach((g, i) => conFormula(f.getCell(rTot, c0 + i), totaleCol(c0 + i), m.perGiorno[g.data].importo / 100, FORMATO_EURO_SENZA_ZERO));
  conFormula(f.getCell(rTot, cTot), rif(F_TS, cTot, t.rTot), ore(m.totali.generale), FORMATO_ORE_DEC);
  conFormula(f.getCell(rTot, cImp), `SUM(${cella(c0, rTot)}:${cella(cTot - 1, rTot)})`, euro(m.totali.importoTotale), FORMATO_EURO);
  quota(rTot, m.totali.importoTotale);
  stileTotale(f, rTot, cPct);

  const rProg = riga;
  f.getCell(rProg, 1).value = 'PROG.';
  f.getCell(rProg, 2).value = 'Progressivo cumulato pagamento (€)';
  m.giorni.forEach((g, i) =>
    conFormula(f.getCell(rProg, c0 + i), i === 0 ? cella(c0, rTot) : `${cella(c0 + i - 1, rProg)}+${cella(c0 + i, rTot)}`, m.perGiorno[g.data].progressivo / 100, FORMATO_EURO),
  );
  if (m.giorni.length) conFormula(f.getCell(rProg, cImp), cella(cTot - 1, rProg), euro(m.totali.importoTotale), FORMATO_EURO);
  stileTotale(f, rProg, cPct);
}

// ── 3. Riepilogo Sintetico ───────────────────────────────────────────────────────────────

function foglioSintetico(libro: ExcelJS.Workbook, dip: DipendenteTimesheet, m: TimesheetMese, t: MappaTimesheet) {
  const f = libro.addWorksheet(F_SINT);
  f.columns = [{ width: 46 }, { width: 40 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 16 }];
  titolo(f, 'RIEPILOGO MENSILE SINTETICO – ORE, QUADRATURA E COMPENSI');
  etichetta(f, 'A3', 'INDICATORI CHIAVE DEL MESE');
  const sommaAss = (col: number) => `SUM(${rif(F_TS, col, t.assenze[0].riga)}:${cella(col, t.assenze[t.assenze.length - 1].riga)})`;
  const indicatori: [string, string, number | string | Date | null, string?][] = [
    ['Collaboratore', rif(F_TS, 2, 2), nomeCollaboratore(dip)],
    ['Mese di riferimento', rif(F_TS, 4, 2), dataExcel(`${m.mese}-01`), 'mmmm yyyy'],
    ['Totale ore da contratto (PRES, meno assenze)', rif(F_TS, t.cTot, t.rPres), ore(m.totali.presenze), FORMATO_ORE_DEC],
    ['Totale ore allocate su progetti', rif(F_TS, t.cTot, t.rTotPrj), ore(m.totali.progetti), FORMATO_ORE_DEC],
    ['Differenza quadratura (PRES − progetti)', rif(F_TS, t.cTot, t.rQuad), ore(m.totali.quadratura), FORMATO_QUADRATURA],
    ['Totale ore assenze', sommaAss(t.cTot), ore(m.totali.assenze), FORMATO_ORE_DEC],
    ['Compenso maturato su progetti (€)', rif(F_TS, t.cImp, t.rTotPrj), euro(m.totali.importoProgetti), FORMATO_EURO],
    ['Compenso maturato assenze retribuite (€)', sommaAss(t.cImp), euro(m.totali.importoAssenze), FORMATO_EURO],
    ['TOTALE PAGAMENTO MENSILE LORDO (€)', rif(F_TS, t.cImp, t.rTot), euro(m.totali.importoTotale), FORMATO_EURO],
  ];
  indicatori.forEach(([testo, formula, risultato, formato], i) => {
    f.getCell(4 + i, 1).value = testo;
    conFormula(f.getCell(4 + i, 2), formula, risultato, formato);
  });
  const rTotale = 4 + indicatori.length - 1;
  stileTotale(f, rTotale, 2);

  const rInt = rTotale + 3;
  intestazione(f, rInt, ['Codice', 'Progetto', 'Tariffa (€/h)', 'Ore totali (h)', 'Importo (€)', '% sul pagamento']);
  let riga = rInt + 1;
  const prima = riga;
  for (const { riga: rTs, r } of t.progetti) {
    conFormula(f.getCell(riga, 1), rif(F_TS, 1, rTs), r.codice);
    conFormula(f.getCell(riga, 2), rif(F_TS, 2, rTs), r.descrizione);
    conFormula(f.getCell(riga, 3), rif(F_TS, 3, rTs), euro(r.tariffaCent), FORMATO_EURO);
    conFormula(f.getCell(riga, 4), rif(F_TS, t.cTot, rTs), ore(r.totaleMinuti), FORMATO_ORE_DEC);
    conFormula(f.getCell(riga, 5), rif(F_TS, t.cImp, rTs), euro(r.importoCent ?? 0), FORMATO_EURO);
    const peso = m.totali.importoTotale > 0 ? (r.importoCent ?? 0) / m.totali.importoTotale : 0;
    conFormula(f.getCell(riga, 6), `IF($B$${rTotale}>0,E${riga}/$B$${rTotale},0)`, peso, FORMATO_PERCENTUALE);
    riga++;
  }
  const ultima = riga - 1;
  f.getCell(riga, 1).value = 'TOTALE';
  f.getCell(riga, 2).value = 'Totale progetti';
  const s = (col: string) => (t.progetti.length ? `SUM(${col}${prima}:${col}${ultima})` : '0');
  conFormula(f.getCell(riga, 4), s('D'), ore(m.totali.progetti), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, 5), s('E'), euro(m.totali.importoProgetti), FORMATO_EURO);
  conFormula(f.getCell(riga, 6), s('F'), m.totali.importoTotale > 0 ? m.totali.importoProgetti / m.totali.importoTotale : 0, FORMATO_PERCENTUALE);
  stileTotale(f, riga, 6);
  nota(f, `A${riga + 2}`, 'La percentuale è sul pagamento totale del mese, assenze retribuite comprese (come nel foglio originale).');
}

// ── 6. Archivio Mesi (prima dell'Andamento, che lo usa) ──────────────────────────────────

type MappaArchivio = {
  /** Colonna del primo periodo (C). */
  c0: number;
  rPresOre: number;
  /** Righe delle voci nella sezione ore e nella sezione importi, per chiave. */
  ore: Map<string, number>;
  importi: Map<string, number>;
};

/**
 * Archivio (mesi o anni): sezione ore e sezione importi, una riga per voce e una colonna per periodo. `colonna`
 * permette di scrivere una formula al posto del valore per un periodo (il mese del timesheet, l'anno corrente).
 */
function foglioArchivio(
  libro: ExcelJS.Workbook,
  nome: string,
  testoTitolo: string,
  intestazioni: (string | Date)[],
  formatoIntestazione: string | null,
  riepilogo: RiepilogoPeriodi,
  testoNota: string,
  collega?: { indice: number; presenze: () => string; voce: (chiave: string, tipo: 'ore' | 'importi') => string | null },
): MappaArchivio {
  const f = libro.addWorksheet(nome, { views: [{ state: 'frozen', xSplit: 2 }] });
  f.getColumn(1).width = 11;
  f.getColumn(2).width = 44;
  for (let i = 0; i < intestazioni.length; i++) f.getColumn(3 + i).width = 13;
  titolo(f, testoTitolo);
  nota(f, 'A2', testoNota);
  const mappa: MappaArchivio = { c0: 3, rPresOre: 0, ore: new Map(), importi: new Map() };

  const sezione = (rTitolo: number, testo: string, tipo: 'ore' | 'importi') => {
    etichetta(f, `A${rTitolo}`, testo);
    const r = intestazione(f, rTitolo + 1, ['Codice', 'Voce', ...intestazioni]);
    if (formatoIntestazione) intestazioni.forEach((_, i) => (r.getCell(3 + i).numFmt = formatoIntestazione));
    let riga = rTitolo + 2;
    const formato = tipo === 'ore' ? FORMATO_ORE_DEC : FORMATO_EURO_SENZA_ZERO;
    if (tipo === 'ore') {
      mappa.rPresOre = riga;
      f.getCell(riga, 1).value = 'PRES';
      f.getCell(riga, 2).value = 'Ore giornaliere da contratto (meno assenze)';
      riepilogo.periodi.forEach((p, i) => {
        const c = f.getCell(riga, 3 + i);
        if (collega && collega.indice === i) conFormula(c, collega.presenze(), ore(p.presenze), formato);
        else {
          c.value = p.presenze ? ore(p.presenze) : null;
          c.numFmt = formato;
        }
      });
      riga++;
    }
    for (const v of riepilogo.voci) {
      f.getCell(riga, 1).value = v.codice;
      f.getCell(riga, 2).value = v.descrizione;
      (tipo === 'ore' ? mappa.ore : mappa.importi).set(v.chiave, riga);
      riepilogo.periodi.forEach((_, i) => {
        const valore = tipo === 'ore' ? ore(v.minuti[i]) : v.importi[i] / 100;
        const c = f.getCell(riga, 3 + i);
        const formula = collega && collega.indice === i ? collega.voce(v.chiave, tipo) : null;
        if (formula) conFormula(c, formula, valore, formato);
        else {
          c.value = valore || null;
          c.numFmt = formato;
        }
      });
      riga++;
    }
    return riga;
  };
  const fine = sezione(4, tipoTitolo('ORE', nome), 'ore');
  sezione(fine + 2, tipoTitolo('IMPORTI', nome), 'importi');
  return mappa;
}
const tipoTitolo = (tipo: 'ORE' | 'IMPORTI', nome: string) => `${tipo} ${nome === F_ARC_M ? 'MENSILI' : 'ANNUALI'} (${tipo === 'ORE' ? 'h' : '€'})`;

// ── 4. Andamento Mensile ─────────────────────────────────────────────────────────────────

/**
 * Tabella «matrice per periodo» (Andamento mensile e Riepilogo annuale): una riga per voce con le formule
 * sull'archivio, subtotale progetti, assenze, totale, progressivo; colonne di totale (e media o ore).
 */
function matricePeriodi(
  f: ExcelJS.Worksheet,
  rInizio: number,
  riepilogo: RiepilogoPeriodi,
  archivio: { nome: string; mappa: MappaArchivio },
  colonne: { tariffa: boolean; finali: 'media' | 'ore' },
  intestazioni: (string | Date)[],
  formatoIntestazione: string | null,
  testi: { voce: string; sub: string; tot: string; prog: string },
): number {
  const cP = colonne.tariffa ? 4 : 3;
  const n = riepilogo.periodi.length;
  const cFin1 = cP + n;
  const cFin2 = cFin1 + 1;
  const r = intestazione(f, rInizio, [
    'Codice',
    testi.voce,
    ...(colonne.tariffa ? ['Tariffa attuale (€/h)'] : []),
    ...intestazioni,
    ...(colonne.finali === 'media' ? ['Totale anno (€)', 'Media mensile (€)'] : ['Totale ore (h)', 'Totale pagamento (€)']),
  ]);
  if (formatoIntestazione) intestazioni.forEach((_, i) => (r.getCell(cP + i).numFmt = formatoIntestazione));
  const rTotale = rInizio + 1 + riepilogo.voci.length + 1; // voci + subtotale, poi il totale
  const progetti = riepilogo.voci.filter((v) => v.voce === 'PROGETTO');
  const assenze = riepilogo.voci.filter((v) => v.voce !== 'PROGETTO');
  const contaSe = `COUNTIF(${cella(cP, rTotale)}:${cella(cP + n - 1, rTotale)},">0")`;
  const conImporto = riepilogo.periodi.filter((p) => p.importoTotale > 0).length;

  const finali = (riga: number, totaleCent: number, minuti: number, oreArchivio: number | null) => {
    conFormula(f.getCell(riga, cFin1), colonne.finali === 'media' ? `SUM(${cella(cP, riga)}:${cella(cP + n - 1, riga)})` : oreArchivio != null ? `SUM(${rif(archivio.nome, archivio.mappa.c0, oreArchivio)}:${cella(archivio.mappa.c0 + n - 1, oreArchivio)})` : '0', colonne.finali === 'media' ? totaleCent / 100 : ore(minuti), colonne.finali === 'media' ? FORMATO_EURO : FORMATO_ORE_DEC);
    if (colonne.finali === 'media') conFormula(f.getCell(riga, cFin2), `IFERROR(${cella(cFin1, riga)}/${contaSe},0)`, conImporto ? totaleCent / 100 / conImporto : 0, FORMATO_EURO);
    else conFormula(f.getCell(riga, cFin2), `SUM(${cella(cP, riga)}:${cella(cP + n - 1, riga)})`, totaleCent / 100, FORMATO_EURO);
  };
  const voce = (riga: number, v: RiepilogoPeriodi['voci'][number]) => {
    f.getCell(riga, 1).value = v.codice;
    f.getCell(riga, 2).value = v.descrizione;
    if (colonne.tariffa) {
      f.getCell(riga, 3).value = euro(v.tariffaAttualeCent);
      f.getCell(riga, 3).numFmt = FORMATO_EURO;
    }
    const rArc = archivio.mappa.importi.get(v.chiave)!;
    // 14/12/2026: FORMATO_EURO (zero scritto), così un periodo senza dati segna 0,00 € e non resta vuoto.
    v.importi.forEach((x, i) => conFormula(f.getCell(riga, cP + i), rif(archivio.nome, archivio.mappa.c0 + i, rArc), x / 100, FORMATO_EURO));
    finali(riga, v.totaleImporto, v.totaleMinuti, archivio.mappa.ore.get(v.chiave) ?? null);
  };
  let riga = rInizio + 1;
  const primaPrj = riga;
  for (const v of progetti) voce(riga++, v);
  const ultimaPrj = riga - 1;
  const rSub = riga++;
  f.getCell(rSub, 1).value = 'SUBTOT';
  f.getCell(rSub, 2).value = testi.sub;
  riepilogo.periodi.forEach((p, i) => conFormula(f.getCell(rSub, cP + i), progetti.length ? `SUM(${cella(cP + i, primaPrj)}:${cella(cP + i, ultimaPrj)})` : '0', p.importoProgetti / 100, FORMATO_EURO));
  const minutiPrj = riepilogo.totale.progetti;
  if (colonne.finali === 'media') finali(rSub, riepilogo.totale.importoProgetti, minutiPrj, null);
  else {
    conFormula(f.getCell(rSub, cFin1), progetti.length ? `SUM(${cella(cFin1, primaPrj)}:${cella(cFin1, ultimaPrj)})` : '0', ore(minutiPrj), FORMATO_ORE_DEC);
    conFormula(f.getCell(rSub, cFin2), `SUM(${cella(cP, rSub)}:${cella(cP + n - 1, rSub)})`, riepilogo.totale.importoProgetti / 100, FORMATO_EURO);
  }
  stileTotale(f, rSub, cFin2);
  const primaAss = riga;
  for (const v of assenze) voce(riga++, v);
  const ultimaAss = riga - 1;
  // riga === rTotale
  f.getCell(riga, 1).value = 'TOTALE';
  f.getCell(riga, 2).value = testi.tot;
  const tot = (col: number) => `${cella(col, rSub)}+SUM(${cella(col, primaAss)}:${cella(col, ultimaAss)})`;
  riepilogo.periodi.forEach((p, i) => conFormula(f.getCell(riga, cP + i), tot(cP + i), p.importoTotale / 100, FORMATO_EURO));
  if (colonne.finali === 'media') finali(riga, riepilogo.totale.importoTotale, riepilogo.totale.progetti + riepilogo.totale.assenze, null);
  else {
    conFormula(f.getCell(riga, cFin1), tot(cFin1), ore(riepilogo.totale.progetti + riepilogo.totale.assenze), FORMATO_ORE_DEC);
    conFormula(f.getCell(riga, cFin2), `SUM(${cella(cP, riga)}:${cella(cP + n - 1, riga)})`, riepilogo.totale.importoTotale / 100, FORMATO_EURO);
  }
  stileTotale(f, riga, cFin2);
  riga++;
  f.getCell(riga, 1).value = 'PROG.';
  f.getCell(riga, 2).value = testi.prog;
  riepilogo.periodi.forEach((p, i) => conFormula(f.getCell(riga, cP + i), i === 0 ? cella(cP, rTotale) : `${cella(cP + i - 1, riga)}+${cella(cP + i, rTotale)}`, p.progressivo / 100, FORMATO_EURO));
  if (n) conFormula(f.getCell(riga, cFin2), cella(cP + n - 1, riga), riepilogo.totale.importoTotale / 100, FORMATO_EURO);
  stileTotale(f, riga, cFin2);
  return riga;
}

function foglioAndamento(libro: ExcelJS.Workbook, dip: DipendenteTimesheet, anno: number, ra: RiepilogoPeriodi, arc: MappaArchivio) {
  const f = libro.addWorksheet(F_AND, { views: [{ state: 'frozen', xSplit: 2 }] });
  f.getColumn(1).width = 15;
  f.getColumn(2).width = 44;
  for (let c = 3; c <= 16; c++) f.getColumn(c).width = 13;
  titolo(f, 'ANDAMENTO ANNUALE SU BASE MENSILE – COSTI E ORE');
  etichetta(f, 'A2', 'Collaboratore:');
  conFormula(f.getCell('B2'), rif(F_TS, 2, 2), nomeCollaboratore(dip));
  etichetta(f, 'C2', 'Anno:');
  f.getCell('D2').value = anno;
  etichetta(f, 'A3', 'COSTO MENSILE (€)');
  const mesi = ra.periodi.map((p) => dataExcel(`${p.periodo}-01`));
  const rTotale = matricePeriodi(f, 4, ra, { nome: F_ARC_M, mappa: arc }, { tariffa: false, finali: 'media' }, mesi, 'mmm yyyy', {
    voce: 'Voce',
    sub: 'Subtotale costo progetti (€)',
    tot: 'Costo totale mensile (€)',
    prog: 'Progressivo cumulato anno (€)',
  }) - 1;
  const rSubCosti = 4 + 1 + ra.voci.filter((v) => v.voce === 'PROGETTO').length;

  // Ore mensili: ore da contratto (PRES), ore su progetti, quadratura, assenze, costo medio orario.
  const r0 = rTotale + 4;
  etichetta(f, `A${r0 - 1}`, 'ORE MENSILI (h)');
  const r = intestazione(f, r0, ['Codice', 'Voce', ...mesi, 'Totale anno (h)', 'Media mensile (h)']);
  mesi.forEach((_, i) => (r.getCell(3 + i).numFmt = 'mmm yyyy'));
  const oreArc = (chiavi: string[], i: number) => {
    const righe = chiavi.map((k) => arc.ore.get(k)).filter((x): x is number => x != null);
    return righe.length ? righe.map((x) => rif(F_ARC_M, arc.c0 + i, x)).join('+') : '0';
  };
  const chiaviPrj = ra.voci.filter((v) => v.voce === 'PROGETTO').map((v) => v.chiave);
  const chiaviAss = ra.voci.filter((v) => v.voce !== 'PROGETTO').map((v) => v.chiave);
  const contaSe = `COUNTIF(${cella(3, rTotale)}:${cella(14, rTotale)},">0")`;
  const conImporto = ra.periodi.filter((p) => p.importoTotale > 0).length;
  const righe: [string, string, (i: number) => string, (p: RiepilogoPeriodi['periodi'][number]) => number, number][] = [
    ['PRES', 'Ore da contratto (meno assenze)', (i) => rif(F_ARC_M, arc.c0 + i, arc.rPresOre), (p) => p.presenze, ra.totale.presenze],
    ['TOT-PRJ', 'Ore allocate su progetti', (i) => oreArc(chiaviPrj, i), (p) => p.progetti, ra.totale.progetti],
    ['SUBTOT', 'Quadratura (PRES − progetti)', (i) => `${cella(3 + i, r0 + 1)}-${cella(3 + i, r0 + 2)}`, (p) => p.quadratura, ra.totale.quadratura],
    ['ASS', 'Ore assenze', (i) => oreArc(chiaviAss, i), (p) => p.assenze, ra.totale.assenze],
  ];
  righe.forEach(([codice, testo, formula, valore, totale], k) => {
    const riga = r0 + 1 + k;
    f.getCell(riga, 1).value = codice;
    f.getCell(riga, 2).value = testo;
    ra.periodi.forEach((p, i) => conFormula(f.getCell(riga, 3 + i), formula(i), ore(valore(p)), FORMATO_ORE_CON_ZERO));
    conFormula(f.getCell(riga, 15), `SUM(${cella(3, riga)}:${cella(14, riga)})`, ore(totale), FORMATO_ORE_DEC);
    conFormula(f.getCell(riga, 16), `IFERROR(${cella(15, riga)}/${contaSe},0)`, conImporto ? ore(totale) / conImporto : 0, FORMATO_ORE_DEC);
  });
  const rMedio = r0 + 5;
  f.getCell(rMedio, 1).value = '€/h';
  f.getCell(rMedio, 2).value = 'Costo medio orario progetti (€/h)';
  ra.periodi.forEach((p, i) => conFormula(f.getCell(rMedio, 3 + i), `IFERROR(${cella(3 + i, rSubCosti)}/${cella(3 + i, r0 + 2)},0)`, euro(p.costoMedioOrarioCent) ?? 0, FORMATO_EURO));
  conFormula(f.getCell(rMedio, 15), `IFERROR(${cella(15, rSubCosti)}/${cella(15, r0 + 2)},0)`, euro(ra.totale.costoMedioOrarioCent) ?? 0, FORMATO_EURO);
  stileTotale(f, rMedio, 16);
}

// ── 5. Riepilogo Annuale ─────────────────────────────────────────────────────────────────

function foglioAnnuale(libro: ExcelJS.Workbook, dip: DipendenteTimesheet, annoTimesheet: number, anni: RiepilogoPeriodi, arc: MappaArchivio) {
  const f = libro.addWorksheet(F_ANN, { views: [{ state: 'frozen', xSplit: 3 }] });
  f.getColumn(1).width = 15;
  f.getColumn(2).width = 44;
  f.getColumn(3).width = 14;
  for (let c = 4; c <= 4 + anni.periodi.length + 1; c++) f.getColumn(c).width = 14;
  titolo(f, 'RIEPILOGO PAGAMENTO ANNUALE – MATRICE IMPORTI PER ANNO (€)');
  etichetta(f, 'A2', 'Collaboratore:');
  conFormula(f.getCell('B2'), rif(F_TS, 2, 2), nomeCollaboratore(dip));
  etichetta(f, 'C2', 'Anno del timesheet:');
  f.getCell('D2').value = annoTimesheet;
  // Riga 3: stato di ogni anno, come la riga «in corso / chiuso» del foglio originale.
  anni.periodi.forEach((p, i) => {
    const c = f.getCell(3, 4 + i);
    c.value = Number(p.periodo) === annoTimesheet ? 'anno del timesheet' : Number(p.periodo) < annoTimesheet ? 'chiuso' : '';
    c.font = { italic: true, size: 9 };
  });
  matricePeriodi(f, 4, anni, { nome: F_ARC_A, mappa: arc }, { tariffa: true, finali: 'ore' }, anni.periodi.map((p) => p.periodo), null, {
    voce: 'Progetto / Voce retribuita',
    sub: 'Subtotale compensi su progetti (€)',
    tot: 'Totale pagamento maturato (€)',
    prog: 'Progressivo cumulato pagamento (€)',
  });
}

// ── Libro ────────────────────────────────────────────────────────────────────────────────

/** Il libro completo del timesheet di un dipendente per il mese "AAAA-MM". */
export function creaExcelTimesheet(dip: DipendenteTimesheet, dati: DatiTimesheet, mese: string): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const m = costruisciMese(dati, mese);
  const anno = Number(mese.slice(0, 4));
  const ra = costruisciAnno(dati, anno);
  const anni = costruisciAnni(dati);

  const ts = foglioTimesheet(libro, dip, m);
  foglioPagamento(libro, dip, m, ts);
  foglioSintetico(libro, dip, m, ts);
  // Andamento e riepilogo annuale usano le righe degli archivi: prima si scrivono gli archivi, poi quei due
  // fogli, e alla fine si rimettono nell'ordine del file dell'utente.

  const indiceMese = Number(mese.slice(5, 7)) - 1;
  const arcM = foglioArchivio(
    libro,
    F_ARC_M,
    `ARCHIVIO MESI ${anno} – ORE E IMPORTI DI OGNI MESE`,
    ra.periodi.map((p) => dataExcel(`${p.periodo}-01`)),
    'mmm yyyy',
    ra,
    "Calcolati da Copilota (ore registrate, assenze approvate, ore da contratto, mesi inseriti a mano). La colonna del mese del timesheet è collegata al foglio 'Timesheet Mensile'.",
    {
      indice: indiceMese,
      // 15/12/2026: come nei conti di Copilota (comune/timesheet.ts, conDati) le ore da contratto contano solo in
      // un mese con dati; prima un mese vuoto portava negli archivi e nell'andamento tutte le ore da contratto
      // come «da allocare» appena Excel ricalcolava. Un mese inserito a mano conta sempre.
      presenze: () => (m.origine === 'storico' ? rif(F_TS, ts.cTot, ts.rPres) : `IF(${rif(F_TS, ts.cTot, ts.rTot)}>0,${rif(F_TS, ts.cTot, ts.rPres)},0)`),
      voce: (chiave, tipo) => {
        const r = ts.righe.get(chiave);
        return r == null ? null : rif(F_TS, tipo === 'ore' ? ts.cTot : ts.cImp, r);
      },
    },
  );
  const indiceAnno = anni.periodi.findIndex((p) => Number(p.periodo) === anno);
  const arcA = foglioArchivio(
    libro,
    F_ARC_A,
    'ARCHIVIO ANNI – ORE E IMPORTI PER ANNO',
    anni.periodi.map((p) => p.periodo),
    null,
    anni,
    `Calcolati da Copilota. La colonna del ${anno} somma i mesi del foglio 'Archivio Mesi'.`,
    indiceAnno < 0
      ? undefined
      : {
          indice: indiceAnno,
          presenze: () => `SUM(${rif(F_ARC_M, arcM.c0, arcM.rPresOre)}:${cella(arcM.c0 + 11, arcM.rPresOre)})`,
          voce: (chiave, tipo) => {
            const r = (tipo === 'ore' ? arcM.ore : arcM.importi).get(chiave);
            return r == null ? null : `SUM(${rif(F_ARC_M, arcM.c0, r)}:${cella(arcM.c0 + 11, r)})`;
          },
        },
  );

  foglioAndamento(libro, dip, anno, ra, arcM);
  foglioAnnuale(libro, dip, anno, anni, arcA);
  // Ordine dei fogli come nel file dell'utente.
  const ordine = [F_TS, F_PAG, F_SINT, F_AND, F_ANN, F_ARC_M, F_ARC_A];
  // orderNo decide l'ordine dei fogli nel file (ExcelJS lo usa ma non lo dichiara nei tipi).
  libro.worksheets.forEach((w) => ((w as ExcelJS.Worksheet & { orderNo: number }).orderNo = ordine.indexOf(w.name)));
  return libro;
}
