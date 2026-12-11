// "><(((º> sabusabu <º)))><"
/**
 * Scheda completa del progetto per la stampa (11/12/2026), GET /api/costi-progetti/:id/scheda
 * (server/rotte/costi-progetti.ts), usata da src/pagine/StampaProgetto.tsx.
 *
 * Un progetto nuovo con ore, note spese in tutti gli stati, documentazione e note: i numeri attesi
 * si calcolano a mano. Si controlla anche che la scheda sia solo per HR (ci sono i costi).
 *
 * In fondo: i dati del progetto nei Riepiloghi (vista per progetto, a schermo e nell'Excel), richiesta
 * dell'11/12/2026 «nelle stampe aggiungi i dati del progetto».
 */
import ExcelJS from 'exceljs';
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

describe('GET /api/costi-progetti/:id/scheda', () => {
  it('dati, assegnati, manodopera, note spese contate solo se approvate o rimborsate, documentazione e note; solo HR', async () => {
    const admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
    const mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
    const utenteAdmin = await db.prisma.utente.findFirstOrThrow({ where: { username: CREDENZIALI_DEMO.admin.username } });
    const rossi = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Rossi' } });
    const esposito = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Esposito' } });
    await db.prisma.pagaOraria.deleteMany({ where: { dipendenteId: { in: [rossi.id, esposito.id] } } });
    await db.prisma.pagaOraria.create({ data: { dipendenteId: rossi.id, dalMese: '2020-01', alMese: null, lordoCent: 3000, nettoCent: 2000 } });
    await db.prisma.pagaOraria.create({ data: { dipendenteId: esposito.id, dalMese: '2020-01', alMese: null, lordoCent: 2400, nettoCent: null } });

    const p = await db.prisma.progetto.create({
      data: {
        codice: 'PRG-STAMPA', nome: 'Prova della stampa', cliente: 'Cliente di prova', dataInizio: '2026-09-01', dataFine: '2027-03-31',
        maxMinutiGiorno: 540, descrizione: 'Rifacimento copertura', commessaSkytower: '101-003', preventivoManodoperaCent: 50000, preventivoOre: 10,
      },
    });
    await db.prisma.assegnazioneProgetto.create({ data: { progettoId: p.id, dipendenteId: rossi.id, caposquadra: true } });
    await db.prisma.assegnazioneProgetto.create({ data: { progettoId: p.id, dipendenteId: esposito.id } });
    const fascia = (dipendenteId: number, data: string, oraInizio: string, oraFine: string) => ({ progettoId: p.id, dipendenteId, data, oraInizio, oraFine });
    await db.prisma.registrazioneOraria.createMany({
      data: [
        fascia(rossi.id, '2026-09-15', '08:00', '12:00'), // 4 h × 30 € = 120 €, netto 80 €
        fascia(esposito.id, '2026-10-06', '13:00', '15:30'), // 2,5 h × 24 € = 60 €, netto non noto
      ],
    });
    const spesa = (stato: 'RICHIESTA' | 'APPROVATA' | 'RIFIUTATA' | 'RIMBORSATA', importoCent: number) =>
      ({ dipendenteId: rossi.id, progettoId: p.id, data: '2026-10-01', categoria: 'MATERIALE' as const, importoCent, descrizione: `Spesa ${stato}`, stato });
    await db.prisma.notaSpesa.createMany({ data: [spesa('APPROVATA', 1000), spesa('RIMBORSATA', 2500), spesa('RICHIESTA', 700), spesa('RIFIUTATA', 9900)] });
    await db.prisma.documentoProgetto.create({ data: { progettoId: p.id, autoreId: utenteAdmin.id, data: '2026-10-02', titolo: 'Getto solaio', percentuale: 30 } });
    await db.prisma.documentoProgetto.create({ data: { progettoId: p.id, autoreId: utenteAdmin.id, data: '2026-10-09', titolo: 'Verbale', percentuale: null } });
    await db.prisma.notaProgetto.create({ data: { progettoId: p.id, autoreId: utenteAdmin.id, testo: 'Accesso dal cancello nord' } });

    // I costi sono di HR: il dipendente non legge la scheda.
    expect((await mario.chiama('GET', `/api/costi-progetti/${p.id}/scheda`)).stato).toBe(403);
    expect((await admin.chiama('GET', '/api/costi-progetti/999999/scheda')).stato).toBe(404);

    const r = await admin.chiama('GET', `/api/costi-progetti/${p.id}/scheda`);
    expect(r.stato).toBe(200);
    const s = r.corpo as any;
    expect(s.progetto).toMatchObject({ codice: 'PRG-STAMPA', cliente: 'Cliente di prova', dataFine: '2027-03-31', maxMinutiGiorno: 540, descrizione: 'Rifacimento copertura', commessaSkytower: '101-003' });
    expect(s.assegnati.map((a: any) => [a.cognome, a.caposquadra])).toEqual([['Esposito', false], ['Rossi', true]]);
    expect(s.manodopera).toMatchObject({ minuti: 390, costoLordoCent: 18000, costoNettoCent: 8000, primoGiorno: '2026-09-15', ultimoGiorno: '2026-10-06' });
    expect(s.manodopera.perMese).toEqual([
      { mese: '2026-09', minuti: 240, costoLordoCent: 12000, costoNettoCent: 8000 },
      { mese: '2026-10', minuti: 150, costoLordoCent: 6000, costoNettoCent: 0 },
    ]);
    expect(s.manodopera.perDipendente.find((d: any) => d.dipendenteId === rossi.id)).toMatchObject({ minuti: 240, costoOrarioLordoCent: 3000, costoLordoCent: 12000 });
    // Preventivo: 180 € su 500 € = 36%; 6,5 ore su 10 = 65%.
    expect(s.preventivo).toEqual({ manodoperaCent: 50000, ore: 10, percentualeCosto: 36, percentualeOre: 65 });
    // Note spese: contano approvate (10 €) e rimborsate (25 €); in attesa e rifiutate a parte.
    expect(s.noteSpese).toMatchObject({ approvateCent: 1000, rimborsateCent: 2500, inAttesaCent: 700, rifiutateCent: 9900 });
    expect(s.noteSpese.elenco).toHaveLength(4);
    expect(s.costi).toEqual({ manodoperaLordoCent: 18000, manodoperaNettoCent: 8000, noteSpeseCent: 3500, totaleCent: 21500 });
    // Avanzamento: l'ultima percentuale dichiarata (il verbale più recente non ne ha).
    expect(s.avanzamento).toEqual({ percentuale: 30, data: '2026-10-02' });
    expect(s.documentazione.map((d: any) => d.titolo)).toEqual(['Verbale', 'Getto solaio']);
    expect(s.note).toEqual([expect.objectContaining({ testo: 'Accesso dal cancello nord' })]);
  });
});

