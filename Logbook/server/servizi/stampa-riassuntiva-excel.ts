// "><(((º> sabusabu <º)))><"
/**
 * Excel della stampa riassuntiva di Esporta (12/12/2026 sera, risposta 4c: «prevedi anche excel con formule»). Stessi
 * contenuti del PDF (servizi/stampa-riassuntiva-pdf.ts), dati da servizi/stampa-riassuntiva.ts, con le formule vive
 * come gli altri Excel di Copilota (ogni formula porta anche il risultato già calcolato):
 *
 * - «Indice»: progetti e dipendenti con il collegamento al loro foglio, ore e importo del periodo presi con una formula
 *   dal riepilogo di ogni foglio, e i totali;
 * - un foglio per progetto: in alto il riepilogo del periodo (costo e ore per dipendente e mese, formule che puntano
 *   ai blocchi dei mesi), sotto un blocco per mese con il timesheet del progetto (servizi/timesheet-progetto-excel.ts
 *   #bloccoMeseProgetto: SUM, SUMPRODUCT per il costo del giorno, progressivo);
 * - un foglio per dipendente: in alto ore e costo per progetto del periodo (formule sui blocchi), sotto per ogni mese
 *   il timesheet e pagamenti (bloccoMeseDipendente: PRES = ore da contratto meno assenze, totali, quadratura,
 *   pagamento del giorno, progressivo) e l'estratto giorno per giorno con le fasce orarie.
 * Cambiando un'ora o una tariffa in un blocco si ricalcolano il mese, il riepilogo del foglio e l'indice.
 */
import type ExcelJS from 'exceljs';
import { formattaData } from '../../comune/date';
import { ETICHETTE_GIORNI } from '../../comune/estratto-mese';
import { formattaOre } from '../../comune/orari';
import { meseLeggibile } from '../../comune/paghe';
import { minutiDelGiorno, type RigaMese, type TimesheetMese } from '../../comune/timesheet';
import { FORMATO_EURO, FORMATO_EURO_SENZA_ZERO, conFormula, dataExcel, foglioFormula, nuovoLibro } from './excel-formule';
import type { DatiStampa, DipendenteStampa, ProgettoStampa } from './stampa-riassuntiva';
import { FORMATO_ORE_DEC, GIORNI_BREVI, SFONDO_FESTIVO, cella, etichetta, intestazione, nota, stileTotale, titolo } from './timesheet-excel';
import { bloccoMeseProgetto, nomeProgetto, type MappaBloccoProgetto } from './timesheet-progetto-excel';

const ore = (minuti: number) => minuti / 60;
const euro = (cent: number | null) => (cent == null ? null : cent / 100);
/** Importi nelle colonne strette: senza simbolo, zero nascosto. */
const FORMATO_IMPORTO = '#,##0.00;-#,##0.00;""';
/** Quadratura: lo zero si vede (giornata in ordine). */
const FORMATO_QUADRATURA = '#,##0.00;-#,##0.00;0.00';
const SFONDO_GRIGIO = 'FFF3F4F6';

/** Nome di foglio valido e unico (al massimo 31 caratteri, niente []:*?/\). Lo usa anche l'Excel delle metriche dei dipendenti. */
export function nomeFoglio(libro: ExcelJS.Workbook, desiderato: string): string {
  // Excel (e ExcelJS, che solleva un errore) non accetta un nome che comincia o finisce con l'apostrofo («Nicolo'»)
  // né due fogli uguali a parte le maiuscole: senza queste due regole un solo nome fermava l'export di tutti.
  const base = desiderato.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).replace(/^[\s']+|[\s']+$/g, '') || 'Foglio';
  const esiste = (n: string) => libro.worksheets.some((f) => f.name.toLowerCase() === n.toLowerCase());
  let nome = base;
  for (let i = 2; esiste(nome); i++) nome = `${base.slice(0, 27).replace(/[\s']+$/, '')} (${i})`;
  return nome;
}

/** Riferimento a una cella dello stesso foglio. */
const qui = (col: number, riga: number) => cella(col, riga);

/** Larghezze: A codice, B voce, C tariffa, dalla D giorni o mesi (con gli importi), poi totali. */
function colonne(f: ExcelJS.Worksheet, b = 36) {
  f.getColumn(1).width = 13;
  f.getColumn(2).width = b;
  f.getColumn(3).width = 11;
  for (let c = 4; c <= 4 + 33; c++) f.getColumn(c).width = 10;
}

/** Titolo di un blocco (mese o sezione) in blu, in grassetto. */
function titoloBlocco(f: ExcelJS.Worksheet, riga: number, testo: string) {
  const c = f.getCell(riga, 1);
  c.value = testo;
  c.font = { bold: true, size: 12, color: { argb: 'FF0C4577' } };
}

// ── Blocco del mese del dipendente ──────────────────────────────────────────────────────

