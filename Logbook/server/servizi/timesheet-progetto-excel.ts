// "><(((º> sabusabu <º)))><"
/**
 * Excel del timesheet di un PROGETTO (12/12/2026 sera, risposte 3 e 4c sulla stampa riassuntiva: il timesheet del
 * dipendente trasposto sul progetto, «prevedi anche excel con formule»). Quattro fogli, formule vive come
 * nell'Excel del dipendente (servizi/timesheet-excel.ts, di cui riusa stili e aiuti):
 *
 * 1. Timesheet Progetto  una riga per dipendente: tariffa sul progetto, ore giorno per giorno, totale ore (SUM) e
 *                        importo (ore × tariffa); sotto le ore del giorno (SUM), il costo del giorno (SUMPRODUCT
 *                        ore × tariffe) e il progressivo;
 * 2. Riepilogo Sintetico indicatori del mese, confronto col preventivo del progetto (costo e ore fino a oggi) e peso
 *                        di ogni dipendente sul costo del mese;
 * 3. Andamento Mensile   costi e ore dei 12 mesi dell'anno per dipendente; la colonna del mese del timesheet è
 *                        collegata al foglio 1, così una correzione lì si propaga;
 * 4. Riepilogo Annuale   costi e ore per anno; la colonna dell'anno somma l'andamento mensile.
 *
 * Il blocco del mese (bloccoMeseProgetto) lo usa anche l'Excel della stampa riassuntiva di Esporta, un blocco per
 * mese nello stesso foglio. Ore in decimali (7,50 = 7 ore e mezza), importi in euro; ogni formula porta anche il
 * risultato già calcolato (conFormula).
 */
import type ExcelJS from 'exceljs';
import { formattaData } from '../../comune/date';
import {
  costruisciAnniProgetto,
  costruisciAnnoProgetto,
  costruisciMeseProgetto,
  type DatiTimesheetProgetto,
  type RiepilogoProgetto,
  type TimesheetMeseProgetto,
} from '../../comune/timesheet-progetto';
import { FORMATO_EURO, FORMATO_EURO_SENZA_ZERO, conFormula, dataExcel, nuovoLibro } from './excel-formule';
import {
  FORMATO_ORE_CON_ZERO,
  FORMATO_ORE_DEC,
  FORMATO_PERCENTUALE,
  FORMATO_PERCENTUALE_SENZA_ZERO,
  GIORNI_BREVI,
  SFONDO_FESTIVO,
  cella,
  etichetta,
  intestazione,
  nota,
  quotaFormula,
  rif,
  stileTotale,
  titolo,
} from './timesheet-excel';

export const F_TS_PRJ = 'Timesheet Progetto';
const F_SINT = 'Riepilogo Sintetico';
const F_AND = 'Andamento Mensile';
const F_ANN = 'Riepilogo Annuale';

const ore = (minuti: number) => minuti / 60;
const euro = (cent: number | null) => (cent == null ? null : cent / 100);

/** «PRG-001 – Nome del progetto (Cliente)»: cella B2 dei fogli. */
export const nomeProgetto = (p: DatiTimesheetProgetto['progetto']) => `${p.codice} – ${p.nome}${p.cliente ? ` (${p.cliente})` : ''}`;

/** Posizioni di un blocco del mese, per le formule degli altri fogli. */
export type MappaBloccoProgetto = {
  c0: number;
  cTot: number;
  cImp: number;
  /** Riga di ogni dipendente, per id. */
  righe: Map<number, number>;
  rTotale: number;
  rCosto: number;
  rProg: number;
  /** Ultima riga scritta. */
  fine: number;
};

/**
 * Blocco del mese del timesheet del progetto a partire dalla riga `r0`: intestazione (date e giorni), una riga per
 * dipendente, ore del giorno, costo del giorno e progressivo. Le colonne dei giorni partono dalla D.
 */
