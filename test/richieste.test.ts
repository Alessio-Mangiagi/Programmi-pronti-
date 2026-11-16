/**
 * Richieste di account: chi non ha un account lo chiede, l'amministratore riceve un'email e approva o
 * rifiuta. La rotta è pubblica: si controllano anche le difese (trappola, limite per PC, password deboli,
 * escape nell'email, link costruito dall'indirizzo ufficiale e non dalla richiesta).
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../server/db/index';
import { app, comeAdmin, comeUtente } from './aiuti';

let a: Awaited<ReturnType<typeof app>>;
let admin: Awaited<ReturnType<typeof comeAdmin>>;
const email: Array<{ to: string[]; subject: string; html: string; text: string }> = [];

const richiesta = (dati: Record<string, string>) =>
  request(a).post('/auth/richiesta').set('Host', 'sito-ostile.example').send({
    nome: 'Sara Longo',
    email: 'sara.longo@example.it',
    username: 'sara.longo',
    password: 'Betoniera-Gialla-7',
    nota: 'Capocantiere 208-148',
    ...dati,
  });

beforeAll(async () => {
  process.env.RESEND_API_KEY = 'chiave-di-prova';
  process.env.ADMIN_EMAIL = 'admin@example.it';
  process.env.APP_URL = 'https://ddt.example.it';
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).startsWith('https://api.resend.com/')) {
      email.push(JSON.parse(String((init as RequestInit).body)));
      return new Response('{"id":"x"}', { status: 200 });
    }
    throw new Error(`fetch inatteso: ${url}`);
  });
  a = await app();
  admin = await comeAdmin(a);
  await admin.post('/admin/api/commesse').send({ codice: '208-148', nome: 'Augusta - RFI Bypass ferroviario' });
});

afterAll(() => {
  vi.restoreAllMocks();
  delete process.env.RESEND_API_KEY;
  delete process.env.ADMIN_EMAIL;
  delete process.env.APP_URL;
});

// il limite per PC conta fra un test e l'altro: si riparte puliti
beforeEach(async () => {
  await (await db()).esegui("DELETE FROM tentativi WHERE chiave LIKE 'richiesta:%'");
  email.length = 0;
});

describe('richieste di account', () => {
  it("la richiesta arriva all'amministratore per email, con i dati in chiaro e il link ufficiale", async () => {
    const r = await richiesta({ nome: 'Sara <script>alert(1)</script> Longo' });
    expect(r.status).toBe(201);
    expect(email).toHaveLength(1);
    const m = email[0];
    expect(m.to).toEqual(['admin@example.it']);
    expect(m.subject).toContain('sara.longo');
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    // il link viene da APP_URL, non dall'intestazione Host mandata da chi compila il modulo
    expect(m.html).toContain('https://ddt.example.it/admin#richieste');
    expect(m.html + m.text).not.toContain('sito-ostile');
    // la password non viaggia mai per email
    expect(m.html + m.text).not.toContain('Betoniera-Gialla-7');
  });

  it('prima della decisione non si entra', async () => {
    const l = await request(a).post('/auth/login').send({ username: 'sara.longo', password: 'Betoniera-Gialla-7' });
    expect(l.status).toBe(401);
  });

  it('difese: dati non validi, nome occupato, campo trappola, limite per PC', async () => {
    expect((await richiesta({ username: 'luca.ferro', password: '1234567890' })).status).toBe(400);
    expect((await richiesta({ username: 'luca.ferro', email: 'non-una-email' })).status).toBe(400);
    expect((await richiesta({ username: 'a.mangiagi' })).status).toBe(409); // account esistente
    expect((await richiesta({})).status).toBe(409); // sara.longo già in attesa
    const trappola = await richiesta({ username: 'robot.uno', sito: 'http://spam.example' });
    expect(trappola.status).toBe(201);
    const d = await db();
    expect(await d.valore("SELECT COUNT(*) FROM richieste_account WHERE username = 'robot.uno'")).toBe(0);
    // terzo tentativo valido dallo stesso PC (i due 409 sopra contano): il quarto è fermato
    expect((await richiesta({ username: 'luca.ferro' })).status).toBe(201);
    const bloccata = await richiesta({ username: 'marco.sale' });
    expect(bloccata.status).toBe(429);
    expect(bloccata.headers['retry-after']).toBeTruthy();
  });

  it("solo l'amministratore vede e decide le richieste", async () => {
    const { agente: utente } = await comeUtente(a, admin, 'pino.rizzo', ['208-148']);
    expect((await utente.get('/admin/api/richieste')).status).toBe(403);
    const id = (await admin.get('/admin/api/richieste')).body.inAttesa[0].id;
    expect((await utente.post(`/admin/api/richieste/${id}/approva`).send({ commesse: [] })).status).toBe(403);
    expect((await request(a).post(`/admin/api/richieste/${id}/approva`).send({ commesse: [] })).status).toBe(401);
  });

  it('approvata: entra con la sua password, solo nelle commesse scelte', async () => {
    const lista = (await admin.get('/admin/api/richieste')).body;
    expect(lista.postaAttiva).toBe(true);
    const sara = lista.inAttesa.find((x: { username: string }) => x.username === 'sara.longo');
    expect(sara).toMatchObject({ email: 'sara.longo@example.it', nota: 'Capocantiere 208-148' });
    expect(sara.hash).toBeUndefined(); // l'hash non esce mai

    expect((await admin.post(`/admin/api/richieste/${sara.id}/approva`).send({ commesse: ['999-999'] })).status).toBe(400);
    const ok = await admin.post(`/admin/api/richieste/${sara.id}/approva`).send({ commesse: ['208-148'] });
    expect(ok.status).toBe(200);
    expect(ok.body.avvisato).toBe(true);
    expect(email.at(-1)!.to).toEqual(['sara.longo@example.it']);
    expect((await admin.post(`/admin/api/richieste/${sara.id}/approva`).send({ commesse: [] })).status).toBe(409);

    const l = await request(a).post('/auth/login').send({ username: 'sara.longo', password: 'Betoniera-Gialla-7' });
    expect(l.status).toBe(200);
    expect(l.body).toMatchObject({ username: 'sara.longo', isAdmin: false, mustChange: false, commessaId: '208-148' });
    const d = await db();
    expect(await d.valore("SELECT hash FROM richieste_account WHERE username = 'sara.longo'")).toBe('');
  });

  it('rifiutata: non entra, e la password scelta viene cancellata', async () => {
    const luca = (await admin.get('/admin/api/richieste')).body.inAttesa.find((x: { username: string }) => x.username === 'luca.ferro');
    const r = await admin.post(`/admin/api/richieste/${luca.id}/rifiuta`).send({ motivo: 'Non è del nostro personale' });
    expect(r.status).toBe(200);
    const l = await request(a).post('/auth/login').send({ username: 'luca.ferro', password: 'Betoniera-Gialla-7' });
    expect(l.status).toBe(401);
    const d = await db();
    expect(await d.uno("SELECT stato, hash, motivo FROM richieste_account WHERE username = 'luca.ferro'")).toEqual({
      stato: 'rifiutata',
      hash: '',
      motivo: 'Non è del nostro personale',
    });
    const decise = (await admin.get('/admin/api/richieste')).body.decise.map((x: { username: string; stato: string }) => `${x.username}:${x.stato}`);
    expect(decise).toEqual(expect.arrayContaining(['sara.longo:approvata', 'luca.ferro:rifiutata']));
  });

  it('nel registro restano richiesta e decisioni', async () => {
    const log = await admin.get('/admin/api/logs?programma=accesso');
    const azioni = log.body.events.map((e: { type: string }) => e.type);
    expect(azioni).toEqual(expect.arrayContaining(['richiesta_account', 'richiesta_approvata', 'richiesta_rifiutata']));
  });
});
