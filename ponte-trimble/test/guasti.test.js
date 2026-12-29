// "><(((º> sabusabu <º)))><"
// Cosa puo' andare storto in un trasferimento verso Viewpoint, e cosa deve succedere.
// Ogni test provoca un guasto preciso nel Viewpoint finto (strumenti-prova/viewpoint-finto.mjs,
// opzione `guasti`) o nella cartella di partenza, e controlla due cose: che il trasferimento
// finisca senza perdere ne' raddoppiare documenti, e che chi guarda il rapporto capisca cosa
// e' successo. Nessuna chiamata esce verso Trimble.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';
import { creaEsempi } from '../strumenti-prova/esempi.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-guasti-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;

Object.assign(process.env, {
  COSEDIL_SSO: 'off', DATA_DIR: path.join(TMP, 'ponte'),
  VFP_ACCESSO: 'sts', VFP_USERNAME: 'prova', VFP_PASSWORD: 'prova', VFP_STS_URL: indirizzo + '/STS', VFP_API_BASE: indirizzo,
  VFP_ATTESA_MS: '1', VFP_TENTATIVI: '4',
  // Soglia del caricamento a pezzi abbassata a 1 MB e pezzi da 5 MB (il minimo): cosi' i file a pezzi si provano con pochi MB.
  VFP_MULTIPART_MB: '1', VFP_PARTE_MB: '5',
});
const vfp = await import('../src/trimble/vfp.js');
const { travasa } = await import('../src/travaso.js');
const { CONFIG } = await import('../src/config.js');

test.after(() => {
  finto.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

// ── aiuti ─────────────────────────────────────────────────────────────────
let giro = 0;
/** Una cartella di partenza nuova e una destinazione nuova sotto il primo progetto: ogni test parte pulito. */
function nuovaProva(crea = creaEsempi) {
  const nome = 'prova-' + (++giro);
  const sorgente = path.join(TMP, nome);
  const file = crea(sorgente);
  return { sorgente, file, base: { sorgente, tipo: 'progetto', id: finto.stato.progetti[0].Id, sotto: nome, vfp } };
}
/** I documenti finiti nella destinazione `sotto` (risalendo le cartelle fino a lei). */
function documentiSotto(sotto) {
  const cartelle = new Set(finto.stato.cartelle.filter((c) => c.Name === sotto).map((c) => c.Id));
  for (let cresciuto = true; cresciuto;) {
    cresciuto = false;
    for (const c of finto.stato.cartelle) if (cartelle.has(c.ParentId) && !cartelle.has(c.Id)) { cartelle.add(c.Id); cresciuto = true; }
  }
  return finto.stato.documenti.filter((d) => cartelle.has(d.ParentId));
}
const fileDi = (docs) => docs.flatMap((d) => d.revisioni.flatMap((r) => r.file));
/** Imposta i guasti per la durata di `fn`, poi li toglie e azzera i contatori. */
async function conGuasti(guasti, fn) {
  Object.assign(finto.guasti, guasti);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(finto.guasti)) delete finto.guasti[k];
    for (const k of Object.keys(finto.provocati)) delete finto.provocati[k];
  }
}

// ── il servizio ha problemi ───────────────────────────────────────────────
test('errori passeggeri del servizio (500, 429, rete che cade): si riprova da soli, nessun documento perso o doppio', async () => {
  const { file, base } = nuovaProva();
  const esito = await conGuasti({ ogni500: 5, ogni429: 7, putRotti: 3, putCaduti: 4 }, async () => {
    // Un file alla volta. Con guasti cosi' fitti e piu' file insieme, il modo in cui i guasti si
    // dividono fra i file cambia a ogni esecuzione: circa una volta su quattro un file li prendeva
    // tutti e quattro di fila e risultava «non riuscito» (comportamento giusto: il giro dopo lo
    // completa). Qui si vuole una prova che dia sempre lo stesso risultato.
    const r = await travasa({ ...base, paralleli: 1 });
    assert.ok(finto.provocati.ogni500 >= 2 && finto.provocati.ogni429 >= 1 && finto.provocati.putRotti >= 1 && finto.provocati.putCaduti >= 1,
      'i guasti devono essere successi davvero: ' + JSON.stringify(finto.provocati));
    return r;
  });
  assert.deepEqual(esito.conteggi, { creato: file.length });
  const docs = documentiSotto(base.sotto);
  assert.equal(docs.length, file.length);                                       // niente doppioni
  assert.ok(docs.every((d) => d.revisioni.length === 1 && d.revisioni[0].file.length === 1),
    'ogni documento ha una revisione con un file: ' + JSON.stringify(docs.map((d) => d.revisioni.map((r) => r.file.length))));
});

