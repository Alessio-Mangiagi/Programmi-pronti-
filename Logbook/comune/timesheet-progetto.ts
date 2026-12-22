// "><(((º> sabusabu <º)))><"
/**
 * Timesheet e costi di un PROGETTO (12/12/2026 sera, risposta 3 sulla stampa riassuntiva: «trasponi il lavoro che
 * abbiamo fatto per i dipendenti nei progetti per eseguire le medesime operazioni ma sui progetti»).
 *
 * È il timesheet del dipendente (comune/timesheet.ts) letto per colonna: per un progetto e un mese, una riga per
 * dipendente (assegnato al progetto, o con ore), con le ore sul progetto giorno per giorno, la tariffa del dipendente
 * su quel progetto e l'importo; sotto, il costo di ogni giorno col progressivo e i totali del mese. I numeri vengono
 * proprio dal timesheet di ogni dipendente (costruisciMese): la riga di un dipendente qui è la riga del progetto nel
 * suo timesheet, così costo del progetto e pagamenti dei dipendenti tornano sempre, anche nei mesi che un dipendente
 * ha inserito a mano (che qui si leggono ma non si scrivono: si cambiano dal suo timesheet).
 *
 * Per scrivere le ore dalla griglia del progetto (stesse regole della griglia del dipendente) ogni riga porta, per
 * ogni giorno:
 * - `massimi`: le ore che il dipendente può avere sul progetto quel giorno = la sua riga PRES (ore da contratto meno
 *   ferie, permessi e malattia) meno le ore sugli altri progetti, e non oltre le ore massime al giorno del progetto;
 * - `bloccati`: perché il giorno non si scrive (festivo, sabato, domenica, fuori dal rapporto di lavoro, progetto non
 *   aperto, ferie o malattia di tutto il giorno, giorno futuro, dipendente non assegnato, mese inserito a mano).
 * Il server ricontrolla tutto con le regole del calendario (servizi/timesheet-import.ts#analizzaOreGriglia).
 *
 * Funzioni pure: il server carica (servizi/timesheet-progetto.ts), l'interfaccia, l'Excel e la stampa riassuntiva
 * mostrano. chiudiMeseProgetto è lo stesso calcolo che l'interfaccia rifà dal vivo mentre si scrive.
 */
import { z } from 'zod';
import { formattaData, giornoSettimana, isFineSettimana } from './date';
import { RE_MESE } from './estratto-mese';
import {
  campiPeriodoTariffa,
  controllaGiorno,
  controllaPeriodiTariffe,
  controllaPeriodo,
  costruisciMese,
  ferieIntere,
  giorniDelMese,
  mesiAnno,
  minutiDelGiorno,
  minutiGiorno,
  PRIMO_ANNO_RIEPILOGO,
  tariffaRiga,
  type DatiTimesheet,
  type OrigineTariffa,
  type TimesheetMese,
} from './timesheet';

// ── Schemi (interfaccia e server) ───────────────────────────────────────────────────────

/**
 * Ore scritte nella griglia del timesheet del progetto (rotta PUT /api/timesheet-progetti/:id/ore): per dipendente e
 * giorno, i minuti che il dipendente deve avere sul progetto quel giorno (0 = togli le sue ore). Stesse regole della
 * griglia del dipendente (comune/timesheet.ts#schemaOreGriglia), che il server applica dipendente per dipendente.
 */
export const schemaOreProgetto = z
  .object({
    mese: z.string().regex(RE_MESE, 'Mese non valido (AAAA-MM)'),
    ore: z
      .array(z.object({ dipendenteId: z.number().int().positive('Dipendente non valido'), data: z.string(), minuti: minutiGiorno }))
      .max(1500, 'Troppe celle in una volta'),
  })
  .superRefine((p, ctx) => {
    const viste = new Set<string>();
    p.ore.forEach((o, i) => {
      controllaGiorno(p.mese, o.data, ctx, ['ore', i, 'data']);
      const chiave = `${o.dipendenteId}.${o.data}`;
      if (viste.has(chiave)) ctx.addIssue({ code: 'custom', path: ['ore', i], message: 'La stessa cella è scritta due volte' });
      viste.add(chiave);
    });
    if (!p.ore.length) ctx.addIssue({ code: 'custom', path: ['ore'], message: 'Nessuna ora da salvare' });
  });
