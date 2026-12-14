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
 *
 * Dal 12/12/2026 sera (timesheet dei progetti e stampa riassuntiva di Esporta) gli stessi dati si caricano per
 * più dipendenti insieme con caricaDatiTimesheetMolti: una query per tabella con `in`, invece di sei query per
 * dipendente (sul database online ogni andata e ritorno costa decine di millisecondi).
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { durataMinuti } from '../../comune/orari';
import { righeStoricoDaTesto, type DatiTimesheet } from '../../comune/timesheet';

export type DipendenteTimesheet = { id: number; matricola: string; nome: string; cognome: string; oreSettimanali: number; dataAssunzione: string; dataCessazione: string | null; stato: string };

/** Dati del timesheet del dipendente, o null se il dipendente non esiste. */
export async function caricaDatiTimesheet(prisma: PrismaClient, dipendenteId: number, oggi: string): Promise<{ dipendente: DipendenteTimesheet; dati: DatiTimesheet } | null> {
  return (await caricaDatiTimesheetMolti(prisma, [dipendenteId], oggi)).get(dipendenteId) ?? null;
}

/**
 * Dati del timesheet di più dipendenti, per id (quelli che non esistono mancano dalla mappa). Progetti e festività
 * si caricano una volta e sono gli stessi oggetti per tutti.
 */
export async function caricaDatiTimesheetMolti(
  prisma: PrismaClient,
  dipendenteIds: readonly number[],
  oggi: string,
): Promise<Map<number, { dipendente: DipendenteTimesheet; dati: DatiTimesheet }>> {
  const ids = [...new Set(dipendenteIds)];
  const risultato = new Map<number, { dipendente: DipendenteTimesheet; dati: DatiTimesheet }>();
  if (!ids.length) return risultato;
  const dentro = { dipendenteId: { in: ids } };
  const [dipendenti, progetti, fasce, assenze, festivita, presenze, storico] = await Promise.all([
    prisma.dipendente.findMany({
      where: { id: { in: ids } },
      include: {
        paghe: { orderBy: { dalMese: 'asc' }, select: { dalMese: true, alMese: true, lordoCent: true, nettoCent: true } },
        tariffeProgetto: { orderBy: [{ progettoId: 'asc' }, { dalMese: 'asc' }] },
        assegnazioni: { select: { progettoId: true } },
      },
    }),
    prisma.progetto.findMany({ select: { id: true, codice: true, nome: true, dataInizio: true, dataFine: true } }),
    prisma.registrazioneOraria.findMany({ where: dentro, select: { dipendenteId: true, data: true, progettoId: true, oraInizio: true, oraFine: true } }),
    prisma.assenza.findMany({ where: { ...dentro, stato: 'APPROVATA' }, select: { dipendenteId: true, tipo: true, dataInizio: true, dataFine: true, minutiPermesso: true } }),
    prisma.festivita.findMany({ select: { data: true, descrizione: true } }),
    prisma.presenzaCartellino.findMany({ where: dentro, select: { dipendenteId: true, data: true, minuti: true } }),
    prisma.meseStorico.findMany({ where: dentro, select: { dipendenteId: true, mese: true, righe: true } }),
  ]);
  // Una festività per giorno basta al calcolo (nazionale, locale o aziendale: il nome serve solo a vista).
  const mappaFestivita = new Map(festivita.map((f) => [f.data, f.descrizione]));
  const mappaProgetti = new Map(progetti.map((p) => [p.id, p]));
  // Righe per dipendente: push e non spread, con migliaia di fasce lo spread a ogni riga sarebbe quadratico.
  const per = <T extends { dipendenteId: number }>(righe: T[]) => {
    const m = new Map<number, T[]>();
    for (const r of righe) {
      const lista = m.get(r.dipendenteId);
      if (lista) lista.push(r);
      else m.set(r.dipendenteId, [r]);
    }
    return m;
  };
  const fascePer = per(fasce);
  const assenzePer = per(assenze);
  const presenzePer = per(presenze);
  const storicoPer = per(storico);
  for (const dip of dipendenti) {
    risultato.set(dip.id, {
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
        // oreGiorni: ripartizione lunedì → venerdì delle ore da contratto (14/12/2026, comune/orario-contratto.ts)
        dipendente: { oreSettimanali: dip.oreSettimanali, oreGiorni: dip.oreGiorni, dataAssunzione: dip.dataAssunzione, dataCessazione: dip.dataCessazione },
        paghe: dip.paghe,
        tariffe: dip.tariffeProgetto.map((t) => ({ progettoId: t.progettoId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent })),
        progetti: mappaProgetti,
        assegnati: dip.assegnazioni.map((a) => a.progettoId),
        fasce: (fascePer.get(dip.id) ?? []).map((f) => ({ data: f.data, progettoId: f.progettoId, minuti: durataMinuti(f.oraInizio, f.oraFine) })),
        assenze: (assenzePer.get(dip.id) ?? []).map((a) => ({ tipo: a.tipo, dataInizio: a.dataInizio, dataFine: a.dataFine, minutiPermesso: a.minutiPermesso })),
        festivita: mappaFestivita,
        presenze: new Map((presenzePer.get(dip.id) ?? []).map((p) => [p.data, p.minuti])),
        storico: new Map((storicoPer.get(dip.id) ?? []).map((s) => [s.mese, righeStoricoDaTesto(s.righe)])),
      },
    });
  }
  return risultato;
}
