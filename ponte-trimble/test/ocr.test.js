// "><(((º> sabusabu <º)))><"
// Passo "ocr" (voce 54, 01/12/2026): pagine scansionate lette da OCR Documenti con la rotta di suite
// /api/suite/ocr. OCR Documenti è finto (dipendenzeOcr sostituite): nessun programma viene acceso.
// Coperti: conversione pixel -> punti (anche pagina girata e risposta senza dimensioni), PCQ "scansionato"
// costruito dai blocchi del PCQ nativo di prova che deve dare gli stessi controlli (dritto, di traverso e con il
// foglio storto di qualche decimo di grado), la sigla "|" letta al posto di "I", ripieghi (OCR spento, OCR
// Documenti che non si accende o risponde male, pagina vuota) e la pipeline intera via API fino a "pronto".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaPdfPosizionato, pcqDiProva } from './aiuti.js';

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-ocr-test-'));
process.env.COSEDIL_SSO = 'off';
process.env.DATA_DIR = CARTELLA;
process.env.TRIMBLE_CLIENT_ID = '';
process.env.TRIMBLE_CLIENT_SECRET = '';
process.env.PONTE_OCR = '1';        // anche se il .env di questo PC lo spegnesse

const { app } = await import('../server.js');
const { estrai } = await import('../src/pipeline/estrai.js');
const { traduci } = await import('../src/pipeline/traduci.js');
const { dipendenzeOcr, leggiScansioni, scalaPagina, bloccoInElemento, elementiDaBlocchi, stimaInclinazione, QUOTA_BASE } =
  await import('../src/pipeline/ocr.js');
const { sistemaSigle } = await import('../src/pipeline/traduttori/pcq-controlli.js');

