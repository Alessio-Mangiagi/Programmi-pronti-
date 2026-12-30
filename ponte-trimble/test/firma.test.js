// "><(((º> sabusabu <º)))><"
// PDF firmati digitalmente (.p7m), richiesta del 06/11/2026: upload e "Da SkyTower" con una busta, passo "firma"
// della pipeline (motore shared/firma finto: esiti, errori, contenuto non PDF, rielabora) e, se l'ambiente
// shared/firma/.venv c'è, il motore vero sui file di prova di test_firma.py (niente rete).
// Dal 01/12/2026 (voce 122) anche buste .tsd e .m7m (nome interno in archivio con l'estensione vera), PDF con la
// firma dentro (PAdES: rapporto senza toccare il PDF, errore del motore = avviso e non blocco) e .p7s rifiutato.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { creaPdf } from './aiuti.js';

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-firma-test-'));
process.env.COSEDIL_SSO = 'off';
process.env.DATA_DIR = CARTELLA;
process.env.TRIMBLE_CLIENT_ID = '';
process.env.TRIMBLE_CLIENT_SECRET = '';

const { app } = await import('../server.js');
const { dipendenzeFirma, apriBusta, verificaPdfFirmato, ePdfFirmato, nomeSenzaP7m } = await import('../src/firma.js');
const { dipendenze } = await import('../src/rotte/skytower.js');
const archivio = await import('../src/archivio.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;
const clientVero = dipendenzeFirma.client;

test.after(() => {
  server.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const PDF = creaPdf([
  'Commessa: CS-2024-118 Ampliamento capannone',
  '01.02.003 Scavo di sbancamento in terreno naturale mc 120,50 15,30 1.843,65',
  'TOTALE 1.843,65',
]);
// "busta" finta: il client finto la riconosce dal prefisso e restituisce il PDF che c'è dopo
const BUSTA = Buffer.concat([Buffer.from('P7M!'), PDF]);
// PDF "firmato dentro" finto: lo stesso PDF con un commento dopo %%EOF che il client finto riconosce (pdfjs lo
// ignora, come ignora le revisioni aggiunte da una firma vera)
const PADES = Buffer.concat([PDF, Buffer.from('% FIRMA-DENTRO\n')]);

function rapporto(esito) {
  return {
    firmato: true, nome_contenuto: 'sal.pdf', livelli: 1, esito,
    riepilogo: 'Firma ' + esito + ': Mario Rossi (Ente di Prova S.p.A.), 06/11/2026',
    firme: [{ firmatario: 'Mario Rossi', codice_fiscale: 'RSSMRA80A01H501U', ente_certificatore: 'Ente di Prova S.p.A.',
      tipo: 'firma digitale', esito, motivi: [], data_firma_dichiarata: '2026-11-06T10:00:00+00:00', marca_temporale: null }],
  };
}

/**
 * Motore finto: esito scelto, oppure un errore, oppure un contenuto diverso dal PDF. Restituisce i nomi con cui
 * è stato chiamato apri: il motore deve ricevere il nome vero (.tsd, .m7m), non quello interno dell'archivio.
 */
function finto({ esito = 'valida', errore = null, nomeContenuto = 'sal.pdf', formato = 'p7m' } = {}) {
  const chiamate = [];
  dipendenzeFirma.client = {
    eBustaFirmata: (b, nome) => /\.(p7m|tsd|m7m)$/i.test(String(nome || '')) || b.subarray(0, 4).toString() === 'P7M!',
    ePdfFirmato: (b) => b.subarray(0, 5).toString() === '%PDF-' && b.includes('FIRMA-DENTRO'),
    apri: async (b, nome) => {
      chiamate.push(nome);
      if (errore) throw Object.assign(new Error(errore.messaggio), { code: errore.code });
      if (b.subarray(0, 5).toString() === '%PDF-') {
        // PDF firmato dentro: torna com'è, col rapporto (come il motore vero)
        return { contenuto: b, nomeContenuto: nome, rapporto: { ...rapporto(esito), formato: 'pades', nome_contenuto: nome } };
      }
      return { contenuto: nomeContenuto.endsWith('.pdf') ? b.subarray(4) : Buffer.from('PK\x03\x04'), nomeContenuto,
        rapporto: { ...rapporto(esito), formato } };
    },
  };
  return chiamate;
}

async function invia(nome, contenuto = BUSTA, tipo = 'application/octet-stream') {
  const modulo = new FormData();
  modulo.set('pdf', new Blob([contenuto], { type: tipo }), nome);
  modulo.set('formato', 'xlsx');
  modulo.set('traduttore', 'pcq-econ');
  const res = await fetch(base + '/api/lavori', { method: 'POST', body: modulo });
  return { res, corpo: await res.json() };
}

async function attendiEsito(id, scadenzaMs = 30000) {
  const limite = Date.now() + scadenzaMs;
  while (Date.now() < limite) {
    const { lavoro } = await (await fetch(base + '/api/lavori/' + id)).json();
    if (lavoro.stato === 'pronto' || lavoro.stato === 'errore') return lavoro;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  throw new Error('timeout sul lavoro ' + id);
}

test('busta .p7m -> passo firma -> PDF estratto nella pipeline di sempre', async () => {
  finto();
  const { res, corpo } = await invia('sal.pdf.p7m');
  assert.equal(res.status, 202);
  assert.deepEqual(corpo.lavoro.busta, { nome: 'sal.pdf.p7m', byte: BUSTA.length, file: 'origine.p7m' });
  const lavoro = await attendiEsito(corpo.lavoro.id);
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  assert.deepEqual(lavoro.passi.map((p) => p.nome), ['firma', 'estrazione', 'traduzione', 'rendering']);
  assert.equal(lavoro.firma.esito, 'valida');
  assert.equal(lavoro.firma.firme[0].codiceFiscale, 'RSSMRA80A01H501U');
  assert.equal(lavoro.risultato.righe, 1);
  assert.equal(lavoro.risultato.nome, 'sal__pcq-econ.xlsx');          // nome del PDF, non della busta
  assert.ok(fs.existsSync(archivio.fileDi(lavoro.id, 'origine.p7m')));
  assert.deepEqual(fs.readFileSync(archivio.fileDi(lavoro.id, 'origine.pdf')), PDF);
});

test('firma non valida: il lavoro va avanti e lo segnala; rielabora riverifica dalla busta', async () => {
  finto({ esito: 'non valida' });
  const { corpo } = await invia('sal.pdf.p7m');
  const lavoro = await attendiEsito(corpo.lavoro.id);
  assert.equal(lavoro.stato, 'pronto');
  assert.equal(lavoro.firma.esito, 'non valida');

  finto({ esito: 'valida' });
  const r = await fetch(base + '/api/lavori/' + lavoro.id + '/rielabora', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 202);
  const nuovo = await attendiEsito((await r.json()).lavoro.id);
  assert.equal(nuovo.firma.esito, 'valida');
  assert.ok(nuovo.busta);
});

test('errori chiari: motore non installato, busta rotta, contenuto non PDF', async () => {
  finto({ errore: { code: 'FIRMA_NON_INSTALLATA', messaggio: 'x' } });
  let lavoro = await attendiEsito((await invia('a.pdf.p7m')).corpo.lavoro.id);
  assert.equal(lavoro.stato, 'errore');
  assert.match(lavoro.errore, /installa\.bat/);
  assert.equal(lavoro.passi.find((p) => p.nome === 'firma').stato, 'errore');

  finto({ errore: { code: 'BUSTA_ILLEGGIBILE', messaggio: 'Firma staccata' } });
  lavoro = await attendiEsito((await invia('b.pdf.p7m')).corpo.lavoro.id);
  assert.match(lavoro.errore, /illeggibile: Firma staccata/);

  finto({ nomeContenuto: 'relazione.docx' });
  lavoro = await attendiEsito((await invia('c.docx.p7m')).corpo.lavoro.id);
  assert.match(lavoro.errore, /serve un PDF/);
});

test('altri formati rifiutati con un messaggio che cita i .p7m', async () => {
  finto();
  const { res, corpo } = await invia('offerta.docx', Buffer.from('PK'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(res.status, 400);
  assert.match(corpo.errore, /\.p7m/);
});

test('Da SkyTower: una revisione firmata .p7m diventa un lavoro con la firma verificata', async () => {
  finto();
  const REV = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
  dipendenze.chiama = async (appId, metodo, percorso) => {
    if (percorso.endsWith('/documenti')) {
      return { items: [{ id: 'd1', revision_id: REV, identifier: 'PRJ-COS-ZZ-01-RP-Z-0001', title: 'SAL firmato',
        revision_code: 'C01', filename: 'sal.pdf.p7m', content_type: 'application/pkcs7-mime', size_bytes: BUSTA.length }] };
    }
    if (percorso === '/suite/revisioni/' + REV + '/file') return { dati: BUSTA, tipo: 'application/pkcs7-mime' };
    throw new Error('percorso inatteso ' + percorso);
  };
  const elenco = await (await fetch(base + '/api/skytower/documenti?commessa=101-003')).json();
  assert.equal(elenco.documenti[0].pdf, true);
  assert.equal(elenco.documenti[0].firmato, true);

  const r = await fetch(base + '/api/lavori/da-skytower', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision_id: REV, commessa: '101-003', filename: 'sal.pdf.p7m', traduttore: 'pcq-econ', formato: 'xlsx' }),
  });
  assert.equal(r.status, 202, await r.clone().text());
  const lavoro = await attendiEsito((await r.json()).lavoro.id);
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  assert.equal(lavoro.firma.esito, 'valida');
  assert.equal(lavoro.skytower.revision_id, REV);
});

test('.tsd e .m7m: accettati come le .p7m, archiviati con l\'estensione vera, al motore il nome vero', async () => {
  for (const [nome, ext] of [['sal.pdf.p7m.tsd', 'tsd'], ['SAL.PDF.M7M', 'm7m']]) {
    const chiamate = finto({ formato: ext });
    const { res, corpo } = await invia(nome);
    assert.equal(res.status, 202, JSON.stringify(corpo));
    assert.equal(corpo.lavoro.busta.file, 'origine.' + ext);
    const lavoro = await attendiEsito(corpo.lavoro.id);
    assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
    assert.deepEqual(lavoro.passi.map((p) => p.nome), ['firma', 'estrazione', 'traduzione', 'rendering']);
    assert.equal(lavoro.firma.formato, ext);
    assert.deepEqual(chiamate, [nome]);
    assert.ok(fs.existsSync(archivio.fileDi(lavoro.id, 'origine.' + ext)));
    assert.ok(!fs.existsSync(archivio.fileDi(lavoro.id, 'origine.p7m')));
    assert.equal(lavoro.risultato.nome, 'sal__pcq-econ.xlsx');
  }

  // Rielabora riparte dalla busta col suo nome interno (origine.tsd), non da un origine.p7m che non c'è
  const chiamate = finto({ formato: 'tsd' });
  const primo = await attendiEsito((await invia('verbale.pdf.p7m.tsd')).corpo.lavoro.id);
  const r = await fetch(base + '/api/lavori/' + primo.id + '/rielabora', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 202, await r.clone().text());
  const nuovo = await attendiEsito((await r.json()).lavoro.id);
  assert.equal(nuovo.stato, 'pronto', nuovo.errore || '');
  assert.equal(nuovo.busta.file, 'origine.tsd');
  assert.deepEqual(chiamate, ['verbale.pdf.p7m.tsd', 'verbale.pdf.p7m.tsd']);
});

test('nomi: busta interna con l\'estensione vera, lavori di prima su origine.p7m, nome del PDF senza estensioni di firma', () => {
  assert.equal(archivio.fileBusta('sal.pdf.p7m.tsd'), 'origine.tsd');
  assert.equal(archivio.fileBusta('sal.pdf.p7m'), 'origine.p7m');
  assert.equal(archivio.fileBusta('sal.pdf'), 'origine.p7m');            // busta riconosciuta dal contenuto
  // lavoro del 06/11 senza busta.file: la busta era sempre origine.p7m
  assert.equal(archivio.fileOrigine({ busta: { nome: 'x.pdf.p7m', byte: 1 } }), 'origine.p7m');
  assert.equal(archivio.fileOrigine({ busta: null }), 'origine.pdf');
  assert.equal(nomeSenzaP7m('sal.pdf.p7m.tsd'), 'sal.pdf');
  assert.equal(nomeSenzaP7m('sal.pdf.m7m'), 'sal.pdf');
  assert.equal(nomeSenzaP7m('sal.pdf.p7s'), 'sal.pdf');
});

test('PDF con la firma dentro: passo firma col rapporto, PDF invariato; un PDF normale non chiama il motore', async () => {
  const chiamate = finto();
  const { res, corpo } = await invia('sal.pdf', PADES, 'application/pdf');
  assert.equal(res.status, 202);
  assert.equal(corpo.lavoro.busta, null);
  const lavoro = await attendiEsito(corpo.lavoro.id);
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  assert.equal(lavoro.pdfFirmato, true);
  assert.deepEqual(lavoro.passi.map((p) => [p.nome, p.stato]),
    [['firma', 'ok'], ['estrazione', 'ok'], ['traduzione', 'ok'], ['rendering', 'ok']]);
  assert.equal(lavoro.firma.esito, 'valida');
  assert.equal(lavoro.firma.formato, 'pades');
  assert.equal(lavoro.avvisoFirma, null);
  assert.deepEqual(chiamate, ['sal.pdf']);
  assert.deepEqual(fs.readFileSync(archivio.fileDi(lavoro.id, 'origine.pdf')), PADES);
  assert.equal(lavoro.risultato.righe, 1);

  const normale = await attendiEsito((await invia('altro.pdf', PDF, 'application/pdf')).corpo.lavoro.id);
  assert.equal(normale.stato, 'pronto');
  assert.equal(normale.pdfFirmato, false);
  assert.equal(normale.firma, null);
  assert.deepEqual(normale.passi.map((p) => p.nome), ['estrazione', 'traduzione', 'rendering']);
  assert.deepEqual(chiamate, ['sal.pdf']);                               // nessuna chiamata in più
});

test('PDF firmato dentro e motore in errore: il lavoro va avanti, con l\'avviso', async () => {
  finto({ errore: { code: 'FIRMA_NON_INSTALLATA', messaggio: 'x' } });
  const lavoro = await attendiEsito((await invia('sal.pdf', PADES, 'application/pdf')).corpo.lavoro.id);
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  assert.equal(lavoro.errore, null);
  assert.equal(lavoro.firma, null);
  assert.match(lavoro.avvisoFirma, /firma nel PDF non verificata: componente firma digitale non installato/);
  assert.equal(lavoro.passi.find((p) => p.nome === 'firma').stato, 'avviso');
  assert.match(lavoro.risultato.avvisi[0], /firma nel PDF non verificata/);
  assert.equal(lavoro.risultato.righe, 1);

  // un errore qualunque del motore (non solo "non installato") fa lo stesso
  finto({ errore: { code: 'FIRMA_ERRORE', messaggio: 'tempo scaduto' } });
  const altro = await attendiEsito((await invia('sal.pdf', PADES, 'application/pdf')).corpo.lavoro.id);
  assert.equal(altro.stato, 'pronto');
  assert.match(altro.avvisoFirma, /verifica della firma non riuscita: tempo scaduto/);
});

test('.p7s da solo: rifiutato con il messaggio che dice cosa caricare', async () => {
  finto();
  for (const tipo of ['application/pkcs7-signature', 'application/pdf']) {
    const { res, corpo } = await invia('sal.pdf.p7s', Buffer.from('firme'), tipo);
    assert.equal(res.status, 400);
    assert.equal(corpo.errore, 'Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF');
  }
});

test('Da SkyTower: .tsd fra i PDF firmati, .p7s escluso e rifiutato', async () => {
  const chiamate = finto({ formato: 'tsd' });
  const TSD = '7a1b2c3d-5b7d-4e8a-9c21-7d4e5f6a8b90';
  const P7S = '8b2c3d4e-5b7d-4e8a-9c21-7d4e5f6a8b90';
  dipendenze.chiama = async (appId, metodo, percorso) => {
    if (percorso.endsWith('/documenti')) {
      return { items: [
        { id: 'd1', revision_id: TSD, identifier: 'X-0001', title: 'SAL marcato', revision_code: 'C01',
          filename: 'sal.pdf.p7m.tsd', content_type: 'application/timestamped-data', size_bytes: BUSTA.length },
        { id: 'd2', revision_id: P7S, identifier: 'X-0002', title: 'Firme del SAL', revision_code: 'C01',
          filename: 'sal.pdf.p7s', content_type: 'application/pkcs7-signature', size_bytes: 10 },
      ] };
    }
    if (percorso === '/suite/revisioni/' + TSD + '/file') return { dati: BUSTA, tipo: 'application/timestamped-data' };
    if (percorso === '/suite/revisioni/' + P7S + '/file') return { dati: Buffer.from('firme'), tipo: 'application/pkcs7-signature' };
    throw new Error('percorso inatteso ' + percorso);
  };
  const { documenti } = await (await fetch(base + '/api/skytower/documenti?commessa=101-003')).json();
  assert.deepEqual(documenti.map((d) => [d.filename, d.pdf, d.firmato]),
    [['sal.pdf.p7m.tsd', true, true], ['sal.pdf.p7s', false, false]]);

  const chiedi = (revisionId, filename) => fetch(base + '/api/lavori/da-skytower', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision_id: revisionId, commessa: '101-003', filename, traduttore: 'pcq-econ', formato: 'xlsx' }),
  });
  const r = await chiedi(TSD, 'sal.pdf.p7m.tsd');
  assert.equal(r.status, 202, await r.clone().text());
  const lavoro = await attendiEsito((await r.json()).lavoro.id);
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  assert.equal(lavoro.busta.file, 'origine.tsd');
  assert.deepEqual(chiamate, ['sal.pdf.p7m.tsd']);

  const rifiutato = await chiedi(P7S, 'sal.pdf.p7s');
  assert.equal(rifiutato.status, 415);
  assert.match((await rifiutato.json()).errore, /^Firma staccata \.p7s: serve anche il documento firmato/);
});

