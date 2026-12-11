// "><(((º> sabusabu <º)))><"
/**
 * GET /api/andamento/mesi (11/12/2026, server/rotte/andamento.ts): numeri dei grafici della
 * Dashboard sugli ultimi 12 mesi.
 *
 * Con i dati di esempio si controlla che le ore lavorate dei 12 mesi tornino con quelle dei
 * Riepiloghi sullo stesso periodo, e su un dipendente nuovo, assunto apposta, che le ore attese
 * di un mese si calcolino a mano: giorni lavorativi × ore settimanali / 5, meno ferie e permessi
 * approvati (quelli in attesa non contano). Solo HR.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA });
});
afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

type Mese = { mese: string; minutiLavorati: number; minutiAttesi: number; minutiAssenze: number };

describe('GET /api/andamento/mesi', () => {
  it('12 mesi fino a oggi, ore lavorate uguali ai Riepiloghi, ore attese meno le assenze approvate; solo HR', async () => {
    const admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
    const mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
    expect((await mario.chiama('GET', '/api/andamento/mesi')).stato).toBe(403);

    // Dipendente nuovo, 40 ore, assunto il 2 novembre 2026 (lunedì): a novembre fino al 23 (OGGI_PROVA)
    // i giorni lavorativi sono 16 (2-6, 9-13, 16-20, 23), nessun festivo infrasettimanale.
    // Ferie approvate il 4 e 5, permesso approvato di 2 ore il 10, ferie in attesa il 12 (non contano).
    const nuovo = await db.prisma.dipendente.create({
      data: { matricola: 'IND-0900', nome: 'Prova', cognome: 'Andamento', codiceFiscale: 'NDMPRV80A01H501Z', dataAssunzione: '2026-11-02', oreSettimanali: 40, tipoContratto: 'INDETERMINATO' },
    });
    await db.prisma.assenza.createMany({
      data: [
        { dipendenteId: nuovo.id, tipo: 'FERIE', dataInizio: '2026-11-04', dataFine: '2026-11-05', stato: 'APPROVATA' },
        { dipendenteId: nuovo.id, tipo: 'PERMESSO', dataInizio: '2026-11-10', dataFine: '2026-11-10', minutiPermesso: 120, stato: 'APPROVATA' },
        { dipendenteId: nuovo.id, tipo: 'FERIE', dataInizio: '2026-11-12', dataFine: '2026-11-12', stato: 'RICHIESTA' },
      ],
    });

    const prima = (await admin.chiama('GET', '/api/andamento/mesi')).corpo as { mesi: Mese[]; progetti: { minuti: number; costoLordoCent: number }[] };
    expect(prima.mesi.map((m) => m.mese)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);

    // Ore lavorate: stesse dei Riepiloghi dal 1° dicembre 2025 a oggi.
    const riepilogo = (await admin.chiama('POST', '/api/riepiloghi/dati', { da: '2025-12-01', a: OGGI_PROVA, dipendenteIds: [], progettoIds: [] })).corpo as { totale: { minuti: number } };
    const lavorati = prima.mesi.reduce((s, m) => s + m.minutiLavorati, 0);
    expect(lavorati).toBe(riepilogo.totale.minuti);
    expect(prima.progetti.reduce((s, p) => s + p.minuti, 0)).toBe(riepilogo.totale.minuti);

    // Il contributo del dipendente nuovo a novembre: lo si misura togliendolo e rifacendo il conto.
    // 16 giorni × 8 h = 128 h; meno 2 giorni di ferie (16 h) e 2 h di permesso → 110 h attese, 18 h di assenze.
    await db.prisma.assenza.deleteMany({ where: { dipendenteId: nuovo.id } });
    await db.prisma.dipendente.delete({ where: { id: nuovo.id } });
    const dopo = (await admin.chiama('GET', '/api/andamento/mesi')).corpo as { mesi: Mese[] };
    const novembre = (r: { mesi: Mese[] }) => r.mesi.find((m) => m.mese === '2026-11')!;
    expect(novembre(prima).minutiAttesi - novembre(dopo).minutiAttesi).toBe(110 * 60);
    expect(novembre(prima).minutiAssenze - novembre(dopo).minutiAssenze).toBe(18 * 60);
    // Prima dell'assunzione il dipendente nuovo non pesa: ottobre è uguale.
    expect(prima.mesi.find((m) => m.mese === '2026-10')).toEqual(dopo.mesi.find((m) => m.mese === '2026-10'));
  });
});
