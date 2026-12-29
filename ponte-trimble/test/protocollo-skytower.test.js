// "><(((º> sabusabu <º)))><"
// Protocollo automatico verso SkyTower (src/protocollo.js, richiesta del 28/12/2026). DMS finto (nessun
// SQL Server), Viewpoint finto (da li' l'elenco delle commesse) e SkyTower finto di strumenti-prova/.
// Si verifica che:
//  - la destinazione scelta dalla pagina si salvi con chi l'ha scelta e valga per i giri;
//  - in prova i progetti SkyTower che mancano siano solo segnati «da creare», senza toccare SkyTower;
//  - nel giro vero il Ponte crei il progetto della commessa (nome del progetto Viewpoint) e porti ogni
//    file in 04_Segreteria/Protocollo Entrata|Uscita/«numero - oggetto»/, con un registro suo;
//  - il secondo giro non crei di nuovo i progetti e non ricarichi i file;
//  - un progetto che SkyTower non lascia creare (utente non admin) fermi solo quella commessa.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';
import { creaSkyTowerFinto } from '../strumenti-prova/skytower-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-protocollo-sky-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;
const TOKEN = 'token-di-prova-protocollo-sky';
const sky = creaSkyTowerFinto({ token: TOKEN });
await new Promise((ok) => sky.server.listen(0, '127.0.0.1', ok));

const DMS = path.join(TMP, 'archivio-dms');
process.env.COSEDIL_SSO = 'off';
process.env.VFP_ATTESA_MS = '1';
process.env.DATA_DIR = path.join(TMP, 'ponte');
process.env.VFP_ACCESSO = 'sts';
process.env.VFP_USERNAME = 'prova';
process.env.VFP_PASSWORD = 'prova';
process.env.VFP_STS_URL = indirizzo + '/STS';
process.env.VFP_API_BASE = indirizzo;
process.env.SUITE_URL_SKYTOWER = 'http://127.0.0.1:' + sky.server.address().port;
process.env.SUITE_TOKEN = TOKEN;
process.env.SKYTOWER_PROVA = '1';
process.env.TRAVASO_RADICE = '';
process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_PROVA';
process.env.TRAVASO_SQL_RADICI = DMS;
process.env.TRAVASO_SQL_BASE = DMS;
process.env.PROTOCOLLO_AUTOMATICO = '0';
process.env.PROTOCOLLO_DATABASE = '';
process.env.PROTOCOLLO_DESTINAZIONE = '';
process.env.PROTOCOLLO_VERIFICA_MS = '20';

// Progetti Viewpoint: le commesse del giro (anche verso SkyTower).
const sede = finto.stato.sedi[0];
const nuovoProgetto = (Name) => {
  const p = { Id: crypto.randomUUID(), Name, sedeId: sede.Id };
  finto.stato.progetti.push(p);
  return p;
};
nuovoProgetto('177-125_ANAS - CT 13_22');
nuovoProgetto('195-137-4 - Morello 3');

