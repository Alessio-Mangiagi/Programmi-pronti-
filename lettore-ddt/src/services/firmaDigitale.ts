// "><(((º> sabusabu <º)))><"
// firmaDigitale.ts — DDT firmati digitalmente, richiesta del 06/11/2026 (.p7m) ed estesa il 01/12/2026
// (voce 122 del motore comune: buste .tsd e .m7m, PDF firmati dentro, firme staccate .p7s).
//
// Lettore DDT non verifica firme da sé: usa il motore comune della suite (shared/firma, README lì e
// shared/suite/CONTRATTI.md §10) attraverso il client CommonJS shared/firma/firma.js, che esegue
// firma.py con l'ambiente Python di shared/firma/.venv. Qui ci sono solo:
//   - il riconoscimento delle buste che contengono il PDF (.p7m, .tsd con la marca temporale accanto, .m7m
//     di Dike/ArubaSign; per nome o per contenuto, anche senza estensione o in base64);
//   - il riconoscimento dei PDF firmati dentro (PAdES): il PDF da leggere è lui, serve solo l'esito;
//   - l'apertura: PDF contenuto + esito della verifica completa (catena fino a un ente qualificato
//     degli elenchi eIDAS, revoca, scadenza, marca temporale), ridotto a ciò che serve alle pagine;
//   - i messaggi per l'utente quando la busta è rotta, il motore non è installato o arriva una firma
//     staccata .p7s (qui non c'è modo di caricarla insieme al documento: quello lo fa SkyTower).
// Una firma non valida NON blocca la lettura del DDT: si segnala (badge rosso/giallo) e basta.
// Variabile DDT_FIRMA_RETE=0: niente download di elenchi e stato di revoca (esito "da verificare").
import path from 'path';

/** Esito ridotto della verifica, salvato con il DDT (job, export archiviato, registro attività). */
export interface FirmaDdt {
  esito: 'valida' | 'non valida' | 'da verificare' | null;
  /** Una riga pronta per le pagine: «Firma valida: Mario Rossi (InfoCert S.p.A.), 12/03/2024». */
  riepilogo: string;
  /** Buste annidate (.p7m.p7m = 2). */
  livelli: number;
  /**
   * Da che file viene l'esito: p7m (busta), tsd/m7m (busta con la marca temporale accanto), pades (firma
   * dentro il PDF). Serve a distinguere i PDF firmati dentro, che non hanno un PDF estratto a parte.
   */
  formato?: string | null;
  firmatari: Array<{
    nome: string;
    codiceFiscale: string | null;
    ente: string | null;
    tipo: string | null;
    esito: string | null;
    data: string | null;
    motivi: string[];
    /** Informazioni che non cambiano l'esito (PDF aggiornato e firmato di nuovo, dati PAdES-LT, …). */
    note?: string[];
  }>;
}

/** Errore con messaggio già leggibile dall'utente (lo mostrano le pagine e i lavori batch). */
export class ErroreFirma extends Error {
  constructor(
    public codice: 'FIRMA_NON_INSTALLATA' | 'BUSTA_ILLEGGIBILE' | 'FIRMA_ERRORE',
    messaggio: string
  ) {
    super(messaggio);
    this.name = 'ErroreFirma';
  }
}

/**
 * Un .p7s contiene solo le firme: senza il documento firmato non c'è niente da leggere né da verificare,
 * e il Lettore DDT non ha un modo per caricarli in coppia. SkyTower sì (documento + firma staccata).
 */
export const MESSAGGIO_P7S =
  'Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF e la firma in SkyTower';

// Forma minima del client condiviso (CommonJS senza dichiarazioni utilizzabili da qui: rootDir = src).
interface RapportoMotore {
  esito: FirmaDdt['esito'];
  riepilogo: string;
  livelli: number;
  formato?: string | null;
  firme: Array<Record<string, unknown>>;
}
interface ClientFirma {
  eBustaFirmata(buffer: Buffer, nome?: string | null): boolean;
  // facoltative: un motore copiato prima del 01/12/2026 non le ha, e il programma deve partire lo stesso
  ePdfFirmato?(buffer: Buffer): boolean;
  eFirmaStaccata?(nome?: string | null): boolean;
  nomeSenzaP7m(nome?: string | null): string;
  apri(
    buffer: Buffer,
    nome?: string | null,
    opzioni?: { rete?: boolean; verifica?: boolean; timeoutMs?: number }
  ): Promise<{ contenuto: Buffer; nomeContenuto: string; rapporto: RapportoMotore }>;
}
// Caricato alla prima occorrenza e non all'import: un'installazione senza la cartella shared/firma
// (o con una versione vecchia) deve partire lo stesso e dire "componente non installato" solo a chi
// carica un file firmato. Stesso percorso relativo da src/services e da dist/services (come suite_link).
let clientCaricato: ClientFirma | null | undefined;
function client(): ClientFirma | null {
  if (clientCaricato === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      clientCaricato = require('../../../shared/firma/firma.js') as ClientFirma;
    } catch {
      clientCaricato = null;
    }
  }
  return clientCaricato;
}

