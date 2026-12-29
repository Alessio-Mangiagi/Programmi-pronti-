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

  it('difese: dati non validi, nome occupato (risposta uguale), campo trappola, limite per PC', async () => {
    expect((await richiesta({ username: 'luca.ferro', password: '1234567890' })).status).toBe(400);
    expect((await richiesta({ username: 'luca.ferro', email: 'non-una-email' })).status).toBe(400);
    const d = await db();
    // nome di un account esistente: stessa risposta di una richiesta normale (non si scoprono gli account),
    // salvata e segnalata all'amministratore
    const esistente = await richiesta({ username: 'a.mangiagi', nome: 'Omonimo Mangiagi' });
    expect(esistente.status).toBe(201);
    expect(esistente.body).toEqual((await richiesta({ username: 'sara.longo' })).body); // sara.longo già in attesa: uguale, non salvata
    expect(await d.valore("SELECT COUNT(*) FROM richieste_account WHERE username = 'sara.longo'")).toBe(1);
    expect(email.at(-1)!.text).toContain('ATTENZIONE: esiste già un account');
    const lista = (await admin.get('/admin/api/richieste')).body.inAttesa;
    expect(lista.find((x: { username: string }) => x.username === 'a.mangiagi').accountEsistente).toBe(true);
    expect(lista.find((x: { username: string }) => x.username === 'sara.longo').accountEsistente).toBe(false);
    // approvarla non crea un secondo account
    const idOmonimo = lista.find((x: { username: string }) => x.username === 'a.mangiagi').id;
    expect((await admin.post(`/admin/api/richieste/${idOmonimo}/approva`).send({ commesse: [] })).status).toBe(409);
    expect((await admin.post(`/admin/api/richieste/${idOmonimo}/rifiuta`).send({ motivo: 'Nome già in uso' })).status).toBe(200);
    const trappola = await richiesta({ username: 'robot.uno', sito: 'http://spam.example' });
    expect(trappola.status).toBe(201);
    expect(await d.valore("SELECT COUNT(*) FROM richieste_account WHERE username = 'robot.uno'")).toBe(0);
    // terzo tentativo valido dallo stesso PC (i due sopra contano): il quarto è fermato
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

describe('password dimenticata', () => {
  const dimenticata = (dati: Record<string, string>) =>
    request(a).post('/auth/password-dimenticata').send({
      username: 'gino.valli',
      nome: 'Gino Valli',
      email: 'gino.valli@example.it',
      password: 'Gru-Nuova-Rossa-42',
      nota: 'Sono in cantiere, chiamami',
      ...dati,
    });
  let gino: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    const creato = await comeUtente(a, admin, 'gino.valli', ['208-148']);
    gino = creato.agente; // sessione aperta con la password vecchia
    // l'email registrata sull'account (quella a cui va l'esito), diversa da quella che scriverà chi chiede
    await (await db()).esegui("UPDATE utenti SET email = 'gino@impresa.example' WHERE username = 'gino.valli'");
  });

  it('stessa risposta che il nome utente esista o no: non si scoprono gli account', async () => {
    const inesistente = await dimenticata({ username: 'nessuno.qui' });
    const esistente = await dimenticata({});
    expect(inesistente.status).toBe(201);
    expect(esistente.status).toBe(201);
    expect(inesistente.body).toEqual(esistente.body);
    const d = await db();
    expect(await d.valore("SELECT COUNT(*) FROM richieste_account WHERE username = 'nessuno.qui'")).toBe(0);
    // una sola email: quella per l'account vero
    expect(email).toHaveLength(1);
    const m = email[0];
    expect(m.to).toEqual(['admin@example.it']);
    expect(m.text).toContain("Sull'account: gino.valli");
    expect(m.text).toContain('Nella richiesta: Gino Valli <gino.valli@example.it>');
    expect(m.text).toContain("L'email scritta NON è quella registrata");
    expect(m.html + m.text).not.toContain('Gru-Nuova-Rossa-42');
    // un'altra richiesta per lo stesso account mentre la prima aspetta: stessa risposta, non si accumula
    expect((await dimenticata({ password: 'Altra-Password-Gru-9' })).status).toBe(201);
    expect(await d.valore("SELECT COUNT(*) FROM richieste_account WHERE username = 'gino.valli' AND stato = 'in_attesa'")).toBe(1);
  });

  it('fino alla decisione vale la vecchia password', async () => {
    const vecchia = 'Cantiere-Nuovo-10-2026'; // quella scelta in comeUtente (lunghezza di "gino.valli" = 10)
    expect((await request(a).post('/auth/login').send({ username: 'gino.valli', password: vecchia })).status).toBe(200);
    expect((await request(a).post('/auth/login').send({ username: 'gino.valli', password: 'Gru-Nuova-Rossa-42' })).status).toBe(401);
  });

  it('nel pannello i dati registrati accanto a quelli scritti', async () => {
    const x = (await admin.get('/admin/api/richieste')).body.inAttesa.find((r: { tipo: string }) => r.tipo === 'password');
    expect(x).toMatchObject({ username: 'gino.valli', nome: 'Gino Valli', email: 'gino.valli@example.it' });
    expect(x.account).toMatchObject({ email: 'gino@impresa.example', ruolo: 'utente', attivo: true });
  });

  it('approvata: entra con la nuova, la vecchia non vale più, le sessioni aperte si chiudono', async () => {
    expect((await gino.get('/auth/me')).status).toBe(200);
    const x = (await admin.get('/admin/api/richieste')).body.inAttesa.find((r: { tipo: string }) => r.tipo === 'password');
    const r = await admin.post(`/admin/api/richieste/${x.id}/approva`).send({});
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ tipo: 'password', username: 'gino.valli', avvisato: true });
    // l'esito va all'email REGISTRATA, non a quella scritta nella richiesta
    expect(email.at(-1)!.to).toEqual(['gino@impresa.example']);
    expect((await gino.get('/auth/me')).status).toBe(401);
    expect((await request(a).post('/auth/login').send({ username: 'gino.valli', password: 'Cantiere-Nuovo-10-2026' })).status).toBe(401);
    const l = await request(a).post('/auth/login').send({ username: 'gino.valli', password: 'Gru-Nuova-Rossa-42' });
    expect(l.status).toBe(200);
    expect(l.body.mustChange).toBe(false);
  });

  it("rifiutata: la password resta quella di prima, e l'account amministratore è segnalato", async () => {
    const r1 = await dimenticata({ username: 'a.mangiagi', nome: 'Qualcuno', email: 'altro@example.it', password: 'Prendo-Admin-2026' });
    expect(r1.status).toBe(201);
    expect(email.at(-1)!.subject).toContain('AMMINISTRATORE');
    const x = (await admin.get('/admin/api/richieste')).body.inAttesa.find((r: { username: string }) => r.username === 'a.mangiagi');
    expect(x.account.ruolo).toBe('admin');
    expect((await admin.post(`/admin/api/richieste/${x.id}/rifiuta`).send({ motivo: 'Non richiesta dal titolare' })).status).toBe(200);
    expect((await request(a).post('/auth/login').send({ username: 'a.mangiagi', password: 'Prendo-Admin-2026' })).status).toBe(401);
    expect((await request(a).post('/auth/login').send({ username: 'a.mangiagi', password: 'Password-Admin-1' })).status).toBe(200);
  });

  it('nel registro: richieste (anche per nomi inesistenti) e decisioni', async () => {
    const log = (await admin.get('/admin/api/logs?programma=accesso')).body.events;
    const tipi = log.map((e: { type: string }) => e.type);
    expect(tipi).toEqual(expect.arrayContaining(['richiesta_password', 'password_da_richiesta', 'richiesta_password_rifiutata']));
    expect(log.some((e: { type: string; dettaglio: string }) => e.type === 'richiesta_password' && /inesistente/.test(e.dettaglio))).toBe(true);
  });
});
