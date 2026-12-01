// "><(((º> sabusabu <º)))><"
// PDF firmati digitalmente, richiesta del 06/11/2026 (buste .p7m) estesa il 01/12/2026 (voce 122: .tsd, .m7m e
// PDF con la firma dentro): un PCQ o un computo firmato dal direttore lavori arriva spesso così, da upload o da
// SkyTower.
//
// Il lavoro vero lo fa il motore comune della suite (shared/firma, CONTRATTI §10): apre la busta, tira fuori il
// PDF e verifica le firme (catena fino agli enti qualificati eIDAS, revoca, marca temporale). Qui:
//   - eBustaFirmata: riconoscimento senza processi (estensione .p7m/.tsd/.m7m o contenuto), per l'upload e per
//     SkyTower;
//   - ePdfFirmato: PDF con la firma dentro (PAdES), riconosciuto dal contenuto; il PDF resta com'è, serve solo
//     il rapporto;
//   - eFirmaStaccata: .p7s, solo le firme: senza il documento non c'è niente da leggere, si rifiuta all'ingresso;
//   - apriBusta: busta -> PDF + sintesi della firma da salvare nel lavoro (stato.json); errori già scritti per
//     chi usa la pagina. La pipeline la chiama nel passo "firma", prima dell'estrazione, così anche
//     "Rielabora" rifà la verifica;
//   - verificaPdfFirmato: stesso passo per i PDF firmati dentro, ma un errore non ferma il lavoro (lo decide la
//     pipeline): il PDF si legge comunque.
// Il client vero è in dipendenzeFirma: i test lo sostituiscono con uno finto, come per SkyTower.
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

export const dipendenzeFirma = {
  // stesso percorso da src/: ponte-trimble/src -> ../../shared
  client: require('../../shared/firma/firma.js'),
};

/** Le estensioni delle buste che contengono il documento: il motore le apre tutte con apri(busta, nome). */
export const RX_BUSTA = /\.(p7m|tsd|m7m)$/i;

/** Messaggio unico per il .p7s caricato da solo: upload, SkyTower e pagina dicono la stessa cosa. */
export const MESSAGGIO_P7S = 'Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF';

export function eBustaFirmata(buffer, nome) {
  return dipendenzeFirma.client.eBustaFirmata(buffer, nome);
}

/**
 * PDF con la firma dentro (PAdES) o con la marca temporale del documento. Chiamata opzionale: una copia della
 * suite con un shared/firma di prima del 01/12/2026 non ha ePdfFirmato, e senza questo controllo ogni PDF
 * normale farebbe fallire la pipeline invece di passare come prima.
 */
export function ePdfFirmato(buffer) {
  return Boolean(dipendenzeFirma.client.ePdfFirmato?.(buffer));
}

/** File .p7s (solo le firme, il documento è a parte): si riconosce dal nome, come fa il motore. */
export function eFirmaStaccata(nome) {
  return /\.p7s\s*$/i.test(String(nome || ''));
}

/** "offerta.pdf.p7m" -> "offerta.pdf", anche .tsd, .m7m e .p7s ("offerta.pdf.p7m.tsd" -> "offerta.pdf"). */
export function nomeSenzaP7m(nome) {
  let n = path.basename(String(nome || 'documento.pdf'));
  while (/\.(p7m|tsd|m7m|p7s)$/i.test(n)) n = n.slice(0, -4);
  return n || 'documento.pdf';
}

