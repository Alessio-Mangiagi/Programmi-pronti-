// "><(((º> sabusabu <º)))><"
// Protocollo automatico: a uno o piu' orari del giorno (PROTOCOLLO_ORA, predefinito 09:30) porta in Viewpoint For
// Projects i documenti del protocollo in entrata e in uscita del DMS (Enterprise DMS di TeamSystem,
// database TS_DMS), ciascuno nel progetto Viewpoint della sua commessa:
//
//   <progetto Viewpoint> / 04_Segreteria / Protocollo Entrata|Uscita / «8233-26 - oggetto» / <file>
//
// Lettera e allegati di un protocollo stanno nella stessa cartella (scelta dell'utente, 22/12/2026).
// Dal 28/12/2026 la destinazione si sceglie (pagina Protocollo, destinazioneProtocollo()): Viewpoint come
// sopra, oppure SkyTower, nel progetto con lo stesso codice commessa, con la stessa struttura:
//   <progetto SkyTower della commessa> / 04_Segreteria / Protocollo Entrata|Uscita / «8233-26 - oggetto» / <file>
// I progetti SkyTower che mancano li crea il Ponte (POST /suite/commesse di SkyTower, CONTRATTI § 5).
// Quando parte: PROTOCOLLO_ORA e' un orario («09:30») o un elenco di orari («09:30,13:00,17:30»,
// avvii multipli in giornata, richiesta del 23/12/2026). Ogni orario e' un TURNO: il giro parte una
// volta per turno, appena possibile dopo quell'ora. Se il PC si accende dopo l'ora il giro parte
// subito (pochi secondi dopo l'avvio del Ponte); piu' turni saltati (PC spento) diventano un giro
// solo. L'ultimo turno fatto si salva in <DATA_DIR>/protocollo/giorno.json («AAAA-MM-GG HH:MM»),
// cosi' un riavvio non lo ripete. Un giro non riuscito riprova dopo RIPROVA_MS. Il Ponte parte da
// solo all'accesso a Windows: installa-avvio-automatico.ps1.
// Si parte da tutto lo storico: il registro di ogni progetto (<DATA_DIR>/protocollo/<id>.json) ricorda
// cosa e' gia' arrivato, quindi dal secondo giro in poi si portano solo i nuovi e le nuove versioni.
//
// QUALI documenti (29/12/2026, si sceglie dalla pagina e vale anche per i giri automatici):
//  - «giorno»: solo quelli caricati nel DMS nell'ultimo giorno. L'ultimo giorno e' quello dei dati, non
//    dell'orologio: il database e' una copia che si ferma alla sera prima, e «24 ore fa» ne perderebbe la
//    mattina. Si torna piu' indietro, fino all'ultimo giro riuscito, dopo un fine settimana, a PC spento o
//    dopo un giro con errori (dalQuando e orizzonte.json): cosi' non resta fuori niente;
//  - «tutto»: tutto lo storico. In entrambi i casi il registro evita di ricaricare cio' che e' gia' arrivato.
// Ogni file e' diverso: due file con lo stesso contenuto (MD5 del DMS) nella stessa commessa si portano una
// volta sola, l'altro finisce nel rapporto come «doppione» (segnaDoppioni in src/travaso.js).
// Viewpoint oggi puo' lasciare a 0 byte i file caricati con l'API (docs/RICHIESTE-TRIMBLE.md): il primo file
// di ogni giro si ricontrolla (conVerifica) e, se e' vuoto, il giro si ferma e i giri automatici diventano
// prove finche' un giro avviato a mano non riesce.
//
// Come si legge il DMS (sola lettura, struttura verificata sul database vero il 22/12/2026):
//  - ogni documento e' un oggetto (Object_Object) di una classe (Class_Class); il protocollo sono le
//    classi «<societa> - COMUNICAZIONI IN ENTRATA» / «… IN USCITA»;
//  - numero di protocollo e oggetto stanno in Object_Index (varchar_35 = Protocollo, Title = oggetto);
//  - la commessa e' l'attributo «Progetto» (IdAttr 53): un legame in Object_Linkage verso un oggetto
//    il cui Title comincia col codice, es. «195-137_4       - ANAS - … VIAD. MORELLO 3»;
//  - i file sono in Object_Doc; d.IdDoc = d.CurrentVersion tiene solo l'ultima versione. FileName e'
//    relativo: il file si cerca sotto TRAVASO_SQL_BASE, dentro le cartelle ammesse TRAVASO_SQL_RADICI.
// Abbinamento commessa -> progetto Viewpoint: il nome del progetto Viewpoint comincia col codice
// («195-137-4 - Morello 3», «177-125_ANAS - CT 13_22»); nel DMS il sotto-lotto si scrive con "_"
// (195-137_4), in Viewpoint con "-": si confrontano dopo aver portato "_" a "-". Le sedi Viewpoint
// che cominciano con PROTOCOLLO_SEDI_ESCLUSE (predefinito "Zz": template e formazione) non contano.
// Protocolli senza commessa restano fuori e si contano. Le commesse invece si portano tutte (dal 29/12/2026), verso
// SkyTower e verso Viewpoint: quelle senza progetto lo ricevono, col nome che hanno nel DMS e la struttura comune
// agli altri progetti (modelloStruttura in src/struttura.js). In Viewpoint nascono accanto alle commesse sorelle
// (195-137-3 dove sta 195-137-4), altrimenti nella sede PROTOCOLLO_VFP_SEDE.
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { log } from './log.js';
import { conDatabase, controllaQuery, leggiRighe, vociDaRighe, impostazioniSql, motivoSql } from './sorgenti/sql.js';
import { travasa, rapportoCsv, lavoroInCorso } from './travaso.js';
import { conUtente as skytowerPer } from './destinazioni/skytower.js';
import { modelloStruttura, strutturaDi, applicaModello, applicaModelloVfp } from './struttura.js';

/** Codice commessa all'inizio del nome di un progetto Viewpoint: 177-125, 195-137-4, 194-092-3. */
export function codiceViewpoint(nome) {
  return /^\s*(\d{3}-\d{3}(?:-\d+)?)(?=$|[\s_-])/.exec(String(nome ?? ''))?.[1] ?? null;
}

/** Codice commessa all'inizio del titolo di un progetto del DMS, scritto come in Viewpoint (195-137_4 -> 195-137-4). */
export function codiceDms(titolo) {
  return /^\s*(\d{3}-\d{3}(?:[_-]\d+)?)(?=$|\s)/.exec(String(titolo ?? ''))?.[1]?.replace(/_/g, '-') ?? null;
}

