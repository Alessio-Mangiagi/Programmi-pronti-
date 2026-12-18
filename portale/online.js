// "><(((º> sabusabu <º)))><"
// Portale → programmi ONLINE (Vercel): un accesso solo anche fuori dalla rete dell'ufficio.
//
// Decisione dell'utente del 18/12/2026: "tutto deve partire dal portale e le credenziali devono
// funzionare ovunque". Il problema: il Portale gira nella rete dell'ufficio e i programmi pubblicati su
// Vercel (Confronto Documenti online, Copilota, DDT e Magazzino cloud) non lo raggiungono, quindi non
// possono chiedergli "/api/verifica-password" come fanno SkyTower e InCampo. Qui il verso si capovolge:
// è il Portale che va da loro, e loro si fidano di quello che il Portale ha FIRMATO.
//
// Due cose, tutte e due firmate con la chiave privata del Portale (Ed25519):
//   1. BIGLIETTO d'ingresso. Chi è entrato nel Portale apre il programma online già entrato: il Portale
//      lo manda a <programma>/accesso/portale?b=<busta> con un biglietto che vale 60 secondi, per quel
//      programma soltanto. Rotta GET /api/online/apri/<id> in server.js.
//   2. COPIA DEGLI UTENTI. Il Portale spedisce a ogni programma online l'elenco di chi può usarlo, con
//      l'impronta scrypt della password (mai la password): POST <programma>/api/portale/utenti. Così la
//      persona entra anche direttamente dal programma online con username (o email) e password del
//      Portale, anche a Portale spento. Parte all'avvio, a ogni modifica di utenti.json (password,
//      abilitazioni, disattivazioni) e ogni 15 minuti.
//
// I programmi online hanno solo la chiave PUBBLICA (variabile PORTALE_CHIAVE_PUBBLICA su Vercel): con
// quella verificano, non possono firmare. Se uno di loro viene violato non può fabbricare biglietti per
// gli altri, come invece potrebbe con un segreto condiviso.
//
// Il formato è descritto in shared/suite/CONTRATTI.md § "Programmi online". Questo file non dipende da
// server.js (che gli passa utenti e regole) e non ha dipendenze: si prova da solo (online.test.js).
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Programmi del registro APPS che hanno una versione online, e dove sta. Si cambia o si spegne senza
// toccare il codice con data/online.json:  { "programmi": { "ddt": { "url": "https://..." }, "logbook": false } }
// PORTALE_ONLINE=off spegne tutto (niente biglietti, niente copie).
const PREDEFINITI = {
  confronta: { url: 'https://confronto-documenti.vercel.app' },
  logbook: { url: 'https://copilota-cosedil.vercel.app' },
  ddt: { url: 'https://ddt-magazzino-cloud.vercel.app' },
};

const VERSIONE = 'v1';
const BIGLIETTO_S = 60;          // un biglietto serve a un clic: chi lo trova dopo un minuto non ci fa niente
const ELENCO_S = 10 * 60;        // tempo per consegnare l'elenco (rete lenta, funzione che si sveglia)
const OGNI_MS = 15 * 60 * 1000;  // copia periodica: copre una consegna fallita o un programma ripubblicato
const ATTESA_MS = 3000;          // dopo una modifica agli utenti si aspetta: dieci modifiche, una consegna
const INVIO_TIMEOUT_MS = 20000;

const b64 = (buf) => Buffer.from(buf).toString('base64url');

/** Programmi online attivi: { id: { url } }. Legge data/online.json sopra i predefiniti. */
function programmi(dataDir, env = process.env) {
  if (String(env.PORTALE_ONLINE || '').trim().toLowerCase() === 'off') return {};
  let daFile = {};
  try { daFile = JSON.parse(fs.readFileSync(path.join(dataDir, 'online.json'), 'utf8')).programmi || {}; } catch { /* niente file: predefiniti */ }
  const out = {};
  for (const [id, voce] of Object.entries({ ...PREDEFINITI, ...daFile })) {   // false nel file = spento
    const url = voce && typeof voce.url === 'string' ? voce.url.trim().replace(/\/+$/, '') : '';
    // Solo https: l'elenco porta le impronte delle password e non deve mai viaggiare in chiaro.
    // http://localhost resta ammesso per le prove sul PC.
    if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) out[id] = { url };
  }
  return out;
}

