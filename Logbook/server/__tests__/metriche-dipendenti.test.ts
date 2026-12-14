// "><(((º> sabusabu <º)))><"
/**
 * Totale per anno del progetto e metriche dei dipendenti (14/12/2026, risposte 1a 2b 3a 4c): rotte
 * GET /api/timesheet-progetti/:id/anni, GET /api/timesheet-progetti/:id/metriche/pdf|excel?anno=,
 * POST /api/esporta/metriche/pdf|excel (servizi/metriche-dipendenti*.ts). Dati del seed: oggi è il 23/11/2026, Mario
 * Rossi ha ore su PRG-001 da ottobre. Si controlla:
 * - totale per anno: anni in fila dal 2020 a oggi (quelli senza ore a 0), una riga per dipendente con ore, stessi
 *   numeri del timesheet del progetto;
 * - dati delle metriche: dal progetto chi ha ore sul progetto, 12 mesi dell'anno scelto; da Esporta gli stessi
 *   dipendenti della stampa riassuntiva, mesi del periodo; numeri uguali al timesheet del dipendente;
 * - PDF: file vero, indice + (progetto) + 4 pagine per dipendente, nome del file;
 * - Excel: indice con formule verso i fogli, foglio «Totale per anno» collegato ai fogli dei dipendenti, quattro
 *   tabelle per dipendente legate da formule (compenso = totale della tabella dei progetti, quote sul foglio del progetto);
 * - errori: anno fuori dai limiti, progetto senza ore, periodo lungo o vuoto → 400; progetto inesistente → 404;
 *   un dipendente → 403.
 */
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { caricaMetricheDipendenti, caricaMetricheProgetto, pagineMetriche, schemaMetriche } from '../servizi/metriche-dipendenti';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
let prg1: number;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } })).id;
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const filtri = (x: Record<string, unknown> = {}) => ({ da: '2026-10-01', a: '2026-11-30', dipendenteIds: [], progettoIds: [], ...x });
const valore = (c: ExcelJS.Cell) => (typeof c.value === 'object' && c.value && 'result' in c.value ? Number(c.value.result) : Number(c.value));
const formula = (c: ExcelJS.Cell) => (c.value as ExcelJS.CellFormulaValue | null)?.formula;
/** Prima riga del foglio con `testo` nella colonna `col` (0 se non c'è). */
function rigaCon(f: ExcelJS.Worksheet, testo: string | RegExp, col = 2) {
  let trovata = 0;
  f.eachRow((r, n) => {
    const t = String(r.getCell(col).value ?? '');
    if (!trovata && (typeof testo === 'string' ? t === testo : testo.test(t))) trovata = n;
  });
  return trovata;
}

