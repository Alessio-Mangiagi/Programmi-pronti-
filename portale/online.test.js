// "><(((º> sabusabu <º)))><"
// Test dei programmi online (online.js e utentiPerOnline di server.js): biglietti d'ingresso firmati e
// copia degli utenti. Zero dipendenze: node --test.
//
// Quello che deve restare vero: un programma online accetta SOLO quello che il portale ha firmato, per
// lui, e da poco; nell'elenco finisce solo chi può davvero usare quel programma, con l'impronta della
// password e mai la password.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Come in server.test.js: DATA_DIR prima di caricare server.js, che la legge una volta sola. Se un altro
// file di test l'ha già impostata nello stesso processo si usa quella.
const DATA = process.env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'portale-online-'));
process.env.DATA_DIR = DATA;
if (!fs.existsSync(path.join(DATA, 'utenti.json'))) fs.writeFileSync(path.join(DATA, 'utenti.json'), '[]');

const online = require('./online');
const { utentiPerOnline } = require('./server.js');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'portale-online-chiave-'));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const { privata, pubblica } = online.chiave(TMP);
const ORA = Date.UTC(2026, 11, 18, 9, 0, 0);
const MARIO = { username: 'mrossi', nome: 'Mario Rossi', email: 'm.rossi@cosedilspa.com', admin: false, proprietario: false };

test('chiave: creata una volta, poi sempre la stessa; la pubblica sono 32 byte', () => {
  assert.strictEqual(online.chiave(TMP).pubblica, pubblica);
  assert.strictEqual(Buffer.from(pubblica, 'base64url').length, 32);
  assert.match(fs.readFileSync(path.join(TMP, 'online-chiave.pem'), 'utf8'), /BEGIN PRIVATE KEY/);
});

test('biglietto: vale per quel programma, per un minuto, e dice chi è la persona', () => {
  const b = online.biglietto('ddt', MARIO, privata, ORA);
  const c = online.verifica(b, pubblica, { tipo: 'biglietto', aud: 'ddt', ora: ORA + 5000 });
  assert.ok(c);
  assert.deepStrictEqual([c.sub, c.nome, c.email, c.admin, c.proprietario], ['mrossi', 'Mario Rossi', 'm.rossi@cosedilspa.com', false, false]);
  assert.strictEqual(c.exp - c.iat, online.BIGLIETTO_S);
  assert.match(c.jti, /^[0-9a-f]{24}$/);
  // due biglietti per la stessa persona hanno numeri diversi: il programma li accetta una volta sola
  assert.notStrictEqual(online.verifica(online.biglietto('ddt', MARIO, privata, ORA), pubblica, { tipo: 'biglietto', aud: 'ddt', ora: ORA }).jti, c.jti);
});

test('biglietto rifiutato: altro programma, scaduto, dal futuro, ritoccato, altra chiave, usato come elenco', () => {
  const b = online.biglietto('ddt', MARIO, privata, ORA);
  const ok = { tipo: 'biglietto', aud: 'ddt', ora: ORA };
  assert.strictEqual(online.verifica(b, pubblica, { ...ok, aud: 'logbook' }), null);                     // altro programma
  assert.strictEqual(online.verifica(b, pubblica, { ...ok, ora: ORA + (online.BIGLIETTO_S + 1) * 1000 }), null);   // scaduto
  assert.strictEqual(online.verifica(b, pubblica, { ...ok, ora: ORA - 5 * 60 * 1000 }), null);          // firmato "fra 5 minuti"
  assert.strictEqual(online.verifica(b, pubblica, { ...ok, tipo: 'utenti' }), null);                     // non è un elenco
  // contenuto ritoccato (admin: true) con la firma di prima
  const [v, corpo, firma] = b.split('.');
  const ritoccato = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corpo, 'base64url')), admin: true })).toString('base64url');
  assert.strictEqual(online.verifica(`${v}.${ritoccato}.${firma}`, pubblica, ok), null);
  // firmato da un'altra chiave
  const altra = crypto.generateKeyPairSync('ed25519').privateKey;
  assert.strictEqual(online.verifica(online.biglietto('ddt', MARIO, altra, ORA), pubblica, ok), null);
  for (const robaccia of ['', 'v1.a', 'v2.a.b', 'v1..', null, 'v1.e30.e30']) assert.strictEqual(online.verifica(robaccia, pubblica, ok), null);
  assert.strictEqual(online.verifica(b, 'chiave-sbagliata', ok), null);
});

test('elenco utenti: impronte e serie, mai altro', () => {
  const utenti = [{ ...MARIO, salt: 'aa', hash: 'bb', password: 'NON DEVE USCIRE', sv: 3 }];
  const c = online.verifica(online.elencoUtenti('confronta', utenti, privata, ORA), pubblica, { tipo: 'utenti', aud: 'confronta', ora: ORA });
  assert.strictEqual(c.serie, ORA);
  assert.deepStrictEqual(c.utenti, [{ ...MARIO, salt: 'aa', hash: 'bb' }]);
  assert.strictEqual(c.exp - c.iat, online.ELENCO_S);
});

