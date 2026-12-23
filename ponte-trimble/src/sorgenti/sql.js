// "><(((º> sabusabu <º)))><"
// Sorgente "Database SQL" della pagina Trasferimento (richiesta dell'utente del 18/12/2026).
//
// Invece di una cartella del disco, l'elenco dei documenti da trasferire viene da una tabella
// o vista di SQL Server (per esempio quella del DMS di TeamSystem). Nella pagina l'utente sceglie:
//   - la tabella o la vista;
//   - la colonna con il PERCORSO del file (obbligatoria);
//   - fino a tre colonne che diventano le CARTELLE di destinazione, in ordine (es. commessa, categoria);
//   - la colonna con il NOME del documento (facoltativa: senza, vale il nome del file);
//   - un FILTRO colonna = valore (facoltativo, es. COMMESSA = 2464).
// Oppure scrive lei/lui la QUERY (SELECT o WITH) e sceglie le colonne dal suo risultato.
//
// SOLO LETTURA (regola dell'utente del 18/12/2026, tre difese indipendenti):
//   1. controllaQuery(): una sola istruzione, SELECT/WITH, nessuna parola che scrive o esegue;
//   2. esegui(): ogni query, anche quelle scritte qui, gira in una transazione sempre annullata
//      (ROLLBACK) e con l'intento di sola lettura sul collegamento;
//   3. permessiUtente(): la pagina avvisa se l'utente SQL puo' scrivere (va usato db_datareader).
// Da qui esce un elenco { relativo, assoluto, titolo } che il motore di src/travaso.js porta in
// Viewpoint o SkyTower esattamente come i file di una cartella (stesso registro, revisioni, ripresa).
//
// Sicurezza:
//   - si leggono solo SELECT scritte qui; tabelle e colonne arrivano dal browser ma si accettano
//     solo se compaiono in INFORMATION_SCHEMA, e vanno fra [ ] con "]" raddoppiata; il valore del
//     filtro e il numero di righe passano come parametri, mai incollati nel testo della query;
//   - all'utente SQL basta (e conviene) il solo permesso di lettura su quelle tabelle;
//   - i percorsi letti dal database si aprono solo se stanno sotto TRAVASO_SQL_RADICI (o
//     TRAVASO_RADICE se quella e' vuota): un percorso nel database non deve poter far caricare
//     in Viewpoint un file qualunque del server.
// Le credenziali stanno solo nel .env del Ponte (TRAVASO_SQL_*), mai nella pagina.
//
// PIU' DATABASE sullo stesso server (18/12/2026: TS_DMS_COPIA del DMS e ALYCO_COPIA di Alyante):
// TRAVASO_SQL_DATABASE ne elenca piu' d'uno separati da ";" (il primo e' il predefinito). Ogni
// richiesta dice quale usare (conDatabase): vale solo un nome di quell'elenco, ogni database ha il
// suo collegamento e il registro dei trasferimenti tiene conto del database.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { log } from '../log.js';

/** Al massimo tre livelli di cartelle presi dalle colonne: oltre diventa illeggibile in Viewpoint. */
export const MAX_COLONNE_CARTELLE = 3;
/** Nomi di cartella e titoli: Viewpoint ne accetta 100 caratteri. */
const MAX_NOME = 100;

// ── configurazione ────────────────────────────────────────────────────────
const env = (k, d = '') => (process.env[k] ?? d).trim();
const vero = (v) => ['1', 'true', 'si', 'sì', 'on', 'yes'].includes(String(v).toLowerCase());

/** Impostazioni del collegamento, lette a ogni uso: i test (e chi cambia .env) non devono riavviare il modulo. */
export function impostazioniSql() {
  // uno o piu' database separati da ";" (o ","): il primo e' quello predefinito
  const databases = env('TRAVASO_SQL_DATABASE').split(/[;,]/).map((d) => d.trim()).filter(Boolean);
  return {
    server: env('TRAVASO_SQL_SERVER'),
    database: databases[0] || '',
    databases,
    utente: env('TRAVASO_SQL_UTENTE'),
    password: process.env.TRAVASO_SQL_PASSWORD ?? '',
    dominio: env('TRAVASO_SQL_DOMINIO'),             // valorizzato = accesso Windows (NTLM) con utente e password di dominio
    istanza: env('TRAVASO_SQL_ISTANZA'),             // es. SQLEXPRESS; vuota = istanza predefinita
    porta: Number(env('TRAVASO_SQL_PORTA')) || undefined,
    cifra: env('TRAVASO_SQL_CIFRATURA', '1') !== '0',
    // certificato del server non verificato: tipico dei SQL Server interni con certificato autofirmato
    fidati: vero(env('TRAVASO_SQL_CERTIFICATO_FIDATO', '1')),
    maxRighe: Math.max(1, Number(env('TRAVASO_SQL_MAX_RIGHE')) || 100000),
    // dove possono stare i file indicati dal database (separati da ";"); vuoto = TRAVASO_RADICE
    radici: env('TRAVASO_SQL_RADICI').split(';').map((r) => r.trim()).filter(Boolean),
    // i percorsi relativi nel database si leggono a partire da qui (vuota = solo percorsi completi)
    base: env('TRAVASO_SQL_BASE'),
  };
}

