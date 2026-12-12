// "><(((º> sabusabu <º)))><"
/**
 * Maschera e import del timesheet (12/12/2026, servizi/timesheet-import.ts, rotte /api/timesheet/:id/maschera e
 * /importa). Dati del seed: ore di Mario Rossi da ottobre 2026 (primo mese con ore in Copilota) a ieri; oggi è il
 * 23/11/2026. Si controlla:
 * - la maschera: fogli, mesi già compilati, come verrà importato ogni mese, limiti del periodo, solo HR;
 * - risposta 3b: la maschera rimandata così com'è non cambia nulla, una cella vuota lascia il dato com'è;
 * - risposta 1b, mesi di Copilota: ore del file → fasce in calendario dalle 08:00, con le regole (massimo del
 *   giorno = riga PRES, giorni futuri, progetto non assegnato); assenze e tariffa della riga non si importano;
 * - dal 12/12/2026 sera la riga PRES sono le ore giornaliere da contratto (C6) meno le assenze: non si importa
 *   (solo un avviso se il foglio ne ha di diverse); nella maschera le celle gialle sono le sole sbloccate, con la
 *   convalida «progetti + assenze del giorno ≤ C6», e i giorni bloccati sono grigi;
 * - dal 12/12/2026 sera, più tardi: nei mesi di Copilota la riga ASS-01 (ferie e permessi) si scrive e diventa
 *   assenze approvate; un giorno di ferie non prende ore lavorate, un permesso sì ma insieme non oltre C6 (convalida
 *   e celle rosse nella maschera; all'import errore con la cella «R<riga>.<data>» e il foglio per l'anteprima; se è
 *   già così in Copilota solo un avviso);
 * - mesi di prima di Copilota: diventano «inseriti a mano», poi si correggono cella per cella;
 * - foglio Tariffe, mese chiuso, foglio di un altro dipendente, file non Excel;
 * - il foglio «Timesheet Mensile» di «Scarica Excel» si reimporta.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formattaEuro } from '../../comune/importi';
import { durataMinuti } from '../../comune/orari';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { NOTA_IMPORT_EXCEL } from '../servizi/timesheet-assenze';
import { fasceDaMinuti } from '../servizi/timesheet-import';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
let idBianchi: number;
let prg1: number;
let prg3: number;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } })).id;
  idBianchi = (await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Bianchi' } })).id;
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
  prg3 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-003' } })).id;
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

// ── Aiuti per leggere e scrivere i fogli come farebbe HR in Excel ──

async function maschera(da: string, a: string, id = idMario) {
  const r = await admin.chiama('GET', `/api/timesheet/${id}/maschera?da=${da}&a=${a}`);
  expect(r.stato).toBe(200);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(r.corpo);
  return libro;
}
const buffer = async (libro: ExcelJS.Workbook) => Buffer.from(await libro.xlsx.writeBuffer());
const anteprima = async (libro: ExcelJS.Workbook, id = idMario) => admin.chiama('POST', `/api/timesheet/${id}/importa/anteprima`, undefined, { grezzo: await buffer(libro) });
const conferma = async (libro: ExcelJS.Workbook, id = idMario) => admin.chiama('POST', `/api/timesheet/${id}/importa/conferma`, undefined, { grezzo: await buffer(libro) });

/** Riga con quel codice in colonna A (PRES, PRG-001, ASS-01…). */
function riga(f: ExcelJS.Worksheet, codice: string): number {
  for (let r = 1; r <= f.rowCount; r++) if (String(f.getCell(r, 1).value ?? '') === codice) return r;
  throw new Error(`Riga ${codice} non trovata in ${f.name}`);
}
/** Prima riga vuota sotto i progetti (colonna A e B vuote, dopo PRES). */
function rigaVuota(f: ExcelJS.Worksheet): number {
  for (let r = riga(f, 'PRES') + 1; r < riga(f, 'TOT-PRJ'); r++) if (!f.getCell(r, 1).value && !f.getCell(r, 2).value) return r;
  throw new Error('Nessuna riga vuota');
}
/** Colonna del giorno "AAAA-MM-GG" (date nella riga 4). */
function colonna(f: ExcelJS.Worksheet, data: string): number {
  for (let c = 4; c <= f.columnCount; c++) {
    const v = f.getCell(4, c).value;
    if (v instanceof Date && v.toISOString().slice(0, 10) === data) return c;
  }
  throw new Error(`Giorno ${data} non trovato in ${f.name}`);
}
const scrivi = (f: ExcelJS.Worksheet, codice: string, data: string, valore: ExcelJS.CellValue) => (f.getCell(riga(f, codice), colonna(f, data)).value = valore);

