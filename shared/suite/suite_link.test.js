// "><(((º> sabusabu <º)))><"
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const suite = require('./suite_link.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-link-'));
const FILE_TOKEN = path.join(tmp, '.token');
const FILE_COMMESSE = path.join(tmp, 'commesse.json');

test('token: creato una volta, riletto, verificato', () => {
  delete process.env.SUITE_TOKEN;
  const t1 = suite.token(FILE_TOKEN);
  assert.ok(t1.length >= 32);
  assert.strictEqual(fs.readFileSync(FILE_TOKEN, 'utf8').trim(), t1);
  assert.strictEqual(suite.token(FILE_TOKEN), t1);
  assert.ok(suite.verifica(t1, FILE_TOKEN));
  assert.ok(!suite.verifica('altro', FILE_TOKEN));
  assert.ok(!suite.verifica(null, FILE_TOKEN));
});

test('normalizzaCommessa e urlPubblico', () => {
  assert.strictEqual(suite.normalizzaCommessa(' 101-003 '), '101-003');
  assert.strictEqual(suite.normalizzaCommessa('c-2026 014'), 'C-2026014');
  delete process.env.SUITE_DOMINIO;
  assert.strictEqual(suite.urlPubblico('ddt'), 'http://localhost:5050');
  // programma unico "DDT e Magazzino": il Magazzino si apre dentro il Lettore DDT
  assert.strictEqual(suite.urlPubblico('magazzino'), 'http://localhost:5050/magazzino');
  process.env.SUITE_DOMINIO = 'cosedil.it';
  assert.strictEqual(suite.urlPubblico('magazzino'), 'https://lettore-ddt.cosedil.it/magazzino');
  process.env.MAGAZZINO_PROGRAMMA_UNICO = '0';                      // Magazzino da solo: indirizzo proprio
  assert.strictEqual(suite.urlPubblico('magazzino'), 'https://magazzino-operativo.cosedil.it');
  delete process.env.MAGAZZINO_PROGRAMMA_UNICO;
  delete process.env.SUITE_DOMINIO;
});

test("link con l'host della richiesta: il cookie del portale vale per l'host, non per la porta", () => {
  delete process.env.SUITE_DOMINIO;
  // portale aperto come 127.0.0.1 o da un altro PC: il link prende quell'host, non "localhost"
  assert.strictEqual(suite.urlPubblico('incampo', '127.0.0.1:8080'), 'http://127.0.0.1:5190');
  assert.strictEqual(suite.urlPubblico('incampo', '192.168.1.5'), 'http://192.168.1.5:5190');
  assert.strictEqual(suite.urlPubblico('magazzino', '127.0.0.1'), 'http://127.0.0.1:5050/magazzino');
  assert.strictEqual(suite.urlPubblico('incampo', 'localhost:8080'), 'http://localhost:5190');
  assert.strictEqual(suite.urlPubblico('incampo'), 'http://localhost:5190');            // senza host: come prima
  assert.strictEqual(suite.conHostRichiesta('http://localhost:5200/#giacenze', '[::1]:8080'), 'http://[::1]:5200/#giacenze');
  // solo un host di loopback si cambia; un host strano non entra mai nel link
  assert.strictEqual(suite.conHostRichiesta('https://incampo.cosedil.it/x', '127.0.0.1'), 'https://incampo.cosedil.it/x');
  assert.strictEqual(suite.conHostRichiesta('http://localhost:5190', 'evil.com/<x>'), 'http://localhost:5190');
  assert.strictEqual(suite.conHostRichiesta('http://localhost:5190', ''), 'http://localhost:5190');
  assert.strictEqual(suite.hostDaRichiesta('Portale.Lan:8080'), 'portale.lan');
  process.env.SUITE_DOMINIO = 'cosedil.it';                                            // dietro Caddy: invariato
  assert.strictEqual(suite.urlPubblico('incampo', '127.0.0.1'), 'https://incampo.cosedil.it');
  delete process.env.SUITE_DOMINIO;
});

test('registro commesse: salva, unisce doppioni, rilegge, trova', () => {
  const out = suite.salvaCommesse([
    { code: '101-003', nome: 'Porto di Augusta', stato: 'attiva' },
    { codice: ' 101-003 ', cliente: 'Autorità portuale' },        // stesso codice (spazi attorno): si unisce
    { code: 'C-2026-014', nome: 'Scuola Messina', stato: 'chiusa' },
    { code: '', nome: 'senza codice' },
  ], { file: FILE_COMMESSE });
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out[0], { code: '101-003', nome: 'Porto di Augusta', stato: 'attiva', cliente: 'Autorità portuale', indirizzo: '', note: '', email: '', cartella: '' });
  assert.strictEqual(suite.commesse({ file: FILE_COMMESSE, soloAttive: true }).length, 1);
  assert.strictEqual(suite.trovaCommessa(' c-2026-014 ', { file: FILE_COMMESSE }).nome, 'Scuola Messina');
  assert.strictEqual(suite.trovaCommessa('999', { file: FILE_COMMESSE }), null);
  assert.deepStrictEqual(suite.commesse({ file: path.join(tmp, 'manca.json') }), []);
});

