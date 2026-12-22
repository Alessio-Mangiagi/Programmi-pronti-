// "><(((º> sabusabu <º)))><"
/**
 * Maschera e import del timesheet di un dipendente (12/12/2026). Richiesta: «l'esportazione deve dare un foglio
 * excel con i dati inseriti e devo poter scaricare la maschera da usare come import per i medesimi dati».
 * Risposte dell'utente:
 * - 1b: si importano mesi inseriti a mano (righe di progetti e assenze, con la tariffa della riga) e tariffe per
 *   progetto (le presenze da cartellino si importavano fino al 12/12/2026 sera: da allora la riga PRES sono le ore
 *   giornaliere da contratto, calcolate, e non si importa); nei mesi gestiti da Copilota le ore dei progetti del file diventano ore
 *   in calendario: Copilota crea le fasce dalle 08:00 e applica tutte le regole delle ore (progetto assegnato e
 *   aperto, niente weekend, festivi, ferie e giorni futuri, ore massime del progetto, tetto da contratto);
 * - 2a: un file per dipendente da un mese a un altro, un foglio per mese («AAAA-MM») con le righe del foglio
 *   «Timesheet Mensile», già compilato con i dati che ci sono, più i fogli «Tariffe», «Progetti», «Istruzioni»;
 *   si reimporta anche il foglio «Timesheet Mensile» del file di «Scarica Excel» (servizi/timesheet-excel.ts);
 * - 3b: cella vuota = il dato resta com'è; si importa solo quello che è scritto (0 toglie il dato).
 *
 * Flusso come la pagina Importa (rotte/importa.ts): l'anteprima dice mese per mese cosa cambia senza scrivere
 * nulla; la conferma rimanda lo stesso file, lo ricontrolla e salva tutto in una transazione. Con anche un solo
 * errore non si salva nulla. I mesi chiusi non si toccano: le loro differenze sono segnalate e lasciate fuori.
 *
 * Quale mese è «gestito da Copilota» (modoMese): quello in cui il dipendente ha ore registrate, o che viene dopo
 * la prima ora mai registrata in Copilota (da allora il programma è in uso). I mesi di prima sono storico e si
 * inseriscono a mano, come con «Inserisci questo mese a mano»; un mese già inserito a mano resta tale.
 *
 * Dal 12/12/2026 sera la stessa analisi del calendario serve anche la griglia della sezione Timesheet
 * (analizzaOreGriglia, rotta PUT /api/timesheet/:id/ore): HR scrive le ore dei progetti direttamente nelle celle e
 * diventano fasce in calendario come quelle del file. Gli errori lì nominano riga e data invece di foglio e cella.
 *
 * Dal 12/12/2026 sera (più tardi, «ferie anche nella maschera. se ho inserito ore lavorate non devo poter inserire
 * ferie o permessi. se nei file caricati appare questa incongruenza segnala la cella in rosso»): nei mesi gestiti da
 * Copilota anche la riga ASS-01 (ferie e permessi) del foglio si importa e diventa assenze approvate, come nella
 * griglia (analizzaMeseCalendario); un giorno di ferie non prende ore lavorate e un permesso con le ore del giorno
 * non passa le ore da contratto (risposta 2b, comune/timesheet.ts#incongruenzaOreFerie). Ogni errore di una cella del file ha la
 * sua chiave «R<riga>.<data>» e l'anteprima disegna il foglio con quelle celle in rosso (MeseAnalizzato.griglia).
 */
import type ExcelJS from 'exceljs';
import type { Prisma, PrismaClient, Progetto } from '../../generated/prisma/client';
import { formattaData } from '../../comune/date';
import { centesimiDaEuro, formattaEuro } from '../../comune/importi';
import { adattaFasce, fasceBrevi, minutiFasce, type FasciaOraria } from '../../comune/orario-generale';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { meseLeggibile, periodoLeggibile, RE_MESE_PAGA, spostaMese } from '../../comune/paghe';
import { messaggioMassimo, minutiMassimiGiorno, superamentiMassimo } from '../../comune/registrazioni';
import {
  costruisciMese,
  erroriGiorniMeseAMano,
  ferieIntere,
  giorniOreEFerie,
  incongruenzaOreFerie,
  minutiDaTestoOre,
  minutiDelGiorno,
  RIGHE_ASSENZA,
  schemaMeseStorico,
  schemaTariffe,
  tariffaRiga,
  type DatiTimesheet,
  type RigaStorico,
  type OreGriglia,
  type TariffaPeriodo,
  type TimesheetMese,
  type VoceAssenza,
  chiaveCellaAssenza,
  VOCI_ASSENZA,
  voceSanitaria,
  type ConfermaSanitarie,
} from '../../comune/timesheet';
import { caricaLibro, dataCella, stileIntestazione, testoCella, valoreGrezzo } from './excel';
import { dataExcel, FORMATO_EURO, nuovoLibro } from './excel-formule';
import { controllaMesiAperti, estremiMese } from './mesi-chiusi';
import { caricaContestoOre, chiavePermesso, erroreTettoGiorno, erroriRegole, type ContestoOre } from './regole-ore';
import { caricaDatiTimesheet, type DipendenteTimesheet } from './timesheet';
import { confermaSanitarie, NOTA_IMPORT_EXCEL, NOTA_TIMESHEET, pianoAssenzeTimesheet, type AssenzaEsistente, type CambioAssenza, type PianoAssenze } from './timesheet-assenze';
import { F_TS, foglioTimesheet, lettera } from './timesheet-excel';
import { inTransazione } from './transazioni';

/** Mesi al massimo in una maschera: tre anni bastano per lo storico e il file resta leggero. */
export const MAX_MESI_MASCHERA = 36;
/** Righe senza codice sotto i progetti di ogni mese, per aggiungerne uno. */
const RIGHE_VUOTE = 3;
const F_ISTR = 'Istruzioni';
const F_TAR = 'Tariffe';
const F_PRJ = 'Progetti';
const RE_FOGLIO_MESE = /^\d{4}-\d{2}$/;
/** Righe calcolate del «Timesheet Mensile» (e della maschera): si saltano, i totali li rifà Copilota. */
const RIGHE_CALCOLATE = new Set(['TOT-PRJ', 'SUBTOT', 'PROG.', 'CODICE']);
const CODICI_ASSENZA = new Map<string, VoceAssenza>(Object.entries(RIGHE_ASSENZA).map(([voce, r]) => [r.codice, voce as VoceAssenza]));

/**
 * Giornata tipo da cui nascono le fasce delle ore importate (risposta 1b: «dalle 08:00»), in ordine di
 * preferenza: mattina, pomeriggio dalle 13:00, poi la pausa pranzo e la notte solo se il resto è pieno.
 * Il tetto da contratto (8 ore per 40 settimanali) di solito si ferma molto prima.
 */
const GIORNATA_TIPO: FasciaOraria[] = [
  { oraInizio: '08:00', oraFine: '12:00' },
  { oraInizio: '13:00', oraFine: '23:59' },
  { oraInizio: '12:00', oraFine: '13:00' },
  { oraInizio: '00:00', oraFine: '08:00' },
];

// ── Modo del mese ───────────────────────────────────────────────────────────────────────

export type ModoMese = 'calendario' | 'storico';

/** Come si importa un mese (vedi l'intestazione del file). `meseInizio`: primo mese con ore in Copilota. */
export function modoMese(dati: DatiTimesheet, mese: string, meseInizio: string): ModoMese {
  if (dati.storico.has(mese)) return 'storico';
  if (dati.fasce.some((f) => f.data.startsWith(mese))) return 'calendario';
  return mese < meseInizio ? 'storico' : 'calendario';
}

/** Primo mese con ore registrate in Copilota, di chiunque: da lì il programma è in uso. Senza ore, il mese di oggi. */
export async function meseInizioCopilota(prisma: PrismaClient, oggi: string): Promise<string> {
  const prima = await prisma.registrazioneOraria.findFirst({ orderBy: { data: 'asc' }, select: { data: true } });
  return prima ? prima.data.slice(0, 7) : oggi.slice(0, 7);
}

/** Mesi "AAAA-MM" da `da` ad `a` compresi. */
export function mesiFra(da: string, a: string): string[] {
  const mesi: string[] = [];
  for (let m = da; m <= a; m = spostaMese(m, 1)) mesi.push(m);
  return mesi;
}

/**
 * Fasce per `minuti` ore in una giornata in cui `occupate` sono già prese (ore di altri progetti): si riempie la
 * giornata tipo dalle 08:00 saltando i tratti occupati; i tratti che si toccano si uniscono. Se la giornata non
 * ha abbastanza posto le fasce coprono meno minuti di quelli chiesti (lo segnala chi chiama).
 * Esempio: 6 ore con 08:00–10:00 già occupate → 10:00–12:00 e 13:00–17:00.
 */
export function fasceDaMinuti(minuti: number, occupate: FasciaOraria[]): FasciaOraria[] {
  const scelte: FasciaOraria[] = [];
  let resto = minuti;
  for (const blocco of GIORNATA_TIPO) {
    if (resto <= 0) break;
    // adattaFasce toglie i tratti occupati e, se avanza tempo, taglia dalla fine: si tengono le prime ore
    const { fasce, minuti: presi } = adattaFasce([blocco], [...occupate, ...scelte], resto);
    scelte.push(...fasce);
    resto -= presi;
  }
  return scelte
    .sort((a, b) => a.oraInizio.localeCompare(b.oraInizio))
    .reduce<FasciaOraria[]>((unite, f) => {
      const ultima = unite[unite.length - 1];
      if (ultima && ultima.oraFine === f.oraInizio) ultima.oraFine = f.oraFine;
      else unite.push({ ...f });
      return unite;
    }, []);
}

// ── Maschera ────────────────────────────────────────────────────────────────────────────

/** Testo della riga 2 di un foglio mese: dice come verrà importato. */
function notaMese(modo: ModoMese, chiuso: boolean, giaAMano: boolean): string {
  if (chiuso) return 'Mese chiuso (Esporta → Estratti mensili): questo foglio non si importa finché HR non lo riapre.';
  if (modo === 'calendario') {
    return 'Mese gestito da Copilota: le ore dei progetti diventano ore in calendario (fasce dalle 08:00, con tutte le regole di Copilota), al massimo la riga PRES del giorno. Ferie e permessi (ASS-01), malattia (ASS-02) e infortunio (ASS-03) diventano assenze approvate; malattia e infortunio solo a giornata intera (C6 o 0) e con la password di HR alla conferma. Un giorno di ferie, malattia o infortunio non prende ore lavorate; un permesso sì, ma insieme non oltre C6 (in rosso se succede). La tariffa della riga (in grigio) non si importa.';
  }
  return giaAMano
    ? 'Mese inserito a mano: si importano righe di progetti e assenze e la tariffa della riga. Progetti + assenze del giorno fino alle ore da contratto (C6).'
    : 'Mese di prima di Copilota, da inserire a mano: si importano righe di progetti e assenze e la tariffa della riga. Progetti + assenze del giorno fino alle ore da contratto (C6).';
}

/** Mese "AAAA-MM" → data del primo del mese, per le celle «mese» del foglio Tariffe. */
const meseExcel = (mese: string) => dataExcel(`${mese}-01`);

/**
 * La maschera di import di un dipendente da `mesi[0]` all'ultimo mese (risposta 2a): «Istruzioni», un foglio per
 * mese già compilato con i dati di oggi, «Tariffe» (tutti i periodi del dipendente), «Progetti» (codici validi).
 */
