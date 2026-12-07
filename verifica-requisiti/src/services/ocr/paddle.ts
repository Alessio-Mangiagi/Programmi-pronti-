// "><(((º> sabusabu <º)))><"
/**
 * paddle.ts — OCR con PaddleOCR attraverso OCR Documenti (voce 21, 01/12/2026).
 *
 * Il PaddleOCR non gira qui dentro: gira una volta sola in OCR Documenti, sulla scheda video, e le altre app
 * della suite gli mandano il file con la rotta di suite POST /api/suite/ocr (shared/suite/CONTRATTI.md §13,
 * scelta 1a dell'utente). Così niente Python, modelli e GPU da installare anche in Verifica Requisiti, e le
 * scansioni storte si leggono meglio che con Tesseract (OCR Documenti raddrizza la pagina prima di leggerla).
 *
 * Il percorso:
 *   1. `accendi('ocr')`: se OCR Documenti è spento lo accende (il suo avvia.vbs, senza browser) e aspetta che
 *      risponda, 15-20 secondi; false = non si può accendere da qui;
 *   2. `chiama('ocr', 'POST', '/api/suite/ocr', { corpoFile })`: il file così com'è, col token di servizio
 *      (una seconda prova se la connessione cade subito, vedi connessioneCadutaSubito);
 *   3. risposta pagina per pagina → PaginaTesto.
 * Misurato il 01/12/2026 (scheda video, PP-OCRv5): 1,2-1,6 s per pagina nuova, accensione 10 s; un contratto
 * scansionato di 16 pagine in 15 s da spento, contro 111 s di Tesseract.
 * Qualunque intoppo qui (spento e non accendibile, 503 «OCR non riuscito», formato che OCR Documenti non legge,
 * troppe pagine, risposta incompleta) lancia un errore parlante: chi chiama (leggiConOcr in ./index.ts) ripiega su
 * Tesseract per quel documento e lo scrive nel record, così il documento si legge comunque.
 */
import fs from 'fs';
import path from 'path';
import { PaginaTesto } from '../../tipi';
import type { AdattatoreOcr, OpzioniLettura } from './index';

/** Una pagina come la restituisce /api/suite/ocr (solo i campi che usiamo). */
export interface PaginaSuiteOcr {
  numero: number;
  /** true = testo preso dal PDF (nessun OCR), false = pagina letta da PaddleOCR. */
  nativa: boolean;
  testo: string;
  /** 0-1, media dei blocchi pesata sulla lunghezza; null se la pagina non ha blocchi (pagina bianca). */
  conf: number | null;
}

export interface RispostaSuiteOcr {
  motore: string;
  nome: string;
  pagine: PaginaSuiteOcr[];
}

/**
 * Le due funzioni di shared/suite/suite_link.js che servono qui. È un modulo CommonJS senza dichiarazioni:
 * si dichiara solo l'interfaccia usata, come in middleware/suiteToken.ts e per il client di services/firma.ts.
 */
export interface SuiteLinkOcr {
  accendi(app: 'ocr', opzioni?: { attesaMs?: number }): Promise<boolean>;
  chiama(
    app: 'ocr',
    metodo: 'POST',
    percorso: string,
    opzioni: {
      corpoFile: { dati: Buffer; tipo: string; nome: string };
      parametri?: Record<string, string | number>;
      timeout?: number;
    }
  ): Promise<unknown>;
}

/** Errore di suite_link: `stato` è lo stato HTTP (503 = app spenta o OCR non riuscito). */
interface ErroreSuite extends Error {
  stato?: number;
}

/** Tetto della rotta (PAGINE_MAX in ocr-documenti/server/suite-ocr.ts): oltre, le pagine in più non le legge. */
export const PAGINE_MAX_SUITE = 200;

/** Formati che la rotta accetta; un TIFF (ammesso dall'upload) lo legge solo Tesseract. */
const MIME_GESTITI = new Set(['application/pdf', 'image/png', 'image/jpeg']);

/**
 * Attesa della risposta: 10 minuti, come concordato col contratto. Un limite più basso lo mette già fetch di Node
 * (undici: 300 s di attesa delle intestazioni, non configurabile senza dipendenze), e OCR Documenti risponde solo
 * a lettura finita: un documento che chiede più di 5 minuti di OCR fallisce comunque lì e ripiega su Tesseract.
 */
const TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Una seconda prova, una sola, quando la connessione cade subito (suite_link: 503 «non raggiungibile», per es.
 * ECONNRESET). Visto nella prova dal vivo del 01/12/2026: OCR Documenti appena acceso da accendi() ha chiuso una
 * connessione a metà, e la stessa pagina rimandata un attimo dopo è stata letta. Non si riprova un 503 «OCR non
 * riuscito» (il worker manca: rimandare non serve) né una caduta dopo minuti di attesa (sarebbero altri minuti
 * persi prima del ripiego su Tesseract).
 */
const PAUSA_RIPROVA_MS = 1500;
const RIPROVA_ENTRO_MS = 60 * 1000;

function connessioneCadutaSubito(err: ErroreSuite, durataMs: number): boolean {
  return err.stato === 503 && /non raggiungibile/.test(err.message) && durataMs < RIPROVA_ENTRO_MS;
}

