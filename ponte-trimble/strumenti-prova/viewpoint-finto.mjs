// "><(((º> sabusabu <º)))><"
// Viewpoint For Projects FINTO: un server di prova che risponde come le API di Viewpoint,
// per provare il trasferimento dei file senza credenziali e senza toccare il tenant vero.
//
// Serve a due programmi della suite, che entrano in Viewpoint in modo diverso:
//   - Ponte Trimble (src/trimble/vfp.js): accesso STS con utente e password;
//   - VFP Transfer (vfp-transfer-DMS/vfp-transfer/vfp_transfer.py): login OAuth dal browser.
// Qui valgono tutti e due. Le rotte e le regole imitate sono quelle dello Swagger pubblico
// (eu-apiv2.vfp.trimble.com/swagger/docs/latest, letto il 15/12/2026): un file sta dentro
// un documento, il documento ha revisioni, le modifiche vogliono in If-Match l'ETag
// dell'ultima lettura, il file si manda con un PUT a un indirizzo temporaneo.
//
// ATTENZIONE: prova la NOSTRA logica (ordine dei passi, revisioni, nomi, ripresa). Non
// dimostra che Viewpoint vero risponda cosi': quello lo dice solo una prova con le credenziali.
//
// Uso:
//   node strumenti-prova/viewpoint-finto.mjs [--porta 8790] [--dati <cartella>] [--sola-lettura] [--pulisci] [--ritardo 300]
//        [--leggero] [--guasti ogni500=7,putRotti=5,...]
// --leggero: non scrive su disco i file ricevuti e non ne calcola l'impronta (prove di carico).
// --guasti:  fa andare storte le cose a comando, in modo ripetibile (vedi GUASTI qui sotto).
// Poi http://127.0.0.1:8790 mostra l'archivio e cosa e' arrivato.
// Ascolta solo su 127.0.0.1. Utente e password di prova: prova / prova.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const uuid = () => crypto.randomUUID();
/** "Ticks" come nello Swagger: e' solo un numero che cresce a ogni modifica, usato come ETag. */
let ticks = 638000000000000000n;
const nuovoEtag = () => '"' + (++ticks) + '"';
/**
 * Guasti che il finto sa provocare. Ogni voce e' "uno ogni N": con N = 7 la settima, la
 * quattordicesima... richiesta di quel tipo va storta. Contatori, non caso: una prova che
 * fallisce si ripete identica.
 *   ogni500     una chiamata alle API risponde 500 (errore passeggero del servizio)
 *   ogni429     una chiamata alle API risponde 429 con Retry-After: 1 (troppe richieste)
 *   scadeToken  una chiamata trova il token scaduto: 401, e tutti i token smettono di valere
 *   ogni412     una modifica a un documento risponde 412 come se qualcun altro lo avesse cambiato
 *   putRotti    un caricamento di file risponde 500 (l'indirizzo temporaneo resta valido)
 *   putCaduti   un caricamento di file viene troncato: la connessione cade a meta'
 *   ogniLento   una chiamata alle API resta in attesa `lentoMs` millisecondi prima di rispondere
 */
export const GUASTI = ['ogni500', 'ogni429', 'scadeToken', 'ogni412', 'putRotti', 'putCaduti', 'ogniLento'];

const stessoNome = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/**
 * Crea il server finto.
 * @param {object} [o]
 * @param {string} [o.dati]         cartella dove salvare stato e file ricevuti (predefinita: strumenti-prova/dati-viewpoint-finto)
 * @param {boolean} [o.solaLettura] true = l'utente non puo' scrivere: tutte le modifiche rispondono 403
 * @param {number} [o.ritardoMs]   attesa prima di rispondere a ogni caricamento di file: in locale tutto e' istantaneo,
 *                                 con un ritardo si vede l'avanzamento e si imita una linea lenta
 * @param {number} [o.latenzaMs]   attesa prima di rispondere a OGNI chiamata alle API: imita la distanza dal servizio vero
 *                                 (in locale una chiamata dura un millisecondo, verso Trimble decine o centinaia)
 * @param {boolean} [o.leggero]    true = i file ricevuti non si scrivono su disco e non se ne calcola l'impronta
 * @param {Record<string, number>} [o.guasti]  guasti da provocare (vedi GUASTI); l'oggetto restituito si puo' cambiare a prova in corso
 * @param {string} [o.utente] @param {string} [o.password]  credenziali accettate dall'STS
 * @returns {{server: http.Server, stato: object, salva: () => void, cartellaDati: string, guasti: object, provocati: Record<string, number>}}
 */
