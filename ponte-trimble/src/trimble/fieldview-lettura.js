// Letture da Field View: elenco dei form di un progetto e PDF del singolo form.
//
// Porting in Node del client di riferimento (FieldView_Viewpoint_Connect_POC/sdk).
// Sono gli stessi servizi ASMX di fieldview.js, ma nella variante JSON: la busta e'
// sempre SOAP 1.1, il risultato dentro <XxxResult> e' una stringa JSON.
// Regole prese dall'SDK e da non allentare:
//  - un errore dell'API non diventa mai "elenco vuoto";
//  - GetProjectFormsList vuole almeno un intervallo di date completo, di tre mesi al massimo;
//  - i nomi dei campi nelle risposte si leggono senza badare a maiuscole/minuscole.
import { CONFIG } from '../config.js';
import { log } from '../log.js';
import { ErroreFieldView, leggiFault } from './fieldview.js';

const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const SOAP = 'http://schemas.xmlsoap.org/soap/envelope/';

/** FormType che in Field View identifica una non conformita'. */
export const TIPO_CONTROLLO_QUALITA = 'controllo qualità';
const STATI_CHIUSI = new Set(['closed', 'cancelled', 'canceled', 'complete', 'completed', 'resolved',
  'chiuso', 'chiusa', 'annullato', 'annullata', 'completato', 'completata', 'risolto', 'risolta']);

/** Quale coppia di parametri di GetProjectFormsList riceve l'intervallo scelto. */
export const CRITERI = {
  creato: ['createdDateFrom', 'createdDateTo'],
  stato: ['statusChangedDateFrom', 'statusChangedDateTo'],
  modificato: ['lastmodifiedDateFrom', 'lastmodifiedDateTo'],
};

export function mancanzeLettura() {
  return [
    !CONFIG.fieldview.baseJson && 'FIELDVIEW_JSON_URL',
    !CONFIG.fieldview.token && 'FIELDVIEW_TOKEN',
  ].filter(Boolean);
}

export const letturaConfigurata = () => mancanzeLettura().length === 0;

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** null -> xsi:nil, elenco -> figli <string>, booleano -> true/false. */
function elemento(nome, valore) {
  if (valore == null) return `<${nome} xsi:nil="true"/>`;
  if (Array.isArray(valore)) return `<${nome}>${valore.map((v) => `<string>${esc(v)}</string>`).join('')}</${nome}>`;
  if (typeof valore === 'boolean') return `<${nome}>${valore ? 'true' : 'false'}</${nome}>`;
  return `<${nome}>${esc(valore)}</${nome}>`;
}

/** @param {Array<[string, unknown]>} valori  nell'ordine del WSDL: SOAP e' posizionale */
export function bustaJson(operazione, valori, { token = CONFIG.fieldview.token, ns = CONFIG.fieldview.namespaceJson } = {}) {
  return '<?xml version="1.0" encoding="utf-8"?>' +
    `<soap:Envelope xmlns:xsi="${XSI}" xmlns:soap="${SOAP}"><soap:Body>` +
    `<${operazione} xmlns="${ns}">${elemento('apiToken', token)}` +
    valori.map(([nome, valore]) => elemento(nome, valore)).join('') +
    `</${operazione}></soap:Body></soap:Envelope>`;
}

const ENTITA = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const togliEscape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (tutto, e) => {
  if (e[0] !== '#') return ENTITA[e.toLowerCase()];
  const codice = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return Number.isFinite(codice) ? String.fromCodePoint(codice) : tutto;
});

/**
 * Testo di <XxxResult>. E' testo escapato, quindi finisce al primo '<': niente
 * regex "pigra" su un corpo che per GetFormPdf pesa diversi MB.
 */
export function testoRisultato(xml, operazione) {
  const nome = operazione + 'Result';
  const apertura = new RegExp(`<(?:\\w+:)?${nome}(\\s[^>]*|/)?>`).exec(xml);
  if (!apertura) throw new ErroreFieldView(`${operazione}: risposta senza ${nome}`, { corpo: xml.slice(0, 600) });
  if (apertura[1]?.endsWith('/')) return '';
  const inizio = apertura.index + apertura[0].length;
  const fine = xml.indexOf('<', inizio);
  return togliEscape(xml.slice(inizio, fine < 0 ? undefined : fine)).trim();
}