export type OreProgetto = z.infer<typeof schemaOreProgetto>;

/** Un periodo di tariffa di un dipendente sul progetto. */
export const schemaTariffaDipendente = z
  .object({ dipendenteId: z.number({ error: 'Scegli il dipendente' }).int().positive('Scegli il dipendente'), ...campiPeriodoTariffa })
  .superRefine(controllaPeriodo);

/** Tutte le tariffe del progetto: per ogni dipendente niente sovrapposizioni e solo l'ultimo periodo aperto. */
export const schemaTariffeProgetto = z.object({
  tariffe: z
    .array(schemaTariffaDipendente)
    .max(500, 'Troppi periodi')
    .superRefine((tariffe, ctx) => controllaPeriodiTariffe(tariffe, (t) => t.dipendenteId, ctx)),
});

// ── Tipi ────────────────────────────────────────────────────────────────────────────────

export type ProgettoDelTimesheet = {
  id: number;
  codice: string;
  nome: string;
  cliente: string | null;
  stato: string;
  dataInizio: string;
  dataFine: string | null;
  /** Ore massime di un dipendente sul progetto in un giorno (minuti), o null. */
  maxMinutiGiorno: number | null;
  preventivoManodoperaCent: number | null;
  preventivoOre: number | null;
};

/** Un dipendente del progetto con i dati del suo timesheet (comune/timesheet.ts#DatiTimesheet). */
export type DipendenteDelProgetto = { id: number; matricola: string; nome: string; cognome: string; assegnato: boolean; dati: DatiTimesheet };

export type DatiTimesheetProgetto = {
  oggi: string;
  progetto: ProgettoDelTimesheet;
  /** Assegnati al progetto e chi ha ore sul progetto (in Copilota o nei mesi inseriti a mano). */
  dipendenti: DipendenteDelProgetto[];
  festivita: Map<string, string>;
};

/** Colonna di un giorno: lun-ven, più sabati e domeniche solo se qualcuno ha ore. */
export type GiornoProgetto = { data: string; giornoSettimana: number; festivita: string | null; lavorativo: boolean; aperto: boolean };

export type RigaDipendente = {
  dipendenteId: number;
  /** Matricola. */
  codice: string;
  /** «Cognome Nome». */
  descrizione: string;
  assegnato: boolean;
  /** Da dove vengono le ore nel timesheet del dipendente: ore di Copilota o mese inserito a mano. */
  origine: 'copilota' | 'storico';
  tariffaCent: number | null;
  origineTariffa: OrigineTariffa;
  /** Minuti per giorno (solo i giorni con ore). */
  minuti: Record<string, number>;
  totaleMinuti: number;
  importoCent: number | null;
  /** Giorni scrivibili con un limite: massimo di minuti sul progetto quel giorno. */
  massimi: Record<string, number>;
  /** Giorni che non si scrivono, col motivo (va nel title delle celle grigie). */
  bloccati: Record<string, string>;
  /**
   * Minuti di ferie e permessi del dipendente per giorno (12/12/2026 sera, «se ho inserito ore lavorate non devo poter
   * inserire ferie o permessi», risposta 2b): un giorno di ferie intero non prende ore (è fra i bloccati), un permesso
   * abbassa il massimo del giorno. Se il giorno è già fuori regola (ore oltre il massimo con ferie o permesso) la cella
   * si mostra in rosso.
   */
  ferie: Record<string, number>;
};

export type TotaliGiornoProgetto = { minuti: number; /** centesimi con i decimali */ importo: number; progressivo: number };

export type TotaliMeseProgetto = {
  minuti: number;
  importoCent: number;
  /** Dipendenti con ore nel mese. */
  dipendenti: number;
  costoMedioOrarioCent: number | null;
  /** Qualche riga con ore senza tariffa né paga: l'importo del mese non le conta. */
  importiIncompleti: boolean;
};

export type TimesheetMeseProgetto = {
  mese: string;
  giorni: GiornoProgetto[];
  righe: RigaDipendente[];
  perGiorno: Record<string, TotaliGiornoProgetto>;
  totali: TotaliMeseProgetto;
};