export function creaMaschera(opz: {
  dip: DipendenteTimesheet;
  dati: DatiTimesheet;
  mesi: string[];
  meseInizio: string;
  chiusi: Set<string>;
  progetti: Progetto[];
  oggi: string;
}): ExcelJS.Workbook {
  const { dip, dati, mesi } = opz;
  const libro = nuovoLibro();
  foglioIstruzioni(libro, dip, mesi, opz.oggi);
  for (const mese of mesi) {
    const m = costruisciMese(dati, mese);
    const modo = modoMese(dati, mese, opz.meseInizio);
    foglioTimesheet(libro, dip, m, {
      nome: mese,
      maschera: { calendario: modo === 'calendario', righeVuote: RIGHE_VUOTE, nota: notaMese(modo, opz.chiusi.has(mese), dati.storico.has(mese)), oggi: opz.oggi },
    });
  }

  const perId = new Map(opz.progetti.map((p) => [p.id, p]));
  const tar = libro.addWorksheet(F_TAR, { views: [{ state: 'frozen', ySplit: 1 }] });
  tar.columns = [{ width: 18 }, { width: 40 }, { width: 12 }, { width: 24 }, { width: 14 }, { width: 3 }, { width: 100 }];
  tar.getRow(1).values = ['Codice progetto', 'Nome progetto', 'Dal mese', 'Al mese (vuoto = in corso)', 'Tariffa (€/h)'];
  stileIntestazione(tar.getRow(1));
  const tariffe = [...dati.tariffe].sort((a, b) => (perId.get(a.progettoId)?.codice ?? '').localeCompare(perId.get(b.progettoId)?.codice ?? '', 'it') || a.dalMese.localeCompare(b.dalMese));
  tariffe.forEach((t, i) => {
    const r = tar.getRow(2 + i);
    r.values = [perId.get(t.progettoId)?.codice ?? '', perId.get(t.progettoId)?.nome ?? '', meseExcel(t.dalMese), t.alMese ? meseExcel(t.alMese) : null, t.tariffaCent / 100];
    r.getCell(3).numFmt = 'mm/yyyy';
    r.getCell(4).numFmt = 'mm/yyyy';
    r.getCell(5).numFmt = FORMATO_EURO;
  });
  [
    'Una riga per periodo: da che mese a che mese vale la tariffa oraria del dipendente su quel progetto (mesi come 03/2025 o 2025-03).',
    'Per i progetti scritti in questo foglio i periodi diventano quelli del foglio; i progetti che non compaiono restano come sono in Copilota.',
    'Per togliere tutte le tariffe di un progetto usa la scheda dipendente (Timesheet e pagamenti → Tariffe per progetto).',
    'Dove non c\'è una tariffa per il mese vale il costo orario lordo del dipendente.',
  ].forEach((testo, i) => {
    const c = tar.getCell(3 + i, 7);
    c.value = testo;
    c.font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };
  });

  const prj = libro.addWorksheet(F_PRJ, { views: [{ state: 'frozen', ySplit: 1 }] });
  prj.columns = [{ width: 18 }, { width: 44 }, { width: 10 }, { width: 12 }, { width: 12 }, { width: 22 }, { width: 18 }];
  prj.getRow(1).values = ['Codice', 'Nome', 'Stato', 'Inizio', 'Fine', `Assegnato a ${dip.cognome} ${dip.nome}`, 'Ore massime al giorno'];
  stileIntestazione(prj.getRow(1));
  [...opz.progetti]
    .sort((a, b) => a.codice.localeCompare(b.codice, 'it'))
    .forEach((p, i) => {
      const r = prj.getRow(2 + i);
      r.values = [p.codice, p.nome, p.stato, dataExcel(p.dataInizio), p.dataFine ? dataExcel(p.dataFine) : null, dati.assegnati.includes(p.id) ? 'sì' : 'no', p.maxMinutiGiorno ? p.maxMinutiGiorno / 60 : null];
      r.getCell(4).numFmt = 'dd/mm/yyyy';
      r.getCell(5).numFmt = 'dd/mm/yyyy';
    });
  return libro;
}

function foglioIstruzioni(libro: ExcelJS.Workbook, dip: DipendenteTimesheet, mesi: string[], oggi: string) {
  const f = libro.addWorksheet(F_ISTR);
  f.getColumn(1).width = 130;
  const righe: [string, 'titolo' | 'sezione' | 'testo'][] = [
    ['MASCHERA DI IMPORT DEL TIMESHEET', 'titolo'],
    [`Collaboratore: ${dip.cognome} ${dip.nome} (${dip.matricola}). Mesi: da ${meseLeggibile(mesi[0])} a ${meseLeggibile(mesi[mesi.length - 1])}. Scaricata da Copilota il ${formattaData(oggi)}.`, 'testo'],
    ['', 'testo'],
    ['Come si compila', 'sezione'],
    ['Un foglio per mese (nome AAAA-MM), con le righe del foglio «Timesheet Mensile»: PRES (ore giornaliere da contratto meno le assenze, calcolate: non si scrivono e non si importano), un progetto per riga (codice in colonna A), ASS-01 ferie e permessi, ASS-02 malattia, ASS-03 infortunio.', 'testo'],
    ['Nelle celle gialle dei giorni si scrivono le ore: 8, 7,5 oppure 7:30. Cella vuota = il dato in Copilota resta com\'è. 0 = toglie il dato. I fogli sono già compilati con i dati di oggi.', 'testo'],
    ['Ore massime: in un giorno progetti e assenze insieme non vanno oltre le ore giornaliere da contratto (cella C6; se i giorni hanno ore diverse, la ripartizione da lunedì a venerdì della scheda, la riga 3 sopra ogni giorno). Excel rifiuta un valore che le supera; i valori incollati li ricontrolla Copilota all\'import.', 'testo'],
    ['Un giorno di ferie (ore da contratto intere nella riga ASS-01) non prende ore sui progetti; un permesso sì, ma progetti e permesso insieme non oltre C6: Excel rifiuta il valore che passa il limite e colora di rosso le celle di un giorno fuori regola (per esempio dopo un incolla). All\'import Copilota mostra quelle celle in rosso e non salva un giorno cambiato così.', 'testo'],
    ['Sabati, domeniche, festivi, giorni fuori dal rapporto di lavoro e, nei mesi gestiti da Copilota, i giorni futuri sono in grigio e bloccati (il foglio è protetto senza password: le celle gialle sono le sole da scrivere).', 'testo'],
    ['Per aggiungere un progetto usa una delle righe vuote sotto i progetti: codice in colonna A (vedi il foglio «Progetti»), ore nei giorni.', 'testo'],
    ['Totali, quadratura e importi sono formule: si aggiornano in Excel e all\'import si ricalcolano in Copilota.', 'testo'],
    ['', 'testo'],
    ['Mesi gestiti da Copilota (scritto nella riga 2 di ogni foglio)', 'sezione'],
    ['Le ore dei progetti diventano ore in calendario. Copilota crea le fasce dalle 08:00 (08:00–12:00, poi dalle 13:00) lasciando dove sono le ore degli altri progetti.', 'testo'],
    ['Valgono tutte le regole del calendario: progetto assegnato e aperto, niente sabato, domenica, festivi, ferie, malattia o infortunio, niente giorni futuri, ore massime del progetto, tetto giornaliero da contratto.', 'testo'],
    ['Cambiare il numero di ore di un progetto in un giorno sostituisce le fasce di quel progetto in quel giorno. La tariffa si cambia nel foglio «Tariffe».', 'testo'],
    ['Ferie e permessi (riga ASS-01, celle gialle anche nei giorni futuri del mese): le ore da contratto del giorno = un giorno di ferie, meno = un permesso di quelle ore, 0 = toglie ferie o permesso. Diventano assenze approvate (pagina Assenze), come scritte nella griglia del timesheet.', 'testo'],
    ['Malattia (riga ASS-02) e infortunio (riga ASS-03), celle gialle: solo giornate intere, cioè le ore da contratto (C6) = il giorno è in malattia o infortunio, 0 = non più; Excel rifiuta gli altri valori. Giorni uno dopo l\'altro diventano un periodo solo. Un giorno ha una sola assenza: o ferie/permesso, o malattia, o infortunio. Alla conferma dell\'import Copilota chiede la password di chi importa (convalida di HR) e, per ogni periodo nuovo, il protocollo del certificato (facoltativo).', 'testo'],
    ['', 'testo'],
    ['Mesi inseriti a mano (prima che si usasse Copilota)', 'sezione'],
    ['Si importano le righe come sono scritte: progetti, ferie e permessi, malattia, infortunio. La tariffa scritta sulla riga (vale solo per quel mese) si importa per i progetti che in Copilota non ci sono e per le assenze; per i progetti di Copilota la tariffa si cambia nel foglio «Tariffe».', 'testo'],
    ['Un progetto che in Copilota non c\'è si scrive in una riga vuota con codice e nome (colonne A e B).', 'testo'],
    ['', 'testo'],
    ['Import', 'sezione'],
    ['Scheda del dipendente → Timesheet e pagamenti → Importa da Excel. Prima Copilota mostra l\'anteprima mese per mese; con anche un solo errore non salva nulla.', 'testo'],
    ['I mesi chiusi (Esporta → Estratti mensili) non si toccano. Si può importare anche il foglio «Timesheet Mensile» del file di «Scarica Excel».', 'testo'],
    ['Usa una maschera appena scaricata: un file vecchio riporta i dati di quando l\'hai scaricato e, reimportato, rimetterebbe quei valori (l\'anteprima mostra sempre il prima e il dopo).', 'testo'],
    ['Non cambiare il nome dei fogli, la colonna A (codici), la riga 4 (date dei giorni) e la cella B2 (collaboratore): servono a Copilota per leggere il file.', 'testo'],
  ];
  righe.forEach(([testo, tipo], i) => {
    const c = f.getCell(1 + i, 1);
    c.value = testo || null;
    c.alignment = { wrapText: true, vertical: 'top' };
    if (tipo === 'titolo') c.font = { bold: true, size: 14, color: { argb: 'FF0C4577' } };
    if (tipo === 'sezione') c.font = { bold: true, color: { argb: 'FF0C4577' } };
  });
}

// ── Lettura del file ────────────────────────────────────────────────────────────────────

/** Una riga letta da un foglio mese: solo le celle scritte (risposta 3b). */
type RigaLetta = {
  riga: number;
  /** Codice in maiuscolo (per i confronti) e come è scritto (per i messaggi e le righe libere). */
  codice: string;
  codiceScritto: string;
  descrizione: string;
  /** Tariffa in centesimi; undefined = cella vuota. */
  tariffaCent: number | undefined;
  /** Minuti per giorno delle celle scritte (0 = togli). */
  minuti: Map<string, number>;
  /** Colonna di ogni giorno, per indicare la cella nei messaggi. */
  colonne: Map<string, number>;
};

type FoglioMese = {
  foglio: string;
  mese: string;
  pres: RigaLetta | null;
  assenze: Map<VoceAssenza, RigaLetta>;
  progetti: RigaLetta[];
  errori: string[];
  avvisi: string[];
  /**
   * Solo per la griglia della sezione Timesheet (analizzaOreGriglia), che non è un foglio Excel: come si chiama
   * una cella nei messaggi («PRG-001, 03/12/2026») e la sua chiave per evidenziarla («P12.2026-12-03»).
   * Senza, i messaggi dicono foglio e cella del file.
   */
  griglia?: { nome: (r: RigaLetta, data: string) => string; chiave: (r: RigaLetta, data: string) => string };
};

/** Nome della cella di un giorno nei messaggi: cella del foglio Excel, o riga e data della griglia. */
const cellaGiorno = (fm: FoglioMese, r: RigaLetta, data: string) => (fm.griglia ? fm.griglia.nome(r, data) : posizione(fm.foglio, r.colonne.get(data)!, r.riga));

type TariffaLetta = { riga: number; codice: string; dalMese: string | null; alMese: string | null; tariffaCent: number | null };

/** "Foglio 2025-03, cella F8" */
const posizione = (foglio: string, col: number, riga: number) => `Foglio ${foglio}, cella ${lettera(col)}${riga}`;

/** Ore di una cella: undefined = vuota, minuti (anche 0), o l'errore da mostrare. */
export function leggiOre(cella: ExcelJS.Cell): { minuti?: number; errore?: string } {
  const v = valoreGrezzo(cella);
  if (v == null || v === '') return {};
  if (v instanceof Date) {
    // 7:30 scritto in Excel diventa una frazione di giorno: ExcelJS la legge come 30/12/1899 07:30
    const minuti = Math.round((v.getTime() - Date.UTC(1899, 11, 30)) / 60_000);
    return minuti >= 0 && minuti <= 1440 ? { minuti } : { errore: "c'è una data al posto delle ore" };
  }
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return { errore: `ore non valide (${v})` };
    const minuti = Math.round(v * 60);
    return minuti > 1440 ? { errore: 'più di 24 ore in un giorno' } : { minuti };
  }
  if (typeof v === 'string') {
    try {
      const minuti = minutiDaTestoOre(v);
      if (minuti == null) return {};
      return minuti > 1440 ? { errore: 'più di 24 ore in un giorno' } : { minuti };
    } catch (e) {
      return { errore: (e as Error).message };
    }
  }
  if (typeof v === 'object' && 'error' in v) return { errore: `la formula dà errore (${String((v as { error: unknown }).error)})` };
  return { errore: 'valore non riconosciuto' };
}

