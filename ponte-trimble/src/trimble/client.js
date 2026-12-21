// "><(((º> sabusabu <º)))><"
// Client di Trimble Connect (Core API 2.0): accesso, progetti, cartelle, caricamento file.
// Lo usano src/rotte/trimble.js (API) e src/destinazione.js (DESTINAZIONE=connect).
//
// Contratto preso dalla specifica ufficiale (developer.trimble.com/docs/connect, OpenAPI
// "tcps 2.0", letta il 15/12/2026) e dall'SDK di riferimento
// (FieldView_Viewpoint_Connect_POC/src/connect). Tre cose da sapere:
//
//  1. ACCESSO. Connect NON accetta i token "client_credentials": vuole il login di una
//     persona (authorization code) e poi il rinnovo con il refresh token. Il refresh token
//     e' monouso: a ogni rinnovo Trimble ne da' uno nuovo, che va salvato, altrimenti al
//     riavvio l'app e' di nuovo senza accesso. Per questo sta su disco
//     (<DATA_DIR>/trimble-oauth.json, fuori da git). Il login si fa una volta dal browser:
//     GET /api/trimble/accesso.
//  2. REGIONE. Ogni progetto vive in una regione con il suo indirizzo (Europa:
//     app21.connect.trimble.com). TRIMBLE_API_BASE deve essere quello della regione dei
//     progetti; l'elenco si legge da https://app.connect.trimble.com/tc/api/2.0/regions.
//  3. CARICAMENTO. E' in tre passi: si chiede un indirizzo temporaneo, ci si mandano i
//     byte con un PUT senza intestazioni nostre, poi si chiede l'esito finche' non e' DONE.
//     Un file con lo stesso nome nella stessa cartella diventa una nuova versione.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, trimbleConfigurato } from '../config.js';
import { log } from '../log.js';

export class ErroreTrimble extends Error {
  constructor(messaggio, { stato = 0, corpo = '' } = {}) {
    super(messaggio);
    this.name = 'ErroreTrimble';
    this.stato = stato;
    this.corpo = corpo;
  }
}

// ── accesso ───────────────────────────────────────────────────────────────
let tokenCache = { valore: null, scadenza: 0 };
/** Refresh token ruotato in questa esecuzione: vince su file e .env, che potrebbero essere piu' vecchi. */
let refreshInMemoria = null;

const fileAccesso = () => path.join(CONFIG.cartellaDati, 'trimble-oauth.json');

/** Il refresh token da usare: l'ultimo ricevuto, poi quello su disco, poi TRIMBLE_REFRESH_TOKEN. */
function refreshToken() {
  if (refreshInMemoria) return refreshInMemoria;
  try {
    const salvato = JSON.parse(fs.readFileSync(fileAccesso(), 'utf8')).refresh_token;
    if (typeof salvato === 'string' && salvato.trim()) return salvato.trim();
  } catch { /* nessun file, o illeggibile: si ripiega sul .env */ }
  return CONFIG.trimble.refreshToken || '';
}

