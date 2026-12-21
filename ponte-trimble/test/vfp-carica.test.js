// "><(((º> sabusabu <º)))><"
// Caricamento verso Viewpoint For Projects: GET /api/vfp/cartelle (scelta della cartella),
// POST /api/vfp/documenti (file -> documento, revisione, completamento) e DESTINAZIONE=vfp
// per il file prodotto da un lavoro. Tutto contro un Viewpoint finto in locale, che imita
// il contratto dello Swagger pubblico: documento -> ETag -> If-Match -> indirizzo
// temporaneo -> PUT. Nessuna chiamata esce verso Trimble.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { creaPdf } from './aiuti.js';

const AZIENDA = '10000000-0000-4000-8000-000000000001';
const SEDE = '20000000-0000-4000-8000-000000000002';
const PROGETTO = '30000000-0000-4000-8000-000000000003';
const CART = '40000000-0000-4000-8000-000000000004';
const SOTTO = '50000000-0000-4000-8000-000000000005';
const NUOVO = '60000000-0000-4000-8000-000000000006';

// Viewpoint finto. `documenti` e' l'archivio: id -> {Id, Name, ParentId, Files, etag}.
// `visto` ricorda le richieste, `scena` forza i guasti.
const documenti = new Map();
const visto = [];
const caricati = [];                       // i byte arrivati con il PUT all'indirizzo temporaneo
const scena = { putStato: 200, etagVecchio: false, conflittoCreazione: false, vieta: false };
let giro = 0;
const nuovoEtag = () => '"' + (638000000000000000n + BigInt(++giro)) + '"';   // "ticks", come nello Swagger

const json = (res, stato, dati, intestazioni = {}) => {
  res.writeHead(stato, { 'content-type': 'application/json', ...intestazioni });
  res.end(dati === undefined ? '' : JSON.stringify(dati));
};