test('servizio giu\' per troppo tempo: il file risulta non riuscito con un messaggio chiaro, il giro dopo lo completa', async () => {
  const { file, base } = nuovaProva();
  const primo = await conGuasti({ ogni500: 1 }, () => travasa(base));          // ogni chiamata fallisce
  assert.deepEqual(primo.conteggi, { errore: file.length });
  assert.match(primo.righe[0].dettaglio, /HTTP 500/);
  const secondo = await travasa(base);                                          // il servizio e' tornato
  assert.deepEqual(secondo.conteggi, { creato: file.length });
  assert.equal(documentiSotto(base.sotto).length, file.length);
});

test('token scaduto a meta\' trasferimento: un solo nuovo accesso, anche con piu\' file insieme', async () => {
  const { file, base } = nuovaProva();
  const accessiPrima = finto.stato.richieste;
  let accessi = 0;
  const conta = (req) => { if (req.url === '/STS') accessi++; };
  finto.server.on('request', conta);
  try {
    // i contatori dei guasti si azzerano all'uscita di conGuasti: si leggono dentro
    const { esito, scadenze } = await conGuasti({ scadeToken: 25 }, async () => ({ esito: await travasa({ ...base, paralleli: 4 }), scadenze: finto.provocati.scadeToken }));
    assert.deepEqual(esito.conteggi, { creato: file.length });
    assert.ok(scadenze >= 1, 'il token deve essere scaduto almeno una volta');
    // un accesso per ogni scadenza, non uno per ogni file che l'ha incontrata
    assert.ok(accessi <= scadenze + 1, `accessi: ${accessi}, scadenze: ${scadenze}`);
  } finally {
    finto.server.off('request', conta);
  }
  assert.ok(finto.stato.richieste > accessiPrima);
});

test('qualcun altro modifica il documento nello stesso momento (412): si rilegge e si riprova', async () => {
  const { file, base } = nuovaProva();
  await travasa(base);
  for (const f of file.slice(0, 3)) fs.appendFileSync(path.join(base.sorgente, f), '\nmodificato');
  const esito = await conGuasti({ ogni412: 2 }, async () => {
    // Un file alla volta, come nella prova dei guasti passeggeri qui sopra: con piu' file insieme l'alternanza
    // «una modifica si' e una no» puo' toccare sempre allo stesso file (con Node 24 succede a ogni giro).
    const r = await travasa({ ...base, paralleli: 1 });
    assert.ok(finto.provocati.ogni412 >= 1);
    return r;
  });
  assert.deepEqual(esito.conteggi, { revisionato: 3, uguale: file.length - 3 });
});

test('il servizio risponde con molta lentezza: la richiesta si chiude per tempo e il file si riprova', async () => {
  const { file, base } = nuovaProva();
  const prima = CONFIG.vfp.timeoutMs;
  CONFIG.vfp.timeoutMs = 300;
  try {
    const esito = await conGuasti({ ogniLento: 6, lentoMs: 1500 }, () => travasa(base));
    assert.deepEqual(esito.conteggi, { creato: file.length });
  } finally {
    CONFIG.vfp.timeoutMs = prima;
  }
});

