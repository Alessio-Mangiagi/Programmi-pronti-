// "><(((º> sabusabu <º)))><"
// Richiamo dei file del DMS dal sito KnoS (29/12/2026): l'archivio dei file non e' raggiungibile come
// cartella, ma ogni documento si apre dal suo link con l'accesso dell'utente. Il Ponte non ha quell'accesso
// (KnoS entra con TeamSystem ID), quindi i file li prende il BROWSER dell'utente:
//
//   pagina Protocollo -> daRichiamare()  quali file mancano, con il loro link
//   estensione-dms/   -> scarica ogni link con la sessione KnoS gia' aperta e manda i byte al Ponte
//   ricevi()          -> li controlla con peso e MD5 scritti nel DMS e li mette in TRAVASO_SQL_BASE
//   giro del protocollo -> li trova li' e li carica, come se la cartella fosse quella del DMS
//
// Il DMS resta in sola lettura: si scarica e basta. Se al posto del file arriva altro (la pagina di accesso
// di KnoS, un file tagliato) peso o MD5 non tornano e non si salva niente.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { CONFIG } from './config.js';
import { log } from './log.js';
import { sistema } from './destinazioni/index.js';
import { impostazioniSql, motivoSql } from './sorgenti/sql.js';
import { sitoKnos } from './viste.js';
import { destinazioneProtocollo, idRegistro, leggiProtocollo, qualiProtocollo, vociProtocollo } from './protocollo.js';

/** Quanti file si richiamano al massimo in una volta: non si carica il sito del DMS con migliaia di richieste. */
export const MASSIMO = 200;

/** Parte dello spazio libero che un richiamo puo' usare: i file finiscono qui E in SkyTower, sullo stesso disco. */
const QUOTA_DISCO = 1 / 3;

/** Errore del file ricevuto, da mostrare nella pagina (la rotta risponde 422). */
export class FileNonValido extends Error {}

/**
 * Link del file in KnoS, dal nome che ha nel DMS (stessa regola della colonna «Apri documento», linkKnos in
 * src/viste.js): 0000294829_0003) lettera.pdf -> <sito>/KnoS_Catalog/0/0000294829/0003/lettera.pdf
 */
export function linkFile(nome) {
  const m = /^(\d+)_(\d+)\) (.+)$/.exec(String(nome ?? ''));
  return m ? `${sitoKnos()}/KnoS_Catalog/0/${m[1]}/${m[2]}/${encodeURIComponent(m[3].replace(/[%#&+]/g, '_'))}` : null;
}

// I file chiesti dall'ultima daRichiamare(): chiave -> { assoluto, md5, byte }. ricevi() accetta SOLO questi,
// cosi' chi manda i byte non decide mai dove si scrive.
let attesi = new Map();

/** Byte liberi sul disco dell'archivio; se non si riesce a saperlo, nessun limite. */
function spazioLibero(cartella) {
  try { const s = fs.statfsSync(fs.existsSync(cartella) ? cartella : path.parse(path.resolve(cartella)).root); return s.bavail * s.bsize; } catch { return Infinity; }
}

/**
 * I file del protocollo che mancano, con la stessa scelta (ultimo giorno o tutto) e la stessa destinazione
 * del giro. Uno per contenuto e per commessa: gli altri sarebbero doppioni, che il giro non carica.
 * @returns {Promise<{file:Array<{chiave:string, nome:string, commessa:string, url:string, byte:number}>, altri:number,
 *   discoPieno?:boolean, presenti:number, troppoGrandi:string[], senzaLink:number, dal:string|null, quali:string, destinazione:string}>}
 */
