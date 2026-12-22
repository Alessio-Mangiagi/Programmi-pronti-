// "><(((º> sabusabu <º)))><"
// Protocollo automatico (src/protocollo.js): DMS finto (nessun SQL Server) e Viewpoint finto di
// strumenti-prova/. Si verifica che:
//  - i codici commessa si leggano uguali dai due lati (195-137_4 nel DMS = 195-137-4 in Viewpoint);
//  - ogni file arrivi nel progetto della sua commessa, in 04_Segreteria/Protocollo Entrata|Uscita/
//    «numero - oggetto»/, lettera e allegati insieme; le sedi «Zz…» non contino;
//  - i protocolli senza commessa o con una commessa assente in Viewpoint restino fuori e siano contati;
//  - la prova non carichi niente, il secondo giro non rifaccia i file gia' portati;
//  - le query mandate al database siano solo letture;
//  - il prossimo giro automatico cada all'ora giusta.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-protocollo-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;

const DMS = path.join(TMP, 'archivio-dms');           // la cartella dei file del DMS
process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';
process.env.DATA_DIR = path.join(TMP, 'ponte');
process.env.VFP_ACCESSO = 'sts';                        // il .env vero potrebbe dire trimble: qui si prova l'STS finto
process.env.VFP_USERNAME = 'prova';
process.env.VFP_PASSWORD = 'prova';
process.env.VFP_STS_URL = indirizzo + '/STS';
process.env.VFP_API_BASE = indirizzo;
process.env.TRAVASO_RADICE = '';
process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_PROVA';
process.env.TRAVASO_SQL_RADICI = DMS;
process.env.TRAVASO_SQL_BASE = DMS;                    // nel DMS FileName e' relativo
process.env.PROTOCOLLO_AUTOMATICO = '0';
process.env.PROTOCOLLO_DATABASE = '';

// Progetti Viewpoint come sul tenant vero: codice all'inizio del nome, sedi «Zz» da ignorare.
const sede = finto.stato.sedi[0];
const zz = { Id: '0b7e4c1a-1111-4a2b-9c3d-000000000001', Name: 'Zz Template Cosedil', aziendaId: sede.aziendaId };
finto.stato.sedi.push(zz);
const nuovoProgetto = (Name, sedeId = sede.Id) => {
  const p = { Id: crypto.randomUUID(), Name, sedeId };
  finto.stato.progetti.push(p);
  finto.stato.cartelle.push({ Id: crypto.randomUUID(), Name: '04_Segreteria', ParentId: p.Id });
  return p;
};
const ragusana = nuovoProgetto('177-125_ANAS - CT 13_22');
const morello = nuovoProgetto('195-137-4 - Morello 3');
nuovoProgetto('195-137-4 - copia nei template', zz.Id);   // in una sede Zz: non deve creare ambiguita'