export function bloccoMeseProgetto(f: ExcelJS.Worksheet, r0: number, m: TimesheetMeseProgetto): MappaBloccoProgetto {
  const c0 = 4;
  const cTot = c0 + m.giorni.length;
  const cImp = cTot + 1;
  // 14/12/2026 (risposte 1a 2a 3b 4b): dopo l'importo del mese di ogni dipendente, la sua quota sul costo del mese,
  // con la formula (importo ÷ importo della riga TOT-ORE); 100% nella riga COSTO.
  const cPct = cImp + 1;
  const rTotale = r0 + 2 + m.righe.length;
  const quota = (riga: number, importoCent: number | null) => {
    const q = quotaFormula(cImp, riga, rTotale, importoCent, m.totali.importoCent);
    conFormula(f.getCell(riga, cPct), q.formula, q.risultato, FORMATO_PERCENTUALE_SENZA_ZERO);
  };
  intestazione(f, r0, ['Matricola', 'Dipendente', 'Tariffa (€/h)', ...m.giorni.map((g) => dataExcel(g.data)), 'Totale ore (h)', 'Importo (€)', '% sul costo del mese']);
  m.giorni.forEach((_, i) => (f.getCell(r0, c0 + i).numFmt = 'dd'));
  const rGiorni = f.getRow(r0 + 1);
  m.giorni.forEach((g, i) => {
    const c = rGiorni.getCell(c0 + i);
    c.value = g.festivita ? 'Fest.' : GIORNI_BREVI[g.giornoSettimana];
    c.alignment = { horizontal: 'center' };
    c.font = { italic: true, size: 9 };
    if (g.festivita) {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SFONDO_FESTIVO } };
      c.note = g.festivita;
    }
  });

  const mappa: MappaBloccoProgetto = { c0, cTot, cImp, righe: new Map(), rTotale: 0, rCosto: 0, rProg: 0, fine: 0 };
  let riga = r0 + 2;
  const prima = riga;
  for (const r of m.righe) {
    const x = f.getRow(riga);
    x.getCell(1).value = r.codice;
    x.getCell(2).value = r.descrizione + (r.origine === 'storico' ? ' (mese a mano)' : '');
    x.getCell(3).value = euro(r.tariffaCent);
    x.getCell(3).numFmt = FORMATO_EURO;
    m.giorni.forEach((g, i) => {
      const c = x.getCell(c0 + i);
      c.value = r.minuti[g.data] ? ore(r.minuti[g.data]) : null;
      c.numFmt = FORMATO_ORE_DEC;
    });
    conFormula(x.getCell(cTot), `SUM(${cella(c0, riga)}:${cella(cTot - 1, riga)})`, ore(r.totaleMinuti), FORMATO_ORE_DEC);
    conFormula(x.getCell(cImp), `${cella(cTot, riga)}*C${riga}`, euro(r.importoCent ?? 0), FORMATO_EURO);
    quota(riga, r.importoCent);
    mappa.righe.set(r.dipendenteId, riga);
    riga++;
  }
  const ultima = riga - 1;
  const vuoto = ultima < prima;
  const somma = (col: number) => (vuoto ? '0' : `SUM(${cella(col, prima)}:${cella(col, ultima)})`);

  // Ore del giorno: tutti i dipendenti sul progetto.
  if (riga !== rTotale) throw new Error(`Timesheet del progetto: riga TOT-ORE ${riga} invece di ${rTotale}`);
  mappa.rTotale = riga;
  f.getCell(riga, 1).value = 'TOT-ORE';
  f.getCell(riga, 2).value = 'Ore sul progetto del giorno';
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), somma(c0 + i), ore(m.perGiorno[g.data].minuti), FORMATO_ORE_DEC));
  conFormula(f.getCell(riga, cTot), `SUM(${cella(c0, riga)}:${cella(cTot - 1, riga)})`, ore(m.totali.minuti), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, cImp), somma(cImp), euro(m.totali.importoCent), FORMATO_EURO);
  stileTotale(f, riga, cPct);
  riga++;

  // Costo del giorno: ore di ogni dipendente × la sua tariffa (SUMPRODUCT sulla colonna del giorno e la colonna C).
  mappa.rCosto = riga;
  f.getCell(riga, 1).value = 'COSTO';
  f.getCell(riga, 2).value = 'Costo del giorno (€)';
  const tariffe = vuoto ? '' : `$C$${prima}:$C$${ultima}`;
  m.giorni.forEach((g, i) =>
    conFormula(
      f.getCell(riga, c0 + i),
      // Con una riga sola SUMPRODUCT su due celle singole, una vuota, in Excel dà #VALORE! (15/12/2026): prodotto semplice.
      vuoto ? '0' : prima === ultima ? `N(${cella(c0 + i, prima)})*N($C$${prima})` : `SUMPRODUCT(${cella(c0 + i, prima)}:${cella(c0 + i, ultima)},${tariffe})`,
      m.perGiorno[g.data].importo / 100,
      FORMATO_EURO_SENZA_ZERO,
    ),
  );
  conFormula(f.getCell(riga, cImp), `SUM(${cella(c0, riga)}:${cella(cTot - 1, riga)})`, euro(m.totali.importoCent), FORMATO_EURO);
  quota(riga, m.totali.importoCent);
  stileTotale(f, riga, cPct);
  riga++;

  mappa.rProg = riga;
  f.getCell(riga, 1).value = 'PROG.';
  f.getCell(riga, 2).value = 'Progressivo costo del mese (€)';
  m.giorni.forEach((g, i) =>
    conFormula(f.getCell(riga, c0 + i), i === 0 ? cella(c0, mappa.rCosto) : `${cella(c0 + i - 1, riga)}+${cella(c0 + i, mappa.rCosto)}`, m.perGiorno[g.data].progressivo / 100, FORMATO_EURO),
  );
  stileTotale(f, riga, cPct);
  mappa.fine = riga;
  return mappa;
}

