// "><(((º> sabusabu <º)))><"
// Viewpoint For Projects: scarico del file di un documento, navigazione dell'archivio
// (aziende, sedi, progetti, cartelle) e caricamento di un file in una cartella.
// Lo usano src/rotte/vfp.js (API) e src/destinazione.js (consegna del file prodotto).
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
async function chiama(percorso, operazione, { metodo = 'GET', corpo, ifMatch, riprovato = false } = {}) {
  const intestazioni = { accept: 'application/json', authorization: `Bearer ${await token()}` };
  if (corpo !== undefined) intestazioni['content-type'] = 'application/json';
  if (ifMatch) intestazioni['if-match'] = ifMatch;

  const res = await richiesta(CONFIG.vfp.apiBase + percorso, {
    method: metodo, headers: intestazioni, body: corpo === undefined ? undefined : JSON.stringify(corpo),
  }, operazione);
  if (res.status === 401 && !riprovato) {
    await token({ forza: true });
    return chiama(percorso, operazione, { metodo, corpo, ifMatch, riprovato: true });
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

/** Nome di un documento o di un file: senza caratteri che Windows e Viewpoint rifiutano, non piu' di 200. */
const pulisciNome = (nome) => String(nome || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, 200);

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
 * Carica un file in una cartella di Viewpoint For Projects.
 *
 * Se nella cartella non c'e' un documento con quel titolo lo crea; se c'e', decide `seEsiste`:
 * 'revisione' (predefinito) aggiunge una revisione nuova con il file, 'salta' non fa niente,
 * 'errore' lancia DocumentoEsistente. Caso a parte: un documento rimasto senza file (un
 * caricamento precedente interrotto dopo la creazione) viene completato, senza una revisione
 * in piu' — cosi' ripetere una richiesta fallita non lascia revisioni vuote.
 *
 * @param {object} p
 * @param {string} p.cartellaId    UUID della cartella di destinazione
 * @param {string} p.nomeFile      nome del file, con l'estensione
 * @param {Buffer} p.contenuto     i byte del file
 * @param {string} [p.titolo]      nome del documento in Viewpoint; predefinito: il nome del file senza estensione
 * @param {string} [p.descrizione] descrizione del documento (solo alla creazione)
 * @param {string} [p.revisione]   sigla della revisione (es. "C01"); se manca decide Viewpoint
 * @param {string} [p.note]        note della revisione
 * @param {'revisione'|'salta'|'errore'} [p.seEsiste]
 * @param {number} [p.maxByte]     limite di dimensione; predefinito VFP_MAX_UPLOAD_MB
 * @returns {Promise<{esito:'creato'|'revisionato'|'completato'|'saltato', documento:{id:string, titolo:string, cartellaId:string, revisionId:string|null, revisione:string|null}, file:{nome:string, byte:number}|null}>}
 * @throws {RangeError} parametri sbagliati · {FileTroppoGrande} · {DocumentoEsistente} · {ErroreVfp} errore di Viewpoint
 */
export async function caricaDocumento({
  cartellaId, nomeFile, contenuto, titolo, descrizione, revisione, note, seEsiste = 'revisione', maxByte = CONFIG.vfp.maxUploadByte,
}) {
  const cartella = String(cartellaId || '').trim();
  if (!UUID.test(cartella)) throw new RangeError('cartella di destinazione non valida: serve il codice della cartella di Viewpoint');
  const file = pulisciNome(nomeFile);
  if (!file) throw new RangeError('manca il nome del file');
  if (!Buffer.isBuffer(contenuto) || !contenuto.length) throw new RangeError('il file è vuoto');
  if (contenuto.length > maxByte) throw new FileTroppoGrande('il file supera il limite di caricamento verso Viewpoint');
  if (!SE_ESISTE.includes(seEsiste)) throw new RangeError(`se_esiste sconosciuto: ${seEsiste} (validi: ${SE_ESISTE.join(', ')})`);
  const nomeDocumento = pulisciNome(titolo) || file.replace(/\.[^.]+$/, '') || file;

  // Campi facoltativi: si mandano solo se valorizzati, per non sovrascrivere i predefiniti della cartella.
  const facoltativi = (voci) => Object.fromEntries(Object.entries(voci).filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => [k, String(v).trim()]));

  let esito;
  let id = await cercaDocumento(cartella, nomeDocumento);
  if (id && !UUID.test(id)) throw new ErroreVfp('ricerca del documento: codice del documento non valido');

  if (!id) {
    let creato;
    try {
      ({ dati: creato } = await chiama('/vfp/api/v3/documents', 'creazione del documento', {
        metodo: 'POST',
        corpo: { ParentId: cartella, Name: nomeDocumento, ...facoltativi({ Description: descrizione, RevisionReference: revisione, Notes: note }) },
      }));
    } catch (e) {
      // 409: il documento esiste ma la ricerca non l'ha visto (permessi, o creato un attimo fa da altri).
      if (e.stato === 409) throw new ErroreVfp(`creazione del documento: in Viewpoint esiste già un documento «${nomeDocumento}» in questa cartella`, { stato: 409, corpo: e.corpo });
      throw e;
    }
    id = String(campo(creato, 'Id') || '');
    if (!UUID.test(id)) throw new ErroreVfp('creazione del documento: Viewpoint non ha restituito il codice del documento');
    esito = 'creato';
  } else {
    const esistente = await leggiDocumento(id);
    const haFile = Array.isArray(campo(esistente.dati, 'Files')) && campo(esistente.dati, 'Files').length > 0;
    if (!haFile) {
      esito = 'completato';
    } else if (seEsiste === 'salta') {
      log.info('Viewpoint: documento già presente, non toccato', { documento: id, cartella });
      return {
        esito: 'saltato', file: null,
        documento: { id, titolo: nomeDocumento, cartellaId: cartella, revisionId: campo(esistente.dati, 'CurrentRevisionId') ?? null, revisione: campo(esistente.dati, 'RevisionReference') ?? null },
      };
    } else if (seEsiste === 'errore') {
      throw new DocumentoEsistente(`nella cartella c'è già un documento «${nomeDocumento}»`);
    } else {
      try {
        await chiama(`/vfp/api/v4/documents/${id}/revisions`, 'nuova revisione', {
          metodo: 'POST', ifMatch: esistente.etag, corpo: facoltativi({ RevisionReference: revisione, Notes: note }),
        });
      } catch (e) {
        if (e.stato === 409) throw new ErroreVfp(`nuova revisione: il documento «${nomeDocumento}» ha già una revisione con questa sigla`, { stato: 409, corpo: e.corpo });
        throw e;
      }
      esito = 'revisionato';
    }
  }

  // Da qui il documento (o la revisione) esiste gia': se il file non arriva, il messaggio deve
  // dirlo, perche' in Viewpoint resta un documento senza file. Ripetere la richiesta lo completa.
  let documento;
  try {
    let indirizzo;
    for (let tentativo = 0; ; tentativo++) {
      documento = await leggiDocumento(id);     // riletto ogni volta: creazione e revisione cambiano l'ETag
      try {
        ({ dati: indirizzo } = await chiama(`/vfp/api/v1/documents/${id}/files`, 'richiesta di caricamento', {
          metodo: 'POST', ifMatch: documento.etag, corpo: { FileName: file },
        }));
        break;
      } catch (e) {
        // 412: qualcuno ha modificato il documento fra la lettura e la scrittura. Si rilegge una volta.
        if (e.stato !== 412 || tentativo > 0) throw e;
      }
    }
    const url = indirizzoTemporaneo(campo(indirizzo, 'Url'), 'richiesta di caricamento');
    // Niente Authorization: l'indirizzo temporaneo e' gia' firmato e punta a un altro servizio.
    const res = await richiesta(url, { method: 'PUT', body: contenuto }, 'caricamento del file', Math.max(CONFIG.vfp.timeoutMs, 300000));
    if (!res.ok) throw new ErroreVfp(`caricamento del file -> HTTP ${res.status}`, { stato: res.status });
  } catch (e) {
    if (!(e instanceof ErroreVfp)) throw e;
    throw new ErroreVfp(`${e.message}. In Viewpoint il documento «${nomeDocumento}» è rimasto senza file: ripetere il caricamento lo completa`, { stato: e.stato, corpo: e.corpo });
  }

  log.info('file caricato in Viewpoint For Projects', { documento: id, cartella, esito, byte: contenuto.length });
  return {
    esito,
    file: { nome: file, byte: contenuto.length },
    documento: {
      id, titolo: nomeDocumento, cartellaId: cartella,
      revisionId: campo(documento.dati, 'CurrentRevisionId') ?? null, revisione: campo(documento.dati, 'RevisionReference') ?? null,
    },
  };
}

/** Solo per i test: azzera la cache del token. */
export function _svuotaCacheToken() {
  tokenCache = { valore: null, scadenza: 0 };
}
