// "><(((º> sabusabu <º)))><"
/**
 * Credenziali del Portale della suite in Copilota pubblicato su Vercel (18/12/2026,
 * auth/portale-online.ts): biglietto d'ingresso firmato, copia degli utenti, login con la password
 * del Portale presa dalla copia.
 *
 * Qui il "Portale" è una chiave Ed25519 creata dal test: firma le buste con lo stesso formato di
 * portale/online.js ("v1.<contenuto>.<firma>"), così si prova tutto il giro senza il Portale.
 * Quello che deve restare vero: si accetta solo ciò che ha firmato quella chiave, per Copilota, da
 * poco e una volta sola; il Portale dice chi è la persona ma non crea account; un amministratore non
 * salta il codice via email.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { verificaPortaleDaCopia } from '../auth/portale-online';
import { COOKIE_PC_FIDATO, fidatiDelPc } from '../auth/sessioni';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

const { privateKey: PRIVATA, publicKey } = crypto.generateKeyPairSync('ed25519');
const PUBBLICA = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('base64url');

/** Busta firmata come fa il Portale (portale/online.js, funzione firma). */
function busta(contenuto: Record<string, unknown>, chiave = PRIVATA): string {
  const corpo = `v1.${Buffer.from(JSON.stringify(contenuto)).toString('base64url')}`;
  return `${corpo}.${crypto.sign(null, Buffer.from(corpo), chiave).toString('base64url')}`;
}
const adesso = () => Math.floor(Date.now() / 1000);
const biglietto = (sub: string, extra: Record<string, unknown> = {}) =>
  busta({ tipo: 'biglietto', aud: 'logbook', iat: adesso(), exp: adesso() + 60, jti: crypto.randomBytes(12).toString('hex'), sub, nome: sub, email: '', admin: false, ...extra });