const finto = http.createServer((req, res) => {
  const pezzi = [];
  req.on('data', (c) => pezzi.push(c));
  req.on('end', () => {
    const grezzo = Buffer.concat(pezzi);
    const url = new URL(req.url, 'http://x');
    const voce = { metodo: req.method, percorso: url.pathname, query: url.searchParams, autorizzazione: req.headers.authorization || null, ifMatch: req.headers['if-match'] || null, corpo: grezzo.toString() };
    visto.push(voce);
    const base = 'http://127.0.0.1:' + finto.address().port;

    if (url.pathname === '/STS') return json(res, 200, { IssueResult: { Token: 'tok', ExpiresIn: 3600 } });
    if (url.pathname.startsWith('/carica/')) {                // indirizzo temporaneo: niente token nostro
      if (scena.putStato !== 200) { res.writeHead(scena.putStato); return res.end(); }
      const doc = documenti.get(url.pathname.split('/')[2]);
      caricati.push(grezzo);
      doc.Files = [{ Id: 'f', Name: url.searchParams.get('nome'), Status: 'Pending', Size: '0' }];
      res.writeHead(200);
      return res.end();
    }
    if (voce.autorizzazione !== 'Bearer tok') return json(res, 401, {});

    // navigazione: ogni livello con un involucro diverso, come capita fra le versioni delle rotte
    if (url.pathname === '/vfp/api/v1/enterprises') return json(res, 200, [{ Id: AZIENDA, Name: 'Cosedil' }]);
    if (url.pathname === `/vfp/api/v1/enterprises/${AZIENDA}/sites`) return json(res, 200, { Sites: [{ Id: SEDE, Name: 'Sede' }] });
    if (url.pathname === `/vfp/api/v1/sites/${SEDE}/projects`) return json(res, 200, { value: [{ Id: PROGETTO, Name: 'Ragusa-Catania' }] });
    if (url.pathname === `/vfp/api/v1/projects/${PROGETTO}/documentfolders`) {
      return json(res, 200, { DocumentFolders: [{ Id: SOTTO, Name: 'Verbali' }, { Id: CART, Name: 'Controlli qualità' }] });
    }
    if (url.pathname === `/vfp/api/v1/documentfolders/${CART}/childfolders`) return json(res, 200, []);

    // ricerca nella cartella: il filtro vero e' "contiene", non "uguale" (lo rifa' il client)
    const ricerca = /^\/vfp\/api\/v1\/documentfolders\/([0-9a-f-]+)\/documents$/.exec(url.pathname);
    if (ricerca) {
      if (ricerca[1] !== CART) return json(res, 404, {});
      const nome = (url.searchParams.get('name') || '').toLowerCase();
      const trovati = [...documenti.values()].filter((d) => d.nascosto !== true && d.Name.toLowerCase().includes(nome));
      return json(res, 200, { CurrentPage: 1, TotalRecords: trovati.length, Documents: trovati.map((d) => ({ Id: d.Id, Name: d.Name })) });
    }

    if (req.method === 'POST' && url.pathname === '/vfp/api/v3/documents') {
      if (scena.vieta) return json(res, 403, {});
      if (scena.conflittoCreazione) return json(res, 409, {});
      const dati = JSON.parse(voce.corpo);
      const doc = { Id: NUOVO, Name: dati.Name, ParentId: dati.ParentId, CurrentRevisionId: 'rev-1', RevisionReference: dati.RevisionReference || 'P01', Files: [], etag: nuovoEtag() };
      documenti.set(doc.Id, doc);
      return json(res, 201, doc);
    }

    const sulDocumento = /^\/vfp\/api\/v\d\/documents\/([0-9a-f-]+)(\/revisions|\/files)?$/.exec(url.pathname);
    const doc = sulDocumento && documenti.get(sulDocumento[1]);
    if (!doc) return json(res, 404, {});
    const { etag, nascosto, ...pubblico } = doc;

    if (req.method === 'GET' && !sulDocumento[2]) {
      // etagVecchio: si restituisce un ETag gia' superato, una volta sola (qualcuno ha modificato il documento nel frattempo)
      const dato = scena.etagVecchio ? '"vecchio"' : etag;
      scena.etagVecchio = false;
      return json(res, 200, pubblico, { ETag: dato });
    }
    if (req.method !== 'POST') return json(res, 404, {});
    if (voce.ifMatch !== etag) return json(res, 412, {});
    if (sulDocumento[2] === '/revisions') {
      const dati = JSON.parse(voce.corpo);
      Object.assign(doc, { CurrentRevisionId: 'rev-' + (++giro), RevisionReference: dati.RevisionReference || 'auto', Files: [], etag: nuovoEtag() });
      return json(res, 201, { Id: doc.CurrentRevisionId });
    }
    const nomeFile = JSON.parse(voce.corpo).FileName;
    return json(res, 200, { Url: `${base}/carica/${doc.Id}?nome=${encodeURIComponent(nomeFile)}&firma=x`, UrlExpiryInMinutes: 15 });
  });
});
await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-vfp-carica-'));
process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';            // ritentativi senza attese vere: i test non devono durare minuti
process.env.DATA_DIR = CARTELLA;
process.env.DESTINAZIONE = 'vfp';
process.env.VFP_ACCESSO = 'sts';                     // il .env vero potrebbe dire trimble: qui si prova l'STS finto
process.env.VFP_USERNAME = 'utente.tecnico';
process.env.VFP_PASSWORD = 'segreta';
process.env.VFP_FOLDER_ID = '';
process.env.VFP_STS_URL = 'http://127.0.0.1:' + finto.address().port + '/STS';
process.env.VFP_API_BASE = 'http://127.0.0.1:' + finto.address().port;