/** Scrive il refresh token su disco (file temporaneo + rinomina: mai un file a meta'). */
function salvaRefresh(valore) {
  refreshInMemoria = valore;
  const file = fileAccesso();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify({ refresh_token: valore, salvato: new Date().toISOString() }, null, 2), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

/** Vero se c'e' un refresh token: il login dal browser e' gia' stato fatto (o e' nel .env). */
export const connectAutorizzato = () => trimbleConfigurato() && Boolean(refreshToken());

/**
 * Richiesta al servizio di accesso di Trimble (id.trimble.com/oauth/token). Le credenziali
 * dell'applicazione vanno in HTTP Basic, il resto nel corpo come modulo.
 * Il corpo della risposta non finisce mai nel log ne' nell'errore: contiene i token.
 */
async function richiestaToken(modulo) {
  let res;
  try {
    res = await fetch(CONFIG.trimble.tokenUrl, {
      method: 'POST',
      headers: {
        authorization: 'Basic ' + Buffer.from(CONFIG.trimble.clientId + ':' + CONFIG.trimble.clientSecret).toString('base64'),
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: new URLSearchParams(modulo),
      signal: AbortSignal.timeout(CONFIG.trimble.timeoutMs),
    });
  } catch (e) {
    throw new ErroreTrimble('accesso a Trimble: servizio non raggiungibile (' + (e.name === 'TimeoutError' ? 'tempo scaduto' : e.message) + ')');
  }
  let dati = null;
  try { dati = JSON.parse(await res.text()); } catch { /* risposta non JSON: resta null */ }
  if (!res.ok || dati?.error) {
    // error / error_description sono codici del protocollo (es. invalid_grant), non segreti
    const motivo = [dati?.error, dati?.error_description].filter(Boolean).join(': ') || 'HTTP ' + res.status;
    throw new ErroreTrimble('accesso a Trimble rifiutato (' + motivo + ')', { stato: res.status });
  }
  if (typeof dati?.access_token !== 'string' || !dati.access_token) throw new ErroreTrimble('accesso a Trimble: risposta senza access_token');

  tokenCache = { valore: dati.access_token, scadenza: Date.now() + Math.max((Number(dati.expires_in) || 3600) - 60, 30) * 1000 };
  if (typeof dati.refresh_token === 'string' && dati.refresh_token) salvaRefresh(dati.refresh_token);
  return tokenCache.valore;
}

/**
 * Token di accesso, tenuto in memoria fino a 60 s prima della scadenza e poi rinnovato con
 * il refresh token.
 * @throws {ErroreTrimble} se mancano le credenziali o non e' mai stato fatto il login
 */
export async function token({ forza = false } = {}) {
  if (!trimbleConfigurato()) throw new ErroreTrimble('Trimble Connect non configurato: mancano TRIMBLE_CLIENT_ID e TRIMBLE_CLIENT_SECRET in .env');
  if (!forza && tokenCache.valore && Date.now() < tokenCache.scadenza) return tokenCache.valore;
  const refresh = refreshToken();
  if (!refresh) throw new ErroreTrimble('Trimble Connect: manca il login. Aprire /api/trimble/accesso dal browser, una volta');
  try {
    const valore = await richiestaToken({ grant_type: 'refresh_token', refresh_token: refresh });
    log.info('token Trimble Connect rinnovato');
    return valore;
  } catch (e) {
    // invalid_grant = refresh token scaduto o gia' usato: serve rifare il login dal browser
    if (e.stato === 400 || e.stato === 401) e.message += '. Rifare il login: /api/trimble/accesso';
    throw e;
  }
}

// Login dal browser. `state` lega la risposta di Trimble alla richiesta partita da qui:
// senza, chiunque potrebbe far aprire a un amministratore il nostro indirizzo di ritorno
// con un codice proprio e collegare il Ponte al PROPRIO account Trimble.
const statiInAttesa = new Map();                 // state -> scadenza (ms)

/** Indirizzo di Trimble a cui mandare il browser per il login. */
export function indirizzoAccesso() {
  if (!trimbleConfigurato()) throw new ErroreTrimble('Trimble Connect non configurato: mancano TRIMBLE_CLIENT_ID e TRIMBLE_CLIENT_SECRET in .env');
  for (const [s, scade] of statiInAttesa) if (scade < Date.now()) statiInAttesa.delete(s);
  const state = crypto.randomBytes(24).toString('base64url');
  statiInAttesa.set(state, Date.now() + 10 * 60 * 1000);
  const url = new URL(CONFIG.trimble.authUrl);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: CONFIG.trimble.clientId, redirect_uri: CONFIG.trimble.redirectUri, scope: CONFIG.trimble.scope, state,
  }).toString();
  return url.href;
}

/**
 * Seconda meta' del login: scambia il codice ricevuto da Trimble con i token e salva il refresh token.
 * @throws {RangeError} state sconosciuto o scaduto, o codice mancante (richiesta non partita da qui)
 */
export async function completaAccesso({ code, state }) {
  const scade = statiInAttesa.get(String(state || ''));
  statiInAttesa.delete(String(state || ''));               // monouso, anche se poi lo scambio fallisce
  if (!scade || scade < Date.now()) throw new RangeError('login non valido o scaduto: ripartire da /api/trimble/accesso');
  if (!String(code || '').trim()) throw new RangeError('Trimble non ha restituito il codice di accesso');
  await richiestaToken({ grant_type: 'authorization_code', code: String(code).trim(), redirect_uri: CONFIG.trimble.redirectUri });
  if (!refreshToken()) throw new ErroreTrimble('accesso a Trimble: nessun refresh token ricevuto (lo scope deve permettere l\'accesso continuativo)');
  log.info('login a Trimble Connect completato');
}

