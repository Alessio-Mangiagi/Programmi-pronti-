// "><(((º> sabusabu <º)))><"
/**
 * Timesheet e pagamenti di un dipendente (richiesta del 12/12/2026: «implementa per dipendente le informazioni
 * basandoti sul foglio excel che ti sto passando. Deve essere interconnesso alle informazioni di ogni
 * dipendente»). Il foglio dell'utente ha, per un collaboratore e un mese: ore di presenza da cartellino, ore
 * su ogni progetto con la sua tariffa, quadratura presenze − progetti = 0, assenze, importi giorno per giorno
 * col progressivo, sintesi del mese, andamento dei 12 mesi e riepilogo per anno.
 *
 * Qui gli stessi numeri, calcolati dai dati di Copilota (funzioni pure: il server carica, l'interfaccia e
 * l'Excel mostrano). Scelte dell'utente:
 * - tariffa per progetto a periodi da mese a mese (risposta 1b); senza tariffa nel mese vale il costo lordo
 *   del mese del dipendente (PagaOraria), senza neanche quella l'importo resta vuoto;
 * - le ore di presenza le scriveva HR (risposta 2, tabella PresenzaCartellino); dal 12/12/2026 sera («le ore nel
 *   riquadro Ore presenza (cartellino) sostituiscile con le ore giornaliere da contratto») la riga PRES sono le ore
 *   da contratto del giorno meno le assenze (costruisciMese), e il cartellino salvato prima non si usa più;
 * - assenze con i tipi di oggi (risposta 3b): «Ferie e permessi» (FERIE + PERMESSO) e «Malattia», con la
 *   regola degli estratti (ferie e malattia = ore del contratto nei giorni lavorativi, permesso = la sua
 *   durata, comune/estratto-mese.ts#minutiAssenzaGiorno), pagate al costo lordo del mese;
 * - i mesi passati si possono inserire a mano per costruire lo storico (risposta 1, tabella MeseStorico): in
 *   un mese inserito a mano le righe di progetti e assenze sono quelle scritte da HR, non le ore di Copilota.
 * - (12/12/2026 sera, «nei dipendenti malattie e infortuni devono poter essere inseriti dal timesheet ma alla chiusura
 *   chiedi la convalida con la password del hr che sta lavorando in quel momento», risposte 1c 2a 3a 4b) l'infortunio
 *   è un tipo di assenza a sé con la sua riga ASS-03 (ASS-02 resta la sola malattia); le due righe si scrivono nella
 *   griglia e nella maschera come giornate intere (ore da contratto o 0) e diventano assenze approvate solo dopo la
 *   password di chi salva (schemaConvalidaHr, server/auth/convalida.ts), con il protocollo del certificato facoltativo.
 *
 * Colonne dei giorni: da lunedì a venerdì (come estratti e griglie, Giorno 25); un sabato o una domenica
 * compaiono solo se hanno dati (ore di prima del Giorno 16), così i totali sono sempre la somma della griglia.
 * Minuti interi; importi in centesimi (quelli per giorno con i decimali, arrotondati solo a vista). Dal 15/12/2026 il
 * totale del mese è l'importo esatto arrotondato una volta sola (chiudiMese), così il progressivo dell'ultimo giorno
 * coincide davvero col totale e con i totali che Excel ricalcola.
 */
import { z } from 'zod';
import { schemaProtocollo } from './assenze';
import { DATA_MINIMA, dataIso, formattaData, giorniNelMese, giornoSettimana, isDataValida, isFineSettimana } from './date';
import { minutiAssenzaGiorno, RE_MESE } from './estratto-mese';
import { formattaOre } from './orari';
import { minutiContrattoGiorno, orarioSettimana } from './orario-contratto';
import { meseLeggibile, pagaDelMese, periodoLeggibile, RE_MESE_PAGA, type PagaPeriodo } from './paghe';
import { minutiMassimiGiorno } from './registrazioni';

// ── Tipi ────────────────────────────────────────────────────────────────────────────────

export type VoceRiga = 'PROGETTO' | 'FERIE_PERMESSI' | 'MALATTIA' | 'INFORTUNIO';
export const VOCI_ASSENZA = ['FERIE_PERMESSI', 'MALATTIA', 'INFORTUNIO'] as const;
export type VoceAssenza = (typeof VOCI_ASSENZA)[number];

/**
 * Codice e nome delle righe di assenza, come nel foglio dell'utente (ASS-01, ASS-02). ASS-03 «Infortunio» c'è dal
 * 12/12/2026 sera (risposta 4b): prima ASS-02 era «Malattia / infortunio».
 */
export const RIGHE_ASSENZA: Record<VoceAssenza, { codice: string; descrizione: string }> = {
  FERIE_PERMESSI: { codice: 'ASS-01', descrizione: 'Ferie e permessi (retribuiti)' },
  MALATTIA: { codice: 'ASS-02', descrizione: 'Malattia' },
  INFORTUNIO: { codice: 'ASS-03', descrizione: 'Infortunio' },
};

/** Malattia e infortunio: giornate intere, assenze approvate solo con la password di HR (righe ASS-02 e ASS-03). */
export type VoceSanitaria = 'MALATTIA' | 'INFORTUNIO';
export const voceSanitaria = (voce: string): voce is VoceSanitaria => voce === 'MALATTIA' || voce === 'INFORTUNIO';

/**
 * Chiave della cella di una riga di assenza nella griglia del timesheet: «F.<data>» Ferie e permessi, «M.<data>»
 * Malattia, «I.<data>» Infortunio (le celle dei progetti sono «P<id>.<data>»). Il server mette gli errori sotto
 * queste chiavi (campi della risposta 400) e l'interfaccia colora le celle in rosso.
 */
export const PREFISSI_ASSENZA: Record<VoceAssenza, string> = { FERIE_PERMESSI: 'F', MALATTIA: 'M', INFORTUNIO: 'I' };
export const chiaveCellaAssenza = (voce: VoceAssenza, data: string) => `${PREFISSI_ASSENZA[voce]}.${data}`;

/** Tariffa oraria di un dipendente su un progetto in un periodo (tabella TariffaProgetto). */
export type TariffaPeriodo = { progettoId: number; dalMese: string; alMese: string | null; tariffaCent: number };

/** Riga di un mese inserito a mano (MeseStorico.righe): minuti per giorno "AAAA-MM-GG". */
export type RigaStorico = {
  voce: VoceRiga;
  /** Progetto di Copilota, se la riga è uno di quelli; vuoto per un progetto che in Copilota non c'è. */
  progettoId: number | null;
  codice: string;
  descrizione: string;
  /** Tariffa scritta sulla riga (€/h in centesimi); vuota = quella del progetto nel mese, o il costo lordo. */
  tariffaCent: number | null;
  minuti: Record<string, number>;
};

export type ProgettoTimesheet = { id: number; codice: string; nome: string; dataInizio: string; dataFine: string | null };
export type AssenzaTimesheet = { tipo: 'FERIE' | 'PERMESSO' | 'MALATTIA' | 'INFORTUNIO'; dataInizio: string; dataFine: string; minutiPermesso: number | null };

