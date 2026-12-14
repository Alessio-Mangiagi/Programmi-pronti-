// "><(((º> sabusabu <º)))><"
/**
 * Convalida di HR per malattia e infortunio dalla pagina Assenze e dall'import massivo (14/12/2026, controllo di
 * sicurezza, risposta 1b «password anche lì»). Prima la password serviva solo dal timesheet e alla chiusura del mese:
 * da un PC lasciato aperto si poteva approvare o registrare una malattia senza riscriverla.
 *
 * Qui si controlla, sulle rotte vere:
 * - POST /api/assenze già approvata, POST /:id/decisione, PUT e DELETE di un'assenza sanitaria approvata: 428 senza
 *   password (niente salvato), 400 con la password sbagliata, esito giusto con quella di chi è collegato;
 * - ferie, permessi, richieste in attesa e rifiuto di una richiesta: nessuna password, come prima;
 * - gli altri controlli vengono prima della password (una sovrapposizione risponde 409, non 428);
 * - import massivo, scheda singola e documento intero: stessa regola, e l'anteprima dice quante sono (`sanitarie`);
 * - il registro attività tiene la convalida (OK e NEGATO) con cosa si è convalidato.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
const PASSWORD = CREDENZIALI_DEMO.admin.password;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, importMassivo: [CREDENZIALI_DEMO.admin.username] });
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, PASSWORD);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Rossi' } })).id;
}, 60_000);

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

/** Le righe del registro si scrivono a risposta inviata: si aspetta che arrivino. */
async function registroConvalide(esito: 'OK' | 'NEGATO', testo: string) {
  for (let i = 0; i < 40; i++) {
    const righe = await db.prisma.registroAttivita.findMany({ where: { azione: 'Convalida HR con password', esito, dettaglio: { contains: testo } } });
    if (righe.length) return righe;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  return [];
}

describe('pagina Assenze', () => {
  it('HR registra una malattia già approvata solo con la sua password', async () => {
    const corpo = { dipendenteId: idMario, tipo: 'MALATTIA', dataInizio: '2027-01-11', dataFine: '2027-01-13', protocolloCertificato: 'AB-123', stato: 'APPROVATA' };
    const senza = await admin.chiama('POST', '/api/assenze', corpo);
    expect(senza.stato).toBe(428);
    expect(senza.corpo.serveConvalida).toBe(true);
    expect(await db.prisma.assenza.count({ where: { dipendenteId: idMario, dataInizio: '2027-01-11' } })).toBe(0);

    const sbagliata = await admin.chiama('POST', '/api/assenze', { ...corpo, password: 'non-è-questa' });
    expect(sbagliata.stato).toBe(400);
    expect(sbagliata.corpo.campi.passwordHr).toBeTruthy();
    expect(await db.prisma.assenza.count({ where: { dipendenteId: idMario, dataInizio: '2027-01-11' } })).toBe(0);

    const giusta = await admin.chiama('POST', '/api/assenze', { ...corpo, password: PASSWORD });
    expect(giusta.stato).toBe(201);
    expect(giusta.corpo).toMatchObject({ stato: 'APPROVATA', tipo: 'MALATTIA' });
    // la password non finisce nell'assenza né nella risposta
    expect(JSON.stringify(giusta.corpo)).not.toContain(PASSWORD);

    expect((await registroConvalide('NEGATO', 'malattia di Rossi Mario')).length).toBe(1);
    const ok = await registroConvalide('OK', 'malattia di Rossi Mario');
    expect(ok[0].dettaglio).toContain('dal 11/01/2027 al 13/01/2027: registrata come approvata');
    expect(ok[0].dettaglio).not.toContain(PASSWORD);
  });

  it('ferie, permessi e malattia in attesa non chiedono la password', async () => {
    const ferie = await admin.chiama('POST', '/api/assenze', { dipendenteId: idMario, tipo: 'FERIE', dataInizio: '2027-01-18', dataFine: '2027-01-19', stato: 'APPROVATA' });
    expect(ferie.stato).toBe(201);
    // malattia registrata da HR senza «già approvata»: resta in attesa, la password servirà per approvarla
    const inAttesa = await admin.chiama('POST', '/api/assenze', { dipendenteId: idMario, tipo: 'MALATTIA', dataInizio: '2027-01-25', dataFine: '2027-01-25' });
    expect(inAttesa.stato).toBe(201);
    expect(inAttesa.corpo.stato).toBe('RICHIESTA');
    // HR la corregge finché è in attesa: niente password
    const modifica = await admin.chiama('PUT', `/api/assenze/${inAttesa.corpo.id}`, { tipo: 'MALATTIA', dataInizio: '2027-01-25', dataFine: '2027-01-26', protocolloCertificato: 'ZZ-9' });
    expect(modifica.stato).toBe(200);
    // e la può eliminare senza password
    expect((await admin.chiama('DELETE', `/api/assenze/${inAttesa.corpo.id}`)).stato).toBe(200);
    expect((await admin.chiama('DELETE', `/api/assenze/${ferie.corpo.id}`)).stato).toBe(200);
  });

  it('approvare un infortunio chiede la password; rifiutare una richiesta in attesa no', async () => {
    const richiesta = await mario.chiama('POST', '/api/assenze', { tipo: 'INFORTUNIO', dataInizio: '2027-02-01', dataFine: '2027-02-03' });
    expect(richiesta.stato).toBe(201);
    const id = richiesta.corpo.id;

    const senza = await admin.chiama('POST', `/api/assenze/${id}/decisione`, { stato: 'APPROVATA' });
    expect(senza.stato).toBe(428);
    expect((await db.prisma.assenza.findUniqueOrThrow({ where: { id } })).stato).toBe('RICHIESTA');
    const sbagliata = await admin.chiama('POST', `/api/assenze/${id}/decisione`, { stato: 'APPROVATA', password: 'sbagliata' });
    expect(sbagliata.stato).toBe(400);
    const giusta = await admin.chiama('POST', `/api/assenze/${id}/decisione`, { stato: 'APPROVATA', password: PASSWORD });
    expect(giusta.stato).toBe(200);
    expect(giusta.corpo.stato).toBe('APPROVATA');
    expect((await registroConvalide('OK', 'infortunio di Rossi Mario'))[0].dettaglio).toContain(': approvata');

    // togliere l'approvazione già data è un cambio dell'assenza sanitaria: password
    const rifiutoSenza = await admin.chiama('POST', `/api/assenze/${id}/decisione`, { stato: 'RIFIUTATA', noteHr: 'certificato non valido' });
    expect(rifiutoSenza.stato).toBe(428);
    expect((await admin.chiama('POST', `/api/assenze/${id}/decisione`, { stato: 'RIFIUTATA', noteHr: 'certificato non valido', password: PASSWORD })).stato).toBe(200);

    // una richiesta ancora in attesa si rifiuta senza password: non nasce nessuna assenza sanitaria
    const altra = await mario.chiama('POST', '/api/assenze', { tipo: 'MALATTIA', dataInizio: '2027-02-08', dataFine: '2027-02-08' });
    expect((await admin.chiama('POST', `/api/assenze/${altra.corpo.id}/decisione`, { stato: 'RIFIUTATA', noteHr: 'manca il certificato' })).stato).toBe(200);
  });

  it('modificare ed eliminare una malattia approvata chiede la password', async () => {
    const a = await db.prisma.assenza.findFirstOrThrow({ where: { dipendenteId: idMario, tipo: 'MALATTIA', stato: 'APPROVATA', dataInizio: '2027-01-11' } });
    const nuova = { tipo: 'MALATTIA', dataInizio: '2027-01-11', dataFine: '2027-01-14', protocolloCertificato: 'AB-123' };
    expect((await admin.chiama('PUT', `/api/assenze/${a.id}`, nuova)).stato).toBe(428);
    expect((await db.prisma.assenza.findUniqueOrThrow({ where: { id: a.id } })).dataFine).toBe('2027-01-13');
    expect((await admin.chiama('PUT', `/api/assenze/${a.id}`, { ...nuova, password: PASSWORD })).stato).toBe(200);
    expect((await db.prisma.assenza.findUniqueOrThrow({ where: { id: a.id } })).dataFine).toBe('2027-01-14');

    // trasformarla in ferie toglie una malattia approvata: anche qui la password
    const inFerie = { tipo: 'FERIE', dataInizio: '2027-01-11', dataFine: '2027-01-14' };
    expect((await admin.chiama('PUT', `/api/assenze/${a.id}`, inFerie)).stato).toBe(428);

    expect((await admin.chiama('DELETE', `/api/assenze/${a.id}`)).stato).toBe(428);
    expect(await db.prisma.assenza.count({ where: { id: a.id } })).toBe(1);
    expect((await admin.chiama('DELETE', `/api/assenze/${a.id}`, { password: 'sbagliata' })).stato).toBe(400);
    expect((await admin.chiama('DELETE', `/api/assenze/${a.id}`, { password: PASSWORD })).stato).toBe(200);
    expect(await db.prisma.assenza.count({ where: { id: a.id } })).toBe(0);
    expect((await registroConvalide('OK', ': eliminata')).length).toBe(1);
  });

  it('gli altri controlli vengono prima della password: una sovrapposizione risponde 409, non 428', async () => {
    const ferie = await admin.chiama('POST', '/api/assenze', { dipendenteId: idMario, tipo: 'FERIE', dataInizio: '2027-03-01', dataFine: '2027-03-03', stato: 'APPROVATA' });
    expect(ferie.stato).toBe(201);
    const sopra = await admin.chiama('POST', '/api/assenze', { dipendenteId: idMario, tipo: 'MALATTIA', dataInizio: '2027-03-02', dataFine: '2027-03-02', stato: 'APPROVATA' });
    expect(sopra.stato).toBe(409);
  });

  it('il dipendente non approva da sé: la sua malattia resta una richiesta, con o senza password', async () => {
    const r = await mario.chiama('POST', '/api/assenze', { tipo: 'MALATTIA', dataInizio: '2027-03-08', dataFine: '2027-03-08', stato: 'APPROVATA', password: CREDENZIALI_DEMO.passwordDipendenti });
    expect(r.stato).toBe(201);
    expect(r.corpo.stato).toBe('RICHIESTA');
    expect((await mario.chiama('POST', `/api/assenze/${r.corpo.id}/decisione`, { stato: 'APPROVATA', password: CREDENZIALI_DEMO.passwordDipendenti })).stato).toBe(403);
  });
});

describe('import massivo', () => {
  const invia = (percorso: string, corpo: unknown) => admin.chiama('POST', `/api/import-massivo/${percorso}`, undefined, { grezzo: Buffer.from(JSON.stringify(corpo)) });
  // Giulia Bianchi (IND-0002): ferie senza password, malattia e infortunio con
  const soloFerie = [['IND-0002', 'Ferie', '05/04/2027', '06/04/2027', '', '', '']];
  const conSanitarie = [
    ['IND-0002', 'Malattia', '12/04/2027', '13/04/2027', '', 'MM-1', ''],
    ['IND-0002', 'Infortunio', '19/04/2027', '19/04/2027', '', '', ''],
    ['IND-0002', 'Ferie', '26/04/2027', '26/04/2027', '', '', ''],
  ];

  it('una scheda di sole ferie si salva senza password', async () => {
    const a = await invia('anteprima', { tipo: 'assenze', righe: soloFerie });
    expect(a.corpo.sanitarie ?? 0).toBe(0);
    expect((await invia('conferma', { tipo: 'assenze', righe: soloFerie })).corpo).toMatchObject({ salvate: 1 });
  });

  it('scheda Assenze con malattia e infortunio: l\'anteprima li conta, la conferma chiede la password', async () => {
    const a = await invia('anteprima', { tipo: 'assenze', righe: conSanitarie });
    expect(a.corpo.importabile).toBe(true);
    expect(a.corpo.sanitarie).toBe(2);

    const senza = await invia('conferma', { tipo: 'assenze', righe: conSanitarie });
    expect(senza.stato).toBe(428);
    expect(senza.corpo).toMatchObject({ serveConvalida: true, sanitarie: 2 });
    const sbagliata = await invia('conferma', { tipo: 'assenze', righe: conSanitarie, password: 'sbagliata' });
    expect(sbagliata.stato).toBe(400);
    expect(sbagliata.corpo.campi.passwordHr).toBeTruthy();
    // niente salvato finché manca la password giusta, neanche la riga di ferie
    expect(await db.prisma.assenza.count({ where: { dataInizio: { gte: '2027-04-12', lte: '2027-04-26' } } })).toBe(0);

    const giusta = await invia('conferma', { tipo: 'assenze', righe: conSanitarie, password: PASSWORD });
    expect(giusta.stato).toBe(200);
    expect(giusta.corpo.salvate).toBe(3);
    expect(await db.prisma.assenza.count({ where: { dataInizio: { gte: '2027-04-12', lte: '2027-04-26' }, stato: 'APPROVATA' } })).toBe(3);
    expect((await registroConvalide('OK', 'Import massivo: 2 assenze di malattia o infortunio')).length).toBe(1);

    // le stesse righe sono ormai già presenti: niente da salvare e niente password chiesta
    const dinuovo = await invia('conferma', { tipo: 'assenze', righe: conSanitarie });
    expect(dinuovo.stato).toBe(400);
  });

  it('documento intero: stessa regola, e senza password non si salva nemmeno il resto', async () => {
    const fogli = {
      progetti: [['PRG-777', 'Prova convalida', '', '01/01/2027', '', '', '', '', '', '']],
      assenze: [['IND-0002', 'Malattia', '10/05/2027', '11/05/2027', '', '', '']],
    };
    const a = await invia('documento/anteprima', { fogli });
    expect(a.corpo).toMatchObject({ importabile: true, sanitarie: 1, salvato: false });

    const senza = await invia('documento/conferma', { fogli });
    expect(senza.stato).toBe(428);
    expect(senza.corpo).toMatchObject({ serveConvalida: true, sanitarie: 1 });
    expect(await db.prisma.progetto.count({ where: { codice: 'PRG-777' } })).toBe(0);
    expect(await db.prisma.assenza.count({ where: { dataInizio: '2027-05-10' } })).toBe(0);

    expect((await invia('documento/conferma', { fogli, password: 'sbagliata' })).stato).toBe(400);
    expect(await db.prisma.progetto.count({ where: { codice: 'PRG-777' } })).toBe(0);

    const giusta = await invia('documento/conferma', { fogli, password: PASSWORD });
    expect(giusta.stato).toBe(200);
    expect(giusta.corpo.salvato).toBe(true);
    expect(await db.prisma.progetto.count({ where: { codice: 'PRG-777' } })).toBe(1);
    expect((await db.prisma.assenza.findFirstOrThrow({ where: { dataInizio: '2027-05-10' } })).stato).toBe('APPROVATA');
  });

  it('documento senza malattie né infortuni: si salva senza password', async () => {
    const fogli = { assenze: [['IND-0002', 'Ferie', '17/05/2027', '17/05/2027', '', '', '']] };
    const r = await invia('documento/conferma', { fogli });
    expect(r.stato).toBe(200);
    expect(r.corpo).toMatchObject({ salvato: true, sanitarie: 0 });
  });
});
