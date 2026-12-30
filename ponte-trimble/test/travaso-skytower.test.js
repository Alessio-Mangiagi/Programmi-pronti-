// "><(((º> sabusabu <º)))><"
// Trasferimento di cartelle verso SkyTower (src/destinazioni/skytower.js), contro lo SkyTower
// finto di strumenti-prova/: stesse prove del trasferimento verso Viewpoint (albero ricreato,
// secondo giro fermo, revisioni, registro perso, guasti), piu' cio' che e' proprio di SkyTower
// (commessa al posto del progetto, documento riconosciuto dal titolo, limite di peso, utente).
// Le rotte vere di SkyTower sono provate a parte, in skytower/apps/api/tests/test_api_suite.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaSkyTowerFinto } from '../strumenti-prova/skytower-finto.mjs';
import { creaEsempi, modificaEsempio } from '../strumenti-prova/esempi.mjs';

const TOKEN = 'token-di-prova-travaso';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-skytower-'));
const finto = creaSkyTowerFinto({ token: TOKEN });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));

// Ricevute le chiamate, si ricordano gli header dell'utente: SkyTower deve sapere per chi lavora.
const utenti = [];
finto.server.on('request', (req) => { if (req.url.startsWith('/suite/')) utenti.push(req.headers['x-suite-utente'] || null); });

Object.assign(process.env, {
  // fissato qui: altrimenti il test leggerebbe il limite dal .env di chi lo lancia, con esiti diversi in CI
  SKYTOWER_MAX_FILE_MB: '200',
  COSEDIL_SSO: 'off', DATA_DIR: path.join(TMP, 'ponte'), TRAVASO_RADICE: path.join(TMP, 'archivio'),
  SUITE_URL_SKYTOWER: 'http://127.0.0.1:' + finto.server.address().port, SUITE_TOKEN: TOKEN, SKYTOWER_PROVA: '1',
  VFP_ATTESA_MS: '1', VFP_ACCESSO: 'sts', VFP_USERNAME: '', VFP_PASSWORD: '',
});
fs.mkdirSync(path.join(TMP, 'archivio'));

