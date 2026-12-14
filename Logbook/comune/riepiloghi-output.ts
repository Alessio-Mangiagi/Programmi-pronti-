// "><(((º> sabusabu <º)))><"
/**
 * Riepiloghi personalizzabili (03/12/2026). Richiesta dell'utente: «lavorare agli output per la
 * visualizzazione a calendario e quella riassuntiva per utente e per progetto»; l'output «deve essere
 * personalizzabile e modificabile su Excel e ricaricabile sul programma per inserire i dati».
 * Risposte: a schermo + Excel + stampa/PDF; periodo da data a data; ore, incrocio, costi e assenze;
 * si modifica il foglio «Dati» (una riga per fascia), si ricaricano solo le ore, si cancella con la
 * colonna «Elimina»; personalizzabile = scelta di viste e colonne, modelli salvati, raggruppa e ordina,
 * e libertà di aggiungere fogli e colonne in Excel senza rompere il ricaricamento.
 *
 * Qui ciò che serve sia al server (dati, Excel) sia all'interfaccia (schermo, stampa): la configurazione,
 * il tipo dei dati calcolati e le regole di raggruppamento e ordinamento. Schermo ed Excel usano le
 * stesse funzioni `gruppiDipendenti` / `gruppiProgetti`, così mostrano le righe nello stesso ordine.
 */
import { z } from 'zod';
import { aggiungiGiorni, dataIso, formattaData, giorniNelMese } from './date';
import { inizioSettimana } from './riepiloghi';

export const VISTE = ['calendario', 'perDipendente', 'perProgetto', 'incrocio'] as const;
export type Vista = (typeof VISTE)[number];
export const ETICHETTE_VISTE: Record<Vista, string> = {
  calendario: 'Calendario',
  perDipendente: 'Per dipendente',
  perProgetto: 'Per progetto',
  incrocio: 'Dipendenti × progetti',
};

export const schemaConfigOutput = z.object({
  /** Viste da mostrare (e fogli dell'Excel), nell'ordine fisso di VISTE. */
  viste: z.array(z.enum(VISTE)).min(1, 'Scegli almeno una vista').default([...VISTE]),
  /** Calendario: una riga per dipendente, o una per dipendente e progetto. */
  righeCalendario: z.enum(['dipendente', 'dipendenteProgetto']).default('dipendente'),
  /** Colonne di tempo nei riepiloghi per dipendente e per progetto, oltre al totale. */
  colonneTempo: z.enum(['nessuna', 'settimana', 'mese']).default('nessuna'),
  /** Sotto ogni dipendente i suoi progetti, sotto ogni progetto i suoi dipendenti. */
  dettaglio: z.boolean().default(false),
  raggruppaDipendenti: z.enum(['nessuno', 'reparto', 'mansione']).default('nessuno'),
  raggruppaProgetti: z.enum(['nessuno', 'cliente', 'stato']).default('nessuno'),
  ordina: z.enum(['nome', 'ore']).default('nome'),
  colonne: z
    .object({
      anagrafica: z.boolean().default(false), // reparto e mansione; cliente dei progetti
      assenze: z.boolean().default(true), // ferie, malattia, permessi, ore attese
      costi: z.boolean().default(false), // costo lordo (e preventivo dei progetti)
      costiNetti: z.boolean().default(false),
      note: z.boolean().default(true), // note delle fasce nel foglio Dati
      // 11/12/2026, richiesta «nelle stampe aggiungi i dati del progetto»: nella vista per progetto
      // cliente, inizio, fine, stato e commessa SkyTower. Di serie sì: anche i modelli salvati prima
      // (senza questa voce) li mostrano; si tolgono con la spunta.
      datiProgetto: z.boolean().default(true),
    })
    .default({ anagrafica: false, assenze: true, costi: false, costiNetti: false, note: true, datiProgetto: true }),
});
export type ConfigOutput = z.output<typeof schemaConfigOutput>;
export const CONFIG_PREDEFINITA: ConfigOutput = schemaConfigOutput.parse({});

/** Un modello salvato: nome, configurazione e (facoltativi) dipendenti e progetti scelti. */
export const schemaModelloSalvato = z.object({
  nome: z.string().trim().min(1, 'Scrivi un nome').max(60, 'Nome troppo lungo (massimo 60 caratteri)'),
  config: schemaConfigOutput,
  dipendenteIds: z.array(z.coerce.number().int().positive()).max(1000).default([]),
  progettoIds: z.array(z.coerce.number().int().positive()).max(1000).default([]),
});

// ── Dati calcolati (risposta di POST /api/riepiloghi/dati) ───────────────────────────────────

