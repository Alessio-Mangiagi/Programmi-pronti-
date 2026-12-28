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
import { conUtente as skytowerPer } from './destinazioni/skytower.js';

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
 * Un giro completo: progetti Viewpoint -> file del protocollo dal DMS -> travaso progetto per progetto.
 * Non lancia: l'esito (anche l'errore) finisce in `ultimo` e nel log, cosi' il timer non si ferma mai.
 *
 * Le commesse sono sempre quelle dei progetti Viewpoint (anche verso SkyTower: e' l'elenco curato delle
 * commesse attive). Verso SkyTower ogni commessa va nel progetto SkyTower con quel codice; quelli che
 * mancano li crea (POST /suite/commesse, solo un amministratore dell'organizzazione) col nome del
 * progetto Viewpoint. In prova non crea niente: li segna `daCreare`. Stessa struttura di cartelle,
 * registro a parte (<DATA_DIR>/protocollo/skytower-<codice>.json).
 * @param {object} p
 * @param {object} p.vfp         client Viewpoint (serve sempre: da li' l'elenco delle commesse)
 * @param {boolean} [p.prova]    true = non carica niente, dice solo cosa farebbe
 * @param {'vfp'|'skytower'} [p.sistema]  destinazione; predefinita quella scelta (destinazioneProtocollo)
 * @param {object} [p.skytower]  client SkyTower (conUtente di src/destinazioni/skytower.js); predefinito
 *                               quello dell'utente che ha scelto la destinazione
 * @returns {Promise<object>} il riepilogo del giro
 */
export async function eseguiProtocollo({ vfp, prova = false, motivo = 'a mano', sistema, skytower } = {}) {
  if (giro) throw new RangeError('il protocollo automatico sta già girando: aspettare che finisca');
  const scelta0 = destinazioneProtocollo();
  const dove = sistema || scelta0.sistema;
  const mio = { avviato: new Date().toISOString(), finito: null, prova, motivo, destinazione: dove, stato: 'in_corso', progetti: [], fuori: null, ambigui: [], errore: null, conteggi: {} };
  giro = mio;
  try {
    // La cartella dei file del DMS deve essere indicata: senza, ogni file sarebbe un errore.
    const manca = motivoSql();
    if (manca) throw new RangeError(manca);
    if (lavoroInCorso()) throw new RangeError('c\'è un trasferimento in corso dalla pagina Trasferimento: il protocollo riparte al prossimo giro');

    if (!DESTINAZIONI_PROTOCOLLO.includes(dove)) throw new RangeError('destinazione sconosciuta: ' + dove);
    let sky = null;
    let suSkyTower = new Set();      // commesse che hanno gia' un progetto in SkyTower (chiaveCommessa)
    if (dove === 'skytower') {
      if (!skytower && !scelta0.chi) throw new RangeError('per SkyTower serve sapere a nome di chi lavorare: scegliere SkyTower dalla pagina Protocollo automatico');
      sky = skytower || skytowerPer(scelta0.chi);
      suSkyTower = new Set((await sky.commesse()).map((c) => chiaveCommessa(c.commessa)));
    }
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
      const codice = codiceViewpoint(progetto.nome);
      const registro = idRegistro(dove, progetto, codice);
      // id: serve alla pagina per scaricare il rapporto CSV del progetto (/api/protocollo/rapporto/:id)
      const riga = { id: registro, codice, progetto: progetto.nome, file: voci.length, conteggi: {}, errore: null };
      mio.progetti.push(riga);
      try {
        if (sky && !suSkyTower.has(chiaveCommessa(codice))) {
          // il progetto SkyTower della commessa non c'e': in prova lo si dice, nel giro vero lo si crea
          if (prova) riga.daCreare = true;
          else {
            await sky.creaCommessa({ codice, nome: progetto.nome });
            suSkyTower.add(chiaveCommessa(codice));
            riga.creato = true;
            log.info('protocollo: progetto SkyTower creato', { commessa: codice, nome: progetto.nome });
          }
        }
        const esito = await travasa({
          elenco: voci,
          fileStato: path.join(cartellaRegistri, registro + '.json'),
          tipo: 'progetto', id: sky ? codice : progetto.id, sotto: CONFIG.protocollo.cartella,
          destinazione: sky || vfp, sistema: dove, prova,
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
    log.info('protocollo ' + (prova ? '(prova) ' : '') + mio.stato, { motivo, destinazione: dove, conteggi: mio.conteggi, errore: mio.errore });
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
    const esito = await eseguiProtocollo({ vfp: prendiVfp(), motivo: 'automatico (turno delle ' + turno.slice(11) + ')' });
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
