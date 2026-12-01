// "><(((º> sabusabu <º)))><"
/**
 * DOCUMENTI FIRMATI DIGITALMENTE (.p7m, .tsd, .m7m, PDF firmati dentro) — lato browser.
 *
 * Una busta firmata (.p7m CAdES; .tsd e .m7m, che hanno accanto la marca temporale) non si legge
 * con pdf.js: va aperta. Appena entra in coda (scelta a mano, trascinata o trovata dalla scansione
 * di una cartella) la si manda al backend (`POST /api/firma/apri`, server/firma.ts → motore comune
 * shared/firma), che restituisce il PDF contenuto e il rapporto della verifica. In coda va il PDF,
 * così tutta la filiera (anteprima, testo nativo, OCR, modulo contratto, Excel) resta quella di sempre.
 *
 * Un PDF con la firma dentro (PAdES, voce 122 del 01/12/2026) pdf.js lo legge già: entra in coda
 * subito e va al backend solo per la verifica (`verificaPdfFirmati`), che aggancia il rapporto a lui.
 * Se la verifica non riesce (motore non installato, errore) il PDF resta in coda senza rapporto e con
 * un avviso: la firma è un di più, non deve impedire di leggere il contratto. Una firma staccata .p7s
 * da sola non entra (manca il documento).
 *
 * Il rapporto resta attaccato al File in coda (`firmaDi(file)`) e, per le buste, anche l'originale
 * firmato (`originaleDi(file)`): la scansione della cartella sposta in «elaborati» la busta vera,
 * non la sua copia PDF, perché il valore legale ce l'ha la busta. Nella sessione salvata il rapporto
 * viaggia nella voce (sessione.ts) e torna qui con `registraFirma`.
 */
import { MSG_FIRMA_STACCATA, RX_BUSTA, RX_BYTERANGE, RX_FIRMA_STACCATA, notaRapporto, senzaBusta } from './formati-firma'

export type EsitoFirma = 'valida' | 'non valida' | 'da verificare'

/** Marca temporale (sottoinsieme del JSON di shared/firma/firma.py apri). */
export interface MarcaFirma {
  data: string | null
  /** null = marca letta ma non verificata */
  valida: boolean | null
  motivo: string | null
  ente: string | null
  /** marca della busta .tsd/.m7m o del documento PDF, usata come data di riferimento della firma */
  esterna?: boolean
  /** solo nelle marche esterne del rapporto: da dove viene */
  formato?: 'tsd' | 'm7m' | 'pades'
}

/** Una firma (sottoinsieme del JSON di shared/firma/firma.py apri). */
export interface FirmaVoce {
  firmatario: string
  codice_fiscale?: string | null
  organizzazione?: string | null
  ente_certificatore?: string | null
  tipo?: string
  esito: EsitoFirma | null
  motivi: string[]
  /** informazioni che non cambiano l'esito (PDF aggiornato e firmato di nuovo, dati di verifica aggiunti) */
  note?: string[]
  data_firma_dichiarata?: string | null
  data_riferimento?: string | null
  marca_temporale?: MarcaFirma | null
  certificato_valido_al?: string
  livello?: number
}

/** p7m, tsd, m7m = busta col documento dentro · pades = PDF firmato dentro · p7s = firma staccata */
export type FormatoFirma = 'p7m' | 'p7s' | 'tsd' | 'm7m' | 'pades'

export interface RapportoFirma {
  firmato: boolean
  esito: EsitoFirma | null
  riepilogo: string
  firme: FirmaVoce[]
  livelli: number
  /** assente nei rapporti salvati prima del 01/12/2026: erano tutti .p7m */
  formato?: FormatoFirma | null
  /** marche temporali esterne alle firme: della busta .tsd/.m7m o del documento PDF */
  marche?: MarcaFirma[]
  nome_contenuto?: string
  /** nome della busta firmata com'era arrivata (es. "contratto.pdf.p7m"); assente per un PDF firmato dentro */
  nomeOriginale?: string
  elenchi?: { fonte: string | null; aggiornati_il: string | null; servizi: number; errore: string | null } | null
}

const rapporti = new WeakMap<File, RapportoFirma>()
const originali = new WeakMap<File, File>()
const avvisi = new WeakMap<File, string>()

/** Rapporto della firma del documento in coda (undefined = documento non firmato o firma non verificata). */
export const firmaDi = (f: File): RapportoFirma | undefined => rapporti.get(f)
/** La busta firmata da cui è stato estratto questo PDF (per spostare l'originale firmato). */
export const originaleDi = (f: File): File | undefined => originali.get(f)
/** Perché la firma dentro questo PDF non è stata verificata (il PDF è in coda lo stesso). */
export const avvisoFirmaDi = (f: File): string | undefined => avvisi.get(f)
/** Riaggancia un rapporto salvato nella sessione al File ripreso da IndexedDB. */
export const registraFirma = (f: File, r: unknown) => {
  if (r && typeof r === 'object' && 'firme' in (r as object)) rapporti.set(f, r as RapportoFirma)
}

