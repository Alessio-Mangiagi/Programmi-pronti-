// "><(((º> sabusabu <º)))><"
/**
 * Excel con le formule delle metriche dei dipendenti (14/12/2026, accanto al PDF di servizi/metriche-dipendenti-pdf.ts:
 * «per la parte 2 farei anche l'Excel con le formule», accettato con le risposte 1a 2b 3a 4c). Stessi contenuti del
 * PDF, dati da servizi/metriche-dipendenti.ts; ogni formula porta anche il risultato già calcolato (conFormula).
 *
 * Fogli:
 * - «Indice»: il progetto (se c'è) e ogni dipendente col collegamento al suo foglio, ore e importo presi con una
 *   formula dal foglio, totale con SUM;
 * - solo dalla pagina del progetto, «Totale per anno»: costo e ore di ogni dipendente anno per anno (formule verso il
 *   foglio del dipendente), totali, costo medio orario e, sotto, costo e ore del progetto mese per mese;
 * - un foglio per dipendente con le quattro tabelle del PDF una sotto l'altra e un'interruzione di pagina fra l'una e
 *   l'altra (in stampa: una tabella per pagina, A4 orizzontale, larghezza adattata al foglio):
 *   1. totale per anno: compenso = totale della tabella 2, pagamento = compenso + assenze, progressivo, ore = totale
 *      della tabella 2, costo medio = compenso / ore; dal progetto anche ore, costo e quote sul progetto;
 *   2. ore e costo per progetto, anno per anno (coppie Costo | Ore), totali con SUM;
 *   3. mese per mese: costi per progetto, subtotale, assenze, pagamento, progressivo, ore e quadratura;
 *   4. presenze e assenze, anno per anno: ore su progetti dalla tabella 1, quadratura, copertura, assenze con SUM.
 * Cambiando costo o ore di un progetto nella tabella 2 si rifanno la tabella 1, la 4, il foglio del progetto e l'indice.
 * Gli zeri si vedono (anni senza dati a 0, risposta 3a); le quote senza un totale restano vuote.
 */
import type ExcelJS from 'exceljs';
import { formattaData } from '../../comune/date';
import { descriviOrario, orarioSettimana } from '../../comune/orario-contratto';
import type { RiepilogoPeriodi } from '../../comune/timesheet';
import { FORMATO_EURO, conFormula, dataExcel, foglioFormula, nuovoLibro } from './excel-formule';
import { nomeMetriche, type DatiMetriche, type MetricheDipendente } from './metriche-dipendenti';
import { nomeFoglio } from './stampa-riassuntiva-excel';
import { FORMATO_ORE_CON_ZERO, FORMATO_PERCENTUALE, cella, cellaFissa, etichetta, intestazione, nota, stileTotale, titolo } from './timesheet-excel';

/** Importi ed ore con lo zero scritto: gli anni senza dati segnano 0 (risposta 3a). */
const NUM = FORMATO_ORE_CON_ZERO;
const QUAD = '#,##0.00;-#,##0.00;0.00';
const PCT = FORMATO_PERCENTUALE;
const eu = (cent: number) => cent / 100;
const h = (minuti: number) => minuti / 60;
const quota = (parte: number, totale: number) => (totale > 0 ? parte / totale : '');
const somma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** Minuti e importi della riga del progetto in un riepilogo del dipendente (zeri se non ci ha lavorato). */
function vocePr(r: RiepilogoPeriodi, progettoId: number) {
  const v = r.voci.find((x) => x.chiave === `P:${progettoId}`);
  const n = r.periodi.length;
  return { minuti: v?.minuti ?? Array<number>(n).fill(0), importi: v?.importi ?? Array<number>(n).fill(0) };
}

/** Stampa: A4 orizzontale, larghezza adattata a una pagina, in altezza quante pagine servono (interruzioni a mano). */
function perStampa(f: ExcelJS.Worksheet) {
  f.pageSetup.orientation = 'landscape';
  f.pageSetup.paperSize = 9;
  f.pageSetup.fitToPage = true;
  f.pageSetup.fitToWidth = 1;
  f.pageSetup.fitToHeight = 0;
}

// ── Tabelle per periodo ─────────────────────────────────────────────────────────────────

/** Una cella: formula (con il risultato) o valore. */
type Cella = { fx?: string; v: number | string };
/**
 * Una riga di tabella. `cella(i, riga)`: la colonna i (periodo), con `riga(chiave)` il numero di riga di un'altra riga
 * della stessa tabella (o di un'altra tabella del foglio, passata in `fuori`). `totale`: SUM della riga, nessuno, o una
 * formula propria (per quote e costo medio, che non si sommano).
 */