type MappaBloccoDipendente = { c0: number; cTot: number; cImp: number; rPres: number; rTotPrj: number; rQuad: number; rTot: number; righe: Map<string, number>; fine: number };

/**
 * Timesheet e pagamenti del dipendente in un blocco a partire dalla riga `r0` (come il foglio «Timesheet Mensile»
 * dell'Excel del dipendente, ma spostabile): PRES con le ore da contratto in colonna C e i giorni lavorativi come
 * formula (C − assenze del giorno), righe dei progetti e delle assenze con SUM e ore × tariffa, totale progetti,
 * quadratura, totale della giornata, pagamento del giorno (SUMPRODUCT ore × tariffe) e progressivo.
 */
function bloccoMeseDipendente(f: ExcelJS.Worksheet, r0: number, m: TimesheetMese): MappaBloccoDipendente {
  const c0 = 4;
  const cTot = c0 + m.giorni.length;
  const cImp = cTot + 1;
  intestazione(f, r0, ['Codice', 'Progetto / voce', 'Tariffa (€/h)', ...m.giorni.map((g) => dataExcel(g.data)), 'Totale ore (h)', 'Importo (€)']);
  m.giorni.forEach((_, i) => (f.getCell(r0, c0 + i).numFmt = 'dd'));
  m.giorni.forEach((g, i) => {
    const c = f.getCell(r0 + 1, c0 + i);
    c.value = g.festivita ? 'Fest.' : GIORNI_BREVI[g.giornoSettimana];
    c.alignment = { horizontal: 'center' };
    c.font = { italic: true, size: 9 };
    if (g.festivita) {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SFONDO_FESTIVO } };
      c.note = g.festivita;
    }
  });
  const rPres = r0 + 2;
  const mappa: MappaBloccoDipendente = { c0, cTot, cImp, rPres, rTotPrj: 0, rQuad: 0, rTot: 0, righe: new Map(), fine: 0 };

  const rigaOre = (riga: number, r: RigaMese) => {
    f.getCell(riga, 1).value = r.codice;
    f.getCell(riga, 2).value = r.descrizione;
    f.getCell(riga, 3).value = euro(r.tariffaCent);
    f.getCell(riga, 3).numFmt = FORMATO_EURO;
    m.giorni.forEach((g, i) => {
      const c = f.getCell(riga, c0 + i);
      c.value = r.minuti[g.data] ? ore(r.minuti[g.data]) : null;
      c.numFmt = FORMATO_ORE_DEC;
      if (!g.lavorativo) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SFONDO_GRIGIO } };
    });
    conFormula(f.getCell(riga, cTot), `SUM(${qui(c0, riga)}:${qui(cTot - 1, riga)})`, ore(r.totaleMinuti), FORMATO_ORE_DEC);
    conFormula(f.getCell(riga, cImp), `${qui(cTot, riga)}*C${riga}`, euro(r.importoCent ?? 0), FORMATO_EURO);
    mappa.righe.set(r.chiave, riga);
  };

  f.getCell(rPres, 1).value = 'PRES';
  f.getCell(rPres, 2).value = 'Ore giornaliere da contratto (meno assenze)';
  // Ore da contratto (14/12/2026, ripartizione lunedì → venerdì): tutti i giorni uguali → il numero in colonna C, a cui
  // puntano le formule di PRES; giorni diversi (30 = 5+5+6+7+7) → in C la ripartizione a parole e in ogni formula di
  // PRES il numero di quel giorno (i blocchi dei dipendenti sono uno sotto l'altro: niente riga in più).
  const uniforme = m.orario == null || m.orario.every((x) => x === m.orario![0]);
  if (m.orario != null && uniforme) {
    f.getCell(rPres, 3).value = ore(m.orario[0]);
    f.getCell(rPres, 3).numFmt = FORMATO_ORE_DEC;
    f.getCell(rPres, 3).note = 'Ore giornaliere da contratto (le stesse da lunedì a venerdì).';
  } else if (m.orario != null) {
    f.getCell(rPres, 3).value = m.orario.map((x) => formattaOre(x).replace(/:00$/, '')).join('+');
    f.getCell(rPres, 3).alignment = { horizontal: 'right' };
    f.getCell(rPres, 3).note = 'Ore da contratto da lunedì a venerdì (ripartizione della scheda del dipendente).';
  }
  /** Ore da contratto di un giorno nelle formule di PRES: la cella in colonna C, o il numero del giorno. */
  const contratto = (data: string) => (uniforme ? `$C$${rPres}` : String(ore(minutiDelGiorno(m, data) ?? 0)));
  let riga = rPres + 1;
  const primaPrj = riga;
  for (const r of m.progetti) rigaOre(riga++, r);
  const ultimaPrj = riga - 1;
  const sommaPrj = (col: number) => (ultimaPrj >= primaPrj ? `SUM(${qui(col, primaPrj)}:${qui(col, ultimaPrj)})` : '0');

  mappa.rTotPrj = riga;
  f.getCell(riga, 1).value = 'TOT-PRJ';
  f.getCell(riga, 2).value = 'Totale ore su progetti';
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), sommaPrj(c0 + i), ore(m.perGiorno[g.data].progetti), FORMATO_ORE_DEC));
  conFormula(f.getCell(riga, cTot), `SUM(${qui(c0, riga)}:${qui(cTot - 1, riga)})`, ore(m.totali.progetti), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, cImp), sommaPrj(cImp), euro(m.totali.importoProgetti), FORMATO_EURO);
  stileTotale(f, riga, cImp);
  riga++;

  mappa.rQuad = riga;
  f.getCell(riga, 1).value = 'SUBTOT';
  f.getCell(riga, 2).value = 'Quadratura (PRES − ore progetti)';
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), `${qui(c0 + i, rPres)}-${qui(c0 + i, mappa.rTotPrj)}`, ore(m.perGiorno[g.data].quadratura), FORMATO_QUADRATURA));
  conFormula(f.getCell(riga, cTot), `${qui(cTot, rPres)}-${qui(cTot, mappa.rTotPrj)}`, ore(m.totali.quadratura), FORMATO_QUADRATURA);
  stileTotale(f, riga, cImp);
  riga++;

  const primaAss = riga;
  for (const r of m.assenze) rigaOre(riga++, r);
  const ultimaAss = riga - 1;
  const sommaAss = (col: number) => `SUM(${qui(col, primaAss)}:${qui(col, ultimaAss)})`;

  // PRES dei giorni lavorativi: ore da contratto meno le assenze del giorno (formula sulle righe appena scritte).
  m.giorni.forEach((g, i) => {
    const c = f.getCell(rPres, c0 + i);
    if (g.lavorativo && m.orario != null) conFormula(c, `MAX(0,${contratto(g.data)}-${sommaAss(c0 + i)})`, ore(m.presenze[g.data] ?? 0), FORMATO_ORE_DEC);
    else {
      c.value = m.presenze[g.data] ? ore(m.presenze[g.data]) : null;
      c.numFmt = FORMATO_ORE_DEC;
      if (!g.lavorativo) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SFONDO_GRIGIO } };
    }
  });
  conFormula(f.getCell(rPres, cTot), `SUM(${qui(c0, rPres)}:${qui(cTot - 1, rPres)})`, ore(m.totali.presenze), FORMATO_ORE_DEC);

  mappa.rTot = riga;
  f.getCell(riga, 1).value = 'TOTALE';
  f.getCell(riga, 2).value = 'Totale giornata (progetti + assenze)';
  const totale = (col: number) => `${qui(col, mappa.rTotPrj)}+${sommaAss(col)}`;
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), totale(c0 + i), ore(m.perGiorno[g.data].generale), FORMATO_ORE_DEC));
  conFormula(f.getCell(riga, cTot), totale(cTot), ore(m.totali.generale), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, cImp), totale(cImp), euro(m.totali.importoTotale), FORMATO_EURO);
  stileTotale(f, riga, cImp);
  riga++;

  // Pagamento del giorno: ore × tariffa di ogni riga (progetti e assenze), con SUMPRODUCT sulla colonna del giorno.
  const rPag = riga;
  f.getCell(riga, 1).value = '€';
  f.getCell(riga, 2).value = 'Pagamento del giorno (€)';
  // Con una riga sola SUMPRODUCT su due celle singole, una vuota, in Excel dà #VALORE! (15/12/2026): prodotto semplice.
  const prodotto = (col: number, da: number, a: number) => (a > da ? `SUMPRODUCT(${qui(col, da)}:${qui(col, a)},$C$${da}:$C$${a})` : a === da ? `N(${qui(col, da)})*N($C$${da})` : '0');
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), `${prodotto(c0 + i, primaPrj, ultimaPrj)}+${prodotto(c0 + i, primaAss, ultimaAss)}`, m.perGiorno[g.data].importo / 100, FORMATO_IMPORTO));
  conFormula(f.getCell(riga, cImp), `SUM(${qui(c0, riga)}:${qui(cTot - 1, riga)})`, euro(m.totali.importoTotale), FORMATO_EURO);
  riga++;
  f.getCell(riga, 1).value = 'PROG.';
  f.getCell(riga, 2).value = 'Progressivo cumulato (€)';
  m.giorni.forEach((g, i) => conFormula(f.getCell(riga, c0 + i), i === 0 ? qui(c0, rPag) : `${qui(c0 + i - 1, riga)}+${qui(c0 + i, rPag)}`, m.perGiorno[g.data].progressivo / 100, FORMATO_IMPORTO));
  stileTotale(f, riga, cImp);
  mappa.fine = riga;
  return mappa;
}