function caricaSuite(): SuiteLinkOcr | null {
  try {
    // Stesso percorso relativo da src/services/ocr e da dist/services/ocr (radice del monorepo → shared/suite).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const modulo = require('../../../../shared/suite/suite_link.js') as Partial<SuiteLinkOcr>;
    return typeof modulo.accendi === 'function' && typeof modulo.chiama === 'function'
      ? (modulo as SuiteLinkOcr)
      : null;
  } catch {
    // Verifica Requisiti copiata fuori dalla suite (senza shared/): il motore non c'è, si ripiega su Tesseract.
    return null;
  }
}

let suite: SuiteLinkOcr | null = caricaSuite();

/** Solo per i test: un suite_link finto (o null = modulo assente) al posto di quello vero. */
export function impostaSuiteOcr(nuovo: SuiteLinkOcr | null): void {
  suite = nuovo;
}

/**
 * Risposta della rotta → pagine di Verifica Requisiti.
 *
 * La confidenza resta solo sulle pagine lette davvero da PaddleOCR. Le pagine native (testo preso dal PDF, che la
 * rotta marca con conf 1) restano senza: il loro testo è esatto e un requisito che lì non c'è davvero non c'è.
 * Se contassero 1, in un PDF misto una pagina nativa alzerebbe la media sopra CONFIDENZA_MINIMA di regole.ts e
 * coprirebbe una pagina scansionata letta male: il requisito non trovato uscirebbe «ko» invece di «dubbio».
 * È anche la regola di PaginaTesto (tipi.ts: confidenza «solo per le pagine passate dall'OCR»). Una pagina
 * scansionata senza blocchi (bianca) resta senza confidenza, come fa Tesseract per una pagina senza parole.
 */
export function pagineDaRisposta(risposta: RispostaSuiteOcr): PaginaTesto[] {
  return risposta.pagine.map((p) => {
    const pagina: PaginaTesto = { numero: p.numero, testo: typeof p.testo === 'string' ? p.testo : '' };
    if (!p.nativa && typeof p.conf === 'number' && Number.isFinite(p.conf)) pagina.confidenza = p.conf;
    return pagina;
  });
}

function eRisposta(r: unknown): r is RispostaSuiteOcr {
  return !!r && typeof r === 'object' && Array.isArray((r as RispostaSuiteOcr).pagine);
}

export const paddle: AdattatoreOcr = {
  nome: 'paddle',

  async disponibile() {
    // Basta il modulo della suite: OCR Documenti spento non conta, lo accende leggi() quando serve.
    return suite !== null;
  },

  async leggi(percorso: string, mime: string, opzioni: OpzioniLettura = {}): Promise<PaginaTesto[]> {
    if (!suite) throw new Error('PaddleOCR non disponibile: modulo shared/suite/suite_link.js non trovato.');
    if (!MIME_GESTITI.has(mime)) {
      throw new Error(`OCR Documenti non legge il formato ${mime} (solo PDF, PNG e JPEG).`);
    }
    // La rotta legge al massimo PAGINE_MAX_SUITE pagine e le altre le scarta senza dirlo: un requisito scritto
    // a pagina 230 risulterebbe mancante. Un documento più lungo va tutto a Tesseract, che le legge tutte.
    if (opzioni.pagine && opzioni.pagine > PAGINE_MAX_SUITE) {
      throw new Error(`Documento di ${opzioni.pagine} pagine: OCR Documenti ne legge al massimo ${PAGINE_MAX_SUITE}.`);
    }

    const dati = await fs.promises.readFile(percorso);
    let risposta: unknown;
    for (let tentativo = 1; ; tentativo++) {
      if (!(await suite.accendi('ocr'))) {
        throw new Error('OCR Documenti è spento e non si è acceso entro 2 minuti (o non si può accendere da qui).');
      }
      const inizio = Date.now();
      try {
        risposta = await suite.chiama('ocr', 'POST', '/api/suite/ocr', {
          corpoFile: { dati, tipo: mime, nome: path.basename(percorso) },
          // sempre il tetto: senza, la rotta si ferma alle prime 30 pagine
          parametri: { pagine: PAGINE_MAX_SUITE },
          timeout: TIMEOUT_MS,
        });
        break;
      } catch (e) {
        const err = e as ErroreSuite;
        if (tentativo === 1 && connessioneCadutaSubito(err, Date.now() - inizio)) {
          await new Promise((ok) => setTimeout(ok, PAUSA_RIPROVA_MS));
          continue;
        }
        const stato = typeof err.stato === 'number' ? ` (${err.stato})` : '';
        throw new Error(`OCR Documenti non ha letto il file${stato}: ${err.message}`);
      }
    }

    if (!eRisposta(risposta)) throw new Error('OCR Documenti: risposta senza pagine.');
    const pagine = pagineDaRisposta(risposta);
    if (pagine.length === 0) throw new Error('OCR Documenti non ha restituito nessuna pagina.');
    // La rotta salta in silenzio una pagina che non riesce a rendere: meglio rileggere tutto con Tesseract che
    // verificare un documento a cui manca una pagina.
    if (opzioni.pagine && pagine.length < opzioni.pagine) {
      throw new Error(`OCR Documenti ha restituito ${pagine.length} pagine su ${opzioni.pagine}.`);
    }
    return pagine;
  },
};