async function fasceDi(data: string) {
  return db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: idMario, data }, orderBy: { oraInizio: 'asc' } });
}
const minuti = (ff: { oraInizio: string; oraFine: string }[]) => ff.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);

/** Un giorno di novembre in cui Mario ha ore su PRG-001 (il seed sceglie i progetti a caso, con un seme fisso). */
async function giornoConPrg1(escludi: string[] = []) {
  const f = await db.prisma.registrazioneOraria.findFirstOrThrow({
    where: { dipendenteId: idMario, progettoId: prg1, data: { gte: '2026-11-02', lte: '2026-11-20', notIn: escludi } },
    orderBy: { data: 'asc' },
  });
  return f.data;
}

describe('fasce dalle 08:00', () => {
  it('riempie la mattina, poi dalle 13:00, saltando le ore degli altri progetti', () => {
    expect(fasceDaMinuti(480, [])).toEqual([
      { oraInizio: '08:00', oraFine: '12:00' },
      { oraInizio: '13:00', oraFine: '17:00' },
    ]);
    expect(fasceDaMinuti(360, [{ oraInizio: '08:00', oraFine: '10:00' }])).toEqual([
      { oraInizio: '10:00', oraFine: '12:00' },
      { oraInizio: '13:00', oraFine: '17:00' },
    ]);
    expect(fasceDaMinuti(150, [])).toEqual([{ oraInizio: '08:00', oraFine: '10:30' }]);
    // giornata piena: la pausa pranzo si usa solo alla fine, e i tratti che si toccano si uniscono
    expect(fasceDaMinuti(60, [{ oraInizio: '08:00', oraFine: '12:00' }, { oraInizio: '13:00', oraFine: '23:59' }])).toEqual([{ oraInizio: '12:00', oraFine: '13:00' }]);
  });
});