/**
 * Cosa manca per usare la sorgente SQL, in parole; null se c'e' tutto.
 * `file: false` = basta poter interrogare (pagina Estrazione SQL: il risultato diventa un file, nessun
 * file del disco si apre), quindi la cartella dei file (TRAVASO_SQL_RADICI) non serve.
 */
export function motivoSql({ file = true } = {}) {
  const s = impostazioniSql();
  // test: con il database finto server e utente non servono; la cartella dei file si', come in produzione
  if (!esecutore) {
    if (!s.server || !s.database) return 'mancano TRAVASO_SQL_SERVER e TRAVASO_SQL_DATABASE nel .env del Ponte';
    if (!s.utente) return 'manca TRAVASO_SQL_UTENTE nel .env del Ponte';
  }
  if (file && !radiciAmmesse().length) return 'manca la cartella da cui si possono leggere i file (TRAVASO_SQL_RADICI o TRAVASO_RADICE)';
  return null;
}

/** Stato per la pagina: niente utente ne' password, solo dove si guarda. */
export function statoSql() {
  const s = impostazioniSql();
  const motivo = motivoSql();
  const motivoQuery = motivoSql({ file: false });
  return {
    pronto: !motivo, motivo,
    // per la sola interrogazione (Estrazione SQL) non serve la cartella dei file
    interrogabile: !motivoQuery, motivoInterrogazione: motivoQuery,
    server: s.server ? s.server + (s.istanza ? '\\' + s.istanza : '') : null,
    database: databaseAttuale() || null,       // quello della richiesta (conDatabase) o il predefinito
    databases: s.databases,
  };
}

// ── quale database ────────────────────────────────────────────────────────
// Il database della richiesta in corso, senza passarlo a ogni funzione: le rotte chiamano
// conDatabase(nome, fn) e tutto cio' che gira dentro fn (anche dopo await) lo vede.
const contesto = new AsyncLocalStorage();

/**
 * Il nome di database chiesto dalla pagina, se e' fra quelli di TRAVASO_SQL_DATABASE (maiuscole
 * indifferenti); vuoto = il predefinito. Un nome fuori elenco e' un RangeError: dal browser non
 * si raggiunge un database che il .env non elenca.
 */
export function databaseScelto(nome) {
  const { databases } = impostazioniSql();
  const chiesto = String(nome ?? '').trim();
  if (!chiesto) return databases[0] || '';
  const trovato = databases.find((d) => d.toLowerCase() === chiesto.toLowerCase());
  if (!trovato) throw new RangeError(`database non ammesso: ${chiesto} (ammessi: ${databases.join(', ') || 'nessuno'})`);
  return trovato;
}

/** Esegue fn con il database `nome` (controllato da databaseScelto). */
export function conDatabase(nome, fn) {
  return contesto.run({ database: databaseScelto(nome) }, fn);
}

/**
 * Quali database dell'elenco l'utente SQL puo' davvero aprire (18/12/2026: lettura_alessio entrava nel DMS
 * ma non in Alyante, e la pagina deve lasciar lavorare sull'altro). Una lettura minima (SELECT 1, nella
 * solita transazione annullata) per database, tutte insieme; il risultato vale 60 secondi, cosi' aprire la
 * pagina non bussa ogni volta al server. `rifai` = ignora quello ricordato.
 * @returns {Promise<{nome:string, accessibile:boolean, motivo:string|null}[]>}
 */