/** Tariffa in euro di una cella → centesimi; undefined = vuota. */
function leggiTariffa(cella: ExcelJS.Cell): { cent?: number; errore?: string } {
  const v = valoreGrezzo(cella);
  if (v == null || v === '') return {};
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? { cent: Math.round(v * 100) } : { errore: `tariffa non valida (${v})` };
  if (typeof v === 'string') {
    try {
      const cent = centesimiDaEuro(v);
      return cent == null ? {} : { cent };
    } catch (e) {
      return { errore: (e as Error).message };
    }
  }
  return { errore: 'tariffa non riconosciuta' };
}

/** Mese di una cella del foglio Tariffe: data di Excel, "03/2025", "2025-03" o "01/03/2025"; null = vuota. */
function leggiMese(cella: ExcelJS.Cell): { mese?: string | null; errore?: string } {
  const testo = testoCella(cella);
  if (!testo) return { mese: null };
  const data = dataCella(cella);
  let mese: string | null = data ? data.slice(0, 7) : null;
  if (!mese) {
    const am = /^(\d{4})[-/.](\d{1,2})$/.exec(testo);
    const ma = /^(\d{1,2})[-/.](\d{4})$/.exec(testo);
    if (am) mese = `${am[1]}-${am[2].padStart(2, '0')}`;
    else if (ma) mese = `${ma[2]}-${ma[1].padStart(2, '0')}`;
  }
  return mese && RE_MESE_PAGA.test(mese) ? { mese } : { errore: `mese non valido: "${testo}" (es. 03/2025)` };
}

/**
 * Legge un foglio mese (maschera «AAAA-MM» o «Timesheet Mensile» esportato): riga con «Codice» in colonna A e le
 * date dei giorni, B2 con «Cognome Nome (MATRICOLA)», poi PRES, progetti, ASS-01/ASS-02 fino a TOTALE.
 */
function leggiFoglioMese(f: ExcelJS.Worksheet, matricola: string): FoglioMese | { foglio: string; errore: string } {
  const foglio = f.name;
  let rInt = 0;
  for (let r = 1; r <= Math.min(15, f.rowCount); r++) {
    if (testoCella(f.getCell(r, 1)).toLowerCase() === 'codice') {
      rInt = r;
      break;
    }
  }
  if (!rInt) return { foglio, errore: `Foglio ${foglio}: non trovo la riga con «Codice» in colonna A e le date dei giorni` };
  const giorni: { col: number; data: string }[] = [];
  for (let c = 4; c <= f.columnCount; c++) {
    const data = dataCella(f.getCell(rInt, c));
    if (!data) break;
    giorni.push({ col: c, data });
  }
  if (!giorni.length) return { foglio, errore: `Foglio ${foglio}: nella riga ${rInt}, dalla colonna D, non ci sono le date dei giorni` };
  const mese = giorni[0].data.slice(0, 7);
  if (giorni.some((g) => !g.data.startsWith(mese))) return { foglio, errore: `Foglio ${foglio}: le date della riga ${rInt} sono di mesi diversi` };
  if (RE_FOGLIO_MESE.test(foglio) && foglio !== mese) return { foglio, errore: `Foglio ${foglio}: il nome dice ${foglio} ma le date della riga ${rInt} sono di ${mese}` };

  const letto: FoglioMese = { foglio, mese, pres: null, assenze: new Map(), progetti: [], errori: [], avvisi: [] };
  const collaboratore = testoCella(f.getCell(2, 2));
  const matricolaFoglio = /\(([^()]+)\)\s*$/.exec(collaboratore)?.[1]?.trim();
  if (matricolaFoglio && matricolaFoglio.toUpperCase() !== matricola.toUpperCase()) {
    return { foglio, errore: `Foglio ${foglio}: è di ${collaboratore}, non di questo dipendente (matricola ${matricola})` };
  }
  if (!matricolaFoglio) letto.avvisi.push(`Foglio ${foglio}: in B2 non c'è la matricola, il foglio si importa sul dipendente aperto`);

  for (let r = rInt + 1; r <= f.rowCount; r++) {
    const codiceScritto = testoCella(f.getCell(r, 1));
    const codice = codiceScritto.toUpperCase();
    const descrizione = testoCella(f.getCell(r, 2));
    if (codice === 'TOTALE') break; // sotto ci sono solo le note
    if (RIGHE_CALCOLATE.has(codice)) continue;
    if (r === rInt + 1 && !codice && !descrizione) continue; // riga dei giorni della settimana
    const riga: RigaLetta = { riga: r, codice, codiceScritto, descrizione, tariffaCent: undefined, minuti: new Map(), colonne: new Map() };
    for (const g of giorni) {
      riga.colonne.set(g.data, g.col);
      const o = leggiOre(f.getCell(r, g.col));
      if (o.errore) letto.errori.push(`${posizione(foglio, g.col, r)}: ${o.errore}`);
      else if (o.minuti !== undefined) riga.minuti.set(g.data, o.minuti);
    }
    // 15/12/2026: nella riga PRES la colonna C non è una tariffa ma le ore da contratto, che con una ripartizione
    // non uniforme sono il testo «5+5+6+7+7»: letto come importo bloccava tutto il file, anche riscaricato e
    // ricaricato senza toccarlo.
    const t: { cent?: number; errore?: string } = codice === 'PRES' ? {} : leggiTariffa(f.getCell(r, 3));
    if (t.errore) letto.errori.push(`${posizione(foglio, 3, r)}: ${t.errore}`);
    riga.tariffaCent = t.cent;
    if (!codice && !descrizione) {
      if (riga.minuti.size || riga.tariffaCent !== undefined) letto.errori.push(`Foglio ${foglio}, riga ${r}: ci sono valori ma manca il codice del progetto in colonna A`);
      continue;
    }
    if (codice === 'PRES') {
      if (letto.pres) letto.errori.push(`Foglio ${foglio}, riga ${r}: la riga PRES c'è due volte`);
      letto.pres = riga;
    } else if (CODICI_ASSENZA.has(codice)) {
      const voce = CODICI_ASSENZA.get(codice)!;
      if (letto.assenze.has(voce)) letto.errori.push(`Foglio ${foglio}, riga ${r}: la riga ${codice} c'è due volte`);
      letto.assenze.set(voce, riga);
    } else {
      letto.progetti.push(riga);
    }
  }
  return letto;
}

/** Legge il foglio «Tariffe»: una riga per periodo; le righe con solo il codice non dicono nulla e si saltano. */
function leggiFoglioTariffe(f: ExcelJS.Worksheet, errori: string[]): TariffaLetta[] {
  let rInt = 0;
  for (let r = 1; r <= Math.min(10, f.rowCount); r++) {
    if (testoCella(f.getCell(r, 1)).toLowerCase().startsWith('codice')) {
      rInt = r;
      break;
    }
  }
  if (!rInt) {
    errori.push('Foglio Tariffe: non trovo la riga con «Codice progetto» in colonna A');
    return [];
  }
  const lette: TariffaLetta[] = [];
  for (let r = rInt + 1; r <= f.rowCount; r++) {
    const codice = testoCella(f.getCell(r, 1)).toUpperCase();
    const dal = leggiMese(f.getCell(r, 3));
    const al = leggiMese(f.getCell(r, 4));
    const t = leggiTariffa(f.getCell(r, 5));
    const vuota = dal.mese == null && !dal.errore && al.mese == null && !al.errore && t.cent === undefined && !t.errore;
    if (vuota) continue; // riga vuota, o solo codice e nome: nulla da importare (risposta 3b)
    if (!codice) {
      errori.push(`Foglio Tariffe, riga ${r}: manca il codice del progetto`);
      continue;
    }
    for (const [x, col] of [[dal, 'C'], [al, 'D']] as const) if (x.errore) errori.push(`Foglio Tariffe, cella ${col}${r}: ${x.errore}`);
    if (t.errore) errori.push(`Foglio Tariffe, cella E${r}: ${t.errore}`);
    lette.push({ riga: r, codice, dalMese: dal.mese ?? null, alMese: al.mese ?? null, tariffaCent: t.cent ?? null });
  }
  return lette;
}

// ── Analisi ─────────────────────────────────────────────────────────────────────────────

export type CambioPresenza = { data: string; prima: number | null; dopo: number | null };
export type CambioOre = { codice: string; progetto: string; data: string; prima: number; dopo: number; fasce: string };
export type CambioRiga = { codice: string; descrizione: string; nuova: boolean; prima: number; dopo: number; giorni: number; tariffaPrima: number | null; tariffaDopo: number | null };
export type CambioTariffe = { codice: string; nome: string; prima: string[]; dopo: string[] };

export type MeseAnalizzato = {
  mese: string;
  foglio: string;
  modo: ModoMese;
  /** Mese di prima di Copilota che con l'import diventa «inserito a mano». */
  nuovoStorico: boolean;
  chiuso: boolean;
  presenze: CambioPresenza[];
  /** Mesi gestiti da Copilota: ore per progetto e giorno, con le fasce che verranno create. */
  ore: CambioOre[];
  /** Mesi inseriti a mano: righe che cambiano. */
  righe: CambioRiga[];
  errori: string[];
  avvisi: string[];
  /**
   * Errore di ogni cella, per chiave: nella griglia («P12.2026-12-03», «F.2026-12-03»), nel file la riga Excel e il
   * giorno («R9.2026-12-03», dal 12/12/2026 sera: l'anteprima dell'import mostra il foglio con le celle in rosso).
   */
  erroriCelle: Record<string, string>;
  /** Celle da segnalare senza bloccare (file): ore lavorate e ferie/permessi nello stesso giorno già così in Copilota. */
  avvisiCelle: Record<string, string>;
  /** Mesi gestiti da Copilota: ferie e permessi della riga ASS-01 che cambiano (diventano assenze approvate). */
  assenze: CambioAssenza[];
  /** File con celle segnalate: il foglio come è stato letto, per disegnarlo nell'anteprima con le celle in rosso. */
  griglia?: GrigliaFoglio;
};

/** Il foglio di un mese come letto dal file: giorni con la lettera della colonna, righe con le ore scritte. */
export type GrigliaFoglio = {
  giorni: { data: string; colonna: string }[];
  righe: { riga: number; codice: string; descrizione: string; minuti: Record<string, number> }[];
};

/** Chiave di una cella per segnarla in rosso: quella della griglia, o «R<riga Excel>.<data>» per il file. */
const chiaveCella = (fm: FoglioMese, r: RigaLetta, data: string) => (fm.griglia ? fm.griglia.chiave(r, data) : `R${r.riga}.${data}`);

/** Errore della cella di un giorno: nel testo, col nome della cella (o `prefisso`), e sotto la sua chiave (cella in rosso). */
function erroreCella(fm: FoglioMese, out: MeseAnalizzato, r: RigaLetta, data: string, messaggio: string, prefisso = cellaGiorno(fm, r, data)) {
  out.errori.push(`${prefisso}: ${messaggio}`);
  out.erroriCelle[chiaveCella(fm, r, data)] ??= messaggio;
}

export type EsitoImportTimesheet = {
  dipendente: string;
  mesi: MeseAnalizzato[];
  tariffe: CambioTariffe[];
  /** Errori del file e del foglio Tariffe (quelli dei mesi sono nei mesi). */
  errori: string[];
  avvisi: string[];
  riepilogo: { mesi: number; mesiCambiati: number; presenze: number; oreCalendario: number; assenze: number; righeStorico: number; tariffe: number; errori: number };
  importabile: boolean;
  erroreFile?: string;
  /**
   * Malattia e infortunio che il file cambia (12/12/2026 sera, risposta 3a): la conferma li salva solo con la password
   * di chi importa (intestazione X-Convalida-Hr), con il protocollo facoltativo dei periodi nuovi. null = niente da
   * convalidare.
   */
  conferma: ConfermaSanitarie | null;
};

/** Quello che la conferma scrive, in una transazione (salvaImportTimesheet). */
export type PianoImport = {
  /** Presenze da cartellino: dal 12/12/2026 sera la riga PRES non si importa più e resta sempre vuoto. */
  presenze: { data: string; minuti: number | null }[];
  fasceDaTogliere: { id: number; data: string }[];
  fasceNuove: { progettoId: number; data: string; oraInizio: string; oraFine: string }[];
  storico: { mese: string; righe: RigaStorico[] }[];
  tariffe: { progettoId: number; periodi: TariffaPeriodo[] }[];
  /** Solo dalla griglia (12/12/2026 sera): ferie e permessi scritti nella riga ASS-01, come assenze approvate. */
  assenze?: PianoAssenze;
};