describe('maschera', () => {
  it('solo HR; periodo valido, fino al mese in corso, al massimo 36 mesi', async () => {
    expect((await mario.chiama('GET', `/api/timesheet/${idMario}/maschera?da=2026-11&a=2026-11`)).stato).toBe(403);
    expect((await mario.chiama('POST', `/api/timesheet/${idMario}/importa/anteprima`, undefined, { grezzo: Buffer.from('x') })).stato).toBe(403);
    expect((await admin.chiama('GET', `/api/timesheet/${idMario}/maschera?da=2026-11&a=2026-10`)).stato).toBe(400);
    expect((await admin.chiama('GET', `/api/timesheet/${idMario}/maschera?da=2026-11&a=2026-12`)).stato).toBe(400);
    expect((await admin.chiama('GET', `/api/timesheet/${idMario}/maschera?da=2023-01&a=2026-11`)).stato).toBe(400);
    expect((await admin.chiama('GET', `/api/timesheet/99999/maschera?da=2026-11&a=2026-11`)).stato).toBe(404);
  });

  it('un foglio per mese già compilato, più Tariffe, Progetti e Istruzioni', async () => {
    const libro = await maschera('2026-09', '2026-11');
    expect(libro.worksheets.map((w) => w.name)).toEqual(['Istruzioni', '2026-09', '2026-10', '2026-11', 'Tariffe', 'Progetti']);
    const nov = libro.getWorksheet('2026-11')!;
    expect(String(nov.getCell('B2').value)).toMatch(/\(IND-0001\)$/);
    // le ore dei progetti sono quelle registrate in Copilota
    const giorno = await giornoConPrg1();
    const sulPrg1 = (await fasceDi(giorno)).filter((f) => f.progettoId === prg1);
    expect(Math.round(Number(nov.getCell(riga(nov, 'PRG-001'), colonna(nov, giorno)).value) * 60)).toBe(minuti(sulPrg1));
    // la riga 2 dice come verrà importato il mese
    const nota = (f: ExcelJS.Worksheet) => Array.from({ length: f.columnCount }, (_, i) => String(f.getCell(2, i + 1).value ?? '')).join(' | ');
    expect(nota(nov)).toMatch(/gestito da Copilota/);
    expect(nota(libro.getWorksheet('2026-09')!)).toMatch(/prima di Copilota/);
    const progetti = libro.getWorksheet('Progetti')!;
    expect(progetti.getColumn(1).values).toContain('PRG-002');
  });

  it('PRES calcolata e bloccata; celle gialle sbloccate con la convalida delle ore da contratto; giorni futuri bloccati', async () => {
    const libro = await maschera('2026-09', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    // sheetProtection c'è in ExcelJS ma non nei suoi tipi
    expect((nov as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet).toBe(true);
    expect(Number(nov.getCell('C6').value)).toBe(8);
    const pres = nov.getCell(riga(nov, 'PRES'), colonna(nov, '2026-11-20'));
    expect((pres.value as ExcelJS.CellFormulaValue).formula).toMatch(/^MAX\(0,\$C\$6-SUM\(/);
    expect(pres.protection?.locked).not.toBe(false);
    // un giorno passato si scrive, con la convalida: somma della colonna (progetti e assenze) ≤ C6. Basta questa per
    // la regola «un giorno di ferie non prende ore lavorate» (ferie di tutto il giorno = C6, ogni ora in più la supera),
    // mentre un permesso lascia le ore fino a C6 meno il permesso
    const rFerie = riga(nov, 'ASS-01');
    const scrivibile = nov.getCell(riga(nov, 'PRG-001'), colonna(nov, '2026-11-20'));
    const l = scrivibile.address.replace(/\d+$/, '');
    expect(scrivibile.protection?.locked).toBe(false);
    expect(scrivibile.dataValidation).toMatchObject({ type: 'custom', showErrorMessage: true });
    expect(scrivibile.dataValidation.formulae?.[0]).toMatch(new RegExp(`^SUM\\(${l}\\$7:${l}\\$\\d+\\)\\+SUM\\(${l}\\$\\d+:${l}\\$\\d+\\)<=\\$C\\$6$`));
    expect(scrivibile.dataValidation.error).toMatch(/un giorno di ferie non prende ore lavorate, un permesso sì/);
    // dopo oggi (23/11) nei mesi gestiti da Copilota: ore bloccate
    expect(nov.getCell(riga(nov, 'PRG-001'), colonna(nov, '2026-11-24')).protection?.locked).not.toBe(false);
    // ferie e permessi: si scrivono anche nei giorni futuri del mese (le ferie si programmano), con la stessa
    // convalida della colonna (ferie + ore del giorno ≤ C6)
    const ferie = nov.getCell(rFerie, colonna(nov, '2026-11-20'));
    expect(ferie.protection?.locked).toBe(false);
    expect(ferie.dataValidation.formulae?.[0]).toBe(scrivibile.dataValidation.formulae?.[0]);
    expect(nov.getCell(rFerie, colonna(nov, '2026-11-25')).protection?.locked).toBe(false);
    // malattia (ASS-02) e infortunio (ASS-03) dal 12/12/2026 sera: gialle anche loro, con la giornata intera (0 o C6)
    for (const codice of ['ASS-02', 'ASS-03']) {
      const cella = nov.getCell(riga(nov, codice), colonna(nov, '2026-11-20'));
      expect(cella.protection?.locked).toBe(false);
      expect(cella.dataValidation.formulae?.[0]).toBe(`AND(${scrivibile.dataValidation.formulae?.[0]},OR(N(${cella.address})=0,N(${cella.address})=$C$6))`);
      expect(cella.dataValidation.error).toMatch(/valgono la giornata intera/);
    }
    expect(riga(nov, 'ASS-03')).toBe(riga(nov, 'ASS-02') + 1);
    // celle rosse (formattazione condizionale) quando un giorno ha ore sui progetti e anche ferie o permessi e insieme
    // vanno oltre C6 (ferie di tutto il giorno con ore, o permesso troppo lungo)
    const condizionali = (nov as unknown as { conditionalFormattings: { ref: string; rules: { formulae?: string[] }[] }[] }).conditionalFormattings;
    const regole = condizionali.map((x) => [x.ref, x.rules[0].formulae?.[0]]);
    const oltre = 'SUM\\([A-Z]+\\$7:[A-Z]+\\$\\d+\\)\\+SUM\\([A-Z]+\\$\\d+:[A-Z]+\\$\\d+\\)>\\$C\\$6';
    expect(regole).toContainEqual([expect.stringMatching(/^[A-Z]+7:[A-Z]+\d+$/), expect.stringMatching(new RegExp(`^AND\\(N\\([A-Z]+7\\)>0,N\\([A-Z]+\\$${rFerie}\\)>0,${oltre}\\)$`))]);
    expect(regole).toContainEqual([expect.stringMatching(new RegExp(`^[A-Z]+${rFerie}:[A-Z]+${rFerie}$`)), expect.stringMatching(new RegExp(`^AND\\(N\\([A-Z]+\\d+\\)>0,SUM\\([A-Z]+\\$7:[A-Z]+\\$\\d+\\)>0,${oltre}\\)$`))]);
    // nel mese da inserire a mano le assenze e la tariffa della riga si scrivono
    const set = libro.getWorksheet('2026-09')!;
    expect(set.getCell(riga(set, 'ASS-01'), colonna(set, '2026-09-01')).protection?.locked).toBe(false);
    expect(set.getCell(riga(set, 'ASS-01'), 3).protection?.locked).toBe(false);
  });

  it('rimandata così com\'è non cambia nulla (cella vuota = dato com\'è)', async () => {
    const r = await anteprima(await maschera('2026-09', '2026-11'));
    expect(r.stato).toBe(200);
    expect(r.corpo.riepilogo.errori).toBe(0);
    expect(r.corpo.importabile).toBe(false);
    expect(r.corpo.erroreFile).toMatch(/non ha differenze/);
  });
});

describe('mesi gestiti da Copilota: ore in calendario', () => {
  it('le ore del file diventano fasce dalle 08:00; uno 0 toglie il progetto dal giorno', async () => {
    const giorno = await giornoConPrg1();
    const libro = await maschera('2026-11', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    scrivi(nov, 'PRG-001', giorno, 0);
    scrivi(nov, 'PRG-003', giorno, 8);
    scrivi(nov, 'PRES', giorno, '7,5'); // la riga PRES non si importa: solo un avviso
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.importabile).toBe(true);
    const mese = a.corpo.mesi[0];
    expect(mese.modo).toBe('calendario');
    const nuovo = mese.ore.find((o: { codice: string }) => o.codice === 'PRG-003');
    expect(nuovo).toMatchObject({ dopo: 480, fasce: '8–12 · 13–17' });
    expect(mese.presenze).toEqual([]);
    expect(mese.avvisi.join(' ')).toMatch(/\(PRES\): sono le ore giornaliere da contratto .*il valore diverso del foglio non si importa/);

    const c = await conferma(libro);
    expect(c.stato).toBe(200);
    const fasce = await fasceDi(giorno);
    expect(fasce.map((f) => [f.progettoId, f.oraInizio, f.oraFine, f.origine])).toEqual([
      [prg3, '08:00', '12:00', 'IMPORT_EXCEL'],
      [prg3, '13:00', '17:00', 'IMPORT_EXCEL'],
    ]);
    expect(await db.prisma.presenzaCartellino.count()).toBe(0);
  });

  it('le regole delle ore valgono: ore da contratto, giorni futuri, progetto non assegnato; nulla si salva', async () => {
    const giorno = await giornoConPrg1();
    const prima = await db.prisma.registrazioneOraria.count({ where: { dipendenteId: idMario } });
    const libro = await maschera('2026-11', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    scrivi(nov, 'PRG-003', giorno, 9); // 9 ore: oltre le 8 del contratto da 40 settimanali
    scrivi(nov, 'PRG-001', '2026-11-25', 4); // dopo oggi (23/11)
    // Mario non è assegnato a PRG-002: in un altro giorno, liberato dagli altri progetti per restare entro le
    // ore da contratto (se no il massimo del giorno si fermerebbe prima della regola)
    const altro = await giornoConPrg1([giorno]);
    scrivi(nov, 'PRG-001', altro, 0);
    scrivi(nov, 'PRG-003', altro, 0);
    const vuota = rigaVuota(nov);
    nov.getCell(vuota, 1).value = 'PRG-002';
    nov.getCell(vuota, colonna(nov, altro)).value = 2;
    const a = await anteprima(libro);
    const errori: string[] = a.corpo.mesi[0].errori;
    expect(errori.some((e) => /i progetti insieme arrivano al massimo a 8:00 ore \(ore da contratto\)/.test(e))).toBe(true);
    expect(errori.some((e) => /giorni futuri/.test(e))).toBe(true);
    expect(errori.some((e) => /non è assegnato al progetto PRG-002/.test(e))).toBe(true);
    expect(errori.every((e) => /^Foglio 2026-11, cella [A-Z]+\d+/.test(e))).toBe(true);
    expect(a.corpo.importabile).toBe(false);
    const c = await conferma(libro);
    expect(c.stato).toBe(400);
    expect(await db.prisma.registrazioneOraria.count({ where: { dipendenteId: idMario } })).toBe(prima);
  });

  it('tariffa della riga e PRES non si importano: solo un avviso', async () => {
    // (fino al 12/12/2026 sera anche la malattia ASS-02 era solo un avviso: ora si importa, vedi «malattia e infortunio»)
    const libro = await maschera('2026-11', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    nov.getCell(riga(nov, 'PRG-001'), 3).value = 99;
    scrivi(nov, 'PRES', '2026-11-04', 7.5);
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.mesi[0].avvisi.join(' ')).toMatch(/foglio Tariffe/);
    expect(a.corpo.mesi[0].avvisi.join(' ')).toMatch(/\(PRES\)/);
    expect(a.corpo.mesi[0].presenze).toEqual([]);
  });
});

describe('mesi gestiti da Copilota: ferie e permessi, o ore lavorate o ferie (12/12/2026 sera)', () => {
  const assenzeDel = (data: string) => db.prisma.assenza.findMany({ where: { dipendenteId: idMario, dataInizio: { lte: data }, dataFine: { gte: data } } });

  it('la riga ASS-01 diventa assenze approvate: ore tolte e ferie nello stesso file, anche un giorno futuro del mese', async () => {
    const giorno = await giornoConPrg1();
    const libro = await maschera('2026-11', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    scrivi(nov, 'PRG-001', giorno, 0);
    scrivi(nov, 'PRG-003', giorno, 0);
    scrivi(nov, 'ASS-01', giorno, 8);
    scrivi(nov, 'ASS-01', '2026-11-25', '3:30'); // permesso programmato
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.riepilogo.assenze).toBe(2);
    expect(a.corpo.mesi[0].assenze).toEqual([
      { voce: 'FERIE_PERMESSI', data: giorno, prima: 0, dopo: 480 },
      { voce: 'FERIE_PERMESSI', data: '2026-11-25', prima: 0, dopo: 210 },
    ]);
    expect(a.corpo.conferma).toBeNull(); // niente malattia né infortunio: nessuna password
    expect(a.corpo.importabile).toBe(true);
    const c = await conferma(libro);
    expect(c.stato).toBe(200);
    expect(c.corpo).toMatchObject({ assenze: 2 });
    expect(c.corpo.fileDaTogliere).toBeUndefined();
    expect(await fasceDi(giorno)).toEqual([]);
    expect(await assenzeDel(giorno)).toMatchObject([{ tipo: 'FERIE', stato: 'APPROVATA', dataInizio: giorno, dataFine: giorno, noteHr: NOTA_IMPORT_EXCEL }]);
    expect(await assenzeDel('2026-11-25')).toMatchObject([{ tipo: 'PERMESSO', stato: 'APPROVATA', minutiPermesso: 210 }]);
  });

  it('ore e ferie nello stesso giorno scritte nel file: errore, cella in rosso «R<riga>.<data>» e foglio per l\'anteprima', async () => {
    // il giorno di ferie scritto nel file del test prima
    const giornoFerie = (await db.prisma.assenza.findFirstOrThrow({ where: { dipendenteId: idMario, tipo: 'FERIE', noteHr: NOTA_IMPORT_EXCEL } })).dataInizio;
    const lavorato = await giornoConPrg1([giornoFerie]);
    const libro = await maschera('2026-11', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    scrivi(nov, 'PRG-003', giornoFerie, 2); // ore in un giorno di ferie
    scrivi(nov, 'ASS-01', lavorato, 8); // ferie di tutto il giorno in un giorno lavorato
    const fascePrima = await db.prisma.registrazioneOraria.count();
    const a = await anteprima(libro);
    const m = a.corpo.mesi[0];
    expect(a.corpo.riepilogo.errori).toBe(2);
    expect(a.corpo.importabile).toBe(false);
    const rFerie = riga(nov, 'ASS-01');
    const rPrg3 = riga(nov, 'PRG-003');
    expect(m.erroriCelle[`R${rPrg3}.${giornoFerie}`]).toMatch(/è un giorno di ferie: niente ore lavorate nello stesso giorno/);
    expect(m.erroriCelle[`R${rFerie}.${lavorato}`]).toMatch(/ore lavorate sui progetti: un giorno di ferie non prende ore lavorate/);
    expect(m.errori.every((e: string) => /^Foglio 2026-11, cella [A-Z]+\d+/.test(e))).toBe(true);
    expect(m.assenze).toEqual([]); // le ferie del giorno lavorato non compaiono fra quelle che diventano assenze
    // il foglio come è stato letto: lettere delle colonne di Excel, righe dei progetti e delle assenze
    expect(m.griglia.giorni.find((g: { data: string }) => g.data === lavorato).colonna).toBe(nov.getCell(rFerie, colonna(nov, lavorato)).address.replace(/\d+$/, ''));
    expect(m.griglia.righe.map((r: { riga: number }) => r.riga)).toEqual(expect.arrayContaining([rPrg3, rFerie]));
    expect(m.griglia.righe.find((r: { riga: number }) => r.riga === rFerie).minuti[lavorato]).toBe(480);
    expect((await conferma(libro)).stato).toBe(400);
    expect(await db.prisma.registrazioneOraria.count()).toBe(fascePrima);
  });

  it('già così in Copilota (ferie approvate in un giorno lavorato): solo un avviso, celle segnalate, il resto si importa', async () => {
    const giorno = await giornoConPrg1();
    // scritte direttamente nel database: dalle rotte non si potrebbe (sono i dati di prima della regola)
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'FERIE', dataInizio: giorno, dataFine: giorno, stato: 'APPROVATA' } });
    const altro = await giornoConPrg1([giorno]);
    const libro = await maschera('2026-11', '2026-11');
    const nov = libro.getWorksheet('2026-11')!;
    scrivi(nov, 'PRG-003', altro, 1); // un cambio qualsiasi, perché il file sia da importare
    scrivi(nov, 'PRG-001', altro, 0);
    const a = await anteprima(libro);
    const m = a.corpo.mesi[0];
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.importabile).toBe(true);
    expect(m.avvisi.join(' ')).toMatch(/ed è un giorno di ferie.*è già così in Copilota/);
    expect(Object.keys(m.erroriCelle)).toEqual([]);
    expect(m.avvisiCelle[`R${riga(nov, 'PRG-001')}.${giorno}`]).toMatch(/già così/);
    expect(m.avvisiCelle[`R${riga(nov, 'ASS-01')}.${giorno}`]).toMatch(/già così/);
    expect(m.griglia).toBeDefined();
    expect((await conferma(libro)).stato).toBe(200);
  });
});

describe('mesi di prima di Copilota: inseriti a mano', () => {
  it('un mese vuoto diventa «inserito a mano» con progetti, progetti fuori da Copilota, assenze e tariffa', async () => {
    const libro = await maschera('2025-06', '2025-06');
    const giu = libro.getWorksheet('2025-06')!;
    // a giugno 2025 PRG-001 non era ancora aperto (nel seed comincia nel 2026): non ha una riga, si scrive in una vuota
    const r1 = rigaVuota(giu);
    giu.getCell(r1, 1).value = 'PRG-001';
    for (const d of ['2025-06-03', '2025-06-04']) scrivi(giu, 'PRG-001', d, 6);
    const vuota = rigaVuota(giu);
    giu.getCell(vuota, 1).value = 'OLD-9';
    giu.getCell(vuota, 2).value = 'Cantiere vecchio';
    giu.getCell(vuota, 3).value = 30;
    giu.getCell(vuota, colonna(giu, '2025-06-03')).value = '2';
    giu.getCell(vuota, colonna(giu, '2025-06-04')).value = '2:00';
    scrivi(giu, 'ASS-01', '2025-06-05', 8);
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.mesi[0]).toMatchObject({ modo: 'storico', nuovoStorico: true });
    expect(a.corpo.mesi[0].righe.map((r: { codice: string; dopo: number }) => [r.codice, r.dopo])).toEqual(
      expect.arrayContaining([['PRG-001', 720], ['OLD-9', 240], ['ASS-01', 480]]),
    );
    expect((await conferma(libro)).stato).toBe(200);

    const t = await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2025-06`);
    expect(t.corpo.mese.origine).toBe('storico');
    // PRES = ore da contratto: 21 giorni feriali (le festività del 2025 non sono nel database di prova) meno le ferie del 5
    expect(t.corpo.mese.totali).toMatchObject({ presenze: 20 * 480, progetti: 960, quadratura: 20 * 480 - 960, assenze: 480 });
    const old = t.corpo.mese.progetti.find((r: { codice: string }) => r.codice === 'OLD-9');
    expect(old).toMatchObject({ progettoId: null, descrizione: 'Cantiere vecchio', tariffaCent: 3000, origineTariffa: 'riga', totaleMinuti: 240 });
    // le righe del progetto assegnato senza ore non entrano nel mese a mano
    expect(t.corpo.mese.progetti.map((r: { codice: string }) => r.codice).sort()).toEqual(['OLD-9', 'PRG-001']);
  });

  it('poi si corregge cella per cella: il resto del mese resta com\'è', async () => {
    const libro = await maschera('2025-06', '2025-06');
    const giu = libro.getWorksheet('2025-06')!;
    // si cancellano tutte le altre celle: vuote = invariate (risposta 3b)
    for (const codice of ['PRES', 'PRG-001', 'OLD-9', 'ASS-01']) {
      const r = riga(giu, codice);
      for (let c = 3; c < colonna(giu, '2025-06-30') + 1; c++) giu.getCell(r, c).value = null;
    }
    scrivi(giu, 'PRG-001', '2025-06-04', 5);
    const a = await anteprima(libro);
    expect(a.corpo.mesi[0]).toMatchObject({ modo: 'storico', nuovoStorico: false });
    expect(a.corpo.mesi[0].righe).toEqual([expect.objectContaining({ codice: 'PRG-001', prima: 720, dopo: 660, giorni: 1 })]);
    expect((await conferma(libro)).stato).toBe(200);
    const t = await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2025-06`);
    expect(t.corpo.mese.totali).toMatchObject({ presenze: 20 * 480, progetti: 900, assenze: 480 });
    expect(t.corpo.mese.progetti.find((r: { codice: string }) => r.codice === 'OLD-9').tariffaCent).toBe(3000);
  });

  it('tariffa della riga: per i progetti di Copilota solo avviso, su una riga senza ore non conta', async () => {
    const libro = await maschera('2025-10', '2025-10');
    const ott = libro.getWorksheet('2025-10')!;
    const r1 = rigaVuota(ott);
    ott.getCell(r1, 1).value = 'PRG-001';
    ott.getCell(r1, 3).value = 50;
    ott.getCell(r1, colonna(ott, '2025-10-01')).value = 4;
    ott.getCell(riga(ott, 'ASS-02'), 3).value = 99; // nessuna ora di malattia: la tariffa non serve a nulla
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.mesi[0].avvisi.join(' ')).toMatch(/si cambia nel foglio Tariffe/);
    expect(a.corpo.mesi[0].righe).toEqual([expect.objectContaining({ codice: 'PRG-001', dopo: 240, tariffaDopo: 2780 })]);
    // solo una tariffa su una riga vuota: nessun mese a mano nuovo
    const vuoto = await maschera('2025-11', '2025-11');
    vuoto.getWorksheet('2025-11')!.getCell(riga(vuoto.getWorksheet('2025-11')!, 'ASS-01'), 3).value = 12;
    expect((await anteprima(vuoto)).corpo.erroreFile).toMatch(/non ha differenze/);
  });

  it('un progetto che in Copilota non c\'è vuole il nome', async () => {
    const libro = await maschera('2025-07', '2025-07');
    const lug = libro.getWorksheet('2025-07')!;
    const vuota = rigaVuota(lug);
    lug.getCell(vuota, 1).value = 'XYZ-1';
    lug.getCell(vuota, colonna(lug, '2025-07-01')).value = 4;
    const a = await anteprima(libro);
    expect(a.corpo.mesi[0].errori.join(' ')).toMatch(/scrivi anche il nome in colonna B/);
  });
});