// INFORTUNIO è un tipo a sé dal 12/12/2026 (sigla IN), contato a parte dalla malattia.
export type TipoAssenzaGiorno = 'FERIE' | 'MALATTIA' | 'INFORTUNIO' | 'PERMESSO';

/** Una colonna di tempo: settimana o mese, tagliata sul periodo scelto. */
export type ColonnaTempo = { chiave: string; etichetta: string; da: string; a: string };

export type RigaDipendente = {
  id: number;
  matricola: string;
  nome: string; // "Cognome Nome"
  reparto: string | null;
  mansione: string | null;
  minuti: number;
  perGiorno: Record<string, number>;
  /** chiave `${progettoId}|${data}` */
  perProgettoGiorno: Record<string, number>;
  perProgetto: Record<number, number>;
  perTempo: Record<string, number>;
  /** chiave `${progettoId}|${chiaveTempo}` */
  perProgettoTempo: Record<string, number>;
  /** Assenze approvate per giorno feriale (permesso: con i minuti). */
  assenzePerGiorno: Record<string, { tipo: TipoAssenzaGiorno; minuti?: number }>;
  ferieGiorni: number;
  malattiaGiorni: number;
  infortunioGiorni: number;
  permessiMinuti: number;
  /**
   * Ore contrattuali attese nel periodo: somma delle ore da contratto dei giorni lavorativi in forza (dal 14/12/2026
   * quelle di ogni giorno della settimana nella ripartizione, comune/orario-contratto.ts; prima ore settimanali / 5).
   */
  minutiAttesi: number;
  giorniLavorativi: number;
  oreSettimanali: number;
  costoLordo: number;
  costoNetto: number;
  /** Costi per progetto (euro). */
  costoLordoPerProgetto: Record<number, number>;
  costoNettoPerProgetto: Record<number, number>;
};

export type RigaProgetto = {
  id: number;
  codice: string;
  nome: string;
  cliente: string | null;
  stato: string;
  minuti: number;
  perDipendente: Record<number, number>;
  perTempo: Record<string, number>;
  costoLordo: number;
  costoNetto: number;
  preventivoOre: number | null;
  preventivoEuro: number | null;
  /** 11/12/2026: dati del progetto per la vista per progetto (colonne.datiProgetto). */
  dataInizio: string;
  dataFine: string | null;
  commessaSkytower: string | null;
};

/** Stato del progetto a parole, per stampe ed Excel. */
export const ETICHETTE_STATO_PROGETTO_OUTPUT: Record<string, string> = { ATTIVO: 'Attivo', SOSPESO: 'Sospeso', CHIUSO: 'Chiuso' };

export type DatiRiepilogo = {
  da: string;
  a: string;
  /** Giorni da lunedì a venerdì del periodo (le estrazioni non mostrano sabato e domenica, Giorno 25). */
  giorni: string[];
  festivita: Record<string, string>;
  colonneTempo: ColonnaTempo[];
  dipendenti: RigaDipendente[];
  progetti: RigaProgetto[];
  totale: { minuti: number; costoLordo: number; costoNetto: number; fasce: number };
};

// ── Colonne di tempo ─────────────────────────────────────────────────────────────────────────

const NOMI_MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** Settimane (da lunedì) o mesi del periodo, con gli estremi tagliati su `da`–`a`. */
export function colonneDiTempo(da: string, a: string, tipo: ConfigOutput['colonneTempo']): ColonnaTempo[] {
  if (tipo === 'nessuna') return [];
  const colonne: ColonnaTempo[] = [];
  if (tipo === 'settimana') {
    for (let lun = inizioSettimana(da); lun <= a; lun = aggiungiGiorni(lun, 7)) {
      const inizio = lun < da ? da : lun;
      const dom = aggiungiGiorni(lun, 6);
      const fine = dom > a ? a : dom;
      colonne.push({ chiave: lun, etichetta: `sett. ${formattaData(inizio).slice(0, 5)}`, da: inizio, a: fine });
    }
    return colonne;
  }
  let anno = Number(da.slice(0, 4));
  let mese = Number(da.slice(5, 7));
  for (;;) {
    const primo = dataIso(anno, mese, 1);
    if (primo > a) break;
    const ultimo = dataIso(anno, mese, giorniNelMese(anno, mese));
    colonne.push({
      chiave: primo.slice(0, 7),
      etichetta: `${NOMI_MESI[mese - 1]} ${anno}`,
      da: primo < da ? da : primo,
      a: ultimo > a ? a : ultimo,
    });
    mese++;
    if (mese > 12) {
      mese = 1;
      anno++;
    }
  }
  return colonne;
}

