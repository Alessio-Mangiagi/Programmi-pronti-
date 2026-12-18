// "><(((º> sabusabu <º)))><"
// API della pagina «Estrazione SQL» (public/estrazione.html), richiesta dell'utente del 18/12/2026:
// "un'interfaccia che mi faccia scrivere le query in caso di estrazione specifica e che mi faccia
// caricare sempre su Trimble".
//
//   scrivi la query -> POST /api/estrazione/esegui       risultato in tabella (prime 500 righe)
//   salvala         -> GET/POST/DELETE /api/estrazione/query   query con un nome, da riusare
//   caricala        -> POST /api/estrazione/carica       il risultato diventa un file xlsx/csv/json
//                                                        e va SEMPRE su Trimble (Viewpoint For Projects)
//   o scaricala     -> POST /api/estrazione/file         lo stesso file, nel browser
//
// Il database resta SOLO IN LETTURA: le query passano da controllaQuery ed esegui di
// src/sorgenti/sql.js (solo SELECT/WITH, transazione sempre annullata). Come il resto del Ponte
// la usa solo il proprietario della suite (puoUsareSql di src/rotte/travaso.js).
// La destinazione e' una sola, per scelta: Viewpoint For Projects di Trimble (src/destinazioni,
// voce 'vfp'). Un documento con lo stesso nome nella stessa cartella diventa una nuova revisione.
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { ErroreRichiesta } from './errori.js';
import { puoUsareSql } from './travaso.js';
import { motivoSql, eseguiQueryUtente, controllaQuery } from '../sorgenti/sql.js';
import { sistema as prendiSistema } from '../destinazioni/index.js';
import { rendi } from '../pipeline/rendi.js';
import { log } from '../log.js';

export const rotteEstrazione = express.Router();

/** Formati del file prodotto: quelli generici di src/pipeline/rendi.js. */
const FORMATI = ['xlsx', 'csv', 'json'];
/** Righe mostrate nella pagina: il file caricato le ha tutte (fino a TRAVASO_SQL_MAX_RIGHE). */
const RIGHE_ANTEPRIMA = 500;
/** Query salvate al massimo: e' un quaderno personale, non un archivio. */
const MAX_SALVATE = 200;

const daRichiesta = (e) => (e instanceof RangeError ? new ErroreRichiesta(e.message) : e);

/** Proprietario della suite e database configurato; altrimenti 403/503 con il motivo. */
function pronto(req) {
  if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato: l\'estrazione SQL è riservata al proprietario della suite', 403);
  const motivo = motivoSql();
  if (motivo) throw new ErroreRichiesta('Database SQL non disponibile: ' + motivo, 503);
}

/** Trimble (Viewpoint For Projects) pronto; 503 se mancano le credenziali. */
function trimble() {
  const s = prendiSistema('vfp');
  const motivo = s.motivo();
  if (motivo) throw new ErroreRichiesta('Trimble Viewpoint non è collegato: ' + motivo, 503);
  return s;
}

/** Nome del file, pulito: niente percorsi, niente caratteri che Windows o Viewpoint rifiutano. */
function nomeFile(nome, formato) {
  const base = String(nome || '').replace(/\.(xlsx|csv|json)$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)
    || 'estrazione-' + new Date().toISOString().slice(0, 10);
  return base + '.' + formato;
}

/** Dal risultato della query al file: una colonna del foglio per ogni colonna della query. */
function fileDa(risultato, formato, query) {
  if (!FORMATI.includes(formato)) throw new RangeError('formato non valido: ' + formato + ' (validi: ' + FORMATI.join(', ') + ')');
  const colonne = risultato.colonne.map((c) => ({
    chiave: c, titolo: c,
    tipo: risultato.righe.some((r) => typeof r[c] === 'string' && r[c].length > 20) ? 'testo' : 'valore',
  }));
  return rendi(formato, {
    colonne, record: risultato.righe,
    intestazione: { Estratto: new Date().toLocaleString('it-IT'), Righe: risultato.righe.length, Query: query.slice(0, 2000) },
    meta: { origine: 'estrazione-sql', righe: risultato.righe.length, troncato: risultato.troncato },
  });
}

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