let accessiRicordati = null;     // { chiave, quando, elenco }
export async function verificaDatabases({ rifai = false } = {}) {
  const { databases, server } = impostazioniSql();
  const chiave = server + '|' + databases.join(';');
  if (!rifai && accessiRicordati?.chiave === chiave && Date.now() - accessiRicordati.quando < 60000) return accessiRicordati.elenco;
  const elenco = await Promise.all(databases.map((nome) => conDatabase(nome, async () => {
    try {
      await esegui('SELECT 1 AS ok', {}, 1);
      return { nome, accessibile: true, motivo: null };
    } catch (e) {
      return { nome, accessibile: false, motivo: e instanceof RangeError ? e.message : motivoErrore(e, nome) };
    }
  })));
  // le prove girano insieme: un database rifiutato prima che un altro rispondesse ha il messaggio generico;
  // ora che si sa dove si entra, si dice chiaramente che quello va abilitato
  const buoni = elenco.filter((a) => a.accessibile).map((a) => a.nome);
  for (const a of elenco) if (!a.accessibile && buoni.length && /rifiuta l'accesso/.test(a.motivo)) a.motivo = nonAbilitato(a.nome, buoni);
  accessiRicordati = { chiave, quando: Date.now(), elenco };
  return elenco;
}

/** Il database della richiesta in corso, o il predefinito. */
export function databaseAttuale() {
  return contesto.getStore()?.database || impostazioniSql().database;
}

/** Le cartelle sotto cui possono stare i file letti dal database, risolte (realpath) una volta per chiamata. */
function radiciAmmesse() {
  const s = impostazioniSql();
  const elenco = s.radici.length ? s.radici : (CONFIG.travaso.radice ? [CONFIG.travaso.radice] : []);
  return elenco.map((r) => { try { return fs.realpathSync(r); } catch { return null; } }).filter(Boolean);
}

// ── esecuzione delle query ────────────────────────────────────────────────
// esecutore: (testo, parametri) => Promise<righe>. In produzione e' il pool di mssql; i test ne
// mettono uno finto con _usaEsecutore, cosi' non serve un SQL Server per provare la logica.
let esecutore = null;
/** Un collegamento (pool di mssql) per database: database -> Promise<ConnectionPool>. */
const pools = new Map();
/** Database in cui una query e' gia' riuscita: servono a dire perche' fallisce un altro (vedi motivoErrore). */
const entrati = new Set();

/** Solo per i test: un database finto (null = di nuovo quello vero). */
export function _usaEsecutore(fn) {
  esecutore = fn;
}

async function collegamento(database) {
  if (pools.has(database)) return pools.get(database);
  const s = impostazioniSql();
  // import dinamico: senza il pacchetto mssql il Ponte parte lo stesso, manca solo questa sorgente
  const { default: mssql } = await import('mssql');
  const opzioni = {
    server: s.server, database, port: s.porta,
    connectionTimeout: 15000, requestTimeout: 60000,
    pool: { max: 2, min: 0, idleTimeoutMillis: 60000 },
    options: { encrypt: s.cifra, trustServerCertificate: s.fidati, instanceName: s.istanza || undefined, appName: 'Ponte Trimble', readOnlyIntent: true },
  };
  if (s.dominio) Object.assign(opzioni, { authentication: { type: 'ntlm', options: { domain: s.dominio, userName: s.utente, password: s.password } } });
  else Object.assign(opzioni, { user: s.utente, password: s.password });
  const nuovo = new mssql.ConnectionPool(opzioni);
  nuovo.on('error', (e) => { log.avviso('SQL: collegamento perso', { database, motivo: e.message }); pools.delete(database); });
  const pronto = nuovo.connect().catch((e) => { pools.delete(database); throw e; });
  pools.set(database, pronto);
  return pronto;
}

/** Messaggi del driver tradotti per chi usa la pagina (il dettaglio tecnico va nel log). */
/** Messaggio per un database che rifiuta l'accesso mentre con le stesse credenziali si entra in `altri`. */
const nonAbilitato = (database, altri) => `l'utente SQL entra in ${altri.join(', ')} ma non in ${database}: va abilitato su quel database (ruolo db_datareader)`;

function motivoErrore(e, database = '') {
  const m = String(e?.message || e);
  if (/Login failed|ELOGIN/i.test(m) || e?.code === 'ELOGIN') {
    // SQL Server da' lo stesso "accesso non riuscito" (18456) per password sbagliata e per utente che
    // non e' abilitato su quel database: se con le stesse credenziali si e' entrati in un altro, e' il secondo.
    const elenco = impostazioniSql().databases;
    const altri = [...entrati].filter((d) => d !== database && elenco.includes(d));
    if (database && altri.length) return nonAbilitato(database, altri);
    return 'SQL Server rifiuta l\'accesso' + (database ? ' a ' + database : '') + ': utente o password sbagliati (TRAVASO_SQL_UTENTE / TRAVASO_SQL_PASSWORD), oppure l\'utente non è abilitato su questo database';
  }
  if (e?.code === 'ESOCKET' || e?.code === 'ETIMEOUT' || /getaddrinfo|ECONNREFUSED|timeout/i.test(m)) return 'SQL Server non risponde: controllare TRAVASO_SQL_SERVER, la porta e il firewall';
  if (/Cannot open database|Impossibile aprire il database/i.test(m)) return 'l\'utente SQL non può aprire questo database (manca l\'accesso o il nome è sbagliato)';
  if (/permission|autorizzazione|denied/i.test(m)) return 'l\'utente SQL non ha il permesso di leggere questa tabella';
  return 'errore del database: ' + m;
}

/**
 * Esegue UNA interrogazione in sola lettura (regola dell'utente del 18/12/2026: "deve essere solo in
 * lettura e interrogazione, no scrittura").
 *
 * Ogni query, anche quelle scritte qui, gira dentro una transazione che si ANNULLA sempre alla fine
 * (ROLLBACK): se per qualunque motivo un comando scrivesse, la modifica non resta. Prima della query
 * si imposta SET ROWCOUNT (0 = nessun tetto): il tetto alle righe vale anche per le query dell'utente
 * senza toccarne il testo, e lo si rimette a ogni query perche' la connessione torna nel pool.
 * Le query dell'utente arrivano qui solo dopo controllaQuery().
 * @param {string} testo
 * @param {object} parametri  valori passati come parametri (@nome), mai incollati nel testo
 * @param {number} [tetto]    righe al massimo (0 = nessuno)
 * @returns {Promise<Array<object> & {colonne?: string[]}>} righe; `colonne` = nomi delle colonne del risultato
 */
async function esegui(testo, parametri = {}, tetto = 0) {
  const limite = Math.max(0, Math.floor(Number(tetto) || 0));
  const database = databaseAttuale();
  if (esecutore) {
    // anche gli errori del database finto passano dalla stessa traduzione di quelli veri (400 con un motivo)
    let righe;
    try { righe = await esecutore(testo, parametri, limite, database); } catch (e) { throw new RangeError(motivoErrore(e, database)); }
    entrati.add(database);
    const fuori = limite ? righe.slice(0, limite) : [...righe];
    fuori.colonne = righe.colonne || Object.keys(righe[0] || {});
    return fuori;
  }
  let transazione = null;
  try {
    const p = await collegamento(database);
    const { default: mssql } = await import('mssql');
    transazione = new mssql.Transaction(p);
    await transazione.begin();
    const richiesta = new mssql.Request(transazione);
    for (const [nome, valore] of Object.entries(parametri)) richiesta.input(nome, valore);
    const esito = await richiesta.query('SET ROWCOUNT ' + limite + ';\n' + testo);
    const righe = esito.recordset || [];
    righe.colonne = esito.recordset?.columns ? Object.keys(esito.recordset.columns) : Object.keys(righe[0] || {});
    entrati.add(database);
    return righe;
  } catch (e) {
    log.avviso('SQL: query non riuscita', { database, motivo: e.message, codice: e.code });
    throw new RangeError(motivoErrore(e, database));
  } finally {
    // sempre ROLLBACK, anche quando e' andata bene: niente di cio' che parte da qui resta nel database
    if (transazione) await transazione.rollback().catch(() => {});
  }
}

// ── query scritte dall'utente: solo lettura ───────────────────────────────
/**
 * Parole che possono scrivere, cambiare la struttura, dare permessi o eseguire codice: con una di
 * queste la query non parte. INTO blocca "SELECT ... INTO nuova_tabella"; OPENROWSET & co.
 * leggerebbero o scriverebbero fuori dal database; EXEC/sp_/xp_ eseguono procedure che possono
 * fare qualunque cosa; SET/USE/DECLARE non servono a una lettura e cambierebbero la sessione.
 */
const PAROLE_VIETATE = [
  'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'UPSERT', 'TRUNCATE', 'DROP', 'ALTER', 'CREATE', 'RENAME',
  'GRANT', 'REVOKE', 'DENY', 'EXEC', 'EXECUTE', 'SP_EXECUTESQL', 'INTO', 'OPENROWSET', 'OPENQUERY',
  'OPENDATASOURCE', 'OPENXML', 'BULK', 'BACKUP', 'RESTORE', 'DBCC', 'SHUTDOWN', 'KILL', 'RECONFIGURE',
  'WAITFOR', 'DECLARE', 'SET', 'USE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVE', 'TRANSACTION', 'CHECKPOINT',
  'DISABLE', 'ENABLE', 'LOGIN', 'USER', 'ROLE', 'SCHEMA', 'TRIGGER', 'PROCEDURE', 'FUNCTION', 'SYNONYM',
  'READTEXT', 'WRITETEXT', 'UPDATETEXT', 'GO',
];
const MAX_QUERY = 20000;

/**
 * Controlla una query scritta dall'utente e la restituisce pulita (senza ";" finale).
 * Regole: una sola istruzione, che comincia con SELECT o WITH; nessuna parola di PAROLE_VIETATE
 * e nessuna procedura di sistema (sp_..., xp_...) fuori da testi fra apici, commenti e nomi fra [ ].
 * Il controllo e' volutamente severo: meglio rifiutare una lettura strana che lasciar passare una
 * scrittura. La seconda difesa e' il ROLLBACK di esegui(), la terza un utente SQL di sola lettura.
 * @throws {RangeError} con il motivo, in parole
 */
export function controllaQuery(testo) {
  const query = String(testo ?? '').trim().replace(/;\s*$/, '').trim();
  if (!query) throw new RangeError('scrivere la query');
  if (query.length > MAX_QUERY) throw new RangeError('query troppo lunga (al massimo ' + MAX_QUERY + ' caratteri)');
  // Si tolgono le parti che non sono comandi: commenti, testi fra apici, nomi fra [ ] o " ".
  // Un commento non chiuso o un apice non chiuso e' gia' un errore: potrebbe nascondere altro.
  let nuda = '';
  for (let i = 0; i < query.length;) {
    const due = query.slice(i, i + 2);
    if (due === '--') { const fine = query.indexOf('\n', i); i = fine < 0 ? query.length : fine; nuda += ' '; continue; }
    if (due === '/*') { const fine = query.indexOf('*/', i + 2); if (fine < 0) throw new RangeError('commento /* non chiuso'); i = fine + 2; nuda += ' '; continue; }
    const c = query[i];
    const chiusura = { "'": "'", '[': ']', '"': '"' }[c];
    if (chiusura) {
      let j = i + 1;
      for (;;) {
        const k = query.indexOf(chiusura, j);
        if (k < 0) throw new RangeError(c === "'" ? 'testo fra apici non chiuso' : 'nome fra ' + c + chiusura + ' non chiuso');
        if (query[k + 1] === chiusura) { j = k + 2; continue; }   // '' o ]] raddoppiati = carattere, non fine
        i = k + 1;
        break;
      }
      nuda += c === "'" ? " '' " : ' x ';
      continue;
    }
    nuda += c;
    i++;
  }
  if (nuda.includes(';')) throw new RangeError('una sola istruzione per volta: togliere il ";" in mezzo alla query');
  const prima = /^\s*\(*\s*([A-Za-z]+)/.exec(nuda)?.[1]?.toUpperCase();
  if (prima !== 'SELECT' && prima !== 'WITH') throw new RangeError('sono ammesse solo letture: la query deve cominciare con SELECT o WITH');
  const parole = nuda.toUpperCase().match(/[A-Z_][A-Z0-9_$#@]*/g) || [];
  const vietata = parole.find((p) => PAROLE_VIETATE.includes(p));
  if (vietata) throw new RangeError('la query contiene «' + vietata + '»: sono ammesse solo letture, niente scritture o comandi (se è il nome di una colonna, scriverlo fra [ ])');
  const procedura = parole.find((p) => /^(SP|XP)_/.test(p));
  if (procedura) throw new RangeError('la query chiama una procedura di sistema («' + procedura.toLowerCase() + '»): non ammesso');
  return query;
}

/** Colonne e prime righe di una query dell'utente, per scegliere le colonne nella pagina. */
export async function provaQuery(scritta, quante = 20) {
  const query = controllaQuery(scritta);
  const righe = await esegui(query, {}, Math.max(1, Math.min(Number(quante) || 20, 100)));
  return { colonne: righe.colonne || [], righe: righe.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, testo(v)]))) };
}

