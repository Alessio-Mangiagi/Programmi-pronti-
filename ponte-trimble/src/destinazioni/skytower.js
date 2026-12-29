// "><(((º> sabusabu <º)))><"
// SkyTower (il CDE della suite Cosedil) come destinazione dei trasferimenti di cartelle.
//
// Stessa forma del client di Viewpoint (src/trimble/vfp.js), cosi' il motore del travaso
// (src/travaso.js) e la pagina Trasferimento non sanno con chi parlano: sfoglia(),
// cartellaPerPercorso(), caricaDocumento(), LIMITI. Il registro delle destinazioni e'
// src/destinazioni/index.js.
//
// Parla con le rotte /suite di SkyTower (skytower/apps/api/cde_api/modules/suite.py) con il
// token di servizio della suite (shared/suite/suite_link.js: SUITE_TOKEN o shared/suite/.token,
// indirizzo SUITE_URL_SKYTOWER). Ogni chiamata porta l'utente del portale che ha avviato il
// trasferimento: SkyTower la esegue con i SUOI permessi, o con l'utente tecnico
// CDE_SUITE_USER_EMAIL se quell'utente in SkyTower non c'e'.
//
// Differenze da Viewpoint che contano:
//  - si parte dalla COMMESSA (il progetto SkyTower con quel codice nella scheda Suite);
//  - il nome del file in SkyTower diventa il codice a norma ISO 19650: per riconoscere un
//    documento gia' portato si usa il TITOLO (che qui e' il nome del file senza estensione);
//  - un file passa tutto in una richiesta: tetto SKYTOWER_MAX_FILE_MB, uguale a quello che
//    SkyTower accetta dalla suite (CDE_SUITE_UPLOAD_MAX_BYTES, 4 GB in locale);
//  - i documenti arrivano in stato WIP, come ogni caricamento in SkyTower.
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import { CONFIG } from '../config.js';
import { log } from '../log.js';
import { ErroreTrimble } from '../trimble/client.js';
import { FileTroppoGrande, DocumentoEsistente } from '../trimble/vfp.js';

const require = createRequire(import.meta.url);
const suite = require('../../../shared/suite/suite_link.js');

/** Errore di SkyTower: e' un ErroreTrimble, quindi il gestore del server lo tratta come 502 (guasto a monte). */
export class ErroreSkyTower extends ErroreTrimble {
  constructor(messaggio, opzioni) {
    super(messaggio, opzioni);
    this.name = 'ErroreSkyTower';
  }
}