/** Tutto quello che serve al calcolo, di un solo dipendente (lo carica server/servizi/timesheet.ts). */
export type DatiTimesheet = {
  /** Oggi (AAAA-MM-GG): fino a che anno arriva il riepilogo e quale tariffa è «attuale». */
  oggi: string;
  /** oreGiorni: ripartizione lunedì → venerdì della scheda (comune/orario-contratto.ts); assente o vuota = automatica. */
  dipendente: { oreSettimanali: number; oreGiorni?: string | null; dataAssunzione: string; dataCessazione: string | null };
  paghe: PagaPeriodo[];
  tariffe: TariffaPeriodo[];
  progetti: Map<number, ProgettoTimesheet>;
  /** Progetti assegnati: compaiono nei mesi in cui il progetto è aperto anche senza ore, come le righe del foglio. */
  assegnati: number[];
  /** Ore registrate in Copilota (già in minuti), tutte quelle del dipendente nel periodo caricato. */
  fasce: { data: string; progettoId: number; minuti: number }[];
  /** Solo assenze APPROVATE. */
  assenze: AssenzaTimesheet[];
  festivita: Map<string, string>;
  /**
   * Ore di presenza da cartellino per giorno (minuti), scritte da HR fino al 12/12/2026: restano nel database ma
   * il timesheet non le usa più (la riga PRES sono le ore da contratto, vedi costruisciMese).
   */
  presenze: Map<string, number>;
  /** Mesi inseriti a mano, per "AAAA-MM". */
  storico: Map<string, RigaStorico[]>;
};

export type OrigineTariffa = 'progetto' | 'riga' | 'paga' | null;

export type RigaMese = {
  /** Identità della voce fra mesi e anni: "P:<id>" progetto di Copilota, "S:<codice>|<nome>" progetto scritto a mano, o la voce di assenza. */
  chiave: string;
  voce: VoceRiga;
  progettoId: number | null;
  codice: string;
  descrizione: string;
  tariffaCent: number | null;
  /** Da dove viene la tariffa: periodo del progetto, riga scritta a mano, costo lordo del mese, nessuna. */
  origineTariffa: OrigineTariffa;
  /** Minuti per giorno (solo i giorni con ore). */
  minuti: Record<string, number>;
  totaleMinuti: number;
  /** Totale ore × tariffa; vuoto senza tariffa. */
  importoCent: number | null;
};

export type GiornoMese = { data: string; giornoSettimana: number; festivita: string | null; fuoriRapporto: boolean; lavorativo: boolean };

export type TotaliGiorno = {
  presenze: number;
  progetti: number;
  /** Presenze − ore sui progetti: a giornata in ordine fa 0. */
  quadratura: number;
  assenze: number;
  /** Ore sui progetti + assenze. */
  generale: number;
  /** Centesimi con i decimali (arrotondare a vista). */
  importo: number;
  progressivo: number;
};

export type TotaliMese = {
  presenze: number;
  progetti: number;
  quadratura: number;
  assenze: number;
  generale: number;
  importoProgetti: number;
  importoAssenze: number;
  importoTotale: number;
  /** Vero se qualche riga con ore non ha tariffa: i totali in euro non contano quelle ore. */
  importiIncompleti: boolean;
};

export type TimesheetMese = {
  mese: string;
  /** "copilota": righe dalle ore registrate e dalle assenze; "storico": mese inserito a mano. */
  origine: 'copilota' | 'storico';
  giorni: GiornoMese[];
  /** Riga PRES: ore da contratto del giorno meno le assenze (solo giorni lavorativi con ore > 0). */
  presenze: Record<string, number>;
  /**
   * Ore da contratto in minuti da lunedì a venerdì (14/12/2026, ripartizione della scheda, comune/orario-contratto.ts:
   * 40 → 480 ogni giorno, 30 scritto 5+5+6+7+7 → 300, 300, 360, 420, 420), o null se il contratto non ha ore. Le
   * ore di un giorno (minutiDelGiorno) sono il massimo di quel giorno lavorativo per progetti + assenze insieme.
   * Prima era un numero solo (minutiGiorno, ore settimanali ÷ 5).
   */
  orario: number[] | null;
  /**
   * Costo orario lordo del mese in centesimi, o null: la tariffa di riserva delle righe senza tariffa propria. Serve
   * all'interfaccia per rifare dal vivo gli importi del mese inserito a mano (chiudiMese).
   */
  pagaCent: number | null;
  progetti: RigaMese[];
  assenze: RigaMese[];
  perGiorno: Record<string, TotaliGiorno>;
  totali: TotaliMese;
  /** Minuti registrati in Copilota nel mese: in un mese inserito a mano non contano, ma l'interfaccia lo dice. */
  minutiCopilota: number;
};

// ── Tariffe ─────────────────────────────────────────────────────────────────────────────

/** Il periodo di tariffa del dipendente su un progetto che comprende il mese, se c'è. */
export function tariffaDelMese(tariffe: readonly TariffaPeriodo[], progettoId: number, mese: string): TariffaPeriodo | null {
  return tariffe.find((t) => t.progettoId === progettoId && t.dalMese <= mese && (t.alMese == null || mese <= t.alMese)) ?? null;
}

/**
 * Tariffa di una riga nel mese: quella scritta sulla riga, poi il periodo del progetto, poi il costo lordo del mese.
 * Esportata per l'import del timesheet: una tariffa del file uguale a quella che vale già non si «congela» sulla riga.
 */
export function tariffaRiga(dati: DatiTimesheet, mese: string, progettoId: number | null, scritta: number | null): { tariffaCent: number | null; origineTariffa: OrigineTariffa } {
  if (scritta != null) return { tariffaCent: scritta, origineTariffa: 'riga' };
  const t = progettoId != null ? tariffaDelMese(dati.tariffe, progettoId, mese) : null;
  if (t) return { tariffaCent: t.tariffaCent, origineTariffa: 'progetto' };
  const paga = pagaDelMese(dati.paghe, mese);
  return paga ? { tariffaCent: paga.lordoCent, origineTariffa: 'paga' } : { tariffaCent: null, origineTariffa: null };
}

const importo = (minuti: number, tariffaCent: number | null) => (tariffaCent == null ? null : Math.round((minuti * tariffaCent) / 60));

/** Chiave di una riga di progetto scritta a mano senza progetto di Copilota. */
const chiaveLibera = (codice: string, descrizione: string) => `S:${codice.trim().toUpperCase()}|${descrizione.trim().toLowerCase()}`;

// ── Mese ────────────────────────────────────────────────────────────────────────────────

/** Tutti i giorni "AAAA-MM-GG" del mese. */
export function giorniDelMese(mese: string): string[] {
  const [anno, m] = mese.split('-').map(Number);
  return Array.from({ length: giorniNelMese(anno, m) }, (_, i) => dataIso(anno, m, i + 1));
}

/** Righe di progetto e assenza dai dati di Copilota (ore registrate, assenze approvate). */
function righeCopilota(dati: DatiTimesheet, date: string[]): { progetti: Map<string, RigaStorico & { chiave: string }>; assenze: Record<VoceAssenza, Record<string, number>> } {
  const progetti = new Map<string, RigaStorico & { chiave: string }>();
  const primo = date[0];
  const ultimo = date[date.length - 1];
  const rigaProgetto = (id: number) => {
    const chiave = `P:${id}`;
    let r = progetti.get(chiave);
    if (!r) {
      const p = dati.progetti.get(id);
      r = { chiave, voce: 'PROGETTO', progettoId: id, codice: p?.codice ?? `#${id}`, descrizione: p?.nome ?? 'Progetto tolto', tariffaCent: null, minuti: {} };
      progetti.set(chiave, r);
    }
    return r;
  };
  // Progetti assegnati aperti nel mese: righe anche senza ore (le «righe vuote» del foglio).
  for (const id of dati.assegnati) {
    const p = dati.progetti.get(id);
    if (p && p.dataInizio <= ultimo && (p.dataFine == null || p.dataFine >= primo)) rigaProgetto(id);
  }
  for (const f of dati.fasce) {
    if (f.data < primo || f.data > ultimo) continue;
    const r = rigaProgetto(f.progettoId);
    r.minuti[f.data] = (r.minuti[f.data] ?? 0) + f.minuti;
  }

  const assenze: Record<VoceAssenza, Record<string, number>> = { FERIE_PERMESSI: {}, MALATTIA: {}, INFORTUNIO: {} };
  // Ore da contratto del giorno dalla ripartizione lunedì → venerdì (14/12/2026): ferie e malattia valgono quelle.
  const orario = orarioSettimana(dati.dipendente);
  for (const data of date) {
    const fuoriRapporto = data < dati.dipendente.dataAssunzione || (dati.dipendente.dataCessazione != null && data > dati.dipendente.dataCessazione);
    const lavorativo = !fuoriRapporto && !isFineSettimana(data) && !dati.festivita.has(data);
    const minutiContratto = minutiContrattoGiorno(orario, data) ?? 0;
    for (const a of dati.assenze) {
      if (a.dataInizio > data || data > a.dataFine) continue;
      const minuti = minutiAssenzaGiorno(a.tipo, a.minutiPermesso, lavorativo, minutiContratto);
      if (!minuti) continue;
      // malattia e infortunio hanno ognuno la sua riga; ferie e permessi stanno insieme in ASS-01
      const voce: VoceAssenza = voceSanitaria(a.tipo) ? a.tipo : 'FERIE_PERMESSI';
      assenze[voce][data] = (assenze[voce][data] ?? 0) + minuti;
    }
  }
  return { progetti, assenze };
}

