// "><(((º> sabusabu <º)))><"
/**
 * ocr/index.ts — motori OCR intercambiabili.
 *
 * Il resto dell'app non sa quale motore gira: chiede testo per un file e lo
 * riceve pagina per pagina. Cambiare motore (o aggiungerne uno) significa
 * scrivere un adattatore qui dentro e cambiare "motoreOcr" in config.json.
 *
 * Dal 01/12/2026 (voce 21) il predefinito è PaddleOCR attraverso OCR Documenti, con Tesseract di riserva: se
 * OCR Documenti non si accende o non legge il file, quel documento si legge con Tesseract e nel record resta il
 * motore che l'ha letto davvero, con il perché del ripiego.
 */
import { PaginaTesto } from '../../tipi';
import { config, MotoreOcr } from '../../config';
import logger from '../../utils/logger';
import { tesseract } from './tesseract';
import { paddle } from './paddle';
import { claude } from './claude';

/** Quello che chi chiama sa già del documento e che aiuta il motore (facoltativo: Tesseract non lo usa). */
export interface OpzioniLettura {
  /** Pagine del PDF, se pdf.js è riuscito a contarle (0/assente = non note). */
  pagine?: number;
}

export interface AdattatoreOcr {
  nome: MotoreOcr;
  /** Il motore è installato/configurato su questa macchina? */
  disponibile(): Promise<boolean>;
  /** Testo pagina per pagina. Deve lanciare un errore parlante se fallisce. */
  leggi(percorso: string, mime: string, opzioni?: OpzioniLettura): Promise<PaginaTesto[]>;
}

const MOTORI: Record<MotoreOcr, AdattatoreOcr> = { tesseract, paddle, claude };

/**
 * Motore di riserva: se il primo non è disponibile o non riesce a leggere, il documento si legge con questo.
 * Solo PaddleOCR ne ha uno: dipende da un'altra app (OCR Documenti) che può essere spenta o non partire, mentre
 * Tesseract è un eseguibile sul PC. Claude resta senza: è uno scheletro non collegato (scelta dell'utente).
 */
const RIPIEGO: Partial<Record<MotoreOcr, MotoreOcr>> = { paddle: 'tesseract' };

/** Nomi per le persone (riga di stato, messaggi): «paddle» da solo non dice che il lavoro lo fa OCR Documenti. */
export const NOMI_MOTORI: Record<MotoreOcr, string> = {
  tesseract: 'Tesseract',
  paddle: 'PaddleOCR via OCR Documenti',
  claude: 'Claude vision',
};

export function motoreCorrente(): AdattatoreOcr {
  return MOTORI[config.motoreOcr] ?? tesseract;
}

type StatoMotore = { nome: MotoreOcr; disponibile: boolean; attivo: boolean };

/** Stato dei motori, per la pagina di sistema e per il messaggio d'errore giusto. */
export async function statoMotori(): Promise<StatoMotore[]> {
  const attivo = motoreCorrente().nome;
  return Promise.all(
    (Object.keys(MOTORI) as MotoreOcr[]).map(async (nome) => ({
      nome,
      disponibile: await MOTORI[nome].disponibile().catch(() => false),
      attivo: nome === attivo,
    }))
  );
}

/**
 * Una riga che dice la verità sull'OCR in uso, per la riga di stato dell'interfaccia: il motore scelto, quello di
 * riserva e cosa succede se uno dei due manca. Es. «PaddleOCR via OCR Documenti, ripiego Tesseract».
 */
export function descrizioneOcr(motori: StatoMotore[]): string {
  const attivo = motoreCorrente().nome;
  const pronto = (n: MotoreOcr) => motori.some((m) => m.nome === n && m.disponibile);
  const riserva = RIPIEGO[attivo];
  if (pronto(attivo)) {
    if (!riserva) return NOMI_MOTORI[attivo];
    return `${NOMI_MOTORI[attivo]}, ripiego ${NOMI_MOTORI[riserva]}${pronto(riserva) ? '' : ' (non installato)'}`;
  }
  if (riserva && pronto(riserva)) return `${NOMI_MOTORI[riserva]} (${NOMI_MOTORI[attivo]} non disponibile)`;
  return `${NOMI_MOTORI[attivo]} (non disponibile)`;
}

async function leggiCon(
  adattatore: AdattatoreOcr,
  percorso: string,
  mime: string,
  opzioni: OpzioniLettura
): Promise<PaginaTesto[]> {
  const inizio = Date.now();
  const pagine = await adattatore.leggi(percorso, mime, opzioni);
  logger.info(`OCR ${adattatore.nome}: ${pagine.length} pagine in ${Date.now() - inizio}ms`);
  return pagine;
}

export async function leggiConOcr(
  percorso: string,
  mime: string,
  motore?: MotoreOcr,
  opzioni: OpzioniLettura = {}
): Promise<{ pagine: PaginaTesto[]; motore: MotoreOcr; ripiego?: string }> {
  const adattatore = motore ? MOTORI[motore] : motoreCorrente();
  if (!adattatore) throw new Error(`Motore OCR sconosciuto: ${motore}`);
  const nomeRiserva = RIPIEGO[adattatore.nome];
  const riserva = nomeRiserva ? MOTORI[nomeRiserva] : undefined;

  // Motore senza riserva (Tesseract, Claude): o legge lui o il documento va in errore col suo messaggio.
  if (!riserva) {
    if (!(await adattatore.disponibile())) {
      throw new Error(
        `Motore OCR "${adattatore.nome}" non disponibile su questa macchina. ` +
          `Installalo o cambia "motoreOcr" in config.json.`
      );
    }
    return { pagine: await leggiCon(adattatore, percorso, mime, opzioni), motore: adattatore.nome };
  }

  // Motore con riserva (PaddleOCR): qualunque intoppo fa leggere il documento alla riserva. Il motivo serve al
  // log e al record del documento (si vede nell'archivio): senza, un documento letto da Tesseract mentre si era
  // scelto PaddleOCR sembrerebbe un errore di configurazione.
  let motivo: string;
  if (await adattatore.disponibile()) {
    try {
      return { pagine: await leggiCon(adattatore, percorso, mime, opzioni), motore: adattatore.nome };
    } catch (e) {
      motivo = (e as Error).message.replace(/\.\s*$/, '');
    }
  } else {
    motivo = `${NOMI_MOTORI[adattatore.nome]} non disponibile su questa macchina`;
  }

  logger.warn(`OCR ${adattatore.nome} non riuscito (${motivo}): ripiego su ${riserva.nome}.`);
  if (!(await riserva.disponibile())) {
    throw new Error(
      `${NOMI_MOTORI[adattatore.nome]} non ha letto il documento (${motivo}) e ` +
        `${NOMI_MOTORI[riserva.nome]} non è installato su questa macchina.`
    );
  }
  return {
    pagine: await leggiCon(riserva, percorso, mime, opzioni),
    motore: riserva.nome,
    ripiego: `Letto con ${NOMI_MOTORI[riserva.nome]} al posto di ${NOMI_MOTORI[adattatore.nome]}: ${motivo}.`,
  };
}