/**
 * I progetti Viewpoint abbinabili, per codice commessa: quelli delle sedi e quelli dentro un altro progetto (le
 * commesse di «1 Cosedil Spa» stanno sotto la regione). Con lo stesso codice vince quello piu' in alto, cioe'
 * direttamente nella sede; due allo stesso livello sono ambigui: nessuno dei due riceve documenti (meglio fermarsi
 * che sbagliare progetto) e lo si dice. Chi ha «DA CANCELLARE» nel nome non conta.
 * @param {object} vfp  client Viewpoint (src/trimble/vfp.js, o uno finto nei test)
 * @returns {Promise<{progetti: Map<string,{id:string,nome:string,sede:string,sopra:string}>, ambigui:string[], sedi:Map<string,string>}>}
 *          `sopra` = id della sede o del progetto che lo contiene; `sedi` = nome della sede -> id
 */
export async function progettiViewpoint(vfp, { escluse = CONFIG.protocollo.sediEscluse } = {}) {
  const trovati = new Map();
  const ambigui = new Set();
  const sedi = new Map();
  const guarda = async (voci, sede, sopra, livello) => {
    for (const progetto of voci) {
      const codice = codiceViewpoint(progetto.nome);
      if (!codice || /da cancellare/i.test(progetto.nome)) continue;
      const gia = trovati.get(codice);
      if (gia && gia.livello < livello) continue;
      if (gia && gia.livello === livello) { ambigui.add(codice); continue; }
      ambigui.delete(codice);
      trovati.set(codice, { id: progetto.id, nome: progetto.nome, sede, sopra, livello });
    }
    if (livello >= 3) return;                       // sede > regione > commessa: piu' giu' non si va
    // una commessa non contiene altre commesse: si aprono solo i contenitori, a gruppi per non fare troppe richieste
    const contenitori = voci.filter((v) => !codiceViewpoint(v.nome));
    for (let i = 0; i < contenitori.length; i += 5) {
      const letti = await Promise.all(contenitori.slice(i, i + 5).map(async (c) => ({ c, voci: (await vfp.sfoglia('sottoprogetti', c.id)).voci })));
      for (const l of letti) await guarda(l.voci, sede, l.c.id, livello + 1);
    }
  };
  for (const azienda of (await vfp.sfoglia('radice')).voci) {
    for (const sede of (await vfp.sfoglia('azienda', azienda.id)).voci) {
      if (escluse && sede.nome.toLowerCase().startsWith(escluse.toLowerCase())) continue;
      sedi.set(sede.nome, sede.id);
      await guarda((await vfp.sfoglia('sede', sede.id)).voci, sede.nome, sede.id, 1);
    }
  }
  for (const c of ambigui) trovati.delete(c);
  for (const p of trovati.values()) delete p.livello;
  return { progetti: trovati, ambigui: [...ambigui].sort(), sedi };
}

/**
 * Dove creare in Viewpoint una commessa che manca: accanto a una sorella (stesso codice prima del lotto), se c'e',
 * altrimenti nella sede PROTOCOLLO_VFP_SEDE.
 * @returns {string|null} id della sede o del progetto, null se quella sede non esiste
 */
export function sopraPerNuova(codice, progetti, sedi) {
  const radice = codice.slice(0, 7);
  for (const [c, p] of progetti) if (p.sopra && c.slice(0, 7) === radice) return p.sopra;
  const nome = CONFIG.protocollo.vfpSede.trim().toLowerCase();
  return [...sedi].find(([n]) => n.trim().toLowerCase() === nome)?.[1] ?? null;
}

// Pezzo comune delle query: protocollo in entrata e in uscita, legato a una commessa (attributo 53).
// `altreJoin` aggiunge le tabelle che servono a una query sola. Solo letture; passa comunque da
// controllaQuery come ogni altra query del Ponte.
export const daDove = (altreJoin = '') => `
FROM Object_Object o
JOIN Class_Class c ON c.IdClass = o.IdClass
JOIN Object_Linkage l ON l.IdParent = o.IdObject AND l.IdAttr = 53
JOIN Object_Index ip ON ip.IdObject = l.IdChild${altreJoin}
WHERE (c.ClassName LIKE '%COMUNICAZIONI IN ENTRATA%' OR c.ClassName LIKE '%COMUNICAZIONI IN USCITA%')`;

/** Il codice della commessa calcolato in SQL: la prima parola del titolo del progetto del DMS. */
const CODICE_SQL = "LEFT(LTRIM(CAST(ip.Title AS nvarchar(200))), CHARINDEX(' ', LTRIM(CAST(ip.Title AS nvarchar(200))) + ' ') - 1)";

/**
 * Condizione SQL sui codici: per 195-137-4 accetta il titolo «195-137_4 …» e «195-137-4 …».
 * I codici sono gia' controllati (solo cifre e trattini), quindi si possono scrivere nel testo; in LIKE
 * il trattino basso e' un jolly e va scritto [_].
 */
export function condizioneCodici(codici) {
  const pezzi = [];
  for (const codice of codici) {
    if (!/^\d{3}-\d{3}(-\d+)?$/.test(codice)) throw new RangeError('codice commessa non valido: ' + codice);
    // come si scrive nel DMS: 195-137-4 oppure 195-137_4 (il secondo e' quello in uso)
    const scritture = new Set([codice, codice.replace(/^(\d{3}-\d{3})-/, '$1_')]);
    for (const s of scritture) {
      const titolo = 'LTRIM(CAST(ip.Title AS nvarchar(200)))';
      pezzi.push(`${titolo} LIKE '${s.replace(/_/g, '[_]')} %'`, `${titolo} = '${s}'`);
    }
  }
  return '(' + pezzi.join(' OR ') + ')';
}

/** Data e ora come le scrive il DMS (ora locale del server SQL): «2026-12-28 17:53:40». */
const DATA_ORA = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * Query dei file del protocollo per le commesse indicate (esportata per i test).
 * @param {string[]} codici
 * @param {{dal?: string|null}} [p]  solo i file caricati (Object_Doc.DateVersion: anche le nuove versioni) da quel momento
 */
export function queryProtocollo(codici, { dal = null } = {}) {
  if (dal && !DATA_ORA.test(dal)) throw new RangeError('data non valida: ' + dal);
  return `SELECT
  d.FileName AS [File], d.MD5 AS Impronta, d.FileSize AS Byte,
  CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'Protocollo Entrata' ELSE 'Protocollo Uscita' END AS Direzione,
  LTRIM(RTRIM(ISNULL(NULLIF(LTRIM(i.varchar_35), ''), 'senza numero ' + CAST(o.IdObject AS nvarchar(20)))
    + ' - ' + ISNULL(CAST(i.Title AS nvarchar(200)), ''))) AS Protocollo,
  ${CODICE_SQL} AS Commessa
${daDove(`
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}
  AND ${condizioneCodici(codici)}${dal ? `
  AND d.DateVersion >= CONVERT(datetime, '${dal}', 120)` : ''}