// ── chiamate ──────────────────────────────────────────────────────────────
/** Chiamata autenticata alla Core API; su 401 rinnova il token una volta sola e riprova. */
export async function chiamata(percorso, { metodo = 'GET', query, corpo, headers = {}, riprovato = false } = {}) {
  // `percorso` e' relativo a TRIMBLE_API_BASE; un indirizzo intero e' ammesso solo se sta sullo
  // stesso server (le pagine successive della v2, links.next.href): il token non esce mai altrove.
  const url = /^https?:\/\//i.test(percorso) ? new URL(percorso) : new URL(CONFIG.trimble.apiBase + percorso);
  if (url.origin !== new URL(CONFIG.trimble.apiBase).origin) throw new ErroreTrimble('indirizzo fuori da TRIMBLE_API_BASE: richiesta non mandata');
  for (const [k, v] of Object.entries(query || {})) if (v != null && v !== '') url.searchParams.set(k, v);

  let res;
  try {
    res = await fetch(url, {
      method: metodo,
      headers: { authorization: `Bearer ${await token()}`, accept: 'application/json', ...headers },
      body: corpo,
      signal: AbortSignal.timeout(CONFIG.trimble.timeoutMs),
    });
  } catch (e) {
    if (e instanceof ErroreTrimble) throw e;
    throw new ErroreTrimble(`${metodo} ${percorso}: Trimble Connect non raggiungibile (${e.name === 'TimeoutError' ? 'tempo scaduto' : e.message})`);
  }

  if (res.status === 401 && !riprovato) {
    await token({ forza: true });
    return chiamata(percorso, { metodo, query, corpo, headers, riprovato: true });
  }

  const testo = await res.text();
  if (!res.ok) {
    throw new ErroreTrimble(`${metodo} ${percorso} -> ${res.status}`, { stato: res.status, corpo: testo.slice(0, 500) });
  }
  try {
    return testo ? JSON.parse(testo) : null;
  } catch {
    return testo;
  }
}

/** Solo lettere, cifre, trattino e trattino basso: gli id di Connect finiscono nel percorso dell'indirizzo. */
function idValido(id, cosa) {
  const valore = String(id || '').trim();
  if (!/^[\w-]{1,64}$/.test(valore)) throw new RangeError(`${cosa} mancante o non valido`);
  return valore;
}

/**
 * Elenco completo da una rotta che elenca. Accetta le due forme della Core API:
 *   - 2.0 legacy (app21.connect.trimble.com/tc/api/2.0): una lista semplice;
 *   - v2 (eu.api.trimble.com/connect/v2, app create oggi nella Developer Console):
 *     { items, links } a pagine, con la successiva in links.next.href (specifica core/v2.yaml,
 *     letta il 21/12/2026). Si seguono le pagine fino in fondo, con un tetto per sicurezza.
 */
async function elencoCompleto(percorso, query, cosa) {
  const tutti = [];
  let risposta = await chiamata(percorso, { query });
  for (let pagina = 1; ; pagina++) {
    if (Array.isArray(risposta)) return tutti.concat(risposta);
    if (!Array.isArray(risposta?.items)) throw new ErroreTrimble(`${cosa}: risposta in una forma non riconosciuta`);
    tutti.push(...risposta.items);
    const prossima = risposta.links?.next?.href;
    if (!prossima || pagina >= 200) return tutti;
    risposta = await chiamata(prossima);
  }
}

/** Progetti visibili all'utente del login. `rootId` e' la cartella radice: da li' si scende con elencaCartelle. */
export async function elencaProgetti() {
  // fullyLoaded vale per la 2.0 legacy; la v2 lo ignora
  const elenco = await elencoCompleto('/projects', { fullyLoaded: 'false' }, 'elenco dei progetti');
  return elenco.map((p) => ({ id: p.id, name: p.name, rootId: p.rootId ?? null, location: p.location ?? null }));
}

/**
 * Contenuto di una cartella. Senza `parentId` si parte dalla radice del progetto.
 * @returns {Promise<Array<{id:string, name:string, type:'FOLDER'|'FILE', parentId:string|null, versionId:string|null}>>}
 */
export async function elencaCartelle(projectId = CONFIG.trimble.projectId, parentId) {
  let cartella = parentId;
  if (!cartella) {
    const progetto = await chiamata('/projects/' + idValido(projectId, 'projectId'));
    cartella = progetto?.rootId;
    if (!cartella) throw new ErroreTrimble('il progetto non indica la sua cartella radice (rootId)');
  }
  const elenco = await elencoCompleto('/folders/' + idValido(cartella, 'parentId') + '/items', undefined, 'contenuto della cartella');
  return elenco.map((v) => ({ id: v.id, name: v.name, type: v.type, parentId: v.parentId ?? null, versionId: v.versionId ?? null }));
}