export function creaViewpointFinto({ dati = path.join(QUI, 'dati-viewpoint-finto'), solaLettura = false, ritardoMs = 0, latenzaMs = 0, leggero = false, guasti = {}, utente = 'prova', password = 'prova' } = {}) {
  // Contatori dei guasti: quante richieste di quel tipo sono passate, e quante sono state fatte fallire.
  const passate = {};
  const provocati = {};
  /** Tocca a questa richiesta andare storta? */
  const guasto = (nome) => {
    const ogni = Number(guasti[nome]);
    if (!(ogni >= 1)) return false;
    passate[nome] = (passate[nome] || 0) + 1;
    if (passate[nome] % ogni !== 0) return false;
    provocati[nome] = (provocati[nome] || 0) + 1;
    return true;
  };
  const fileStato = path.join(dati, 'stato.json');
  const cartellaFile = path.join(dati, 'file');
  fs.mkdirSync(cartellaFile, { recursive: true });

  // ── archivio ────────────────────────────────────────────────────────────
  let stato;
  try {
    stato = JSON.parse(fs.readFileSync(fileStato, 'utf8'));
  } catch {
    // Primo avvio: un'azienda, una sede, due progetti con lo stesso scheletro di cartelle.
    const azienda = { Id: uuid(), Name: 'Cosedil (prova)' };
    const sede = { Id: uuid(), Name: 'Sede di prova', aziendaId: azienda.Id };
    stato = { aziende: [azienda], sedi: [sede], progetti: [], cartelle: [], documenti: [], richieste: 0 };
    for (const nome of ['C-2024-015 Scuola Via Roma', 'C-2025-003 Palazzina Bianchi']) {
      const progetto = { Id: uuid(), Name: nome, sedeId: sede.Id };
      stato.progetti.push(progetto);
      for (const cartella of ['Posta in arrivo', 'Da smistare', 'Archivio DMS']) {
        stato.cartelle.push({ Id: uuid(), Name: cartella, ParentId: progetto.Id });
      }
    }
  }
  const scrivi = () => {
    fs.writeFileSync(fileStato + '.tmp', JSON.stringify(stato, null, 2));
    fs.renameSync(fileStato + '.tmp', fileStato);
  };
  // Lo stato si scrive al piu' una volta ogni mezzo secondo: riscriverlo a ogni documento
  // costa sempre di piu' man mano che l'archivio cresce, e nelle prove di carico falserebbe le misure.
  let daScrivere = null;
  const salva = () => {
    if (daScrivere) return;
    daScrivere = setTimeout(() => { daScrivere = null; try { scrivi(); } catch { /* cartella dati rimossa a prova finita */ } }, 500);
    daScrivere.unref();
  };
  scrivi();

  const tokenValidi = new Set();
  const caricamenti = new Map();            // chiave dell'indirizzo temporaneo -> {documentoId, nome, parte?}
  const scarichi = new Map();               // chiave -> percorso del file su disco
  const multipart = new Map();              // UploadId -> {documentoId, nome, parti: Map<numero, Buffer>}

  const cartella = (id) => stato.cartelle.find((c) => c.Id === id);
  const documento = (id) => stato.documenti.find((d) => d.Id === id);
  const corrente = (doc) => doc.revisioni.at(-1);

  /** Il documento come lo restituisce GET /v2/documents/{id}. */
  const vista = (doc) => {
    const rev = corrente(doc);
    return {
      Id: doc.Id, Name: doc.Name, ParentId: doc.ParentId, Description: doc.Description || '',
      CurrentRevisionId: rev.Id, RevisionReference: rev.Reference, Notes: rev.Notes || '',
      PrimaryFileId: rev.file[0]?.Id ?? null,
      Files: rev.file.map((f) => ({ Id: f.Id, Name: f.Name, Extension: path.extname(f.Name).slice(1), IsPrimary: f === rev.file[0], Size: String(f.Size), Status: 'Available' })),
      Revisions: doc.revisioni.map((r) => ({ Id: r.Id, Reference: r.Reference, IsCurrentRevision: r === rev, CreatedAtDateTime: r.creata })),
      UpdatedAtDateTime: doc.aggiornato,
    };
  };

  /** Scrive il file ricevuto dentro la revisione corrente del documento. */
  function registraFile(doc, nome, contenuto) {
    const rev = corrente(doc);
    const id = uuid();
    const sicuro = nome.replace(/[\\/:*?"<>|]+/g, '_');
    if (leggero) {
      rev.file.push({ Id: id, Name: nome, Size: contenuto.length, sha256: null, percorso: null });
    } else {
      const dove = path.join(cartellaFile, doc.Id, rev.Id);
      fs.mkdirSync(dove, { recursive: true });
      fs.writeFileSync(path.join(dove, sicuro), contenuto);
      rev.file.push({ Id: id, Name: nome, Size: contenuto.length, sha256: crypto.createHash('sha256').update(contenuto).digest('hex'), percorso: path.join(doc.Id, rev.Id, sicuro) });
    }
    doc.etag = nuovoEtag();
    doc.aggiornato = new Date().toISOString();
    salva();
  }

  // ── risposte ────────────────────────────────────────────────────────────
  const json = (res, codice, dati, intestazioni = {}) => {
    res.writeHead(codice, { 'content-type': 'application/json; charset=utf-8', ...intestazioni });
    res.end(dati === undefined ? '' : JSON.stringify(dati));
  };
  const errore = (res, codice, messaggio) => json(res, codice, { Message: messaggio });
  /** Elenco con il filtro ?name= ("contiene", come nel servizio vero: il confronto esatto spetta al client). */
  const filtra = (elenco, url) => {
    const nome = (url.searchParams.get('name') || '').toLowerCase();
    return elenco.filter((v) => !nome || v.Name.toLowerCase().includes(nome));
  };

  const server = http.createServer((req, res) => {
    const pezzi = [];
    req.on('data', (c) => pezzi.push(c));
    req.on('end', () => {
      try {
        gestisci(req, res, Buffer.concat(pezzi));
      } catch (e) {
        errore(res, e.codice || (e instanceof SyntaxError ? 400 : 500), e.message);
      }
    });
  });

  function gestisci(req, res, corpo) {
    stato.richieste++;
    const url = new URL(req.url, 'http://x');
    const percorso = url.pathname.toLowerCase().replace(/\/+$/, '') || '/';   // le rotte vere non badano alle maiuscole
    const base = 'http://' + req.headers.host;
    const leggiJson = () => (corpo.length ? JSON.parse(corpo.toString('utf8')) : {});

    // ── pagina e stato: senza accesso, e' uno strumento di prova ──
    if (req.method === 'GET' && percorso === '/') return pagina(res);
    if (req.method === 'GET' && percorso === '/stato.json') return json(res, 200, stato);

    // ── accesso, nei due modi ──
    if (req.method === 'POST' && percorso === '/sts') {
      const dati = leggiJson();
      if (dati.Username !== utente || dati.Password !== password) return json(res, 401, {});
      const valore = 'finto-' + uuid();
      tokenValidi.add(valore);
      return json(res, 200, { IssueResult: { Token: valore, ExpiresIn: 3600 } });
    }
    if (req.method === 'GET' && percorso === '/connect/authorize') {
      // Login OAuth: qui non c'e' nessuna pagina di login, si torna subito indietro con un codice.
      const ritorno = new URL(url.searchParams.get('redirect_uri') || '');
      if (!['localhost', '127.0.0.1'].includes(ritorno.hostname)) return errore(res, 400, 'redirect_uri: solo indirizzi locali');
      ritorno.searchParams.set('code', 'codice-finto');
      ritorno.searchParams.set('state', url.searchParams.get('state') || '');
      res.writeHead(302, { location: ritorno.href });
      return res.end();
    }
    if (req.method === 'POST' && percorso === '/token') {
      const valore = 'finto-' + uuid();
      tokenValidi.add(valore);
      return json(res, 200, { access_token: valore, refresh_token: 'refresh-finto-' + uuid(), expires_in: 3600, token_type: 'Bearer' });
    }

    // ── indirizzi temporanei: niente token nostro, come gli indirizzi firmati veri ──
    const temporaneo = /^\/(carica|scarica)\/([0-9a-f-]+)$/.exec(percorso);
    if (temporaneo && temporaneo[1] === 'carica' && req.method === 'PUT') {
      const atteso = caricamenti.get(temporaneo[2]);
      if (!atteso) return errore(res, 403, 'indirizzo di caricamento sconosciuto o gia\' usato');
      if (guasto('putCaduti')) return req.socket.destroy();          // la connessione cade: il client vede un errore di rete
      if (guasto('putRotti')) return errore(res, 500, 'guasto provocato: caricamento non riuscito');
      if (atteso.upload) {                                   // una parte di un caricamento a pezzi
        atteso.upload.parti.set(atteso.parte, corpo);
        res.writeHead(200, { ETag: '"parte-' + atteso.parte + '"' });
        return res.end();
      }
      caricamenti.delete(temporaneo[2]);
      return setTimeout(() => {
        registraFile(documento(atteso.documentoId), atteso.nome, corpo);
        res.writeHead(200);
        res.end();
      }, ritardoMs);
    }
    if (temporaneo && temporaneo[1] === 'scarica' && req.method === 'GET') {
      const file = scarichi.get(temporaneo[2]);
      if (!file) return errore(res, 403, 'indirizzo di scarico sconosciuto');
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      return res.end(fs.readFileSync(path.join(cartellaFile, file)));
    }

    // ── da qui serve il token ──
    if (guasto('scadeToken')) tokenValidi.clear();                  // il token "scade": la richiesta qui sotto prende 401
    if (!tokenValidi.has(String(req.headers.authorization || '').replace(/^Bearer /, ''))) return json(res, 401, {});
    if (guasto('ogni429')) return json(res, 429, { Message: 'guasto provocato: troppe richieste' }, { 'Retry-After': '1' });
    if (guasto('ogni500')) return errore(res, 500, 'guasto provocato: errore interno');
    if (guasto('ogniLento')) return setTimeout(() => servi(req, res, corpo, url, percorso, base), Number(guasti.lentoMs) || 5000);
    if (latenzaMs > 0) return setTimeout(() => servi(req, res, corpo, url, percorso, base), latenzaMs);
    return servi(req, res, corpo, url, percorso, base);
  }

  // Lunghezze massime dei campi, dallo Swagger (Document_Create, DocumentFolder_Create, FileUpload).
  // Il servizio vero rifiuta la richiesta intera: il finto fa lo stesso, cosi' un campo troppo
  // lungo si scopre qui e non al primo trasferimento vero.
  const MASSIMI = { Name: 100, Description: 200, Notes: 50, RevisionReference: 50, FileName: 256 };
  /** Il primo campo fuori misura, o null. */
  const troppoLungo = (dati) => Object.entries(MASSIMI).find(([campo, massimo]) => typeof dati[campo] === 'string' && dati[campo].length > massimo)?.[0] ?? null;

  /** Le API vere e proprie, dopo accesso e guasti. */
  function servi(req, res, corpo, url, percorso, base) {
    const leggiCorpo = () => (corpo.length ? JSON.parse(corpo.toString('utf8')) : {});
    const leggiJson = () => {
      const dati = leggiCorpo();
      const lungo = troppoLungo(dati);
      if (lungo) throw Object.assign(new RangeError(lungo + ' supera i ' + MASSIMI[lungo] + ' caratteri'), { codice: 400 });
      return dati;
    };
    const api = /^\/vfp\/api\/v\d+\/(.+)$/.exec(percorso);
    if (!api) return errore(res, 404, 'rotta sconosciuta');
    const p = api[1].split('/');
    const scrive = req.method !== 'GET';
    if (scrive && solaLettura) return errore(res, 403, 'l\'utente di prova e\' in sola lettura (--sola-lettura)');

    // navigazione
    if (!scrive && p[0] === 'enterprises' && p.length === 1) return json(res, 200, stato.aziende);
    if (!scrive && p[0] === 'enterprises' && p[2] === 'organisations') return json(res, 200, []);
    if (!scrive && p[0] === 'enterprises' && p[2] === 'sites') return json(res, 200, stato.sedi.filter((s) => s.aziendaId === p[1]).map(({ Id, Name }) => ({ Id, Name })));
    if (!scrive && p[0] === 'sites' && p[2] === 'projects') return json(res, 200, stato.progetti.filter((x) => x.sedeId === p[1]).map(({ Id, Name }) => ({ Id, Name })));
    // un progetto puo' stare dentro un altro (sopra = id del contenitore), come le commesse sotto le regioni
    if (!scrive && p[0] === 'projects' && p[2] === 'childprojects') {
      if (!stato.progetti.some((x) => x.Id === p[1])) return errore(res, 404, 'progetto inesistente');
      return json(res, 200, stato.progetti.filter((x) => x.sopra === p[1]).map(({ Id, Name }) => ({ Id, Name })));
    }
    if (req.method === 'POST' && p[0] === 'projects' && p.length === 1) {
      const dati = leggiJson();
      const sede = stato.sedi.some((s) => s.Id === dati.ParentId);
      if (!dati.Name || (!sede && !stato.progetti.some((x) => x.Id === dati.ParentId))) return errore(res, 404, 'ParentId non e\' una sede ne\' un progetto');
      if (stato.progetti.some((x) => (x.sedeId === dati.ParentId || x.sopra === dati.ParentId) && stessoNome(x.Name, dati.Name))) return errore(res, 409, 'progetto gia\' presente');
      const nuovo = { Id: uuid(), Name: String(dati.Name), ...(sede ? { sedeId: dati.ParentId } : { sopra: dati.ParentId }) };
      stato.progetti.push(nuovo);
      salva();
      return json(res, 201, nuovo);
    }
    if (req.method === 'POST' && p[0] === 'distributiongroups' && p.length === 1) {
      const dati = leggiJson();
      if (!dati.Name || dati.Name.length > 50 || /[&<>,'"]/.test(dati.Name)) return errore(res, 422, 'nome del gruppo non valido');
      const s = ((stato.struttura ??= {})[dati.ParentId] ??= {});
      const gruppo = { Id: uuid(), Name: dati.Name, Members: [] };
      (s.distribuzione ??= []).push(gruppo);
      return json(res, 201, gruppo);
    }
    if (!scrive && p[0] === 'projects' && p[2] === 'documentfolders') {
      if (!stato.progetti.some((x) => x.Id === p[1])) return errore(res, 404, 'progetto inesistente');
      return json(res, 200, filtra(stato.cartelle.filter((c) => c.ParentId === p[1]), url));
    }
    // Struttura del progetto (src/struttura.js): workflow, gruppi e campi, come le liste di Viewpoint vero.
    // Si impostano nei test con stato.struttura[<id progetto>] = { workflow, sicurezza, distribuzione, campi, utenti }.
    // Un gruppo di distribuzione puo' avere Members [{Id, Name, Status}]; utenti = GET /v2/projects/{id}/users
    // [{Email, Name, ProfileId, Type}], da cui il Ponte prende le email dei membri.
    const STRUTTURA = { workflows: 'workflow', securitygroups: 'sicurezza', distributiongroups: 'distribuzione', applicablecustomfields: 'campi', users: 'utenti' };
    if (!scrive && p[0] === 'projects' && STRUTTURA[p[2]]) {
      if (!stato.progetti.some((x) => x.Id === p[1])) return errore(res, 404, 'progetto inesistente');
      return json(res, 200, stato.struttura?.[p[1]]?.[STRUTTURA[p[2]]] || []);
    }
    // GET /v1/distributiongroups/{id}: il gruppo con i suoi membri (Members), cercato in tutti i progetti
    if (!scrive && p[0] === 'distributiongroups' && p.length === 2) {
      const g = Object.values(stato.struttura || {}).flatMap((s) => s.distribuzione || []).find((x) => x.Id === p[1]);
      if (!g) return errore(res, 404, 'gruppo inesistente');
      return json(res, 200, { Id: g.Id, Name: g.Name, Members: g.Members || [] });
    }
    if (!scrive && p[0] === 'documentfolders' && p[2] === 'childfolders') {
      if (!cartella(p[1])) return errore(res, 404, 'cartella inesistente');
      return json(res, 200, filtra(stato.cartelle.filter((c) => c.ParentId === p[1]), url));
    }

    // cartelle
    if (req.method === 'POST' && p[0] === 'documentfolders' && p.length === 1) {
      const dati = leggiJson();
      if (!dati.Name || !dati.ParentId) return errore(res, 400, 'servono Name e ParentId');
      if (!cartella(dati.ParentId) && !stato.progetti.some((x) => x.Id === dati.ParentId)) return errore(res, 404, 'ParentId non e\' un progetto ne\' una cartella');
      if (stato.cartelle.some((c) => c.ParentId === dati.ParentId && stessoNome(c.Name, dati.Name))) return errore(res, 409, 'cartella gia\' presente');
      const nuova = { Id: uuid(), Name: String(dati.Name), ParentId: dati.ParentId };
      stato.cartelle.push(nuova);
      salva();
      return json(res, 201, nuova);
    }

    // documenti di una cartella
    if (!scrive && p[0] === 'documentfolders' && p[2] === 'documents') {
      if (!cartella(p[1])) return errore(res, 404, 'cartella inesistente');
      const tutti = filtra(stato.documenti.filter((d) => d.ParentId === p[1]), url);
      const perPagina = Math.max(1, Number(url.searchParams.get('pageSize')) || 50);
      const numero = Math.max(1, Number(url.searchParams.get('page')) || 1);
      return json(res, 200, {
        CurrentPage: numero, PageSize: perPagina, TotalRecords: tutti.length, TotalPages: Math.ceil(tutti.length / perPagina),
        Documents: tutti.slice((numero - 1) * perPagina, numero * perPagina).map((d) => ({ Id: d.Id, Name: d.Name, Description: d.Description || '' })),
      });
    }

    if (p[0] !== 'documents') return errore(res, 404, 'rotta sconosciuta');

    // nuovo documento (con la sua prima revisione)
    if (req.method === 'POST' && p.length === 1) {
      const dati = leggiJson();
      if (!dati.Name || !dati.ParentId) return errore(res, 400, 'servono Name e ParentId');
      if (!cartella(dati.ParentId)) return errore(res, 404, 'un documento puo\' stare solo in una cartella');
      if (stato.documenti.some((d) => d.ParentId === dati.ParentId && stessoNome(d.Name, dati.Name))) return errore(res, 409, 'documento gia\' presente');
      const doc = {
        Id: uuid(), Name: String(dati.Name), ParentId: dati.ParentId, Description: dati.Description || '',
        revisioni: [{ Id: uuid(), Reference: String(dati.RevisionReference || '1'), Notes: dati.Notes || '', creata: new Date().toISOString(), file: [] }],
        etag: nuovoEtag(), aggiornato: new Date().toISOString(),
      };
      stato.documenti.push(doc);
      salva();
      return json(res, 201, vista(doc), { ETag: doc.etag });
    }

    const doc = documento(p[1]);
    if (!doc) return errore(res, 404, 'documento inesistente');
    if (req.method === 'GET' && p.length === 2) return json(res, 200, vista(doc), { ETag: doc.etag });

    // scarico: elenco dei file di una revisione e indirizzo temporaneo di un file
    if (req.method === 'GET' && p[2] === 'revisions' && p[4] === 'files') {
      const rev = doc.revisioni.find((r) => r.Id === p[3]);
      if (!rev) return errore(res, 404, 'revisione inesistente');
      if (p.length === 5) return json(res, 200, vista(doc).Files);
      const file = rev.file.find((f) => f.Id === p[5]);
      if (!file || p[6] !== 'bloburl') return errore(res, 404, 'file inesistente');
      const chiave = uuid();
      scarichi.set(chiave, file.percorso);
      return json(res, 200, { Url: `${base}/scarica/${chiave}`, UrlExpiryInSeconds: 60 });
    }

    // tutte le modifiche a un documento: If-Match con l'ETag dell'ultima lettura
    if (req.method !== 'POST') return errore(res, 404, 'rotta sconosciuta');
    if (req.headers['if-match'] !== doc.etag) return errore(res, 412, 'If-Match diverso dall\'ETag del documento: rileggerlo');
    if (guasto('ogni412')) {                                         // qualcun altro ha appena toccato il documento
      doc.etag = nuovoEtag();
      return errore(res, 412, 'guasto provocato: documento modificato da altri');
    }
    const dati = leggiJson();

    if (p[2] === 'revisions' && p.length === 3) {
      const sigla = String(dati.RevisionReference || doc.revisioni.length + 1);
      if (doc.revisioni.some((r) => r.Reference === sigla)) return errore(res, 409, 'revisione gia\' presente');
      const rev = { Id: uuid(), Reference: sigla, Notes: dati.Notes || '', creata: new Date().toISOString(), file: [] };
      doc.revisioni.push(rev);
      doc.etag = nuovoEtag();
      doc.aggiornato = rev.creata;
      salva();
      return json(res, 201, { Id: rev.Id, RevisionReference: sigla }, { ETag: doc.etag });
    }
    if (p[2] === 'files' && p.length === 3) {
      if (!dati.FileName) return errore(res, 400, 'serve FileName');
      const chiave = uuid();
      caricamenti.set(chiave, { documentoId: doc.Id, nome: String(dati.FileName) });
      return json(res, 200, { Url: `${base}/carica/${chiave}`, UrlExpiryInMinutes: 15 });
    }
    if (p[2] === 'files' && p[3] === 'multipart') {
      const quante = Number(dati.PartCount);
      if (!dati.FileName || !(quante >= 1)) return errore(res, 400, 'servono FileName e PartCount');
      const upload = { documentoId: doc.Id, nome: String(dati.FileName), parti: new Map() };
      const id = uuid();
      multipart.set(id, upload);
      const indirizzi = [];
      for (let parte = 1; parte <= quante; parte++) {
        const chiave = uuid();
        caricamenti.set(chiave, { upload, parte });
        indirizzi.push(`${base}/carica/${chiave}`);
      }
      return json(res, 200, { Key: 'chiave-finta/' + id, UploadId: id, PartUrls: indirizzi });
    }
    if (p[2] === 'files' && p[3] === 'completemultipartupload') {
      const upload = multipart.get(dati.UploadId);
      if (!upload) return errore(res, 400, 'UploadId sconosciuto');
      const numeri = (dati.Parts || []).map((x) => x.PartNumber);
      if (numeri.some((n) => !upload.parti.has(n))) return errore(res, 400, 'mancano delle parti');
      multipart.delete(dati.UploadId);
      registraFile(doc, upload.nome, Buffer.concat(numeri.sort((a, b) => a - b).map((n) => upload.parti.get(n))));
      return json(res, 200, {});
    }
    return errore(res, 404, 'rotta sconosciuta');
  }

  // ── pagina: l'albero dell'archivio e cosa e' arrivato ───────────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ramo(parentId) {
    const cartelle = stato.cartelle.filter((c) => c.ParentId === parentId).sort((a, b) => a.Name.localeCompare(b.Name, 'it'));
    const documenti = stato.documenti.filter((d) => d.ParentId === parentId).sort((a, b) => a.Name.localeCompare(b.Name, 'it'));
    if (!cartelle.length && !documenti.length) return '';
    return '<ul>' +
      cartelle.map((c) => `<li class="c">📁 ${esc(c.Name)} <code>${c.Id}</code>${ramo(c.Id)}</li>`).join('') +
      documenti.map((d) => `<li>📄 <b>${esc(d.Name)}</b> — ${d.revisioni.map((r) =>
        `rev. ${esc(r.Reference)}: ${r.file.length ? r.file.map((f) => `${esc(f.Name)} (${f.Size.toLocaleString('it-IT')} byte)`).join(', ') : '<i>senza file</i>'}`).join(' · ')}</li>`).join('') +
      '</ul>';
  }
  function pagina(res) {
    const file = stato.documenti.reduce((n, d) => n + d.revisioni.reduce((m, r) => m + r.file.length, 0), 0);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="it"><meta charset="utf-8"><meta http-equiv="refresh" content="5">
<title>Viewpoint finto</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;max-width:70rem;color:#12283c}h1{color:#0c4577;margin:0}
ul{list-style:none;padding-left:1.4rem;margin:.2rem 0}li.c{margin-top:.3rem}code{font-size:.75em;color:#7a8794}
.avviso{background:#fff6d6;border-left:4px solid #e0a800;padding:.6rem 1rem;margin:1rem 0}.n{color:#557}</style>
<h1>Viewpoint For Projects — FINTO</h1>
<p class="n">Server di prova: nessun dato arriva a Trimble. La pagina si aggiorna da sola ogni 5 secondi.</p>
<div class="avviso">${solaLettura ? '<b>Utente in sola lettura</b>: ogni caricamento viene rifiutato (403).<br>' : ''}
Documenti: <b>${stato.documenti.length}</b> · file ricevuti: <b>${file}</b> · cartelle: <b>${stato.cartelle.length}</b> · richieste servite: ${stato.richieste}</div>
${stato.aziende.map((a) => `<h2>🏢 ${esc(a.Name)}</h2>` + stato.sedi.filter((s) => s.aziendaId === a.Id).map((s) =>
    `<h3>📍 ${esc(s.Name)}</h3>` + stato.progetti.filter((x) => x.sedeId === s.Id).map((x) =>
      `<h4>🏗️ ${esc(x.Name)} <code>${x.Id}</code></h4>${ramo(x.Id) || '<p class="n">nessuna cartella</p>'}`).join('')).join('')).join('')}
</html>`);
  }

  return { server, stato, salva, cartellaDati: dati, guasti, provocati };
}

// ── avvio da riga di comando ──────────────────────────────────────────────
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argomenti = process.argv.slice(2);
  const valore = (nome, predefinito) => (argomenti.includes(nome) ? argomenti[argomenti.indexOf(nome) + 1] : predefinito);
  const dati = path.resolve(valore('--dati', path.join(QUI, 'dati-viewpoint-finto')));
  if (argomenti.includes('--pulisci')) fs.rmSync(dati, { recursive: true, force: true });
  const porta = Number(valore('--porta', 8790));
  const { server } = creaViewpointFinto({
    dati, solaLettura: argomenti.includes('--sola-lettura'), ritardoMs: Number(valore('--ritardo', 0)), leggero: argomenti.includes('--leggero'), latenzaMs: Number(valore('--latenza', 0)),
    // --guasti ogni500=7,putRotti=5  ->  { ogni500: 7, putRotti: 5 }
    guasti: Object.fromEntries(String(valore('--guasti', '')).split(',').filter(Boolean).map((v) => v.split('=')).map(([k, n]) => [k, Number(n)])),
  });
  // Solo 127.0.0.1: accetta chiunque come utente di prova, non deve essere raggiungibile dalla rete.
  server.listen(porta, '127.0.0.1', () => {
    console.log(`Viewpoint FINTO in ascolto su http://127.0.0.1:${porta}  (dati in ${dati})`);
    console.log('Per il Ponte Trimble, nel .env o nell\'ambiente:');
    console.log(`  VFP_STS_URL=http://127.0.0.1:${porta}/STS  VFP_API_BASE=http://127.0.0.1:${porta}  VFP_ACCESSO=sts  VFP_USERNAME=prova  VFP_PASSWORD=prova`);
    console.log('Per VFP Transfer:');
    console.log(`  VFP_BASE_URL=http://127.0.0.1:${porta}  VFP_AUTH_URL=http://127.0.0.1:${porta}/connect/authorize  VFP_TOKEN_URL=http://127.0.0.1:${porta}/token`);
  });
}
