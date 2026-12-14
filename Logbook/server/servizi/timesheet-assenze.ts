// "><(((º> sabusabu <º)))><"
/**
 * Ferie e permessi scritti nella griglia del timesheet (12/12/2026 sera, richiesta «nelle schermate rendi inseribili
 * i dati anche in ferie e permessi»), e dallo stesso giorno anche malattia e infortunio (righe ASS-02 e ASS-03,
 * richiesta «nei dipendenti malattie e infortuni devono poter essere inseriti dal timesheet ma alla chiusura chiedi la
 * convalida con la password del hr che sta lavorando in quel momento», risposte 1c 2a 3a 4b).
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
 * Malattia e infortunio: solo giornate intere (ore da contratto = il giorno è in malattia/infortunio, 0 = non più);
 * giorni consecutivi diventano un periodo solo; un periodo diviso tiene il protocollo del certificato anche nei pezzi.
 * Il server non li salva senza la password di chi salva (server/auth/convalida.ts, confermaSanitarie qui sotto): il
 * protocollo dei periodi nuovi lo scrive HR nella stessa finestra (applicaProtocolli).
 *
 * Si rifiuta (errore sulla cella, chiave «F.<data>», «M.<data>» o «I.<data>» nell'interfaccia): giorno non lavorativo,
 * più ore di quelle da contratto, permesso sotto i 15 minuti, malattia o infortunio non a giornata intera, giorno che
 * dopo il salvataggio avrebbe due righe di assenza (es. ferie e malattia), giorno con una richiesta in attesa (va decisa prima nella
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
import { chiavePeriodoSanitario, minutiDelGiorno, VOCI_ASSENZA, voceSanitaria, type AssenzaTimesheet, type ConfermaSanitarie, type TimesheetMese, type VoceAssenza, type VoceSanitaria } from '../../comune/timesheet';

/** Nota di HR delle assenze nate da una cella della griglia (si legge nella pagina Assenze). */
export const NOTA_TIMESHEET = 'Scritta da HR nella griglia del timesheet';
/** Nota di HR delle assenze nate dalla riga «Ferie e permessi» di un file importato (maschera o Scarica Excel). */
export const NOTA_IMPORT_EXCEL = "Scritta da HR con l'import Excel del timesheet";

/** Durata minima di un permesso, come in comune/assenze.ts#schemaAssenza. */
const MINUTI_PERMESSO_MINIMI = 15;

/** Un'assenza del dipendente che tocca il mese, approvata o in attesa (le rifiutate non contano). */
export type AssenzaEsistente = Pick<Assenza, 'id' | 'tipo' | 'stato' | 'dataInizio' | 'dataFine' | 'minutiPermesso' | 'fileId' | 'noteDipendente' | 'noteHr' | 'protocolloCertificato' | 'decisoDaId' | 'decisoIl'>;

/** Assenza da creare: decisoDaId e decisoIl vuoti = HR che salva, adesso. */
export type NuovaAssenza = {
  tipo: 'FERIE' | 'PERMESSO' | 'MALATTIA' | 'INFORTUNIO';
  dataInizio: string;
  dataFine: string;
  minutiPermesso: number | null;
  noteDipendente: string | null;
  noteHr: string | null;
  /** Protocollo del certificato (malattia e infortunio): copiato nei pezzi, scritto da HR per i periodi nuovi. */
  protocolloCertificato: string | null;
  decisoDaId: number | null;
  decisoIl: Date | null;
  /** Pezzo di un periodo che c'era già (diviso da un giorno cambiato), non un periodo scritto adesso. */
  pezzo: boolean;
};

/** Quello che salvaImportTimesheet scrive per le assenze, nella transazione delle ore. */
export type PianoAssenze = {
  /** Giorni cambiati (per il controllo dei mesi chiusi). */
  giorni: string[];
  /** Assenze che spariscono; il loro allegato si cancella dopo la transazione. */
  togli: { id: number; fileId: number | null }[];
  /** Assenze che restano con periodo, tipo o durata nuovi. */
  aggiorna: { id: number; tipo: NuovaAssenza['tipo']; dataInizio: string; dataFine: string; minutiPermesso: number | null }[];
  nuove: NuovaAssenza[];
};

