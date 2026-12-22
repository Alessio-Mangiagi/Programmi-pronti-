// "><(((º> sabusabu <º)))><"
// Mostra la pagina «Trasferimento» funzionante, senza credenziali e senza toccare niente
// di vero: avvia nello stesso processo il Viewpoint finto e il Ponte, puntati l'uno
// all'altro, con un archivio di esempio (tre commesse, un centinaio di documenti), e lo
// SkyTower finto: dalla pagina si puo' scegliere l'una o l'altra destinazione.
// C'e' anche un database SQL finto (18/12/2026) per la scelta «Database SQL» del passo 1: una
// tabella dbo.DOCUMENTI con una riga per ogni file dell'archivio di esempio (PERCORSO, COMMESSA,
// CATEGORIA, DESCRIZIONE). Capisce solo il WHERE COLONNA = 'valore' delle query scritte a mano.
//
//   npm run demo-interfaccia            poi http://127.0.0.1:3012/trasferimento.html
// Opzioni: --porta 3012   --porta-viewpoint 8790   --porta-skytower 8791   --ritardo 250 (ms per file, per vedere l'avanzamento)
//          --skytower-vero   al posto dello SkyTower finto usa lo SkyTower acceso su questo PC (API su
//                            SUITE_URL_SKYTOWER, di solito http://127.0.0.1:8100, con il token vero della suite):
//                            database e Viewpoint restano finti, i file caricati arrivano davvero in SkyTower.
// Il Ponte parte con l'accesso della suite spento (COSEDIL_SSO=off) e solo su 127.0.0.1:
// e' una dimostrazione, non il modo di tenerlo acceso.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { creaViewpointFinto } from './viewpoint-finto.mjs';
import { creaSkyTowerFinto } from './skytower-finto.mjs';
import { creaArchivioEsempio } from './esempi.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const argomenti = process.argv.slice(2);
const valore = (nome, predefinito) => (argomenti.includes(nome) ? argomenti[argomenti.indexOf(nome) + 1] : predefinito);
const porta = Number(valore('--porta', 3012));
const portaViewpoint = Number(valore('--porta-viewpoint', 8790));
const dati = path.join(QUI, 'dati-demo');

fs.rmSync(dati, { recursive: true, force: true });
const archivio = path.join(dati, 'Archivio DMS');
const quanti = creaArchivioEsempio(archivio);
const finto = creaViewpointFinto({ dati: path.join(dati, 'viewpoint'), ritardoMs: Number(valore('--ritardo', 250)) });
await new Promise((ok) => finto.server.listen(portaViewpoint, '127.0.0.1', ok));
const viewpoint = 'http://127.0.0.1:' + portaViewpoint;
const skytowerVero = argomenti.includes('--skytower-vero');
const portaSkyTower = Number(valore('--porta-skytower', 8791));
const tokenSuite = 'token-demo-' + Date.now().toString(36);
let skytower = null;
if (!skytowerVero) {
  const sky = creaSkyTowerFinto({ token: tokenSuite, ritardoMs: Number(valore('--ritardo', 250)) });
  await new Promise((ok) => sky.server.listen(portaSkyTower, '127.0.0.1', ok));
  skytower = 'http://127.0.0.1:' + portaSkyTower;
}

// Il Ponte legge la configurazione al caricamento: prima l'ambiente, poi l'import.
Object.assign(process.env, {
  COSEDIL_SSO: 'off', DATA_DIR: path.join(dati, 'ponte'), TRAVASO_RADICE: archivio,
  TRAVASO_SQL_SERVER: 'sql-demo (finto)', TRAVASO_SQL_DATABASE: 'DMS_DEMO;ALYANTE_DEMO',   // due database come in azienda (DMS e Alyante); il finto risponde uguale
  VFP_STS_URL: viewpoint + '/STS', VFP_API_BASE: viewpoint, VFP_ACCESSO: 'sts', VFP_USERNAME: 'prova', VFP_PASSWORD: 'prova',
  // il token della suite solo per questo processo: quello vero (shared/suite/.token) non si tocca.
  // Con --skytower-vero indirizzo e token restano quelli della suite (ambiente o .token).
  ...(skytowerVero ? {} : { SUITE_URL_SKYTOWER: skytower, SUITE_TOKEN: tokenSuite, SKYTOWER_PROVA: '1' }),
});
const { app } = await import(pathToFileURL(path.join(QUI, '..', 'server.js')).href);

// ── database SQL finto: una riga per file dell'archivio ──
const righeDb = [];
(function giro(dove, livelli) {
  for (const v of fs.readdirSync(dove, { withFileTypes: true })) {
    const pieno = path.join(dove, v.name);
    if (v.isDirectory()) giro(pieno, [...livelli, v.name]);
    else righeDb.push({ ID: righeDb.length + 1, PERCORSO: pieno, COMMESSA: livelli[0] || '', CATEGORIA: livelli[1] || '', DESCRIZIONE: v.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') });
  }
})(archivio, []);
const colonneDb = Object.keys(righeDb[0] || { ID: 0, PERCORSO: '', COMMESSA: '', CATEGORIA: '', DESCRIZIONE: '' });
const sql = await import(pathToFileURL(path.join(QUI, '..', 'src', 'sorgenti', 'sql.js')).href);
sql._usaEsecutore((testo, parametri) => {
  if (/INFORMATION_SCHEMA\.TABLES/.test(testo)) return [{ s: 'dbo', n: 'DOCUMENTI', t: 'BASE TABLE' }];
  if (/INFORMATION_SCHEMA\.COLUMNS/.test(testo)) return colonneDb.map((n) => ({ n, t: 'nvarchar' }));
  if (/SUSER_SNAME/.test(testo)) return [{ utente: 'ponte_lettura (demo)', proprietario: 0, scrittore: 0, struttura: 0, inserisce: 0, modifica: 0, cancella: 0 }];
  let righe = righeDb;
  if (parametri.valore !== undefined) {
    const col = /WHERE \[([^\]]+)\] = @valore/.exec(testo)?.[1];
    righe = righe.filter((x) => String(x[col]) === parametri.valore);
  }
  const dove = /WHERE\s+\[?(\w+)\]?\s*=\s*'([^']*)'/i.exec(testo);
  if (dove) righe = righe.filter((x) => String(x[dove[1]]) === dove[2]);
  const fuori = righe.map((x) => ({ ...x }));
  fuori.colonne = colonneDb;
  return fuori;
});
app.listen(porta, '127.0.0.1', () => {
  console.log(`\nArchivio di esempio: ${quanti} documenti in ${archivio}`);
  console.log(`Pagina Trasferimento:  http://127.0.0.1:${porta}/trasferimento.html`);
  console.log(`Viewpoint finto:       ${viewpoint}   (cosa è arrivato)`);
  console.log(skytowerVero ? 'SkyTower:              quello VERO di questo PC (i file arrivano davvero)' : `SkyTower finto:        ${skytower}   (cosa è arrivato)`);
  console.log(`Pagina Estrazione SQL: http://127.0.0.1:${porta}/estrazione.html`);
  console.log(`Database SQL finto:    dbo.DOCUMENTI, ${righeDb.length} righe (passo 1 → «Database SQL»)`);
  console.log('Ctrl+C per chiudere.');
});
