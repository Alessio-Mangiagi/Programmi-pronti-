// "><(((º> sabusabu <º)))><"
/**
 * Metriche dei dipendenti da stampare (14/12/2026). Richiesta: «da inserire nei progetti e non nella scheda dipendente
 * il totale per anno con gli anni in sequenza e dopo gli export con le metriche dei dipendenti per poter creare il pdf
 * da stampare per ognuno di loro con una metrica o tabella per pagina»; risposte 1a 2b 3a 4c: il totale per anno va in
 * cima alla pagina del progetto, anni sempre tutti in fila dal 2020 (niente selettore), il PDF delle metriche si
 * scarica sia dalla pagina del progetto (metriche su quel progetto) sia da Esporta (tutti i progetti, coi filtri).
 *
 * Questo file sceglie CHI entra e calcola i numeri; il PDF lo disegna servizi/metriche-dipendenti-pdf.ts, l'Excel con
 * le formule servizi/metriche-dipendenti-excel.ts. Per ogni dipendente quattro tabelle, una per pagina:
 * 1. totale per anno (dal 2020 a oggi, gli anni senza dati a 0): pagamento, compensi, ore, costo medio orario;
 * 2. ore e costo per progetto, anno per anno;
 * 3. mese per mese: l'anno scelto nella pagina del progetto, o i mesi del periodo di Esporta (al massimo 12);
 * 4. presenze e assenze, anno per anno: ore da contratto, ore su progetti, quadratura, ferie, malattia, infortunio.
 * Dalla pagina del progetto le tabelle 1 e 3 hanno in testa le righe del progetto (ore, costo, quota del costo del
 * progetto) e prima dei dipendenti c'è il totale per anno del progetto (una riga per dipendente).
 *
 * I numeri sono quelli dei timesheet (comune/timesheet.ts, comune/timesheet-progetto.ts): gli stessi della scheda
 * del dipendente e della pagina del progetto, mesi inseriti a mano compresi.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { costruisciAnni, costruisciAnno, costruisciMesi, PRIMO_ANNO_RIEPILOGO, type DatiTimesheet, type RiepilogoPeriodi } from '../../comune/timesheet';
import { costruisciAnniProgetto, costruisciAnnoProgetto, type ProgettoDelTimesheet, type RiepilogoProgetto } from '../../comune/timesheet-progetto';
import { nonTrovato, richiestaNonValida } from '../errori';
import { coinvoltiNelPeriodo, MAX_PAGINE_STAMPA, mesiDelPeriodo, periodoLeggibileMesi, schemaFiltriPeriodo, type FiltriStampa } from './stampa-riassuntiva';
import { caricaDatiTimesheetMolti } from './timesheet';
import { caricaDatiTimesheetProgetto } from './timesheet-progetto';

/** Pagine di ogni dipendente nel PDF: una per tabella (totale per anno, progetti, mese per mese, presenze e assenze). */
export const PAGINE_PER_DIPENDENTE = 4;

/** Filtri di Esporta, gli stessi della stampa riassuntiva (al massimo 12 mesi: la tabella mese per mese sta in una pagina). */
export const schemaMetriche = schemaFiltriPeriodo('Il PDF delle metriche');

/** Anagrafica che va in testa alle pagine del dipendente. */
export type DipendenteMetriche = {
  id: number;
  matricola: string;
  nome: string;
  cognome: string;
  oreSettimanali: number;
  dataAssunzione: string;
  dataCessazione: string | null;
  /** Ripartizione lunedì → venerdì della scheda (comune/orario-contratto.ts), per «5+5+6+7+7 ore». */
  oreGiorni: string | null;
};

export type MetricheDipendente = {
  dip: DipendenteMetriche;
  /** Una colonna per anno, dal 2020 a quello di oggi (risposta 3a: tutti in fila, a 0 quelli senza dati). */
  anni: RiepilogoPeriodi;
  /** Una colonna per mese: i 12 dell'anno scelto (progetto) o i mesi del periodo (Esporta). */
  mesi: RiepilogoPeriodi;
};

export type DatiMetriche = {
  oggi: string;
  /** Metriche su un progetto (pagina del progetto); null = Esporta, tutti i progetti. */
  progetto: { p: ProgettoDelTimesheet; anni: RiepilogoProgetto; mesi: RiepilogoProgetto } | null;
  /** Mesi "AAAA-MM" delle colonne della tabella mese per mese. */
  mesi: string[];
  /** «anno 2026» o «da ottobre 2026 a novembre 2026»: va nei titoli e nel nome del file. */
  periodoMesi: string;
  dipendenti: MetricheDipendente[];
};

/** Nome completo per ordinare e per i titoli: «Rossi Mario». */
export const nomeMetriche = (d: Pick<DipendenteMetriche, 'cognome' | 'nome'>) => `${d.cognome} ${d.nome}`;
const perNome = (a: MetricheDipendente, b: MetricheDipendente) => nomeMetriche(a.dip).localeCompare(nomeMetriche(b.dip), 'it');

/** Una pagina d'indice ogni 32 dipendenti (come l'indice della stampa riassuntiva). */
export const pagineIndice = (dipendenti: number) => Math.max(1, Math.ceil((dipendenti + 2) / 32));

/** Pagine stimate del PDF: indice, totale per anno del progetto (solo dal progetto), quattro per dipendente. */
export const pagineMetriche = (dipendenti: number, conProgetto: boolean) => pagineIndice(dipendenti) + (conProgetto ? 1 : 0) + dipendenti * PAGINE_PER_DIPENDENTE;

