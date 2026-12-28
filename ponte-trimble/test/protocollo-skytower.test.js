// "><(((º> sabusabu <º)))><"
// Protocollo automatico verso SkyTower (src/protocollo.js, richiesta del 28/12/2026). DMS finto (nessun
// SQL Server), Viewpoint finto (da li' l'elenco delle commesse) e SkyTower finto di strumenti-prova/.
// Si verifica che:
//  - la destinazione scelta dalla pagina si salvi con chi l'ha scelta e valga per i giri;
//  - in prova i progetti SkyTower che mancano siano solo segnati «da creare», senza toccare SkyTower;
//  - nel giro vero il Ponte crei il progetto della commessa (nome del progetto Viewpoint) e porti ogni
//    file in 04_Segreteria/Protocollo Entrata|Uscita/«numero - oggetto»/, con un registro suo;
//  - il secondo giro non crei di nuovo i progetti e non ricarichi i file;
//  - un progetto che SkyTower non lascia creare (utente non admin) fermi solo quella commessa.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';
import { creaSkyTowerFinto } from '../strumenti-prova/skytower-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-protocollo-sky-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;
const TOKEN = 'token-di-prova-protocollo-sky';
const sky = creaSkyTowerFinto({ token: TOKEN });
await new Promise((ok) => sky.server.listen(0, '127.0.0.1', ok));

const DMS = path.join(TMP, 'archivio-dms');
process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';
process.env.DATA_DIR = path.join(TMP, 'ponte');
process.env.VFP_ACCESSO = 'sts';
process.env.VFP_USERNAME = 'prova';
process.env.VFP_PASSWORD = 'prova';
process.env.VFP_STS_URL = indirizzo + '/STS';
process.env.VFP_API_BASE = indirizzo;
process.env.SUITE_URL_SKYTOWER = 'http://127.0.0.1:' + sky.server.address().port;
process.env.SUITE_TOKEN = TOKEN;
process.env.SKYTOWER_PROVA = '1';
process.env.TRAVASO_RADICE = '';
process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_PROVA';
process.env.TRAVASO_SQL_RADICI = DMS;
process.env.TRAVASO_SQL_BASE = DMS;
process.env.PROTOCOLLO_AUTOMATICO = '0';
process.env.PROTOCOLLO_DATABASE = '';
process.env.PROTOCOLLO_DESTINAZIONE = '';

// Progetti Viewpoint: le commesse del giro (anche verso SkyTower).
const sede = finto.stato.sedi[0];
const nuovoProgetto = (Name) => {
  const p = { Id: crypto.randomUUID(), Name, sedeId: sede.Id };
  finto.stato.progetti.push(p);
  return p;
};
nuovoProgetto('177-125_ANAS - CT 13_22');
nuovoProgetto('195-137-4 - Morello 3');