/** Firma staccata .p7s (dal nome o dal tipo dichiarato): da sola non si verifica né si legge. */
export const eFirmaStaccata = (f: File): boolean => RX_FIRMA_STACCATA.test(f.name) || /pkcs7-signature/i.test(f.type)

/** Busta firmata (.p7m, .tsd, .m7m) dal nome o dal tipo dichiarato (il contenuto lo controlla il server). */
export const sembraFirmato = (f: File): boolean =>
  !eFirmaStaccata(f) && (RX_BUSTA.test(f.name) || /pkcs7-mime|timestamped-data/i.test(f.type))

// allegati PEC rinominati: senza estensione si guarda il contenuto
const senzaEstensione = (f: File): boolean => !/\.[a-z0-9]{1,5}$/i.test(f.name)
const sembraPdf = (f: File): boolean => /\.pdf\s*$/i.test(f.name) || f.type === 'application/pdf'

// Nei primi byte di ogni busta DER: 1.2.840.113549.1.7.2 (SignedData, .p7m) oppure
// 1.2.840.113549.1.9.16.1.31 (TimeStampedData, RFC 5544: la busta .tsd)
const OID_BUSTE = [
  [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02],
  [0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x1f],
]
/** Busta riconosciuta dal contenuto, per i file senza estensione (allegati PEC rinominati). */
export const contenutoFirmato = async (f: File): Promise<boolean> => {
  const testa = new Uint8Array(await f.slice(0, 64).arrayBuffer())
  if (testa[0] !== 0x30) return false
  return OID_BUSTE.some(oid => {
    for (let i = 0; i + oid.length <= testa.length; i++) if (oid.every((b, k) => testa[i + k] === b)) return true
    return false
  })
}

// Il PDF si legge a pezzi da 4 MB: una scansione può pesare decine di MB e non serve tenerla tutta in
// una stringa. I pezzi si sovrappongono, così un /ByteRange a cavallo di due pezzi non sfugge (alcuni
// programmi di firma lo allungano con molti spazi: 4 KB bastano e avanzano).
const PEZZO = 4 * 1024 * 1024
const SOVRAPPOSIZIONE = 4096
/**
 * PDF con la firma dentro (PAdES) o con la marca del documento: comincia con %PDF- e ha un
 * `/ByteRange [0 b c d]` (stessa regola di ePdfFirmato nel motore comune). Solo i PDF con questa
 * impronta vanno al server: gli altri entrano in coda senza giri in più.
 */
export const pdfFirmato = async (f: File): Promise<boolean> => {
  const latin1 = new TextDecoder('latin1')
  if (!latin1.decode(await f.slice(0, 1024).arrayBuffer()).includes('%PDF-')) return false
  for (let da = 0; da < f.size; da += PEZZO) {
    if (RX_BYTERANGE.test(latin1.decode(await f.slice(da, da + PEZZO + SOVRAPPOSIZIONE).arrayBuffer()))) return true
  }
  return false
}

/**
 * Da passare per preparaFile prima della coda? Buste, firme staccate e file senza estensione (che
 * potrebbero essere buste). I PDF no: entrano subito, la firma dentro si verifica dopo.
 */
export const daPreparare = (f: File): boolean => sembraFirmato(f) || eFirmaStaccata(f) || senzaEstensione(f)

const daBase64 = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

interface RispostaFirma { firmato?: boolean; nomeContenuto?: string; tipo?: string; contenuto?: string; rapporto?: RapportoFirma; error?: string }
/** Un giro sulla rotta del backend; errori con il messaggio del server (già scritto per l'utente). */
const chiediAlServer = async (f: File, fetchFn: typeof fetch): Promise<RispostaFirma> => {
  const r = await fetchFn('/api/firma/apri', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-File': encodeURIComponent(f.name) },
    body: f,
  })
  let dati: RispostaFirma = {}
  try { dati = await r.json() } catch { /* corpo non JSON: messaggio generico sotto */ }
  if (!r.ok) throw new Error(dati.error || `${f.name}: apertura del file firmato non riuscita (HTTP ${r.status})`)
  return dati
}

/**
 * Apre una busta (.p7m, .tsd, .m7m) sul server e restituisce il File del documento contenuto (di solito
 * il PDF), con rapporto e originale registrati. Se il server dice che non era una busta, torna il file
 * com'era. Errori con messaggio per l'utente (motore non installato, busta rotta).
 */
