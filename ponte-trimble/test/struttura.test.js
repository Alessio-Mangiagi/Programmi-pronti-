// "><(((º> sabusabu <º)))><"
// Copia della struttura delle commesse da Viewpoint a SkyTower (src/struttura.js, richiesta del 28/12/2026),
// con Viewpoint e SkyTower finti di strumenti-prova/. Si verifica che:
//  - in prova non si crei niente e si contino progetto, cartelle, workflow, gruppi e campi «da creare»;
//  - nel giro vero si crei il progetto e l'albero completo delle cartelle (sottocartelle comprese), e che
//    workflow, gruppi e campi arrivino a SkyTower (campi solo dei documenti, uniti per nome);
//  - il secondo giro conti solo «esistente» e non crei niente;
//  - una cartella aggiunta dopo in Viewpoint arrivi da sola al giro successivo;
//  - la scelta delle commesse (codici) limiti il giro;
//  - le persone dei gruppi di distribuzione arrivino con la loro email (per profilo o per nome), chi non ha
//    email si conti a parte, chi non e' attivo resti fuori, e in SkyTower restino «in attesa» dell'account.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaViewpointFinto } from '../strumenti-prova/viewpoint-finto.mjs';
import { creaSkyTowerFinto } from '../strumenti-prova/skytower-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-struttura-'));
const finto = creaViewpointFinto({ dati: path.join(TMP, 'viewpoint') });
await new Promise((ok) => finto.server.listen(0, '127.0.0.1', ok));
const indirizzo = 'http://127.0.0.1:' + finto.server.address().port;
const TOKEN = 'token-di-prova-struttura';
const sky = creaSkyTowerFinto({ token: TOKEN });
await new Promise((ok) => sky.server.listen(0, '127.0.0.1', ok));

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
process.env.PROTOCOLLO_SEDI_ESCLUSE = 'Zz';

const uuid = () => crypto.randomUUID();
const sede = finto.stato.sedi[0];
const progetto = { Id: uuid(), Name: '212-152 - POINT BLANCHE PRISON', sedeId: sede.Id };
const altro = { Id: uuid(), Name: '177-125_ANAS - CT 13_22', sedeId: sede.Id };
finto.stato.progetti.push(progetto, altro);
const cartella = (Name, ParentId) => { const c = { Id: uuid(), Name, ParentId }; finto.stato.cartelle.push(c); return c; };
const acquisti = cartella('07_Acquisti', progetto.Id);
const sub = cartella('SUB-CONTRACTS', acquisti.Id);
cartella('015-26 CESAF JV – CGC – Earthworks', sub.Id);
cartella('01_RdA', acquisti.Id);
cartella('04_Segreteria', progetto.Id);
cartella('04_Segreteria', altro.Id);
finto.stato.struttura = {
  [progetto.Id]: {
    workflow: [
      { Id: uuid(), Name: 'Gestione NC- Qualità', Description: 'Processo di gestione delle Non Conformità', State: 'ACTIVE', WorkflowType: 'DOCUMENTREVISION' },
      { Id: uuid(), Name: 'Approvazione elaborati AR', Description: 'Approvazione elaborati architettonici', State: 'DISABLED', WorkflowType: 'DOCUMENTREVISION' },
    ],
    sicurezza: [{ Id: uuid(), Name: '07_Acquisti' }, { Id: uuid(), Name: '* Project Editor' }],
    distribuzione: [{ Id: uuid(), Name: 'ACQ', Members: [
      { Id: 'p-bruno', Name: 'Luigi Bruno (Cosedil)', Status: 'ACTV' },          // email dal profilo
      { Id: 'p-altro-id', Name: 'Anna Verdi (Studio Verdi)', Status: 'INV' },    // invitata: email dal nome
      { Id: 'p-senza', Name: 'Cosimo Senza ()', Status: 'ACTV' },                // nessun utente: senza email
      { Id: 'p-via', Name: 'Ex Collega (Cosedil)', Status: 'DEL' },             // tolto: non si porta
    ] }],
    utenti: [
      { Email: 'L.Bruno@cosedil.it', Name: 'Luigi Bruno (Luigi Bruno)', ProfileId: 'p-bruno', Type: 'PROFILE' },
      { Email: 'anna@studioverdi.it', Name: 'Anna Verdi (Studio Verdi)', ProfileId: 'p-anna', Type: 'PROFILE' },
      { Email: 'ex@cosedil.it', Name: 'Ex Collega (Cosedil)', ProfileId: 'p-via', Type: 'PROFILE' },
    ],
    campi: [
      { Name: 'Valuta', DataType: 'Text', IsMandatory: true, Options: ['XCG', 'USD'], ApplicableObjectTypes: ['DOCUMENTREVISION'] },
      { Name: 'Valuta', DataType: 'Text', IsMandatory: false, Options: ['USD', 'Euro'], ApplicableObjectTypes: ['DOCUMENTREVISION'] },
      { Name: 'Type', DataType: 'Text', IsMandatory: false, Options: [], ApplicableObjectTypes: ['PROJECT', 'DOCUMENTFOLDER'] },
    ],
  },
};

