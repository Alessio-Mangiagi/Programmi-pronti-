// "><(((º> sabusabu <º)))><"
// Tipi del client Node della firma digitale (firma.js). Il rapporto è il JSON di `firma.py apri`.

export type EsitoFirma = 'valida' | 'non valida' | 'da verificare';

export interface MarcaTemporale {
  data: string | null;
  /** null = marca letta ma non verificata (apertura senza verifica) */
  valida: boolean | null;
  esito?: EsitoFirma | null;
  motivo: string | null;
  ente: string | null;
  /** marca della busta .tsd/.m7m o del documento PDF usata come data di riferimento di questa firma */
  esterna?: boolean;
  /** solo nelle marche esterne del rapporto: da dove viene */
  formato?: 'tsd' | 'm7m' | 'pades';
}

export interface Firma {
  firmatario: string;
  codice_fiscale?: string | null;
  organizzazione?: string | null;
  ente_certificatore?: string | null;
  certificato_valido_dal?: string;
  certificato_valido_al?: string;
  qualificato?: boolean;
  dispositivo_sicuro?: boolean;
  tipo?: string;
  integra?: boolean;
  catena?: string | null;
  data_firma_dichiarata?: string | null;
  data_riferimento?: string | null;
  marca_temporale?: MarcaTemporale | null;
  esito: EsitoFirma | null;
  motivi: string[];
  /** informazioni che non cambiano l'esito (PDF: revisioni successive, dati PAdES-LT aggiunti) */
  note?: string[];
  livello: number;
  /** PDF: posizione della firma fra quelle del file e se copre tutto il file */
  ordine?: number;
  copre_tutto?: boolean;
}

/** p7m = busta CAdES · p7s = firma staccata · tsd/m7m = busta con marca temporale · pades = PDF firmato dentro */
export type FormatoFirma = 'p7m' | 'p7s' | 'tsd' | 'm7m' | 'pades';

export interface RapportoFirma {
  firmato: boolean;
  formato?: FormatoFirma | null;
  nome_contenuto: string;
  livelli: number;
  firme: Firma[];
  /** marche esterne alle firme: della busta .tsd/.m7m o del documento PDF */
  marche?: MarcaTemporale[];
  esito: EsitoFirma | null;
  riepilogo: string;
  elenchi?: { fonte: string | null; aggiornati_il: string | null; servizi: number; errore: string | null } | null;
  dimensione_contenuto?: number;
}

/** Busta che contiene il documento: .p7m, .tsd, .m7m (per nome o contenuto). */
export function eBustaFirmata(buffer: Buffer, nome?: string | null): boolean;
/** PDF con la firma dentro (PAdES) o con la marca del documento. */
export function ePdfFirmato(buffer: Buffer): boolean;
/** File .p7s (solo firme): si apre con apri(firme, nome, { documento }). */
export function eFirmaStaccata(nome?: string | null): boolean;
export function nomeSenzaP7m(nome?: string | null): string;
/** Interprete del motore: FIRMA_PYTHON → .venv-<NOMEPC> se c'è → .venv. */
export function pythonFirma(): string;
/** Nome di questo PC (COMPUTERNAME in maiuscolo): suffisso dell'ambiente Python del PC, .venv-<NOMEPC>. */
export function nomePc(): string;
/** Cartella del motore in uso (FIRMA_DIR → <cartella dell'exe>/shared/firma → shared/firma), null se non c'è. */
export function cartellaMotore(): string | null;
/** Le cartelle provate, nell'ordine (per i messaggi e le diagnosi). */
export function candidatiMotore(): string[];
export function apri(buffer: Buffer, nome?: string | null,
  opzioni?: { rete?: boolean; verifica?: boolean; timeoutMs?: number; documento?: Buffer | null }):
  Promise<{ contenuto: Buffer; nomeContenuto: string; rapporto: RapportoFirma }>;

declare const _default: {
  eBustaFirmata: typeof eBustaFirmata; ePdfFirmato: typeof ePdfFirmato; eFirmaStaccata: typeof eFirmaStaccata;
  apri: typeof apri; nomeSenzaP7m: typeof nomeSenzaP7m; pythonFirma: typeof pythonFirma;
  cartellaMotore: typeof cartellaMotore; candidatiMotore: typeof candidatiMotore; nomePc: typeof nomePc;
};
export default _default;
