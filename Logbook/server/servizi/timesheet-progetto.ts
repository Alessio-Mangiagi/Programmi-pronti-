// "><(((º> sabusabu <º)))><"
/**
 * Dati del timesheet di un PROGETTO (12/12/2026 sera, calcolo in comune/timesheet-progetto.ts): il progetto e, per
 * ogni dipendente che c'entra, i dati del suo timesheet (servizi/timesheet.ts#caricaDatiTimesheetMolti). Sono gli
 * stessi dati del timesheet del dipendente, così le ore e i costi del progetto sono quelli che si vedono nei
 * timesheet dei dipendenti, mesi inseriti a mano compresi.
 *
 * Dipendenti del progetto: gli assegnati, chi ha ore registrate sul progetto e chi lo ha in una riga di un mese
 * inserito a mano (anche se oggi non è più assegnato). Lo usano la sezione «Timesheet del progetto» della scheda
 * progetto (rotte/timesheet-progetti.ts) e la stampa riassuntiva di Esporta.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { righeStoricoDaTesto } from '../../comune/timesheet';
import type { DatiTimesheetProgetto } from '../../comune/timesheet-progetto';
import { caricaDatiTimesheetMolti } from './timesheet';

/** Campi del progetto che il timesheet del progetto mostra. */
const CAMPI_PROGETTO = {
  id: true,
  codice: true,
  nome: true,
  cliente: true,
  stato: true,
  dataInizio: true,
  dataFine: true,
  maxMinutiGiorno: true,
  preventivoManodoperaCent: true,
  preventivoOre: true,
} as const;

/**
 * Dati del timesheet di più progetti (null per id = tutti), per id. Una sola lettura dei dipendenti per tutti i
 * progetti: la stampa riassuntiva ne chiede molti insieme.
 */
export async function caricaDatiTimesheetProgetti(prisma: PrismaClient, progettoIds: readonly number[] | null, oggi: string): Promise<Map<number, DatiTimesheetProgetto>> {
  const filtro = progettoIds ? { id: { in: [...progettoIds] } } : {};
  const progetti = await prisma.progetto.findMany({ where: filtro, select: CAMPI_PROGETTO });
  const risultato = new Map<number, DatiTimesheetProgetto>();
  if (!progetti.length) return risultato;
  const ids = progetti.map((p) => p.id);
  const [assegnazioni, conOre, storici] = await Promise.all([
    prisma.assegnazioneProgetto.findMany({ where: { progettoId: { in: ids } }, select: { progettoId: true, dipendenteId: true } }),
    prisma.registrazioneOraria.groupBy({ by: ['progettoId', 'dipendenteId'], where: { progettoId: { in: ids } } }),
    // Le righe dei mesi a mano sono JSON: si leggono tutte e si guarda il progetto di ogni riga (tabella piccola).
    prisma.meseStorico.findMany({ select: { dipendenteId: true, righe: true } }),
  ]);

  // Per progetto: dipendenti assegnati e dipendenti che c'entrano (assegnati, con ore, in un mese a mano).
  const assegnati = new Map<number, Set<number>>(ids.map((id) => [id, new Set<number>()]));
  const coinvolti = new Map<number, Set<number>>(ids.map((id) => [id, new Set<number>()]));
  for (const a of assegnazioni) {
    assegnati.get(a.progettoId)!.add(a.dipendenteId);
    coinvolti.get(a.progettoId)!.add(a.dipendenteId);
  }
  for (const r of conOre) coinvolti.get(r.progettoId)?.add(r.dipendenteId);
  for (const s of storici) for (const r of righeStoricoDaTesto(s.righe)) if (r.progettoId != null) coinvolti.get(r.progettoId)?.add(s.dipendenteId);

  const tutti = [...new Set([...coinvolti.values()].flatMap((s) => [...s]))];
  const dati = await caricaDatiTimesheetMolti(prisma, tutti, oggi);
  // Festività: le stesse per tutti; senza dipendenti si leggono a parte (servono alle colonne dei giorni).
  const festivita = dati.size ? [...dati.values()][0].dati.festivita : new Map((await prisma.festivita.findMany({ select: { data: true, descrizione: true } })).map((f) => [f.data, f.descrizione]));

  for (const p of progetti) {
    const dipendenti = [...coinvolti.get(p.id)!].flatMap((id) => {
      const x = dati.get(id);
      return x ? [{ id, matricola: x.dipendente.matricola, nome: x.dipendente.nome, cognome: x.dipendente.cognome, assegnato: assegnati.get(p.id)!.has(id), dati: x.dati }] : [];
    });
    risultato.set(p.id, { oggi, progetto: { ...p, stato: String(p.stato) }, dipendenti, festivita });
  }
  return risultato;
}

/** Dati del timesheet di un progetto, o null se il progetto non esiste. */
export async function caricaDatiTimesheetProgetto(prisma: PrismaClient, progettoId: number, oggi: string): Promise<DatiTimesheetProgetto | null> {
  return (await caricaDatiTimesheetProgetti(prisma, [progettoId], oggi)).get(progettoId) ?? null;
}
