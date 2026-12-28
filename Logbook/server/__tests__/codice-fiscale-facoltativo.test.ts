// "><(((º> sabusabu <º)))><"
/**
 * Codice fiscale facoltativo (28/12/2026): scheda, import massivo e file esportati funzionano per chi non ce l'ha;
 * quando è scritto resta controllato e unico. Dato di partenza: i dipendenti di esempio di prisma/seed.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, importMassivo: ['admin'] });
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
});
afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const scheda = (matricola: string, altro: Record<string, unknown> = {}) => ({
  matricola, nome: 'Anna', cognome: 'Verdi', codiceFiscale: '', dataAssunzione: '2026-11-02', tipoContratto: 'INDETERMINATO', oreSettimanali: 40, ...altro,
});

describe('scheda', () => {
  it('più dipendenti senza codice fiscale; scritto resta controllato e unico; si può togliere', async () => {
    const a = await admin.chiama('POST', '/api/dipendenti', scheda('200'));
    expect(a.stato).toBe(201);
    expect(a.corpo.codiceFiscale).toBeNull();
    // spazi e campo assente valgono come vuoto, e due vuoti non sono un doppione
    expect((await admin.chiama('POST', '/api/dipendenti', scheda('201', { codiceFiscale: '   ' }))).stato).toBe(201);
    expect((await admin.chiama('POST', '/api/dipendenti', scheda('202', { codiceFiscale: undefined }))).stato).toBe(201);
    expect((await admin.chiama('POST', '/api/dipendenti', scheda('203', { codiceFiscale: 'SBAGLIATO' }))).corpo.campi.codiceFiscale).toMatch(/16 caratteri/);
    const rossi = await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } });
    expect((await admin.chiama('POST', '/api/dipendenti', scheda('204', { codiceFiscale: rossi.codiceFiscale }))).stato).toBe(409);
    const tolto = await admin.chiama('PUT', `/api/dipendenti/${rossi.id}`, scheda('1', { nome: 'Mario', cognome: 'Rossi', dataAssunzione: rossi.dataAssunzione }));
    expect(tolto.stato).toBe(200);
    expect((await db.prisma.dipendente.findUniqueOrThrow({ where: { id: rossi.id } })).codiceFiscale).toBeNull();
  });
});

describe('import massivo', () => {
  const invia = (percorso: string, righe: string[][]) => admin.chiama('POST', `/api/import-massivo/${percorso}`, undefined, { grezzo: Buffer.from(JSON.stringify({ tipo: 'dipendenti', righe })) });
  const riga = (matricola: string, cognome: string, paga: string) => [matricola, cognome, 'Luca', '', 'IND', '40', '02/11/2026', '', '', '', '', '', paga, ''];

  it('righe senza codice fiscale: ognuna con la sua paga; ricaricate risultano già presenti', async () => {
    const righe = [riga('210', 'Neri', '20'), riga('211', 'Gialli', '25')];
    expect((await invia('conferma', righe)).corpo).toMatchObject({ salvate: 2 });
    for (const [matricola, lordoCent] of [['IND-0210', 2000], ['IND-0211', 2500]] as const) {
      const d = await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola }, include: { paghe: true } });
      expect(d.paghe.map((p) => p.lordoCent)).toEqual([lordoCent]);
    }
    expect((await invia('anteprima', righe)).corpo.riepilogo).toMatchObject({ nuove: 0, presenti: 2, conErrori: 0 });
    // stesso numero ma un'altra persona: resta un errore
    expect((await invia('anteprima', [riga('210', 'Bruni', '20')])).corpo.riepilogo).toMatchObject({ conErrori: 1 });
  });
});

describe('esportazioni', () => {
  it('file per il consulente ed elenchi escono anche senza codice fiscale', async () => {
    expect((await admin.chiama('POST', '/api/esporta/consulente', { da: '2026-11-01', a: '2026-11-30' })).stato).toBe(200);
    expect((await admin.chiama('GET', '/api/dashboard')).stato).toBe(200);
  });
});