const { app } = await import('../server.js');
const { CONFIG } = await import('../src/config.js');
const { statoCoda } = await import('../src/coda.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(async () => {
  for (let i = 0; i < 150 && (statoCoda().inCorso || statoCoda().attesa); i++) await new Promise((ok) => setTimeout(ok, 100));
  server.close();
  finto.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const FILE = Buffer.from('contenuto del verbale, versione 1');

/** POST /api/vfp/documenti con un file e i campi dati. */
function carica(campi = {}, { contenuto = FILE, nome = 'Verbale 12.docx' } = {}) {
  const modulo = new FormData();
  modulo.append('file', new Blob([contenuto]), nome);
  for (const [k, v] of Object.entries({ cartella_id: CART, ...campi })) if (v != null) modulo.append(k, v);
  return fetch(base + '/api/vfp/documenti', { method: 'POST', body: modulo });
}
const soloApi = () => visto.filter((v) => v.percorso.startsWith('/vfp/')).map((v) => v.metodo + ' ' + v.percorso.replace('/vfp/api/', ''));

test('GET /api/vfp/cartelle: si scende da azienda a cartella, qualunque sia l\'involucro', async () => {
  const leggi = async (q = '') => (await fetch(base + '/api/vfp/cartelle' + q)).json();
  assert.deepEqual(await leggi(), { tipo: 'azienda', voci: [{ id: AZIENDA, nome: 'Cosedil', tipo: 'azienda', destinazione: false }] });
  assert.equal((await leggi(`?tipo=azienda&id=${AZIENDA}`)).voci[0].id, SEDE);
  assert.equal((await leggi(`?tipo=sede&id=${SEDE}`)).voci[0].nome, 'Ragusa-Catania');

  const cartelle = await leggi(`?tipo=progetto&id=${PROGETTO}`);
  assert.equal(cartelle.tipo, 'cartella');
  assert.deepEqual(cartelle.voci.map((v) => [v.nome, v.destinazione]), [['Controlli qualità', true], ['Verbali', true]]);   // in ordine alfabetico
  assert.deepEqual((await leggi(`?tipo=cartella&id=${CART}`)).voci, []);        // nessuna sottocartella: elenco vuoto, non errore

  assert.equal((await fetch(base + '/api/vfp/cartelle?tipo=boh')).status, 400);
  assert.equal((await fetch(base + '/api/vfp/cartelle?tipo=sede&id=12')).status, 400);
});

test('file nuovo -> documento creato, poi il file all\'indirizzo temporaneo senza il nostro token', async () => {
  visto.length = 0;
  const res = await carica({ descrizione: 'Verbale di sopralluogo', revisione: 'A01' });
  assert.equal(res.status, 201);
  const esito = await res.json();
  assert.equal(esito.esito, 'creato');
  assert.deepEqual(esito.documento, { id: NUOVO, titolo: 'Verbale 12', cartellaId: CART, revisionId: 'rev-1', revisione: 'A01' });
  assert.deepEqual(esito.file, { nome: 'Verbale 12.docx', byte: FILE.length });

  assert.deepEqual(soloApi(), [
    `GET v1/documentfolders/${CART}/documents`, 'POST v3/documents', `GET v2/documents/${NUOVO}`, `POST v1/documents/${NUOVO}/files`,
  ]);
  const creazione = visto.find((v) => v.percorso === '/vfp/api/v3/documents');
  assert.deepEqual(JSON.parse(creazione.corpo), { ParentId: CART, Name: 'Verbale 12', Description: 'Verbale di sopralluogo', RevisionReference: 'A01' });

  const richiesta = visto.find((v) => v.percorso.endsWith('/files'));
  assert.equal(richiesta.ifMatch, documenti.get(NUOVO).etag);                  // l'ETag dell'ultima GET, com'e'
  assert.deepEqual(JSON.parse(richiesta.corpo), { FileName: 'Verbale 12.docx' });

  const put = visto.at(-1);
  assert.equal(put.metodo + ' ' + put.percorso, `PUT /carica/${NUOVO}`);
  assert.equal(put.autorizzazione, null);
  assert.deepEqual(caricati.at(-1), FILE);
});

test('stesso nome una seconda volta: revisione nuova (predefinito), oppure salta, oppure errore', async () => {
  visto.length = 0;
  const v2 = Buffer.from('contenuto del verbale, versione 2');
  let res = await carica({ revisione: 'A02', note: 'corretta la data' }, { contenuto: v2 });
  assert.equal(res.status, 201);
  let esito = await res.json();
  assert.equal(esito.esito, 'revisionato');
  assert.equal(esito.documento.revisione, 'A02');
  assert.deepEqual(soloApi(), [
    `GET v1/documentfolders/${CART}/documents`, `GET v2/documents/${NUOVO}`, `POST v4/documents/${NUOVO}/revisions`,
    `GET v2/documents/${NUOVO}`, `POST v1/documents/${NUOVO}/files`,                // riletto: la revisione ha cambiato l'ETag
  ]);
  assert.deepEqual(JSON.parse(visto.find((v) => v.percorso.endsWith('/revisions')).corpo), { RevisionReference: 'A02', Notes: 'corretta la data' });
  assert.deepEqual(caricati.at(-1), v2);

  const quanti = caricati.length;
  res = await carica({ se_esiste: 'salta' });
  assert.equal(res.status, 200);
  esito = await res.json();
  assert.equal(esito.esito, 'saltato');
  assert.equal(esito.file, null);

  res = await carica({ se_esiste: 'errore' });
  assert.equal(res.status, 409);
  assert.match((await res.json()).errore, /c'è già un documento «Verbale 12»/);
  assert.equal(caricati.length, quanti);                                        // in nessuno dei due casi e' partito un file
});

test('un documento con un nome che ne contiene un altro non viene scambiato per lo stesso', async () => {
  // "Verbale 1" e' contenuto in "Verbale 12": la ricerca di Viewpoint li restituisce entrambi.
  documenti.get(NUOVO).nascosto = false;
  const prima = documenti.size;
  scena.conflittoCreazione = true;          // se prova a creare, vuol dire che NON l'ha scambiato per "Verbale 12"
  const res = await carica({}, { nome: 'Verbale 1.docx' });
  scena.conflittoCreazione = false;
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /esiste già un documento «Verbale 1»/);
  assert.equal(documenti.size, prima);
});

test('ETag superato (412): si rilegge il documento una volta e si riprova', async () => {
  visto.length = 0;
  // 1a GET (prima della revisione) regolare; la 2a, prima del file, restituisce un ETag vecchio
  const originale = finto.listeners('request')[0];
  let letture = 0;
  finto.removeAllListeners('request');
  finto.on('request', (req, res) => {
    if (req.method === 'GET' && req.url === `/vfp/api/v2/documents/${NUOVO}` && ++letture === 2) scena.etagVecchio = true;
    originale(req, res);
  });
  try {
    const res = await carica({ revisione: 'A03' });
    assert.equal(res.status, 201);
    assert.equal(visto.filter((v) => v.percorso.endsWith('/files')).length, 2);   // il primo tentativo ha preso 412
  } finally {
    finto.removeAllListeners('request');
    finto.on('request', originale);
  }
});

test('file non arrivato: il messaggio lo dice, e ripetere completa il documento senza una revisione in piu\'', async () => {
  documenti.clear();
  scena.putStato = 500;
  let res = await carica({}, { nome: 'Relazione.pdf' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /caricamento del file -> HTTP 500.*«Relazione» è rimasto senza file/);
  assert.deepEqual(documenti.get(NUOVO).Files, []);

  scena.putStato = 200;
  visto.length = 0;
  res = await carica({}, { nome: 'Relazione.pdf' });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).esito, 'completato');
  assert.ok(!visto.some((v) => v.percorso.endsWith('/revisions')));
  assert.equal(documenti.get(NUOVO).Files.length, 1);
});