/** Estratto giorno per giorno sotto il timesheet del mese: fasce, ore, assenze; totali con SUM. Ritorna l'ultima riga. */
function bloccoEstratto(f: ExcelJS.Worksheet, r0: number, x: DipendenteStampa, mese: string): number {
  const e = x.estratti.find((s) => s.mese === mese);
  if (!e) return r0 - 1;
  etichetta(f, `A${r0}`, `Estratto giorno per giorno – ${meseLeggibile(mese)}`);
  intestazione(f, r0 + 1, ['Data', 'Fasce orarie', 'Ore lavorate (h)', 'Ore retribuite (h)', 'Costo lordo (€)', 'Assenze e festività', 'Ore per progetto']);
  const nomeAssenza = { FERIE: 'Ferie', PERMESSO: 'Permesso', MALATTIA: 'Malattia', INFORTUNIO: 'Infortunio' } as const;
  let riga = r0 + 2;
  const prima = riga;
  for (const g of e.giorni) {
    const r = f.getRow(riga);
    r.getCell(1).value = `${ETICHETTE_GIORNI[g.giornoSettimana].slice(0, 3)} ${formattaData(g.data)}`;
    r.getCell(2).value = g.fasce.map((x2) => `${x2.oraInizio}-${x2.oraFine} ${x2.codice}`).join(' · ') || null;
    r.getCell(3).value = g.minutiLavorati ? ore(g.minutiLavorati) : null;
    r.getCell(3).numFmt = FORMATO_ORE_DEC;
    r.getCell(4).value = g.minutiRetribuiti ? ore(g.minutiRetribuiti) : null;
    r.getCell(4).numFmt = FORMATO_ORE_DEC;
    r.getCell(5).value = g.costoLordoCent ? g.costoLordoCent / 100 : null;
    r.getCell(5).numFmt = FORMATO_EURO_SENZA_ZERO;
    r.getCell(6).value = [...(g.festivita ? [g.festivita] : []), ...g.assenze.map((a) => `${nomeAssenza[a.tipo]} ${formattaOre(a.minuti)}`), ...(g.fuoriRapporto ? ['fuori rapporto'] : [])].join(' · ') || null;
    r.getCell(7).value = g.progetti.map((p) => `${p.codice} ${formattaOre(p.minuti)}`).join(' · ') || null;
    if (!g.lavorativo) for (let c = 1; c <= 7; c++) r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: g.festivita ? SFONDO_FESTIVO : SFONDO_GRIGIO } };
    riga++;
  }
  const ultima = riga - 1;
  f.getCell(riga, 1).value = 'TOTALE';
  const s = (col: number) => (ultima >= prima ? `SUM(${qui(col, prima)}:${qui(col, ultima)})` : '0');
  conFormula(f.getCell(riga, 3), s(3), ore(e.totali.minutiLavorati), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, 4), s(4), ore(e.totali.minutiRetribuiti), FORMATO_ORE_DEC);
  conFormula(f.getCell(riga, 5), s(5), euro(e.totali.costoLordoCent), FORMATO_EURO);
  stileTotale(f, riga, 7);
  return riga;
}