// {id?, nome, query, formato?, destinazione?} -> salvata (stesso id = aggiornata). Si salva solo una
// query che passa il controllo di sola lettura: nel quaderno non entra niente che non si potrebbe eseguire.
rotteEstrazione.post('/estrazione/query', (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato', 403);
    const nome = String(req.body?.nome || '').trim().slice(0, 120);
    if (!nome) throw new RangeError('dare un nome alla query');
    const query = controllaQuery(req.body?.query);
    const formato = FORMATI.includes(req.body?.formato) ? req.body.formato : 'xlsx';
    const d = req.body?.destinazione;
    const destinazione = d && (d.tipo === 'progetto' || d.tipo === 'cartella') && /^[0-9a-f-]{36}$/i.test(String(d.id || ''))
      ? { tipo: d.tipo, id: String(d.id), sotto: String(d.sotto || '').slice(0, 300), etichetta: String(d.etichetta || '').slice(0, 300) } : null;
    const elenco = leggiSalvate();
    const id = String(req.body?.id || '') || crypto.randomUUID();
    const voce = { id, nome, query, formato, destinazione, aggiornata: new Date().toISOString(), da: req.cosedil?.username ?? null };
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

// {query} -> colonne e prime 500 righe (il file avra' tutte quelle fino a TRAVASO_SQL_MAX_RIGHE)
rotteEstrazione.post('/estrazione/esegui', async (req, res, next) => {
  try {
    pronto(req);
    const r = await eseguiQueryUtente(req.body?.query, RIGHE_ANTEPRIMA);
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
    const r = await eseguiQueryUtente(req.body?.query);
    const f = fileDa(r, formato, String(req.body.query));
    const nome = nomeFile(req.body?.nome, formato);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(nome) + '"; filename*=UTF-8\'\'' + encodeURIComponent(nome));
    res.setHeader('Cache-Control', 'no-store');
    res.send(f.contenuto);
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {query, formato, nome, tipo: progetto|cartella, id, sotto?} -> il file su Trimble Viewpoint:
// documento nuovo, o nuova revisione se nella cartella c'e' gia' un documento con quel nome.
rotteEstrazione.post('/estrazione/carica', async (req, res, next) => {
  try {
    pronto(req);
    const s = trimble();
    const tipo = String(req.body?.tipo || '');
    const id = String(req.body?.id || '').trim();
    const sotto = String(req.body?.sotto || '').trim().slice(0, 300);
    if (!s.valida(tipo, id)) throw new RangeError('scegliere un progetto o una cartella di Trimble Viewpoint');
    if (tipo === 'progetto' && !sotto) throw new RangeError('dentro un progetto serve il nome di una cartella');
    const formato = String(req.body?.formato || 'xlsx');
    const query = String(req.body?.query || '');
    const r = await eseguiQueryUtente(query);
    if (!r.righe.length) throw new RangeError('la query non restituisce righe: niente da caricare');
    const f = fileDa(r, formato, query);
    const nome = nomeFile(req.body?.nome, formato);
    const client = s.per({ utente: req.cosedil?.username });
    const cartellaId = sotto ? await client.cartellaPerPercorso(tipo, id, sotto) : id;
    if (f.contenuto.length > s.maxFileByte()) throw new RangeError('il file supera il peso che Viewpoint accetta');
    const esito = await client.caricaDocumento({
      cartellaId, nomeFile: nome, contenuto: f.contenuto, note: 'Estrazione SQL dal Ponte Trimble', seEsiste: 'revisione',
    });
    log.info('estrazione SQL caricata su Trimble', { utente: req.cosedil?.username ?? null, nome, righe: r.righe.length, esito: esito.esito });
    res.status(201).json({ esito: esito.esito, documento: esito.documento, file: { nome, byte: f.contenuto.length }, righe: r.righe.length, troncato: r.troncato });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ?tipo=&id= -> un livello di Trimble Viewpoint (aziende > sedi > progetti > cartelle), per scegliere
// dove caricare. Come /api/travaso/cartelle ma senza bisogno della cartella di partenza del trasferimento.
rotteEstrazione.get('/estrazione/cartelle', async (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato', 403);
    const s = trimble();
    res.json(await s.per({ utente: req.cosedil?.username }).sfoglia(String(req.query.tipo || 'radice'), String(req.query.id || '')));
  } catch (e) {
    next(daRichiesta(e));
  }
});
