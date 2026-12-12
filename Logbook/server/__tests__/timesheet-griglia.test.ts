// "><(((º> sabusabu <º)))><"
/**
 * Ore dei progetti scritte nella griglia del timesheet (12/12/2026 sera, rotta PUT /api/timesheet/:id/ore,
 * servizi/timesheet-import.ts#analizzaOreGriglia). Richiesta: «le ore devo inserirle nei progetti e si devono
 * scalare dal computo totale. riferito sempre all'anagrafica di inserimento».
 * Dati del seed: oggi è il 23/11/2026, Mario Rossi ha ore da ottobre 2026 (primo mese di Copilota) su PRG-001 e
 * PRG-003, i suoi progetti assegnati. Si controlla:
 * - GET dice in quali mesi le celle dei progetti si scrivono (oreNeiProgetti);
 * - ore scritte → fasce in calendario dalle 08:00 con origine INTERFACCIA, 0 toglie; con tutte le ore da
 *   contratto sui progetti la quadratura del giorno scende a 0 (riga PRES = ore da contratto, dal 12/12/2026 sera);
 * - massimo del giorno (12/12/2026 sera, «rendi impossibile inserire più ore di quelle massime»): i progetti non
 *   vanno oltre la riga PRES, cioè le ore da contratto meno un permesso;
 * - regole come l'import (giorno futuro, progetto non assegnato): 400, celle segnate con le chiavi
 *   dell'interfaccia, nulla salvato;
 * - mesi a mano, di prima di Copilota, futuri e chiusi rifiutati; solo HR;
 * - ferie e permessi scritti nella griglia (12/12/2026 sera, «rendi inseribili i dati anche in ferie e permessi»,
 *   servizi/timesheet-assenze.ts): ore da contratto = ferie approvata, meno = permesso, 0 = niente; periodi di ferie
 *   divisi o cambiati sul posto, giorni consecutivi in un periodo solo; errori per cella «F.<data>» senza salvare;
 * - regola fra ore lavorate e ferie (12/12/2026 sera, «se ho inserito ore lavorate non devo poter inserire ferie o
 *   permessi», risposta 2b): ferie intere su un giorno lavorato e ore su un giorno di ferie → 400 sulle celle scritte;
 *   un permesso con le ore va bene entro le ore da contratto, oltre → 400; togliere le ore e mettere le ferie nello
 *   stesso salvataggio si può.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { durataMinuti } from '../../comune/orari';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
let prg1: number;
let prg3: number;
let nonAssegnato: number;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } })).id;
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
  prg3 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-003' } })).id;
  const assegnati = (await db.prisma.assegnazioneProgetto.findMany({ where: { dipendenteId: idMario } })).map((a) => a.progettoId);
  nonAssegnato = (await db.prisma.progetto.findFirstOrThrow({ where: { id: { notIn: assegnati }, stato: 'ATTIVO' } })).id;
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const salva = (corpo: unknown, chi = admin) => chi.chiama('PUT', `/api/timesheet/${idMario}/ore`, corpo);
const fasceDel = (data: string) => db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: idMario, data }, orderBy: { oraInizio: 'asc' } });
const minuti = (fasce: { oraInizio: string; oraFine: string }[]) => fasce.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);

/** Un giorno di novembre (passato) in cui Mario ha ore: per cambiarle senza superare il tetto. */
async function giornoConOre(escludi: string[] = []) {
  const f = await db.prisma.registrazioneOraria.findFirstOrThrow({
    where: { dipendenteId: idMario, data: { gte: '2026-11-02', lt: OGGI_PROVA, notIn: escludi } },
    orderBy: { data: 'asc' },
  });
  return f.data;
}