fs.mkdirSync(DMS, { recursive: true });
const file = (nome, testo) => { fs.writeFileSync(path.join(DMS, nome), testo); return nome; };
const RIGHE = [
  { File: file('0000294173_0004) LT261221-Trasm contratto.pdf', 'lettera'), Direzione: 'Protocollo Entrata', Protocollo: '8233-26 - Trasm contratto CASTALDO SPA', Commessa: '177-125' },
  { File: file('0000294173_0002) LT261221-ALLEGATI 1.zip', 'allegato'), Direzione: 'Protocollo Entrata', Protocollo: '8233-26 - Trasm contratto CASTALDO SPA', Commessa: '177-125' },
  { File: file('0000294152_0002) LT261221-Com Fermo.pdf', 'uscita'), Direzione: 'Protocollo Uscita', Protocollo: '6267-26 - Com Fermo Produttivo', Commessa: '195-137_4' },
];
function databaseFinto(testo) {
  if (/COUNT\(DISTINCT/.test(testo)) return Object.assign([{ Commessa: '177-125', Protocolli: 1 }, { Commessa: '195-137_4', Protocolli: 1 }], { colonne: ['Commessa', 'Protocolli'] });
  if (/AS Direzione/.test(testo)) return Object.assign(RIGHE.map((r) => ({ ...r })), { colonne: Object.keys(RIGHE[0]) });
  return [];
}

const sql = await import('../src/sorgenti/sql.js');
sql._usaEsecutore(databaseFinto);
const vfp = await import('../src/trimble/vfp.js');
const protocollo = await import('../src/protocollo.js');
const { conUtente } = await import('../src/destinazioni/skytower.js');
const CHI = { utente: 'a.rossi', nome: 'Anna Rossi', email: 'anna.rossi@esempio.it' };

test.after(() => {
  sql._usaEsecutore(null);
  finto.server.close();
  sky.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

/** Il percorso di una cartella del SkyTower finto, dalla radice della commessa. */
function percorso(cartellaId) {
  const nomi = [];
  for (let c = sky.stato.cartelle.find((x) => x.id === cartellaId); c; c = sky.stato.cartelle.find((x) => x.id === c.parent_id)) nomi.unshift(c.name);
  return nomi.join('/');
}
const commessa = (codice) => sky.stato.commesse.find((c) => c.codice === codice);

test('destinazione: predefinita Viewpoint, la scelta della pagina si salva con chi l\'ha fatta', () => {
  assert.equal(protocollo.destinazioneProtocollo().sistema, 'vfp');
  assert.throws(() => protocollo.scegliDestinazioneProtocollo('dropbox', CHI), /sconosciuta/);
  protocollo.scegliDestinazioneProtocollo('skytower', CHI);
  const d = protocollo.destinazioneProtocollo();
  assert.equal(d.sistema, 'skytower');
  assert.deepEqual(d.chi, CHI);
  assert.equal(protocollo.statoProtocollo().destinazione, 'skytower');
  assert.equal(protocollo.statoProtocollo().destinazioneUtente, CHI.email);
});

test('prova verso SkyTower: i progetti che mancano sono «da creare», SkyTower non viene toccato', async () => {
  const prima = sky.stato.commesse.length;
  const g = await protocollo.eseguiProtocollo({ vfp, prova: true, skytower: conUtente(CHI) });
  assert.equal(g.stato, 'finito', g.errore);
  assert.equal(g.destinazione, 'skytower');
  assert.deepEqual(g.progetti.map((p) => [p.codice, p.daCreare, p.id]).sort(),
    [['177-125', true, 'skytower-177-125'], ['195-137-4', true, 'skytower-195-137-4']]);
  assert.equal(g.conteggi.da_fare, 3);
  assert.equal(sky.stato.commesse.length, prima, 'nessun progetto creato in prova');
  assert.equal(sky.stato.cartelle.length, 0);
  assert.equal(sky.stato.ultimoChiama.email, CHI.email, 'le chiamate girano a nome di chi ha scelto');
});

test('giro vero verso SkyTower: progetti creati col nome di Viewpoint, file nella cartella del protocollo', async () => {
  // senza client esplicito vale l'utente salvato con la destinazione
  const g = await protocollo.eseguiProtocollo({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  assert.deepEqual(g.progetti.map((p) => p.errore), [null, null]);
  assert.ok(g.progetti.every((p) => p.creato));
  assert.equal(commessa('177-125').nome, '177-125_ANAS - CT 13_22');
  assert.equal(commessa('195-137-4').nome, '195-137-4 - Morello 3');
  const dove = Object.fromEntries(sky.stato.documenti.map((d) => [d.title, [percorso(d.cartella), d.progetto]]));
  assert.deepEqual(dove['0000294173_0004) LT261221-Trasm contratto'],
    ['04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA', commessa('177-125').id]);
  assert.deepEqual(dove['0000294173_0002) LT261221-ALLEGATI 1'],
    ['04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA', commessa('177-125').id]);
  assert.deepEqual(dove['0000294152_0002) LT261221-Com Fermo'],
    ['04_Segreteria/Protocollo Uscita/6267-26 - Com Fermo Produttivo', commessa('195-137-4').id]);
  // registro e rapporto per commessa, separati da quelli di Viewpoint
  const cartella = path.join(process.env.DATA_DIR, 'protocollo');
  assert.ok(fs.existsSync(path.join(cartella, 'skytower-177-125.json')));
  assert.ok(fs.existsSync(path.join(cartella, 'skytower-195-137-4-rapporto.csv')));
});

test('secondo giro verso SkyTower: nessun progetto ricreato, nessun file ricaricato', async () => {
  const commesse = sky.stato.commesse.length;
  const revisioni = sky.stato.documenti.reduce((n, d) => n + d.revisioni.length, 0);
  const g = await protocollo.eseguiProtocollo({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  assert.ok(g.progetti.every((p) => !p.creato && !p.daCreare));
  assert.equal(sky.stato.commesse.length, commesse);
  assert.equal(sky.stato.documenti.reduce((n, d) => n + d.revisioni.length, 0), revisioni);
});

test('SkyTower non lascia creare il progetto: si ferma solo quella commessa, l\'errore si vede', async () => {
  nuovoProgetto('212-152 - Point Blanche');
  RIGHE.push({ File: file('0000300001_0001) LT261228-Lettera.pdf', 'nuova'), Direzione: 'Protocollo Entrata', Protocollo: '9000-26 - Lettera', Commessa: '212-152' });
  RIGHE.push({ File: file('0000300002_0001) LT261228-Altra.pdf', 'altra'), Direzione: 'Protocollo Entrata', Protocollo: '9001-26 - Altra', Commessa: '177-125' });
  sky.stato.creaVietato = true;
  try {
    const g = await protocollo.eseguiProtocollo({ vfp });
    assert.equal(g.stato, 'finito', g.errore);
    const pb = g.progetti.find((p) => p.codice === '212-152');
    assert.match(pb.errore, /amministratore/);
    assert.ok(!commessa('212-152'));
    // le altre commesse vanno avanti: il protocollo nuovo di 177-125 arriva
    assert.ok(sky.stato.documenti.some((d) => d.title === '0000300002_0001) LT261228-Altra'));
  } finally {
    sky.stato.creaVietato = false;
    protocollo.scegliDestinazioneProtocollo('vfp', CHI);
  }
});