/** Larghezze delle colonne di un foglio con blocchi del mese (fino a `giorni` colonne di giorni). */
export function colonneBloccoProgetto(f: ExcelJS.Worksheet, giorni: number) {
  f.getColumn(1).width = 13;
  f.getColumn(2).width = 34;
  f.getColumn(3).width = 12;
  for (let c = 4; c < 4 + giorni; c++) f.getColumn(c).width = 7;
  f.getColumn(4 + giorni).width = 12;
  f.getColumn(5 + giorni).width = 14;
  f.getColumn(6 + giorni).width = 12; // «% sul costo del mese» (14/12/2026)
}

// ── 1. Timesheet Progetto ───────────────────────────────────────────────────────────────

function foglioTimesheetProgetto(libro: ExcelJS.Workbook, d: DatiTimesheetProgetto, m: TimesheetMeseProgetto) {
  const f = libro.addWorksheet(F_TS_PRJ, { views: [{ state: 'frozen', xSplit: 3, ySplit: 5 }] });
  colonneBloccoProgetto(f, m.giorni.length);
  titolo(f, 'TIMESHEET DEL PROGETTO – ORE E COSTI DEI DIPENDENTI');
  etichetta(f, 'A2', 'Progetto:');
  f.getCell('B2').value = nomeProgetto(d.progetto);
  etichetta(f, 'C2', 'Mese:');
  f.getCell('D2').value = dataExcel(`${m.mese}-01`);
  f.getCell('D2').numFmt = 'mmmm yyyy';
  f.mergeCells('D2:G2');
  f.getCell('D2').alignment = { horizontal: 'left' };
  nota(f, 'H2', `Periodo del progetto: dal ${formattaData(d.progetto.dataInizio)}${d.progetto.dataFine ? ` al ${formattaData(d.progetto.dataFine)}` : ', senza fine prevista'}.`);
  const t = bloccoMeseProgetto(f, 4, m);
  nota(f, `A${t.fine + 2}`, 'Ore e tariffe dei timesheet dei dipendenti: tariffa del dipendente sul progetto nel mese (Timesheet e pagamenti) o, dove manca, il suo costo orario lordo.');
  nota(f, `A${t.fine + 3}`, 'Cambiando ore o tariffe in questo foglio si ricalcolano totali, costo del giorno, progressivo, sintesi e andamento.');
  if (m.totali.importiIncompleti) nota(f, `A${t.fine + 4}`, 'Attenzione: qualche dipendente con ore non ha né tariffa né paga oraria: il suo importo non è contato.');
  return t;
}

