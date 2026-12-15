// "><(((º> sabusabu <º)))><"
// Travaso di una cartella del disco dentro Viewpoint For Projects.
//
// Due parti:
//  - travasa(): il motore. Riproduce in Viewpoint l'albero di una cartella, un file per
//    documento, con un registro delle impronte SHA-256 che rende il giro ripetibile (file
//    uguale = saltato, file cambiato = nuova revisione, giro interrotto = riparte).
//    Lo usano la riga di comando (tools/travasa-cartella.mjs) e la pagina Trasferimento.
//  - il lavoro in corso: la pagina public/trasferimento.html avvia UN travaso alla volta,
//    che gira nel server e si segue con GET /api/travaso/stato (src/rotte/travaso.js).
//
// La pagina puo' leggere solo dentro TRAVASO_RADICE: e' la cartella del server dove
// l'archivio di partenza (per esempio il DMS di TeamSystem CPM) esporta i documenti.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { log } from './log.js';

const REGISTRO = 'travaso-stato.json';
const RAPPORTO = 'travaso-rapporto.csv';
/** File che non sono documenti: il registro stesso, il rapporto, e la spazzatura di Windows/macOS. */
const DA_SALTARE = new Set([REGISTRO.toLowerCase(), RAPPORTO.toLowerCase(), 'thumbs.db', 'desktop.ini', '.ds_store']);
const eDocumento = (nome) => !DA_SALTARE.has(nome.toLowerCase()) && !nome.startsWith('~$') && !nome.endsWith('.tmp');

/** Tutti i file sotto una cartella, come percorsi relativi con "/" (in ordine, per un rapporto leggibile). */
export function elencaFile(radice, relativo = '') {
  const trovati = [];
  for (const voce of fs.readdirSync(path.join(radice, relativo), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'it'))) {
    const qui = relativo ? relativo + '/' + voce.name : voce.name;
    if (voce.isDirectory()) trovati.push(...elencaFile(radice, qui));
    else if (voce.isFile() && eDocumento(voce.name)) trovati.push(qui);
  }
  return trovati;
}

/** Una cella del rapporto CSV: fra virgolette, e mai interpretabile da Excel come formula. */
const cella = (v) => '"' + String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';

/** Rapporto CSV (separatore ";" e BOM, cosi' Excel in italiano lo apre senza passaggi). */
export function rapportoCsv(righe) {
  return '﻿' + ['file;esito;documento;dettaglio', ...righe.map((r) => [r.file, r.esito, r.documento, r.dettaglio].map(cella).join(';'))].join('\r\n') + '\r\n';
}

/**
 * Porta in Viewpoint tutti i file di una cartella del disco.
 *
 * @param {object} p
 * @param {string} p.sorgente        cartella di partenza
 * @param {'progetto'|'cartella'} p.tipo  cosa indica `id`
 * @param {string} p.id              UUID del progetto o della cartella di Viewpoint
 * @param {string} [p.sotto]         percorso da creare sotto la destinazione, prima dell'albero di partenza
 * @param {string} [p.fileStato]     registro di cio' che e' gia' stato portato
 * @param {boolean} [p.prova]        true = non carica niente, dice solo cosa farebbe
 * @param {object} p.vfp             il modulo src/trimble/vfp.js (passato da fuori: i test lo puntano a un Viewpoint finto)
 * @param {(riga:object) => void} [p.avanzamento]  chiamata dopo ogni file; la riga ha anche `byte`
 * @param {(i:{totale:number, byte:number}) => void} [p.inizio]  chiamata una volta, prima del primo file
 * @param {() => boolean} [p.fermati]  interrogata prima di ogni file: true = ci si ferma li' (il registro resta valido)
 * @returns {Promise<{righe:Array<{file:string, esito:string, documento:string|null, dettaglio:string, byte:number}>, conteggi:Record<string, number>, fermato:boolean}>}
 *          esito: creato | revisionato | completato | uguale (gia' portato, non toccato) | errore | da_fare (solo in prova)
 */