// Lunghezze massime delle rotte /suite (Query/Field in suite.py): oltre, SkyTower rifiuta la richiesta.
export const LIMITI = { nome: 300, file: 255, descrizione: 4000 };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Una cartella SkyTower qui si indica come "CODICE|uuid": le rotte /suite vogliono sempre la
// commessa, e la pagina deve poter rimandare l'id cosi' com'e'. Il codice non contiene mai "|".
const SEP = '|';
const CODICE = /^[^|/\\?#%\u0000-\u001f]{1,60}$/;

export const idCartella = (codice, uuid) => codice + SEP + uuid;
/** {codice, cartella} da un id di cartella, o RangeError. */
function apriCartella(id) {
  const [codice, cartella, ...resto] = String(id || '').split(SEP);
  if (resto.length || !CODICE.test(codice || '') || !UUID.test(cartella || '')) throw new RangeError('cartella di SkyTower non valida');
  return { codice, cartella };
}

// I file grandi si mandano uno per volta, anche se il travaso ne porta quattro insieme: SkyTower in locale li tiene
// in memoria mentre li compone, e quattro da 1,9 GB insieme fermerebbero il computer.
const GRANDE = 200 * 1024 * 1024;
let codaGrandi = Promise.resolve();
function unoPerVolta(lavoro) {
  const mio = codaGrandi.then(lavoro);
  codaGrandi = mio.catch(() => {});
  return mio;
}
/** Tempo massimo di un caricamento: almeno 5 minuti, e per i file grandi 1 secondo ogni 2 MB. */
const attesaCarico = (byte) => Math.max(CONFIG.vfp.timeoutMs, 300000, Math.ceil(byte / 2e6) * 1000);

/** La destinazione indicata dalla pagina e' fatta bene? (non dice se esiste: quello lo dice SkyTower) */
export function destinazioneValida(tipo, id) {
  if (tipo === 'progetto') return CODICE.test(String(id || ''));
  if (tipo === 'cartella') { try { apriCartella(id); return true; } catch { return false; } }
  return false;
}

/** SkyTower si raggiunge con il token di servizio: nel .env non c'e' niente da compilare. */
export const configurato = () => true;
export const mancanze = () => [];
export const host = () => { try { return new URL(suite.urlApi('skytower')).host; } catch { return null; } };
/** SkyTower risponde? (accesa o spenta: 2 secondi al massimo) */
export const raggiungibile = () => suite.raggiungibile('skytower', 2000);

const pulisciNome = (nome, massimo) => String(nome || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, massimo).trim();
const PASSEGGERI = new Set([429, 500, 502, 503, 504]);
const pausa = (tentativo) => new Promise((ok) => setTimeout(ok, Math.min(CONFIG.vfp.attesaMs * 2 ** (tentativo - 1), CONFIG.vfp.attesaMaxMs)));

/**
 * Il client SkyTower per un utente: le chiamate portano i suoi header (X-Suite-Utente/-Email),
 * cosi' SkyTower registra e autorizza a nome suo.
 * @param {{utente?:string, nome?:string, email?:string}} [chi]
 */
export function conUtente(chi = {}) {
  const intestazioni = { utente: chi.utente || undefined, nome: chi.nome || undefined, email: chi.email || undefined };

  /**
   * Chiamata a SkyTower. I guasti passeggeri (spenta un attimo, 5xx, 429) si riprovano con le
   * stesse regole di Viewpoint (VFP_TENTATIVI, VFP_ATTESA_MS); `rifare: false` per le
   * scritture che non si possono ripetere alla cieca (il caricamento: lo gestisce chi chiama).
   */
  async function chiama(metodo, percorso, opzioni = {}, { rifare = true, operazione = percorso } = {}) {
    for (let tentativo = 1; ; tentativo++) {
      try {
        return await suite.chiama('skytower', metodo, percorso, { ...intestazioni, timeout: 30000, ...opzioni });
      } catch (e) {
        const stato = Number(e?.stato) || 0;
        if (rifare && PASSEGGERI.has(stato) && tentativo < CONFIG.vfp.tentativi) {
          log.avviso(`SkyTower, ${operazione} -> ${stato}, riprovo (${tentativo}/${CONFIG.vfp.tentativi})`);
          await pausa(tentativo);
          continue;
        }
        throw new ErroreSkyTower(`${operazione}: ${e?.messaggio || e?.message || e}`, { stato });
      }
    }
  }

  /** Le voci sotto un nodo: 'radice' = le commesse, 'progetto' = le cartelle in radice, 'cartella' = le sottocartelle. */
  async function sfoglia(tipo = 'radice', id = '') {
    if (tipo === 'radice') {
      const commesse = await chiama('GET', '/suite/commesse', {}, { operazione: 'elenco delle commesse' });
      return {
        tipo: 'progetto',
        voci: (Array.isArray(commesse) ? commesse : []).filter((c) => CODICE.test(String(c.commessa || '')))
          .map((c) => ({ id: String(c.commessa), nome: `${c.commessa} · ${c.name}`, tipo: 'progetto', destinazione: false }))
          .sort((a, b) => a.nome.localeCompare(b.nome, 'it')),
      };
    }
    let codice;
    let parametri = {};
    if (tipo === 'progetto') {
      if (!CODICE.test(String(id || ''))) throw new RangeError('commessa non valida');
      codice = String(id);
    } else if (tipo === 'cartella') {
      const aperta = apriCartella(id);
      codice = aperta.codice;
      parametri = { parent_id: aperta.cartella };
    } else {
      throw new RangeError(`livello sconosciuto: ${tipo}`);
    }
    const dati = await chiama('GET', `/suite/commesse/${encodeURIComponent(codice)}/cartelle`, { parametri }, { operazione: 'elenco delle cartelle' });
    return {
      tipo: 'cartella',
      voci: (dati?.cartelle || []).map((c) => ({ id: idCartella(codice, c.id), nome: c.name, tipo: 'cartella', destinazione: Boolean(c.scrivibile) })),
    };
  }

  /**
   * La cartella a un percorso sotto una commessa o una cartella, creando i pezzi che mancano.
   * La creazione in SkyTower e' idempotente (stesso nome = stessa cartella), quindi non serve
   * cercare prima: si chiede e basta, un livello alla volta.
   */
  async function cartellaPerPercorso(tipo, id, percorso = '') {
    let codice;
    let padre = null;
    if (tipo === 'progetto') {
      if (!CODICE.test(String(id || ''))) throw new RangeError('commessa non valida');
      codice = String(id);
    } else if (tipo === 'cartella') {
      ({ codice, cartella: padre } = apriCartella(id));
    } else {
      throw new RangeError('la partenza deve essere una commessa o una cartella');
    }
    const nomi = String(percorso || '').split(/[\\/]+/).map((n) => pulisciNome(n, 200)).filter((n) => n && n !== '.' && n !== '..');
    if (!nomi.length && !padre) throw new RangeError('dentro una commessa serve almeno una cartella: i documenti non stanno nella radice');
    for (const nome of nomi) {
      const creata = await chiama('POST', `/suite/commesse/${encodeURIComponent(codice)}/cartelle`, { dati: { nome, parent_id: padre } },
        { operazione: `cartella «${nome}»` });
      if (!UUID.test(String(creata?.id || ''))) throw new ErroreSkyTower(`cartella «${nome}»: SkyTower non ha restituito il codice`);
      padre = creata.id;
    }
    return idCartella(codice, padre);
  }

  /** I documenti della cartella con quel titolo (SkyTower li confronta senza badare alle maiuscole). */
  async function cerca(cartella, titolo) {
    const dati = await chiama('GET', `/suite/cartelle/${cartella}/documenti`, { parametri: { titolo } }, { operazione: 'ricerca del documento' });
    return Array.isArray(dati?.items) ? dati.items : [];
  }

  /**
   * Carica un file in una cartella di SkyTower: documento nuovo, oppure nuova revisione del
   * documento con lo stesso titolo. Stessi parametri ed esiti di caricaDocumento di vfp.js.
   * @returns {Promise<{esito:string, documento:{id:string, titolo:string, cartellaId:string, revisionId:string|null, revisione:string|null}, file:{nome:string, byte:number}|null}>}
   */
  async function caricaDocumento({ cartellaId, nomeFile, contenuto, percorso, titolo, descrizione, note, seEsiste = 'revisione', seIdentico = false, maxByte }) {
    const { codice, cartella } = apriCartella(cartellaId);
    const file = pulisciNome(nomeFile, LIMITI.file);
    if (!file) throw new RangeError('manca il nome del file');
    const byte = contenuto ? contenuto.length : (await fsp.stat(percorso)).size;
    if (!byte) throw new RangeError('il file è vuoto');
    if (byte > (maxByte ?? CONFIG.skytower.maxFileByte)) throw new FileTroppoGrande('il file supera il limite di caricamento verso SkyTower');
    const nomeDocumento = pulisciNome(titolo, LIMITI.nome) || pulisciNome(file.replace(/\.[^.]+$/, ''), LIMITI.nome) || file;
    const riferimenti = (r, doc) => ({
      id: r?.document_id ?? doc?.id, titolo: nomeDocumento, cartellaId,
      revisionId: r?.revision_id ?? doc?.revision_id ?? null, revisione: r?.revision_code ?? doc?.revision_code ?? null,
    });

    let [esistente] = await cerca(cartella, nomeDocumento);
    if (esistente) {
      // Stesso titolo e stesso peso: e' lo stesso file portato in un giro di cui si e' perso il registro.
      if (seIdentico && Number(esistente.size_bytes) === byte) return { esito: 'identico', file: null, documento: riferimenti(null, esistente) };
      if (seEsiste === 'salta') return { esito: 'saltato', file: null, documento: riferimenti(null, esistente) };
      if (seEsiste === 'errore') throw new DocumentoEsistente(`nella cartella c'è già un documento «${nomeDocumento}»`);
    }

    // Il file passa tutto in una richiesta, quindi entro SKYTOWER_MAX_FILE_MB; dal disco si legge a flusso.
    const sorgente = contenuto ? { dati: contenuto } : { percorso };
    const tipoFile = /\.pdf$/i.test(file) ? 'application/pdf' : 'application/octet-stream';
    const revisionePrima = esistente?.revision_id ?? null;   // per riconoscere, a un nuovo tentativo, una revisione gia' arrivata
    for (let tentativo = 1; ; tentativo++) {
      const parametri = esistente
        ? { document_id: esistente.id, filename: file }
        : { container_id: cartella, title: nomeDocumento, filename: file,
            description: String(descrizione ?? '').trim().slice(0, LIMITI.descrizione) || undefined,
            attributes: JSON.stringify({ origine: 'trasferimento', nota: String(note ?? '').slice(0, 200) || undefined }) };
      try {
        const manda = () => chiama('POST', `/suite/commesse/${encodeURIComponent(codice)}/documenti`,
          { parametri, corpoFile: { ...sorgente, tipo: tipoFile, nome: file }, timeout: attesaCarico(byte) },
          { rifare: false, operazione: 'caricamento del file' });
        const r = await (byte > GRANDE ? unoPerVolta(manda) : manda());
        log.info('file caricato in SkyTower', { commessa: codice, documento: r?.document_id, revisione: r?.revision_code, byte });
        return { esito: esistente ? 'revisionato' : 'creato', file: { nome: file, byte }, documento: riferimenti(r) };
      } catch (e) {
        if (!PASSEGGERI.has(e.stato) || tentativo >= CONFIG.vfp.tentativi) throw e;
        // Prima di rifare: la richiesta potrebbe essere arrivata e solo la risposta persa. Se il
        // documento ora c'e' con questo peso, e' fatto; altrimenti si riprova (da revisione, se c'e').
        await pausa(tentativo);
        const [ora] = await cerca(cartella, nomeDocumento).catch(() => []);
        if (ora && !esistente && Number(ora.size_bytes) === byte) {
          return { esito: 'creato', file: { nome: file, byte }, documento: riferimenti(null, ora) };
        }
        // stessa cosa per una revisione: se l'ultima non e' piu' quella di prima e ha questo peso, e' la nostra
        if (ora && esistente && ora.revision_id !== revisionePrima && Number(ora.size_bytes) === byte) {
          return { esito: 'revisionato', file: { nome: file, byte }, documento: riferimenti(null, ora) };
        }
        if (ora && !esistente) esistente = ora;
        log.avviso(`SkyTower, caricamento di «${file}» -> ${e.stato}, riprovo (${tentativo}/${CONFIG.vfp.tentativi})`);
      }
    }
  }

  /**
   * Le commesse che l'utente vede in SkyTower (GET /suite/commesse), come arrivano: per il protocollo
   * automatico, che deve sapere quali progetti ci sono gia' prima di crearne.
   * @returns {Promise<{project_id:string, code:string, name:string, commessa:string}[]>}
   */
  async function commesse() {
    const elenco = await chiama('GET', '/suite/commesse', {}, { operazione: 'elenco delle commesse' });
    return Array.isArray(elenco) ? elenco : [];
  }

  /**
   * Crea il progetto SkyTower di una commessa (POST /suite/commesse, CONTRATTI § 5): idempotente in
   * SkyTower (gia' visibile = 200 con quello), solo un amministratore dell'organizzazione. Non si
   * riprova alla cieca: i 4xx (403 non admin, 409 doppione, 422 fuori registro) non passano riprovando.
   * Chi chiama sa gia' se il progetto mancava (ha letto commesse() prima).
   * @returns {Promise<object>} la voce del progetto, come in GET /suite/commesse
   */
  async function creaCommessa({ codice, nome }) {
    if (!CODICE.test(String(codice || ''))) throw new RangeError('commessa non valida: ' + codice);
    return chiama('POST', '/suite/commesse', { dati: { codice, nome: pulisciNome(nome, 200) || codice } },
      { rifare: false, operazione: `progetto della commessa ${codice}` });
  }

  /**
   * Porta nella commessa workflow (scheletri), gruppi (come ruoli) e campi dei metadati copiati da
   * Viewpoint: POST /suite/commesse/{codice}/struttura (shared/suite/CONTRATTI.md). Idempotente lato
   * SkyTower; con `prova` SkyTower dice cosa creerebbe senza scrivere.
   * @returns {Promise<{workflow:Array<{nome,esito}>, gruppi:Array<{nome,esito}>, campi:Array<{nome,esito}>}>}
   */
  async function struttura(codice, { prova = false, workflow = [], gruppi = [], campi = [] } = {}) {
    if (!CODICE.test(String(codice || ''))) throw new RangeError('commessa non valida: ' + codice);
    return chiama('POST', `/suite/commesse/${encodeURIComponent(codice)}/struttura`, { dati: { prova, workflow, gruppi, campi } },
      { operazione: `struttura della commessa ${codice}` });
  }

  return { LIMITI, sfoglia, cartellaPerPercorso, caricaDocumento, commesse, creaCommessa, struttura };
}

// Usato senza utente (riga di comando, prove): le chiamate vanno a nome dell'utente tecnico di SkyTower.
export const { sfoglia, cartellaPerPercorso, caricaDocumento } = conUtente();
