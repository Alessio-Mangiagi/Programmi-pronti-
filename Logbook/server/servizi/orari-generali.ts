// "><(((º> sabusabu <º)))><"
/**
 * Proposte dell'orario generale (11/12/2026): per ogni orario generale (tabella OrarioGenerale) e ogni
 * giorno di un periodo, decide se quel giorno va proposto a HR e con quali fasce. Le proposte non si
 * salvano mai: si ricalcolano a ogni richiesta, così seguono da sole ferie approvate, festività nuove,
 * ore inserite a mano e mesi chiusi. Lo usano le rotte /api/orari-generali (griglia di Presenze e
 * della pagina del progetto, Dashboard, convalida).
 *
 * Un giorno NON si propone se:
 * - è prima di `dataInizio` dell'orario;
 * - non passa le regole di ogni ora (servizi/regole-ore.ts): sabato, domenica, festivo, ferie o
 *   malattia approvate, fuori dal rapporto di lavoro, progetto chiuso o non aperto, dipendente non
 *   più assegnato al progetto;
 * - HR l'ha già deciso (ConvalidaOrario: convalidato o scartato);
 * - il dipendente ha già ore su quel progetto quel giorno (inserite a mano, timbrate, importate);
 * - il mese è chiuso da HR.
 *
 * Le fasce proposte si adattano alla giornata (comune/orario-generale.ts, adattaFasce): si tolgono i
 * tratti già occupati da ore su altri progetti o da altre proposte dello stesso giorno (in ordine di
 * orario, il più vecchio prima) e si taglia dalla fine quello che supera il tetto da contratto
 * (ore settimanali / 5, meno le ore già fatte e i permessi approvati) o il massimo del progetto.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { aggiungiGiorni, intervalloDate } from '../../comune/date';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { adattaFasce, fasceDaTesto, minutiFasce, type FasciaOraria, type PropostaOrario } from '../../comune/orario-generale';
import { minutiMassimiGiorno } from '../../comune/registrazioni';
import { caricaContestoOre, erroriRegole } from './regole-ore';

/** Giorni massimi di un periodo di proposte (la Dashboard guarda gli ultimi 62 giorni, la griglia un mese). */
export const GIORNI_MASSIMI_PROPOSTE = 93;

/**
 * Proposte del periodo `da`–`a` (compresi). Filtri facoltativi: dipendenti e progetto. Anche con il
 * filtro sul progetto si caricano tutti gli orari dei dipendenti coinvolti, perché una proposta su un
 * altro progetto occupa la stessa giornata e riduce questa.
 */
