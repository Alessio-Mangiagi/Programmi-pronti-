// "><(((º> sabusabu <º)))><"
/**
 * Password del Portale della suite valida anche in Copilota (17/12/2026, auth/password-portale.ts).
 *
 * Prima parte: il login con una verifica del Portale finta (nessuna rete), per le regole di
 * Copilota: vale solo per la stessa persona, solo per un account attivo, la password propria
 * resta valida. Seconda parte: la verifica predefinita contro un Portale finto in HTTP, per il
 * contratto con portale/server.js (rotta, token, corpo) e per quando deve restare spenta.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { verificaPortalePredefinita, type VerificaPortale } from '../auth/password-portale';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

/** Password che il Portale finto accetta per mario.rossi, diversa da quella di Copilota. */
const PASSWORD_PORTALE = 'Portale-Suite-2026';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
/** Chiamate ricevute dalla verifica finta: login e ip. */
const chiamate: { login: string; ip: string }[] = [];
/** Username che il Portale finto restituisce (di solito lo stesso del login). */
let usernameDalPortale: (login: string) => string = (login) => login;

const verificaFinta: VerificaPortale = async (login, password, ip) => {
  chiamate.push({ login, ip });
  return password === PASSWORD_PORTALE ? { username: usernameDalPortale(login) } : null;
};

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, verificaPortale: verificaFinta });
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

afterEach(() => {
  chiamate.length = 0;
  usernameDalPortale = (login) => login;
});

const login = (username: string, password: string) => server.anonimo.chiama('POST', '/api/auth/login', { username, password });

describe('login con la password del Portale', () => {
  it('la password del Portale apre Copilota e il registro lo dice', async () => {
    const r = await login('mario.rossi', PASSWORD_PORTALE);
    expect(r.stato).toBe(200);
    expect(chiamate).toEqual([{ login: 'mario.rossi', ip: expect.any(String) }]);
    const riga = await db.prisma.registroAttivita.findFirst({ where: { username: 'mario.rossi' }, orderBy: { id: 'desc' } });
    expect(riga?.azione).toBe('Accesso riuscito con la password del Portale');
  });

  it('la password propria di Copilota resta valida e non disturba il Portale', async () => {
    expect((await login('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti)).stato).toBe(200);
    expect(chiamate).toHaveLength(0);
  });

  it('password sbagliata per entrambi: 401 come prima', async () => {
    expect((await login('mario.rossi', 'sbagliata-del-tutto')).stato).toBe(401);
    expect(chiamate).toHaveLength(1);
  });

  it('il Portale riconosce un\'altra persona: non si entra', async () => {
    usernameDalPortale = () => 'giulia.bianchi';
    expect((await login('mario.rossi', PASSWORD_PORTALE)).stato).toBe(401);
  });

  it('nome che in Copilota non esiste: 401, e il Portale si interroga lo stesso (nessun indizio)', async () => {
    expect((await login('nessuno.qui', PASSWORD_PORTALE)).stato).toBe(401);
    expect(chiamate).toHaveLength(1);
  });

  it('account di Copilota disattivato: la password del Portale non lo riapre', async () => {
    await db.prisma.utente.update({ where: { username: 'giuseppe.russo' }, data: { attivo: false } });
    expect((await login('giuseppe.russo', PASSWORD_PORTALE)).stato).toBe(401);
  });
});

describe('verifica predefinita (contratto con il Portale)', () => {
  const ambiente = { ...process.env };
  afterEach(() => {
    process.env = { ...ambiente };
  });

  it('spenta con LOGBOOK_PASSWORD_PORTALE=0 o COSEDIL_SSO=off', () => {
    process.env.SUITE_TOKEN = 'token-prova';
    process.env.LOGBOOK_PASSWORD_PORTALE = '0';
    expect(verificaPortalePredefinita()).toBeNull();
    delete process.env.LOGBOOK_PASSWORD_PORTALE;
    process.env.COSEDIL_SSO = 'off';
    expect(verificaPortalePredefinita()).toBeNull();
  });

  it('chiama /api/verifica-password con token, app "logbook" e IP; Portale giù = null', async () => {
    const ricevute: { url?: string; token?: string; corpo: Record<string, unknown> }[] = [];
    const portale = http.createServer((req, res) => {
      let testo = '';
      req.on('data', (c) => (testo += c));
      req.on('end', () => {
        const corpo = JSON.parse(testo) as Record<string, unknown>;
        ricevute.push({ url: req.url, token: req.headers['x-suite-token'] as string, corpo });
        const giusta = corpo.password === PASSWORD_PORTALE;
        res.writeHead(giusta ? 200 : 401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(giusta ? { ok: true, username: 'Mario.Rossi', admin: false } : { ok: false }));
      });
    });
    portale.listen(0, '127.0.0.1');
    await new Promise((ok) => portale.once('listening', ok));
    try {
      process.env.SUITE_TOKEN = 'token-prova';
      delete process.env.LOGBOOK_PASSWORD_PORTALE;
      delete process.env.COSEDIL_SSO;
      process.env.COSEDIL_PORTAL = `http://127.0.0.1:${(portale.address() as AddressInfo).port}/`;
      const verifica = verificaPortalePredefinita();
      expect(verifica).not.toBeNull();
      expect(await verifica!('mario.rossi', PASSWORD_PORTALE, '10.0.0.7')).toEqual({ username: 'mario.rossi' });
      expect(await verifica!('mario.rossi', 'sbagliata', '10.0.0.7')).toBeNull();
      expect(ricevute[0]).toEqual({
        url: '/api/verifica-password',
        token: 'token-prova',
        corpo: { login: 'mario.rossi', password: PASSWORD_PORTALE, app: 'logbook', ip: '10.0.0.7' },
      });
    } finally {
      await new Promise<void>((ok) => portale.close(() => ok()));
    }
    // Portale spento: nessuna eccezione, vale solo la password di Copilota
    expect(await verificaPortalePredefinita()!('mario.rossi', PASSWORD_PORTALE, '10.0.0.7')).toBeNull();
  });
});
