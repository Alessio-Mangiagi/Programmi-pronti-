// "><(((º> sabusabu <º)))><"
// Scarico diretto da Viewpoint For Projects: POST /api/lavori/da-vfp contro un
// Viewpoint finto (STS, documento, indirizzo temporaneo, file), fino al lavoro pronto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { creaPdf } from './aiuti.js';

const DOC = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const REV = '11111111-2222-4333-8444-555555555555';
const FILE_PDF = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const FILE_DWG = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const PDF = creaPdf([
  'Commessa: CS-2024-118 Ampliamento capannone',
  '01.02.003 Scavo di sbancamento in terreno naturale mc 120,50 15,30 1.843,65',
  'TOTALE 1.843,65',
]);

// Viewpoint finto. `scena` cambia cosa risponde, `visto` ricorda le richieste.
const visto = [];
const scena = { token: 'tok-1', tokenValidi: new Set(['tok-1']), documento: null, file: PDF, statoSts: 200 };
const json = (res, stato, dati) => { res.writeHead(stato, { 'content-type': 'application/json' }); res.end(JSON.stringify(dati)); };

const finto = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => { corpo += c; });
  req.on('end', () => {
    visto.push({ metodo: req.method, url: req.url, autorizzazione: req.headers.authorization || null, corpo });
    const base = 'http://127.0.0.1:' + finto.address().port;

    if (req.url === '/STS') {
      if (scena.statoSts !== 200) return json(res, scena.statoSts, {});
      return json(res, 200, { IssueResult: { Token: scena.token, ExpiresIn: 3600 } });
    }
    if (req.url.startsWith('/blob/')) {                       // indirizzo temporaneo: niente token nostro
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      if (scena.aPezzi) {                                     // senza Content-Length: la dimensione si scopre leggendo
        const meta = Math.ceil(scena.file.length / 2);
        res.write(scena.file.subarray(0, meta));
        return res.end(scena.file.subarray(meta));
      }
      return res.end(scena.file);
    }
    if (!scena.tokenValidi.has(String(req.headers.authorization || '').replace('Bearer ', ''))) return json(res, 401, {});

    if (req.url === `/vfp/api/v2/documents/${DOC}`) return scena.documento ? json(res, 200, scena.documento) : json(res, 404, {});
    if (req.url === `/vfp/api/v1/documents/${DOC}/revisions/${REV}/files`) {
      return json(res, 200, [{ Id: FILE_PDF, Name: 'computo', Extension: 'pdf', IsPrimary: true, Size: String(PDF.length) }]);
    }
    const blob = /\/files\/([0-9a-f-]+)\/bloburl$/.exec(req.url);
    if (blob) return json(res, 200, { Url: `${base}/blob/${blob[1]}?firma=x`, UrlExpiryInSeconds: 60 });
    json(res, 404, {});
  });
});
await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-vfp-test-'));
process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';            // ritentativi senza attese vere: i test non devono durare minuti
process.env.DATA_DIR = CARTELLA;
process.env.VFP_ACCESSO = 'sts';                     // il .env vero potrebbe dire trimble: qui si prova l'STS finto
process.env.VFP_EMAIL = '';
process.env.VFP_USERNAME = 'utente.tecnico';
process.env.VFP_PASSWORD = 'segreta';
process.env.VFP_STS_URL = 'http://127.0.0.1:' + finto.address().port + '/STS';
process.env.VFP_API_BASE = 'http://127.0.0.1:' + finto.address().port;

