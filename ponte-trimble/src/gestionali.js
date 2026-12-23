// "><(((º> sabusabu <º)))><"
// Dati dei gestionali per le ALTRE app della suite (richiesta dell'utente del 23/12/2026: "proprio come
// ponte trimble prende i dati dal dms e da cpm, i programmi devono usare quella connessione per ricevere
// dati da quei sistemi").
//
// Il Ponte e' l'unico programma della suite che parla con SQL Server (DMS di TeamSystem e Alyante, i
// database di TRAVASO_SQL_DATABASE): credenziali in un posto solo (.env del Ponte, cifrate con DPAPI),
// un solo utente SQL di sola lettura. Le altre app non scrivono SQL: chiedono uno dei dati di questo
// catalogo con la rotta di suite /api/suite/gestionali/... (src/rotte/suite-gestionali.js, contratto in
// shared/suite/CONTRATTI.md § 16):
//   - commesse            elenco delle commesse di Alyante (PD68_PROGETTI), con ricerca
//   - commessa            scheda di una commessa (una riga per ditta in cui esiste)
//   - documenti           documenti Alyante della commessa (ordini, DDT, fatture, SAL, contratti)
//   - riepilogo           gli stessi documenti raggruppati per tipo, con conteggi e totali
//   - protocollo          protocollo in entrata e in uscita della commessa dal DMS
//   - anagrafiche         clienti e fornitori (CG16 + CG44) per partita IVA o per nome
// Le query sono le stesse della pagina «Estrazione SQL» (src/viste.js, src/protocollo.js) ma con i
// valori passati come PARAMETRI (@codice, @cerca...), mai incollati nel testo: qui i valori arrivano da
// altri programmi. Passano da leggiConParametri (sql.js): controllaQuery + transazione annullata +
// utente SQL di sola lettura, le stesse tre difese di tutto il Ponte.
import { impostazioniSql, conDatabase, leggiConParametri, verificaDatabases } from './sorgenti/sql.js';
import { databaseAlyante } from './viste.js';
import { daDove, condizioneCodici, databaseDms } from './protocollo.js';

/** Errore della richiesta (400) con il motivo in parole: la rotta lo passa cosi' com'e' all'app che chiede. */
export class ErroreGestionali extends Error {
  constructor(messaggio, stato = 400) { super(messaggio); this.stato = stato; }
}

/** Righe al massimo di default e tetto per gli elenchi (le app chiedono meno se vogliono). */
const MAX_DEFAULT = 500;
const MAX_ELENCO = 5000;

/** Quante righe: un numero fra 1 e MAX_ELENCO, altrimenti il default. */
export function quante(valore, predefinito = MAX_DEFAULT) {
  const n = Math.floor(Number(valore));
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_ELENCO) : predefinito;
}

// ── codici ────────────────────────────────────────────────────────────────
// In Alyante i codici sono di tre forme (23/12/2026, 258 commesse): 103-040, 131-042_2 (sotto-lotto con
// "_") e codici liberi come "101" o "UFFICI ROMA". Viewpoint e il registro della suite scrivono il
// sotto-lotto con il trattino: 131-042-2. Si accetta l'una e l'altra forma.
const CODICE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$/;

/** Il codice come lo scrive Alyante (131-042-2 -> 131-042_2); RangeError se non e' un codice. */
export function codiceGestionale(codice) {
  const c = String(codice ?? '').trim();
  if (!CODICE_RE.test(c)) throw new ErroreGestionali('codice commessa non valido: ' + c.slice(0, 60));
  return /^\d{3}-\d{3}-\d+$/.test(c) ? c.replace(/^(\d{3}-\d{3})-/, '$1_') : c;
}

/** Il codice come lo scrivono Viewpoint e il registro della suite (131-042_2 -> 131-042-2). */
export function codiceSuite(codice) {
  const c = String(codice ?? '').trim();
  return /^\d{3}-\d{3}_\d+$/.test(c) ? c.replace('_', '-') : c;
}

