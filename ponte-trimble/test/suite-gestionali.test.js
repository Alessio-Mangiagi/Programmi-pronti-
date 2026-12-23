// "><(((º> sabusabu <º)))><"
// Dati del DMS e di Alyante per le altre app della suite (src/gestionali.js, src/rotte/suite-gestionali.js,
// CONTRATTI § 16). Database finto (_usaEsecutore di sql.js): si controlla quale query parte, su quale
// database, con quali parametri, e che passi da controllaQuery. Il gate SSO e' ACCESO, come in produzione:
// le rotte di suite devono rispondere col solo token, mentre il resto del Ponte resta chiuso.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-gestionali-'));
process.env.COSEDIL_SSO = 'on';
process.env.COSEDIL_PORTAL = 'http://127.0.0.1:9';   // portale irraggiungibile: nessuna sessione valida
process.env.DATA_DIR = TMP;
process.env.TRAVASO_SQL_SERVER = 'sql-finto';
process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_COPIA;ALYCQ_COPIA';
process.env.VISTE_DATABASE_ALYANTE = '';
process.env.PROTOCOLLO_DATABASE = '';

const { app } = await import('../server.js');
const sql = await import('../src/sorgenti/sql.js');
const { _usaVerificaToken } = await import('../src/rotte/suite-gestionali.js');
const g = await import('../src/gestionali.js');

const TOKEN = 'token-di-prova-gestionali';
_usaVerificaToken((v) => v === TOKEN);

// Database finto: registra ogni query e risponde con le righe preparate per quel test.
let chiamate = [];
let risposta = () => [];
sql._usaEsecutore(async (testo, parametri, limite, database) => {
  chiamate.push({ testo, parametri, limite, database });
  return risposta(testo, parametri, database);
});

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const BASE = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); sql._usaEsecutore(null); fs.rmSync(TMP, { recursive: true, force: true }); });

async function chiedi(percorso, { token = TOKEN } = {}) {
  const r = await fetch(BASE + percorso, { headers: token ? { 'X-Suite-Token': token, 'X-Suite-Utente': 'm.rossi' } : {} });
  return { stato: r.status, corpo: await r.json().catch(() => null) };
}
const prima = () => { chiamate = []; };

test('senza token o con un token sbagliato: 401, e nessuna query parte', async () => {
  prima();
  assert.equal((await chiedi('/api/suite/gestionali/commesse', { token: '' })).stato, 401);
  assert.equal((await chiedi('/api/suite/gestionali/commesse', { token: 'altro' })).stato, 401);
  assert.equal(chiamate.length, 0);
});

test('il token apre solo il catalogo: le pagine e le API del Ponte restano dietro il gate', async () => {
  for (const p of ['/api/salute', '/api/estrazione/query', '/api/travaso/sql/stato']) {
    const r = await fetch(BASE + p, { headers: { 'X-Suite-Token': TOKEN } });
    assert.notEqual(r.status, 200, p);
  }
  assert.equal((await chiedi('/api/suite/gestionali/query?sql=SELECT+1')).stato, 404, 'niente SQL libero');
});

test('commesse: ricerca come parametro (jolly di LIKE neutralizzati), codice della suite e stato aperto', async () => {
  prima();
  risposta = () => [
    { ditta: 1, codice: '131-042_2', descrizione: 'Lotto 2', cliente: 'ANAS', inizio_lavori: null, fine_lavori: null, chiusura: null, stato: 'A', tipo: 'X' },
    { ditta: 1, codice: '101', descrizione: 'Sede', cliente: '', inizio_lavori: null, fine_lavori: null, chiusura: new Date('2024-01-31'), stato: 'A', tipo: 'X' },
  ];
  const { stato, corpo } = await chiedi('/api/suite/gestionali/commesse?cerca=10_%25&aperte=1&max=50');
  assert.equal(stato, 200);
  assert.equal(chiamate.length, 1);
  const q = chiamate[0];
  assert.equal(q.database, 'ALYCQ_COPIA');
  assert.equal(q.limite, 50);
  assert.deepEqual(q.parametri, { cerca: '%10[_][%]%' });
  assert.match(q.testo, /PD68_CODPROG LIKE @cerca/);
  assert.match(q.testo, /PD68_DATACHIUPROG IS NULL/);
  assert.doesNotThrow(() => sql.controllaQuery(q.testo));
  assert.equal(corpo.commesse[0].codice_suite, '131-042-2');
  assert.equal(corpo.commesse[0].aperta, true);
  assert.equal(corpo.commesse[1].codice_suite, '101');
  assert.equal(corpo.commesse[1].aperta, false);
  assert.equal(corpo.commesse[1].chiusura, '2024-01-31', 'date in testo');
});

test('commessa: il codice di Viewpoint diventa quello di Alyante e va come parametro; 404 se non c\'e\'', async () => {
  prima();
  risposta = () => [{ ditta: 1, codice: '131-042_2', descrizione: 'Lotto 2', chiusura: null }];
  const ok = await chiedi('/api/suite/gestionali/commesse/131-042-2');
  assert.equal(ok.stato, 200);
  assert.deepEqual(chiamate[0].parametri, { codice: '131-042_2' });
  assert.equal(ok.corpo.codice_suite, '131-042-2');
  risposta = () => [];
  assert.equal((await chiedi('/api/suite/gestionali/commesse/999-999')).stato, 404);
});