export async function daRichiamare(vfp) {
  const manca = motivoSql();
  if (manca) throw new RangeError(manca);
  const dove = destinazioneProtocollo().sistema;
  const quali = qualiProtocollo();
  const { perProgetto, dal } = await leggiProtocollo({ vfp, quali, dove });
  const tetto = sistema(dove).maxFileByte();
  const esito = { file: [], altri: 0, presenti: 0, troppoGrandi: [], senzaLink: 0, dal, quali, destinazione: dove };
  const nuovi = new Map();
  let spazio = spazioLibero(impostazioniSql().base) * QUOTA_DISCO;
  for (const { codice, progetto, righe } of perProgetto.values()) {
    let registro = {};
    try {
      registro = JSON.parse(fs.readFileSync(path.join(CONFIG.cartellaDati, 'protocollo', idRegistro(dove, progetto, codice) + '.json'), 'utf8')).file || {};
    } catch { /* nessun registro: primo giro */ }
    const contenuti = new Set(Object.values(registro).map((v) => v.impronta).filter(Boolean));
    const voci = vociProtocollo(righe).filter((v) => v.assoluto).map((v) => ({ ...v, qui: fs.existsSync(v.assoluto) }));
    // prima i file gia' sul disco: un doppione di uno di loro non si va a riprendere
    for (const v of voci) if (v.qui) { esito.presenti++; if (v.impronta) contenuti.add(v.impronta); }
    for (const v of voci) {
      if (v.qui || registro[v.relativo] || (v.impronta && contenuti.has(v.impronta))) continue;
      if (v.impronta) contenuti.add(v.impronta);
      const riga = righe[v.riga - 1];
      const byte = Number(riga.Byte) || 0;
      const url = linkFile(riga.File);
      if (!url) { esito.senzaLink++; continue; }
      if (!byte) continue;                                  // vuoto anche nel DMS: niente da prendere
      if (byte > tetto) { esito.troppoGrandi.push(riga.File); continue; }
      if (esito.file.length >= MASSIMO) { esito.altri++; continue; }
      if (byte > spazio) { esito.altri++; esito.discoPieno = true; continue; }
      spazio -= byte;
      const chiave = crypto.randomUUID();
      nuovi.set(chiave, { assoluto: v.assoluto, md5: v.impronta, byte });
      esito.file.push({ chiave, nome: riga.File, commessa: codice, url, byte });
    }
  }
  attesi = nuovi;
  return esito;
}

/**
 * Riceve i byte di un file chiesto da daRichiamare() e li salva solo se sono proprio quelli del DMS.
 * @param {string} chiave
 * @param {import('node:stream').Readable} flusso
 * @throws {RangeError} chiave sconosciuta (elenco vecchio)  @throws {FileNonValido} contenuto diverso dal DMS
 */
export async function ricevi(chiave, flusso) {
  const atteso = attesi.get(String(chiave || ''));
  if (!atteso) throw new RangeError('file non richiesto, o elenco scaduto: ricominciare il richiamo');
  const provvisorio = atteso.assoluto + '.' + crypto.randomUUID().slice(0, 8) + '.tmp';     // .tmp: il travaso li ignora
  const md5 = crypto.createHash('md5');
  let byte = 0;
  const controllo = new Transform({
    transform(pezzo, _, avanti) {
      byte += pezzo.length;
      if (byte > atteso.byte) return avanti(new FileNonValido('il file ricevuto è più grande di quello del DMS'));
      md5.update(pezzo);
      return avanti(null, pezzo);
    },
  });
  try {
    fs.mkdirSync(path.dirname(atteso.assoluto), { recursive: true });
    await pipeline(flusso, controllo, fs.createWriteStream(provvisorio, { flags: 'wx' }));
    if (byte !== atteso.byte) throw new FileNonValido(`ricevuti ${byte} byte, nel DMS sono ${atteso.byte}: non è il documento (forse KnoS ha chiesto l'accesso)`);
    if (atteso.md5 && md5.digest('hex').toUpperCase() !== atteso.md5) throw new FileNonValido('il peso è giusto ma il contenuto no (MD5 diverso da quello del DMS)');
    fs.renameSync(provvisorio, atteso.assoluto);
  } catch (e) {
    fs.rmSync(provvisorio, { force: true });
    throw e;
  }
  attesi.delete(chiave);
  log.info('file del DMS richiamato', { file: path.basename(atteso.assoluto), byte });
  return { byte };
}
