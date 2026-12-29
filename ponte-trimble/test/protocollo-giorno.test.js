// "><(((º> sabusabu <º)))><"
// Protocollo automatico, scelte del 29/12/2026 (src/protocollo.js): «ultimo giorno» o «tutto», un file per
// contenuto, freno dei file vuoti di Viewpoint. DMS finto che applica davvero il filtro sulla data scritto
// nella query, Viewpoint finto di strumenti-prova/. Si verifica che:
//  - l'ultimo giorno sia quello dei dati e si allarghi fino all'ultimo giro riuscito (niente buchi);
//  - un giro con errori non faccia avanzare la finestra;
//  - lo stesso contenuto nella stessa commessa si porti una volta sola, anche in giri diversi;
//  - un primo file rimasto a 0 byte fermi il giro, e i giri automatici diventino prove.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-giorno-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;
const DMS = path.join(TMP, 'archivio-dms');
Object.assign(process.env, {
  COSEDIL_SSO: 'off', VFP_ATTESA_MS: '1', DATA_DIR: path.join(TMP, 'ponte'), VFP_ACCESSO: 'sts', VFP_USERNAME: 'prova',
  VFP_PASSWORD: 'prova', VFP_STS_URL: indirizzo + '/STS', VFP_API_BASE: indirizzo, TRAVASO_RADICE: '',
  TRAVASO_SQL_DATABASE: 'TS_DMS_PROVA', TRAVASO_SQL_RADICI: DMS, TRAVASO_SQL_BASE: DMS,
  PROTOCOLLO_AUTOMATICO: '0', PROTOCOLLO_DATABASE: '', PROTOCOLLO_DESTINAZIONE: '', PROTOCOLLO_VERIFICA_MS: '30',
});
for (const Name of ['177-125_ANAS', '195-137-4 - Morello 3']) finto.stato.progetti.push({ Id: crypto.randomUUID(), Name, sedeId: finto.stato.sedi[0].Id });

fs.mkdirSync(DMS, { recursive: true });
let righe = [];
/** Un file del protocollo caricato nel DMS in quel momento; md5 uguale = stesso contenuto. */
const carica = (nome, md5, quando, { commessa = '177-125', suDisco = true } = {}) => {
  if (suDisco) fs.writeFileSync(path.join(DMS, nome), 'contenuto ' + md5);
  righe.push({ quando, File: nome, Impronta: md5, Direzione: 'Protocollo Entrata', Protocollo: 'prot ' + nome, Commessa: commessa });
};
const sql = await import('../src/sorgenti/sql.js');
sql._usaEsecutore((testo) => {
  if (/UltimoCaricamento/.test(testo)) return Object.assign([{ UltimoCaricamento: righe.map((r) => r.quando).sort().at(-1) ?? null }], { colonne: ['UltimoCaricamento'] });
  if (!/AS Direzione/.test(testo)) return [];
  const dal = /DateVersion >= CONVERT\(datetime, '([^']+)'/.exec(testo)?.[1] ?? '';
  return Object.assign(righe.filter((r) => r.quando >= dal).map(({ quando, ...r }) => r), { colonne: ['File', 'Impronta', 'Direzione', 'Protocollo', 'Commessa'] });
});
const vfp = await import('../src/trimble/vfp.js');
const p = await import('../src/protocollo.js');

