// "><(((º> sabusabu <º)))><"
// Richiamo dei file del DMS dal sito KnoS (src/richiamo.js): DMS e Viewpoint finti, niente browser (i byte li
// manda il test al posto di estensione-dms/). Si verifica che:
//  - si chiedano solo i file che mancano, uno per contenuto e per commessa, col link giusto;
//  - si salvi solo un file con peso e MD5 del DMS, e solo se e' stato chiesto;
//  - il giro dopo il richiamo carichi i file e segni i doppioni, senza errori.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-richiamo-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;
const DMS = path.join(TMP, 'archivio-dms');
fs.mkdirSync(DMS, { recursive: true });
Object.assign(process.env, {
  COSEDIL_SSO: 'off', VFP_ATTESA_MS: '1', DATA_DIR: path.join(TMP, 'ponte'), VFP_ACCESSO: 'sts', VFP_USERNAME: 'prova',
  VFP_PASSWORD: 'prova', VFP_STS_URL: indirizzo + '/STS', VFP_API_BASE: indirizzo, VFP_MAX_FILE_MB: '1', TRAVASO_RADICE: '',
  TRAVASO_SQL_DATABASE: 'TS_DMS_PROVA', TRAVASO_SQL_RADICI: DMS, TRAVASO_SQL_BASE: DMS, KNOS_URL: 'http://dms.finto:82/knos',
  PROTOCOLLO_AUTOMATICO: '0', PROTOCOLLO_DATABASE: '', PROTOCOLLO_DESTINAZIONE: '', PROTOCOLLO_VERIFICA_MS: '30',
});
for (const Name of ['177-125_ANAS', '195-137-4 - Morello 3']) finto.stato.progetti.push({ Id: crypto.randomUUID(), Name, sedeId: finto.stato.sedi[0].Id });

const CONTENUTI = {};
const riga = (File, contenuto, Commessa = '177-125', Byte = Buffer.byteLength(contenuto)) => {
  CONTENUTI[File] = contenuto;
  return { File, Impronta: crypto.createHash('md5').update(contenuto).digest('hex'), Byte, Direzione: 'Protocollo Entrata', Protocollo: 'prot ' + File, Commessa };
};
const RIGHE = [
  riga('0000000001_0001) Lettera à & 50%.pdf', 'lettera'),
  riga('0000000001_0002) copia.pdf', 'lettera'),                    // stesso contenuto, stessa commessa
  riga('0000000002_0001) altra commessa.pdf', 'lettera', '195-137_4'),
  riga('0000000003_0001) enorme.zip', 'x', '177-125', 5e6),          // oltre VFP_MAX_FILE_MB
  riga('nome senza codice.pdf', 'strano'),
];
const sql = await import('../src/sorgenti/sql.js');
sql._usaEsecutore((testo) => {
  if (/UltimoCaricamento/.test(testo)) return Object.assign([{ UltimoCaricamento: '2026-12-28 17:53:40' }], { colonne: ['UltimoCaricamento'] });
  return /AS Direzione/.test(testo) ? Object.assign(RIGHE.map((r) => ({ ...r })), { colonne: Object.keys(RIGHE[0]) }) : [];
});
const { app } = await import('../server.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port + '/api/protocollo';
const { linkFile } = await import('../src/richiamo.js');
const elenco = async () => (await fetch(base + '/richiamo')).json();
const manda = (chiave, corpo) => fetch(base + '/richiamo/' + chiave, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: corpo });

test.after(() => {
  sql._usaEsecutore(null);
  server.close();
  finto.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('link in KnoS: codici nel percorso, caratteri vietati come fa il sito', () => {
  assert.equal(linkFile('0000294829_0003) lettera.pdf'), 'http://dms.finto:82/KnoS_Catalog/0/0000294829/0003/lettera.pdf');
  assert.equal(linkFile('0000000001_0001) a & 50%.pdf'), 'http://dms.finto:82/KnoS_Catalog/0/0000000001/0001/a%20_%2050_.pdf');
  assert.equal(linkFile('senza codice.pdf'), null);
});

test('si chiede un file per contenuto e per commessa; troppo grandi e senza link restano fuori, contati', async () => {
  const r = await elenco();
  assert.deepEqual(r.file.map((f) => f.nome), [RIGHE[0].File, RIGHE[2].File]);
  assert.deepEqual(r.troppoGrandi, [RIGHE[3].File]);
  assert.equal(r.senzaLink, 1);
  assert.equal(r.presenti, 0);
});

test('una pagina di accesso, un file diverso o una chiave inventata non si salvano', async () => {
  const [f] = (await elenco()).file;
  assert.equal((await manda(f.chiave, '<html>Accedi</html>')).status, 422);
  assert.equal((await manda(f.chiave, 'letterA')).status, 422, 'stesso peso, contenuto diverso');
  assert.equal((await manda(f.chiave, 'let')).status, 422);
  assert.equal((await manda(crypto.randomUUID(), 'lettera')).status, 404);
  assert.deepEqual(fs.readdirSync(DMS), [], 'niente file, nemmeno provvisori');
});

test('richiamo e poi giro: i file arrivano, il doppione si salta senza essere un errore', async () => {
  for (const f of (await elenco()).file) assert.equal((await manda(f.chiave, CONTENUTI[f.nome])).status, 201);
  const dopo = await elenco();
  assert.equal(dopo.file.length, 0);
  assert.equal(dopo.presenti, 2);
  const { eseguiProtocollo } = await import('../src/protocollo.js');
  const g = await eseguiProtocollo({ vfp: await import('../src/trimble/vfp.js') });
  // errori: solo quello troppo grande e quello senza link, che non si sono potuti richiamare
  assert.deepEqual(g.conteggi, { creato: 2, doppione: 1, errore: 2 });
  assert.equal(finto.stato.documenti.length, 2);
});
