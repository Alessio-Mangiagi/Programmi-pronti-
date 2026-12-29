// "><(((º> sabusabu <º)))><"
// Travaso di una cartella del disco dentro Viewpoint For Projects o SkyTower.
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
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from './config.js';
import { log } from './log.js';

const REGISTRO = 'travaso-stato.json';
const RAPPORTO = 'travaso-rapporto.csv';
/** File che non sono documenti: il registro stesso, il rapporto, e la spazzatura di Windows/macOS. */
const DA_SALTARE = new Set([REGISTRO.toLowerCase(), RAPPORTO.toLowerCase(), 'thumbs.db', 'desktop.ini', '.ds_store']);
// Anche le copie del registro (travaso-stato.json.tmp, .rovinato): sono file nostri, non documenti.
const eDocumento = (nome) => {
  const minuscolo = nome.toLowerCase();
  return !DA_SALTARE.has(minuscolo) && !minuscolo.startsWith(REGISTRO.toLowerCase().replace('.json', '')) && !minuscolo.startsWith(RAPPORTO.toLowerCase())
    && !nome.startsWith('~$') && !minuscolo.endsWith('.tmp');
};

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
  // In ordine di percorso: i file si portano a gruppi e finiscono in ordine sparso, ma chi
  // legge il rapporto cerca per cartella.
  const ordinate = [...righe].sort((x, y) => x.file.localeCompare(y.file, 'it'));
  return '\ufeff' + ['file;esito;documento;dettaglio', ...ordinate.map((r) => [r.file, r.esito, r.documento, r.dettaglio].map(cella).join(';'))].join('\r\n') + '\r\n';
}

/** Impronta SHA-256 di un file, letto a flusso: il server resta libero e la memoria non dipende dal peso del file. */
function impronta(file) {
  return new Promise((ok, no) => {
    const calcolo = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (pezzo) => calcolo.update(pezzo)).on('error', no).on('end', () => ok(calcolo.digest('hex')));
  });
}

/** Tutti i documenti sotto una cartella, con peso e data di modifica. Asincrono: su centomila file non blocca il server. */
async function censisci(radice, relativo = '', trovati = []) {
  const voci = await fsp.readdir(path.join(radice, relativo), { withFileTypes: true });
  for (const voce of voci.sort((a, b) => a.name.localeCompare(b.name, 'it'))) {
    const qui = relativo ? relativo + '/' + voce.name : voce.name;
    if (voce.isDirectory()) await censisci(radice, qui, trovati);
    else if (voce.isFile() && eDocumento(voce.name)) {
      const { size, mtimeMs } = await fsp.stat(path.join(radice, qui));
      trovati.push({ relativo: qui, byte: size, mtimeMs });
    }
  }
  return trovati;
}

/**
 * I file di un elenco gia' pronto (sorgente SQL, src/sorgenti/sql.js) con peso e data di modifica.
 * Ogni voce: { relativo, assoluto?, titolo?, errore? }. Una voce con errore (percorso vuoto, fuori
 * dalle cartelle ammesse, doppione) o un file che non si legge resta nell'elenco con `errore`: il
 * motore la segna "errore" nel rapporto senza fermare le altre.
 */
async function censisciElenco(elenco) {
  const trovati = [];
  for (const v of elenco) {
    const voce = { relativo: v.relativo, assoluto: v.assoluto, titolo: v.titolo, impronta: v.impronta, byte: 0, mtimeMs: 0 };
    if (v.errore || !v.assoluto) { trovati.push({ ...voce, errore: v.errore || 'percorso del file mancante' }); continue; }
    try {
      const st = await fsp.stat(v.assoluto);
      if (!st.isFile()) trovati.push({ ...voce, errore: 'non è un file: ' + v.assoluto });
      else trovati.push({ ...voce, byte: st.size, mtimeMs: st.mtimeMs });
    } catch (e) {
      trovati.push({ ...voce, errore: e.code === 'ENOENT' ? 'il file indicato dal database non esiste: ' + v.assoluto : motivoLettura(e) });
    }
  }
  return trovati;
}