type FasciaEsistente = { id: number; progettoId: number; data: string; oraInizio: string; oraFine: string };

/** Quello che serve all'analisi dei mesi, caricato una volta. */
type Contesto = {
  dip: DipendenteTimesheet;
  dati: DatiTimesheet;
  ctx: ContestoOre;
  /** Progetti di Copilota per codice in maiuscolo. */
  perCodice: Map<string, Progetto>;
  /** Fasce del dipendente nei mesi del file, per giorno. */
  fasce: Map<string, FasciaEsistente[]>;
};

const pianoVuoto = (): PianoImport => ({ presenze: [], fasceDaTogliere: [], fasceNuove: [], storico: [], tariffe: [] });

/**
 * Riga PRES del foglio (uguale per i due modi). Fino al 12/12/2026 sera erano le presenze da cartellino e si
 * importavano; da allora sono le ore giornaliere da contratto meno le assenze («sostituiscile con le ore giornaliere
 * da contratto»), che Copilota calcola da sé (comune/timesheet.ts#chiudiMese): non si importano. Se il foglio ne
 * ha di diverse (una maschera vecchia, o scritte a mano) lo dice un avviso, senza bloccare il resto.
 */
function analizzaPresenze(fm: FoglioMese, m: TimesheetMese, out: MeseAnalizzato) {
  if (!fm.pres) return;
  const diverse = [...fm.pres.minuti].filter(([data, minuti]) => minuti !== (m.presenze[data] ?? 0)).length;
  if (diverse) {
    out.avvisi.push(
      `Foglio ${fm.foglio}, riga ${fm.pres.riga} (PRES): sono le ore giornaliere da contratto meno le assenze e Copilota le calcola da sé; ${diverse === 1 ? 'il valore diverso del foglio non si importa' : `i ${diverse} valori diversi del foglio non si importano`}`,
    );
  }
}

/**
 * Mese gestito da Copilota: per ogni progetto e giorno con un valore diverso dalle ore registrate, le fasce di quel
 * progetto quel giorno si sostituiscono con fasce nuove dalle 08:00 (0 = si tolgono e basta). Regole sulla
 * giornata come sarà dopo l'import: quelle di ogni fascia (erroriRegole), tetto da contratto, massimo del progetto.
 */
function analizzaCalendario(c: Contesto, fm: FoglioMese, m: TimesheetMese, out: MeseAnalizzato, piano: PianoImport) {
  for (const [voce, r] of fm.assenze) {
    const calcolata = m.assenze.find((a) => a.voce === voce)!;
    // Le righe di assenza (ASS-01 ferie e permessi, dal 12/12/2026 sera anche ASS-02 malattia e ASS-03 infortunio) le
    // analizza prima analizzaMeseCalendario; qui resta solo l'avviso sulla tariffa.
    if (r.tariffaCent !== undefined && r.tariffaCent !== calcolata.tariffaCent) {
      out.avvisi.push(`${posizione(fm.foglio, 3, r.riga)}: la tariffa delle assenze è il costo orario lordo della scheda; quella del foglio non si importa`);
    }
  }

  type Cambio = { r: RigaLetta; p: Progetto; data: string; prima: number; dopo: number; fasce: FasciaOraria[] | null };
  const cambi: Cambio[] = [];
  const visti = new Set<number>();
  for (const r of fm.progetti) {
    const p = c.perCodice.get(r.codice);
    if (!p) {
      out.errori.push(
        `${posizione(fm.foglio, 1, r.riga)}: ${r.codice ? `il codice ${r.codiceScritto} non è un progetto di Copilota` : 'manca il codice del progetto'}. In un mese gestito da Copilota le ore vanno su progetti di Copilota (foglio Progetti)`,
      );
      continue;
    }
    if (visti.has(p.id)) {
      out.errori.push(`${posizione(fm.foglio, 1, r.riga)}: il progetto ${p.codice} c'è già in un'altra riga`);
      continue;
    }
    visti.add(p.id);
    const tariffaOra = tariffaRiga(c.dati, fm.mese, p.id, null).tariffaCent;
    if (r.tariffaCent !== undefined && r.tariffaCent !== tariffaOra) {
      out.avvisi.push(`${posizione(fm.foglio, 3, r.riga)}: nei mesi gestiti da Copilota la tariffa si cambia nel foglio Tariffe; quella scritta sulla riga non si importa`);
    }
    for (const [data, dopo] of r.minuti) {
      const prima = (c.fasce.get(data) ?? []).filter((f) => f.progettoId === p.id).reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
      if (dopo !== prima) cambi.push({ r, p, data, prima, dopo, fasce: null });
    }
  }

  const massimi = new Map([...c.ctx.progetti.values()].map((p) => [p.id, p.maxMinutiGiorno]));
  const giorni = [...new Set(cambi.map((x) => x.data))].sort();
  for (const data of giorni) {
    const delGiorno = cambi.filter((x) => x.data === data);
    const erroriPrima = out.errori.length;
    const esistenti = c.fasce.get(data) ?? [];
    const toccati = new Set(delGiorno.map((x) => x.p.id));
    const giaPresenti = new Set(esistenti.map((f) => f.progettoId));
    // le ore degli altri progetti restano dove sono: le fasce nuove si mettono intorno
    const restano = esistenti.filter((f) => !toccati.has(f.progettoId)).map((f) => ({ oraInizio: f.oraInizio, oraFine: f.oraFine, progettoId: f.progettoId }));
    const occupate: FasciaOraria[] = restano.map((f) => ({ oraInizio: f.oraInizio, oraFine: f.oraFine }));
    const nuove: (FasciaOraria & { progettoId: number })[] = [];
    const cella = (x: Cambio) => cellaGiorno(fm, x.r, data);

    // Massimo del giorno (12/12/2026 sera, «rendi impossibile inserire più ore di quelle massime»): i progetti
    // insieme non vanno oltre la riga PRES, cioè le ore giornaliere da contratto meno ferie, permessi e malattia.
    // Vale per il file e per la griglia (che già non lo lascia scrivere). Un giorno oltre ha un messaggio solo (nella
    // griglia tutte le celle scritte in rosso) e non passa alle altre regole, che direbbero lo stesso col tetto.
    // Un giorno senza PRES (non lavorativo, o tutto di assenza) lo fermano le regole del calendario.
    const massimo = m.presenze[data];
    const totaleDopo = minutiFasce(restano) + delGiorno.reduce((s, x) => s + x.dopo, 0);
    const scrittiOltre = delGiorno.filter((x) => x.dopo > 0);
    if (massimo != null && totaleDopo > massimo && scrittiOltre.length) {
      const assenze = m.perGiorno[data]?.assenze ?? 0;
      const testo = `il ${formattaData(data)} i progetti insieme arrivano al massimo a ${formattaOre(massimo)} ore (ore da contratto${assenze ? ` meno ${formattaOre(assenze)} di assenza` : ''}): così sarebbero ${formattaOre(totaleDopo)}`;
      erroreCella(fm, out, scrittiOltre[0].r, data, testo, fm.griglia ? undefined : `${cella(scrittiOltre[0])} (${formattaData(data)})`);
      for (const x of scrittiOltre.slice(1)) out.erroriCelle[chiaveCella(fm, x.r, data)] ??= testo;
      for (const x of delGiorno) out.ore.push({ codice: x.p.codice, progetto: x.p.nome, data, prima: x.prima, dopo: x.dopo, fasce: '' });
      continue;
    }

    for (const x of delGiorno) {
      if (x.dopo === 0) continue; // si tolgono le fasce e basta: togliere ore è sempre possibile
      const errori = erroriRegole(c.ctx, { dipendenteId: c.dip.id, data, progettoId: x.p.id }, giaPresenti);
      if (errori.length) {
        errori.forEach((e) => erroreCella(fm, out, x.r, data, e.messaggio));
        continue;
      }
      const fasce = fasceDaMinuti(x.dopo, occupate);
      if (minutiFasce(fasce) < x.dopo) {
        erroreCella(fm, out, x.r, data, `il ${formattaData(data)} non c'è posto per ${formattaOre(x.dopo)} ore su ${x.p.codice} accanto alle ore degli altri progetti`);
        continue;
      }
      x.fasce = fasce;
      occupate.push(...fasce);
      nuove.push(...fasce.map((f) => ({ ...f, progettoId: x.p.id })));
    }
    const scritti = delGiorno.filter((x) => x.fasce);
    if (scritti.length) {
      const finali = [...restano, ...nuove];
      const tetto = erroreTettoGiorno(c.ctx, c.dip.id, data, finali);
      if (tetto) {
        // Il tetto è della giornata: un messaggio solo; nella griglia si evidenziano tutte le celle scritte quel giorno.
        erroreCella(fm, out, scritti[0].r, data, tetto, fm.griglia ? undefined : `${cella(scritti[0])} (${formattaData(data)})`);
        for (const x of scritti.slice(1)) out.erroriCelle[chiaveCella(fm, x.r, data)] ??= tetto;
      }
      for (const o of superamentiMassimo(finali, massimi)) {
        const x = scritti.find((s) => s.p.id === o.progettoId);
        if (x) erroreCella(fm, out, x.r, data, messaggioMassimo(x.p.codice, o.minuti, o.massimo));
      }
    }
    // In un giorno con errori le fasce calcolate non si salverebbero: nell'anteprima non si mostrano.
    const giornoConErrori = out.errori.length > erroriPrima;
    for (const x of delGiorno) {
      for (const f of esistenti) if (f.progettoId === x.p.id) piano.fasceDaTogliere.push({ id: f.id, data });
      out.ore.push({ codice: x.p.codice, progetto: x.p.nome, data, prima: x.prima, dopo: x.dopo, fasce: x.fasce && !giornoConErrori ? fasceBrevi(x.fasce) : '' });
    }
    for (const f of nuove) piano.fasceNuove.push({ progettoId: f.progettoId, data, oraInizio: f.oraInizio, oraFine: f.oraFine });
  }
}

/** Il foglio di un mese come è stato letto (righe dei progetti e delle assenze, celle scritte), per l'anteprima. */
function grigliaDelFoglio(fm: FoglioMese): GrigliaFoglio {
  const righe = [...fm.progetti, ...fm.assenze.values()].sort((x, y) => x.riga - y.riga);
  const colonne = righe[0]?.colonne ?? fm.pres?.colonne ?? new Map<string, number>();
  return {
    giorni: [...colonne].map(([data, col]) => ({ data, colonna: lettera(col) })),
    righe: righe.map((r) => ({ riga: r.riga, codice: r.codiceScritto, descrizione: r.descrizione, minuti: Object.fromEntries(r.minuti) })),
  };
}

/**
 * Assenze scritte in un mese gestito da Copilota (righe ASS-01 ferie e permessi, ASS-02 malattia, ASS-03 infortunio
 * della griglia o del foglio).
 */
type AssenzeScritte = {
  /** Celle scritte (anche uguali a quelle di oggi: pianoAssenzeGriglia tiene solo quelle che cambiano). */
  celle: { voce: VoceAssenza; data: string; minuti: number }[];
  /** Assenze del dipendente che toccano il mese, approvate o in attesa. */
  esistenti: AssenzaEsistente[];
  /** Nota di HR delle assenze nuove (pianoAssenzeGriglia): dice se vengono dalla griglia o dall'import Excel. */
  nota: string;
  /** Segna l'errore della cella di una riga di assenza in un giorno (testo e cella in rosso). */
  segnala: (voce: VoceAssenza, data: string, messaggio: string) => void;
};

