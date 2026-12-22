// "><(((º> sabusabu <º)))><"
// Letture da Field View (variante JSON) e rotte /api/fieldview/*, contro un finto
// servizio locale: nessuna chiamata esce verso Trimble e non serve un token vero.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const NS = 'https://localhost.priority1.uk.net/Priority1WebServices/JSON';
const escXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const risposta = (operazione, valore) =>
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
  `<${operazione}Response xmlns="${NS}"><${operazione}Result>${escXml(JSON.stringify(valore))}</${operazione}Result>` +
  `</${operazione}Response></soap:Body></soap:Envelope>`;
const FAULT = '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault>' +
  '<faultcode>soap:Client</faultcode><faultstring>Invalid token</faultstring></soap:Fault></soap:Body></soap:Envelope>';

// Finto Field View: ricorda le richieste e risponde quello che gli si prepara.
const richieste = [];
let prossima = { stato: 200, corpo: '' };
const finto = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => { corpo += c; });
  req.on('end', () => {
    richieste.push({ url: req.url, intestazioni: req.headers, corpo });
    res.writeHead(prossima.stato, { 'content-type': 'text/xml; charset=utf-8' });
    res.end(prossima.corpo);
  });
});
await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-fv-test-'));
process.env.COSEDIL_SSO = 'off';
process.env.DATA_DIR = CARTELLA;
process.env.FIELDVIEW_TOKEN = 'token-di-prova';
process.env.FIELDVIEW_PROJECT_ID = '2464';
process.env.FIELDVIEW_URL = 'http://127.0.0.1:' + finto.address().port + '/XML/API_FormsServices.asmx';   // per gli allegati
process.env.FIELDVIEW_JSON_URL = 'http://127.0.0.1:' + finto.address().port + '/JSON/';

