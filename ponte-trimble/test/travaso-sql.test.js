// "><(((º> sabusabu <º)))><"
// Sorgente "Database SQL" della pagina Trasferimento (src/sorgenti/sql.js), contro un database
// finto (nessun SQL Server serve) e il Viewpoint finto di strumenti-prova/:
//  - controllaQuery: passano solo letture (SELECT/WITH), ogni scrittura o comando e' rifiutato;
//  - le query del programma non scrivono mai e il tetto alle righe arriva al database;
//  - dalle righe ai file: cartelle dalle colonne scelte, nomi ripuliti, file fuori dalle cartelle
//    ammesse e doppioni segnalati;
//  - le rotte /api/travaso/sql/* e un trasferimento completo da tabella e da query scritta a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';
import { creaSkyTowerFinto } from '../strumenti-prova/skytower-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-travaso-sql-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;
// SkyTower finto: seconda destinazione della pagina Estrazione SQL
const TOKEN_SUITE = 'token-di-prova-estrazione';
const sky = creaSkyTowerFinto({ token: TOKEN_SUITE });
await new Promise((ok) => sky.server.listen(0, '127.0.0.1', ok));

const DMS = path.join(TMP, 'dms');                 // dove "il DMS" tiene i file: l'unica cartella ammessa
const FUORI = path.join(TMP, 'altrove');           // un file che il database indica ma che non si deve aprire
process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';
process.env.DATA_DIR = path.join(TMP, 'ponte');
process.env.VFP_ACCESSO = 'sts';                     // il .env vero potrebbe dire trimble: qui si prova l'STS finto
process.env.VFP_USERNAME = 'prova';
process.env.VFP_PASSWORD = 'prova';
process.env.VFP_STS_URL = indirizzo + '/STS';
process.env.VFP_API_BASE = indirizzo;
process.env.SUITE_URL_SKYTOWER = 'http://127.0.0.1:' + sky.server.address().port;
process.env.SUITE_TOKEN = TOKEN_SUITE;
process.env.SKYTOWER_PROVA = '1';
process.env.TRAVASO_RADICE = '';                   // niente cartella di partenza: si lavora solo dal database
process.env.TRAVASO_SQL_RADICI = DMS;
process.env.TRAVASO_SQL_BASE = DMS;                // i percorsi relativi del database partono da qui

// file veri sul disco, indicati dalle righe del database
fs.mkdirSync(path.join(DMS, '2464'), { recursive: true });
fs.mkdirSync(FUORI, { recursive: true });
const scrivi = (rel, testo) => { fs.writeFileSync(path.join(DMS, rel), testo); return path.join(DMS, rel); };
const RIGHE = [
  { ID: 1, PERCORSO: scrivi('2464/tav-01.pdf', 'tavola uno'), COMMESSA: '2464', CATEGORIA: 'Strutture', DESCRIZIONE: 'Tavola 01 fondazioni' },
  { ID: 2, PERCORSO: '2464\\tav-02.pdf', COMMESSA: '2464', CATEGORIA: 'Strutture', DESCRIZIONE: 'Tavola 02 elevazioni' },
  { ID: 3, PERCORSO: scrivi('2464/relazione.pdf', 'relazione'), COMMESSA: '2464', CATEGORIA: 'Relazioni: tecniche/varie', DESCRIZIONE: '' },
  { ID: 4, PERCORSO: path.join(FUORI, 'segreto.txt'), COMMESSA: '2464', CATEGORIA: 'Strutture', DESCRIZIONE: 'fuori' },
  { ID: 5, PERCORSO: path.join(DMS, '2464', 'manca.pdf'), COMMESSA: '2464', CATEGORIA: 'Strutture', DESCRIZIONE: 'non esiste' },
  { ID: 6, PERCORSO: path.join(DMS, '2464', 'tav-01.pdf'), COMMESSA: '2464', CATEGORIA: 'Strutture', DESCRIZIONE: 'doppione' },
];
scrivi('2464/tav-02.pdf', 'tavola due');
fs.writeFileSync(path.join(FUORI, 'segreto.txt'), 'non deve uscire');

