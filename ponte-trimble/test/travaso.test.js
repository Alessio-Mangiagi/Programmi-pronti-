// "><(((º> sabusabu <º)))><"
// Travaso di una cartella del disco in Viewpoint (tools/travasa-cartella.mjs) contro il
// Viewpoint finto di strumenti-prova/: l'albero si riproduce, un secondo giro non ricarica
// niente, un file cambiato diventa una revisione, un utente in sola lettura da' errori
// leggibili file per file. Prova anche la rotta POST /api/vfp/documenti con "sottocartella".
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';
import { creaEsempi, modificaEsempio } from '../strumenti-prova/esempi.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-travaso-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;

process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';            // ritentativi senza attese vere: i test non devono durare minuti
process.env.DATA_DIR = path.join(TMP, 'ponte');
process.env.VFP_ACCESSO = 'sts';                     // il .env vero potrebbe dire trimble: qui si prova l'STS finto
process.env.VFP_USERNAME = 'prova';
process.env.VFP_PASSWORD = 'prova';
process.env.VFP_STS_URL = indirizzo + '/STS';
process.env.VFP_API_BASE = indirizzo;
process.env.SUITE_URL_SKYTOWER = 'http://127.0.0.1:9';   // SkyTower qui non c'e': una porta chiusa, non quella vera se fosse accesa
process.env.TRAVASO_RADICE = path.join(TMP, 'archivio');      // la pagina Trasferimento vede solo qui dentro
fs.mkdirSync(path.join(TMP, 'archivio'));

