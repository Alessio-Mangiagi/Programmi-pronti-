// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/importa (solo HR): import delle ore da Excel.
 *
 * - GET  /modello    scarica il modello .xlsx (esempio, istruzioni, elenchi validi)
 * - POST /anteprima  corpo = il file .xlsx così com'è (application/octet-stream):
 *                    restituisce ogni riga con i suoi errori, senza scrivere nulla
 * - POST /conferma   stesso file: lo ricontrolla e, solo se non ha errori, importa tutte le
 *                    righe in un'unica transazione (origine IMPORT_EXCEL); altrimenti 400
 *                    con l'anteprima degli errori. Dal 03/12/2026, col foglio «Dati» dei
 *                    riepiloghi, nella stessa transazione anche correzioni e cancellazioni.
 *
 * Il file viaggia due volte (anteprima e conferma) invece di tenerlo in memoria sul
 * server: niente stato da ripulire e la conferma vede sempre i dati aggiornati (es. ore
 * inserite da qualcuno fra anteprima e conferma).
 */
import express, { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { formattaData } from '../../comune/date';
import { ErroreHttp, richiestaNonValida } from '../errori';
import { richiediAdmin } from '../middleware';
import { inviaExcel } from '../servizi/excel';
import { analizzaFile, creaModello, salvaOre, type EsitoAnalisi } from '../servizi/import-ore';

/**
 * Righe al massimo nella risposta dell'anteprima (04/12/2026, test di carico): 19.800 righe facevano una
 * risposta di 4,9 MB, oltre il limite di 4,5 MB delle funzioni di Vercel, e pesante da mostrare. Si mandano
 * prima le righe con errori, poi quelle che cambiano qualcosa, poi le altre; i conteggi restano completi.
 */
export const MAX_RIGHE_ANTEPRIMA = 2000;

/** Toglie dalla risposta gli id interni usati solo per la conferma e taglia le righe oltre il massimo. */
const perInterfaccia = (esito: EsitoAnalisi) => {
  const priorita = (r: EsitoAnalisi['righe'][number]) => (r.errori.length ? 0 : r.azione && r.azione !== 'invariata' && !r.ignorata ? 1 : 2);
  const scelte = esito.righe.length <= MAX_RIGHE_ANTEPRIMA
    ? esito.righe
    : [...esito.righe].sort((a, b) => priorita(a) - priorita(b) || a.riga - b.riga).slice(0, MAX_RIGHE_ANTEPRIMA).sort((a, b) => a.riga - b.riga);
  return {
    ...esito,
    righe: scelte.map(({ dipendenteId: _d, progettoId: _p, dataPrima: _dp, ...r }) => r),
    righeNonMostrate: esito.righe.length - scelte.length,
  };
};

export function rotteImporta(prisma: PrismaClient, oggi: () => string) {
  const router = Router();
  router.use(richiediAdmin);
  const corpoFile = express.raw({ type: 'application/octet-stream', limit: '10mb' });

  const fileDaRichiesta = (corpo: unknown): Buffer => {
    if (!Buffer.isBuffer(corpo) || corpo.length === 0) throw richiestaNonValida('Nessun file ricevuto');
    return corpo;
  };

  router.get('/modello', async (_req, res) => {
    const libro = await creaModello(prisma, oggi());
    await inviaExcel(res, libro, 'Copilota - modello import ore.xlsx');
  });

  router.post('/anteprima', corpoFile, async (req, res) => {
    res.json(perInterfaccia(await analizzaFile(prisma, fileDaRichiesta(req.body), oggi())));
  });

  router.post('/conferma', corpoFile, async (req, res) => {
    const esito = await analizzaFile(prisma, fileDaRichiesta(req.body), oggi());
    if (!esito.importabile) {
      res.status(400).json({ errore: esito.erroreFile ?? 'Il file contiene errori: nessuna riga importata', ...perInterfaccia(esito) });
      return;
    }
    let salvate: Awaited<ReturnType<typeof salvaOre>>;
    try {
      salvate = await salvaOre(prisma, esito);
    } catch (e) {
      if (e instanceof ErroreHttp) throw e; // mese chiuso (409)
      console.error('[logbook] import fallito:', e);
      throw new ErroreHttp(500, 'Import non riuscito: nessuna riga è stata salvata');
    }
    const ordinate = salvate.date;
    res.json({
      importate: salvate.nuove,
      modificate: salvate.modificate,
      eliminate: salvate.eliminate,
      minuti: esito.riepilogo.minuti,
      periodo: `dal ${formattaData(ordinate[0])} al ${formattaData(ordinate[ordinate.length - 1])}`,
    });
  });

  return router;
}