test('documenti delle commesse (CONTRATTI §14): cartelle, indirizzi proposti, validazione, ricerca', () => {
  delete process.env.SUITE_DOCUMENTI_DIR;
  delete process.env.SUITE_DOMINIO_DOCUMENTI;
  assert.strictEqual(suite.cartellaDocumenti(), path.join(path.resolve(__dirname, '..', '..'), 'Documenti commesse'));
  assert.strictEqual(suite.nomeCartellaCommessa('101/003'), '101-003');
  assert.strictEqual(suite.nomeCartellaCommessa(' CON '), '_CON');                    // nome riservato di Windows
  assert.strictEqual(suite.emailProposta('C-2024 015'), 'c-2024-015@documenti.cosedilspa.com');
  assert.strictEqual(suite.emailProposta('///'), 'commessa@documenti.cosedilspa.com');
  assert.strictEqual(suite.normalizzaEmailDocumenti(' Cantiere.Acireale '), 'cantiere.acireale@documenti.cosedilspa.com');
  assert.strictEqual(suite.normalizzaEmailDocumenti(''), '');
  assert.throws(() => suite.normalizzaEmailDocumenti('x@gmail.com'), /deve finire con @documenti\.cosedilspa\.com/);
  for (const sbagliato of ['-x', 'a..b', 'a b', 'à', 'x'.repeat(65)]) {
    assert.throws(() => suite.normalizzaEmailDocumenti(sbagliato), /non valido/, sbagliato);
  }
  process.env.SUITE_DOCUMENTI_DIR = path.join(tmp, 'doc');
  process.env.SUITE_DOMINIO_DOCUMENTI = 'Doc.Azienda.it.';
  const lista = suite.salvaCommesse([
    { code: '101-003', email: 'SEDE@doc.azienda.it' },
    { code: 'C 7', cartella: 'D:\\Cantieri\\C7' },
    { code: 'Z-9', stato: 'chiusa' },
  ], { file: FILE_COMMESSE });
  assert.strictEqual(lista[0].email, 'sede@doc.azienda.it');                         // ripulito, non validato
  assert.strictEqual(suite.cartellaCommessa(lista[0]), path.join(tmp, 'doc', '101-003'));
  assert.strictEqual(suite.cartellaCommessa(lista[1]), 'D:\\Cantieri\\C7');           // scelta dall'admin
  assert.strictEqual(suite.emailCommessa(lista[1]), 'c-7@doc.azienda.it');           // vuota: quella proposta
  assert.strictEqual(suite.commessaPerEmail('Sede@Doc.Azienda.it', { file: FILE_COMMESSE }).code, '101-003');
  assert.strictEqual(suite.commessaPerEmail('c-7@doc.azienda.it', { lista }).code, 'C 7');
  assert.strictEqual(suite.commessaPerEmail('z-9@doc.azienda.it', { lista }), null);  // commessa chiusa: niente posta
  delete process.env.SUITE_DOCUMENTI_DIR;
  delete process.env.SUITE_DOMINIO_DOCUMENTI;
});