// ── Riepilogo del periodo in testa a un foglio ──────────────────────────────────────────

type VoceRiepilogo = { codice: string; descrizione: string; tariffaCent?: number | null; valori: number[]; formule: (string | null)[]; formato: string; stile?: 'totale' };

/**
 * Tabella del riepilogo: una riga per voce, una colonna per mese (dalla D), totale con SUM. Le celle con una formula
 * (che punta al blocco del mese) la usano, le altre hanno il valore. Ritorna la riga del totale scelto (`totale`).
 */
function tabellaRiepilogo(f: ExcelJS.Worksheet, r0: number, mesi: string[], testo: string, voci: VoceRiepilogo[], formatoTotale: string): { fine: number; righe: number[] } {
  etichetta(f, `A${r0}`, testo);
  const r = intestazione(f, r0 + 1, ['Codice', 'Voce', 'Tariffa oggi (€/h)', ...mesi.map((m) => dataExcel(`${m}-01`)), 'Totale']);
  mesi.forEach((_, i) => (r.getCell(4 + i).numFmt = 'mmm yyyy'));
  const cTot = 4 + mesi.length;
  const righe: number[] = [];
  voci.forEach((v, k) => {
    const riga = r0 + 2 + k;
    righe.push(riga);
    f.getCell(riga, 1).value = v.codice;
    f.getCell(riga, 2).value = v.descrizione;
    if (v.tariffaCent !== undefined) {
      f.getCell(riga, 3).value = euro(v.tariffaCent);
      f.getCell(riga, 3).numFmt = FORMATO_EURO;
    }
    v.valori.forEach((valore, i) => {
      const c = f.getCell(riga, 4 + i);
      if (v.formule[i]) conFormula(c, v.formule[i]!, valore, v.formato);
      else {
        c.value = valore || null;
        c.numFmt = v.formato;
      }
    });
    conFormula(f.getCell(riga, cTot), `SUM(${qui(4, riga)}:${qui(cTot - 1, riga)})`, v.valori.reduce((s, x) => s + x, 0), formatoTotale);
    if (v.stile === 'totale') stileTotale(f, riga, cTot);
  });
  return { fine: r0 + 1 + voci.length, righe };
}

