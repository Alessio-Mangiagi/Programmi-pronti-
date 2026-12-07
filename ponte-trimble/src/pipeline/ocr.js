// "><(((º> sabusabu <º)))><"
// Passo "ocr" della pipeline (voce 54, 01/12/2026): le pagine senza livello di testo (scansioni: nel corpus reale
// 10 PCQ su 11) si fanno leggere a OCR Documenti, che fa girare PaddleOCR una volta sola per tutta la suite sulla
// scheda video (rotta di suite POST /api/suite/ocr, shared/suite/CONTRATTI.md §13). I blocchi letti diventano
// elementi nello STESSO sistema di coordinate di estrai.js: il traduttore lavora sulla scansione come se il PDF
// avesse il testo, e nessun traduttore deve sapere dell'OCR.
//
// Sistema di coordinate (deciso qui, vale per tutte le pagine lette con l'OCR):
//  - estrai.js usa x,y di pdfjs (transform[4], transform[5]): punti PDF, origine in BASSO a sinistra, y = linea di
//    base del testo, che cresce verso l'alto; larghezza = larghezza del testo in punti;
//  - OCR Documenti dà riquadri {x, y, w, h} in pixel dell'immagine (origine in ALTO a sinistra, y verso il basso)
//    resa a ~300 dpi (lato lungo max 3300 px) e già raddrizzata della `rotazione` (90/180/270, antioraria);
//  - scala px/punto = lato lungo dell'immagine / lato lungo della pagina PDF: la resa non cambia le proporzioni e
//    il lato lungo resta lo stesso anche girando la pagina, quindi vale con qualunque rotazione e risoluzione;
//  - si ribalta l'asse y e si mette la linea di base dentro il riquadro (QUOTA_BASE);
//  - foglio storto sul piano dello scanner (qualche decimo di grado, fino a 1-2): OCR Documenti raddrizza solo i
//    quarti di giro, e già 1 grado su una pagina larga 842 punti sposta una riga di 15 punti da un capo all'altro
//    (prova dal vivo: 0 controlli su 6). Si stima l'inclinazione dai centri dei blocchi (stimaInclinazione) e si
//    ruotano le coordinate attorno al centro della pagina, prima di ricostruire le righe;
//  - la pagina che vede il traduttore è quella RADDRIZZATA, come la legge una persona: larghezza e altezza della
//    pagina diventano quelle dell'immagine raddrizzata in punti (scambiate rispetto al PDF se OCR Documenti l'ha
//    girata di 90 o 270 gradi). Non si riporta la pagina al verso del PDF: un PCQ scansionato di traverso deve dare
//    le stesse colonne di quello dritto, e il traduttore ragiona solo su "a destra di" e "sotto a".
// Le pagine native (col testo dentro) non passano di qui e restano come le dà pdfjs.
//
// Mai bloccante: OCR Documenti spento, non installato o in errore = la pagina resta senza righe con l'avviso di
// sempre ("serve OCR") più il perché, e il lavoro arriva comunque a "pronto".
import { createRequire } from 'node:module';
import { CONFIG } from '../config.js';
import { raggruppaInRighe, eAvvisoScansione } from './estrai.js';

const require = createRequire(import.meta.url);
const suite = require('../../../shared/suite/suite_link.js');

// Sostituibili nei test (OCR Documenti finto), come le dipendenze di SkyTower e della firma.
export const dipendenzeOcr = {
  accendi: (app) => suite.accendi(app),
  chiama: (...a) => suite.chiama(...a),
  pausa: (ms) => new Promise((ok) => setTimeout(ok, ms)),
};

/**
 * Attesa prima del secondo tentativo quando la connessione cade. Prova dal vivo del 01/12/2026: con OCR Documenti
 * appena acceso da accendi() la prima richiesta è finita in ECONNRESET (il ping rispondeva già), la seconda è
 * andata. Un errore che OCR Documenti dà lui (503 "OCR non riuscito", 401, 415) non si ritenta.
 */
