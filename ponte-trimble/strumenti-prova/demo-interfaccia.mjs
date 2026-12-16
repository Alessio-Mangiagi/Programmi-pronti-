// "><(((º> sabusabu <º)))><"
// Mostra la pagina «Trasferimento» funzionante, senza credenziali e senza toccare niente
// di vero: avvia nello stesso processo il Viewpoint finto e il Ponte, puntati l'uno
// all'altro, con un archivio di esempio (tre commesse, un centinaio di documenti), e lo
// SkyTower finto: dalla pagina si puo' scegliere l'una o l'altra destinazione.
//
//   npm run demo-interfaccia            poi http://127.0.0.1:3012/trasferimento.html
// Opzioni: --porta 3012   --porta-viewpoint 8790   --porta-skytower 8791   --ritardo 250 (ms per file, per vedere l'avanzamento)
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
const portaSkyTower = Number(valore('--porta-skytower', 8791));
const tokenSuite = 'token-demo-' + Date.now().toString(36);
const sky = creaSkyTowerFinto({ token: tokenSuite, ritardoMs: Number(valore('--ritardo', 250)) });
await new Promise((ok) => sky.server.listen(portaSkyTower, '127.0.0.1', ok));
const skytower = 'http://127.0.0.1:' + portaSkyTower;

// Il Ponte legge la configurazione al caricamento: prima l'ambiente, poi l'import.
Object.assign(process.env, {
  COSEDIL_SSO: 'off', DATA_DIR: path.join(dati, 'ponte'), TRAVASO_RADICE: archivio,
  VFP_STS_URL: viewpoint + '/STS', VFP_API_BASE: viewpoint, VFP_USERNAME: 'prova', VFP_PASSWORD: 'prova',
  // il token della suite solo per questo processo: quello vero (shared/suite/.token) non si tocca
  SUITE_URL_SKYTOWER: skytower, SUITE_TOKEN: tokenSuite, SKYTOWER_PROVA: '1',
});
const { app } = await import(pathToFileURL(path.join(QUI, '..', 'server.js')).href);
app.listen(porta, '127.0.0.1', () => {
  console.log(`\nArchivio di esempio: ${quanti} documenti in ${archivio}`);
  console.log(`Pagina Trasferimento:  http://127.0.0.1:${porta}/trasferimento.html`);
  console.log(`Viewpoint finto:       ${viewpoint}   (cosa è arrivato)`);
  console.log(`SkyTower finto:        ${skytower}   (cosa è arrivato)`);
  console.log('Ctrl+C per chiudere.');
});