// ── Fogli dei progetti ──────────────────────────────────────────────────────────────────

/** Foglio di un progetto; ritorna il nome e le celle del costo e delle ore del periodo (per l'indice). */
function foglioProgetto(libro: ExcelJS.Workbook, p: ProgettoStampa, dati: DatiStampa) {
  const pr = p.d.progetto;
  const nome = nomeFoglio(libro, pr.codice);
  const f = libro.addWorksheet(nome, { views: [{ state: 'frozen', xSplit: 3 }] });
  colonne(f, 34);
  titolo(f, `${nomeProgetto(pr)}`);
  nota(f, 'A2', `Stampa riassuntiva ${dati.periodo}: riepilogo del periodo in alto, timesheet del progetto di ogni mese sotto (le formule del riepilogo puntano ai mesi).`);

  // Il riepilogo sta in alto e punta ai blocchi dei mesi: prima si calcola dove finisce, poi si scrivono i blocchi.
  const r = p.periodo;
  const nVoci = r.voci.length;
  const rCosti = 4;
  const rOre = rCosti + 2 + nVoci + 2 + 2;
  let riga = rOre + 2 + nVoci + 2 + 3;
  const blocchi: (MappaBloccoProgetto | null)[] = [];
  for (const m of p.mesi) {
    if (!m.righe.length) {
      blocchi.push(null);
      continue;
    }
    titoloBlocco(f, riga, `Timesheet del progetto – ${meseLeggibile(m.mese)}`);
    const b = bloccoMeseProgetto(f, riga + 1, m);
    blocchi.push(b);
    riga = b.fine + 3;
  }
  const formula = (dipendenteId: number, i: number, col: 'cImp' | 'cTot') => {
    const b = blocchi[i];
    const rb = b?.righe.get(dipendenteId);
    return b && rb != null ? qui(b[col], rb) : null;
  };
  const costi = tabellaRiepilogo(
    f,
    rCosti,
    dati.mesi,
    'COSTO PER DIPENDENTE, MESE PER MESE (€)',
    r.voci.map((v) => ({ codice: v.codice, descrizione: v.descrizione, tariffaCent: v.tariffaAttualeCent, valori: v.importi.map((x) => x / 100), formule: dati.mesi.map((_, i) => formula(v.dipendenteId, i, 'cImp')), formato: FORMATO_IMPORTO })),
    FORMATO_EURO,
  );
  // Totale costi: SUM delle righe dei dipendenti.
  const rTotCosti = costi.fine + 1;
  const cTot = 4 + dati.mesi.length;
  f.getCell(rTotCosti, 1).value = 'TOTALE';
  f.getCell(rTotCosti, 2).value = 'Costo del progetto (€)';
  const somma = (col: number, prima: number, ultima: number) => (ultima >= prima ? `SUM(${qui(col, prima)}:${qui(col, ultima)})` : '0');
  for (let i = 0; i <= dati.mesi.length; i++) {
    conFormula(f.getCell(rTotCosti, 4 + i), somma(4 + i, rCosti + 2, costi.fine), i < dati.mesi.length ? r.periodi[i].importo / 100 : r.totale.importo / 100, i < dati.mesi.length ? FORMATO_IMPORTO : FORMATO_EURO);
  }
  stileTotale(f, rTotCosti, cTot);
  const rProg = rTotCosti + 1;
  f.getCell(rProg, 1).value = 'PROG.';
  f.getCell(rProg, 2).value = 'Progressivo (€)';
  dati.mesi.forEach((_, i) => conFormula(f.getCell(rProg, 4 + i), i === 0 ? qui(4, rTotCosti) : `${qui(3 + i, rProg)}+${qui(4 + i, rTotCosti)}`, r.periodi[i].progressivo / 100, FORMATO_IMPORTO));

  const oreT = tabellaRiepilogo(
    f,
    rOre,
    dati.mesi,
    'ORE PER DIPENDENTE, MESE PER MESE (h)',
    r.voci.map((v) => ({ codice: v.codice, descrizione: v.descrizione, valori: v.minuti.map(ore), formule: dati.mesi.map((_, i) => formula(v.dipendenteId, i, 'cTot')), formato: FORMATO_ORE_DEC })),
    FORMATO_ORE_DEC,
  );
  const rTotOre = oreT.fine + 1;
  f.getCell(rTotOre, 1).value = 'TOTALE';
  f.getCell(rTotOre, 2).value = 'Ore sul progetto';
  for (let i = 0; i <= dati.mesi.length; i++) conFormula(f.getCell(rTotOre, 4 + i), somma(4 + i, rOre + 2, oreT.fine), ore(i < dati.mesi.length ? r.periodi[i].minuti : r.totale.minuti), FORMATO_ORE_DEC);
  stileTotale(f, rTotOre, cTot);
  const rMedio = rTotOre + 1;
  f.getCell(rMedio, 1).value = '€/h';
  f.getCell(rMedio, 2).value = 'Costo medio orario (€/h)';
  for (let i = 0; i <= dati.mesi.length; i++) {
    const cent = i < dati.mesi.length ? r.periodi[i].costoMedioOrarioCent : r.totale.costoMedioOrarioCent;
    conFormula(f.getCell(rMedio, 4 + i), `IFERROR(${qui(4 + i, rTotCosti)}/${qui(4 + i, rTotOre)},0)`, euro(cent) ?? 0, FORMATO_IMPORTO);
  }
  if (pr.preventivoManodoperaCent) nota(f, `A${rMedio + 1}`, `Preventivo della manodopera nella scheda del progetto: ${(pr.preventivoManodoperaCent / 100).toLocaleString('it-IT', { minimumFractionDigits: 2 })} €.`);
  return { nome, costo: rif(nome, cTot, rTotCosti), ore: rif(nome, cTot, rTotOre) };
}

