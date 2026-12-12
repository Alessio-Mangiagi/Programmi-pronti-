// "><(((º> sabusabu <º)))><"
/**
 * Malattia e infortunio scritti dal timesheet con la convalida di HR (12/12/2026 sera, richiesta «nei dipendenti
 * malattie e infortuni devono poter essere inseriti dal timesheet ma alla chiusura chiedi la convalida con la password
 * del hr che sta lavorando in quel momento», risposte 1c 2a 3a 4b).
 * Dati del seed: oggi è il 23/11/2026, Mario Rossi (IND-0001, 40 ore settimanali = 8:00 al giorno) ha ore da ottobre.
 * Si controlla:
 * - griglia (PUT /api/timesheet/:id/ore): celle «M.<data>» e «I.<data>» a giornata intera; senza password 428 con i
 *   periodi nuovi e nulla salvato; password sbagliata 400 (passwordHr) e registro NEGATO; giusta → assenze approvate
 *   con il protocollo dei periodi nuovi, giorni consecutivi in un periodo solo, registro OK senza la password;
 * - regole: giornata intera (0 o ore da contratto), niente ore lavorate né altre assenze nello stesso giorno, un giorno
 *   spostato da malattia a infortunio nello stesso salvataggio, un periodo diviso tiene il protocollo nei pezzi;
 * - l'infortunio ha la sua riga ASS-03 nel mese e conta a parte negli estratti;
 * - import della maschera (ASS-02/ASS-03): l'anteprima dice cosa convalidare, la conferma vuole X-Convalida-Hr.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { costruisciEstratto } from '../../comune/estratto-mese';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { NOTA_IMPORT_EXCEL, NOTA_TIMESHEET } from '../servizi/timesheet-assenze';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
let idAdmin: number;
let prg3: number;
const PASSWORD = CREDENZIALI_DEMO.admin.password;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, PASSWORD);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } })).id;
  idAdmin = (await db.prisma.utente.findUniqueOrThrow({ where: { username: CREDENZIALI_DEMO.admin.username } })).id;
  prg3 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-003' } })).id;
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const salva = (corpo: unknown, chi = admin) => chi.chiama('PUT', `/api/timesheet/${idMario}/ore`, corpo);
const assenzeDi = (da: string, a: string) =>
  db.prisma.assenza.findMany({ where: { dipendenteId: idMario, dataInizio: { lte: a }, dataFine: { gte: da } }, orderBy: [{ dataInizio: 'asc' }, { id: 'asc' }] });
/** Giorni senza ore e senza assenze, per partire puliti (i dati di esempio ne hanno). */
async function pulisci(da: string, a: string) {
  await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: idMario, data: { gte: da, lte: a } } });
  await db.prisma.assenza.deleteMany({ where: { dipendenteId: idMario, dataInizio: { lte: a }, dataFine: { gte: da } } });
}
const convalide = () => db.prisma.registroAttivita.findMany({ where: { azione: 'Convalida HR con password' }, orderBy: { id: 'asc' } });