type DefRiga = {
  chiave: string;
  codice: string;
  voce: string;
  formato: string;
  stile?: 'totale' | 'grassetto';
  cella: (i: number, riga: (k: string) => number) => Cella;
  totale: 'somma' | 'nessuno' | ((riga: (k: string) => number, cTot: number) => Cella);
};

function metti(c: ExcelJS.Cell, x: Cella, formato: string) {
  if (x.fx) conFormula(c, x.fx, x.v, formato);
  else {
    c.value = x.v === '' ? null : x.v;
    c.numFmt = formato;
  }
}

/**
 * Scrive una tabella da `r0`: etichetta, intestazione (Codice, Voce, periodi, Totale) e righe; colonne dei periodi
 * dalla C. Ritorna il numero di riga di ogni chiave e l'ultima riga scritta.
 */
function tabella(f: ExcelJS.Worksheet, r0: number, testo: string, periodi: (string | Date)[], formatoPeriodo: string | null, defs: DefRiga[], fuori: Record<string, number> = {}) {
  etichetta(f, `A${r0}`, testo);
  const intest = intestazione(f, r0 + 1, ['Codice', 'Voce', ...periodi, 'Totale']);
  if (formatoPeriodo) periodi.forEach((_, i) => (intest.getCell(3 + i).numFmt = formatoPeriodo));
  const n = periodi.length;
  const cTot = 3 + n;
  const righe = new Map(defs.map((d, k) => [d.chiave, r0 + 2 + k]));
  const riga = (k: string) => {
    const r = righe.get(k) ?? fuori[k];
    if (r == null) throw new Error(`Riga «${k}» non trovata nella tabella «${testo}»`);
    return r;
  };
  defs.forEach((d) => {
    const r = riga(d.chiave);
    f.getCell(r, 1).value = d.codice;
    f.getCell(r, 2).value = d.voce;
    const celle = Array.from({ length: n }, (_, i) => d.cella(i, riga));
    celle.forEach((x, i) => metti(f.getCell(r, 3 + i), x, d.formato));
    if (d.totale === 'somma') conFormula(f.getCell(r, cTot), `SUM(${cella(3, r)}:${cella(cTot - 1, r)})`, somma(celle.map((x) => (typeof x.v === 'number' ? x.v : 0))), d.formato);
    else if (d.totale !== 'nessuno') metti(f.getCell(r, cTot), d.totale(riga, cTot), d.formato);
    if (d.stile === 'totale') stileTotale(f, r, cTot);
    else if (d.stile === 'grassetto') for (let c = 1; c <= cTot; c++) f.getCell(r, c).font = { bold: true };
  });
  return { righe, fine: r0 + 1 + defs.length, cTot };
}

// ── Foglio del progetto (posizioni) ─────────────────────────────────────────────────────

/** Dove stanno le righe del foglio «Totale per anno»: i fogli dei dipendenti ci puntano per le quote. */
type LayoutProgetto = {
  nome: string;
  /** Il nome pronto per le formule: 'Totale per anno'. */
  ff: string;
  rCosti: number;
  rTotCosti: number;
  rOre: number;
  rTotOre: number;
  rMedio: number;
  rMesi: number;
  rCostoMesi: number;
  rOreMesi: number;
  cTotAnni: number;
  cTotMesi: number;
};

function layoutProgetto(nome: string, dipendenti: number, anni: number, mesi: number): LayoutProgetto {
  const rCosti = 4;
  const rTotCosti = rCosti + 2 + dipendenti;
  const rOre = rTotCosti + 3;
  const rTotOre = rOre + 2 + dipendenti;
  const rMedio = rTotOre + 1;
  const rMesi = rMedio + 3;
  return { nome, ff: foglioFormula(nome), rCosti, rTotCosti, rOre, rTotOre, rMedio, rMesi, rCostoMesi: rMesi + 2, rOreMesi: rMesi + 3, cTotAnni: 3 + anni, cTotMesi: 3 + mesi };
}

// ── Foglio del dipendente ───────────────────────────────────────────────────────────────

type FoglioScritto = { nome: string; /** Righe della tabella 1 (totale per anno). */ righeA: Map<string, number>; cTotA: number };