const rif = (foglio: string, col: number, riga: number) => `${foglioFormula(foglio)}!${cella(col, riga)}`;

// ── Fogli dei dipendenti ────────────────────────────────────────────────────────────────

/** Foglio di un dipendente; ritorna il nome e le celle del pagamento e delle ore su progetti del periodo. */
function foglioDipendente(libro: ExcelJS.Workbook, x: DipendenteStampa, dati: DatiStampa) {
  const nome = nomeFoglio(libro, `${x.dip.cognome} ${x.dip.nome}`);
  const f = libro.addWorksheet(nome, { views: [{ state: 'frozen', xSplit: 3 }] });
  colonne(f, 44);
  titolo(f, `${x.dip.cognome} ${x.dip.nome} (${x.dip.matricola})`);
  nota(f, 'A2', `Stampa riassuntiva ${dati.periodo}: ore e costo per progetto in alto, per ogni mese timesheet e pagamenti ed estratto giorno per giorno sotto (le formule del riepilogo puntano ai mesi).`);

  const r = x.periodo;
  const progetti = r.voci.filter((v) => v.voce === 'PROGETTO');
  const assenze = r.voci.filter((v) => v.voce !== 'PROGETTO');
  const nCosti = progetti.length + 1 + assenze.length + 2; // + subtotale, totale, progressivo
  const nOre = 1 + progetti.length + 2 + assenze.length; // PRES, progetti, ore su progetti, quadratura, assenze
  const rCosti = 4;
  const rOre = rCosti + 2 + nCosti + 2;
  let riga = rOre + 2 + nOre + 3;

  const blocchi: (MappaBloccoDipendente | null)[] = [];
  x.mesi.forEach((m, i) => {
    const conDati = m.totali.generale > 0 || m.giorni.some((g) => !g.fuoriRapporto);
    if (!conDati) {
      blocchi.push(null);
      return;
    }
    titoloBlocco(f, riga, `Timesheet e pagamenti – ${meseLeggibile(m.mese)}${m.origine === 'storico' ? ' (mese inserito a mano)' : ''}`);
    const b = bloccoMeseDipendente(f, riga + 1, m);
    blocchi.push(b);
    const fine = bloccoEstratto(f, b.fine + 2, x, dati.mesi[i]);
    riga = Math.max(fine, b.fine) + 3;
  });
  // Come comune/timesheet.ts#riepiloga: nel riepilogo le ore da contratto (e quindi la quadratura) contano solo nei
  // mesi con dati; un mese vuoto ha PRES nel suo blocco ma 0 nel riepilogo, quindi lì niente formula, solo il valore.
  const conDati = x.mesi.map((m) => m.origine === 'storico' || m.totali.generale > 0);
  const formula = (i: number, chiave: string | null, col: 'cImp' | 'cTot', rigaFissa?: 'rPres' | 'rTotPrj' | 'rQuad' | 'rTot') => {
    const b = blocchi[i];
    if (!b) return null;
    if ((rigaFissa === 'rPres' || rigaFissa === 'rQuad') && !conDati[i]) return null;
    const rb = rigaFissa ? b[rigaFissa] : chiave ? b.righe.get(chiave) : undefined;
    return rb != null ? qui(b[col], rb) : null;
  };
  const mesi = dati.mesi;
  const cTot = 4 + mesi.length;

  // Costi: progetti, subtotale (SUM), assenze, totale (subtotale + assenze), progressivo.
  const vociCosti: VoceRiepilogo[] = progetti.map((v) => ({ codice: v.codice, descrizione: v.descrizione, tariffaCent: v.tariffaAttualeCent, valori: v.importi.map((y) => y / 100), formule: mesi.map((_, i) => formula(i, v.chiave, 'cImp')), formato: FORMATO_IMPORTO }));
  const costi = tabellaRiepilogo(f, rCosti, mesi, 'COSTO PER PROGETTO, MESE PER MESE (€)', vociCosti, FORMATO_EURO);
  const rSub = costi.fine + 1;
  f.getCell(rSub, 1).value = 'SUBTOT';
  f.getCell(rSub, 2).value = 'Subtotale compensi su progetti (€)';
  const somma = (col: number, prima: number, ultima: number) => (ultima >= prima ? `SUM(${qui(col, prima)}:${qui(col, ultima)})` : '0');
  for (let i = 0; i <= mesi.length; i++) conFormula(f.getCell(rSub, 4 + i), somma(4 + i, rCosti + 2, costi.fine), i < mesi.length ? r.periodi[i].importoProgetti / 100 : r.totale.importoProgetti / 100, i < mesi.length ? FORMATO_IMPORTO : FORMATO_EURO);
  stileTotale(f, rSub, cTot);
  let rr = rSub + 1;
  const primaAss = rr;
  for (const v of assenze) {
    f.getCell(rr, 1).value = v.codice;
    f.getCell(rr, 2).value = v.descrizione;
    f.getCell(rr, 3).value = euro(v.tariffaAttualeCent);
    f.getCell(rr, 3).numFmt = FORMATO_EURO;
    v.importi.forEach((y, i) => {
      const fx = formula(i, v.chiave, 'cImp');
      if (fx) conFormula(f.getCell(rr, 4 + i), fx, y / 100, FORMATO_IMPORTO);
      else {
        f.getCell(rr, 4 + i).value = y ? y / 100 : null;
        f.getCell(rr, 4 + i).numFmt = FORMATO_IMPORTO;
      }
    });
    conFormula(f.getCell(rr, cTot), `SUM(${qui(4, rr)}:${qui(cTot - 1, rr)})`, v.totaleImporto / 100, FORMATO_EURO);
    rr++;
  }
  const rTotale = rr;
  f.getCell(rTotale, 1).value = 'TOTALE';
  f.getCell(rTotale, 2).value = 'Totale pagamento maturato (€)';
  for (let i = 0; i <= mesi.length; i++) {
    conFormula(f.getCell(rTotale, 4 + i), `${qui(4 + i, rSub)}+${somma(4 + i, primaAss, rTotale - 1)}`, i < mesi.length ? r.periodi[i].importoTotale / 100 : r.totale.importoTotale / 100, i < mesi.length ? FORMATO_IMPORTO : FORMATO_EURO);
  }
  stileTotale(f, rTotale, cTot);
  const rProg = rTotale + 1;
  f.getCell(rProg, 1).value = 'PROG.';
  f.getCell(rProg, 2).value = 'Progressivo cumulato (€)';
  mesi.forEach((_, i) => conFormula(f.getCell(rProg, 4 + i), i === 0 ? qui(4, rTotale) : `${qui(3 + i, rProg)}+${qui(4 + i, rTotale)}`, r.periodi[i].progressivo / 100, FORMATO_IMPORTO));

  // Ore: PRES, progetti, ore su progetti, quadratura, assenze.
  const vociOre: VoceRiepilogo[] = [
    { codice: 'PRES', descrizione: 'Ore da contratto (meno assenze)', valori: r.periodi.map((p) => ore(p.presenze)), formule: mesi.map((_, i) => formula(i, null, 'cTot', 'rPres')), formato: FORMATO_ORE_DEC },
    ...progetti.map((v) => ({ codice: v.codice, descrizione: v.descrizione, valori: v.minuti.map(ore), formule: mesi.map((_, i) => formula(i, v.chiave, 'cTot')), formato: FORMATO_ORE_DEC })),
    { codice: 'TOT-PRJ', descrizione: 'Ore su progetti', valori: r.periodi.map((p) => ore(p.progetti)), formule: mesi.map((_, i) => formula(i, null, 'cTot', 'rTotPrj')), formato: FORMATO_ORE_DEC, stile: 'totale' },
    { codice: 'SUBTOT', descrizione: 'Quadratura (PRES − progetti)', valori: r.periodi.map((p) => ore(p.quadratura)), formule: mesi.map((_, i) => formula(i, null, 'cTot', 'rQuad')), formato: FORMATO_QUADRATURA },
    ...assenze.map((v) => ({ codice: v.codice, descrizione: v.descrizione, valori: v.minuti.map(ore), formule: mesi.map((_, i) => formula(i, v.chiave, 'cTot')), formato: FORMATO_ORE_DEC })),
  ];
  const oreT = tabellaRiepilogo(f, rOre, mesi, 'ORE PER PROGETTO, MESE PER MESE (h)', vociOre, FORMATO_ORE_DEC);
  const rTotPrj = oreT.righe[1 + progetti.length];
  return { nome, pagamento: rif(nome, cTot, rTotale), ore: rif(nome, cTot, rTotPrj) };
}

