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

test('quattro viste per progetto, sui database giusti, tutte in sola lettura', () => {
  assert.equal(databaseAlyante(), 'ALYCQ_COPIA');
  const viste = vistePerCodice('195-137-4');
  assert.deepEqual(viste.map((v) => [v.chiave, v.database]), [
    ['anagrafica', 'ALYCQ_COPIA'], ['documenti', 'ALYCQ_COPIA'], ['riepilogo', 'ALYCQ_COPIA'], ['protocollo', 'TS_DMS_COPIA'],
  ]);
  for (const v of viste) assert.doesNotThrow(() => controllaQuery(v.query), v.chiave);
  assert.match(viste[0].query, /PD68_CODPROG\) = '195-137_4'/);
  assert.match(viste[1].query, /DO24_CODPROGETTO\) = '195-137_4'/);
  assert.match(viste[2].query, /GROUP BY RTRIM\(d\.DO11_DOCUM_MG36\)/);
  assert.match(viste[2].query, /DO24_CODPROGETTO\) = '195-137_4'/);
  assert.match(viste[3].query, /LIKE '195-137\[_\]4 %'/);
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
  assert.equal(e.progetti[1].viste.length, 4);

  albero.sede1.push({ id: 'p3', nome: '212-152 - Point Blanche', tipo: 'progetto' });
  assert.equal((await elencoViste(vfp)).progetti.length, 2);                 // ricordato per 2 minuti
  assert.equal((await elencoViste(vfp, { rifai: true })).progetti.length, 3); // rifai: subito
});

test('schema: moduli e spiegazioni dal database, colonne solo di tabelle che esistono', async () => {
  const sql = await import('../src/sorgenti/sql.js');
  const { schemaDatabase, elencoColonne, _dimenticaSchema } = await import('../src/schema.js');
  const query = [];
  sql._usaEsecutore(async (testo, _p, _l, database) => {
    query.push(testo);
    assert.equal(database, 'ALYCQ_COPIA');
    if (/FROM sys\.tables/.test(testo)) return [
      { schema_nome: 'dbo', nome: 'DO11_DOCTESTATA', righe: 190263, colonne: 100 },
      { schema_nome: 'dbo', nome: 'DO99_VUOTA', righe: 0, colonne: 3 },
      { schema_nome: 'dbo', nome: 'MG66_ANAGRART', righe: 55284, colonne: 80 },
    ];
    return [{ colonna: 'DO11_DITTA_CG18', tipo: 'decimal', lunghezza: 5, vuota_ammessa: 0, chiave: 1 }];
  });
  try {
    _dimenticaSchema();
    const s = await schemaDatabase('ALYCQ_COPIA');
    assert.equal(s.tipo, 'alyante');
    assert.deepEqual(s.moduli.map((m) => [m.codice, m.tabelle, m.conDati]), [['DO', 2, 1], ['MG', 1, 1]]);
    assert.equal(s.moduli[0].nome, 'Documenti');
    const do11 = s.tabelle.find((t) => t.nome === 'DO11_DOCTESTATA');
    assert.equal(do11.verificata, true);
    assert.match(s.tabelle.find((t) => t.nome === 'MG66_ANAGRART').spiegazione, /articoli/);

    const c = await elencoColonne('ALYCQ_COPIA', 'DO11_DOCTESTATA');
    assert.deepEqual(c.colonne[0], { nome: 'DO11_DITTA_CG18', tipo: 'decimal', lunghezza: 5, vuota: false, chiave: true });
    assert.match(query.at(-1), /OBJECT_ID\(N'DO11_DOCTESTATA'\)/);
    await assert.rejects(elencoColonne('ALYCQ_COPIA', "DO11'; DROP TABLE x --"), /tabella non trovata/);
    for (const q of query) assert.doesNotThrow(() => sql.controllaQuery(q));   // tutte in sola lettura
  } finally {
    sql._usaEsecutore(null);
  }
});