// ── Mese ────────────────────────────────────────────────────────────────────────────────

/** Timesheet del dipendente nel mese, calcolato una volta per richiesta (mese, anno e anni lo chiedono più volte). */
const memoria = new WeakMap<DatiTimesheet, Map<string, TimesheetMese>>();
function meseDi(dati: DatiTimesheet, mese: string): TimesheetMese {
  let m = memoria.get(dati);
  if (!m) memoria.set(dati, (m = new Map()));
  let t = m.get(mese);
  if (!t) m.set(mese, (t = costruisciMese(dati, mese)));
  return t;
}

const importo = (minuti: number, tariffaCent: number | null) => (tariffaCent == null ? null : Math.round((minuti * tariffaCent) / 60));

/** Una riga con i minuti nuovi (gli zeri spariscono): totale e importo rifatti. La usa anche l'interfaccia dal vivo. */
export function rigaDipendenteConMinuti(r: RigaDipendente, minuti: Record<string, number>): RigaDipendente {
  const pieni = Object.fromEntries(Object.entries(minuti).filter(([, x]) => x > 0));
  const totaleMinuti = Object.values(pieni).reduce((s, x) => s + x, 0);
  return { ...r, minuti: pieni, totaleMinuti, importoCent: importo(totaleMinuti, r.tariffaCent) };
}

/** Totali di ogni giorno (ore, costo, progressivo) e del mese dalle righe: lo stesso calcolo su server e interfaccia. */
export function chiudiMeseProgetto(base: Pick<TimesheetMeseProgetto, 'mese' | 'giorni'>, righe: RigaDipendente[]): TimesheetMeseProgetto {
  const perGiorno: Record<string, TotaliGiornoProgetto> = {};
  // conti in «minuti × centesimi» (interi), divisi per 60 solo alla fine: somme esatte (come comune/timesheet.ts)
  let cumulato = 0;
  for (const { data } of base.giorni) {
    const minuti = righe.reduce((s, r) => s + (r.minuti[data] ?? 0), 0);
    const delGiorno = righe.reduce((s, r) => s + (r.tariffaCent == null ? 0 : (r.minuti[data] ?? 0) * r.tariffaCent), 0);
    cumulato += delGiorno;
    perGiorno[data] = { minuti, importo: delGiorno / 60, progressivo: cumulato / 60 };
  }
  const minuti = righe.reduce((s, r) => s + r.totaleMinuti, 0);
  // 15/12/2026: totale del mese = importo esatto arrotondato una volta (non la somma delle righe già arrotondate),
  // così coincide col progressivo dell'ultimo giorno e con i totali che Excel ricalcola.
  const importoCent = Math.round(righe.reduce((s, r) => s + (r.tariffaCent == null ? 0 : r.totaleMinuti * r.tariffaCent), 0) / 60);
  return {
    ...base,
    righe,
    perGiorno,
    totali: {
      minuti,
      importoCent,
      dipendenti: righe.filter((r) => r.totaleMinuti > 0).length,
      costoMedioOrarioCent: minuti > 0 ? Math.round((importoCent * 60) / minuti) : null,
      importiIncompleti: righe.some((r) => r.totaleMinuti > 0 && r.tariffaCent == null),
    },
  };
}

const NOMI_GIORNO = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

/** Solo i giorni con minuti (> 0). */
const soloPositivi = (minuti: Record<string, number>) => Object.fromEntries(Object.entries(minuti).filter(([, x]) => x > 0));

/**
 * Il timesheet del progetto nel mese "AAAA-MM". Righe: dipendenti assegnati in rapporto nel mese, più chi ha ore sul
 * progetto nel mese; in ordine di cognome e nome.
 */