/** Chiave della colonna di tempo che contiene il giorno (o null senza colonne di tempo). */
export function chiaveTempo(data: string, tipo: ConfigOutput['colonneTempo']): string | null {
  if (tipo === 'settimana') return inizioSettimana(data);
  if (tipo === 'mese') return data.slice(0, 7);
  return null;
}

// ── Raggruppa e ordina ───────────────────────────────────────────────────────────────────────

export type Gruppo<T> = { titolo: string | null; righe: T[] };

const confronta = (a: string, b: string) => a.localeCompare(b, 'it', { sensitivity: 'base' });

function raggruppa<T>(righe: T[], chiave: ((r: T) => string) | null, ordina: (a: T, b: T) => number, vuoto: string): Gruppo<T>[] {
  const ordinate = [...righe].sort(ordina);
  if (!chiave) return [{ titolo: null, righe: ordinate }];
  const gruppi = new Map<string, T[]>();
  for (const r of ordinate) {
    const k = chiave(r) || vuoto;
    gruppi.set(k, [...(gruppi.get(k) ?? []), r]);
  }
  // I gruppi in ordine alfabetico, quello "senza" in fondo.
  return [...gruppi.entries()]
    .sort(([a], [b]) => (a === vuoto ? 1 : b === vuoto ? -1 : confronta(a, b)))
    .map(([titolo, r]) => ({ titolo, righe: r }));
}

export function gruppiDipendenti(dati: DatiRiepilogo, config: ConfigOutput): Gruppo<RigaDipendente>[] {
  const ordina = config.ordina === 'ore' ? (a: RigaDipendente, b: RigaDipendente) => b.minuti - a.minuti || confronta(a.nome, b.nome) : (a: RigaDipendente, b: RigaDipendente) => confronta(a.nome, b.nome);
  const chiave = config.raggruppaDipendenti === 'reparto' ? (r: RigaDipendente) => r.reparto ?? '' : config.raggruppaDipendenti === 'mansione' ? (r: RigaDipendente) => r.mansione ?? '' : null;
  return raggruppa(dati.dipendenti, chiave, ordina, config.raggruppaDipendenti === 'reparto' ? 'Senza reparto' : 'Senza mansione');
}

const ETICHETTE_STATO: Record<string, string> = { ATTIVO: 'Attivi', SOSPESO: 'Sospesi', CHIUSO: 'Chiusi' };

export function gruppiProgetti(dati: DatiRiepilogo, config: ConfigOutput): Gruppo<RigaProgetto>[] {
  const ordina = config.ordina === 'ore' ? (a: RigaProgetto, b: RigaProgetto) => b.minuti - a.minuti || confronta(a.codice, b.codice) : (a: RigaProgetto, b: RigaProgetto) => confronta(a.codice, b.codice);
  const chiave = config.raggruppaProgetti === 'cliente' ? (r: RigaProgetto) => r.cliente ?? '' : config.raggruppaProgetti === 'stato' ? (r: RigaProgetto) => ETICHETTE_STATO[r.stato] ?? r.stato : null;
  return raggruppa(dati.progetti, chiave, ordina, 'Senza cliente');
}

/** Progetti lavorati da un dipendente, nell'ordine scelto (per il dettaglio e il calendario per progetto). */
export function progettiDelDipendente(d: RigaDipendente, progetti: RigaProgetto[], config: ConfigOutput): RigaProgetto[] {
  const suoi = progetti.filter((p) => (d.perProgetto[p.id] ?? 0) > 0);
  return config.ordina === 'ore' ? suoi.sort((a, b) => (d.perProgetto[b.id] ?? 0) - (d.perProgetto[a.id] ?? 0) || confronta(a.codice, b.codice)) : suoi.sort((a, b) => confronta(a.codice, b.codice));
}

/** Dipendenti che hanno lavorato su un progetto, nell'ordine scelto. */
export function dipendentiDelProgetto(p: RigaProgetto, dipendenti: RigaDipendente[], config: ConfigOutput): RigaDipendente[] {
  const suoi = dipendenti.filter((d) => (p.perDipendente[d.id] ?? 0) > 0);
  return config.ordina === 'ore' ? suoi.sort((a, b) => (p.perDipendente[b.id] ?? 0) - (p.perDipendente[a.id] ?? 0) || confronta(a.nome, b.nome)) : suoi.sort((a, b) => confronta(a.nome, b.nome));
}

/** Sigla dell'assenza nelle celle del calendario. */
export const SIGLE_ASSENZA: Record<TipoAssenzaGiorno, string> = { FERIE: 'FE', MALATTIA: 'MA', INFORTUNIO: 'IN', PERMESSO: 'PE' };
