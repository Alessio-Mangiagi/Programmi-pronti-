// "><(((º> sabusabu <º)))><"
/**
 * firma.ts — PDF firmati digitalmente: buste .p7m (CAdES, richiesta del 06/11/2026), buste .tsd e .m7m con la
 * marca temporale accanto e PDF con la firma dentro (PAdES), voce 122 del 01/12/2026.
 *
 * Il lavoro vero lo fa il motore comune della suite (shared/firma, CONTRATTI §10): apre la busta, tira fuori il
 * PDF e verifica le firme (catena fino agli enti qualificati eIDAS, revoca, marca temporale). Qui c'è solo:
 *   - il ponte verso il client Node `shared/firma/firma.js` (CommonJS senza tipi nostri: si dichiara l'interfaccia
 *     che serve, come per suite_link in middleware/suiteToken.ts), sostituibile nei test con `impostaClientFirma`;
 *   - `apriBusta`: busta (.p7m, .tsd, .m7m) → contenuto (solo PDF e immagini, come l'upload) + sintesi della firma
 *     da salvare nel record del documento; errori già scritti per l'utente (ErroreFirma), mai un 500;
 *   - `verificaPdfFirmato`: PDF con la firma dentro → solo la sintesi della firma (il PDF si legge com'è). Non
 *     lancia mai: senza verifica il PDF resta leggibile, la sintesi dice perché la firma non è stata controllata.
 * L'estrazione (services/estrazione.ts) chiama queste funzioni prima di leggere il testo, così anche «Rielabora»
 * rifà la verifica (utile se la prima volta mancava la rete per il controllo di revoca).
 * Le firme staccate .p7s non passano di qui: l'upload le rifiuta (serve anche il documento firmato).
 */
import path from 'path';

export type EsitoFirma = 'valida' | 'non valida' | 'da verificare';
/** p7m = busta CAdES · p7s = firma staccata · tsd/m7m = busta con marca temporale · pades = PDF firmato dentro */
export type FormatoFirma = 'p7m' | 'p7s' | 'tsd' | 'm7m' | 'pades';

/** Una firma come la restituisce shared/firma (solo i campi che usiamo). */
export interface FirmaMotore {
  firmatario: string;
  codice_fiscale?: string | null;
  ente_certificatore?: string | null;
  tipo?: string;
  esito: EsitoFirma | null;
  motivi: string[];
  /** informazioni che non cambiano l'esito (PDF firmato di nuovo in una revisione successiva, dati PAdES-LT) */
  note?: string[];
  data_firma_dichiarata?: string | null;
  data_riferimento?: string | null;
  /** esterna = marca della busta .tsd/.m7m o del documento PDF, presa come data di riferimento di questa firma */
  marca_temporale?: { data: string | null; valida: boolean | null; esterna?: boolean } | null;
  livello?: number;
}

export interface RapportoMotore {
  firmato: boolean;
  formato?: FormatoFirma | null;
  nome_contenuto: string;
  livelli: number;
  firme: FirmaMotore[];
  esito: EsitoFirma | null;
  riepilogo: string;
}

export interface ClientFirma {
  eBustaFirmata(buffer: Buffer, nome?: string | null): boolean;
  ePdfFirmato(buffer: Buffer): boolean;
  apri(buffer: Buffer, nome?: string | null, opzioni?: { rete?: boolean; verifica?: boolean }):
    Promise<{ contenuto: Buffer; nomeContenuto: string; rapporto: RapportoMotore }>;
}

/** La firma salvata nel documento (data/documenti.json) e mostrata nell'elenco e nell'API. */
export interface FirmaDocumento {
  /** null = firma presente ma non verificata (motore assente o in errore su un PDF firmato dentro): vedi `note`. */
  esito: EsitoFirma | null;
  riepilogo: string;
  livelli: number;
  /** Da dove viene la firma; facoltativo perché i documenti verificati prima del 01/12/2026 non l'hanno. */
  formato?: FormatoFirma | null;
  /** Perché la firma non è stata verificata (solo PDF firmati dentro: il documento si legge lo stesso). */
  note?: string[];
  firme: Array<{
    firmatario: string;
    codiceFiscale: string | null;
    ente: string | null;
    tipo: string | null;
    esito: EsitoFirma | null;
    motivi: string[];
    note?: string[];
    data: string | null;
    marcaTemporale: boolean;
  }>;
  verificataIl: string;
}

// Stesso percorso relativo da src/services e da dist/services.
// eslint-disable-next-line @typescript-eslint/no-require-imports
let client: ClientFirma = require('../../../shared/firma/firma.js');

/** Solo per i test: un client finto al posto del motore vero. */
export function impostaClientFirma(nuovo: ClientFirma): void {
  client = nuovo;
}

/**
 * Vero se il file è una busta che contiene il documento (.p7m, .tsd, .m7m), per estensione o per contenuto:
 * nessun processo, si chiama su ogni upload.
 */
export function eBustaFirmata(buffer: Buffer, nome?: string | null): boolean {
  return client.eBustaFirmata(buffer, nome);
}