/** Testo da cercare con LIKE: i jolly di SQL Server (% _ [) diventano caratteri normali. */
export function perLike(testo) {
  const t = String(testo ?? '').trim().slice(0, 100);
  return '%' + t.replace(/[[%_]/g, (c) => '[' + c + ']') + '%';
}

/** Partita IVA: solo cifre (11 per le italiane; Alyante ne ha anche di 8-10 e alcune estere), "IT" tolto. */
export function partitaIva(valore) {
  const p = String(valore ?? '').replace(/\s+/g, '').toUpperCase().replace(/^IT/, '');
  if (!/^[0-9A-Z]{5,16}$/.test(p)) throw new ErroreGestionali('partita IVA non valida');
  return p;
}

// ── database ──────────────────────────────────────────────────────────────
function alyante() {
  const db = databaseAlyante();
  if (!db) throw new ErroreGestionali('Alyante non è fra i database del Ponte (TRAVASO_SQL_DATABASE)', 503);
  return db;
}
function dms() {
  const db = databaseDms();
  if (!db || /aly/i.test(db)) throw new ErroreGestionali('il DMS non è fra i database del Ponte (TRAVASO_SQL_DATABASE)', 503);
  return db;
}

/** Esegue una query pronta sul database `db`; gli errori del database (RangeError di sql.js) diventano 502. */
async function leggi(db, sqlPronta, parametri, limite) {
  try {
    return await conDatabase(db, () => leggiConParametri(sqlPronta, parametri, limite));
  } catch (e) {
    if (e instanceof RangeError) throw new ErroreGestionali(e.message, 502);
    throw e;
  }
}

/**
 * Cosa offre il Ponte adesso: quali gestionali sono configurati e raggiungibili. Senza server, utente
 * o password (quelli restano nel .env del Ponte).
 */
export async function stato() {
  const s = impostazioniSql();
  const accessi = s.server && s.databases.length ? await verificaDatabases() : [];
  const voce = (db) => {
    if (!db) return { configurato: false, raggiungibile: false, motivo: 'non configurato' };
    const a = accessi.find((x) => x.nome === db);
    return { configurato: true, database: db, raggiungibile: Boolean(a?.accessibile), motivo: a?.motivo ?? (a ? null : 'server SQL non configurato') };
  };
  const dbDms = databaseDms();
  return {
    alyante: voce(databaseAlyante()),
    dms: voce(dbDms && !/aly/i.test(dbDms) ? dbDms : ''),
    dati: ['commesse', 'commessa', 'documenti', 'riepilogo', 'protocollo', 'anagrafiche'],
  };
}

// ── commesse (Alyante, PD68_PROGETTI) ─────────────────────────────────────
const COLONNE_COMMESSA = `PD68_DITTA_CG18 AS ditta, RTRIM(PD68_CODPROG) AS codice, RTRIM(PD68_DESCRPROG) AS descrizione,
  RTRIM(PD68_RAGSOC_CG16) AS cliente, PD68_DATAINLAV AS inizio_lavori, PD68_DATAFINLAV AS fine_lavori,
  PD68_DATACHIUPROG AS chiusura, RTRIM(PD68_STATO_PD1E) AS stato, RTRIM(PD68_TIPO_PD1D) AS tipo`;

/** Aggiunge codice_suite (forma di Viewpoint e del registro) e `aperta` a ogni riga di commessa. */
const conCodiceSuite = (r) => ({ ...r, codice_suite: codiceSuite(r.codice), aperta: !r.chiusura });

/**
 * Elenco delle commesse. `cerca` = parte del codice, della descrizione o del cliente; `aperte` = solo
 * quelle senza data di chiusura. Una commessa presente in piu' ditte compare una volta per ditta.
 */
export async function commesse({ cerca = '', aperte = false, max } = {}) {
  const filtri = [];
  const parametri = {};
  if (String(cerca).trim()) {
    filtri.push('(PD68_CODPROG LIKE @cerca OR PD68_DESCRPROG LIKE @cerca OR PD68_RAGSOC_CG16 LIKE @cerca)');
    parametri.cerca = perLike(cerca);
  }
  if (aperte) filtri.push('PD68_DATACHIUPROG IS NULL');
  const r = await leggi(alyante(), `SELECT ${COLONNE_COMMESSA}
FROM PD68_PROGETTI${filtri.length ? '\nWHERE ' + filtri.join(' AND ') : ''}
ORDER BY RTRIM(PD68_CODPROG), PD68_DITTA_CG18`, parametri, quante(max, MAX_ELENCO));
  return { commesse: r.righe.map(conCodiceSuite), troncato: r.troncato };
}

/** Scheda di una commessa: una riga per ditta. 404 se Alyante non la conosce. */
export async function commessa(codice) {
  const cod = codiceGestionale(codice);
  const r = await leggi(alyante(), `SELECT ${COLONNE_COMMESSA}
FROM PD68_PROGETTI
WHERE RTRIM(PD68_CODPROG) = @codice
ORDER BY PD68_DITTA_CG18`, { codice: cod }, 50);
  if (!r.righe.length) throw new ErroreGestionali('commessa non trovata in Alyante: ' + cod, 404);
  return { codice: cod, codice_suite: codiceSuite(cod), ditte: r.righe.map(conCodiceSuite) };
}

// Stessi collegamenti di queryDocumenti/queryRiepilogo in src/viste.js (DO24 lega la testata DO11 al
// progetto; DO13 totali; MG36 nome del tipo di documento; CG44 -> CG16 cliente o fornitore).
const DA_DOCUMENTI = `FROM DO24_DOCTESTAPROGE p
JOIN DO11_DOCTESTATA d ON d.DO11_DITTA_CG18 = p.DO24_DITTA_CG18 AND d.DO11_NUMREG_CO99 = p.DO24_NUMREG_CO99
LEFT JOIN DO13_DOCTOTALI tot ON tot.DO13_DITTA_CG18 = d.DO11_DITTA_CG18 AND tot.DO13_NUMREG_CO99 = d.DO11_NUMREG_CO99
LEFT JOIN MG36_DOCUMENTI t ON t.MG36_CODDOCUM = d.DO11_DOCUM_MG36
LEFT JOIN CG44_CLIFOR c ON c.CG44_DITTA_CG18 = d.DO11_DITTACF_CG44 AND c.CG44_TIPOCF = d.DO11_TIPOCF_CG44 AND c.CG44_CLIFOR = d.DO11_CLIFOR_CG44
LEFT JOIN CG16_ANAGGEN a ON a.CG16_CODICE = c.CG44_CODICE_CG16
WHERE RTRIM(p.DO24_CODPROGETTO) = @codice`;

/** Documenti Alyante della commessa, dal piu' recente. `tipo` = codice del tipo di documento (MG36), facoltativo. */
export async function documenti(codice, { tipo = '', max } = {}) {
  const cod = codiceGestionale(codice);
  const parametri = { codice: cod };
  let filtro = '';
  if (String(tipo).trim()) {
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(String(tipo).trim())) throw new ErroreGestionali('tipo di documento non valido');
    filtro = '\n  AND RTRIM(d.DO11_DOCUM_MG36) = @tipo';
    parametri.tipo = String(tipo).trim();
  }
  const r = await leggi(alyante(), `SELECT d.DO11_DITTA_CG18 AS ditta, RTRIM(d.DO11_DOCUM_MG36) AS tipo, RTRIM(t.MG36_DESCDOCUM) AS documento,
  d.DO11_NUMDOC AS numero, d.DO11_DATADOC AS data, RTRIM(a.CG16_RAGSOANAG) AS cliente_fornitore, RTRIM(a.CG16_PARTIVA) AS partita_iva,
  tot.DO13_TOTIMPONIBILE AS imponibile, tot.DO13_TOTDOCUMENTO AS totale, RTRIM(d.DO11_NUMDOCORIG) AS numero_origine
${DA_DOCUMENTI}${filtro}
ORDER BY d.DO11_DATADOC DESC, d.DO11_NUMDOC DESC`, parametri, quante(max));
  return { codice: cod, documenti: r.righe, troncato: r.troncato };
}

