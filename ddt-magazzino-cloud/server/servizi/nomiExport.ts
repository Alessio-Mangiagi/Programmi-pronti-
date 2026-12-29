// "><(((º> sabusabu <º)))><"
/**
 * Nomi corti degli export DDT: che nome dare all'Excel scaricato e sotto quale nome («chiave»)
 * archiviare l'export nella commessa.
 *
 * Perché esiste. Il nome arriva da fuori: il campo "fileName" che Claude riporta nel JSON (il nome del
 * PDF allegato; con più PDF insieme li unisce con " + ", e 19 DDT fanno oltre 1.000 caratteri) o il nome
 * del PDF scelto nella pagina. Regola dell'utente (14/12/2026): «i nomi devono essere il più corto
 * possibile, mai oltre i 10 caratteri» (l'estensione non conta). È la stessa regola del Lettore DDT
 * della suite (lettore-ddt/src/routes/helpers.ts): lo stesso documento prende lo stesso nome nei due
 * programmi.
 *
 * Qui il nome è anche una CHIAVE: ddt_export è unica per (commessa, nome) e i carichi del Magazzino
 * portano chiave_import = "<commessa>/<nome>" (magazzino/importaDdt.caricaRighe li SOSTITUISCE a ogni
 * salvataggio). Quindi lo stesso documento deve dare sempre lo stesso nome (risalvarlo aggiorna, non
 * raddoppia) e due documenti diversi mai lo stesso (uno cancellerebbe l'export e i carichi dell'altro).
 * La regola di prima tagliava a 150 caratteri e toglieva tutto dall'ultimo punto: due gruppi di PDF con
 * gli stessi primi nomi, o due riepiloghi "2026.11_FORNITORE (19 file)", finivano nella stessa chiave.
 *
 * Come si inserisce: rotte/ddt.ts (/claude-to-excel, /ddt-check-duplicates) e magazzino/rotte.ts
 * (/api/importazioni/upload) chiedono qui il nome nuovo e, con chiaveArchivio, la chiave già usata da
 * un export salvato con le regole di prima.
 */
import crypto from 'crypto';
import path from 'path';
import type { Db } from '../db/index';

/** Lunghezza massima del nome di un export, estensione esclusa. */
export const LUNGHEZZA_MAX_NOME_EXPORT = 10;

// Un nome più lungo diventa SIGLA + impronta: fino a 4 lettere maiuscole che dicono di cosa si tratta
// (di solito il fornitore) e 6 caratteri minuscoli che lo rendono unico. 4 + 6 = 10.
const LETTERE_SIGLA = 4;
const CARATTERI_IMPRONTA = LUNGHEZZA_MAX_NOME_EXPORT - LETTERE_SIGLA;
// Parole che non dicono niente sul documento: le estensioni rimaste in mezzo ai nomi uniti da " + "
// e "DDT", che c'è in quasi tutti i nomi. "DDT" resta la sigla di riserva quando non c'è altro.
const PAROLE_GENERICHE = new Set(['pdf', 'json', 'xlsx', 'xls', 'p7m', 'tsd', 'm7m', 'ddt', 'file']);