/**
 * Il timesheet di un mese "AAAA-MM": righe, totali per giorno (quadratura, importo, progressivo) e del mese.
 * Se il mese è stato inserito a mano (dati.storico) valgono le sue righe; altrimenti le ore di Copilota.
 */
export function costruisciMese(dati: DatiTimesheet, mese: string): TimesheetMese {
  const date = giorniDelMese(mese);
  const storico = dati.storico.get(mese);
  const minutiCopilota = dati.fasce.reduce((s, f) => (f.data.startsWith(mese) ? s + f.minuti : s), 0);

  // Righe grezze (minuti per giorno) dalla fonte del mese.
  let grezzeProgetti: (RigaStorico & { chiave: string })[];
  let grezzeAssenze: Record<VoceAssenza, { minuti: Record<string, number>; tariffaCent: number | null }>;
  if (storico) {
    grezzeProgetti = storico
      .filter((r) => r.voce === 'PROGETTO')
      .map((r) => {
        const p = r.progettoId != null ? dati.progetti.get(r.progettoId) : undefined;
        return {
          ...r,
          chiave: r.progettoId != null ? `P:${r.progettoId}` : chiaveLibera(r.codice, r.descrizione),
          // un progetto di Copilota si mostra col codice e il nome di oggi
          codice: p?.codice ?? r.codice,
          descrizione: p?.nome ?? r.descrizione,
        };
      });
    const riga = (voce: VoceAssenza) => storico.find((r) => r.voce === voce);
    grezzeAssenze = Object.fromEntries(VOCI_ASSENZA.map((v) => [v, { minuti: riga(v)?.minuti ?? {}, tariffaCent: riga(v)?.tariffaCent ?? null }])) as typeof grezzeAssenze;
  } else {
    const { progetti, assenze } = righeCopilota(dati, date);
    grezzeProgetti = [...progetti.values()];
    grezzeAssenze = Object.fromEntries(VOCI_ASSENZA.map((v) => [v, { minuti: assenze[v], tariffaCent: null }])) as typeof grezzeAssenze;
  }

  const finisci = (r: Omit<RigaMese, 'totaleMinuti' | 'importoCent' | 'tariffaCent' | 'origineTariffa'>, scritta: number | null): RigaMese =>
    rigaConMinuti({ ...r, ...tariffaRiga(dati, mese, r.progettoId, scritta) }, Object.fromEntries(Object.entries(r.minuti).filter(([d]) => d.startsWith(mese))));
  const progetti = grezzeProgetti
    .map((r) => finisci({ chiave: r.chiave, voce: 'PROGETTO', progettoId: r.progettoId, codice: r.codice, descrizione: r.descrizione, minuti: r.minuti }, r.tariffaCent))
    .sort((a, b) => a.codice.localeCompare(b.codice, 'it') || a.descrizione.localeCompare(b.descrizione, 'it'));
  const assenze = VOCI_ASSENZA.map((voce) =>
    // le assenze non hanno tariffa di progetto: quella scritta sulla riga o il costo lordo del mese
    finisci({ chiave: voce, voce, progettoId: null, ...RIGHE_ASSENZA[voce], minuti: grezzeAssenze[voce].minuti }, grezzeAssenze[voce].tariffaCent),
  );

  // Colonne: lunedì-venerdì, più un sabato o una domenica solo se hanno ore (la riga PRES lì non c'è mai).
  const conDati = (d: string) => [...progetti, ...assenze].some((r) => r.minuti[d] != null);
  const giorni: GiornoMese[] = date
    .filter((d) => !isFineSettimana(d) || conDati(d))
    .map((data) => {
      const festivita = dati.festivita.get(data) ?? null;
      const fuoriRapporto = data < dati.dipendente.dataAssunzione || (dati.dipendente.dataCessazione != null && data > dati.dipendente.dataCessazione);
      return { data, giornoSettimana: giornoSettimana(data), festivita, fuoriRapporto, lavorativo: !fuoriRapporto && !isFineSettimana(data) && !festivita };
    });

  const base: BaseMese = {
    mese,
    origine: storico ? 'storico' : 'copilota',
    giorni,
    orario: orarioSettimana(dati.dipendente),
    pagaCent: pagaDelMese(dati.paghe, mese)?.lordoCent ?? null,
    minutiCopilota,
  };
  return chiudiMese(base, progetti, assenze);
}

/** La parte del mese che non dipende dalle ore scritte: colonne dei giorni, ore da contratto, paga, ore di Copilota. */
export type BaseMese = Pick<TimesheetMese, 'mese' | 'origine' | 'giorni' | 'orario' | 'pagaCent' | 'minutiCopilota'>;

/**
 * Ore da contratto di un giorno del mese, in minuti (14/12/2026): quelle del suo giorno della settimana nella
 * ripartizione (0 sabato e domenica), o null se il contratto non ha ore. Server, interfaccia ed Excel la usano al
 * posto del vecchio numero unico `minutiGiorno`: è il massimo di progetti + assenze di quel giorno e il valore di
 * un giorno di ferie o di malattia.
 */
export const minutiDelGiorno = (m: Pick<TimesheetMese, 'orario'>, data: string): number | null => minutiContrattoGiorno(m.orario, data);

/**
 * Una riga con i minuti per giorno nuovi (gli zeri spariscono): totale e importo rifatti con la tariffa della riga.
 * La usa costruisciMese e l'interfaccia, che rifà le righe con le ore scritte e non ancora salvate.
 */
export function rigaConMinuti<R extends Omit<RigaMese, 'minuti' | 'totaleMinuti' | 'importoCent'>>(r: R, minuti: Record<string, number>): R & Pick<RigaMese, 'minuti' | 'totaleMinuti' | 'importoCent'> {
  const pieni = Object.fromEntries(Object.entries(minuti).filter(([, m]) => m > 0));
  const totaleMinuti = Object.values(pieni).reduce((s, m) => s + m, 0);
  return { ...r, minuti: pieni, totaleMinuti, importoCent: importo(totaleMinuti, r.tariffaCent) };
}

