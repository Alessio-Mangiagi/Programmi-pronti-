// "><(((º> sabusabu <º)))><"
/**
 * Stampa riassuntiva di Esporta (12/12/2026 sera). Richiesta: «importa il pulsante stampa riassuntiva su esporta per
 * stampare in automatico tutto sempre diviso per progetto e per dipendente»; risposte: «1c» (anche il pulsante Stampa
 * su ogni schermata), «2 tutto», «3» (il timesheet del progetto), «4 c prevedi anche excel con formule» (un PDF unico
 * fatto da Copilota, prima i progetti poi i dipendenti, più un Excel con le formule).
 *
 * Questo file sceglie COSA stampare e carica i dati; il PDF lo disegna servizi/stampa-riassuntiva-pdf.ts, l'Excel
 * servizi/stampa-riassuntiva-excel.ts. Il periodo dei filtri di Esporta (da, a) diventa i mesi interi che tocca (al
 * massimo 12: il timesheet ragiona per mese). Chi entra:
 * - progetti: quelli scelti nei filtri; senza scelta, quelli con ore nel periodo (dei dipendenti scelti, se ce ne
 *   sono), mesi inseriti a mano compresi;
 * - dipendenti: quelli scelti; senza scelta, chi ha ore sui progetti scelti (se ce ne sono) oppure chi ha ore, assenze
 *   approvate o mesi inseriti a mano nel periodo.
 * Per ogni progetto: timesheet del progetto di ogni mese (comune/timesheet-progetto.ts) e riepilogo del periodo. Per
 * ogni dipendente: timesheet e pagamenti di ogni mese (comune/timesheet.ts), estratto mensile giorno per giorno con le
 * fasce (comune/estratto-mese.ts) e ore e costo per progetto del periodo.
 */
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client';
import { RE_MESE, limitiMese } from '../../comune/estratto-mese';
import { meseLeggibile, spostaMese } from '../../comune/paghe';
import { costruisciMese, costruisciMesi, righeStoricoDaTesto, type DatiTimesheet, type RiepilogoPeriodi, type TimesheetMese } from '../../comune/timesheet';
import { costruisciMeseProgetto, costruisciMesiProgetto, type DatiTimesheetProgetto, type RiepilogoProgetto, type TimesheetMeseProgetto } from '../../comune/timesheet-progetto';
import { richiestaNonValida } from '../errori';
import { caricaEstratti, type EstrattoConPaghe } from './estratto-mese';
import { caricaDatiTimesheetMolti, type DipendenteTimesheet } from './timesheet';
import { caricaDatiTimesheetProgetti } from './timesheet-progetto';

/** Al massimo 12 mesi: con 20 dipendenti sono già quasi 500 pagine. */
export const MAX_MESI_STAMPA = 12;
/** Oltre queste pagine si chiede di restringere i filtri (tempo di creazione e dimensione del file). */
export const MAX_PAGINE_STAMPA = 600;

/**
 * Filtri di Esporta: periodo in giorni e scelte facoltative (vuoto = tutti quelli con dati). `nome` va nel messaggio
 * dei mesi di troppo: lo stesso schema serve alla stampa riassuntiva e, dal 14/12/2026, alle metriche dei dipendenti
 * (servizi/metriche-dipendenti.ts).
 */
export function schemaFiltriPeriodo(nome: string) {
  return z
    .object({
      da: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data iniziale non valida'),
      a: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data finale non valida'),
      dipendenteIds: z.array(z.coerce.number().int().positive()).default([]),
      progettoIds: z.array(z.coerce.number().int().positive()).default([]),
    })
    .superRefine((f, ctx) => {
      if (f.a < f.da) ctx.addIssue({ code: 'custom', path: ['a'], message: 'La data finale precede quella iniziale' });
      else if (!RE_MESE.test(f.da.slice(0, 7))) ctx.addIssue({ code: 'custom', path: ['da'], message: 'Periodo dal 2020 in poi' });
      else if (mesiDelPeriodo(f.da, f.a).length > MAX_MESI_STAMPA) {
        ctx.addIssue({ code: 'custom', path: ['a'], message: `${nome} arriva al massimo a ${MAX_MESI_STAMPA} mesi: accorcia il periodo` });
      }
    });
}
export const schemaStampaRiassuntiva = schemaFiltriPeriodo('La stampa riassuntiva');
export type FiltriStampa = z.output<typeof schemaStampaRiassuntiva>;

/** Mesi "AAAA-MM" interi toccati dal periodo da → a. */
export function mesiDelPeriodo(da: string, a: string): string[] {
  const mesi: string[] = [];
  for (let m = da.slice(0, 7); m <= a.slice(0, 7) && mesi.length <= MAX_MESI_STAMPA + 1; m = spostaMese(m, 1)) mesi.push(m);
  return mesi;
}

export type ProgettoStampa = { d: DatiTimesheetProgetto; mesi: TimesheetMeseProgetto[]; periodo: RiepilogoProgetto };
export type DipendenteStampa = { dip: DipendenteTimesheet; dati: DatiTimesheet; mesi: TimesheetMese[]; estratti: EstrattoConPaghe[]; periodo: RiepilogoPeriodi };
export type DatiStampa = {
  oggi: string;
  mesi: string[];
  /** «da gennaio 2026 a dicembre 2026» o «dicembre 2026». */
  periodo: string;
  progetti: ProgettoStampa[];
  dipendenti: DipendenteStampa[];
  /** Pagine del PDF senza l'indice: progetti × (mesi + 1) + dipendenti × (2 × mesi + 1). */
  pagineStimate: number;
};

/**
 * Sceglie progetti e dipendenti e carica tutto quello che serve a PDF ed Excel. Solleva 400 se il periodo non ha
 * niente da stampare o se le pagine sarebbero troppe.
 */
