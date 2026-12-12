// "><(((º> sabusabu <º)))><"
/**
 * Ferie e permessi scritti nella griglia del timesheet (12/12/2026 sera, richiesta «nelle schermate rendi inseribili
 * i dati anche in ferie e permessi»).
 *
 * Nei mesi gestiti da Copilota la riga «Ferie e permessi» (ASS-01) viene dalle assenze APPROVATE della pagina Assenze:
 * scriverci dentro deve quindi cambiare quelle assenze, non un numero a parte, così calendario, saldi, estratti e
 * report per il consulente restano allineati. Regola di una cella (un giorno):
 * - ore uguali alle ore giornaliere da contratto (es. 8 su 40 settimanali) = un giorno di FERIE;
 * - meno ore = un PERMESSO di quella durata (almeno 15 minuti, come nella pagina Assenze);
 * - cella vuota o 0 = il giorno non ha più né ferie né permessi.
 * Le assenze nuove sono già APPROVATE (le scrive HR, come «registra già approvata» nella pagina Assenze), con la nota
 * NOTA_TIMESHEET. Un periodo di ferie di più giorni in cui si cambia un giorno si divide: il primo pezzo resta
 * l'assenza di prima (stesso id, note e allegato), gli altri diventano assenze nuove con le stesse note. Un'assenza di
 * un giorno solo cambia tipo o durata sul posto. Giorni di ferie nuovi uno dopo l'altro (fra l'uno e l'altro solo
 * sabati, domeniche o festivi) diventano un periodo solo.
 *
 * Si rifiuta (errore sulla cella, chiave «F.<data>» nell'interfaccia): giorno non lavorativo, più ore di quelle da
 * contratto, permesso sotto i 15 minuti, giorno di malattia, giorno con una richiesta in attesa (va decisa prima nella
 * pagina Assenze, altrimenti approvarla dopo conterebbe due volte lo stesso giorno). Il massimo del giorno insieme ai
 * progetti lo controlla analizzaOreGriglia (servizi/timesheet-import.ts), che usa le assenze «dopo» calcolate qui.
 *
 * Funzione pura: non legge e non scrive il database. Il piano lo scrive salvaImportTimesheet nella stessa transazione
 * delle ore dei progetti.
 */
import type { Assenza } from '../../generated/prisma/client';
import { ETICHETTE_ASSENZA } from '../../comune/assenze';
import { aggiungiGiorni, formattaData, intervalloDate, isFineSettimana } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import type { AssenzaTimesheet, TimesheetMese } from '../../comune/timesheet';

/** Nota di HR delle assenze nate da una cella della griglia (si legge nella pagina Assenze). */
export const NOTA_TIMESHEET = 'Scritta da HR nella griglia del timesheet';
/** Nota di HR delle assenze nate dalla riga «Ferie e permessi» di un file importato (maschera o Scarica Excel). */
export const NOTA_IMPORT_EXCEL = "Scritta da HR con l'import Excel del timesheet";

/** Durata minima di un permesso, come in comune/assenze.ts#schemaAssenza. */
const MINUTI_PERMESSO_MINIMI = 15;

/** Un'assenza del dipendente che tocca il mese, approvata o in attesa (le rifiutate non contano). */
export type AssenzaEsistente = Pick<Assenza, 'id' | 'tipo' | 'stato' | 'dataInizio' | 'dataFine' | 'minutiPermesso' | 'fileId' | 'noteDipendente' | 'noteHr' | 'decisoDaId' | 'decisoIl'>;

/** Assenza da creare: decisoDaId e decisoIl vuoti = HR che salva, adesso. */
export type NuovaAssenza = {
  tipo: 'FERIE' | 'PERMESSO';
  dataInizio: string;
  dataFine: string;
  minutiPermesso: number | null;
  noteDipendente: string | null;
  noteHr: string | null;
  decisoDaId: number | null;
  decisoIl: Date | null;
};

/** Quello che salvaImportTimesheet scrive per le assenze, nella transazione delle ore. */
export type PianoAssenze = {
  /** Giorni cambiati (per il controllo dei mesi chiusi). */
  giorni: string[];
  /** Assenze che spariscono; il loro allegato si cancella dopo la transazione. */
  togli: { id: number; fileId: number | null }[];
  /** Assenze che restano con periodo, tipo o durata nuovi. */
  aggiorna: { id: number; tipo: 'FERIE' | 'PERMESSO'; dataInizio: string; dataFine: string; minutiPermesso: number | null }[];
  nuove: NuovaAssenza[];
};

export type CambioAssenza = { data: string; prima: number; dopo: number };

export type EsitoAssenzeGriglia = {
  errori: { data: string; messaggio: string }[];
  cambi: CambioAssenza[];
  piano: PianoAssenze;
  /** Assenze approvate del dipendente come saranno dopo il salvataggio (per rifare il mese e le regole delle ore). */
  assenzeDopo: AssenzaTimesheet[];
};

