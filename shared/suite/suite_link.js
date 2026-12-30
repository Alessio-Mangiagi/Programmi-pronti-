// "><(((º> sabusabu <º)))><"
/**
 * suite_link.js — le app Node della suite (Portale, Lettore DDT, Analista Dati,
 * Ponte Trimble) parlano con le altre come fa suite_link.py per quelle Python.
 *
 * Stesse regole: token di servizio (SUITE_TOKEN o shared/suite/.token, creato
 * alla prima lettura), header X-Suite-Token / X-Suite-Utente / X-Suite-Nome /
 * X-Suite-Email, chiave comune = codice commessa aziendale, registro commesse in
 * shared/suite/commesse.json, indirizzi dalle porte del portale (SUITE_URL_<APP>
 * per cambiarli, SUITE_DOMINIO per i link pubblici).
 *
 * Nessuna dipendenza: fetch nativo di Node 18+.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NOMI = {
  incampo: 'InCampo', skytower: 'SkyTower', magazzino: 'Magazzino Operativo',
  portale: 'Portale', ddt: 'Lettore DDT', scadenzario: 'Scadenzario',
  confronto: 'Confronto Documenti', verifica: 'Verifica Requisiti',
  analista: 'Analista Dati', trimble: 'Ponte Trimble', vfp: 'VFP Transfer',
  ocr: 'OCR Documenti',
};

// (sottodominio dietro Caddy, porta pubblica, API interna di default)
const APP = {
  incampo: ['incampo', 5190, 'http://127.0.0.1:5190/api'],
  skytower: ['skytower', 5195, 'http://127.0.0.1:8100'],
  magazzino: ['magazzino-operativo', 5200, 'http://127.0.0.1:5200/api'],
  portale: ['portale', 8080, 'http://127.0.0.1:8080/api'],
  ddt: ['lettore-ddt', 5050, 'http://127.0.0.1:5050/api'],
  scadenzario: ['scadenzario', 5180, 'http://127.0.0.1:5180/api'],
  confronto: ['confronto-documenti', 5001, 'http://127.0.0.1:5001'],
  verifica: ['verifica-requisiti', 5185, 'http://127.0.0.1:5185/api'],
  // 5170 dal 10/12/2026 (prima 5173, porta predefinita di Vite: collideva con i dev server sullo stesso PC)
  analista: ['analista-dati', 5170, 'http://127.0.0.1:5170/api'],
  trimble: ['ponte-trimble', 3011, 'http://127.0.0.1:3011/api'],
  vfp: ['vfp-transfer', 8770, 'http://127.0.0.1:8770/api'],
  // OCR per le altre app: POST /api/suite/ocr (CONTRATTI §13). 5179 = avvio di produzione (avvia.bat);
  // in sviluppo il backend sta sulla 3007: SUITE_URL_OCR=http://127.0.0.1:3007
  ocr: ['ocr-documenti', 5179, 'http://127.0.0.1:5179'],
};

// Percorso di salute di ogni app (senza token né sessione). Basta che risponda:
// anche un 401 dice che l'app è accesa.
const SALUTE = {
  incampo: '/healthz', skytower: '/health', magazzino: '/api/health', portale: '/api/verify',
  ddt: '/status', scadenzario: '/api/health', confronto: '/healthz', verifica: '/status',
  analista: '/api/health', trimble: '/api/salute', vfp: '/api/info',
  // /api/ping e non /api/health: quello dà 503 se manca il worker Python, e accendi() rilancerebbe un
  // OCR Documenti già acceso (avvia.bat libera la porta chiudendo l'istanza in corso)
  ocr: '/api/ping',
};

const HEADER_TOKEN = 'X-Suite-Token';
const HEADER_UTENTE = 'X-Suite-Utente';
const HEADER_NOME = 'X-Suite-Nome';
const HEADER_EMAIL = 'X-Suite-Email';
const HEADER_NOME_FILE = 'X-Suite-Nome-File';
const FILE_TOKEN = path.join(__dirname, '.token');
const FILE_COMMESSE = path.join(__dirname, 'commesse.json');
const STATI_COMMESSA = ['attiva', 'sospesa', 'chiusa'];

function urlApi(app) {
  const env = String(process.env['SUITE_URL_' + app.toUpperCase()] || '').trim();
  return (env || APP[app][2]).replace(/\/+$/, '');
}

/** True se il Magazzino si apre dentro il Lettore DDT (programma unico "DDT e Magazzino", 09/11/2026).
 *  MAGAZZINO_PROGRAMMA_UNICO=0 torna al Magazzino da solo, come in magazzino-operativo/config.py. */
