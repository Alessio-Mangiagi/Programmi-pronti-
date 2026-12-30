// "><(((º> sabusabu <º)))><"
/**
 * falleGruppoBGate.test.ts — le falle del rapporto «gruppo B» corrette il 30/12/2026, provate col gate
 * del portale ACCESO (in produzione è sempre acceso; il rapporto le aveva provate solo a gate spento):
 *   n. 4  account DDT disattivato o eliminato dalla pagina admin: la sessione già aperta della stessa
 *         persona del portale smette di valere (prima il ramo «stessa persona» non guardava l'account);
 *   n. 9  il proxy /magazzino non inoltra le GET «da file statico» che il gate lascia passare senza
 *         guardare la sessione; chi è abilitato solo al Magazzino continua a entrarci;
 *   n. 2  prompt personalizzati: creatore riconosciuto anche quando lo username del portale e quello
 *         dell'account DDT differiscono per le maiuscole, e nessun altro li modifica.
 * Portale e Magazzino sono finti (due server locali su porte libere); l'app si carica DOPO aver acceso
 * il gate, perché shared/sso legge l'ambiente quando viene caricato (come in loginUnico.test.ts).
 */
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import type { Express } from 'express';
import request from 'supertest';
import { randomUUID as uuidv4 } from 'crypto';

// Registro commesse finto: quello vero sta nei dati del portale e i test non lo leggono.
jest.mock('../../../shared/suite/suite_link.js', () => {
  const vero = jest.requireActual('../../../shared/suite/suite_link.js');
  return { ...vero, commesse: () => [], trovaCommessa: () => null };
});

const SUFFISSO = uuidv4().slice(0, 6);
const PW = 'password-lunga-1';
const CARTELLA = '__test_falle_b_gate__';
// Persone del portale finto (cookie sid → identità; app = programmi abilitati).
const PERSONE: Record<string, { username: string; nome: string; admin: boolean; app: string[] }> = {
  bianchi: { username: `l.bianchi.${SUFFISSO}`, nome: 'Luca Bianchi', admin: false, app: ['ddt'] },
  verdi: { username: `p.verdi.${SUFFISSO}`, nome: 'Paola Verdi', admin: false, app: ['ddt'] },
  neri: { username: `g.neri.${SUFFISSO}`, nome: 'Gino Neri', admin: false, app: ['ddt'] },
  grasso: {
    username: `s.grasso.${SUFFISSO}`,
    nome: 'Salvo Grasso',
    admin: false,
    app: ['magazzino'],
  },
};
const portale = http.createServer((req, res) => {
  const u = new URL(req.url || '/', 'http://portale');
  const sid = /(?:^|;\s*)sid=([^;]+)/.exec(String(req.headers.cookie || ''))?.[1] || '';
  const p = PERSONE[sid];
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname !== '/api/verify' || !p) return res.writeHead(401).end('{}');
  const chiesta = u.searchParams.get('app') || '';
  // come il portale vero: "DDT e Magazzino" (id ddt) comprende il Magazzino, con diretto: false
  const diretto = p.app.includes(chiesta);
  const comprende = chiesta === 'ddt' && p.app.includes('magazzino');
  if (!diretto && !comprende)
    return res.writeHead(403).end(JSON.stringify({ username: p.username }));
  res.writeHead(200).end(
    JSON.stringify({
      ok: true,
      username: p.username,
      nome: p.nome,
      ruolo: 'utente',
      admin: p.admin,
      email: null,
      diretto,
    })
  );
});

const visti: string[] = [];
const fintoMagazzino = http.createServer((req, res) => {
  visti.push(`${req.method} ${req.url}`);
  res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
});
const porta = (s: net.Server) => (s.address() as net.AddressInfo).port;

let app: Express;
let users: typeof import('../models/users');
let prompt: typeof import('../batch/promptCustom');
let dataRoot = '';
const prima = {
  sso: process.env.COSEDIL_SSO,
  portal: process.env.COSEDIL_PORTAL,
  magazzino: process.env.SUITE_URL_MAGAZZINO,
};
const creati: string[] = [];