const ATTESA_RIPROVA_MS = 5000;

/** Tempo massimo della lettura: PaddleOCR su una ventina di pagine sta ben sotto, su CPU (senza scheda) no. */
const TIMEOUT_OCR_MS = 600000;
/** Limite della rotta di suite (PAGINE_MAX in ocr-documenti/server/suite-ocr.ts). */
const PAGINE_MAX = 200;
/** Scala della resa di OCR Documenti (tools/render_pdf.py): serve solo se la risposta non dà le dimensioni. */
const MAX_PX = 3300;
const MAX_SCALA = 4;
/**
 * Dove sta la linea di base dentro il riquadro di PaddleOCR, come frazione dell'altezza dall'alto. Il riquadro
 * prende ascendenti, discendenti e un po' di margine: 0,83 è la mediana misurata nella prova dal vivo del
 * 01/12/2026 (PCQ di prova reso in immagine a 300 dpi e riletto: 0,829 e 0,825 su 63 e 42 testi abbinati al PDF
 * nativo). Conta poco: sposta tutte le righe della stessa quantità, il traduttore guarda le distanze.
 */
export const QUOTA_BASE = 0.83;
/** Inclinazione cercata, in gradi: un foglio storto nello scanner sta entro 1-2 gradi, oltre è un'altra storia. */
const INCLINAZIONE_MAX = 3;
const PASSO_INCLINAZIONE = 0.05;
/** Con pochi blocchi (copertina con firma e timbro) la stima non è affidabile: si lascia la pagina com'è. */
const MIN_BLOCCHI_INCLINAZIONE = 8;
/** Scarto in punti fra due testi della stessa riga dopo il raddrizzamento (rumore dell'OCR ~0,3 punti). */
const SIGMA_RIGA = 0.6;
/** Sotto questa confidenza la pagina è segnalata come poco sicura negli avvisi. */
const CONF_BASSA = 0.8;

const arrotonda = (v) => Math.round(v * 100) / 100;
const percento = (c) => Math.round(c * 100) + '%';
const elencoPagine = (numeri) => (numeri.length === 1 ? `pagina ${numeri[0]}` : `pagine ${numeri.join(', ')}`);

/**
 * Scala px/punto e dimensioni in punti della pagina raddrizzata.
 * @param {{larghezza:number, altezza:number}} paginaPdf  pagina di estrai.js (viewport di pdfjs a scala 1)
 * @param {{larghezza?:number, altezza?:number, rotazione?:number}} paginaOcr  pagina della risposta di OCR Documenti
 */
export function scalaPagina(paginaPdf, paginaOcr) {
  const latoPdf = Math.max(paginaPdf.larghezza, paginaPdf.altezza);
  const girata = paginaOcr.rotazione === 90 || paginaOcr.rotazione === 270;
  if (paginaOcr.larghezza > 0 && paginaOcr.altezza > 0) {
    const scala = Math.max(paginaOcr.larghezza, paginaOcr.altezza) / latoPdf;
    return { scala, larghezza: paginaOcr.larghezza / scala, altezza: paginaOcr.altezza / scala };
  }
  // Risposta senza dimensioni (PNG illeggibile da OCR Documenti): la scala è quella della sua resa e la pagina
  // raddrizzata è quella del PDF, girata se la rotazione è di un quarto di giro.
  const scala = Math.min(MAX_SCALA, MAX_PX / latoPdf);
  return girata
    ? { scala, larghezza: paginaPdf.altezza, altezza: paginaPdf.larghezza }
    : { scala, larghezza: paginaPdf.larghezza, altezza: paginaPdf.altezza };
}

/**
 * Inclinazione del foglio, in gradi (positiva = righe che salgono verso destra), dai centri dei blocchi in punti
 * (y verso l'alto). Si provano gli angoli da -3 a +3 gradi e vince quello che mette più testi alla stessa altezza
 * dopo aver tolto la pendenza (y - x·tan): su un modulo a tabella le righe sono tante e lunghe, l'angolo giusto le
 * allinea tutte insieme. A parità vince l'angolo più vicino a zero, così una pagina dritta resta dritta.
 * @param {Array<{x:number, y:number}>} centri
 */