function magazzinoDentroDdt() {
  const v = String(process.env.MAGAZZINO_PROGRAMMA_UNICO || '1').trim().toLowerCase();
  return !['0', 'off', 'no', 'false'].includes(v);
}

/** Indirizzo da mostrare all'utente (link "Apri in InCampo").
 *  Il Magazzino sta dentro il Lettore DDT a <ddt>/magazzino: la sua porta 5200 ascolta solo sulla macchina
 *  (CONTRATTI § 11, C1-C2), quindi i link "Apri nel Magazzino" di Analista, InCampo ecc. vanno lì.
 *  `host` = l'host con cui il browser sta usando la suite (header Host della richiesta): se c'è, prende il
 *  posto di "localhost" (vedi conHostRichiesta). Senza, resta localhost come prima. */
function urlPubblico(app, host) {
  const forzato = String(process.env['SUITE_URL_PUBBLICO_' + app.toUpperCase()] || '').trim();
  if (forzato) return conHostRichiesta(forzato.replace(/\/+$/, ''), host);
  if (app === 'magazzino' && magazzinoDentroDdt()) return urlPubblico('ddt', host) + '/magazzino';
  const dominio = String(process.env.SUITE_DOMINIO || '').trim();
  const [sotto, porta] = APP[app];
  return dominio ? `https://${sotto}.${dominio}` : conHostRichiesta(`http://localhost:${porta}`, host);
}

const HOST_LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/i;

/** Hostname pulito da un header Host ("127.0.0.1:8080" → "127.0.0.1", "[::1]:8080" → "[::1]"); '' se non
 *  è un nome/IP valido, così un header strano non finisce mai dentro un link. */
function hostDaRichiesta(hostHeader) {
  let h = String(hostHeader || '').trim().split(',')[0].trim();
  if (!h) return '';
  h = h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0];
  return /^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]{0,252}[a-z0-9])?)$/i.test(h) ? h.toLowerCase() : '';
}

/**
 * Un link verso un'app della suite costruito con un host di loopback (localhost, 127.0.0.1, [::1]) prende
 * l'host con cui il browser sta usando la suite. Il cookie del portale (sid) vale per l'host, non per la
 * porta: aperto il portale come http://127.0.0.1:8080, un link http://localhost:5190 non lo porta con sé e
 * il programma rimanda al login del portale; da un altro PC "localhost" è addirittura il PC di chi clicca.
 * Si tocca solo un host di loopback: indirizzi forzati o con SUITE_DOMINIO restano come sono.
 */
function conHostRichiesta(url, host) {
  const h = hostDaRichiesta(host);
  if (!h || !url) return url;
  let u;
  try { u = new URL(url); } catch { return url; }
  if (!HOST_LOOPBACK.test(u.hostname) || u.hostname.toLowerCase() === h) return url;
  u.hostname = h;
  // new URL aggiunge "/" a un indirizzo senza percorso: lo si toglie se l'originale non l'aveva
  const s = u.toString();
  return !/^[a-z]+:\/\/[^/]+\//i.test(url) && s.endsWith('/') ? s.slice(0, -1) : s;
}

/**
 * Il file del token: quello indicato da SUITE_TOKEN_FILE, altrimenti shared/suite/.token.
 *
 * shared/suite sta nella cartella del repo, che su questi PC è sincronizzata con OneDrive: chi legge la
 * libreria (un altro PC, un backup, l'account compromesso) legge anche il token e può presentarsi alle app
 * come qualunque utente (revisione di sicurezza del 30/12/2026). Con SUITE_TOKEN_FILE il token sta in un
 * file di QUESTO PC fuori dalla sincronizzazione (es. %LOCALAPPDATA%\CosedilSuite\suite.token). Va impostata
 * come variabile d'ambiente dell'utente o di sistema, così la vedono tutti i programmi della suite, comunque
 * siano avviati. Stessa regola in suite_link.py.
 */