export async function calcolaProposte(
  prisma: PrismaClient,
  opzioni: { da: string; a: string; oggi: string; dipendenteIds?: number[]; progettoId?: number },
): Promise<PropostaOrario[]> {
  const { da, a, oggi } = opzioni;
  if (a < da) return [];
  const filtrati = await prisma.orarioGenerale.findMany({
    where: {
      dataInizio: { lte: a },
      ...(opzioni.progettoId ? { progettoId: opzioni.progettoId } : {}),
      ...(opzioni.dipendenteIds ? { dipendenteId: { in: opzioni.dipendenteIds } } : {}),
    },
    select: { dipendenteId: true },
  });
  const dipendenteIds = [...new Set(filtrati.map((o) => o.dipendenteId))];
  if (!dipendenteIds.length) return [];

  const orari = await prisma.orarioGenerale.findMany({
    where: { dipendenteId: { in: dipendenteIds }, dataInizio: { lte: a } },
    include: { progetto: { select: { codice: true, maxMinutiGiorno: true } } },
    orderBy: { id: 'asc' },
  });
  const [ctx, registrate, decisioni, chiusi, permessi] = await Promise.all([
    // "Oggi" lontano: qui i giorni futuri non sono un errore, diventano proposte in anteprima.
    caricaContestoOre(prisma, { dipendenteIds, da, a, oggi: '9999-12-31' }),
    prisma.registrazioneOraria.findMany({ where: { dipendenteId: { in: dipendenteIds }, data: { gte: da, lte: a } }, select: { dipendenteId: true, progettoId: true, data: true, oraInizio: true, oraFine: true } }),
    prisma.convalidaOrario.findMany({ where: { orarioId: { in: orari.map((o) => o.id) }, data: { gte: da, lte: a } }, select: { orarioId: true, data: true } }),
    prisma.meseChiuso.findMany({ select: { mese: true } }),
    prisma.assenza.findMany({
      where: { dipendenteId: { in: dipendenteIds }, tipo: 'PERMESSO', stato: 'APPROVATA', dataInizio: { lte: a }, dataFine: { gte: da } },
      select: { dipendenteId: true, dataInizio: true, dataFine: true, minutiPermesso: true },
    }),
  ]);

  const chiave = (dipendenteId: number, data: string) => `${dipendenteId}|${data}`;
  const occupatePerGiorno = new Map<string, (FasciaOraria & { progettoId: number })[]>();
  for (const r of registrate) occupatePerGiorno.set(chiave(r.dipendenteId, r.data), [...(occupatePerGiorno.get(chiave(r.dipendenteId, r.data)) ?? []), r]);
  const decise = new Set(decisioni.map((d) => `${d.orarioId}|${d.data}`));
  const mesiChiusi = new Set(chiusi.map((m) => m.mese));

  const proposte: PropostaOrario[] = [];
  for (const data of intervalloDate(da, a)) {
    if (mesiChiusi.has(data.slice(0, 7))) continue;
    for (const o of orari) {
      if (data < o.dataInizio || decise.has(`${o.id}|${data}`)) continue;
      if (erroriRegole(ctx, { dipendenteId: o.dipendenteId, data, progettoId: o.progettoId }).length) continue;
      const giornata = occupatePerGiorno.get(chiave(o.dipendenteId, data)) ?? [];
      // Ore già presenti su questo progetto: il giorno è già stato sistemato a mano.
      if (giornata.some((f) => f.progettoId === o.progettoId)) continue;

      const dip = ctx.dipendenti.get(o.dipendenteId)!;
      // ore da contratto di quel giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026)
      const tetto = minutiMassimiGiorno(dip, data);
      const giaFatte = giornata.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
      const permesso = permessi.filter((p) => p.dipendenteId === o.dipendenteId && p.dataInizio <= data && data <= p.dataFine).reduce((s, p) => s + (p.minutiPermesso ?? 0), 0);
      const perTetto = tetto == null ? null : tetto - giaFatte - permesso;
      const perProgetto = o.progetto.maxMinutiGiorno;
      const disponibili = perTetto == null ? perProgetto : perProgetto == null ? perTetto : Math.min(perTetto, perProgetto);

      const previste = fasceDaTesto(o.fasce);
      const adattate = adattaFasce(previste, giornata, disponibili);
      // Spiegazione per HR, solo se la proposta è cambiata rispetto all'orario.
      const motivi: string[] = [];
      if (giaFatte > 0) motivi.push(`già ${formattaOre(giaFatte)} ore su altri progetti`);
      if (permesso > 0) motivi.push(`permesso di ${formattaOre(permesso)} ore`);
      if (adattate.ridottaAlTetto) {
        motivi.push(perProgetto != null && (perTetto == null || perProgetto < perTetto) ? `massimo del progetto ${formattaOre(perProgetto)} ore` : `massimo da contratto ${formattaOre(tetto!)} ore al giorno`);
      }
      const cambiata = adattate.minuti !== minutiFasce(previste) || adattate.tagliateSovrapposizioni;
      proposte.push({
        orarioId: o.id,
        dipendenteId: o.dipendenteId,
        progettoId: o.progettoId,
        data,
        fasce: adattate.fasce,
        minuti: adattate.minuti,
        minutiPrevisti: minutiFasce(previste),
        nota: adattate.minuti === 0 ? `Giornata già piena: ${motivi.join(', ') || 'nessun tempo libero'}` : cambiata ? `Ridotta: ${motivi.join(', ') || 'tratti già occupati'}` : null,
        futura: data > oggi,
      });
      // La proposta occupa la giornata: quelle dopo (altri progetti) non la sovrappongono.
      occupatePerGiorno.set(chiave(o.dipendenteId, data), [...giornata, ...adattate.fasce.map((f) => ({ ...f, progettoId: o.progettoId }))]);
    }
  }
  return proposte.filter((p) => (!opzioni.progettoId || p.progettoId === opzioni.progettoId) && (!opzioni.dipendenteIds || opzioni.dipendenteIds.includes(p.dipendenteId)));
}

/** Giorni fra due date compresi (per il limite del periodo). */
export const giorniFraDate = (da: string, a: string) => {
  let n = 0;
  for (let d = da; d <= a && n <= GIORNI_MASSIMI_PROPOSTE + 1; d = aggiungiGiorni(d, 1)) n++;
  return n;
};