/** Documenti Alyante della commessa raggruppati per tipo, dal totale piu' grande. */
export async function riepilogo(codice) {
  const cod = codiceGestionale(codice);
  const r = await leggi(alyante(), `SELECT RTRIM(d.DO11_DOCUM_MG36) AS tipo, RTRIM(MAX(t.MG36_DESCDOCUM)) AS documento,
  COUNT(*) AS documenti, COUNT(DISTINCT a.CG16_RAGSOANAG) AS clienti_fornitori,
  CONVERT(date, MIN(d.DO11_DATADOC)) AS primo, CONVERT(date, MAX(d.DO11_DATADOC)) AS ultimo,
  SUM(tot.DO13_TOTIMPONIBILE) AS imponibile, SUM(tot.DO13_TOTDOCUMENTO) AS totale
${DA_DOCUMENTI}
GROUP BY RTRIM(d.DO11_DOCUM_MG36)
ORDER BY totale DESC`, { codice: cod }, 200);
  return { codice: cod, tipi: r.righe };
}

// ── protocollo (DMS) ──────────────────────────────────────────────────────
/**
 * Protocollo in entrata e in uscita della commessa, un file per riga (solo l'ultima versione), dal piu'
 * recente. Nel DMS la commessa e' la prima parola del titolo del progetto, quindi qui valgono solo i
 * codici nnn-nnn e nnn-nnn-n / nnn-nnn_n (condizioneCodici di protocollo.js, che li scrive nel testo
 * DOPO averli controllati: solo cifre e trattini).
 */