/**
 * Un mese gestito da Copilota scritto nella griglia o nel foglio della maschera: prima ferie e permessi (riga ASS-01,
 * diventano assenze approvate: pianoAssenzeGriglia), poi la regola «o ore lavorate o ferie/permessi» sui giorni che
 * cambiano, poi le ore dei progetti (analizzaCalendario) sul mese rifatto con le assenze di dopo, così nello stesso
 * salvataggio si possono togliere le ore di un giorno e metterci ferie, o il contrario.
 *
 * Regola del 12/12/2026 sera («se ho inserito ore lavorate non devo poter inserire ferie o permessi»), con la risposta
 * 2b: in un giorno che cambia un giorno di ferie intero non resta insieme a ore sui progetti (errore sulle celle scritte
 * quel giorno, che non passano alle altre regole); un permesso scritto non porta il giorno oltre le ore da contratto
 * (errore sulla sua cella; le ore scritte su un giorno di permesso le ferma analizzaCalendario col massimo del giorno,
 * cioè la riga PRES = ore da contratto meno il permesso). Un giorno che il foglio non cambia resta com'è: se è già fuori
 * regola in Copilota lo segnala segnalaOreEFerie, senza bloccare.
 * `piano` è quello del solo mese: l'import unisce poi i piani dei mesi (unisciPianiAssenze).
 */
function analizzaMeseCalendario(c0: Contesto, fm: FoglioMese, out: MeseAnalizzato, piano: PianoImport, ferie: AssenzeScritte | null): void {
  let c = c0;
  let dati = c0.dati;
  if (ferie?.celle.length) {
    const esito = pianoAssenzeTimesheet({ celle: ferie.celle, m: costruisciMese(c0.dati, fm.mese), esistenti: ferie.esistenti, approvate: c0.dati.assenze, festivita: c0.dati.festivita, nota: ferie.nota });
    out.assenze = esito.cambi;
    for (const e of esito.errori) ferie.segnala(e.voce, e.data, e.messaggio);
    // Con un errore qui ci si ferma: le ore dei progetti andrebbero controllate con assenze che non si salveranno.
    if (esito.errori.length) return;
    if (esito.cambi.length) {
      piano.assenze = esito.piano; // piano del mese (l'import li unisce dopo, unisciPianiAssenze)
      dati = { ...c0.dati, assenze: esito.assenzeDopo };
      // le regole delle ore (ferie, malattia e infortunio: niente ore) con le assenze intere di dopo
      const intere = esito.assenzeDopo.filter((x) => x.tipo !== 'PERMESSO').map((x) => ({ ...x, dipendenteId: c0.dip.id }));
      // e i permessi di dopo (15/12/2026: erroreTettoGiorno li toglie dal tetto del giorno), non quelli ancora nel database
      const permessi = new Map<string, number>();
      for (const x of esito.assenzeDopo) {
        if (x.tipo === 'PERMESSO') permessi.set(chiavePermesso(c0.dip.id, x.dataInizio), (permessi.get(chiavePermesso(c0.dip.id, x.dataInizio)) ?? 0) + (x.minutiPermesso ?? 0));
      }
      c = { ...c0, dati, ctx: { ...c0.ctx, assenzePerDipendente: new Map(c0.ctx.assenzePerDipendente).set(c0.dip.id, intere), permessi } };
    }
  }
  const m = costruisciMese(dati, fm.mese);
  const ferieDopo = m.assenze.find((r) => r.voce === 'FERIE_PERMESSI')?.minuti ?? {};
  /** Malattia o infortunio del giorno dopo il salvataggio (giornata intera), o null. */
  const sanitariaDopo = (data: string): 'MALATTIA' | 'INFORTUNIO' | null =>
    (['MALATTIA', 'INFORTUNIO'] as const).find((v) => (m.assenze.find((r) => r.voce === v)?.minuti[data] ?? 0) > 0) ?? null;

  // Ore dei progetti scritte che cambiano qualcosa, per giorno e progetto (le altre celle non toccano la giornata).
  const scritte = new Map<string, Map<number, number>>();
  for (const r of fm.progetti) {
    const p = c.perCodice.get(r.codice);
    if (!p) continue; // codice sconosciuto: lo segnala analizzaCalendario
    for (const [data, minuti] of r.minuti) {
      const prima = (c.fasce.get(data) ?? []).filter((f) => f.progettoId === p.id).reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
      if (minuti !== prima) scritte.set(data, (scritte.get(data) ?? new Map<number, number>()).set(p.id, minuti));
    }
  }
  /** Ore sui progetti di un giorno dopo il salvataggio: le scritte al posto delle registrate dello stesso progetto. */
  const oreDopo = (data: string) => {
    const s = scritte.get(data);
    const restano = (c.fasce.get(data) ?? []).filter((f) => !s?.has(f.progettoId)).reduce((x, f) => x + durataMinuti(f.oraInizio, f.oraFine), 0);
    return restano + [...(s?.values() ?? [])].reduce((x, y) => x + y, 0);
  };
  const ferieScritta = new Set(out.assenze.filter((x) => x.voce === 'FERIE_PERMESSI' && x.dopo > 0).map((x) => x.data));
  /** Malattia e infortunio scritti (valore > 0) nel salvataggio, per voce e giorno («MALATTIA.2026-12-03»). */
  const sanitariaScritta = new Set(out.assenze.filter((x) => voceSanitaria(x.voce) && x.dopo > 0).map((x) => `${x.voce}.${x.data}`));
  const toccati = new Set([...out.assenze.filter((x) => x.dopo > 0).map((x) => x.data), ...[...scritte].filter(([, x]) => [...x.values()].some((y) => y > 0)).map(([d]) => d)]);
  /** Giorni di ferie intere con ore: le loro celle scritte non passano alle altre regole. */
  const incongruenti = new Set<string>();
  /** Celle di assenza con un errore, per voce e giorno («FERIE_PERMESSI.2026-12-03»). */
  const assenzeSbagliate = new Set<string>();
  // ore da contratto di ogni giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026)
  const massimoDi = (d: string) => minutiDelGiorno(m, d);
  for (const data of [...toccati].sort()) {
    const massimo = massimoDi(data);
    const fp = ferieDopo[data] ?? 0;
    const lavorate = oreDopo(data);
    const sanitaria = sanitariaDopo(data);
    if ((!fp && !sanitaria) || !lavorate) continue;
    const giorno = formattaData(data);
    if (sanitaria) {
      // Malattia e infortunio (12/12/2026 sera) sono giornate intere: come un giorno di ferie, niente ore lavorate.
      const nome = sanitaria === 'MALATTIA' ? 'malattia' : 'infortunio';
      incongruenti.add(data);
      if (sanitariaScritta.has(`${sanitaria}.${data}`)) {
        assenzeSbagliate.add(`${sanitaria}.${data}`);
        ferie?.segnala(sanitaria, data, `il ${giorno} ci sono ${formattaOre(lavorate)} ore lavorate sui progetti: un giorno di ${nome} non prende ore lavorate. Togli prima le ore`);
      }
      for (const r of fm.progetti) {
        const p = c.perCodice.get(r.codice);
        if (p && (scritte.get(data)?.get(p.id) ?? 0) > 0) erroreCella(fm, out, r, data, `il ${giorno} è un giorno di ${nome}: niente ore lavorate nello stesso giorno. Togli prima la ${nome === 'malattia' ? 'malattia' : "riga dell'infortunio"}`);
      }
    } else if (ferieIntere(fp, massimo)) {
      incongruenti.add(data);
      if (ferieScritta.has(data)) {
        assenzeSbagliate.add(`FERIE_PERMESSI.${data}`);
        ferie?.segnala('FERIE_PERMESSI', data, `il ${giorno} ci sono ${formattaOre(lavorate)} ore lavorate sui progetti: un giorno di ferie non prende ore lavorate. Togli prima le ore`);
      }
      for (const r of fm.progetti) {
        const p = c.perCodice.get(r.codice);
        if (p && (scritte.get(data)?.get(p.id) ?? 0) > 0) erroreCella(fm, out, r, data, `il ${giorno} è un giorno di ferie: niente ore lavorate nello stesso giorno. Togli prima le ferie`);
      }
    } else if (massimo != null && ferieScritta.has(data) && fp + lavorate > massimo) {
      // permesso scritto che con le ore del giorno passa le ore da contratto
      assenzeSbagliate.add(`FERIE_PERMESSI.${data}`);
      ferie?.segnala('FERIE_PERMESSI', data, `il ${giorno} ci sono già ${formattaOre(lavorate)} ore sui progetti: ferie e permessi arrivano al massimo a ${formattaOre(Math.max(0, massimo - lavorate))}. Togli prima delle ore`);
    }
  }
  // Le assenze dei giorni con errore non si mostrano fra quelle che diventano assenze approvate (con l'errore non si
  // salva nulla, e l'anteprima non deve far credere il contrario).
  if (assenzeSbagliate.size) out.assenze = out.assenze.filter((x) => !assenzeSbagliate.has(`${x.voce}.${x.data}`));
  // Le celle dei giorni incongruenti non passano alle altre regole (copie delle righe: chiavi e nomi restano quelli).
  const fmOre: FoglioMese = incongruenti.size
    ? { ...fm, progetti: fm.progetti.map((r) => ({ ...r, minuti: new Map([...r.minuti].filter(([d, x]) => !(incongruenti.has(d) && x > 0))) })) }
    : fm;
  if (fmOre.progetti.length || fmOre.assenze.size) analizzaCalendario(c, fmOre, m, out, piano);

  // Giorni che restano fuori regola senza che il file li cambi: solo un avviso, celle segnalate.
  const oreProgetto = (id: number, data: string) => scritte.get(data)?.get(id) ?? (c.fasce.get(data) ?? []).filter((f) => f.progettoId === id).reduce((x, f) => x + durataMinuti(f.oraInizio, f.oraFine), 0);
  const rigaFerie = fm.assenze.get('FERIE_PERMESSI');
  segnalaOreEFerie(
    fm,
    out,
    m.giorni.map((g) => g.data).filter((d) => !incongruenti.has(d) && incongruenzaOreFerie(ferieDopo[d] ?? 0, oreDopo(d), massimoDi(d)) != null),
    (d) => incongruenzaOreFerie(ferieDopo[d] ?? 0, oreDopo(d), massimoDi(d))!,
    (d) => [...fm.progetti.filter((r) => { const p = c.perCodice.get(r.codice); return p != null && oreProgetto(p.id, d) > 0; }), ...(rigaFerie ? [rigaFerie] : [])],
  );
}

/**
 * Giorni che nel file sono fuori regola fra ore lavorate e ferie/permessi (incongruenzaOreFerie) e che l'import non
 * cambia (già così in Copilota, per esempio un permesso approvato prima della regola): un avviso e le celle segnalate,
 * senza bloccare l'import («se nei file caricati appare questa incongruenza segnala la cella in rosso»). `testoDi` dà il
 * motivo del giorno. I giorni che hanno già un errore non si ripetono. Solo per il file: la griglia li colora da sé.
 */
function segnalaOreEFerie(fm: FoglioMese, out: MeseAnalizzato, giorni: string[], testoDi: (data: string) => string, righeDelGiorno: (data: string) => RigaLetta[]) {
  if (fm.griglia) return;
  const conErrore = new Set(Object.keys(out.erroriCelle).map((k) => k.slice(k.indexOf('.') + 1)));
  for (const d of giorni) {
    if (conErrore.has(d)) continue;
    const testo = `il ${formattaData(d)} ${testoDi(d)} (è già così in Copilota: l'import non lo cambia)`;
    out.avvisi.push(`Foglio ${fm.foglio}: ${testo}`);
    for (const r of righeDelGiorno(d)) if (r.colonne.has(d)) out.avvisiCelle[`R${r.riga}.${d}`] ??= testo;
  }
}

/**
 * Unisce i piani delle assenze di più mesi dello stesso file. Un periodo di ferie a cavallo di due mesi cambiato in
 * tutti e due i fogli darebbe due versioni della stessa assenza: errore, si cambia un mese per volta.
 */
function unisciPianiAssenze(a: PianoAssenze | undefined, b: PianoAssenze): PianoAssenze | null {
  if (!a) return b;
  const ids = new Set([...a.togli.map((x) => x.id), ...a.aggiorna.map((x) => x.id)]);
  if ([...b.togli.map((x) => x.id), ...b.aggiorna.map((x) => x.id)].some((id) => ids.has(id))) return null;
  return { giorni: [...a.giorni, ...b.giorni], togli: [...a.togli, ...b.togli], aggiorna: [...a.aggiorna, ...b.aggiorna], nuove: [...a.nuove, ...b.nuove] };
}

