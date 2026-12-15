// Collegamenti verso le altre app: i bottoni "Vai a" nella barra delle pagine.
// Due fonti, entrambe in .env:
//  - APP_COLLEGATE        app della suite, per id (skytower, portale, incampo, ...):
//                         nome e indirizzo li da' shared/suite, che sa di sottodomini e porte;
//  - APP_COLLEGATE_EXTRA  app fuori dal registro (quelle sviluppate ad hoc): "Nome|indirizzo; Nome|indirizzo".
import express from 'express';
import { createRequire } from 'node:module';
import { CONFIG } from '../config.js';

const require = createRequire(import.meta.url);
const suite = require('../../../shared/suite/suite_link.js');

export const rotteCollegamenti = express.Router();

const elenco = (testo, separatore) => String(testo || '').split(separatore).map((s) => s.trim()).filter(Boolean);

/**
 * @param {string} host  header Host della richiesta: un link a "localhost" deve seguire
 *                       l'host con cui il browser usa la suite, o il cookie del portale non lo segue
 */
export function collegamenti(host) {
  const voci = [];
  const scartati = [];

  for (const id of elenco(CONFIG.appCollegate, ',')) {
    const chiave = id.toLowerCase();
    if (chiave === 'trimble') continue;                       // e' questa app
    if (!suite.APP[chiave]) { scartati.push(id + ': app sconosciuta al registro della suite'); continue; }
    voci.push({ id: chiave, nome: suite.NOMI[chiave] || chiave, url: suite.urlPubblico(chiave, host) });
  }

  for (const voce of elenco(CONFIG.appCollegateExtra, ';')) {
    const taglio = voce.indexOf('|');
    const nome = taglio > 0 ? voce.slice(0, taglio).trim() : '';
    const indirizzo = taglio > 0 ? voce.slice(taglio + 1).trim() : '';
    let url = null;
    try { url = new URL(indirizzo); } catch { /* sotto finisce fra gli scartati */ }
    // solo http/https: un "javascript:" scritto in .env non deve diventare un link cliccabile
    if (!nome || !url || !['http:', 'https:'].includes(url.protocol)) { scartati.push(voce + ': serve "Nome|http(s)://indirizzo"'); continue; }
    voci.push({ id: null, nome, url: suite.conHostRichiesta(indirizzo, host) });
  }

  return { collegamenti: voci, scartati };
}

rotteCollegamenti.get('/collegamenti', (req, res) => res.json(collegamenti(req.headers.host)));