const vfp = await import('../src/trimble/vfp.js');
const { eseguiStruttura, statoStruttura, campiDocumento } = await import('../src/struttura.js');

test.after(() => {
  finto.server.close();
  sky.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

/** I percorsi delle cartelle del SkyTower finto in una commessa. */
function percorsi(codice) {
  const prog = sky.stato.commesse.find((c) => c.codice === codice);
  const nome = (c) => (c.parent_id ? nome(sky.stato.cartelle.find((x) => x.id === c.parent_id)) + '/' : '') + c.name;
  return sky.stato.cartelle.filter((c) => c.progetto === prog?.id).map(nome).sort();
}
const st = () => sky.stato.commesse.find((c) => c.codice === '212-152');
const riga = (giro, codice) => giro.progetti.find((r) => r.codice === codice);

test('campiDocumento: solo i campi dei documenti, uniti per nome', () => {
  const uniti = campiDocumento([
    { nome: 'Valuta', tipo: 'Text', obbligatorio: false, max: 5, opzioni: ['XCG'], oggetti: ['DOCUMENTREVISION'] },
    { nome: 'Valuta ', tipo: 'Text', obbligatorio: true, max: 10, opzioni: ['XCG', 'USD'], oggetti: ['DOCUMENTREVISION'] },
    { nome: 'Type', tipo: 'Text', obbligatorio: false, max: null, opzioni: [], oggetti: ['PROJECT'] },
  ]);
  assert.deepEqual(uniti, [{ nome: 'Valuta', tipo: 'Text', obbligatorio: true, max: 10, opzioni: ['XCG', 'USD'] }]);
});

test('Viewpoint: strutturaProgetto legge workflow, gruppi e campi', async () => {
  const s = await vfp.strutturaProgetto(progetto.Id);
  assert.deepEqual(s.workflow.map((w) => [w.nome, w.attivo]), [['Gestione NC- Qualità', true], ['Approvazione elaborati AR', false]]);
  assert.deepEqual(s.gruppi.map((g) => g.tipo + ':' + g.nome), ['sicurezza:07_Acquisti', 'sicurezza:* Project Editor', 'distribuzione:ACQ']);
  assert.equal(s.campi.length, 3);
  const acq = s.gruppi.find((g) => g.nome === 'ACQ');
  assert.deepEqual(acq.persone, [{ email: 'l.bruno@cosedil.it', nome: 'Luigi Bruno' }, { email: 'anna@studioverdi.it', nome: 'Anna Verdi' }]);
  assert.equal(acq.senzaEmail, 1);
});

test('nomePersonaVfp: toglie l\'azienda fra parentesi', () => {
  assert.equal(vfp.nomePersonaVfp('Luigi Bruno (Luigi Bruno)'), 'Luigi Bruno');
  assert.equal(vfp.nomePersonaVfp('Cosimo Giuffrida ()'), 'Cosimo Giuffrida');
  assert.equal(vfp.nomePersonaVfp('Mario  Rossi'), 'Mario Rossi');
});

test('prova: niente creato, tutto «da creare»', async () => {
  const prima = sky.stato.commesse.length;
  const g = await eseguiStruttura({ vfp, prova: true, codici: ['212-152'] });
  assert.equal(g.stato, 'finito', g.errore);
  assert.equal(g.progetti.length, 1, 'solo la commessa scelta');
  const r = riga(g, '212-152');
  assert.equal(r.daCreare, true);
  assert.deepEqual([r.cartelle, r.workflow, r.gruppi, r.campi],
    [{ 'da creare': 5 }, { 'da creare': 2 }, { 'da creare': 3 }, { 'da creare': 1 }]);
  assert.deepEqual(r.persone, { 'da creare': 2 });
  assert.equal(r.senzaEmail, 1);
  assert.equal(sky.stato.commesse.length, prima);
  assert.equal(sky.stato.cartelle.length, 0);
  assert.equal(statoStruttura().ultimo.prova, true);
});

test('giro vero: progetto, albero completo, workflow, gruppi e campi', async () => {
  const g = await eseguiStruttura({ vfp });
  assert.equal(g.stato, 'finito', g.errore);
  const r = riga(g, '212-152');
  assert.equal(r.errore, null);
  assert.equal(r.creato, true);
  assert.deepEqual(r.cartelle, { creato: 5 });
  assert.deepEqual([r.workflow, r.gruppi, r.campi], [{ creato: 2 }, { creato: 3 }, { creato: 1 }]);
  // nessuno ha ancora l'account SkyTower: restano in attesa, nessun invito parte
  assert.deepEqual(r.persone, { 'in attesa': 2 });
  assert.deepEqual(Object.keys(st().struttura.persone).sort(), ['distribuzione:ACQ:anna@studioverdi.it', 'distribuzione:ACQ:l.bruno@cosedil.it']);
  assert.equal(g.conteggi.persone['senza email'], 1);
  assert.deepEqual(percorsi('212-152'), ['04_Segreteria', '07_Acquisti', '07_Acquisti/01_RdA', '07_Acquisti/SUB-CONTRACTS',
    '07_Acquisti/SUB-CONTRACTS/015-26 CESAF JV – CGC – Earthworks']);
  assert.equal(st().nome, '212-152 - POINT BLANCHE PRISON');
  assert.deepEqual(st().struttura.workflow['APPROVAZIONE ELABORATI AR'],
    { nome: 'Approvazione elaborati AR', descrizione: 'Approvazione elaborati architettonici', attivo: false, tipo: 'DOCUMENTREVISION' });
  assert.deepEqual(st().struttura.campi.Valuta, { nome: 'Valuta', tipo: 'Text', obbligatorio: true, max: null, opzioni: ['XCG', 'USD', 'Euro'] });
  // l'altra commessa: progetto e cartella, nessun workflow (Viewpoint non ne ha)
  assert.deepEqual(percorsi('177-125'), ['04_Segreteria']);
  assert.equal(g.conteggi.progetti.creato, 2);
  assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, 'struttura', 'ultimo.json')));
});

