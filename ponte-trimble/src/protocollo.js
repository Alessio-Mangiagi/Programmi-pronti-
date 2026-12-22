// "><(((º> sabusabu <º)))><"
// Protocollo automatico: ogni mattina (PROTOCOLLO_ORA, predefinito 09:30) porta in Viewpoint For
// Projects i documenti del protocollo in entrata e in uscita del DMS (Enterprise DMS di TeamSystem,
// database TS_DMS), ciascuno nel progetto Viewpoint della sua commessa:
//
//   <progetto Viewpoint> / 04_Segreteria / Protocollo Entrata|Uscita / «8233-26 - oggetto» / <file>
//
// Lettera e allegati di un protocollo stanno nella stessa cartella (scelta dell'utente, 22/12/2026).
// Quando parte: una volta al giorno, appena possibile dopo PROTOCOLLO_ORA. Se il PC si accende dopo
// quell'ora il giro parte subito (pochi secondi dopo l'avvio del Ponte); il giorno fatto si salva in
// <DATA_DIR>/protocollo/giorno.json, cosi' un riavvio non lo ripete. Un giro non riuscito riprova
// dopo RIPROVA_MS. Il Ponte parte da solo all'accesso a Windows: installa-avvio-automatico.ps1.
// Si parte da tutto lo storico: il registro di ogni progetto (<DATA_DIR>/protocollo/<id>.json) ricorda
// cosa e' gia' arrivato, quindi dal secondo giro in poi si portano solo i nuovi e le nuove versioni.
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
// Protocolli senza commessa, o con una commessa che in Viewpoint non c'e', restano fuori e si contano.
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { log } from './log.js';
import { conDatabase, controllaQuery, leggiRighe, vociDaRighe, impostazioniSql, motivoSql } from './sorgenti/sql.js';
import { travasa, rapportoCsv, lavoroInCorso } from './travaso.js';

/** Codice commessa all'inizio del nome di un progetto Viewpoint: 177-125, 195-137-4, 194-092-3. */
export function codiceViewpoint(nome) {
  return /^\s*(\d{3}-\d{3}(?:-\d+)?)(?=$|[\s_-])/.exec(String(nome ?? ''))?.[1] ?? null;
}

/** Codice commessa all'inizio del titolo di un progetto del DMS, scritto come in Viewpoint (195-137_4 -> 195-137-4). */
export function codiceDms(titolo) {
  return /^\s*(\d{3}-\d{3}(?:[_-]\d+)?)(?=$|\s)/.exec(String(titolo ?? ''))?.[1]?.replace(/_/g, '-') ?? null;
}

/**
 * I progetti Viewpoint abbinabili, per codice commessa. Due progetti con lo stesso codice sono
 * ambigui: nessuno dei due riceve documenti (meglio fermarsi che sbagliare progetto) e lo si dice.
 * @param {object} vfp  client Viewpoint (src/trimble/vfp.js, o uno finto nei test)
 * @returns {Promise<{progetti: Map<string,{id:string,nome:string,sede:string}>, ambigui:string[]}>}
 */
