// "><(((º> sabusabu <º)))><"
// Trimble Connect: login dal browser (authorization code), rinnovo con refresh token
// monouso, elenco di progetti e cartelle, caricamento di un file in tre passi.
// Tutto contro un Trimble finto in locale che imita il servizio di accesso e la Core API
// 2.0 come descritti nella specifica ufficiale. Nessuna chiamata esce verso Trimble.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const visto = [];
const caricati = [];
// refresh: il refresh token valido in questo momento (cambia a ogni rinnovo: e' monouso)
const scena = { refresh: null, giro: 0, accessValido: null, stati: [], putStato: 200 };
const json = (res, stato, dati) => { res.writeHead(stato, { 'content-type': 'application/json' }); res.end(JSON.stringify(dati)); };

const finto = http.createServer((req, res) => {
  const pezzi = [];
  req.on('data', (c) => pezzi.push(c));
  req.on('end', () => {
    const grezzo = Buffer.concat(pezzi);
    const url = new URL(req.url, 'http://x');
    const voce = { metodo: req.method, percorso: url.pathname, query: url.searchParams, intestazioni: req.headers, corpo: grezzo.toString() };
    visto.push(voce);
    const base = 'http://127.0.0.1:' + finto.address().port;

    if (url.pathname === '/oauth/token') {
      const modulo = new URLSearchParams(voce.corpo);
      const atteso = 'Basic ' + Buffer.from('app-id:app-segreto').toString('base64');
      if (req.headers.authorization !== atteso) return json(res, 401, { error: 'invalid_client' });
      const buono = modulo.get('grant_type') === 'authorization_code'
        ? modulo.get('code') === 'codice-buono'
        : modulo.get('grant_type') === 'refresh_token' && modulo.get('refresh_token') === scena.refresh;
      if (!buono) return json(res, 400, { error: 'invalid_grant', error_description: 'token scaduto' });
      scena.giro++;
      scena.refresh = 'refresh-' + scena.giro;
      scena.accessValido = 'access-' + scena.giro;
      return json(res, 200, { access_token: scena.accessValido, refresh_token: scena.refresh, expires_in: 3600 });
    }
    if (url.pathname.startsWith('/su/')) {                    // indirizzo temporaneo: nessuna intestazione nostra
      if (scena.putStato !== 200) { res.writeHead(scena.putStato); return res.end(); }
      caricati.push(grezzo);
      res.writeHead(200);
      return res.end();
    }
    if (req.headers.authorization !== 'Bearer ' + scena.accessValido) return json(res, 401, {});

    if (url.pathname === '/tc/projects') return json(res, 200, [{ id: 'P1', name: 'Ragusa-Catania', rootId: 'RADICE', location: 'europe', size: 9 }]);
    if (url.pathname === '/tc/projects/P1') return json(res, 200, { id: 'P1', name: 'Ragusa-Catania', rootId: 'RADICE' });
    if (url.pathname === '/tc/folders/RADICE/items') {
      return json(res, 200, [{ id: 'C1', name: 'Qualità', type: 'FOLDER', parentId: 'RADICE' }, { id: 'F9', name: 'nota.pdf', type: 'FILE', parentId: 'RADICE', versionId: 'V9' }]);
    }
    // Forma della Core API v2 (eu.api.trimble.com/connect/v2): { items, links } a pagine.
    if (url.pathname === '/tc/folders/PAGINE/items') {
      if (url.searchParams.get('skipToken') === '2') return json(res, 200, { items: [{ id: 'F2', name: 'b.pdf', type: 'FILE', parentId: 'PAGINE' }], links: {} });
      return json(res, 200, { items: [{ id: 'C2', name: 'Sotto', type: 'FOLDER', parentId: 'PAGINE' }], links: { next: { href: `${base}/tc/folders/PAGINE/items?skipToken=2` } } });
    }
    // pagina successiva che punta a un altro server: il Ponte non deve mandarci il token
    if (url.pathname === '/tc/folders/FUORI/items') {
      return json(res, 200, { items: [], links: { next: { href: 'https://altro.esempio.it/rubatoken' } } });
    }
    if (url.pathname === '/tc/files/fs/upload' && req.method === 'POST') {
      return json(res, 202, { uploadId: 'U1', status: 'UPLOADABLE', contents: [{ url: `${base}/su/U1?firma=x`, type: 'SINGLEPART' }] });
    }
    if (url.pathname === '/tc/files/fs/upload' && req.method === 'GET') {
      // gli stati preparati dal test, uno per richiesta; finiti quelli, DONE
      const stato = scena.stati.shift() || 'DONE';
      return json(res, 200, stato === 'DONE' ? { uploadId: 'U1', status: 'DONE', fileId: 'F1', versionId: 'V1' } : { uploadId: 'U1', status: stato, errorReason: 'virus' });
    }
    json(res, 404, {});
  });
});
await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));
const trimble = 'http://127.0.0.1:' + finto.address().port;

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-connect-test-'));
process.env.COSEDIL_SSO = 'off';
process.env.DATA_DIR = CARTELLA;
process.env.DESTINAZIONE = 'connect';
process.env.TRIMBLE_CLIENT_ID = 'app-id';
process.env.TRIMBLE_CLIENT_SECRET = 'app-segreto';
process.env.TRIMBLE_REFRESH_TOKEN = '';
process.env.TRIMBLE_FOLDER_ID = '';
process.env.TRIMBLE_AUTH_URL = trimble + '/oauth/authorize';
process.env.TRIMBLE_TOKEN_URL = trimble + '/oauth/token';
process.env.TRIMBLE_API_BASE = trimble + '/tc';
process.env.TRIMBLE_REDIRECT_URI = 'http://localhost:3011/api/trimble/ritorno';