/** Quello che resta nel lavoro: esito, riga per la UI e i firmatari, senza i dettagli tecnici del motore. */
export function sintesiFirma(rapporto) {
  return {
    esito: rapporto.esito,
    riepilogo: rapporto.riepilogo,
    // p7m | tsd | m7m | pades: la pagina lo mostra accanto al bollino (motori di prima: assente)
    formato: rapporto.formato ?? null,
    livelli: rapporto.livelli,
    firme: (rapporto.firme || []).map((f) => ({
      firmatario: f.firmatario,
      codiceFiscale: f.codice_fiscale ?? null,
      ente: f.ente_certificatore ?? null,
      tipo: f.tipo ?? null,
      esito: f.esito,
      motivi: f.motivi || [],
      // informazioni che non cambiano l'esito (PDF aggiornato e firmato di nuovo, dati PAdES-LT aggiunti)
      note: f.note || [],
      // la data che vale: marca temporale se valida, altrimenti quella dichiarata dal firmatario
      data: (f.marca_temporale?.valida ? f.marca_temporale.data : null) ?? f.data_firma_dichiarata ?? null,
      marcaTemporale: Boolean(f.marca_temporale?.valida),
      // marca della busta .tsd/.m7m o del documento PDF, non della firma: è lei a dare la data certa
      marcaEsterna: Boolean(f.marca_temporale?.esterna),
    })),
    // marche esterne alle firme (.tsd, .m7m, marca del documento PDF): un PDF solo marcato ha queste e nessuna firma
    marche: (rapporto.marche || []).map((m) => ({
      data: m.data ?? null, esito: m.esito ?? null, ente: m.ente ?? null, formato: m.formato ?? null,
    })),
    verificataIl: new Date().toISOString(),
  };
}

/** Errore del motore -> messaggio per chi usa la pagina (stesso testo per buste e PDF firmati dentro). */
function erroreLeggibile(e) {
  if (e.code === 'FIRMA_NON_INSTALLATA') {
    return new Error('componente firma digitale non installato: lanciare shared\\firma\\installa.bat, poi "Rielabora"');
  }
  if (e.code === 'BUSTA_ILLEGGIBILE') return new Error('file firmato illeggibile: ' + e.message);
  return new Error('verifica della firma non riuscita: ' + e.message);
}

/**
 * Apre la busta (.p7m, .tsd, .m7m) e verifica le firme. Una firma non valida non ferma il lavoro: resta scritta
 * in `firma`. `nome` è il nome vero del file caricato: il motore ci riconosce .tsd e .m7m (oltre che dal
 * contenuto), mentre in archivio la busta sta sotto un nome interno.
 * @returns {Promise<{pdf: Buffer, nomePdf: string, firma: object}>}
 * @throws Error con un messaggio per l'utente (motore non installato, busta rotta, contenuto non PDF)
 */
export async function apriBusta(buffer, nome, { rete = true } = {}) {
  let aperta;
  try {
    aperta = await dipendenzeFirma.client.apri(buffer, nome, { rete });
  } catch (e) {
    throw erroreLeggibile(e);
  }
  const pdf = aperta.contenuto;
  if (!(/\.pdf$/i.test(aperta.nomeContenuto || '') || pdf.subarray(0, 5).toString('latin1') === '%PDF-')) {
    throw new Error('la busta firmata contiene "' + aperta.nomeContenuto + '": serve un PDF');
  }
  return { pdf, nomePdf: aperta.nomeContenuto || nomeSenzaP7m(nome), firma: sintesiFirma(aperta.rapporto) };
}

/**
 * PDF con la firma dentro: il motore restituisce il PDF invariato (non si usa) e il rapporto. null se, guardato
 * da vicino, il PDF non ha firme leggibili (un "/ByteRange" scritto nel testo, per esempio).
 * @returns {Promise<object|null>} la sintesi da salvare in `firma`
 * @throws Error con un messaggio per l'utente: la pipeline lo trasforma in un avviso, non in un errore
 */
export async function verificaPdfFirmato(buffer, nome, { rete = true } = {}) {
  let aperta;
  try {
    aperta = await dipendenzeFirma.client.apri(buffer, nome, { rete });
  } catch (e) {
    throw erroreLeggibile(e);
  }
  return aperta.rapporto?.firmato ? sintesiFirma(aperta.rapporto) : null;
}