const copre = (a: { dataInizio: string; dataFine: string }, data: string) => a.dataInizio <= data && data <= a.dataFine;

/** Pezzi del periodo [da, a] senza i giorni di `via`, in ordine (es. 09-13 senza l'11 → 09-10 e 12-13). */
function pezziSenza(da: string, a: string, via: Set<string>): [string, string][] {
  const pezzi: [string, string][] = [];
  let inizio: string | null = null;
  for (const d of intervalloDate(da, a)) {
    if (via.has(d)) {
      if (inizio) pezzi.push([inizio, aggiungiGiorni(d, -1)]);
      inizio = null;
    } else if (!inizio) {
      inizio = d;
    }
  }
  if (inizio) pezzi.push([inizio, a]);
  return pezzi;
}

/**
 * Piano delle assenze per le celle «Ferie e permessi» scritte nella griglia di un mese gestito da Copilota.
 * - `celle`: minuti per giorno come scritti (solo i giorni toccati dall'utente);
 * - `m`: il mese com'è oggi (giorni, ore da contratto, righe delle assenze);
 * - `esistenti`: assenze non rifiutate del dipendente che toccano il mese (con id, stato e allegato);
 * - `approvate`: tutte le assenze approvate del dipendente (DatiTimesheet.assenze), per `assenzeDopo`;
 * - `festivita`: festività per data (per non lasciare pezzi di ferie fatti solo di giorni festivi);
 * - `nota`: nota di HR delle assenze nuove (NOTA_TIMESHEET dalla griglia, NOTA_IMPORT_EXCEL dall'import).
 */