const { app } = await import('../server.js');
const { CONFIG } = await import('../src/config.js');
const { _svuotaCacheToken } = await import('../src/trimble/vfp.js');
const { statoCoda } = await import('../src/coda.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(async () => {
  // I lavori accodati dai test che non ne aspettano l'esito stanno ancora girando:
  // togliere la cartella sotto i piedi alla pipeline riempie il log di ENOENT.
  for (let giro = 0; giro < 150 && (statoCoda().inCorso || statoCoda().attesa); giro++) {
    await new Promise((ok) => setTimeout(ok, 100));
  }
  server.close();
  finto.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const DOCUMENTO = {
  Id: DOC, Name: 'Computo metrico', RevisionReference: 'C01', CurrentRevisionId: REV, PrimaryFileId: FILE_PDF,
  Files: [{ Id: FILE_PDF, Name: 'computo.pdf', Extension: 'pdf', IsPrimary: true, Size: String(PDF.length) }],
};

const chiedi = (corpo) => fetch(base + '/api/lavori/da-vfp', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ traduttore: 'pcq-econ', formato: 'xlsx', ...corpo }),
});

async function attendiEsito(id) {
  const limite = Date.now() + 30000;
  while (Date.now() < limite) {
    const { lavoro } = await (await fetch(base + '/api/lavori/' + id)).json();
    if (lavoro.stato === 'pronto' || lavoro.stato === 'errore') return lavoro;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  throw new Error('timeout sul lavoro ' + id);
}

test('GET /api/vfp/stato: collegato', async () => {
  assert.deepEqual(await (await fetch(base + '/api/vfp/stato')).json(), { configurato: true, motivo: null, accesso: 'sts', email: null, login: null, cartellaPredefinita: null });
});

test('documento di Viewpoint -> lavoro pronto, con i riferimenti di Viewpoint', async () => {
  scena.documento = DOCUMENTO;
  visto.length = 0;
  const res = await chiedi({ document_id: DOC });
  assert.equal(res.status, 202);
  const { lavoro } = await res.json();
  assert.equal(lavoro.nomeFile, 'computo.pdf');
  assert.deepEqual(lavoro.vfp, { document_id: DOC, revision_id: REV, file_id: FILE_PDF, revisione: 'C01' });
  assert.equal((await attendiEsito(lavoro.id)).stato, 'pronto');

  // accesso con utente e password, poi documento, indirizzo temporaneo, file
  assert.deepEqual(visto.map((v) => v.url.split('?')[0]), [
    '/STS', `/vfp/api/v2/documents/${DOC}`,
    `/vfp/api/v1/documents/${DOC}/revisions/${REV}/files/${FILE_PDF}/bloburl`, `/blob/${FILE_PDF}`,
  ]);
  assert.deepEqual(JSON.parse(visto[0].corpo), { Username: 'utente.tecnico', Password: 'segreta', ApplicationID: CONFIG.vfp.applicationId });
  assert.equal(visto[1].autorizzazione, 'Bearer tok-1');
  assert.equal(visto[3].autorizzazione, null);              // il token non esce verso l'indirizzo temporaneo
});

test('senza Files nel documento si chiede l\'elenco; fra piu\' file vince il PDF', async () => {
  scena.documento = { ...DOCUMENTO, Files: [] };
  visto.length = 0;
  let res = await chiedi({ document_id: DOC });
  assert.equal(res.status, 202);
  assert.equal((await res.json()).lavoro.nomeFile, 'computo.pdf');      // Name "computo" + Extension "pdf"
  assert.ok(visto.some((v) => v.url.endsWith(`/revisions/${REV}/files`)));
  assert.ok(!visto.some((v) => v.url === '/STS'));                       // token ancora valido: non si rifà l'accesso

  scena.documento = {
    ...DOCUMENTO, PrimaryFileId: FILE_DWG,
    Files: [{ Id: FILE_DWG, Name: 'tavola.dwg', Extension: 'dwg', IsPrimary: true }, DOCUMENTO.Files[0]],
  };
  res = await chiedi({ document_id: DOC });
  assert.equal((await res.json()).lavoro.vfp.file_id, FILE_PDF);
});

test('token scaduto: si rifà l\'accesso una volta e si riprova', async () => {
  scena.documento = DOCUMENTO;
  scena.token = 'tok-2';
  scena.tokenValidi = new Set(['tok-2']);                    // quello in cache (tok-1) non vale piu'
  visto.length = 0;
  assert.equal((await chiedi({ document_id: DOC })).status, 202);
  assert.equal(visto.filter((v) => v.url === '/STS').length, 1);
});

test('errori: non PDF 415, troppo grande 413, inesistente 502, codice sbagliato 400', async () => {
  scena.documento = DOCUMENTO;
  scena.file = Buffer.from('non sono un pdf');
  scena.documento = { ...DOCUMENTO, Files: [{ Id: FILE_DWG, Name: 'tavola.dwg', Extension: 'dwg', IsPrimary: true }], PrimaryFileId: FILE_DWG };
  let res = await chiedi({ document_id: DOC });
  assert.equal(res.status, 415);
  assert.match((await res.json()).errore, /tavola\.dwg/);

  scena.file = PDF;
  scena.documento = { ...DOCUMENTO, Files: [{ ...DOCUMENTO.Files[0], Size: String(CONFIG.maxPdfByte + 1) }] };
  assert.equal((await chiedi({ document_id: DOC })).status, 413);

  scena.documento = null;
  res = await chiedi({ document_id: DOC });
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /non trovato in Viewpoint/);

  visto.length = 0;
  for (const corpo of [{ document_id: '12345' }, {}, { document_id: DOC, formato: 'boh' }]) {
    assert.equal((await chiedi(corpo)).status, 400);
  }
  assert.equal(visto.length, 0);                              // richieste sbagliate: Viewpoint non viene chiamato
});

