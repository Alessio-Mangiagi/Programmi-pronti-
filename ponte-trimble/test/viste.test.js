// "><(((º> sabusabu <º)))><"
// Viste per progetto (src/viste.js): codici Viewpoint -> Alyante/DMS, le query per progetto
// (solo lettura, codice al posto giusto) e l'elenco dai progetti Viewpoint, che si aggiorna da solo.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { rendi } from '../src/pipeline/rendi.js';

process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_COPIA;ALYCQ_COPIA';
process.env.VISTE_DATABASE_ALYANTE = '';
process.env.PROTOCOLLO_DATABASE = '';

const { codiceAlyante, databaseAlyante, vistePerCodice, elencoViste, sitoKnos, _dimenticaViste } = await import('../src/viste.js');
const { controllaQuery } = await import('../src/sorgenti/sql.js');

test('codici: Viewpoint 195-137-4 diventa 195-137_4, 177-125 resta uguale, il resto e\' rifiutato', () => {
  assert.equal(codiceAlyante('195-137-4'), '195-137_4');
  assert.equal(codiceAlyante('177-125'), '177-125');
  assert.throws(() => codiceAlyante("177-125'; --"), /non valido/);
});

test('dodici viste per progetto, in gruppi, sui database giusti, tutte in sola lettura', () => {
  assert.equal(databaseAlyante(), 'ALYCQ_COPIA');
  const viste = vistePerCodice('195-137-4');
  const A = 'ALYCQ_COPIA';
  const D = 'TS_DMS_COPIA';
  assert.deepEqual(viste.map((v) => [v.gruppo, v.chiave, v.database]), [
    ['Commessa', 'anagrafica', A], ['Commessa', 'quadro', A], ['Commessa', 'mensile', A],
    ['Documenti Alyante', 'documenti', A], ['Documenti Alyante', 'riepilogo', A],
    ['Clienti e fornitori', 'fornitori', A], ['Clienti e fornitori', 'fatture-attive', A],
    ['Clienti e fornitori', 'fatture-passive', A], ['Clienti e fornitori', 'scadenze', A],
    ['DMS', 'protocollo-entrata', D], ['DMS', 'protocollo-uscita', D], ['DMS', 'riepilogo-protocollo', D],
  ]);
  for (const v of viste) assert.doesNotThrow(() => controllaQuery(v.query), v.chiave);
  const q = Object.fromEntries(viste.map((v) => [v.chiave, v.query]));
  assert.match(q.anagrafica, /PD68_CODPROG\) = '195-137_4'/);
  assert.match(q.documenti, /DO24_CODPROGETTO\) = '195-137_4'/);
  assert.match(q.riepilogo, /GROUP BY RTRIM\(d\.DO11_DOCUM_MG36\)/);
  assert.match(q.riepilogo, /DO24_CODPROGETTO\) = '195-137_4'/);
  // protocollo diviso: entrata e uscita, ognuno con la sua direzione e nessuna colonna Direzione
  for (const k of ['protocollo-entrata', 'protocollo-uscita']) assert.match(q[k], /LIKE '195-137\[_\]4 %'/, k);
  assert.match(q['protocollo-entrata'], /AND c\.ClassName LIKE '%IN ENTRATA%'/);
  assert.match(q['protocollo-uscita'], /AND c\.ClassName NOT LIKE '%IN ENTRATA%'/);
  assert.doesNotMatch(q['protocollo-entrata'], /AS Direzione/);
  // link al documento nel sito del DMS, come ultima colonna: le altre restano com'erano
  for (const k of ['protocollo-entrata', 'protocollo-uscita']) {
    assert.match(q[k], /'http:\/\/app-srv-doc:82\/KnoS_Catalog\/0\/'/, k);
    assert.match(q[k], /d\.FileName AS \[File\], d\.FileSize AS Byte,\n.* AS \[Apri documento\]\s+FROM/, k);
  }
  assert.match(q['riepilogo-protocollo'], /LIKE '195-137\[_\]4 %'/);
  // le viste economiche partono tutte dai documenti della commessa (CTE doc)
  for (const k of ['quadro', 'mensile', 'fornitori', 'fatture-attive', 'fatture-passive', 'scadenze']) {
    assert.match(q[k], /^WITH doc AS \(/, k);
    assert.match(q[k], /DO24_CODPROGETTO\) = '195-137_4'/, k);
  }
  // note di credito sempre sottratte (anche se salvate in negativo), SAL negativo col segno meno
  assert.match(q.quadro, /WHEN 'Note di credito da fornitori' THEN -ABS\(imponibile\)/);
  assert.match(q.quadro, /LIKE 'FOR-SALN-%' THEN -1/);
  // rate: per i clienti il numero del documento, per i fornitori il loro numero; aperte = stato 0
  assert.match(q['fatture-attive'], /f\.tcf = 0 AND s\.EF01_NUMDOC = f\.numero/);
  assert.match(q['fatture-passive'], /RTRIM\(s\.EF01_NUMDOCORIG\) = f\.numero_orig/);
  assert.match(q['fatture-attive'], /'Incassata'/);
  assert.match(q['fatture-passive'], /'Pagata'/);
  assert.match(q.scadenze, /s\.EF01_INDSTATO_S = 0/);
});

test('sitoKnos: solo la parte iniziale di KNOS_URL, e solo http/https', () => {
  const prima = process.env.KNOS_URL;
  try {
    delete process.env.KNOS_URL;
    assert.equal(sitoKnos(), 'http://app-srv-doc:82');
    process.env.KNOS_URL = "https://dms.esempio.it/knos/web/?a='";
    assert.equal(sitoKnos(), 'https://dms.esempio.it');
    for (const no of ['javascript:alert(1)', 'non un indirizzo']) { process.env.KNOS_URL = no; assert.throws(sitoKnos, RangeError, no); }
  } finally {
    if (prima === undefined) delete process.env.KNOS_URL; else process.env.KNOS_URL = prima;
  }
});

test('Excel: un indirizzo web diventa un link, il resto resta testo', () => {
  const u = 'http://app-srv-doc:82/KnoS_Catalog/0/0000294829/0003/lettera%20uno.pdf';
  const f = rendi('xlsx', { colonne: [{ chiave: 'a', titolo: 'Apri documento' }, { chiave: 'b', titolo: 'Oggetto' }], record: [{ a: u, b: 'vedi http://x.it qui' }], intestazione: {} });
  const foglio = XLSX.read(f.contenuto).Sheets.Voci;
  assert.equal(foglio.A2.v, u);
  assert.equal(foglio.A2.l.Target, u);
  assert.equal(foglio.B2.l, undefined);
});

test('senza Alyante nell\'elenco dei database restano solo le viste del protocollo', () => {
  const prima = process.env.TRAVASO_SQL_DATABASE;
  process.env.TRAVASO_SQL_DATABASE = 'TS_DMS_COPIA';
  try {
    assert.deepEqual(vistePerCodice('177-125').map((v) => v.chiave), ['protocollo-entrata', 'protocollo-uscita', 'riepilogo-protocollo']);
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
  assert.equal(e.progetti[1].viste.length, 12);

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