test('codici con apici, punti e virgola o commenti: 400 prima di toccare il database', async () => {
  prima();
  for (const c of ["1'; DROP TABLE x --", "195-137' OR '1'='1", '../../etc']) {
    assert.equal((await chiedi('/api/suite/gestionali/commesse/' + encodeURIComponent(c))).stato, 400, c);
  }
  assert.equal(chiamate.length, 0);
  assert.throws(() => g.codiceGestionale("x'y"), /non valido/);
});

test('documenti e riepilogo della commessa: stesse tabelle della pagina Estrazione, codice come parametro', async () => {
  prima();
  risposta = () => [{ ditta: 1, tipo: 'DDT', documento: 'DDT acquisto', numero: 7, data: new Date('2026-12-01'), totale: 100 }];
  const d = await chiedi('/api/suite/gestionali/commesse/195-137-4/documenti?tipo=DDT&max=10');
  assert.equal(d.stato, 200);
  assert.deepEqual(chiamate[0].parametri, { codice: '195-137_4', tipo: 'DDT' });
  assert.match(chiamate[0].testo, /DO24_DOCTESTAPROGE/);
  assert.equal(d.corpo.documenti[0].data, '2026-12-01');
  assert.equal((await chiedi('/api/suite/gestionali/commesse/195-137-4/documenti?tipo=a%27b')).stato, 400);
  const r = await chiedi('/api/suite/gestionali/commesse/195-137-4/riepilogo');
  assert.equal(r.stato, 200);
  assert.match(chiamate.at(-1).testo, /GROUP BY RTRIM\(d\.DO11_DOCUM_MG36\)/);
});

test('protocollo dal DMS: solo codici nnn-nnn, database del DMS, direzione facoltativa', async () => {
  prima();
  risposta = () => [{ direzione: 'entrata', protocollo: '123', data: new Date('2026-12-02'), oggetto: 'Lettera', nome_file: 'a.pdf' }];
  const p = await chiedi('/api/suite/gestionali/commesse/195-137-4/protocollo?direzione=entrata');
  assert.equal(p.stato, 200);
  assert.equal(chiamate[0].database, 'TS_DMS_COPIA');
  assert.match(chiamate[0].testo, /LIKE '195-137\[_\]4 %'/);
  assert.match(chiamate[0].testo, /IN ENTRATA%'\n/);
  assert.doesNotThrow(() => sql.controllaQuery(chiamate[0].testo));
  assert.equal((await chiedi('/api/suite/gestionali/commesse/101/protocollo')).stato, 400);
  assert.equal((await chiedi('/api/suite/gestionali/commesse/195-137/protocollo?direzione=tutte')).stato, 400);
});

test('anagrafiche: per partita IVA (IT tolto) o per testo, con cliente e fornitore', async () => {
  prima();
  risposta = () => [{ codice: 9, ragione_sociale: 'Edil Srl', partita_iva: '01234567890', fornitore: 1, cliente: 0 }];
  const a = await chiedi('/api/suite/gestionali/anagrafiche?piva=IT%2001234567890');
  assert.equal(a.stato, 200);
  assert.deepEqual(chiamate[0].parametri, { piva: '01234567890' });
  assert.equal(a.corpo.anagrafiche[0].fornitore, true);
  assert.equal(a.corpo.anagrafiche[0].cliente, false);
  await chiedi('/api/suite/gestionali/anagrafiche?cerca=edil&ruolo=fornitore');
  assert.deepEqual(chiamate.at(-1).parametri, { cerca: '%edil%' });
  assert.match(chiamate.at(-1).testo, /CG44_TIPOCF = 1\)/);
  assert.equal((await chiedi('/api/suite/gestionali/anagrafiche')).stato, 400, 'serve piva o cerca');
  assert.equal((await chiedi('/api/suite/gestionali/anagrafiche?cerca=x&ruolo=altro')).stato, 400);
});

test('stato: quali gestionali ci sono e se rispondono, senza server ne\' credenziali', async () => {
  risposta = (testo, p, db) => { if (db === 'ALYCQ_COPIA') throw new Error('Login failed for user'); return [{ ok: 1 }]; };
  const s = await chiedi('/api/suite/gestionali/stato');
  assert.equal(s.stato, 200);
  assert.equal(s.corpo.dms.database, 'TS_DMS_COPIA');
  assert.equal(s.corpo.dms.raggiungibile, true);
  assert.equal(s.corpo.alyante.raggiungibile, false);
  assert.ok(s.corpo.alyante.motivo);
  assert.ok(!JSON.stringify(s.corpo).includes('sql-finto'), 'il nome del server non esce');
});

test('errore del database: 502 con il motivo, non 500', async () => {
  prima();
  risposta = () => { throw new Error('ETIMEOUT'); };
  const r = await chiedi('/api/suite/gestionali/commesse/195-137');
  assert.equal(r.stato, 502);
  assert.match(r.corpo.errore, /non risponde/);
});
