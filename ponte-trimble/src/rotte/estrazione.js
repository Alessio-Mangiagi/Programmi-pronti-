// "><(((º> sabusabu <º)))><"
// API della pagina «Estrazione SQL» (public/estrazione.html), richiesta dell'utente del 18/12/2026:
// "un'interfaccia che mi faccia scrivere le query in caso di estrazione specifica e che mi faccia
// caricare sempre su Trimble".
//
//   scrivi la query -> POST /api/estrazione/esegui       risultato in tabella (prime 500 righe)
//   salvala         -> GET/POST/DELETE /api/estrazione/query   query con un nome, da riusare
//   caricala        -> POST /api/estrazione/carica       il risultato diventa un file xlsx/csv/json
//                                                        e va su Trimble Viewpoint o su SkyTower
//   o scaricala     -> POST /api/estrazione/file         lo stesso file, nel browser
//   viste           -> GET  /api/estrazione/viste        query pronte per ogni progetto Viewpoint (src/viste.js)
//   schema          -> GET  /api/estrazione/schema       tabelle e moduli spiegati (src/schema.js, pagina schema.html)
//                      GET  /api/estrazione/schema/colonne   colonne di una tabella
//
// Il database resta SOLO IN LETTURA: le query passano da controllaQuery ed esegui di
// src/sorgenti/sql.js (solo SELECT/WITH, transazione sempre annullata). Come il resto del Ponte
// la usa solo il proprietario della suite (puoUsareSql di src/rotte/travaso.js).
// Destinazioni: quelle del trasferimento (src/destinazioni/index.js), scelte con "sistema":
// 'vfp' = Viewpoint For Projects di Trimble (predefinita, come all'inizio) o 'skytower' (aggiunta il
// 18/12/2026 per provare le estrazioni anche su SkyTower). Un documento con lo stesso nome nella
// stessa cartella diventa una nuova revisione, in tutte e due.
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { ErroreRichiesta } from './errori.js';
// chiE: username + nome + email del portale. Fino al 28/12/2026 qui si passava il solo username e
// SkyTower non trovava l'utente (502 "Nessun utente SkyTower ... a cui attribuire l'azione").
import { puoUsareSql, chiE } from './travaso.js';
import { motivoSql, eseguiQueryUtente, controllaQuery, conDatabase, databaseScelto } from '../sorgenti/sql.js';
import { SISTEMI, sistema as prendiSistema } from '../destinazioni/index.js';
import { rendi } from '../pipeline/rendi.js';
import { log } from '../log.js';
import * as clientVfp from '../trimble/vfp.js';
import { elencoViste } from '../viste.js';
import { schemaDatabase, elencoColonne } from '../schema.js';

export const rotteEstrazione = express.Router();

/** Formati del file prodotto: quelli generici di src/pipeline/rendi.js. */
const FORMATI = ['xlsx', 'csv', 'json'];
/** Righe mostrate nella pagina: il file caricato le ha tutte (fino a TRAVASO_SQL_MAX_RIGHE). */
const RIGHE_ANTEPRIMA = 500;
/** Query salvate al massimo: e' un quaderno personale, non un archivio. */
const MAX_SALVATE = 200;

/** La query dell'utente sul database chiesto ({database}; vuoto = il predefinito, fuori elenco = 400). */
const interroga = (req, limite) => conDatabase(req.body?.database, () => eseguiQueryUtente(req.body?.query, limite));

const daRichiesta = (e) => (e instanceof RangeError ? new ErroreRichiesta(e.message) : e);

/** Proprietario della suite e database configurato; altrimenti 403/503 con il motivo. */
function pronto(req) {
  if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato: l\'estrazione SQL è riservata al proprietario della suite', 403);
  const motivo = motivoSql({ file: false });     // l'estrazione non apre file: la cartella non serve
  if (motivo) throw new ErroreRichiesta('Database SQL non disponibile: ' + motivo, 503);
}

/**
 * La destinazione scelta ('vfp' se non indicata), pronta all'uso. 400 se il nome non esiste,
 * 503 se mancano le credenziali (Viewpoint). Che SkyTower sia acceso lo dice la chiamata stessa.
 */
function destinazioneDa(nome) {
  let s;
  try { s = prendiSistema(String(nome || 'vfp')); } catch (e) { throw new ErroreRichiesta(e.message); }
  const motivo = s.motivo();
  if (motivo) throw new ErroreRichiesta(`${s.nome} non è collegato: ${motivo}`, 503);
  return s;
}
/** Come si chiama, in quella destinazione, il livello che contiene le cartelle. */
const progettoDi = (sistema) => (sistema === 'skytower' ? 'commessa' : 'progetto');

/** Nome del file, pulito: niente percorsi, niente caratteri che Windows o Viewpoint rifiutano. */
function nomeFile(nome, formato) {
  const base = String(nome || '').replace(/\.(xlsx|csv|json)$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)
    || 'estrazione-' + new Date().toISOString().slice(0, 10);
  return base + '.' + formato;
}