export async function protocollo(codice, { direzione = '', max } = {}) {
  const cod = codiceSuite(codiceGestionale(codice));
  if (!/^\d{3}-\d{3}(-\d+)?$/.test(cod)) throw new ErroreGestionali('nel DMS il protocollo si cerca solo per codici come 195-137 o 195-137-4');
  const verso = String(direzione).toLowerCase();
  if (verso && verso !== 'entrata' && verso !== 'uscita') throw new ErroreGestionali('direzione: entrata o uscita');
  const filtroVerso = verso ? `\n  AND c.ClassName LIKE '%IN ${verso === 'entrata' ? 'ENTRATA' : 'USCITA'}%'` : '';
  const r = await leggi(dms(), `SELECT
  CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'entrata' ELSE 'uscita' END AS direzione,
  LTRIM(RTRIM(i.varchar_35)) AS protocollo, i.datetime_01 AS data, CAST(i.Title AS nvarchar(400)) AS oggetto,
  LTRIM(RTRIM(i.varchar_16)) AS azienda, d.FileName AS nome_file, d.FileSize AS byte, o.IdObject AS id_documento
${daDove(`
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}
  AND ${condizioneCodici([cod])}${filtroVerso}
ORDER BY i.datetime_01 DESC, o.IdObject, d.FileName`, {}, quante(max));
  return { codice: cod, protocollo: r.righe, troncato: r.troncato };
}

// ── clienti e fornitori (Alyante, CG16 + CG44) ────────────────────────────
// CG44_TIPOCF: 0 e 1. Dedotto dai numeri del 23/12/2026 (2.208 righe di tipo 0, 13.170 di tipo 1: i
// fornitori di un'impresa edile sono molti piu' dei clienti): 0 = cliente, 1 = fornitore. Da confermare
// con chi usa Alyante; se fosse il contrario basta scambiare le due etichette qui sotto.
const RUOLO_SQL = `CASE WHEN EXISTS (SELECT 1 FROM CG44_CLIFOR x WHERE x.CG44_CODICE_CG16 = g.CG16_CODICE AND x.CG44_TIPOCF = 1) THEN 1 ELSE 0 END AS fornitore,
  CASE WHEN EXISTS (SELECT 1 FROM CG44_CLIFOR x WHERE x.CG44_CODICE_CG16 = g.CG16_CODICE AND x.CG44_TIPOCF = 0) THEN 1 ELSE 0 END AS cliente`;

const COLONNE_ANAGRAFICA = `g.CG16_CODICE AS codice, RTRIM(g.CG16_RAGSOANAG) AS ragione_sociale, RTRIM(g.CG16_PARTIVA) AS partita_iva,
  RTRIM(g.CG16_CODFISCALE) AS codice_fiscale, RTRIM(g.CG16_INDIRIZZO) AS indirizzo, RTRIM(g.CG16_CAP) AS cap,
  RTRIM(g.CG16_CITTA) AS citta, RTRIM(g.CG16_PROV) AS provincia, RTRIM(g.CG16_INDEMAIL) AS email,
  RTRIM(g.CG16_EMAIL_PEC) AS pec, RTRIM(g.CG16_TEL1NUM) AS telefono, RTRIM(g.CG16_INDWEB) AS sito,
  ${RUOLO_SQL}`;

/**
 * Clienti e fornitori. Con `piva` cerca per partita IVA (esatta); con `cerca` per ragione sociale,
 * partita IVA o codice fiscale (parte del testo). `ruolo` = cliente | fornitore restringe.
 */
export async function anagrafiche({ piva = '', cerca = '', ruolo = '', max } = {}) {
  const filtri = [];
  const parametri = {};
  if (String(piva).trim()) {
    filtri.push('RTRIM(g.CG16_PARTIVA) = @piva');
    parametri.piva = partitaIva(piva);
  } else if (String(cerca).trim()) {
    filtri.push('(g.CG16_RAGSOANAG LIKE @cerca OR g.CG16_PARTIVA LIKE @cerca OR g.CG16_CODFISCALE LIKE @cerca)');
    parametri.cerca = perLike(cerca);
  } else {
    throw new ErroreGestionali('indicare la partita IVA (piva) o un testo da cercare (cerca)');
  }
  const r0 = String(ruolo).toLowerCase();
  if (r0 && r0 !== 'cliente' && r0 !== 'fornitore') throw new ErroreGestionali('ruolo: cliente o fornitore');
  if (r0) filtri.push(`EXISTS (SELECT 1 FROM CG44_CLIFOR x WHERE x.CG44_CODICE_CG16 = g.CG16_CODICE AND x.CG44_TIPOCF = ${r0 === 'fornitore' ? 1 : 0})`);
  const r = await leggi(alyante(), `SELECT ${COLONNE_ANAGRAFICA}
FROM CG16_ANAGGEN g
WHERE ${filtri.join(' AND ')}
ORDER BY g.CG16_RAGSOANAG`, parametri, quante(max, 200));
  return {
    anagrafiche: r.righe.map((a) => ({ ...a, cliente: Boolean(Number(a.cliente)), fornitore: Boolean(Number(a.fornitore)) })),
    troncato: r.troncato,
  };
}
