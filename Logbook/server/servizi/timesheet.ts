// "><(((º> sabusabu <º)))><"
/**
 * Dati del timesheet di un dipendente (richiesta del 12/12/2026, calcolo in comune/timesheet.ts): carica dal
 * database tutto quello che il calcolo usa, per un dipendente solo. È qui che il timesheet si «interconnette»
 * alle informazioni del dipendente: ore registrate (calendario, timbrature, caposquadra, orario generale,
 * import), assenze approvate, contratto (ore settimanali, assunzione, cessazione), paghe per periodo,
 * progetti assegnati e festività; più le tre tabelle nuove (tariffe per progetto, presenze da cartellino,
 * mesi inseriti a mano).
 *
 * Carica tutta la storia del dipendente e non un mese solo: il riepilogo per anno e l'andamento dei 12 mesi
 * servono insieme al mese, e per una persona sono poche migliaia di righe al massimo.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { durataMinuti } from '../../comune/orari';
import { righeStoricoDaTesto, type DatiTimesheet } from '../../comune/timesheet';

export type DipendenteTimesheet = { id: number; matricola: string; nome: string; cognome: string; oreSettimanali: number; dataAssunzione: string; dataCessazione: string | null; stato: string };

/** Dati del timesheet del dipendente, o null se il dipendente non esiste. */
export async function caricaDatiTimesheet(prisma: PrismaClient, dipendenteId: number, oggi: string): Promise<{ dipendente: DipendenteTimesheet; dati: DatiTimesheet } | null> {
  const dip = await prisma.dipendente.findUnique({
    where: { id: dipendenteId },
    include: {
      paghe: { orderBy: { dalMese: 'asc' }, select: { dalMese: true, alMese: true, lordoCent: true, nettoCent: true } },
      tariffeProgetto: { orderBy: [{ progettoId: 'asc' }, { dalMese: 'asc' }] },
      assegnazioni: { select: { progettoId: true } },
    },
  });
  if (!dip) return null;
  const [progetti, fasce, assenze, festivita, presenze, storico] = await Promise.all([
    prisma.progetto.findMany({ select: { id: true, codice: true, nome: true, dataInizio: true, dataFine: true } }),
    prisma.registrazioneOraria.findMany({ where: { dipendenteId }, select: { data: true, progettoId: true, oraInizio: true, oraFine: true } }),
    prisma.assenza.findMany({ where: { dipendenteId, stato: 'APPROVATA' }, select: { tipo: true, dataInizio: true, dataFine: true, minutiPermesso: true } }),
    prisma.festivita.findMany({ select: { data: true, descrizione: true } }),
    prisma.presenzaCartellino.findMany({ where: { dipendenteId }, select: { data: true, minuti: true } }),
    prisma.meseStorico.findMany({ where: { dipendenteId }, select: { mese: true, righe: true } }),
  ]);
  return {
    dipendente: {
      id: dip.id,
      matricola: dip.matricola,
      nome: dip.nome,
      cognome: dip.cognome,
      oreSettimanali: dip.oreSettimanali,
      dataAssunzione: dip.dataAssunzione,
      dataCessazione: dip.dataCessazione,
      stato: dip.stato,
    },
    dati: {
      oggi,
      dipendente: { oreSettimanali: dip.oreSettimanali, dataAssunzione: dip.dataAssunzione, dataCessazione: dip.dataCessazione },
      paghe: dip.paghe,
      tariffe: dip.tariffeProgetto.map((t) => ({ progettoId: t.progettoId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent })),
      progetti: new Map(progetti.map((p) => [p.id, p])),
      assegnati: dip.assegnazioni.map((a) => a.progettoId),
      fasce: fasce.map((f) => ({ data: f.data, progettoId: f.progettoId, minuti: durataMinuti(f.oraInizio, f.oraFine) })),
      assenze,
      // Una festività per giorno basta al calcolo (nazionale, locale o aziendale: il nome serve solo a vista).
      festivita: new Map(festivita.map((f) => [f.data, f.descrizione])),
      presenze: new Map(presenze.map((p) => [p.data, p.minuti])),
      storico: new Map(storico.map((s) => [s.mese, righeStoricoDaTesto(s.righe)])),
    },
  };
}
