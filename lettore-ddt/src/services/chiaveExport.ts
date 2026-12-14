// "><(((º> sabusabu <º)))><"
// chiaveExport.ts — Con che nome («chiave») archiviare un export del flusso manuale quando lo stesso
// documento è già in archivio con il nome che gli davano le regole di prima.
//
// Perché esiste. Il nome del file in data/<commessa>/json_exports è la chiave con cui il registro
// consegne (services/consegne, `perExport`), il Magazzino e SkyTower riconoscono un documento già
// visto. Dal 14/12/2026 i nomi nuovi non superano i 10 caratteri (routes/helpers.nomeExportSicuro), ma
// gli export archiviati fino a quel giorno hanno ancora il nome lungo: riscaricandone uno dalla scheda
// Archivio (o reincollando la risposta di Claude) il nome corto lo registrerebbe una SECONDA volta, e
// il riepilogo Fornitori conterebbe due volte gli stessi DDT. Qui si ritrova il nome vecchio e lo si
// continua a usare come chiave; l'Excel scaricato ha comunque il nome corto.
//
// Come si inserisce: /claude-to-excel chiede chiaveArchivio() prima di scrivere il JSON;
// /ddt-check-duplicates usa nomiExportStorici() per non segnalare un export come duplicato di se stesso.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  CARATTERI_VIETATI_NEI_NOMI,
  commessaJsonFolder,
  nomeBasePulito,
  nomeExportSicuro,
} from '../routes/helpers';
import { leggiRegistro } from './consegne';

// Lunghezza massima della regola rimasta in uso poche ore il 14/12/2026 (nome intero fino a 120
// caratteri, oltre troncato e chiuso da "_" + 8 cifre esadecimali dello SHA-1).
const LUNGHEZZA_REGOLA_DEL_14_12 = 120;

/**
 * I nomi (senza ".json") che le regole precedenti davano allo stesso nome richiesto, esclusi quelli
 * uguali al nome di oggi. Due regole:
 * - fino al 14/12/2026: il nome così com'era, tolto tutto dall'ultimo punto in poi. Perdeva pezzi
 *   ("2026.11_FORNITORE (19 file)" → "2026"), quindi un suo nome può appartenere a un altro documento:
 *   chiaveArchivio lo controlla prima di fidarsi;
 * - 14/12/2026, per poche ore: il nome intero fino a 120 caratteri, oltre troncato con l'impronta.
 */
export function nomiExportStorici(nomeRichiesto: unknown): string[] {
  if (typeof nomeRichiesto !== 'string' || !nomeRichiesto.trim()) return [];
  const primaRegola = path
    .basename(nomeRichiesto)
    .replace(CARATTERI_VIETATI_NEI_NOMI, '_')
    .replace(/\.[^.]+$/, '')
    .trim();
  const attuale = nomeExportSicuro(nomeRichiesto);
  return [...new Set([primaRegola, nomeRegolaDel1412(nomeRichiesto)])].filter(
    (n) => n && n !== attuale
  );
}

/** Il nome secondo la regola del 14/12/2026 (vedi LUNGHEZZA_REGOLA_DEL_14_12). */
function nomeRegolaDel1412(nomeRichiesto: string): string {
  const base = nomeBasePulito(nomeRichiesto);
  if (base.length <= LUNGHEZZA_REGOLA_DEL_14_12) return base;
  const impronta = crypto.createHash('sha1').update(base).digest('hex').slice(0, 8);
  const testa = base
    .slice(0, LUNGHEZZA_REGOLA_DEL_14_12 - impronta.length - 1)
    .replace(/[. ]+$/, '');
  return `${testa}_${impronta}`;
}

/**
 * Nome del file (con ".json") sotto cui archiviare l'export: quello già usato per lo stesso documento,
 * se c'è, altrimenti `chiaveNuova`.
 *
 * @param commessaId cartella dati della commessa (già validata dal chiamante)
 * @param nomeRichiesto il nome da cui si parte: "fileName" di Claude o nome del PDF caricato
 * @param fileNameDichiarato il "fileName" dentro il JSON di Claude, se c'è: serve a distinguere due
 *        documenti che la prima regola faceva finire nello stesso file
 * @param chiaveNuova il nome di oggi, "<nome corto>.json"
 *
 * Un nome vecchio si riusa solo se è davvero dello stesso documento:
 * - il file è ancora in archivio: il suo "fileName" non deve essere diverso da quello dichiarato ora
 *   (se uno dei due manca non si può smentire, e si riusa);
 * - il file è stato potato (l'archivio tiene gli ultimi `maxJsonExports`) ma il registro consegne ha
 *   ancora il blocco: si riusa solo il nome della regola del 14/12, che non perdeva pezzi. Con la
 *   prima regola non c'è modo di sapere di chi fosse il blocco, e riusarlo potrebbe cancellare le
 *   consegne di un altro documento: meglio un blocco nuovo (il controllo «DDT già estratti» e
 *   l'anomalia «DDT ripetuto» del riepilogo Fornitori segnalano l'eventuale doppione).
 */
export function chiaveArchivio(
  commessaId: string,
  nomeRichiesto: unknown,
  fileNameDichiarato: string | undefined,
  chiaveNuova: string
): string {
  const storici = nomiExportStorici(nomeRichiesto);
  if (storici.length === 0) return chiaveNuova;
  const cartella = commessaJsonFolder(commessaId);
  const senzaPerdite = typeof nomeRichiesto === 'string' ? nomeRegolaDel1412(nomeRichiesto) : '';
  let nelRegistro: Record<string, unknown> | undefined;

  for (const nome of storici) {
    const chiave = `${nome}.json`;
    // oltre i 255 caratteri il file non è mai potuto esistere (è il guasto del 14/12/2026)
    if (chiave.length > 255) continue;
    let salvato: unknown;
    try {
      salvato = JSON.parse(fs.readFileSync(path.join(cartella, chiave), 'utf8'));
    } catch {
      salvato = undefined; // assente o illeggibile: si guarda il registro
    }
    if (salvato && typeof salvato === 'object') {
      const suo = (salvato as { fileName?: unknown }).fileName;
      const diverso =
        typeof suo === 'string' &&
        suo.trim() !== '' &&
        fileNameDichiarato !== undefined &&
        suo.trim() !== fileNameDichiarato;
      if (!diverso) return chiave;
      continue;
    }
    if (nome !== senzaPerdite) continue;
    nelRegistro ??= leggiRegistro(path.dirname(cartella), commessaId).perExport;
    if (nelRegistro[chiave]) return chiave;
  }
  return chiaveNuova;
}