const { app } = await import('../server.js');
const { CONFIG } = await import('../src/config.js');
const { intervallo, percorsoWbs, testoRisultato, bustaJson } = await import('../src/trimble/fieldview-lettura.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(() => {
  server.close();
  finto.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const FORM = [
  { FormID: 'F1.1', FormType: 'Controllo Qualità', Status: 'Open', StatusDate: '2026-11-20T10:00:00', Location: 'VI01>VI01-Z01>VI01-Z01-BAG' },
  { FormID: 'F1.2', FormType: 'Controllo Qualità', Status: 'Closed', StatusDate: '2026-11-25T12:00:00', Location: 'Blocco B' },
  { FormID: 'F1.3', FormType: 'Ispezione', Status: 'Open', StatusDate: '2026-11-22T09:00:00', Location: 'A01.01.01 Sottofondi' },
];
const PERIODO = 'dal=2026-11-01&al=2026-11-30';

test('busta: token, null come xsi:nil, elenchi vuoti, booleani, escape', () => {
  const busta = bustaJson('Op', [['a', 'x & <y>'], ['b', null], ['c', []], ['d', false]], { token: 'T', ns: 'n' });
  assert.match(busta, /<Op xmlns="n"><apiToken>T<\/apiToken><a>x &amp; &lt;y&gt;<\/a><b xsi:nil="true"\/><c><\/c><d>false<\/d><\/Op>/);
});

test('risultato: testo dis-escapato, elemento vuoto, elemento assente', () => {
  assert.equal(testoRisultato(risposta('GetForm', { a: 'è <b> & "c"' }), 'GetForm'), '{"a":"è <b> & \\"c\\""}');
  assert.equal(testoRisultato('<r><GetFormResult /></r>', 'GetForm'), '');
  assert.equal(testoRisultato('<r><GetFormResult>&#123;&#x7D;</GetFormResult></r>', 'GetForm'), '{}');
  assert.throws(() => testoRisultato('<r/>', 'GetForm'), /risposta senza GetFormResult/);
});

test('intervallo: giornate intere, tre mesi al massimo, date vere', () => {
  assert.deepEqual(intervallo('2026-09-01', '2026-11-30'), { da: '2026-09-01T00:00:00', a: '2026-11-30T23:59:59' });
  assert.throws(() => intervallo('2026-08-01', '2026-11-25'), /tre mesi/);
  assert.throws(() => intervallo('2026-11-30', '2026-11-01'), /prima di quella di inizio/);
  assert.throws(() => intervallo('2026-02-31', '2026-03-10'), /AAAA-MM-GG/);
  assert.throws(() => intervallo('', '2026-03-10'), /data di inizio/);
});

test('posizione -> percorso WBS: i punti non separano', () => {
  assert.deepEqual(percorsoWbs('Blocco A > A01.01.01 Sottofondi'), ['Blocco A', 'A01.01.01 Sottofondi']);
  assert.deepEqual(percorsoWbs(''), []);
});

test('GET /api/fieldview/stato: collegato, con il progetto predefinito', async () => {
  const dati = await (await fetch(base + '/api/fieldview/stato')).json();
  assert.deepEqual(dati, { configurato: true, motivo: null, progettoPredefinito: '2464' });
});

test('GET /api/fieldview/form: elenco normalizzato, piu\' recenti in testa', async () => {
  prossima = { stato: 200, corpo: risposta('GetProjectFormsList', { Forms: FORM }) };
  richieste.length = 0;
  const res = await fetch(base + '/api/fieldview/form?' + PERIODO);
  assert.equal(res.status, 200);
  const dati = await res.json();

  assert.equal(dati.progetto, '2464');                      // dal .env, la richiesta non lo dice
  assert.equal(dati.totale, 3);
  assert.deepEqual(dati.form.map((f) => f.id), ['F1.2', 'F1.3', 'F1.1']);
  assert.deepEqual(dati.form[2].wbs, ['VI01', 'VI01-Z01', 'VI01-Z01-BAG']);
  assert.deepEqual(dati.form.map((f) => [f.nonConformita, f.aperto]), [[true, false], [false, true], [true, true]]);

  const r = richieste[0];
  assert.equal(r.url, '/JSON/API_FormsServices.asmx');
  assert.equal(r.intestazioni.soapaction, `"${NS}/GetProjectFormsList"`);
  assert.match(r.corpo, /<apiToken>token-di-prova<\/apiToken><projectId>2464<\/projectId>/);
  assert.match(r.corpo, /<createdDateFrom>2026-11-01T00:00:00<\/createdDateFrom><createdDateTo>2026-11-30T23:59:59<\/createdDateTo>/);
  assert.match(r.corpo, /<statusChangedDateFrom xsi:nil="true"\/>/);
});

test('GET /api/fieldview/form: le spunte filtrano, il totale resta', async () => {
  prossima = { stato: 200, corpo: risposta('GetProjectFormsList', FORM) };      // anche come array nudo
  const dati = await (await fetch(base + '/api/fieldview/form?' + PERIODO + '&soloNc=1&soloAperti=1&criterio=stato')).json();
  assert.deepEqual(dati.form.map((f) => f.id), ['F1.1']);
  assert.equal(dati.totale, 3);
  assert.match(richieste.at(-1).corpo, /<createdDateFrom xsi:nil="true"\/>.*<statusChangedDateFrom>2026-11-01T00:00:00</s);
});

test('GET /api/fieldview/form: periodo sbagliato = 400, senza chiamare Field View', async () => {
  richieste.length = 0;
  for (const q of ['dal=2026-08-01&al=2026-11-25', 'dal=2026-11-01', PERIODO + '&criterio=boh']) {
    const res = await fetch(base + '/api/fieldview/form?' + q);
    assert.equal(res.status, 400, q);
    assert.ok((await res.json()).errore);
  }
  assert.equal(richieste.length, 0);
});

test('errori di Field View: mai un elenco vuoto', async () => {
  prossima = { stato: 200, corpo: risposta('GetProjectFormsList', { Success: false, ErrorMessage: 'Progetto sconosciuto' }) };
  let res = await fetch(base + '/api/fieldview/form?' + PERIODO);
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /Progetto sconosciuto/);

  prossima = { stato: 200, corpo: FAULT };
  res = await fetch(base + '/api/fieldview/form?' + PERIODO);
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /Invalid token/);

  prossima = { stato: 200, corpo: risposta('GetProjectFormsList', { cosa: 'strana' }) };
  res = await fetch(base + '/api/fieldview/form?' + PERIODO);
  assert.equal(res.status, 502);
  assert.match((await res.json()).errore, /forma non riconosciuta/);
});