export function costruisciMeseProgetto(d: DatiTimesheetProgetto, mese: string): TimesheetMeseProgetto {
  const p = d.progetto;
  const date = giorniDelMese(mese);
  const primo = date[0];
  const ultimo = date[date.length - 1];
  const aperto = (data: string) => p.dataInizio <= data && (p.dataFine == null || data <= p.dataFine);
  const apertoNelMese = p.dataInizio <= ultimo && (p.dataFine == null || p.dataFine >= primo);

  const righe: RigaDipendente[] = [];
  for (const dip of d.dipendenti) {
    const m = meseDi(dip.dati, mese);
    const rigaProgetto = m.progetti.find((r) => r.progettoId === p.id);
    const inRapporto = dip.dati.dipendente.dataAssunzione <= ultimo && (dip.dati.dipendente.dataCessazione == null || dip.dati.dipendente.dataCessazione >= primo);
    // Riga vuota solo per chi è assegnato, in rapporto e col progetto aperto nel mese (come le righe vuote del
    // timesheet del dipendente); chi ha ore c'è sempre.
    if (!rigaProgetto?.totaleMinuti && !(dip.assegnato && inRapporto && apertoNelMese && m.origine === 'copilota')) continue;
    const minuti = rigaProgetto?.minuti ?? {};
    // Tariffa del dipendente sul progetto nel mese: quella della riga (anche scritta nel mese a mano) o, senza riga,
    // il periodo del progetto o il costo lordo, come nel suo timesheet.
    const tariffa = rigaProgetto ? { tariffaCent: rigaProgetto.tariffaCent, origineTariffa: rigaProgetto.origineTariffa } : tariffaRiga(dip.dati, mese, p.id, null);
    const nome = `${dip.cognome} ${dip.nome}`;

    const massimi: Record<string, number> = {};
    const bloccati: Record<string, string> = {};
    const malattia = m.assenze.find((r) => r.voce === 'MALATTIA')?.minuti ?? {};
    const infortunio = m.assenze.find((r) => r.voce === 'INFORTUNIO')?.minuti ?? {};
    const ferie = m.assenze.find((r) => r.voce === 'FERIE_PERMESSI')?.minuti ?? {};
    for (const g of m.giorni) {
      const data = g.data;
      // ore da contratto di questo giorno (ripartizione lunedì → venerdì, 14/12/2026); null = contratto senza ore
      const contratto = minutiDelGiorno(m, data);
      let motivo: string | null = null;
      if (m.origine === 'storico') motivo = `Mese inserito a mano nel timesheet di ${nome}: si cambia da lì`;
      else if (g.fuoriRapporto) motivo = 'Fuori dal rapporto di lavoro';
      else if (g.festivita) motivo = `${g.festivita}: non si scrivono ore`;
      else if (isFineSettimana(data)) motivo = `${NOMI_GIORNO[g.giornoSettimana]}: non si scrivono ore`;
      else if (!aperto(data)) motivo = `Il progetto non è aperto il ${formattaData(data)}`;
      else if (data > d.oggi) motivo = 'Giorno futuro';
      // giorno a 0 ore nella ripartizione (es. 32 = 8+8+8+8+0): niente ore da contratto, niente ore sui progetti
      else if (contratto === 0 && !minuti[data]) motivo = 'Giorno senza ore da contratto';
      else if (contratto && !m.presenze[data] && !minuti[data]) motivo = malattia[data] ? 'Malattia di tutto il giorno' : infortunio[data] ? 'Infortunio di tutto il giorno' : 'Ferie di tutto il giorno';
      // senza ore da contratto ogni ferie vale un giorno intero (regola del 12/12/2026 sera, comune/timesheet.ts#ferieIntere)
      else if (contratto == null && ferieIntere(ferie[data] ?? 0, null) && !minuti[data]) motivo = 'Ferie di tutto il giorno';
      else if (!dip.assegnato && !minuti[data]) motivo = `${nome} non è assegnato al progetto`;
      if (motivo) {
        bloccati[data] = motivo;
        continue;
      }
      // Massimo sul progetto: riga PRES meno gli altri progetti del giorno, e non oltre le ore massime del progetto.
      const altri = m.progetti.filter((r) => r.progettoId !== p.id).reduce((s, r) => s + (r.minuti[data] ?? 0), 0);
      let massimo: number | null = contratto != null ? Math.max(0, (m.presenze[data] ?? 0) - altri) : null;
      if (p.maxMinutiGiorno != null) massimo = massimo == null ? p.maxMinutiGiorno : Math.min(massimo, p.maxMinutiGiorno);
      if (massimo != null) massimi[data] = massimo;
    }
    righe.push(
      rigaDipendenteConMinuti(
        { dipendenteId: dip.id, codice: dip.matricola, descrizione: nome, assegnato: dip.assegnato, origine: m.origine, ...tariffa, minuti: {}, totaleMinuti: 0, importoCent: null, massimi, bloccati, ferie: soloPositivi(ferie) },
        minuti,
      ),
    );
  }
  righe.sort((a, b) => a.descrizione.localeCompare(b.descrizione, 'it') || a.codice.localeCompare(b.codice, 'it'));

  // Colonne: da lunedì a venerdì, più un sabato o una domenica solo se qualcuno ha ore (come il timesheet del dipendente).
  const giorni: GiornoProgetto[] = date
    .filter((data) => !isFineSettimana(data) || righe.some((r) => r.minuti[data]))
    .map((data) => {
      const festivita = d.festivita.get(data) ?? null;
      return { data, giornoSettimana: giornoSettimana(data), festivita, lavorativo: !isFineSettimana(data) && !festivita, aperto: aperto(data) };
    });
  return chiudiMeseProgetto({ mese, giorni }, righe);
}