/** Voce dell'elenco con l'impronta calcolata come hashPw del Portale: scrypt(password, salt) a 64 byte. */
function voce(username: string, password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { username, nome: username, email: '', admin: false, salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
let serie = Date.now();
function elenco(utenti: unknown[], extra: Record<string, unknown> = {}): string {
  serie += 1000;
  return busta({ tipo: 'utenti', aud: 'logbook', iat: adesso(), exp: adesso() + 600, serie, utenti, ...extra });
}

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
/** Email "spedite": basta che la posta risulti configurata perché agli amministratori serva il codice. */
const spedite: unknown[] = [];

beforeAll(async () => {
  process.env.PORTALE_CHIAVE_PUBBLICA = PUBBLICA;
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma, {
    oggi: () => OGGI_PROVA,
    // come su Vercel: la password del Portale si controlla sulla copia consegnata dal Portale
    // (Copilota ha un proprietario solo, "admin": è l'account in cui entra il proprietario della suite)
    verificaPortale: verificaPortaleDaCopia(db.prisma, CREDENZIALI_DEMO.admin.username),
    proprietario: { username: CREDENZIALI_DEMO.admin.username, tutti: [{ username: CREDENZIALI_DEMO.admin.username }] },
    codiceAccesso: true,
    inviaEmail: async (m) => { spedite.push(m); },
  });
});

afterAll(async () => {
  delete process.env.PORTALE_CHIAVE_PUBBLICA;
  await server.chiudi();
  await db.chiudi();
});

/** Apre l'indirizzo d'ingresso senza seguire il rinvio: stato, destinazione, cookie e testo della pagina. */
async function ingresso(b: string, cookie?: string) {
  const r = await fetch(`${server.base}/accesso/portale?b=${encodeURIComponent(b)}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  return { stato: r.status, verso: r.headers.get('location'), cookie: (r.headers.get('set-cookie') ?? '').split(';')[0], testo: await r.text() };
}
const consegna = (b: unknown) => fetch(`${server.base}/api/portale/utenti`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ busta: b }) });
const login = (username: string, password: string) => server.anonimo.chiama('POST', '/api/auth/login', { username, password });

describe('biglietto d\'ingresso dal Portale', () => {
  it('biglietto valido per chi ha un account di Copilota: sessione aperta e rinvio alla pagina principale', async () => {
    const r = await ingresso(biglietto('mario.rossi'));
    expect(r.stato).toBe(302);
    expect(r.verso).toBe('/');
    const io = await fetch(`${server.base}/api/auth/io`, { headers: { Cookie: r.cookie } });
    expect(io.status).toBe(200);
    expect(((await io.json()) as { username: string }).username).toBe('mario.rossi');
    const riga = await db.prisma.registroAttivita.findFirst({ where: { username: 'mario.rossi' }, orderBy: { id: 'desc' } });
    expect(riga?.azione).toBe('Accesso riuscito dal Portale (biglietto)');
  });

  it('un biglietto vale una volta sola', async () => {
    const b = biglietto('mario.rossi');
    expect((await ingresso(b)).stato).toBe(302);
    const r = await ingresso(b);
    expect(r.stato).toBe(403);
    expect(r.testo).toContain('scaduto o è già stato usato');
    expect(r.cookie).toBe('');
  });

  it('il Portale non crea account: chi non ce l\'ha, o lo ha disattivato, non entra', async () => {
    const r = await ingresso(biglietto('nessuno.qui'));
    expect(r.stato).toBe(403);
    expect(r.testo).toContain('Chiedi a HR');
    expect(await db.prisma.utente.findUnique({ where: { username: 'nessuno.qui' } })).toBeNull();
    await db.prisma.utente.update({ where: { username: 'giuseppe.russo' }, data: { attivo: false } });
    expect((await ingresso(biglietto('giuseppe.russo'))).stato).toBe(403);
  });

  it('rifiutati: altro programma, scaduto, dal futuro, firma di un\'altra chiave, contenuto ritoccato, elenco al posto del biglietto', async () => {
    const altra = crypto.generateKeyPairSync('ed25519').privateKey;
    const [v, corpo, firma] = biglietto('mario.rossi').split('.');
    const ritoccato = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corpo, 'base64url').toString()), sub: CREDENZIALI_DEMO.admin.username })).toString('base64url');
    const cattivi = [
      biglietto('mario.rossi', { aud: 'ddt' }),
      biglietto('mario.rossi', { iat: adesso() - 300, exp: adesso() - 240 }),
      biglietto('mario.rossi', { iat: adesso() + 600, exp: adesso() + 660 }),
      busta({ tipo: 'biglietto', aud: 'logbook', iat: adesso(), exp: adesso() + 60, jti: 'aabbccddeeff00112233', sub: 'mario.rossi' }, altra),
      `${v}.${ritoccato}.${firma}`,
      elenco([]),
      '', 'v1.a.b',
    ];
    for (const b of cattivi) {
      const r = await ingresso(b);
      expect(r.stato).toBe(403);
      expect(r.cookie).toBe('');
    }
  });

  it('amministratore: da un PC non fidato il biglietto non basta (serve il codice via email), da uno fidato sì', async () => {
    const admin = CREDENZIALI_DEMO.admin.username;
    const r = await ingresso(biglietto(admin, { admin: true }));
    expect(r.stato).toBe(403);
    expect(r.testo).toContain('codice via email');
    expect(r.cookie).toBe('');
    // PC reso fidato come dopo un accesso con il codice: da lì il biglietto apre la sessione
    const id = (await db.prisma.utente.findUniqueOrThrow({ where: { username: admin } })).id;
    let cookiePc = '';
    await fidatiDelPc(db.prisma, { append: (_n: string, v: string) => { cookiePc = v.split(';')[0]; }, req: { secure: false } } as never, id);
    expect(cookiePc.startsWith(`${COOKIE_PC_FIDATO}=`)).toBe(true);
    expect((await ingresso(biglietto(admin, { admin: true }), cookiePc)).stato).toBe(302);
  });
});

describe('copia degli utenti e login con la password del Portale', () => {
  it('l\'elenco firmato si salva (senza intestazione CSRF: è il Portale, non un browser) e la password del Portale apre Copilota', async () => {
    const r = await consegna(elenco([voce('mario.rossi', 'Portale-Mario-2026'), voce('nessuno.qui', 'Portale-Nessuno-2026')]));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, utenti: 2 });
    expect((await login('mario.rossi', 'Portale-Mario-2026')).stato).toBe(200);
    const riga = await db.prisma.registroAttivita.findFirst({ where: { username: 'mario.rossi' }, orderBy: { id: 'desc' } });
    expect(riga?.azione).toBe('Accesso riuscito con la password del Portale');
    // la password propria di Copilota resta valida; una sbagliata no
    expect((await login('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti)).stato).toBe(200);
    expect((await login('mario.rossi', 'sbagliata-del-tutto')).stato).toBe(401);
    // nel Portale c'è, in Copilota no: la password del Portale non crea l'account
    expect((await login('nessuno.qui', 'Portale-Nessuno-2026')).stato).toBe(401);
  });

  it('le impronte restano nel server: nessuna rotta delle impostazioni le mostra', async () => {
    const admin = await db.prisma.impostazione.findUniqueOrThrow({ where: { chiave: 'portale.utenti' } });
    expect(JSON.parse(admin.valore).utenti[0]).toEqual({ username: 'mario.rossi', salt: expect.any(String), hash: expect.any(String) });
    const hr = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
    const r = await hr.chiama('GET', '/api/impostazioni');
    expect(JSON.stringify(r.corpo)).not.toContain(JSON.parse(admin.valore).utenti[0].hash);
  });

  it('tolto dall\'elenco, o password cambiata nel Portale: la vecchia non vale più', async () => {
    await consegna(elenco([voce('mario.rossi', 'Portale-Nuova-2026')]));
    expect((await login('mario.rossi', 'Portale-Mario-2026')).stato).toBe(401);
    expect((await login('mario.rossi', 'Portale-Nuova-2026')).stato).toBe(200);
    await consegna(elenco([]));
    expect((await login('mario.rossi', 'Portale-Nuova-2026')).stato).toBe(401);
    expect((await login('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti)).stato).toBe(200);
  });

  it('elenco rifiutato: più vecchio, per un altro programma, firmato da altri, vuoto, senza chiave', async () => {
    const vecchio = busta({ tipo: 'utenti', aud: 'logbook', iat: adesso(), exp: adesso() + 600, serie: 1, utenti: [voce('mario.rossi', 'Password-Intruso-1')] });
    expect((await consegna(vecchio)).status).toBe(409);
    expect((await consegna(elenco([], { aud: 'ddt' }))).status).toBe(400);
    const altra = crypto.generateKeyPairSync('ed25519').privateKey;
    expect((await consegna(busta({ tipo: 'utenti', aud: 'logbook', iat: adesso(), exp: adesso() + 600, serie: Date.now() * 2, utenti: [voce('mario.rossi', 'Password-Intruso-2')] }, altra))).status).toBe(400);
    expect((await consegna(undefined)).status).toBe(400);
    expect((await login('mario.rossi', 'Password-Intruso-1')).stato).toBe(401);
    expect((await login('mario.rossi', 'Password-Intruso-2')).stato).toBe(401);
    process.env.PORTALE_CHIAVE_PUBBLICA = '';
    try {
      expect((await consegna(elenco([]))).status).toBe(503);
      expect((await ingresso(biglietto('mario.rossi'))).stato).toBe(403);
      expect(verificaPortaleDaCopia(db.prisma)).toBeNull();
    } finally {
      process.env.PORTALE_CHIAVE_PUBBLICA = PUBBLICA;
    }
  });
});

describe('il proprietario della suite è il proprietario di Copilota', () => {
  // Nel Portale si chiama a.mangiagi, in Copilota "admin": nomi diversi, stessa persona (decisione del 18/12/2026).
  const PROPRIETARIO = CREDENZIALI_DEMO.admin.username;
  const PASSWORD = 'Portale-Proprietario-2026';
  const io = async (cookie: string) => (await (await fetch(`${server.base}/api/auth/io`, { headers: { Cookie: cookie } })).json()) as { username: string; ruolo: string };

  it('biglietto del proprietario: entra nell\'account del proprietario di Copilota (dal PC fidato; altrove serve il codice)', async () => {
    const b = () => biglietto('a.mangiagi', { admin: true, proprietario: true });
    const senzaPc = await ingresso(b());
    expect(senzaPc.stato).toBe(403);
    expect(senzaPc.testo).toContain('codice via email');
    const id = (await db.prisma.utente.findUniqueOrThrow({ where: { username: PROPRIETARIO } })).id;
    let cookiePc = '';
    await fidatiDelPc(db.prisma, { append: (_n: string, v: string) => { cookiePc = v.split(';')[0]; }, req: { secure: false } } as never, id);
    const r = await ingresso(b(), cookiePc);
    expect(r.stato).toBe(302);
    expect(await io(r.cookie)).toMatchObject({ username: PROPRIETARIO, ruolo: 'ADMIN' });
  });

  it('stesso nome ma non proprietario nel Portale: nessun account, non entra', async () => {
    const r = await ingresso(biglietto('a.mangiagi', { admin: true }));
    expect(r.stato).toBe(403);
    expect(r.testo).toContain('Chiedi a HR');
  });

  it('login con la password del Portale: vale il nome utente del Portale e quello di Copilota', async () => {
    await consegna(elenco([{ ...voce('a.mangiagi', PASSWORD), admin: true, proprietario: true }]));
    for (const nome of ['a.mangiagi', PROPRIETARIO]) {
      const r = await login(nome, PASSWORD);
      expect(r.stato).toBe(200);
      // password giusta: sessione aperta, oppure (amministratore con un'email nota) codice mandato per email
      expect(r.corpo.ok === true || r.corpo.codiceRichiesto === true).toBe(true);
    }
    expect((await login('a.mangiagi', 'sbagliata-del-tutto')).stato).toBe(401);
    expect((await login(PROPRIETARIO, 'sbagliata-del-tutto')).stato).toBe(401);
    // senza il segno di proprietario nell'elenco la stessa persona non ha un account qui
    await consegna(elenco([{ ...voce('a.mangiagi', PASSWORD), admin: true }]));
    expect((await login('a.mangiagi', PASSWORD)).stato).toBe(401);
    expect((await login(PROPRIETARIO, PASSWORD)).stato).toBe(401);
  });

  it('Copilota con più proprietari: non si sceglie a caso, vale solo lo stesso nome utente', async () => {
    await consegna(elenco([{ ...voce('a.mangiagi', PASSWORD), admin: true, proprietario: true }]));
    const verifica = verificaPortaleDaCopia(db.prisma, null)!;
    expect(await verifica('a.mangiagi', PASSWORD, '127.0.0.1')).toEqual({ username: 'a.mangiagi' });
    expect(await verifica(PROPRIETARIO, PASSWORD, '127.0.0.1')).toBeNull();
    expect(await verificaPortaleDaCopia(db.prisma, PROPRIETARIO)!('a.mangiagi', PASSWORD, '127.0.0.1')).toEqual({ username: 'a.mangiagi', account: PROPRIETARIO });
  });
});

describe('Copilota con più proprietari', () => {
  it('LOGBOOK_PROPRIETARIO_PORTALE dice in quale account entra il proprietario della suite; un nome che non è fra i proprietari non vale', async () => {
    const due = { username: 'mario.rossi', tutti: [{ username: 'mario.rossi' }, { username: CREDENZIALI_DEMO.admin.username }] };
    const prova = async (proprietarioDelPortale: string | undefined) => {
      const s2 = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, proprietario: due, proprietarioDelPortale, codiceAccesso: false });
      try {
        const r = await fetch(`${s2.base}/accesso/portale?b=${encodeURIComponent(biglietto('a.mangiagi', { proprietario: true }))}`, { redirect: 'manual' });
        return { stato: r.status, testo: await r.text() };
      } finally {
        await s2.chiudi();
      }
    };
    const senza = await prova(undefined);
    expect(senza.stato).toBe(403);
    expect(senza.testo).toContain('LOGBOOK_PROPRIETARIO_PORTALE');
    expect((await prova('mario.rossi')).stato).toBe(302);
    expect((await prova('giulia.bianchi')).stato).toBe(403);     // non è fra i proprietari
  });
});

describe('revisione di sicurezza del 18/12/2026', () => {
  const sessioneValida = async (cookie: string) => (await fetch(`${server.base}/api/auth/io`, { headers: { Cookie: cookie } })).status === 200;

  it('password cambiata nel Portale, o persona tolta dall\'elenco: le sue sessioni di Copilota si chiudono', async () => {
    const mario = voce('mario.rossi', 'Betoniera-Prima-7788');
    const anna = voce('anna.bianchi', 'Betoniera-Anna-7788');
    expect((await consegna(elenco([mario, anna]))).status).toBe(200);
    const sMario = (await ingresso(biglietto('mario.rossi'))).cookie;
    const sAnna = (await ingresso(biglietto('anna.bianchi'))).cookie;
    expect(await sessioneValida(sMario)).toBe(true);
    // la stessa copia, come ogni 15 minuti: nessuno viene buttato fuori
    expect((await consegna(elenco([mario, anna]))).status).toBe(200);
    expect(await sessioneValida(sMario)).toBe(true);
    // Mario cambia password nel Portale: fuori lui, non Anna
    expect((await consegna(elenco([voce('mario.rossi', 'Betoniera-Dopo-7788'), anna]))).status).toBe(200);
    expect(await sessioneValida(sMario)).toBe(false);
    if (sAnna) {
      expect(await sessioneValida(sAnna)).toBe(true);
      // Anna tolta dall'elenco: fuori anche lei
      expect((await consegna(elenco([]))).status).toBe(200);
      expect(await sessioneValida(sAnna)).toBe(false);
    }
  });

  it('una richiesta che il browser dichiara partita da un altro sito è rifiutata, anche il login', async () => {
    const r = await fetch(`${server.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Logbook': '1', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ username: 'mario.rossi', password: 'qualunque-cosa-1' }),
    });
    expect(r.status).toBe(403);
    // dallo stesso sito passa (e qui la password è sbagliata: 401)
    const stesso = await fetch(`${server.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Logbook': '1', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ username: 'mario.rossi', password: 'qualunque-cosa-1' }),
    });
    expect(stesso.status).toBe(401);
  });
});
