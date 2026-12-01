// "><(((º> sabusabu <º)))><"
/**
 * FORMATI DEI FILE FIRMATI DIGITALMENTE — un posto solo per browser e server.
 *
 * Voce 122 (01/12/2026): oltre al .p7m il motore comune shared/firma apre anche le buste con la
 * marca temporale (.tsd, .m7m) e verifica i PDF con la firma dentro (PAdES); una firma staccata
 * (.p7s) da sola invece non si verifica, perché il documento firmato è un altro file.
 * Qui niente DOM e niente Node: lo importano il browser (lib/firma.ts, lib/regole-cartella.ts) e
 * il server (server/firma.ts, server/cartella.ts, server/riferimenti.ts), così estensioni, nomi e
 * testi per l'utente sono gli stessi da tutte e due le parti.
 */

/** Buste che contengono il documento: .p7m (CAdES), .tsd (marca temporale RFC 5544), .m7m (MIME di Dike/ArubaSign). */
export const RX_BUSTA = /\.(p7m|tsd|m7m)\s*$/i

/** Firma staccata .p7s: dentro ci sono solo le firme, il documento firmato è un file a parte. */
export const RX_FIRMA_STACCATA = /\.p7s\s*$/i

/** Perché un .p7s da solo non entra: stesso testo nella coda del browser, nella rotta e nella scansione della cartella. */
export const MSG_FIRMA_STACCATA = 'Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF'

/**
 * "contratto.pdf.p7m.tsd" → "contratto.pdf": toglie le buste, anche una dentro l'altra. Il .p7s no:
 * non è una busta del documento, e un nome che finisce così non è il documento.
 */
export const senzaBusta = (nome: string): string => nome.replace(/(\.(p7m|tsd|m7m))+\s*$/i, '')

/**
 * Firma dentro il PDF (PAdES) o marca del documento: `/ByteRange [0 b c d]` nei byte del file così com'è
 * (il dizionario della firma non può stare in uno stream compresso). Stessa regola di ePdfFirmato in
 * shared/firma/firma.js: il browser la usa per decidere quali PDF mandare alla verifica.
 */
export const RX_BYTERANGE = /\/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]/

/** Il pezzo del rapporto della firma che serve alla nota (browser e server hanno tipi propri, più ricchi). */
interface PerNota { formato?: string | null; riepilogo?: string }

/**
 * Nota di una riga per il registro della scansione e per i messaggi: «Firmato .p7m — Firma valida: …».
 * Si nomina il formato delle buste (.p7m, .tsd, .m7m), perché è il file che c'era nella cartella; un PDF
 * firmato dentro è solo «Firmato — …». Un rapporto senza formato viene da una sessione salvata prima
 * del 01/12/2026, quando le buste erano solo .p7m.
 */
export const notaRapporto = (r: PerNota | null | undefined): string => {
  if (!r?.riepilogo) return ''
  const formato = r.formato || 'p7m'
  return `${formato === 'pades' ? 'Firmato' : `Firmato .${formato}`} — ${r.riepilogo}`
}
