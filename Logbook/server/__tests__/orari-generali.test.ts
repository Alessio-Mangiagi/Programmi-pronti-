// "><(((º> sabusabu <º)))><"
/**
 * Orario generale e tetto giornaliero (11/12/2026).
 *
 * - Tetto da contratto (risposta 2b): ore settimanali / 5, sommando tutti i progetti, su ogni ora scritta
 *   (giornata, blocco, import). 40 ore → 8 al giorno, part-time 30 → 6.
 * - Orario generale (rotte /api/orari-generali): si salva per dipendente e progetto, mai oltre il
 *   tetto (anche con gli orari sugli altri progetti); ogni giorno lavorativo diventa una proposta
 *   che si riduce da sola (ore già fatte altrove, permessi) e salta weekend, festivi, ferie, giorni
 *   già decisi; HR convalida (nascono le fasce, origine ORARIO_GENERALE) o scarta.
 *
 * Dati: seed di prova (oggi = lunedì 23/11/2026) più un dipendente nuovo, assunto il 02/11, assegnato
 * a PRG-003 (nessun massimo di progetto) e a PRG-001 (massimo 9 ore).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adattaFasce } from '../../comune/orario-generale';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idNuovo: number;
let idParziale: number;
let prg1: number;
let prg3: number;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
  prg3 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-003' } })).id;
  const nuovo = await db.prisma.dipendente.create({
    data: { matricola: 'IND-0950', nome: 'Orario', cognome: 'Generale', codiceFiscale: 'GNRRRA80A01H501Z', dataAssunzione: '2026-11-02', oreSettimanali: 40, tipoContratto: 'INDETERMINATO' },
  });
  const parziale = await db.prisma.dipendente.create({
    data: { matricola: 'IND-0951', nome: 'Part', cognome: 'Time', codiceFiscale: 'TMIPRT80A01H501Z', dataAssunzione: '2026-11-02', oreSettimanali: 30, tipoContratto: 'INDETERMINATO' },
  });
  idNuovo = nuovo.id;
  idParziale = parziale.id;
  await db.prisma.assegnazioneProgetto.createMany({
    data: [
      { dipendenteId: idNuovo, progettoId: prg3 },
      { dipendenteId: idNuovo, progettoId: prg1 },
      { dipendenteId: idParziale, progettoId: prg3 },
    ],
  });
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

describe('adattaFasce', () => {
  it('toglie i tratti occupati e taglia dalla fine oltre i minuti disponibili', () => {
    const giorno = [
      { oraInizio: '08:00', oraFine: '12:00' },
      { oraInizio: '13:00', oraFine: '17:00' },
    ];
    expect(adattaFasce(giorno, [], 480)).toEqual({ fasce: giorno, minuti: 480, tagliateSovrapposizioni: false, ridottaAlTetto: false });
    // Già 08-11 su un altro progetto, tetto 8 ore meno 3 → 5 ore: 11-12 e 13-17.
    expect(adattaFasce(giorno, [{ oraInizio: '08:00', oraFine: '11:00' }], 300).fasce).toEqual([
      { oraInizio: '11:00', oraFine: '12:00' },
      { oraInizio: '13:00', oraFine: '17:00' },
    ]);
    // Permesso di 2 ore: 6 ore, si tengono le prime.
    const sei = adattaFasce(giorno, [], 360);
    expect(sei.fasce).toEqual([
      { oraInizio: '08:00', oraFine: '12:00' },
      { oraInizio: '13:00', oraFine: '15:00' },
    ]);
    expect(sei.ridottaAlTetto).toBe(true);
    // Un buco in mezzo a una fascia la spezza in due.
    expect(adattaFasce([{ oraInizio: '08:00', oraFine: '12:00' }], [{ oraInizio: '09:00', oraFine: '10:00' }], null).fasce).toEqual([
      { oraInizio: '08:00', oraFine: '09:00' },
      { oraInizio: '10:00', oraFine: '12:00' },
    ]);
    expect(adattaFasce(giorno, [], 0)).toMatchObject({ fasce: [], minuti: 0 });
  });
});

describe('tetto giornaliero da contratto', () => {
  it('giornata: 40 ore settimanali → massimo 8 al giorno su tutti i progetti; part-time 30 → 6', async () => {
    const nove = await admin.chiama('PUT', '/api/registrazioni/giornata', {
      dipendenteId: idNuovo,
      data: '2026-11-09',
      fasce: [
        { progettoId: prg3, oraInizio: '08:00', oraFine: '12:00' },
        { progettoId: prg1, oraInizio: '13:00', oraFine: '18:00' },
      ],
    });
    expect(nove.stato).toBe(400);
    expect(nove.corpo.errore).toBe('Orario Generale può lavorare al massimo 8:00 ore al giorno da contratto, sommando tutti i progetti: così sarebbero 9:00');
    const otto = await admin.chiama('PUT', '/api/registrazioni/giornata', {
      dipendenteId: idNuovo,
      data: '2026-11-09',
      fasce: [
        { progettoId: prg3, oraInizio: '08:00', oraFine: '12:00' },
        { progettoId: prg1, oraInizio: '13:00', oraFine: '17:00' },
      ],
    });
    expect(otto.stato).toBe(200);
    const parziale = await admin.chiama('PUT', '/api/registrazioni/giornata', { dipendenteId: idParziale, data: '2026-11-09', fasce: [{ progettoId: prg3, oraInizio: '08:00', oraFine: '14:30' }] });
    expect(parziale.corpo.errore).toMatch(/al massimo 6:00 ore al giorno/);
  });

  it('inserimento a blocchi e import Excel contano le ore già registrate', async () => {
    // Il 09/11 il nuovo ha già 8 ore: un'ora in più dal pannello del calendario non passa.
    const blocco = await admin.chiama('POST', '/api/registrazioni/blocco', { progettoId: prg3, dipendenteIds: [idNuovo], date: ['2026-11-09'], fasce: [{ oraInizio: '18:00', oraFine: '19:00' }], note: '' });
    expect(blocco.stato).toBe(400);
    expect(blocco.corpo.problemi[0].messaggio).toMatch(/massimo 8:00 ore al giorno da contratto/);

    const ExcelJS = (await import('exceljs')).default;
    const libro = new ExcelJS.Workbook();
    const foglio = libro.addWorksheet('Ore');
    foglio.addRow(['Matricola', 'Data', 'Ora inizio', 'Ora fine', 'Codice progetto', 'Note']);
    foglio.addRow(['IND-0950', '09/11/2026', '18:00', '19:00', 'PRG-003', '']);
    const r = await admin.chiama('POST', '/api/importa/anteprima', undefined, { grezzo: Buffer.from(await libro.xlsx.writeBuffer()) });
    expect(r.corpo.righe[0].errori.join(' ')).toMatch(/così sarebbero 9:00/);
  });
});

describe('orario generale, proposte e convalida', () => {
  let idOrario: number;

  it('solo HR; si salva solo per chi è assegnato e mai oltre il tetto, anche sommando gli altri orari', async () => {
    expect((await mario.chiama('GET', `/api/orari-generali/griglia?progettoId=${prg3}`)).stato).toBe(403);
    expect((await mario.chiama('PUT', '/api/orari-generali', {})).stato).toBe(403);

    const prg2 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-002' } })).id;
    const nonAssegnato = await admin.chiama('PUT', '/api/orari-generali', { dipendenteId: idNuovo, progettoId: prg2, dataInizio: '2026-11-16', fasce: [{ oraInizio: '08:00', oraFine: '12:00' }] });
    expect(nonAssegnato.corpo.errore).toMatch(/non è assegnato al progetto PRG-002/);

    const troppo = await admin.chiama('PUT', '/api/orari-generali', {
      dipendenteId: idNuovo,
      progettoId: prg3,
      dataInizio: '2026-11-16',
      fasce: [
        { oraInizio: '08:00', oraFine: '12:00' },
        { oraInizio: '13:00', oraFine: '18:00' },
      ],
    });
    expect(troppo.stato).toBe(400);
    expect(troppo.corpo.errore).toMatch(/L'orario è di 9:00 ore: Orario Generale può lavorare al massimo 8:00/);

    const ok = await admin.chiama('PUT', '/api/orari-generali', {
      dipendenteId: idNuovo,
      progettoId: prg3,
      dataInizio: '2026-11-16',
      fasce: [
        { oraInizio: '13:00', oraFine: '17:00' },
        { oraInizio: '08:00', oraFine: '12:00' },
      ],
      note: 'Squadra rete idrica',
    });
    expect(ok.stato).toBe(200);
    expect(ok.corpo.fasce).toEqual([
      { oraInizio: '08:00', oraFine: '12:00' },
      { oraInizio: '13:00', oraFine: '17:00' },
    ]);
    expect(ok.corpo.minuti).toBe(480);
    idOrario = ok.corpo.id;

    // Secondo orario sullo stesso giorno tipo, su PRG-001: 8 + 2 ore supera il tetto.
    const somma = await admin.chiama('PUT', '/api/orari-generali', { dipendenteId: idNuovo, progettoId: prg1, dataInizio: '2026-11-16', fasce: [{ oraInizio: '17:00', oraFine: '19:00' }] });
    expect(somma.corpo.errore).toMatch(/già 8:00 ore di orario generale su PRG-003/);
  });

  it('le proposte saltano weekend, festivi e ferie e si riducono per le ore già fatte e i permessi', async () => {
    await db.prisma.assenza.createMany({
      data: [
        { dipendenteId: idNuovo, tipo: 'PERMESSO', dataInizio: '2026-11-17', dataFine: '2026-11-17', minutiPermesso: 120, stato: 'APPROVATA' },
        { dipendenteId: idNuovo, tipo: 'FERIE', dataInizio: '2026-11-18', dataFine: '2026-11-18', stato: 'APPROVATA' },
      ],
    });
    await db.prisma.festivita.create({ data: { data: '2026-11-19', descrizione: 'Santo patrono di prova', tipo: 'AZIENDALE' } });
    await db.prisma.registrazioneOraria.create({ data: { dipendenteId: idNuovo, progettoId: prg1, data: '2026-11-20', oraInizio: '08:00', oraFine: '11:00' } });

    const r = await admin.chiama('GET', `/api/orari-generali/proposte?da=2026-11-14&a=2026-11-27&progettoId=${prg3}`);
    expect(r.stato).toBe(200);
    const perGiorno = Object.fromEntries((r.corpo.proposte as { data: string; nota: string | null; futura: boolean }[]).map((p) => [p.data, p]));
    expect(Object.keys(perGiorno)).toEqual(['2026-11-16', '2026-11-17', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    expect(perGiorno['2026-11-16']).toMatchObject({ orarioId: idOrario, minuti: 480, minutiPrevisti: 480, nota: null, futura: false });
    expect(perGiorno['2026-11-17']).toMatchObject({ minuti: 360, fasce: [{ oraInizio: '08:00', oraFine: '12:00' }, { oraInizio: '13:00', oraFine: '15:00' }] });
    expect(perGiorno['2026-11-17'].nota).toMatch(/permesso di 2:00 ore/);
    expect(perGiorno['2026-11-20']).toMatchObject({ minuti: 300, fasce: [{ oraInizio: '11:00', oraFine: '12:00' }, { oraInizio: '13:00', oraFine: '17:00' }] });
    expect(perGiorno['2026-11-20'].nota).toMatch(/già 3:00 ore su altri progetti/);
    expect(perGiorno['2026-11-24'].futura).toBe(true);
  });

  it('convalida: nascono le fasce, il giorno non si propone più; futuri e correzioni oltre il tetto no', async () => {
    const r = await admin.chiama('POST', '/api/orari-generali/convalida', {
      voci: [
        { orarioId: idOrario, data: '2026-11-16' },
        { orarioId: idOrario, data: '2026-11-17' },
        { orarioId: idOrario, data: '2026-11-24' },
      ],
    });
    expect(r.stato).toBe(200);
    expect(r.corpo).toMatchObject({ convalidate: 2, minuti: 480 + 360, totaleProblemi: 1 });
    expect(r.corpo.problemi[0]).toMatchObject({ data: '2026-11-24', messaggio: 'Giorno futuro: si convalida a giornata fatta' });
    const create = await db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: idNuovo, progettoId: prg3, data: { in: ['2026-11-16', '2026-11-17'] } }, orderBy: [{ data: 'asc' }, { oraInizio: 'asc' }] });
    expect(create.map((f) => `${f.data} ${f.oraInizio}-${f.oraFine} ${f.origine} ${f.note}`)).toEqual([
      '2026-11-16 08:00-12:00 ORARIO_GENERALE Squadra rete idrica',
      '2026-11-16 13:00-17:00 ORARIO_GENERALE Squadra rete idrica',
      '2026-11-17 08:00-12:00 ORARIO_GENERALE Squadra rete idrica',
      '2026-11-17 13:00-15:00 ORARIO_GENERALE Squadra rete idrica',
    ]);

    // Già convalidato: non si rifà.
    const doppio = await admin.chiama('POST', '/api/orari-generali/convalida', { voci: [{ orarioId: idOrario, data: '2026-11-16' }] });
    expect(doppio.stato).toBe(400);
    expect(doppio.corpo.errore).toMatch(/Non è più da convalidare/);

    // HR corregge il 20/11 allungando la giornata: 3 ore già fatte + 6 = 9, oltre il tetto.
    const lunga = await admin.chiama('POST', '/api/orari-generali/convalida', {
      voci: [{ orarioId: idOrario, data: '2026-11-20', fasce: [{ oraInizio: '11:00', oraFine: '12:00' }, { oraInizio: '13:00', oraFine: '18:00' }] }],
    });
    expect(lunga.stato).toBe(400);
    expect(lunga.corpo.problemi[0].messaggio).toMatch(/così sarebbero 9:00/);
  });

  it('scarto, griglia del progetto e orario tolto', async () => {
    expect((await admin.chiama('POST', '/api/orari-generali/scarta', { voci: [{ orarioId: idOrario, data: '2026-11-23' }] })).corpo).toEqual({ scartate: 1 });

    const griglia = await admin.chiama('GET', `/api/orari-generali/griglia?progettoId=${prg3}&mese=2026-11`);
    expect(griglia.stato).toBe(200);
    expect(griglia.corpo.giorni).toHaveLength(21);
    expect(griglia.corpo.festivita['2026-11-19']).toBe('Santo patrono di prova');
    const riga = griglia.corpo.persone.find((p: { dipendente: { id: number } }) => p.dipendente.id === idNuovo);
    expect(riga).toMatchObject({ assegnato: true, tettoMinuti: 480, orario: { id: idOrario, minuti: 480 } });
    expect(riga.giorni['2026-11-16']).toMatchObject({ minutiProgetto: 480, minutiAltri: 0 });
    expect(riga.giorni['2026-11-20']).toMatchObject({ minutiProgetto: 0, minutiAltri: 180 });
    expect(riga.giorni['2026-11-18'].assenza).toBe('FERIE');
    // Fra quelle di oggi o prima resta solo il 20/11 (16 e 17 convalidati, 23 scartato).
    const passate = (griglia.corpo.proposte as { data: string; futura: boolean; dipendenteId: number }[]).filter((p) => !p.futura && p.dipendenteId === idNuovo);
    expect(passate.map((p) => p.data)).toEqual(['2026-11-20']);
    // Il part-time è assegnato ma senza orario: c'è nella griglia, senza proposte.
    expect(griglia.corpo.persone.find((p: { dipendente: { id: number } }) => p.dipendente.id === idParziale).orario).toBeNull();

    expect((await admin.chiama('DELETE', `/api/orari-generali/${idOrario}`)).stato).toBe(200);
    expect((await admin.chiama('GET', `/api/orari-generali/proposte?da=2026-11-14&a=2026-11-27&progettoId=${prg3}`)).corpo.proposte).toEqual([]);
    // Le ore convalidate restano.
    expect(await db.prisma.registrazioneOraria.count({ where: { dipendenteId: idNuovo, origine: 'ORARIO_GENERALE' } })).toBe(4);
  });
});