export function stimaInclinazione(centri) {
  if (centri.length < MIN_BLOCCHI_INCLINAZIONE) return 0;
  const doppiaVarianza = 2 * SIGMA_RIGA ** 2;
  const finestra = 3 * SIGMA_RIGA;
  const angoli = [0];
  for (let g = PASSO_INCLINAZIONE; g <= INCLINAZIONE_MAX + 1e-9; g += PASSO_INCLINAZIONE) angoli.push(g, -g);
  let migliore = { gradi: 0, punteggio: -1 };
  for (const gradi of angoli) {
    const t = Math.tan((gradi * Math.PI) / 180);
    const quote = centri.map((c) => c.y - c.x * t).sort((a, b) => a - b);
    // coppie di testi alla stessa altezza, pesate con una campana: ordinate, basta guardare i vicini
    let punteggio = 0;
    for (let i = 0; i < quote.length; i++) {
      for (let j = i + 1; j < quote.length && quote[j] - quote[i] < finestra; j++) {
        punteggio += Math.exp(-((quote[j] - quote[i]) ** 2) / doppiaVarianza);
      }
    }
    if (punteggio > migliore.punteggio * (1 + 1e-6)) migliore = { gradi, punteggio };
  }
  return Math.round(migliore.gradi * 100) / 100;
}

/**
 * Un blocco di OCR Documenti (pixel, y dall'alto) -> un elemento di estrai.js (punti, y = linea di base dal basso).
 * Con `gradi` il centro del blocco ruota attorno al centro della pagina di -gradi (foglio raddrizzato) e il
 * riquadro torna quello del testo: il riquadro dritto di un testo inclinato è più alto e più largo del testo.
 * @param {object} b  blocco {testo, conf, x, y, w, h}
 * @param {number} scala  pixel per punto
 * @param {number} altezzaPagina  in punti
 * @param {{gradi?:number, larghezzaPagina?:number}} [raddrizza]
 */
export function bloccoInElemento(b, scala, altezzaPagina, { gradi = 0, larghezzaPagina = 0 } = {}) {
  let cx = (b.x + b.w / 2) / scala;
  let cy = altezzaPagina - (b.y + b.h / 2) / scala;
  let larghezza = b.w / scala;
  let altezza = b.h / scala;
  if (gradi) {
    const r = (gradi * Math.PI) / 180;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    const dx = cx - larghezzaPagina / 2;
    const dy = cy - altezzaPagina / 2;
    cx = larghezzaPagina / 2 + dx * cos + dy * sin;
    cy = altezzaPagina / 2 - dx * sin + dy * cos;
    // riquadro W x H di un testo w x h inclinato: W = w·cos + h·sin, H = h·cos + w·sin -> si risolve per w e h
    const s = Math.abs(sin);
    const det = cos * cos - s * s;
    const w = (larghezza * cos - altezza * s) / det;
    const h = (altezza * cos - larghezza * s) / det;
    larghezza = w > 0 ? w : larghezza;
    altezza = h > altezza * 0.3 ? h : altezza * 0.3;      // testo corto e storto: il conto va sotto, si tiene un minimo
  }
  return {
    testo: String(b.testo),
    x: arrotonda(cx - larghezza / 2),
    // linea di base: QUOTA_BASE dell'altezza dall'alto del riquadro, cioè (QUOTA_BASE - 0,5) sotto il centro
    y: arrotonda(cy - (QUOTA_BASE - 0.5) * altezza),
    larghezza: arrotonda(larghezza),
    altezza: arrotonda(altezza),
    conf: b.conf,
  };
}