/** Assenze del dipendente (approvate o in attesa) che toccano il periodo: servono a pianoAssenzeGriglia. */
function caricaAssenzeEsistenti(prisma: PrismaClient, dipendenteId: number, da: string, a: string): Promise<AssenzaEsistente[]> {
  return prisma.assenza.findMany({
    where: { dipendenteId, stato: { not: 'RIFIUTATA' }, dataInizio: { lte: a }, dataFine: { gte: da } },
    select: { id: true, tipo: true, stato: true, dataInizio: true, dataFine: true, minutiPermesso: true, fileId: true, noteDipendente: true, noteHr: true, protocolloCertificato: true, decisoDaId: true, decisoIl: true },
    orderBy: { dataInizio: 'asc' },
  });
}

/** Minuti con ore (> 0) di una riga, ordinati: per confrontare righe prima e dopo. */
const soloOre = (minuti: Record<string, number>) => Object.fromEntries(Object.entries(minuti).filter(([, x]) => x > 0).sort(([a], [b]) => a.localeCompare(b)));
const totale = (minuti: Record<string, number>) => Object.values(minuti).reduce((s, x) => s + (x > 0 ? x : 0), 0);

/**
 * Mese inserito a mano: le righe del foglio si fondono cella per cella con quelle salvate (o, per un mese nuovo,
 * con quelle che la sezione mostra oggi: progetti assegnati e assenze approvate). Si salva solo se qualcosa cambia.
 */
function analizzaStorico(c: Contesto, fm: FoglioMese, m: TimesheetMese, out: MeseAnalizzato, piano: PianoImport) {
  const salvate = c.dati.storico.get(fm.mese);
  out.nuovoStorico = !salvate;
  const righe: RigaStorico[] = salvate
    ? salvate.map((r) => ({ ...r, minuti: { ...r.minuti } }))
    : [...m.progetti, ...m.assenze].map((r) => ({
        voce: r.voce,
        progettoId: r.progettoId,
        // come «Inserisci questo mese a mano»: codice e nome si scrivono solo per i progetti che in Copilota non ci sono
        codice: r.progettoId == null && r.voce === 'PROGETTO' ? r.codice : '',
        descrizione: r.progettoId == null && r.voce === 'PROGETTO' ? r.descrizione : '',
        tariffaCent: null,
        minuti: { ...r.minuti },
      }));
  const prima = new Map(righe.map((r) => [r, { minuti: soloOre(r.minuti), tariffa: tariffaRiga(c.dati, fm.mese, r.progettoId, r.tariffaCent).tariffaCent }]));
  const usate = new Set<RigaStorico>();
  /** Riga del foglio da cui viene ogni riga del mese (per segnare in rosso le celle dei giorni sbagliati). */
  const daFoglio = new Map<RigaStorico, RigaLetta>();
  let cambiato = false;
  /** Giorni fuori regola fra ore sui progetti e ferie/permessi che il foglio non cambia: avviso e celle segnalate. */
  const segnalaGiaCosi = () => {
    // ore da contratto di ogni giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026)
    const massimo = (d: string) => minutiMassimiGiorno(c.dati.dipendente, d);
    const progetti = righe.filter((r) => r.voce === 'PROGETTO');
    const ferie = righe.find((r) => r.voce === 'FERIE_PERMESSI')?.minuti;
    const oreDi = (d: string) => progetti.reduce((x, r) => x + (r.minuti[d] ?? 0), 0);
    segnalaOreEFerie(
      fm,
      out,
      giorniOreEFerie(progetti, ferie, massimo),
      (d) => incongruenzaOreFerie(ferie?.[d] ?? 0, oreDi(d), massimo(d))!,
      (d) => righe.filter((r) => !voceSanitaria(r.voce) && (r.minuti[d] ?? 0) > 0).flatMap((r) => (daFoglio.has(r) ? [daFoglio.get(r)!] : [])),
    );
  };

  /** Riga di destinazione di una riga del foglio, o null (errore già segnalato). */
  const destinazione = (r: RigaLetta, voce: VoceAssenza | null): RigaStorico | null => {
    if (voce) {
      let x = righe.find((y) => y.voce === voce);
      if (!x) righe.push((x = { voce, progettoId: null, codice: '', descrizione: '', tariffaCent: null, minuti: {} }));
      return x;
    }
    // prima una riga scritta a mano già salvata con quel codice (o quel nome, se il codice manca), poi un progetto di Copilota
    const libera = righe.find(
      (y) => y.voce === 'PROGETTO' && y.progettoId == null && (r.codice ? y.codice.toUpperCase() === r.codice : y.descrizione.toLowerCase() === r.descrizione.toLowerCase()),
    );
    if (libera) return libera;
    const p = r.codice ? c.perCodice.get(r.codice) : undefined;
    if (p) {
      let x = righe.find((y) => y.voce === 'PROGETTO' && y.progettoId === p.id);
      if (!x) righe.push((x = { voce: 'PROGETTO', progettoId: p.id, codice: '', descrizione: '', tariffaCent: null, minuti: {} }));
      return x;
    }
    if (!r.descrizione) {
      out.errori.push(`${posizione(fm.foglio, 2, r.riga)}: il codice ${r.codiceScritto} non è un progetto di Copilota; per un progetto che in Copilota non c'è scrivi anche il nome in colonna B`);
      return null;
    }
    const nuova: RigaStorico = { voce: 'PROGETTO', progettoId: null, codice: r.codiceScritto, descrizione: r.descrizione, tariffaCent: null, minuti: {} };
    righe.push(nuova);
    return nuova;
  };

  const lette: [RigaLetta, VoceAssenza | null][] = [...fm.progetti.map((r) => [r, null] as [RigaLetta, null]), ...[...fm.assenze].map(([v, r]) => [r, v] as [RigaLetta, VoceAssenza])];
  for (const [r, voce] of lette) {
    const x = destinazione(r, voce);
    if (!x) continue;
    if (usate.has(x)) {
      out.errori.push(`${posizione(fm.foglio, 1, r.riga)}: ${r.codiceScritto || r.descrizione} c'è già in un'altra riga del foglio`);
      continue;
    }
    usate.add(x);
    daFoglio.set(x, r);
    for (const [data, minuti] of r.minuti) {
      if ((x.minuti[data] ?? 0) === minuti) continue;
      cambiato = true;
      if (minuti > 0) x.minuti[data] = minuti;
      else delete x.minuti[data];
    }
    // Tariffa della riga (colonna C). Una tariffa uguale a quella che vale già (periodo del progetto o costo lordo)
    // non si «congela» sulla riga, e su una riga senza ore non conta nulla. Prova dal vivo del 12/12/2026: una
    // maschera scaricata prima di cambiare le tariffe ha in colonna C quelle di allora, e reimportata creava un mese
    // a mano fatto solo di una tariffa vecchia. Per i progetti di Copilota la tariffa si cambia nel foglio Tariffe
    // (risposta 1b, periodi da mese a mese): dalla riga si importa solo se la riga ne aveva già una sua.
    const vale = tariffaRiga(c.dati, fm.mese, x.progettoId, x.tariffaCent).tariffaCent;
    if (r.tariffaCent !== undefined && r.tariffaCent !== vale && totale(x.minuti) > 0) {
      if (x.voce === 'PROGETTO' && x.progettoId != null && x.tariffaCent == null) {
        out.avvisi.push(`${posizione(fm.foglio, 3, r.riga)}: la tariffa dei progetti di Copilota si cambia nel foglio Tariffe (periodi da mese a mese); quella scritta sulla riga non si importa`);
      } else {
        x.tariffaCent = r.tariffaCent;
        cambiato = true;
      }
    }
  }
  if (!cambiato) {
    segnalaGiaCosi();
    return;
  }

  // Giorni festivi o fuori rapporto con ore, giorni oltre le ore da contratto e giorni con ore lavorate e ferie o
  // permessi insieme (12/12/2026 sera): come nella griglia del mese a mano, solo per i giorni che il foglio cambia.
  // Le celle di quel giorno nelle righe del foglio vanno in rosso nell'anteprima.
  for (const e of erroriGiorniMeseAMano(c.dati, righe, salvate ?? null)) {
    out.errori.push(`Foglio ${fm.foglio}: ${e.messaggio}`);
    for (const i of e.righe) {
      const r = daFoglio.get(righe[i]);
      if (r?.colonne.has(e.data)) out.erroriCelle[`R${r.riga}.${e.data}`] ??= e.messaggio;
    }
  }
  segnalaGiaCosi();

  // Le righe senza ore né tariffa non servono (come lasciare vuota una riga del modulo), tranne quelle già salvate
  // in un mese a mano: lì si tengono come HR le aveva lasciate.
  const finali = righe
    .filter((r) => (salvate && prima.has(r)) || totale(r.minuti) > 0 || r.tariffaCent != null)
    .map((r) => ({ ...r, minuti: soloOre(r.minuti) }));
  const controllo = schemaMeseStorico(fm.mese).safeParse({ righe: finali, note: null });
  if (!controllo.success) {
    for (const issue of controllo.error.issues) {
      const i = typeof issue.path[1] === 'number' ? issue.path[1] : -1;
      const r = finali[i];
      const nome = !r ? '' : r.voce !== 'PROGETTO' ? RIGHE_ASSENZA[r.voce].codice : r.progettoId != null ? (c.dati.progetti.get(r.progettoId)?.codice ?? '') : r.codice || r.descrizione;
      out.errori.push(`Foglio ${fm.foglio}${nome ? ` (${nome})` : ''}: ${issue.message}`);
    }
  }
  for (const r of righe) {
    // una riga nuova «prima» era vuota, con la tariffa che il mese già le darebbe (quella che la maschera mostra)
    const p = prima.get(r) ?? { minuti: {}, tariffa: tariffaRiga(c.dati, fm.mese, r.progettoId, null).tariffaCent };
    const dopo = soloOre(r.minuti);
    const tariffaDopo = tariffaRiga(c.dati, fm.mese, r.progettoId, r.tariffaCent).tariffaCent;
    const giorni = new Set([...Object.keys(p.minuti), ...Object.keys(dopo)].filter((d) => (p.minuti[d] ?? 0) !== (dopo[d] ?? 0))).size;
    if (!giorni && tariffaDopo === p.tariffa) continue;
    const progetto = r.progettoId != null ? c.dati.progetti.get(r.progettoId) : undefined;
    out.righe.push({
      codice: r.voce !== 'PROGETTO' ? RIGHE_ASSENZA[r.voce].codice : (progetto?.codice ?? r.codice),
      descrizione: r.voce !== 'PROGETTO' ? RIGHE_ASSENZA[r.voce].descrizione : (progetto?.nome ?? r.descrizione),
      nuova: !prima.has(r),
      prima: totale(p.minuti),
      dopo: totale(dopo),
      giorni,
      tariffaPrima: p.tariffa,
      tariffaDopo,
    });
  }
  piano.storico.push({ mese: fm.mese, righe: finali });
}

/**
 * Foglio Tariffe: i progetti scritti nel foglio prendono i periodi del foglio, gli altri restano come sono. Le
 * regole sono quelle della scheda (schemaTariffe) sull'elenco completo che ne risulta.
 */
function analizzaTariffe(c: Contesto, lette: TariffaLetta[], errori: string[], piano: PianoImport): CambioTariffe[] {
  const perProgetto = new Map<number, { p: Progetto; righe: TariffaLetta[] }>();
  for (const r of lette) {
    const p = c.perCodice.get(r.codice);
    if (!p) {
      errori.push(`Foglio Tariffe, riga ${r.riga}: il codice ${r.codice} non è un progetto di Copilota`);
      continue;
    }
    if (!perProgetto.has(p.id)) perProgetto.set(p.id, { p, righe: [] });
    perProgetto.get(p.id)!.righe.push(r);
  }
  const elenco: { t: { progettoId: number; dalMese: string | null; alMese: string | null; tariffaCent: number | null }; riga: number | null }[] = [
    ...c.dati.tariffe.filter((t) => !perProgetto.has(t.progettoId)).map((t) => ({ t, riga: null })),
    ...[...perProgetto.values()].flatMap(({ p, righe }) => righe.map((r) => ({ t: { progettoId: p.id, dalMese: r.dalMese, alMese: r.alMese, tariffaCent: r.tariffaCent }, riga: r.riga }))),
  ];
  const controllo = schemaTariffe.safeParse({ tariffe: elenco.map((e) => e.t) });
  if (!controllo.success) {
    for (const issue of controllo.error.issues) {
      const i = typeof issue.path[1] === 'number' ? issue.path[1] : -1;
      const riga = elenco[i]?.riga;
      const p = elenco[i] ? c.ctx.progetti.get(elenco[i].t.progettoId) : undefined;
      errori.push(`Foglio Tariffe${riga ? `, riga ${riga}` : p ? ` (periodo di ${p.codice} già in Copilota)` : ''}: ${issue.message}`);
    }
    return [];
  }
  const testo = (t: TariffaPeriodo) => `${periodoLeggibile(t)}: ${formattaEuro(t.tariffaCent)}/h`;
  const firma = (tt: TariffaPeriodo[]) => tt.map((t) => `${t.dalMese}|${t.alMese ?? ''}|${t.tariffaCent}`).join(';');
  const cambi: CambioTariffe[] = [];
  for (const { p, righe } of perProgetto.values()) {
    const prima = c.dati.tariffe.filter((t) => t.progettoId === p.id).sort((a, b) => a.dalMese.localeCompare(b.dalMese));
    const dopo = righe.map((r) => ({ progettoId: p.id, dalMese: r.dalMese!, alMese: r.alMese, tariffaCent: r.tariffaCent! })).sort((a, b) => a.dalMese.localeCompare(b.dalMese));
    if (firma(prima) === firma(dopo)) continue;
    cambi.push({ codice: p.codice, nome: p.nome, prima: prima.map(testo), dopo: dopo.map(testo) });
    piano.tariffe.push({ progettoId: p.id, periodi: dopo });
  }
  return cambi;
}

