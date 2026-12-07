// "><(((º> sabusabu <º)))><"
/**
 * estrazione.ts — dal file al testo.
 *
 * Due strade, decise dal file stesso: se il PDF ha già testo selezionabile lo
 * si legge (gratis e perfetto), altrimenti è una scansione e passa dall'OCR
 * (lento e imperfetto). La soglia che separa i due casi sta in config.json
 * ("sogliaTestoNativo"): un PDF fatto di fotografie restituisce quasi zero
 * caratteri, uno vero ne restituisce migliaia.
 *
 * La coda è seriale di proposito: l'OCR satura la CPU, farne tre insieme non
 * fa finire prima e fa sembrare il server bloccato.
 */
import fs from 'fs';
import path from 'path';
import { Documento, PaginaTesto } from '../tipi';
import { config } from '../config';
import logger from './../utils/logger';
import { estrazioneDuration } from '../utils/metrics';
import {
  aggiornaDocumento,
  elencaDocumenti,
  percorsoContenuto,
  salvaTesto,
  trovaDocumento,
} from '../models/archivio';
import { leggiConOcr } from './ocr';
import { indicizza } from './indice';
import { apriBusta, ePdfFirmato, verificaPdfFirmato } from './firma';

const coda: string[] = [];
let inCorso = false;

/** Mette il documento in coda e torna subito: l'upload non aspetta l'OCR. */
export function accodaEstrazione(documentoId: string): void {
  if (!coda.includes(documentoId)) coda.push(documentoId);
  void scorriCoda();
}

export function documentiInCoda(): number {
  return coda.length + (inCorso ? 1 : 0);
}

async function scorriCoda(): Promise<void> {
  if (inCorso) return;
  inCorso = true;
  try {
    while (coda.length > 0) {
      const id = coda.shift()!;
      try {
        await elaboraDocumento(id);
      } catch (e) {
        const messaggio = (e as Error).message;
        logger.error(`Estrazione fallita per ${id}: ${messaggio}`);
        aggiornaDocumento(id, { stato: 'errore', errore: messaggio });
      }
    }
  } finally {
    inCorso = false;
  }
}

// I font standard sono file su disco dentro pdfjs-dist: senza questo percorso
// pdf.js li cerca via rete e riempie il log di avvisi a ogni pagina.
const FONT_STANDARD = path.join(
  path.dirname(require.resolve('pdfjs-dist/package.json')),
  'standard_fonts/'
);

// pdf.js dalla 4.x è solo ESM, questa app compila in CommonJS: un `import`
// statico diventerebbe un `require()` di un .mjs, che a runtime esplode con
// ERR_REQUIRE_ESM. `new Function` tiene l'import() vero anche dopo tsc, che
// altrimenti lo riscriverebbe in require. Caricato una volta sola, alla prima
// pagina letta: l'avvio del server resta immediato.
const importaEsm = new Function('specificatore', 'return import(specificatore)') as (
  s: string
) => Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')>;

let pdfjsCaricato: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | null = null;
function caricaPdfjs() {
  if (!pdfjsCaricato) pdfjsCaricato = importaEsm('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsCaricato;
}

/**
 * Testo nativo del PDF, pagina per pagina (vuoto se il PDF è una scansione).
 *
 * Si usa pdfjs-dist e non pdf-parse: quest'ultimo impacchetta un pdf.js del
 * 2018 che, se express/multer/exceljs vengono caricati prima di lui, fallisce
 * con "bad XRef entry" su PDF perfettamente validi.
 */
async function testoNativoPdf(percorso: string): Promise<PaginaTesto[]> {
  const buffer = fs.readFileSync(percorso);
  const pdfjs = await caricaPdfjs();
  // Il compito di caricamento va tenuto: da pdfjs-dist 6 il documento non ha più destroy() e la
  // memoria (worker, font) si libera dal compito.
  const compito = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    // I PDF arrivano da fuori: niente font di sistema. L'opzione isEvalSupported non esiste più:
    // pdfjs-dist 6 non usa eval in nessun caso.
    useSystemFonts: false,
    standardFontDataUrl: FONT_STANDARD,
  });
  const documento = await compito.promise;

  const pagine: PaginaTesto[] = [];
  try {
    for (let numero = 1; numero <= documento.numPages; numero++) {
      const pagina = await documento.getPage(numero);
      const contenuto = await pagina.getTextContent();
      const testo = contenuto.items
        .map((i) => ('str' in i ? i.str : ''))
        .join(' ')
        .replace(/[ \t]+/g, ' ');
      pagine.push({ numero, testo });
      pagina.cleanup();
    }
  } finally {
    await compito.destroy();
  }

  return pagine;
}

/**
 * PDF con la firma dentro (PAdES, 01/12/2026): stessa verifica delle buste, ma il PDF si legge com'è (il motore
 * lo restituisce invariato e qui non si riscrive). verificaPdfFirmato non lancia: se il motore manca o non riesce,
 * la firma resta «non verificata» con la nota del perché e il testo si estrae lo stesso, il documento non va in
 * errore. Un PDF senza firma non chiama nemmeno il motore (ePdfFirmato legge solo i byte: nessun processo).
 */