/** Esegue un'operazione della variante JSON e restituisce il risultato gia' decodificato. */
export async function chiamaJson(servizio, operazione, valori, { timeoutMs = CONFIG.fieldview.timeoutMs } = {}) {
  if (!letturaConfigurata()) {
    throw new ErroreFieldView(`Field View non configurato: manca ${mancanzeLettura().join(' e ')} in .env`);
  }
  let res;
  let xml;
  try {
    res = await fetch(`${CONFIG.fieldview.baseJson}/${servizio}`, {
      method: 'POST',
      headers: {
        'content-type': 'text/xml; charset=utf-8',
        soapaction: `"${CONFIG.fieldview.namespaceJson}/${operazione}"`,
      },
      body: bustaJson(operazione, valori),
      signal: AbortSignal.timeout(timeoutMs),
    });
    xml = await res.text();
  } catch (e) {
    const motivo = e.name === 'TimeoutError' ? 'nessuna risposta entro ' + Math.round(timeoutMs / 1000) + ' s' : e.message;
    throw new ErroreFieldView(`${operazione}: Field View non raggiungibile (${motivo})`);
  }

  if (res.status === 401 || res.status === 403) {
    throw new ErroreFieldView(`${operazione}: Field View ha rifiutato il token (HTTP ${res.status})`, { stato: res.status, corpo: xml.slice(0, 600) });
  }
  // Un fault puo' arrivare con 200 o con 500: conta il corpo. Si cerca solo in testa:
  // un fault e' corto, mentre il corpo di GetFormPdf e' un PDF in base64.
  const fault = leggiFault(xml.slice(0, 4000));
  if (fault) throw new ErroreFieldView(`${operazione}: ${fault}`, { stato: res.status, corpo: xml.slice(0, 600), fault });
  if (!res.ok) throw new ErroreFieldView(`${operazione} -> HTTP ${res.status}`, { stato: res.status, corpo: xml.slice(0, 600) });

  const testo = testoRisultato(xml, operazione);
  if (!testo) return null;
  try {
    return JSON.parse(testo);
  } catch {
    throw new ErroreFieldView(`${operazione}: il risultato non e' JSON valido`, { corpo: testo.slice(0, 600) });
  }
}

// ── lettura tollerante delle risposte ─────────────────────────────────────
const eOggetto = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/** Primo valore semplice fra i nomi dati, senza badare alle maiuscole. */
function campo(dati, ...nomi) {
  const minuscole = new Map(Object.entries(dati).map(([k, v]) => [k.toLowerCase(), v]));
  for (const nome of nomi) {
    const v = minuscole.get(nome.toLowerCase());
    if (v != null && typeof v !== 'object') return String(v).trim();
  }
  return '';
}

/** {Success:false} o un campo d'errore valorizzato: l'API ha risposto "no" con HTTP 200. */
function alzaSeErroreApi(dato, operazione) {
  if (!eOggetto(dato)) return;
  const m = new Map(Object.entries(dato).map(([k, v]) => [k.toLowerCase(), v]));
  const esito = m.has('success') ? m.get('success') : m.get('issuccess');
  const fallito = esito === false || (typeof esito === 'string' && ['false', '0', 'failed'].includes(esito.trim().toLowerCase()));
  const errore = ['error', 'errormessage', 'fault', 'exception'].map((k) => m.get(k)).find(Boolean);
  if (fallito || errore) {
    const messaggio = typeof errore === 'string' ? errore : (m.get('message') || 'l\'API ha segnalato un errore');
    throw new ErroreFieldView(`${operazione}: ${messaggio}`, { corpo: JSON.stringify(dato).slice(0, 600) });
  }
}

/**
 * L'elenco dentro la risposta: gia' un array, oppure sotto uno dei nomi attesi,
 * oppure l'unico array presente. null = forma non riconosciuta (lo decide chi chiama).
 */
