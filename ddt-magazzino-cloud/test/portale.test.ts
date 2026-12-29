// "><(((º> sabusabu <º)))><"
/**
 * Accesso con le credenziali del Portale della suite (server/sicurezza/portale.ts, 18/12/2026):
 * biglietto d'ingresso firmato, copia degli utenti, login con la password del Portale.
 *
 * Qui il "Portale" è una chiave Ed25519 creata dal test: firma le buste con lo stesso formato di
 * portale/online.js della suite ("v1.<contenuto>.<firma>"), così si prova tutto il giro senza il Portale.
 * Quello che deve restare vero: si accetta solo ciò che ha firmato quella chiave, per questo programma,
 * da poco e una volta sola; chi esce dall'elenco del Portale resta fuori.
 */
import crypto from 'crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, app, comeAdmin } from './aiuti';

const { privateKey: PRIVATA, publicKey } = crypto.generateKeyPairSync('ed25519');
const PUBBLICA = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('base64url');

/** Busta firmata come fa il Portale (portale/online.js, funzione firma). */
function busta(contenuto: Record<string, unknown>, chiave = PRIVATA): string {
  const corpo = `v1.${Buffer.from(JSON.stringify(contenuto)).toString('base64url')}`;
  return `${corpo}.${crypto.sign(null, Buffer.from(corpo), chiave).toString('base64url')}`;
}
const adesso = () => Math.floor(Date.now() / 1000);

function biglietto(sub: string, extra: Record<string, unknown> = {}): string {
  return busta({
    tipo: 'biglietto', aud: 'ddt', iat: adesso(), exp: adesso() + 60, jti: crypto.randomBytes(12).toString('hex'),
    sub, nome: `Nome di ${sub}`, email: `${sub}@cosedilspa.com`, admin: false, proprietario: false, ...extra,
  });
}

/** Voce dell'elenco con l'impronta calcolata come hashPw del Portale: scrypt(password, salt) a 64 byte. */
function voce(username: string, password: string, extra: Record<string, unknown> = {}) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    username, nome: `Nome di ${username}`, email: `${username}@cosedilspa.com`, admin: false, proprietario: false,
    salt, hash: crypto.scryptSync(password, salt, 64).toString('hex'), ...extra,
  };
}
let serie = Date.now();
function elenco(utenti: unknown[], extra: Record<string, unknown> = {}): string {
  serie += 1000;
  return busta({ tipo: 'utenti', aud: 'ddt', iat: adesso(), exp: adesso() + 600, serie, utenti, ...extra });
}

let a: Awaited<ReturnType<typeof app>>;
beforeAll(async () => {
  process.env.PORTALE_CHIAVE_PUBBLICA = PUBBLICA;
  a = await app();
});

describe('biglietto d\'ingresso dal Portale', () => {
  it('biglietto valido: crea l\'account, apre la sessione e porta alla pagina principale', async () => {
    const ag = request.agent(a);
    const r = await ag.get('/accesso/portale').query({ b: biglietto('luca.bianchi') });
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe('/');
    const me = await ag.get('/auth/me');
    expect(me.body).toMatchObject({ username: 'luca.bianchi', displayName: 'Nome di luca.bianchi', isAdmin: false, mustChange: false });
    // l'account è nato dal Portale e si vede nel pannello dell'amministratore
    const utenti = (await (await comeAdmin(a)).get('/admin/api/users')).body.users as { username: string; creatoDa: string }[];
    expect(utenti.find((u) => u.username === 'luca.bianchi')).toBeTruthy();
  });

  it('un biglietto vale una volta sola', async () => {
    const b = biglietto('una.volta');
    expect((await request(a).get('/accesso/portale').query({ b })).status).toBe(302);
    const r = await request(a).get('/accesso/portale').query({ b });
    expect(r.status).toBe(403);
    expect(r.text).toContain('scaduto o è già stato usato');
  });

  it('rifiutati: altro programma, scaduto, firma di un\'altra chiave, contenuto ritoccato, elenco al posto del biglietto', async () => {
    const altra = crypto.generateKeyPairSync('ed25519').privateKey;
    const buono = biglietto('mai.entrato');
    const [v, corpo, firma] = buono.split('.');
    const ritoccato = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corpo, 'base64url').toString()), admin: true })).toString('base64url');
    const cattivi = [
      biglietto('mai.entrato', { aud: 'logbook' }),
      biglietto('mai.entrato', { iat: adesso() - 300, exp: adesso() - 240 }),
      biglietto('mai.entrato', { iat: adesso() + 600, exp: adesso() + 660 }),
      busta({ tipo: 'biglietto', aud: 'ddt', iat: adesso(), exp: adesso() + 60, jti: 'aabbccddeeff00112233', sub: 'mai.entrato' }, altra),
      `${v}.${ritoccato}.${firma}`,
      elenco([]),
      '', 'v1.a.b',
    ];
    for (const b of cattivi) {
      const ag = request.agent(a);
      expect((await ag.get('/accesso/portale').query({ b })).status).toBe(403);
      expect((await ag.get('/auth/me')).status).toBe(401);
    }
    // nessun account creato per i tentativi
    const utenti = (await (await comeAdmin(a)).get('/admin/api/users')).body.users as { username: string }[];
    expect(utenti.some((u) => u.username === 'mai.entrato')).toBe(false);
  });

  it('un amministratore del Portale nasce amministratore anche qui', async () => {
    const ag = request.agent(a);
    await ag.get('/accesso/portale').query({ b: biglietto('capo.cantiere', { admin: true }) });
    expect((await ag.get('/auth/me')).body.isAdmin).toBe(true);
    expect((await ag.get('/admin/api/users')).status).toBe(200);
  });

  it('chi ha già un account qui entra in quello, con il suo ruolo e le sue commesse', async () => {
    const ag = request.agent(a);
    await ag.get('/accesso/portale').query({ b: biglietto('a.mangiagi') });
    expect((await ag.get('/auth/me')).body).toMatchObject({ username: 'a.mangiagi', isAdmin: true });
  });
});