describe('griglia del timesheet: ore dei progetti', () => {
  it('GET: celle dei progetti scrivibili solo nei mesi gestiti da Copilota, aperti e già cominciati', async () => {
    const nov = await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`);
    expect(nov.stato).toBe(200);
    expect(nov.corpo.oreNeiProgetti).toBe(true);
    // settembre viene prima della prima ora registrata in Copilota (ottobre): si usa il mese a mano
    expect((await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-09`)).corpo.oreNeiProgetti).toBe(false);
    expect((await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-12`)).corpo.oreNeiProgetti).toBe(false);
  });

  it('ore scritte → fasce dalle 08:00 (INTERFACCIA), 0 toglie; tutte le ore da contratto sui progetti → quadratura 0', async () => {
    const data = await giornoConOre();
    // la riga PRES del giorno: ore da contratto (40 settimanali → 8) meno le assenze
    const totale = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese.presenze[data];
    expect(totale).toBeGreaterThan(0);
    // tutte le ore da contratto del giorno su PRG-003; PRG-001 a 0 (se ne aveva, le perde)
    const r = await salva({ mese: '2026-11', ore: [{ progettoId: prg1, data, minuti: 0 }, { progettoId: prg3, data, minuti: totale }] });
    expect(r.stato).toBe(200);
    expect(r.corpo.presenze).toBeUndefined();
    const dopo = await fasceDel(data);
    expect(dopo.every((f) => f.progettoId === prg3)).toBe(true);
    expect(minuti(dopo)).toBe(totale);
    expect(dopo[0].oraInizio).toBe('08:00');
    expect(dopo.every((f) => f.origine === 'INTERFACCIA')).toBe(true);

    const ts = await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`);
    expect(ts.corpo.mese.perGiorno[data]).toMatchObject({ presenze: totale, progetti: totale, quadratura: 0 });
    expect(ts.corpo.mese.progetti.find((x: { progettoId: number }) => x.progettoId === prg3).minuti[data]).toBe(totale);
  });

  it('un valore uguale a quello che c’è non cambia nulla', async () => {
    const data = await giornoConOre();
    const prima = await fasceDel(data);
    const r = await salva({ mese: '2026-11', ore: [{ progettoId: prg3, data, minuti: minuti(prima.filter((f) => f.progettoId === prg3)) }] });
    expect(r.stato).toBe(200);
    expect(r.corpo).toEqual({ celle: 0, assenze: 0, fasceNuove: 0, fasceTolte: 0 });
    expect((await fasceDel(data)).map((f) => f.id)).toEqual(prima.map((f) => f.id));
  });

  it('regole come l’import: giorno futuro, progetto non assegnato, oltre le ore da contratto → 400, celle segnate, nulla salvato', async () => {
    const data = await giornoConOre();
    const pres = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese.presenze[data];
    const conteggio = await db.prisma.registrazioneOraria.count();
    const r = await salva({
      mese: '2026-11',
      ore: [
        { progettoId: prg1, data: '2026-11-24', minuti: 4 * 60 }, // domani rispetto al 23/11
        // sul giorno pieno si fa posto per un'ora sul progetto non assegnato: entro il massimo, ferma la regola
        { progettoId: prg1, data, minuti: 0 },
        { progettoId: prg3, data, minuti: pres - 60 },
        { progettoId: nonAssegnato, data, minuti: 60 },
        { progettoId: prg1, data: '2026-11-20', minuti: 13 * 60 }, // oltre le ore da contratto
        { progettoId: prg3, data: '2026-11-20', minuti: 60 },
      ],
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.errore).toMatch(/Non è stato salvato nulla/);
    expect(r.corpo.campi[`P${prg1}.2026-11-24`]).toMatch(/futur/);
    expect(r.corpo.campi[`P${nonAssegnato}.${data}`]).toMatch(/assegnat/i);
    // il massimo del giorno: un messaggio solo, tutte le celle scritte di quel giorno in rosso
    expect(r.corpo.campi[`P${prg1}.2026-11-20`]).toMatch(/al massimo a 8:00 ore \(ore da contratto\): così sarebbero 14:00/);
    expect(r.corpo.campi[`P${prg3}.2026-11-20`]).toBe(r.corpo.campi[`P${prg1}.2026-11-20`]);
    expect(await db.prisma.registrazioneOraria.count()).toBe(conteggio);
  });

  it('massimo del giorno = riga PRES: un permesso approvato toglie le sue ore a quelle da contratto', async () => {
    const data = '2026-11-19';
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'PERMESSO', dataInizio: data, dataFine: data, minutiPermesso: 120, stato: 'APPROVATA' } });
    const m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(m.presenze[data]).toBe(6 * 60);
    const altri = m.progetti.filter((x: { progettoId: number }) => x.progettoId !== prg1).reduce((s: number, x: { minuti: Record<string, number> }) => s + (x.minuti[data] ?? 0), 0);
    const oltre = await salva({ mese: '2026-11', ore: [{ progettoId: prg1, data, minuti: 6 * 60 - altri + 30 }] });
    expect(oltre.stato).toBe(400);
    expect(oltre.corpo.campi[`P${prg1}.${data}`]).toMatch(/al massimo a 6:00 ore \(ore da contratto meno 2:00 di assenza\)/);
    // risposta 2b: con un permesso le ore si scrivono, fino alle ore da contratto meno il permesso
    const giusto = await salva({ mese: '2026-11', ore: [{ progettoId: prg1, data, minuti: 6 * 60 - altri }] });
    expect(giusto.stato).toBe(200);
    const dopo = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(dopo.perGiorno[data]).toMatchObject({ presenze: 6 * 60, progetti: 6 * 60, quadratura: 0, assenze: 120 });
  });

  it('mesi rifiutati: prima di Copilota, inserito a mano, futuro, chiuso', async () => {
    const settembre = await salva({ mese: '2026-09', ore: [{ progettoId: prg1, data: '2026-09-01', minuti: 60 }] });
    expect(settembre.stato).toBe(400);
    expect(settembre.corpo.errore).toMatch(/Inserisci questo mese a mano/);

    await db.prisma.meseStorico.create({ data: { dipendenteId: idMario, mese: '2026-10', righe: '[]', salvatoDa: 'prova' } });
    const aMano = await salva({ mese: '2026-10', ore: [{ progettoId: prg1, data: '2026-10-01', minuti: 60 }] });
    expect(aMano.stato).toBe(400);
    expect(aMano.corpo.errore).toMatch(/Modifica il mese a mano/);
    await db.prisma.meseStorico.deleteMany({ where: { dipendenteId: idMario, mese: '2026-10' } });

    expect((await salva({ mese: '2026-12', ore: [{ progettoId: prg1, data: '2026-12-01', minuti: 60 }] })).corpo.errore).toMatch(/non è ancora cominciato/);

    await db.prisma.meseChiuso.create({ data: { mese: '2026-10', chiusoDa: 'prova' } });
    const chiuso = await salva({ mese: '2026-10', ore: [{ progettoId: prg1, data: '2026-10-01', minuti: 60 }] });
    expect(chiuso.stato).toBe(400);
    expect(chiuso.corpo.errore).toMatch(/chiuso/);
    await db.prisma.meseChiuso.deleteMany({ where: { mese: '2026-10' } });
  });

  it('richieste non valide e permessi: fine settimana, niente da salvare, dipendente; solo HR', async () => {
    expect((await salva({ mese: '2026-11', ore: [{ progettoId: prg1, data: '2026-11-21', minuti: 60 }] })).stato).toBe(400); // sabato
    expect((await salva({ mese: '2026-11' })).stato).toBe(400);
    // le presenze non si scrivono più: senza ore non c'è nulla da salvare
    expect((await salva({ mese: '2026-11', presenze: { '2026-11-20': 60 } })).corpo.campi.ore).toMatch(/Nessuna ora da salvare/);
    const una = { mese: '2026-11', ore: [{ progettoId: prg1, data: '2026-11-20', minuti: 60 }] };
    expect((await admin.chiama('PUT', '/api/timesheet/999999/ore', una)).stato).toBe(404);
    expect((await salva(una, mario)).stato).toBe(403);
  });
});