/**
 * Esegue una query scritta dall'utente (controllaQuery, sola lettura) e restituisce i valori come sono,
 * per farne un file (pagina «Estrazione SQL»): numeri restano numeri, date diventano 2026-12-18,
 * dati binari si tolgono (non vanno in un foglio). Al massimo `limite` righe e mai oltre TRAVASO_SQL_MAX_RIGHE.
 * @returns {Promise<{colonne:string[], righe:object[], troncato:boolean}>}
 */
export async function eseguiQueryUtente(scritta, limite) {
  const query = controllaQuery(scritta);
  const massimo = impostazioniSql().maxRighe;
  const quante = Math.max(1, Math.min(Number(limite) || massimo, massimo));
  const righe = await esegui(query, {}, quante);
  const valore = (v) => (v instanceof Date ? testo(v) : Buffer.isBuffer(v) ? '' : v);
  return {
    colonne: righe.colonne || [],
    righe: righe.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, valore(v)]))),
    troncato: righe.length >= quante,
  };
}

/**
 * Query PRONTA (scritta nel codice del Ponte, non dall'utente) con valori passati come parametri (@nome):
 * la usano le rotte per le altre app della suite (src/gestionali.js). Passa comunque da controllaQuery
 * e da esegui(), quindi valgono le stesse tre difese della sola lettura. Valori come in eseguiQueryUtente
 * (date in testo, binari tolti); al massimo `limite` righe e mai oltre TRAVASO_SQL_MAX_RIGHE.
 * @param {string} sqlPronta
 * @param {object} parametri  es. { codice: '195-137_4' } per @codice nel testo
 * @param {number} [limite]
 * @returns {Promise<{colonne:string[], righe:object[], troncato:boolean}>}
 */