function trovaElenco(dato, nomi, eSingolo = () => false) {
  let corrente = dato;
  for (let giro = 0; giro < 3; giro++) {
    if (Array.isArray(corrente)) return corrente.every(eOggetto) ? corrente : null;
    if (!eOggetto(corrente)) return null;
    const chiavi = Object.keys(corrente);
    const nota = nomi.map((n) => chiavi.find((k) => k.toLowerCase() === n.toLowerCase())).find(Boolean);
    if (nota) { corrente = corrente[nota]; continue; }
    const elenchi = chiavi.filter((k) => Array.isArray(corrente[k]));
    if (elenchi.length === 1) { corrente = corrente[elenchi[0]]; continue; }
    return eSingolo(corrente) ? [corrente] : null;
  }
  return null;
}

/** "A > B / C" -> ['A', 'B', 'C']. I punti restano: "A01.01.01 Sottofondi" e' una voce sola. */
export const percorsoWbs = (posizione) => String(posizione || '').trim().split(/\s*(?:>|\/|\\|→)\s*/).filter(Boolean);

function normalizzaForm(dati) {
  const id = campo(dati, 'FormID', 'ID');
  if (!id) throw new ErroreFieldView('GetProjectFormsList: un form e\' arrivato senza FormID', { corpo: JSON.stringify(dati).slice(0, 600) });
  const tipo = campo(dati, 'FormType', 'TemplateType', 'Type');
  const stato = campo(dati, 'Status', 'FormStatus');
  const posizione = campo(dati, 'Location', 'FormLocation', 'GeometryLocation');
  return {
    id,
    tipo,
    titolo: campo(dati, 'FormName', 'FormTitle', 'Title', 'Name', 'Description', 'FormTemplateName', 'TemplateName'),
    stato,
    dataStato: campo(dati, 'StatusDate', 'StatusChangedDate') || null,
    creato: campo(dati, 'CreatedDate', 'CreatedOn', 'DateCreated', 'Created') || null,
    posizione,
    wbs: percorsoWbs(posizione),
    nonConformita: tipo.toLowerCase() === TIPO_CONTROLLO_QUALITA,
    aperto: !STATI_CHIUSI.has(stato.toLowerCase()),
  };
}

// ── intervallo di date ────────────────────────────────────────────────────
function giorno(testo, etichetta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(testo || '').trim());
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  if (!d || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) {
    throw new RangeError(`${etichetta}: serve una data nel formato AAAA-MM-GG`);
  }
  return d;
}

function piuMesi(data, mesi) {
  const r = new Date(data.getFullYear(), data.getMonth() + mesi, 1);
  const ultimo = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
  r.setDate(Math.min(data.getDate(), ultimo));
  return r;
}

/**
 * Controlla l'intervallo prima di chiamare: Field View lo rifiuta comunque, ma con un
 * messaggio poco chiaro. Lancia RangeError (errore di chi chiede, non del servizio).
 * @returns {{da:string, a:string}} estremi ISO, giornate intere
 */
export function intervallo(dal, al) {
  const inizio = giorno(dal, 'data di inizio');
  const fine = giorno(al, 'data di fine');
  if (fine < inizio) throw new RangeError('la data di fine viene prima di quella di inizio');
  fine.setHours(23, 59, 59);
  if (fine > piuMesi(inizio, 3)) throw new RangeError('il periodo non può superare i tre mesi: Field View non accetta intervalli più lunghi');
  return { da: `${dal.trim()}T00:00:00`, a: `${al.trim()}T23:59:59` };
}

// ── operazioni ────────────────────────────────────────────────────────────
/**
 * Form di un progetto nel periodo dato.
 * @param {{progetto:string, dal:string, al:string, criterio?:keyof CRITERI}} p  date AAAA-MM-GG
 */