/** Perche' un file non si e' potuto leggere, in parole per chi guarda il rapporto. */
function motivoLettura(e) {
  if (e.code === 'ENOENT') return 'il file non c\'è più (spostato o cancellato durante il trasferimento)';
  if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) return 'il file non si può leggere: è aperto da un altro programma, o mancano i permessi';
  return e.message;
}

/**
 * Segna i doppioni: file con lo STESSO CONTENUTO di uno gia' portato (registro) o di uno che lo precede
 * nell'elenco. Vale solo per le voci con `impronta` (l'MD5 che il DMS tiene di ogni file: la da' il
 * protocollo automatico, richiesta del 29/12/2026 «ogni file deve essere differente»); cartelle e query
 * della pagina Trasferimento non ce l'hanno e restano come prima. Un file gia' nel registro non diventa
 * mai doppione, e uno che non si puo' leggere non «occupa» il contenuto al posto di una copia buona; se
 * pero' la copia buona c'e', e' lui il doppione (l'impronta viene dal database, non serve aprirlo): cosi' il
 * richiamo dal DMS (src/richiamo.js) puo' prendere un file solo per contenuto.
 */
function segnaDoppioni(file, registro) {
  const portati = new Map();                // impronta -> percorso di chi la porta
  for (const [relativo, voce] of Object.entries(registro)) if (voce.impronta) portati.set(voce.impronta, relativo);
  const daGuardare = file.filter((f) => f.impronta && !registro[f.relativo]);
  for (const f of daGuardare) if (!f.errore && f.byte && !portati.has(f.impronta)) portati.set(f.impronta, f.relativo);
  for (const f of daGuardare) {
    const altro = portati.get(f.impronta);
    if (altro && altro !== f.relativo) f.doppioneDi = altro;
  }
}

/**
 * Il titolo che ogni file nuovo avra' come documento in Viewpoint.
 *
 * Di norma e' il nome del file senza estensione. Ma due file della stessa cartella che
 * differiscono solo per l'estensione ("Tavola.pdf" e "Tavola.dwg") avrebbero lo stesso titolo,
 * e il secondo finirebbe come REVISIONE del primo: per quelli si tiene il nome completo.
 * Stessa cosa se il titolo, tagliato ai 100 caratteri che Viewpoint accetta, coincide con un
 * altro. I titoli gia' assegnati (nel registro) non cambiano mai: un documento gia' portato
 * resta lo stesso anche se piu' tardi nella cartella compare un suo omonimo.
 */
function assegnaTitoli(file, registro, limite) {
  const taglia = (t) => t.slice(0, limite).trim();
  const perCartella = new Map();            // cartella -> titoli gia' presi (minuscoli)
  const presi = (dove) => perCartella.get(dove) ?? perCartella.set(dove, new Set()).get(dove);
  const cartellaDi = (relativo) => (path.posix.dirname(relativo) === '.' ? '' : path.posix.dirname(relativo));
  for (const [relativo, voce] of Object.entries(registro)) if (voce.titolo) presi(cartellaDi(relativo)).add(voce.titolo.toLowerCase());

  const titoli = new Map();
  const nuovi = file.filter((f) => !registro[f.relativo]?.titolo);
  const quanti = new Map();                 // cartella + titolo breve -> quanti file nuovi lo vorrebbero
  // titolo dato dalla sorgente (colonna "nome del documento" della sorgente SQL), altrimenti il nome del file
  const breve = (f) => taglia(f.titolo || path.posix.basename(f.relativo).replace(/\.[^.]+$/, '') || path.posix.basename(f.relativo));
  for (const f of nuovi) quanti.set(cartellaDi(f.relativo) + '\n' + breve(f).toLowerCase(), (quanti.get(cartellaDi(f.relativo) + '\n' + breve(f).toLowerCase()) || 0) + 1);
  for (const f of nuovi) {
    const dove = cartellaDi(f.relativo);
    let titolo = breve(f);
    if (quanti.get(dove + '\n' + titolo.toLowerCase()) > 1 || presi(dove).has(titolo.toLowerCase())) titolo = taglia(path.posix.basename(f.relativo));
    // ancora uguale a un altro (nomi lunghi tagliati nello stesso punto): una sigla ricavata dal percorso lo distingue
    if (presi(dove).has(titolo.toLowerCase())) {
      const sigla = ' ~' + crypto.createHash('sha1').update(f.relativo).digest('hex').slice(0, 6);
      titolo = taglia(titolo.slice(0, limite - sigla.length)) + sigla;
    }
    presi(dove).add(titolo.toLowerCase());
    titoli.set(f.relativo, titolo);
  }
  for (const f of file) if (!titoli.has(f.relativo)) titoli.set(f.relativo, registro[f.relativo].titolo);
  return titoli;
}