export async function leggiConParametri(sqlPronta, parametri = {}, limite) {
  const query = controllaQuery(sqlPronta);   // il nome non e' `testo`: coprirebbe la funzione testo() delle date
  const massimo = impostazioniSql().maxRighe;
  const quante = Math.max(1, Math.min(Number(limite) || massimo, massimo));
  const righe = await esegui(query, parametri, quante);
  const valore = (v) => (v instanceof Date ? testo(v) : Buffer.isBuffer(v) ? '' : typeof v === 'string' ? v.trim() : v);
  return {
    colonne: righe.colonne || [],
    righe: righe.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, valore(v)]))),
    troncato: righe.length >= quante,
  };
}

/**
 * I permessi dell'utente SQL: la pagina avvisa se puo' anche scrivere (dovrebbe avere solo
 * db_datareader). Non blocca: le difese sopra valgono comunque. null se non si riesce a saperlo.
 */
export async function permessiUtente() {
  try {
    const [r] = await esegui(
      "SELECT SUSER_SNAME() AS utente, IS_ROLEMEMBER('db_owner') AS proprietario, IS_ROLEMEMBER('db_datawriter') AS scrittore, "
      + "IS_ROLEMEMBER('db_ddladmin') AS struttura, HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'INSERT') AS inserisce, "
      + "HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'UPDATE') AS modifica, HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'DELETE') AS cancella");
    if (!r) return null;
    const puoScrivere = [r.proprietario, r.scrittore, r.struttura, r.inserisce, r.modifica, r.cancella].some((v) => Number(v) === 1);
    return { utente: r.utente, soloLettura: !puoScrivere };
  } catch {
    return null;
  }
}