/**
 * Quello che serve ad analizzare dei mesi del dipendente, caricato una volta: regole delle ore (caricaContestoOre),
 * sue fasce nel periodo, mesi chiusi, primo mese con ore in Copilota (per il modo del mese).
 */
async function caricaContesto(prisma: PrismaClient, dip: DipendenteTimesheet, dati: DatiTimesheet, mesi: string[], oggi: string) {
  const ordinati = [...mesi].sort();
  const da = ordinati.length ? estremiMese(ordinati[0]).da : oggi;
  const a = ordinati.length ? estremiMese(ordinati[ordinati.length - 1]).a : oggi;
  const [ctx, fasce, chiusi, meseInizio] = await Promise.all([
    caricaContestoOre(prisma, { dipendenteIds: [dip.id], da, a, oggi }),
    prisma.registrazioneOraria.findMany({ where: { dipendenteId: dip.id, data: { gte: da, lte: a } }, select: { id: true, progettoId: true, data: true, oraInizio: true, oraFine: true } }),
    prisma.meseChiuso.findMany({ where: { mese: { in: ordinati } }, select: { mese: true } }),
    meseInizioCopilota(prisma, oggi),
  ]);
  const c: Contesto = {
    dip,
    dati,
    ctx,
    perCodice: new Map([...ctx.progetti.values()].map((p) => [p.codice.toUpperCase(), p])),
    fasce: fasce.reduce((m, f) => m.set(f.data, [...(m.get(f.data) ?? []), f]), new Map<string, FasciaEsistente[]>()),
  };
  return { c, meseChiuso: new Set(chiusi.map((x) => x.mese)), meseInizio };
}

const esitoVuoto = (dipendente: string, erroreFile: string): EsitoImportTimesheet => ({
  dipendente,
  mesi: [],
  tariffe: [],
  errori: [erroreFile],
  avvisi: [],
  riepilogo: { mesi: 0, mesiCambiati: 0, presenze: 0, oreCalendario: 0, assenze: 0, righeStorico: 0, tariffe: 0, errori: 1 },
  conferma: null,
  importabile: false,
  erroreFile,
});

/**
 * Controlla un file (maschera o Excel esportato) per il dipendente: cosa cambierebbe mese per mese e cosa
 * scriverebbe la conferma. Non scrive nulla. null se il dipendente non esiste.
 */
export async function analizzaImportTimesheet(
  prisma: PrismaClient,
  dipendenteId: number,
  file: Buffer,
  oggi: string,
): Promise<{ esito: EsitoImportTimesheet; piano: PianoImport } | null> {
  const caricati = await caricaDatiTimesheet(prisma, dipendenteId, oggi);
  if (!caricati) return null;
  const { dipendente: dip, dati } = caricati;
  const nome = `${dip.cognome} ${dip.nome} (${dip.matricola})`;
  const piano = pianoVuoto();

  let libro: ExcelJS.Workbook;
  try {
    libro = await caricaLibro(file);
  } catch (e) {
    return { esito: esitoVuoto(nome, (e as Error).message), piano };
  }

  const errori: string[] = [];
  const avvisi: string[] = [];
  const fogliMese: FoglioMese[] = [];
  let lette: TariffaLetta[] | null = null;
  for (const f of libro.worksheets) {
    if (RE_FOGLIO_MESE.test(f.name) || f.name === F_TS) {
      const letto = leggiFoglioMese(f, dip.matricola);
      if ('errore' in letto) errori.push(letto.errore);
      else fogliMese.push(letto);
    } else if (f.name === F_TAR) {
      lette = leggiFoglioTariffe(f, errori);
    }
  }
  if (!fogliMese.length && lette == null && !errori.length) {
    return { esito: esitoVuoto(nome, `Nel file non c'è nessun foglio da importare: servono i fogli dei mesi (AAAA-MM) della maschera, il foglio «${F_TS}» o il foglio «${F_TAR}»`), piano };
  }

  // Un mese in due fogli darebbe due versioni dello stesso mese; i mesi futuri non hanno ancora dati.
  const visti = new Map<string, string>();
  const mesi = fogliMese.filter((fm) => {
    const altro = visti.get(fm.mese);
    if (altro) errori.push(`Il mese ${fm.mese} è sia nel foglio ${altro} sia nel foglio ${fm.foglio}: lasciane uno solo`);
    visti.set(fm.mese, fm.foglio);
    if (fm.mese > oggi.slice(0, 7)) errori.push(`Foglio ${fm.foglio}: ${meseLeggibile(fm.mese)} non è ancora cominciato`);
    return !altro && fm.mese <= oggi.slice(0, 7);
  });

  const { c, meseChiuso, meseInizio } = await caricaContesto(prisma, dip, dati, mesi.map((fm) => fm.mese), oggi);
  // Ferie e permessi, malattia e infortunio nei mesi gestiti da Copilota (12/12/2026 sera): le assenze che toccano i
  // mesi del file.
  const conFerie = mesi.filter((fm) => [...fm.assenze.values()].some((r) => r.minuti.size > 0)).map((fm) => fm.mese).sort();
  const esistenti = conFerie.length ? await caricaAssenzeEsistenti(prisma, dip.id, estremiMese(conFerie[0]).da, estremiMese(conFerie[conFerie.length - 1]).a) : [];

  const analizzati: MeseAnalizzato[] = [];
  for (const fm of mesi.sort((x, y) => x.mese.localeCompare(y.mese))) {
    const m = costruisciMese(dati, fm.mese);
    const modo = modoMese(dati, fm.mese, meseInizio);
    const out: MeseAnalizzato = { mese: fm.mese, foglio: fm.foglio, modo, nuovoStorico: false, chiuso: meseChiuso.has(fm.mese), presenze: [], ore: [], righe: [], errori: [...fm.errori], avvisi: [...fm.avvisi], erroriCelle: {}, avvisiCelle: {}, assenze: [] };
    const pianoMese = pianoVuoto();
    analizzaPresenze(fm, m, out);
    if (modo === 'calendario') {
      // le righe ASS-01, ASS-02 e ASS-03 del foglio: ferie e permessi, malattia e infortunio che diventano assenze
      // approvate, come nella griglia (malattia e infortunio con la password di HR alla conferma)
      const celle = VOCI_ASSENZA.flatMap((voce) => [...(fm.assenze.get(voce)?.minuti ?? [])].map(([data, minuti]) => ({ voce, data, minuti })));
      const { da, a } = estremiMese(fm.mese);
      const ferie: AssenzeScritte | null = celle.length
        ? {
            celle,
            esistenti: esistenti.filter((x) => x.dataInizio <= a && x.dataFine >= da),
            nota: NOTA_IMPORT_EXCEL,
            segnala: (voce, data, messaggio) => erroreCella(fm, out, fm.assenze.get(voce)!, data, messaggio),
          }
        : null;
      analizzaMeseCalendario(c, fm, out, pianoMese, ferie);
    } else analizzaStorico(c, fm, m, out, pianoMese);
    if (out.chiuso) {
      // Mese chiuso: non si tocca (come ovunque in Copilota). Le differenze si dicono, senza bloccare il resto.
      const differenze = out.presenze.length + out.ore.length + out.righe.length + out.assenze.length;
      out.presenze = [];
      out.ore = [];
      out.righe = [];
      out.assenze = [];
      out.errori = [];
      out.erroriCelle = {};
      out.nuovoStorico = false;
      if (differenze) out.avvisi = [`${meseLeggibile(fm.mese)} è chiuso (Esporta → Estratti mensili): ${differenze} ${differenze === 1 ? 'differenza' : 'differenze'} del foglio non si importano`];
    } else {
      piano.presenze.push(...pianoMese.presenze);
      piano.fasceDaTogliere.push(...pianoMese.fasceDaTogliere);
      piano.fasceNuove.push(...pianoMese.fasceNuove);
      piano.storico.push(...pianoMese.storico);
      if (pianoMese.assenze) {
        const unito = unisciPianiAssenze(piano.assenze, pianoMese.assenze);
        if (unito) piano.assenze = unito;
        else out.errori.push(`Foglio ${fm.foglio}: un periodo di ferie, malattia o infortunio a cavallo con il mese prima cambia in tutti e due i fogli: cambialo in un mese per volta (importa prima un foglio, poi l'altro)`);
      }
    }
    // Con celle da segnalare l'anteprima disegna il foglio come letto, con quelle celle in rosso.
    if (Object.keys(out.erroriCelle).length + Object.keys(out.avvisiCelle).length) out.griglia = grigliaDelFoglio(fm);
    analizzati.push(out);
  }

  const tariffe = lette ? analizzaTariffe(c, lette, errori, piano) : [];
  const nErrori = errori.length + analizzati.reduce((s, x) => s + x.errori.length, 0);
  const giorniAssenze = analizzati.reduce((s, x) => s + x.assenze.length, 0);
  const daFare = piano.presenze.length + piano.fasceDaTogliere.length + piano.fasceNuove.length + piano.storico.length + piano.tariffe.length + giorniAssenze;
  const esito: EsitoImportTimesheet = {
    dipendente: nome,
    mesi: analizzati,
    tariffe,
    errori,
    avvisi,
    riepilogo: {
      mesi: analizzati.length,
      mesiCambiati: analizzati.filter((x) => x.presenze.length + x.ore.length + x.righe.length + x.assenze.length > 0).length,
      presenze: piano.presenze.length,
      oreCalendario: analizzati.reduce((s, x) => s + x.ore.length, 0),
      assenze: giorniAssenze,
      righeStorico: analizzati.reduce((s, x) => s + x.righe.length, 0),
      tariffe: tariffe.length,
      errori: nErrori,
    },
    importabile: nErrori === 0 && daFare > 0,
    conferma: nErrori === 0 ? confermaSanitarie(analizzati.flatMap((x) => x.assenze), piano.assenze) : null,
    ...(nErrori === 0 && daFare === 0 ? { erroreFile: "Il file non ha differenze con Copilota: non c'è nulla da salvare" } : {}),
  };
  return { esito, piano };
}

/**
 * Esito dell'analisi della griglia: cosa cambierebbe e gli errori, anche per cella (chiavi «P<id>.data» per i progetti,
 * «F.data» per la riga Ferie e permessi).
 */
export type EsitoOreGriglia = { modo: ModoMese; errori: string[]; erroriCelle: Record<string, string>; presenze: CambioPresenza[]; ore: CambioOre[]; assenze: CambioAssenza[] };

/** Nome della riga di assenza nei messaggi della griglia («Ferie e permessi: il 03/12…»). */
const NOME_RIGA: Record<VoceAssenza, string> = { FERIE_PERMESSI: 'Ferie e permessi', MALATTIA: 'Malattia', INFORTUNIO: 'Infortunio' };