/**
 * Porta in Viewpoint tutti i file di una cartella del disco.
 *
 * Come decide cosa fare di ogni file:
 *  - nel registro, con lo stesso peso e la stessa data di modifica -> gia' portato, non lo si
 *    rilegge nemmeno (e' cio' che rende veloce il secondo giro su un archivio grande);
 *  - nel registro ma peso o data diversi -> se ne calcola l'impronta: uguale = gia' portato,
 *    diversa = nuova revisione;
 *  - non nel registro -> documento nuovo; se pero' in Viewpoint c'e' gia' lo stesso file
 *    (stesso nome e peso: un giro precedente di cui si e' perso il registro) lo si riconosce
 *    e non lo si raddoppia.
 * I file si portano a gruppi di `paralleli` insieme. Il registro si scrive ogni due secondi
 * e alla fine, non a ogni file.
 *
 * @param {object} p
 * @param {string} [p.sorgente]      cartella di partenza (non serve con `elenco`)
 * @param {Array<{relativo:string, assoluto?:string, titolo?:string, errore?:string, impronta?:string}>} [p.elenco]
 *                                   file gia' scelti altrove (sorgente SQL) al posto della cartella; vuole `fileStato`
 * @param {'progetto'|'cartella'} p.tipo  cosa indica `id`
 * @param {string} p.id              UUID del progetto o della cartella di Viewpoint
 * @param {string} [p.sotto]         percorso da creare sotto la destinazione, prima dell'albero di partenza
 * @param {string} [p.fileStato]     registro di cio' che e' gia' stato portato
 * @param {boolean} [p.prova]        true = non carica niente, dice solo cosa farebbe
 * @param {object} p.destinazione    il client della destinazione: src/trimble/vfp.js, o quello di SkyTower
 *                                   (src/destinazioni/skytower.js). Passato da fuori: i test lo puntano a un servizio finto.
 *                                   `vfp` e' il vecchio nome dello stesso parametro, accettato ancora.
 * @param {string} [p.sistema]       'vfp' (predefinito) o 'skytower': entra nella chiave del registro, cosi' la stessa
 *                                   cartella si puo' portare in tutte e due senza che un registro inganni l'altro
 * @param {number} [p.paralleli]     quanti file insieme; predefinito TRAVASO_PARALLELI
 * @param {(riga:object) => void} [p.avanzamento]  chiamata dopo ogni file; la riga ha anche `byte`
 * @param {(i:{totale:number, byte:number}) => void} [p.inizio]  chiamata una volta, prima del primo file
 * @param {() => boolean} [p.fermati]  interrogata prima di ogni file: true = ci si ferma (il registro resta valido)
 * @returns {Promise<{righe:Array<{file:string, esito:string, documento:string|null, dettaglio:string, byte:number}>, conteggi:Record<string, number>, fermato:boolean}>}
 *          esito: creato | revisionato | completato | identico (era gia' in Viewpoint) | uguale (gia' portato, non toccato)
 *                 | ignorato (file vuoto) | doppione (stesso contenuto di un altro, vedi segnaDoppioni) | errore | da_fare (solo in prova)
 */