function fileToken() {
  const scelto = String(process.env.SUITE_TOKEN_FILE || '').trim();
  return scelto ? path.resolve(scelto) : FILE_TOKEN;
}

/** Token di servizio: ambiente (SUITE_TOKEN), altrimenti il file di fileToken() (creato se manca). */
function token(file = fileToken()) {
  const env = String(process.env.SUITE_TOKEN || '').trim();
  if (env) return env;
  try {
    const t = fs.readFileSync(file, 'utf8').trim();
    if (t) return t;
  } catch { /* manca: lo creiamo */ }
  // File nuovo in una posizione scelta con SUITE_TOKEN_FILE: se c'è ancora il vecchio shared/suite/.token si
  // parte dal suo valore, così lo spostamento non cambia il token ai programmi già accesi (che lo hanno letto
  // dal file vecchio). Il file vecchio lo cancella poi a mano chi amministra, a suite riavviata.
  let t = '';
  if (file !== FILE_TOKEN) {
    try { t = fs.readFileSync(FILE_TOKEN, 'utf8').trim(); } catch { /* nessun file vecchio */ }
  }
  if (!t) t = crypto.randomBytes(32).toString('base64url');
  try {
    // la cartella si crea solo per il file scelto con SUITE_TOKEN_FILE: shared/suite c'è già
    if (file !== FILE_TOKEN && file === fileToken()) fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, t + '\n', { encoding: 'utf8', mode: 0o600 });
  } catch {
    process.env.SUITE_TOKEN = t;   // cartella non scrivibile: vale per questo processo
  }
  return t;
}

/** True se `valore` (header X-Suite-Token) è il token di servizio. */
function verifica(valore, file = fileToken()) {
  if (!valore) return false;
  const a = Buffer.from(String(valore).trim());
  const b = Buffer.from(token(file));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Confronto robusto del codice commessa: senza spazi, maiuscolo. */
function normalizzaCommessa(codice) {
  return String(codice || '').replace(/\s+/g, '').toUpperCase();
}

class SuiteError extends Error {
  constructor(app, stato, messaggio) {
    super(messaggio);
    this.name = 'SuiteError';
    this.app = app;
    this.stato = stato;
    this.messaggio = messaggio;
  }
}

function intestazioni({ utente, nome, email } = {}) {
  const h = { [HEADER_TOKEN]: token(), Accept: 'application/json, */*' };
  if (utente) h[HEADER_UTENTE] = String(utente).slice(0, 120);
  if (nome) h[HEADER_NOME] = String(nome).slice(0, 120).replace(/[^\x20-\xff]/g, '?');
  if (email) h[HEADER_EMAIL] = String(email).slice(0, 160);
  return h;
}

function messaggioErrore(app, codice, testo) {
  let dati = null;
  try { dati = JSON.parse(testo); } catch { /* non JSON */ }
  if (dati && typeof dati === 'object') {
    for (const k of ['errore', 'detail', 'message', 'error']) {
      const v = dati[k];
      if (typeof v === 'string' && v.trim()) return v;
      if (v && typeof v === 'object' && typeof v.message === 'string') return v.message;
      if (Array.isArray(v) && v.length) return v.map((x) => (x && typeof x === 'object' ? x.msg || JSON.stringify(x) : String(x))).join('; ');
    }
  }
  const breve = String(testo || '').slice(0, 200).trim();
  return `${NOMI[app]}: errore ${codice}` + (breve && breve.length < 120 ? ` (${breve})` : '');
}

/**
 * Chiama un'altra app della suite. Ritorna il JSON decodificato (null se vuoto).
 *  - dati:      oggetto → corpo JSON
 *  - parametri: oggetto → query string (valori vuoti/null saltati)
 *  - utente, nome, email: chi è l'utente del portale (header X-Suite-*)
 *  - corpoFile: { dati: Buffer, tipo, nome } → il file è il corpo della richiesta,
 *               nome in X-Suite-Nome-File, metadati in `parametri` (come in Python).
 *               Con { percorso, tipo, nome } il file si legge dal disco a flusso (file da gigabyte)
 *  - grezzo:    ritorna { dati: Buffer, tipo } invece del JSON
 *  - timeout:   ms (default 10000)
 * Lancia SuiteError con lo stato HTTP; 503 se l'app non risponde.
 */
// fetch di Node (undici) smette di aspettare le intestazioni della risposta dopo 300 s (headersTimeout), anche con
// un AbortSignal più lungo: misurato il 01/12/2026, cade a 306 s. Le chiamate che possono durare di più (OCR di un
// PDF lungo, /api/suite/ocr) passano da http.request, che aspetta quanto dice `timeout`.
const OLTRE_FETCH_MS = 290000;

/** Come fetch, ma con http/https di Node e un solo timeout totale. Rende {status, ok, tipo, corpo: Buffer}. */
function richiestaLunga(url, { method, headers, body, percorso, timeout }) {
  return new Promise((risolvi, rifiuta) => {
    const u = new URL(url);
    const modulo = u.protocol === 'https:' ? require('https') : require('http');
    const dati = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    const h = { ...headers };
    if (dati) h['Content-Length'] = String(dati.length);
    if (percorso) h['Content-Length'] = String(fs.statSync(percorso).size);
    const req = modulo.request(u, { method, headers: h }, (res) => {
      const pezzi = [];
      res.on('data', (c) => pezzi.push(c));
      res.on('end', () => risolvi({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300,
        tipo: String(res.headers['content-type'] || ''), corpo: Buffer.concat(pezzi) }));
      res.on('error', rifiuta);
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { code: 'TimeoutError' })), timeout);
    req.on('error', (e) => { clearTimeout(timer); rifiuta(e); });
    req.on('close', () => clearTimeout(timer));
    if (percorso) {
      // il disco che non si legge chiude la richiesta: chi chiama riceve l'errore, non un file tagliato
      fs.createReadStream(percorso).on('error', (e) => req.destroy(e)).pipe(req);
      return;
    }
    if (dati) req.write(dati);
    req.end();
  });
}

