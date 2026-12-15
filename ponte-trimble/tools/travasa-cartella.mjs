// "><(((º> sabusabu <º)))><"
// Travaso di una cartella del disco dentro Viewpoint For Projects.
//
// E' il pezzo che fa "confluire" in Viewpoint i documenti di un altro archivio: l'archivio di
// partenza (per esempio il DMS di TeamSystem CPM) li esporta in una cartella, e questo
// strumento ne riproduce l'albero sotto la cartella o il progetto scelto, caricando ogni file
// come documento. Usa lo stesso client del Ponte (src/trimble/vfp.js), quindi le stesse
// credenziali VFP_* del .env.
//
// Si puo' rilanciare quante volte si vuole: un registro (travaso-stato.json nella cartella di
// partenza, o --stato) ricorda l'impronta SHA-256 di ogni file gia' portato. Un file uguale
// viene saltato, un file cambiato diventa una nuova revisione, un file nuovo un documento nuovo.
//
// Uso:
//   npm run travasa -- --sorgente <cartella> --cartella <UUID cartella Viewpoint>
//   npm run travasa -- --sorgente <cartella> --progetto <UUID progetto Viewpoint> [--sotto "Archivio DMS"]
// Opzioni: --stato <file>  --prova (elenca cosa farebbe, senza caricare niente)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REGISTRO = 'travaso-stato.json';
/** File che non sono documenti: il registro stesso, il rapporto, e la spazzatura di Windows/macOS. */
const DA_SALTARE = new Set([REGISTRO.toLowerCase(), 'travaso-rapporto.csv', 'thumbs.db', 'desktop.ini', '.ds_store']);

/** Tutti i file sotto una cartella, come percorsi relativi con "/" (in ordine, per un rapporto leggibile). */
function elencaFile(radice, relativo = '') {
  const trovati = [];
  for (const voce of fs.readdirSync(path.join(radice, relativo), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'it'))) {
    const qui = relativo ? relativo + '/' + voce.name : voce.name;
    if (voce.isDirectory()) trovati.push(...elencaFile(radice, qui));
    else if (voce.isFile() && !DA_SALTARE.has(voce.name.toLowerCase()) && !voce.name.startsWith('~$')) trovati.push(qui);
  }
  return trovati;
}

/** Una cella del rapporto CSV: fra virgolette, e mai interpretabile da Excel come formula. */
const cella = (v) => '"' + String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';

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
 * @param {object} p.vfp             il modulo src/trimble/vfp.js (passato da fuori: cosi' la configurazione si legge una volta sola)
 * @param {(riga:object) => void} [p.avanzamento]  chiamata dopo ogni file
 * @returns {Promise<{righe:Array<{file:string, esito:string, documento:string|null, dettaglio:string}>, conteggi:Record<string, number>}>}
 *          esito: creato | revisionato | completato | uguale (gia' portato, non toccato) | errore | da_fare (solo in prova)
 */
export async function travasa({ sorgente, tipo, id, sotto = '', fileStato, prova = false, vfp, avanzamento = () => {} }) {
  const radice = path.resolve(sorgente);
  if (!fs.existsSync(radice) || !fs.statSync(radice).isDirectory()) throw new RangeError('la cartella di partenza non esiste: ' + radice);
  const registro = fileStato || path.join(radice, REGISTRO);
  let stato = {};
  try { stato = JSON.parse(fs.readFileSync(registro, 'utf8')); } catch { /* primo giro: registro vuoto */ }
  // Il registro vale per UNA destinazione: riusarlo verso un'altra salterebbe file mai arrivati li'.
  const chiaveDestinazione = tipo + ':' + id + ':' + sotto;
  if (stato.destinazione && stato.destinazione !== chiaveDestinazione) {
    throw new RangeError('il registro ' + registro + ' riguarda un\'altra destinazione: indicarne uno diverso con --stato');
  }
  stato = { destinazione: chiaveDestinazione, file: {}, ...stato };

  const cartelle = new Map();               // percorso relativo della cartella -> UUID in Viewpoint (per non richiederlo a ogni file)
  const righe = [];
  for (const relativo of elencaFile(radice)) {
    const riga = { file: relativo, esito: 'errore', documento: null, dettaglio: '' };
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
  return { righe, conteggi };
}

/** Rapporto CSV (separatore ";" e BOM, cosi' Excel in italiano lo apre senza passaggi). */
export function rapportoCsv(righe) {
  return '﻿' + ['file;esito;documento;dettaglio', ...righe.map((r) => [r.file, r.esito, r.documento, r.dettaglio].map(cella).join(';'))].join('\r\n') + '\r\n';
}

// ── riga di comando ───────────────────────────────────────────────────────
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argomenti = process.argv.slice(2);
  const valore = (nome) => (argomenti.includes(nome) ? argomenti[argomenti.indexOf(nome) + 1] : undefined);
  const sorgente = valore('--sorgente');
  const progetto = valore('--progetto');
  const cartella = valore('--cartella');
  if (!sorgente || Boolean(progetto) === Boolean(cartella)) {
    console.error('Uso: npm run travasa -- --sorgente <cartella> (--cartella <UUID> | --progetto <UUID>) [--sotto <percorso>] [--stato <file>] [--prova]');
    process.exit(2);
  }
  const vfp = await import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'trimble', 'vfp.js')).href);
  if (!vfp.vfpConfigurato()) {
    console.error('Viewpoint For Projects non è collegato: manca ' + vfp.mancanzeVfp().join(' e ') + ' in .env');
    process.exit(2);
  }
  try {
    const { righe, conteggi } = await travasa({
      sorgente, tipo: progetto ? 'progetto' : 'cartella', id: progetto || cartella, sotto: valore('--sotto') || '',
      fileStato: valore('--stato'), prova: argomenti.includes('--prova'), vfp,
      avanzamento: (r) => console.log(r.esito.padEnd(12) + r.file + (r.esito === 'errore' ? '  -> ' + r.dettaglio : '')),
    });
    const rapporto = path.join(path.resolve(sorgente), 'travaso-rapporto.csv');
    fs.writeFileSync(rapporto, rapportoCsv(righe));
    console.log('\nFatto: ' + (Object.entries(conteggi).map(([k, n]) => n + ' ' + k).join(', ') || 'nessun file') + '. Rapporto: ' + rapporto);
    process.exit(conteggi.errore ? 1 : 0);
  } catch (e) {
    console.error('Travaso non partito: ' + e.message);
    process.exit(2);
  }
}