/**
 * Chiude un mese dalle sue righe: riga PRES, totali di ogni giorno (quadratura, importo, progressivo) e del mese.
 * Un solo calcolo per server e interfaccia (12/12/2026 sera, «Pagamento del mese, giorno per giorno si deve
 * aggiornare in automatico all'inserimento delle ore»): la griglia di TimesheetDipendente.tsx la richiama a ogni
 * cella scritta con le righe rifatte (rigaConMinuti), così importi e indicatori sono quelli che il server salverà.
 *
 * Riga PRES (12/12/2026 sera, «le ore nel riquadro Ore presenza (cartellino) sostituiscile con le ore giornaliere
 * da contratto»): non più il cartellino scritto da HR ma le ore del contratto del giorno (dal 14/12/2026 quelle del
 * suo giorno della settimana nella ripartizione, minutiDelGiorno, lo stesso numero del tetto giornaliero di
 * comune/registrazioni.ts) nei giorni lavorativi, meno ferie, permessi e
 * malattia di quel giorno: le ore da mettere sui progetti, che sono anche il massimo che i progetti possono avere
 * quel giorno. Così la quadratura PRES − progetti a giornata in ordine fa 0 anche con un'assenza, e le formule
 * degli Excel (SUBTOT = PRES − TOT-PRJ) restano le stesse. Fine settimana, festivi e giorni fuori rapporto: niente.
 */
export function chiudiMese(base: BaseMese, progetti: RigaMese[], assenze: RigaMese[]): TimesheetMese {
  const minutiAssenze = (d: string) => assenze.reduce((s, r) => s + (r.minuti[d] ?? 0), 0);
  const presenze: Record<string, number> = {};
  for (const g of base.giorni) {
    const contratto = minutiDelGiorno(base, g.data);
    if (!contratto || !g.lavorativo) continue;
    const daContratto = contratto - minutiAssenze(g.data);
    if (daContratto > 0) presenze[g.data] = daContratto;
  }

  // Importo di un giorno con i decimali: minuti × tariffa di ogni riga. I conti si tengono in «minuti × centesimi»
  // (numeri interi) e si dividono per 60 solo alla fine, così le somme sono esatte.
  const minutiPerCent = (righe: RigaMese[], d: string) => righe.reduce((s, r) => s + (r.tariffaCent == null ? 0 : (r.minuti[d] ?? 0) * r.tariffaCent), 0);
  const perGiorno: Record<string, TotaliGiorno> = {};
  let cumulato = 0;
  for (const { data } of base.giorni) {
    const pres = presenze[data] ?? 0;
    const prj = progetti.reduce((s, r) => s + (r.minuti[data] ?? 0), 0);
    const ass = minutiAssenze(data);
    const delGiorno = minutiPerCent(progetti, data) + minutiPerCent(assenze, data);
    cumulato += delGiorno;
    perGiorno[data] = { presenze: pres, progetti: prj, quadratura: pres - prj, assenze: ass, generale: prj + ass, importo: delGiorno / 60, progressivo: cumulato / 60 };
  }

  const somma = (righe: RigaMese[], f: (r: RigaMese) => number) => righe.reduce((s, r) => s + f(r), 0);
  const totPres = Object.values(presenze).reduce((s, m) => s + m, 0);
  const totPrj = somma(progetti, (r) => r.totaleMinuti);
  const totAss = somma(assenze, (r) => r.totaleMinuti);
  // Totali del mese (15/12/2026): l'importo esatto (ore × tariffa di tutte le righe) arrotondato UNA volta, come fa
  // Excel con le sue formule. Prima era la somma delle righe già arrotondate al centesimo, e il totale del mese
  // poteva differire di un centesimo dal progressivo dell'ultimo giorno e dai totali ricalcolati dall'Excel.
  // Ogni riga mostra ancora il suo importo arrotondato: la somma delle righe a vista può scostarsi di un centesimo
  // dal totale, come in qualunque foglio di calcolo.
  const esatto = (righe: RigaMese[]) => somma(righe, (r) => (r.tariffaCent == null ? 0 : r.totaleMinuti * r.tariffaCent));
  const impPrj = Math.round(esatto(progetti) / 60);
  const impAss = Math.round(esatto(assenze) / 60);
  const impTotale = Math.round((esatto(progetti) + esatto(assenze)) / 60);
  return {
    ...base,
    presenze,
    progetti,
    assenze,
    perGiorno,
    totali: {
      presenze: totPres,
      progetti: totPrj,
      quadratura: totPres - totPrj,
      assenze: totAss,
      generale: totPrj + totAss,
      importoProgetti: impPrj,
      importoAssenze: impAss,
      importoTotale: impTotale,
      importiIncompleti: [...progetti, ...assenze].some((r) => r.totaleMinuti > 0 && r.tariffaCent == null),
    },
  };
}

/**
 * Quota di un giorno sul pagamento del mese, in percentuale da 0 a 100 (14/12/2026, richiesta: «nella schermata
 * Pagamento del mese, giorno per giorno, la percentuale sul totale mensile»). Importi in centesimi, anche con i
 * decimali, come `TotaliGiorno.importo` e `TotaliMese.importoTotale`.
 *
 * null (cella vuota) se il mese non ha importi, o se il giorno non ha importo una volta arrotondato al centesimo:
 * così la riga delle percentuali ha le celle vuote negli stessi giorni della riga degli euro. Le percentuali non
 * vengono arrotondate qui: la somma esatta fa 100, quella delle cifre mostrate può scostarsi di qualche decimo.
 */
export function quotaDelMese(importoGiorno: number, importoMese: number): number | null {
  if (!(importoMese > 0) || Math.round(importoGiorno) === 0) return null;
  return (importoGiorno / importoMese) * 100;
}

// ── Anno e anni ─────────────────────────────────────────────────────────────────────────

/** Una voce (progetto o assenza) nei riepiloghi di più mesi o anni. */
export type VocePeriodi = {
  chiave: string;
  voce: VoceRiga;
  codice: string;
  descrizione: string;
  /** Tariffa del mese di oggi (colonna «Tariffa attuale» del foglio); vuota se non c'è. */
  tariffaAttualeCent: number | null;
  /** Un valore per colonna (mese o anno). */
  minuti: number[];
  importi: number[];
  totaleMinuti: number;
  totaleImporto: number;
};

/** Totali di una colonna (mese o anno). */
export type TotaliPeriodo = {
  /** "AAAA-MM" per i mesi, "AAAA" per gli anni. */
  periodo: string;
  /** Per i mesi: da dove vengono i numeri ("vuoto" = nessun dato). */
  origine?: 'copilota' | 'storico' | 'vuoto';
  /**
   * Il periodo ha dati: almeno un mese inserito a mano o con ore (progetti o assenze). Serve al selettore degli anni
   * del riepilogo per anno (14/12/2026): all'apertura si vedono gli anni con dati, gli altri segnano 0.
   */
  conDati: boolean;
  presenze: number;
  progetti: number;
  quadratura: number;
  assenze: number;
  importoProgetti: number;
  importoAssenze: number;
  importoTotale: number;
  progressivo: number;
  /** Importo dei progetti / ore dei progetti (centesimi all'ora), vuoto senza ore. */
  costoMedioOrarioCent: number | null;
};

export type RiepilogoPeriodi = {
  periodi: TotaliPeriodo[];
  voci: VocePeriodi[];
  totale: Omit<TotaliPeriodo, 'periodo' | 'origine' | 'conDati' | 'progressivo'>;
  /** Media sui periodi con un importo (come la colonna «Media mensile» del foglio: CONTA.SE > 0). */
  media: Omit<TotaliPeriodo, 'periodo' | 'origine' | 'conDati' | 'progressivo' | 'costoMedioOrarioCent'>;
};

/** Mesi "AAAA-MM" di un anno. */
export const mesiAnno = (anno: number) => Array.from({ length: 12 }, (_, i) => `${anno}-${String(i + 1).padStart(2, '0')}`);