export async function elencoForm({ progetto, dal, al, criterio = 'creato' }) {
  if (!String(progetto || '').trim()) throw new RangeError('manca il progetto');
  if (!CRITERI[criterio]) throw new RangeError(`criterio sconosciuto: ${criterio} (validi: ${Object.keys(CRITERI).join(', ')})`);
  const { da, a } = intervallo(dal, al);
  const date = Object.fromEntries(CRITERI[criterio].map((nome, i) => [nome, i === 0 ? da : a]));

  const dato = await chiamaJson('API_FormsServices.asmx', 'GetProjectFormsList', [
    ['projectId', String(progetto).trim()],
    ['formTemplateLinkIds', []],
    ['includeDeleted', false],
    ['createdDateFrom', date.createdDateFrom ?? null],
    ['createdDateTo', date.createdDateTo ?? null],
    ['statusChangedDateFrom', date.statusChangedDateFrom ?? null],
    ['statusChangedDateTo', date.statusChangedDateTo ?? null],
    ['lastmodifiedDateFrom', date.lastmodifiedDateFrom ?? null],
    ['lastmodifiedDateTo', date.lastmodifiedDateTo ?? null],
    ['lastmodifiedOnServerDateFrom', null],
    ['lastmodifiedOnServerDateTo', null],
    ['includeDeletedLocations', false],
  ]);
  alzaSeErroreApi(dato, 'GetProjectFormsList');
  if (dato == null) return [];

  const elenco = trovaElenco(dato, ['Forms', 'FormList', 'Items'],
    (o) => Object.keys(o).some((k) => ['formid', 'formtype'].includes(k.toLowerCase())));
  if (!elenco) {
    throw new ErroreFieldView('GetProjectFormsList: risposta in una forma non riconosciuta', { corpo: JSON.stringify(dato).slice(0, 600) });
  }
  log.info('Field View GetProjectFormsList', { progetto, dal, al, criterio, form: elenco.length });
  return elenco.map(normalizzaForm);
}

/** PDF completo del form (azioni, commenti, allegati, storia degli stati). */
export async function pdfForm(formId) {
  const dato = await chiamaJson('API_FormsServices.asmx', 'GetFormPdf', [
    ['formId', String(formId).trim()],
    ['showActions', true],
    ['showAnsweredBy', true],
    ['showAttachedComments', true],
    ['showAttachedDocuments', true],
    ['showAttachedImages', true],
    ['showStatusAuditTrail', true],
    ['imageSize', 'Small'],
    ['fullResolutionImages', false],
  ], { timeoutMs: Math.max(CONFIG.fieldview.timeoutMs, 120000) });   // il PDF si genera al momento: e' lento
  alzaSeErroreApi(dato, 'GetFormPdf');

  const carico = typeof dato === 'string' ? dato : eOggetto(dato) ? campo(dato, 'FilePayload') : '';
  if (!carico) throw new ErroreFieldView('GetFormPdf: la risposta non contiene il file');
  if (!/^[A-Za-z0-9+/\s]+={0,2}\s*$/.test(carico)) throw new ErroreFieldView('GetFormPdf: il file ricevuto non e\' base64 valido');
  const pdf = Buffer.from(carico, 'base64');
  if (!pdf.length) throw new ErroreFieldView('GetFormPdf: il file ricevuto e\' vuoto');
  log.info('Field View GetFormPdf', { formId, byte: pdf.length });
  return pdf;
}

/**
 * Progetti visibili al token. La forma della risposta di GetProjectDetails non e'
 * documentata nell'SDK: qui si legge in modo tollerante e chi chiama deve saper
 * ripiegare sul codice progetto scritto a mano.
 */
export async function elencoProgetti({ nome = '', id = '' } = {}) {
  const dato = await chiamaJson('API_ProjectServices.asmx', 'GetProjectDetails', [
    ['projectID', String(id || '').trim() || null],
    ['projectName', String(nome || '').trim()],
    ['businessUnitIDs', []],
    ['activeOnly', true],
    ['startRow', 0],
    ['pageSize', 200],
  ]);
  alzaSeErroreApi(dato, 'GetProjectDetails');
  const elenco = trovaElenco(dato, ['Projects', 'ProjectDetails', 'ProjectInformation', 'Items'],
    (o) => Object.keys(o).some((k) => k.toLowerCase() === 'projectid'));
  if (!elenco) throw new ErroreFieldView('GetProjectDetails: risposta in una forma non riconosciuta', { corpo: JSON.stringify(dato ?? null).slice(0, 600) });
  return elenco
    .map((p) => ({ id: campo(p, 'ProjectID', 'ID'), nome: campo(p, 'ProjectName', 'Name', 'Description') }))
    .filter((p) => p.id);
}