test('chiama: header, query, JSON, file nel corpo, errori', async () => {
  process.env.SUITE_TOKEN = 'token-di-prova';
  const ricevute = [];
  const server = http.createServer((req, res) => {
    let corpo = [];
    req.on('data', (c) => corpo.push(c));
    req.on('end', () => {
      corpo = Buffer.concat(corpo);
      ricevute.push({ url: req.url, method: req.method, headers: req.headers, corpo });
      if (req.url.startsWith('/api/suite/errore')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ errore: 'Commessa non trovata' }));
      }
      if (req.url.startsWith('/api/suite/file')) {
        res.writeHead(200, { 'Content-Type': 'application/pdf' });
        return res.end(Buffer.from('%PDF-1.4'));
      }
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, n: corpo.length }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.SUITE_URL_MAGAZZINO = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const r = await suite.chiama('magazzino', 'POST', '/suite/commesse/101-003/task',
      { dati: { titolo: 'Gru ferma' }, parametri: { q: 'a b', vuoto: '' }, utente: 'mrossi', nome: 'Mario Rossi', email: 'm@x.it' });
    assert.deepStrictEqual(r, { ok: true, n: JSON.stringify({ titolo: 'Gru ferma' }).length });
    const h = ricevute[0].headers;
    assert.strictEqual(ricevute[0].url, '/api/suite/commesse/101-003/task?q=a+b');
    assert.strictEqual(h['x-suite-token'], 'token-di-prova');
    assert.strictEqual(h['x-suite-utente'], 'mrossi');
    assert.strictEqual(h['x-suite-email'], 'm@x.it');
    assert.strictEqual(h['content-type'], 'application/json');

    await suite.chiama('magazzino', 'POST', '/suite/doc', { corpoFile: { dati: Buffer.from('ciao'), tipo: 'text/plain', nome: 'nota è.txt' } });
    assert.strictEqual(ricevute[1].headers['x-suite-nome-file'], encodeURIComponent('nota è.txt'));
    assert.strictEqual(ricevute[1].corpo.toString(), 'ciao');

    const f = await suite.chiama('magazzino', 'GET', '/suite/file', { grezzo: true });
    assert.strictEqual(f.tipo, 'application/pdf');
    assert.strictEqual(f.dati.toString(), '%PDF-1.4');

    await assert.rejects(suite.chiama('magazzino', 'GET', '/suite/errore'), (e) => e instanceof suite.SuiteError && e.stato === 404 && e.messaggio === 'Commessa non trovata');
  } finally {
    server.close();
  }
  process.env.SUITE_URL_MAGAZZINO = 'http://127.0.0.1:1/api';
  await assert.rejects(suite.chiama('magazzino', 'GET', '/x', { timeout: 500 }), (e) => e.stato === 503 && /non raggiungibile/.test(e.messaggio));
  assert.strictEqual(await suite.raggiungibile('magazzino', 300), false);
  delete process.env.SUITE_URL_MAGAZZINO;
  delete process.env.SUITE_TOKEN;
});