// Motore vero: ente certificatore di prova creato da test_firma.py, niente rete. L'interprete e' quello che
// userebbe il Ponte (pythonFirma del client comune): .venv-<NOMEPC> se questo PC ha il suo ambiente, altrimenti
// shared/firma/.venv. Con il percorso fisso su .venv il test falliva sui PC che ricevono la cartella da un altro.
const QUI = path.dirname(fileURLToPath(import.meta.url));
const { pythonFirma } = await import('../../shared/firma/firma.mjs');
const PY = pythonFirma();
test('motore vero: buste .p7m/.tsd/.m7m e PDF firmato dentro (valida e alterata)', { skip: !fs.existsSync(PY) && 'shared/firma non installato' }, async () => {
  dipendenzeFirma.client = clientVero;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-firma-vera-'));
  try {
    execFileSync(PY, [path.join(QUI, '../../shared/firma/test_firma.py'), 'fixture', tmp]);
    fs.mkdirSync(path.join(tmp, 'ancore'));
    fs.copyFileSync(path.join(tmp, 'ente.pem'), path.join(tmp, 'ancore', 'ente.pem'));
    process.env.FIRMA_ANCORE_EXTRA = path.join(tmp, 'ancore');
    process.env.FIRMA_CACHE_DIR = path.join(tmp, 'cache');
    const busta = fs.readFileSync(path.join(tmp, 'firmato.pdf.p7m'));
    const a = await apriBusta(busta, 'sal.pdf.p7m', { rete: false });
    assert.deepEqual(a.pdf, fs.readFileSync(path.join(tmp, 'documento.pdf')));
    assert.equal(a.nomePdf, 'sal.pdf');
    assert.equal(a.firma.esito, 'valida');
    const alterata = await apriBusta(fs.readFileSync(path.join(tmp, 'alterato.pdf.p7m')), 'x.pdf.p7m', { rete: false });
    assert.equal(alterata.firma.esito, 'non valida');

    // .tsd e .m7m: il PDF dentro la busta e la marca della busta come data certa della firma
    for (const [file, nome, formato] of [['firmato.pdf.p7m.tsd', 'sal.pdf.p7m.tsd', 'tsd'], ['firmato.pdf.m7m', 'sal.pdf.m7m', 'm7m']]) {
      const marcata = fs.readFileSync(path.join(tmp, file));
      assert.equal(clientVero.eBustaFirmata(marcata, 'senza-estensione'), true, file + ' riconosciuta dal contenuto');
      const m = await apriBusta(marcata, nome, { rete: false });
      assert.deepEqual(m.pdf, fs.readFileSync(path.join(tmp, 'documento.pdf')), file);
      assert.equal(m.nomePdf, 'sal.pdf');
      assert.equal(m.firma.formato, formato);
      assert.equal(m.firma.esito, 'valida', file + ': ' + m.firma.riepilogo);
      assert.equal(m.firma.firme[0].marcaEsterna, true);
      assert.equal(m.firma.marche.length, 1);
    }

    // PDF firmato dentro: riconosciuto dal contenuto, rapporto PAdES; un PDF normale no
    const pades = fs.readFileSync(path.join(tmp, 'pades.pdf'));
    assert.equal(ePdfFirmato(pades), true);
    assert.equal(clientVero.eBustaFirmata(pades, 'sal.pdf'), false);
    const p = await verificaPdfFirmato(pades, 'sal.pdf', { rete: false });
    assert.equal(p.formato, 'pades');
    assert.equal(p.esito, 'valida', p.riepilogo);
    assert.equal(p.firme[0].firmatario, 'Mario Rossi');
    const normale = fs.readFileSync(path.join(tmp, 'documento.pdf'));
    assert.equal(ePdfFirmato(normale), false);
    assert.equal(await verificaPdfFirmato(normale, 'doc.pdf', { rete: false }), null);
  } finally {
    delete process.env.FIRMA_ANCORE_EXTRA;
    delete process.env.FIRMA_CACHE_DIR;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
