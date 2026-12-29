// "><(((º> sabusabu <º)))><"
// Viewpoint For Projects: scarico del file di un documento, navigazione dell'archivio
// (aziende, sedi, progetti, cartelle) e caricamento di un file in una cartella.
// Lo usano src/rotte/vfp.js (API) e src/destinazione.js (consegna del file prodotto).
//
// Accesso, a scelta con VFP_ACCESSO:
//   sts      utente e password (flusso dell'SDK di riferimento, FieldView_Viewpoint_Connect_POC/src/vfp);
//   trimble  login Trimble ID / Trimble Construction One dal browser (OAuth2 + PKCE), per chi
//            non ha una password di Viewpoint: vedi "accesso con Trimble ID" qui sotto.
// Token in memoria, mai nei log; con Trimble ID solo il refresh token sta su disco.
// Scarico, dallo Swagger pubblico (<apiBase>/swagger/docs/latest):
//   GET /vfp/api/v2/documents/{id}                                  -> revisione corrente, file
//   GET /vfp/api/v1/documents/{id}/revisions/{rev}/files            -> elenco file, se serve
//   GET /vfp/api/v1/documents/{id}/revisions/{rev}/files/{f}/bloburl -> indirizzo temporaneo
//   GET <indirizzo temporaneo>                                       -> i byte (senza il nostro token)
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { CONFIG } from '../config.js';
import { log } from '../log.js';
import { ErroreTrimble } from './client.js';

/** Errore di VFP: e' un ErroreTrimble, quindi il gestore del server lo tratta gia' come 502. */
export class ErroreVfp extends ErroreTrimble {
  constructor(messaggio, opzioni) {
    super(messaggio, opzioni);
    this.name = 'ErroreVfp';
  }
}

/** Il file supera il limite dell'app: errore di chi chiede (413), non di VFP. */
export class FileTroppoGrande extends Error {}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Le voci del .env che mancano per il modo di accesso scelto (VFP_ACCESSO). */
export function mancanzeVfp() {
  if (CONFIG.vfp.accesso === 'trimble') return [!CONFIG.vfp.clientId && 'VFP_CLIENT_ID'].filter(Boolean);
  return [!CONFIG.vfp.username && 'VFP_USERNAME', !CONFIG.vfp.password && 'VFP_PASSWORD'].filter(Boolean);
}

/** Con il login Trimble ID: vero se il login dal browser e' gia' stato fatto (c'e' il refresh token). */
export const vfpAutorizzato = () => CONFIG.vfp.accesso !== 'trimble' || Boolean(refreshVfp());

export const vfpConfigurato = () => mancanzeVfp().length === 0 && vfpAutorizzato();

/**
 * Perche' Viewpoint non e' utilizzabile, in una frase per la pagina; null se lo e'.
 * Distingue le voci mancanti nel .env dal login Trimble ID non ancora fatto (che si fa dal
 * browser con /api/vfp/accesso, non scrivendo nel .env).
 */
export function motivoVfp() {
  const mancano = mancanzeVfp();
  if (mancano.length) {
    return CONFIG.vfp.accesso === 'trimble'
      ? `manca ${mancano.join(' e ')} in .env (credenziali dell'applicazione, da chiedere a Viewpoint: support@4projects.com)`
      : `manca ${mancano.join(' e ')} in .env`;
  }
  if (!vfpAutorizzato()) {
    return 'manca il login a Viewpoint con Trimble ID' + (CONFIG.vfp.email ? ` (${CONFIG.vfp.email})` : '') + ': premere «Accedi a Viewpoint»';
  }
  return null;
}

/** Valore di un campo senza badare alle maiuscole (VFP non e' costante fra le versioni delle rotte). */
function campo(dati, ...nomi) {
  if (!dati || typeof dati !== 'object') return undefined;
  const minuscole = new Map(Object.entries(dati).map(([k, v]) => [k.toLowerCase(), v]));
  for (const nome of nomi) {
    const v = minuscole.get(nome.toLowerCase());
    if (v != null) return v;
  }
  return undefined;
}