const nomi = () => finto.stato.documenti.map((d) => d.Name).sort();
test.beforeEach(() => {
  righe = [];
  finto.stato.documenti.length = 0;
  fs.rmSync(path.join(process.env.DATA_DIR, 'protocollo'), { recursive: true, force: true });
});
test.after(() => {
  sql._usaEsecutore(null);
  finto.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('da quando: la mezzanotte dell\'ultimo giorno dei dati, o l\'ultimo giro riuscito se e\' prima', () => {
  assert.equal(p.dalQuando('2026-12-28 17:53:40'), '2026-12-28 00:00:00');
  assert.equal(p.dalQuando('2026-12-28 17:53:40', '2026-12-23 18:10:00'), '2026-12-23 18:10:00');
  assert.equal(p.dalQuando('2026-12-28 17:53:40', '2026-12-28 12:00:00'), '2026-12-28 00:00:00');
  assert.equal(p.dalQuando(null), null);
  const q = p.queryProtocollo(['177-125'], { dal: '2026-12-28 00:00:00' });
  assert.equal(sql.controllaQuery(q), q.trim());
  assert.throws(() => p.queryProtocollo(['177-125'], { dal: "2026' OR 1=1" }), /data non valida/);
});

test('ultimo giorno: predefinito, porta solo i file di quel giorno; «tutto» porta anche i vecchi, senza ricaricare', async () => {
  carica('vecchio.pdf', 'A', '2026-12-10 10:00:00');
  carica('mattina.pdf', 'B', '2026-12-28 08:05:00');
  carica('sera.pdf', 'C', '2026-12-28 17:53:40');
  assert.equal(p.qualiProtocollo(), 'giorno');
  const g = await p.eseguiProtocollo({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  assert.equal(g.dal, '2026-12-28 00:00:00');
  assert.deepEqual(nomi(), ['mattina', 'sera']);
  p.scegliQualiProtocollo('tutto', { utente: 'a.rossi' });
  const t = await p.eseguiProtocollo({ vfp });
  assert.equal(t.quali, 'tutto');
  assert.equal(t.dal, null);
  assert.deepEqual(t.conteggi, { creato: 1, uguale: 2 });
  assert.throws(() => p.scegliQualiProtocollo('ieri'), /sconosciuta/);
});

test('niente buchi: dopo giorni di fermo si riparte dall\'ultimo giro riuscito', async () => {
  carica('venerdi.pdf', 'A', '2026-12-18 12:00:00');
  await p.eseguiProtocollo({ vfp });
  carica('venerdi-sera.pdf', 'B', '2026-12-18 18:00:00');
  carica('lunedi.pdf', 'C', '2026-12-21 09:00:00');
  carica('martedi.pdf', 'D', '2026-12-22 09:00:00');
  const g = await p.eseguiProtocollo({ vfp });
  assert.equal(g.dal, '2026-12-18 12:00:00');
  assert.deepEqual(nomi(), ['lunedi', 'martedi', 'venerdi', 'venerdi-sera']);
});

test('un file mancante non si perde: la finestra non avanza finche\' non arriva', async () => {
  carica('buono.pdf', 'A', '2026-12-21 09:00:00');
  await p.eseguiProtocollo({ vfp });
  carica('manca.pdf', 'B', '2026-12-22 09:00:00', { suDisco: false });
  const g = await p.eseguiProtocollo({ vfp });
  assert.equal(g.conteggi.errore, 1);
  carica('dopo.pdf', 'C', '2026-12-24 09:00:00');
  fs.writeFileSync(path.join(DMS, 'manca.pdf'), 'arrivato');
  await p.eseguiProtocollo({ vfp });
  assert.deepEqual(nomi(), ['buono', 'dopo', 'manca']);
});

test('archivio irraggiungibile dal primo giro: i giorni di attesa si recuperano tutti', async () => {
  carica('primo.pdf', 'A', '2026-12-21 09:00:00', { suDisco: false });
  await p.eseguiProtocollo({ vfp });
  carica('secondo.pdf', 'B', '2026-12-22 09:00:00', { suDisco: false });
  carica('terzo.pdf', 'C', '2026-12-28 09:00:00');
  await p.eseguiProtocollo({ vfp });
  for (const n of ['primo', 'secondo']) fs.writeFileSync(path.join(DMS, n + '.pdf'), 'arrivato ' + n);
  await p.eseguiProtocollo({ vfp });
  assert.deepEqual(nomi(), ['primo', 'secondo', 'terzo']);
});

test('cartella archivio vuota: nessun caricamento e un avviso chiaro', async () => {
  carica('assente.pdf', 'A', '2026-12-28 09:00:00', { suDisco: false });
  const g = await p.eseguiProtocollo({ vfp });
  assert.equal(finto.stato.documenti.length, 0);
  assert.match(g.avviso, /TRAVASO_SQL_BASE/);
});

test('ogni file diverso: stesso contenuto una volta per commessa, anche fra giri; altre commesse lo ricevono', async () => {
  carica('uno.pdf', 'STESSO', '2026-12-27 09:00:00');
  carica('uno-copia.pdf', 'stesso', '2026-12-27 10:00:00');
  carica('uno-altra.pdf', 'STESSO', '2026-12-27 10:00:00', { commessa: '195-137_4' });
  const prova = await p.eseguiProtocollo({ vfp, prova: true });
  assert.deepEqual(prova.conteggi, { da_fare: 2, doppione: 1 });
  assert.deepEqual((await p.eseguiProtocollo({ vfp })).conteggi, { creato: 2, doppione: 1 });
  carica('uno-domani.pdf', 'STESSO', '2026-12-28 09:00:00');
  // si riparte dall'ora dell'ultimo giro, estremo compreso: i due delle 10:00 si rivedono, senza ricaricarli
  assert.deepEqual((await p.eseguiProtocollo({ vfp })).conteggi, { doppione: 2, uguale: 1 });
  assert.deepEqual(nomi(), ['uno', 'uno-altra']);
});

test('freno: primo file vuoto = giro fermato, giri automatici in prova, sblocco con un giro a mano riuscito', async () => {
  for (let i = 0; i < 12; i++) carica(`f${i}.pdf`, 'M' + i, '2026-12-28 09:00:00');
  const guasto = { ...vfp, pesoDocumento: async () => 0 };
  const g = await p.eseguiProtocollo({ vfp: guasto });
  assert.equal(g.stato, 'errore');
  assert.match(g.errore, /0 byte/);
  assert.equal(finto.stato.documenti.length, 1, 'un solo documento creato, non dodici');
  assert.ok(p.statoProtocollo().freno);

  const a = await p.eseguiProtocollo({ vfp, automatico: true });
  assert.equal(a.prova, true);
  assert.match(a.avviso, /Solo prova/);
  assert.equal(finto.stato.documenti.length, 1);

  const ok = await p.eseguiProtocollo({ vfp });
  assert.equal(ok.stato, 'finito', ok.errore);
  assert.equal(finto.stato.documenti.length, 12);
  assert.equal(p.statoProtocollo().freno, null);
});

test('un errore di rete sul primo file non e\' un file vuoto: gli altri vanno avanti', async () => {
  for (let i = 0; i < 5; i++) carica(`r${i}.pdf`, 'R' + i, '2026-12-28 09:00:00');
  let volte = 0;
  const incerto = { ...vfp, caricaDocumento: async (d) => { if (!volte++) throw new Error('rete assente'); return vfp.caricaDocumento(d); } };
  const g = await p.eseguiProtocollo({ vfp: incerto });
  assert.deepEqual(g.conteggi, { errore: 1, creato: 4 });
  assert.equal(p.statoProtocollo().freno, null);
});