/** Tariffa «attuale» di una voce: quella del mese di oggi (o l'ultima scritta a mano per un progetto senza id). */
function tariffaAttuale(dati: DatiTimesheet, r: Pick<RigaMese, 'voce' | 'progettoId'>, ultimaScritta: number | null): number | null {
  const meseOggi = dati.oggi.slice(0, 7);
  if (r.voce === 'PROGETTO' && r.progettoId == null) return ultimaScritta;
  return tariffaRiga(dati, meseOggi, r.voce === 'PROGETTO' ? r.progettoId : null, null).tariffaCent;
}

/**
 * Riepilogo di più periodi (mesi di un anno, o anni): una colonna per periodo, ognuna somma dei mesi che
 * contiene. Le voci sono quelle con almeno un minuto in un periodo, più le due assenze sempre.
 */
function riepiloga(dati: DatiTimesheet, gruppi: { periodo: string; mesi: TimesheetMese[] }[]): RiepilogoPeriodi {
  const voci = new Map<string, VocePeriodi & { progettoId: number | null; ultimaTariffa: number | null }>();
  const n = gruppi.length;
  gruppi.forEach((g, i) => {
    for (const m of g.mesi) {
      for (const r of [...m.progetti, ...m.assenze]) {
        if (r.voce === 'PROGETTO' && r.totaleMinuti === 0) continue;
        let v = voci.get(r.chiave);
        if (!v) {
          v = { chiave: r.chiave, voce: r.voce, codice: r.codice, descrizione: r.descrizione, progettoId: r.progettoId, tariffaAttualeCent: null, ultimaTariffa: null, minuti: Array(n).fill(0), importi: Array(n).fill(0), totaleMinuti: 0, totaleImporto: 0 };
          voci.set(r.chiave, v);
        }
        v.minuti[i] += r.totaleMinuti;
        v.importi[i] += r.importoCent ?? 0;
        if (r.origineTariffa === 'riga') v.ultimaTariffa = r.tariffaCent;
      }
    }
  });
  for (const voce of VOCI_ASSENZA) {
    if (!voci.has(voce)) voci.set(voce, { chiave: voce, voce, ...RIGHE_ASSENZA[voce], progettoId: null, tariffaAttualeCent: null, ultimaTariffa: null, minuti: Array(n).fill(0), importi: Array(n).fill(0), totaleMinuti: 0, totaleImporto: 0 });
  }
  const elenco = [...voci.values()]
    .map(({ progettoId, ultimaTariffa, ...v }) => ({
      ...v,
      tariffaAttualeCent: tariffaAttuale(dati, { voce: v.voce, progettoId }, ultimaTariffa),
      totaleMinuti: v.minuti.reduce((s, x) => s + x, 0),
      totaleImporto: v.importi.reduce((s, x) => s + x, 0),
    }))
    // progetti per codice, poi le assenze nell'ordine del foglio
    .sort((a, b) => (a.voce === 'PROGETTO' ? 0 : 1) - (b.voce === 'PROGETTO' ? 0 : 1) || (a.voce === 'PROGETTO' ? a.codice.localeCompare(b.codice, 'it') : VOCI_ASSENZA.indexOf(a.voce as VoceAssenza) - VOCI_ASSENZA.indexOf(b.voce as VoceAssenza)));

  let progressivo = 0;
  // Un mese «ha dati» se è inserito a mano o ha ore (progetti o assenze). Dal 12/12/2026 sera la riga PRES sono le
  // ore da contratto e c'è in ogni mese del rapporto, anche futuro o vuoto: nei riepiloghi conta solo nei mesi con
  // dati, se no un anno mostrerebbe da allocare anche i mesi che non ci sono ancora o che non sono stati inseriti.
  const conDati = (m: TimesheetMese) => m.origine === 'storico' || m.totali.generale > 0;
  const periodi: TotaliPeriodo[] = gruppi.map((g) => {
    const s = (f: (t: TotaliMese) => number) => g.mesi.reduce((x, m) => x + f(m.totali), 0);
    const sConDati = (f: (t: TotaliMese) => number) => g.mesi.reduce((x, m) => x + (conDati(m) ? f(m.totali) : 0), 0);
    const importoTotale = s((t) => t.importoTotale);
    progressivo += importoTotale;
    const progetti = s((t) => t.progetti);
    const importoProgetti = s((t) => t.importoProgetti);
    const presenze = sConDati((t) => t.presenze);
    return {
      periodo: g.periodo,
      ...(g.mesi.length === 1 ? { origine: conDati(g.mesi[0]) ? g.mesi[0].origine : ('vuoto' as const) } : {}),
      conDati: g.mesi.some(conDati),
      presenze,
      progetti,
      quadratura: presenze - progetti,
      assenze: s((t) => t.assenze),
      importoProgetti,
      importoAssenze: s((t) => t.importoAssenze),
      importoTotale,
      progressivo,
      costoMedioOrarioCent: progetti > 0 ? Math.round((importoProgetti * 60) / progetti) : null,
    };
  });
  return { periodi, voci: elenco, ...totaliEMedia(periodi) };
}

/**
 * Colonne «Totale» e «Media» di un riepilogo: somme dei periodi, costo medio orario dei progetti e media sui periodi
 * con un importo (come la colonna «Media mensile» del foglio: CONTA.SE > 0). La usano riepiloga e scegliPeriodi.
 */
function totaliEMedia(periodi: TotaliPeriodo[]): Pick<RiepilogoPeriodi, 'totale' | 'media'> {
  const tot = (f: (t: TotaliPeriodo) => number) => periodi.reduce((x, p) => x + f(p), 0);
  const totale = {
    presenze: tot((p) => p.presenze),
    progetti: tot((p) => p.progetti),
    quadratura: tot((p) => p.quadratura),
    assenze: tot((p) => p.assenze),
    importoProgetti: tot((p) => p.importoProgetti),
    importoAssenze: tot((p) => p.importoAssenze),
    importoTotale: tot((p) => p.importoTotale),
    costoMedioOrarioCent: null as number | null,
  };
  totale.costoMedioOrarioCent = totale.progetti > 0 ? Math.round((totale.importoProgetti * 60) / totale.progetti) : null;
  // Media come nel foglio: sui periodi con un importo totale maggiore di zero.
  const conImporto = periodi.filter((p) => p.importoTotale > 0).length;
  const media = (x: number) => (conImporto ? Math.round(x / conImporto) : 0);
  return {
    totale,
    media: {
      presenze: media(totale.presenze),
      progetti: media(totale.progetti),
      quadratura: media(totale.quadratura),
      assenze: media(totale.assenze),
      importoProgetti: media(totale.importoProgetti),
      importoAssenze: media(totale.importoAssenze),
      importoTotale: media(totale.importoTotale),
    },
  };
}

/** Andamento dei 12 mesi di un anno (foglio «Andamento mensile»): una colonna per mese. */
export function costruisciAnno(dati: DatiTimesheet, anno: number): RiepilogoPeriodi {
  return riepiloga(dati, mesiAnno(anno).map((mese) => ({ periodo: mese, mesi: [costruisciMese(dati, mese)] })));
}

/**
 * Riepilogo di mesi qualsiasi, una colonna per mese (12/12/2026 sera, stampa riassuntiva di Esporta: il periodo
 * scelto nei filtri, anche a cavallo di due anni). `mesi` "AAAA-MM" in ordine.
 */
export function costruisciMesi(dati: DatiTimesheet, mesi: readonly string[]): RiepilogoPeriodi {
  return riepiloga(dati, mesi.map((mese) => ({ periodo: mese, mesi: [costruisciMese(dati, mese)] })));
}

/**
 * Primo anno con dati del dipendente: ore registrate, mesi inseriti a mano, assenze (il cartellino non conta più
 * dal 12/12/2026 sera: la riga PRES sono le ore da contratto). Senza dati l'anno di oggi. Mai prima del 2020
 * (prima data ammessa in Copilota). Prima di quest'anno il riepilogo per anno è tutto 0 (costruisciAnni).
 */