async function richiesta(url, opzioni, operazione, timeoutMs = CONFIG.vfp.timeoutMs) {
  try {
    return await fetch(url, { ...opzioni, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const motivo = e.name === 'TimeoutError' ? 'nessuna risposta entro ' + Math.round(timeoutMs / 1000) + ' s' : e.message;
    // riprovabile: la rete che cade o non risponde e' un guasto passeggero, a differenza di un 400
    throw Object.assign(new ErroreVfp(`${operazione}: Viewpoint non raggiungibile (${motivo})`), { riprovabile: true });
  }
}

// ── ritentativi ───────────────────────────────────────────────────────────
// In un trasferimento di migliaia di file qualche richiesta va storta per forza: la rete
// cade un attimo, il servizio risponde 503, o 429 perche' gli si chiede troppo. Sono guasti
// che passano da soli, quindi si riprova (VFP_TENTATIVI volte in tutto) aspettando ogni
// volta il doppio (da VFP_ATTESA_MS), o quanto dice il servizio in Retry-After.
const PASSEGGERI = new Set([429, 500, 502, 503, 504]);

/** Aspetta prima del prossimo tentativo. `tentativo` parte da 1; `res` e' la risposta appena ricevuta, se c'e'. */
function pausa(tentativo, res) {
  const detto = Number(res?.headers.get('retry-after'));
  const ms = Number.isFinite(detto) && detto > 0 ? detto * 1000 : CONFIG.vfp.attesaMs * 2 ** (tentativo - 1);
  return new Promise((ok) => setTimeout(ok, Math.min(ms, CONFIG.vfp.attesaMaxMs)));
}

// ── token ─────────────────────────────────────────────────────────────────
let tokenCache = { valore: null, scadenza: 0 };
let accessoInCorso = null;

/**
 * Token di accesso. Con piu' file caricati insieme, alla scadenza arrivano qui piu' richieste
 * nello stesso istante: fanno tutte UN solo accesso all'STS e ne aspettano l'esito, invece di
 * presentarsi in quattro con utente e password.
 */
export function token({ forza = false } = {}) {
  if (!forza && tokenCache.valore && Date.now() < tokenCache.scadenza) return Promise.resolve(tokenCache.valore);
  const via = CONFIG.vfp.accesso === 'trimble' ? accediTrimble : accedi;
  accessoInCorso ??= via({ forza }).finally(() => { accessoInCorso = null; });
  return accessoInCorso;
}

// ── accesso con Trimble ID (VFP_ACCESSO=trimble) ──────────────────────────
// Chi entra in Viewpoint da Trimble Construction One non ha una password per l'STS: entra
// dalla pagina di login di Trimble. Il Ponte allora fa come VFP Transfer: manda il browser
// alla pagina di login (OAuth2 authorization code + PKCE), riceve un codice su /api/vfp/ritorno,
// lo scambia con un token e un refresh token. Il refresh token vale come una password: sta solo
// in <DATA_DIR>/vfp-oauth.json (permessi 600), mai nei log; con lui i token si rinnovano da soli.
let refreshInMemoria = null;
const fileAccessoVfp = () => path.join(CONFIG.cartellaDati, 'vfp-oauth.json');

/** Il refresh token da usare: l'ultimo ricevuto, poi quello su disco. Stringa vuota se manca. */
function refreshVfp() {
  if (refreshInMemoria) return refreshInMemoria;
  try {
    const salvato = JSON.parse(fs.readFileSync(fileAccessoVfp(), 'utf8')).refresh_token;
    if (typeof salvato === 'string' && salvato.trim()) return salvato.trim();
  } catch { /* file assente o rovinato: serve il login */ }
  return '';
}

/** Scrive il refresh token su disco (file temporaneo + rinomina: mai un file a meta'). */
function salvaRefreshVfp(valore) {
  refreshInMemoria = valore;
  const file = fileAccessoVfp();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify({ refresh_token: valore, email: CONFIG.vfp.email || null, salvato: new Date().toISOString() }, null, 2), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

/**
 * Richiesta al servizio dei token di Viewpoint. Come VFP Transfer: client_id (e secret, se c'e')
 * nel corpo del modulo. Il corpo della risposta non va mai nel log ne' nell'errore: ha i token.
 */
async function richiestaTokenVfp(modulo) {
  const corpo = new URLSearchParams({ ...modulo, client_id: CONFIG.vfp.clientId });
  if (CONFIG.vfp.clientSecret) corpo.set('client_secret', CONFIG.vfp.clientSecret);
  const res = await richiesta(CONFIG.vfp.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: corpo,
  }, 'accesso con Trimble ID');
  let dati = null;
  try { dati = JSON.parse(await res.text()); } catch { /* risposta non JSON: resta null */ }
  if (!res.ok || dati?.error) {
    // error / error_description sono codici del protocollo (es. invalid_grant), non segreti
    const motivo = [dati?.error, dati?.error_description].filter(Boolean).join(': ') || 'HTTP ' + res.status;
    throw new ErroreVfp('accesso a Viewpoint con Trimble ID rifiutato (' + motivo + ')', { stato: res.status });
  }
  if (typeof dati?.access_token !== 'string' || !dati.access_token) throw new ErroreVfp('accesso con Trimble ID: risposta senza access_token');
  tokenCache = { valore: dati.access_token, scadenza: Date.now() + Math.max((Number(dati.expires_in) || 3600) - 60, 30) * 1000 };
  if (typeof dati.refresh_token === 'string' && dati.refresh_token) salvaRefreshVfp(dati.refresh_token);
  return tokenCache.valore;
}

/** Token con il refresh token del login Trimble ID. */
async function accediTrimble({ forza = false } = {}) {
  const manca = mancanzeVfp();
  if (manca.length) throw new ErroreVfp(`Viewpoint non configurato: ${motivoVfp()}`);
  if (!forza && tokenCache.valore && Date.now() < tokenCache.scadenza) return tokenCache.valore;
  const refresh = refreshVfp();
  if (!refresh) throw new ErroreVfp('Viewpoint: ' + motivoVfp());
  try {
    const valore = await richiestaTokenVfp({ grant_type: 'refresh_token', refresh_token: refresh });
    log.info('token Viewpoint For Projects rinnovato (Trimble ID)');
    return valore;
  } catch (e) {
    // invalid_grant = refresh token scaduto o revocato: si dimentica, cosi' la pagina chiede di nuovo il login
    if (/invalid_grant/.test(e.message)) {
      refreshInMemoria = null;
      fs.rmSync(fileAccessoVfp(), { force: true });
      throw new ErroreVfp('il login a Viewpoint con Trimble ID è scaduto: premere di nuovo «Accedi a Viewpoint»', { stato: e.stato });
    }
    throw e;
  }
}

// state -> { scadenza, verifier }. `state` lega la risposta alla richiesta partita da qui (senza,
// qualcuno potrebbe collegare il Ponte al proprio account); `verifier` e' il segreto PKCE.
const loginInAttesa = new Map();

/** Indirizzo della pagina di login di Trimble/Viewpoint a cui mandare il browser. */
export function indirizzoAccessoVfp() {
  if (CONFIG.vfp.accesso !== 'trimble') throw new ErroreVfp('il login dal browser serve solo con VFP_ACCESSO=trimble');
  if (mancanzeVfp().length) throw new ErroreVfp(motivoVfp());
  for (const [s, v] of loginInAttesa) if (v.scadenza < Date.now()) loginInAttesa.delete(s);
  const state = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  loginInAttesa.set(state, { scadenza: Date.now() + 10 * 60 * 1000, verifier });
  const url = new URL(CONFIG.vfp.authUrl);
  const parametri = {
    response_type: 'code', client_id: CONFIG.vfp.clientId, redirect_uri: CONFIG.vfp.redirectUri, scope: CONFIG.vfp.scope, state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  };
  if (CONFIG.vfp.email) parametri.login_hint = CONFIG.vfp.email;
  url.search = new URLSearchParams(parametri).toString();
  return url.href;
}

/**
 * Seconda meta' del login: scambia il codice ricevuto con i token e salva il refresh token.
 * @throws {RangeError} state sconosciuto o scaduto, o codice mancante (richiesta non partita da qui)
 */
export async function completaAccessoVfp({ code, state }) {
  const atteso = loginInAttesa.get(String(state || ''));
  loginInAttesa.delete(String(state || ''));              // monouso, anche se poi lo scambio fallisce
  if (!atteso || atteso.scadenza < Date.now()) throw new RangeError('login non valido o scaduto: ripartire da «Accedi a Viewpoint»');
  if (!String(code || '').trim()) throw new RangeError('Viewpoint non ha restituito il codice di accesso');
  await richiestaTokenVfp({ grant_type: 'authorization_code', code: String(code).trim(), redirect_uri: CONFIG.vfp.redirectUri, code_verifier: atteso.verifier });
  if (!refreshVfp()) throw new ErroreVfp('accesso con Trimble ID: nessun refresh token ricevuto (lo scope deve comprendere offline_access)');
  log.info('login a Viewpoint con Trimble ID completato');
}

async function accedi({ forza = false } = {}) {
  if (!vfpConfigurato()) throw new ErroreVfp(`Viewpoint non configurato: manca ${mancanzeVfp().join(' e ')} in .env`);
  if (!forza && tokenCache.valore && Date.now() < tokenCache.scadenza) return tokenCache.valore;

  const res = await richiesta(CONFIG.vfp.stsUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'accept-charset': 'UTF-8' },
    body: JSON.stringify({ Username: CONFIG.vfp.username, Password: CONFIG.vfp.password, ApplicationID: CONFIG.vfp.applicationId }),
  }, 'accesso');
  const testo = await res.text();
  // Il corpo della risposta dell'STS non va mai nel log ne' nell'errore: puo' contenere il token.
  if (res.status === 401 || res.status === 403) throw new ErroreVfp('accesso: Viewpoint ha rifiutato utente o password', { stato: res.status });
  // L'STS vero (servizio WCF) non risponde 401 a credenziali sbagliate: risponde 400 con il testo
  // generico "The server encountered an error processing the request.", identico anche per un
  // utente che non esiste (verificato il 21/12/2026). Lo si traduce in un motivo che chi legge
  // possa usare: password, utente senza login diretto (solo Trimble ID/SSO) o senza accesso API.
  if (res.status === 400) {
    throw new ErroreVfp('accesso: Viewpoint ha rifiutato le credenziali (utente o password errati, '
      + 'oppure utente che entra solo con Trimble ID/SSO o senza accesso alle API)', { stato: res.status });
  }
  if (!res.ok) throw new ErroreVfp(`accesso -> HTTP ${res.status}`, { stato: res.status });

  let dati;
  try { dati = JSON.parse(testo); } catch { throw new ErroreVfp('accesso: risposta non JSON'); }
  const esito = campo(dati, 'IssueResult');
  const valore = campo(esito, 'Token');
  if (typeof valore !== 'string' || !valore.trim()) throw new ErroreVfp('accesso: Viewpoint non ha restituito un token (utente o password errati?)');

  const durata = Number(campo(esito, 'ExpiresIn', 'expires_in'));
  tokenCache = {
    valore: valore.trim(),
    scadenza: Date.now() + Math.max((Number.isFinite(durata) && durata > 0 ? durata : 3600) - 30, 30) * 1000,
  };
  log.info('token Viewpoint For Projects rinnovato');
  return tokenCache.valore;
}