/** Dal risultato della query al file: una colonna del foglio per ogni colonna della query. */
function fileDa(risultato, formato, query, database = '') {
  if (!FORMATI.includes(formato)) throw new RangeError('formato non valido: ' + formato + ' (validi: ' + FORMATI.join(', ') + ')');
  const colonne = risultato.colonne.map((c) => ({
    chiave: c, titolo: c,
    tipo: risultato.righe.some((r) => typeof r[c] === 'string' && r[c].length > 20) ? 'testo' : 'valore',
  }));
  return rendi(formato, {
    colonne, record: risultato.righe,
    intestazione: { Estratto: new Date().toLocaleString('it-IT'), ...(database ? { Database: database } : {}), Righe: risultato.righe.length, Query: query.slice(0, 2000) },
    meta: { origine: 'estrazione-sql', righe: risultato.righe.length, troncato: risultato.troncato },
  });
}

// ── viste per progetto ────────────────────────────────────────────────────
// Menu «Viste per progetto»: progetti Viewpoint (ricalcolati, cosi' i nuovi compaiono da soli) con le
// query pronte di anagrafica, documenti Alyante e protocollo DMS. ?rifai=1 rilegge subito Viewpoint.
rotteEstrazione.get('/estrazione/viste', async (req, res, next) => {
  try {
    pronto(req);
    if (!clientVfp.vfpConfigurato()) throw new ErroreRichiesta('Viewpoint non è collegato: ' + clientVfp.motivoVfp(), 503);
    res.json(await elencoViste(clientVfp, { rifai: req.query.rifai === '1' }));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ── schema dei database (pagina schema.html) ─────────────────────────────
// ?database= uno di TRAVASO_SQL_DATABASE (vuoto = il predefinito); ?rifai=1 rilegge subito.
rotteEstrazione.get('/estrazione/schema', async (req, res, next) => {
  try {
    pronto(req);
    const database = databaseScelto(String(req.query.database || ''));
    res.json(await schemaDatabase(database, { rifai: req.query.rifai === '1' }));
  } catch (e) {
    next(daRichiesta(e));
  }
});

rotteEstrazione.get('/estrazione/schema/colonne', async (req, res, next) => {
  try {
    pronto(req);
    const database = databaseScelto(String(req.query.database || ''));
    res.json(await elencoColonne(database, String(req.query.tabella || '')));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ── query salvate ─────────────────────────────────────────────────────────
const fileSalvate = () => path.join(CONFIG.cartellaDati, 'estrazioni-sql.json');
function leggiSalvate() {
  try { return JSON.parse(fs.readFileSync(fileSalvate(), 'utf8')); } catch { return []; }
}
function scriviSalvate(elenco) {
  fs.mkdirSync(path.dirname(fileSalvate()), { recursive: true });
  fs.writeFileSync(fileSalvate() + '.tmp', JSON.stringify(elenco, null, 2));
  fs.renameSync(fileSalvate() + '.tmp', fileSalvate());
}

rotteEstrazione.get('/estrazione/query', (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato', 403);
    res.json({ query: leggiSalvate() });
  } catch (e) {
    next(e);
  }
});

// {id?, nome, query, database?, formato?, destinazione?: {sistema?, tipo, id, sotto?, etichetta?}} -> salvata (stesso id = aggiornata). Si salva solo una
// query che passa il controllo di sola lettura: nel quaderno non entra niente che non si potrebbe eseguire.
rotteEstrazione.post('/estrazione/query', (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato', 403);
    const nome = String(req.body?.nome || '').trim().slice(0, 120);
    if (!nome) throw new RangeError('dare un nome alla query');
    const query = controllaQuery(req.body?.query);
    const formato = FORMATI.includes(req.body?.formato) ? req.body.formato : 'xlsx';
    // la cartella dell'ultima volta si ricorda solo se e' fatta bene per la sua destinazione
    // (Viewpoint: uuid; SkyTower: codice commessa o "CODICE|uuid")
    const d = req.body?.destinazione;
    const sistemaD = d && Object.hasOwn(SISTEMI, String(d.sistema || 'vfp')) ? String(d.sistema || 'vfp') : null;
    const destinazione = sistemaD && SISTEMI[sistemaD].valida(d.tipo, d.id)
      ? { sistema: sistemaD, tipo: d.tipo, id: String(d.id), sotto: String(d.sotto || '').slice(0, 300), etichetta: String(d.etichetta || '').slice(0, 300) } : null;
    const elenco = leggiSalvate();
    const id = String(req.body?.id || '') || crypto.randomUUID();
    const database = databaseScelto(req.body?.database);     // si salva solo un database ammesso
    const voce = { id, nome, query, database, formato, destinazione, aggiornata: new Date().toISOString(), da: req.cosedil?.username ?? null };
    const i = elenco.findIndex((q) => q.id === id);
    if (i >= 0) elenco[i] = voce; else {
      if (elenco.length >= MAX_SALVATE) throw new RangeError('troppe query salvate: eliminarne qualcuna');
      elenco.push(voce);
    }
    scriviSalvate(elenco);
    res.json({ salvata: voce });
  } catch (e) {
    next(daRichiesta(e));
  }
});

rotteEstrazione.delete('/estrazione/query/:id', (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato', 403);
    const elenco = leggiSalvate();
    const resto = elenco.filter((q) => q.id !== req.params.id);
    if (resto.length === elenco.length) throw new ErroreRichiesta('query non trovata', 404);
    scriviSalvate(resto);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// ── esegui, scarica, carica su Trimble ────────────────────────────────────

// {query, database?} -> colonne e prime 500 righe (il file avra' tutte quelle fino a TRAVASO_SQL_MAX_RIGHE)
rotteEstrazione.post('/estrazione/esegui', async (req, res, next) => {
  try {
    pronto(req);
    const r = await interroga(req, RIGHE_ANTEPRIMA);
    res.json({ colonne: r.colonne, righe: r.righe, altre: r.troncato, mostrate: r.righe.length });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {query, formato, nome} -> il file, scaricato nel browser (per controllarlo prima di caricarlo)
rotteEstrazione.post('/estrazione/file', async (req, res, next) => {
  try {
    pronto(req);
    const formato = String(req.body?.formato || 'xlsx');
    const r = await interroga(req);
    const f = fileDa(r, formato, String(req.body.query), databaseScelto(req.body?.database));
    const nome = nomeFile(req.body?.nome, formato);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(nome) + '"; filename*=UTF-8\'\'' + encodeURIComponent(nome));
    res.setHeader('Cache-Control', 'no-store');
    res.send(f.contenuto);
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {query, formato, nome, sistema?: vfp|skytower, tipo: progetto|cartella, id, sotto?} -> il file nella
// destinazione: documento nuovo, o nuova revisione se nella cartella c'e' gia' un documento con quel nome.
// "progetto" in SkyTower e' la commessa (id = codice commessa); dentro serve sempre una cartella.
rotteEstrazione.post('/estrazione/carica', async (req, res, next) => {
  try {
    pronto(req);
    const nomeSistema = String(req.body?.sistema || 'vfp');
    const s = destinazioneDa(nomeSistema);
    const tipo = String(req.body?.tipo || '');
    const id = String(req.body?.id || '').trim();
    const sotto = String(req.body?.sotto || '').trim().slice(0, 300);
    const livello = progettoDi(nomeSistema);
    if (!s.valida(tipo, id)) throw new RangeError(`scegliere ${livello === 'commessa' ? 'una commessa' : 'un progetto'} o una cartella di ${s.nome}`);
    if (tipo === 'progetto' && !sotto) throw new RangeError(`dentro ${livello === 'commessa' ? 'una commessa' : 'un progetto'} serve il nome di una cartella`);
    const formato = String(req.body?.formato || 'xlsx');
    const query = String(req.body?.query || '');
    const r = await interroga(req);
    if (!r.righe.length) throw new RangeError('la query non restituisce righe: niente da caricare');
    const f = fileDa(r, formato, query, databaseScelto(req.body?.database));
    const nome = nomeFile(req.body?.nome, formato);
    const client = s.per(chiE(req));
    const cartellaId = sotto ? await client.cartellaPerPercorso(tipo, id, sotto) : id;
    if (f.contenuto.length > s.maxFileByte()) throw new RangeError(`il file supera il peso che ${s.nome} accetta`);
    const esito = await client.caricaDocumento({
      cartellaId, nomeFile: nome, contenuto: f.contenuto, note: 'Estrazione SQL dal Ponte Trimble', seEsiste: 'revisione',
    });
    log.info('estrazione SQL caricata', { sistema: nomeSistema, utente: req.cosedil?.username ?? null, nome, righe: r.righe.length, esito: esito.esito });
    res.status(201).json({ sistema: nomeSistema, esito: esito.esito, documento: esito.documento, file: { nome, byte: f.contenuto.length }, righe: r.righe.length, troncato: r.troncato });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ?sistema=&tipo=&id= -> un livello della destinazione (Viewpoint: aziende > sedi > progetti > cartelle;
// SkyTower: commesse > cartelle), per scegliere dove caricare. Come /api/travaso/cartelle ma senza
// bisogno della cartella di partenza del trasferimento.
rotteEstrazione.get('/estrazione/cartelle', async (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato', 403);
    const s = destinazioneDa(req.query.sistema);
    res.json(await s.per(chiE(req)).sfoglia(String(req.query.tipo || 'radice'), String(req.query.id || '')));
  } catch (e) {
    next(daRichiesta(e));
  }
});