function foglioDipendente(libro: ExcelJS.Workbook, x: MetricheDipendente, dati: DatiMetriche, lp: LayoutProgetto | null): FoglioScritto {
  const nome = nomeFoglio(libro, nomeMetriche(x.dip));
  const f = libro.addWorksheet(nome, { views: [{ state: 'frozen', xSplit: 2 }] });
  perStampa(f);
  f.getColumn(1).width = 12;
  f.getColumn(2).width = 42;
  for (let c = 3; c <= 3 + 40; c++) f.getColumn(c).width = 11;
  const orario = descriviOrario(orarioSettimana({ oreSettimanali: x.dip.oreSettimanali, oreGiorni: x.dip.oreGiorni }));
  titolo(f, `${nomeMetriche(x.dip)} (${x.dip.matricola})`);
  nota(
    f,
    'A2',
    `${x.dip.oreSettimanali} ore settimanali${orario ? ` (${orario})` : ''}, assunto il ${formattaData(x.dip.dataAssunzione)}${x.dip.dataCessazione ? `, cessato il ${formattaData(x.dip.dataCessazione)}` : ''}. Quattro tabelle, una per pagina in stampa; le formule le tengono insieme (cambiando costo o ore di un progetto nella seconda si rifanno la prima e l'ultima).`,
  );

  const pr = dati.progetto;
  const focus = pr ? `P:${pr.p.id}` : null;
  const r = x.anni;
  const n = r.periodi.length;
  const anni = r.periodi.map((p) => p.periodo);
  const progetti = r.voci.filter((v) => v.voce === 'PROGETTO');

  // ── 1. Totale per anno (le formule puntano alla tabella 2, che sta sotto: la sua posizione si calcola prima) ──
  let rB = 0;
  const cCostoB = (i: number) => 3 + 2 * i;
  const cOreB = (i: number) => 4 + 2 * i;
  const rigaB = (k: number) => rB + 3 + k;
  const rTotB = () => rB + 3 + progetti.length;
  const kFocus = progetti.findIndex((v) => v.chiave === focus);

  const defsA: DefRiga[] = [];
  if (pr && lp) {
    const v = vocePr(r, pr.p.id);
    const totPr = (col: number) => `${lp.ff}!${cellaFissa(col, lp.rTotCosti)}`;
    defsA.push(
      { chiave: 'PRJ-ORE', codice: pr.p.codice, voce: `Ore sul progetto ${pr.p.codice}`, formato: NUM, stile: 'grassetto', cella: (i) => (kFocus >= 0 ? { fx: cella(cOreB(i), rigaB(kFocus)), v: h(v.minuti[i]) } : { v: 0 }), totale: 'somma' },
      { chiave: 'PRJ-COSTO', codice: pr.p.codice, voce: `Costo sul progetto ${pr.p.codice} (€)`, formato: NUM, stile: 'grassetto', cella: (i) => (kFocus >= 0 ? { fx: cella(cCostoB(i), rigaB(kFocus)), v: eu(v.importi[i]) } : { v: 0 }), totale: 'somma' },
      {
        chiave: 'PRJ-QUOTA',
        codice: '%',
        voce: 'Quota del costo del progetto',
        formato: PCT,
        cella: (i, riga) => ({ fx: `IF(${totPr(3 + i)}>0,${cella(3 + i, riga('PRJ-COSTO'))}/${totPr(3 + i)},"")`, v: quota(v.importi[i], pr.anni.periodi[i].importo) }),
        totale: (riga, cTot) => ({ fx: `IF(${totPr(lp.cTotAnni)}>0,${cella(cTot, riga('PRJ-COSTO'))}/${totPr(lp.cTotAnni)},"")`, v: quota(somma(v.importi), pr.anni.totale.importo) }),
      },
      {
        chiave: 'PRJ-QUOTA-ORE',
        codice: '%',
        voce: 'Quota delle sue ore su progetti',
        formato: PCT,
        cella: (i, riga) => ({ fx: `IF(${cella(3 + i, riga('ORE'))}>0,${cella(3 + i, riga('PRJ-ORE'))}/${cella(3 + i, riga('ORE'))},"")`, v: quota(v.minuti[i], r.periodi[i].progetti) }),
        totale: (riga, cTot) => ({ fx: `IF(${cella(cTot, riga('ORE'))}>0,${cella(cTot, riga('PRJ-ORE'))}/${cella(cTot, riga('ORE'))},"")`, v: quota(somma(v.minuti), r.totale.progetti) }),
      },
    );
  }
  defsA.push(
    { chiave: 'COMP', codice: 'SUBTOT', voce: 'Compenso su progetti (€)', formato: NUM, cella: (i) => ({ fx: cella(cCostoB(i), rTotB()), v: eu(r.periodi[i].importoProgetti) }), totale: 'somma' },
    { chiave: 'ASS', codice: 'ASS', voce: 'Assenze retribuite (€)', formato: NUM, cella: (i) => ({ v: eu(r.periodi[i].importoAssenze) }), totale: 'somma' },
    { chiave: 'TOT', codice: 'TOTALE', voce: 'Totale pagamento (€)', formato: NUM, stile: 'totale', cella: (i, riga) => ({ fx: `${cella(3 + i, riga('COMP'))}+${cella(3 + i, riga('ASS'))}`, v: eu(r.periodi[i].importoTotale) }), totale: 'somma' },
    { chiave: 'PROG', codice: 'PROG.', voce: 'Progressivo cumulato (€)', formato: NUM, cella: (i, riga) => ({ fx: i === 0 ? cella(3, riga('TOT')) : `${cella(2 + i, riga('PROG'))}+${cella(3 + i, riga('TOT'))}`, v: eu(r.periodi[i].progressivo) }), totale: 'nessuno' },
    { chiave: 'ORE', codice: 'TOT-PRJ', voce: 'Ore su progetti', formato: NUM, cella: (i) => ({ fx: cella(cOreB(i), rTotB()), v: h(r.periodi[i].progetti) }), totale: 'somma' },
    {
      chiave: 'MEDIO',
      codice: '€/h',
      voce: 'Costo medio orario progetti (€/h)',
      formato: NUM,
      cella: (i, riga) => ({ fx: `IFERROR(${cella(3 + i, riga('COMP'))}/${cella(3 + i, riga('ORE'))},0)`, v: eu(r.periodi[i].costoMedioOrarioCent ?? 0) }),
      totale: (riga, cTot) => ({ fx: `IFERROR(${cella(cTot, riga('COMP'))}/${cella(cTot, riga('ORE'))},0)`, v: eu(r.totale.costoMedioOrarioCent ?? 0) }),
    },
  );
  const rA = 4;
  rB = rA + 2 + defsA.length + 2;
  const a = tabella(f, rA, `TOTALE PER ANNO, DAL ${anni[0]} AL ${anni[n - 1]} (gli anni senza dati segnano 0)`, anni, null, defsA);
  f.getRow(a.fine).addPageBreak();

  // ── 2. Ore e costo per progetto, anno per anno (coppie Costo | Ore) ──
  etichetta(f, `A${rB}`, `ORE E COSTO PER PROGETTO, ANNO PER ANNO${pr ? ` (in grassetto ${pr.p.codice})` : ''}`);
  intestazione(f, rB + 1, ['Codice', 'Progetto', ...anni.flatMap((x) => [x, null]), 'Totale', null]);
  for (let i = 0; i <= n; i++) f.mergeCells(rB + 1, cCostoB(i), rB + 1, cOreB(i));
  intestazione(f, rB + 2, [null, null, ...Array.from({ length: n + 1 }, () => ['Costo (€)', 'Ore (h)']).flat()]);
  const elenco = (r0: number, col: (i: number) => number) => Array.from({ length: n }, (_, i) => cella(col(i), r0)).join(',');
  progetti.forEach((v, k) => {
    const rr = rigaB(k);
    f.getCell(rr, 1).value = v.codice;
    f.getCell(rr, 2).value = v.descrizione;
    for (let i = 0; i < n; i++) {
      metti(f.getCell(rr, cCostoB(i)), { v: eu(v.importi[i]) }, NUM);
      metti(f.getCell(rr, cOreB(i)), { v: h(v.minuti[i]) }, NUM);
    }
    conFormula(f.getCell(rr, cCostoB(n)), `SUM(${elenco(rr, cCostoB)})`, eu(v.totaleImporto), NUM);
    conFormula(f.getCell(rr, cOreB(n)), `SUM(${elenco(rr, cOreB)})`, h(v.totaleMinuti), NUM);
    if (v.chiave === focus) for (let c = 1; c <= cOreB(n); c++) f.getCell(rr, c).font = { bold: true };
  });
  const rt = rTotB();
  f.getCell(rt, 1).value = 'TOTALE';
  f.getCell(rt, 2).value = 'Totale progetti';
  const colonna = (c: number) => (progetti.length ? `SUM(${cella(c, rigaB(0))}:${cella(c, rigaB(progetti.length - 1))})` : '0');
  for (let i = 0; i <= n; i++) {
    conFormula(f.getCell(rt, cCostoB(i)), colonna(cCostoB(i)), eu(i < n ? r.periodi[i].importoProgetti : r.totale.importoProgetti), NUM);
    conFormula(f.getCell(rt, cOreB(i)), colonna(cOreB(i)), h(i < n ? r.periodi[i].progetti : r.totale.progetti), NUM);
  }
  stileTotale(f, rt, cOreB(n));
  f.getRow(rt).addPageBreak();

  // ── 3. Mese per mese ──
  const rm = x.mesi;
  const progM = rm.voci.filter((v) => v.voce === 'PROGETTO');
  const assM = rm.voci.filter((v) => v.voce !== 'PROGETTO');
  const kFocusM = progM.findIndex((v) => v.chiave === focus);
  const defsC: DefRiga[] = [];
  if (pr && lp) {
    const v = vocePr(rm, pr.p.id);
    const totMese = (col: number) => `${lp.ff}!${cellaFissa(col, lp.rCostoMesi)}`;
    defsC.push(
      { chiave: 'PRJ-ORE', codice: pr.p.codice, voce: `Ore sul progetto ${pr.p.codice}`, formato: NUM, stile: 'grassetto', cella: (i) => ({ v: h(v.minuti[i]) }), totale: 'somma' },
      { chiave: 'PRJ-COSTO', codice: pr.p.codice, voce: `Costo sul progetto ${pr.p.codice} (€)`, formato: NUM, stile: 'grassetto', cella: (i, riga) => (kFocusM >= 0 ? { fx: cella(3 + i, riga(`P${kFocusM}`)), v: eu(v.importi[i]) } : { v: 0 }), totale: 'somma' },
      {
        chiave: 'PRJ-QUOTA',
        codice: '%',
        voce: 'Quota del costo del progetto',
        formato: PCT,
        cella: (i, riga) => ({ fx: `IF(${totMese(3 + i)}>0,${cella(3 + i, riga('PRJ-COSTO'))}/${totMese(3 + i)},"")`, v: quota(v.importi[i], pr.mesi.periodi[i].importo) }),
        totale: (riga, cTot) => ({ fx: `IF(${totMese(lp.cTotMesi)}>0,${cella(cTot, riga('PRJ-COSTO'))}/${totMese(lp.cTotMesi)},"")`, v: quota(somma(v.importi), pr.mesi.totale.importo) }),
      },
    );
  }
  const intervallo = (i: number, riga: (k: string) => number, prefisso: string, quante: number) => `SUM(${cella(3 + i, riga(`${prefisso}0`))}:${cella(3 + i, riga(`${prefisso}${quante - 1}`))})`;
  progM.forEach((v, k) => defsC.push({ chiave: `P${k}`, codice: v.codice, voce: `${v.descrizione} (€)`, formato: NUM, stile: v.chiave === focus ? 'grassetto' : undefined, cella: (i) => ({ v: eu(v.importi[i]) }), totale: 'somma' }));
  defsC.push({ chiave: 'SUB', codice: 'SUBTOT', voce: 'Subtotale compensi su progetti (€)', formato: NUM, stile: 'totale', cella: (i, riga) => ({ fx: progM.length ? intervallo(i, riga, 'P', progM.length) : '0', v: eu(rm.periodi[i].importoProgetti) }), totale: 'somma' });
  assM.forEach((v, k) => defsC.push({ chiave: `A${k}`, codice: v.codice, voce: `${v.descrizione} (€)`, formato: NUM, cella: (i) => ({ v: eu(v.importi[i]) }), totale: 'somma' }));
  defsC.push(
    { chiave: 'TOT', codice: 'TOTALE', voce: 'Totale pagamento (€)', formato: NUM, stile: 'totale', cella: (i, riga) => ({ fx: `${cella(3 + i, riga('SUB'))}${assM.length ? `+${intervallo(i, riga, 'A', assM.length)}` : ''}`, v: eu(rm.periodi[i].importoTotale) }), totale: 'somma' },
    { chiave: 'PROG', codice: 'PROG.', voce: 'Progressivo cumulato (€)', formato: NUM, cella: (i, riga) => ({ fx: i === 0 ? cella(3, riga('TOT')) : `${cella(2 + i, riga('PROG'))}+${cella(3 + i, riga('TOT'))}`, v: eu(rm.periodi[i].progressivo) }), totale: 'nessuno' },
    { chiave: 'PRES', codice: 'PRES', voce: 'Ore da contratto (meno assenze)', formato: NUM, cella: (i) => ({ v: h(rm.periodi[i].presenze) }), totale: 'somma' },
    { chiave: 'ORE', codice: 'TOT-PRJ', voce: 'Ore su progetti', formato: NUM, cella: (i) => ({ v: h(rm.periodi[i].progetti) }), totale: 'somma' },
    { chiave: 'QUAD', codice: 'SUBTOT', voce: 'Quadratura (contratto − progetti)', formato: QUAD, cella: (i, riga) => ({ fx: `${cella(3 + i, riga('PRES'))}-${cella(3 + i, riga('ORE'))}`, v: h(rm.periodi[i].quadratura) }), totale: 'somma' },
    { chiave: 'ASSH', codice: 'ASS', voce: 'Ore di assenza', formato: NUM, cella: (i) => ({ v: h(rm.periodi[i].assenze) }), totale: 'somma' },
    {
      chiave: 'MEDIO',
      codice: '€/h',
      voce: 'Costo medio orario progetti (€/h)',
      formato: NUM,
      cella: (i, riga) => ({ fx: `IFERROR(${cella(3 + i, riga('SUB'))}/${cella(3 + i, riga('ORE'))},0)`, v: eu(rm.periodi[i].costoMedioOrarioCent ?? 0) }),
      totale: (riga, cTot) => ({ fx: `IFERROR(${cella(cTot, riga('SUB'))}/${cella(cTot, riga('ORE'))},0)`, v: eu(rm.totale.costoMedioOrarioCent ?? 0) }),
    },
  );
  const rC = rt + 3;
  const c = tabella(f, rC, `MESE PER MESE, ${dati.periodoMesi.toUpperCase()}`, rm.periodi.map((p) => dataExcel(`${p.periodo}-01`)), 'mmm yyyy', defsC);
  f.getRow(c.fine).addPageBreak();

  // ── 4. Presenze e assenze, anno per anno (ore su progetti dalla tabella 1) ──
  const assA = r.voci.filter((v) => v.voce !== 'PROGETTO');
  const defsD: DefRiga[] = [
    { chiave: 'PRES', codice: 'PRES', voce: 'Ore da contratto (meno assenze)', formato: NUM, cella: (i) => ({ v: h(r.periodi[i].presenze) }), totale: 'somma' },
    { chiave: 'ORE', codice: 'TOT-PRJ', voce: 'Ore su progetti', formato: NUM, cella: (i, riga) => ({ fx: cella(3 + i, riga('1:ORE')), v: h(r.periodi[i].progetti) }), totale: 'somma' },
    { chiave: 'QUAD', codice: 'SUBTOT', voce: 'Quadratura (contratto − progetti)', formato: QUAD, cella: (i, riga) => ({ fx: `${cella(3 + i, riga('PRES'))}-${cella(3 + i, riga('ORE'))}`, v: h(r.periodi[i].quadratura) }), totale: 'somma' },
    {
      chiave: 'COP',
      codice: '%',
      voce: 'Copertura del contratto (ore su progetti / ore da contratto)',
      formato: PCT,
      stile: 'totale',
      cella: (i, riga) => ({ fx: `IF(${cella(3 + i, riga('PRES'))}>0,${cella(3 + i, riga('ORE'))}/${cella(3 + i, riga('PRES'))},"")`, v: quota(r.periodi[i].progetti, r.periodi[i].presenze) }),
      totale: (riga, cTot) => ({ fx: `IF(${cella(cTot, riga('PRES'))}>0,${cella(cTot, riga('ORE'))}/${cella(cTot, riga('PRES'))},"")`, v: quota(r.totale.progetti, r.totale.presenze) }),
    },
    ...assA.map((v, k): DefRiga => ({ chiave: `A${k}`, codice: v.codice, voce: `${v.descrizione} (ore)`, formato: NUM, cella: (i) => ({ v: h(v.minuti[i]) }), totale: 'somma' })),
    { chiave: 'ASST', codice: 'ASS', voce: 'Totale ore di assenza', formato: NUM, stile: 'totale', cella: (i, riga) => ({ fx: assA.length ? intervallo(i, riga, 'A', assA.length) : '0', v: h(r.periodi[i].assenze) }), totale: 'somma' },
  ];
  tabella(f, c.fine + 3, `PRESENZE E ASSENZE, ANNO PER ANNO, DAL ${anni[0]} AL ${anni[n - 1]}`, anni, null, defsD, { '1:ORE': a.righe.get('ORE')! });
  return { nome, righeA: a.righe, cTotA: a.cTot };
}