/**
 * Chiamata autenticata alle API di Viewpoint; su 401 rinnova il token una volta sola.
 * Serve sia alle letture sia alle scritture: per le seconde si passano `metodo`, `corpo`
 * (oggetto, mandato come JSON) e `ifMatch`.
 *
 * `ifMatch` e' il controllo di concorrenza di Viewpoint: le scritture su un documento
 * vogliono nell'intestazione If-Match il valore dell'ETag restituito dall'ultima GET dello
 * stesso documento (Swagger, risposta 412). Per questo si restituisce anche `etag`.
 *
 * @returns {Promise<{dati:any, etag:string|null}>}  dati = JSON della risposta, null se vuota
 * @throws {ErroreVfp} con `stato` = codice HTTP, cosi' chi chiama distingue 409 e 412
 */
async function chiama(percorso, operazione, { metodo = 'GET', corpo, ifMatch } = {}) {
  let res;
  let rinnovato = false;
  for (let tentativo = 1; ; tentativo++) {
    const intestazioni = { accept: 'application/json', authorization: `Bearer ${await token()}` };
    if (corpo !== undefined) intestazioni['content-type'] = 'application/json';
    if (ifMatch) intestazioni['if-match'] = ifMatch;
    try {
      res = await richiesta(CONFIG.vfp.apiBase + percorso, {
        method: metodo, headers: intestazioni, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      }, operazione);
    } catch (e) {
      if (tentativo >= CONFIG.vfp.tentativi) throw e;
      log.avviso(`${operazione}: rete non disponibile, riprovo (${tentativo}/${CONFIG.vfp.tentativi})`);
      await pausa(tentativo);
      continue;
    }
    // 401: token scaduto. Si rinnova una volta sola, e non conta come tentativo.
    if (res.status === 401 && !rinnovato) {
      rinnovato = true;
      await res.arrayBuffer().catch(() => {});
      await token({ forza: true });
      tentativo--;
      continue;
    }
    if (PASSEGGERI.has(res.status) && tentativo < CONFIG.vfp.tentativi) {
      await res.arrayBuffer().catch(() => {});             // corpo letto: la connessione torna libera
      log.avviso(`${operazione} -> HTTP ${res.status}, riprovo (${tentativo}/${CONFIG.vfp.tentativi})`);
      await pausa(tentativo, res);
      continue;
    }
    break;
  }
  const testo = await res.text();
  if (res.status === 404) throw new ErroreVfp(`${operazione}: non trovato in Viewpoint (o non visibile all'utente configurato)`, { stato: 404 });
  if (res.status === 401 || res.status === 403) {
    const cosa = metodo === 'GET' ? 'non ha accesso' : 'non ha il permesso di scrivere qui';
    throw new ErroreVfp(`${operazione}: l'utente configurato ${cosa}`, { stato: res.status, corpo: testo.slice(0, 500) });
  }
  if (!res.ok) throw new ErroreVfp(`${operazione} -> HTTP ${res.status}`, { stato: res.status, corpo: testo.slice(0, 500) });
  if (!testo.trim()) return { dati: null, etag: res.headers.get('etag') };
  try {
    return { dati: JSON.parse(testo), etag: res.headers.get('etag') };
  } catch {
    throw new ErroreVfp(`${operazione}: risposta non JSON`, { corpo: testo.slice(0, 500) });
  }
}

/** GET autenticata che restituisce il JSON della risposta (le letture non usano l'ETag). */
async function leggi(percorso, operazione) {
  const { dati } = await chiama(percorso, operazione);
  if (dati == null) throw new ErroreVfp(`${operazione}: risposta vuota`);
  return dati;
}

/**
 * Un indirizzo temporaneo restituito da Viewpoint (scarico o caricamento di un file) arriva
 * da fuori: si accetta solo https. Unica eccezione, per i test con un Viewpoint finto: se
 * anche VFP_API_BASE e' un http su 127.0.0.1, l'indirizzo puo' esserlo.
 * @returns {URL}
 * @throws {ErroreVfp} se manca, non e' un indirizzo o non e' https
 */