export function primoAnno(dati: DatiTimesheet): number {
  const date = [...dati.fasce.map((f) => f.data), ...[...dati.storico.keys()].map((m) => `${m}-01`), ...dati.assenze.map((a) => a.dataInizio)];
  const primo = date.reduce((min, d) => (d < min ? d : min), dati.oggi);
  return Math.max(2020, Number(primo.slice(0, 4)));
}

/** Primo anno dei riepiloghi per anno: quello di DATA_MINIMA, la prima data che si può inserire in Copilota. */
export const PRIMO_ANNO_RIEPILOGO = Number(DATA_MINIMA.slice(0, 4));

/**
 * Riepilogo per anno (foglio «Riepilogo annuale»): una colonna per anno, dal 2020 a quello di oggi. Dal 14/12/2026
 * (richiesta «sul riepilogo per anno devo poter vedere anche gli anni passati segnati come 0 e poter decidere quali
 * anni vedere», risposte 1a 2a 4a) ci sono anche gli anni prima del primo con dati, a 0; quali vedere lo sceglie
 * l'interfaccia (scegliPeriodi), l'Excel li ha tutti. Gli anni prima di primoAnno non hanno dati per costruzione:
 * si saltano i loro mesi (gruppo vuoto = tutto 0) invece di calcolarne 12 a vuoto.
 */
export function costruisciAnni(dati: DatiTimesheet): RiepilogoPeriodi {
  const ultimo = Number(dati.oggi.slice(0, 4));
  const primo = primoAnno(dati);
  const gruppi: { periodo: string; mesi: TimesheetMese[] }[] = [];
  for (let a = PRIMO_ANNO_RIEPILOGO; a <= ultimo; a++) gruppi.push({ periodo: String(a), mesi: a < primo ? [] : mesiAnno(a).map((m) => costruisciMese(dati, m)) });
  return riepiloga(dati, gruppi);
}

/**
 * Lo stesso riepilogo con le sole colonne di `scelti` (es. gli anni accesi nel selettore del riepilogo per anno).
 * Totale, media e progressivo si rifanno sulle colonne rimaste, così l'ultimo progressivo coincide col totale;
 * spariscono i progetti senza minuti nelle colonne scelte (come in riepiloga), le assenze restano sempre.
 */
export function scegliPeriodi(r: RiepilogoPeriodi, scelti: Iterable<string>): RiepilogoPeriodi {
  const tieni = new Set(scelti);
  const indici = r.periodi.flatMap((p, i) => (tieni.has(p.periodo) ? [i] : []));
  let progressivo = 0;
  const periodi = indici.map((i) => {
    progressivo += r.periodi[i].importoTotale;
    return { ...r.periodi[i], progressivo };
  });
  const voci = r.voci
    .map((v) => {
      const minuti = indici.map((i) => v.minuti[i]);
      const importi = indici.map((i) => v.importi[i]);
      return { ...v, minuti, importi, totaleMinuti: minuti.reduce((s, x) => s + x, 0), totaleImporto: importi.reduce((s, x) => s + x, 0) };
    })
    .filter((v) => v.voce !== 'PROGETTO' || v.totaleMinuti > 0);
  return { periodi, voci, ...totaliEMedia(periodi) };
}

// ── Ore scritte a mano ──────────────────────────────────────────────────────────────────

/**
 * Ore scritte in una cella: "8", "7,5", "7.5", "7:30" → minuti; vuoto → null. Solleva un errore se il testo
 * non è un'ora (il foglio dell'utente usa ore decimali, Copilota ore:minuti: vanno bene entrambe).
 */
export function minutiDaTestoOre(testo: string): number | null {
  const t = testo.trim();
  if (t === '') return null;
  const hm = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2]);
  if (/^\d{1,2}([.,]\d{1,2})?$/.test(t)) return Math.round(Number(t.replace(',', '.')) * 60);
  throw new Error(`Ore non valide: "${testo}" (es. 8, 7,5 o 7:30)`);
}

// ── Schemi (interfaccia e server) ───────────────────────────────────────────────────────

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const meseTariffa = (etichetta: string) => z.string({ error: `${etichetta}: campo obbligatorio` }).trim().regex(RE_MESE_PAGA, `${etichetta}: mese non valido`);

/** Campi di un periodo di tariffa: da mese a mese (al vuoto = in corso), tariffa maggiore di zero. */
export const campiPeriodoTariffa = {
  dalMese: meseTariffa('Dal mese'),
  alMese: z.preprocess((v) => (v === '' || v === undefined ? null : v), meseTariffa('Al mese').nullable()),
  tariffaCent: z.number({ error: 'Tariffa: campo obbligatorio' }).int('Importo non valido').min(1, 'Tariffa: campo obbligatorio').max(100_000, 'Importo troppo alto'),
};

/** Il periodo non finisce prima di cominciare (superRefine dei periodi di tariffa). */
export function controllaPeriodo(t: { dalMese: string; alMese: string | null }, ctx: z.RefinementCtx) {
  if (t.alMese && t.alMese < t.dalMese) ctx.addIssue({ code: 'custom', path: ['alMese'], message: 'Il periodo finisce prima di cominciare' });
}

/**
 * Periodi di tariffa raggruppati per `chiave` (il progetto per le tariffe di un dipendente, il dipendente per quelle
 * di un progetto): niente sovrapposizioni e solo l'ultimo periodo aperto. Gli errori vanno sull'elemento giusto.
 */
export function controllaPeriodiTariffe<T extends { dalMese: string; alMese: string | null }>(tariffe: T[], chiave: (t: T) => number, ctx: z.RefinementCtx) {
  const gruppi = new Map<number, { t: T; i: number }[]>();
  tariffe.forEach((t, i) => {
    const lista = gruppi.get(chiave(t));
    if (lista) lista.push({ t, i });
    else gruppi.set(chiave(t), [{ t, i }]);
  });
  for (const elenco of gruppi.values()) {
    elenco.sort((a, b) => a.t.dalMese.localeCompare(b.t.dalMese));
    for (let k = 0; k + 1 < elenco.length; k++) {
      const { t } = elenco[k];
      const dopo = elenco[k + 1];
      if (t.alMese == null) {
        ctx.addIssue({ code: 'custom', path: [elenco[k].i, 'alMese'], message: `Solo l'ultimo periodo può restare aperto: indica fino a che mese vale (dopo c'è ${meseLeggibile(dopo.t.dalMese)})` });
      } else if (t.alMese >= dopo.t.dalMese) {
        ctx.addIssue({ code: 'custom', path: [dopo.i, 'dalMese'], message: `Si sovrappone al periodo ${periodoLeggibile(t)}` });
      }
    }
  }
}

/** Un periodo di tariffa: progetto, da mese a mese (al vuoto = in corso), tariffa maggiore di zero. */
export const schemaTariffa = z
  .object({ progettoId: z.number({ error: 'Scegli il progetto' }).int().positive('Scegli il progetto'), ...campiPeriodoTariffa })
  .superRefine(controllaPeriodo);

/** Tutte le tariffe di un dipendente: per ogni progetto niente sovrapposizioni e solo l'ultimo periodo aperto. */
export const schemaTariffe = z.object({
  tariffe: z
    .array(schemaTariffa)
    .max(500, 'Troppi periodi')
    .superRefine((tariffe, ctx) => controllaPeriodiTariffe(tariffe, (t) => t.progettoId, ctx)),
});