describe('copia degli utenti e login con la password del Portale', () => {
  it('l\'elenco firmato si salva; con username o email e password del Portale si entra', async () => {
    const r = await request(a).post('/api/portale/utenti').send({ busta: elenco([voce('anna.verdi', 'Portale-Anna-2026'), voce('a.mangiagi', 'Portale-Capo-2026', { admin: true })]) });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, utenti: 2 });

    const anna = request.agent(a);
    const l = await anna.post('/auth/login').send({ username: 'anna.verdi', password: 'Portale-Anna-2026' });
    expect(l.status).toBe(200);
    expect(l.body).toMatchObject({ username: 'anna.verdi', isAdmin: false, mustChange: false });
    // anche con l'email del Portale
    const perEmail = await request(a).post('/auth/login').send({ username: 'anna.verdi@cosedilspa.com', password: 'Portale-Anna-2026' });
    expect(perEmail.status).toBe(200);
    expect(perEmail.body.username).toBe('anna.verdi');
    // password sbagliata: 401 come per chiunque
    expect((await request(a).post('/auth/login').send({ username: 'anna.verdi', password: 'sbagliata-di-sicuro' })).status).toBe(401);
  });

  it('account di prima: valgono tutte e due le password, la sua e quella del Portale', async () => {
    expect((await request(a).post('/auth/login').send(ADMIN)).status).toBe(200);
    const r = await request(a).post('/auth/login').send({ username: 'a.mangiagi', password: 'Portale-Capo-2026' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ username: 'a.mangiagi', isAdmin: true });
  });

  it('tolto dall\'elenco del Portale: non entra più e la sessione aperta si chiude', async () => {
    await request(a).post('/api/portale/utenti').send({ busta: elenco([voce('ospite.breve', 'Portale-Ospite-2026')]) });
    const ag = request.agent(a);
    expect((await ag.post('/auth/login').send({ username: 'ospite.breve', password: 'Portale-Ospite-2026' })).status).toBe(200);
    expect((await ag.get('/auth/me')).status).toBe(200);
    // il Portale lo disattiva (o gli toglie il programma): nell'elenco nuovo non c'è
    expect((await request(a).post('/api/portale/utenti').send({ busta: elenco([]) })).body).toEqual({ ok: true, utenti: 0 });
    expect((await ag.get('/auth/me')).status).toBe(401);
    expect((await request(a).post('/auth/login').send({ username: 'ospite.breve', password: 'Portale-Ospite-2026' })).status).toBe(401);
    // un account creato qui dall'amministratore non viene toccato dalla copia
    expect((await request(a).post('/auth/login').send(ADMIN)).status).toBe(200);
    // rimesso nell'elenco: torna attivo
    await request(a).post('/api/portale/utenti').send({ busta: elenco([voce('ospite.breve', 'Portale-Ospite-2026')]) });
    expect((await request(a).post('/auth/login').send({ username: 'ospite.breve', password: 'Portale-Ospite-2026' })).status).toBe(200);
  });

  it('password cambiata nel Portale: vale la nuova, la vecchia no', async () => {
    await request(a).post('/api/portale/utenti').send({ busta: elenco([voce('cambia.spesso', 'Portale-Prima-2026')]) });
    expect((await request(a).post('/auth/login').send({ username: 'cambia.spesso', password: 'Portale-Prima-2026' })).status).toBe(200);
    await request(a).post('/api/portale/utenti').send({ busta: elenco([voce('cambia.spesso', 'Portale-Dopo-2026')]) });
    expect((await request(a).post('/auth/login').send({ username: 'cambia.spesso', password: 'Portale-Prima-2026' })).status).toBe(401);
    expect((await request(a).post('/auth/login').send({ username: 'cambia.spesso', password: 'Portale-Dopo-2026' })).status).toBe(200);
  });

  it('password cambiata nel Portale: la sessione aperta con la vecchia si chiude; la stessa copia non butta fuori nessuno', async () => {
    // revisione di sicurezza del 18/12/2026
    const prima = voce('sessione.lunga', 'Portale-Prima-2026');
    await request(a).post('/api/portale/utenti').send({ busta: elenco([prima]) });
    const ag = request.agent(a);
    expect((await ag.post('/auth/login').send({ username: 'sessione.lunga', password: 'Portale-Prima-2026' })).status).toBe(200);
    // la copia di ogni 15 minuti, identica: si resta dentro
    expect((await request(a).post('/api/portale/utenti').send({ busta: elenco([prima]) })).status).toBe(200);
    expect((await ag.get('/auth/me')).status).toBe(200);
    // password nuova nel Portale: fuori
    expect((await request(a).post('/api/portale/utenti').send({ busta: elenco([voce('sessione.lunga', 'Portale-Dopo-2026')]) })).status).toBe(200);
    expect((await ag.get('/auth/me')).status).toBe(401);
  });

  it('elenco rifiutato: più vecchio di quello salvato, per un altro programma, firmato da altri, senza chiave', async () => {
    const vecchio = busta({ tipo: 'utenti', aud: 'ddt', iat: adesso(), exp: adesso() + 600, serie: 1, utenti: [voce('intruso.uno', 'Password-Intruso-1')] });
    expect((await request(a).post('/api/portale/utenti').send({ busta: vecchio })).status).toBe(409);
    expect((await request(a).post('/api/portale/utenti').send({ busta: elenco([], { aud: 'logbook' }) })).status).toBe(400);
    const altra = crypto.generateKeyPairSync('ed25519').privateKey;
    const falso = busta({ tipo: 'utenti', aud: 'ddt', iat: adesso(), exp: adesso() + 600, serie: Date.now() * 2, utenti: [voce('intruso.due', 'Password-Intruso-2')] }, altra);
    expect((await request(a).post('/api/portale/utenti').send({ busta: falso })).status).toBe(400);
    expect((await request(a).post('/api/portale/utenti').send({})).status).toBe(400);
    for (const nome of ['intruso.uno', 'intruso.due']) {
      expect((await request(a).post('/auth/login').send({ username: nome, password: nome === 'intruso.uno' ? 'Password-Intruso-1' : 'Password-Intruso-2' })).status).toBe(401);
    }
    // senza la chiave del Portale tutto è spento: 503 sull'elenco, biglietti rifiutati
    process.env.PORTALE_CHIAVE_PUBBLICA = '';
    try {
      expect((await request(a).post('/api/portale/utenti').send({ busta: elenco([]) })).status).toBe(503);
      expect((await request(a).get('/accesso/portale').query({ b: biglietto('senza.chiave') })).status).toBe(403);
    } finally {
      process.env.PORTALE_CHIAVE_PUBBLICA = PUBBLICA;
    }
  });

  it('nell\'elenco entrano solo voci ben fatte', async () => {
    const r = await request(a).post('/api/portale/utenti').send({ busta: elenco([
      voce('va.bene', 'Portale-Bene-2026'),
      voce('NO spazi', 'Password-Qualsiasi-1'),
      { ...voce('senza.impronta', 'x'), hash: '' },
      null,
    ]) });
    expect(r.body).toEqual({ ok: true, utenti: 1 });
  });
});