export function pianoAssenzeGriglia(opz: {
  celle: { data: string; minuti: number }[];
  m: TimesheetMese;
  esistenti: AssenzaEsistente[];
  approvate: AssenzaTimesheet[];
  festivita: Map<string, string>;
  nota?: string;
}): EsitoAssenzeGriglia {
  const { m } = opz;
  const correnti = m.assenze.find((r) => r.voce === 'FERIE_PERMESSI')?.minuti ?? {};
  const malattia = m.assenze.find((r) => r.voce === 'MALATTIA')?.minuti ?? {};
  const giorni = new Map(m.giorni.map((g) => [g.data, g]));
  const massimo = m.minutiGiorno;
  const cambi = opz.celle.filter((c) => c.minuti !== (correnti[c.data] ?? 0)).map((c) => ({ data: c.data, prima: correnti[c.data] ?? 0, dopo: c.minuti }));
  const vuoto: PianoAssenze = { giorni: [], togli: [], aggiorna: [], nuove: [] };

  // 1. Controlli di ogni giorno cambiato.
  const errori: EsitoAssenzeGriglia['errori'] = [];
  for (const c of cambi) {
    const il = `Il ${formattaData(c.data)}`;
    const g = giorni.get(c.data);
    const errore = (messaggio: string) => errori.push({ data: c.data, messaggio });
    if (!g || !g.lavorativo) {
      const perche = g?.festivita ? `è festivo (${g.festivita})` : g?.fuoriRapporto ? 'è fuori dal rapporto di lavoro' : 'non è un giorno lavorativo';
      errore(`${il} ${perche}: niente ferie né permessi`);
    } else if (massimo == null) {
      errore('Il contratto non ha ore settimanali: ferie e permessi si scrivono nella pagina Assenze');
    } else if (c.dopo > massimo) {
      errore(`${il} ferie e permessi arrivano al massimo alle ore da contratto del giorno (${formattaOre(massimo)}): scritto ${formattaOre(c.dopo)}`);
    } else if (c.dopo > 0 && c.dopo < massimo && c.dopo < MINUTI_PERMESSO_MINIMI) {
      errore(`${il}: un permesso dura almeno ${MINUTI_PERMESSO_MINIMI} minuti`);
    } else if (c.dopo > 0 && malattia[c.data]) {
      errore(`${il} risulta in malattia approvata: niente ferie né permessi`);
    } else {
      const inAttesa = opz.esistenti.find((a) => a.stato === 'RICHIESTA' && copre(a, c.data));
      if (inAttesa) errore(`${il} c'è una richiesta di ${ETICHETTE_ASSENZA[inAttesa.tipo].toLowerCase()} in attesa: decidila prima nella pagina Assenze`);
    }
  }
  if (errori.length || !cambi.length || massimo == null) return { errori, cambi, piano: vuoto, assenzeDopo: opz.approvate };

  // 2. Le assenze approvate di ferie e permessi che toccano i giorni cambiati: si accorciano, si dividono, cambiano
  //    sul posto o spariscono. `daFare` sono i giorni con un valore > 0 ancora senza assenza.
  const cambiati = new Set(cambi.map((c) => c.data));
  const daFare = new Map(cambi.filter((c) => c.dopo > 0).map((c) => [c.data, c.dopo]));
  const tipoDi = (minuti: number): 'FERIE' | 'PERMESSO' => (minuti === massimo ? 'FERIE' : 'PERMESSO');
  const lavorativo = (d: string) => !isFineSettimana(d) && !opz.festivita.has(d);
  const piano: PianoAssenze = { giorni: [...cambiati].sort(), togli: [], aggiorna: [], nuove: [] };
  for (const a of opz.esistenti) {
    if (a.stato !== 'APPROVATA' || a.tipo === 'MALATTIA') continue;
    const toccati = [...cambiati].filter((d) => copre(a, d));
    if (!toccati.length) continue;
    if (a.dataInizio === a.dataFine) {
      // Un giorno solo: cambia tipo e durata sul posto (restano note e allegato), se il giorno ha ancora un valore e
      // nessun'altra assenza l'ha già preso.
      const minuti = daFare.get(a.dataInizio);
      if (minuti) {
        piano.aggiorna.push({ id: a.id, tipo: tipoDi(minuti), dataInizio: a.dataInizio, dataFine: a.dataFine, minutiPermesso: tipoDi(minuti) === 'PERMESSO' ? minuti : null });
        daFare.delete(a.dataInizio);
      } else {
        piano.togli.push({ id: a.id, fileId: a.fileId });
      }
      continue;
    }
    // Periodo di più giorni (solo ferie: un permesso è di un giorno): restano i pezzi con almeno un giorno lavorativo.
    const pezzi = pezziSenza(a.dataInizio, a.dataFine, cambiati).filter(([da, al]) => intervalloDate(da, al).some(lavorativo));
    if (!pezzi.length) {
      piano.togli.push({ id: a.id, fileId: a.fileId });
      continue;
    }
    piano.aggiorna.push({ id: a.id, tipo: 'FERIE', dataInizio: pezzi[0][0], dataFine: pezzi[0][1], minutiPermesso: null });
    for (const [da, al] of pezzi.slice(1)) {
      piano.nuove.push({ tipo: 'FERIE', dataInizio: da, dataFine: al, minutiPermesso: null, noteDipendente: a.noteDipendente, noteHr: a.noteHr, decisoDaId: a.decisoDaId, decisoIl: a.decisoIl });
    }
  }

  // 3. Giorni con un valore ancora da creare: permessi uno per giorno, ferie consecutive in un periodo solo.
  const nuova = (tipo: 'FERIE' | 'PERMESSO', da: string, al: string, minutiPermesso: number | null): NuovaAssenza => ({
    tipo,
    dataInizio: da,
    dataFine: al,
    minutiPermesso,
    noteDipendente: null,
    noteHr: opz.nota ?? NOTA_TIMESHEET,
    decisoDaId: null,
    decisoIl: null,
  });
  const ferie: string[] = [];
  for (const [data, minuti] of [...daFare].sort(([x], [y]) => x.localeCompare(y))) {
    if (tipoDi(minuti) === 'PERMESSO') piano.nuove.push(nuova('PERMESSO', data, data, minuti));
    else ferie.push(data);
  }
  let periodo: [string, string] | null = null;
  for (const d of ferie) {
    // fra la fine del periodo e questo giorno solo giorni non lavorativi → lo stesso periodo
    if (periodo && intervalloDate(aggiungiGiorni(periodo[1], 1), aggiungiGiorni(d, -1)).every((x) => !lavorativo(x))) {
      periodo[1] = d;
    } else {
      if (periodo) piano.nuove.push(nuova('FERIE', periodo[0], periodo[1], null));
      periodo = [d, d];
    }
  }
  if (periodo) piano.nuove.push(nuova('FERIE', periodo[0], periodo[1], null));

  // 4. Assenze approvate come saranno: quelle di ferie e permessi che toccano i giorni cambiati si sostituiscono con
  //    i pezzi e le assenze nuove (DatiTimesheet.assenze non ha gli id: si riconoscono dal periodo, come nel database).
  const assenzeDopo: AssenzaTimesheet[] = [
    ...opz.approvate.filter((a) => a.tipo === 'MALATTIA' || ![...cambiati].some((d) => copre(a, d))),
    ...piano.aggiorna.map((x) => ({ tipo: x.tipo, dataInizio: x.dataInizio, dataFine: x.dataFine, minutiPermesso: x.minutiPermesso })),
    ...piano.nuove.map((x) => ({ tipo: x.tipo, dataInizio: x.dataInizio, dataFine: x.dataFine, minutiPermesso: x.minutiPermesso })),
  ];
  return { errori, cambi, piano, assenzeDopo };
}