beforeAll(async () => {
  await new Promise<void>((r) => portale.listen(0, '127.0.0.1', () => r()));
  await new Promise<void>((r) => fintoMagazzino.listen(0, '127.0.0.1', () => r()));
  process.env.COSEDIL_SSO = 'on';
  process.env.COSEDIL_PORTAL = `http://127.0.0.1:${porta(portale)}`;
  process.env.SUITE_URL_MAGAZZINO = `http://127.0.0.1:${porta(fintoMagazzino)}/api`;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  app = require('../app').default;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  users = require('../models/users');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  prompt = require('../batch/promptCustom');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  dataRoot = require('../routes/helpers').DATA_ROOT;
});
afterAll(async () => {
  process.env.COSEDIL_SSO = prima.sso;
  process.env.COSEDIL_PORTAL = prima.portal;
  process.env.SUITE_URL_MAGAZZINO = prima.magazzino;
  for (const id of creati) users.deleteUser(id);
  for (const p of Object.values(PERSONE)) {
    const u = users.findUserByUsernameCI(p.username);
    if (u) users.deleteUser(u.id);
  }
  fs.rmSync(path.join(dataRoot, CARTELLA), { recursive: true, force: true });
  fs.rmSync(prompt.PROMPT_CUSTOM_PATH, { force: true });
  await new Promise((r) => portale.close(r));
  await new Promise((r) => fintoMagazzino.close(r));
});

/** Account DDT fatto a mano da un amministratore, con la sua cartella dati. */
function accountDdt(username: string): string {
  const id = uuidv4();
  users.createUser(id, username, PW, CARTELLA, username, false);
  creati.push(id);
  return id;
}

