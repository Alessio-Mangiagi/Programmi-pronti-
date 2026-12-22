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
// Il motore sta in src/travaso.js (lo usa anche la pagina Trasferimento): qui c'e' solo la
// riga di comando.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { travasa, rapportoCsv } from '../src/travaso.js';

export { travasa, rapportoCsv };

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
