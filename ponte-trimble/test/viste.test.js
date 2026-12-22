// "><(((º> sabusabu <º)))><"
// Viste per progetto (src/viste.js): codici Viewpoint -> Alyante/DMS, le tre query per progetto
// (solo lettura, codice al posto giusto) e l'elenco dai progetti Viewpoint, che si aggiorna da solo.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_COPIA;ALYCQ_COPIA';
process.env.VISTE_DATABASE_ALYANTE = '';
process.env.PROTOCOLLO_DATABASE = '';

const { codiceAlyante, databaseAlyante, vistePerCodice, elencoViste, _dimenticaViste } = await import('../src/viste.js');
const { controllaQuery } = await import('../src/sorgenti/sql.js');

test('codici: Viewpoint 195-137-4 diventa 195-137_4, 177-125 resta uguale, il resto e\' rifiutato', () => {
  assert.equal(codiceAlyante('195-137-4'), '195-137_4');
  assert.equal(codiceAlyante('177-125'), '177-125');
  assert.throws(() => codiceAlyante("177-125'; --"), /non valido/);
});

test('tre viste per progetto, sui database giusti, tutte in sola lettura', () => {
  assert.equal(databaseAlyante(), 'ALYCQ_COPIA');
  const viste = vistePerCodice('195-137-4');
  assert.deepEqual(viste.map((v) => [v.chiave, v.database]), [
    ['anagrafica', 'ALYCQ_COPIA'], ['documenti', 'ALYCQ_COPIA'], ['protocollo', 'TS_DMS_COPIA'],
  ]);
  for (const v of viste) assert.doesNotThrow(() => controllaQuery(v.query), v.chiave);
  assert.match(viste[0].query, /PD68_CODPROG\) = '195-137_4'/);
  assert.match(viste[1].query, /DO24_CODPROGETTO\) = '195-137_4'/);
  assert.match(viste[2].query, /LIKE '195-137\[_\]4 %'/);
});

test('senza Alyante nell\'elenco dei database resta solo la vista del protocollo', () => {
  const prima = process.env.TRAVASO_SQL_DATABASE;
  process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_COPIA';
  try {
    assert.deepEqual(vistePerCodice('177-125').map((v) => v.chiave), ['protocollo']);
  } finally {
    process.env.TRAVASO_SQL_DATABASE = prima;
  }
});

test('elenco dai progetti Viewpoint: ordinato, sedi Zz escluse, un progetto nuovo compare con rifai', async () => {
  const albero = {
    radice: [{ id: 'az', nome: 'COSEDIL Enterprise', tipo: 'azienda' }],
    az: [{ id: 'sede1', nome: 'PA27/22', tipo: 'sede' }, { id: 'zz', nome: 'Zz Template', tipo: 'sede' }],
    sede1: [{ id: 'p2', nome: '195-137-4 - Morello 3', tipo: 'progetto' }, { id: 'p1', nome: '177-125_ANAS - CT 13_22', tipo: 'progetto' }],
    zz: [{ id: 'p9', nome: '199-999 - Modello', tipo: 'progetto' }],
  };
  const vfp = { sfoglia: async (tipo, id) => ({ tipo, voci: albero[id || 'radice'] || [] }) };
  _dimenticaViste();
  const e = await elencoViste(vfp);
  assert.deepEqual(e.progetti.map((p) => p.codice), ['177-125', '195-137-4']);
  assert.equal(e.progetti[1].viste.length, 3);

  albero.sede1.push({ id: 'p3', nome: '212-152 - Point Blanche', tipo: 'progetto' });
  assert.equal((await elencoViste(vfp)).progetti.length, 2);                 // ricordato per 2 minuti
  assert.equal((await elencoViste(vfp, { rifai: true })).progetti.length, 3); // rifai: subito
});
