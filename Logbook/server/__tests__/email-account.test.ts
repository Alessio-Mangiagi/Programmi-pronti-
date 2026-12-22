// "><(((º> sabusabu <º)))><"
/**
 * Indirizzo degli account senza scheda dipendente (LOGBOOK_EMAIL_ACCOUNT, 22/12/2026): il codice per
 * la password nuova va all'indirizzo scritto per quell'account, e a nessun altro.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { semina } from '../../prisma/seed';
import { creaImpronta } from '../auth/password';
import { emailAccountDaAmbiente, type Email } from '../servizi/email';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

describe('LOGBOOK_EMAIL_ACCOUNT', () => {
  it('legge le coppie nome:indirizzo, con virgola, punto e virgola o a-capo; scarta quelle scritte male', () => {
    const m = emailAccountDaAmbiente({ LOGBOOK_EMAIL_ACCOUNT: ' Gaetano.Petracca : g.petracca@azienda.it ,\nanna:anna@azienda.it; senza-indirizzo, luca:non-un-indirizzo' } as NodeJS.ProcessEnv);
    expect([...m]).toEqual([['gaetano.petracca', 'g.petracca@azienda.it'], ['anna', 'anna@azienda.it']]);
    expect(emailAccountDaAmbiente({} as NodeJS.ProcessEnv).size).toBe(0);
  });
});

describe('codice per un amministratore senza scheda dipendente', () => {
  let db: DbProva;
  let server: Awaited<ReturnType<typeof avviaServer>>;
  const posta: Email[] = [];
  const prima = process.env.LOGBOOK_EMAIL_ACCOUNT;

  beforeAll(async () => {
    db = await creaDbProva();
    await semina(db.prisma, OGGI_PROVA);
    await db.prisma.utente.create({ data: { username: 'capo.cantiere', passwordHash: await creaImpronta('Cantiere-Prova-2026!'), ruolo: 'ADMIN' } });
    await db.prisma.utente.create({ data: { username: 'altro.admin', passwordHash: 'x', ruolo: 'ADMIN' } });
    process.env.LOGBOOK_EMAIL_ACCOUNT = 'capo.cantiere:capo@prova.it';
    server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, inviaEmail: async (e) => void posta.push(e), proprietario: { username: 'admin', email: 'titolare@prova.it' } });
  });
  afterAll(async () => {
    if (prima === undefined) delete process.env.LOGBOOK_EMAIL_ACCOUNT;
    else process.env.LOGBOOK_EMAIL_ACCOUNT = prima;
    await server.chiudi();
    await db.chiudi();
  });

  it('il codice va al suo indirizzo, mai a quello del proprietario; chi non è nell’elenco non riceve niente', async () => {
    const chiedi = (username: string) => server.anonimo.chiama('POST', '/api/auth/dimenticata', { username });
    expect((await chiedi('capo.cantiere')).stato).toBe(200);
    expect((await chiedi('altro.admin')).stato).toBe(200);
    for (let i = 0; i < 100 && posta.length < 1; i++) await new Promise((ok) => setTimeout(ok, 20));
    await new Promise((ok) => setTimeout(ok, 200));
    expect(posta.map((e) => e.a)).toEqual(['capo@prova.it']);
  });

  it('all’accesso entra con la sola password: l’indirizzo di LOGBOOK_EMAIL_ACCOUNT non serve al codice di accesso', async () => {
    const prima = posta.length;
    const r = await server.anonimo.chiama('POST', '/api/auth/login', { username: 'capo.cantiere', password: 'Cantiere-Prova-2026!' });
    expect(r.stato).toBe(200);
    expect((r.corpo as { codiceRichiesto?: boolean }).codiceRichiesto).toBeUndefined();
    await new Promise((ok) => setTimeout(ok, 200));
    expect(posta.length).toBe(prima);
  });
});