ORDER BY o.IdObject, d.FileName`;
}

/** Quando e' stato caricato l'ultimo file del protocollo: dice fin dove arriva la copia del database. */
const QUERY_ULTIMO = `SELECT CONVERT(varchar(19), MAX(d.DateVersion), 120) AS UltimoCaricamento
${daDove(`
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}`;

/**
 * Da quando prendere i documenti con la scelta «ultimo giorno».
 * @param {string|null} ultimo     ultimo caricamento presente nel DMS
 * @param {string|null} orizzonte  fin dove era arrivato l'ultimo giro riuscito verso la stessa destinazione
 * @returns {string|null} la mezzanotte dell'ultimo giorno presente, o prima se l'ultimo giro si era fermato prima
 */
export function dalQuando(ultimo, orizzonte = null) {
  if (!DATA_ORA.test(ultimo || '')) return null;
  const giorno = ultimo.slice(0, 10) + ' 00:00:00';
  return DATA_ORA.test(orizzonte || '') && orizzonte < giorno ? orizzonte : giorno;
}

/**
 * Quanti protocolli per commessa (anche quelle che in Viewpoint non ci sono). `Commessa` e' il titolo intero del
 * progetto del DMS («210-150      - RFI - …»): il codice lo ricava codiceDms, il nome nomeDaTitolo.
 */
const TITOLO_SQL = 'CAST(ip.Title AS nvarchar(200))';
const QUERY_COMMESSE = `SELECT ${TITOLO_SQL} AS Commessa, COUNT(DISTINCT o.IdObject) AS Protocolli
${daDove()}
GROUP BY ${TITOLO_SQL}`;

/** I protocolli caricati da `dal` che nel DMS non hanno una commessa con un codice: non si sa dove metterli. */
const querySenzaCommessa = (dal) => `SELECT DISTINCT TOP 200 ISNULL(NULLIF(LTRIM(i.varchar_35), ''), 'senza numero') AS Numero,
  CAST(i.Title AS nvarchar(200)) AS Oggetto
FROM Object_Object o
JOIN Class_Class c ON c.IdClass = o.IdClass
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion
WHERE (c.ClassName LIKE '%COMUNICAZIONI IN ENTRATA%' OR c.ClassName LIKE '%COMUNICAZIONI IN USCITA%')
  AND d.DateVersion >= CONVERT(datetime, '${dal}', 120)
  AND NOT EXISTS (SELECT 1 FROM Object_Linkage l JOIN Object_Index ip ON ip.IdObject = l.IdChild
    WHERE l.IdParent = o.IdObject AND l.IdAttr = 53 AND LTRIM(${TITOLO_SQL}) LIKE '[0-9][0-9][0-9]-[0-9][0-9][0-9]%')
ORDER BY Numero`;

/** Nome del progetto SkyTower dal titolo del DMS: «195-137_3      - ANAS - …» -> «195-137-3 - ANAS - …». */
export function nomeDaTitolo(titolo) {
  const codice = codiceDms(titolo);
  if (!codice) return null;
  const resto = String(titolo).trim().slice(codice.length).replace(/\s+/g, ' ').replace(/^[\s-]+/, '').trim();
  return resto ? codice + ' - ' + resto : codice;
}

/**
 * Le commesse che nel DMS hanno un codice (richiesta dell'utente del 29/12/2026: portarle tutte, su SkyTower e su
 * Viewpoint). `daCreare` = in Viewpoint non c'e' un progetto; l'id provvisorio non e' un UUID apposta. Se un codice ha piu' titoli vale quello con piu' protocolli.
 * @param {Array<{Commessa:string, Protocolli:number}>} righe  esito di QUERY_COMMESSE
 * @returns {Map<string,{id:string, nome:string, sede:string}>}
 */
export function progettiDms(righe) {
  const scelti = new Map();
  for (const r of righe) {
    const codice = codiceDms(r.Commessa);
    const n = Number(r.Protocolli) || 0;
    if (codice && !(scelti.get(codice)?.n >= n)) scelti.set(codice, { n, nome: nomeDaTitolo(r.Commessa) });
  }
  return new Map([...scelti].map(([codice, { nome }]) => [codice, { id: 'dms-' + codice, nome, sede: '', daCreare: true }]));
}

/** Database del DMS: PROTOCOLLO_DATABASE, oppure il primo di TRAVASO_SQL_DATABASE con "DMS" nel nome. */
export function databaseDms() {
  const { databases } = impostazioniSql();
  return CONFIG.protocollo.database || databases.find((d) => /dms/i.test(d)) || databases[0] || '';
}

// ── stato del giro (uno solo alla volta) ─────────────────────────────────
let giro = null;          // { avviato, finito, prova, stato, progetti: [...], fuori: {...}, errore }
let ultimo = null;        // l'ultimo giro finito
let timer = null;         // controllo periodico (setInterval) del giro automatico
let primo = null;         // primo controllo, poco dopo l'avvio del Ponte
let ultimoTentativo = 0;  // ms dell'ultimo giro automatico tentato (per la pausa dopo un errore)

const CONTROLLO_MS = 60_000;          // ogni quanto si guarda se e' ora di partire
const COMMESSE_PER_QUERY = 8;         // con «tutto»: quante commesse per volta (vedi leggiProtocollo)
const PRIMO_CONTROLLO_MS = 20_000;    // all'avvio: il tempo che rete e disco di rete siano pronti
export const RIPROVA_MS = 30 * 60_000; // dopo un giro non riuscito si riprova fra 30 minuti

/** Giorno locale AAAA-MM-GG (non toISOString: di notte l'UTC e' gia' un altro giorno). */
export const giornoDi = (d = new Date()) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// Il file si chiama ancora giorno.json (nome dei tempi del giro unico, tenuto per non perdere lo
// stato delle installazioni esistenti). Dentro: { giorno, turno: "AAAA-MM-GG HH:MM", quando }.
// Un file vecchio ha solo { giorno }: vale come il primo turno di quel giorno (vedi chiaveFatta).
const fileGiorno = () => path.join(CONFIG.cartellaDati, 'protocollo', 'giorno.json');
/** L'ultimo turno in cui il giro automatico e' finito: «AAAA-MM-GG HH:MM», «AAAA-MM-GG» (file vecchio) o null. */
function turnoFatto() {
  try {
    const dati = JSON.parse(fs.readFileSync(fileGiorno(), 'utf8'));
    return dati.turno || dati.giorno || null;
  } catch { return null; }
}
function segnaTurno(chiave) {
  fs.mkdirSync(path.dirname(fileGiorno()), { recursive: true });
  fs.writeFileSync(fileGiorno(), JSON.stringify({ giorno: chiave.slice(0, 10), turno: chiave, quando: new Date().toISOString() }, null, 2));
}

// ── destinazione del protocollo: Viewpoint o SkyTower (28/12/2026) ───────────────────────────────
// La sceglie l'amministratore dalla pagina Protocollo e vale anche per i giri automatici. Si salva in
// <DATA_DIR>/protocollo/destinazione.json con CHI l'ha scelta: verso SkyTower le chiamate girano a nome
// di un utente (X-Suite-Email, modules/suite.py di SkyTower) e il giro automatico non ha una richiesta
// da cui prenderlo, quindi usa quello salvato. Senza file vale PROTOCOLLO_DESTINAZIONE (predefinito vfp).
export const DESTINAZIONI_PROTOCOLLO = ['vfp', 'skytower'];
const fileDestinazione = () => path.join(CONFIG.cartellaDati, 'protocollo', 'destinazione.json');

/** La destinazione in uso: { sistema: 'vfp'|'skytower', chi: {utente, nome, email}|null, quando: ISO|null }. */
export function destinazioneProtocollo() {
  try {
    const d = JSON.parse(fs.readFileSync(fileDestinazione(), 'utf8'));
    if (DESTINAZIONI_PROTOCOLLO.includes(d.sistema)) return { sistema: d.sistema, chi: d.chi || null, quando: d.quando || null };
  } catch { /* file assente o rovinato: vale il .env */ }
  const sistema = DESTINAZIONI_PROTOCOLLO.includes(CONFIG.protocollo.destinazione) ? CONFIG.protocollo.destinazione : 'vfp';
  return { sistema, chi: null, quando: null };
}

/** Salva la scelta della pagina. `chi` = utente del portale che la fa (chiE di src/rotte/travaso.js). */
export function scegliDestinazioneProtocollo(sistema, chi = null) {
  if (!DESTINAZIONI_PROTOCOLLO.includes(sistema)) throw new RangeError(`destinazione sconosciuta: ${sistema} (valide: ${DESTINAZIONI_PROTOCOLLO.join(', ')})`);
  if (giro) throw new RangeError('il protocollo automatico sta girando: cambiare destinazione quando ha finito');
  const voce = { sistema, chi: chi && (chi.email || chi.utente) ? { utente: chi.utente || null, nome: chi.nome || null, email: chi.email || null } : null, quando: new Date().toISOString() };
  fs.mkdirSync(path.dirname(fileDestinazione()), { recursive: true });
  fs.writeFileSync(fileDestinazione(), JSON.stringify(voce, null, 2));
  log.info('protocollo: destinazione scelta', { sistema, utente: voce.chi?.email || voce.chi?.utente || null });
  return voce;
}

// ── file di stato in <DATA_DIR>/protocollo/ ──────────────────────────────────────────────────────
const fileStato = (nome) => path.join(CONFIG.cartellaDati, 'protocollo', nome);
const leggiStato = (nome) => { try { return JSON.parse(fs.readFileSync(fileStato(nome), 'utf8')) || {}; } catch { return {}; } };
function scriviStato(nome, dati) {
  fs.mkdirSync(path.dirname(fileStato(nome)), { recursive: true });
  fs.writeFileSync(fileStato(nome), JSON.stringify(dati, null, 2));
}

/** Quali documenti porta il giro: «giorno» (predefinito) o «tutto». La scelta sta in quali.json. */
export const QUALI_PROTOCOLLO = ['giorno', 'tutto'];
export function qualiProtocollo() {
  const { quali } = leggiStato('quali.json');
  return QUALI_PROTOCOLLO.includes(quali) ? quali : 'giorno';
}
export function scegliQualiProtocollo(quali, chi = null) {
  if (!QUALI_PROTOCOLLO.includes(quali)) throw new RangeError(`scelta sconosciuta: ${quali} (valide: ${QUALI_PROTOCOLLO.join(', ')})`);
  if (giro) throw new RangeError('il protocollo automatico sta girando: cambiare quando ha finito');
  scriviStato('quali.json', { quali, utente: chi?.utente || null, quando: new Date().toISOString() });
  log.info('protocollo: documenti scelti', { quali, utente: chi?.utente || null });
}

// Freno dei file vuoti: c'e' questo file = l'ultimo caricamento controllato su Viewpoint era a 0 byte.
const FRENO = 'viewpoint-file-vuoti.json';
// Progetti SkyTower appena creati a cui manca ancora la struttura: { codice: quando }.
const DA_COMPLETARE = 'strutture-da-completare.json';
const frenoViewpoint = () => { const f = leggiStato(FRENO); return f.quando ? f : null; };

const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Il client Viewpoint con il controllo sul PRIMO file del giro: gli altri aspettano che sia arrivato davvero.
 * Se dopo CONFIG.protocollo.verificaMs pesa ancora 0 byte, `vuoto` prende il codice del documento e ogni
 * caricamento successivo viene rifiutato: al massimo un documento vuoto per giro, invece di centinaia.
 * Il file controllato non entra nel registro (caricaDocumento lancia), quindi si riprovera'.
 */
export function conVerifica(vfp) {
  let primo = null;                         // promessa del controllo in corso o riuscito
  const sonda = { vuoto: null, provato: false };       // provato = un file di questo giro e' arrivato pieno
  const rifiuta = () => { throw new Error('non caricato: Viewpoint ha lasciato vuoto (0 byte) il primo file del giro'); };
  const controlla = async (dati) => {
    const esito = await vfp.caricaDocumento(dati);
    const scadenza = Date.now() + CONFIG.protocollo.verificaMs;
    while (!(await vfp.pesoDocumento(esito.documento.id))) {
      if (Date.now() >= scadenza) { sonda.vuoto = esito.documento.id; rifiuta(); }
      await pausa(Math.min(15_000, Math.max(1, CONFIG.protocollo.verificaMs / 10)));
    }
    sonda.provato = true;
    fs.rmSync(fileStato(FRENO), { force: true });     // i caricamenti funzionano: via il freno
    return esito;
  };
  const caricaDocumento = async (dati) => {
    while (primo) {
      // un errore diverso dal file vuoto (rete, permessi) non dice niente: il prossimo file rifa' il controllo
      if (await primo.then(() => true, () => false)) return vfp.caricaDocumento(dati);
      if (sonda.vuoto) rifiuta();
    }
    const mio = controlla(dati);
    primo = mio;
    mio.catch(() => { if (primo === mio && !sonda.vuoto) primo = null; });
    return mio;
  };
  return { cliente: { ...vfp, caricaDocumento }, sonda };
}

/** Codice commessa per confrontare Viewpoint, DMS e SkyTower: "_" come "-", senza spazi, maiuscolo. */
const chiaveCommessa = (c) => String(c ?? '').replace(/_/g, '-').replace(/\s+/g, '').toUpperCase();

/** Nome del registro di un progetto: Viewpoint per id (come sempre), SkyTower per codice commessa. */
export const idRegistro = (sistema, progetto, codice) => (sistema === 'skytower' ? 'skytower-' + codice : progetto.id);

export const statoProtocollo = () => {
  const fatto = turnoFatto();
  const dest = destinazioneProtocollo();
  return {
    destinazione: dest.sistema,
    // a nome di chi girano le chiamate a SkyTower (solo l'email o lo username, niente altro)
    destinazioneUtente: dest.chi?.email || dest.chi?.utente || null,
    quali: qualiProtocollo(),
    // con destinazione Viewpoint e l'ultimo caricamento vuoto i giri automatici fanno solo la prova
    freno: dest.sistema === 'vfp' ? frenoViewpoint() : null,
    automatico: CONFIG.protocollo.automatico,
    ora: CONFIG.protocollo.ora,
    orari: orariDelGiro(CONFIG.protocollo.ora),   // gli orari validi, in ordine: la pagina li mostra cosi'
    cartella: CONFIG.protocollo.cartella,
    database: databaseDms(),
    prossimo: CONFIG.protocollo.automatico ? prossimoGiro(CONFIG.protocollo.ora, new Date(), fatto).toISOString() : null,
    fattoOggi: Boolean(fatto) && fatto.slice(0, 10) === giornoDi(),
    // l'orario dell'ultimo turno fatto oggi («13:00»), per dire «già fatto il giro delle 13:00»
    turnoFattoOggi: fatto && fatto.slice(0, 10) === giornoDi() ? chiaveFatta(fatto, CONFIG.protocollo.ora).slice(11) : null,
    inCorso: giro,
    ultimo,
  };
};

/**
 * I file del protocollo da guardare, di tutte le commesse che nel DMS hanno un codice; quelle senza progetto in
 * Viewpoint hanno `daCreare`. Usata dal giro e dal richiamo dei file mancanti (src/richiamo.js), cosi' i due parlano sempre degli stessi documenti.
 * @returns {Promise<{progetti:Map, ambigui:string[], dal:string|null, ultimoCaricamento:string|null, righe:object[],
 *   alTetto:boolean, commesse:object[], senzaCommessa:object[], perProgetto:Map<string,{codice:string, progetto:object, righe:object[]}>}>}
 */
export async function leggiProtocollo({ vfp, quali = qualiProtocollo(), dove = destinazioneProtocollo().sistema }) {
  const { progetti, ambigui, sedi } = await progettiViewpoint(vfp);
  // verso SkyTower un codice doppio in Viewpoint non e' un dubbio: la commessa si prende dal DMS
  if (dove === 'skytower') ambigui.length = 0;
  const letto = await conDatabase(databaseDms(), async () => {
    // prima l'ultimo caricamento, poi i file: cio' che arriva in mezzo si riprende al giro dopo
    const ultimoCaricamento = (await leggiRighe({ query: controllaQuery(QUERY_ULTIMO) }))[0]?.UltimoCaricamento || null;
    const dal = quali === 'giorno' ? dalQuando(ultimoCaricamento, leggiStato('orizzonte.json')[dove]) : null;
    const commesse = await leggiRighe({ query: controllaQuery(QUERY_COMMESSE) });
    // Tutte le commesse del DMS. Per quelle che sono anche in Viewpoint resta il progetto di Viewpoint; quelle che
    // li' sono ambigue restano fuori verso Viewpoint: crearne un terzo peggiorerebbe il dubbio.
    for (const [codice, p] of progettiDms(commesse)) if (!progetti.has(codice) && !ambigui.includes(codice)) progetti.set(codice, p);
    if (!progetti.size) throw new RangeError('nessuna commessa trovata: servono progetti col codice commessa all\'inizio del nome');
    // Con «tutto» si legge a gruppi di commesse: in una query sola lo storico supererebbe TRAVASO_SQL_MAX_RIGHE
    // e gli ultimi file, sempre gli stessi, non arriverebbero mai.
    const codici = [...progetti.keys()].sort();
    const passo = dal ? codici.length : COMMESSE_PER_QUERY;
    const righe = [];
    let alTetto = false;
    for (let i = 0; i < codici.length; i += passo) {
      const pezzo = await leggiRighe({ query: controllaQuery(queryProtocollo(codici.slice(i, i + passo), { dal })) });
      if (pezzo.length >= impostazioniSql().maxRighe) alTetto = true;
      for (const r of pezzo) righe.push(r);
    }
    const senzaCommessa = dal ? await leggiRighe({ query: controllaQuery(querySenzaCommessa(dal)) }) : [];
    return { ultimoCaricamento, dal, righe, alTetto, commesse, senzaCommessa };
  });
  // Righe -> progetto della loro commessa
  const perProgetto = new Map();
  for (const r of letto.righe) {
    const codice = codiceDms(r.Commessa);
    const p = progetti.get(codice);
    if (!p) continue;
    if (!perProgetto.has(p.id)) perProgetto.set(p.id, { codice, progetto: p, righe: [] });
    perProgetto.get(p.id).righe.push(r);
  }
  return { progetti, ambigui, sedi, perProgetto, ...letto };
}

/** Righe del DMS -> voci del travaso (Direzione / Protocollo / file), con l'MD5 del DMS che riconosce i doppioni. */
export function vociProtocollo(righe) {
  const { voci } = vociDaRighe(righe, { colonnaFile: 'File', colonneCartelle: ['Direzione', 'Protocollo'], colonnaTitolo: '' });
  // riga = posizione nella query, da 1
  for (const v of voci) v.impronta = String(righe[v.riga - 1].Impronta || '').trim().toUpperCase() || undefined;
  return voci;
}

/**
 * Un giro completo: progetti Viewpoint -> file del protocollo dal DMS -> travaso progetto per progetto.
 * Non lancia: l'esito (anche l'errore) finisce in `ultimo` e nel log, cosi' il timer non si ferma mai.
 *
 * Le commesse sono tutte quelle del DMS (dal 29/12/2026) e ognuna va nel progetto con quel codice; i progetti che
 * mancano li crea, ma solo se c'e' almeno un file da metterci. Verso SkyTower (POST /suite/commesse, solo un
 * amministratore dell'organizzazione) con la struttura del progetto Viewpoint se c'e', altrimenti con quella comune
 * (modelloStruttura di src/struttura.js). Verso Viewpoint con la struttura comune, e solo dopo che un file dello
 * stesso giro e' arrivato pieno in un progetto che c'era gia', se l'ultimo caricamento era vuoto: un archivio
 * aziendale non si riempie di progetti vuoti. In prova non crea niente: li segna `daCreare`. Registro a parte (<DATA_DIR>/protocollo/skytower-<codice>.json).
 * `avanzamento` {fase, fatti, totale} dice alla pagina a che punto e' il giro.
 * @param {object} p
 * @param {object} p.vfp         client Viewpoint (serve sempre: da li' l'elenco delle commesse)
 * @param {boolean} [p.prova]    true = non carica niente, dice solo cosa farebbe
 * @param {'giorno'|'tutto'} [p.quali]    quali documenti; predefinita la scelta della pagina (qualiProtocollo)
 * @param {boolean} [p.automatico]  giro del timer: con il freno dei file vuoti diventa una prova
 * @param {'vfp'|'skytower'} [p.sistema]  destinazione; predefinita quella scelta (destinazioneProtocollo)
 * @param {object} [p.skytower]  client SkyTower (conUtente di src/destinazioni/skytower.js); predefinito
 *                               quello dell'utente che ha scelto la destinazione
 * @returns {Promise<object>} il riepilogo del giro
 */
export async function eseguiProtocollo({ vfp, prova = false, motivo = 'a mano', sistema, skytower, quali = qualiProtocollo(), automatico = false } = {}) {
  if (giro) throw new RangeError('il protocollo automatico sta già girando: aspettare che finisca');
  const scelta0 = destinazioneProtocollo();
  const dove = sistema || scelta0.sistema;
  const freno = dove === 'vfp' && automatico && !prova ? frenoViewpoint() : null;
  if (freno) prova = true;
  const mio = { avviato: new Date().toISOString(), finito: null, prova, motivo, destinazione: dove, quali, dal: null, avviso: null, stato: 'in_corso', avanzamento: { fase: 'Lettura delle commesse e del DMS', fatti: 0, totale: 0 }, progetti: [], fuori: null, ambigui: [], errore: null, conteggi: {} };
  giro = mio;
  if (freno) mio.avviso = 'Solo prova, niente caricato: l\'ultimo file mandato a Viewpoint è rimasto vuoto (0 byte). I giri automatici riprendono dopo un «Avvia adesso» riuscito, oppure scegliendo SkyTower.';
  try {
    // La cartella dei file del DMS deve essere indicata: senza, ogni file sarebbe un errore.
    const manca = motivoSql();
    if (manca) throw new RangeError(manca);
    if (lavoroInCorso()) throw new RangeError('c\'è un trasferimento in corso dalla pagina Trasferimento: il protocollo riparte al prossimo giro');

    if (!DESTINAZIONI_PROTOCOLLO.includes(dove)) throw new RangeError('destinazione sconosciuta: ' + dove);
    if (!QUALI_PROTOCOLLO.includes(quali)) throw new RangeError('scelta sconosciuta: ' + quali);
    let sky = null;
    let suSkyTower = new Set();      // commesse che hanno gia' un progetto in SkyTower (chiaveCommessa)
    if (dove === 'skytower') {
      if (!skytower && !scelta0.chi) throw new RangeError('per SkyTower serve sapere a nome di chi lavorare: scegliere SkyTower dalla pagina Protocollo automatico');
      sky = skytower || skytowerPer(scelta0.chi);
      suSkyTower = new Set((await sky.commesse()).map((c) => chiaveCommessa(c.commessa)));
    }
    const letto = await leggiProtocollo({ vfp, quali, dove });
    const { progetti, righe, commesse, ultimoCaricamento, perProgetto } = letto;
    mio.avanzamento.totale = righe.length;
    mio.ambigui = letto.ambigui;
    mio.dal = letto.dal;
    // Primo giro in assoluto: si segna da dove si parte. Se non riesce (per esempio i file del DMS non sono
    // ancora arrivati) i giorni che passano nel frattempo si recuperano quando riesce.
    const orizzonti = leggiStato('orizzonte.json');
    if (!prova && mio.dal && !orizzonti[dove]) scriviStato('orizzonte.json', { ...orizzonti, [dove]: mio.dal });
    if (letto.alTetto) log.avviso('protocollo: righe al tetto TRAVASO_SQL_MAX_RIGHE, alcuni file arriveranno al giro dopo', { righe: righe.length });

    // Protocolli rimasti fuori: commessa vuota o assente in Viewpoint.
    const fuori = { senzaCommessa: 0, commesseNonInViewpoint: {} };
    for (const r of commesse) {
      const codice = codiceDms(r.Commessa);
      const n = Number(r.Protocolli) || 0;
      if (!codice) fuori.senzaCommessa += n;
      else if (!progetti.has(codice)) fuori.commesseNonInViewpoint[codice] = (fuori.commesseNonInViewpoint[codice] || 0) + n;
    }
    if (letto.senzaCommessa.length) fuori.elenco = letto.senzaCommessa.map((r) => ({ numero: String(r.Numero ?? ''), oggetto: String(r.Oggetto ?? '') }));
    mio.fuori = fuori;

    const cartellaRegistri = path.join(CONFIG.cartellaDati, 'protocollo');
    fs.mkdirSync(cartellaRegistri, { recursive: true });
    const { cliente, sonda } = sky || prova ? { cliente: sky || vfp, sonda: {} } : conVerifica(vfp);

    // i progetti da creare per ultimi: verso Viewpoint prima si vede se i caricamenti funzionano
    const inOrdine = [...perProgetto.values()].sort((a, b) => Boolean(a.progetto.daCreare) - Boolean(b.progetto.daCreare));
    for (const { codice, progetto, righe: sue } of inOrdine) {
      const voci = vociProtocollo(sue);
      const nuovoVfp = !sky && Boolean(progetto.daCreare);
      let registro = idRegistro(dove, progetto, codice);
      // id: serve alla pagina per scaricare il rapporto CSV del progetto (/api/protocollo/rapporto/:id)
      const riga = { id: registro, codice, progetto: progetto.nome, file: voci.length, conteggi: {}, errore: null };
      mio.progetti.push(riga);
      try {
        mio.avanzamento.fase = 'Caricamento di ' + progetto.nome;
        if (sky && !suSkyTower.has(chiaveCommessa(codice))) {
          // il progetto SkyTower della commessa non c'e': in prova lo si dice, nel giro vero lo si crea. Se
          // nessun file si puo' leggere non si crea: resterebbe un progetto vuoto (gli errori si vedono lo stesso)
          if (prova) riga.daCreare = true;
          else if (voci.some((v) => v.assoluto && fs.existsSync(v.assoluto))) {
            mio.avanzamento.fase = 'Creazione del progetto ' + progetto.nome;
            // segnata prima di creare: se la struttura non riesce, il giro dopo la completa
            scriviStato(DA_COMPLETARE, { ...leggiStato(DA_COMPLETARE), [codice]: new Date().toISOString() });
            await sky.creaCommessa({ codice, nome: progetto.nome });
            suSkyTower.add(chiaveCommessa(codice));
            riga.creato = true;
            log.info('protocollo: progetto SkyTower creato', { commessa: codice, nome: progetto.nome });
          }
        }
        if (nuovoVfp) {
          if (prova) riga.daCreare = true;
          else if (voci.some((v) => v.assoluto && fs.existsSync(v.assoluto))) {
            if (frenoViewpoint() && !sonda.provato) throw new Error('progetto non creato: l\'ultimo file mandato a Viewpoint è rimasto vuoto. Si crea appena un caricamento arriva pieno in una commessa che c\'è già');
            const sopra = sopraPerNuova(codice, progetti, letto.sedi);
            if (!sopra) throw new Error(`progetto non creato: in Viewpoint non c'è la sede «${CONFIG.protocollo.vfpSede}» (PROTOCOLLO_VFP_SEDE)`);
            mio.avanzamento.fase = 'Creazione del progetto ' + progetto.nome;
            scriviStato(DA_COMPLETARE, { ...leggiStato(DA_COMPLETARE), ['vfp:' + codice]: new Date().toISOString() });
            progetto.id = await vfp.creaProgetto({ nome: progetto.nome, sopra });
            progetto.daCreare = false;
            registro = riga.id = idRegistro(dove, progetto, codice);
            riga.creato = true;
          }
        }
        const daCompletare = sky ? codice : 'vfp:' + codice;
        if (!prova && (sky ? suSkyTower.has(chiaveCommessa(codice)) : !progetto.daCreare) && leggiStato(DA_COMPLETARE)[daCompletare]) {
          try {
            mio.avanzamento.fase = 'Struttura del progetto ' + progetto.nome;
            if (sky) await applicaModello(sky, codice, progetto.daCreare ? await modelloStruttura(vfp) : await strutturaDi(vfp, progetto.id));
            else {
              const mancano = await applicaModelloVfp(vfp, progetto.id, await modelloStruttura(vfp));
              if (mancano.length) riga.avviso = 'da aggiungere a mano in Viewpoint (l\'API non lo permette o darebbe permessi): ' + mancano.join(', ');
            }
            const restano = leggiStato(DA_COMPLETARE);
            delete restano[daCompletare];
            scriviStato(DA_COMPLETARE, restano);
          } catch (e) {
            // i documenti si portano lo stesso: le cartelle del protocollo le crea il travaso
            riga.avviso = 'struttura non completa, si riprova al prossimo giro: ' + e.message;
            log.avviso('protocollo: struttura non completa', { commessa: codice, motivo: e.message });
          }
          mio.avanzamento.fase = 'Caricamento di ' + progetto.nome;
        }
        const esito = await travasa({
          avanzamento: () => { mio.avanzamento.fatti++; },
          elenco: voci,
          fileStato: path.join(cartellaRegistri, registro + '.json'),
          tipo: 'progetto', id: sky ? codice : progetto.id, sotto: CONFIG.protocollo.cartella,
          // un progetto Viewpoint che non c'e' ancora non ha cartelle da cercare
          destinazione: nuovoVfp && progetto.daCreare ? { ...cliente, cartellaPerPercorso: async () => null } : cliente, sistema: dove, prova,
          fermati: () => Boolean(sonda.vuoto),
        });
        riga.conteggi = esito.conteggi;
        for (const [k, n] of Object.entries(esito.conteggi)) mio.conteggi[k] = (mio.conteggi[k] || 0) + n;
        // rapporto per progetto, accanto al registro (il CSV della pagina Trasferimento)
        fs.writeFileSync(path.join(cartellaRegistri, registro + (prova ? '-prova' : '') + '-rapporto.csv'), rapportoCsv(esito.righe));
      } catch (e) {
        // un progetto che fallisce (cartella non creabile, permessi) non ferma gli altri
        riga.errore = e.message;
        log.avviso('protocollo: progetto non riuscito', { progetto: progetto.nome, motivo: e.message });
      }
      if (sonda.vuoto) {
        scriviStato(FRENO, { documento: sonda.vuoto, quando: new Date().toISOString() });
        throw new RangeError('Viewpoint ha lasciato vuoto (0 byte) il primo file caricato: giro fermato. È il guasto delle API di Trimble (docs/RICHIESTE-TRIMBLE.md)');
      }
    }
    const errori = mio.conteggi.errore || 0;
    const totale = Object.values(mio.conteggi).reduce((n, x) => n + x, 0);
    if (errori && errori === totale) {
      mio.avviso = [mio.avviso, 'Nessun file si è potuto leggere: la cartella archivio del DMS (TRAVASO_SQL_BASE) è vuota o non è quella giusta.'].filter(Boolean).join(' ');
    }
    // Fin dove si e' arrivati: solo dopo un giro vero senza errori, altrimenti il prossimo «ultimo giorno»
    // riparte da dove questo si era fermato e ritrova i file mancati.
    if (!prova && !errori && ultimoCaricamento && !mio.progetti.some((p) => p.errore)) {
      scriviStato('orizzonte.json', { ...leggiStato('orizzonte.json'), [dove]: ultimoCaricamento });
    }
    mio.stato = 'finito';
  } catch (e) {
    mio.stato = 'errore';
    mio.errore = e.message;
    if (!(e instanceof RangeError)) log.errore('protocollo automatico fallito: ' + e.message, { stack: e.stack });
  } finally {
    mio.finito = new Date().toISOString();
    giro = null;
    ultimo = mio;
    log.info('protocollo ' + (prova ? '(prova) ' : '') + mio.stato, { motivo, destinazione: dove, quali, dal: mio.dal, conteggi: mio.conteggi, avviso: mio.avviso, errore: mio.errore });
  }
  return mio;
}

/**
 * Gli orari del giro da PROTOCOLLO_ORA: «09:30» oppure «09:30,13:00,17:30» (separati da virgola,
 * punto e virgola o spazi). Restituisce «HH:MM» validi, senza doppioni, in ordine. Le voci scritte
 * male si scartano; se non ne resta nessuna vale 09:30, come prima.
 */
export function orariDelGiro(ora) {
  const validi = String(ora ?? '').split(/[\s,;]+/).map((voce) => {
    const [h, m] = /^(\d{1,2})[:.](\d{2})$/.exec(voce.trim())?.slice(1).map(Number) ?? [];
    return h <= 23 && m <= 59 ? String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') : null;
  }).filter(Boolean);
  const unici = [...new Set(validi)].sort();
  return unici.length ? unici : ['09:30'];
}

/** L'istante HH:MM ("09:30") dello stesso giorno di `giorno`. */
function alleOre(hhmm, giorno) {
  const [h, m] = hhmm.split(':').map(Number);
  const quando = new Date(giorno);
  quando.setHours(h, m, 0, 0);
  return quando;
}

/** Il prossimo istante HH:MM dopo `da` (oggi se non e' ancora passato, altrimenti domani). Con piu' orari, il primo che viene. */
export function prossimoOrario(ora, da = new Date()) {
  const orari = orariDelGiro(ora);
  const oggi = orari.map((o) => alleOre(o, da)).find((t) => t > da);
  if (oggi) return oggi;
  const domani = alleOre(orari[0], da);
  domani.setDate(domani.getDate() + 1);
  return domani;
}

/** Il primo orario di PROTOCOLLO_ORA (se scritta male, 09:30) dello stesso giorno di `giorno`. */
export function orarioDelGiorno(ora, giorno) {
  return alleOre(orariDelGiro(ora)[0], giorno);
}

/**
 * Il turno in cui si e' adesso: l'ultimo orario di oggi gia' passato, come chiave «AAAA-MM-GG HH:MM»
 * (si confronta come testo: a parita' di formato l'ordine alfabetico e' quello del tempo).
 * null prima del primo orario della giornata.
 */
export function turnoCorrente(ora, adesso) {
  const passati = orariDelGiro(ora).filter((o) => alleOre(o, adesso) <= adesso);
  return passati.length ? giornoDi(adesso) + ' ' + passati.at(-1) : null;
}

/**
 * Il turno fatto come chiave confrontabile. Un giorno solo («AAAA-MM-GG», giorno.json scritto prima
 * degli avvii multipli) vale come il primo orario di quel giorno: con un orario solo e' identico a
 * prima, con piu' orari i turni successivi di quel giorno partono ancora.
 */
export function chiaveFatta(fatto, ora) {
  if (!fatto) return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(fatto) ? fatto + ' ' + orariDelGiro(ora)[0] : String(fatto);
}

/**
 * Va fatto il giro automatico adesso? Si' se e' passato almeno un orario di oggi, il turno in cui si
 * e' non e' ancora stato fatto e dall'ultimo tentativo sono passati almeno RIPROVA_MS.
 * `fatto` >= turno (e non solo uguale): togliendo un orario da PROTOCOLLO_ORA un turno gia' fatto
 * piu' tardi non fa ripartire quelli prima.
 * Funzione pura (niente orologio, niente disco): la provano i test.
 */
export function eOraDelGiro(ora, adesso, fatto, tentativo = 0) {
  const turno = turnoCorrente(ora, adesso);
  return Boolean(turno) && !(chiaveFatta(fatto, ora) >= turno) && adesso - tentativo >= RIPROVA_MS;
}

/** Quando partira' il prossimo giro: adesso (turno passato e non fatto) oppure il prossimo orario, oggi o domani. */
export function prossimoGiro(ora, adesso, fatto) {
  const turno = turnoCorrente(ora, adesso);
  if (turno && !(chiaveFatta(fatto, ora) >= turno)) return adesso;
  return prossimoOrario(ora, adesso);
}

/** Un controllo: se e' ora, fa il giro e, se finisce, segna come fatto il turno in cui e' partito. */
async function controlla(prendiVfp) {
  const adesso = new Date();
  if (giro || !eOraDelGiro(CONFIG.protocollo.ora, adesso, turnoFatto(), ultimoTentativo)) return;
  ultimoTentativo = adesso.getTime();
  // Il turno si fissa alla partenza: un giro lungo che finisce dopo l'orario seguente non deve
  // segnare fatto anche quello, altrimenti i documenti arrivati nel frattempo aspetterebbero.
  const turno = turnoCorrente(CONFIG.protocollo.ora, adesso);
  try {
    const esito = await eseguiProtocollo({ vfp: prendiVfp(), automatico: true, motivo: 'automatico (turno delle ' + turno.slice(11) + ')' });
    if (esito.stato === 'finito') segnaTurno(turno);
    else log.avviso('protocollo automatico non riuscito, si riprova fra ' + RIPROVA_MS / 60_000 + ' minuti: ' + esito.errore);
  } catch (e) {
    log.avviso('protocollo automatico saltato, si riprova fra ' + RIPROVA_MS / 60_000 + ' minuti: ' + e.message);
  }
}

/**
 * Accende il giro automatico (solo se PROTOCOLLO_AUTOMATICO=1): un primo controllo pochi secondi
 * dopo l'avvio del Ponte, poi uno al minuto. Un controllo al minuto, e non un timer lungo fino alle
 * HH:MM, regge anche il PC messo in sospensione: al risveglio il giro parte entro un minuto.
 * @param {() => object} prendiVfp  restituisce il client Viewpoint al momento del giro
 * @returns {Date|null} quando partira' il prossimo giro
 */
export function pianificaProtocollo(prendiVfp) {
  _fermaPianificazione();
  if (!CONFIG.protocollo.automatico) return null;
  primo = setTimeout(() => controlla(prendiVfp), PRIMO_CONTROLLO_MS);
  timer = setInterval(() => controlla(prendiVfp), CONTROLLO_MS);
  primo.unref?.();       // i timer da soli non tengono acceso il processo (test, chiusura)
  timer.unref?.();
  const quando = prossimoGiro(CONFIG.protocollo.ora, new Date(), turnoFatto());
  log.info('protocollo automatico acceso: ogni giorno appena possibile dopo le ' + orariDelGiro(CONFIG.protocollo.ora).join(', ') + ', prossimo giro ' + quando.toLocaleString('it-IT'));
  return quando;
}

/** Spegne i controlli (anche per i test). */
export function _fermaPianificazione() {
  if (primo) clearTimeout(primo);
  if (timer) clearInterval(timer);
  primo = null;
  timer = null;
}
