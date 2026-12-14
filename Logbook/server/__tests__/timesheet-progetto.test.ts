// "><(((º> sabusabu <º)))><"
/**
 * Timesheet del PROGETTO (12/12/2026 sera, rotte /api/timesheet-progetti, comune/timesheet-progetto.ts): il timesheet
 * dei dipendenti letto per colonna, con le stesse operazioni («trasponi il lavoro che abbiamo fatto per i dipendenti
 * nei progetti»). Dati del seed: oggi è il 23/11/2026, Mario Rossi ha ore su PRG-001 da ottobre. Si controlla:
 * - GET: una riga per dipendente con gli stessi numeri del suo timesheet (ore, tariffa, importo), totali e
 *   progressivo del mese, massimo del giorno e giorni bloccati; scrivibile solo nei mesi aperti e cominciati;
 * - PUT ore: ore scritte → fasce in calendario dalle 08:00 (INTERFACCIA); oltre il massimo o su un dipendente non
 *   assegnato → 400 con la cella «D<dipendente>.<data>» e niente salvato, nemmeno le celle giuste degli altri;
 * - (12/12/2026 sera, risposta 2b) un giorno di ferie intero è fermo col motivo e, scritto lo stesso, 400 sulla
 *   cella; un permesso lascia scrivere ore fino alle ore da contratto meno il permesso (massimo del giorno);
 * - PUT tariffe: sostituiscono quelle del progetto e valgono anche nel timesheet del dipendente;
 * - Excel: quattro fogli, formule e totali del mese; solo HR.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { durataMinuti } from '../../comune/orari';
import { scegliPeriodiProgetto, type RiepilogoProgetto } from '../../comune/timesheet-progetto';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
let prg1: number;
/** Un altro dipendente assegnato a PRG-001, e uno non assegnato. */
let altro: number;
let nonAssegnato: number;

type Riga = { dipendenteId: number; tariffaCent: number | null; minuti: Record<string, number>; totaleMinuti: number; importoCent: number | null; massimi: Record<string, number>; bloccati: Record<string, string>; ferie: Record<string, number> };

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } })).id;
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
  const assegnati = (await db.prisma.assegnazioneProgetto.findMany({ where: { progettoId: prg1 } })).map((a) => a.dipendenteId);
  altro = assegnati.find((id) => id !== idMario)!;
  nonAssegnato = (await db.prisma.dipendente.findFirstOrThrow({ where: { id: { notIn: assegnati }, stato: 'ATTIVO' } })).id;
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const leggi = async (mese = '2026-11') => (await admin.chiama('GET', `/api/timesheet-progetti/${prg1}?mese=${mese}`)).corpo;
const riga = (corpo: { mese: { righe: Riga[] } }, id: number) => corpo.mese.righe.find((r) => r.dipendenteId === id)!;
const salva = (corpo: unknown, chi = admin) => chi.chiama('PUT', `/api/timesheet-progetti/${prg1}/ore`, corpo);
const minutiSul = async (dipendenteId: number, data: string) =>
  (await db.prisma.registrazioneOraria.findMany({ where: { dipendenteId, data, progettoId: prg1 } })).reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);

/** Un giorno lavorativo passato di novembre in cui la riga del dipendente si scrive. */
function giornoScrivibile(r: Riga, escludi: string[] = []) {
  return Object.keys(r.massimi)
    .filter((d) => d < OGGI_PROVA && !escludi.includes(d))
    .sort()[0];
}