// File del DMS su disco e righe che il database finto restituisce.
fs.mkdirSync(DMS, { recursive: true });
const file = (nome, testo) => { fs.writeFileSync(path.join(DMS, nome), testo); return nome; };
const RIGHE = [
  { File: file('0000294173_0004) LT261221-103-2-E-AGORAA-Trasm contratto.pdf', 'lettera'), Direzione: 'Protocollo Entrata', Protocollo: '8233-26 - Trasm contratto CASTALDO SPA', Commessa: '177-125' },
  { File: file('0000294173_0002) LT261221-ALLEGATI 1.zip', 'allegato'), Direzione: 'Protocollo Entrata', Protocollo: '8233-26 - Trasm contratto CASTALDO SPA', Commessa: '177-125' },
  { File: file('0000294152_0002) LT261221-150-FS ENG-Com Fermo.pdf', 'uscita'), Direzione: 'Protocollo Uscita', Protocollo: '6267-26 - Com Fermo Produttivo: Riserva/Cautelativa', Commessa: '195-137_4' },
];
const COMMESSE = [
  { Commessa: '177-125', Protocolli: 1 },
  { Commessa: '195-137_4', Protocolli: 1 },
  { Commessa: '208-148', Protocolli: 7 },            // in Viewpoint non c'e'
  { Commessa: '', Protocolli: 3 },                   // protocolli senza commessa
];
const ricevute = [];
function databaseFinto(testo, parametri, tetto, database) {
  ricevute.push({ testo, database });
  if (/COUNT\(DISTINCT/.test(testo)) return Object.assign(COMMESSE.map((r) => ({ ...r })), { colonne: ['Commessa', 'Protocolli'] });
  if (/AS Direzione/.test(testo)) return Object.assign(RIGHE.map((r) => ({ ...r })), { colonne: Object.keys(RIGHE[0]) });
  return [];
}

const sql = await import('../src/sorgenti/sql.js');
sql._usaEsecutore(databaseFinto);
const vfp = await import('../src/trimble/vfp.js');
const protocollo = await import('../src/protocollo.js');

test.after(() => {
  protocollo._fermaPianificazione();
  finto.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

/** Percorso completo di una cartella nel Viewpoint finto, risalendo fino al progetto. */
function percorsoDi(id) {
  const c = finto.stato.cartelle.find((x) => x.Id === id);
  if (c) return [...percorsoDi(c.ParentId), c.Name];
  const p = finto.stato.progetti.find((x) => x.Id === id);
  return p ? [p.Name] : [];
}
const documenti = () => finto.stato.documenti.map((d) => [...percorsoDi(d.ParentId), d.Name].join('/')).sort();

test('codici commessa: DMS e Viewpoint si leggono uguali', () => {
  assert.equal(protocollo.codiceDms('195-137_4                 - ANAS - AQ PA 27/22'), '195-137-4');
  assert.equal(protocollo.codiceDms('177-125                   - ANAS - CT 13/22'), '177-125');
  assert.equal(protocollo.codiceDms(''), null);
  assert.equal(protocollo.codiceViewpoint('177-125_ANAS - CT 13_22'), '177-125');
  assert.equal(protocollo.codiceViewpoint('194-092-3_Roma - Mitigazione acustica GRA'), '194-092-3');
  assert.equal(protocollo.codiceViewpoint('195-137-1 - Cavalcavia A29'), '195-137-1');
  assert.equal(protocollo.codiceViewpoint('SICILIA'), null);
});

test('la query del protocollo e\' una lettura e cerca il codice nei due modi in cui lo scrive il DMS', () => {
  const q = protocollo.queryProtocollo(['195-137-4']);
  assert.equal(sql.controllaQuery(q), q.trim());
  assert.match(q, /LIKE '195-137\[_\]4 %'/);
  assert.match(q, /= '195-137_4'/);
  assert.match(q, /d\.IdDoc = d\.CurrentVersion/);
  assert.throws(() => protocollo.queryProtocollo(["1'; DROP"]), /codice commessa non valido/);
});

test('prova: dice cosa porterebbe, non carica niente', async () => {
  const esito = await protocollo.eseguiProtocollo({ vfp, prova: true });
  assert.equal(esito.stato, 'finito', esito.errore);
  assert.equal(finto.stato.documenti.length, 0);
  assert.deepEqual(esito.conteggi, { da_fare: 3 });
  assert.deepEqual(esito.fuori, { senzaCommessa: 3, commesseNonInViewpoint: { '208-148': 7 } });
  assert.deepEqual(esito.ambigui, []);
  // solo letture verso il database del DMS
  assert.ok(ricevute.length >= 2);
  for (const r of ricevute) {
    assert.equal(r.database, 'TS_DMS_PROVA');
    assert.doesNotThrow(() => sql.controllaQuery(r.testo));
  }
});

test('giro vero: ogni file nel progetto della sua commessa, lettera e allegati nella cartella del protocollo', async () => {
  const esito = await protocollo.eseguiProtocollo({ vfp });
  assert.equal(esito.stato, 'finito', esito.errore);
  assert.deepEqual(esito.conteggi, { creato: 3 });
  // il documento Viewpoint prende il nome del file senza estensione (come nella pagina Trasferimento)
  assert.deepEqual(documenti(), [
    `${ragusana.Name}/04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA/0000294173_0002) LT261221-ALLEGATI 1`,
    `${ragusana.Name}/04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA/0000294173_0004) LT261221-103-2-E-AGORAA-Trasm contratto`,
    // ":" e "/" non possono stare nel nome di una cartella: diventano "-"
    `${morello.Name}/04_Segreteria/Protocollo Uscita/6267-26 - Com Fermo Produttivo- Riserva-Cautelativa/0000294152_0002) LT261221-150-FS ENG-Com Fermo`,
  ].sort());
});

test('secondo giro: niente di nuovo, niente ricaricato', async () => {
  const esito = await protocollo.eseguiProtocollo({ vfp });
  assert.deepEqual(esito.conteggi, { uguale: 3 });
  assert.equal(finto.stato.documenti.length, 3);
});

test('senza la cartella dei file del DMS il giro si ferma e dice perche\'', async () => {
  const prima = process.env.TRAVASO_SQL_RADICI;
  process.env.TRAVASO_SQL_RADICI = path.join(TMP, 'non-esiste');
  try {
    const esito = await protocollo.eseguiProtocollo({ vfp });
    assert.equal(esito.stato, 'errore');
    assert.match(esito.errore, /TRAVASO_SQL_RADICI/);
  } finally {
    process.env.TRAVASO_SQL_RADICI = prima;
  }
});

test('orario: il prossimo giro e\' oggi se l\'ora non e\' passata, altrimenti domani', () => {
  const alle = (h, m) => { const d = new Date(2026, 11, 22, h, m); return d; };
  assert.deepEqual(protocollo.prossimoOrario('09:30', alle(8, 0)), alle(9, 30));
  const domani = alle(9, 30); domani.setDate(23);
  assert.deepEqual(protocollo.prossimoOrario('09:30', alle(9, 30)), domani);
  assert.deepEqual(protocollo.prossimoOrario('09:30', alle(18, 0)), domani);
});

test('giro automatico: appena possibile dopo le 09:30, una volta al giorno, riprova dopo un errore', () => {
  const alle = (h, m, g = 22) => new Date(2026, 11, g, h, m);
  const { eOraDelGiro, prossimoGiro, RIPROVA_MS } = protocollo;
  // PC acceso alle 8: si aspetta le 9:30
  assert.equal(eOraDelGiro('09:30', alle(8, 0), null), false);
  assert.deepEqual(prossimoGiro('09:30', alle(8, 0), null), alle(9, 30));
  // alle 9:30 in punto, o PC acceso alle 11: si parte subito
  assert.equal(eOraDelGiro('09:30', alle(9, 30), null), true);
  assert.equal(eOraDelGiro('09:30', alle(11, 0), '2026-12-21'), true);
  assert.deepEqual(prossimoGiro('09:30', alle(11, 0), '2026-12-21'), alle(11, 0));
  // gia' fatto oggi: niente fino a domani alle 9:30, anche dopo un riavvio
  assert.equal(eOraDelGiro('09:30', alle(15, 0), '2026-12-22'), false);
  assert.deepEqual(prossimoGiro('09:30', alle(15, 0), '2026-12-22'), alle(9, 30, 23));
  // dopo un tentativo non riuscito si aspetta RIPROVA_MS
  const tentativo = alle(10, 0).getTime();
  assert.equal(eOraDelGiro('09:30', alle(10, 10), null, tentativo), false);
  assert.equal(eOraDelGiro('09:30', new Date(tentativo + RIPROVA_MS), null, tentativo), true);
});