/** Vero se il PDF ha la firma dentro (PAdES) o la marca del documento: solo lettura dei byte, nessun processo. */
export function ePdfFirmato(buffer: Buffer): boolean {
  return client.ePdfFirmato(buffer);
}

/** Errore con un messaggio già pronto per l'utente (finisce in documento.errore). */
export class ErroreFirma extends Error {}

/** Gli errori del motore in parole semplici, uguali per le buste e per i PDF firmati dentro. */
function erroreLeggibile(e: unknown): ErroreFirma {
  const err = e as Error & { code?: string };
  if (err.code === 'FIRMA_NON_INSTALLATA') {
    return new ErroreFirma(
      'Componente firma digitale non installato: lanciare shared\\firma\\installa.bat, poi «Rielabora».'
    );
  }
  if (err.code === 'BUSTA_ILLEGGIBILE') return new ErroreFirma(`File firmato illeggibile: ${err.message}`);
  return new ErroreFirma(`Verifica della firma non riuscita: ${err.message}`);
}

/** Cosa può esserci dentro la busta: gli stessi formati che l'upload accetta da soli. */
const MIME_CONTENUTO: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
};

export function sintesiFirma(r: RapportoMotore): FirmaDocumento {
  return {
    esito: r.esito,
    riepilogo: r.riepilogo,
    livelli: r.livelli,
    formato: r.formato ?? null,
    firme: (r.firme || []).map((f) => ({
      firmatario: f.firmatario,
      codiceFiscale: f.codice_fiscale ?? null,
      ente: f.ente_certificatore ?? null,
      tipo: f.tipo ?? null,
      esito: f.esito,
      motivi: f.motivi || [],
      note: f.note || [],
      // la data che vale: marca temporale se valida (anche quella della busta .tsd/.m7m o del documento PDF),
      // altrimenti quella dichiarata dal firmatario
      data: (f.marca_temporale?.valida ? f.marca_temporale.data : null) ?? f.data_firma_dichiarata ?? null,
      marcaTemporale: !!f.marca_temporale?.valida,
    })),
    verificataIl: new Date().toISOString(),
  };
}

/**
 * Apre la busta (.p7m, .tsd, .m7m) e verifica le firme.
 * @returns il documento contenuto (PDF o immagine), la sua estensione e il mime, la sintesi della firma.
 * @throws ErroreFirma con un messaggio per l'utente (motore non installato, busta rotta, contenuto non ammesso).
 */
export async function apriBusta(buffer: Buffer, nome: string, opzioni: { rete?: boolean } = {}): Promise<{
  contenuto: Buffer;
  nomeContenuto: string;
  estensione: string;
  mime: string;
  firma: FirmaDocumento;
}> {
  let aperta;
  try {
    // rete=false solo nei test: niente elenchi da scaricare né controllo di revoca online
    aperta = await client.apri(buffer, nome, { rete: opzioni.rete ?? true });
  } catch (e) {
    throw erroreLeggibile(e);
  }
  const estensione = path.extname(aperta.nomeContenuto || '').toLowerCase();
  const mime = MIME_CONTENUTO[estensione];
  if (!mime) {
    throw new ErroreFirma(
      `La busta firmata contiene «${aperta.nomeContenuto}»: si leggono solo PDF e immagini (png, jpg, tiff).`
    );
  }
  return { contenuto: aperta.contenuto, nomeContenuto: aperta.nomeContenuto, estensione, mime, firma: sintesiFirma(aperta.rapporto) };
}

/**
 * Verifica la firma di un PDF firmato dentro (PAdES). Il motore restituisce il PDF invariato: qui serve solo il
 * rapporto, il testo si legge dal file caricato.
 *
 * Non lancia mai, a differenza di apriBusta: lì senza motore non c'è nemmeno il PDF da leggere, qui il PDF c'è
 * già e un problema della verifica (motore non installato, firma illeggibile) non deve mettere il documento in
 * errore. In quel caso torna una sintesi senza esito e con la nota del perché: il bollino dice «Firma non
 * verificata» e la regola 'firma' dà «da controllare», non «non firmato».
 * @returns null se il motore dice che il PDF non è firmato davvero (un /ByteRange che non è una firma).
 */
export async function verificaPdfFirmato(
  buffer: Buffer,
  nome: string,
  opzioni: { rete?: boolean } = {}
): Promise<FirmaDocumento | null> {
  try {
    const { rapporto } = await client.apri(buffer, nome, { rete: opzioni.rete ?? true });
    if (!rapporto.firmato) return null;
    // il formato lo dà il motore; 'pades' di riserva per un client che non lo riporta
    return sintesiFirma({ ...rapporto, formato: rapporto.formato ?? 'pades' });
  } catch (e) {
    const motivo = erroreLeggibile(e).message;
    return {
      esito: null,
      riepilogo: `PDF firmato, firma non verificata. ${motivo}`,
      livelli: 0,
      formato: 'pades',
      note: [motivo],
      firme: [],
      verificataIl: new Date().toISOString(),
    };
  }
}