/**
 * Carica un file in una cartella di Connect ("Package File Upload" della Core API).
 *   POST /files/fs/upload?parentId=&parentType=FOLDER  {name}  -> 202 {uploadId, contents:[{url}]}
 *   PUT  <url>                                                  -> i byte, senza intestazioni nostre
 *   GET  /files/fs/upload?uploadId=&wait=true                   -> status DONE con fileId e versionId
 * Se nella cartella c'e' gia' un file con quel nome, Connect ne crea una nuova versione.
 *
 * @param {object} p
 * @param {string} p.nome        nome del file, con l'estensione
 * @param {Buffer} p.contenuto   i byte
 * @param {string} [p.folderId]  cartella di destinazione; predefinita TRIMBLE_FOLDER_ID
 * @returns {Promise<{fileId:string|null, versionId:string|null, uploadId:string, stato:string}>}
 * @throws {RangeError} cartella mancante o file vuoto · {ErroreTrimble} errore di Connect
 */
export async function caricaFile({ nome, contenuto, folderId = CONFIG.trimble.folderId }) {
  const cartella = idValido(folderId, 'cartella di destinazione (TRIMBLE_FOLDER_ID o folderId nella richiesta)');
  const file = String(nome || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, 200);
  if (!file) throw new RangeError('manca il nome del file');
  if (!Buffer.isBuffer(contenuto) || !contenuto.length) throw new RangeError('il file è vuoto');

  const avvio = await chiamata('/files/fs/upload', {
    metodo: 'POST',
    query: { parentId: cartella, parentType: 'FOLDER' },
    corpo: JSON.stringify({ name: file }),
    headers: { 'content-type': 'application/json' },
  });
  const uploadId = avvio?.uploadId;
  let url;
  try { url = new URL(String(avvio?.contents?.[0]?.url)); } catch { url = null; }
  if (!uploadId || !url) throw new ErroreTrimble('caricamento: Connect non ha restituito l\'indirizzo a cui mandare il file', { corpo: JSON.stringify(avvio ?? null).slice(0, 500) });
  // L'indirizzo arriva da fuori: solo https (http su 127.0.0.1 solo se anche TRIMBLE_API_BASE lo e': i test).
  const finto = /^http:\/\/127\.0\.0\.1[:/]/.test(CONFIG.trimble.apiBase + '/');
  if (url.protocol !== 'https:' && !(finto && url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw new ErroreTrimble('caricamento: atteso un indirizzo https');
  }

  // Niente Authorization ne' altre intestazioni: la specifica lo chiede, l'indirizzo e' gia' firmato.
  let put;
  try {
    put = await fetch(url, { method: 'PUT', body: contenuto, signal: AbortSignal.timeout(Math.max(CONFIG.trimble.timeoutMs, 300000)) });
  } catch (e) {
    throw new ErroreTrimble('caricamento del file: interrotto (' + (e.name === 'TimeoutError' ? 'tempo scaduto' : e.message) + ')');
  }
  if (!put.ok) throw new ErroreTrimble(`caricamento del file -> HTTP ${put.status}`, { stato: put.status });

  // Connect elabora il file dopo il PUT. wait=true tiene aperta la richiesta fino a un
  // minuto circa; qualche giro basta, e se non finisce si restituisce lo stato com'e'.
  let esito = avvio;
  for (let giro = 0; giro < 5; giro++) {
    esito = await chiamata('/files/fs/upload', { query: { uploadId, wait: 'true' } });
    if (esito?.status === 'DONE') break;
    if (esito?.status === 'ERROR' || esito?.status === 'EXPIRED') {
      throw new ErroreTrimble('caricamento: Connect ha scartato il file (' + (esito.errorReason || esito.status) + ')');
    }
  }
  log.info('file caricato su Trimble Connect', { cartella, uploadId, stato: esito?.status, byte: contenuto.length });
  return { fileId: esito?.fileId ?? null, versionId: esito?.versionId ?? null, uploadId, stato: esito?.status ?? 'UPLOADABLE' };
}

/** Solo per i test: azzera token e refresh token tenuti in memoria. */
export function _svuotaCacheToken() {
  tokenCache = { valore: null, scadenza: 0 };
  refreshInMemoria = null;
  statiInAttesa.clear();
}