// Import dopo aver preparato l'ambiente: src/travaso.js carica la configurazione.
const { travasa, rapportoCsv } = await import('../src/travaso.js');
const vfp = await import('../src/trimble/vfp.js');
const { app } = await import('../server.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(() => {
  server.close();
  finto.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

const ESEMPI = path.join(TMP, 'dms');
const progetto = finto.stato.progetti[0];
const giro = (altro = {}) => travasa({ sorgente: ESEMPI, tipo: 'progetto', id: progetto.Id, sotto: 'Archivio DMS', vfp, ...altro });
/** Percorso completo di una cartella nel Viewpoint finto, risalendo fino al progetto. */
function percorsoDi(id) {
  const c = finto.stato.cartelle.find((x) => x.Id === id);
  return c ? [...percorsoDi(c.ParentId), c.Name] : [];
}
const fileArrivati = () => finto.stato.documenti.flatMap((d) => d.revisioni.flatMap((r) => r.file));

test('primo travaso: l\'albero della cartella si riproduce sotto la destinazione, ogni file e\' un documento', async () => {
  const file = creaEsempi(ESEMPI);
  const { conteggi, righe } = await giro();
  assert.deepEqual(conteggi, { creato: file.length });

  const dove = finto.stato.documenti.map((d) => [...percorsoDi(d.ParentId), d.Name].join('/')).sort((a, b) => a.localeCompare(b, 'it'));
  assert.deepEqual(dove, file.map((f) => 'Archivio DMS/' + f.replace(/\.[^.]+$/, '')));

  // i byte arrivati sono quelli partiti, anche per il nome con lettere accentate
  const accentato = fileArrivati().find((f) => f.Name === 'Relazione di calcolo – rev. è.pdf');
  const partito = fs.readFileSync(path.join(ESEMPI, 'Strutture', 'Relazione di calcolo – rev. è.pdf'));
  assert.equal(accentato.sha256, crypto.createHash('sha256').update(partito).digest('hex'));
  assert.match(rapportoCsv(righe), /^﻿file;esito;documento;dettaglio\r\n"Architettonico\/Piante\/PL-001 Pianta piano terra\.pdf";"creato";/);
});

test('secondo travaso: niente riparte; --prova dice cosa farebbe senza caricare', async () => {
  const prima = fileArrivati().length;
  assert.deepEqual((await giro()).conteggi, { uguale: prima });

  modificaEsempio(ESEMPI, 'Strutture/ST-010 Fondazioni.dwg', 'fondazioni, emissione B');
  const { righe } = await giro({ prova: true });
  assert.deepEqual(righe.filter((r) => r.esito === 'da_fare').map((r) => [r.file, r.dettaglio]), [['Strutture/ST-010 Fondazioni.dwg', 'cambiato: nuova revisione']]);
  assert.equal(fileArrivati().length, prima);
});

test('file cambiato = nuova revisione dello stesso documento; file nuovo = documento nuovo', async () => {
  fs.writeFileSync(path.join(ESEMPI, 'Contratti', 'Contratto di appalto.pdf'), '%PDF-1.4 contratto');
  const { conteggi } = await giro();
  assert.deepEqual([conteggi.revisionato, conteggi.creato], [1, 1]);
  const fondazioni = finto.stato.documenti.find((d) => d.Name === 'ST-010 Fondazioni');
  assert.deepEqual(fondazioni.revisioni.map((r) => r.file.length), [1, 1]);
  assert.notEqual(fondazioni.revisioni[0].file[0].sha256, fondazioni.revisioni[1].file[0].sha256);
});

test('il registro vale per una destinazione sola: verso un\'altra si rifiuta, non salta file mai arrivati', async () => {
  await assert.rejects(() => giro({ sotto: 'Altrove' }), /verso un'altra destinazione/);
  await assert.rejects(() => giro({ sorgente: path.join(TMP, 'non-esiste') }), /non esiste/);
});

test('POST /api/vfp/documenti con sottocartella: le cartelle che mancano vengono create', async () => {
  const cartella = finto.stato.cartelle.find((c) => c.ParentId === progetto.Id && c.Name === 'Posta in arrivo');
  const modulo = new FormData();
  modulo.append('file', new Blob([Buffer.from('ddt')]), 'DDT 0457.pdf');
  modulo.append('cartella_id', cartella.Id);
  modulo.append('sottocartella', 'Fornitori/Calcestruzzo');
  const res = await fetch(base + '/api/vfp/documenti', { method: 'POST', body: modulo });
  assert.equal(res.status, 201);
  const { documento } = await res.json();
  assert.deepEqual(percorsoDi(documento.cartellaId), ['Posta in arrivo', 'Fornitori', 'Calcestruzzo']);

  // seconda volta: le cartelle ci sono gia', non se ne creano di doppie
  const quante = finto.stato.cartelle.length;
  const bis = new FormData();
  bis.append('file', new Blob([Buffer.from('ddt 2')]), 'DDT 0458.pdf');
  bis.append('cartella_id', cartella.Id);
  bis.append('sottocartella', 'fornitori\\calcestruzzo');          // maiuscole e barra diverse: stessa cartella
  assert.equal((await fetch(base + '/api/vfp/documenti', { method: 'POST', body: bis })).status, 201);
  assert.equal(finto.stato.cartelle.length, quante);
});

test('pagina Trasferimento: sfoglia solo dentro la radice, anteprima, avvio, avanzamento, un lavoro alla volta', async () => {
  const leggi = async (p) => (await fetch(base + p)).json();
  const manda = (p, corpo) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const quanti = creaEsempi(path.join(TMP, 'archivio', 'Commessa A')).length;
  fs.writeFileSync(path.join(TMP, 'segreto.txt'), 'fuori dalla radice');

  const stato = await leggi('/api/travaso/stato');
  assert.deepEqual([stato.pronto, stato.motivo, stato.radice, stato.lavoro, stato.viewpoint.prova], [true, null, 'archivio', null, true]);
  // Viewpoint (il finto) pronto; SkyTower qui non c'e': la pagina sa dire perche'
  assert.deepEqual(stato.sistemi.map((x) => [x.id, x.pronto]), [['vfp', true], ['skytower', false]]);
  assert.match(stato.sistemi[1].motivo, /non risponde/);
  const radice = await leggi('/api/travaso/sorgente');
  assert.deepEqual(radice.cartelle.map((c) => [c.nome, c.file]), [['Commessa A', quanti]]);
  assert.equal((await leggi('/api/travaso/sorgente?percorso=' + encodeURIComponent('Commessa A/Strutture'))).fileDiretti, 2);

  // il percorso arriva dal browser: niente uscite dalla radice, in nessuna forma
  for (const cattivo of ['..', '../', 'Commessa A/../..', '..\\..', 'C:\\Windows', '/etc']) {
    const res = await fetch(base + '/api/travaso/sorgente?percorso=' + encodeURIComponent(cattivo));
    assert.equal(res.status, 400, cattivo);
  }

  const altro = finto.stato.progetti[1];
  const corpo = { sorgente: 'Commessa A', tipo: 'progetto', id: altro.Id, sotto: 'Archivio DMS', etichetta: 'prova' };
  const ante = await (await manda('/api/travaso/anteprima', corpo)).json();
  assert.deepEqual([ante.totale, ante.nuovi, ante.cambiati, ante.uguali], [quanti, quanti, 0, 0]);
  assert.equal((await manda('/api/travaso/anteprima', { ...corpo, id: 'non-valido' })).status, 400);
  assert.equal((await manda('/api/travaso/avvia', { ...corpo, sorgente: '../segreto.txt' })).status, 400);

  const prima = fileArrivati().length;
  const avvio = await manda('/api/travaso/avvia', corpo);
  assert.equal(avvio.status, 202);
  let lavoro = (await avvio.json()).lavoro;
  assert.equal(lavoro.stato, 'in_corso');
  for (let i = 0; i < 100 && lavoro.stato === 'in_corso'; i++) {
    await new Promise((ok) => setTimeout(ok, 50));
    lavoro = (await leggi('/api/travaso/stato')).lavoro;
  }
  assert.deepEqual([lavoro.stato, lavoro.fatti, lavoro.totale, lavoro.conteggi], ['finito', quanti, quanti, { creato: quanti }]);
  assert.equal(lavoro.byteFatti, lavoro.byteTotali);
  assert.equal(fileArrivati().length, prima + quanti);

  const csv = await (await fetch(base + '/api/travaso/rapporto.csv')).text();
  assert.equal(csv.trim().split('\r\n').length, quanti + 1);
  // dopo il travaso l'anteprima dice che non c'e' piu' niente da portare, e la cartella risulta gia' trasferita
  assert.equal((await (await manda('/api/travaso/anteprima', corpo)).json()).uguali, quanti);
  assert.equal((await leggi('/api/travaso/sorgente?percorso=' + encodeURIComponent('Commessa A'))).giaTravasata.file, quanti);
});

test('utente in sola lettura: ogni file riporta l\'errore, il giro arriva in fondo e niente entra nel registro', async () => {
  const chiuso = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint-sola-lettura'), solaLettura: true });
  await new Promise((ok) => chiuso.server.listen(0, '127.0.0.1', ok));
  const { CONFIG } = await import('../src/config.js');
  const precedente = { ...CONFIG.vfp };
  const qui = 'http://127.0.0.1:' + chiuso.server.address().port;
  Object.assign(CONFIG.vfp, { stsUrl: qui + '/STS', apiBase: qui });
  vfp._svuotaCacheToken();
  try {
    const altra = path.join(TMP, 'dms-2');
    const file = creaEsempi(altra);
    const { conteggi, righe } = await travasa({ sorgente: altra, tipo: 'progetto', id: chiuso.stato.progetti[0].Id, sotto: 'Archivio DMS', vfp });
    assert.deepEqual(conteggi, { errore: file.length });
    assert.match(righe[0].dettaglio, /non ha il permesso di scrivere/);
    assert.equal(fs.existsSync(path.join(altra, 'travaso-stato.json')), false);
  } finally {
    Object.assign(CONFIG.vfp, precedente);
    vfp._svuotaCacheToken();
    chiuso.server.close();
  }
});
