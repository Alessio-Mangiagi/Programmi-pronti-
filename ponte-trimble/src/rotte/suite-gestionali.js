// "><(((º> sabusabu <º)))><"
// Rotte di suite /api/suite/gestionali/... : i dati del DMS e di Alyante per le altre app (23/12/2026).
// Contratto in shared/suite/CONTRATTI.md § 16; le query stanno in src/gestionali.js.
//
// Chi entra: SOLO un'altra app della suite, con il token di servizio (header X-Suite-Token, lo stesso di
// tutte le rotte /suite: shared/suite/suite_link.js). Queste rotte stanno PRIMA del gate SSO in server.js:
// il gate e la regola «il Ponte e' solo del proprietario» valgono per le persone che aprono le pagine,
// non per i programmi. Le persone non arrivano qui dal browser: senza token la risposta e' 401.
// Il token apre solo questo catalogo di letture pronte: niente SQL libero, niente trasferimenti verso
// Trimble, niente pagine del Ponte. Cosa mostrare e a chi lo decide l'app che chiede (i suoi permessi).
//
// Ogni richiesta va nel log del Ponte con l'utente per cui l'app chiede (X-Suite-Utente, se lo manda).
import { Router } from 'express';
import { createRequire } from 'node:module';
import { log } from '../log.js';
import * as gestionali from '../gestionali.js';

const require = createRequire(import.meta.url);

/** Il controllo del token: quello di suite_link (confronto a tempo costante); sostituibile nei test. */
let verificaToken = (valore) => {
  try { return require('../../../shared/suite/suite_link.js').verifica(valore); } catch { return false; }
};
/** Solo per i test. */
export function _usaVerificaToken(fn) { verificaToken = fn; }

export const PERCORSO_SUITE_GESTIONALI = '/api/suite/gestionali';

export const rotteSuiteGestionali = Router();

rotteSuiteGestionali.use((req, res, next) => {
  if (!verificaToken(String(req.headers['x-suite-token'] || ''))) {
    return res.status(401).json({ errore: 'token della suite mancante o errato' });
  }
  // nel log l'utente per cui chiede l'app (testo libero dell'app: tagliato e senza a-capo)
  const utente = String(req.headers['x-suite-utente'] || '').replace(/[\r\n]/g, ' ').slice(0, 80) || null;
  log.info('gestionali per un\'altra app: ' + req.method + ' ' + req.path, { utente });
  next();
});

/** Avvolge una funzione async: risposta JSON, errori con il loro stato. */
const rispondi = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    if (e instanceof gestionali.ErroreGestionali) {
      if (e.stato >= 500) log.avviso('gestionali: ' + req.method + ' ' + req.path + ' -> ' + e.stato + ': ' + e.message);
      return res.status(e.stato).json({ errore: e.message });
    }
    log.errore('gestionali: ' + req.method + ' ' + req.path + ': ' + e.message, { stack: e.stack });
    res.status(500).json({ errore: 'errore interno del Ponte' });
  }
};

const vero = (v) => ['1', 'true', 'si', 'sì', 'on'].includes(String(v ?? '').toLowerCase());

// GET /stato -> { alyante: {configurato, database, raggiungibile, motivo}, dms: {...}, dati: [...] }
rotteSuiteGestionali.get('/stato', rispondi(() => gestionali.stato()));

// GET /commesse?cerca=&aperte=1&max= -> { commesse: [...], troncato }
rotteSuiteGestionali.get('/commesse', rispondi((req) => gestionali.commesse({
  cerca: req.query.cerca, aperte: vero(req.query.aperte), max: req.query.max,
})));

// GET /commesse/:codice -> { codice, codice_suite, ditte: [...] }   (404 se Alyante non la conosce)
rotteSuiteGestionali.get('/commesse/:codice', rispondi((req) => gestionali.commessa(req.params.codice)));

// GET /commesse/:codice/documenti?tipo=&max= -> { codice, documenti: [...], troncato }
rotteSuiteGestionali.get('/commesse/:codice/documenti', rispondi((req) => gestionali.documenti(req.params.codice, {
  tipo: req.query.tipo, max: req.query.max,
})));

// GET /commesse/:codice/riepilogo -> { codice, tipi: [...] }
rotteSuiteGestionali.get('/commesse/:codice/riepilogo', rispondi((req) => gestionali.riepilogo(req.params.codice)));

// GET /commesse/:codice/protocollo?direzione=entrata|uscita&max= -> { codice, protocollo: [...], troncato }
rotteSuiteGestionali.get('/commesse/:codice/protocollo', rispondi((req) => gestionali.protocollo(req.params.codice, {
  direzione: req.query.direzione, max: req.query.max,
})));

// GET /anagrafiche?piva=|cerca=&ruolo=cliente|fornitore&max= -> { anagrafiche: [...], troncato }
rotteSuiteGestionali.get('/anagrafiche', rispondi((req) => gestionali.anagrafiche({
  piva: req.query.piva, cerca: req.query.cerca, ruolo: req.query.ruolo, max: req.query.max,
})));

rotteSuiteGestionali.use((req, res) => res.status(404).json({ errore: 'dato non disponibile: ' + req.method + ' ' + req.path }));