function indirizzoTemporaneo(indirizzo, operazione) {
  let url;
  try { url = new URL(String(indirizzo)); } catch { throw new ErroreVfp(`${operazione}: Viewpoint non ha restituito un indirizzo valido`); }
  const finto = /^http:\/\/127\.0\.0\.1[:/]/.test(CONFIG.vfp.apiBase + '/');
  if (url.protocol !== 'https:' && !(finto && url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw new ErroreVfp(`${operazione}: atteso un indirizzo https`);
  }
  return url;
}

// ── scarico ───────────────────────────────────────────────────────────────
const ePdf = (f) => /^\.?(pdf|p7m)$/i.test(String(campo(f, 'Extension') || '')) || /\.(pdf|p7m)$/i.test(String(campo(f, 'Name') || ''));

/** Il file da prendere: quello principale; se non e' un PDF e fra gli altri ce n'e' uno, quello. */
function scegliFile(elenco, idPrincipale) {
  const file = elenco.filter((f) => f && typeof f === 'object' && campo(f, 'Id'));
  const principale = file.find((f) => String(campo(f, 'Id')).toLowerCase() === String(idPrincipale || '').toLowerCase()) ||
    file.find((f) => campo(f, 'IsPrimary') === true) || file[0];
  if (!principale) return null;
  return ePdf(principale) ? principale : (file.find(ePdf) || principale);
}

function nomeDelFile(file, documento) {
  let nome = String(campo(file, 'Name') || campo(documento, 'Name') || 'documento').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim();
  const estensione = String(campo(file, 'Extension') || '').replace(/^\./, '');
  if (estensione && !nome.toLowerCase().endsWith('.' + estensione.toLowerCase())) nome += '.' + estensione;
  return nome.slice(0, 200);
}

/**
 * Il corpo della risposta, ma non oltre il limite: si legge a pezzi e ci si ferma appena
 * lo si supera. Dimensione dichiarata e Content-Length possono mancare o mentire, e un
 * file enorme non deve finire tutto in memoria prima di essere scartato.
 */
async function corpoEntro(res, maxByte) {
  const pezzi = [];
  let totale = 0;
  try {
    for await (const pezzo of res.body ?? []) {
      totale += pezzo.length;
      if (totale > maxByte) throw new FileTroppoGrande('il file in Viewpoint supera il limite dell\'app');   // uscire dal ciclo chiude la connessione
      pezzi.push(pezzo);
    }
  } catch (e) {
    if (e instanceof FileTroppoGrande) throw e;
    throw new ErroreVfp('scarico del file: interrotto (' + (e.name === 'TimeoutError' ? 'tempo scaduto' : e.message) + ')');
  }
  return Buffer.concat(pezzi);
}

/**
 * Scarica il file della revisione corrente di un documento.
 * @param {string} documentId  UUID del documento in VFP
 * @param {{maxByte?:number}} [limiti]
 * @returns {Promise<{dati:Buffer, nome:string, tipo:string, documento:{id:string, nome:string, revisione:string|null, revisionId:string, fileId:string}}>}
 */
export async function scaricaDocumento(documentId, { maxByte = CONFIG.maxPdfByte } = {}) {
  const id = String(documentId || '').trim();
  if (!UUID.test(id)) throw new RangeError('codice del documento non valido: Viewpoint usa codici del tipo 3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90');

  const documento = await leggi(`/vfp/api/v2/documents/${id}`, 'documento');
  const revisionId = String(campo(documento, 'CurrentRevisionId') || '');
  if (!UUID.test(revisionId)) throw new ErroreVfp('documento: Viewpoint non indica la revisione corrente', { corpo: JSON.stringify(documento).slice(0, 500) });

  let elenco = campo(documento, 'Files');
  if (!Array.isArray(elenco) || !elenco.length) {
    elenco = await leggi(`/vfp/api/v1/documents/${id}/revisions/${revisionId}/files`, 'file del documento');
  }
  const file = Array.isArray(elenco) ? scegliFile(elenco, campo(documento, 'PrimaryFileId')) : null;
  if (!file) throw new ErroreVfp('il documento non ha file da scaricare');
  const fileId = String(campo(file, 'Id'));
  if (!UUID.test(fileId)) throw new ErroreVfp('file del documento: codice del file non valido');

  const dichiarati = Number(campo(file, 'Size'));
  if (Number.isFinite(dichiarati) && dichiarati > maxByte) throw new FileTroppoGrande('il file in Viewpoint supera il limite dell\'app');

  const url = indirizzoTemporaneo(
    campo(await leggi(`/vfp/api/v1/documents/${id}/revisions/${revisionId}/files/${fileId}/bloburl`, 'indirizzo del file'), 'Url'),
    'indirizzo del file',
  );

  // Niente Authorization: l'indirizzo temporaneo e' gia' firmato e punta a un altro servizio.
  const res = await richiesta(url, {}, 'scarico del file', Math.max(CONFIG.vfp.timeoutMs, 120000));
  if (!res.ok) throw new ErroreVfp(`scarico del file -> HTTP ${res.status}`, { stato: res.status });
  if (Number(res.headers.get('content-length')) > maxByte) throw new FileTroppoGrande('il file in Viewpoint supera il limite dell\'app');
  const dati = await corpoEntro(res, maxByte);
  if (!dati.length) throw new ErroreVfp('scarico del file: file vuoto');

  const nome = nomeDelFile(file, documento);
  log.info('documento scaricato da Viewpoint For Projects', { documento: id, byte: dati.length });
  return {
    dati,
    nome,
    tipo: res.headers.get('content-type') || '',
    documento: {
      id, nome: String(campo(documento, 'Name') || ''), revisione: campo(documento, 'RevisionReference') ?? null, revisionId, fileId,
    },
  };
}

// ── navigazione: scegliere la cartella di destinazione ────────────────────
// L'archivio di Viewpoint e' un albero a livelli fissi. I percorsi sono quelli collaudati
// dall'SDK di riferimento (FieldView_Viewpoint_Connect_POC/src/vfp/client.py); solo l'ultimo
// livello, la cartella, puo' ricevere documenti.
const LIVELLI = {
  radice: { percorso: () => '/vfp/api/v1/enterprises', figli: 'azienda', nomi: ['enterprises'] },
  azienda: { percorso: (id) => `/vfp/api/v1/enterprises/${id}/sites`, figli: 'sede', nomi: ['sites'] },
  sede: { percorso: (id) => `/vfp/api/v1/sites/${id}/projects`, figli: 'progetto', nomi: ['projects'] },
  // un progetto puo' contenere altri progetti: nell'archivio Cosedil le regioni (SICILIA, UMBRIA…) sono progetti e
  // le commesse stanno dentro (visto il 29/12/2026)
  sottoprogetti: { percorso: (id) => `/vfp/api/v1/projects/${id}/childprojects`, figli: 'progetto', nomi: ['childProjects', 'projects'] },
  progetto: { percorso: (id) => `/vfp/api/v1/projects/${id}/documentfolders`, figli: 'cartella', nomi: ['documentFolders', 'folders'] },
  cartella: { percorso: (id) => `/vfp/api/v1/documentfolders/${id}/childfolders`, figli: 'cartella', nomi: ['childFolders', 'documentFolders', 'folders'] },
};
export const LIVELLI_VFP = Object.keys(LIVELLI);

/**
 * L'elenco dentro una risposta di Viewpoint: gia' un array, oppure sotto uno dei nomi attesi
 * (o i generici value/items/data/results), oppure l'unico array presente. Le rotte di
 * Viewpoint non hanno un involucro costante fra le versioni: stessa tolleranza dell'SDK.
 * @returns {object[]|null} null = forma non riconosciuta (un errore, mai "elenco vuoto")
 */
function raccolta(dati, nomi) {
  let corrente = dati;
  for (let giro = 0; giro < 4; giro++) {
    if (Array.isArray(corrente)) return corrente.every((v) => v && typeof v === 'object') ? corrente : null;
    if (!corrente || typeof corrente !== 'object') return null;
    const noto = campo(corrente, ...nomi, 'value', 'items', 'data', 'results');
    if (noto !== undefined) { corrente = noto; continue; }
    const elenchi = Object.values(corrente).filter(Array.isArray);
    if (elenchi.length !== 1) return null;
    corrente = elenchi[0];
  }
  return null;
}

/**
 * Le voci sotto un nodo dell'archivio, per costruire il menu «in quale cartella».
 * @param {string} [tipo]  uno di LIVELLI_VFP; 'radice' (predefinito) elenca le aziende
 * @param {string} [id]    UUID del nodo; non serve per 'radice'
 * @returns {Promise<{tipo:string, voci:Array<{id:string, nome:string, tipo:string, destinazione:boolean}>}>}
 *          `destinazione` = ci si possono caricare documenti (vero solo per le cartelle)
 * @throws {RangeError} tipo sconosciuto o id non valido (errore di chi chiede)
 */
export async function sfoglia(tipo = 'radice', id = '') {
  const livello = LIVELLI[tipo];
  if (!livello) throw new RangeError(`livello sconosciuto: ${tipo} (validi: ${LIVELLI_VFP.join(', ')})`);
  const codice = String(id || '').trim();
  if (tipo !== 'radice' && !UUID.test(codice)) throw new RangeError('codice non valido: Viewpoint usa codici del tipo 3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90');

  const operazione = 'elenco (' + livello.figli + ')';
  const elenco = raccolta(await leggi(livello.percorso(codice), operazione), livello.nomi);
  if (!elenco) throw new ErroreVfp(`${operazione}: risposta in una forma non riconosciuta`);
  return {
    tipo: livello.figli,
    voci: elenco
      .map((v) => ({ id: String(campo(v, 'Id') || ''), nome: String(campo(v, 'Name') || '').trim(), tipo: livello.figli, destinazione: livello.figli === 'cartella' }))
      .filter((v) => v.id)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'it')),
  };
}