// ── tabelle e colonne ─────────────────────────────────────────────────────
/** Un nome fra parentesi quadre, con "]" raddoppiata: l'unico modo sicuro di scrivere un identificatore. */
export const quota = (nome) => '[' + String(nome).replace(/]/g, ']]') + ']';

/** Tabelle e viste del database: [{ id: 'schema.nome', schema, nome, tipo: 'tabella'|'vista' }]. */
export async function elencaTabelle() {
  const righe = await esegui(
    'SELECT TABLE_SCHEMA AS s, TABLE_NAME AS n, TABLE_TYPE AS t FROM INFORMATION_SCHEMA.TABLES ORDER BY TABLE_SCHEMA, TABLE_NAME');
  return righe.map((r) => ({ id: r.s + '.' + r.n, schema: r.s, nome: r.n, tipo: /VIEW/i.test(r.t) ? 'vista' : 'tabella' }));
}

/** La tabella indicata dalla pagina, solo se esiste davvero. @throws {RangeError} */
async function tabellaVera(id) {
  const trovata = (await elencaTabelle()).find((t) => t.id === String(id || ''));
  if (!trovata) throw new RangeError('tabella o vista non trovata nel database: ' + String(id || '(nessuna)'));
  return trovata;
}

/** Colonne di una tabella o vista: [{ nome, tipo }], nell'ordine della tabella. */
export async function elencaColonne(id) {
  const t = await tabellaVera(id);
  const righe = await esegui(
    'SELECT COLUMN_NAME AS n, DATA_TYPE AS t FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @nome ORDER BY ORDINAL_POSITION',
    { schema: t.schema, nome: t.nome });
  return righe.map((r) => ({ nome: r.n, tipo: r.t }));
}

/**
 * La scelta della pagina, controllata contro il database. Tutto cio' che non torna e' un RangeError
 * (400 per la pagina). Ritorna la scelta pulita, con la tabella vera.
 * @param {{tabella:string, colonnaFile:string, colonneCartelle?:string[], colonnaTitolo?:string, filtro?:{colonna:string, valore:string}}} scelta
 */