// 1.2.840.113549.1.7.2 (SignedData) in DER: riconoscimento minimo se manca il client condiviso
const OID_SIGNED_DATA = Buffer.from([
  0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02,
]);
// Buste che contengono il documento. Il .p7s no (solo firme): ha la sua regola qui sotto.
const RX_NOME_BUSTA = /\.(p7m|tsd|m7m)\s*$/i;
// Firma di un PDF firmato dentro: il motore la cerca così (shared/firma/README, «PDF firmati»)
const RX_BYTERANGE = /\/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]/;

/** Estensione dei file firmati in busta (anche "DDT 12.pdf.p7m", "DDT 12.pdf.p7m.tsd", "DDT 12.pdf.m7m"). */
export function eNomeFirmato(nome: string | undefined | null): boolean {
  return RX_NOME_BUSTA.test(String(nome || ''));
}

/** Vero per una firma staccata .p7s (va rifiutata con MESSAGGIO_P7S). */
export function eFirmaStaccata(nome: string | undefined | null): boolean {
  const c = client();
  if (c && typeof c.eFirmaStaccata === 'function') return c.eFirmaStaccata(nome);
  return /\.p7s\s*$/i.test(String(nome || ''));
}

/** Vero se il file è una busta firmata (.p7m, .tsd, .m7m): per nome o per contenuto (DER, base64, PEM, MIME). */
export function eBustaFirmata(buffer: Buffer, nome?: string | null): boolean {
  const c = client();
  if (c) return c.eBustaFirmata(buffer, nome);
  return (
    eNomeFirmato(nome) || (buffer[0] === 0x30 && buffer.subarray(0, 64).includes(OID_SIGNED_DATA))
  );
}

/**
 * Vero se il file è un PDF con la firma dentro (PAdES) o con la marca del documento. Va letto tutto: la
 * firma di una revisione aggiunta in coda sta alla fine del file, non nei primi KB.
 */
export function ePdfFirmato(buffer: Buffer): boolean {
  const c = client();
  if (c && typeof c.ePdfFirmato === 'function') return c.ePdfFirmato(buffer);
  if (!Buffer.isBuffer(buffer) || !buffer.subarray(0, 1024).includes('%PDF-')) return false;
  return RX_BYTERANGE.test(buffer.toString('latin1'));
}

/** "DDT 12.pdf.p7m" → "DDT 12.pdf" (nome del documento dentro la busta; anche .tsd, .m7m, .p7s). */
export function nomeSenzaP7m(nome: string): string {
  const c = client();
  return c
    ? c.nomeSenzaP7m(nome)
    : path.basename(nome).replace(/(\.(p7m|tsd|m7m|p7s))+$/i, '') || 'documento.pdf';
}