export async function caricaStampaRiassuntiva(prisma: PrismaClient, filtri: FiltriStampa, oggi: string): Promise<DatiStampa> {
  const mesi = mesiDelPeriodo(filtri.da, filtri.a);
  const { idProgetti, idDipendenti } = await coinvoltiNelPeriodo(prisma, mesi, filtri);
  if (!idProgetti.length && !idDipendenti.length) {
    throw richiestaNonValida(`Nel periodo (${periodoLeggibileMesi(mesi)}) non ci sono ore né assenze da stampare con questi filtri`);
  }
  const pagineStimate = idProgetti.length * (mesi.length + 1) + idDipendenti.length * (2 * mesi.length + 1);
  if (pagineStimate > MAX_PAGINE_STAMPA) {
    throw richiestaNonValida(
      `La stampa sarebbe di circa ${pagineStimate} pagine (${idProgetti.length} progetti e ${idDipendenti.length} dipendenti per ${mesi.length} mesi): scegli meno mesi, progetti o dipendenti (al massimo ${MAX_PAGINE_STAMPA} pagine)`,
    );
  }

  const [datiProgetti, datiDipendenti, ...estrattiMesi] = await Promise.all([
    caricaDatiTimesheetProgetti(prisma, idProgetti, oggi),
    caricaDatiTimesheetMolti(prisma, idDipendenti, oggi),
    // estratto mensile completo del dipendente (tutti i progetti, non solo quelli scelti)
    ...mesi.map((mese) => (idDipendenti.length ? caricaEstratti(prisma, { mese, dipendenteIds: idDipendenti, progettoIds: [] }) : Promise.resolve([]))),
  ]);

  const progetti: ProgettoStampa[] = [...datiProgetti.values()]
    .sort((x, y) => x.progetto.codice.localeCompare(y.progetto.codice, 'it'))
    .map((d) => ({ d, mesi: mesi.map((m) => costruisciMeseProgetto(d, m)), periodo: costruisciMesiProgetto(d, mesi) }));
  const dipendenti: DipendenteStampa[] = [...datiDipendenti.values()]
    .sort((x, y) => `${x.dipendente.cognome} ${x.dipendente.nome}`.localeCompare(`${y.dipendente.cognome} ${y.dipendente.nome}`, 'it'))
    .map(({ dipendente: dip, dati }) => ({
      dip,
      dati,
      mesi: mesi.map((m) => costruisciMese(dati, m)),
      estratti: estrattiMesi.map((lista) => lista.find((e) => e.dipendente.id === dip.id)).filter((e): e is EstrattoConPaghe => Boolean(e)),
      periodo: costruisciMesi(dati, mesi),
    }));
  return { oggi, mesi, periodo: periodoLeggibileMesi(mesi), progetti, dipendenti, pagineStimate };
}

/**
 * Progetti e dipendenti che entrano in una stampa del periodo (mesi interi "AAAA-MM"), con le regole dei filtri di
 * Esporta scritte in testa al file. La usano la stampa riassuntiva e, dal 14/12/2026, le metriche dei dipendenti
 * (servizi/metriche-dipendenti.ts), così le due stampe scelgono sempre le stesse persone con gli stessi filtri.
 */
export async function coinvoltiNelPeriodo(prisma: PrismaClient, mesi: string[], filtri: Pick<FiltriStampa, 'dipendenteIds' | 'progettoIds'>): Promise<{ idProgetti: number[]; idDipendenti: number[] }> {
  const da = limitiMese(mesi[0]).da;
  const a = limitiMese(mesi[mesi.length - 1]).a;
  const sceltiP = new Set(filtri.progettoIds);
  const sceltiD = new Set(filtri.dipendenteIds);

  // Chi ha lavorato su cosa nel periodo: ore di Copilota e righe dei mesi inseriti a mano.
  const [ore, storici, assenze] = await Promise.all([
    prisma.registrazioneOraria.groupBy({ by: ['dipendenteId', 'progettoId'], where: { data: { gte: da, lte: a } } }),
    prisma.meseStorico.findMany({ where: { mese: { in: mesi } }, select: { dipendenteId: true, righe: true } }),
    prisma.assenza.findMany({ where: { stato: 'APPROVATA', dataInizio: { lte: a }, dataFine: { gte: da } }, select: { dipendenteId: true } }),
  ]);
  const coppie = [
    ...ore.map((x) => ({ dipendenteId: x.dipendenteId, progettoId: x.progettoId })),
    ...storici.flatMap((s) => righeStoricoDaTesto(s.righe).flatMap((r) => (r.progettoId != null && Object.values(r.minuti).some((x) => x > 0) ? [{ dipendenteId: s.dipendenteId, progettoId: r.progettoId }] : []))),
  ];

  const idProgetti = sceltiP.size ? [...sceltiP] : [...new Set(coppie.filter((c) => !sceltiD.size || sceltiD.has(c.dipendenteId)).map((c) => c.progettoId))];
  const idDipendenti = sceltiD.size
    ? [...sceltiD]
    : sceltiP.size
      ? [...new Set(coppie.filter((c) => sceltiP.has(c.progettoId)).map((c) => c.dipendenteId))]
      : [...new Set([...coppie.map((c) => c.dipendenteId), ...assenze.map((x) => x.dipendenteId), ...storici.map((s) => s.dipendenteId)])];
  return { idProgetti, idDipendenti };
}

/** «dicembre 2026» per un mese, «da gennaio 2026 a dicembre 2026» per più mesi. */
export function periodoLeggibileMesi(mesi: string[]): string {
  return mesi.length === 1 ? meseLeggibile(mesi[0]) : `da ${meseLeggibile(mesi[0])} a ${meseLeggibile(mesi[mesi.length - 1])}`;
}
