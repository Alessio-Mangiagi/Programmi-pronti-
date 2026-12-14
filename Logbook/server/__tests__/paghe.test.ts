// "><(((º> sabusabu <º)))><"
/**
 * Paga oraria per periodo (30/11/2026). Richiesta dell'utente: una paga oraria per dipendente diversa
 * per periodo, «da gennaio a settembre paga X, da ottobre a febbraio dell'anno successivo paga Y».
 * Scheda: periodi salvati con la scheda, solo HR li vede; costi per progetto ed estratti del mese
 * usano la paga del mese di ogni giornata; la paga unica di prima diventa il primo periodo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { carattereControllo } from '../../comune/codiceFiscale';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { assicuraPagheDaCostoUnico } from '../servizi/paghe';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;

const corpoCf = 'BLUPLA88E12L219';
const PAGHE = [
  { dalMese: '2026-01', alMese: '2026-09', lordoCent: 2500, nettoCent: 1300 },
  { dalMese: '2026-10', alMese: '2027-02', lordoCent: 2800, nettoCent: null },
];
const scheda = {
  matricola: '0200', nome: 'Paolo', cognome: 'Blu', codiceFiscale: corpoCf + carattereControllo(corpoCf),
  dataAssunzione: '2025-03-03', tipoContratto: 'INDETERMINATO', oreSettimanali: 40,
};

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
});
afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

describe('periodi nella scheda dipendente', () => {
  let id: number;

  it('si salvano con la scheda, in ordine; il costo orario della scheda è la paga del mese in corso', async () => {
    const r = await admin.chiama('POST', '/api/dipendenti', { ...scheda, paghe: [PAGHE[1], PAGHE[0]] });
    expect(r.stato).toBe(201);
    id = r.corpo.id;
    expect(r.corpo.paghe).toEqual(PAGHE);
    // oggi (OGGI_PROVA) è novembre 2026: periodo da ottobre, solo lorda
    expect(r.corpo).toMatchObject({ costoOrarioLordoCent: 2800, costoOrarioNettoCent: null });
    expect((await admin.chiama('GET', `/api/dipendenti/${id}`)).corpo.paghe).toEqual(PAGHE);
  });

  it('una modifica senza paghe non le tocca; con le paghe le sostituisce tutte', async () => {
    const senza = await admin.chiama('PUT', `/api/dipendenti/${id}`, { ...scheda, mansione: 'Carpentiere' });
    expect(senza.stato).toBe(200);
    expect(senza.corpo.paghe).toEqual(PAGHE);
    const nuove = [{ dalMese: '2025-03', alMese: null, lordoCent: 2600, nettoCent: 1400 }];
    const con = await admin.chiama('PUT', `/api/dipendenti/${id}`, { ...scheda, paghe: nuove });
    expect(con.corpo.paghe).toEqual(nuove);
    expect(con.corpo).toMatchObject({ costoOrarioLordoCent: 2600, costoOrarioNettoCent: 1400 });
    // si rimettono i due periodi dell'esempio per le prove dei costi
    await admin.chiama('PUT', `/api/dipendenti/${id}`, { ...scheda, paghe: PAGHE });
  });

  it('periodi sovrapposti o lorda mancante: 400 con l\'errore sul periodo giusto, niente salvato', async () => {
    const r = await admin.chiama('PUT', `/api/dipendenti/${id}`, {
      ...scheda,
      paghe: [PAGHE[0], { dalMese: '2026-09', alMese: null, lordoCent: 2800, nettoCent: null }],
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.campi['paghe.1.dalMese']).toMatch(/Si sovrappone/);
    const senzaLorda = await admin.chiama('PUT', `/api/dipendenti/${id}`, { ...scheda, paghe: [{ dalMese: '2026-01', alMese: null, lordoCent: null, nettoCent: 1000 }] });
    expect(senzaLorda.corpo.campi['paghe.0.lordoCent']).toBe('Costo lordo: campo obbligatorio');
    expect((await admin.chiama('GET', `/api/dipendenti/${id}`)).corpo.paghe).toEqual(PAGHE);
  });

  it('il dipendente non vede le paghe nella sua scheda', async () => {
    const mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
    const io = (await mario.chiama('GET', '/api/dipendenti')).corpo[0];
    expect(io.cognome).toBe('Rossi');
    expect(io).not.toHaveProperty('paghe');
    expect(io).not.toHaveProperty('costoOrarioLordoCent');
  });

  it('costi per progetto ed estratti del mese: ogni giornata con la paga del suo mese', async () => {
    const p = await db.prisma.progetto.create({ data: { codice: 'PRG-PAGHE', nome: 'Prova delle paghe', dataInizio: '2026-01-01' } });
    await db.prisma.registrazioneOraria.createMany({
      data: [
        { progettoId: p.id, dipendenteId: id, data: '2026-09-30', oraInizio: '08:00', oraFine: '12:00' }, // 4 h × 25 € = 100
        { progettoId: p.id, dipendenteId: id, data: '2026-10-01', oraInizio: '08:00', oraFine: '10:00' }, // 2 h × 28 € = 56
      ],
    });
    const costi = (await admin.chiama('GET', `/api/costi-progetti/${p.id}`)).corpo;
    expect(costi).toMatchObject({ minuti: 360, costoLordoCent: 15600, costoNettoCent: 5200, senzaCosto: 0 });
    // due paghe diverse nelle sue ore: niente «costo orario» unico in tabella
    expect(costi.perDipendente[0]).toMatchObject({ costoOrarioLordoCent: null, costoOrarioVaria: true, costoLordoCent: 15600 });
    expect(costi.perMese).toEqual([
      { mese: '2026-09', minuti: 240, costoLordoCent: 10000 },
      { mese: '2026-10', minuti: 120, costoLordoCent: 5600 },
    ]);

    const settembre = (await admin.chiama('POST', '/api/esporta/mese', { mese: '2026-09', dipendenteIds: [id], progettoIds: [] })).corpo;
    expect(settembre.estratti[0].dipendente).toMatchObject({ costoOrarioLordoCent: 2500, costoOrarioNettoCent: 1300 });
    const ottobre = (await admin.chiama('POST', '/api/esporta/mese', { mese: '2026-10', dipendenteIds: [id], progettoIds: [] })).corpo;
    expect(ottobre.estratti[0].dipendente).toMatchObject({ costoOrarioLordoCent: 2800, costoOrarioNettoCent: null });
    expect(ottobre.estratti[0].totali.costoNettoCent).toBeNull();
  });
});

describe('dalla paga unica di prima al primo periodo', () => {
  it('chi ha la paga unica e nessun periodo riceve un periodo aperto dal mese di assunzione, una volta sola', async () => {
    const d = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Bianchi' } });
    await db.prisma.pagaOraria.deleteMany({ where: { dipendenteId: d.id } });
    await db.prisma.dipendente.update({ where: { id: d.id }, data: { costoOrarioLordoCent: 3150, costoOrarioNettoCent: 1620 } });
    expect(await assicuraPagheDaCostoUnico(db.prisma)).toBe(1);
    expect(await db.prisma.pagaOraria.findMany({ where: { dipendenteId: d.id }, select: { dalMese: true, alMese: true, lordoCent: true, nettoCent: true } }))
      .toEqual([{ dalMese: d.dataAssunzione.slice(0, 7), alMese: null, lordoCent: 3150, nettoCent: 1620 }]);
    expect(await assicuraPagheDaCostoUnico(db.prisma)).toBe(0);
  });
});
