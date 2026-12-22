// "><(((º> sabusabu <º)))><"
// Prove di carico del travaso verso Viewpoint, contro il Viewpoint finto.
//
// Misura quello che serve per organizzare un trasferimento massivo: quanto ci mette, quanta
// memoria usa il Ponte, e se mentre lavora il server resta reattivo (la pagina Trasferimento
// interroga lo stato ogni secondo: se il motore blocca il processo, la barra si ferma).
//
// Scenari (--scenario nome, piu' volte; senza = tutti):
//   piccoli   3.000 file da 20 KB in 150 cartelle      -> costo per file, registro, ricerca
//   medi      100 file da 5 MB                          -> velocita' di trasferimento, memoria
//   grande    un file da 250 MB piu' qualche piccolo    -> file oltre il limite del caricamento semplice
//   profondo  400 cartelle annidate, un file ciascuna   -> creazione delle cartelle
//   rete      300 file da 20 KB (con --latenza)         -> quanto conta portarne piu' insieme
//   enorme    un file da 1 GB                           -> la memoria non deve crescere col peso del file
//   tanti     20.000 file da 1 KB                       -> elenco, registro e memoria su grandi numeri
//
// Per ogni scenario tre giri: anteprima (cosa partirebbe), travaso, secondo travaso (tutto
// gia' portato). I dati stanno nella cartella temporanea di Windows, NON nel progetto: il
// progetto e' dentro OneDrive, e un gigabyte di file finti finirebbe sincronizzato.
//
//   npm run prova-carico -- [--scenario piccoli] [--ritardo 0] [--paralleli 4] [--tieni]
// --ritardo: millisecondi che il finto aspetta a ogni caricamento di file.
// --latenza: millisecondi che il finto aspetta a OGNI chiamata (imita la distanza da Trimble:
//            in locale una chiamata dura 1 ms, verso il servizio vero 50-300).
// --guasti:  guasti da provocare nel finto, come per viewpoint-finto.mjs (es. ogni500=20,putRotti=15).
// --tieni:   non cancella i dati alla fine.
// Il Viewpoint finto gira in un processo a parte: la memoria misurata e' solo quella del Ponte.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const argomenti = process.argv.slice(2);
const valori = (nome) => argomenti.flatMap((a, i) => (a === nome ? [argomenti[i + 1]] : []));
const valore = (nome, predefinito) => valori(nome)[0] ?? predefinito;
const BASE = path.join(os.tmpdir(), 'ponte-trimble-carico');
const porta = Number(valore('--porta', 8795));
const MB = 1024 * 1024;

/** Scrive un file di `byte` byte, diverso da tutti gli altri (il nome in testa) senza tenerlo in memoria. */
function scriviFile(file, byte) {
  const fd = fs.openSync(file, 'w');
  const testa = Buffer.from(file + '\n');
  fs.writeSync(fd, testa);
  const pezzo = Buffer.alloc(Math.min(MB, Math.max(byte - testa.length, 0)), testa.length % 251);
  for (let resto = byte - testa.length; resto > 0; resto -= pezzo.length) fs.writeSync(fd, pezzo, 0, Math.min(pezzo.length, resto));
  fs.closeSync(fd);
}