export async function controllaScelta(scelta = {}) {
  // Due modi: tabella/vista scelta dall'elenco, oppure query scritta dall'utente (solo lettura,
  // controllaQuery). In tutti e due le colonne scelte devono esistere nel risultato.
  const query = scelta.query ? controllaQuery(scelta.query) : '';
  const tabella = query ? null : await tabellaVera(scelta.tabella);
  const nomiColonne = query
    ? (await esegui(query, {}, 1)).colonne || []
    : (await elencaColonne(tabella.id)).map((c) => c.nome);
  const colonne = new Set(nomiColonne);
  const dove = query ? 'nel risultato della query' : 'in ' + tabella.id;
  const colonna = (nome, cosa) => {
    if (!colonne.has(String(nome))) throw new RangeError(`colonna non trovata ${dove} (${cosa}): ${nome}`);
    return String(nome);
  };
  if (query && scelta.filtro?.colonna) throw new RangeError('con una query scritta a mano il filtro va messo nella query (WHERE)');
  if (!scelta.colonnaFile) throw new RangeError('scegliere la colonna con il percorso del file');
  const cartelle = (Array.isArray(scelta.colonneCartelle) ? scelta.colonneCartelle : []).filter(Boolean);
  if (cartelle.length > MAX_COLONNE_CARTELLE) throw new RangeError(`al massimo ${MAX_COLONNE_CARTELLE} colonne per le cartelle`);
  const filtro = scelta.filtro?.colonna ? { colonna: colonna(scelta.filtro.colonna, 'filtro'), valore: String(scelta.filtro.valore ?? '').slice(0, 200) } : null;
  return {
    database: databaseAttuale(),        // la scelta vale per quel database (registro, ripresa)
    tabella: query ? '' : tabella.id,
    query,
    colonnaFile: colonna(scelta.colonnaFile, 'percorso del file'),
    colonneCartelle: cartelle.map((c) => colonna(c, 'cartelle')),
    colonnaTitolo: scelta.colonnaTitolo ? colonna(scelta.colonnaTitolo, 'nome del documento') : '',
    filtro,
    _tabella: tabella,
  };
}

/** Testo della SELECT per una scelta gia' controllata (esportato per i test). */
export function testoSelect(s) {
  const usate = [...new Set([s.colonnaFile, ...s.colonneCartelle, s.colonnaTitolo].filter(Boolean))];
  return 'SELECT TOP (@limite) ' + usate.map(quota).join(', ')
    + ' FROM ' + quota(s._tabella.schema) + '.' + quota(s._tabella.nome)
    + (s.filtro ? ' WHERE ' + quota(s.filtro.colonna) + ' = @valore' : '')
    + ' ORDER BY ' + quota(s.colonnaFile);
}

/** Le righe della scelta (al piu' `limite`, e mai oltre TRAVASO_SQL_MAX_RIGHE). */
export async function leggiRighe(s, limite) {
  const massimo = impostazioniSql().maxRighe;
  const quante = Math.max(1, Math.min(Number(limite) || massimo, massimo));
  // query dell'utente: il tetto lo mette SET ROWCOUNT in esegui(), il testo resta il suo
  if (s.query) return esegui(s.query, {}, quante);
  return esegui(testoSelect(s), { limite: quante, ...(s.filtro ? { valore: s.filtro.valore } : {}) }, quante);
}

// ── dalle righe ai file ───────────────────────────────────────────────────
/** Un valore di cella come testo: le date come 2026-12-18, il resto com'e'. */
function testo(v) {
  if (v == null) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  return String(v).trim();
}

/** Nome di cartella valido per Windows, Viewpoint e SkyTower: niente / \ : * ? " < > | e niente punti in fondo. */
export function nomeCartella(v) {
  const pulito = testo(v).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, MAX_NOME).trim();
  return pulito || '(vuoto)';
}

/** Percorso assoluto del file di una riga, o il motivo per cui non lo si apre. */
function percorsoFile(valore, radici, base) {
  const scritto = testo(valore);
  if (!scritto) return { errore: 'percorso del file vuoto nel database' };
  const assoluto = path.isAbsolute(scritto) || /^\\\\/.test(scritto) ? path.resolve(scritto) : base ? path.resolve(base, scritto) : null;
  if (!assoluto) return { errore: 'percorso relativo nel database e TRAVASO_SQL_BASE non impostata: ' + scritto };
  // nessuna cartella ammessa: si puo' scegliere e guardare l'anteprima, ma nessun file si apre (e non si
  // va a cercarlo in rete per niente)
  if (!radici.length) return { errore: 'non è ancora indicata la cartella dei file (TRAVASO_SQL_RADICI nel .env): ' + scritto };
  let vero = assoluto;
  try { vero = fs.realpathSync(assoluto); } catch { /* file assente: lo dira' il motore, file per file */ }
  // si confronta senza maiuscole: su Windows C:\DMS e c:\dms sono la stessa cartella
  const dentro = radici.some((r) => { const a = vero.toLowerCase(); const b = r.toLowerCase(); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep); });
  if (!dentro) return { errore: 'il file sta fuori dalle cartelle ammesse (TRAVASO_SQL_RADICI): ' + scritto };
  return { assoluto: vero };
}