test('richieste sbagliate: 400 senza chiamare Viewpoint; troppo grande 413; senza permesso 502 leggibile', async () => {
  visto.length = 0;
  assert.equal((await carica({ cartella_id: 'non-un-codice' })).status, 400);
  assert.equal((await carica({ se_esiste: 'boh' })).status, 400);
  assert.equal((await carica({ cartella_id: null })).status, 400);              // niente cartella e niente VFP_FOLDER_ID
  assert.equal((await fetch(base + '/api/vfp/documenti', { method: 'POST', body: new FormData() })).status, 400);
  assert.equal(visto.filter((v) => v.percorso.startsWith('/vfp/')).length, 0);

  const limite = CONFIG.vfp.maxUploadByte;
  CONFIG.vfp.maxUploadByte = FILE.length - 1;
  try {
    assert.equal((await carica({}, { nome: 'grande.bin' })).status, 413);
  } finally {
    CONFIG.vfp.maxUploadByte = limite;
  }

  documenti.clear();
  scena.vieta = true;
  const res = await carica({}, { nome: 'vietato.pdf' });
  scena.vieta = false;
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /non ha il permesso di scrivere/);
});

test('DESTINAZIONE=vfp: il file prodotto da un lavoro finisce nella cartella indicata', async () => {
  documenti.clear();
  assert.equal((await (await fetch(base + '/api/destinazione')).json()).nome, 'vfp');

  const modulo = new FormData();
  modulo.append('pdf', new Blob([creaPdf(['Commessa: CS-2024-118', '01.02.003 Scavo di sbancamento mc 120,50 15,30 1.843,65'])]), 'computo.pdf');
  modulo.append('traduttore', 'pcq-econ');
  modulo.append('formato', 'xlsx');
  const { lavoro } = await (await fetch(base + '/api/lavori', { method: 'POST', body: modulo })).json();
  for (let i = 0; i < 200; i++) {
    const stato = (await (await fetch(base + '/api/lavori/' + lavoro.id)).json()).lavoro.stato;
    if (stato === 'pronto') break;
    assert.notEqual(stato, 'errore');
    await new Promise((ok) => setTimeout(ok, 100));
  }

  const consegna = (corpo) => fetch(base + '/api/lavori/' + lavoro.id + '/carica', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
  });
  assert.equal((await consegna({})).status, 400);                               // nessuna cartella: errore di chi chiede

  const res = await consegna({ folderId: CART });
  assert.equal(res.status, 200);
  const { destinazione } = await res.json();
  assert.equal(destinazione.tipo, 'vfp');
  assert.equal(destinazione.documentId, NUOVO);
  // titolo del documento = nome del file prodotto senza estensione (es. "computo__pcq-econ")
  assert.match(documenti.get(NUOVO).Name, /^computo/);
  assert.equal(documenti.get(NUOVO).Files[0].Name, documenti.get(NUOVO).Name + '.xlsx');
});