fs.mkdirSync(DMS, { recursive: true });
const file = (nome, testo) => { fs.writeFileSync(path.join(DMS, nome), testo); return nome; };
const RIGHE = [
  { File: file('0000294173_0004) LT261221-Trasm contratto.pdf', 'lettera'), Direzione: 'Protocollo Entrata', Protocollo: '8233-26 - Trasm contratto CASTALDO SPA', Commessa: '177-125' },
  { File: file('0000294173_0002) LT261221-ALLEGATI 1.zip', 'allegato'), Direzione: 'Protocollo Entrata', Protocollo: '8233-26 - Trasm contratto CASTALDO SPA', Commessa: '177-125' },
  { File: file('0000294152_0002) LT261221-Com Fermo.pdf', 'uscita'), Direzione: 'Protocollo Uscita', Protocollo: '6267-26 - Com Fermo Produttivo', Commessa: '195-137_4' },
];
function databaseFinto(testo) {
  if (/COUNT\(DISTINCT/.test(testo)) return Object.assign([{ Commessa: '177-125', Protocolli: 1 }, { Commessa: '195-137_4', Protocolli: 1 }], { colonne: ['Commessa', 'Protocolli'] });
  if (/AS Direzione/.test(testo)) return Object.assign(RIGHE.map((r) => ({ ...r })), { colonne: Object.keys(RIGHE[0]) });
  return [];
}

const sql = await import('../src/sorgenti/sql.js');
sql._usaEsecutore(databaseFinto);
const vfp = await import('../src/trimble/vfp.js');
const protocollo = await import('../src/protocollo.js');
const { conUtente } = await import('../src/destinazioni/skytower.js');
const CHI = { utente: 'a.rossi', nome: 'Anna Rossi', email: 'anna.rossi@esempio.it' };

test.after(() => {
  sql._usaEsecutore(null);
  finto.server.close();
  sky.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

/** Il percorso di una cartella del SkyTower finto, dalla radice della commessa. */
function percorso(cartellaId) {
  const nomi = [];
  for (let c = sky.stato.cartelle.find((x) => x.id === cartellaId); c; c = sky.stato.cartelle.find((x) => x.id === c.parent_id)) nomi.unshift(c.name);
  return nomi.join('/');
}
const commessa = (codice) => sky.stato.commesse.find((c) => c.codice === codice);

test('destinazione: predefinita Viewpoint, la scelta della pagina si salva con chi l\'ha fatta', () => {
  assert.equal(protocollo.destinazioneProtocollo().sistema, 'vfp');
  assert.throws(() => protocollo.scegliDestinazioneProtocollo('dropbox', CHI), /sconosciuta/);
  protocollo.scegliDestinazioneProtocollo('skytower', CHI);
  const d = protocollo.destinazioneProtocollo();
  assert.equal(d.sistema, 'skytower');
  assert.deepEqual(d.chi, CHI);
  assert.equal(protocollo.statoProtocollo().destinazione, 'skytower');
  assert.equal(protocollo.statoProtocollo().destinazioneUtente, CHI.email);
});

test('prova verso SkyTower: i progetti che mancano sono «da creare», SkyTower non viene toccato', async () => {
  const prima = sky.stato.commesse.length;
  const g = await protocollo.eseguiProtocollo({ vfp, prova: true, skytower: conUtente(CHI) });
  assert.equal(g.stato, 'finito', g.errore);
  assert.equal(g.destinazione, 'skytower');
  assert.deepEqual(g.progetti.map((p) => [p.codice, p.daCreare, p.id]).sort(),
    [['177-125', true, 'skytower-177-125'], ['195-137-4', true, 'skytower-195-137-4']]);
  assert.equal(g.conteggi.da_fare, 3);
  assert.equal(sky.stato.commesse.length, prima, 'nessun progetto creato in prova');
  assert.equal(sky.stato.cartelle.length, 0);
  assert.equal(sky.stato.ultimoChiama.email, CHI.email, 'le chiamate girano a nome di chi ha scelto');
});

test('giro vero verso SkyTower: progetti creati col nome di Viewpoint, file nella cartella del protocollo', async () => {
  // senza client esplicito vale l'utente salvato con la destinazione
  const g = await protocollo.eseguiProtocollo({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  assert.deepEqual(g.progetti.map((p) => p.errore), [null, null]);
  assert.ok(g.progetti.every((p) => p.creato));
  assert.equal(commessa('177-125').nome, '177-125_ANAS - CT 13_22');
  assert.equal(commessa('195-137-4').nome, '195-137-4 - Morello 3');
  const dove = Object.fromEntries(sky.stato.documenti.map((d) => [d.title, [percorso(d.cartella), d.progetto]]));
  assert.deepEqual(dove['0000294173_0004) LT261221-Trasm contratto'],
    ['04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA', commessa('177-125').id]);
  assert.deepEqual(dove['0000294173_0002) LT261221-ALLEGATI 1'],
    ['04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA', commessa('177-125').id]);
  assert.deepEqual(dove['0000294152_0002) LT261221-Com Fermo'],
    ['04_Segreteria/Protocollo Uscita/6267-26 - Com Fermo Produttivo', commessa('195-137-4').id]);
  // registro e rapporto per commessa, separati da quelli di Viewpoint
  const cartella = path.join(process.env.DATA_DIR, 'protocollo');
  assert.ok(fs.existsSync(path.join(cartella, 'skytower-177-125.json')));
  assert.ok(fs.existsSync(path.join(cartella, 'skytower-195-137-4-rapporto.csv')));
});

test('secondo giro verso SkyTower: nessun progetto ricreato, nessun file ricaricato', async () => {
  const commesse = sky.stato.commesse.length;
  const revisioni = sky.stato.documenti.reduce((n, d) => n + d.revisioni.length, 0);
  const g = await protocollo.eseguiProtocollo({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  assert.ok(g.progetti.every((p) => !p.creato && !p.daCreare));
  assert.equal(sky.stato.commesse.length, commesse);
  assert.equal(sky.stato.documenti.reduce((n, d) => n + d.revisioni.length, 0), revisioni);
});

test('SkyTower non lascia creare il progetto: si ferma solo quella commessa, l\'errore si vede', async () => {
  nuovoProgetto('212-152 - Point Blanche');
  RIGHE.push({ File: file('0000300001_0001) LT261228-Lettera.pdf', 'nuova'), Direzione: 'Protocollo Entrata', Protocollo: '9000-26 - Lettera', Commessa: '212-152' });
  RIGHE.push({ File: file('0000300002_0001) LT261228-Altra.pdf', 'altra'), Direzione: 'Protocollo Entrata', Protocollo: '9001-26 - Altra', Commessa: '177-125' });
  sky.stato.creaVietato = true;
  try {
    const g = await protocollo.eseguiProtocollo({ vfp });
    assert.equal(g.stato, 'finito', g.errore);
    const pb = g.progetti.find((p) => p.codice === '212-152');
    assert.match(pb.errore, /amministratore/);
    assert.ok(!commessa('212-152'));
    // le altre commesse vanno avanti: il protocollo nuovo di 177-125 arriva
    assert.ok(sky.stato.documenti.some((d) => d.title === '0000300002_0001) LT261228-Altra'));
  } finally {
    sky.stato.creaVietato = false;
    protocollo.scegliDestinazioneProtocollo('vfp', CHI);
  }
});

// ── tutte le commesse del DMS (29/12/2026) ──────────────────────────────
test('nome del progetto dal titolo del DMS', () => {
  assert.equal(protocollo.nomeDaTitolo('195-137_3                 - ANAS - PA 27/22 -AQ Triennale'), '195-137-3 - ANAS - PA 27/22 -AQ Triennale');
  assert.equal(protocollo.nomeDaTitolo('210-150'), '210-150');
  assert.equal(protocollo.nomeDaTitolo('Senza codice'), null);
  // due titoli per lo stesso codice: vale quello con piu' protocolli
  const p = protocollo.progettiDms([{ Commessa: '141-103 - Vecchio', Protocolli: 2 }, { Commessa: '141-103 - Buono', Protocolli: 9 }, { Commessa: '', Protocolli: 5 }]);
  assert.deepEqual([...p], [['141-103', { id: 'dms-141-103', nome: '141-103 - Buono', sede: '', daCreare: true }]]);
});

test('verso SkyTower una commessa che sta solo nel DMS ha il suo progetto, con la struttura comune', async () => {
  protocollo.scegliDestinazioneProtocollo('skytower', CHI);
  const TITOLO = '195-137_3                 - ANAS - Solo nel DMS';
  sql._usaEsecutore((testo) => {
    const esito = databaseFinto(testo);
    if (/COUNT\(DISTINCT/.test(testo)) esito.push({ Commessa: TITOLO, Protocolli: 1 }, { Commessa: '300-001 - File non richiamato', Protocolli: 1 });
    return esito;
  });
  RIGHE.push({ File: file('0000300010_0001) LT261228-Solo DMS.pdf', 'solo dms'), Direzione: 'Protocollo Entrata', Protocollo: '9100-26 - Solo DMS', Commessa: '195-137_3' });
  RIGHE.push({ File: '0000300011_0001) manca.pdf', Direzione: 'Protocollo Entrata', Protocollo: '9101-26 - Manca', Commessa: '300-001' });
  const prova = await protocollo.eseguiProtocollo({ vfp, prova: true });
  assert.equal(prova.progetti.find((p) => p.codice === '195-137-3').daCreare, true);
  const g = await protocollo.eseguiProtocollo({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  const riga = g.progetti.find((p) => p.codice === '195-137-3');
  assert.deepEqual([riga.creato, riga.errore, riga.avviso, riga.conteggi], [true, null, undefined, { creato: 1 }]);
  assert.equal(commessa('195-137-3').nome, '195-137-3 - ANAS - Solo nel DMS');
  assert.ok(commessa('195-137-3').struttura, 'workflow, gruppi e campi chiesti a SkyTower');
  assert.equal(Object.keys(commessa('195-137-3').struttura.persone).length, 0, 'le persone di altre commesse non si copiano');
  assert.deepEqual(g.fuori.commesseNonInViewpoint, {});
  // nessun file leggibile: niente progetto vuoto, l'errore si vede
  assert.ok(!commessa('300-001'));
  assert.deepEqual(g.progetti.find((p) => p.codice === '300-001').conteggi, { errore: 1 });
  // avanzamento per la barra della pagina: alla fine tutti i file sono contati
  assert.equal(g.avanzamento.fatti, g.avanzamento.totale);
  assert.ok(g.avanzamento.totale >= 5);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'protocollo', 'strutture-da-completare.json'), 'utf8')), {});
});

// ── lo stesso verso Viewpoint (29/12/2026) ──────────────────────────────
test('Viewpoint: commesse dentro le regioni trovate, doppioni e «da cancellare» risolti', async () => {
  const sicilia = nuovoProgetto('SICILIA');
  const dentro = (Name) => { const p = { Id: crypto.randomUUID(), Name, sopra: sicilia.Id }; finto.stato.progetti.push(p); return p; };
  const augusta = dentro('208-148_Augusta - RFI');
  dentro('212-152 - Point Blanche');                       // c'e' anche nella sede: vince quello
  dentro('400-001 - Uno'); dentro('400-001 - Due');        // stesso livello: ambiguo
  dentro('400-002 - Buono'); dentro('400-002 - Vecchio DA CANCELLARE');
  const { progetti, ambigui, sedi } = await protocollo.progettiViewpoint(vfp);
  assert.deepEqual([progetti.get('208-148').id, progetti.get('208-148').sopra], [augusta.Id, sicilia.Id]);
  assert.equal(progetti.get('212-152').id, finto.stato.progetti.find((p) => p.sedeId && p.Name.startsWith('212-152')).Id);
  assert.equal(progetti.get('400-002').nome, '400-002 - Buono');
  assert.deepEqual(ambigui, ['400-001']);
  // dove nasce una commessa nuova: accanto alla sorella, altrimenti nella sede configurata
  assert.equal(protocollo.sopraPerNuova('208-148-2', progetti, sedi), sicilia.Id);
  assert.equal(protocollo.sopraPerNuova('999-001', progetti, new Map([['1 Cosedil Spa', 'x']])), 'x');
  assert.equal(protocollo.sopraPerNuova('999-001', progetti, new Map()), null);
});

test('verso Viewpoint una commessa che sta solo nel DMS ha il suo progetto; con i file vuoti non si crea niente', async () => {
  const freno = path.join(process.env.DATA_DIR, 'protocollo', 'viewpoint-file-vuoti.json');
  const nelFinto = () => finto.stato.progetti.filter((p) => p.Name.startsWith('195-137-3'));
  const prova = await protocollo.eseguiProtocollo({ vfp, sistema: 'vfp', prova: true });
  const attesa = prova.progetti.find((p) => p.codice === '195-137-3');
  assert.deepEqual([attesa.daCreare, attesa.errore, attesa.conteggi], [true, null, { da_fare: 1 }]);
  assert.equal(nelFinto().length, 0);

  // guasto di Trimble: il primo file va in un progetto che c'era gia', resta vuoto e il giro si ferma li'
  const guasto = await protocollo.eseguiProtocollo({ vfp: { ...vfp, pesoDocumento: async () => 0 }, sistema: 'vfp' });
  assert.match(guasto.errore, /0 byte/);
  assert.ok(fs.existsSync(freno));
  assert.equal(nelFinto().length, 0, 'nessun progetto creato con i caricamenti guasti');

  // guasto finito: il progetto nasce accanto alla sorella 195-137-4, con cartelle e gruppi comuni
  fs.rmSync(path.join(process.env.DATA_DIR, 'struttura'), { recursive: true, force: true });
  for (const p of finto.stato.progetti) if (/^\d/.test(p.Name)) {
    finto.stato.cartelle.push({ Id: crypto.randomUUID(), Name: '01_Contratto', ParentId: p.Id });
    (finto.stato.struttura ??= {})[p.Id] = { workflow: [{ Name: 'RdA', State: 'ACTIVE' }], distribuzione: [{ Id: crypto.randomUUID(), Name: 'DT & RUP', Members: [] }], sicurezza: [{ Name: 'Admin' }] };
  }
  const g = await protocollo.eseguiProtocollo({ vfp, sistema: 'vfp' });
  assert.equal(g.stato, 'finito', g.errore);
  const riga = g.progetti.find((p) => p.codice === '195-137-3');
  assert.deepEqual([riga.creato, riga.errore, riga.conteggi], [true, null, { creato: 1 }]);
  assert.match(riga.avviso, /RdA, Admin/, 'cio\' che l\'API non puo\' creare si dice');
  const [nuovo] = nelFinto();
  assert.equal(nuovo.Name, '195-137-3 - ANAS - Solo nel DMS');
  assert.equal(riga.id, nuovo.Id);
  assert.equal(nuovo.sedeId, sede.Id);
  assert.deepEqual(finto.stato.cartelle.filter((c) => c.ParentId === nuovo.Id).map((c) => c.Name).sort(), ['01_Contratto', '04_Segreteria']);
  assert.deepEqual(finto.stato.struttura[nuovo.Id].distribuzione.map((x) => x.Name), ['DT RUP']);
  assert.ok(!fs.existsSync(freno));

  // secondo giro: lo ritrova per nome, niente doppioni
  const dopo = await protocollo.eseguiProtocollo({ vfp, sistema: 'vfp' });
  assert.equal(nelFinto().length, 1);
  assert.deepEqual(dopo.progetti.find((p) => p.codice === '195-137-3').conteggi, { uguale: 1 });
});

test('struttura comune: cio\' che hanno tre progetti su quattro, senza le cartelle di uno solo', async () => {
  const { modelloStruttura } = await import('../src/struttura.js');
  fs.rmSync(path.join(process.env.DATA_DIR, 'struttura'), { recursive: true, force: true });
  const alberi = { a: ['04_Segreteria', '05_Solo A'], b: ['04_Segreteria'], c: ['04_segreteria'], d: ['04_Segreteria', '06_Meta\''] , };
  const voce = (id, nome) => ({ id, nome });
  const cliente = {
    sfoglia: async (tipo, id) => ({ voci: tipo === 'radice' ? [voce('az', 'Azienda')] : tipo === 'azienda' ? [voce('se', 'Sede')]
      : tipo === 'sede' ? ['a', 'b', 'c', 'd'].map((k, i) => voce(k, `10${i}-00${i} - ${k}`)) : tipo === 'progetto' ? alberi[id].map((n) => voce(id + '|' + n, n)) : [] }),
    strutturaProgetto: async (id) => ({ workflow: id === 'd' ? [] : [{ nome: 'RdA', attivo: true, tipo: 'X' }], campi: [],
      gruppi: [{ nome: 'DT', tipo: 'distribuzione', persone: [{ email: id + '@esempio.it' }] }] }),
  };
  const m = await modelloStruttura(cliente);
  assert.deepEqual(m.cartelle, [['04_Segreteria']]);
  assert.deepEqual(m.workflow.map((w) => w.nome), ['RdA']);
  assert.deepEqual(m.gruppi, [{ nome: 'DT', tipo: 'distribuzione', persone: [] }]);
  // ricordata: il secondo giro non rilegge Viewpoint
  assert.deepEqual(await modelloStruttura({}), JSON.parse(JSON.stringify(m)));
});