/** Una cella di una riga di assenza che cambia (minuti prima e dopo). */
export type CambioAssenza = { voce: VoceAssenza; data: string; prima: number; dopo: number };

export type EsitoAssenzeGriglia = {
  errori: { voce: VoceAssenza; data: string; messaggio: string }[];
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

/** Tipi di assenza (tabella Assenza) che stanno nella riga di una voce. */
const TIPI_VOCE: Record<VoceAssenza, AssenzaTimesheet['tipo'][]> = { FERIE_PERMESSI: ['FERIE', 'PERMESSO'], MALATTIA: ['MALATTIA'], INFORTUNIO: ['INFORTUNIO'] };
/** Nome della voce nei messaggi («niente ferie né permessi», «niente malattia»…). */
const NOME_VOCE: Record<VoceAssenza, string> = { FERIE_PERMESSI: 'ferie e permessi', MALATTIA: 'malattia', INFORTUNIO: 'infortunio' };

/**
 * Piano delle assenze per le celle di UNA riga di assenza scritte nella griglia di un mese gestito da Copilota.
 * - `voce`: FERIE_PERMESSI (ore da contratto = ferie, meno = permesso), MALATTIA o INFORTUNIO (solo giornate intere:
 *   ore da contratto o 0, 12/12/2026 sera);
 * - `celle`: minuti per giorno come scritti (solo i giorni toccati dall'utente);
 * - `m`: il mese com'è oggi (giorni, ore da contratto, righe delle assenze);
 * - `esistenti`: assenze non rifiutate del dipendente che toccano il mese (con id, stato e allegato);
 * - `approvate`: assenze approvate del dipendente (DatiTimesheet.assenze, o quelle «dopo» della voce precedente), per
 *   `assenzeDopo`: si tolgono solo quelle della voce che toccano i giorni cambiati;
 * - `festivita`: festività per data (per non lasciare pezzi di periodo fatti solo di giorni festivi);
 * - `nota`: nota di HR delle assenze nuove (NOTA_TIMESHEET dalla griglia, NOTA_IMPORT_EXCEL dall'import);
 * - `occupato`: perché il giorno non può avere questa voce per colpa delle ALTRE righe come saranno dopo il salvataggio
 *   (es. ferie su un giorno di malattia), o null. Lo calcola pianoAssenzeTimesheet.
 */
export function pianoAssenzeGriglia(opz: {
  voce?: VoceAssenza;
  celle: { data: string; minuti: number }[];
  m: TimesheetMese;
  esistenti: AssenzaEsistente[];
  approvate: AssenzaTimesheet[];
  festivita: Map<string, string>;
  nota?: string;
  occupato?: (data: string) => string | null;
}): EsitoAssenzeGriglia {
  const { m } = opz;
  const voce = opz.voce ?? 'FERIE_PERMESSI';
  const sanitaria = voceSanitaria(voce);
  const tipiVoce = TIPI_VOCE[voce];
  const correnti = m.assenze.find((r) => r.voce === voce)?.minuti ?? {};
  // Senza `occupato` (chiamata per la sola riga Ferie e permessi) vale la malattia e l'infortunio di oggi.
  const occupato =
    opz.occupato ??
    ((data: string) => {
      const altra = (['MALATTIA', 'INFORTUNIO'] as const).find((v) => v !== voce && (m.assenze.find((r) => r.voce === v)?.minuti[data] ?? 0) > 0);
      return altra ? `risulta in ${NOME_VOCE[altra]} approvata` : null;
    });
  const giorni = new Map(m.giorni.map((g) => [g.data, g]));
  // ore da contratto di ogni giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026); null = contratto senza ore
  const massimoDi = (d: string) => minutiDelGiorno(m, d);
  const cambi = opz.celle.filter((c) => c.minuti !== (correnti[c.data] ?? 0)).map((c) => ({ voce, data: c.data, prima: correnti[c.data] ?? 0, dopo: c.minuti }));
  const vuoto: PianoAssenze = { giorni: [], togli: [], aggiorna: [], nuove: [] };
  const nome = NOME_VOCE[voce];
  const niente = sanitaria ? `niente ${nome}` : 'niente ferie né permessi';

  // 1. Controlli di ogni giorno cambiato.
  const errori: EsitoAssenzeGriglia['errori'] = [];
  for (const c of cambi) {
    const il = `Il ${formattaData(c.data)}`;
    const g = giorni.get(c.data);
    const errore = (messaggio: string) => errori.push({ voce, data: c.data, messaggio });
    const conflitto = c.dopo > 0 ? occupato(c.data) : null;
    const massimo = massimoDi(c.data);
    if (!g || !g.lavorativo) {
      const perche = g?.festivita ? `è festivo (${g.festivita})` : g?.fuoriRapporto ? 'è fuori dal rapporto di lavoro' : 'non è un giorno lavorativo';
      errore(`${il} ${perche}: ${niente}`);
    } else if (massimo == null) {
      errore(`Il contratto non ha ore settimanali: ${sanitaria ? `la ${voce === 'MALATTIA' ? 'malattia' : "l'infortunio"}` : 'ferie e permessi'} si scrivono nella pagina Assenze`);
    } else if (c.dopo > massimo) {
      errore(`${il} ${nome} arriva${sanitaria ? '' : 'no'} al massimo alle ore da contratto del giorno (${formattaOre(massimo)}): scritto ${formattaOre(c.dopo)}`);
    } else if (sanitaria && c.dopo > 0 && c.dopo < massimo) {
      // malattia e infortunio non hanno durata in ore: la giornata intera o niente (come nella pagina Assenze)
      errore(`${il}: ${voce === 'MALATTIA' ? 'la malattia' : "l'infortunio"} vale la giornata intera, scrivi ${formattaOre(massimo)} (le ore da contratto) o 0`);
    } else if (!sanitaria && c.dopo > 0 && c.dopo < massimo && c.dopo < MINUTI_PERMESSO_MINIMI) {
      errore(`${il}: un permesso dura almeno ${MINUTI_PERMESSO_MINIMI} minuti`);
    } else if (conflitto) {
      errore(`${il} ${conflitto}: ${niente}`);
    } else {
      const inAttesa = opz.esistenti.find((a) => a.stato === 'RICHIESTA' && copre(a, c.data));
      if (inAttesa) errore(`${il} c'è una richiesta di ${ETICHETTE_ASSENZA[inAttesa.tipo].toLowerCase()} in attesa: decidila prima nella pagina Assenze`);
    }
  }
  if (errori.length || !cambi.length || m.orario == null) return { errori, cambi, piano: vuoto, assenzeDopo: opz.approvate };

  // 2. Le assenze approvate della voce che toccano i giorni cambiati: si accorciano, si dividono, cambiano sul posto o
  //    spariscono. `daFare` sono i giorni con un valore > 0 ancora senza assenza.
  const cambiati = new Set(cambi.map((c) => c.data));
  const daFare = new Map(cambi.filter((c) => c.dopo > 0).map((c) => [c.data, c.dopo]));
  // le ore da contratto intere di quel giorno = un giorno di ferie, meno = un permesso
  const tipoDi = (minuti: number, data: string): NuovaAssenza['tipo'] => (sanitaria ? voce : minuti === massimoDi(data) ? 'FERIE' : 'PERMESSO');
  const lavorativo = (d: string) => !isFineSettimana(d) && !opz.festivita.has(d);
  const piano: PianoAssenze = { giorni: [...cambiati].sort(), togli: [], aggiorna: [], nuove: [] };
  for (const a of opz.esistenti) {
    if (a.stato !== 'APPROVATA' || !tipiVoce.includes(a.tipo)) continue;
    const toccati = [...cambiati].filter((d) => copre(a, d));
    if (!toccati.length) continue;
    if (a.dataInizio === a.dataFine) {
      // Un giorno solo: cambia tipo e durata sul posto (restano note, protocollo e allegato), se il giorno ha ancora un
      // valore e nessun'altra assenza l'ha già preso.
      const minuti = daFare.get(a.dataInizio);
      if (minuti) {
        piano.aggiorna.push({ id: a.id, tipo: tipoDi(minuti, a.dataInizio), dataInizio: a.dataInizio, dataFine: a.dataFine, minutiPermesso: tipoDi(minuti, a.dataInizio) === 'PERMESSO' ? minuti : null });
        daFare.delete(a.dataInizio);
      } else {
        piano.togli.push({ id: a.id, fileId: a.fileId });
      }
      continue;
    }
    // Periodo di più giorni (ferie, malattia o infortunio: un permesso è di un giorno): restano i pezzi con almeno un
    // giorno lavorativo. I pezzi dopo il primo sono assenze nuove con le stesse note e lo stesso protocollo.
    const pezzi = pezziSenza(a.dataInizio, a.dataFine, cambiati).filter(([da, al]) => intervalloDate(da, al).some(lavorativo));
    if (!pezzi.length) {
      piano.togli.push({ id: a.id, fileId: a.fileId });
      continue;
    }
    const tipo = a.tipo as NuovaAssenza['tipo'];
    piano.aggiorna.push({ id: a.id, tipo, dataInizio: pezzi[0][0], dataFine: pezzi[0][1], minutiPermesso: null });
    for (const [da, al] of pezzi.slice(1)) {
      piano.nuove.push({ tipo, dataInizio: da, dataFine: al, minutiPermesso: null, noteDipendente: a.noteDipendente, noteHr: a.noteHr, protocolloCertificato: a.protocolloCertificato, decisoDaId: a.decisoDaId, decisoIl: a.decisoIl, pezzo: true });
    }
  }

  // 3. Giorni con un valore ancora da creare: permessi uno per giorno; ferie, malattia e infortunio consecutivi in un
  //    periodo solo (fra un giorno e l'altro solo sabati, domeniche o festivi).
  const nuova = (tipo: NuovaAssenza['tipo'], da: string, al: string, minutiPermesso: number | null): NuovaAssenza => ({
    tipo,
    dataInizio: da,
    dataFine: al,
    minutiPermesso,
    noteDipendente: null,
    noteHr: opz.nota ?? NOTA_TIMESHEET,
    protocolloCertificato: null,
    decisoDaId: null,
    decisoIl: null,
    pezzo: false,
  });
  const interi: string[] = [];
  for (const [data, minuti] of [...daFare].sort(([x], [y]) => x.localeCompare(y))) {
    if (tipoDi(minuti, data) === 'PERMESSO') piano.nuove.push(nuova('PERMESSO', data, data, minuti));
    else interi.push(data);
  }
  const tipoIntero = sanitaria ? voce : 'FERIE';
  let periodo: [string, string] | null = null;
  for (const d of interi) {
    // fra la fine del periodo e questo giorno solo giorni non lavorativi → lo stesso periodo
    if (periodo && intervalloDate(aggiungiGiorni(periodo[1], 1), aggiungiGiorni(d, -1)).every((x) => !lavorativo(x))) {
      periodo[1] = d;
    } else {
      if (periodo) piano.nuove.push(nuova(tipoIntero, periodo[0], periodo[1], null));
      periodo = [d, d];
    }
  }
  if (periodo) piano.nuove.push(nuova(tipoIntero, periodo[0], periodo[1], null));

  // 4. Assenze approvate come saranno: quelle della voce che toccano i giorni cambiati si sostituiscono con i pezzi e le
  //    assenze nuove (DatiTimesheet.assenze non ha gli id: si riconoscono dal periodo, come nel database).
  const assenzeDopo: AssenzaTimesheet[] = [
    ...opz.approvate.filter((a) => !tipiVoce.includes(a.tipo) || ![...cambiati].some((d) => copre(a, d))),
    ...piano.aggiorna.map((x) => ({ tipo: x.tipo, dataInizio: x.dataInizio, dataFine: x.dataFine, minutiPermesso: x.minutiPermesso })),
    ...piano.nuove.map((x) => ({ tipo: x.tipo, dataInizio: x.dataInizio, dataFine: x.dataFine, minutiPermesso: x.minutiPermesso })),
  ];
  return { errori, cambi, piano, assenzeDopo };
}

/**
 * Piano delle assenze per tutte le righe di assenza scritte nella griglia o nel foglio (12/12/2026 sera): Ferie e
 * permessi, Malattia, Infortunio. Prima si guarda ogni giorno come sarà dopo il salvataggio in tutte e tre le righe
 * (un giorno ha al massimo una fra ferie/permesso, malattia e infortunio: si può spostare un giorno da malattia a
 * infortunio nello stesso salvataggio), poi ogni riga fa il suo piano (pianoAssenzeGriglia) e i piani si sommano.
 * Ogni riga tocca solo le assenze dei suoi tipi, quindi i piani non si pestano i piedi.
 */
export function pianoAssenzeTimesheet(opz: {
  celle: { voce: VoceAssenza; data: string; minuti: number }[];
  m: TimesheetMese;
  esistenti: AssenzaEsistente[];
  approvate: AssenzaTimesheet[];
  festivita: Map<string, string>;
  nota?: string;
}): EsitoAssenzeGriglia {
  const { m } = opz;
  // Minuti di ogni riga dopo il salvataggio: quelli di oggi con sopra le celle scritte.
  const dopo = new Map<VoceAssenza, Record<string, number>>(VOCI_ASSENZA.map((v) => [v, { ...(m.assenze.find((r) => r.voce === v)?.minuti ?? {}) }]));
  for (const c of opz.celle) dopo.get(c.voce)![c.data] = c.minuti;
  const occupatoPer = (voce: VoceAssenza) => (data: string) => {
    const altra = VOCI_ASSENZA.find((v) => v !== voce && (dopo.get(v)![data] ?? 0) > 0);
    if (!altra) return null;
    return altra === 'FERIE_PERMESSI' ? 'ha già ferie o un permesso (togli prima quelli)' : `risulta in ${NOME_VOCE[altra]}`;
  };
  const esito: EsitoAssenzeGriglia = { errori: [], cambi: [], piano: { giorni: [], togli: [], aggiorna: [], nuove: [] }, assenzeDopo: opz.approvate };
  for (const voce of VOCI_ASSENZA) {
    const celle = opz.celle.filter((c) => c.voce === voce);
    if (!celle.length) continue;
    const e = pianoAssenzeGriglia({ voce, celle, m, esistenti: opz.esistenti, approvate: esito.assenzeDopo, festivita: opz.festivita, nota: opz.nota, occupato: occupatoPer(voce) });
    esito.errori.push(...e.errori);
    esito.cambi.push(...e.cambi);
    esito.piano.giorni.push(...e.piano.giorni);
    esito.piano.togli.push(...e.piano.togli);
    esito.piano.aggiorna.push(...e.piano.aggiorna);
    esito.piano.nuove.push(...e.piano.nuove);
    esito.assenzeDopo = e.assenzeDopo;
  }
  esito.piano.giorni = [...new Set(esito.piano.giorni)].sort();
  if (esito.errori.length) return { ...esito, piano: { giorni: [], togli: [], aggiorna: [], nuove: [] }, assenzeDopo: opz.approvate };
  return esito;
}

/**
 * Malattia e infortunio che il piano cambia (12/12/2026 sera): servono la password di HR e, per i periodi nuovi, il
 * protocollo facoltativo. null se il piano non tocca malattia né infortunio. I pezzi di un periodo diviso non si
 * chiedono: tengono il protocollo di prima.
 */
export function confermaSanitarie(cambi: CambioAssenza[], piano: PianoAssenze | undefined): ConfermaSanitarie | null {
  const sanitari = cambi.filter((c): c is CambioAssenza & { voce: VoceSanitaria } => voceSanitaria(c.voce));
  if (!sanitari.length) return null;
  return {
    cambi: sanitari.map((c) => ({ voce: c.voce, data: c.data, prima: c.prima, dopo: c.dopo })),
    periodi: (piano?.nuove ?? [])
      .filter((n): n is NuovaAssenza & { tipo: VoceSanitaria } => voceSanitaria(n.tipo) && !n.pezzo)
      .map((n) => ({ chiave: chiavePeriodoSanitario(n.tipo, n.dataInizio), tipo: n.tipo, dataInizio: n.dataInizio, dataFine: n.dataFine })),
  };
}

/** Mette sui periodi nuovi di malattia e infortunio il protocollo scritto da HR nella finestra della password. */
export function applicaProtocolli(piano: PianoAssenze | undefined, protocolli: Record<string, string | null>) {
  for (const n of piano?.nuove ?? []) {
    if (!voceSanitaria(n.tipo) || n.pezzo) continue;
    const p = protocolli[chiavePeriodoSanitario(n.tipo, n.dataInizio)];
    if (p) n.protocolloCertificato = p;
  }
}
