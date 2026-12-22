// "><(((º> sabusabu <º)))><"
// Prova di VFP Transfer (il programma Python della suite che porta un DMS in Viewpoint)
// contro il Viewpoint finto: stesso server di prova del Ponte, altro programma, altro modo
// di entrare (OAuth invece di utente e password).
//
// Non tocca niente di VFP Transfer: gli passa un .env di prova con --env (cosi' non usa la
// sua cassaforte ne' il suo .env) e tiene token, stato e rapporto in strumenti-prova/dati-*.
// Il login dal browser e' saltato dando al programma un refresh token finto gia' pronto.
//
//   npm run prova-vfp-transfer
// Serve Python con "requests" e "pypdf". Si cerca in: variabile PYTHON, poi
// %LOCALAPPDATA%\Programs\python-portabile\python.exe, poi "python" nel PATH.
// Opzioni: --porta 8792   --resta (lascia acceso il Viewpoint finto alla fine)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { creaViewpointFinto } from './viewpoint-finto.mjs';
import { creaEsempi, modificaEsempio } from './esempi.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const argomenti = process.argv.slice(2);
const porta = Number(argomenti.includes('--porta') ? argomenti[argomenti.indexOf('--porta') + 1] : 8792);
const programma = path.resolve(QUI, '..', '..', 'vfp-transfer-DMS', 'vfp-transfer', 'vfp_transfer.py');
const portabile = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'python-portabile', 'python.exe');
const python = process.env.PYTHON || (fs.existsSync(portabile) ? portabile : 'python');

if (!fs.existsSync(programma)) {
  console.error('VFP Transfer non trovato: ' + programma);
  process.exit(2);
}