test('programmi: predefiniti, file che cambia o spegne, solo https, PORTALE_ONLINE=off', () => {
  const dir = fs.mkdtempSync(path.join(TMP, 'cfg-'));
  assert.deepStrictEqual(Object.keys(online.programmi(dir, {})).sort(), ['confronta', 'ddt', 'logbook']);
  fs.writeFileSync(path.join(dir, 'online.json'), JSON.stringify({ programmi: {
    logbook: false, ddt: { url: 'https://ddt.esempio.it/' }, confronta: { url: 'http://in-chiaro.esempio.it' }, incampo: { url: 'http://localhost:5190' },
  } }));
  // spento, cambiato (senza barra finale), scartato perché in chiaro, aggiunto per le prove in locale
  assert.deepStrictEqual(online.programmi(dir, {}), { ddt: { url: 'https://ddt.esempio.it' }, incampo: { url: 'http://localhost:5190' } });
  assert.deepStrictEqual(online.programmi(dir, { PORTALE_ONLINE: 'off' }), {});
});

test('utentiPerOnline: solo attivi, con la password scelta e abilitati al programma', () => {
  const u = (extra) => ({ nome: 'X', ruolo: 'utente', salt: 's', hash: 'h', ...extra });
  const prima = fs.readFileSync(path.join(DATA, 'utenti.json'), 'utf8');
  fs.writeFileSync(path.join(DATA, 'utenti.json'), JSON.stringify([
    u({ username: 'capo', ruolo: 'admin', proprietario: true, email: 'capo@esempio.it' }),
    u({ username: 'tutti' }),                                   // senza elenco: i programmi di tutti
    u({ username: 'solo-ddt', apps: ['ddt'] }),
    u({ username: 'solo-magazzino', apps: ['magazzino'] }),     // il Magazzino sta dentro "DDT e Magazzino"
    u({ username: 'spento', disattivato: true }),
    u({ username: 'provvisorio', mustChange: true }),
    u({ username: 'senza-impronta', salt: '', hash: '' }),
  ]));
  try {
    const nomi = (id) => utentiPerOnline(id).map((x) => x.username).sort();
    assert.deepStrictEqual(nomi('ddt'), ['capo', 'solo-ddt', 'solo-magazzino', 'tutti']);
    assert.deepStrictEqual(nomi('confronta'), ['capo', 'tutti']);
    assert.deepStrictEqual(nomi('non-esiste'), []);
    const capo = utentiPerOnline('ddt').find((x) => x.username === 'capo');
    assert.deepStrictEqual(capo, { username: 'capo', nome: 'X', email: 'capo@esempio.it', admin: true, proprietario: true, salt: 's', hash: 'h' });
    // email dedotta quando l'admin non l'ha impostata, come per SkyTower e InCampo
    assert.match(utentiPerOnline('ddt').find((x) => x.username === 'tutti').email, /^tutti@/);
  } finally {
    fs.writeFileSync(path.join(DATA, 'utenti.json'), prima);
  }
});

test('sincronizzatore: consegna a ogni programma, ricorda l\'esito, non solleva se un programma non risponde', async () => {
  const dir = fs.mkdtempSync(path.join(TMP, 'sinc-'));
  const arrivi = [];
  const fetchFinto = async (url, opzioni) => {
    arrivi.push({ url, busta: JSON.parse(opzioni.body).busta });
    if (url.includes('copilota')) throw new Error('rete giù');
    if (url.includes('confronto')) return { ok: false, status: 503, json: async () => ({ ok: false, error: 'chiave mancante' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, utenti: 1 }) };
  };
  const righe = [];
  const s = online.creaSincronizzatore({
    dataDir: dir, fetchFn: fetchFinto, log: (r) => righe.push(r),
    utentiPer: (id) => (id === 'ddt' ? [{ ...MARIO, salt: 'aa', hash: 'bb' }] : []),
  });
  const esiti = await s.adesso();
  assert.strictEqual(arrivi.length, 3);
  assert.ok(arrivi.every((a) => a.url.endsWith('/api/portale/utenti')));
  // ogni programma riceve un elenco firmato per lui
  const { pubblica: pub } = online.chiave(dir);
  const perDdt = arrivi.find((a) => a.url.includes('ddt-magazzino'));
  assert.strictEqual(online.verifica(perDdt.busta, pub, { tipo: 'utenti', aud: 'ddt' }).utenti[0].username, 'mrossi');
  assert.strictEqual(online.verifica(perDdt.busta, pub, { tipo: 'utenti', aud: 'logbook' }), null);
  assert.deepStrictEqual([esiti.ddt.ok, esiti.logbook.ok, esiti.confronta.ok], [true, false, false]);
  assert.match(esiti.logbook.errore, /rete giù/);
  assert.match(esiti.confronta.errore, /chiave mancante/);
  assert.strictEqual(s.stato().find((p) => p.id === 'ddt').utenti, 1);
  assert.strictEqual(righe.length, 3);
  await s.adesso();
  assert.strictEqual(righe.length, 3);            // stesso esito di prima: niente righe nuove nel log
});

test('indirizzo d\'ingresso: il biglietto viaggia come parametro b', () => {
  const b = online.biglietto('ddt', MARIO, privata, ORA);
  const url = new URL(online.indirizzoIngresso('https://ddt.esempio.it', b));
  assert.strictEqual(url.pathname, '/accesso/portale');
  assert.strictEqual(url.searchParams.get('b'), b);
});