describe('totale per anno del progetto', () => {
  it('anni in fila dal 2020 a oggi, quelli senza ore a 0, stessi numeri del timesheet del progetto', async () => {
    const r = await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/anni`);
    expect(r.stato).toBe(200);
    const anni = r.corpo.anni;
    expect(anni.periodi.map((p: { periodo: string }) => p.periodo)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
    expect(anni.periodi[0]).toMatchObject({ minuti: 0, importo: 0 });
    expect(anni.voci.length).toBeGreaterThan(0);
    expect(anni.voci.some((v: { dipendenteId: number }) => v.dipendenteId === idMario)).toBe(true);
    // gli stessi numeri del riepilogo per anno del timesheet del progetto
    const ts = (await admin.chiama('GET', `/api/timesheet-progetti/${prg1}`)).corpo;
    expect(anni.totale).toEqual(ts.anni.totale);
    expect((await mario.chiama('GET', `/api/timesheet-progetti/${prg1}/anni`)).stato).toBe(403);
  });
});

describe('metriche: cosa entra', () => {
  it('dal progetto: chi ha ore sul progetto, anni dal 2020, 12 mesi dell\'anno scelto, numeri del timesheet', async () => {
    const d = await caricaMetricheProgetto(db.prisma, prg1, 2026, OGGI_PROVA);
    expect(d.progetto?.p.codice).toBe('PRG-001');
    expect(d.mesi).toHaveLength(12);
    expect(d.periodoMesi).toBe('anno 2026');
    const conOre = new Set((await db.prisma.registrazioneOraria.findMany({ where: { progettoId: prg1 } })).map((r) => r.dipendenteId));
    expect(new Set(d.dipendenti.map((x) => x.dip.id))).toEqual(conOre);
    const m = d.dipendenti.find((x) => x.dip.id === idMario)!;
    expect(m.anni.periodi.map((p) => p.periodo)[0]).toBe('2020');
    expect(m.mesi.periodi.map((p) => p.periodo)).toEqual(d.mesi);
    // il totale per anno del dipendente è quello della sua scheda
    const ts = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo;
    expect(m.anni.totale.importoTotale).toBe(ts.anni.totale.importoTotale);
    // la riga del progetto nel dipendente coincide con la riga del dipendente nel progetto
    const vDip = m.anni.voci.find((v) => v.chiave === `P:${prg1}`)!;
    const vPrg = d.progetto!.anni.voci.find((v) => v.dipendenteId === idMario)!;
    expect(vDip.importi).toEqual(vPrg.importi);
    expect(vDip.minuti).toEqual(vPrg.minuti);
  });

  it('da Esporta: gli stessi dipendenti della stampa riassuntiva, mesi del periodo', async () => {
    const solo = await caricaMetricheDipendenti(db.prisma, schemaMetriche.parse(filtri({ dipendenteIds: [idMario] })), OGGI_PROVA);
    expect(solo.progetto).toBeNull();
    expect(solo.dipendenti.map((x) => x.dip.id)).toEqual([idMario]);
    expect(solo.mesi).toEqual(['2026-10', '2026-11']);
    expect(solo.periodoMesi).toBe('da ottobre 2026 a novembre 2026');
    expect(solo.dipendenti[0].mesi.periodi.map((p) => p.periodo)).toEqual(['2026-10', '2026-11']);
    const perPrg = await caricaMetricheDipendenti(db.prisma, schemaMetriche.parse(filtri({ progettoIds: [prg1] })), OGGI_PROVA);
    const chi = new Set((await db.prisma.registrazioneOraria.findMany({ where: { progettoId: prg1, data: { gte: '2026-10-01', lte: '2026-11-30' } } })).map((r) => r.dipendenteId));
    expect(new Set(perPrg.dipendenti.map((x) => x.dip.id))).toEqual(chi);
  });
});

describe('metriche: PDF ed Excel', () => {
  it('PDF dal progetto: indice, totale per anno del progetto, quattro pagine per dipendente', async () => {
    const r = await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/pdf?anno=2026`);
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-type')).toMatch(/application\/pdf/);
    expect(r.intestazioni.get('content-disposition')).toMatch(/metriche%20dipendenti%20PRG-001%202026\.pdf/);
    expect((r.corpo as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const pdf = await PDFDocument.load(r.corpo as Buffer);
    const d = await caricaMetricheProgetto(db.prisma, prg1, 2026, OGGI_PROVA);
    // con i dati del seed ogni tabella sta nella sua pagina: il conto è esatto
    expect(pdf.getPageCount()).toBe(pagineMetriche(d.dipendenti.length, true));
    expect(pdf.getTitle()).toMatch(/metriche dei dipendenti sul progetto PRG-001/i);
  });

  it('PDF da Esporta: indice + quattro pagine per dipendente; anno vuoto = anno di oggi', async () => {
    const r = await admin.chiama('POST', '/api/esporta/metriche/pdf', filtri({ dipendenteIds: [idMario] }));
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-disposition')).toMatch(/metriche%20dipendenti%202026-10%202026-11\.pdf/);
    expect((await PDFDocument.load(r.corpo as Buffer)).getPageCount()).toBe(1 + 4);
    const senzaAnno = await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/pdf`);
    expect(senzaAnno.intestazioni.get('content-disposition')).toMatch(/PRG-001%202026\.pdf/);
  });

  it('Excel dal progetto: indice e «Totale per anno» con formule verso i fogli dei dipendenti, tabelle legate', async () => {
    const r = await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/excel?anno=2026`);
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-disposition')).toMatch(/metriche%20dipendenti%20PRG-001%202026\.xlsx/);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    const d = await caricaMetricheProgetto(db.prisma, prg1, 2026, OGGI_PROVA);
    const nomi = libro.worksheets.map((w) => w.name);
    expect(nomi.slice(0, 2)).toEqual(['Indice', 'Totale per anno']);
    expect(nomi).toHaveLength(2 + d.dipendenti.length);

    const m = d.dipendenti.find((x) => x.dip.id === idMario)!;
    const fd = libro.worksheets.find((w) => w.name.startsWith(m.dip.cognome))!;
    const anno = m.anni.periodi.findIndex((p) => p.periodo === '2026');
    const col = 3 + anno;
    // tabella 1: compenso = totale della tabella dei progetti, costo sul progetto = riga del progetto, quota sul foglio del progetto
    const rComp = rigaCon(fd, 'Compenso su progetti (€)');
    expect(formula(fd.getCell(rComp, col))).toMatch(/^[A-Z]+\d+$/);
    expect(valore(fd.getCell(rComp, col))).toBeCloseTo(m.anni.periodi[anno].importoProgetti / 100, 2);
    const rCosto = rigaCon(fd, 'Costo sul progetto PRG-001 (€)');
    const vPrg = m.anni.voci.find((v) => v.chiave === `P:${prg1}`)!;
    expect(valore(fd.getCell(rCosto, col))).toBeCloseTo(vPrg.importi[anno] / 100, 2);
    const rQuota = rigaCon(fd, 'Quota del costo del progetto');
    expect(formula(fd.getCell(rQuota, col))).toMatch(/^IF\('Totale per anno'!\$[A-Z]+\$\d+>0,/);
    expect(valore(fd.getCell(rQuota, col))).toBeCloseTo(vPrg.importi[anno] / d.progetto!.anni.periodi[anno].importo, 5);
    // tabella 4: ore su progetti prese dalla tabella 1, copertura del contratto con IF
    const rCop = rigaCon(fd, /^Copertura del contratto/);
    expect(formula(fd.getCell(rCop, col))).toMatch(/^IF\([A-Z]+\d+>0,/);
    expect(rigaCon(fd, /^MESE PER MESE, ANNO 2026/, 1)).toBeGreaterThan(rigaCon(fd, /^ORE E COSTO PER PROGETTO/, 1));

    // foglio del progetto: la cella del dipendente punta al suo foglio; totale col SUM
    const fp = libro.getWorksheet('Totale per anno')!;
    const rDip = rigaCon(fp, `${m.dip.cognome} ${m.dip.nome}`);
    expect(formula(fp.getCell(rDip, col))).toMatch(new RegExp(`^'${m.dip.cognome}`));
    expect(valore(fp.getCell(rDip, col))).toBeCloseTo(vPrg.importi[anno] / 100, 2);
    const rTot = rigaCon(fp, 'Costo del progetto (€)');
    expect(formula(fp.getCell(rTot, col))).toMatch(/^SUM\(/);
    expect(valore(fp.getCell(rTot, col))).toBeCloseTo(d.progetto!.anni.periodi[anno].importo / 100, 2);

    // indice: collegamento al foglio e costo preso con una formula dal foglio del dipendente
    const ind = libro.getWorksheet('Indice')!;
    const rInd = rigaCon(ind, `${m.dip.cognome} ${m.dip.nome} (${m.dip.matricola})`);
    expect((ind.getCell(rInd, 3).value as ExcelJS.CellHyperlinkValue).hyperlink).toBe(`#'${fd.name}'!A1`);
    expect(formula(ind.getCell(rInd, 5))).toMatch(new RegExp(`^'${fd.name}'!`));
    expect(valore(ind.getCell(rInd, 5))).toBeCloseTo(vPrg.totaleImporto / 100, 2);
  });

  it('Excel da Esporta: un foglio per dipendente, niente foglio del progetto', async () => {
    const r = await admin.chiama('POST', '/api/esporta/metriche/excel', filtri({ dipendenteIds: [idMario] }));
    expect(r.stato).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    expect(libro.worksheets.map((w) => w.name)).toHaveLength(2);
    const fd = libro.worksheets[1];
    const rTot = rigaCon(fd, 'Totale pagamento (€)');
    expect(formula(fd.getCell(rTot, 3))).toMatch(/^[A-Z]+\d+\+[A-Z]+\d+$/);
    expect(rigaCon(fd, 'Quota del costo del progetto')).toBe(0);
  });

  it('errori: anno fuori dai limiti, progetto senza ore, periodo lungo o vuoto → 400; progetto inesistente → 404; dipendente → 403', async () => {
    expect((await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/pdf?anno=2019`)).stato).toBe(400);
    expect((await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/pdf?anno=2027`)).stato).toBe(400);
    expect((await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/excel?anno=abc`)).stato).toBe(400);
    const nuovo = await db.prisma.progetto.create({ data: { codice: 'PRG-MET', nome: 'Senza ore', dataInizio: '2026-11-01' } });
    const vuoto = await admin.chiama('GET', `/api/timesheet-progetti/${nuovo.id}/metriche/pdf`);
    expect(vuoto.stato).toBe(400);
    expect(JSON.stringify(vuoto.corpo)).toMatch(/Nessun dipendente ha ore sul progetto PRG-MET/);
    expect((await admin.chiama('GET', '/api/timesheet-progetti/999999/metriche/pdf')).stato).toBe(404);
    const lungo = await admin.chiama('POST', '/api/esporta/metriche/pdf', filtri({ da: '2025-01-01', a: '2026-02-28' }));
    expect(lungo.stato).toBe(400);
    expect(JSON.stringify(lungo.corpo)).toMatch(/Il PDF delle metriche arriva al massimo a 12 mesi/);
    const senzaDati = await admin.chiama('POST', '/api/esporta/metriche/excel', filtri({ da: '2021-01-01', a: '2021-02-28' }));
    expect(senzaDati.stato).toBe(400);
    expect(JSON.stringify(senzaDati.corpo)).toMatch(/non ci sono dipendenti/);
    expect((await mario.chiama('POST', '/api/esporta/metriche/pdf', filtri())).stato).toBe(403);
    expect((await mario.chiama('GET', `/api/timesheet-progetti/${prg1}/metriche/pdf`)).stato).toBe(403);
  });
});
