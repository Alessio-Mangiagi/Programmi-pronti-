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
 * - mesi a mano, di prima di Copilota, futuri e chiusi rifiutati; solo HR.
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
    expect(r.corpo).toEqual({ celle: 0, fasceNuove: 0, fasceTolte: 0 });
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