// ── la cartella di partenza ha problemi ───────────────────────────────────
test('nomi difficili: stesso nome con estensioni diverse, nomi lunghissimi, accenti, file vuoti, file nascosti di sistema', async () => {
  const { base } = nuovaProva((dir) => {
    fs.mkdirSync(path.join(dir, 'Tavole'), { recursive: true });
    const lungo = 'Relazione tecnica illustrativa del progetto esecutivo delle opere strutturali del viadotto sul torrente, lotto 2';
    const voci = {
      'Tavole/ST-010 Fondazioni.pdf': 'pdf', 'Tavole/ST-010 Fondazioni.dwg': 'dwg',           // stesso nome, estensione diversa
      [`Tavole/${lungo} versione A.pdf`]: 'a', [`Tavole/${lungo} versione B.pdf`]: 'b',        // uguali nei primi 100 caratteri
      'Tavole/Perizia è à ò – “citazioni”.pdf': 'accenti',
      'Tavole/Vuoto.pdf': '',                                                                 // 0 byte
      'Tavole/Thumbs.db': 'sistema', 'Tavole/~$Bozza.docx': 'blocco di Word',                  // da non portare
    };
    for (const [nome, testo] of Object.entries(voci)) fs.writeFileSync(path.join(dir, nome), testo);
    return Object.keys(voci);
  });
  const esito = await travasa(base);
  assert.deepEqual(esito.conteggi, { creato: 5, ignorato: 1 });
  const nomi = documentiSotto(base.sotto).map((d) => d.Name);
  assert.equal(new Set(nomi.map((n) => n.toLowerCase())).size, 5, 'cinque documenti distinti: ' + nomi.join(' | '));
  assert.ok(nomi.every((n) => n.length <= 100), 'nessun titolo oltre i 100 caratteri');
  assert.ok(nomi.includes('ST-010 Fondazioni.pdf') && nomi.includes('ST-010 Fondazioni.dwg'), 'omonimi distinti con l\'estensione: ' + nomi.join(' | '));
  assert.ok(nomi.includes('Perizia è à ò – “citazioni”'));
  assert.equal(esito.righe.find((r) => r.esito === 'ignorato').dettaglio, 'file vuoto (0 byte)');

  // secondo giro: i titoli restano quelli assegnati, niente ripetuto
  assert.deepEqual((await travasa(base)).conteggi, { uguale: 5, ignorato: 1 });
});