// ── 2. Riepilogo Sintetico ──────────────────────────────────────────────────────────────

function foglioSintetico(libro: ExcelJS.Workbook, d: DatiTimesheetProgetto, m: TimesheetMeseProgetto, t: MappaBloccoProgetto, totaleAnni: { importo: string; ore: string; cent: number; minuti: number }) {
  const f = libro.addWorksheet(F_SINT);
  f.columns = [{ width: 46 }, { width: 40 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 16 }];
  titolo(f, 'RIEPILOGO SINTETICO DEL PROGETTO – ORE, COSTI E PREVENTIVO');
  etichetta(f, 'A3', 'INDICATORI DEL MESE E DEL PROGETTO');
  const p = d.progetto;
  const prevCent = p.preventivoManodoperaCent;
  const prevOre = p.preventivoOre;
  const indicatori: [string, string | null, number | string | Date | null, string?][] = [
    ['Progetto', rif(F_TS_PRJ, 2, 2), nomeProgetto(p)],
    ['Mese di riferimento', rif(F_TS_PRJ, 4, 2), dataExcel(`${m.mese}-01`), 'mmmm yyyy'],
    ['Ore sul progetto nel mese', rif(F_TS_PRJ, t.cTot, t.rTotale), ore(m.totali.minuti), FORMATO_ORE_DEC],
    ['Costo della manodopera nel mese (€)', rif(F_TS_PRJ, t.cImp, t.rTotale), euro(m.totali.importoCent), FORMATO_EURO],
    ['Dipendenti con ore nel mese', `COUNTIF(${rif(F_TS_PRJ, t.cTot, 6)}:${cella(t.cTot, Math.max(6, t.rTotale - 1))},">0")`, m.totali.dipendenti],
    ['Costo medio orario del mese (€/h)', `IFERROR(B7/B6,0)`, euro(m.totali.costoMedioOrarioCent) ?? 0, FORMATO_EURO],
    ['Costo della manodopera fino a oggi (€)', totaleAnni.importo, totaleAnni.cent / 100, FORMATO_EURO],
    ['Ore fino a oggi', totaleAnni.ore, ore(totaleAnni.minuti), FORMATO_ORE_DEC],
    ['Preventivo manodopera (€)', null, euro(prevCent), FORMATO_EURO],
    ['Preventivo usato (costo fino a oggi ÷ preventivo)', `IFERROR(B10/B12,0)`, prevCent ? totaleAnni.cent / prevCent : 0, FORMATO_PERCENTUALE],
    ['Ore preventivate', null, prevOre, FORMATO_ORE_DEC],
    ['Ore usate (ore fino a oggi ÷ preventivate)', `IFERROR(B11/B14,0)`, prevOre ? ore(totaleAnni.minuti) / prevOre : 0, FORMATO_PERCENTUALE],
  ];
  indicatori.forEach(([testo, formula, risultato, formato], i) => {
    f.getCell(4 + i, 1).value = testo;
    const c = f.getCell(4 + i, 2);
    if (formula) conFormula(c, formula, risultato, formato);
    else {
      c.value = risultato;
      if (formato) c.numFmt = formato;
    }
  });
  stileTotale(f, 7, 2);
  stileTotale(f, 10, 2);

  const rInt = 4 + indicatori.length + 2;
  intestazione(f, rInt, ['Matricola', 'Dipendente', 'Tariffa (€/h)', 'Ore del mese (h)', 'Importo (€)', '% sul costo del mese']);
  let riga = rInt + 1;
  const prima = riga;
  for (const r of m.righe) {
    const rTs = t.righe.get(r.dipendenteId)!;
    conFormula(f.getCell(riga, 1), rif(F_TS_PRJ, 1, rTs), r.codice);
    conFormula(f.getCell(riga, 2), rif(F_TS_PRJ, 2, rTs), r.descrizione);
    conFormula(f.getCell(riga, 3), rif(F_TS_PRJ, 3, rTs), euro(r.tariffaCent), FORMATO_EURO);
    conFormula(f.getCell(riga, 4), rif(F_TS_PRJ, t.cTot, rTs), ore(r.totaleMinuti), FORMATO_ORE_DEC);
    conFormula(f.getCell(riga, 5), rif(F_TS_PRJ, t.cImp, rTs), euro(r.importoCent ?? 0), FORMATO_EURO);
    conFormula(f.getCell(riga, 6), `IF($B$7>0,E${riga}/$B$7,0)`, m.totali.importoCent > 0 ? (r.importoCent ?? 0) / m.totali.importoCent : 0, FORMATO_PERCENTUALE);
    riga++;
  }
  const ultima = riga - 1;
  f.getCell(riga, 1).value = 'TOTALE';
  f.getCell(riga, 2).value = 'Totale dipendenti';
  const s = (col: string) => (m.righe.length ? `SUM(${col}${prima}:${col}${ultima})` : '0');
  conFormula(f.getCell(riga, 4), s('D'), ore(m.totali.minuti), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, 5), s('E'), euro(m.totali.importoCent), FORMATO_EURO);
  conFormula(f.getCell(riga, 6), s('F'), m.totali.importoCent > 0 ? 1 : 0, FORMATO_PERCENTUALE);
  stileTotale(f, riga, 6);
  nota(f, `A${riga + 2}`, 'Costo e ore «fino a oggi» sommano tutti gli anni del foglio «Riepilogo Annuale». Il preventivo è quello della scheda del progetto.');
}