test('GET /api/fieldview/form/:id/pdf: il PDF decodificato, come allegato', async () => {
  const pdf = Buffer.from('%PDF-1.7 di prova');
  prossima = { stato: 200, corpo: risposta('GetFormPdf', { FilePayload: pdf.toString('base64') }) };
  const res = await fetch(base + '/api/fieldview/form/F1.13338/pdf');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="FieldView-F1.13338.pdf"');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), pdf);
  assert.match(richieste.at(-1).corpo, /<formId>F1\.13338<\/formId><showActions>true<\/showActions>/);
});

test('PDF: id non valido = 400, file rotto = 502', async () => {
  assert.equal((await fetch(base + '/api/fieldview/form/' + encodeURIComponent('a"b') + '/pdf')).status, 400);
  prossima = { stato: 200, corpo: risposta('GetFormPdf', { FilePayload: 'non base64!' }) };
  assert.equal((await fetch(base + '/api/fieldview/form/F1/pdf')).status, 502);
  prossima = { stato: 200, corpo: risposta('GetFormPdf', {}) };
  assert.equal((await fetch(base + '/api/fieldview/form/F1/pdf')).status, 502);
});

test('GET /api/fieldview/progetti: id e nome, qualunque sia l\'involucro', async () => {
  prossima = { stato: 200, corpo: risposta('GetProjectDetails', { ProjectInformation: [{ ProjectID: 2464, ProjectName: 'Ragusa-Catania' }] }) };
  const dati = await (await fetch(base + '/api/fieldview/progetti')).json();
  assert.deepEqual(dati.progetti, [{ id: '2464', nome: 'Ragusa-Catania' }]);
  assert.equal(richieste.at(-1).url, '/JSON/API_ProjectServices.asmx');
});

test('POST /api/fieldview/form/:id/documenti: il file arriva a Field View come allegato del form', async () => {
  prossima = { stato: 200, corpo: risposta('AddFormDocument', 'ok').replace(/JSON/g, 'XML') };
  const modulo = new FormData();
  modulo.append('file', new Blob([Buffer.from('%PDF-1.7 verbale')]), 'verbale è.pdf');
  const res = await fetch(base + '/api/fieldview/form/F1.13338/documenti', { method: 'POST', body: modulo });
  assert.equal(res.status, 201);
  const dati = await res.json();
  assert.deepEqual([dati.operazione, dati.formId, dati.file.nome], ['AddFormDocument', 'F1.13338', 'verbale è.pdf']);   // nome con accento intatto
  assert.equal(richieste.at(-1).url, '/XML/API_FormsServices.asmx');
  assert.match(richieste.at(-1).corpo, /<formId>F1\.13338<\/formId><documentBytes>[A-Za-z0-9+/=]+<\/documentBytes><fileName>verbale è\.pdf<\/fileName>/);

  richieste.length = 0;
  assert.equal((await fetch(base + '/api/fieldview/form/F1/documenti', { method: 'POST', body: new FormData() })).status, 400);   // senza file
  assert.equal(richieste.length, 0);

  prossima = { stato: 200, corpo: FAULT };
  const no = await fetch(base + '/api/fieldview/risposte/991/documenti', { method: 'POST', body: modulo });
  assert.equal(no.status, 502);
  assert.match(richieste.at(-1).corpo, /<AddFormAnswerDocument /);
});

test('senza token: 503 e nessuna chiamata', async () => {
  const token = CONFIG.fieldview.token;
  CONFIG.fieldview.token = '';
  try {
    richieste.length = 0;
    const res = await fetch(base + '/api/fieldview/form?' + PERIODO);
    assert.equal(res.status, 503);
    assert.match((await res.json()).errore, /manca FIELDVIEW_TOKEN/);
    assert.equal((await (await fetch(base + '/api/fieldview/stato')).json()).configurato, false);
    assert.equal(richieste.length, 0);
  } finally {
    CONFIG.fieldview.token = token;
  }
});