/**
 * Trasforma le righe in file da portare.
 * relativo = cartelle dalle colonne scelte + nome del file: e' la chiave del registro e il
 * percorso che si ricrea nella destinazione. Due righe che finiscono sullo stesso relativo:
 * vale la prima, le altre sono segnate "doppione" (porterebbero lo stesso documento due volte).
 * @returns {{voci:Array<{relativo:string, assoluto?:string, titolo?:string, errore?:string, riga:number}>, righe:number, doppioni:number, fuori:number}}
 */
export function vociDaRighe(righe, s, { radici = radiciAmmesse(), base = impostazioniSql().base } = {}) {
  const viste = new Set();
  const voci = [];
  let doppioni = 0;
  let fuori = 0;
  righe.forEach((r, i) => {
    const file = percorsoFile(r[s.colonnaFile], radici, base);
    const nomeFile = path.basename(testo(r[s.colonnaFile]).replace(/\\/g, '/')) || '(senza nome)';
    const cartelle = s.colonneCartelle.map((c) => nomeCartella(r[c]));
    const relativo = [...cartelle, nomeFile].join('/');
    const voce = { relativo, riga: i + 1 };
    const titolo = s.colonnaTitolo ? testo(r[s.colonnaTitolo]).slice(0, MAX_NOME).trim() : '';
    if (titolo) voce.titolo = titolo;
    if (file.errore) { voce.errore = file.errore; if (/fuori/.test(file.errore)) fuori++; } else voce.assoluto = file.assoluto;
    if (viste.has(relativo.toLowerCase())) {
      doppioni++;
      voci.push({ ...voce, relativo: relativo + ' (riga ' + (i + 1) + ')', errore: 'doppione: un\'altra riga porta già un file con questo nome nella stessa cartella' });
      return;
    }
    viste.add(relativo.toLowerCase());
    voci.push(voce);
  });
  return { voci, righe: righe.length, doppioni, fuori };
}

/** Chiave stabile di una scelta: tabella, colonne e filtro. Cambia uno di questi = altro registro. */
export function chiaveScelta(s) {
  const st = impostazioniSql();
  return [st.server, s.database || st.database, s.query ? 'query:' + s.query.replace(/\s+/g, ' ') : s.tabella, s.colonnaFile, s.colonneCartelle.join('|'), s.colonnaTitolo, s.filtro ? s.filtro.colonna + '=' + s.filtro.valore : ''].join('\n');
}

/**
 * Registro delle impronte di una scelta: la sorgente SQL non ha una cartella sua dove scriverlo,
 * quindi sta in <DATA_DIR>/travaso-sql/, un file per scelta e destinazione.
 */
export function fileRegistro(s, sistema = 'vfp') {
  const nome = crypto.createHash('sha1').update(chiaveScelta(s)).digest('hex').slice(0, 16) + (sistema === 'vfp' ? '' : '-' + sistema) + '.json';
  const cartella = path.join(CONFIG.cartellaDati, 'travaso-sql');
  fs.mkdirSync(cartella, { recursive: true });
  return path.join(cartella, nome);
}

/** Descrizione breve della scelta per la pagina e il registro dei lavori. */
export function etichettaScelta(s) {
  // con piu' database si dice anche da quale
  if (s.database && impostazioniSql().databases.length > 1) return s.database + ' · ' + etichettaScelta({ ...s, database: '' });
  if (s.query) return 'query: ' + s.query.replace(/\s+/g, ' ').slice(0, 80) + (s.query.length > 80 ? '…' : '');
  return s.tabella + (s.filtro ? ' (' + s.filtro.colonna + ' = ' + s.filtro.valore + ')' : '');
}

/** Tutto insieme: scelta controllata, righe lette, voci pronte per il motore. */
export async function preparaSorgenteSql(scelta, { limite, sistema = 'vfp' } = {}) {
  // la scelta porta il suo database (scelta.database; vuoto = predefinito)
  return conDatabase(scelta?.database, async () => {
    const s = await controllaScelta(scelta);
    const righe = await leggiRighe(s, limite);
    const esito = vociDaRighe(righe, s);
    return { scelta: s, ...esito, troncato: righe.length >= impostazioniSql().maxRighe, fileStato: fileRegistro(s, sistema), etichetta: etichettaScelta(s) };
  });
}