/** Caratteri che Windows non ammette in un nome di file (più i caratteri di controllo). */
// eslint-disable-next-line no-control-regex -- i caratteri di controllo sono proprio ciò che va tolto dai nomi
export const CARATTERI_VIETATI = /[<>:"/\\|?*\x00-\x1f]/g;

// Un'estensione vera: un punto seguito da 1-5 lettere o cifre con almeno una lettera (".pdf", ".xlsx",
// ".p7m"). I DDT di cantiere hanno i punti nel nome ("2026.11.03_Vinci_CS_03.13"): ".13" non è un'estensione.
const ESTENSIONE_VERA = /\.(?=[A-Za-z0-9]{1,5}$)(?=[0-9]*[A-Za-z])[A-Za-z0-9]+$/;

/**
 * Sigla di un nome lungo: le prime lettere della prima parola fatta di sole lettere (almeno 3).
 * "2026.11.03_Vinci_F_T_Aggregato__CS_03.13" → "VINC"; "2026.11.03_3460_SICILIANA_PREFABBRICATI" →
 * "SICI". Date, numeri di DDT e codici di cantiere ("CS", "F", "T") si saltano; gli accenti si tolgono.
 */
function siglaDelNome(base: string): string {
  const parola = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .find((p) => /^[A-Za-z]{3,}$/.test(p) && !PAROLE_GENERICHE.has(p.toLowerCase()));
  return (parola || 'DDT').slice(0, LETTERE_SIGLA).toUpperCase();
}

/**
 * Il nome richiesto ridotto a un nome di file valido, ancora lungo quanto serve: ultimo pezzo del
 * percorso (con "/" o "\": il server gira su Linux, i nomi arrivano da Windows), caratteri vietati
 * sostituiti da "_", estensione vera tolta, niente punti o spazi in fondo.
 */
export function nomeBasePulito(nomeRichiesto: string): string {
  return (nomeRichiesto.split(/[\\/]/).pop() || '')
    .replace(CARATTERI_VIETATI, '_')
    .replace(ESTENSIONE_VERA, '')
    .trim()
    .replace(/[. ]+$/, '');
}

/**
 * Nome base (senza estensione) di un export, oppure `undefined` se dal nome richiesto non resta niente
 * di utilizzabile.
 * - fino a LUNGHEZZA_MAX_NOME_EXPORT caratteri il nome resta com'è ("DDT 001");
 * - oltre diventa sigla + impronta: siglaDelNome + 6 caratteri in base 36 dello SHA-1 del nome intero,
 *   per esempio "2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf" → "VINCkdjoed".
 *
 * Un'impronta e non un numero progressivo, la data o un taglio: serve un nome che dipenda solo dal
 * documento (vedi l'intestazione del file). "2026.11.03" è l'inizio di tutti i DDT del giorno: tagliare
 * a 10 caratteri li farebbe coincidere. 6 caratteri in base 36 sono oltre due miliardi di combinazioni
 * per sigla. Il nome intero non si perde: resta nel campo "fileName" dentro l'export, che l'Archivio mostra.
 *
 * Il risultato è un punto fisso (ripassarlo dalla funzione lo lascia uguale): serve quando la pagina
 * rimanda al server il nome di un export già salvato.
 */
export function nomeExportSicuro(nomeRichiesto: unknown): string | undefined {
  if (typeof nomeRichiesto !== 'string') return undefined;
  const base = nomeBasePulito(nomeRichiesto);
  if (!base) return undefined;
  if (base.length <= LUNGHEZZA_MAX_NOME_EXPORT) return base;
  // 10 cifre esadecimali = 40 bit: stanno in un numero JavaScript senza perdere precisione
  const impronta = parseInt(crypto.createHash('sha1').update(base).digest('hex').slice(0, 10), 16)
    .toString(36)
    .padStart(CARATTERI_IMPRONTA, '0')
    .slice(-CARATTERI_IMPRONTA);
  return `${siglaDelNome(base)}${impronta}`;
}

/**
 * Da dove si prende il nome di un export: 1° il "fileName" che Claude riporta nel JSON (se non è il
 * segnaposto "[nome esatto del PDF allegato]" rimasto tale e quale), 2° il nome mandato dalla pagina.
 * `dichiarato` è il "fileName" del JSON quando c'è: chiaveArchivio lo confronta con quello degli export
 * già salvati per non scambiare un documento per un altro.
 */
export function nomeRichiesto(parsed: unknown, nomeDallaPagina: unknown): { richiesto: string; dichiarato: string | undefined } {
  const fileName = parsed && typeof parsed === 'object' ? (parsed as { fileName?: unknown }).fileName : undefined;
  const dichiarato = typeof fileName === 'string' && fileName.trim() ? fileName.trim() : undefined;
  const dalJson = dichiarato && !/[[\]]/.test(dichiarato) ? dichiarato : undefined;
  return { richiesto: dalJson || (typeof nomeDallaPagina === 'string' ? nomeDallaPagina : ''), dichiarato };
}

/**
 * Il nome (senza ".json") che /claude-to-excel dava allo stesso nome richiesto fino al 14/12/2026:
 * ultimo pezzo del percorso, caratteri vietati → "_", tolto tutto dall'ultimo punto, taglio a 150.
 * Stringa vuota se non c'è o se coincide con il nome di oggi. path.posix: è il basename che ha girato
 * in produzione (Vercel è Linux), e qui deve dare lo stesso risultato anche provando su Windows.
 */
export function nomeExportStorico(richiesto: unknown): string {
  if (typeof richiesto !== 'string' || !richiesto.trim()) return '';
  const vecchio = path.posix
    .basename(richiesto)
    .replace(CARATTERI_VIETATI, '_')
    .replace(/\.[^.]+$/, '')
    .trim()
    .slice(0, 150);
  return vecchio && vecchio !== nomeExportSicuro(richiesto) ? vecchio : '';
}

/**
 * Nome (con ".json") sotto cui archiviare l'export: quello già usato per lo stesso documento, se c'è,
 * altrimenti `chiaveNuova`.
 *
 * Gli export salvati prima del 14/12/2026 hanno ancora il nome lungo. Risalvandone uno (scheda
 * Archivio, «File recenti», risposta di Claude reincollata) il nome corto creerebbe una SECONDA riga in
 * ddt_export e un secondo gruppo di carichi nel Magazzino: gli stessi DDT contati due volte. Qui si
 * ritrova la riga vecchia e si continua a usarla come chiave; l'Excel scaricato ha comunque il nome corto.
 *
 * @param candidati chiavi con cui lo stesso documento può essere già in archivio, in ordine di
 *        preferenza: il nome della riga dell'Archivio da cui si riscarica, il nome della regola di prima
 * @param dichiarato il "fileName" dentro il JSON che si sta salvando, se c'è
 *
 * Un candidato si usa solo se la riga esiste e il suo "fileName" non è diverso da quello dichiarato
 * (se uno dei due manca non si può smentire, e si riusa). Il controllo serve perché la regola di prima
 * perdeva pezzi: "2026.11_FORNITORE (19 file)" e "2026.11_ALTRO (3 file)" finivano tutti e due in
 * "2026.json", e riusare quella chiave per il secondo cancellerebbe i carichi del primo.
 */
export async function chiaveArchivio(d: Db, commessa: string, candidati: Array<string | undefined>, dichiarato: string | undefined, chiaveNuova: string): Promise<string> {
  for (const chiave of new Set(candidati.filter((c): c is string => !!c && c !== chiaveNuova))) {
    const riga = await d.uno<{ suo: string | null }>(`SELECT dati->>'fileName' AS suo FROM ddt_export WHERE commessa = $1 AND nome = $2`, [commessa, chiave]);
    if (!riga) continue;
    const suo = (riga.suo || '').trim();
    if (suo && dichiarato !== undefined && suo !== dichiarato) continue;
    return chiave;
  }
  return chiaveNuova;
}

/**
 * Nome dell'Excel da scaricare e chiave d'archivio per un export che arriva dal Lettore DDT.
 * @param nomeDallaPagina il nome del PDF scelto nella pagina (campo `pdfFileName`)
 * @param nomeArchivio la riga dell'Archivio da cui la pagina sta riscaricando (campo `nomeArchivio`), se c'è
 * Senza nessun nome utilizzabile si ripiega su "DDT" + impronta dell'istante (un nome per salvataggio).
 */
export async function nomiPerExport(
  d: Db,
  commessa: string,
  parsed: unknown,
  nomeDallaPagina: unknown,
  nomeArchivio?: unknown
): Promise<{ nomeExcel: string; chiave: string }> {
  const { richiesto, dichiarato } = nomeRichiesto(parsed, nomeDallaPagina);
  // nome di riserva: lo "0" davanti e niente trattini, così nessun pezzo dell'UUID è una parola di sole
  // lettere ("aebc") che siglaDelNome prenderebbe al posto di "DDT" (capitava circa una volta su 15)
  const corto = nomeExportSicuro(richiesto) ?? nomeExportSicuro(`DDT_${Date.now()}_0${crypto.randomUUID().replace(/-/g, '')}`)!;
  const storico = nomeExportStorico(richiesto);
  const chiave = await chiaveArchivio(
    d,
    commessa,
    [typeof nomeArchivio === 'string' && nomeArchivio.trim() ? nomeArchivio.trim() : undefined, storico ? `${storico}.json` : undefined],
    dichiarato,
    `${corto}.json`
  );
  return { nomeExcel: `${corto}.xlsx`, chiave };
}