/** 400 se il PDF supererebbe il massimo di pagine delle stampe (MAX_PAGINE_STAMPA). */
function controllaPagine(dipendenti: number, conProgetto: boolean) {
  const pagine = pagineMetriche(dipendenti, conProgetto);
  if (pagine > MAX_PAGINE_STAMPA) {
    throw richiestaNonValida(`Il PDF sarebbe di circa ${pagine} pagine (${dipendenti} dipendenti): scegli meno dipendenti (al massimo ${MAX_PAGINE_STAMPA} pagine)`);
  }
}

/** Le metriche di un dipendente dai dati del suo timesheet. */
function metriche(dip: DipendenteMetriche, dati: DatiTimesheet, mesi: (d: DatiTimesheet) => RiepilogoPeriodi): MetricheDipendente {
  return { dip, anni: costruisciAnni(dati), mesi: mesi(dati) };
}

/**
 * Anno della tabella mese per mese chiesto dalla pagina del progetto: "AAAA" fra il 2020 e l'anno di oggi; vuoto =
 * l'anno di oggi. Solleva 400 per un anno fuori da questi limiti.
 */
export function annoMetriche(valore: unknown, oggi: string): number {
  const ultimo = Number(oggi.slice(0, 4));
  if (valore === undefined || valore === '') return ultimo;
  const anno = typeof valore === 'string' && /^\d{4}$/.test(valore) ? Number(valore) : NaN;
  if (!(anno >= PRIMO_ANNO_RIEPILOGO && anno <= ultimo)) throw richiestaNonValida(`Anno non valido: dal ${PRIMO_ANNO_RIEPILOGO} al ${ultimo}`);
  return anno;
}

/**
 * Metriche dei dipendenti su un progetto (pulsante nella pagina del progetto): chi ha ore sul progetto in un anno
 * qualsiasi, mese per mese nell'anno `anno`. 404 se il progetto non c'è, 400 se nessuno ha ore sul progetto.
 */
export async function caricaMetricheProgetto(prisma: PrismaClient, progettoId: number, anno: number, oggi: string): Promise<DatiMetriche> {
  const d = await caricaDatiTimesheetProgetto(prisma, progettoId, oggi);
  if (!d) throw nonTrovato('Progetto');
  const anni = costruisciAnniProgetto(d);
  // Le voci del riepilogo per anno sono i dipendenti con almeno un minuto sul progetto: gli assegnati senza ore non
  // hanno metriche da stampare.
  const conOre = new Set(anni.voci.map((v) => v.dipendenteId));
  if (!conOre.size) throw richiestaNonValida(`Nessun dipendente ha ore sul progetto ${d.progetto.codice}: non ci sono metriche da stampare`);
  controllaPagine(conOre.size, true);
  const dipendenti = d.dipendenti
    .filter((x) => conOre.has(x.id))
    .map((x) =>
      metriche(
        { id: x.id, matricola: x.matricola, nome: x.nome, cognome: x.cognome, oreSettimanali: x.dati.dipendente.oreSettimanali, dataAssunzione: x.dati.dipendente.dataAssunzione, dataCessazione: x.dati.dipendente.dataCessazione, oreGiorni: x.dati.dipendente.oreGiorni ?? null },
        x.dati,
        (dati) => costruisciAnno(dati, anno),
      ),
    )
    .sort(perNome);
  const mesiAnno = Array.from({ length: 12 }, (_, i) => `${anno}-${String(i + 1).padStart(2, '0')}`);
  return { oggi, progetto: { p: d.progetto, anni, mesi: costruisciAnnoProgetto(d, anno) }, mesi: mesiAnno, periodoMesi: `anno ${anno}`, dipendenti };
}

/**
 * Metriche dei dipendenti da Esporta: gli stessi dipendenti della stampa riassuntiva con gli stessi filtri
 * (stampa-riassuntiva.ts#coinvoltiNelPeriodo), tutti i loro progetti; mese per mese sui mesi del periodo.
 * 400 se nel periodo non c'è nessun dipendente da stampare.
 */
export async function caricaMetricheDipendenti(prisma: PrismaClient, filtri: FiltriStampa, oggi: string): Promise<DatiMetriche> {
  const mesi = mesiDelPeriodo(filtri.da, filtri.a);
  const { idDipendenti } = await coinvoltiNelPeriodo(prisma, mesi, filtri);
  if (!idDipendenti.length) throw richiestaNonValida(`Nel periodo (${periodoLeggibileMesi(mesi)}) non ci sono dipendenti con ore o assenze con questi filtri`);
  controllaPagine(idDipendenti.length, false);
  const dati = await caricaDatiTimesheetMolti(prisma, idDipendenti, oggi);
  const dipendenti = [...dati.values()]
    .map(({ dipendente: x, dati: d }) =>
      metriche(
        { id: x.id, matricola: x.matricola, nome: x.nome, cognome: x.cognome, oreSettimanali: x.oreSettimanali, dataAssunzione: x.dataAssunzione, dataCessazione: x.dataCessazione, oreGiorni: d.dipendente.oreGiorni ?? null },
        d,
        (y) => costruisciMesi(y, mesi),
      ),
    )
    .sort(perNome);
  return { oggi, progetto: null, mesi, periodoMesi: periodoLeggibileMesi(mesi), dipendenti };
}