/**
 * Ore scritte da HR nella griglia della sezione Timesheet (richiesta del 12/12/2026: «le ore devo inserirle nei
 * progetti e si devono scalare dal computo totale. riferito sempre all'anagrafica di inserimento»).
 *
 * Stessa analisi dell'import da Excel di un mese gestito da Copilota, fatta su un «foglio» costruito dalla griglia:
 * - prima il massimo del giorno: i progetti insieme non vanno oltre la riga PRES (ore da contratto meno assenze);
 * - per ogni progetto e giorno cambiato, le sue fasce di quel giorno si sostituiscono con fasce nuove dalle 08:00
 *   intorno alle ore degli altri progetti, con le regole di Copilota (giorno, progetto assegnato al dipendente e
 *   aperto, tetto da contratto, massimo del progetto). 0 = si tolgono le sue ore.
 * Le ore così entrano nel calendario del dipendente e la quadratura PRES − progetti scende. Le presenze non si
 * scrivono più (12/12/2026 sera): `presenze` dell'esito resta vuoto, per la forma della risposta.
 *
 * Ferie e permessi (12/12/2026 sera, «rendi inseribili i dati anche in ferie e permessi»): le celle della riga ASS-01
 * (`input.assenze`) diventano assenze approvate (servizi/timesheet-assenze.ts#pianoAssenzeGriglia). Si analizzano per
 * prime: il mese e le regole delle ore si rifanno con le assenze «come saranno dopo», così nello stesso salvataggio si
 * può togliere un giorno di ferie e scriverci ore, o mettere ferie dove si tolgono le ore. In un giorno che cambia: un
 * giorno di ferie intero non ha ore sui progetti, un permesso con le ore resta nelle ore da contratto (analizzaMeseCalendario,
 * stessa analisi del file).
 *
 * Non scrive nulla: il piano lo salva salvaImportTimesheet (origine INTERFACCIA). Rifiuta (errori di mese) un mese
 * futuro, chiuso, inserito a mano o di prima di Copilota: lì le ore dei progetti si scrivono nel mese a mano.
 * null se il dipendente non esiste.
 */
export async function analizzaOreGriglia(prisma: PrismaClient, dipendenteId: number, input: OreGriglia, oggi: string): Promise<{ esito: EsitoOreGriglia; piano: PianoImport } | null> {
  const caricati = await caricaDatiTimesheet(prisma, dipendenteId, oggi);
  if (!caricati) return null;
  const { dipendente: dip, dati } = caricati;
  const { mese } = input;
  const { c: c0, meseChiuso, meseInizio } = await caricaContesto(prisma, dip, dati, [mese], oggi);
  const modo = modoMese(dati, mese, meseInizio);
  const out: MeseAnalizzato = { mese, foglio: 'griglia', modo, nuovoStorico: false, chiuso: meseChiuso.has(mese), presenze: [], ore: [], righe: [], errori: [], avvisi: [], erroriCelle: {}, avvisiCelle: {}, assenze: [] };
  const piano = pianoVuoto();
  let cambiAssenze: CambioAssenza[] = [];
  const fine = () => ({ esito: { modo, errori: out.errori, erroriCelle: out.erroriCelle, presenze: out.presenze, ore: out.ore, assenze: cambiAssenze }, piano });

  // Errori del mese intero: niente analisi delle celle.
  if (mese > oggi.slice(0, 7)) out.errori.push(`${meseLeggibile(mese)} non è ancora cominciato`);
  else if (out.chiuso) out.errori.push(`${meseLeggibile(mese)} è chiuso (Esporta → Estratti mensili): per correggerlo va riaperto`);
  else if ((input.ore.length || input.assenze.length) && modo !== 'calendario') {
    out.errori.push(
      dati.storico.has(mese)
        ? `${meseLeggibile(mese)} è inserito a mano: le ore si cambiano con «Modifica il mese a mano»`
        : `${meseLeggibile(mese)} viene prima delle ore registrate in Copilota (da ${meseLeggibile(meseInizio)}): per lo storico usa «Inserisci questo mese a mano»`,
    );
  }
  if (out.errori.length) return fine();

  // Le righe della griglia come se fossero lette da un foglio: una riga per progetto (la riga PRES non si scrive) e
  // le celle di ferie e permessi. Ferie e permessi, la regola «o ore lavorate o ferie/permessi» e il massimo del giorno
  // li controlla analizzaMeseCalendario, come per il file. Le chiavi delle celle vanno per codice del progetto
  // (codici unici): le righe si copiano strada facendo.
  const riga = (codice: string, descrizione: string, minuti: Map<string, number>): RigaLetta => ({ riga: 0, codice: codice.toUpperCase(), codiceScritto: codice, descrizione, tariffaCent: undefined, minuti, colonne: new Map() });
  const perProgetto = new Map<number, Map<string, number>>();
  for (const o of input.ore) perProgetto.set(o.progettoId, (perProgetto.get(o.progettoId) ?? new Map<string, number>()).set(o.data, o.minuti));
  const idPerCodice = new Map<string, number>();
  const progetti: RigaLetta[] = [];
  for (const [id, minuti] of perProgetto) {
    const p = c0.ctx.progetti.get(id);
    if (!p) {
      out.errori.push(`Il progetto #${id} non esiste più: ricarica la pagina`);
      continue;
    }
    const r = riga(p.codice, p.nome, minuti);
    idPerCodice.set(r.codice, id);
    progetti.push(r);
  }
  const fm: FoglioMese = {
    foglio: 'griglia',
    mese,
    pres: null,
    assenze: new Map(),
    progetti,
    errori: [],
    avvisi: [],
    griglia: {
      nome: (r, data) => `${r.codiceScritto}, ${formattaData(data)}`,
      chiave: (r, data) => `P${idPerCodice.get(r.codice)}.${data}`,
    },
  };
  const ferie: AssenzeScritte | null = input.assenze.length
    ? {
        celle: input.assenze,
        esistenti: await caricaAssenzeEsistenti(prisma, dipendenteId, estremiMese(mese).da, estremiMese(mese).a),
        nota: NOTA_TIMESHEET,
        segnala: (voce, data, messaggio) => {
          out.errori.push(`${NOME_RIGA[voce]}: ${messaggio}`);
          out.erroriCelle[chiaveCellaAssenza(voce, data)] ??= messaggio;
        },
      }
    : null;
  if (progetti.length || ferie) analizzaMeseCalendario(c0, fm, out, piano, ferie);
  cambiAssenze = out.assenze;
  return fine();
}

/**
 * Scrive un piano senza errori in una transazione: presenze, fasce tolte e nuove, mesi inseriti a mano, tariffe
 * dei progetti del foglio e (dalla griglia) ferie e permessi. Prima ricontrolla i mesi chiusi. Le fasce nuove hanno
 * origine IMPORT_EXCEL (import del file, come l'import delle ore) o INTERFACCIA (scritte nella griglia del timesheet).
 * Le assenze nuove sono APPROVATE da `decisoDaId` (l'utente HR che salva) adesso, salvo i pezzi di un periodo di ferie
 * diviso, che tengono chi l'aveva deciso. `fileDaTogliere`: allegati delle assenze sparite, che chi chiama cancella
 * dopo la transazione (archivio-file.ts#eliminaFile, come la rotta DELETE /api/assenze/:id).
 */
export async function salvaImportTimesheet(
  prisma: PrismaClient,
  dipendenteId: number,
  piano: PianoImport,
  salvatoDa: string,
  origine: 'IMPORT_EXCEL' | 'INTERFACCIA' = 'IMPORT_EXCEL',
  decisoDaId: number | null = null,
) {
  return salvaPianiTimesheet(prisma, [{ dipendenteId, piano }], salvatoDa, origine, decisoDaId);
}

/**
 * Come salvaImportTimesheet, per più dipendenti nella STESSA transazione (12/12/2026 sera, griglia del timesheet del
 * progetto: le ore di più dipendenti si salvano tutte o nessuna). I totali sono la somma dei dipendenti.
 */
export async function salvaPianiTimesheet(
  prisma: PrismaClient,
  voci: { dipendenteId: number; piano: PianoImport }[],
  salvatoDa: string,
  origine: 'IMPORT_EXCEL' | 'INTERFACCIA' = 'IMPORT_EXCEL',
  decisoDaId: number | null = null,
) {
  const date = voci.flatMap(({ piano }) => [
    ...piano.presenze.map((p) => p.data),
    ...piano.fasceNuove.map((f) => f.data),
    ...piano.fasceDaTogliere.map((f) => f.data),
    ...piano.storico.map((s) => `${s.mese}-01`),
    // solo i giorni cambiati: un periodo di ferie diviso può cominciare in un mese chiuso, che però non cambia
    ...(piano.assenze?.giorni ?? []),
  ]);
  await controllaMesiAperti(prisma, date);
  await inTransazione(prisma, async (tx) => {
    for (const { dipendenteId, piano } of voci) await scriviPiano(tx, dipendenteId, piano, salvatoDa, origine, decisoDaId);
  });
  const somma = (f: (p: PianoImport) => number) => voci.reduce((s, v) => s + f(v.piano), 0);
  return {
    presenze: somma((p) => p.presenze.length),
    fasceNuove: somma((p) => p.fasceNuove.length),
    fasceTolte: somma((p) => p.fasceDaTogliere.length),
    mesiAMano: somma((p) => p.storico.length),
    tariffe: somma((p) => p.tariffe.length),
    // giorni di ferie/permesso cambiati (riga ASS-01): il messaggio «Import salvato» dell'anteprima li conta
    assenze: somma((p) => p.assenze?.giorni.length ?? 0),
    fileDaTogliere: voci.flatMap(({ piano }) => (piano.assenze?.togli ?? []).flatMap((x) => (x.fileId ? [x.fileId] : []))),
  };
}

/** Scrive il piano di un dipendente dentro una transazione già aperta (salvaPianiTimesheet). */
async function scriviPiano(tx: Prisma.TransactionClient, dipendenteId: number, piano: PianoImport, salvatoDa: string, origine: 'IMPORT_EXCEL' | 'INTERFACCIA', decisoDaId: number | null) {
  for (const p of piano.presenze) {
    if (p.minuti) {
      await tx.presenzaCartellino.upsert({
        where: { dipendenteId_data: { dipendenteId, data: p.data } },
        create: { dipendenteId, data: p.data, minuti: p.minuti, salvatoDa },
        update: { minuti: p.minuti, salvatoDa },
      });
    } else {
      await tx.presenzaCartellino.deleteMany({ where: { dipendenteId, data: p.data } });
    }
  }
  if (piano.fasceDaTogliere.length) await tx.registrazioneOraria.deleteMany({ where: { dipendenteId, id: { in: piano.fasceDaTogliere.map((f) => f.id) } } });
  if (piano.fasceNuove.length) await tx.registrazioneOraria.createMany({ data: piano.fasceNuove.map((f) => ({ ...f, dipendenteId, origine })) });
  for (const s of piano.storico) {
    const righe = JSON.stringify(s.righe);
    await tx.meseStorico.upsert({
      where: { dipendenteId_mese: { dipendenteId, mese: s.mese } },
      create: { dipendenteId, mese: s.mese, righe, salvatoDa },
      update: { righe, salvatoDa },
    });
  }
  for (const t of piano.tariffe) {
    await tx.tariffaProgetto.deleteMany({ where: { dipendenteId, progettoId: t.progettoId } });
    await tx.tariffaProgetto.createMany({ data: t.periodi.map((x) => ({ dipendenteId, progettoId: x.progettoId, dalMese: x.dalMese, alMese: x.alMese, tariffaCent: x.tariffaCent })) });
  }
  // Ferie, permessi, malattia e infortunio della griglia o del file, dopo le ore: il giorno di ferie nuovo ha già perso
  // le sue fasce.
  const assenze = piano.assenze;
  if (assenze) {
    if (assenze.togli.length) await tx.assenza.deleteMany({ where: { dipendenteId, id: { in: assenze.togli.map((x) => x.id) } } });
    for (const x of assenze.aggiorna) {
      await tx.assenza.update({ where: { id: x.id }, data: { tipo: x.tipo, dataInizio: x.dataInizio, dataFine: x.dataFine, minutiPermesso: x.minutiPermesso } });
    }
    const adesso = new Date();
    for (const x of assenze.nuove) {
      await tx.assenza.create({
        data: {
          dipendenteId,
          tipo: x.tipo,
          dataInizio: x.dataInizio,
          dataFine: x.dataFine,
          minutiPermesso: x.minutiPermesso,
          stato: 'APPROVATA',
          noteDipendente: x.noteDipendente,
          noteHr: x.noteHr,
          protocolloCertificato: x.protocolloCertificato,
          decisoDaId: x.decisoDaId ?? decisoDaId,
          decisoIl: x.decisoIl ?? adesso,
        },
      });
    }
  }
}