// ── Indice e libro ──────────────────────────────────────────────────────────────────────

/** Il libro della stampa riassuntiva: indice, un foglio per progetto, uno per dipendente. */
export function creaExcelStampaRiassuntiva(dati: DatiStampa, stampatoDa: string, adesso = new Date()): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const indice = libro.addWorksheet('Indice');
  indice.columns = [{ width: 14 }, { width: 58 }, { width: 26 }, { width: 16 }, { width: 18 }];
  titolo(indice, 'STAMPA RIASSUNTIVA – PROGETTI E DIPENDENTI');
  const quando = `${adesso.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })} alle ${adesso.toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })}`;
  nota(indice, 'A2', `Periodo: ${dati.periodo} (mesi interi). Creata da Copilota il ${quando} per ${stampatoDa}. Ore e importi vengono con una formula dal riepilogo di ogni foglio.`);

  const fogliP = dati.progetti.map((p) => ({ p, ...foglioProgetto(libro, p, dati) }));
  const fogliD = dati.dipendenti.map((x) => ({ x, ...foglioDipendente(libro, x, dati) }));

  let riga = 4;
  const collegamento = (c: ExcelJS.Cell, foglio: string) => {
    c.value = { text: foglio, hyperlink: `#${foglioFormula(foglio)}!A1` };
    c.font = { color: { argb: 'FF0C4577' }, underline: true };
  };
  const sezione = (testo: string, colonne3: [string, string]) => {
    intestazione(indice, riga, ['Tipo', testo, 'Foglio', colonne3[0], colonne3[1]]);
    riga++;
  };
  sezione(`Progetti (${fogliP.length})`, ['Ore del periodo (h)', 'Costo del periodo (€)']);
  const primaP = riga;
  for (const { p, nome, costo, ore: oreCella } of fogliP) {
    indice.getCell(riga, 1).value = 'Progetto';
    indice.getCell(riga, 2).value = nomeProgetto(p.d.progetto);
    collegamento(indice.getCell(riga, 3), nome);
    conFormula(indice.getCell(riga, 4), oreCella, ore(p.periodo.totale.minuti), FORMATO_ORE_DEC);
    conFormula(indice.getCell(riga, 5), costo, p.periodo.totale.importo / 100, FORMATO_EURO);
    riga++;
  }
  indice.getCell(riga, 2).value = 'Totale progetti';
  conFormula(indice.getCell(riga, 4), fogliP.length ? `SUM(D${primaP}:D${riga - 1})` : '0', ore(dati.progetti.reduce((s, p) => s + p.periodo.totale.minuti, 0)), FORMATO_ORE_DEC);
  conFormula(indice.getCell(riga, 5), fogliP.length ? `SUM(E${primaP}:E${riga - 1})` : '0', dati.progetti.reduce((s, p) => s + p.periodo.totale.importo, 0) / 100, FORMATO_EURO);
  stileTotale(indice, riga, 5);
  riga += 2;

  sezione(`Dipendenti (${fogliD.length})`, ['Ore su progetti (h)', 'Totale pagamento (€)']);
  const primaD = riga;
  for (const { x, nome, pagamento, ore: oreCella } of fogliD) {
    indice.getCell(riga, 1).value = 'Dipendente';
    indice.getCell(riga, 2).value = `${x.dip.cognome} ${x.dip.nome} (${x.dip.matricola})`;
    collegamento(indice.getCell(riga, 3), nome);
    conFormula(indice.getCell(riga, 4), oreCella, ore(x.periodo.totale.progetti), FORMATO_ORE_DEC);
    conFormula(indice.getCell(riga, 5), pagamento, x.periodo.totale.importoTotale / 100, FORMATO_EURO);
    riga++;
  }
  indice.getCell(riga, 2).value = 'Totale dipendenti';
  conFormula(indice.getCell(riga, 4), fogliD.length ? `SUM(D${primaD}:D${riga - 1})` : '0', ore(dati.dipendenti.reduce((s, x) => s + x.periodo.totale.progetti, 0)), FORMATO_ORE_DEC);
  conFormula(indice.getCell(riga, 5), fogliD.length ? `SUM(E${primaD}:E${riga - 1})` : '0', dati.dipendenti.reduce((s, x) => s + x.periodo.totale.importoTotale, 0) / 100, FORMATO_EURO);
  stileTotale(indice, riga, 5);
  nota(indice, `A${riga + 2}`, 'Il costo di un progetto e il pagamento di un dipendente vengono dagli stessi timesheet: un dipendente su più progetti compare in ognuno. Il totale pagamento comprende le assenze retribuite.');
  return libro;
}