const SCENARI = {
  piccoli(dir) {
    for (let c = 0; c < 150; c++) {
      const dove = path.join(dir, 'Commessa ' + String(c % 10).padStart(2, '0'), 'Disciplina ' + String(c).padStart(3, '0'));
      fs.mkdirSync(dove, { recursive: true });
      for (let i = 0; i < 20; i++) scriviFile(path.join(dove, `DOC-${c}-${i} Tavola.pdf`), 20 * 1024);
    }
  },
  medi(dir) {
    for (let c = 0; c < 10; c++) {
      const dove = path.join(dir, 'Strutture ' + c);
      fs.mkdirSync(dove, { recursive: true });
      for (let i = 0; i < 10; i++) scriviFile(path.join(dove, `ST-${c}-${i} Modello.dwg`), 5 * MB);
    }
  },
  grande(dir) {
    fs.mkdirSync(path.join(dir, 'Modelli'), { recursive: true });
    scriviFile(path.join(dir, 'Modelli', 'Modello federato.ifc'), 250 * MB);
    for (let i = 0; i < 5; i++) scriviFile(path.join(dir, 'Modelli', `Nota ${i}.pdf`), 50 * 1024);
  },
  // un file da 1 GB: la memoria deve restare la stessa del file da 250 MB (si legge a pezzi)
  enorme(dir) {
    fs.mkdirSync(path.join(dir, 'Modelli'), { recursive: true });
    scriviFile(path.join(dir, 'Modelli', 'Rilievo nuvola di punti.e57'), 1024 * MB);
  },
  // 300 file piccoli: da usare con --latenza, per vedere quanto conta portarne piu' insieme
  rete(dir) {
    for (let c = 0; c < 15; c++) {
      const dove = path.join(dir, 'Cartella ' + c);
      fs.mkdirSync(dove, { recursive: true });
      for (let i = 0; i < 20; i++) scriviFile(path.join(dove, `DOC-${c}-${i}.pdf`), 20 * 1024);
    }
  },
  // 20.000 file minuscoli: cosa succede a elenco, registro e memoria quando i file sono tanti
  tanti(dir) {
    for (let c = 0; c < 100; c++) {
      const dove = path.join(dir, 'Lotto ' + String(c % 10), 'Cartella ' + String(c).padStart(3, '0'));
      fs.mkdirSync(dove, { recursive: true });
      for (let i = 0; i < 200; i++) scriviFile(path.join(dove, `F-${c}-${i}.txt`), 1024);
    }
  },
  profondo(dir) {
    for (let r = 0; r < 20; r++) {
      let dove = path.join(dir, 'Ramo ' + r);
      for (let l = 0; l < 20; l++) {
        dove = path.join(dove, 'L' + l);
        fs.mkdirSync(dove, { recursive: true });
        scriviFile(path.join(dove, `Doc ${r}-${l}.pdf`), 8 * 1024);
      }
    }
  },
};
// Senza --scenario: i quattro di base. "rete" e "tanti" si chiedono per nome (durano di piu').
const scelti = valori('--scenario').length ? valori('--scenario') : ['piccoli', 'medi', 'grande', 'profondo'];
for (const s of scelti) if (!SCENARI[s]) { console.error('scenario sconosciuto: ' + s + ' (validi: ' + Object.keys(SCENARI).join(', ') + ')'); process.exit(2); }