// ── Foglio del progetto ─────────────────────────────────────────────────────────────────

/** Totale per anno del progetto: righe dei dipendenti con le formule verso i loro fogli, poi il mese per mese. */
function scriviFoglioProgetto(f: ExcelJS.Worksheet, dati: DatiMetriche, lp: LayoutProgetto, fogli: FoglioScritto[]) {
  const pr = dati.progetto!;
  const anni = pr.anni.periodi.map((p) => p.periodo);
  const n = anni.length;
  perStampa(f);
  f.getColumn(1).width = 12;
  f.getColumn(2).width = 36;
  for (let c = 3; c <= 3 + 14; c++) f.getColumn(c).width = 12;
  titolo(f, `${pr.p.codice} · ${pr.p.nome} – TOTALE PER ANNO`);
  nota(f, 'A2', `Costo e ore di ogni dipendente sul progetto, anni in fila dal ${anni[0]} (quelli senza ore segnano 0). Le celle dei dipendenti puntano ai loro fogli.`);

  const tabellaDipendenti = (r0: number, testo: string, chiave: 'PRJ-COSTO' | 'PRJ-ORE', rTot: number, valori: (k: number) => number[], totali: number[]) => {
    etichetta(f, `A${r0}`, testo);
    intestazione(f, r0 + 1, ['Matricola', 'Dipendente', ...anni, 'Totale']);
    dati.dipendenti.forEach((x, k) => {
      const rr = r0 + 2 + k;
      const fg = fogli[k];
      f.getCell(rr, 1).value = x.dip.matricola;
      f.getCell(rr, 2).value = nomeMetriche(x.dip);
      const rigaFoglio = fg.righeA.get(chiave)!;
      valori(k).forEach((v, i) => conFormula(f.getCell(rr, 3 + i), `${foglioFormula(fg.nome)}!${cella(3 + i, rigaFoglio)}`, v, NUM));
      conFormula(f.getCell(rr, 3 + n), `SUM(${cella(3, rr)}:${cella(2 + n, rr)})`, somma(valori(k)), NUM);
    });
    f.getCell(rTot, 1).value = 'TOTALE';
    f.getCell(rTot, 2).value = chiave === 'PRJ-COSTO' ? 'Costo del progetto (€)' : 'Ore sul progetto';
    for (let i = 0; i <= n; i++) conFormula(f.getCell(rTot, 3 + i), dati.dipendenti.length ? `SUM(${cella(3 + i, r0 + 2)}:${cella(3 + i, rTot - 1)})` : '0', i < n ? totali[i] : somma(totali), NUM);
    stileTotale(f, rTot, 3 + n);
  };
  const vp = dati.dipendenti.map((x) => {
    const v = x.anni.voci.find((y) => y.chiave === `P:${pr.p.id}`);
    return { costi: (v?.importi ?? Array<number>(n).fill(0)).map(eu), ore: (v?.minuti ?? Array<number>(n).fill(0)).map(h) };
  });
  tabellaDipendenti(lp.rCosti, 'COSTO PER DIPENDENTE, ANNO PER ANNO (€)', 'PRJ-COSTO', lp.rTotCosti, (k) => vp[k].costi, pr.anni.periodi.map((p) => eu(p.importo)));
  tabellaDipendenti(lp.rOre, 'ORE PER DIPENDENTE, ANNO PER ANNO (h)', 'PRJ-ORE', lp.rTotOre, (k) => vp[k].ore, pr.anni.periodi.map((p) => h(p.minuti)));
  f.getCell(lp.rMedio, 1).value = '€/h';
  f.getCell(lp.rMedio, 2).value = 'Costo medio orario (€/h)';
  for (let i = 0; i <= n; i++) {
    const cent = i < n ? pr.anni.periodi[i].costoMedioOrarioCent : pr.anni.totale.costoMedioOrarioCent;
    conFormula(f.getCell(lp.rMedio, 3 + i), `IFERROR(${cella(3 + i, lp.rTotCosti)}/${cella(3 + i, lp.rTotOre)},0)`, eu(cent ?? 0), NUM);
  }

  // Mese per mese del progetto (valori del timesheet del progetto): le quote mensili dei dipendenti puntano qui.
  const mesi = pr.mesi.periodi;
  etichetta(f, `A${lp.rMesi}`, `COSTO E ORE DEL PROGETTO, MESE PER MESE, ${dati.periodoMesi.toUpperCase()}`);
  const intest = intestazione(f, lp.rMesi + 1, ['Codice', 'Voce', ...mesi.map((p) => dataExcel(`${p.periodo}-01`)), 'Totale']);
  mesi.forEach((_, i) => (intest.getCell(3 + i).numFmt = 'mmm yyyy'));
  const rigaMesi = (rr: number, codice: string, voce: string, valori: number[]) => {
    f.getCell(rr, 1).value = codice;
    f.getCell(rr, 2).value = voce;
    valori.forEach((v, i) => metti(f.getCell(rr, 3 + i), { v }, NUM));
    conFormula(f.getCell(rr, lp.cTotMesi), `SUM(${cella(3, rr)}:${cella(lp.cTotMesi - 1, rr)})`, somma(valori), NUM);
  };
  rigaMesi(lp.rCostoMesi, 'TOTALE', 'Costo del progetto (€)', mesi.map((p) => eu(p.importo)));
  rigaMesi(lp.rOreMesi, 'ORE', 'Ore sul progetto', mesi.map((p) => h(p.minuti)));
  stileTotale(f, lp.rCostoMesi, lp.cTotMesi);
}

