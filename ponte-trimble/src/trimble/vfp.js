// Viewpoint For Projects: scarico del file di un documento.
//
// Accesso: STS con utente e password (flusso collaudato dall'SDK di riferimento,
// FieldView_Viewpoint_Connect_POC/src/vfp). Token in memoria, mai su disco ne' nei log.
// Scarico, dallo Swagger pubblico (<apiBase>/swagger/docs/latest):
//   GET /vfp/api/v2/documents/{id}                                  -> revisione corrente, file
//   GET /vfp/api/v1/documents/{id}/revisions/{rev}/files            -> elenco file, se serve
//   GET /vfp/api/v1/documents/{id}/revisions/{rev}/files/{f}/bloburl -> indirizzo temporaneo
//   GET <indirizzo temporaneo>                                       -> i byte (senza il nostro token)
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

export function mancanzeVfp() {
  return [!CONFIG.vfp.username && 'VFP_USERNAME', !CONFIG.vfp.password && 'VFP_PASSWORD'].filter(Boolean);
}
export const vfpConfigurato = () => mancanzeVfp().length === 0;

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
    throw new ErroreVfp(`${operazione}: Viewpoint non raggiungibile (${motivo})`);
  }
}

// ── token ─────────────────────────────────────────────────────────────────
let tokenCache = { valore: null, scadenza: 0 };

export async function token({ forza = false } = {}) {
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

/** GET autenticata che restituisce JSON; su 401 rinnova il token una volta sola. */
async function leggi(percorso, operazione, riprovato = false) {
  const res = await richiesta(CONFIG.vfp.apiBase + percorso, {
    headers: { accept: 'application/json', authorization: `Bearer ${await token()}` },
  }, operazione);
  if (res.status === 401 && !riprovato) {
    await token({ forza: true });
    return leggi(percorso, operazione, true);
  }
  const testo = await res.text();
  if (res.status === 404) throw new ErroreVfp(`${operazione}: non trovato in Viewpoint (o non visibile all'utente configurato)`, { stato: 404 });
  if (res.status === 401 || res.status === 403) throw new ErroreVfp(`${operazione}: l'utente configurato non ha accesso`, { stato: res.status, corpo: testo.slice(0, 500) });
  if (!res.ok) throw new ErroreVfp(`${operazione} -> HTTP ${res.status}`, { stato: res.status, corpo: testo.slice(0, 500) });
  try {
    return JSON.parse(testo);
  } catch {
    throw new ErroreVfp(`${operazione}: risposta non JSON`, { corpo: testo.slice(0, 500) });
  }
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

  const indirizzo = campo(await leggi(`/vfp/api/v1/documents/${id}/revisions/${revisionId}/files/${fileId}/bloburl`, 'indirizzo del file'), 'Url');
  let url;
  try { url = new URL(String(indirizzo)); } catch { throw new ErroreVfp('indirizzo del file: Viewpoint non ha restituito un indirizzo valido'); }
  // L'indirizzo arriva da fuori: solo https. Unica eccezione, per i test con un Viewpoint
  // finto: se anche VFP_API_BASE e' un http locale, l'indirizzo puo' esserlo.
  const finto = /^http:\/\/127\.0\.0\.1[:/]/.test(CONFIG.vfp.apiBase + '/');
  if (url.protocol !== 'https:' && !(finto && url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw new ErroreVfp('indirizzo del file: atteso un indirizzo https');
  }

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

/** Solo per i test: azzera la cache del token. */
export function _svuotaCacheToken() {
  tokenCache = { valore: null, scadenza: 0 };
}