async function chiama(app, metodo, percorso, { dati, parametri, utente, nome, email, corpoFile, grezzo = false, timeout = 10000 } = {}) {
  if (!APP[app]) throw new SuiteError(app, 500, `App sconosciuta: ${app}`);
  let url = urlApi(app) + percorso;
  if (parametri) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(parametri)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
    const s = q.toString();
    if (s) url += (url.includes('?') ? '&' : '?') + s;
  }
  const headers = intestazioni({ utente, nome, email });
  let body;
  if (corpoFile) {
    if (!corpoFile.percorso) body = corpoFile.dati;
    headers['Content-Type'] = corpoFile.tipo || 'application/octet-stream';
    headers[HEADER_NOME_FILE] = encodeURIComponent(corpoFile.nome || 'file');
  } else if (dati !== undefined && dati !== null) {
    body = JSON.stringify(dati);
    headers['Content-Type'] = 'application/json';
  }
  let status, ok, tipo, buf;
  try {
    if (timeout > OLTRE_FETCH_MS || corpoFile?.percorso) {
      ({ status, ok, tipo, corpo: buf } = await richiestaLunga(url, { method: metodo.toUpperCase(), headers, body, percorso: corpoFile?.percorso, timeout }));
    } else {
      const res = await fetch(url, { method: metodo.toUpperCase(), headers, body, signal: AbortSignal.timeout(timeout) });
      ({ status, ok } = res);
      tipo = res.headers.get('content-type') || '';
      buf = Buffer.from(await res.arrayBuffer());
    }
  } catch (e) {
    const motivo = e && (e.cause && e.cause.code || e.code || e.name || e.message);
    throw new SuiteError(app, 503, `${NOMI[app]} non raggiungibile (${motivo}): è spenta? Aprila dal portale.`);
  }
  if (!ok) {
    throw new SuiteError(app, status, messaggioErrore(app, status, buf.toString('utf8')));
  }
  if (grezzo) return { dati: buf, tipo };
  if (!buf.length) return null;
  try { return JSON.parse(buf.toString('utf8')); } catch { throw new SuiteError(app, 502, `${NOMI[app]}: risposta non in JSON`); }
}

/** True se l'app risponde (qualunque stato HTTP < 500: anche 401/403 vuol dire accesa). */
async function raggiungibile(app, timeout = 2000) {
  let base = urlApi(app);
  if (base.endsWith('/api')) base = base.slice(0, -4);
  try {
    const r = await fetch(base + SALUTE[app], { signal: AbortSignal.timeout(timeout) });
    return r.status < 500;
  } catch { return false; }
}