export async function travasa({ sorgente, tipo, id, sotto = '', fileStato, prova = false, vfp, avanzamento = () => {}, inizio = () => {}, fermati = () => false }) {
  const radice = path.resolve(sorgente);
  if (!fs.existsSync(radice) || !fs.statSync(radice).isDirectory()) throw new RangeError('la cartella di partenza non esiste: ' + radice);
  const registro = fileStato || path.join(radice, REGISTRO);
  let stato = {};
  try { stato = JSON.parse(fs.readFileSync(registro, 'utf8')); } catch { /* primo giro: registro vuoto */ }
  // Il registro vale per UNA destinazione: riusarlo verso un'altra salterebbe file mai arrivati li'.
  const chiaveDestinazione = tipo + ':' + id + ':' + sotto;
  if (stato.destinazione && stato.destinazione !== chiaveDestinazione) {
    throw new RangeError('questa cartella è già stata travasata verso un\'altra destinazione (registro ' + registro + '): scegliere la stessa destinazione, o indicare un altro registro');
  }
  stato = { destinazione: chiaveDestinazione, file: {}, ...stato };

  const file = elencaFile(radice);
  const pesi = new Map(file.map((f) => [f, fs.statSync(path.join(radice, f)).size]));
  inizio({ totale: file.length, byte: [...pesi.values()].reduce((a, b) => a + b, 0) });

  const cartelle = new Map();               // percorso relativo della cartella -> UUID in Viewpoint (per non richiederlo a ogni file)
  const righe = [];
  let fermato = false;
  for (const relativo of file) {
    if (fermati()) { fermato = true; break; }
    const riga = { file: relativo, esito: 'errore', documento: null, dettaglio: '', byte: pesi.get(relativo) };
    try {
      const contenuto = fs.readFileSync(path.join(radice, relativo));
      const impronta = crypto.createHash('sha256').update(contenuto).digest('hex');
      const gia = stato.file[relativo];
      if (gia?.sha256 === impronta) {
        Object.assign(riga, { esito: 'uguale', documento: gia.documento, dettaglio: 'già portato il ' + gia.quando });
      } else if (prova) {
        Object.assign(riga, { esito: 'da_fare', dettaglio: gia ? 'cambiato: nuova revisione' : 'nuovo' });
      } else {
        const dove = path.posix.dirname(relativo) === '.' ? '' : path.posix.dirname(relativo);
        if (!cartelle.has(dove)) cartelle.set(dove, await vfp.cartellaPerPercorso(tipo, id, [sotto, dove].filter(Boolean).join('/')));
        const esito = await vfp.caricaDocumento({
          cartellaId: cartelle.get(dove),
          nomeFile: path.posix.basename(relativo),
          contenuto,
          note: 'Travasato da ' + relativo,
          // Il registro dice che questo file e' cambiato o nuovo: se in Viewpoint il documento c'e' gia', e' una revisione.
          seEsiste: 'revisione',
        });
        Object.assign(riga, { esito: esito.esito, documento: esito.documento.id });
        stato.file[relativo] = { sha256: impronta, documento: esito.documento.id, quando: new Date().toISOString() };
        // Scritto dopo ogni file: se il giro si interrompe, il prossimo riparte da qui.
        fs.writeFileSync(registro + '.tmp', JSON.stringify(stato, null, 2));
        fs.renameSync(registro + '.tmp', registro);
      }
    } catch (e) {
      riga.dettaglio = e.message;           // un file che fallisce non ferma gli altri
    }
    righe.push(riga);
    avanzamento(riga);
  }

  const conteggi = {};
  for (const r of righe) conteggi[r.esito] = (conteggi[r.esito] || 0) + 1;
  return { righe, conteggi, fermato };
}

// ── la cartella di partenza vista dalla pagina ────────────────────────────
export const travasoConfigurato = () => Boolean(CONFIG.travaso.radice) && fs.existsSync(CONFIG.travaso.radice);

/**
 * Percorso assoluto di una cartella indicata dalla pagina, solo se sta dentro TRAVASO_RADICE.
 * Il percorso arriva dal browser: senza questo controllo "..\..\Windows" farebbe leggere
 * (e caricare in Viewpoint) qualunque cartella del server.
 * @throws {RangeError} percorso fuori dalla radice, inesistente o non una cartella
 */
export function cartellaSorgente(relativo = '') {
  const radice = fs.realpathSync(CONFIG.travaso.radice);
  const pulito = String(relativo || '').replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
  if (pulito.includes('..')) throw new RangeError('percorso non ammesso');
  const assoluto = path.join(radice, ...pulito);
  let vero;
  try { vero = fs.realpathSync(assoluto); } catch { throw new RangeError('la cartella non esiste: ' + pulito.join('/')); }
  // realpath: un collegamento dentro la radice che punta fuori non deve far uscire
  if (vero !== radice && !vero.startsWith(radice + path.sep)) throw new RangeError('percorso non ammesso');
  if (!fs.statSync(vero).isDirectory()) throw new RangeError('non è una cartella: ' + pulito.join('/'));
  return { assoluto: vero, relativo: pulito.join('/') };
}

/** Quanti documenti e quanti byte ci sono sotto una cartella (tutto l'albero). Si ferma a `tetto` file: oltre, basta sapere che sono tanti. */
function pesa(cartella, tetto = 20000) {
  let file = 0;
  let byte = 0;
  const giro = (dove) => {
    for (const voce of fs.readdirSync(dove, { withFileTypes: true })) {
      if (file >= tetto) return;
      if (voce.isDirectory()) giro(path.join(dove, voce.name));
      else if (voce.isFile() && eDocumento(voce.name)) { file++; byte += fs.statSync(path.join(dove, voce.name)).size; }
    }
  };
  try { giro(cartella); } catch { /* cartella non leggibile: risulta vuota, l'errore vero esce al travaso */ }
  return { file, byte, oltre: file >= tetto };
}

/**
 * Il contenuto di una cartella di partenza, per la pagina: le sottocartelle (con quanti
 * documenti contengono in tutto) e quanti documenti ci sono direttamente dentro.
 */