describe('timesheet del progetto: lettura', () => {
  it('righe dei dipendenti con gli stessi numeri dei loro timesheet; totali e progressivo del mese', async () => {
    const corpo = await leggi();
    expect(corpo.progetto.codice).toBe('PRG-001');
    expect(corpo.scrivibile).toBe(true);
    const m = corpo.mese;
    expect(m.righe.some((r: Riga) => r.dipendenteId === idMario)).toBe(true);
    // ogni riga è la riga PRG-001 del timesheet del dipendente
    for (const r of m.righe as Riga[]) {
      const ts = (await admin.chiama('GET', `/api/timesheet/${r.dipendenteId}?mese=2026-11`)).corpo.mese;
      const suo = ts.progetti.find((x: { progettoId: number }) => x.progettoId === prg1);
      expect(r.totaleMinuti).toBe(suo?.totaleMinuti ?? 0);
      expect(r.importoCent ?? 0).toBe(suo?.importoCent ?? 0);
      if (suo) expect(r.tariffaCent).toBe(suo.tariffaCent);
    }
    const minuti = (m.righe as Riga[]).reduce((s, r) => s + r.totaleMinuti, 0);
    expect(m.totali.minuti).toBe(minuti);
    expect(m.totali.importoCent).toBe((m.righe as Riga[]).reduce((s, r) => s + (r.importoCent ?? 0), 0));
    const ultimo = m.giorni[m.giorni.length - 1].data;
    expect(Math.round(m.perGiorno[ultimo].progressivo)).toBe(Math.round((m.righe as Riga[]).reduce((s, r) => s + (r.totaleMinuti * (r.tariffaCent ?? 0)) / 60, 0)));
    // andamento dell'anno e riepilogo per anno
    expect(corpo.anno.periodi).toHaveLength(12);
    expect(corpo.anno.periodi[10].minuti).toBe(m.totali.minuti);
    expect(corpo.anni.periodi.at(-1).periodo).toBe('2026');
    // 14/12/2026: riepilogo per anno dal 2020, a 0 gli anni senza ore; il selettore vede solo quelli scelti
    const anni = corpo.anni as RiepilogoProgetto;
    expect(anni.periodi.map((p) => p.periodo)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
    expect(anni.periodi[0]).toMatchObject({ minuti: 0, importo: 0, progressivo: 0, dipendenti: 0 });
    expect(anni.periodi.at(-1)!.progressivo).toBe(anni.totale.importo);
    const vuoto = scegliPeriodiProgetto(anni, ['2021']);
    expect(vuoto.voci).toEqual([]);
    expect(vuoto.totale).toMatchObject({ minuti: 0, importo: 0 });
    const s = scegliPeriodiProgetto(anni, ['2021', '2026']);
    expect(s.periodi.map((p) => p.progressivo)).toEqual([0, anni.periodi.at(-1)!.importo]);
    expect(s.totale.minuti).toBe(anni.periodi.at(-1)!.minuti);
    expect(s.voci.every((v) => v.minuti.length === 2 && v.totaleMinuti > 0)).toBe(true);
  });

  it('massimo del giorno = riga PRES meno gli altri progetti; festivi, futuro e non assegnati bloccati', async () => {
    const corpo = await leggi();
    const r = riga(corpo, idMario);
    const data = giornoScrivibile(r);
    const ts = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    const altri = ts.progetti.filter((x: { progettoId: number }) => x.progettoId !== prg1).reduce((s: number, x: { minuti: Record<string, number> }) => s + (x.minuti[data] ?? 0), 0);
    expect(r.massimi[data]).toBe(Math.max(0, (ts.presenze[data] ?? 0) - altri));
    expect(r.bloccati['2026-11-30']).toBe('Giorno futuro');
    expect(r.bloccati['2026-11-23']).toBeUndefined(); // oggi si scrive
    // dicembre non è cominciato: non si scrive
    expect((await leggi('2026-12')).scrivibile).toBe(false);
  });

  it('solo HR', async () => {
    expect((await mario.chiama('GET', `/api/timesheet-progetti/${prg1}`)).stato).toBe(403);
    expect((await mario.chiama('PUT', `/api/timesheet-progetti/${prg1}/ore`, { mese: '2026-11', ore: [] })).stato).toBe(403);
  });
});

describe('timesheet del progetto: scrittura', () => {
  it('ore scritte → fasce dalle 08:00 (INTERFACCIA); il timesheet del dipendente le vede', async () => {
    const r = riga(await leggi(), idMario);
    const data = giornoScrivibile(r);
    const massimo = r.massimi[data];
    expect(massimo).toBeGreaterThan(0);
    const risposta = await salva({ mese: '2026-11', ore: [{ dipendenteId: idMario, data, minuti: massimo }] });
    expect(risposta.stato).toBe(200);
    expect(risposta.corpo.dipendenti).toBe(1);
    expect(await minutiSul(idMario, data)).toBe(massimo);
    const fasce = await db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: idMario, data, progettoId: prg1 } });
    expect(fasce.every((f) => f.origine === 'INTERFACCIA')).toBe(true);
    expect(riga(await leggi(), idMario).minuti[data]).toBe(massimo);
    const ts = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(ts.progetti.find((x: { progettoId: number }) => x.progettoId === prg1).minuti[data]).toBe(massimo);
  });

  it('oltre il massimo: 400 con la cella del dipendente, e nemmeno le celle giuste degli altri si salvano', async () => {
    const corpo = await leggi();
    const rm = riga(corpo, idMario);
    const ra = riga(corpo, altro);
    const dm = giornoScrivibile(rm);
    const da = giornoScrivibile(ra);
    const primaAltro = await minutiSul(altro, da);
    const giusto = ra.massimi[da] === primaAltro ? 0 : ra.massimi[da];
    const r = await salva({ mese: '2026-11', ore: [{ dipendenteId: altro, data: da, minuti: giusto }, { dipendenteId: idMario, data: dm, minuti: rm.massimi[dm] + 60 }] });
    expect(r.stato).toBe(400);
    expect(r.corpo.errore).toMatch(/Non è stato salvato nulla/);
    expect(Object.keys(r.corpo.campi ?? {})).toContain(`D${idMario}.${dm}`);
    expect(await minutiSul(altro, da)).toBe(primaAltro);
  });

  it('dipendente non assegnato al progetto: 400 sulla sua cella', async () => {
    const r = await salva({ mese: '2026-11', ore: [{ dipendenteId: nonAssegnato, data: '2026-11-10', minuti: 60 }] });
    expect(r.stato).toBe(400);
    expect(Object.keys(r.corpo.campi ?? {})).toContain(`D${nonAssegnato}.2026-11-10`);
    expect(await minutiSul(nonAssegnato, '2026-11-10')).toBe(0);
  });

  it('giorno con un permesso: si scrive fino alle ore da contratto meno il permesso, oltre 400 sulla cella', async () => {
    const data = '2026-11-17';
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: idMario, data } });
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'PERMESSO', dataInizio: data, dataFine: data, minutiPermesso: 120, stato: 'APPROVATA' } });
    const r = riga(await leggi(), idMario);
    expect(r.ferie[data]).toBe(120);
    expect(r.bloccati[data]).toBeUndefined();
    expect(r.massimi[data]).toBe(360); // 8:00 da contratto meno 2:00 di permesso
    const oltre = await salva({ mese: '2026-11', ore: [{ dipendenteId: idMario, data, minuti: 420 }] });
    expect(oltre.stato).toBe(400);
    expect(Object.keys(oltre.corpo.campi ?? {})).toContain(`D${idMario}.${data}`);
    expect(await minutiSul(idMario, data)).toBe(0);
    expect((await salva({ mese: '2026-11', ore: [{ dipendenteId: idMario, data, minuti: 360 }] })).stato).toBe(200);
    expect(await minutiSul(idMario, data)).toBe(360);
  });

  it('giorno di ferie intero: cella ferma col motivo e, scritta lo stesso, 400 sulla cella (niente ore lavorate)', async () => {
    const data = '2026-11-16';
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: idMario, data } });
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'FERIE', dataInizio: data, dataFine: data, stato: 'APPROVATA' } });
    const r = riga(await leggi(), idMario);
    expect(r.ferie[data]).toBe(480);
    expect(r.bloccati[data]).toBe('Ferie di tutto il giorno');
    const s = await salva({ mese: '2026-11', ore: [{ dipendenteId: idMario, data, minuti: 60 }] });
    expect(s.stato).toBe(400);
    expect(s.corpo.campi[`D${idMario}.${data}`]).toMatch(/è un giorno di ferie: niente ore lavorate nello stesso giorno/);
    expect(await minutiSul(idMario, data)).toBe(0);
  });

  it('mese futuro rifiutato; sabato e domenica fermati dallo schema', async () => {
    expect((await salva({ mese: '2026-12', ore: [{ dipendenteId: idMario, data: '2026-12-01', minuti: 60 }] })).stato).toBe(400);
    expect((await salva({ mese: '2026-11', ore: [{ dipendenteId: idMario, data: '2026-11-07', minuti: 60 }] })).stato).toBe(400);
  });
});