// ----------------------------------------------------------------------------- accensione su richiesta
// App che un'altra app può accendere da sola quando le serve (scelta 1a del 01/12/2026: OCR Documenti per
// Verifica Requisiti, Ponte Trimble e Scadenzario; dal 23/12/2026 anche il Ponte Trimble, per i dati dei
// gestionali). Tutte le app della suite stanno sullo stesso PC/server: si lancia l'avvia.vbs dell'app come fa
// il portale, senza aprire il browser. Solo le app di questo elenco.
const AVVIABILI = { ocr: 'ocr-documenti', trimble: 'ponte-trimble' };
const RADICE_SUITE = path.resolve(__dirname, '..', '..');
// variabili che passano al processo acceso: quelle di sistema e il token della suite. NON quelle dell'app
// che chiama (PORT, HOST, NODE_ENV, COSEDIL_SSO=off…): accenderebbero l'altra app in modo sbagliato
const ENV_DI_SISTEMA = ['SystemRoot', 'windir', 'PATHEXT', 'TEMP', 'TMP',
  'USERPROFILE', 'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'APPDATA', 'ProgramData',
  'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'COMPUTERNAME', 'ComSpec',
  'SystemDrive', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'SUITE_TOKEN'];
const accensioni = new Map();

function envPulito() {
  const env = { PORTALE_APRE_BROWSER: '1' };
  for (const k of ENV_DI_SISTEMA) if (process.env[k] !== undefined) env[k] = process.env[k];
  // un solo Path (su Windows PATH e Path sono la stessa variabile: copiati tutti e due finivano doppi) e System32
  // davanti: chi chiama da Git Bash ha /usr/bin prima, e avvia.bat trovava il `timeout` di Git invece di quello
  // di Windows («invalid time interval '/t'», segnalato il 07/12/2026)
  const sistema = process.env.SystemRoot || 'C:\\Windows';
  env.Path = [`${sistema}\\System32`, sistema, process.env.PATH || process.env.Path || ''].filter(Boolean).join(';');
  return env;
}

/**
 * Accende l'app se è spenta e aspetta che risponda. true = accesa (o già accesa), false = non si può accendere
 * da qui (app non nell'elenco, non Windows, avvia.vbs assente) o non ha risposto entro attesaMs. Una sola
 * accensione per app alla volta: le chiamate contemporanee aspettano la stessa.
 */
async function accendi(app, { attesaMs = 120000, ogniMs = 2000, lancia = null } = {}) {
  if (await raggiungibile(app)) return true;
  const cartella = AVVIABILI[app];
  if (!cartella || (process.platform !== 'win32' && !lancia)) return false;
  if (!accensioni.has(app)) {
    const prova = (async () => {
      const vbs = path.join(RADICE_SUITE, cartella, 'avvia.vbs');
      if (!lancia && !fs.existsSync(vbs)) return false;
      (lancia || ((file) => {
        const { spawn } = require('child_process');
        const figlio = spawn('wscript.exe', [file], {
          cwd: path.dirname(file), detached: true, stdio: 'ignore', windowsHide: true, env: envPulito(),
        });
        figlio.on('error', () => {});
        figlio.unref();
      }))(vbs);
      const fine = Date.now() + attesaMs;
      while (Date.now() < fine) {
        await new Promise((ok) => setTimeout(ok, ogniMs));
        if (await raggiungibile(app)) return true;
      }
      return false;
    })().finally(() => accensioni.delete(app));
    accensioni.set(app, prova);
  }
  return accensioni.get(app);
}

// ----------------------------------------------------------------------------- registro commesse
function pulisciCommessa(c) {
  // max 40 caratteri: il registro lo leggono tutte le app a ogni tendina, un codice da megabyte le fermerebbe
  const code = String(c.code || c.codice || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!code) return null;
  const stato = String(c.stato || 'attiva').trim().toLowerCase();
  return {
    code,
    nome: String(c.nome || c.name || '').trim().slice(0, 200),
    stato: STATI_COMMESSA.includes(stato) ? stato : 'attiva',
    cliente: String(c.cliente || '').trim().slice(0, 200),
    indirizzo: String(c.indirizzo || c.address || '').trim().slice(0, 300),
    note: String(c.note || '').trim().slice(0, 500),
    // documenti della commessa (CONTRATTI §14): indirizzo email che li riceve e cartella dove finiscono.
    // Qui solo ripuliti, mai rifiutati (leggere il registro non deve fallire): li valida il portale al salvataggio.
    email: String(c.email || '').trim().toLowerCase().slice(0, 254),
    cartella: String(c.cartella || '').trim().slice(0, 400),
  };
}