/**
 * Chiave del Portale: la legge da data/online-chiave.pem o la crea al primo uso.
 * Ritorna { privata (KeyObject), pubblica (i 32 byte della chiave pubblica in base64url: è il valore da
 * mettere in PORTALE_CHIAVE_PUBBLICA nei programmi online) }.
 * Il file non va in git né in una copia condivisa: chi lo ha può entrare in ogni programma online come
 * chiunque. Se si perde o si teme sia uscito: cancellarlo, riavviare il Portale e aggiornare la
 * variabile nei programmi online (i biglietti e gli elenchi firmati con la vecchia non valgono più).
 */
function chiave(dataDir) {
  const file = path.join(dataDir, 'online-chiave.pem');
  let privata;
  try {
    privata = crypto.createPrivateKey(fs.readFileSync(file, 'utf8'));
  } catch {
    privata = crypto.generateKeyPairSync('ed25519').privateKey;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, privata.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  // la chiave pubblica "nuda": gli ultimi 32 byte della forma SPKI di una chiave Ed25519
  const spki = crypto.createPublicKey(privata).export({ type: 'spki', format: 'der' });
  return { privata, pubblica: b64(spki.subarray(spki.length - 32)) };
}

/** Busta firmata: "v1.<contenuto in base64url>.<firma in base64url>". La firma copre "v1.<contenuto>". */
function firma(contenuto, privata) {
  const corpo = `${VERSIONE}.${b64(JSON.stringify(contenuto))}`;
  return `${corpo}.${b64(crypto.sign(null, Buffer.from(corpo), privata))}`;
}

/**
 * Verifica di una busta, come la devono fare i programmi online (qui serve ai test e fa da riferimento
 * per le tre versioni: Python in confronto-documenti-web, TypeScript in ddt-magazzino-cloud e Logbook).
 * Ritorna il contenuto, oppure null se: forma sbagliata, firma non valida, tipo o programma diversi da
 * quelli attesi, scaduta, o datata nel futuro di oltre un minuto (orologi sfasati).
 */
function verifica(busta, pubblica, { tipo, aud, ora = Date.now() } = {}) {
  const parti = String(busta || '').split('.');
  if (parti.length !== 3 || parti[0] !== VERSIONE) return null;
  let contenuto;
  try {
    const grezza = Buffer.from(String(pubblica || ''), 'base64url');
    if (grezza.length !== 32) return null;
    // intestazione SPKI fissa delle chiavi Ed25519 + i 32 byte
    const chiavePubblica = crypto.createPublicKey({
      key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), grezza]), format: 'der', type: 'spki',
    });
    if (!crypto.verify(null, Buffer.from(`${parti[0]}.${parti[1]}`), chiavePubblica, Buffer.from(parti[2], 'base64url'))) return null;
    contenuto = JSON.parse(Buffer.from(parti[1], 'base64url').toString('utf8'));
  } catch { return null; }
  const adesso = Math.floor(ora / 1000);
  if (!contenuto || contenuto.tipo !== tipo || contenuto.aud !== aud) return null;
  if (!(contenuto.exp > adesso) || !(contenuto.iat <= adesso + 60)) return null;
  return contenuto;
}

/**
 * Biglietto d'ingresso per `utente` nel programma `appId`.
 * utente = { username, nome, email, admin, proprietario }: quello che il programma deve sapere per
 * aprire la sessione giusta. jti = numero del biglietto: il programma lo accetta una volta sola.
 */
function biglietto(appId, utente, privata, ora = Date.now()) {
  const iat = Math.floor(ora / 1000);
  return firma({
    tipo: 'biglietto', aud: appId, iat, exp: iat + BIGLIETTO_S, jti: crypto.randomBytes(12).toString('hex'),
    sub: utente.username, nome: utente.nome || utente.username, email: utente.email || '',
    admin: !!utente.admin, proprietario: !!utente.proprietario,
  }, privata);
}

/**
 * Elenco firmato degli utenti di `appId`.
 * utenti = [{ username, nome, email, admin, proprietario, salt, hash }] già filtrati da chi chiama
 * (solo attivi, abilitati al programma, con la password già scelta).
 * serie = istante della firma in millisecondi: il programma tiene l'elenco con la serie più alta e
 * rifiuta quelli più vecchi, così un elenco di ieri intercettato non rimette dentro chi è stato tolto.
 * L'impronta è quella di utenti.json: scrypt(password, salt) a 64 byte, in esadecimale (hashPw in server.js).
 */
function elencoUtenti(appId, utenti, privata, ora = Date.now()) {
  const iat = Math.floor(ora / 1000);
  return firma({
    tipo: 'utenti', aud: appId, iat, exp: iat + ELENCO_S, serie: ora,
    utenti: utenti.map((u) => ({
      username: u.username, nome: u.nome || u.username, email: u.email || '',
      admin: !!u.admin, proprietario: !!u.proprietario, salt: u.salt, hash: u.hash,
    })),
  }, privata);
}