// ── Anno e anni ─────────────────────────────────────────────────────────────────────────

/** Un dipendente nei riepiloghi di più periodi (mesi di un anno, o anni). */
export type VoceProgettoPeriodi = {
  dipendenteId: number;
  codice: string;
  descrizione: string;
  /** Tariffa del mese di oggi del dipendente sul progetto. */
  tariffaAttualeCent: number | null;
  minuti: number[];
  importi: number[];
  totaleMinuti: number;
  totaleImporto: number;
};

export type PeriodoProgetto = { periodo: string; minuti: number; importo: number; progressivo: number; dipendenti: number; costoMedioOrarioCent: number | null };

export type RiepilogoProgetto = {
  periodi: PeriodoProgetto[];
  voci: VoceProgettoPeriodi[];
  totale: { minuti: number; importo: number; costoMedioOrarioCent: number | null };
  /** Media sui periodi con un importo (come la «Media mensile» del foglio). */
  media: { minuti: number; importo: number };
};

function riepilogaProgetto(d: DatiTimesheetProgetto, gruppi: { periodo: string; mesi: string[] }[]): RiepilogoProgetto {
  const n = gruppi.length;
  const voci = new Map<number, VoceProgettoPeriodi>();
  const periodi: PeriodoProgetto[] = [];
  let progressivo = 0;
  gruppi.forEach((g, i) => {
    let minuti = 0;
    let imp = 0;
    const conOre = new Set<number>();
    for (const mese of g.mesi) {
      for (const dip of d.dipendenti) {
        const r = meseDi(dip.dati, mese).progetti.find((x) => x.progettoId === d.progetto.id);
        if (!r?.totaleMinuti) continue;
        let v = voci.get(dip.id);
        if (!v) {
          v = { dipendenteId: dip.id, codice: dip.matricola, descrizione: `${dip.cognome} ${dip.nome}`, tariffaAttualeCent: tariffaRiga(dip.dati, d.oggi.slice(0, 7), d.progetto.id, null).tariffaCent, minuti: Array(n).fill(0), importi: Array(n).fill(0), totaleMinuti: 0, totaleImporto: 0 };
          voci.set(dip.id, v);
        }
        v.minuti[i] += r.totaleMinuti;
        v.importi[i] += r.importoCent ?? 0;
        minuti += r.totaleMinuti;
        imp += r.importoCent ?? 0;
        conOre.add(dip.id);
      }
    }
    progressivo += imp;
    periodi.push({ periodo: g.periodo, minuti, importo: imp, progressivo, dipendenti: conOre.size, costoMedioOrarioCent: minuti > 0 ? Math.round((imp * 60) / minuti) : null });
  });
  const elenco = [...voci.values()]
    .map((v) => ({ ...v, totaleMinuti: v.minuti.reduce((s, x) => s + x, 0), totaleImporto: v.importi.reduce((s, x) => s + x, 0) }))
    .sort((a, b) => a.descrizione.localeCompare(b.descrizione, 'it'));
  return { periodi, voci: elenco, ...totaliEMediaProgetto(periodi) };
}

