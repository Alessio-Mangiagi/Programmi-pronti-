// "><(((º> sabusabu <º)))><"
/**
 * Stampa riassuntiva di Esporta (12/12/2026, rotte POST /api/esporta/stampa-riassuntiva/pdf|excel,
 * servizi/stampa-riassuntiva*.ts): tutto il periodo diviso per progetto e per dipendente. Dati del seed: oggi è il
 * 23/11/2026, Mario Rossi ha ore su PRG-001 da ottobre. Si controlla:
 * - scelta di progetti e dipendenti: vuoto = tutti quelli con ore; scegliendo un dipendente solo i suoi progetti,
 *   scegliendo un progetto solo chi ci ha lavorato; stessi numeri dei timesheet del dipendente e del progetto;
 * - PDF: un file PDF vero, con indice + per ogni progetto riepilogo e mesi + per ogni dipendente riepilogo, mesi ed
 *   estratti; nome del file col periodo;
 * - Excel: indice con collegamenti e formule verso i fogli, un foglio per progetto e uno per dipendente, riepiloghi
 *   collegati con formule ai blocchi dei mesi;
 * - errori: più di 12 mesi, date al contrario, periodo senza dati → 400; solo HR.
 */
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { caricaStampaRiassuntiva, schemaStampaRiassuntiva } from '../servizi/stampa-riassuntiva';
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
const carica = (x: Record<string, unknown> = {}) => caricaStampaRiassuntiva(db.prisma, schemaStampaRiassuntiva.parse(filtri(x)), OGGI_PROVA);
const valore = (c: ExcelJS.Cell) => (typeof c.value === 'object' && c.value && 'result' in c.value ? Number(c.value.result) : Number(c.value));
const formula = (c: ExcelJS.Cell) => (c.value as ExcelJS.CellFormulaValue | null)?.formula;

describe('stampa riassuntiva: cosa entra', () => {
  it('senza scelte: tutti i progetti e i dipendenti con ore, mesi interi, stessi numeri dei timesheet', async () => {
    const d = await carica({ da: '2026-10-15', a: '2026-11-03' });
    expect(d.mesi).toEqual(['2026-10', '2026-11']);
    expect(d.periodo).toBe('da ottobre 2026 a novembre 2026');
    expect(d.progetti.map((p) => p.d.progetto.codice)).toContain('PRG-001');
    const m = d.dipendenti.find((x) => x.dip.id === idMario)!;
    expect(m).toBeTruthy();
    expect(m.estratti.map((e) => e.mese)).toEqual(['2026-10', '2026-11']);
    // il timesheet del dipendente nella stampa è quello della sua pagina
    const ts = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(m.mesi[1].totali.generale).toBe(ts.totali.generale);
    expect(m.periodo.periodi[1].importoTotale).toBe(ts.totali.importoTotale);
    // e quello del progetto è quello della sezione nella pagina del progetto
    const tp = (await admin.chiama('GET', `/api/timesheet-progetti/${prg1}?mese=2026-11`)).corpo.mese;
    const p = d.progetti.find((x) => x.d.progetto.id === prg1)!;
    expect(p.mesi[1].totali.minuti).toBe(tp.totali.minuti);
    expect(p.periodo.periodi[1].importo).toBe(tp.totali.importoCent);
    expect(d.pagineStimate).toBe(d.progetti.length * 3 + d.dipendenti.length * 5);
  });

  it('scelto un dipendente: solo lui e i suoi progetti; scelto un progetto: solo chi ci ha lavorato', async () => {
    const perMario = await carica({ dipendenteIds: [idMario] });
    expect(perMario.dipendenti.map((x) => x.dip.id)).toEqual([idMario]);
    const suoi = new Set((await db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: idMario, data: { gte: '2026-10-01', lte: '2026-11-30' } } })).map((r) => r.progettoId));
    expect(new Set(perMario.progetti.map((p) => p.d.progetto.id))).toEqual(suoi);

    const perPrg = await carica({ progettoIds: [prg1] });
    expect(perPrg.progetti.map((p) => p.d.progetto.id)).toEqual([prg1]);
    const chi = new Set((await db.prisma.registrazioneOraria.findMany({ where: { progettoId: prg1, data: { gte: '2026-10-01', lte: '2026-11-30' } } })).map((r) => r.dipendenteId));
    expect(new Set(perPrg.dipendenti.map((x) => x.dip.id))).toEqual(chi);
  });
});