describe('griglia: malattia e infortunio con la password di HR', () => {
  it('senza password 428 con i periodi; sbagliata 400; giusta → assenze approvate con protocollo e registro', async () => {
    await pulisci('2026-11-02', '2026-11-06');
    const corpo = {
      mese: '2026-11',
      assenze: [
        { voce: 'MALATTIA', data: '2026-11-02', minuti: 480 },
        { voce: 'MALATTIA', data: '2026-11-03', minuti: 480 },
        { voce: 'INFORTUNIO', data: '2026-11-05', minuti: 480 },
      ],
    };
    const prima = await db.prisma.assenza.count();
    const senza = await salva(corpo);
    expect(senza.stato).toBe(428);
    expect(senza.corpo).toMatchObject({ serveConvalida: true, errore: 'Per convalidare serve la tua password di HR' });
    expect(senza.corpo.conferma.periodi).toEqual([
      { chiave: 'MALATTIA.2026-11-02', tipo: 'MALATTIA', dataInizio: '2026-11-02', dataFine: '2026-11-03' },
      { chiave: 'INFORTUNIO.2026-11-05', tipo: 'INFORTUNIO', dataInizio: '2026-11-05', dataFine: '2026-11-05' },
    ]);
    expect(senza.corpo.conferma.cambi).toHaveLength(3);
    expect(await db.prisma.assenza.count()).toBe(prima);

    const sbagliata = await salva({ ...corpo, convalida: { password: 'non-è-lei' } });
    expect(sbagliata.stato).toBe(400);
    expect(sbagliata.corpo.campi).toEqual({ passwordHr: 'Password non corretta' });
    expect(await db.prisma.assenza.count()).toBe(prima);

    const giusta = await salva({ ...corpo, convalida: { password: PASSWORD, protocolli: { 'INFORTUNIO.2026-11-05': 'INAIL-2026/15', 'MALATTIA.2026-11-02': '' } } });
    expect(giusta.stato).toBe(200);
    expect(giusta.corpo).toMatchObject({ assenze: 3 });
    const [malattia, infortunio] = await assenzeDi('2026-11-02', '2026-11-06');
    expect(malattia).toMatchObject({ tipo: 'MALATTIA', dataInizio: '2026-11-02', dataFine: '2026-11-03', stato: 'APPROVATA', protocolloCertificato: null, noteHr: NOTA_TIMESHEET, decisoDaId: idAdmin });
    expect(infortunio).toMatchObject({ tipo: 'INFORTUNIO', dataInizio: '2026-11-05', dataFine: '2026-11-05', stato: 'APPROVATA', protocolloCertificato: 'INAIL-2026/15' });
    const registro = await convalide();
    expect(registro.map((r) => r.esito)).toEqual(['NEGATO', 'OK']);
    expect(registro[1].dettaglio).toMatch(/^Timesheet 2026-11: malattia e infortunio di Rossi Mario \(IND-0001\), 3 giorni cambiati$/);
    expect(JSON.stringify(registro)).not.toContain(PASSWORD);

    // il mese: ASS-02 malattia e ASS-03 infortunio, PRES a zero in quei giorni
    const m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(m.assenze.map((r: { codice: string; descrizione: string }) => `${r.codice} ${r.descrizione}`)).toEqual(['ASS-01 Ferie e permessi (retribuiti)', 'ASS-02 Malattia', 'ASS-03 Infortunio']);
    expect(m.assenze[1].minuti).toMatchObject({ '2026-11-02': 480, '2026-11-03': 480 });
    expect(m.assenze[2].minuti).toEqual({ '2026-11-05': 480 });
    expect(m.presenze['2026-11-05']).toBeUndefined();

    // un valore uguale a quello salvato non chiede di nuovo la password
    expect((await salva({ mese: '2026-11', assenze: [{ voce: 'MALATTIA', data: '2026-11-02', minuti: 480 }] })).stato).toBe(200);
  });

  it('regole: giornata intera, niente ore né altre assenze nello stesso giorno; errori sulle celle «M.» e «I.»', async () => {
    await pulisci('2026-11-09', '2026-11-13');
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'FERIE', dataInizio: '2026-11-11', dataFine: '2026-11-11', stato: 'APPROVATA' } });
    expect((await salva({ mese: '2026-11', ore: [{ progettoId: prg3, data: '2026-11-10', minuti: 120 }] })).stato).toBe(200);
    const r = await salva({
      mese: '2026-11',
      assenze: [
        { voce: 'MALATTIA', data: '2026-11-09', minuti: 240 }, // non a giornata intera
        { voce: 'MALATTIA', data: '2026-11-10', minuti: 480 }, // giorno con ore lavorate
        { voce: 'INFORTUNIO', data: '2026-11-11', minuti: 480 }, // giorno di ferie
        { voce: 'MALATTIA', data: '2026-11-12', minuti: 480 },
        { voce: 'INFORTUNIO', data: '2026-11-12', minuti: 480 }, // due righe lo stesso giorno
      ],
      convalida: { password: PASSWORD },
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.campi['M.2026-11-09']).toMatch(/vale la giornata intera, scrivi 8:00/);
    expect(r.corpo.campi['I.2026-11-11']).toMatch(/ha già ferie o un permesso/);
    expect(r.corpo.campi['M.2026-11-12']).toMatch(/risulta in infortunio/);
    expect(r.corpo.campi['I.2026-11-12']).toMatch(/risulta in malattia/);
    // senza gli altri errori: la malattia su un giorno con ore lavorate
    const conOre = await salva({ mese: '2026-11', assenze: [{ voce: 'MALATTIA', data: '2026-11-10', minuti: 480 }], convalida: { password: PASSWORD } });
    expect(conOre.stato).toBe(400);
    expect(conOre.corpo.campi['M.2026-11-10']).toMatch(/un giorno di malattia non prende ore lavorate/);
    // togliere le ore e mettere la malattia nello stesso salvataggio si può
    const scambio = await salva({ mese: '2026-11', ore: [{ progettoId: prg3, data: '2026-11-10', minuti: 0 }], assenze: [{ voce: 'MALATTIA', data: '2026-11-10', minuti: 480 }], convalida: { password: PASSWORD } });
    expect(scambio.stato).toBe(200);
    expect(await assenzeDi('2026-11-10', '2026-11-10')).toMatchObject([{ tipo: 'MALATTIA' }]);
    // ore su un giorno di malattia: no
    const ore = await salva({ mese: '2026-11', ore: [{ progettoId: prg3, data: '2026-11-10', minuti: 60 }] });
    expect(ore.stato).toBe(400);
  });

  it('periodo diviso: i pezzi tengono il protocollo e non lo richiedono; un giorno passa da malattia a infortunio', async () => {
    await pulisci('2026-11-16', '2026-11-20');
    const lunga = await db.prisma.assenza.create({
      data: { dipendenteId: idMario, tipo: 'MALATTIA', dataInizio: '2026-11-16', dataFine: '2026-11-20', stato: 'APPROVATA', protocolloCertificato: 'PROT-16' },
    });
    const corpo = {
      mese: '2026-11',
      assenze: [
        { voce: 'MALATTIA', data: '2026-11-18', minuti: 0 },
        { voce: 'INFORTUNIO', data: '2026-11-18', minuti: 480 },
      ],
    };
    const senza = await salva(corpo);
    expect(senza.stato).toBe(428);
    // solo il periodo davvero nuovo (l'infortunio del 18): i pezzi della malattia tengono il protocollo di prima
    expect(senza.corpo.conferma.periodi).toEqual([{ chiave: 'INFORTUNIO.2026-11-18', tipo: 'INFORTUNIO', dataInizio: '2026-11-18', dataFine: '2026-11-18' }]);
    expect((await salva({ ...corpo, convalida: { password: PASSWORD } })).stato).toBe(200);
    const dopo = await assenzeDi('2026-11-16', '2026-11-20');
    expect(dopo.map((a) => [a.tipo, a.dataInizio, a.dataFine, a.protocolloCertificato])).toEqual([
      ['MALATTIA', '2026-11-16', '2026-11-17', 'PROT-16'],
      ['INFORTUNIO', '2026-11-18', '2026-11-18', null],
      ['MALATTIA', '2026-11-19', '2026-11-20', 'PROT-16'],
    ]);
    expect(dopo[0].id).toBe(lunga.id); // il primo pezzo è l'assenza di prima
  });

  it('solo HR; ferie e permessi da soli non chiedono la password', async () => {
    expect((await salva({ mese: '2026-11', assenze: [{ voce: 'MALATTIA', data: '2026-11-06', minuti: 480 }] }, mario)).stato).toBe(403);
    await pulisci('2026-11-06', '2026-11-06');
    expect((await salva({ mese: '2026-11', assenze: [{ data: '2026-11-06', minuti: 480 }] })).stato).toBe(200);
  });
});