/** Colonne «Totale» e «Media» (sui periodi con un importo, come la «Media mensile» del foglio). */
function totaliEMediaProgetto(periodi: PeriodoProgetto[]): Pick<RiepilogoProgetto, 'totale' | 'media'> {
  const minuti = periodi.reduce((s, x) => s + x.minuti, 0);
  const imp = periodi.reduce((s, x) => s + x.importo, 0);
  const conImporto = periodi.filter((x) => x.importo > 0).length;
  return {
    totale: { minuti, importo: imp, costoMedioOrarioCent: minuti > 0 ? Math.round((imp * 60) / minuti) : null },
    media: { minuti: conImporto ? Math.round(minuti / conImporto) : 0, importo: conImporto ? Math.round(imp / conImporto) : 0 },
  };
}

/**
 * Lo stesso riepilogo del progetto con le sole colonne di `scelti` (selettore degli anni, 14/12/2026): totale,
 * media e progressivo rifatti sulle colonne rimaste; spariscono i dipendenti senza minuti in quelle colonne.
 */
export function scegliPeriodiProgetto(r: RiepilogoProgetto, scelti: Iterable<string>): RiepilogoProgetto {
  const tieni = new Set(scelti);
  const indici = r.periodi.flatMap((p, i) => (tieni.has(p.periodo) ? [i] : []));
  let progressivo = 0;
  const periodi = indici.map((i) => {
    progressivo += r.periodi[i].importo;
    return { ...r.periodi[i], progressivo };
  });
  const voci = r.voci
    .map((v) => {
      const minuti = indici.map((i) => v.minuti[i]);
      const importi = indici.map((i) => v.importi[i]);
      return { ...v, minuti, importi, totaleMinuti: minuti.reduce((s, x) => s + x, 0), totaleImporto: importi.reduce((s, x) => s + x, 0) };
    })
    .filter((v) => v.totaleMinuti > 0);
  return { periodi, voci, ...totaliEMediaProgetto(periodi) };
}

/** Andamento dei 12 mesi di un anno del progetto: una colonna per mese, una riga per dipendente. */
export function costruisciAnnoProgetto(d: DatiTimesheetProgetto, anno: number): RiepilogoProgetto {
  return riepilogaProgetto(d, mesiAnno(anno).map((m) => ({ periodo: m, mesi: [m] })));
}

/** Riepilogo di mesi qualsiasi del progetto, una colonna per mese (stampa riassuntiva di Esporta). */
export function costruisciMesiProgetto(d: DatiTimesheetProgetto, mesi: readonly string[]): RiepilogoProgetto {
  return riepilogaProgetto(d, mesi.map((m) => ({ periodo: m, mesi: [m] })));
}

/** Primo anno del progetto: inizio del progetto o prima ora di un suo dipendente sul progetto, mai prima del 2020. */
export function primoAnnoProgetto(d: DatiTimesheetProgetto): number {
  let primo = d.progetto.dataInizio < d.oggi ? d.progetto.dataInizio : d.oggi;
  for (const dip of d.dipendenti) {
    for (const f of dip.dati.fasce) if (f.progettoId === d.progetto.id && f.data < primo) primo = f.data;
    for (const [mese, righe] of dip.dati.storico) if (`${mese}-01` < primo && righe.some((r) => r.progettoId === d.progetto.id)) primo = `${mese}-01`;
  }
  return Math.max(2020, Number(primo.slice(0, 4)));
}

/**
 * Riepilogo per anno del progetto: una colonna per anno, dal 2020 a quello di oggi (14/12/2026, come costruisciAnni
 * del dipendente: gli anni senza dati segnano 0, quali vedere lo sceglie l'interfaccia). Prima di primoAnnoProgetto
 * il progetto non ha ore: quei gruppi restano senza mesi (tutto 0) invece di calcolare 12 mesi a vuoto.
 */
export function costruisciAnniProgetto(d: DatiTimesheetProgetto): RiepilogoProgetto {
  const primo = primoAnnoProgetto(d);
  const gruppi: { periodo: string; mesi: string[] }[] = [];
  for (let a = PRIMO_ANNO_RIEPILOGO; a <= Number(d.oggi.slice(0, 4)); a++) gruppi.push({ periodo: String(a), mesi: a < primo ? [] : mesiAnno(a) });
  return riepilogaProgetto(d, gruppi);
}