const { app } = await import('../server.js');
const { _svuotaCacheToken } = await import('../src/trimble/client.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;
const FILE_ACCESSO = path.join(CARTELLA, 'trimble-oauth.json');

test.after(() => {
  server.close();
  finto.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const leggi = async (percorso) => (await fetch(base + percorso)).json();

test('senza login: stato e destinazione dicono cosa manca, le chiamate non partono', async () => {
  const stato = await leggi('/api/trimble/stato');
  assert.deepEqual([stato.configurato, stato.autenticato, stato.accesso], [true, false, '/api/trimble/accesso']);
  const destinazione = await leggi('/api/destinazione');
  assert.equal(destinazione.configurata, false);
  assert.match(destinazione.motivo, /manca il login/);

  visto.length = 0;
  const res = await fetch(base + '/api/trimble/progetti');
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /manca il login/);
  assert.equal(visto.length, 0);
});

test('login dal browser: state monouso, codice scambiato con Basic, refresh token salvato su disco', async () => {
  const andata = await fetch(base + '/api/trimble/accesso', { redirect: 'manual' });
  assert.equal(andata.status, 302);
  const verso = new URL(andata.headers.get('location'));
  assert.equal(verso.origin + verso.pathname, trimble + '/oauth/authorize');
  assert.deepEqual(
    [verso.searchParams.get('response_type'), verso.searchParams.get('client_id'), verso.searchParams.get('scope'), verso.searchParams.get('redirect_uri')],
    ['code', 'app-id', 'openid connect', 'http://localhost:3011/api/trimble/ritorno'],
  );
  const state = verso.searchParams.get('state');
  assert.ok(state.length >= 20);

  // un ritorno con uno state che non e' partito da qui non collega niente
  assert.equal((await fetch(base + '/api/trimble/ritorno?code=codice-buono&state=inventato')).status, 400);
  assert.equal(fs.existsSync(FILE_ACCESSO), false);

  visto.length = 0;
  const ritorno = await fetch(base + `/api/trimble/ritorno?code=codice-buono&state=${state}`);
  assert.equal(ritorno.status, 200);
  assert.match(await ritorno.text(), /è collegato/);
  const scambio = new URLSearchParams(visto[0].corpo);
  assert.deepEqual([scambio.get('grant_type'), scambio.get('code'), scambio.get('redirect_uri')], ['authorization_code', 'codice-buono', 'http://localhost:3011/api/trimble/ritorno']);
  assert.equal(scambio.has('client_secret'), false);          // le credenziali vanno in Basic, non nel corpo
  assert.equal(JSON.parse(fs.readFileSync(FILE_ACCESSO, 'utf8')).refresh_token, 'refresh-1');

  assert.equal((await fetch(base + `/api/trimble/ritorno?code=codice-buono&state=${state}`)).status, 400);   // lo state vale una volta sola
  assert.equal((await leggi('/api/trimble/stato')).autenticato, true);
});

test('progetti e cartelle: dalla radice del progetto, con il tipo di ogni voce', async () => {
  assert.deepEqual((await leggi('/api/trimble/progetti')).progetti, [{ id: 'P1', name: 'Ragusa-Catania', rootId: 'RADICE', location: 'europe' }]);
  const { cartelle } = await leggi('/api/trimble/cartelle?projectId=P1');
  assert.deepEqual(cartelle.map((c) => [c.id, c.type]), [['C1', 'FOLDER'], ['F9', 'FILE']]);
  assert.equal((await fetch(base + '/api/trimble/cartelle?parentId=' + encodeURIComponent('../projects'))).status, 400);   // l'id finisce nell'indirizzo
});

test('Core API v2: risposte { items, links } seguite pagina per pagina, mai fuori dal server', async () => {
  const { cartelle } = await leggi('/api/trimble/cartelle?parentId=PAGINE');
  assert.deepEqual(cartelle.map((c) => [c.id, c.type]), [['C2', 'FOLDER'], ['F2', 'FILE']]);
  const fuori = await fetch(base + '/api/trimble/cartelle?parentId=FUORI');
  assert.equal(fuori.status >= 500, true);
  assert.match(JSON.stringify(await fuori.json()), /fuori da TRIMBLE_API_BASE|Trimble/);
});

test('riavvio: il refresh token si rilegge dal disco, e a ogni rinnovo si salva quello nuovo', async () => {
  _svuotaCacheToken();                                         // come un riavvio: niente in memoria
  visto.length = 0;
  assert.equal((await fetch(base + '/api/trimble/progetti')).status, 200);
  assert.equal(new URLSearchParams(visto[0].corpo).get('refresh_token'), 'refresh-1');
  assert.equal(JSON.parse(fs.readFileSync(FILE_ACCESSO, 'utf8')).refresh_token, 'refresh-2');
  assert.equal(fs.readFileSync(FILE_ACCESSO, 'utf8').includes('access-'), false);   // su disco solo il refresh token
});

function carica(campi = {}, contenuto = Buffer.from('contenuto del file')) {
  const modulo = new FormData();
  modulo.append('file', new Blob([contenuto]), 'Relazione finale.pdf');
  for (const [k, v] of Object.entries(campi)) modulo.append(k, v);
  return fetch(base + '/api/trimble/file', { method: 'POST', body: modulo });
}

test('caricamento: indirizzo temporaneo, PUT senza intestazioni nostre, attesa fino a DONE', async () => {
  visto.length = 0;
  scena.stati = ['UPLOADABLE'];                                // la prima volta Connect sta ancora elaborando
  const res = await carica({ cartella_id: 'C1' });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { fileId: 'F1', versionId: 'V1', uploadId: 'U1', stato: 'DONE' });

  const [avvio, put, attesa1, attesa2] = visto;
  assert.equal(avvio.metodo + ' ' + avvio.percorso, 'POST /tc/files/fs/upload');
  assert.deepEqual([avvio.query.get('parentId'), avvio.query.get('parentType')], ['C1', 'FOLDER']);
  assert.deepEqual(JSON.parse(avvio.corpo), { name: 'Relazione finale.pdf' });
  assert.equal(put.metodo + ' ' + put.percorso, 'PUT /su/U1');
  assert.equal(put.intestazioni.authorization, undefined);
  assert.equal(caricati.at(-1).toString(), 'contenuto del file');
  assert.deepEqual([attesa1.query.get('uploadId'), attesa1.query.get('wait')], ['U1', 'true']);
  assert.equal(attesa2.metodo, 'GET');
});

test('caricamento: errori leggibili (file scartato, PUT fallito, cartella mancante)', async () => {
  scena.stati = ['ERROR'];
  let res = await carica({ cartella_id: 'C1' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /ha scartato il file \(virus\)/);

  scena.putStato = 403;
  res = await carica({ cartella_id: 'C1' });
  scena.putStato = 200;
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /caricamento del file -> HTTP 403/);

  visto.length = 0;
  assert.equal((await carica()).status, 400);                 // niente cartella_id e niente TRIMBLE_FOLDER_ID
  assert.equal((await fetch(base + '/api/trimble/file', { method: 'POST', body: new FormData() })).status, 400);
  assert.equal(visto.length, 0);
});

test('refresh token non piu\' valido: il messaggio dice di rifare il login', async () => {
  _svuotaCacheToken();
  scena.refresh = 'cambiato-altrove';                          // quello su disco non vale piu'
  const res = await fetch(base + '/api/trimble/progetti');
  assert.equal(res.status, 502);
  const testo = JSON.stringify(await res.json());
  assert.match(testo, /invalid_grant.*Rifare il login: \/api\/trimble\/accesso/);
  assert.equal(testo.includes('app-segreto'), false);
});
