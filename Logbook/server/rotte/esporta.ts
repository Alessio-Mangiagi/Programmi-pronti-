// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/esporta (solo HR): estrazioni Excel con filtri.
 *
 * Corpo JSON di ogni chiamata: { da, a, dipendenteIds: number[], progettoIds: number[] }
 * (liste vuote = tutti; periodo massimo 400 giorni).
 * - POST /riepilogo    numeri del periodo da mostrare prima di scaricare (stessi totali)
 * - POST /calendario   report "calendario lavorato" (.xlsx)
 * - POST /progetti     report "ore per progetto" (.xlsx)
 * - POST /stampa-riassuntiva/pdf|excel  stampa riassuntiva (12/12/2026): corpo { da, a, dipendenteIds, progettoIds },
 *   mesi interi (al massimo 12), prima i progetti poi i dipendenti; vedi servizi/stampa-riassuntiva.ts
 * - POST /metriche/pdf|excel  metriche dei dipendenti (14/12/2026): stesso corpo e stessi dipendenti della stampa
 *   riassuntiva; per ognuno totale per anno dal 2020, progetti anno per anno, mese per mese del periodo, presenze e
 *   assenze, una tabella per pagina; vedi servizi/metriche-dipendenti.ts
 */
import { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { richiediAdmin } from '../middleware';
import { inviaExcel, inviaPdf } from '../servizi/excel';
import { caricaEstratti, creaExcelMeseCalendario, creaExcelMeseGiorni, nomeMese, schemaFiltriMese } from '../servizi/estratto-mese';
import { caricaMetricheDipendenti, schemaMetriche } from '../servizi/metriche-dipendenti';
import { creaExcelMetriche } from '../servizi/metriche-dipendenti-excel';
import { creaPdfMetriche } from '../servizi/metriche-dipendenti-pdf';
import { caricaDatiReport, creaReportCalendario, creaReportProgetti, schemaFiltriReport } from '../servizi/report';
import { creaCsvConsulente, creaExcelConsulente, inviaCsv } from '../servizi/report-consulente';
import { caricaStampaRiassuntiva, schemaStampaRiassuntiva } from '../servizi/stampa-riassuntiva';
import { creaExcelStampaRiassuntiva } from '../servizi/stampa-riassuntiva-excel';
import { creaPdfStampaRiassuntiva } from '../servizi/stampa-riassuntiva-pdf';

/** `oggi` (da app.ts) serve alla stampa riassuntiva: i giorni futuri non hanno ore e il «costo fino a oggi» si ferma lì. */
export function rotteEsporta(prisma: PrismaClient, oggi: () => string) {
  const router = Router();
  router.use(richiediAdmin);

  router.post('/riepilogo', async (req, res) => {
    const dati = await caricaDatiReport(prisma, schemaFiltriReport.parse(req.body));
    res.json({
      dipendenti: dati.dipendenti.length,
      fasce: dati.fasce.length,
      minuti: dati.totali.totale,
      perDipendente: dati.dipendenti.map((d) => ({ id: d.id, nome: `${d.cognome} ${d.nome}`, minuti: dati.totali.perDipendente[d.id] ?? 0 })),
    });
  });

  // --- File per il consulente paghe (Giorno 44): una riga per dipendente e giorno ---
  router.post('/consulente', async (req, res) => {
    const filtri = schemaFiltriReport.parse(req.body);
    await inviaExcel(res, creaExcelConsulente(await caricaDatiReport(prisma, filtri)), `Copilota - presenze per il consulente ${filtri.da} ${filtri.a}.xlsx`);
  });

  router.post('/consulente-csv', async (req, res) => {
    const filtri = schemaFiltriReport.parse(req.body);
    inviaCsv(res, creaCsvConsulente(await caricaDatiReport(prisma, filtri)), `Copilota - presenze per il consulente ${filtri.da} ${filtri.a}.csv`);
  });

  router.post('/calendario', async (req, res) => {
    const filtri = schemaFiltriReport.parse(req.body);
    const libro = creaReportCalendario(await caricaDatiReport(prisma, filtri));
    await inviaExcel(res, libro, `Copilota - calendario lavorato ${filtri.da} ${filtri.a}.xlsx`);
  });

  // --- Estratti mensili (23/11/2026): corpo { mese: "AAAA-MM", dipendenteIds, progettoIds } ---

  /** Dati per l'anteprima a schermo e la stampa/PDF (stessi numeri degli Excel). */
  router.post('/mese', async (req, res) => {
    const filtri = schemaFiltriMese.parse(req.body);
    res.json({ mese: filtri.mese, nomeMese: nomeMese(filtri.mese), estratti: await caricaEstratti(prisma, filtri) });
  });

  router.post('/mese/calendario', async (req, res) => {
    const filtri = schemaFiltriMese.parse(req.body);
    const libro = creaExcelMeseCalendario(await caricaEstratti(prisma, filtri));
    await inviaExcel(res, libro, `Copilota - mese a calendario ${filtri.mese}.xlsx`);
  });

  router.post('/mese/giorni', async (req, res) => {
    const filtri = schemaFiltriMese.parse(req.body);
    const libro = creaExcelMeseGiorni(await caricaEstratti(prisma, filtri));
    await inviaExcel(res, libro, `Copilota - giorni e costi ${filtri.mese}.xlsx`);
  });

  router.post('/progetti', async (req, res) => {
    const filtri = schemaFiltriReport.parse(req.body);
    const libro = creaReportProgetti(await caricaDatiReport(prisma, filtri));
    await inviaExcel(res, libro, `Copilota - ore per progetto ${filtri.da} ${filtri.a}.xlsx`);
  });

  // --- Stampa riassuntiva (12/12/2026): tutto il periodo diviso per progetto e per dipendente, in un PDF o in un Excel ---

  /** Nome del file: periodo in mesi (es. «2026-10 2026-12»), uguale per PDF ed Excel. */
  const nomeStampa = (mesi: string[], est: string) => `Copilota - stampa riassuntiva ${mesi[0]}${mesi.length > 1 ? ` ${mesi[mesi.length - 1]}` : ''}.${est}`;

  router.post('/stampa-riassuntiva/pdf', async (req, res) => {
    const dati = await caricaStampaRiassuntiva(prisma, schemaStampaRiassuntiva.parse(req.body), oggi());
    inviaPdf(res, await creaPdfStampaRiassuntiva(dati, req.utente!.username), nomeStampa(dati.mesi, 'pdf'));
  });

  router.post('/stampa-riassuntiva/excel', async (req, res) => {
    const dati = await caricaStampaRiassuntiva(prisma, schemaStampaRiassuntiva.parse(req.body), oggi());
    await inviaExcel(res, creaExcelStampaRiassuntiva(dati, req.utente!.username), nomeStampa(dati.mesi, 'xlsx'));
  });

  // --- Metriche dei dipendenti (14/12/2026): per ognuno una tabella per pagina, tutti i progetti; vedi servizi/metriche-dipendenti.ts ---

  /** Nome del file: periodo della tabella mese per mese (es. «2026-10 2026-12»). */
  const nomeMetriche = (mesi: string[], est: string) => `Copilota - metriche dipendenti ${mesi[0]}${mesi.length > 1 ? ` ${mesi[mesi.length - 1]}` : ''}.${est}`;

  router.post('/metriche/pdf', async (req, res) => {
    const dati = await caricaMetricheDipendenti(prisma, schemaMetriche.parse(req.body), oggi());
    inviaPdf(res, await creaPdfMetriche(dati, req.utente!.username), nomeMetriche(dati.mesi, 'pdf'));
  });

  router.post('/metriche/excel', async (req, res) => {
    const dati = await caricaMetricheDipendenti(prisma, schemaMetriche.parse(req.body), oggi());
    await inviaExcel(res, creaExcelMetriche(dati, req.utente!.username), nomeMetriche(dati.mesi, 'xlsx'));
  });

  return router;
}