export function sfogliaSorgente(relativo = '') {
  const { assoluto, relativo: qui } = cartellaSorgente(relativo);
  const voci = fs.readdirSync(assoluto, { withFileTypes: true });
  const registro = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(assoluto, REGISTRO), 'utf8')); } catch { return null; }
  })();
  return {
    percorso: qui,
    nome: qui ? path.posix.basename(qui) : path.basename(assoluto),
    totale: pesa(assoluto),
    // gia' travasata almeno una volta: la pagina lo dice e ripropone la stessa destinazione
    giaTravasata: registro ? { destinazione: registro.destinazione, file: Object.keys(registro.file || {}).length } : null,
    cartelle: voci.filter((v) => v.isDirectory()).map((v) => ({
      nome: v.name, percorso: qui ? qui + '/' + v.name : v.name, ...pesa(path.join(assoluto, v.name)),
    })).sort((a, b) => a.nome.localeCompare(b.nome, 'it')),
    fileDiretti: voci.filter((v) => v.isFile() && eDocumento(v.name)).length,
  };
}

// ── il lavoro in corso ────────────────────────────────────────────────────
// Uno alla volta, in memoria: due travasi insieme si contenderebbero Viewpoint e il registro.
// Se il server si riavvia a meta' il lavoro si perde, ma non il registro: basta riavviarlo.
let lavoro = null;
const ULTIME = 300;                          // righe tenute per la pagina; il rapporto completo sta nel CSV

/** Lo stato del lavoro per la pagina (senza le righe complete, che possono essere decine di migliaia). */
export function statoLavoro() {
  if (!lavoro) return null;
  const { righe, fermati, ...resto } = lavoro;
  return { ...resto, ultime: righe.slice(-ULTIME).reverse(), errori: righe.filter((r) => r.esito === 'errore').slice(0, 200) };
}
export const righeLavoro = () => (lavoro ? lavoro.righe : []);
export const lavoroInCorso = () => lavoro?.stato === 'in_corso';

/**
 * Avvia un travaso in sottofondo. Ritorna subito: l'avanzamento si legge con statoLavoro().
 * @param {object} p  sorgente (relativa a TRAVASO_RADICE), tipo, id, sotto, etichetta (destinazione in parole, per la pagina), utente, vfp
 * @throws {RangeError} se ce n'e' gia' uno in corso o i parametri sono sbagliati
 */
export function avviaLavoro({ sorgente, tipo, id, sotto = '', etichetta = '', utente = null, vfp }) {
  if (lavoroInCorso()) throw new RangeError('c\'è già un trasferimento in corso: aspettare che finisca, o fermarlo');
  const { assoluto, relativo } = cartellaSorgente(sorgente);
  const mio = {
    id: Date.now().toString(36), stato: 'in_corso',
    // sorgente = nome da mostrare; sorgentePercorso = quello da rimandare per riprendere ('' = la radice)
    sorgente: relativo || path.basename(assoluto), sorgentePercorso: relativo,
    destinazione: { tipo, id, sotto, etichetta: String(etichetta).slice(0, 300) }, utente,
    totale: 0, fatti: 0, byteTotali: 0, byteFatti: 0, conteggi: {}, righe: [],
    iniziato: new Date().toISOString(), finito: null, errore: null, fermati: false,
  };
  lavoro = mio;
  log.info('travaso avviato', { sorgente: mio.sorgente, tipo, id, sotto, utente });

  travasa({
    sorgente: assoluto, tipo, id, sotto, vfp,
    inizio: ({ totale, byte }) => { mio.totale = totale; mio.byteTotali = byte; },
    avanzamento: (riga) => {
      mio.fatti++;
      mio.byteFatti += riga.byte;
      mio.conteggi[riga.esito] = (mio.conteggi[riga.esito] || 0) + 1;
      mio.righe.push(riga);
    },
    fermati: () => mio.fermati,
  }).then(({ fermato }) => {
    mio.stato = fermato ? 'fermato' : 'finito';
  }).catch((e) => {
    // RangeError = richiesta sbagliata (registro di un'altra destinazione): messaggio per l'utente, non un guasto
    mio.stato = 'errore';
    mio.errore = e.message;
    if (!(e instanceof RangeError)) log.errore('travaso fallito: ' + e.message, { stack: e.stack });
  }).finally(() => {
    mio.finito = new Date().toISOString();
    try { fs.writeFileSync(path.join(assoluto, RAPPORTO), rapportoCsv(mio.righe)); } catch { /* cartella in sola lettura: il rapporto resta scaricabile dalla pagina */ }
    log.info('travaso ' + mio.stato, { sorgente: mio.sorgente, conteggi: mio.conteggi });
  });
  return statoLavoro();
}

/** Chiede al lavoro in corso di fermarsi dopo il file che sta portando. */
export function fermaLavoro() {
  if (lavoroInCorso()) lavoro.fermati = true;
  return statoLavoro();
}

/** Solo per i test: dimentica il lavoro. */
export function _dimenticaLavoro() {
  lavoro = null;
}