/** Database finto: risponde alle query di sql.js e tiene il conto di tutto cio' che riceve. */
const ricevute = [];
let permessi = { utente: 'ponte_lettura', proprietario: 0, scrittore: 0, struttura: 0, inserisce: 0, modifica: 0, cancella: 0 };
function databaseFinto(testo, parametri, tetto, database) {
  ricevute.push({ testo, parametri, tetto, database });
  // un database su cui l'utente SQL non e' abilitato (come ALYCO_COPIA alla prima prova vera)
  if (database === 'NEGATO') throw new Error("Login failed for user 'lettura'.");
  if (/INFORMATION_SCHEMA\.TABLES/.test(testo)) return [{ s: 'dbo', n: 'DOCUMENTI', t: 'BASE TABLE' }, { s: 'dms', n: 'V_DOCUMENTI', t: 'VIEW' }];
  if (/INFORMATION_SCHEMA\.COLUMNS/.test(testo)) {
    return parametri.nome === 'DOCUMENTI' ? ['ID', 'PERCORSO', 'COMMESSA', 'CATEGORIA', 'DESCRIZIONE'].map((n) => ({ n, t: 'nvarchar' })) : [];
  }
  if (/SUSER_SNAME/.test(testo)) return [permessi];
  const righe = parametri.valore !== undefined ? RIGHE.filter((r) => r.COMMESSA === parametri.valore) : RIGHE;
  const fuori = righe.map((r) => ({ ...r }));
  fuori.colonne = Object.keys(RIGHE[0]);
  return fuori;
}

const sql = await import('../src/sorgenti/sql.js');
sql._usaEsecutore(databaseFinto);
const { app } = await import('../server.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;
const leggi = async (p) => (await fetch(base + p)).json();
const manda = (p, corpo) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });

test.after(() => {
  sql._usaEsecutore(null);
  server.close();
  finto.server.close();
  sky.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('controllaQuery: passano solo le letture', () => {
  for (const buona of [
    'SELECT PERCORSO, COMMESSA FROM dbo.DOCUMENTI WHERE COMMESSA = \'2464\'',
    'select * from t;',                                           // ";" finale tollerato
    'WITH c AS (SELECT 1 AS a) SELECT a FROM c',
    'SELECT [update], [delete] FROM t',                           // parole vietate come nomi fra [ ]
    "SELECT 'DROP TABLE x; DELETE' AS testo FROM t",              // ... o dentro un testo
    "SELECT 'l''apice' FROM t -- commento con ; e DELETE",
    '(SELECT a FROM t) UNION (SELECT b FROM u)',
  ]) assert.doesNotThrow(() => sql.controllaQuery(buona), buona);

  for (const [cattiva, motivo] of [
    ['', /scrivere la query/],
    ['DELETE FROM t', /SELECT o WITH/],
    ['UPDATE t SET a = 1', /SELECT o WITH/],
    ['EXEC sp_who', /SELECT o WITH/],
    ['SELECT 1; DROP TABLE t', /una sola istruzione/],
    ['SELECT 1 --x\nDELETE FROM t', /DELETE/],                    // il commento finisce a capo: dopo c'e' una scrittura
    ['SELECT a INTO nuova FROM t', /INTO/],
    ['SELECT * FROM OPENROWSET(\'SQLNCLI\', \'x\', \'y\')', /OPENROWSET/],
    ['WITH c AS (SELECT 1 a) DELETE FROM c', /DELETE/],
    ['SELECT xp_cmdshell FROM t', /procedura di sistema/],
    ['SELECT 1 /* commento aperto', /non chiuso/],
    ["SELECT 'apice aperto", /non chiuso/],
    ['SELECT a FROM t WAITFOR DELAY \'00:10\'', /WAITFOR/],
    ['SELECT a FROM t\nGO\nDROP TABLE t', /GO|DROP/],
  ]) assert.throws(() => sql.controllaQuery(cattiva), motivo, cattiva);
});

test('dalle righe ai file: cartelle dalle colonne, nomi ripuliti, fuori radice e doppioni segnalati', async () => {
  const s = await sql.controllaScelta({ tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['COMMESSA', 'CATEGORIA'], colonnaTitolo: 'DESCRIZIONE' });
  const { voci, righe, doppioni, fuori } = sql.vociDaRighe(RIGHE, s, { radici: [fs.realpathSync(DMS)], base: DMS });
  assert.deepEqual([righe, doppioni, fuori], [6, 1, 1]);
  assert.deepEqual(voci.map((v) => v.relativo), [
    '2464/Strutture/tav-01.pdf',
    '2464/Strutture/tav-02.pdf',                                 // percorso relativo del database, letto da TRAVASO_SQL_BASE
    '2464/Relazioni- tecniche-varie/relazione.pdf',             // ":" e "/" non possono stare in un nome di cartella
    '2464/Strutture/segreto.txt',
    '2464/Strutture/manca.pdf',
    '2464/Strutture/tav-01.pdf (riga 6)',
  ]);
  assert.equal(voci[0].titolo, 'Tavola 01 fondazioni');
  assert.equal(voci[2].titolo, undefined);                     // descrizione vuota: vale il nome del file
  assert.match(voci[3].errore, /fuori dalle cartelle ammesse/);
  assert.equal(voci[3].assoluto, undefined);                    // il file fuori non viene mai aperto
  assert.match(voci[5].errore, /doppione/);
  assert.equal(voci[4].errore, undefined);                      // assente: lo dice il motore, file per file
});

test('scelta controllata contro il database e SELECT con i nomi fra [ ] e il filtro come parametro', async () => {
  await assert.rejects(sql.controllaScelta({ tabella: 'dbo.NON_ESISTE', colonnaFile: 'PERCORSO' }), /non trovata/);
  await assert.rejects(sql.controllaScelta({ tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO; DROP TABLE x' }), /colonna non trovata/);
  await assert.rejects(sql.controllaScelta({ tabella: 'dbo.DOCUMENTI' }), /colonna con il percorso/);
  await assert.rejects(sql.controllaScelta({ tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['ID', 'COMMESSA', 'CATEGORIA', 'DESCRIZIONE'] }), /al massimo 3/);
  const s = await sql.controllaScelta({ tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['COMMESSA'], filtro: { colonna: 'COMMESSA', valore: "2464' OR 1=1 --" } });
  assert.equal(sql.testoSelect(s), 'SELECT TOP (@limite) [PERCORSO], [COMMESSA] FROM [dbo].[DOCUMENTI] WHERE [COMMESSA] = @valore ORDER BY [PERCORSO]');
  assert.equal(sql.quota('a]b'), '[a]]b]');
  ricevute.length = 0;
  assert.equal((await sql.leggiRighe(s, 10)).length, 0);       // il valore resta un valore: nessuna riga ha quella commessa
  assert.deepEqual([ricevute[0].parametri.valore, ricevute[0].tetto], ["2464' OR 1=1 --", 10]);
});

test('rotte: stato con i permessi, tabelle, colonne, prova della query (scritture rifiutate), anteprima', async () => {
  const stato = await leggi('/api/travaso/sql/stato');
  assert.deepEqual([stato.pronto, stato.permessi], [true, { utente: 'ponte_lettura', soloLettura: true }]);
  permessi = { ...permessi, scrittore: 1 };
  assert.equal((await leggi('/api/travaso/sql/stato')).permessi.soloLettura, false);   // la pagina avvisa
  permessi = { ...permessi, scrittore: 0 };

  const t = await leggi('/api/travaso/stato');
  assert.deepEqual([t.pronto, t.cartellaPronta, t.sql.pronto], [true, false, true]);

  assert.deepEqual((await leggi('/api/travaso/sql/tabelle')).tabelle.map((x) => [x.id, x.tipo]), [['dbo.DOCUMENTI', 'tabella'], ['dms.V_DOCUMENTI', 'vista']]);
  assert.equal((await leggi('/api/travaso/sql/colonne?tabella=dbo.DOCUMENTI')).colonne.length, 5);
  assert.equal((await fetch(base + '/api/travaso/sql/colonne?tabella=dbo.NIENTE')).status, 400);

  ricevute.length = 0;
  for (const cattiva of ['DELETE FROM dbo.DOCUMENTI', 'SELECT 1; DROP TABLE x', 'SELECT * INTO copia FROM dbo.DOCUMENTI']) {
    const r = await manda('/api/travaso/sql/query', { query: cattiva });
    assert.equal(r.status, 400, cattiva);
  }
  assert.equal(ricevute.length, 0, 'una query rifiutata non arriva mai al database');
  const prova = await (await manda('/api/travaso/sql/query', { query: 'SELECT * FROM dbo.DOCUMENTI' })).json();
  assert.deepEqual(prova.colonne, ['ID', 'PERCORSO', 'COMMESSA', 'CATEGORIA', 'DESCRIZIONE']);
  assert.equal(ricevute.at(-1).tetto, 20);                      // il tetto alle righe arriva al database

  const ante = await (await manda('/api/travaso/sql/anteprima', { scelta: { tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['CATEGORIA'] } })).json();
  assert.deepEqual([ante.righe, ante.doppioni, ante.fuori, ante.problemi], [6, 1, 1, 2]);
  assert.equal(ante.esempi[0].relativo, 'Strutture/tav-01.pdf');

  // nessuna delle query partite dal programma e' una scrittura
  for (const { testo } of ricevute) assert.doesNotMatch(testo, /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC)\b/i, testo);
});

test('trasferimento completo dal database: da tabella, poi da query scritta a mano, poi secondo giro senza doppioni', async () => {
  const progetto = finto.stato.progetti[0];
  const corpo = {
    origine: 'sql', sistema: 'vfp', tipo: 'progetto', id: progetto.Id, sotto: 'Da DMS',
    scelta: { tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['COMMESSA', 'CATEGORIA'], colonnaTitolo: 'DESCRIZIONE' },
  };
  const ante = await (await manda('/api/travaso/anteprima', corpo)).json();
  assert.deepEqual([ante.totale, ante.nuovi, ante.illeggibili.length], [6, 3, 3]);

  const aspetta = async (risposta) => {
    assert.equal(risposta.status, 202, await risposta.clone().text());
    let lavoro = (await risposta.json()).lavoro;
    for (let i = 0; i < 200 && lavoro.stato === 'in_corso'; i++) {
      await new Promise((ok) => setTimeout(ok, 25));
      lavoro = (await leggi('/api/travaso/stato')).lavoro;
    }
    return lavoro;
  };
  const primo = await aspetta(await manda('/api/travaso/avvia', corpo));
  assert.deepEqual([primo.stato, primo.origine, primo.conteggi], ['finito', 'sql', { creato: 3, errore: 3 }]);
  assert.equal(primo.scelta.tabella, 'dbo.DOCUMENTI');
  const nomi = finto.stato.documenti.map((d) => d.Name).sort();
  assert.deepEqual(nomi, ['Tavola 01 fondazioni', 'Tavola 02 elevazioni', 'relazione']);
  assert.ok(!fs.readdirSync(path.join(process.env.DATA_DIR, 'travaso-sql')).some((f) => f.includes('segreto')));
  assert.ok(fs.readdirSync(path.join(process.env.DATA_DIR, 'travaso-sql')).some((f) => f.endsWith('-rapporto.csv')));

  // stessa scelta, secondo giro: niente di nuovo
  const secondo = await aspetta(await manda('/api/travaso/avvia', corpo));
  assert.deepEqual(secondo.conteggi, { uguale: 3, errore: 3 });

  // query scritta a mano: solo i file della categoria Strutture che esistono, in una cartella diversa
  const daQuery = {
    ...corpo, sotto: 'Da query',
    scelta: { query: "SELECT PERCORSO, CATEGORIA FROM dbo.DOCUMENTI WHERE CATEGORIA = 'Strutture'", colonnaFile: 'PERCORSO', colonneCartelle: ['CATEGORIA'] },
  };
  assert.equal((await manda('/api/travaso/avvia', { ...daQuery, scelta: { ...daQuery.scelta, query: 'DELETE FROM dbo.DOCUMENTI' } })).status, 400);
  assert.equal((await manda('/api/travaso/avvia', { ...daQuery, scelta: { ...daQuery.scelta, filtro: { colonna: 'COMMESSA', valore: '1' } } })).status, 400);
  const terzo = await aspetta(await manda('/api/travaso/avvia', daQuery));
  assert.equal(terzo.stato, 'finito');
  assert.ok(terzo.conteggi.creato >= 2, JSON.stringify(terzo.conteggi));
});

test('solo il proprietario della suite usa il database (o chi e\' in TRAVASO_SQL_AMMESSI); con SSO spento tutti', async () => {
  const { puoUsareSql } = await import('../src/rotte/travaso.js');
  const prima = { sso: process.env.COSEDIL_SSO, ammessi: process.env.TRAVASO_SQL_AMMESSI };
  try {
    process.env.COSEDIL_SSO = 'on';
    delete process.env.TRAVASO_SQL_AMMESSI;
    const proprietario = { cosedil: { username: 'a.mangiagi', admin: true, proprietario: true } };
    const admin = { cosedil: { username: 'm.colombo', admin: true, proprietario: false } };
    assert.equal(puoUsareSql(proprietario), true);
    assert.equal(puoUsareSql(admin), false, 'un altro amministratore del Ponte non basta');
    assert.equal(puoUsareSql({}), false, 'senza utente del portale niente database');
    process.env.TRAVASO_SQL_AMMESSI = 'M.Colombo, altro';
    assert.equal(puoUsareSql(admin), true);
    process.env.COSEDIL_SSO = 'off';
    assert.equal(puoUsareSql({}), true);
  } finally {
    process.env.COSEDIL_SSO = prima.sso;
    if (prima.ammessi === undefined) delete process.env.TRAVASO_SQL_AMMESSI; else process.env.TRAVASO_SQL_AMMESSI = prima.ammessi;
  }
});

test('Estrazione SQL: query in sola lettura, query salvate, file e caricamento sempre su Trimble Viewpoint', async () => {
  ricevute.length = 0;
  for (const cattiva of ['DELETE FROM dbo.DOCUMENTI', 'UPDATE dbo.DOCUMENTI SET ID = 1', 'SELECT * INTO x FROM dbo.DOCUMENTI']) {
    assert.equal((await manda('/api/estrazione/esegui', { query: cattiva })).status, 400, cattiva);
    assert.equal((await manda('/api/estrazione/carica', { query: cattiva, tipo: 'cartella', id: finto.stato.cartelle[0].Id })).status, 400, cattiva);
  }
  assert.equal(ricevute.length, 0, 'nessuna query rifiutata arriva al database');

  const r = await (await manda('/api/estrazione/esegui', { query: 'SELECT * FROM dbo.DOCUMENTI' })).json();
  assert.deepEqual([r.colonne.length, r.mostrate, r.altre], [5, 6, false]);
  assert.equal(ricevute.at(-1).tetto, 500);

  // quaderno delle query: entra solo cio' che si potrebbe eseguire
  assert.equal((await manda('/api/estrazione/query', { nome: 'Cattiva', query: 'DROP TABLE x' })).status, 400);
  const { salvata } = await (await manda('/api/estrazione/query', { nome: 'Tutti i documenti', query: 'SELECT * FROM dbo.DOCUMENTI', formato: 'csv' })).json();
  assert.equal((await leggi('/api/estrazione/query')).query.length, 1);
  assert.equal((await fetch(base + '/api/estrazione/query/' + salvata.id, { method: 'DELETE' })).status, 200);
  assert.equal((await leggi('/api/estrazione/query')).query.length, 0);

  const file = await manda('/api/estrazione/file', { query: 'SELECT * FROM dbo.DOCUMENTI', formato: 'csv', nome: 'Prova' });
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-type'), /text\/csv/);
  assert.equal((await file.text()).trim().split('\r\n').length, 7);       // intestazione + 6 righe

  // su Trimble: il primo giro crea il documento, il secondo ne fa una revisione
  const progetto = finto.stato.progetti[1];
  const corpo = { query: 'SELECT * FROM dbo.DOCUMENTI', formato: 'xlsx', nome: 'Estrazione documenti', tipo: 'progetto', id: progetto.Id, sotto: 'Estrazioni SQL' };
  assert.equal((await manda('/api/estrazione/carica', { ...corpo, sotto: '' })).status, 400, 'in un progetto serve una cartella');
  const primo = await manda('/api/estrazione/carica', corpo);
  assert.equal(primo.status, 201, await primo.clone().text());
  const p = await primo.json();
  assert.deepEqual([p.esito, p.file.nome, p.righe], ['creato', 'Estrazione documenti.xlsx', 6]);
  assert.equal((await (await manda('/api/estrazione/carica', corpo)).json()).esito, 'revisionato');
  const cartelle = (await leggi('/api/estrazione/cartelle')).voci;
  assert.ok(cartelle.length >= 1);
  for (const { testo } of ricevute) assert.doesNotMatch(testo, /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC)\b/i, testo);
});

test('Estrazione SQL verso SkyTower: stessa query, file nella commessa, poi nuova revisione', async () => {
  ricevute.length = 0;
  const commesse = (await leggi('/api/estrazione/cartelle?sistema=skytower')).voci;
  assert.ok(commesse.some((c) => c.id === 'C-2024-015'), 'le commesse arrivano da SkyTower');
  assert.equal((await manda('/api/estrazione/carica', { sistema: 'nessuno', query: 'SELECT 1', tipo: 'progetto', id: 'C-2024-015', sotto: 'x' })).status, 400);
  // id di Viewpoint (uuid) non e' una cartella di SkyTower: rifiutato prima di chiamare
  assert.equal((await manda('/api/estrazione/carica', { sistema: 'skytower', query: 'SELECT 1', tipo: 'cartella', id: finto.stato.cartelle[0].Id })).status, 400);
  // anche verso SkyTower una scrittura non arriva al database
  assert.equal((await manda('/api/estrazione/carica', { sistema: 'skytower', query: 'DELETE FROM dbo.DOCUMENTI', tipo: 'progetto', id: 'C-2024-015', sotto: 'x' })).status, 400);
  assert.equal(ricevute.length, 0);

  const corpo = { sistema: 'skytower', query: "SELECT * FROM dbo.DOCUMENTI WHERE COMMESSA = '2464'", formato: 'csv', nome: 'Documenti 2464',
    tipo: 'progetto', id: 'C-2024-015', sotto: 'Estrazioni SQL' };
  assert.equal((await manda('/api/estrazione/carica', { ...corpo, sotto: '' })).status, 400, 'in una commessa serve una cartella');
  const primo = await manda('/api/estrazione/carica', corpo);
  assert.equal(primo.status, 201, await primo.clone().text());
  const p = await primo.json();
  assert.deepEqual([p.sistema, p.esito, p.file.nome, p.righe], ['skytower', 'creato', 'Documenti 2464.csv', 6]);
  const cartella = sky.stato.cartelle.find((c) => c.name === 'Estrazioni SQL');
  assert.ok(cartella, 'cartella creata nella commessa');
  const doc = sky.stato.documenti.find((d) => d.cartella === cartella.id);
  assert.equal(doc.revisioni.length, 1);
  assert.equal((await (await manda('/api/estrazione/carica', corpo)).json()).esito, 'revisionato');
  assert.equal(doc.revisioni.length, 2);

  // la query salvata ricorda destinazione e cartella di SkyTower
  const { salvata } = await (await manda('/api/estrazione/query', { nome: 'Su SkyTower', query: corpo.query,
    destinazione: { sistema: 'skytower', tipo: 'cartella', id: 'C-2024-015|' + cartella.id, sotto: '' } })).json();
  assert.deepEqual([salvata.destinazione.sistema, salvata.destinazione.id], ['skytower', 'C-2024-015|' + cartella.id]);
  for (const { testo } of ricevute) assert.doesNotMatch(testo, /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC)\b/i, testo);
});

test('piu\' database sullo stesso server (DMS e Alyante): ognuno il suo, solo quelli del .env', async () => {
  const prima = process.env.TRAVASO_SQL_DATABASE;
  process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_COPIA; ALYCO_COPIA';
  try {
    const st = await leggi('/api/travaso/sql/stato?database=alyco_copia');
    assert.deepEqual([st.database, st.databases], ['ALYCO_COPIA', ['TS_DMS_COPIA', 'ALYCO_COPIA']]);
    ricevute.length = 0;
    await leggi('/api/travaso/sql/tabelle');
    assert.equal(ricevute.at(-1).database, 'TS_DMS_COPIA', 'senza scelta: il primo dell\'elenco');
    await leggi('/api/travaso/sql/tabelle?database=ALYCO_COPIA');
    assert.equal(ricevute.at(-1).database, 'ALYCO_COPIA');
    await manda('/api/estrazione/esegui', { query: 'SELECT * FROM dbo.DOCUMENTI', database: 'ALYCO_COPIA' });
    assert.equal(ricevute.at(-1).database, 'ALYCO_COPIA');

    // un database che il .env non elenca non si raggiunge dal browser
    const quanti = ricevute.length;
    assert.equal((await fetch(base + '/api/travaso/sql/tabelle?database=master')).status, 400);
    assert.equal((await manda('/api/estrazione/esegui', { query: 'SELECT 1', database: 'master' })).status, 400);
    assert.equal((await manda('/api/travaso/sql/anteprima', { scelta: { database: 'master', tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO' } })).status, 400);
    assert.equal(ricevute.length, quanti, 'niente arriva al database');

    // la scelta del trasferimento porta il suo database: registro diverso da quello dell'altro database
    const scelta = { tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['COMMESSA'] };
    const a = await sql.preparaSorgenteSql({ ...scelta, database: 'TS_DMS_COPIA' });
    const b = await sql.preparaSorgenteSql({ ...scelta, database: 'ALYCO_COPIA' });
    assert.deepEqual([a.scelta.database, b.scelta.database], ['TS_DMS_COPIA', 'ALYCO_COPIA']);
    assert.notEqual(a.fileStato, b.fileStato);
    assert.match(b.etichetta, /^ALYCO_COPIA · /);

    // la query salvata ricorda il database
    const { salvata } = await (await manda('/api/estrazione/query', { nome: 'Fornitori', query: 'SELECT * FROM dbo.DOCUMENTI', database: 'alyco_copia' })).json();
    assert.equal(salvata.database, 'ALYCO_COPIA');
  } finally {
    if (prima === undefined) delete process.env.TRAVASO_SQL_DATABASE; else process.env.TRAVASO_SQL_DATABASE = prima;
  }
});

test('un database non abilitato non blocca l\'altro: spento nel menu, si parte da quello che si apre', async () => {
  const prima = process.env.TRAVASO_SQL_DATABASE;
  try {
    process.env.TRAVASO_SQL_DATABASE = 'NEGATO;TS_DMS_COPIA';      // il primo dell'elenco non si apre
    const st = await leggi('/api/travaso/sql/stato');
    assert.equal(st.database, 'TS_DMS_COPIA', 'senza scelta si parte dal primo accessibile');
    assert.equal(st.accessibile, true);
    assert.deepEqual(st.accessi.map((a) => [a.nome, a.accessibile]), [['NEGATO', false], ['TS_DMS_COPIA', true]]);
    assert.ok(st.accessi[0].motivo, 'motivo per il database spento');
    assert.ok(st.permessi, 'permessi del database buono');

    const negato = await leggi('/api/travaso/sql/stato?database=NEGATO');
    assert.deepEqual([negato.database, negato.accessibile, negato.permessi], ['NEGATO', false, null]);
    // si lavora sull'altro: query ed estrazione funzionano
    const r = await manda('/api/estrazione/esegui', { query: 'SELECT * FROM dbo.DOCUMENTI', database: 'TS_DMS_COPIA' });
    assert.equal(r.status, 200);
    // sul database negato la query fallisce con un messaggio, senza far cadere il Ponte
    const male = await manda('/api/estrazione/esegui', { query: 'SELECT 1', database: 'NEGATO' });
    assert.equal(male.status, 400);
    assert.match((await male.json()).errore, /entra in TS_DMS_COPIA ma non in NEGATO: va abilitato/);
  } finally {
    if (prima === undefined) delete process.env.TRAVASO_SQL_DATABASE; else process.env.TRAVASO_SQL_DATABASE = prima;
  }
});

test('senza la cartella dei file si sceglie tutto e si vede l\'anteprima; solo il trasferimento la chiede', async () => {
  const prima = process.env.TRAVASO_SQL_RADICI;
  process.env.TRAVASO_SQL_RADICI = '';              // ne' TRAVASO_SQL_RADICI ne' TRAVASO_RADICE (vuota in questo file)
  try {
    const st = await leggi('/api/travaso/stato');
    assert.equal(st.pronto, true, 'la pagina si apre: ' + st.motivo);
    assert.equal(st.cartellaPronta, false);
    assert.deepEqual([st.sql.interrogabile, st.sql.pronto], [true, false]);
    assert.match(st.sql.motivo, /TRAVASO_SQL_RADICI/);
    assert.equal((await fetch(base + '/api/travaso/sql/tabelle')).status, 200);
    assert.equal((await fetch(base + '/api/travaso/sql/colonne?tabella=dbo.DOCUMENTI')).status, 200);
    // anche la destinazione si sfoglia (prima rispondeva 503 «manca la cartella di partenza»)
    assert.equal((await fetch(base + '/api/travaso/cartelle?sistema=skytower')).status, 200);
    assert.equal((await fetch(base + '/api/travaso/cartelle?sistema=vfp')).status, 200);
    assert.equal((await manda('/api/travaso/sql/query', { query: 'SELECT * FROM dbo.DOCUMENTI' })).status, 200);
    const scelta = { tabella: 'dbo.DOCUMENTI', colonnaFile: 'PERCORSO', colonneCartelle: ['COMMESSA'] };
    const a = await (await manda('/api/travaso/sql/anteprima', { scelta })).json();
    assert.equal(a.problemi, a.esempi.length, 'nessun file si apre');
    assert.match(a.esempi[0].errore, /non è ancora indicata la cartella dei file/);
    // il trasferimento vero (anche solo la sua anteprima sulla destinazione) la chiede, con il motivo
    const r = await manda('/api/travaso/anteprima', { origine: 'sql', scelta, tipo: 'progetto', id: finto.stato.progetti[1].Id, sotto: 'x' });
    assert.equal(r.status, 503);
    assert.match((await r.json()).errore, /TRAVASO_SQL_RADICI/);
  } finally {
    process.env.TRAVASO_SQL_RADICI = prima;
  }
});