/** Blocchi di una pagina della risposta -> elementi, dimensioni (punti) e inclinazione della pagina raddrizzata. */
export function elementiDaBlocchi(paginaOcr, paginaPdf) {
  const { scala, larghezza, altezza } = scalaPagina(paginaPdf, paginaOcr);
  const blocchi = (paginaOcr.blocchi || [])
    .filter((b) => String(b?.testo ?? '').trim() !== '' && [b.x, b.y, b.w, b.h].every(Number.isFinite));
  // centri in punti, y verso l'alto: la stessa geometria su cui ragiona il traduttore
  const gradi = stimaInclinazione(blocchi.map((b) => ({ x: (b.x + b.w / 2) / scala, y: altezza - (b.y + b.h / 2) / scala })));
  const elementi = blocchi.map((b) => bloccoInElemento(b, scala, altezza, { gradi, larghezzaPagina: larghezza }));
  return { elementi, larghezza: arrotonda(larghezza), altezza: arrotonda(altezza), inclinazione: gradi };
}

/** Confidenza media pesata sulla lunghezza del testo, come fa OCR Documenti per la pagina. */
function confMedia(blocchi) {
  const peso = blocchi.reduce((t, b) => t + String(b.testo).length, 0);
  if (!peso) return null;
  return Math.round((blocchi.reduce((t, b) => t + (Number(b.conf) || 0) * String(b.testo).length, 0) / peso) * 1000) / 1000;
}

/**
 * Legge con OCR Documenti le pagine scansionate dell'estratto e le rimpiazza con le righe ricostruite dai blocchi.
 * Modifica `estratto` sul posto (pagine e avvisi) e dice com'è andata.
 *
 * @param {Buffer} pdf  il PDF intero: la rotta di suite vuole il file, ?pagine=N si ferma all'ultima scansione
 * @param {object} estratto  uscita di estrai()
 * @param {{nome?:string, tolleranzaRiga?:number, attivo?:boolean}} [opzioni]
 * @returns {Promise<null|{stato:string, richieste:number[], pagine:number[], conf:number|null, motore?:string,
 *   avviso:string|null}>}  null = nessuna pagina scansionata. stato: letto | vuoto | spento | non acceso | errore
 */