export async function travasa({
  sorgente, elenco, tipo, id, sotto = '', fileStato, prova = false, destinazione, vfp, sistema = 'vfp', paralleli = CONFIG.travaso.paralleli,
  avanzamento = () => {}, inizio = () => {}, fermati = () => false,
}) {
  const dest = destinazione ?? vfp;
  if (!dest) throw new RangeError('manca la destinazione');
  if (elenco && !fileStato) throw new RangeError('con un elenco di file serve il registro (fileStato)');
  // con un elenco (sorgente SQL) non c'e' una cartella di partenza: ogni voce porta il suo percorso
  const radice = elenco ? null : path.resolve(sorgente);
  if (!elenco && (!fs.existsSync(radice) || !fs.statSync(radice).isDirectory())) throw new RangeError('la cartella di partenza non esiste: ' + radice);
  // Un registro per destinazione: Viewpoint tiene il nome di sempre, SkyTower ne ha uno suo.
  const registro = fileStato || path.join(radice, sistema === 'vfp' ? REGISTRO : REGISTRO.replace('.json', '-' + sistema + '.json'));
  let stato = {};
  try {
    stato = JSON.parse(fs.readFileSync(registro, 'utf8'));
  } catch (e) {
    // Registro assente = primo giro. Registro rovinato (PC spento mentre lo si scriveva, disco pieno):
    // si mette da parte e si riparte da vuoto; i file gia' in Viewpoint verranno riconosciuti uno per uno.
    if (e.code !== 'ENOENT') {
      try { fs.renameSync(registro, registro + '.rovinato'); } catch { /* si riparte comunque da vuoto */ }
      log.avviso('travaso: registro illeggibile, messo da parte', { registro, motivo: e.message });
    }
  }
  // Il registro vale per UNA destinazione: riusarlo verso un'altra salterebbe file mai arrivati li'.
  const chiaveDestinazione = (sistema === 'vfp' ? '' : sistema + ':') + tipo + ':' + id + ':' + sotto;
  if (stato.destinazione && stato.destinazione !== chiaveDestinazione) {
    throw new RangeError('questa cartella è già stata travasata verso un\'altra destinazione (registro ' + registro + '): scegliere la stessa destinazione, o indicare un altro registro');
  }
  stato = { destinazione: chiaveDestinazione, file: {}, ...stato };

  const file = elenco ? await censisciElenco(elenco) : await censisci(radice);
  segnaDoppioni(file, stato.file);
  inizio({ totale: file.length, byte: file.reduce((n, f) => n + f.byte, 0) });
  const titoli = assegnaTitoli(file, stato.file, dest.LIMITI?.nome ?? 100);

  // ── registro: scritto al piu' ogni due secondi ──
  // Riscriverlo a ogni file costa sempre di piu' man mano che cresce (con 50.000 file sono
  // megabyte a ogni scrittura). Se il server cade si perdono al massimo due secondi di registro:
  // quei file al giro dopo vengono ritrovati in Viewpoint e riconosciuti, non raddoppiati.
  let cambiato = false;
  let ultimaScrittura = Date.now();
  const scriviRegistro = (subito = false) => {
    if (!cambiato || (!subito && Date.now() - ultimaScrittura < 2000)) return;
    fs.writeFileSync(registro + '.tmp', JSON.stringify(stato));
    fs.renameSync(registro + '.tmp', registro);
    cambiato = false;
    ultimaScrittura = Date.now();
  };

  // ── cartelle di destinazione: ognuna richiesta (e creata) una volta sola ──
  // Promesse, non valori: quattro file della stessa cartella nuova partono insieme, e senza
  // questo la creerebbero in quattro. Si risale cartella per cartella, cosi' vale anche per
  // "A/B" e "A/C" che scoprono insieme di dover creare "A".
  const cartelle = new Map();
  const cartellaDi = (dove) => {
    if (cartelle.has(dove)) return cartelle.get(dove);
    const promessa = (async () => {
      if (!dove) return dest.cartellaPerPercorso(tipo, id, sotto);
      const sopra = path.posix.dirname(dove) === '.' ? '' : path.posix.dirname(dove);
      // Dalla radice di un progetto senza cartella intermedia si parte dal progetto stesso.
      if (!sopra && !sotto) return dest.cartellaPerPercorso(tipo, id, dove);
      return dest.cartellaPerPercorso('cartella', await cartellaDi(sopra), path.posix.basename(dove));
    })();
    cartelle.set(dove, promessa);
    promessa.catch(() => cartelle.delete(dove));          // un errore passeggero non deve condannare tutta la cartella
    return promessa;
  };

  /** Un file, dall'inizio alla fine. Non lancia mai: un file che fallisce non ferma gli altri. */
  async function porta(f) {
    const riga = { file: f.relativo, esito: 'errore', documento: null, dettaglio: '', byte: f.byte };
    // elenco SQL: il percorso viene dalla voce (assente se la voce e' gia' in errore); cartella: radice + relativo
    const assoluto = f.assoluto ?? (radice ? path.join(radice, f.relativo) : null);
    const gia = stato.file[f.relativo];
    try {
      if (f.doppioneDi) return Object.assign(riga, { esito: 'doppione', dettaglio: 'stesso contenuto di: ' + f.doppioneDi });
      if (f.errore) return Object.assign(riga, { dettaglio: f.errore });
      if (!f.byte) return Object.assign(riga, { esito: 'ignorato', dettaglio: 'file vuoto (0 byte)' });
      if (gia && gia.byte === f.byte && gia.mtimeMs === f.mtimeMs) {
        return Object.assign(riga, { esito: 'uguale', documento: gia.documento, dettaglio: 'già portato il ' + gia.quando });
      }
      // Solo ora serve leggere il file. In prova un file mai visto e' "nuovo" senza bisogno di leggerlo.
      let sha = null;
      if (gia || !prova) {
        try { sha = await impronta(assoluto); } catch (e) { return Object.assign(riga, { dettaglio: motivoLettura(e) }); }
      }
      if (gia && gia.sha256 === sha) {
        // stesso contenuto, solo la data e' cambiata (file ricopiato): si aggiorna il registro e basta
        Object.assign(gia, { byte: f.byte, mtimeMs: f.mtimeMs });
        cambiato = true;
        return Object.assign(riga, { esito: 'uguale', documento: gia.documento, dettaglio: 'già portato il ' + gia.quando });
      }
      if (prova) return Object.assign(riga, { esito: 'da_fare', dettaglio: gia ? 'cambiato: nuova revisione' : 'nuovo' });

      const dove = path.posix.dirname(f.relativo) === '.' ? '' : path.posix.dirname(f.relativo);
      const esito = await dest.caricaDocumento({
        cartellaId: await cartellaDi(dove),
        nomeFile: path.posix.basename(f.relativo),
        titolo: titoli.get(f.relativo),
        percorso: assoluto,
        note: 'Trasferito dal Ponte Trimble',       // Viewpoint accetta 50 caratteri di note: niente percorso
        seEsiste: 'revisione',
        // Mai visto prima: se in Viewpoint c'e' gia' lo stesso file lo si riconosce. Se invece il
        // registro dice che e' cambiato, deve diventare una revisione anche a parita' di peso.
        seIdentico: !gia,
      });
      Object.assign(riga, { esito: esito.esito, documento: esito.documento.id });

      // Il file e' cambiato mentre lo si portava? Allora non lo si segna come fatto: al prossimo
      // giro verra' riconfrontato, invece di restare per sempre con un contenuto a meta'.
      const dopo = await fsp.stat(assoluto).catch(() => null);
      if (!dopo || dopo.size !== f.byte || dopo.mtimeMs !== f.mtimeMs) {
        riga.dettaglio = 'modificato durante il trasferimento: sarà ricontrollato al prossimo giro';
      } else {
        stato.file[f.relativo] = { sha256: sha, documento: esito.documento.id, titolo: titoli.get(f.relativo), byte: f.byte, mtimeMs: f.mtimeMs, quando: new Date().toISOString(), ...(f.impronta ? { impronta: f.impronta } : {}) };
        cambiato = true;
      }
    } catch (e) {
      riga.dettaglio = e.code ? motivoLettura(e) : e.message;
    }
    return riga;
  }

  // ── i file, a gruppi ──
  const righe = [];
  let prossimo = 0;
  let fermato = false;
  const operaio = async () => {
    while (prossimo < file.length) {
      if (fermati()) { fermato = true; return; }
      const riga = await porta(file[prossimo++]);
      righe.push(riga);
      avanzamento(riga);
      if (!prova) scriviRegistro();
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(Number(paralleli) || 1, 16)) }, operaio));
  } finally {
    if (!prova) scriviRegistro(true);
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
export function sfogliaSorgente(relativo = '', sistema = 'vfp') {
  const { assoluto, relativo: qui } = cartellaSorgente(relativo);
  const voci = fs.readdirSync(assoluto, { withFileTypes: true });
  const registro = (() => {
    // il registro della destinazione scelta: ognuna ha il suo (vedi travasa)
    const nome = sistema === 'vfp' ? REGISTRO : REGISTRO.replace('.json', '-' + sistema + '.json');
    try { return JSON.parse(fs.readFileSync(path.join(assoluto, nome), 'utf8')); } catch { return null; }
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
 * @param {object} p  sorgente (relativa a TRAVASO_RADICE), sistema ('vfp' | 'skytower'), tipo, id, sotto,
 *                    etichetta (destinazione in parole, per la pagina), utente, destinazione (il client)
 * @throws {RangeError} se ce n'e' gia' uno in corso o i parametri sono sbagliati
 */
export function avviaLavoro({
  sorgente, elenco, fileStato, nomeSorgente = '', origine = 'cartella', scelta = null,
  sistema = 'vfp', tipo, id, sotto = '', etichetta = '', utente = null, destinazione, vfp,
}) {
  if (lavoroInCorso()) throw new RangeError('c\'è già un trasferimento in corso: aspettare che finisca, o fermarlo');
  // Sorgente SQL (elenco gia' pronto, src/sorgenti/sql.js): niente cartella di partenza; il rapporto
  // va accanto al registro in <DATA_DIR>/travaso-sql/. Altrimenti la cartella dentro TRAVASO_RADICE.
  const { assoluto, relativo } = elenco ? { assoluto: null, relativo: '' } : cartellaSorgente(sorgente);
  const fileRapporto = elenco ? fileStato.replace(/\.json$/, '') + '-rapporto.csv' : path.join(assoluto, RAPPORTO);
  const mio = {
    id: Date.now().toString(36), stato: 'in_corso', origine,
    // scelta SQL, per riprendere lo stesso trasferimento dalla pagina (niente credenziali: solo tabella, colonne, query)
    scelta,
    // sorgente = nome da mostrare; sorgentePercorso = quello da rimandare per riprendere ('' = la radice)
    sorgente: elenco ? String(nomeSorgente || 'database SQL').slice(0, 200) : relativo || path.basename(assoluto), sorgentePercorso: relativo,
    destinazione: { sistema, tipo, id, sotto, etichetta: String(etichetta).slice(0, 300) }, utente,
    totale: 0, fatti: 0, byteTotali: 0, byteFatti: 0, conteggi: {}, righe: [],
    iniziato: new Date().toISOString(), finito: null, errore: null, fermati: false,
  };
  lavoro = mio;
  log.info('travaso avviato', { sorgente: mio.sorgente, tipo, id, sotto, utente });

  travasa({
    ...(elenco ? { elenco, fileStato } : { sorgente: assoluto }), sistema, tipo, id, sotto, destinazione: destinazione ?? vfp,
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
    try { fs.writeFileSync(fileRapporto, rapportoCsv(mio.righe)); } catch { /* cartella in sola lettura: il rapporto resta scaricabile dalla pagina */ }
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