describe('tariffe, mesi chiusi, altri casi', () => {
  it('foglio Tariffe: i progetti scritti prendono i periodi del foglio; sovrapposizioni con la riga', async () => {
    await db.prisma.tariffaProgetto.create({ data: { dipendenteId: idMario, progettoId: prg3, dalMese: '2026-01', alMese: null, tariffaCent: 3500 } });
    const libro = await maschera('2026-11', '2026-11');
    const tar = libro.getWorksheet('Tariffe')!;
    expect(tar.getCell('A2').value).toBe('PRG-003');
    tar.getRow(3).values = ['PRG-001', '', '01/2026', '06/2026', 40];
    tar.getRow(4).values = ['PRG-001', '', '2026-05', null, '45,50'];
    const errato = await anteprima(libro);
    expect(errato.corpo.errori.join(' ')).toMatch(/Foglio Tariffe, riga 4: Si sovrappone/);
    tar.getRow(4).values = ['PRG-001', '', '2026-07', null, '45,50'];
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.tariffe).toEqual([expect.objectContaining({ codice: 'PRG-001', prima: [], dopo: [`da gennaio 2026 a giugno 2026: ${formattaEuro(4000)}/h`, `da luglio 2026, in corso: ${formattaEuro(4550)}/h`] })]);
    expect((await conferma(libro)).stato).toBe(200);
    const tariffe = await db.prisma.tariffaProgetto.findMany({ where: { dipendenteId: idMario }, orderBy: [{ progettoId: 'asc' }, { dalMese: 'asc' }] });
    expect(tariffe.map((t) => [t.progettoId, t.dalMese, t.alMese, t.tariffaCent])).toEqual([
      [prg1, '2026-01', '2026-06', 4000],
      [prg1, '2026-07', null, 4550],
      [prg3, '2026-01', null, 3500], // non scritto nel foglio con periodi diversi: resta com'era
    ]);
  });

  it('un mese chiuso non si tocca: avviso, e il resto del file si importa', async () => {
    await db.prisma.meseChiuso.create({ data: { mese: '2025-08', chiusoDa: 'prova' } });
    const libro = await maschera('2025-08', '2025-09');
    for (const [mese, data] of [['2025-08', '2025-08-04'], ['2025-09', '2025-09-01']]) {
      const f = libro.getWorksheet(mese)!;
      const vuota = rigaVuota(f);
      f.getCell(vuota, 1).value = 'OLD-8';
      f.getCell(vuota, 2).value = 'Cantiere di fine estate';
      f.getCell(vuota, colonna(f, data)).value = 4;
    }
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.mesi[0]).toMatchObject({ mese: '2025-08', chiuso: true, righe: [] });
    expect(a.corpo.mesi[0].avvisi[0]).toMatch(/è chiuso/);
    expect((await conferma(libro)).stato).toBe(200);
    const mesi = await db.prisma.meseStorico.findMany({ where: { dipendenteId: idMario, mese: { in: ['2025-08', '2025-09'] } } });
    expect(mesi.map((x) => x.mese)).toEqual(['2025-09']);
  });

  it('il foglio di un altro dipendente e un file che non è Excel si fermano', async () => {
    const r = await anteprima(await maschera('2026-11', '2026-11'), idBianchi);
    expect(r.corpo.errori.join(' ')).toMatch(/non di questo dipendente/);
    expect(r.corpo.importabile).toBe(false);
    const x = await admin.chiama('POST', `/api/timesheet/${idMario}/importa/anteprima`, undefined, { grezzo: Buffer.from('non sono un excel') });
    expect(x.corpo.erroreFile).toMatch(/non è un Excel/);
  });

  it('si reimporta anche il foglio «Timesheet Mensile» di Scarica Excel', async () => {
    const r = await admin.chiama('GET', `/api/timesheet/${idMario}/excel?mese=2026-11`);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    const ts = libro.getWorksheet('Timesheet Mensile')!;
    const giorno = await giornoConPrg1();
    scrivi(ts, 'PRG-001', giorno, 0); // togliere ore va sempre bene
    scrivi(ts, 'PRES', '2026-11-10', 7.25); // non si importa
    const a = await anteprima(libro);
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.mesi).toHaveLength(1);
    expect(a.corpo.mesi[0]).toMatchObject({ foglio: 'Timesheet Mensile', mese: '2026-11', presenze: [], ore: [expect.objectContaining({ codice: 'PRG-001', data: giorno, dopo: 0 })] });
    expect(a.corpo.mesi[0].avvisi.join(' ')).toMatch(/\(PRES\)/);
    expect((await conferma(libro)).stato).toBe(200);
    expect((await fasceDi(giorno)).some((f) => f.progettoId === prg1)).toBe(false);
  });
});