describe('stampa riassuntiva: PDF ed Excel', () => {
  it('PDF: file vero, pagine per progetti e dipendenti, nome col periodo', async () => {
    const r = await admin.chiama('POST', '/api/esporta/stampa-riassuntiva/pdf', filtri({ dipendenteIds: [idMario] }));
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-type')).toMatch(/application\/pdf/);
    expect(r.intestazioni.get('content-disposition')).toMatch(/stampa%20riassuntiva%202026-10%202026-11\.pdf/);
    expect((r.corpo as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const pdf = await PDFDocument.load(r.corpo as Buffer);
    const d = await carica({ dipendenteIds: [idMario] });
    // almeno: indice + per progetto (riepilogo + mesi con ore) + per Mario (riepilogo + 2 timesheet + 2 estratti)
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1 + d.progetti.length * 2 + 5);
    expect(pdf.getTitle()).toMatch(/stampa riassuntiva/i);
  });

  it('Excel: indice collegato con formule, un foglio per progetto e per dipendente, riepiloghi sui blocchi dei mesi', async () => {
    const r = await admin.chiama('POST', '/api/esporta/stampa-riassuntiva/excel', filtri({ progettoIds: [prg1] }));
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-disposition')).toMatch(/stampa%20riassuntiva%202026-10%202026-11\.xlsx/);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    const d = await carica({ progettoIds: [prg1] });
    const nomi = libro.worksheets.map((w) => w.name);
    expect(nomi[0]).toBe('Indice');
    expect(nomi[1]).toBe('PRG-001');
    expect(nomi).toHaveLength(2 + d.dipendenti.length);

    // indice: collegamento al foglio e ore/costo presi con una formula dal foglio del progetto
    const ind = libro.getWorksheet('Indice')!;
    let rPrg = 0;
    ind.eachRow((x, n) => {
      if (!rPrg && x.getCell(1).value === 'Progetto') rPrg = n;
    });
    expect((ind.getCell(rPrg, 3).value as ExcelJS.CellHyperlinkValue).hyperlink).toBe("#'PRG-001'!A1");
    expect(formula(ind.getCell(rPrg, 5))).toMatch(/^'PRG-001'!/);
    const p = d.progetti[0];
    expect(valore(ind.getCell(rPrg, 5))).toBeCloseTo(p.periodo.totale.importo / 100, 1);
    expect(valore(ind.getCell(rPrg, 4))).toBeCloseTo(p.periodo.totale.minuti / 60, 5);

    // foglio del progetto: il costo di novembre di un dipendente punta al blocco del mese, che ha SUMPRODUCT
    const fp = libro.getWorksheet('PRG-001')!;
    const voce = p.periodo.voci.find((v) => v.importi[1] > 0)!;
    let rVoce = 0;
    fp.eachRow((x, n) => {
      if (!rVoce && x.getCell(1).value === voce.codice) rVoce = n;
    });
    expect(formula(fp.getCell(rVoce, 5))).toMatch(/^[A-Z]+\d+$/);
    expect(valore(fp.getCell(rVoce, 5))).toBeCloseTo(voce.importi[1] / 100, 1);
    let costoGiorno = '';
    fp.eachRow((x) => {
      if (!costoGiorno && x.getCell(1).value === 'COSTO') costoGiorno = formula(x.getCell(4)) ?? '';
    });
    expect(costoGiorno).toMatch(/^SUMPRODUCT\(/);

    // foglio di un dipendente: blocchi «Timesheet e pagamenti» ed estratto; PRES con la formula sulle assenze
    const dip = d.dipendenti.find((x) => x.dip.id === idMario)!;
    const fd = libro.worksheets.find((w) => w.name.startsWith(dip.dip.cognome))!;
    const titoli: string[] = [];
    let pres = '';
    fd.eachRow((x) => {
      const t = String(x.getCell(1).value ?? '');
      if (/^Timesheet e pagamenti|^Estratto/.test(t)) titoli.push(t);
      // la riga PRES del riepilogo punta al blocco; quelle dei blocchi hanno la formula sulle assenze nei giorni lavorativi
      if (!pres && t === 'PRES') for (let c = 4; c < 40 && !pres; c++) if (/^MAX/.test(formula(x.getCell(c)) ?? '')) pres = formula(x.getCell(c)) ?? '';
    });
    expect(titoli.filter((t) => t.startsWith('Timesheet e pagamenti'))).toHaveLength(2);
    expect(titoli.filter((t) => t.startsWith('Estratto'))).toHaveLength(2);
    expect(pres).toMatch(/^MAX\(0,\$C\$\d+-SUM\(/);
  });

  it('errori: più di 12 mesi, date al contrario, periodo senza dati → 400; un dipendente → 403', async () => {
    const lungo = await admin.chiama('POST', '/api/esporta/stampa-riassuntiva/pdf', filtri({ da: '2025-01-01', a: '2026-02-28' }));
    expect(lungo.stato).toBe(400);
    expect(JSON.stringify(lungo.corpo)).toMatch(/12 mesi/);
    expect((await admin.chiama('POST', '/api/esporta/stampa-riassuntiva/excel', filtri({ da: '2026-11-01', a: '2026-10-01' }))).stato).toBe(400);
    const vuoto = await admin.chiama('POST', '/api/esporta/stampa-riassuntiva/pdf', filtri({ da: '2021-01-01', a: '2021-02-28' }));
    expect(vuoto.stato).toBe(400);
    expect(JSON.stringify(vuoto.corpo)).toMatch(/non ci sono ore/);
    expect((await mario.chiama('POST', '/api/esporta/stampa-riassuntiva/pdf', filtri())).stato).toBe(403);
  });
});
