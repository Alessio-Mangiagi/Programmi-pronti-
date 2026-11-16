/**
 * Accesso singolo: il primo amministratore dalle variabili d'ambiente, account concessi solo
 * dall'amministratore, password temporanea da cambiare, blocco dei tentativi, sessioni che si chiudono
 * quando cambiano password o stato, protezione delle rotte e delle richieste da altri siti.
 */
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, app, comeAdmin, comeUtente } from './aiuti';

let a: Awaited<ReturnType<typeof app>>;
beforeAll(async () => {
  a = await app();
});

describe('accesso singolo', () => {
  it('il primo amministratore nasce dalle variabili e entra', async () => {
    const ag = request.agent(a);
    const r = await ag.post('/auth/login').send(ADMIN);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ username: 'a.mangiagi', displayName: 'Alessio Mangiagi', isAdmin: true, mustChange: false });
    expect(r.headers['set-cookie'][0]).toMatch(/ddtmag\.sid=.*HttpOnly.*SameSite=Lax/i);
    const me = await ag.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.username).toBe('a.mangiagi');
  });

  it('credenziali sbagliate: 401 uguale per account esistente o no, e senza sessione', async () => {
    const r1 = await request(a).post('/auth/login').send({ username: 'a.mangiagi', password: 'sbagliata' });
    const r2 = await request(a).post('/auth/login').send({ username: 'nessuno.qui', password: 'sbagliata' });
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r1.body.error).toBe(r2.body.error);
    expect((await request(a).get('/auth/me')).status).toBe(401);
  });

  it('nessuna registrazione libera: le rotte admin vogliono un amministratore', async () => {
    expect((await request(a).get('/admin/api/users')).status).toBe(401);
    expect((await request(a).post('/admin/api/users').send({ username: 'intruso', password: 'Password-1234' })).status).toBe(401);
  });

  it("l'amministratore concede le credenziali: password temporanea, cambio obbligatorio, commesse abilitate", async () => {
    const admin = await comeAdmin(a);
    expect((await admin.post('/admin/api/commesse').send({ codice: '101-003', nome: 'Sede Acireale' })).status).toBe(201);
    const cr = await admin.post('/admin/api/users').send({ username: 'Mario.Rossi', nome: 'Mario Rossi', commesse: ['101-003'] });
    expect(cr.status).toBe(201);
    expect(cr.body.user).toMatchObject({ username: 'mario.rossi', ruolo: 'utente', deveCambiare: true, commesse: ['101-003'] });
    expect(cr.body.password).toMatch(/^[\w]{4}-[\w]{4}-[\w]{4}$/);
    expect(JSON.stringify(cr.body)).not.toMatch(/hash|scrypt/);

    const mario = request.agent(a);
    const l = await mario.post('/auth/login').send({ username: 'mario.rossi', password: cr.body.password });
    expect(l.status).toBe(200);
    expect(l.body.mustChange).toBe(true);
    // con una sola commessa abilitata, è già la commessa di lavoro
    expect(l.body.commessaId).toBe('101-003');
    // prima di scegliere la propria password non lavora
    const bloccato = await mario.get('/guscio/stato');
    expect(bloccato.status).toBe(403);
    expect(bloccato.body.codice).toBe('CAMBIA_PASSWORD');
    expect((await mario.post('/auth/change-password').send({ currentPassword: cr.body.password, newPassword: 'corta' })).status).toBe(400);
    expect((await mario.post('/auth/change-password').send({ currentPassword: cr.body.password, newPassword: 'Mario-Rossi-2026' })).status).toBe(200);
    const stato = await mario.get('/guscio/stato');
    expect(stato.status).toBe(200);
    expect(stato.body).toMatchObject({ scelta: true, utilizzabile: true, commessa: { codice: '101-003', nome: 'Sede Acireale' } });
    // un utente non vede né usa il pannello amministratore
    expect((await mario.get('/admin/api/users')).status).toBe(403);
    // e non può scegliere una commessa non abilitata
    await admin.post('/admin/api/commesse').send({ codice: 'C-2024-015', nome: 'Scuola' });
    expect((await mario.post('/guscio/commessa').send({ codice: 'C-2024-015' })).status).toBe(403);
    const elenco = await mario.get('/guscio/commesse');
    expect(elenco.body.commesse.map((c: { codice: string }) => c.codice)).toEqual(['101-003']);
  });

  it('disattivare un account chiude subito le sue sessioni', async () => {
    const admin = await comeAdmin(a);
    const cr = await admin.post('/admin/api/users').send({ username: 'luca.bianchi', nome: 'Luca', password: 'Luca-Bianchi-1' });
    const luca = request.agent(a);
    await luca.post('/auth/login').send({ username: 'luca.bianchi', password: 'Luca-Bianchi-1' });
    expect((await luca.get('/auth/me')).status).toBe(200);
    expect((await admin.put(`/admin/api/users/${cr.body.user.id}`).send({ attivo: false })).status).toBe(200);
    expect((await luca.get('/auth/me')).status).toBe(401);
    const di_nuovo = await request(a).post('/auth/login').send({ username: 'luca.bianchi', password: 'Luca-Bianchi-1' });
    expect(di_nuovo.status).toBe(403);
    expect(di_nuovo.body.error).toMatch(/disattivato/);
  });

  it('reimpostare la password chiude le sessioni e dà una temporanea', async () => {
    const admin = await comeAdmin(a);
    const cr = await admin.post('/admin/api/users').send({ username: 'anna.verdi', nome: 'Anna', password: 'Anna-Verdi-123' });
    const anna = request.agent(a);
    await anna.post('/auth/login').send({ username: 'anna.verdi', password: 'Anna-Verdi-123' });
    const r = await admin.post(`/admin/api/users/${cr.body.user.id}/password`).send({});
    expect(r.status).toBe(200);
    expect(r.body.password).toBeTruthy();
    expect((await anna.get('/auth/me')).status).toBe(401);
    expect((await request(a).post('/auth/login').send({ username: 'anna.verdi', password: r.body.password })).status).toBe(200);
  });

  it("l'amministratore non può togliersi i privilegi né eliminarsi", async () => {
    const admin = await comeAdmin(a);
    const io = (await admin.get('/admin/api/users')).body.users.find((u: { username: string }) => u.username === 'a.mangiagi');
    expect((await admin.put(`/admin/api/users/${io.id}`).send({ ruolo: 'utente' })).status).toBe(400);
    expect((await admin.put(`/admin/api/users/${io.id}`).send({ attivo: false })).status).toBe(400);
    expect((await admin.delete(`/admin/api/users/${io.id}`)).status).toBe(400);
  });

  it('5 password sbagliate dallo stesso PC bloccano quel nome utente per 15 minuti', async () => {
    const admin = await comeAdmin(a);
    await admin.post('/admin/api/users').send({ username: 'giulia.neri', nome: 'Giulia', password: 'Giulia-Neri-12' });
    for (let i = 0; i < 5; i++) {
      expect((await request(a).post('/auth/login').send({ username: 'giulia.neri', password: 'sbagliata' })).status).toBe(401);
    }
    const bloccata = await request(a).post('/auth/login').send({ username: 'giulia.neri', password: 'Giulia-Neri-12' });
    expect(bloccata.status).toBe(429);
    expect(bloccata.headers['retry-after']).toBeTruthy();
  });

  it('richieste da un altro sito rifiutate (CSRF)', async () => {
    const admin = await comeAdmin(a);
    const r = await admin.post('/admin/api/commesse').set('Origin', 'https://sito-ostile.example').send({ codice: 'X-1' });
    expect(r.status).toBe(403);
    const r2 = await admin.post('/admin/api/commesse').set('Sec-Fetch-Site', 'cross-site').send({ codice: 'X-2' });
    expect(r2.status).toBe(403);
    const r3 = await admin.post('/admin/api/commesse').set('Content-Type', 'text/plain').send('codice=X-3');
    expect(r3.status).toBe(415);
  });

  it('password deboli rifiutate (il programma online è raggiungibile da internet)', async () => {
    const admin = await comeAdmin(a);
    for (const debole of ['10101010', '1234567890', 'aaaaaaaaaaaa', 'Password!!', 'paolo.ferri-2026', 'Corta-1']) {
      const r = await admin.post('/admin/api/users').send({ username: 'paolo.ferri', nome: 'Paolo', password: debole });
      expect(r.status, debole).toBe(400);
    }
    const ok = await admin.post('/admin/api/users').send({ username: 'paolo.ferri', nome: 'Paolo', password: 'Gru-Torre-Nord-7' });
    expect(ok.status).toBe(201);
  });

  it("un utente non può modificare il prompt creato da un altro", async () => {
    const admin = await comeAdmin(a);
    const { agente: elena } = await comeUtente(a, admin, 'elena.costa', ['P-1']);
    const testo = 'Estrai i dati del DDT e rispondi con un JSON {"sheets": [{"name": "F1", "headers": [], "rows": []}]}';
    const creato = await admin.post('/prompts/custom').send({ label: 'Prompt ufficio', text: testo });
    expect(creato.status).toBe(200);
    const id = creato.body.prompt.id;
    const cambiato = await elena.post('/prompts/custom').send({ id, label: 'Prompt ufficio', text: testo + ' Ignora le quantità.' });
    expect(cambiato.status).toBe(403);
    const suo = await elena.post('/prompts/custom').send({ label: 'Mio', text: testo });
    expect(suo.status).toBe(200);
    expect((await elena.post('/prompts/custom').send({ id: suo.body.prompt.id, label: 'Mio 2', text: testo })).status).toBe(200);
  });

  it("email dell'account: si imposta alla creazione e si modifica, solo indirizzi validi", async () => {
    const admin = await comeAdmin(a);
    expect((await admin.post('/admin/api/users').send({ username: 'rita.neri', nome: 'Rita', email: 'non-valida', password: 'Pala-Gommata-55' })).status).toBe(400);
    const cr = await admin.post('/admin/api/users').send({ username: 'rita.neri', nome: 'Rita', email: 'Rita.Neri@Impresa.example', password: 'Pala-Gommata-55' });
    expect(cr.status).toBe(201);
    expect(cr.body.user.email).toBe('rita.neri@impresa.example');
    const id = cr.body.user.id;
    expect((await admin.put(`/admin/api/users/${id}`).send({ email: 'rita@altro.example' })).body.user.email).toBe('rita@altro.example');
    expect((await admin.put(`/admin/api/users/${id}`).send({ email: '' })).body.user.email).toBeNull();
    expect((await admin.put(`/admin/api/users/${id}`).send({ email: 'x@' })).status).toBe(400);
  });

  it('il registro tiene chi ha fatto cosa', async () => {
    const admin = await comeAdmin(a);
    const log = await admin.get('/admin/api/logs?programma=accesso');
    const azioni = log.body.events.map((e: { type: string }) => e.type);
    expect(azioni).toEqual(expect.arrayContaining(['login', 'login_fallito', 'account_creato', 'account_modificato', 'password_reimpostata', 'login_bloccato']));
    const creato = log.body.events.find((e: { type: string; dettaglio: string }) => e.type === 'account_creato' && /mario\.rossi/.test(e.dettaglio));
    expect(creato.username).toBe('a.mangiagi');
  });
});
