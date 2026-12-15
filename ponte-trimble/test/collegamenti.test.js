// Bottoni "Vai a": l'elenco nasce da .env, gli indirizzi della suite da shared/suite.
import test from 'node:test';
import assert from 'node:assert/strict';

// Indirizzi prevedibili: niente sottodomini né forzature ereditate dall'ambiente.
for (const chiave of Object.keys(process.env)) {
  if (chiave === 'SUITE_DOMINIO' || chiave.startsWith('SUITE_URL_PUBBLICO_')) delete process.env[chiave];
}

const { CONFIG } = await import('../src/config.js');
const { collegamenti } = await import('../src/rotte/collegamenti.js');

const ORIGINALE = { appCollegate: CONFIG.appCollegate, appCollegateExtra: CONFIG.appCollegateExtra };
test.after(() => Object.assign(CONFIG, ORIGINALE));

test('app della suite: nome e indirizzo dal registro, con l\'host della richiesta', () => {
  CONFIG.appCollegate = 'skytower, Portale';
  CONFIG.appCollegateExtra = '';
  assert.deepEqual(collegamenti('192.168.1.5:3011'), {
    collegamenti: [
      { id: 'skytower', nome: 'SkyTower', url: 'http://192.168.1.5:5195' },
      { id: 'portale', nome: 'Portale', url: 'http://192.168.1.5:8080' },
    ],
    scartati: [],
  });
});

test('questa app non si collega a se stessa, le sconosciute si scartano senza fermare le altre', () => {
  CONFIG.appCollegate = 'trimble,inesistente,incampo';
  const { collegamenti: voci, scartati } = collegamenti('localhost:3011');
  assert.deepEqual(voci.map((v) => v.url), ['http://localhost:5190']);
  assert.equal(scartati.length, 1);
  assert.match(scartati[0], /^inesistente: /);
});

test('app esterne: "Nome|indirizzo", solo http e https', () => {
  CONFIG.appCollegate = '';
  CONFIG.appCollegateExtra = 'Giornale lavori|http://localhost:5300; Cruscotto|https://nc.esempio.it/home; Brutta|javascript:alert(1); senza-indirizzo';
  const { collegamenti: voci, scartati } = collegamenti('192.168.1.5');
  assert.deepEqual(voci, [
    { id: null, nome: 'Giornale lavori', url: 'http://192.168.1.5:5300' },   // localhost segue l'host di chi clicca
    { id: null, nome: 'Cruscotto', url: 'https://nc.esempio.it/home' },
  ]);
  assert.equal(scartati.length, 2);
});

test('niente configurato: nessun bottone', () => {
  CONFIG.appCollegate = '';
  CONFIG.appCollegateExtra = '';
  assert.deepEqual(collegamenti('localhost'), { collegamenti: [], scartati: [] });
});