// ── 3 e 4. Andamento Mensile e Riepilogo Annuale ────────────────────────────────────────

/**
 * Matrice per periodo (mesi dell'anno o anni): sezione costi e sezione ore, una riga per dipendente, totale e
 * progressivo. `collega(dipendenteId, tipo)` dà la formula della colonna `indice` (il mese del timesheet o l'anno
 * corrente), le altre colonne sono valori calcolati da Copilota. Ritorna le righe e le colonne dei totali.
 */
function foglioPeriodi(
  libro: ExcelJS.Workbook,
  nome: string,
  testoTitolo: string,
  d: DatiTimesheetProgetto,
  rp: RiepilogoProgetto,
  intestazioni: (string | Date)[],
  formatoIntestazione: string | null,
  collega: { indice: number; formula: (dipendenteId: number, tipo: 'importi' | 'ore') => string | null } | null,
  testoNota: string,
) {
  const n = rp.periodi.length;
  const f = libro.addWorksheet(nome, { views: [{ state: 'frozen', xSplit: 3 }] });
  f.getColumn(1).width = 13;
  f.getColumn(2).width = 34;
  f.getColumn(3).width = 13;
  for (let c = 4; c <= 4 + n + 1; c++) f.getColumn(c).width = 13;
  titolo(f, testoTitolo);
  etichetta(f, 'A2', 'Progetto:');
  conFormula(f.getCell('B2'), rif(F_TS_PRJ, 2, 2), nomeProgetto(d.progetto));
  nota(f, 'D2', testoNota);
  const cP = 4;
  const cTot = cP + n;
  const cMed = cTot + 1;
  const conImporto = rp.periodi.filter((p) => p.importo > 0).length;
  const posizioni = { importi: new Map<number, number>(), ore: new Map<number, number>(), cTot, rTotImporti: 0, rTotOre: 0 };

  const sezione = (r0: number, tipo: 'importi' | 'ore') => {
    // 14/12/2026 («sui mesi che non abbiamo a sistema nel riepilogo annuale deve segnare 0»): formati con lo zero
    // scritto e valore 0 al posto della cella vuota nei periodi senza dati.
    const formato = tipo === 'importi' ? FORMATO_EURO : FORMATO_ORE_CON_ZERO;
    etichetta(f, `A${r0}`, tipo === 'importi' ? 'COSTO (€)' : 'ORE (h)');
    const r = intestazione(f, r0 + 1, ['Matricola', 'Dipendente', tipo === 'importi' ? 'Tariffa attuale (€/h)' : '', ...intestazioni, tipo === 'importi' ? 'Totale (€)' : 'Totale (h)', 'Media per periodo']);
    if (formatoIntestazione) intestazioni.forEach((_, i) => (r.getCell(cP + i).numFmt = formatoIntestazione));
    let riga = r0 + 2;
    const prima = riga;
    for (const v of rp.voci) {
      f.getCell(riga, 1).value = v.codice;
      f.getCell(riga, 2).value = v.descrizione;
      if (tipo === 'importi') {
        f.getCell(riga, 3).value = euro(v.tariffaAttualeCent);
        f.getCell(riga, 3).numFmt = FORMATO_EURO;
      }
      rp.periodi.forEach((_, i) => {
        const valore = tipo === 'importi' ? v.importi[i] / 100 : ore(v.minuti[i]);
        const c = f.getCell(riga, cP + i);
        const formula = collega && collega.indice === i ? collega.formula(v.dipendenteId, tipo) : null;
        if (formula) conFormula(c, formula, valore, formato);
        else {
          c.value = valore;
          c.numFmt = formato;
        }
      });
      const totale = tipo === 'importi' ? v.totaleImporto / 100 : ore(v.totaleMinuti);
      conFormula(f.getCell(riga, cTot), `SUM(${cella(cP, riga)}:${cella(cTot - 1, riga)})`, totale, tipo === 'importi' ? FORMATO_EURO : FORMATO_ORE_DEC);
      (tipo === 'importi' ? posizioni.importi : posizioni.ore).set(v.dipendenteId, riga);
      riga++;
    }
    const ultima = riga - 1;
    const rTot = riga;
    f.getCell(rTot, 1).value = 'TOTALE';
    f.getCell(rTot, 2).value = tipo === 'importi' ? 'Costo totale del progetto (€)' : 'Ore totali sul progetto';
    const somma = (col: number) => (rp.voci.length ? `SUM(${cella(col, prima)}:${cella(col, ultima)})` : '0');
    rp.periodi.forEach((p, i) => conFormula(f.getCell(rTot, cP + i), somma(cP + i), tipo === 'importi' ? p.importo / 100 : ore(p.minuti), formato));
    const totale = tipo === 'importi' ? rp.totale.importo / 100 : ore(rp.totale.minuti);
    conFormula(f.getCell(rTot, cTot), `SUM(${cella(cP, rTot)}:${cella(cTot - 1, rTot)})`, totale, tipo === 'importi' ? FORMATO_EURO : FORMATO_ORE_DEC);
    // media sui periodi con un costo, come la «Media mensile» dell'Excel del dipendente
    const contaSe = `COUNTIF(${cella(cP, posizioni.rTotImporti || rTot)}:${cella(cTot - 1, posizioni.rTotImporti || rTot)},">0")`;
    conFormula(f.getCell(rTot, cMed), `IFERROR(${cella(cTot, rTot)}/${contaSe},0)`, conImporto ? totale / conImporto : 0, tipo === 'importi' ? FORMATO_EURO : FORMATO_ORE_DEC);
    stileTotale(f, rTot, cMed);
    if (tipo === 'importi') {
      posizioni.rTotImporti = rTot;
      const rProg = rTot + 1;
      f.getCell(rProg, 1).value = 'PROG.';
      f.getCell(rProg, 2).value = 'Progressivo costo (€)';
      rp.periodi.forEach((p, i) => conFormula(f.getCell(rProg, cP + i), i === 0 ? cella(cP, rTot) : `${cella(cP + i - 1, rProg)}+${cella(cP + i, rTot)}`, p.progressivo / 100, FORMATO_EURO));
      stileTotale(f, rProg, cMed);
      return rProg;
    }
    posizioni.rTotOre = rTot;
    const rMedio = rTot + 1;
    f.getCell(rMedio, 1).value = '€/h';
    f.getCell(rMedio, 2).value = 'Costo medio orario (€/h)';
    rp.periodi.forEach((p, i) => conFormula(f.getCell(rMedio, cP + i), `IFERROR(${cella(cP + i, posizioni.rTotImporti)}/${cella(cP + i, rTot)},0)`, euro(p.costoMedioOrarioCent) ?? 0, FORMATO_EURO));
    conFormula(f.getCell(rMedio, cTot), `IFERROR(${cella(cTot, posizioni.rTotImporti)}/${cella(cTot, rTot)},0)`, euro(rp.totale.costoMedioOrarioCent) ?? 0, FORMATO_EURO);
    stileTotale(f, rMedio, cMed);
    return rMedio;
  };
  const fine = sezione(4, 'importi');
  sezione(fine + 3, 'ore');
  return posizioni;
}