test('accendi: app spenta lanciata una volta sola, poi risponde; app fuori elenco no', async () => {
  // server finto di OCR Documenti: /api/ping risponde solo dopo il "lancio" (avvia.vbs finto)
  let acceso = false;
  let lanci = 0;
  const srv = http.createServer((req, res) => {
    if (!acceso) { req.socket.destroy(); return; }
    res.writeHead(req.url === '/api/ping' ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.SUITE_URL_OCR = `http://127.0.0.1:${srv.address().port}`;
  try {
    const lancia = (file) => {
      lanci++;
      assert.ok(file.endsWith(path.join('ocr-documenti', 'avvia.vbs')));
      setTimeout(() => { acceso = true; }, 120);
    };
    const [a, b] = await Promise.all([
      suite.accendi('ocr', { attesaMs: 3000, ogniMs: 40, lancia }),
      suite.accendi('ocr', { attesaMs: 3000, ogniMs: 40, lancia }),
    ]);
    assert.deepStrictEqual([a, b, lanci], [true, true, 1]);
    assert.strictEqual(await suite.accendi('ocr', { lancia }), true);      // già accesa: nessun lancio in più
    assert.strictEqual(lanci, 1);
    assert.strictEqual(await suite.accendi('analista', { attesaMs: 100, lancia }), false);   // fuori elenco
  } finally {
    delete process.env.SUITE_URL_OCR;
    srv.close();
  }
});

test('chiama con timeout lungo (oltre i 300 s di fetch): stessa risposta ed errori, via http.request', async () => {
  const srv = http.createServer((req, res) => {
    const pezzi = [];
    req.on('data', (c) => pezzi.push(c));
    req.on('end', () => {
      if (req.url.startsWith('/errore')) { res.writeHead(415, { 'Content-Type': 'application/json' }); res.end('{"error":"formato"}'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ byte: Buffer.concat(pezzi).length, nome: req.headers['x-suite-nome-file'] }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.SUITE_URL_OCR = `http://127.0.0.1:${srv.address().port}`;
  try {
    const r = await suite.chiama('ocr', 'POST', '/api/suite/ocr', { corpoFile: { dati: Buffer.alloc(1234), tipo: 'application/pdf', nome: 'a b.pdf' }, timeout: 600000 });
    assert.deepStrictEqual(r, { byte: 1234, nome: 'a%20b.pdf' });
    // dal disco, a flusso: i file grandi non passano dalla memoria
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'suite-flusso-')), 'grande.zip');
    fs.writeFileSync(f, Buffer.alloc(300000, 7));
    const d = await suite.chiama('ocr', 'POST', '/api/suite/ocr', { corpoFile: { percorso: f, nome: 'grande.zip' } });
    assert.deepStrictEqual(d, { byte: 300000, nome: 'grande.zip' });
    fs.rmSync(path.dirname(f), { recursive: true });
    await assert.rejects(suite.chiama('ocr', 'POST', '/errore', { dati: { x: 1 }, timeout: 600000 }), (e) => e.stato === 415 && /formato/.test(e.message));
  } finally {
    delete process.env.SUITE_URL_OCR;
    srv.close();
  }
  // app spenta: stesso 503 di fetch
  process.env.SUITE_URL_OCR = 'http://127.0.0.1:1';
  try {
    await assert.rejects(suite.chiama('ocr', 'GET', '/x', { timeout: 600000 }), (e) => e.stato === 503);
  } finally {
    delete process.env.SUITE_URL_OCR;
  }
});

test('envPulito: un solo Path con System32 davanti, niente variabili dell\'app che chiama', () => {
  const vecchio = { PORT: process.env.PORT, COSEDIL_SSO: process.env.COSEDIL_SSO };
  process.env.PORT = '5185';
  process.env.COSEDIL_SSO = 'off';
  try {
    const env = suite.envPulito();
    assert.strictEqual(env.PORT, undefined);
    assert.strictEqual(env.COSEDIL_SSO, undefined);
    assert.strictEqual(env.PORTALE_APRE_BROWSER, '1');
    assert.strictEqual(Object.keys(env).filter((k) => k.toUpperCase() === 'PATH').length, 1);
    assert.match(env.Path, /System32;/i);
    assert.ok(env.Path.toLowerCase().indexOf('system32') < 30);
  } finally {
    for (const [k, v] of Object.entries(vecchio)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});


// Dati dei gestionali dal Ponte Trimble (23/12/2026, CONTRATTI § 16): GET con token sotto /api/suite/gestionali.
test('gestionali: chiede al Ponte il dato del catalogo, col token e i filtri', async () => {
  const ricevute = [];
  const server = http.createServer((req, res) => {
    ricevute.push({ url: req.url, token: req.headers['x-suite-token'], utente: req.headers['x-suite-utente'] });
    res.writeHead(req.url.includes('sconosciuta') ? 404 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url.includes('sconosciuta') ? { errore: 'commessa non trovata in Alyante: 999-999' } : { commesse: [] }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.SUITE_URL_TRIMBLE = `http://127.0.0.1:${server.address().port}/api`;
  try {
    assert.ok(suite.AVVIABILI.trimble, 'il Ponte si accende da solo');
    const r = await suite.gestionali('/commesse', { parametri: { cerca: '195', aperte: 1 }, utente: 'mrossi', accendiSeSpento: false });
    assert.deepStrictEqual(r, { commesse: [] });
    assert.strictEqual(ricevute[0].url, '/api/suite/gestionali/commesse?cerca=195&aperte=1');
    assert.strictEqual(ricevute[0].token, suite.token());
    assert.strictEqual(ricevute[0].utente, 'mrossi');
    await assert.rejects(suite.gestionali('commesse/sconosciuta', { accendiSeSpento: false }),
      (e) => e.stato === 404 && /non trovata/.test(e.message));
  } finally {
    delete process.env.SUITE_URL_TRIMBLE;
    server.close();
  }
});

// Revisione di sicurezza del 30/12/2026: il token può stare fuori dalla cartella sincronizzata (SUITE_TOKEN_FILE).
test('token: con SUITE_TOKEN_FILE sta nel file scelto, creato con la sua cartella', () => {
  const prima = { t: process.env.SUITE_TOKEN, f: process.env.SUITE_TOKEN_FILE };
  delete process.env.SUITE_TOKEN;
  const scelto = path.join(tmp, 'fuori-da-onedrive', 'sotto', 'suite.token');
  process.env.SUITE_TOKEN_FILE = scelto;
  try {
    assert.strictEqual(suite.fileToken(), path.resolve(scelto));
    const t = suite.token();
    assert.ok(t.length >= 32);
    assert.strictEqual(fs.readFileSync(scelto, 'utf8').trim(), t, 'scritto nel file scelto');
    assert.strictEqual(suite.token(), t, 'riletto uguale');
    assert.ok(suite.verifica(t) && !suite.verifica('altro'));
    delete process.env.SUITE_TOKEN_FILE;
    assert.strictEqual(suite.fileToken(), suite.FILE_TOKEN, 'senza la variabile resta shared/suite/.token');
  } finally {
    if (prima.t === undefined) delete process.env.SUITE_TOKEN; else process.env.SUITE_TOKEN = prima.t;
    if (prima.f === undefined) delete process.env.SUITE_TOKEN_FILE; else process.env.SUITE_TOKEN_FILE = prima.f;
  }
});