async function verificaFirmaDentroPdf(doc: Documento): Promise<Documento> {
  const buffer = fs.readFileSync(doc.percorso);
  // PDF senza firma: si toglie un'eventuale `firma` rimasta da prima (a una rielaborazione non deve restare
  // l'esito di una verifica vecchia); il motore non si chiama
  if (!ePdfFirmato(buffer)) return doc.firma ? aggiornaDocumento(doc.id, { firma: undefined }) ?? doc : doc;
  const firma = await verificaPdfFirmato(buffer, doc.nomeFile);
  logger.info(`PDF firmato "${doc.nomeFile}": ${firma ? firma.riepilogo : 'nessuna firma riconosciuta dal motore'}`);
  return aggiornaDocumento(doc.id, { firma: firma ?? undefined }) ?? doc;
}

function caratteri(pagine: PaginaTesto[]): number {
  return pagine.reduce((n, p) => n + p.testo.replace(/\s/g, '').length, 0);
}

/**
 * Estrae il testo di un documento e lo salva. Idempotente: rilanciarla su un
 * documento già pronto lo rifà da capo (serve al pulsante "rielabora", quando
 * si cambia motore OCR).
 */
export async function elaboraDocumento(id: string): Promise<Documento | undefined> {
  let doc = trovaDocumento(id);
  if (!doc) return undefined;
  const origine = doc.busta?.percorso ?? doc.percorso;
  if (!fs.existsSync(origine)) {
    throw new Error(`File non trovato in archivio: ${origine}`);
  }

  aggiornaDocumento(id, { stato: 'in-lavorazione', errore: undefined });

  // Busta firmata .p7m, .tsd o .m7m: si apre e si verifica la firma (shared/firma) a ogni elaborazione, poi si
  // legge il PDF estratto come un PDF qualunque. Una firma non valida non ferma la lettura: resta scritta in
  // doc.firma. Una busta che non si apre sì (ErroreFirma → documento in errore): senza busta aperta non c'è testo.
  if (doc.busta) {
    const aperta = await apriBusta(fs.readFileSync(doc.busta.percorso), doc.busta.nome);
    const percorso = percorsoContenuto(doc.id, aperta.estensione);
    fs.writeFileSync(percorso, aperta.contenuto);
    doc = aggiornaDocumento(id, { percorso, mime: aperta.mime, firma: aperta.firma }) ?? doc;
    logger.info(`Busta firmata "${doc.nomeFile}": ${aperta.firma.riepilogo}`);
  } else if (doc.mime === 'application/pdf') {
    doc = await verificaFirmaDentroPdf(doc);
  }
  const fine = estrazioneDuration.startTimer();

  let pagine: PaginaTesto[] = [];
  let scansione = true;

  if (doc.mime === 'application/pdf') {
    try {
      pagine = await testoNativoPdf(doc.percorso);
    } catch (e) {
      // PDF illeggibile da pdf-parse (cifrato, malformato): resta l'OCR.
      logger.warn(`Testo nativo non estraibile da ${doc.nomeFile}: ${(e as Error).message}`);
      pagine = [];
    }
    scansione = caratteri(pagine) < config.sogliaTestoNativo;
  }

  let motoreUsato: Documento['motoreOcr'];
  let notaOcr: string | undefined;
  if (scansione) {
    // Le pagine contate da pdf.js (0 se non ha aperto il PDF) servono a PaddleOCR per accorgersi di un documento
    // troppo lungo per OCR Documenti o tornato con pagine mancanti: in quei casi si ripiega su Tesseract.
    const esito = await leggiConOcr(doc.percorso, doc.mime, undefined, { pagine: pagine.length || undefined });
    pagine = esito.pagine;
    // Il motore che ha letto davvero (Tesseract se PaddleOCR ha ripiegato) e il perché del ripiego: restano nel
    // record e si vedono nell'archivio. Una rielaborazione riuscita col motore scelto toglie la nota vecchia.
    motoreUsato = esito.motore;
    notaOcr = esito.ripiego;
  }

  fine({ motore: scansione ? String(motoreUsato) : 'nativo' });

  const aggiornato = salvaTesto(id, pagine, { scansione, motoreOcr: motoreUsato, notaOcr });
  if (aggiornato) indicizza(aggiornato);
  logger.info(
    `Estratto "${doc.nomeFile}": ${pagine.length} pagine, ${caratteri(pagine)} caratteri` +
      (scansione ? ` (OCR ${motoreUsato}${notaOcr ? ', ripiego' : ''})` : ' (testo nativo)')
  );
  return aggiornato;
}

/**
 * Documenti rimasti a metà per un riavvio. L'estrazione non costa nulla per
 * pagina (a differenza dei batch a pagamento di "lettore-ddt"), quindi si
 * rifà tutta invece di provare a recuperare il lavoro parziale.
 */
export async function riprendiEstrazioniInterrotte(): Promise<void> {
  const sospesi = elencaDocumenti().filter(
    (d) => d.stato === 'in-coda' || d.stato === 'in-lavorazione'
  );
  if (sospesi.length === 0) return;
  logger.info(`Riprendo l'estrazione di ${sospesi.length} documenti interrotti dal riavvio.`);
  for (const d of sospesi) accodaEstrazione(d.id);
}