// ── Libro ───────────────────────────────────────────────────────────────────────────────

/** Il libro delle metriche: indice, foglio del progetto (se c'è), un foglio per dipendente. */
export function creaExcelMetriche(dati: DatiMetriche, stampatoDa: string, adesso = new Date()): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const pr = dati.progetto;
  const indice = libro.addWorksheet('Indice');
  indice.columns = [{ width: 14 }, { width: 58 }, { width: 26 }, { width: 18 }, { width: 20 }];
  titolo(indice, pr ? `METRICHE DEI DIPENDENTI – PROGETTO ${pr.p.codice}` : 'METRICHE DEI DIPENDENTI');
  const quando = `${adesso.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })} alle ${adesso.toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })}`;
  nota(indice, 'A2', `Totale per anno dal 2020 a oggi (anni senza dati a 0), mese per mese ${dati.periodoMesi}. Creato da Copilota il ${quando} per ${stampatoDa}. Ore e importi vengono con una formula dai fogli.`);

  // Il foglio del progetto si crea subito (resta secondo) e si scrive dopo i dipendenti, ai cui fogli punta.
  const fp = pr ? libro.addWorksheet(nomeFoglio(libro, 'Totale per anno'), { views: [{ state: 'frozen', xSplit: 2 }] }) : null;
  const lp = fp && pr ? layoutProgetto(fp.name, dati.dipendenti.length, pr.anni.periodi.length, pr.mesi.periodi.length) : null;
  const fogli = dati.dipendenti.map((x) => foglioDipendente(libro, x, dati, lp));
  if (fp && lp) scriviFoglioProgetto(fp, dati, lp, fogli);

  const collegamento = (c: ExcelJS.Cell, foglio: string) => {
    c.value = { text: foglio, hyperlink: `#${foglioFormula(foglio)}!A1` };
    c.font = { color: { argb: 'FF0C4577' }, underline: true };
  };
  let riga = 4;
  if (pr && lp) {
    intestazione(indice, riga++, ['Tipo', 'Progetto', 'Foglio', 'Ore sul progetto (h)', 'Costo del progetto (€)']);
    indice.getCell(riga, 1).value = 'Progetto';
    indice.getCell(riga, 2).value = `${pr.p.codice} · ${pr.p.nome}`;
    collegamento(indice.getCell(riga, 3), lp.nome);
    conFormula(indice.getCell(riga, 4), `${lp.ff}!${cella(lp.cTotAnni, lp.rTotOre)}`, h(pr.anni.totale.minuti), NUM);
    conFormula(indice.getCell(riga, 5), `${lp.ff}!${cella(lp.cTotAnni, lp.rTotCosti)}`, eu(pr.anni.totale.importo), FORMATO_EURO);
    riga += 2;
  }
  intestazione(indice, riga++, ['Tipo', `Dipendenti (${dati.dipendenti.length})`, 'Foglio', pr ? 'Ore sul progetto (h)' : 'Ore su progetti (h)', pr ? 'Costo sul progetto (€)' : 'Totale pagamento (€)']);
  const prima = riga;
  dati.dipendenti.forEach((x, k) => {
    const fg = fogli[k];
    const [chiaveOre, chiaveImporto] = pr ? ['PRJ-ORE', 'PRJ-COSTO'] : ['ORE', 'TOT'];
    const v = pr ? x.anni.voci.find((y) => y.chiave === `P:${pr.p.id}`) : null;
    indice.getCell(riga, 1).value = 'Dipendente';
    indice.getCell(riga, 2).value = `${nomeMetriche(x.dip)} (${x.dip.matricola})`;
    collegamento(indice.getCell(riga, 3), fg.nome);
    conFormula(indice.getCell(riga, 4), `${foglioFormula(fg.nome)}!${cella(fg.cTotA, fg.righeA.get(chiaveOre)!)}`, h(pr ? (v?.totaleMinuti ?? 0) : x.anni.totale.progetti), NUM);
    conFormula(indice.getCell(riga, 5), `${foglioFormula(fg.nome)}!${cella(fg.cTotA, fg.righeA.get(chiaveImporto)!)}`, eu(pr ? (v?.totaleImporto ?? 0) : x.anni.totale.importoTotale), FORMATO_EURO);
    riga++;
  });
  indice.getCell(riga, 2).value = 'Totale dipendenti';
  const tot = (c: number) => (dati.dipendenti.length ? `SUM(${cella(c, prima)}:${cella(c, riga - 1)})` : '0');
  const sommaD = (f: (x: MetricheDipendente) => number) => somma(dati.dipendenti.map(f));
  const oreTot = pr ? sommaD((x) => x.anni.voci.find((y) => y.chiave === `P:${pr.p.id}`)?.totaleMinuti ?? 0) : sommaD((x) => x.anni.totale.progetti);
  const impTot = pr ? sommaD((x) => x.anni.voci.find((y) => y.chiave === `P:${pr.p.id}`)?.totaleImporto ?? 0) : sommaD((x) => x.anni.totale.importoTotale);
  conFormula(indice.getCell(riga, 4), tot(4), h(oreTot), NUM);
  conFormula(indice.getCell(riga, 5), tot(5), eu(impTot), FORMATO_EURO);
  stileTotale(indice, riga, 5);
  nota(
    indice,
    `A${riga + 2}`,
    pr
      ? 'Ore e costo di ogni dipendente sul progetto, tutti gli anni. Ogni foglio del dipendente ha quattro tabelle, una per pagina in stampa: totale per anno, ore e costo per progetto, mese per mese, presenze e assenze.'
      : 'Ore su progetti e totale pagamento (assenze retribuite comprese) di tutti gli anni. Ogni foglio del dipendente ha quattro tabelle, una per pagina in stampa: totale per anno, ore e costo per progetto, mese per mese, presenze e assenze.',
  );
  return libro;
}