export const apriFirmato = async (f: File, fetchFn: typeof fetch = fetch): Promise<File> => {
  const dati = await chiediAlServer(f, fetchFn)
  if (!dati.firmato || !dati.rapporto) return f
  // un PDF firmato dentro arrivato senza estensione (riconosciuto dal server): il documento è lui
  if (dati.rapporto.formato === 'pades') { rapporti.set(f, dati.rapporto); return f }
  if (!dati.contenuto) return f
  const estratto = new File([daBase64(dati.contenuto)], dati.nomeContenuto || senzaBusta(f.name) || f.name,
    { type: dati.tipo || 'application/pdf', lastModified: f.lastModified })
  rapporti.set(estratto, { ...dati.rapporto, nomeOriginale: f.name })
  originali.set(estratto, f)
  return estratto
}

/**
 * Verifica la firma dentro un PDF (PAdES): in coda resta lo stesso File, col rapporto agganciato (il
 * server rimanda il PDF invariato, inutile ricrearlo: stesso nome, stessa chiave in coda, e la scansione
 * della cartella sposta lui). Non solleva mai: se la verifica non riesce restituisce l'avviso, lo
 * lascia anche in `avvisoFirmaDi` per il registro, e il PDF si legge lo stesso.
 */
const verificaPdfFirmato = async (f: File, fetchFn: typeof fetch): Promise<string | null> => {
  try {
    const dati = await chiediAlServer(f, fetchFn)
    if (dati.firmato && dati.rapporto) rapporti.set(f, dati.rapporto)
    return null
  } catch (err) {
    // i messaggi del server cominciano spesso col nome del file: non ripeterlo
    const motivo = (err instanceof Error ? err.message : String(err)).replace(`${f.name}: `, '')
    const avviso = `${f.name}: firma nel PDF non verificata, il documento si legge lo stesso (${motivo})`
    avvisi.set(f, avviso)
    return avviso
  }
}

/**
 * PDF con la firma dentro fra questi file: verifica sul server, rapporto agganciato al File stesso.
 * Si saltano senza chiamare il server i file che non sono PDF, quelli senza firma dentro e quelli che
 * un rapporto ce l'hanno già (il PDF estratto da un .p7m tiene quello della busta). Non solleva mai:
 * `verificati` = rapporti arrivati, `avvisi` = verifiche non riuscite (il PDF si legge lo stesso).
 */
export const verificaPdfFirmati = async (files: File[], fetchFn: typeof fetch = fetch):
  Promise<{ verificati: number; avvisi: string[] }> => {
  let verificati = 0
  const avvisiFirma: string[] = []
  for (const f of files) {
    if (firmaDi(f) || !(sembraPdf(f) || senzaEstensione(f))) continue
    try { if (!(await pdfFirmato(f))) continue } catch { continue }   // file sparito o illeggibile: lo dirà l'anteprima
    const avviso = await verificaPdfFirmato(f, fetchFn)
    if (avviso) avvisiFirma.push(avviso)
    else if (firmaDi(f)) verificati++
  }
  return { verificati, avvisi: avvisiFirma }
}

/**
 * Prepara un gruppo di file per la coda: le buste firmate (.p7m, .tsd, .m7m) diventano il loro
 * documento, gli altri passano com'erano (i PDF firmati dentro li verifica poi verificaPdfFirmati).
 * Una busta che non si apre o un .p7s da solo non entrano in coda e finiscono in `errori` (la coda
 * non si ferma per un file).
 */
export const preparaFile = async (files: File[], fetchFn: typeof fetch = fetch):
  Promise<{ pronti: File[]; errori: string[] }> => {
  const pronti: File[] = []
  const errori: string[] = []
  for (const f of files) {
    // firma staccata: senza il documento firmato non c'è niente da verificare né da leggere
    if (eFirmaStaccata(f)) { errori.push(`${f.name}: ${MSG_FIRMA_STACCATA}`); continue }
    if (!sembraFirmato(f) && !(senzaEstensione(f) && await contenutoFirmato(f))) { pronti.push(f); continue }
    try { pronti.push(await apriFirmato(f, fetchFn)) } catch (err) {
      errori.push(err instanceof Error ? err.message : String(err))
    }
  }
  return { pronti, errori }
}

/** Colore ed etichetta del badge per un esito (verde / rosso / giallo, grigio se non verificata). */
export const aspettoEsito = (esito: EsitoFirma | null | undefined): { etichetta: string; colore: string; sfondo: string } => {
  if (esito === 'valida') return { etichetta: 'Firma valida', colore: '#1e8e3e', sfondo: '#e6f4ea' }
  if (esito === 'non valida') return { etichetta: 'Firma NON valida', colore: '#c5221f', sfondo: '#fce8e6' }
  if (esito === 'da verificare') return { etichetta: 'Firma da verificare', colore: '#a16207', sfondo: '#fff8e1' }
  return { etichetta: 'Firmato (non verificato)', colore: '#66707a', sfondo: '#f2f3f5' }
}

/** Una riga per il registro della scansione di cartella e per i messaggi («Firmato .p7m — …», «Firmato — …»). */
export const notaFirma = (r: RapportoFirma | undefined): string => notaRapporto(r)