test('dimensione non dichiarata: il limite vale lo stesso, mentre si scarica', async () => {
  const limite = CONFIG.maxPdfByte;
  scena.documento = { ...DOCUMENTO, Files: [{ Id: FILE_PDF, Name: 'computo.pdf', Extension: 'pdf', IsPrimary: true }] };   // niente Size
  scena.file = PDF;
  scena.aPezzi = true;
  try {
    CONFIG.maxPdfByte = PDF.length - 1;
    assert.equal((await chiedi({ document_id: DOC })).status, 413);
    CONFIG.maxPdfByte = PDF.length;                           // al limite esatto passa
    assert.equal((await chiedi({ document_id: DOC })).status, 202);
  } finally {
    CONFIG.maxPdfByte = limite;
    scena.aPezzi = false;
  }
});

test('utente o password rifiutati: 502 con un messaggio leggibile, senza la password', async () => {
  scena.documento = DOCUMENTO;
  scena.statoSts = 401;
  _svuotaCacheToken();
  const res = await chiedi({ document_id: DOC });
  assert.equal(res.status, 502);
  const testo = JSON.stringify(await res.json());
  assert.match(testo, /rifiutato utente o password/);
  assert.equal(testo.includes('segreta'), false);
  scena.statoSts = 200;
});

// L'STS vero risponde 400 (errore generico WCF) a credenziali sbagliate, non 401:
// il messaggio deve dire lo stesso che il problema sono le credenziali, non un "HTTP 400" muto.
test('STS che risponde 400 a credenziali sbagliate: messaggio sulle credenziali, senza la password', async () => {
  scena.documento = DOCUMENTO;
  scena.statoSts = 400;
  _svuotaCacheToken();
  const res = await chiedi({ document_id: DOC });
  assert.equal(res.status, 502);
  const testo = JSON.stringify(await res.json());
  assert.match(testo, /rifiutato le credenziali/);
  assert.match(testo, /Trimble ID/);
  assert.equal(testo.includes('segreta'), false);
  scena.statoSts = 200;
});

test('senza credenziali: 503 e stato "non collegato"', async () => {
  const password = CONFIG.vfp.password;
  CONFIG.vfp.password = '';
  try {
    visto.length = 0;
    const res = await chiedi({ document_id: DOC });
    assert.equal(res.status, 503);
    assert.match((await res.json()).errore, /manca VFP_PASSWORD/);
    assert.equal((await (await fetch(base + '/api/vfp/stato')).json()).configurato, false);
    assert.equal(visto.length, 0);
  } finally {
    CONFIG.vfp.password = password;
  }
});