export async function progettiViewpoint(vfp, { escluse = CONFIG.protocollo.sediEscluse } = {}) {
  const trovati = new Map();
  const ambigui = new Set();
  for (const azienda of (await vfp.sfoglia('radice')).voci) {
    for (const sede of (await vfp.sfoglia('azienda', azienda.id)).voci) {
      if (escluse && sede.nome.toLowerCase().startsWith(escluse.toLowerCase())) continue;
      for (const progetto of (await vfp.sfoglia('sede', sede.id)).voci) {
        const codice = codiceViewpoint(progetto.nome);
        if (!codice) continue;
        if (trovati.has(codice)) ambigui.add(codice);
        else trovati.set(codice, { id: progetto.id, nome: progetto.nome, sede: sede.nome });
      }
    }
  }
  for (const c of ambigui) trovati.delete(c);
  return { progetti: trovati, ambigui: [...ambigui].sort() };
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

/** Query dei file del protocollo per le commesse indicate (esportata per i test). */
export function queryProtocollo(codici) {
  return `SELECT
  d.FileName AS [File],
  CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'Protocollo Entrata' ELSE 'Protocollo Uscita' END AS Direzione,
  LTRIM(RTRIM(ISNULL(NULLIF(LTRIM(i.varchar_35), ''), 'senza numero ' + CAST(o.IdObject AS nvarchar(20)))
    + ' - ' + ISNULL(CAST(i.Title AS nvarchar(200)), ''))) AS Protocollo,
  ${CODICE_SQL} AS Commessa
${daDove(`
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}
  AND ${condizioneCodici(codici)}
ORDER BY o.IdObject, d.FileName`;
}

/** Quanti protocolli per commessa (anche quelle che in Viewpoint non ci sono): per il riepilogo. */
const QUERY_COMMESSE = `SELECT ${CODICE_SQL} AS Commessa, COUNT(DISTINCT o.IdObject) AS Protocolli
${daDove()}
GROUP BY ${CODICE_SQL}`;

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
const PRIMO_CONTROLLO_MS = 20_000;    // all'avvio: il tempo che rete e disco di rete siano pronti
export const RIPROVA_MS = 30 * 60_000; // dopo un giro non riuscito si riprova fra 30 minuti

/** Giorno locale AAAA-MM-GG (non toISOString: di notte l'UTC e' gia' un altro giorno). */
export const giornoDi = (d = new Date()) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

const fileGiorno = () => path.join(CONFIG.cartellaDati, 'protocollo', 'giorno.json');
/** L'ultimo giorno in cui il giro automatico e' finito (null se mai). */
function giornoFatto() {
  try { return JSON.parse(fs.readFileSync(fileGiorno(), 'utf8')).giorno || null; } catch { return null; }
}
function segnaGiorno(giorno) {
  fs.mkdirSync(path.dirname(fileGiorno()), { recursive: true });
  fs.writeFileSync(fileGiorno(), JSON.stringify({ giorno, quando: new Date().toISOString() }, null, 2));
}

export const statoProtocollo = () => ({
  automatico: CONFIG.protocollo.automatico,
  ora: CONFIG.protocollo.ora,
  cartella: CONFIG.protocollo.cartella,
  database: databaseDms(),
  prossimo: CONFIG.protocollo.automatico ? prossimoGiro(CONFIG.protocollo.ora, new Date(), giornoFatto()).toISOString() : null,
  fattoOggi: giornoFatto() === giornoDi(),
  inCorso: giro,
  ultimo,
});

/**
 * Un giro completo: progetti Viewpoint -> file del protocollo dal DMS -> travaso progetto per progetto.
 * Non lancia: l'esito (anche l'errore) finisce in `ultimo` e nel log, cosi' il timer non si ferma mai.
 * @param {object} p
 * @param {object} p.vfp       client Viewpoint
 * @param {boolean} [p.prova]  true = non carica niente, dice solo cosa farebbe
 * @returns {Promise<object>} il riepilogo del giro
 */
export async function eseguiProtocollo({ vfp, prova = false, motivo = 'a mano' } = {}) {
  if (giro) throw new RangeError('il protocollo automatico sta già girando: aspettare che finisca');
  const mio = { avviato: new Date().toISOString(), finito: null, prova, motivo, stato: 'in_corso', progetti: [], fuori: null, ambigui: [], errore: null, conteggi: {} };
  giro = mio;
  try {
    // La cartella dei file del DMS deve essere indicata: senza, ogni file sarebbe un errore.
    const manca = motivoSql();
    if (manca) throw new RangeError(manca);
    if (lavoroInCorso()) throw new RangeError('c\'è un trasferimento in corso dalla pagina Trasferimento: il protocollo riparte al prossimo giro');

    const { progetti, ambigui } = await progettiViewpoint(vfp);
    mio.ambigui = ambigui;
    if (!progetti.size) throw new RangeError('nessun progetto Viewpoint ha il codice commessa all\'inizio del nome');
    const codici = [...progetti.keys()].sort();

    const { righe, commesse } = await conDatabase(databaseDms(), async () => ({
      righe: await leggiRighe({ query: controllaQuery(queryProtocollo(codici)) }),
      commesse: await leggiRighe({ query: controllaQuery(QUERY_COMMESSE) }),
    }));
    if (righe.length >= impostazioniSql().maxRighe) log.avviso('protocollo: righe al tetto TRAVASO_SQL_MAX_RIGHE, alcuni file arriveranno al giro dopo', { righe: righe.length });

    // Protocolli rimasti fuori: commessa vuota o assente in Viewpoint.
    const fuori = { senzaCommessa: 0, commesseNonInViewpoint: {} };
    for (const r of commesse) {
      const codice = codiceDms(r.Commessa);
      const n = Number(r.Protocolli) || 0;
      if (!codice) fuori.senzaCommessa += n;
      else if (!progetti.has(codice)) fuori.commesseNonInViewpoint[codice] = (fuori.commesseNonInViewpoint[codice] || 0) + n;
    }
    mio.fuori = fuori;

    // Righe -> progetto Viewpoint -> voci del travaso (cartelle: Direzione / Protocollo, poi il file).
    const perProgetto = new Map();
    for (const r of righe) {
      const p = progetti.get(codiceDms(r.Commessa));
      if (!p) continue;
      if (!perProgetto.has(p.id)) perProgetto.set(p.id, { progetto: p, righe: [] });
      perProgetto.get(p.id).righe.push(r);
    }
    const scelta = { colonnaFile: 'File', colonneCartelle: ['Direzione', 'Protocollo'], colonnaTitolo: '' };
    const cartellaRegistri = path.join(CONFIG.cartellaDati, 'protocollo');
    fs.mkdirSync(cartellaRegistri, { recursive: true });

    for (const { progetto, righe: sue } of perProgetto.values()) {
      const { voci } = vociDaRighe(sue, scelta);
      // id: serve alla pagina per scaricare il rapporto CSV del progetto (/api/protocollo/rapporto/:id)
      const riga = { id: progetto.id, progetto: progetto.nome, file: voci.length, conteggi: {}, errore: null };
      mio.progetti.push(riga);
      try {
        const esito = await travasa({
          elenco: voci,
          fileStato: path.join(cartellaRegistri, progetto.id + '.json'),
          tipo: 'progetto', id: progetto.id, sotto: CONFIG.protocollo.cartella,
          destinazione: vfp, prova,
        });
        riga.conteggi = esito.conteggi;
        for (const [k, n] of Object.entries(esito.conteggi)) mio.conteggi[k] = (mio.conteggi[k] || 0) + n;
        // rapporto per progetto, accanto al registro (il CSV della pagina Trasferimento)
        fs.writeFileSync(path.join(cartellaRegistri, progetto.id + (prova ? '-prova' : '') + '-rapporto.csv'), rapportoCsv(esito.righe));
      } catch (e) {
        // un progetto che fallisce (cartella non creabile, permessi) non ferma gli altri
        riga.errore = e.message;
        log.avviso('protocollo: progetto non riuscito', { progetto: progetto.nome, motivo: e.message });
      }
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
    log.info('protocollo ' + (prova ? '(prova) ' : '') + mio.stato, { motivo, conteggi: mio.conteggi, errore: mio.errore });
  }
  return mio;
}

/** Il prossimo istante HH:MM dopo `da` (oggi se non e' ancora passato, altrimenti domani). */
export function prossimoOrario(ora, da = new Date()) {
  const [h, m] = /^(\d{1,2}):(\d{2})$/.exec(String(ora).trim())?.slice(1).map(Number) ?? [9, 30];
  const quando = new Date(da);
  quando.setHours(h, m, 0, 0);
  if (quando <= da) quando.setDate(quando.getDate() + 1);
  return quando;
}

/** Le HH:MM (PROTOCOLLO_ORA; se scritta male, 09:30) dello stesso giorno di `giorno`. */
export function orarioDelGiorno(ora, giorno) {
  const [h, m] = /^(\d{1,2}):(\d{2})$/.exec(String(ora).trim())?.slice(1).map(Number) ?? [9, 30];
  const quando = new Date(giorno);
  quando.setHours(h, m, 0, 0);
  return quando;
}

/**
 * Va fatto il giro automatico adesso? Si' se sono passate le HH:MM di oggi, oggi non e' ancora
 * finito un giro automatico e dall'ultimo tentativo sono passati almeno RIPROVA_MS.
 * Funzione pura (niente orologio, niente disco): la provano i test.
 */
export function eOraDelGiro(ora, adesso, fatto, tentativo = 0) {
  const soglia = orarioDelGiorno(ora, adesso);
  return adesso >= soglia && fatto !== giornoDi(adesso) && adesso - tentativo >= RIPROVA_MS;
}

/** Quando partira' il prossimo giro: adesso (appena possibile), oggi alle HH:MM o domani alle HH:MM. */
export function prossimoGiro(ora, adesso, fatto) {
  const oggiAlle = orarioDelGiorno(ora, adesso);
  if (fatto === giornoDi(adesso)) {           // oggi gia' fatto: domani alle HH:MM
    oggiAlle.setDate(oggiAlle.getDate() + 1);
    return oggiAlle;
  }
  return adesso >= oggiAlle ? adesso : oggiAlle;
}

/** Un controllo: se e' ora, fa il giro e, se finisce, segna il giorno come fatto. */
async function controlla(prendiVfp) {
  const adesso = new Date();
  if (giro || !eOraDelGiro(CONFIG.protocollo.ora, adesso, giornoFatto(), ultimoTentativo)) return;
  ultimoTentativo = adesso.getTime();
  try {
    const esito = await eseguiProtocollo({ vfp: prendiVfp(), motivo: 'automatico' });
    if (esito.stato === 'finito') segnaGiorno(giornoDi(adesso));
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
  const quando = prossimoGiro(CONFIG.protocollo.ora, new Date(), giornoFatto());
  log.info('protocollo automatico acceso: ogni giorno appena possibile dopo le ' + CONFIG.protocollo.ora + ', prossimo giro ' + quando.toLocaleString('it-IT'));
  return quando;
}

/** Spegne i controlli (anche per i test). */
export function _fermaPianificazione() {
  if (primo) clearTimeout(primo);
  if (timer) clearInterval(timer);
  primo = null;
  timer = null;
}