const { travasa } = await import('../src/travaso.js');
const skytower = await import('../src/destinazioni/skytower.js');
const { CONFIG } = await import('../src/config.js');
const { app } = await import('../server.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(() => {
  server.close();
  finto.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

const COMMESSA = 'C-2024-015';
let giro = 0;
function nuovaProva() {
  const nome = 'prova-' + (++giro);
  const sorgente = path.join(TMP, nome);
  const file = creaEsempi(sorgente);
  return { file, base: { sorgente, sistema: 'skytower', tipo: 'progetto', id: COMMESSA, sotto: nome, destinazione: skytower.conUtente({ utente: 'mrossi' }) } };
}
/** Le cartelle dalla radice della commessa, per nome: "prova-1/Strutture" */
function percorsoDi(id) {
  const c = finto.stato.cartelle.find((x) => x.id === id);
  return c ? [...percorsoDi(c.parent_id), c.name] : [];
}
const documentiSotto = (sotto) => finto.stato.documenti.filter((d) => percorsoDi(d.cartella)[0] === sotto);

test('primo trasferimento: l\'albero si ricrea sotto la commessa, ogni file un documento a nome dell\'utente', async () => {
  const { file, base } = nuovaProva();
  utenti.length = 0;
  const { conteggi } = await travasa(base);
  assert.deepEqual(conteggi, { creato: file.length });
  const dove = documentiSotto(base.sotto).map((d) => [...percorsoDi(d.cartella), d.title].join('/')).sort((a, b) => a.localeCompare(b, 'it'));
  assert.deepEqual(dove, file.map((f) => base.sotto + '/' + f.replace(/\.[^.]+$/, '')));
  // il nome del file in SkyTower e' il codice a norma; quello originale resta nella revisione
  assert.ok(documentiSotto(base.sotto).every((d) => d.identifier.startsWith(COMMESSA) && d.revisioni[0].originale));
  assert.ok(utenti.length > 0 && utenti.every((u) => u === 'mrossi'), 'ogni chiamata porta l\'utente');
  // il registro di SkyTower e' separato da quello di Viewpoint
  assert.ok(fs.existsSync(path.join(base.sorgente, 'travaso-stato-skytower.json')));
  assert.ok(!fs.existsSync(path.join(base.sorgente, 'travaso-stato.json')));
});

test('secondo giro fermo; file cambiato = revisione successiva dello stesso documento', async () => {
  const { file, base } = nuovaProva();
  await travasa(base);
  assert.deepEqual((await travasa(base)).conteggi, { uguale: file.length });
  modificaEsempio(base.sorgente, 'Strutture/ST-010 Fondazioni.dwg', 'emissione B');
  const { conteggi } = await travasa(base);
  assert.deepEqual(conteggi, { uguale: file.length - 1, revisionato: 1 });
  const fondazioni = documentiSotto(base.sotto).find((d) => d.title === 'ST-010 Fondazioni');
  assert.deepEqual(fondazioni.revisioni.map((r) => r.codice), ['P01', 'P02']);
  assert.equal(documentiSotto(base.sotto).length, file.length);
});

test('registro perso: i documenti gia\' in SkyTower si riconoscono dal titolo e dal peso, niente doppioni', async () => {
  const { file, base } = nuovaProva();
  await travasa(base);
  fs.rmSync(path.join(base.sorgente, 'travaso-stato-skytower.json'));
  assert.deepEqual((await travasa(base)).conteggi, { identico: file.length });
  assert.equal(documentiSotto(base.sotto).length, file.length);
  assert.ok(documentiSotto(base.sotto).every((d) => d.revisioni.length === 1));
});

test('guasti passeggeri di SkyTower: si riprova, e un caricamento la cui risposta si perde non diventa un doppione', async () => {
  const { file, base } = nuovaProva();
  Object.assign(finto.guasti, { ogni500: 6, putRotti: 3, rispostaPersa: 4 });
  try {
    // un file alla volta: con guasti cosi' fitti, file in parallelo si dividono i guasti in modo
    // diverso a ogni esecuzione e ogni tanto uno esaurisce i tentativi. Qui si vuole una prova ripetibile.
    const { conteggi } = await travasa({ ...base, paralleli: 1 });
    assert.deepEqual(conteggi, { creato: file.length });
    assert.ok(finto.provocati.ogni500 >= 1 && finto.provocati.putRotti >= 1 && finto.provocati.rispostaPersa >= 1,
      'i guasti devono essere successi: ' + JSON.stringify(finto.provocati));
  } finally {
    for (const k of Object.keys(finto.guasti)) delete finto.guasti[k];
  }
  assert.equal(documentiSotto(base.sotto).length, file.length);
  assert.ok(documentiSotto(base.sotto).every((d) => d.revisioni.length === 1));
});

test('risposta persa a ogni caricamento (salvato, ma risposta 500): nessun documento ne\' revisione doppia', async () => {
  const { file, base } = nuovaProva();
  Object.assign(finto.guasti, { rispostaPersa: 1 });
  try {
    assert.deepEqual((await travasa(base)).conteggi, { creato: file.length });
    modificaEsempio(base.sorgente, 'Strutture/ST-010 Fondazioni.dwg', 'emissione B');
    assert.deepEqual((await travasa(base)).conteggi, { uguale: file.length - 1, revisionato: 1 });
  } finally {
    for (const k of Object.keys(finto.guasti)) delete finto.guasti[k];
  }
  assert.equal(documentiSotto(base.sotto).length, file.length);
  const fondazioni = documentiSotto(base.sotto).find((d) => d.title === 'ST-010 Fondazioni');
  assert.deepEqual(fondazioni.revisioni.map((r) => r.codice), ['P01', 'P02']);
});

test('limite di peso di SkyTower: il file grande si ferma prima di partire, gli altri passano', async () => {
  const { file, base } = nuovaProva();
  const prima = CONFIG.skytower.maxFileByte;
  CONFIG.skytower.maxFileByte = 60;                                         // i file di esempio sono di qualche decina di byte
  try {
    const { righe } = await travasa(base);
    const troppo = righe.filter((r) => r.esito === 'errore');
    assert.ok(troppo.length >= 1 && troppo.length < file.length);
    assert.match(troppo[0].dettaglio, /supera il limite di caricamento verso SkyTower/);
  } finally {
    CONFIG.skytower.maxFileByte = prima;
  }
});

test('commessa inesistente o SkyTower spenta: errore leggibile su ogni file, niente si blocca', async () => {
  const { file, base } = nuovaProva();
  const { conteggi, righe } = await travasa({ ...base, id: 'NON-ESISTE' });
  assert.deepEqual(conteggi, { errore: file.length });
  assert.match(righe[0].dettaglio, /Nessun progetto SkyTower collegato alla commessa NON-ESISTE/);
});

test('pagina Trasferimento con SkyTower: stato, scelta della commessa e delle cartelle, anteprima, avvio', async () => {
  const leggi = async (p) => (await fetch(base + p)).json();
  const manda = (p, corpo) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const quanti = creaEsempi(path.join(TMP, 'archivio', 'Commessa A')).length;

  const stato = await leggi('/api/travaso/stato');
  assert.equal(stato.pronto, true);
  const sky = stato.sistemi.find((s) => s.id === 'skytower');
  assert.deepEqual([sky.pronto, sky.prova], [true, true]);
  assert.equal(stato.sistemi.find((s) => s.id === 'vfp').pronto, false);  // Viewpoint senza credenziali: l'altra si usa lo stesso

  const commesse = await leggi('/api/travaso/cartelle?sistema=skytower');
  assert.deepEqual(commesse.voci.map((v) => v.id), ['C-2024-015', 'C-2026-021']);
  assert.equal(commesse.voci[0].tipo, 'progetto');
  const corpo = { sistema: 'skytower', sorgente: 'Commessa A', tipo: 'progetto', id: 'C-2026-021', sotto: 'Archivio DMS' };
  const ante = await (await manda('/api/travaso/anteprima', corpo)).json();
  assert.deepEqual([ante.nuovi, ante.maxFileMB], [quanti, 200]);
  assert.equal((await manda('/api/travaso/anteprima', { ...corpo, id: 'a|b' })).status, 400);   // id fatto male
  assert.equal((await manda('/api/travaso/anteprima', { ...corpo, sistema: 'boh' })).status, 400);
  assert.equal((await manda('/api/travaso/anteprima', { ...corpo, sistema: 'vfp', id: '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90' })).status, 503);

  let lavoro = (await (await manda('/api/travaso/avvia', corpo)).json()).lavoro;
  for (let i = 0; i < 100 && lavoro.stato === 'in_corso'; i++) {
    await new Promise((ok) => setTimeout(ok, 50));
    lavoro = (await leggi('/api/travaso/stato')).lavoro;
  }
  assert.deepEqual([lavoro.stato, lavoro.conteggi, lavoro.destinazione.sistema], ['finito', { creato: quanti }, 'skytower']);

  // le cartelle create si vedono scendendo dalla commessa, con id che la pagina rimanda com'e'
  const radici = await leggi('/api/travaso/cartelle?sistema=skytower&tipo=progetto&id=C-2026-021');
  const archivio = radici.voci.find((v) => v.nome === 'Archivio DMS');
  assert.ok(archivio && archivio.id.startsWith('C-2026-021|') && archivio.destinazione);
  const dentro = await leggi('/api/travaso/cartelle?sistema=skytower&tipo=cartella&id=' + encodeURIComponent(archivio.id));
  assert.ok(dentro.voci.some((v) => v.nome === 'Strutture'));
  assert.equal((await leggi('/api/travaso/sorgente?percorso=Commessa%20A&sistema=skytower')).giaTravasata.file, quanti);
  assert.equal((await leggi('/api/travaso/sorgente?percorso=Commessa%20A&sistema=vfp')).giaTravasata, null);
});