describe('timesheet del progetto: tariffe ed Excel', () => {
  it('tariffe del progetto sostituite e viste dal timesheet del dipendente', async () => {
    const r = await admin.chiama('PUT', `/api/timesheet-progetti/${prg1}/tariffe`, { tariffe: [{ dipendenteId: idMario, dalMese: '2026-01', alMese: null, tariffaCent: 3210 }] });
    expect(r.stato).toBe(200);
    const corpo = await leggi();
    expect(corpo.tariffe).toEqual([{ dipendenteId: idMario, dalMese: '2026-01', alMese: null, tariffaCent: 3210 }]);
    expect(riga(corpo, idMario).tariffaCent).toBe(3210);
    const ts = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(ts.progetti.find((x: { progettoId: number }) => x.progettoId === prg1)).toMatchObject({ tariffaCent: 3210, origineTariffa: 'progetto' });
    // periodi che si sovrappongono: rifiutati
    const male = await admin.chiama('PUT', `/api/timesheet-progetti/${prg1}/tariffe`, {
      tariffe: [
        { dipendenteId: idMario, dalMese: '2026-01', alMese: '2026-06', tariffaCent: 3000 },
        { dipendenteId: idMario, dalMese: '2026-05', alMese: null, tariffaCent: 3100 },
      ],
    });
    expect(male.stato).toBe(400);
  });

  it('Excel: quattro fogli, totali del mese e formule', async () => {
    const r = await admin.chiama('GET', `/api/timesheet-progetti/${prg1}/excel?mese=2026-11`);
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-disposition')).toMatch(/timesheet progetto PRG-001 2026-11/);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    expect(libro.worksheets.map((w) => w.name)).toEqual(['Timesheet Progetto', 'Riepilogo Sintetico', 'Andamento Mensile', 'Riepilogo Annuale']);
    const m = (await leggi()).mese;
    const ts = libro.getWorksheet('Timesheet Progetto')!;
    expect(String(ts.getCell('B2').value)).toMatch(/PRG-001/);
    let rTot = 0;
    ts.eachRow((x, n) => {
      if (!rTot && x.getCell(1).value === 'TOT-ORE') rTot = n;
    });
    const cTot = 4 + m.giorni.length;
    const valore = (c: ExcelJS.Cell) => (typeof c.value === 'object' && c.value && 'result' in c.value ? Number(c.value.result) : Number(c.value));
    const formula = (c: ExcelJS.Cell) => (c.value as ExcelJS.CellFormulaValue).formula;
    expect(valore(ts.getCell(rTot, cTot))).toBeCloseTo(m.totali.minuti / 60, 5);
    expect(valore(ts.getCell(rTot, cTot + 1))).toBeCloseTo(m.totali.importoCent / 100, 1);
    expect(formula(ts.getCell(rTot + 1, 4))).toMatch(/^SUMPRODUCT\(D6:D\d+,\$C\$6:\$C\$\d+\)$/);
    expect(formula(ts.getCell(6, cTot + 1))).toBe(`${ts.getCell(6, cTot).address}*C6`);
    // 14/12/2026 (risposte 3b 4b): «% sul costo del mese» di ogni dipendente = importo ÷ importo della riga TOT-ORE
    const cPct = cTot + 2;
    const imp = ts.getColumn(cTot + 1).letter;
    expect(ts.getCell(4, cPct).value).toBe('% sul costo del mese');
    expect(formula(ts.getCell(6, cPct))).toBe(`IF($${imp}$${rTot}>0,${imp}6/$${imp}$${rTot},"")`);
    expect(valore(ts.getCell(6, cPct))).toBeCloseTo((m.righe[0].importoCent ?? 0) / m.totali.importoCent, 6);
    expect(valore(ts.getCell(rTot + 1, cPct))).toBe(1); // riga COSTO: 100%
    // l'andamento del mese del timesheet è collegato al foglio 1
    const and = libro.getWorksheet('Andamento Mensile')!;
    expect(formula(and.getCell(6, 4 + 10))).toMatch(/^'Timesheet Progetto'!/);
    // 14/12/2026 («sui mesi che non abbiamo a sistema nel riepilogo annuale deve segnare 0»): un mese senza costo
    // vale 0, scritto (FORMATO_EURO), anche nelle righe dei dipendenti che non sono valori di formula.
    const anno = (await leggi()).anno;
    const meseVuoto = anno.periodi.findIndex((p: { importo: number }) => p.importo === 0);
    expect(meseVuoto).toBeGreaterThanOrEqual(0);
    const zero = and.getCell(6, 4 + meseVuoto);
    expect(valore(zero)).toBe(0);
    expect(zero.numFmt).toBe('#,##0.00 "€"');
  });
});