const dati = path.join(QUI, 'dati-vfp-transfer');
fs.rmSync(dati, { recursive: true, force: true });
const { server, stato } = creaViewpointFinto({ dati: path.join(dati, 'viewpoint') });
await new Promise((ok) => server.listen(porta, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + porta;
const progetto = stato.progetti[1];

const esempi = path.join(dati, 'export-dms');
const file = creaEsempi(esempi);
const env = path.join(dati, 'prova.env');
const token = path.join(dati, 'token.json');
// Un refresh token gia' scaduto come accesso: il programma lo rinnova sul finto senza aprire il browser.
fs.writeFileSync(token, JSON.stringify({ refresh_token: 'refresh-di-prova', expires_at: 0 }));
fs.writeFileSync(env, [
  `VFP_BASE_URL=${indirizzo}`, `VFP_AUTH_URL=${indirizzo}/connect/authorize`, `VFP_TOKEN_URL=${indirizzo}/token`,
  'VFP_CLIENT_ID=client-di-prova', 'VFP_TARGET_TYPE=project', `VFP_TARGET_ID=${progetto.Id}`,
  `VFP_TOKEN_CACHE=${token}`, 'VFP_IF_EXISTS=new_revision', '',
].join('\n'));

console.log(`Viewpoint finto: ${indirizzo} · progetto «${progetto.Name}» · ${file.length} file di esempio · Python: ${python}\n`);

/** Lancia VFP Transfer sulla cartella di esempio e restituisce l'ultima riga del suo log ("Fine: ..."). */
async function lancia(titolo, altri = []) {
  console.log('── ' + titolo);
  // spawn e non spawnSync: il Viewpoint finto gira in questo stesso processo, e deve poter
  // rispondere mentre Python lavora.
  const esito = await new Promise((ok) => {
    const figlio = spawn(python, [programma, '--env', env, '--source', esempi, '--state', path.join(dati, 'stato.json'), '--report', path.join(dati, 'report.csv'), ...altri], {
      cwd: dati, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    let uscita = '';
    figlio.stdout.on('data', (c) => { uscita += c; });
    figlio.stderr.on('data', (c) => { uscita += c; });
    figlio.on('error', (error) => ok({ error }));
    figlio.on('close', (status) => ok({ status, uscita }));
  });
  if (esito.error) {
    console.error('   Python non parte: ' + esito.error.message);
    server.close();
    process.exit(2);
  }
  const righe = esito.uscita.trim().split(/\r?\n/);
  const fine = righe.findLast((r) => /Fine:/.test(r)) || righe.at(-1);
  console.log('   ' + fine.replace(/^\S+ \S+ \w+ /, '') + (esito.status ? `  (uscita ${esito.status})` : ''));
  if (!/Fine:/.test(fine)) console.log(righe.slice(-12).map((r) => '   | ' + r).join('\n'));
  return fine;
}
const fileArrivati = () => stato.documenti.reduce((n, d) => n + d.revisioni.reduce((m, r) => m + r.file.length, 0), 0);

const primo = await lancia('1. primo trasferimento');
const dopoPrimo = fileArrivati();
const secondo = await lancia('2. secondo trasferimento, senza cambiamenti');
const dopoSecondo = fileArrivati();
// VFP Transfer e' pensato per una migrazione: ricorda i file per percorso, quindi lo stesso
// file riscritto NON riparte (a differenza di tools/travasa-cartella.mjs, che guarda il contenuto).
modificaEsempio(esempi, 'Strutture/ST-010 Fondazioni.dwg', 'fondazioni, riscritto sullo stesso file');
const terzo = await lancia('3. lo stesso file riscritto: non riparte (ricorda i file per percorso)');
// Le revisioni passano dal manifest: una riga in piu' con lo stesso nome di documento.
fs.writeFileSync(path.join(esempi, 'Strutture', 'ST-010 Fondazioni emissione B.dwg'), 'fondazioni, emissione B\n');
const manifest = path.join(dati, 'manifest.csv');
fs.writeFileSync(manifest, 'file;folder;name;revision;description\nStrutture/ST-010 Fondazioni emissione B.dwg;Strutture;ST-010 Fondazioni;B;Emissione B\n');
const quarto = await lancia('4. nuova emissione indicata nel manifest: revisione B dello stesso documento', ['--manifest', manifest]);
const fondazioni = stato.documenti.find((d) => d.Name === 'ST-010 Fondazioni');

const controlli = [
  ['tutti i file arrivati al primo giro', dopoPrimo === file.length, `${dopoPrimo} di ${file.length}`],
  ['il programma lo conferma', new RegExp(`Fine: ${file.length} caricati, 0 saltati, 0 errori`).test(primo), ''],
  ['il secondo giro non ricarica niente', dopoSecondo === dopoPrimo && /Fine: 0 caricati/.test(secondo), `${dopoSecondo} file in archivio`],
  ['lo stesso file riscritto non riparte', /Fine: 0 caricati/.test(terzo), 'comportamento previsto dal programma'],
  ['la riga del manifest crea la revisione B', /Fine: 1 caricati/.test(quarto) && fondazioni?.revisioni.map((r) => r.Reference).join(',') === '1,B', `revisioni di «ST-010 Fondazioni»: ${fondazioni?.revisioni.map((r) => r.Reference).join(', ')}`],
  ['le cartelle sono state create', ['Architettonico', 'Piante', 'Strutture', 'Impianti', 'Elettrico'].every((n) => stato.cartelle.some((c) => c.Name === n)), ''],
];
console.log('');
for (const [cosa, ok, dettaglio] of controlli) console.log((ok ? '  OK   ' : '  NO   ') + cosa + (dettaglio ? ' — ' + dettaglio : ''));
const bene = controlli.every(([, ok]) => ok);
console.log(bene ? '\nPROVA RIUSCITA.' : '\nPROVA NON RIUSCITA.');
if (argomenti.includes('--resta')) console.log(`\nApri ${indirizzo}. Ctrl+C per chiudere.`);
else { server.close(); process.exit(bene ? 0 : 1); }