export async function leggiScansioni(pdf, estratto, { nome = 'documento.pdf', tolleranzaRiga, attivo = CONFIG.ocr.attivo } = {}) {
  const scansioni = estratto.pagine.filter((p) => p.scansione);
  if (!scansioni.length) return null;
  const richieste = scansioni.map((p) => p.numero);
  const esito = { stato: '', richieste, pagine: [], conf: null, avviso: null };
  // La pagina non letta resta com'era (avviso "serve OCR" compreso): qui si aggiunge solo il perché.
  const nonLette = (stato, perche, consiglio = '') => {
    esito.stato = stato;
    const e = richieste.length === 1 ? 'a' : 'e';
    esito.avviso = `${perche}: ${elencoPagine(richieste)} scansionat${e} non lett${e}` + (consiglio ? ` — ${consiglio}` : '');
    estratto.avvisi.push(esito.avviso);
    return esito;
  };

  if (!attivo) return nonLette('spento', 'OCR automatico spento (PONTE_OCR=0)');

  let acceso = false;
  try {
    // ~15-20 s se OCR Documenti è spento (lo accende suite_link come fa il portale); subito se è già acceso
    acceso = await dipendenzeOcr.accendi('ocr');
  } catch { /* accendi() non dovrebbe lanciare: comunque vale come "non acceso" */ }
  if (!acceso) return nonLette('non acceso', 'OCR Documenti non si è acceso (non installato su questo PC o non risponde)', 'Rielabora quando è acceso');

  const leggi = () => dipendenzeOcr.chiama('ocr', 'POST', '/api/suite/ocr', {
    corpoFile: { dati: pdf, tipo: 'application/pdf', nome },
    // le pagine native prima dell'ultima scansione tornano "nativa" senza OCR: costano solo la resa
    parametri: { pagine: Math.min(PAGINE_MAX, Math.max(...richieste)) },
    timeout: TIMEOUT_OCR_MS,
  });
  let risposta;
  try {
    try {
      risposta = await leggi();
    } catch (e) {
      // connessione caduta (suite_link: 503 "non raggiungibile"), tipico subito dopo l'accensione: un altro giro
      if (!(e?.stato === 503 && /non raggiungibile/i.test(e?.messaggio || ''))) throw e;
      await dipendenzeOcr.pausa(ATTESA_RIPROVA_MS);
      risposta = await leggi();
    }
    if (!Array.isArray(risposta?.pagine)) throw new Error('risposta senza pagine');
  } catch (e) {
    // SuiteError: 503 OCR Documenti giù o worker PaddleOCR assente, 401 token, 415 formato
    return nonLette('errore', `OCR non riuscito (${e?.messaggio || e?.message || e})`, 'Rielabora per riprovare');
  }

  const blocchiLetti = [];
  const vuote = [];
  const pocoSicure = [];
  for (const pagina of scansioni) {
    const letta = risposta.pagine.find((r) => r.numero === pagina.numero);
    // pagina assente (oltre il limite) o che per OCR Documenti ha testo suo: resta quella di pdfjs
    if (!letta || letta.nativa) continue;
    const { elementi, larghezza, altezza, inclinazione } = elementiDaBlocchi(letta, pagina);
    if (!elementi.length) {
      vuote.push(pagina.numero);
      continue;
    }
    pagina.larghezza = larghezza;
    pagina.altezza = altezza;
    pagina.righe = raggruppaInRighe(elementi, tolleranzaRiga);
    // inclinazione: gradi tolti al foglio storto (diagnostica in estratto.json)
    pagina.ocr = { conf: letta.conf ?? confMedia(letta.blocchi), rotazione: letta.rotazione || 0, inclinazione, blocchi: elementi.length };
    blocchiLetti.push(...letta.blocchi.filter((b) => String(b?.testo ?? '').trim()));
    // l'avviso "serve OCR" non vale più per questa pagina
    estratto.avvisi = estratto.avvisi.filter((a) => !eAvvisoScansione(a, pagina.numero));
    esito.pagine.push(pagina.numero);
    if (pagina.ocr.conf != null && pagina.ocr.conf < CONF_BASSA) pocoSicure.push(`pag. ${pagina.numero} (${percento(pagina.ocr.conf)})`);
  }

  esito.motore = risposta.motore;
  esito.conf = confMedia(blocchiLetti);
  for (const n of vuote) {
    estratto.avvisi = estratto.avvisi.filter((a) => !eAvvisoScansione(a, n));
    estratto.avvisi.push(`pagina ${n}: scansione senza testo leggibile, nemmeno con l'OCR`);
  }
  if (!esito.pagine.length) {
    esito.stato = 'vuoto';
    esito.avviso = vuote.length
      ? `OCR Documenti non ha trovato testo nelle ${elencoPagine(vuote)}`
      : 'OCR Documenti non ha letto nessuna delle pagine scansionate';
    if (!vuote.length) estratto.avvisi.push(esito.avviso);
    return esito;
  }
  esito.stato = 'letto';
  // Il testo letto con l'OCR va guardato da una persona prima della consegna: lo si dice una volta sola, con la
  // confidenza media, più le pagine che PaddleOCR ha letto male (timbri, firme, fotocopie sbiadite).
  const n = esito.pagine.length;
  estratto.avvisi.push(`${elencoPagine(esito.pagine)} lett${n === 1 ? 'a' : 'e'} con l'OCR` +
    (esito.conf != null ? ` (confidenza media ${percento(esito.conf)})` : '') + ': ricontrollare i valori prima della consegna' +
    (pocoSicure.length ? `; poco leggibil${pocoSicure.length === 1 ? 'e' : 'i'}: ${pocoSicure.join(', ')}` : ''));
  return esito;
}
