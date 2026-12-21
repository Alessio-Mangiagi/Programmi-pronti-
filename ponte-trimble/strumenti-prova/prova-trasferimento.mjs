// "><(((º> sabusabu <º)))><"
// Prova completa del trasferimento, con un solo comando e senza credenziali:
//   1. avvia il Viewpoint finto (viewpoint-finto.mjs);
//   2. crea una cartella di documenti di esempio, come l'esportazione di un DMS;
//   3. la travasa nel primo progetto, sotto «Archivio DMS» (tools/travasa-cartella.mjs);
//   4. rifa' il travaso: niente deve ripartire;
//   5. cambia un documento e ne aggiunge uno: una revisione e un documento nuovo.
// Alla fine il Viewpoint finto resta acceso: la pagina mostra cosa e' arrivato.
//
//   npm run prova-trasferimento            (oppure doppio clic su prova-trasferimento.bat)
// Opzione: --porta 8790
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { creaViewpointFinto } from './viewpoint-finto.mjs';
import { creaEsempi, modificaEsempio } from './esempi.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const argomenti = process.argv.slice(2);
const porta = Number(argomenti.includes('--porta') ? argomenti[argomenti.indexOf('--porta') + 1] : 8790);
const dati = path.join(QUI, 'dati-viewpoint-finto');
const esempi = path.join(QUI, 'dati-esempio-dms');

// Ogni prova parte da un Viewpoint vuoto: altrimenti il secondo lancio troverebbe tutto gia' li'.
fs.rmSync(dati, { recursive: true, force: true });
const { server, stato } = creaViewpointFinto({ dati });
await new Promise((ok, no) => server.once('error', no).listen(porta, '127.0.0.1', ok)).catch((e) => {
  console.error(e.code === 'EADDRINUSE' ? `La porta ${porta} è occupata: c'è già un Viewpoint finto acceso? Chiuderlo, o usare --porta.` : e.message);
  process.exit(2);
});
const indirizzo = 'http://127.0.0.1:' + porta;

// Il client del Ponte legge la configurazione al caricamento: prima l'ambiente, poi l'import.
Object.assign(process.env, {
  VFP_STS_URL: indirizzo + '/STS', VFP_API_BASE: indirizzo, VFP_ACCESSO: 'sts', VFP_USERNAME: 'prova', VFP_PASSWORD: 'prova',
  DATA_DIR: path.join(dati, 'ponte'),
});
const vfp = await import(pathToFileURL(path.join(QUI, '..', 'src', 'trimble', 'vfp.js')).href);
const { travasa, rapportoCsv } = await import(pathToFileURL(path.join(QUI, '..', 'src', 'travaso.js')).href);

const progetto = stato.progetti[0];
const file = creaEsempi(esempi);
console.log(`\nViewpoint finto acceso: ${indirizzo}`);
console.log(`Documenti di esempio: ${file.length} file in ${esempi}`);
console.log(`Destinazione: progetto «${progetto.Name}», sotto «Archivio DMS»\n`);

let tuttoBene = true;
async function giro(titolo, atteso) {
  console.log('── ' + titolo);
  const { righe, conteggi } = await travasa({
    sorgente: esempi, tipo: 'progetto', id: progetto.Id, sotto: 'Archivio DMS', vfp,
    avanzamento: (r) => console.log('   ' + r.esito.padEnd(12) + r.file + (r.esito === 'errore' ? '  -> ' + r.dettaglio : '')),
  });
  fs.writeFileSync(path.join(esempi, 'travaso-rapporto.csv'), rapportoCsv(righe));
  const ok = JSON.stringify(Object.entries(conteggi).sort()) === JSON.stringify(Object.entries(atteso).sort());
  tuttoBene &&= ok;
  console.log(`   ${ok ? 'OK' : 'DIVERSO DAL PREVISTO'}: ${JSON.stringify(conteggi)}${ok ? '' : ' (previsto ' + JSON.stringify(atteso) + ')'}\n`);
}

await giro('1. primo travaso: tutto nuovo', { creato: file.length });
await giro('2. secondo travaso, senza cambiamenti: non deve ripartire niente', { uguale: file.length });
modificaEsempio(esempi, 'Strutture/ST-010 Fondazioni.dwg', 'fondazioni, emissione B');
fs.writeFileSync(path.join(esempi, 'Contratti', 'Contratto di appalto.pdf'), '%PDF-1.4\n% contratto firmato\n%%EOF\n');
await giro('3. un documento cambiato e uno nuovo: una revisione, un documento', { uguale: file.length - 1, revisionato: 1, creato: 1 });

// Controllo dall'altra parte: quello che il Viewpoint finto ha davvero in archivio.
const arrivati = stato.documenti.reduce((n, d) => n + d.revisioni.reduce((m, r) => m + r.file.length, 0), 0);
const fondazioni = stato.documenti.find((d) => d.Name === 'ST-010 Fondazioni');
const attesi = file.length + 2;
tuttoBene &&= arrivati === attesi && fondazioni?.revisioni.length === 2;
console.log(`In archivio: ${stato.documenti.length} documenti, ${arrivati} file (previsti ${attesi}); «ST-010 Fondazioni» ha ${fondazioni?.revisioni.length} revisioni (previste 2).`);
console.log(tuttoBene ? '\nPROVA RIUSCITA.' : '\nPROVA NON RIUSCITA: vedere le righe qui sopra.');
console.log(`\nApri ${indirizzo} per vedere l'archivio. Il server resta acceso: Ctrl+C per chiuderlo.`);
if (argomenti.includes('--esci')) { server.close(); process.exit(tuttoBene ? 0 : 1); }
