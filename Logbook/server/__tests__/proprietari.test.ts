// "><(((º> sabusabu <º)))><"
/**
 * Più proprietari di Copilota (30/11/2026, richiesta dell'utente: «inserisci come proprietario
 * anche Gaetano.Petracca con i miei stessi privilegi»). LOGBOOK_PROPRIETARIO e
 * LOGBOOK_PROPRIETARIO_EMAIL accettano un elenco separato da virgole, abbinato per posizione:
 * ogni proprietario ha gli stessi poteri e i suoi codici arrivano alla sua email.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { creaImpronta } from '../auth/password';
import { proprietarioCon, proprietarioDaAmbiente, proprietariDi } from '../rotte/proprietario';
import type { Email } from '../servizi/email';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

const PASSWORD_SECONDO = 'SecondoTitolare2026';
let db: DbProva;
const posta: Email[] = [];
const proprietario = proprietarioDaAmbiente({
  LOGBOOK_PROPRIETARIO: `${CREDENZIALI_DEMO.admin.username}, Secondo.Titolare`,
  LOGBOOK_PROPRIETARIO_EMAIL: 'primo@esempio.it,secondo@esempio.it',
});
const opzioni = () => ({ oggi: () => OGGI_PROVA, proprietario, inviaEmail: async (e: Email) => void posta.push(e) });

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  await db.prisma.utente.create({ data: { username: 'secondo.titolare', passwordHash: await creaImpronta(PASSWORD_SECONDO), ruolo: 'ADMIN' } });
  await db.prisma.utente.create({ data: { username: 'hr.semplice', passwordHash: await creaImpronta('HrSemplice2026'), ruolo: 'ADMIN' } });
});
afterAll(async () => {
  await db.chiudi();
});

describe('elenco dei proprietari dal .env', () => {
  it('username in minuscolo, email abbinate per posizione, il primo è quello predefinito', () => {
    expect(proprietariDi(proprietario)).toEqual([
      { username: CREDENZIALI_DEMO.admin.username, email: 'primo@esempio.it' },
      { username: 'secondo.titolare', email: 'secondo@esempio.it' },
    ]);
    expect(proprietario.username).toBe(CREDENZIALI_DEMO.admin.username);
    expect(proprietario.email).toBe('primo@esempio.it');
    expect(proprietarioCon(proprietario, 'secondo.titolare')?.email).toBe('secondo@esempio.it');
    expect(proprietarioCon(proprietario, 'hr.semplice')).toBeUndefined();
  });

  it('un solo nome come prima; email mancante; variabile vuota', () => {
    expect(proprietariDi(proprietarioDaAmbiente({ LOGBOOK_PROPRIETARIO: 'Alessio_Mangiagi', LOGBOOK_PROPRIETARIO_EMAIL: 'a@esempio.it' })))
      .toEqual([{ username: 'alessio_mangiagi', email: 'a@esempio.it' }]);
    expect(proprietariDi(proprietarioDaAmbiente({ LOGBOOK_PROPRIETARIO: 'uno,due', LOGBOOK_PROPRIETARIO_EMAIL: 'uno@esempio.it' })))
      .toEqual([{ username: 'uno', email: 'uno@esempio.it' }, { username: 'due', email: undefined }]);
    expect(proprietariDi(proprietarioDaAmbiente({}))).toEqual([]);
    // configurazione dei test di prima (solo username/email): vale come elenco di uno
    expect(proprietariDi({ username: 'admin', email: 'x@esempio.it' })).toEqual([{ username: 'admin', email: 'x@esempio.it' }]);
  });
});

describe('due proprietari con gli stessi poteri', () => {
  it('tutti e due vedono la sezione del proprietario, ognuno con la sua email; un altro amministratore no', async () => {
    const server = await avviaServer(db.prisma, opzioni());
    try {
      const primo = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
      const secondo = await server.accedi('secondo.titolare', PASSWORD_SECONDO);
      const altro = await server.accedi('hr.semplice', 'HrSemplice2026');
      const statoSecondo = (await secondo.chiama('GET', '/api/proprietario/stato')).corpo;
      expect(statoSecondo.proprietario).toBe(true);
      expect(statoSecondo.emailMascherata).toMatch(/^s.*@esempio\.it$/);
      expect((await primo.chiama('GET', '/api/proprietario/stato')).corpo.emailMascherata).toMatch(/^p.*@esempio\.it$/);
      expect((await altro.chiama('GET', '/api/proprietario/stato')).corpo).toEqual({ proprietario: false });

      // elenco degli account: entrambi segnati proprietari; nessuno toglie il ruolo all'altro
      const account = (await secondo.chiama('GET', '/api/proprietario/account')).corpo as { id: number; username: string; proprietario: boolean }[];
      expect(account.filter((a) => a.proprietario).map((a) => a.username).sort()).toEqual([CREDENZIALI_DEMO.admin.username, 'secondo.titolare']);
      const idPrimo = account.find((a) => a.username === CREDENZIALI_DEMO.admin.username)!.id;
      expect((await secondo.chiama('PUT', `/api/proprietario/account/${idPrimo}/ruolo`, { ruolo: 'DIPENDENTE' })).stato).toBe(409);
      // il secondo dà il ruolo come il primo
      const idAltro = account.find((a) => a.username === 'hr.semplice')!.id;
      expect((await secondo.chiama('PUT', `/api/proprietario/account/${idAltro}/ruolo`, { ruolo: 'ADMIN' })).stato).toBe(200);

      // il codice per cancellare i dati va all'email di chi lo chiede
      const r = await secondo.chiama('POST', '/api/proprietario/cancellazione/codice');
      expect(r.stato).toBe(200);
      expect(posta.at(-1)?.a).toBe('secondo@esempio.it');
    } finally {
      await server.chiudi();
    }
  });

  it('codice di accesso da un PC nuovo: ognuno lo riceve alla sua email', async () => {
    const server = await avviaServer(db.prisma, { ...opzioni(), codiceAccesso: true });
    try {
      const r = await server.anonimo.chiama('POST', '/api/auth/login', { username: 'Secondo.Titolare', password: PASSWORD_SECONDO });
      expect(r.corpo).toMatchObject({ ok: false, codiceRichiesto: true });
      expect(posta.at(-1)?.a).toBe('secondo@esempio.it');
    } finally {
      await server.chiudi();
    }
  });
});