/** Un giorno del mese, da lunedì a venerdì (come le colonne della griglia). Anche per la griglia del progetto. */
export function controllaGiorno(mese: string, data: string, ctx: z.RefinementCtx, path: (string | number)[]) {
  if (!RE_DATA.test(data) || !isDataValida(data) || !data.startsWith(`${mese}-`)) {
    ctx.addIssue({ code: 'custom', path, message: `Giorno non valido: ${data}` });
  } else if (isFineSettimana(data)) {
    ctx.addIssue({ code: 'custom', path, message: 'Sabato e domenica non si inseriscono, come nel resto di Copilota' });
  }
}

export const minutiGiorno = z.number({ error: 'Ore non valide' }).int('Ore non valide').min(0, 'Ore non valide').max(1440, 'Più di 24 ore in un giorno');

/**
 * Ore scritte nella griglia del timesheet di un mese gestito da Copilota (12/12/2026, rotta PUT
 * /api/timesheet/:id/ore; richiesta «le ore devo inserirle nei progetti e si devono scalare dal computo totale»):
 * ore per progetto e giorno, i minuti che il progetto deve avere quel giorno (0 = togli le sue ore). Le presenze
 * non ci sono più (12/12/2026 sera): la riga PRES sono le ore da contratto e non si scrivono.
 * `assenze` (12/12/2026 sera, «rendi inseribili i dati anche in ferie e permessi»): la riga «Ferie e permessi», minuti
 * per giorno (ore da contratto = un giorno di ferie, meno = un permesso, 0 = niente), che il server trasforma in
 * assenze approvate (servizi/timesheet-assenze.ts). Dal 12/12/2026 sera ogni cella di `assenze` ha la sua `voce`
 * (di serie FERIE_PERMESSI): anche MALATTIA e INFORTUNIO, solo giornate intere (ore da contratto o 0). Quando
 * cambiano malattia o infortunio serve `convalida` (password di chi salva e protocolli facoltativi): senza, il
 * server risponde 428 con i periodi da convalidare (ConfermaSanitarie) e non salva nulla.
 * Le regole sul giorno (futuro, festivo, assenza, progetto assegnato e aperto, ore da contratto) le controlla il server.
 */
export const schemaOreGriglia = z
  .object({
    mese: z.string().regex(RE_MESE, 'Mese non valido (AAAA-MM)'),
    ore: z
      .array(z.object({ progettoId: z.number().int().positive('Progetto non valido'), data: z.string(), minuti: minutiGiorno }))
      .max(1500, 'Troppe celle in una volta')
      .default([]),
    assenze: z
      .array(z.object({ voce: z.enum(VOCI_ASSENZA).default('FERIE_PERMESSI'), data: z.string(), minuti: minutiGiorno }))
      .max(31 * VOCI_ASSENZA.length, 'Troppi giorni in una volta')
      .default([]),
    convalida: z.lazy(() => schemaConvalidaHr).optional(),
  })
  .superRefine((p, ctx) => {
    const viste = new Set<string>();
    p.ore.forEach((o, i) => {
      controllaGiorno(p.mese, o.data, ctx, ['ore', i, 'data']);
      const chiave = `${o.progettoId}.${o.data}`;
      if (viste.has(chiave)) ctx.addIssue({ code: 'custom', path: ['ore', i], message: 'La stessa cella è scritta due volte' });
      viste.add(chiave);
    });
    p.assenze.forEach((a, i) => {
      controllaGiorno(p.mese, a.data, ctx, ['assenze', i, 'data']);
      const chiave = chiaveCellaAssenza(a.voce, a.data);
      if (viste.has(chiave)) ctx.addIssue({ code: 'custom', path: ['assenze', i], message: 'La stessa cella è scritta due volte' });
      viste.add(chiave);
    });
    if (!p.ore.length && !p.assenze.length) ctx.addIssue({ code: 'custom', path: ['ore'], message: 'Nessuna ora da salvare' });
  });
export type OreGriglia = z.infer<typeof schemaOreGriglia>;

/**
 * Convalida di HR (12/12/2026 sera, risposte 1c e 2a): la password di chi è collegato e, per ogni periodo nuovo di
 * malattia o infortunio, il protocollo del certificato (facoltativo), per chiave «<TIPO>.<dataInizio>» come in
 * ConfermaSanitarie. La chiede il salvataggio della griglia (PUT /api/timesheet/:id/ore, campo `convalida`), la
 * conferma dell'import (intestazione X-Convalida-Hr, JSON) e la chiusura del mese (POST /api/mesi-chiusi).
 */
export const schemaConvalidaHr = z.object({
  password: z.string().max(200, 'Password troppo lunga').default(''),
  protocolli: z
    .record(z.string().max(40), schemaProtocollo)
    .default({})
    .refine((p) => Object.keys(p).length <= 100, 'Troppi protocolli'),
});
export type ConvalidaHr = z.infer<typeof schemaConvalidaHr>;

/**
 * Risposta 428 quando cambiano malattia o infortunio senza convalida: i giorni che cambiano (prima/dopo in minuti) e
 * i periodi nuovi, per chiedere password e protocolli nella stessa finestra. `chiave` = «<TIPO>.<dataInizio>».
 */
export type ConfermaSanitarie = {
  cambi: { voce: VoceSanitaria; data: string; prima: number; dopo: number }[];
  periodi: { chiave: string; tipo: VoceSanitaria; dataInizio: string; dataFine: string }[];
};
export const chiavePeriodoSanitario = (tipo: VoceSanitaria, dataInizio: string) => `${tipo}.${dataInizio}`;

export const schemaRigaStorico = z.object({
  voce: z.enum(['PROGETTO', 'FERIE_PERMESSI', 'MALATTIA', 'INFORTUNIO']),
  progettoId: z.number().int().positive().nullable().default(null),
  codice: z.string().trim().max(30, 'Codice troppo lungo (massimo 30 caratteri)').default(''),
  descrizione: z.string().trim().max(150, 'Nome troppo lungo (massimo 150 caratteri)').default(''),
  tariffaCent: z.number().int('Importo non valido').min(0, "L'importo non può essere negativo").max(100_000, 'Importo troppo alto').nullable().default(null),
  minuti: z.record(z.string(), minutiGiorno),
});

/**
 * Mese inserito a mano: righe di progetto (di Copilota o scritte a mano, ognuna una volta) e al massimo una
 * riga per assenza; giorni del mese da lunedì a venerdì; in un giorno non più di 24 ore in tutto.
 */
export function schemaMeseStorico(mese: string) {
  return z
    .object({
      righe: z.array(schemaRigaStorico).max(60, 'Troppe righe'),
      note: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(500, 'Nota troppo lunga').nullable().default(null)),
    })
    .superRefine((m, ctx) => {
      const viste = new Set<string>();
      const perGiorno = new Map<string, number>();
      m.righe.forEach((r, i) => {
        if (r.voce === 'PROGETTO' && r.progettoId == null && !r.descrizione) ctx.addIssue({ code: 'custom', path: ['righe', i, 'descrizione'], message: 'Scegli un progetto o scrivi il nome' });
        const chiave = r.voce !== 'PROGETTO' ? r.voce : r.progettoId != null ? `P:${r.progettoId}` : chiaveLibera(r.codice, r.descrizione);
        if (viste.has(chiave)) ctx.addIssue({ code: 'custom', path: ['righe', i, 'voce'], message: r.voce === 'PROGETTO' ? 'Progetto già presente in un\'altra riga' : 'Questa assenza ha già una riga' });
        viste.add(chiave);
        for (const [d, minuti] of Object.entries(r.minuti)) {
          controllaGiorno(mese, d, ctx, ['righe', i, 'minuti', d]);
          perGiorno.set(d, (perGiorno.get(d) ?? 0) + minuti);
        }
      });
      for (const [d, minuti] of perGiorno) {
        if (minuti > 1440) ctx.addIssue({ code: 'custom', path: ['righe'], message: `Il ${d.slice(8)}/${d.slice(5, 7)} le righe sommano più di 24 ore` });
      }
    });
}