/** Il nome di una persona come lo scrive Viewpoint, senza l'azienda fra parentesi: «Mario Rossi (Ditta)» -> «Mario Rossi». */
export const nomePersonaVfp = (nome) => String(nome ?? '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();

/**
 * I gruppi di distribuzione di un progetto con le loro persone (solo membri attivi o invitati).
 * Gli utenti del progetto si leggono una volta sola; se Viewpoint li nega (permessi del token)
 * i gruppi arrivano lo stesso, con le persone senza email contate in `senzaEmail`.
 */
async function gruppiDistribuzione(id, elenco, testo) {
  const gruppi = await elenco(`/vfp/api/v2/projects/${id}/distributiongroups`, 'gruppi di distribuzione');
  let utenti = [];
  try {
    utenti = raccolta(await leggi(`/vfp/api/v2/projects/${id}/users`, 'utenti del progetto'), ['users']) || [];
  } catch (e) {
    log.avviso('utenti del progetto non letti: i gruppi arrivano senza persone', { progetto: id, motivo: e.message });
  }
  const perProfilo = new Map();
  const perNome = new Map();
  for (const u of utenti) {
    const email = testo(u, 'Email').toLowerCase();
    if (!email.includes('@')) continue;
    if (testo(u, 'ProfileId')) perProfilo.set(testo(u, 'ProfileId').toLowerCase(), email);
    perNome.set(nomePersonaVfp(testo(u, 'Name')).toLowerCase(), email);
  }
  const out = [];
  for (const g of gruppi) {
    const voce = { nome: testo(g, 'Name'), tipo: 'distribuzione', persone: [], senzaEmail: 0 };
    const gid = testo(g, 'Id');
    if (UUID.test(gid)) {
      const membri = campo(await leggi(`/vfp/api/v1/distributiongroups/${gid}`, 'membri del gruppo di distribuzione'), 'Members') || [];
      const viste = new Set();
      for (const m of membri) {
        // ACTV = attivo, INV = invitato e non ancora entrato: entrambi fanno parte del gruppo
        if (!['ACTV', 'INV', ''].includes(testo(m, 'Status').toUpperCase())) continue;
        const nome = nomePersonaVfp(testo(m, 'Name'));
        const email = perProfilo.get(testo(m, 'Id').toLowerCase()) || perNome.get(nome.toLowerCase());
        if (!email) { voce.senzaEmail++; continue; }
        if (viste.has(email)) continue;
        viste.add(email);
        voce.persone.push({ email, nome });
      }
    }
    out.push(voce);
  }
  return out;
}

/**
 * Workflow, gruppi e campi personalizzati di un progetto, solo in lettura (src/struttura.js li
 * copia in SkyTower). Le API di Viewpoint danno dei workflow solo nome, descrizione, stato e
 * tipo (AvailableWorkflow dello swagger, letto il 28/12/2026): i passi e chi approva non si
 * leggono. I campi sono quelli "applicabili" al progetto, anche quelli definiti su una cartella:
 * lo stesso nome puo' tornare piu' volte, e chi li usa li unisce.
 * @param {string} progettoId  UUID del progetto
 * Dei gruppi di distribuzione legge anche le persone (GET /v1/distributiongroups/{id}, Members):
 * Viewpoint da' di ogni membro solo il codice del profilo e il nome, l'email si prende dagli utenti
 * del progetto (GET /v2/projects/{id}/users, ProfileId -> Email), e in mancanza per nome. Chi resta
 * senza email non si porta: SkyTower riconosce le persone per email (role_pending_members).
 * @returns {Promise<{workflow:Array<{nome,descrizione,attivo,tipo}>,
 *           gruppi:Array<{nome,tipo:'sicurezza'|'distribuzione',persone?:Array<{email,nome}>,senzaEmail?:number}>,
 *           campi:Array<{nome,tipo,obbligatorio,max,opzioni:string[],oggetti:string[]}>}>}
 */
export async function strutturaProgetto(progettoId) {
  const id = String(progettoId || '').trim();
  if (!UUID.test(id)) throw new RangeError('codice di progetto non valido');
  const elenco = async (percorso, cosa) => {
    const voci = raccolta(await leggi(percorso, cosa), ['workflows', 'securityGroups', 'distributionGroups', 'customFields']);
    if (!voci) throw new ErroreVfp(`${cosa}: risposta in una forma non riconosciuta`);
    return voci;
  };
  const testo = (v, ...nomi) => String(campo(v, ...nomi) ?? '').trim();
  const workflow = (await elenco(`/vfp/api/v1/projects/${id}/workflows`, 'workflow del progetto'))
    .map((w) => ({ nome: testo(w, 'Name'), descrizione: testo(w, 'Description'), attivo: testo(w, 'State').toUpperCase() === 'ACTIVE', tipo: testo(w, 'WorkflowType') }))
    .filter((w) => w.nome);
  const gruppi = [
    ...(await elenco(`/vfp/api/v2/projects/${id}/securitygroups`, 'gruppi di sicurezza')).map((g) => ({ nome: testo(g, 'Name'), tipo: 'sicurezza' })),
    ...(await gruppiDistribuzione(id, elenco, testo)),
  ].filter((g) => g.nome);
  const campi = (await elenco(`/vfp/api/v1/projects/${id}/applicablecustomfields`, 'campi personalizzati'))
    .map((c) => ({
      nome: testo(c, 'Name'), tipo: testo(c, 'DataType') || 'Text', obbligatorio: campo(c, 'IsMandatory') === true,
      max: Number(campo(c, 'MaxCharacterLength')) || null,
      opzioni: (campo(c, 'Options') || []).map((o) => String(typeof o === 'object' ? (campo(o, 'Value', 'Name') ?? '') : o).trim()).filter(Boolean),
      oggetti: (campo(c, 'ApplicableObjectTypes') || []).map(String),
    }))
    .filter((c) => c.nome);
  return { workflow, gruppi, campi };
}

/**
 * La cartella che sta a un certo percorso sotto un progetto o un'altra cartella, creando i
 * pezzi che mancano. Serve a riprodurre in Viewpoint l'albero di un archivio di partenza
 * ("Strutture/Fondazioni") senza dover preparare le cartelle a mano.
 *
 * @param {'progetto'|'cartella'} tipo  da dove si parte
 * @param {string} id                   UUID del progetto o della cartella di partenza
 * @param {string} percorso             nomi separati da "/" o "\"; vuoto = la cartella di partenza
 * @param {{crea?:boolean}} [opzioni]   crea:false = non crea niente e restituisce null se manca un pezzo
 * @returns {Promise<string|null>} UUID della cartella
 * @throws {RangeError} partenza non valida, o percorso vuoto partendo da un progetto (un progetto non riceve documenti)
 */
export async function cartellaPerPercorso(tipo, id, percorso = '', { crea = true } = {}) {
  if (tipo !== 'progetto' && tipo !== 'cartella') throw new RangeError('la partenza deve essere un progetto o una cartella');
  let corrente = String(id || '').trim();
  if (!UUID.test(corrente)) throw new RangeError('codice di partenza non valido');
  const nomi = String(percorso || '').split(/[\\/]+/).map((n) => pulisciNome(n)).filter(Boolean);
  if (!nomi.length && tipo === 'progetto') throw new RangeError('dentro un progetto serve almeno una cartella: i documenti non stanno nella radice');

  let livello = tipo;
  for (const nome of nomi) {
    const cerca = async () => (await sfoglia(livello, corrente)).voci.find((v) => v.nome.toLowerCase() === nome.toLowerCase())?.id;
    let trovata = await cerca();
    if (!trovata) {
      if (!crea) return null;
      try {
        const { dati } = await chiama('/vfp/api/v5/documentfolders', 'creazione della cartella', { metodo: 'POST', corpo: { Name: nome, ParentId: corrente } });
        trovata = String(campo(dati, 'Id') || '');
      } catch (e) {
        if (e.stato !== 409) throw e;
        trovata = await cerca();          // creata un attimo fa da un altro caricamento: si rilegge
      }
      if (!UUID.test(trovata || '')) throw new ErroreVfp(`creazione della cartella «${nome}»: Viewpoint non ha restituito il codice`);
      log.info('cartella creata in Viewpoint For Projects', { nome, sotto: corrente });
    }
    corrente = trovata;
    livello = 'cartella';
  }
  return corrente;
}

/**
 * Crea un progetto sotto una sede o un altro progetto (POST /vfp/api/v2/projects: solo ParentId e Name).
 * Nasce vuoto: cartelle e gruppi li mette applicaModelloVfp di src/struttura.js.
 * @param {{nome:string, sopra:string}} p  `sopra` = UUID della sede o del progetto che lo contiene
 * @returns {Promise<string>} UUID del progetto
 * @throws {ErroreVfp} stato 409 se li' c'e' gia' un progetto con quel nome
 */
export async function creaProgetto({ nome, sopra }) {
  if (!UUID.test(String(sopra || ''))) throw new RangeError('manca la sede in cui creare il progetto');
  const { dati } = await chiama('/vfp/api/v2/projects', 'creazione del progetto', { metodo: 'POST', corpo: { Name: pulisciNome(nome), ParentId: sopra } });
  const id = String(campo(dati, 'Id') || '');
  if (!UUID.test(id)) throw new ErroreVfp(`creazione del progetto «${nome}»: Viewpoint non ha restituito il codice`);
  log.info('progetto creato in Viewpoint For Projects', { nome, sotto: sopra });
  return id;
}

/**
 * Crea un gruppo di distribuzione vuoto in un progetto (POST /vfp/api/v1/distributiongroups).
 * Lo Swagger vuole al massimo 50 caratteri e rifiuta & < > , ' " : si tolgono qui.
 */
export async function creaGruppoDistribuzione({ nome, progettoId }) {
  if (!UUID.test(String(progettoId || ''))) throw new RangeError('codice di progetto non valido');
  const pulito = String(nome || '').replace(/[&<>,'"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim();
  await chiama('/vfp/api/v1/distributiongroups', 'creazione del gruppo di distribuzione', { metodo: 'POST', corpo: { Name: pulito, ParentId: progettoId } });
}

// ── caricamento ───────────────────────────────────────────────────────────
// Dallo Swagger pubblico (<apiBase>/swagger/docs/latest), letto il 15/12/2026. In Viewpoint
// un file non sta mai da solo in una cartella: sta dentro un DOCUMENTO, che ha REVISIONI,
// e ogni revisione ha i suoi file. Quindi caricare un file sono piu' passi:
//   GET  /vfp/api/v1/documentfolders/{cartella}/documents?name=  -> esiste gia' un documento con quel nome?
//   POST /vfp/api/v3/documents                    {ParentId, Name, ...} -> documento nuovo, con la prima revisione
//   POST /vfp/api/v4/documents/{id}/revisions     (If-Match)             -> nuova revisione di un documento che c'e' gia'
//   GET  /vfp/api/v2/documents/{id}                                      -> l'ETag da rimandare in If-Match
//   POST /vfp/api/v1/documents/{id}/files         {FileName} (If-Match)  -> indirizzo temporaneo di caricamento
//   PUT  <indirizzo temporaneo>                                          -> i byte (senza il nostro token)
// Dopo il PUT Viewpoint elabora il file (antivirus, anteprima): per qualche minuto risulta
// «Pending» a zero byte. Non e' un errore e qui non lo si aspetta.

/** Cosa fare se nella cartella c'e' gia' un documento con lo stesso nome. */
export const SE_ESISTE = ['revisione', 'salta', 'errore'];

/** Nella cartella c'e' gia' un documento con quel nome e si e' chiesto di non toccarlo: 409 per chi chiama. */
export class DocumentoEsistente extends Error {}

// Lunghezze massime dichiarate dallo Swagger (Document_Create, DocumentFolder_Create, FileUpload).
// Un valore piu' lungo fa rifiutare tutta la richiesta: meglio accorciare qui che perdere il documento.
export const LIMITI = { nome: 100, descrizione: 200, note: 50, revisione: 50, file: 256 };

/** Nome di un documento o di una cartella: senza caratteri che Windows e Viewpoint rifiutano, non piu' di 100. */
const pulisciNome = (nome, massimo = LIMITI.nome) => String(nome || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, massimo).trim();

/** Un documento con dentro l'ETag della sua ultima lettura, da usare in If-Match. */
async function leggiDocumento(id) {
  const { dati, etag } = await chiama(`/vfp/api/v2/documents/${id}`, 'documento');
  if (!etag) throw new ErroreVfp('documento: Viewpoint non ha restituito l\'ETag che serve per modificarlo');
  return { dati: dati || {}, etag };
}

/** Il documento della cartella che ha esattamente questo nome (senza badare alle maiuscole), o null. */
async function cercaDocumento(cartellaId, titolo) {
  const query = new URLSearchParams({ name: titolo, pageSize: '100' });
  const dati = await leggi(`/vfp/api/v1/documentfolders/${cartellaId}/documents?${query}`, 'ricerca del documento');
  const elenco = raccolta(dati, ['Documents']);
  if (!elenco) throw new ErroreVfp('ricerca del documento: risposta in una forma non riconosciuta');
  // Il filtro "name" di Viewpoint non e' documentato come esatto: il confronto si rifa' qui.
  const trovato = elenco.find((d) => String(campo(d, 'Name') || '').trim().toLowerCase() === titolo.toLowerCase());
  return trovato ? String(campo(trovato, 'Id') || '') : null;
}

/**
 * PUT dei byte con node:http(s), non con fetch. Misurato il 16/12/2026: con fetch, 64 PUT da
 * 32 MB (2 GB) portano il processo a 412 MB, perche' ogni corpo resta trattenuto finche' la
 * memoria non viene ripulita; con la richiesta diretta resta a 167 MB. Per un file da 5 GB fa
 * la differenza fra un server che regge e uno che si ferma.
 * Restituisce un oggetto con la stessa forma che serve qui di una risposta di fetch.
 */
function putDiretto(url, corpo, timeoutMs) {
  return new Promise((ok, no) => {
    const modulo = url.protocol === 'https:' ? https : http;
    // content-length esplicito: S3 (dove puntano gli indirizzi firmati) rifiuta i caricamenti "a flusso" senza lunghezza
    const q = modulo.request(url, { method: 'PUT', headers: { 'content-length': corpo.length } }, (r) => {
      const pezzi = [];
      r.on('data', (c) => { if (pezzi.length < 16) pezzi.push(c); });   // la risposta e' corta: un messaggio d'errore al massimo
      r.on('error', no);
      r.on('end', () => ok({
        ok: r.statusCode >= 200 && r.statusCode < 300,
        status: r.statusCode,
        headers: { get: (nome) => { const v = r.headers[nome.toLowerCase()]; return (Array.isArray(v) ? v[0] : v) ?? null; } },
        arrayBuffer: async () => Buffer.concat(pezzi),
      }));
    });
    q.setTimeout(timeoutMs, () => q.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
    q.on('error', no);
    q.end(corpo);
  });
}

/** PUT a un indirizzo temporaneo, senza il nostro token: l'indirizzo e' gia' firmato e punta a un altro servizio. */
async function metti(url, corpo, operazione) {
  const timeoutMs = Math.max(CONFIG.vfp.timeoutMs, 300000);
  let res;
  try {
    res = await putDiretto(url, corpo, timeoutMs);
  } catch (e) {
    const motivo = e.name === 'TimeoutError' ? 'nessuna risposta entro ' + Math.round(timeoutMs / 1000) + ' s' : e.message;
    throw Object.assign(new ErroreVfp(`${operazione}: connessione interrotta (${motivo})`), { riprovabile: true });
  }
  if (!res.ok) {
    await res.arrayBuffer().catch(() => {});
    throw Object.assign(new ErroreVfp(`${operazione} -> HTTP ${res.status}`, { stato: res.status }), { riprovabile: PASSEGGERI.has(res.status) });
  }
  return res;
}

/**
 * Una scrittura su un documento che vuole If-Match: rilegge il documento, prova, e se nel
 * frattempo qualcun altro lo ha modificato (412) rilegge e riprova, fino a VFP_TENTATIVI volte.
 * @param {string} id  UUID del documento
 * @param {(etag:string) => Promise<any>} scrivi  la scrittura, con l'ETag appena letto
 * @param {{dati:object, etag:string}} [giaLetto]  il documento, se chi chiama lo ha appena letto: risparmia una richiesta
 */
async function conEtag(id, scrivi, giaLetto) {
  for (let tentativo = 1; ; tentativo++) {
    const documento = (tentativo === 1 && giaLetto) || await leggiDocumento(id);
    try {
      return { esito: await scrivi(documento.etag), documento };
    } catch (e) {
      if (e.stato !== 412 || tentativo >= CONFIG.vfp.tentativi) throw e;
    }
  }
}

/**
 * Manda i byte di un file dentro la revisione corrente di un documento.
 * Fino a VFP_MULTIPART_MB in un colpo solo; oltre, a pezzi (un pezzo alla volta in memoria),
 * come chiede Viewpoint per i file grandi. Un pezzo che non passa si riprova da solo.
 * @param {string} id        UUID del documento
 * @param {string} file      nome del file
 * @param {{contenuto?:Buffer, percorso?:string, byte:number}} da  i byte in memoria, oppure il file sul disco
 * @returns {Promise<object>} il documento com'era all'ultima lettura (per revisione e codici da restituire)
 */
async function mandaFile(id, file, { contenuto, percorso, byte }) {
  if (byte <= CONFIG.vfp.multipartByte) {
    const dati = contenuto ?? await fsp.readFile(percorso);
    for (let tentativo = 1; ; tentativo++) {
      try {
        // A ogni tentativo un indirizzo nuovo: quello vecchio potrebbe aver gia' ricevuto meta' file.
        const { esito: indirizzo, documento } = await conEtag(id, (etag) => chiama(`/vfp/api/v1/documents/${id}/files`, 'richiesta di caricamento', {
          metodo: 'POST', ifMatch: etag, corpo: { FileName: file },
        }));
        await metti(indirizzoTemporaneo(campo(indirizzo.dati, 'Url'), 'richiesta di caricamento'), dati, 'caricamento del file');
        return documento.dati;
      } catch (e) {
        if (!e.riprovabile || tentativo >= CONFIG.vfp.tentativi) throw e;
        log.avviso(`caricamento di «${file}» non riuscito, riprovo (${tentativo}/${CONFIG.vfp.tentativi}): ${e.message}`);
        await pausa(tentativo);
      }
    }
  }

  // ── a pezzi ──
  //   POST /vfp/api/v1/documents/{id}/files/multipart              {FileName, PartCount} -> {Key, UploadId, PartUrls[]}
  //   PUT  <PartUrls[n]>                                            -> ETag del pezzo
  //   POST /vfp/api/v1/documents/{id}/files/completemultipartupload {Key, UploadId, Parts:[{PartNumber, ETag}]}
  const pezzo = CONFIG.vfp.parteByte;
  const quanti = Math.ceil(byte / pezzo);
  const { esito: avvio, documento } = await conEtag(id, (etag) => chiama(`/vfp/api/v1/documents/${id}/files/multipart`, 'avvio del caricamento a pezzi', {
    metodo: 'POST', ifMatch: etag, corpo: { FileName: file, PartCount: quanti },
  }));
  const indirizzi = campo(avvio.dati, 'PartUrls');
  const chiave = campo(avvio.dati, 'Key');
  const caricamento = campo(avvio.dati, 'UploadId');
  if (!Array.isArray(indirizzi) || indirizzi.length !== quanti || !chiave || !caricamento) {
    throw new ErroreVfp('avvio del caricamento a pezzi: risposta incompleta', { corpo: JSON.stringify(avvio.dati ?? null).slice(0, 500) });
  }

  const parti = [];
  const mano = contenuto ? null : await fsp.open(percorso, 'r');
  // Un solo blocco di memoria per tutti i pezzi, riusato: con un blocco nuovo a ogni pezzo un
  // file da 2 GB ne lascerebbe in giro decine prima che la memoria venga ripulita.
  const blocco = contenuto ? null : Buffer.allocUnsafe(Math.min(pezzo, byte));
  try {
    for (let n = 0; n < quanti; n++) {
      const lungo = Math.min(pezzo, byte - n * pezzo);
      let dati;
      if (contenuto) {
        dati = contenuto.subarray(n * pezzo, n * pezzo + lungo);
      } else {
        dati = blocco.subarray(0, lungo);
        const { bytesRead } = await mano.read(dati, 0, lungo, n * pezzo);
        // il file e' stato accorciato mentre lo si caricava: meglio fermarsi che mandare un file monco
        if (bytesRead !== lungo) throw new ErroreVfp(`caricamento a pezzi: «${file}» è cambiato durante il caricamento`);
      }
      const url = indirizzoTemporaneo(indirizzi[n], 'avvio del caricamento a pezzi');
      for (let tentativo = 1; ; tentativo++) {
        try {
          const res = await metti(url, dati, `caricamento del pezzo ${n + 1} di ${quanti}`);
          const etag = res.headers.get('etag');
          if (!etag) throw new ErroreVfp(`caricamento del pezzo ${n + 1} di ${quanti}: manca l'ETag del pezzo`);
          parti.push({ PartNumber: n + 1, ETag: etag });
          break;
        } catch (e) {
          if (!e.riprovabile || tentativo >= CONFIG.vfp.tentativi) throw e;
          log.avviso(`${e.message}, riprovo (${tentativo}/${CONFIG.vfp.tentativi})`);
          await pausa(tentativo);
        }
      }
    }
  } finally {
    await mano?.close();
  }
  await conEtag(id, (etag) => chiama(`/vfp/api/v1/documents/${id}/files/completemultipartupload`, 'chiusura del caricamento a pezzi', {
    metodo: 'POST', ifMatch: etag, corpo: { Key: chiave, UploadId: caricamento, Parts: parti },
  }));
  return documento.dati;
}

/**
 * Carica un file in una cartella di Viewpoint For Projects.
 *
 * Se nella cartella non c'e' un documento con quel titolo lo crea; se c'e', decide `seEsiste`:
 * 'revisione' (predefinito) aggiunge una revisione nuova con il file, 'salta' non fa niente,
 * 'errore' lancia DocumentoEsistente. Due casi a parte:
 *  - un documento rimasto senza file (un caricamento precedente interrotto dopo la creazione)
 *    viene completato, senza una revisione in piu';
 *  - con `seIdentico`, un documento che ha gia' un file con lo stesso nome e lo stesso peso
 *    viene lasciato com'e' (esito 'identico'): serve a chi ripete un travaso senza piu' il
 *    registro, per non raddoppiare ogni documento con una revisione uguale alla precedente.
 *
 * Il file arriva in memoria (`contenuto`, dalle rotte) oppure dal disco (`percorso`, dal
 * travaso): dal disco non si tiene mai in memoria piu' di un pezzo, qualunque sia il peso.
 *
 * @param {object} p
 * @param {string} p.cartellaId    UUID della cartella di destinazione
 * @param {string} p.nomeFile      nome del file, con l'estensione
 * @param {Buffer} [p.contenuto]   i byte del file, oppure
 * @param {string} [p.percorso]    il file sul disco del server
 * @param {string} [p.titolo]      nome del documento in Viewpoint; predefinito: il nome del file senza estensione
 * @param {string} [p.descrizione] descrizione del documento (solo alla creazione)
 * @param {string} [p.revisione]   sigla della revisione (es. "C01"); se manca decide Viewpoint
 * @param {string} [p.note]        note della revisione (Viewpoint ne accetta 50 caratteri: il resto si taglia)
 * @param {'revisione'|'salta'|'errore'} [p.seEsiste]
 * @param {boolean} [p.seIdentico] true = non toccare un documento che ha gia' questo file (stesso nome e peso)
 * @param {number} [p.maxByte]     limite di dimensione; predefinito VFP_MAX_UPLOAD_MB per i file in memoria, VFP_MAX_FILE_MB per quelli sul disco
 * @returns {Promise<{esito:'creato'|'revisionato'|'completato'|'saltato'|'identico', documento:{id:string, titolo:string, cartellaId:string, revisionId:string|null, revisione:string|null}, file:{nome:string, byte:number}|null}>}
 * @throws {RangeError} parametri sbagliati · {FileTroppoGrande} · {DocumentoEsistente} · {ErroreVfp} errore di Viewpoint
 */
export async function caricaDocumento({
  cartellaId, nomeFile, contenuto, percorso, titolo, descrizione, revisione, note, seEsiste = 'revisione', seIdentico = false, maxByte,
}) {
  const cartella = String(cartellaId || '').trim();
  if (!UUID.test(cartella)) throw new RangeError('cartella di destinazione non valida: serve il codice della cartella di Viewpoint');
  const file = pulisciNome(nomeFile, LIMITI.file);
  if (!file) throw new RangeError('manca il nome del file');
  if (contenuto !== undefined && !Buffer.isBuffer(contenuto)) throw new RangeError('il file è vuoto');
  if (contenuto === undefined && !percorso) throw new RangeError('il file è vuoto');
  const byte = contenuto ? contenuto.length : (await fsp.stat(percorso)).size;
  if (!byte) throw new RangeError('il file è vuoto');
  if (byte > (maxByte ?? (contenuto ? CONFIG.vfp.maxUploadByte : CONFIG.vfp.maxFileByte))) throw new FileTroppoGrande('il file supera il limite di caricamento verso Viewpoint');
  if (!SE_ESISTE.includes(seEsiste)) throw new RangeError(`se_esiste sconosciuto: ${seEsiste} (validi: ${SE_ESISTE.join(', ')})`);
  const nomeDocumento = pulisciNome(titolo) || pulisciNome(file.replace(/\.[^.]+$/, '')) || pulisciNome(file);

  // Campi facoltativi: si mandano solo se valorizzati (per non sovrascrivere i predefiniti della
  // cartella) e accorciati alla lunghezza che Viewpoint accetta.
  const facoltativi = (voci) => Object.fromEntries(Object.entries(voci)
    .map(([k, [v, massimo]]) => [k, String(v ?? '').trim().slice(0, massimo).trim()]).filter(([, v]) => v));
  const dellaRevisione = { RevisionReference: [revisione, LIMITI.revisione], Notes: [note, LIMITI.note] };
  const riferimenti = (dati) => ({ id, titolo: nomeDocumento, cartellaId: cartella, revisionId: campo(dati, 'CurrentRevisionId') ?? null, revisione: campo(dati, 'RevisionReference') ?? null });

  let esito;
  let id = await cercaDocumento(cartella, nomeDocumento);
  if (id && !UUID.test(id)) throw new ErroreVfp('ricerca del documento: codice del documento non valido');

  if (!id) {
    try {
      const { dati: creato } = await chiama('/vfp/api/v3/documents', 'creazione del documento', {
        metodo: 'POST',
        corpo: { ParentId: cartella, Name: nomeDocumento, ...facoltativi({ Description: [descrizione, LIMITI.descrizione], ...dellaRevisione }) },
      });
      id = String(campo(creato, 'Id') || '');
      if (!UUID.test(id)) throw new ErroreVfp('creazione del documento: Viewpoint non ha restituito il codice del documento');
      esito = 'creato';
    } catch (e) {
      if (e.stato !== 409) throw e;
      // 409: il documento c'e'. O la ricerca non l'ha visto, o l'abbiamo creato noi un attimo fa
      // con una richiesta la cui risposta si e' persa (e che e' stata riprovata). Si ricerca:
      // se si trova, si prosegue come per un documento esistente.
      id = await cercaDocumento(cartella, nomeDocumento);
      if (!id || !UUID.test(id)) throw new ErroreVfp(`creazione del documento: in Viewpoint esiste già un documento «${nomeDocumento}» in questa cartella`, { stato: 409, corpo: e.corpo });
    }
  }

  if (!esito) {
    const esistente = await leggiDocumento(id);
    const suoi = Array.isArray(campo(esistente.dati, 'Files')) ? campo(esistente.dati, 'Files') : [];
    // Stesso nome e stesso peso. Un file appena caricato risulta «Pending» a zero byte finche'
    // Viewpoint lo elabora: anche quello vale come "c'e' gia'".
    const identico = seIdentico && suoi.some((f) => String(campo(f, 'Name') || '').toLowerCase() === file.toLowerCase() &&
      (Number(campo(f, 'Size')) === byte || Number(campo(f, 'Size')) === 0 || /pending/i.test(String(campo(f, 'Status') || ''))));
    if (!suoi.length) {
      esito = 'completato';
    } else if (identico) {
      return { esito: 'identico', file: null, documento: riferimenti(esistente.dati) };
    } else if (seEsiste === 'salta') {
      log.info('Viewpoint: documento già presente, non toccato', { documento: id, cartella });
      return { esito: 'saltato', file: null, documento: riferimenti(esistente.dati) };
    } else if (seEsiste === 'errore') {
      throw new DocumentoEsistente(`nella cartella c'è già un documento «${nomeDocumento}»`);
    } else {
      try {
        await conEtag(id, (etag) => chiama(`/vfp/api/v4/documents/${id}/revisions`, 'nuova revisione', {
          metodo: 'POST', ifMatch: etag, corpo: facoltativi(dellaRevisione),
        }), esistente);
      } catch (e) {
        if (e.stato === 409) throw new ErroreVfp(`nuova revisione: il documento «${nomeDocumento}» ha già una revisione con questa sigla`, { stato: 409, corpo: e.corpo });
        throw e;
      }
      esito = 'revisionato';
    }
  }

  // Da qui il documento (o la revisione) esiste gia': se il file non arriva, il messaggio deve
  // dirlo, perche' in Viewpoint resta un documento senza file. Ripetere la richiesta lo completa.
  let dati;
  try {
    dati = await mandaFile(id, file, { contenuto, percorso, byte });
  } catch (e) {
    if (!(e instanceof ErroreVfp)) throw e;
    throw new ErroreVfp(`${e.message}. In Viewpoint il documento «${nomeDocumento}» è rimasto senza file: ripetere il caricamento lo completa`, { stato: e.stato, corpo: e.corpo });
  }

  log.info('file caricato in Viewpoint For Projects', { documento: id, cartella, esito, byte });
  return { esito, file: { nome: file, byte }, documento: riferimenti(dati) };
}

/**
 * Quanti byte Viewpoint dice di avere per il file corrente di un documento (il piu' grande, se sono piu' di uno).
 * Serve al protocollo automatico per accorgersi del guasto dei file vuoti (docs/RICHIESTE-TRIMBLE.md): lo
 * storage accetta i byte, ma il documento resta a 0.
 */
export async function pesoDocumento(id) {
  const { dati } = await leggiDocumento(id);
  const file = campo(dati, 'Files');
  return Array.isArray(file) ? Math.max(0, ...file.map((f) => Number(campo(f, 'Size')) || 0)) : 0;
}

/** Solo per i test: azzera la cache del token. */
export function _svuotaCacheToken() {
  tokenCache = { valore: null, scadenza: 0 };
  accessoInCorso = null;
  refreshInMemoria = null;
}