// ── Libro ────────────────────────────────────────────────────────────────────────────────

/** Il libro completo del timesheet del progetto per il mese "AAAA-MM". */
export function creaExcelTimesheetProgetto(d: DatiTimesheetProgetto, mese: string): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const m = costruisciMeseProgetto(d, mese);
  const anno = Number(mese.slice(0, 4));
  const ra = costruisciAnnoProgetto(d, anno);
  const anni = costruisciAnniProgetto(d);

  const t = foglioTimesheetProgetto(libro, d, m);
  // Andamento collegato al foglio 1 nella colonna del mese; annuale collegato all'andamento nella colonna dell'anno.
  const indiceMese = Number(mese.slice(5, 7)) - 1;
  const and = foglioPeriodi(
    libro,
    F_AND,
    `ANDAMENTO ${anno} DEL PROGETTO – COSTI E ORE DI OGNI MESE`,
    d,
    ra,
    ra.periodi.map((p) => dataExcel(`${p.periodo}-01`)),
    'mmm yyyy',
    {
      indice: indiceMese,
      formula: (id, tipo) => {
        const r = t.righe.get(id);
        return r == null ? null : rif(F_TS_PRJ, tipo === 'importi' ? t.cImp : t.cTot, r);
      },
    },
    "Calcolati da Copilota dai timesheet dei dipendenti. La colonna del mese del timesheet è collegata al foglio 'Timesheet Progetto'.",
  );
  const indiceAnno = anni.periodi.findIndex((p) => Number(p.periodo) === anno);
  const ann = foglioPeriodi(
    libro,
    F_ANN,
    'RIEPILOGO ANNUALE DEL PROGETTO – COSTI E ORE PER ANNO',
    d,
    anni,
    anni.periodi.map((p) => p.periodo),
    null,
    indiceAnno < 0
      ? null
      : {
          indice: indiceAnno,
          formula: (id, tipo) => {
            const r = (tipo === 'importi' ? and.importi : and.ore).get(id);
            return r == null ? null : rif(F_AND, and.cTot, r);
          },
        },
    `Calcolati da Copilota. La colonna del ${anno} è il totale del foglio 'Andamento Mensile'.`,
  );
  foglioSintetico(libro, d, m, t, {
    importo: rif(F_ANN, ann.cTot, ann.rTotImporti),
    ore: rif(F_ANN, ann.cTot, ann.rTotOre),
    cent: anni.totale.importo,
    minuti: anni.totale.minuti,
  });
  const ordine = [F_TS_PRJ, F_SINT, F_AND, F_ANN];
  // orderNo decide l'ordine dei fogli nel file (ExcelJS lo usa ma non lo dichiara nei tipi).
  libro.worksheets.forEach((w) => ((w as ExcelJS.Worksheet & { orderNo: number }).orderNo = ordine.indexOf(w.name)));
  return libro;
}