describe('griglia del timesheet: ferie e permessi', () => {
  const NOTA = 'Scritta da HR nella griglia del timesheet';
  const assenzeDi = (da: string, a: string) =>
    db.prisma.assenza.findMany({ where: { dipendenteId: idMario, dataInizio: { lte: a }, dataFine: { gte: da } }, orderBy: [{ dataInizio: 'asc' }, { id: 'asc' }] });
  /** Giorni senza ore e senza assenze, per partire puliti (i dati di esempio ne hanno). */
  async function pulisci(da: string, a: string) {
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: idMario, data: { gte: da, lte: a } } });
    await db.prisma.assenza.deleteMany({ where: { dipendenteId: idMario, dataInizio: { lte: a }, dataFine: { gte: da } } });
  }
  const mese = async () => (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
  const ferieDel = (m: { assenze: { voce: string; minuti: Record<string, number> }[] }, d: string) => m.assenze.find((r) => r.voce === 'FERIE_PERMESSI')!.minuti[d];

  it('ore da contratto = ferie approvata, meno = permesso, nello stesso salvataggio delle ore dei progetti', async () => {
    await pulisci('2026-11-03', '2026-11-04');
    const adminId = (await db.prisma.utente.findUniqueOrThrow({ where: { username: CREDENZIALI_DEMO.admin.username } })).id;
    const r = await salva({
      mese: '2026-11',
      ore: [{ progettoId: prg3, data: '2026-11-04', minuti: 5 * 60 }],
      assenze: [
        { data: '2026-11-03', minuti: 8 * 60 },
        { data: '2026-11-04', minuti: 3 * 60 },
      ],
    });
    expect(r.stato).toBe(200);
    expect(r.corpo).toMatchObject({ celle: 1, assenze: 2 });
    const [ferie, permesso] = await assenzeDi('2026-11-03', '2026-11-04');
    expect(ferie).toMatchObject({ tipo: 'FERIE', dataInizio: '2026-11-03', dataFine: '2026-11-03', stato: 'APPROVATA', noteHr: NOTA, decisoDaId: adminId });
    expect(permesso).toMatchObject({ tipo: 'PERMESSO', dataInizio: '2026-11-04', minutiPermesso: 180, stato: 'APPROVATA' });
    const m = await mese();
    // ferie: la riga PRES del giorno sparisce; permesso: PRES 5:00, tutte sui progetti → quadratura 0
    expect(m.presenze['2026-11-03']).toBeUndefined();
    expect(ferieDel(m, '2026-11-03')).toBe(480);
    expect(m.perGiorno['2026-11-04']).toMatchObject({ presenze: 300, progetti: 300, assenze: 180, quadratura: 0 });
  });

  it('giorno di ferie e ore lavorate: 400 sulle celle scritte; permesso entro il contratto sì, oltre no; scambiarli nello stesso salvataggio si può', async () => {
    await pulisci('2026-11-02', '2026-11-04');
    // il 2 lavorato (4 ore su PRG-003), il 3 di ferie
    expect((await salva({ mese: '2026-11', ore: [{ progettoId: prg3, data: '2026-11-02', minuti: 240 }], assenze: [{ data: '2026-11-03', minuti: 480 }] })).stato).toBe(200);
    const assenzePrima = await db.prisma.assenza.count();
    const fascePrima = await db.prisma.registrazioneOraria.count();

    const r = await salva({
      mese: '2026-11',
      ore: [
        { progettoId: prg1, data: '2026-11-03', minuti: 60 }, // ore in un giorno di ferie
        { progettoId: prg1, data: '2026-11-04', minuti: 360 }, // 6 ore e un permesso di 3 scritti insieme: 9 > 8
      ],
      assenze: [
        { data: '2026-11-02', minuti: 480 }, // ferie intere in un giorno lavorato
        { data: '2026-11-04', minuti: 180 },
      ],
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.errore).toMatch(/Non è stato salvato nulla/);
    expect(r.corpo.campi['F.2026-11-02']).toBe('il 02/11/2026 ci sono 4:00 ore lavorate sui progetti: un giorno di ferie non prende ore lavorate. Togli prima le ore');
    expect(r.corpo.campi[`P${prg1}.2026-11-03`]).toBe('il 03/11/2026 è un giorno di ferie: niente ore lavorate nello stesso giorno. Togli prima le ferie');
    expect(r.corpo.campi['F.2026-11-04']).toBe('il 04/11/2026 ci sono già 6:00 ore sui progetti: ferie e permessi arrivano al massimo a 2:00. Togli prima delle ore');
    expect(r.corpo.campi[`P${prg1}.2026-11-04`]).toMatch(/al massimo a 5:00 ore \(ore da contratto meno 3:00 di assenza\)/);
    expect(await db.prisma.assenza.count()).toBe(assenzePrima);
    expect(await db.prisma.registrazioneOraria.count()).toBe(fascePrima);

    // un permesso di 2 ore nel giorno con 4 ore lavorate: 6 ≤ 8, si salva
    expect((await salva({ mese: '2026-11', assenze: [{ data: '2026-11-02', minuti: 120 }] })).stato).toBe(200);
    expect((await mese()).perGiorno['2026-11-02']).toMatchObject({ presenze: 360, progetti: 240, assenze: 120 });

    // nello stesso salvataggio: il 2 senza ore e con le ferie, il 3 senza ferie e con le ore
    const scambio = await salva({
      mese: '2026-11',
      ore: [
        { progettoId: prg3, data: '2026-11-02', minuti: 0 },
        { progettoId: prg1, data: '2026-11-03', minuti: 480 },
      ],
      assenze: [
        { data: '2026-11-02', minuti: 480 },
        { data: '2026-11-03', minuti: 0 },
      ],
    });
    expect(scambio.stato).toBe(200);
    const m = await mese();
    expect(ferieDel(m, '2026-11-02')).toBe(480);
    expect(m.perGiorno['2026-11-02']).toMatchObject({ progetti: 0 });
    expect(ferieDel(m, '2026-11-03') ?? 0).toBe(0);
    expect(m.perGiorno['2026-11-03']).toMatchObject({ progetti: 480, quadratura: 0 });
  });

  it('un giorno cambiato in un periodo di ferie lo divide; un giorno solo cambia sul posto; 0 toglie', async () => {
    await pulisci('2026-11-10', '2026-11-12');
    const periodo = await db.prisma.assenza.create({
      data: { dipendenteId: idMario, tipo: 'FERIE', dataInizio: '2026-11-10', dataFine: '2026-11-12', stato: 'APPROVATA', noteDipendente: 'vacanza' },
    });
    // l'11 diventa un permesso di 4 ore: restano le ferie del 10 (stessa assenza) e del 12 (nuova, stessa nota)
    expect((await salva({ mese: '2026-11', assenze: [{ data: '2026-11-11', minuti: 240 }] })).stato).toBe(200);
    let tre = await assenzeDi('2026-11-10', '2026-11-12');
    expect(tre.map((a) => [a.tipo, a.dataInizio, a.dataFine, a.minutiPermesso])).toEqual([
      ['FERIE', '2026-11-10', '2026-11-10', null],
      ['PERMESSO', '2026-11-11', '2026-11-11', 240],
      ['FERIE', '2026-11-12', '2026-11-12', null],
    ]);
    expect(tre[0].id).toBe(periodo.id);
    expect(tre[2].noteDipendente).toBe('vacanza');
    // il permesso torna giorno intero: stessa assenza, ora ferie
    const idPermesso = tre[1].id;
    expect((await salva({ mese: '2026-11', assenze: [{ data: '2026-11-11', minuti: 480 }] })).stato).toBe(200);
    tre = await assenzeDi('2026-11-10', '2026-11-12');
    expect(tre.find((a) => a.id === idPermesso)).toMatchObject({ tipo: 'FERIE', minutiPermesso: null });
    // tutto a 0: niente più assenze
    const via = await salva({ mese: '2026-11', assenze: ['2026-11-10', '2026-11-11', '2026-11-12'].map((data) => ({ data, minuti: 0 })) });
    expect(via.corpo.assenze).toBe(3);
    expect(await assenzeDi('2026-11-10', '2026-11-12')).toEqual([]);
  });

  it('giorni di ferie uno dopo l’altro (anche col fine settimana in mezzo) diventano un periodo solo', async () => {
    await pulisci('2026-11-05', '2026-11-09');
    const r = await salva({ mese: '2026-11', assenze: ['2026-11-05', '2026-11-06', '2026-11-09'].map((data) => ({ data, minuti: 480 })) });
    expect(r.stato).toBe(200);
    const periodi = await assenzeDi('2026-11-05', '2026-11-09');
    expect(periodi.map((a) => [a.tipo, a.dataInizio, a.dataFine])).toEqual([['FERIE', '2026-11-05', '2026-11-09']]);
  });

  it('errori per cella «F.<data>», nulla salvato: oltre il contratto, permesso troppo corto, festivo, malattia, richiesta in attesa, progetti già pieni', async () => {
    await pulisci('2026-11-13', '2026-11-18');
    await db.prisma.festivita.create({ data: { data: '2026-11-16', descrizione: 'Patrono di prova', tipo: 'LOCALE' } });
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'PERMESSO', dataInizio: '2026-11-13', dataFine: '2026-11-13', minutiPermesso: 60, stato: 'RICHIESTA' } });
    await db.prisma.assenza.create({ data: { dipendenteId: idMario, tipo: 'MALATTIA', dataInizio: '2026-11-17', dataFine: '2026-11-17', stato: 'APPROVATA' } });
    // il 18 tutte le ore da contratto sui progetti
    expect((await salva({ mese: '2026-11', ore: [{ progettoId: prg3, data: '2026-11-18', minuti: 480 }] })).stato).toBe(200);
    const assenzePrima = await db.prisma.assenza.count();
    const fascePrima = await db.prisma.registrazioneOraria.count();
    const r = await salva({
      mese: '2026-11',
      ore: [{ progettoId: prg1, data: '2026-11-12', minuti: 60 }],
      assenze: [
        { data: '2026-11-12', minuti: 600 },
        { data: '2026-11-13', minuti: 120 },
        { data: '2026-11-16', minuti: 480 },
        { data: '2026-11-17', minuti: 480 },
        { data: '2026-11-18', minuti: 60 },
      ],
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.errore).toMatch(/Non è stato salvato nulla/);
    expect(r.corpo.campi['F.2026-11-12']).toMatch(/al massimo alle ore da contratto del giorno \(8:00\): scritto 10:00/);
    expect(r.corpo.campi['F.2026-11-13']).toMatch(/richiesta di permesso in attesa/);
    expect(r.corpo.campi['F.2026-11-16']).toMatch(/festivo \(Patrono di prova\)/);
    expect(r.corpo.campi['F.2026-11-17']).toMatch(/malattia/);
    expect(await db.prisma.assenza.count()).toBe(assenzePrima);
    expect(await db.prisma.registrazioneOraria.count()).toBe(fascePrima);

    // senza gli altri errori: il 18 ha già 8 ore sui progetti, un permesso non ci sta
    const pieno = await salva({ mese: '2026-11', assenze: [{ data: '2026-11-18', minuti: 60 }] });
    expect(pieno.stato).toBe(400);
    expect(pieno.corpo.campi['F.2026-11-18']).toMatch(/ci sono già 8:00 ore sui progetti: ferie e permessi arrivano al massimo a 0:00/);
    const corto = await salva({ mese: '2026-11', assenze: [{ data: '2026-11-12', minuti: 10 }] });
    expect(corto.corpo.campi['F.2026-11-12']).toMatch(/almeno 15 minuti/);
    expect(await db.prisma.assenza.count()).toBe(assenzePrima);
  });

  it('mesi rifiutati anche per ferie e permessi; sabato fermato dallo schema', async () => {
    expect((await salva({ mese: '2026-09', assenze: [{ data: '2026-09-01', minuti: 480 }] })).corpo.errore).toMatch(/Inserisci questo mese a mano/);
    const sabato = await salva({ mese: '2026-11', assenze: [{ data: '2026-11-21', minuti: 480 }] });
    expect(sabato.stato).toBe(400);
    expect(sabato.corpo.campi['assenze.0.data']).toMatch(/Sabato e domenica/);
  });
});