test('un file aperto in un altro programma o sparito: il rapporto lo dice, gli altri passano', async () => {
  const { file, base } = nuovaProva();
  const sparito = path.join(base.sorgente, file[0]);
  let primo = true;
  const esito = await travasa({
    ...base,
    // il file sparisce fra l'elenco e la lettura (qualcuno lo sposta mentre il trasferimento gira)
    inizio: () => { if (primo) { fs.rmSync(sparito); primo = false; } },
  });
  assert.equal(esito.conteggi.errore, 1);
  assert.equal(esito.conteggi.creato, file.length - 1);
  assert.match(esito.righe.find((r) => r.esito === 'errore').dettaglio, /non c'è più/);
});

test('registro rovinato (PC spento mentre lo scriveva): messo da parte, e i documenti gia\' in Viewpoint non si raddoppiano', async () => {
  const { file, base } = nuovaProva();
  await travasa(base);
  const registro = path.join(base.sorgente, 'travaso-stato.json');
  fs.writeFileSync(registro, '{"destinazione": "progetto:');                     // tagliato a meta'
  const esito = await travasa(base);
  assert.deepEqual(esito.conteggi, { identico: file.length });                  // riconosciuti in Viewpoint, non ricaricati
  assert.ok(fs.existsSync(registro + '.rovinato'));
  assert.equal(fileDi(documentiSotto(base.sotto)).length, file.length);
  assert.deepEqual((await travasa(base)).conteggi, { uguale: file.length });    // e ora il registro c'e' di nuovo
});

test('registro perso del tutto: stesso risultato, nessun doppione', async () => {
  const { file, base } = nuovaProva();
  await travasa(base);
  fs.rmSync(path.join(base.sorgente, 'travaso-stato.json'));
  assert.deepEqual((await travasa(base)).conteggi, { identico: file.length });
  assert.equal(fileDi(documentiSotto(base.sotto)).length, file.length);
});

test('file modificato mentre lo si porta: non viene segnato come fatto, il giro dopo lo ricontrolla', async () => {
  const { file, base } = nuovaProva();
  const bersaglio = file[0];
  const originale = vfp.caricaDocumento;
  const spia = { ...vfp, caricaDocumento: async (p) => {
    const r = await originale(p);
    if (p.percorso.replace(/\\/g, '/').endsWith(bersaglio)) fs.appendFileSync(p.percorso, '\nriga aggiunta mentre si caricava');
    return r;
  } };
  const primo = await travasa({ ...base, vfp: spia });
  assert.match(primo.righe.find((r) => r.file === bersaglio).dettaglio, /modificato durante il trasferimento/);
  const secondo = await travasa(base);
  assert.equal(secondo.righe.find((r) => r.file === bersaglio).esito, 'revisionato');
  assert.equal(secondo.conteggi.uguale, file.length - 1);
});

test('trasferimento fermato a meta\' e ripreso: riparte da dove era, niente doppioni', async () => {
  const { file, base } = nuovaProva();
  let fatti = 0;
  const primo = await travasa({ ...base, paralleli: 1, avanzamento: () => { fatti++; }, fermati: () => fatti >= 3 });
  assert.equal(primo.fermato, true);
  assert.equal(primo.conteggi.creato, 3);
  const secondo = await travasa(base);
  assert.deepEqual(secondo.conteggi, { uguale: 3, creato: file.length - 3 });
  assert.equal(documentiSotto(base.sotto).length, file.length);
});

test('tante sottocartelle nuove insieme: ognuna creata una volta sola anche con piu\' file in parallelo', async () => {
  const { base } = nuovaProva((dir) => {
    const creati = [];
    for (const ramo of ['A', 'B']) for (const foglia of ['1', '2', '3']) {
      fs.mkdirSync(path.join(dir, 'Comune', ramo, foglia), { recursive: true });
      for (let i = 0; i < 3; i++) { fs.writeFileSync(path.join(dir, 'Comune', ramo, foglia, `doc ${i}.pdf`), ramo + foglia + i); creati.push(1); }
    }
    return creati;
  });
  const esito = await travasa({ ...base, paralleli: 8 });
  assert.deepEqual(esito.conteggi, { creato: 18 });
  const nomi = finto.stato.cartelle.filter((c) => ['Comune', 'A', 'B'].includes(c.Name)).map((c) => c.Name).sort();
  // 'Comune' una volta; 'A' e 'B' una volta ciascuna (in questa prova)
  const perGenitore = new Map();
  for (const c of finto.stato.cartelle) perGenitore.set(c.ParentId + '/' + c.Name, (perGenitore.get(c.ParentId + '/' + c.Name) || 0) + 1);
  assert.ok([...perGenitore.values()].every((n) => n === 1), 'nessuna cartella doppia');
  assert.ok(nomi.includes('Comune'));
});

// ── file grandi ───────────────────────────────────────────────────────────
test('file grande: si carica a pezzi, il contenuto arriva identico, un pezzo perso si riprova', async () => {
  const { base } = nuovaProva((dir) => {
    fs.mkdirSync(path.join(dir, 'Modelli'), { recursive: true });
    const dati = crypto.randomBytes(12 * 1024 * 1024 + 123);                     // 12 MB: tre pezzi da 5 MB (l'ultimo piu' corto)
    fs.writeFileSync(path.join(dir, 'Modelli', 'Modello.ifc'), dati);
    return ['Modelli/Modello.ifc'];
  });
  const atteso = crypto.createHash('sha256').update(fs.readFileSync(path.join(base.sorgente, 'Modelli', 'Modello.ifc'))).digest('hex');
  const esito = await conGuasti({ putRotti: 2 }, async () => {
    const r = await travasa(base);
    assert.ok(finto.provocati.putRotti >= 1, 'un pezzo deve essere andato storto');
    return r;
  });
  assert.deepEqual(esito.conteggi, { creato: 1 });
  const [arrivato] = fileDi(documentiSotto(base.sotto));
  assert.equal(arrivato.Size, 12 * 1024 * 1024 + 123);
  assert.equal(arrivato.sha256, atteso);
});

test('file oltre il peso massimo: rifiutato prima di cominciare, con un messaggio chiaro', async () => {
  const { base } = nuovaProva((dir) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'enorme.bin'), Buffer.alloc(2 * 1024 * 1024));
    fs.writeFileSync(path.join(dir, 'piccolo.pdf'), 'ok');
    return ['enorme.bin', 'piccolo.pdf'];
  });
  const prima = CONFIG.vfp.maxFileByte;
  CONFIG.vfp.maxFileByte = 1024 * 1024;
  try {
    const esito = await travasa(base);
    assert.deepEqual(esito.conteggi, { errore: 1, creato: 1 });
    assert.match(esito.righe.find((r) => r.esito === 'errore').dettaglio, /supera il limite/);
    assert.equal(documentiSotto(base.sotto).length, 1);                          // nessun documento vuoto lasciato in giro
  } finally {
    CONFIG.vfp.maxFileByte = prima;
  }
});

// ── permessi ──────────────────────────────────────────────────────────────
test('note e descrizioni troppo lunghe non fanno rifiutare il documento', async () => {
  const cartella = finto.stato.cartelle.find((c) => c.ParentId === finto.stato.progetti[0].Id);
  const esito = await vfp.caricaDocumento({
    cartellaId: cartella.Id, nomeFile: 'Nota.pdf', contenuto: Buffer.from('x'),
    note: 'n'.repeat(300), descrizione: 'd'.repeat(500), revisione: 'r'.repeat(80), titolo: 't'.repeat(150),
  });
  assert.equal(esito.esito, 'creato');
  assert.equal(esito.documento.titolo.length, 100);
});
