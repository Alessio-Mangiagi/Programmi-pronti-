// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/andamento (solo HR), 11/12/2026, proposta di interfaccia 9: i numeri dei grafici
 * della Dashboard sugli ultimi 12 mesi. Sola lettura, nessuna tabella nuova.
 *
 * - GET /mesi   per ognuno degli ultimi 12 mesi (il corrente fino a oggi):
 *               minutiLavorati  ore registrate da tutti i dipendenti;
 *               minutiAttesi    ore contrattuali: ore da contratto dei giorni lavorativi (lun-ven non
 *                               festivi) in forza, meno ferie, malattia e permessi approvati;
 *               minutiAssenze   ferie e malattia (alle ore da contratto del giorno) più i permessi.
 *               Ore da contratto del giorno: dal 14/12/2026 la ripartizione lunedì → venerdì della
 *               scheda (comune/orario-contratto.ts), prima ore settimanali / 5.
 *               In più `progetti`: ore e costo lordo di ogni progetto nei 12 mesi, dal più lavorato.
 *
 * I numeri vengono da caricaRiepilogo (servizi/riepiloghi.ts), la stessa base dei Riepiloghi e
 * delle estrazioni: stesse fasce, solo assenze approvate, costo con la paga del mese di ogni
 * giornata. Le ore attese seguono la regola della Dashboard (rotte/dashboard.ts) mese per mese;
 * a differenza della Dashboard, nel mese corrente conta anche oggi (il grafico è un consuntivo).
 */
import { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { dataIso, giorniNelMese } from '../../comune/date';
import { minutiContrattoGiorni, minutiContrattoGiorno, orarioSettimana } from '../../comune/orario-contratto';
import { giorniLavorativi } from '../../comune/riepiloghi';
import { CONFIG_PREDEFINITA } from '../../comune/riepiloghi-output';
import { richiediAdmin } from '../middleware';
import { caricaRiepilogo } from '../servizi/riepiloghi';

/** Quanti mesi mostra il grafico (il corrente compreso). */
export const MESI_ANDAMENTO = 12;

export function rotteAndamento(prisma: PrismaClient, oggi: () => string) {
  const router = Router();
  router.use(richiediAdmin);

  router.get('/mesi', async (_req, res) => {
    const giorno = oggi();
    const [anno, mese] = giorno.split('-').map(Number);
    // Primo giorno di 11 mesi fa: con il mese corrente fanno 12 mesi.
    const indice = anno * 12 + (mese - 1) - (MESI_ANDAMENTO - 1);
    const da = dataIso(Math.floor(indice / 12), (indice % 12) + 1, 1);
    const dati = await caricaRiepilogo(prisma, { da, a: giorno, dipendenteIds: [], progettoIds: [] }, { ...CONFIG_PREDEFINITA, colonneTempo: 'mese' });
    const festivi = new Set(Object.keys(dati.festivita));

    // Un elemento per mese, con gli estremi tagliati su oggi.
    const mesi = Array.from({ length: MESI_ANDAMENTO }, (_, i) => {
      const n = indice + i;
      const a = Math.floor(n / 12);
      const m = (n % 12) + 1;
      const inizio = dataIso(a, m, 1);
      const fineMese = dataIso(a, m, giorniNelMese(a, m));
      return { mese: inizio.slice(0, 7), da: inizio, a: fineMese < giorno ? fineMese : giorno, minutiLavorati: 0, minutiAttesi: 0, minutiAssenze: 0 };
    });
    const perMese = new Map(mesi.map((x) => [x.mese, x]));

    // Anagrafica (assunzione e cessazione) dalla base del riepilogo, per sapere chi era in forza.
    const anagrafica = new Map(dati.base.dipendenti.map((d) => [d.id, d]));
    for (const riga of dati.dipendenti) {
      for (const [chiave, minuti] of Object.entries(riga.perTempo)) {
        const x = perMese.get(chiave);
        if (x) x.minutiLavorati += minuti;
      }
      const d = anagrafica.get(riga.id);
      if (!d) continue;
      // ore da contratto di ogni giorno: ripartizione lunedì → venerdì della scheda (14/12/2026)
      const orario = orarioSettimana(d);
      const alGiorno = (g: string) => minutiContrattoGiorno(orario, g) ?? 0;
      for (const x of mesi) {
        const inizio = d.dataAssunzione > x.da ? d.dataAssunzione : x.da;
        const fine = d.dataCessazione && d.dataCessazione < x.a ? d.dataCessazione : x.a;
        if (inizio > fine) continue;
        const lavorativi = giorniLavorativi(inizio, fine, festivi);
        let assenze = 0;
        for (const g of lavorativi) {
          const assenza = riga.assenzePerGiorno[g];
          if (!assenza) continue;
          // Ferie e malattia tolgono la giornata intera (le ore di quel giorno), il permesso le sue ore.
          assenze += assenza.tipo === 'PERMESSO' ? (assenza.minuti ?? 0) : alGiorno(g);
        }
        x.minutiAttesi += Math.max(0, Math.round(minutiContrattoGiorni(orario, lavorativi) - assenze));
        x.minutiAssenze += Math.round(assenze);
      }
    }

    res.json({
      oggi: giorno,
      mesi: mesi.map(({ mese, minutiLavorati, minutiAttesi, minutiAssenze }) => ({ mese, minutiLavorati, minutiAttesi, minutiAssenze })),
      progetti: dati.progetti
        .filter((p) => p.minuti > 0)
        .sort((x, y) => y.minuti - x.minuti)
        .map((p) => ({ id: p.id, codice: p.codice, nome: p.nome, minuti: p.minuti, costoLordoCent: Math.round(p.costoLordo * 100) })),
    });
  });

  return router;
}