test('secondo giro: tutto esistente, niente creato', async () => {
  const cartelle = sky.stato.cartelle.length;
  const g = await eseguiStruttura({ vfp });
  const r = riga(g, '212-152');
  assert.equal(r.creato, false);
  assert.deepEqual([r.cartelle, r.workflow, r.gruppi, r.campi], [{ esistente: 5 }, { esistente: 2 }, { esistente: 3 }, { esistente: 1 }]);
  assert.deepEqual(r.persone, { esistente: 2 });
  assert.equal(sky.stato.cartelle.length, cartelle);
});

test('una cartella nuova in Viewpoint arriva al giro dopo, anche in prova si vede', async () => {
  cartella('Fatture Passive', sub.Id);
  const p = await eseguiStruttura({ vfp, prova: true, codici: ['212-152'] });
  assert.deepEqual(riga(p, '212-152').cartelle, { esistente: 5, 'da creare': 1 });
  const g = await eseguiStruttura({ vfp, codici: ['212-152'] });
  assert.deepEqual(riga(g, '212-152').cartelle, { esistente: 5, creato: 1 });
  assert.ok(percorsi('212-152').includes('07_Acquisti/SUB-CONTRACTS/Fatture Passive'));
});

test('SkyTower non lascia creare il progetto: errore sulla commessa, le altre vanno avanti', async () => {
  const nuovo = { Id: uuid(), Name: '211-151_Iones Lavori Lotto 4 Scarl', sedeId: sede.Id };
  finto.stato.progetti.push(nuovo);
  sky.stato.creaVietato = true;
  try {
    const g = await eseguiStruttura({ vfp });
    assert.match(riga(g, '211-151').errore, /amministratore/);
    assert.equal(riga(g, '212-152').errore, null);
    assert.equal(g.conteggi.progetti.errore, 1);
  } finally {
    sky.stato.creaVietato = false;
  }
});