/**
 * Regola del 12/12/2026 sera («se ho inserito ore lavorate non devo poter inserire ferie o permessi. se nei file
 * caricati appare questa incongruenza segnala la cella in rosso»), come precisata dalla risposta 2b: un **giorno di
 * ferie** (le ore da contratto intere) non prende ore lavorate; un **permesso** sì, ma ore e permesso insieme non oltre
 * le ore da contratto del giorno. Vale dove HR scrive le ore (griglia del timesheet del dipendente e del progetto, mese
 * a mano, maschera Excel e suo import) e nella pagina Assenze (server/rotte/assenze.ts). Senza ore settimanali in
 * anagrafica ogni ferie/permesso conta come giorno intero. La malattia (giornata intera) blocca già le ore da sé.
 */
export const MESSAGGIO_ORE_E_FERIE = 'ha ore lavorate sui progetti ed è un giorno di ferie: un giorno di ferie non prende ore lavorate. Togli le ore o le ferie';

/** Ferie del giorno che valgono un giorno intero (le ore da contratto, o qualsiasi valore senza ore da contratto). */
export const ferieIntere = (ferie: number, massimo: number | null) => ferie > 0 && (massimo == null || ferie >= massimo);

/**
 * Incongruenza di un giorno fra ore sui progetti e ferie/permessi (minuti), o null se va bene: ferie intere con ore,
 * oppure permesso e ore che insieme passano le ore da contratto (`massimo`, minuti; null = senza contratto). Il testo
 * comincia dal verbo («ha …»): chi lo usa mette davanti il giorno.
 */
export function incongruenzaOreFerie(ferie: number, ore: number, massimo: number | null): string | null {
  if (ferie <= 0 || ore <= 0) return null;
  if (ferieIntere(ferie, massimo)) return MESSAGGIO_ORE_E_FERIE;
  if (massimo != null && ferie + ore > massimo) {
    return `ha ${formattaOre(ore)} ore sui progetti e un permesso di ${formattaOre(ferie)}: insieme ${formattaOre(ore + ferie)}, oltre le ore da contratto (${formattaOre(massimo)}). Togli delle ore o accorcia il permesso`;
  }
  return null;
}

/**
 * Giorni con un'incongruenza fra ore sui progetti e ferie/permessi (incongruenzaOreFerie), in ordine. `progetti`:
 * minuti per giorno di ogni riga di progetto; `ferie`: minuti per giorno della riga Ferie e permessi; `massimo`: ore da
 * contratto in minuti, un numero uguale per tutti i giorni o (dal 14/12/2026, ripartizione lunedì → venerdì) una
 * funzione che le dà giorno per giorno.
 */
export function giorniOreEFerie(
  progetti: readonly { minuti: Record<string, number> }[],
  ferie: Record<string, number> | undefined,
  massimo: number | null | ((data: string) => number | null),
): string[] {
  if (!ferie) return [];
  const delGiorno = (d: string) => (typeof massimo === 'function' ? massimo(d) : massimo);
  return Object.keys(ferie)
    .filter((d) => incongruenzaOreFerie(ferie[d] ?? 0, progetti.reduce((x, r) => x + (r.minuti[d] ?? 0), 0), delGiorno(d)) != null)
    .sort();
}

/**
 * Controlli sui giorni di un mese inserito a mano che dipendono dal dipendente (12/12/2026 sera, «rendi impossibile
 * inserire più ore di quelle massime e blocca le celle dei giorni festivi, sabati e domeniche»; sabato e domenica li
 * ferma già schemaMeseStorico):
 * - niente ore in un festivo o in un giorno fuori dal rapporto di lavoro;
 * - progetti e assenze del giorno insieme non oltre le ore giornaliere da contratto (ore settimanali ÷ 5);
 * - (12/12/2026 sera, risposta 2b) un giorno di ferie intero non prende ore sui progetti (MESSAGGIO_ORE_E_FERIE); un
 *   permesso con ore resta nel massimo del giorno qui sopra.
 * Si guardano solo i giorni che cambiano rispetto a `prima` (le righe già salvate, o null per un mese nuovo): un
 * mese salvato prima di queste regole resta com'è finché non si toccano quei giorni. Usato dalla rotta PUT
 * /api/timesheet/:id/storico/:mese e dall'import (servizi/timesheet-import.ts#analizzaStorico).
 * Ritorna un errore per giorno sbagliato, con le righe (indici di `righe`) che hanno ore quel giorno.
 */
export function erroriGiorniMeseAMano(dati: DatiTimesheet, righe: readonly RigaStorico[], prima: readonly RigaStorico[] | null): { data: string; messaggio: string; righe: number[] }[] {
  const chiave = (r: RigaStorico) => (r.voce !== 'PROGETTO' ? r.voce : r.progettoId != null ? `P:${r.progettoId}` : chiaveLibera(r.codice, r.descrizione));
  const vecchie = new Map((prima ?? []).map((r) => [chiave(r), r.minuti]));
  const nuove = new Map(righe.map((r) => [chiave(r), r.minuti]));
  const cambiati = new Set<string>();
  for (const [k, minuti] of nuove) for (const [d, x] of Object.entries(minuti)) if ((vecchie.get(k)?.[d] ?? 0) !== x) cambiati.add(d);
  for (const [k, minuti] of vecchie) for (const [d, x] of Object.entries(minuti)) if ((nuove.get(k)?.[d] ?? 0) !== x) cambiati.add(d);

  const errori: { data: string; messaggio: string; righe: number[] }[] = [];
  for (const d of [...cambiati].sort()) {
    // ore da contratto di quel giorno (ripartizione lunedì → venerdì, 14/12/2026)
    const massimo = minutiMassimiGiorno(dati.dipendente, d);
    const conOre = righe.flatMap((r, i) => ((r.minuti[d] ?? 0) > 0 ? [i] : []));
    const totale = conOre.reduce((s, i) => s + righe[i].minuti[d], 0);
    if (!totale) continue;
    const giorno = formattaData(d);
    const festivita = dati.festivita.get(d);
    const fuori = d < dati.dipendente.dataAssunzione || (dati.dipendente.dataCessazione != null && d > dati.dipendente.dataCessazione);
    const suProgetti = conOre.filter((i) => righe[i].voce === 'PROGETTO');
    const suFerie = conOre.filter((i) => righe[i].voce === 'FERIE_PERMESSI');
    const ferieGiorno = suFerie.reduce((s, i) => s + righe[i].minuti[d], 0);
    if (festivita || fuori) {
      errori.push({ data: d, righe: conOre, messaggio: `Il ${giorno} è ${festivita ? `festivo (${festivita})` : 'fuori dal rapporto di lavoro'}: non si scrivono ore` });
    } else if (suProgetti.length && ferieIntere(ferieGiorno, massimo)) {
      errori.push({ data: d, righe: [...suProgetti, ...suFerie], messaggio: `Il ${giorno} ${MESSAGGIO_ORE_E_FERIE}` });
    } else if (massimo != null && totale > massimo) {
      errori.push({ data: d, righe: conOre, messaggio: `Il ${giorno} progetti e assenze insieme arrivano al massimo a ${formattaOre(massimo)} ore (ore giornaliere da contratto): così sarebbero ${formattaOre(totale)}` });
    }
  }
  return errori;
}

/** Righe salvate in MeseStorico.righe → righe del calcolo (il JSON è già stato controllato al salvataggio). */
export function righeStoricoDaTesto(testo: string): RigaStorico[] {
  const r = z.array(schemaRigaStorico).safeParse(JSON.parse(testo));
  return r.success ? r.data : [];
}