/** Registro delle commesse (shared/suite/commesse.json), ordinato per codice. */
function commesse({ soloAttive = false, file = FILE_COMMESSE } = {}) {
  let dati;
  try { dati = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
  const lista = Array.isArray(dati) ? dati : (dati && dati.commesse) || [];
  const out = [];
  for (const c of lista) {
    if (!c || typeof c !== 'object') continue;
    const p = pulisciCommessa(c);
    if (p && (!soloAttive || p.stato === 'attiva')) out.push(p);
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

/** Riscrive il registro (doppioni per codice normalizzato: i campi vuoti non cancellano). */
function salvaCommesse(lista, { fonte = 'manuale', file = FILE_COMMESSE } = {}) {
  const perCodice = new Map();
  for (const c of lista || []) {
    const p = c && typeof c === 'object' ? pulisciCommessa(c) : null;
    if (!p) continue;
    const k = normalizzaCommessa(p.code);
    const vecchio = perCodice.get(k);
    if (vecchio) {
      for (const [campo, v] of Object.entries(p)) if (v || campo === 'stato') vecchio[campo] = v;
    } else perCodice.set(k, p);
  }
  const out = [...perCodice.values()].sort((a, b) => a.code.localeCompare(b.code));
  const dati = { aggiornato: new Date().toISOString().slice(0, 19), fonte, commesse: out };
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(dati, null, 1), 'utf8');
  fs.renameSync(tmp, file);
  return out;
}

/** La commessa del registro con quel codice (confronto normalizzato), o null. */
function trovaCommessa(codice, opts) {
  const k = normalizzaCommessa(codice);
  if (!k) return null;
  return commesse(opts).find((c) => normalizzaCommessa(c.code) === k) || null;
}

// ----------------------------------------------------------------------------- documenti delle commesse
// CONTRATTI §14 (07/12/2026). Ogni commessa ha una cartella dei documenti sul server della suite (condivisa in rete
// dall'installatore, per lo scambio interno) e un indirizzo email che la alimenta: chi scrive a
// 101-003@documenti.cosedilspa.com, dall'esterno o dall'azienda, fa finire gli allegati nella cartella della 101-003.
// La posta la riceve il ricevitore di VFP Transfer (ricevitore_posta.py). Stesse regole di suite_link.py: tenerle uguali.
// RADICE_SUITE (shared/suite -> shared -> radice con portale/, shared/...) e' dichiarata sopra, con accendi()
const DOMINIO_DOCUMENTI_PREDEFINITO = 'documenti.cosedilspa.com';
const LOCALE_EMAIL = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const VIETATI_WINDOWS = /[<>:"/\\|?*\x00-\x1f]/g;
const RISERVATI_WINDOWS = new Set(['con', 'prn', 'aux', 'nul',
  ...Array.from({ length: 10 }, (_, i) => `com${i}`), ...Array.from({ length: 10 }, (_, i) => `lpt${i}`)]);

/** Cartella base dei documenti delle commesse: SUITE_DOCUMENTI_DIR, altrimenti «Documenti commesse» nella radice. */
function cartellaDocumenti() {
  const v = String(process.env.SUITE_DOCUMENTI_DIR || '').trim();
  return v ? path.resolve(v) : path.join(RADICE_SUITE, 'Documenti commesse');
}

/** Dominio degli indirizzi delle commesse (record MX verso il server della suite, impostato dall'IT). */
function dominioDocumenti() {
  return String(process.env.SUITE_DOMINIO_DOCUMENTI || DOMINIO_DOCUMENTI_PREDEFINITO).trim().replace(/^\.+|\.+$/g, '').toLowerCase();
}

/** Nome di cartella valido su Windows ricavato dal codice commessa ("101/003" -> "101-003"). */
function nomeCartellaCommessa(codice) {
  const nome = String(codice || '').replace(VIETATI_WINDOWS, '-').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'commessa';
  return RISERVATI_WINDOWS.has(nome.split('.')[0].toLowerCase()) ? `_${nome}` : nome;
}

/** Indirizzo proposto alla creazione della commessa: codice in minuscolo, altri caratteri -> '-'. */
function emailProposta(codice) {
  const locale = String(codice || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 64).replace(/-+$/, '') || 'commessa';
  return `${locale}@${dominioDocumenti()}`;
}

/** Indirizzo scritto dall'admin: '' se vuoto, minuscolo e completo se valido (basta la parte prima della @);
 *  altrimenti Error con il motivo. Solo il dominio dei documenti: altri indirizzi non arriverebbero al ricevitore. */
function normalizzaEmailDocumenti(valore) {
  let v = String(valore || '').trim().toLowerCase();
  if (!v) return '';
  if (!v.includes('@')) v = `${v}@${dominioDocumenti()}`;
  const i = v.lastIndexOf('@');
  const locale = v.slice(0, i);
  if (v.slice(i + 1) !== dominioDocumenti()) throw new Error(`l'indirizzo deve finire con @${dominioDocumenti()}`);
  if (!LOCALE_EMAIL.test(locale) || locale.includes('..')) {
    throw new Error(`indirizzo non valido: ${v} (lettere minuscole, cifre, punto, trattino e _)`);
  }
  return v;
}

/** Indirizzo effettivo di una commessa del registro: quello scelto, altrimenti quello proposto. */
function emailCommessa(c) {
  return String((c && c.email) || '').trim().toLowerCase() || emailProposta(c && c.code);
}

/** Cartella effettiva dei documenti: quella scelta dall'admin del portale, altrimenti <cartellaDocumenti()>/<codice>. */
function cartellaCommessa(c) {
  const scelta = String((c && c.cartella) || '').trim();
  return scelta || path.join(cartellaDocumenti(), nomeCartellaCommessa(c && c.code));
}

/** La commessa non chiusa che riceve a quell'indirizzo (confronto senza maiuscole), o null. */
function commessaPerEmail(indirizzo, { lista, ...opts } = {}) {
  const a = String(indirizzo || '').trim().toLowerCase();
  if (!a) return null;
  return (lista || commesse(opts)).find((c) => c.stato !== 'chiusa' && emailCommessa(c) === a) || null;
}

// ----------------------------------------------------------------------------- dati dei gestionali
/**
 * Dati del DMS e di Alyante letti dal Ponte Trimble (23/12/2026, CONTRATTI § 16): l'unica app della suite che
 * si collega a SQL Server. Le altre chiedono qui invece di avere un collegamento proprio.
 * `percorso` = uno dei dati del catalogo, es. 'commesse', 'commesse/195-137', 'commesse/195-137/documenti',
 * 'anagrafiche'; i pezzi variabili vanno passati con encodeURIComponent. `parametri` = filtri (cerca, piva,
 * max...). Accende il Ponte se è spento (avvia.vbs, senza browser). Solleva SuiteError (`stato`): 401 token, 400
 * richiesta sbagliata, 404 commessa sconosciuta, 502 database che non risponde, 503 Ponte o gestionale assente.
 */
async function gestionali(percorso, { parametri, utente, nome, email, timeout = 30000, accendiSeSpento = true } = {}) {
  if (accendiSeSpento) await accendi('trimble');
  const p = String(percorso || '').replace(/^\/+/, '');
  return chiama('trimble', 'GET', '/suite/gestionali/' + p, { parametri, utente, nome, email, timeout });
}

module.exports = {
  NOMI, APP, SALUTE, HEADER_TOKEN, HEADER_UTENTE, HEADER_NOME, HEADER_EMAIL, HEADER_NOME_FILE,
  FILE_TOKEN, FILE_COMMESSE, STATI_COMMESSA,
  urlApi, urlPubblico, conHostRichiesta, hostDaRichiesta, token, fileToken, verifica, normalizzaCommessa, SuiteError, intestazioni, chiama, raggiungibile,
  accendi, AVVIABILI, envPulito,
  gestionali,
  commesse, salvaCommesse, trovaCommessa,
  RADICE_SUITE, DOMINIO_DOCUMENTI_PREDEFINITO, cartellaDocumenti, dominioDocumenti, nomeCartellaCommessa,
  emailProposta, normalizzaEmailDocumenti, emailCommessa, cartellaCommessa, commessaPerEmail,
};