describe('infortunio negli estratti', () => {
  it('giorni e ore a parte dalla malattia', () => {
    const e = costruisciEstratto({
      mese: '2026-11',
      dipendente: { id: 1, matricola: 'X', nome: 'A', cognome: 'B', codiceFiscale: '', email: null, oreSettimanali: 40, dataAssunzione: '2020-01-01', dataCessazione: null, costoOrarioNettoCent: null, costoOrarioLordoCent: null },
      fasce: [],
      assenze: [
        { dipendenteId: 1, tipo: 'MALATTIA', dataInizio: '2026-11-02', dataFine: '2026-11-03', minutiPermesso: null },
        { dipendenteId: 1, tipo: 'INFORTUNIO', dataInizio: '2026-11-05', dataFine: '2026-11-09', minutiPermesso: null },
      ],
      festivita: new Map(),
      progetti: new Map(),
    } as unknown as Parameters<typeof costruisciEstratto>[0]);
    // 05-09 novembre: giovedì, venerdì e lunedì lavorativi (sabato e domenica non contano)
    expect(e.totali).toMatchObject({ giorniMalattia: 2, minutiMalattia: 960, giorniInfortunio: 3, minutiInfortunio: 1440 });
  });
});

describe('import della maschera: malattia e infortunio', () => {
  const maschera = async () => {
    const r = await admin.chiama('GET', `/api/timesheet/${idMario}/maschera?da=2026-11&a=2026-11`);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    return libro;
  };
  const riga = (f: ExcelJS.Worksheet, codice: string) => {
    for (let r = 1; r <= f.rowCount; r++) if (String(f.getCell(r, 1).value ?? '') === codice) return r;
    throw new Error(codice);
  };
  const colonna = (f: ExcelJS.Worksheet, data: string) => {
    for (let c = 4; c <= f.columnCount; c++) {
      const v = f.getCell(4, c).value;
      if (v instanceof Date && v.toISOString().slice(0, 10) === data) return c;
    }
    throw new Error(data);
  };
  const buffer = async (libro: ExcelJS.Workbook) => Buffer.from(await libro.xlsx.writeBuffer());
  const conferma = async (libro: ExcelJS.Workbook, convalida?: unknown) =>
    admin.chiama('POST', `/api/timesheet/${idMario}/importa/conferma`, undefined, { grezzo: await buffer(libro), intestazioni: convalida ? { 'X-Convalida-Hr': encodeURIComponent(JSON.stringify(convalida)) } : {} });

  it('ASS-03 nella maschera; anteprima con la conferma da dare; conferma solo con X-Convalida-Hr', async () => {
    await pulisci('2026-11-19', '2026-11-20');
    const libro = await maschera();
    const nov = libro.getWorksheet('2026-11')!;
    nov.getCell(riga(nov, 'ASS-03'), colonna(nov, '2026-11-19')).value = 8;
    nov.getCell(riga(nov, 'ASS-03'), colonna(nov, '2026-11-20')).value = 8;
    const a = await admin.chiama('POST', `/api/timesheet/${idMario}/importa/anteprima`, undefined, { grezzo: await buffer(libro) });
    expect(a.corpo.riepilogo.errori).toBe(0);
    expect(a.corpo.importabile).toBe(true);
    expect(a.corpo.mesi[0].assenze).toEqual([
      { voce: 'INFORTUNIO', data: '2026-11-19', prima: 0, dopo: 480 },
      { voce: 'INFORTUNIO', data: '2026-11-20', prima: 0, dopo: 480 },
    ]);
    expect(a.corpo.conferma.periodi).toEqual([{ chiave: 'INFORTUNIO.2026-11-19', tipo: 'INFORTUNIO', dataInizio: '2026-11-19', dataFine: '2026-11-20' }]);

    expect((await conferma(libro)).stato).toBe(428);
    expect((await conferma(libro, { password: 'sbagliata' })).stato).toBe(400);
    expect(await assenzeDi('2026-11-19', '2026-11-20')).toEqual([]);
    const ok = await conferma(libro, { password: PASSWORD, protocolli: { 'INFORTUNIO.2026-11-19': 'INAIL-19' } });
    expect(ok.stato).toBe(200);
    expect(await assenzeDi('2026-11-19', '2026-11-20')).toMatchObject([{ tipo: 'INFORTUNIO', dataInizio: '2026-11-19', dataFine: '2026-11-20', protocolloCertificato: 'INAIL-19', noteHr: NOTA_IMPORT_EXCEL, stato: 'APPROVATA' }]);
  });

  it('malattia non a giornata intera nel file: errore sulla cella «R<riga>.<data>»', async () => {
    await pulisci('2026-11-17', '2026-11-17');
    const libro = await maschera();
    const nov = libro.getWorksheet('2026-11')!;
    nov.getCell(riga(nov, 'ASS-02'), colonna(nov, '2026-11-17')).value = 4;
    const a = await admin.chiama('POST', `/api/timesheet/${idMario}/importa/anteprima`, undefined, { grezzo: await buffer(libro) });
    expect(a.corpo.importabile).toBe(false);
    expect(a.corpo.conferma).toBeNull();
    expect(a.corpo.mesi[0].erroriCelle[`R${riga(nov, 'ASS-02')}.2026-11-17`]).toMatch(/vale la giornata intera/);
  });
});