/** Browser finto: cookie del portale (sid, se c'è) + cookie di sessione del Lettore DDT (ddt_sid). */
function browser(sid = '') {
  let ddt = '';
  const cookie = () => [sid ? `sid=${sid}` : '', ddt].filter(Boolean).join('; ');
  const tieni = (r: request.Response) => {
    const c = ([] as string[])
      .concat(r.headers['set-cookie'] || [])
      .find((x) => x.startsWith('ddt_sid='));
    if (c) ddt = c.split(';')[0];
    return r;
  };
  const con = (t: request.Test) => (cookie() ? t.set('Cookie', cookie()) : t);
  return {
    get: async (url: string) => tieni(await con(request(app).get(url))),
    post: async (url: string, corpo: object) =>
      tieni(await con(request(app).post(url)).send(corpo)),
    delete: async (url: string) => tieni(await con(request(app).delete(url))),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 4 (gate acceso) — account DDT disattivato o eliminato con la sessione aperta', () => {
  test('disattivato dalla pagina admin: la stessa persona del portale non lavora più; riattivato, rientra', async () => {
    const id = accountDdt(PERSONE.bianchi.username);
    const b = browser('bianchi');
    expect((await b.get('/auth/me')).status).toBe(200);
    expect((await b.get('/paniere')).status).toBe(200);

    users.setUserDisabled(id, true); // quello che fa POST /admin/api/users/:id/disabled
    expect((await b.get('/paniere')).status).toBe(401);
    expect((await b.post('/versions', { name: 'x', data: {} })).status).toBe(401);
    expect((await b.get('/auth/me')).status).toBe(401);
    // il web non mostra un login: spiega che l'account è disattivato
    expect((await b.get('/guscio/stato')).body.ddt).toEqual({
      account: false,
      motivo: 'disattivato',
    });

    // riattivato: col portale non serve un login, la sessione si riapre da sola alla visita dopo
    users.setUserDisabled(id, false);
    expect((await b.get('/auth/me')).status).toBe(200);
    expect((await b.get('/paniere')).status).toBe(200);
  });

  test('eliminato: la sessione di prima si chiude; l’account rinasce dal portale SENZA la commessa di prima', async () => {
    const id = accountDdt(PERSONE.neri.username);
    const b = browser('neri');
    expect((await b.get('/paniere')).status).toBe(200);

    users.deleteUser(id); // quello che fa DELETE /admin/api/users/:id
    const dati = await b.get('/paniere');
    expect(dati.status).toBe(403);
    expect(dati.body.codice).toBe('COMMESSA_DA_SCEGLIERE');
    // è un account nuovo (creato dal portale al primo ingresso), non quello eliminato
    const nuovo = users.findUserByUsernameCI(PERSONE.neri.username)!;
    expect(nuovo.id).not.toBe(id);
    expect(nuovo).toMatchObject({ creatoDalPortale: true, commessaId: '', isAdmin: false });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 9 (gate acceso) — proxy /magazzino', () => {
  beforeEach(() => {
    visti.length = 0;
  });

  test('senza cookie: le GET «da file statico» che il gate lascia passare non arrivano al Magazzino', async () => {
    const anon = browser();
    expect((await anon.get('/magazzino/qualunque.png')).status).toBe(401);
    expect((await anon.get('/magazzino/%61pi/mezzi.png')).status).toBe(401);
    expect((await anon.get('/magazzino/%61pi/admin/utenti/x.txt')).status).toBe(401);
    expect((await anon.get('/magazzino/api/mezzi')).status).toBe(401); // questa la ferma già il gate
    expect(visti).toEqual([]);
  });

  test('i file pubblici del Magazzino passano; chi è abilitato solo al Magazzino usa le sue API', async () => {
    expect((await browser().get('/magazzino/static/js/app.js')).status).toBe(200);
    expect((await browser().get('/magazzino/sw.js')).status).toBe(200);
    const g = browser('grasso');
    expect((await g.get('/magazzino/api/mezzi')).status).toBe(200);
    expect((await g.post('/magazzino/api/movimenti', { tipo: 'carico' })).status).toBe(200);
    expect(visti).toEqual([
      'GET /static/js/app.js',
      'GET /sw.js',
      'GET /api/mezzi',
      'POST /api/movimenti',
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 2 (gate acceso) — prompt personalizzati', () => {
  const TESTO = `Estrai i DDT dal PDF. Rispondi SOLO con questo JSON:
{"summary":"x","sheets":[{"name":"Dettaglio","headers":["N°DDT","Quantità"],"rows":[]}]}`;

  test('il creatore è la persona del portale, anche se l’account DDT ha le maiuscole diverse; gli altri no', async () => {
    fs.rmSync(prompt.PROMPT_CUSTOM_PATH, { force: true });
    // account DDT fatto a mano con le maiuscole: il portale lo riconosce lo stesso (username senza maiuscole)
    accountDdt(PERSONE.verdi.username.toUpperCase());
    if (!users.findUserByUsernameCI(PERSONE.bianchi.username)) accountDdt(PERSONE.bianchi.username);
    const v = browser('verdi');
    const b = browser('bianchi');

    const creato = await v.post('/prompts/custom', { label: 'Cava', text: TESTO });
    expect(creato.status).toBe(200);
    const id = creato.body.prompt.id;
    expect(creato.body.prompt.creatoDa).toBe(PERSONE.verdi.username);

    // un'altra persona non lo riscrive e non lo cancella
    const riscritto = await b.post('/prompts/custom', {
      id,
      label: 'Cava',
      text: `MANOMESSO ${TESTO}`,
    });
    expect(riscritto.status).toBe(403);
    expect((await b.delete(`/prompts/custom/${id}`)).status).toBe(403);
    expect(prompt.getPromptCustom(id)?.text).toBe(TESTO);

    // chi l'ha creato lo modifica e lo cancella (prima la cancellazione guardava solo lo username
    // dell'account DDT, qui in maiuscolo: il creatore stesso riceveva 403)
    const suo = await v.post('/prompts/custom', {
      id,
      label: 'Cava',
      description: 'v2',
      text: TESTO,
    });
    expect(suo.status).toBe(200);
    expect(prompt.getPromptCustom(id)?.aggiornatoDa).toBe(PERSONE.verdi.username);
    expect((await v.delete(`/prompts/custom/${id}`)).status).toBe(200);
    expect(prompt.getPromptCustom(id)).toBeUndefined();
  });
});