/** Indirizzo a cui mandare il browser con il biglietto. */
function indirizzoIngresso(url, busta) {
  return `${url}/accesso/portale?b=${encodeURIComponent(busta)}`;
}

/** Consegna un elenco al programma online. Ritorna { ok, utenti?, errore? }: non solleva mai. */
async function consegna(url, busta, fetchFn = fetch) {
  try {
    const r = await fetchFn(`${url}/api/portale/utenti`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ busta }),
      signal: AbortSignal.timeout(INVIO_TIMEOUT_MS),
    });
    let dati = {};
    try { dati = await r.json(); } catch { /* risposta non JSON: vale lo status */ }
    if (r.ok && dati.ok) return { ok: true, utenti: Number(dati.utenti) || 0 };
    return { ok: false, errore: String(dati.error || dati.errore || `risposta ${r.status}`).slice(0, 200) };
  } catch (e) {
    return { ok: false, errore: String((e && e.message) || e).slice(0, 200) };
  }
}

/**
 * Chi tiene allineati i programmi online.
 *   dataDir       cartella dei dati del Portale (chiave, online.json, online-stato.json)
 *   utentiPer(id) gli utenti da mandare al programma `id` (li filtra server.js con le sue regole)
 *   nomeDi(id)    nome del programma, per i messaggi
 *   log(testo)    dove scrivere cosa succede
 * Ritorna { programma(), adesso(), stato(), avvia() }:
 *   programma()  da chiamare dopo ogni modifica agli utenti: una consegna fra pochi secondi;
 *   adesso()     consegna subito a tutti e ritorna gli esiti (pulsante «Sincronizza ora»);
 *   stato()      per ogni programma: url e ultimo esito (data/online-stato.json);
 *   avvia()      prima consegna e poi una ogni 15 minuti.
 */
function creaSincronizzatore({ dataDir, utentiPer, nomeDi = (id) => id, log = () => {}, fetchFn = fetch }) {
  const fileStato = path.join(dataDir, 'online-stato.json');
  let timer = null;
  let inCorso = null;

  const leggiStato = () => { try { return JSON.parse(fs.readFileSync(fileStato, 'utf8')); } catch { return {}; } };

  async function adesso() {
    if (inCorso) return inCorso;                       // una consegna alla volta: la seconda aspetta la prima
    inCorso = (async () => {
      const attivi = programmi(dataDir);
      const { privata } = chiave(dataDir);
      const esiti = leggiStato();
      await Promise.all(Object.entries(attivi).map(async ([id, { url }]) => {
        const utenti = utentiPer(id);
        const esito = await consegna(url, elencoUtenti(id, utenti, privata), fetchFn);
        const prima = esiti[id] || {};
        esiti[id] = { ts: new Date().toISOString(), ok: esito.ok, utenti: utenti.length, errore: esito.errore || '',
          ultimoBuono: esito.ok ? new Date().toISOString() : (prima.ultimoBuono || '') };
        // nel log solo i cambi di stato: una riga ogni 15 minuti per programma sarebbe rumore
        if (esito.ok !== prima.ok || (esito.errore || '') !== (prima.errore || '')) {
          log(esito.ok ? `  [ONLINE] ${nomeDi(id)}: ${utenti.length} utenti copiati su ${url}`
            : `  [ONLINE] ${nomeDi(id)}: copia degli utenti non riuscita (${esito.errore})`);
        }
      }));
      try { fs.writeFileSync(fileStato, JSON.stringify(esiti, null, 2)); } catch { /* disco pieno: resta lo stato di prima */ }
      return esiti;
    })().finally(() => { inCorso = null; });
    return inCorso;
  }

  function programma() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; adesso().catch(() => {}); }, ATTESA_MS);
    if (timer.unref) timer.unref();
  }

  function stato() {
    const esiti = leggiStato();
    return Object.entries(programmi(dataDir)).map(([id, { url }]) => ({ id, nome: nomeDi(id), url, ...(esiti[id] || {}) }));
  }

  function avvia() {
    programma();
    setInterval(() => { adesso().catch(() => {}); }, OGNI_MS).unref();
  }

  return { programma, adesso, stato, avvia };
}

module.exports = {
  PREDEFINITI, BIGLIETTO_S, ELENCO_S,
  programmi, chiave, firma, verifica, biglietto, elencoUtenti, indirizzoIngresso, consegna, creaSincronizzatore,
};