// ── Viewpoint finto in un processo a parte ───────────────────────────────
fs.rmSync(BASE, { recursive: true, force: true });
fs.mkdirSync(BASE, { recursive: true });
const finto = spawn(process.execPath, [path.join(QUI, 'viewpoint-finto.mjs'), '--porta', String(porta), '--dati', path.join(BASE, 'viewpoint'), '--leggero',
  '--ritardo', valore('--ritardo', '0'), '--latenza', valore('--latenza', '0'), ...(valore('--guasti') ? ['--guasti', valore('--guasti')] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => {
  finto.stdout.on('data', (c) => { if (String(c).includes('in ascolto')) ok(); });
  finto.on('exit', (codice) => no(new Error('il Viewpoint finto non parte (uscita ' + codice + '): porta ' + porta + ' occupata?')));
});
const chiudi = () => { finto.kill(); if (!argomenti.includes('--tieni')) fs.rmSync(BASE, { recursive: true, force: true }); };
process.on('SIGINT', () => { chiudi(); process.exit(130); });

const indirizzo = 'http://127.0.0.1:' + porta;
Object.assign(process.env, {
  VFP_STS_URL: indirizzo + '/STS', VFP_API_BASE: indirizzo, VFP_ACCESSO: 'sts', VFP_USERNAME: 'prova', VFP_PASSWORD: 'prova',
  DATA_DIR: path.join(BASE, 'ponte'), LOG_SILENZIOSO: '1',
});
if (valore('--paralleli')) process.env.TRAVASO_PARALLELI = valore('--paralleli');
const vfp = await import(pathToFileURL(path.join(QUI, '..', 'src', 'trimble', 'vfp.js')).href);
const { travasa } = await import(pathToFileURL(path.join(QUI, '..', 'src', 'travaso.js')).href);
const progetto = (await (await fetch(indirizzo + '/stato.json')).json()).progetti[0];

/**
 * Esegue `lavoro` misurando durata, picco di memoria del processo e blocco piu' lungo del
 * ciclo degli eventi (quanto a lungo il server non avrebbe potuto rispondere a nessuno).
 */
async function misura(lavoro) {
  let picco = process.memoryUsage().rss;
  let blocco = 0;
  let ultimo = performance.now();
  const sonda = setInterval(() => {
    const ora = performance.now();
    blocco = Math.max(blocco, ora - ultimo - 20);
    ultimo = ora;
    picco = Math.max(picco, process.memoryUsage().rss);
  }, 20);
  const inizio = performance.now();
  let esito;
  let errore = null;
  try { esito = await lavoro(() => { picco = Math.max(picco, process.memoryUsage().rss); }); } catch (e) { errore = e.message; }
  clearInterval(sonda);
  // Se il lavoro non ha mai ceduto il controllo la sonda non e' mai scattata: il blocco e' tutto il tratto finale.
  blocco = Math.max(blocco, performance.now() - ultimo - 20);
  return { secondi: (performance.now() - inizio) / 1000, piccoMB: picco / MB, bloccoMs: blocco, esito, errore };
}

const risultati = [];
for (const nome of scelti) {
  const dir = path.join(BASE, nome);
  fs.mkdirSync(dir, { recursive: true });
  process.stdout.write(`\n── ${nome}: creo i file… `);
  SCENARI[nome](dir);
  let file = 0;
  let byte = 0;
  const conta = (d) => { for (const v of fs.readdirSync(d, { withFileTypes: true })) { if (v.isDirectory()) conta(path.join(d, v.name)); else { file++; byte += fs.statSync(path.join(d, v.name)).size; } } };
  conta(dir);
  console.log(`${file} file, ${(byte / MB).toFixed(0)} MB`);

  const base = { sorgente: dir, tipo: 'progetto', id: progetto.Id, sotto: 'Carico ' + nome, vfp };
  const giri = {};
  for (const [giro, extra] of [['anteprima', { prova: true }], ['travaso', {}], ['secondo', {}]]) {
    if (global.gc) global.gc();
    const m = await misura((tocca) => travasa({ ...base, ...extra, avanzamento: tocca }));
    const c = m.esito?.conteggi || {};
    giri[giro] = { ...m, esito: undefined, conteggi: c, errori: (m.esito?.righe || []).filter((r) => r.esito === 'errore').slice(0, 3).map((r) => r.dettaglio) };
    console.log(`   ${giro.padEnd(10)} ${m.secondi.toFixed(1).padStart(7)} s   memoria ${m.piccoMB.toFixed(0).padStart(5)} MB   blocco più lungo ${m.bloccoMs.toFixed(0).padStart(6)} ms   ${m.errore ? 'ERRORE: ' + m.errore : JSON.stringify(c)}`);
    if (giri[giro].errori.length) console.log('              es. ' + giri[giro].errori[0]);
  }
  const t = giri.travaso;
  risultati.push({ scenario: nome, file, MB: +(byte / MB).toFixed(0), filePerSecondo: +(file / t.secondi).toFixed(1), MBPerSecondo: +(byte / MB / t.secondi).toFixed(1), giri });
  if (!argomenti.includes('--tieni')) fs.rmSync(dir, { recursive: true, force: true });   // subito: lo scenario dopo ha bisogno dello spazio
}

console.log('\nScenario     file     MB   file/s   MB/s   travaso   memoria   blocco   non riusciti');
for (const r of risultati) {
  const t = r.giri.travaso;
  console.log(`${r.scenario.padEnd(10)} ${String(r.file).padStart(6)} ${String(r.MB).padStart(6)} ${String(r.filePerSecondo).padStart(8)} ${String(r.MBPerSecondo).padStart(6)} ${(t.secondi.toFixed(1) + ' s').padStart(9)} ${(t.piccoMB.toFixed(0) + ' MB').padStart(9)} ${(t.bloccoMs.toFixed(0) + ' ms').padStart(8)} ${String(t.conteggi.errore || 0).padStart(8)}`);
}
const dove = path.join(os.tmpdir(), 'ponte-trimble-carico-' + (valore('--nome', 'ultimo')) + '.json');
fs.writeFileSync(dove, JSON.stringify(risultati, null, 2));
console.log('\nMisure salvate in ' + dove);
chiudi();
process.exit(0);