const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(() => {
  server.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const vicino = (a, b, tolleranza = 0.05) => assert.ok(Math.abs(a - b) <= tolleranza, `${a} lontano da ${b}`);

/**
 * Riquadro come lo dà PaddleOCR per un elemento nativo (punti, y = linea di base dal basso): ascendenti,
 * discendenti e un po' di margine (alto 1,2 volte il corpo, linea di base a QUOTA_BASE dall'alto), in pixel con la
 * y dall'alto dell'immagine, e uno scarto di qualche decimo di pixel come l'OCR vero.
 * Con `gradi` il foglio è storto: il testo ruota attorno al centro della pagina e il riquadro, dritto come quelli
 * di PaddleOCR, si allarga attorno al testo inclinato.
 */
function bloccoFinto(el, scala, altezzaPt, i, { gradi = 0, larghezzaPt = 842 } = {}) {
  const corpo = el.altezza || 8;
  const scarto = [0, 0.8, -0.8, 0.4, -0.4][i % 5];
  const h = corpo * 1.2;
  const w = el.larghezza;
  let cx = el.x + w / 2;
  let cy = el.y + QUOTA_BASE * h - h / 2;
  let [W, H] = [w, h];
  if (gradi) {
    const r = (gradi * Math.PI) / 180;
    const [dx, dy] = [cx - larghezzaPt / 2, cy - altezzaPt / 2];
    cx = larghezzaPt / 2 + dx * Math.cos(r) - dy * Math.sin(r);
    cy = altezzaPt / 2 + dx * Math.sin(r) + dy * Math.cos(r);
    W = w * Math.cos(r) + h * Math.abs(Math.sin(r));
    H = h * Math.cos(r) + w * Math.abs(Math.sin(r));
  }
  return {
    testo: el.testo,
    conf: 0.97,
    x: (cx - W / 2) * scala + scarto,
    y: (altezzaPt - (cy + H / 2)) * scala + scarto,
    w: W * scala,
    h: H * scala,
  };
}

/** Risposta di OCR Documenti per una pagina: blocchi del PCQ nativo di prova resi alla scala data (e storti). */
async function rispostaDaPcq({ scala, rotazione = 0, gradi = 0 }) {
  const nativo = await estrai(pcqDiProva());
  const pagina = nativo.pagine[0];                                  // 842 x 595, orizzontale
  const blocchi = pagina.righe.flatMap((r) => r.elementi)
    .map((el, i) => bloccoFinto(el, scala, pagina.altezza, i, { gradi, larghezzaPt: pagina.larghezza }));
  return {
    motore: 'paddle',
    nome: 'pcq.pdf',
    pagine: [{
      numero: 1, nativa: false, testo: '', conf: 0.97, rotazione, blocchi,
      larghezza: Math.round(pagina.larghezza * scala), altezza: Math.round(pagina.altezza * scala),
    }],
  };
}

/** OCR Documenti finto: risposta (o errore) scelta, e le chiamate ricevute. erroriPrima = chiamate che falliscono. */
function finto({ acceso = true, risposta = null, errore = null, erroriPrima = 0 } = {}) {
  const chiamate = { accendi: 0, chiama: [], pause: 0 };
  dipendenzeOcr.accendi = async (app) => { chiamate.accendi++; assert.equal(app, 'ocr'); return acceso; };
  dipendenzeOcr.pausa = async () => { chiamate.pause++; };
  dipendenzeOcr.chiama = async (...a) => {
    chiamate.chiama.push(a);
    if (errore && (!erroriPrima || chiamate.chiama.length <= erroriPrima)) throw errore;
    return risposta;
  };
  return chiamate;
}

// errore di rete come lo dà suite_link.chiama (SuiteError 503)
const cadutaRete = () => Object.assign(new Error('x'), { stato: 503, messaggio: 'OCR Documenti non raggiungibile (ECONNRESET): è spenta? Aprila dal portale.' });

// pagina bianca: nessun livello di testo, come una scansione (orizzontale come i PCQ, o verticale)
const scansione = (verticale = false) => creaPdfPosizionato([], verticale ? { larghezza: 595, altezza: 842 } : {});

test('ocr: un blocco in pixel diventa un elemento in punti, y = linea di base dal basso', () => {
  const scala = 300 / 72;
  const { scala: s, larghezza, altezza } = scalaPagina({ larghezza: 842, altezza: 595 }, { larghezza: 3508, altezza: 2479, rotazione: 0 });
  vicino(s, 3508 / 842, 1e-9);
  vicino(larghezza, 842);
  vicino(altezza, 595, 0.2);
  // "POS." a x=31, base a y=443, corpo 8
  const blocco = bloccoFinto({ testo: 'POS.', x: 31, y: 443, larghezza: 17.8, altezza: 8 }, scala, 595, 0);
  const el = bloccoInElemento(blocco, scala, 595);
  assert.equal(el.testo, 'POS.');
  vicino(el.x, 31);
  vicino(el.y, 443);
  vicino(el.larghezza, 17.8);
  vicino(el.altezza, 9.6);
});

test('ocr: pagina raddrizzata di 90 gradi -> dimensioni scambiate rispetto al PDF', () => {
  // PCQ orizzontale scansionato in verticale: PDF 595 x 842, OCR Documenti lo gira e rende 3300 x 2332
  const r = scalaPagina({ larghezza: 595, altezza: 842 }, { larghezza: 3300, altezza: 2332, rotazione: 90 });
  vicino(r.scala, 3300 / 842, 1e-9);
  vicino(r.larghezza, 842);
  vicino(r.altezza, 595, 0.2);
  // risposta senza dimensioni (PNG illeggibile): scala della resa di OCR Documenti, pagina girata
  const senza = scalaPagina({ larghezza: 595, altezza: 842 }, { larghezza: null, altezza: null, rotazione: 270 });
  vicino(senza.scala, 3300 / 842, 1e-9);
  assert.deepEqual([senza.larghezza, senza.altezza], [842, 595]);
  // blocchi vuoti o senza coordinate si scartano, il resto si ordina in righe dopo
  const { elementi } = elementiDaBlocchi({ larghezza: 3300, altezza: 2332, rotazione: 90, blocchi: [
    { testo: ' ', conf: 0.9, x: 1, y: 1, w: 1, h: 1 }, { testo: 'ok', conf: 0.9, x: 10, y: 20, w: 30, h: 40 }, { testo: 'x', conf: 0.9 },
  ] }, { larghezza: 595, altezza: 842 });
  assert.deepEqual(elementi.map((e) => e.testo), ['ok']);
});

test('ocr: PCQ scansionato (300 dpi) -> stessi controlli del PDF nativo', async () => {
  const atteso = await traduci('pcq-controlli', await estrai(pcqDiProva()));
  assert.equal(atteso.record.length, 2);

  const risposta = await rispostaDaPcq({ scala: 300 / 72 });
  const chiamate = finto({ risposta });
  const estratto = await estrai(scansione());
  assert.equal(estratto.pagine[0].scansione, true);
  const esito = await leggiScansioni(scansione(), estratto, { nome: 'pcq.pdf', attivo: true });

  assert.equal(esito.stato, 'letto');
  assert.deepEqual(esito.pagine, [1]);
  vicino(esito.conf, 0.97, 1e-9);
  // una sola chiamata, col PDF intero e ?pagine= fino all'ultima scansione
  assert.equal(chiamate.accendi, 1);
  const [appId, metodo, percorso, opz] = chiamate.chiama[0];
  assert.deepEqual([appId, metodo, percorso], ['ocr', 'POST', '/api/suite/ocr']);
  assert.equal(opz.corpoFile.tipo, 'application/pdf');
  assert.equal(opz.corpoFile.nome, 'pcq.pdf');
  assert.equal(opz.parametri.pagine, 1);
  assert.ok(opz.timeout >= 600000);

  const pagina = estratto.pagine[0];
  assert.deepEqual(pagina.ocr, { conf: 0.97, rotazione: 0, inclinazione: 0, blocchi: risposta.pagine[0].blocchi.length });
  vicino(pagina.larghezza, 842);
  const tradotto = await traduci('pcq-controlli', estratto);
  assert.deepEqual(tradotto.record, atteso.record);
  assert.deepEqual(tradotto.intestazione, atteso.intestazione);
  // l'avviso "serve OCR" sparisce, al suo posto quello da ricontrollare con la confidenza
  assert.doesNotMatch(tradotto.avvisi.join(' '), /serve OCR/);
  assert.deepEqual(tradotto.avvisi, ["pagina 1 letta con l'OCR (confidenza media 97%): ricontrollare i valori prima della consegna"]);
});

test('ocr: PCQ scansionato di traverso (rotazione 90) -> stessi controlli', async () => {
  const atteso = await traduci('pcq-controlli', await estrai(pcqDiProva()));
  // resa di OCR Documenti: lato lungo 3300 px; il PDF è verticale, la pagina raddrizzata orizzontale
  finto({ risposta: await rispostaDaPcq({ scala: 3300 / 842, rotazione: 90 }) });
  const estratto = await estrai(scansione(true));
  await leggiScansioni(scansione(true), estratto, { attivo: true });
  assert.equal(estratto.pagine[0].ocr.rotazione, 90);
  vicino(estratto.pagine[0].larghezza, 842, 0.2);
  vicino(estratto.pagine[0].altezza, 595, 0.2);
  const tradotto = await traduci('pcq-controlli', estratto);
  assert.deepEqual(tradotto.record, atteso.record);
});

test('ocr: foglio storto nello scanner (1 grado e -0,6) -> raddrizzato, stessi controlli', async () => {
  const atteso = await traduci('pcq-controlli', await estrai(pcqDiProva()));
  for (const gradi of [1, -0.6]) {
    finto({ risposta: await rispostaDaPcq({ scala: 3300 / 842, gradi }) });
    const estratto = await estrai(scansione());
    await leggiScansioni(scansione(), estratto, { attivo: true });
    vicino(estratto.pagine[0].ocr.inclinazione, gradi, 0.051);
    const tradotto = await traduci('pcq-controlli', estratto);
    assert.deepEqual(tradotto.record, atteso.record, `inclinazione ${gradi}`);
    assert.deepEqual(tradotto.intestazione, atteso.intestazione, `inclinazione ${gradi}`);
  }
});

test('ocr: stimaInclinazione lascia dritta una pagina dritta e non inventa angoli con pochi blocchi', () => {
  // tre righe da dieci testi ciascuna, perfettamente orizzontali
  const righe = [100, 200, 300].flatMap((y) => Array.from({ length: 10 }, (_, i) => ({ x: 30 + i * 80, y })));
  assert.equal(stimaInclinazione(righe), 0);
  // pendenza di 0,5 gradi
  const storte = righe.map((c) => ({ x: c.x, y: c.y + c.x * Math.tan((0.5 * Math.PI) / 180) }));
  vicino(stimaInclinazione(storte), 0.5, 0.051);
  assert.equal(stimaInclinazione(storte.slice(0, 5)), 0);
});

test('pcq-controlli: sigla della tipologia letta male dall\'OCR ("|" per "I")', () => {
  assert.equal(sistemaSigle('|'), 'I');
  assert.equal(sistemaSigle('l/D'), 'I/D');
  assert.equal(sistemaSigle('C / 1'), 'C / I');
  assert.equal(sistemaSigle('C/D'), 'C/D');
  assert.equal(sistemaSigle(''), '');
});

test('ocr: ripieghi -> la pagina resta com\'era con l\'avviso di sempre e il perché', async () => {
  // OCR Documenti che non si accende: nessuna chiamata, pagina senza righe
  let chiamate = finto({ acceso: false });
  let estratto = await estrai(scansione());
  let esito = await leggiScansioni(scansione(), estratto, { attivo: true });
  assert.equal(esito.stato, 'non acceso');
  assert.equal(chiamate.chiama.length, 0);
  assert.deepEqual(estratto.pagine[0].righe, []);
  let tradotto = await traduci('pcq-controlli', estratto);
  assert.equal(tradotto.record.length, 0);
  assert.match(tradotto.avvisi.join(' | '), /probabile scansione, serve OCR/);
  assert.match(tradotto.avvisi.join(' | '), /OCR Documenti non si è acceso .*: pagina 1 scansionata non letta/);
  assert.match(tradotto.avvisi.join(' | '), /se il PDF e' una scansione serve prima l'OCR/);

  // acceso ma in errore (SuiteError 503: worker PaddleOCR assente)
  chiamate = finto({ errore: Object.assign(new Error('x'), { stato: 503, messaggio: 'OCR non riuscito: worker assente' }) });
  estratto = await estrai(scansione());
  esito = await leggiScansioni(scansione(), estratto, { attivo: true });
  assert.equal(esito.stato, 'errore');
  assert.equal(chiamate.chiama.length, 1);                          // errore dato da OCR Documenti: niente secondo giro
  assert.match(esito.avviso, /OCR non riuscito \(OCR non riuscito: worker assente\)/);
  assert.match(estratto.avvisi.join(' | '), /serve OCR/);

  // connessione caduta subito dopo l'accensione: un secondo tentativo, poi va
  chiamate = finto({ errore: cadutaRete(), erroriPrima: 1, risposta: await rispostaDaPcq({ scala: 3300 / 842 }) });
  esito = await leggiScansioni(scansione(), await estrai(scansione()), { attivo: true });
  assert.equal(esito.stato, 'letto');
  assert.deepEqual([chiamate.chiama.length, chiamate.pause], [2, 1]);
  // caduta anche al secondo giro: errore, non un terzo tentativo
  chiamate = finto({ errore: cadutaRete() });
  esito = await leggiScansioni(scansione(), await estrai(scansione()), { attivo: true });
  assert.equal(esito.stato, 'errore');
  assert.equal(chiamate.chiama.length, 2);

  // risposta senza pagine = errore, non eccezione
  finto({ risposta: { motore: 'paddle' } });
  esito = await leggiScansioni(scansione(), await estrai(scansione()), { attivo: true });
  assert.equal(esito.stato, 'errore');

  // PONTE_OCR=0: niente chiamate, solo l'avviso
  chiamate = finto();
  estratto = await estrai(scansione());
  esito = await leggiScansioni(scansione(), estratto, { attivo: false });
  assert.equal(esito.stato, 'spento');
  assert.equal(chiamate.accendi + chiamate.chiama.length, 0);
  assert.match(estratto.avvisi.join(' | '), /PONTE_OCR=0/);

  // scansione bianca anche per l'OCR: avviso dedicato al posto di "serve OCR"
  finto({ risposta: { motore: 'paddle', pagine: [{ numero: 1, nativa: false, testo: '', conf: null, larghezza: 3300, altezza: 2332, rotazione: 0, blocchi: [] }] } });
  estratto = await estrai(scansione());
  esito = await leggiScansioni(scansione(), estratto, { attivo: true });
  assert.equal(esito.stato, 'vuoto');
  assert.deepEqual(estratto.avvisi, ["pagina 1: scansione senza testo leggibile, nemmeno con l'OCR"]);

  // PDF col testo: nessuna pagina da leggere, nessuna chiamata
  chiamate = finto();
  assert.equal(await leggiScansioni(pcqDiProva(), await estrai(pcqDiProva()), { attivo: true }), null);
  assert.equal(chiamate.accendi, 0);
});

async function invia(nome, contenuto) {
  const modulo = new FormData();
  modulo.set('pdf', new Blob([contenuto], { type: 'application/pdf' }), nome);
  modulo.set('formato', 'xlsx');
  modulo.set('traduttore', 'pcq-controlli');
  const res = await fetch(base + '/api/lavori', { method: 'POST', body: modulo });
  assert.equal(res.status, 202);
  return (await res.json()).lavoro.id;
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

test('pipeline: PCQ scansionato -> passo "ocr", controlli estratti, origine.ocr per il bollino', async () => {
  finto({ risposta: await rispostaDaPcq({ scala: 3300 / 842 }) });
  const lavoro = await attendiEsito(await invia('pcq-scansionato.pdf', scansione()));
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  assert.deepEqual(lavoro.passi.map((p) => [p.nome, p.stato]),
    [['estrazione', 'ok'], ['ocr', 'ok'], ['traduzione', 'ok'], ['rendering', 'ok']]);
  assert.equal(lavoro.risultato.righe, 2);
  assert.equal(lavoro.origine.senzaTesto, 1);
  assert.deepEqual(lavoro.origine.ocr, { stato: 'letto', pagine: [1], richieste: [1], conf: 0.97, avviso: null });
  assert.match(lavoro.risultato.avvisi.join(' '), /pagina 1 letta con l'OCR/);
});

test('pipeline: OCR Documenti spento -> lavoro "pronto" con l\'avviso, passo "ocr" in giallo', async () => {
  finto({ acceso: false });
  const lavoro = await attendiEsito(await invia('pcq-scansionato.pdf', scansione()));
  assert.equal(lavoro.stato, 'pronto', lavoro.errore || '');
  const ocr = lavoro.passi.find((p) => p.nome === 'ocr');
  assert.equal(ocr.stato, 'avviso');
  assert.match(ocr.errore, /non si è acceso/);
  assert.equal(lavoro.risultato.righe, 0);
  assert.equal(lavoro.origine.ocr.stato, 'non acceso');
  assert.match(lavoro.risultato.avvisi.join(' | '), /serve OCR.*non si è acceso|non si è acceso.*serve OCR/);
});

test('pipeline: PDF col testo -> nessun passo "ocr"', async () => {
  const chiamate = finto();
  const lavoro = await attendiEsito(await invia('pcq.pdf', pcqDiProva()));
  assert.equal(lavoro.stato, 'pronto');
  assert.deepEqual(lavoro.passi.map((p) => p.nome), ['estrazione', 'traduzione', 'rendering']);
  assert.equal(lavoro.origine.ocr, undefined);
  assert.equal(chiamate.accendi, 0);
});