function testo(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

/** Dal rapporto del motore alla forma salvata con il DDT (niente campi tecnici inutili alle pagine). */
export function riduciRapporto(r: RapportoMotore): FirmaDdt {
  return {
    esito: r.esito ?? null,
    riepilogo: r.riepilogo || '',
    livelli: Number(r.livelli) || 0,
    formato: testo(r.formato),
    firmatari: (r.firme || []).map((f) => {
      const marca = (f.marca_temporale || null) as { data?: string; valida?: boolean } | null;
      return {
        nome: testo(f.firmatario) || '?',
        codiceFiscale: testo(f.codice_fiscale),
        ente: testo(f.ente_certificatore),
        tipo: testo(f.tipo),
        esito: testo(f.esito),
        // data provata dalla marca temporale se valida (anche quella della busta .tsd/.m7m o del
        // documento PDF, che il motore riporta sulla firma come marca "esterna"), altrimenti
        // quella dichiarata dal firmatario
        data: (marca && marca.valida ? testo(marca.data) : null) || testo(f.data_firma_dichiarata),
        motivi: Array.isArray(f.motivi) ? (f.motivi as unknown[]).map(String) : [],
        note: Array.isArray(f.note) ? (f.note as unknown[]).map(String) : [],
      };
    }),
  };
}

/**
 * Esegue il motore e traduce i suoi errori in ErroreFirma con un messaggio per l'utente. Il tempo massimo
 * del client copre il primo scaricamento degli elenchi ufficiali.
 */
async function apriConMotore(
  buffer: Buffer,
  nome: string
): Promise<Awaited<ReturnType<ClientFirma['apri']>>> {
  const c = client();
  try {
    if (!c) {
      throw Object.assign(new Error('shared/firma/firma.js assente'), {
        code: 'FIRMA_NON_INSTALLATA',
      });
    }
    return await c.apri(buffer, nome, {
      rete: String(process.env.DDT_FIRMA_RETE || '1').trim() !== '0',
    });
  } catch (e) {
    const err = e as Error & { code?: string };
    if (err.code === 'FIRMA_NON_INSTALLATA') {
      // Il client condiviso dice già cosa succede: "in installazione, riprovare fra qualche minuto" (il primo
      // file firmato avvia da solo installa.bat in disparte), quale installa.bat lanciare, o dove copiare il
      // motore (server.exe del pacchetto: shared\firma accanto all'eseguibile). Il rimedio a mano si aggiunge
      // solo se il messaggio non lo nomina già.
      const rimedio = /installa\.bat/i.test(err.message)
        ? ''
        : " Se non si risolve da solo, l'amministratore lanci shared\\firma\\installa.bat (lo fa anche avvia.bat al prossimo avvio).";
      throw new ErroreFirma(
        'FIRMA_NON_INSTALLATA',
        `Documento firmato digitalmente: il componente per verificarlo non è pronto sul server. ${err.message}.${rimedio}`
      );
    }
    if (err.code === 'BUSTA_ILLEGGIBILE') {
      throw new ErroreFirma('BUSTA_ILLEGGIBILE', `File firmato illeggibile: ${err.message}`);
    }
    throw new ErroreFirma('FIRMA_ERRORE', `Verifica della firma non riuscita: ${err.message}`);
  }
}

/**
 * Apre una busta (.p7m, .tsd, .m7m): PDF contenuto, suo nome ("DDT 12.pdf") ed esito della verifica.
 * Solleva ErroreFirma con un messaggio per l'utente: busta rotta, contenuto che non è un PDF,
 * motore non installato. Una firma staccata .p7s non arriva qui: la si rifiuta prima (MESSAGGIO_P7S).
 */
export async function apriDdtFirmato(
  buffer: Buffer,
  nome: string
): Promise<{ pdf: Buffer; nomePdf: string; firma: FirmaDdt }> {
  const aperta = await apriConMotore(buffer, path.basename(nome || 'documento.pdf.p7m'));
  if (aperta.contenuto.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new ErroreFirma(
      'BUSTA_ILLEGGIBILE',
      `Il file firmato non contiene un PDF (dentro c'è "${aperta.nomeContenuto}")`
    );
  }
  return {
    pdf: aperta.contenuto,
    nomePdf: aperta.nomeContenuto.toLowerCase().endsWith('.pdf')
      ? aperta.nomeContenuto
      : `${aperta.nomeContenuto}.pdf`,
    firma: riduciRapporto(aperta.rapporto),
  };
}

/**
 * PDF firmato dentro (PAdES): solo l'esito della verifica, il PDF da leggere resta quello caricato.
 * Non solleva mai: il DDT si legge comunque, perché qui la firma è un'informazione in più e non il modo
 * di arrivare al documento (al contrario della busta). Se il motore manca o si rompe torna `avviso` con il
 * motivo, da mostrare al posto del bollino.
 */
export async function verificaPdfFirmato(
  buffer: Buffer,
  nome: string
): Promise<{ firma: FirmaDdt | null; avviso: string | null }> {
  try {
    const aperta = await apriConMotore(buffer, path.basename(nome || 'documento.pdf'));
    return { firma: riduciRapporto(aperta.rapporto), avviso: null };
  } catch (e) {
    return { firma: null, avviso: `Firma dentro il PDF non verificata. ${(e as Error).message}` };
  }
}