describe('dati del progetto nei Riepiloghi', () => {
  const PERIODO = { da: '2026-09-01', a: '2026-10-31' };

  it('la vista per progetto riceve date e commessa; l\'Excel ha Cliente, Inizio, Fine, Stato e Commessa, tolti con la spunta', async () => {
    const admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
    const p = await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-STAMPA' } });

    const dati = await admin.chiama('POST', '/api/riepiloghi/dati', { ...PERIODO, progettoIds: [p.id] });
    expect(dati.stato).toBe(200);
    expect((dati.corpo as any).progetti.find((r: any) => r.id === p.id)).toMatchObject({ dataInizio: '2026-09-01', dataFine: '2027-03-31', commessaSkytower: '101-003', cliente: 'Cliente di prova' });

    /** Intestazioni e riga del progetto nel foglio «Per progetto». */
    const foglioPerProgetto = async (config: object) => {
      const r = await admin.chiama('POST', '/api/riepiloghi/excel', { ...PERIODO, progettoIds: [p.id], config: { viste: ['perProgetto'], ...config } });
      expect(r.stato).toBe(200);
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(r.corpo as ArrayBuffer);
      const foglio = libro.getWorksheet('Per progetto')!;
      let intestazioni: unknown[] = [];
      let riga: unknown[] = [];
      foglio.eachRow((r) => {
        const valori = (r.values as unknown[]).slice(1);
        if (valori.includes('Codice')) intestazioni = valori;
        if (valori[0] === 'PRG-STAMPA') riga = valori;
      });
      return Object.fromEntries(intestazioni.map((t, i) => [String(t), riga[i]]));
    };
    const conDati = await foglioPerProgetto({});
    expect(conDati).toMatchObject({ Cliente: 'Cliente di prova', Inizio: '01/09/2026', Fine: '31/03/2027', Stato: 'Attivo', Commessa: '101-003' });
    const senza = await foglioPerProgetto({ colonne: { datiProgetto: false } });
    expect(Object.keys(senza)).not.toContain('Inizio');
    expect(Object.keys(senza)).not.toContain('Cliente');
  });
});
