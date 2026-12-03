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
import { analizzaFile, creaModello, type EsitoAnalisi } from '../servizi/import-ore';
import { controllaMesiAperti } from '../servizi/mesi-chiusi';

/** Toglie dalla risposta gli id interni usati solo per la conferma. */
const perInterfaccia = (esito: EsitoAnalisi) => ({
  ...esito,
  righe: esito.righe.map(({ dipendenteId: _d, progettoId: _p, ...r }) => r),
});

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
    const valide = esito.righe.filter((r) => !r.ignorata);
    const nuove = valide.filter((r) => r.azione === 'nuova');
    const modificate = valide.filter((r) => r.azione === 'modificata');
    const eliminate = valide.filter((r) => r.azione === 'eliminata');
    // Giorno 37: nessuna riga in un mese chiuso da HR (tutto o niente, come il resto dell'import).
    // Dal 03/12/2026 contano anche le date di prima delle fasce corrette o cancellate.
    const date = [...nuove, ...modificate].map((r) => r.data!).concat([...modificate, ...eliminate].map((r) => r.dataPrima!));
    await controllaMesiAperti(prisma, date);
    try {
      // Tutto in una transazione: o si applica l'intero file o nulla.
      await prisma.$transaction([
        ...(eliminate.length ? [prisma.registrazioneOraria.deleteMany({ where: { id: { in: eliminate.map((r) => r.idFascia!) } } })] : []),
        ...modificate.map((r) =>
          prisma.registrazioneOraria.update({
            where: { id: r.idFascia! },
            data: { dipendenteId: r.dipendenteId!, progettoId: r.progettoId!, data: r.data!, oraInizio: r.oraInizio!, oraFine: r.oraFine!, note: r.note },
          }),
        ),
        ...(nuove.length
          ? [
              prisma.registrazioneOraria.createMany({
                data: nuove.map((r) => ({
                  dipendenteId: r.dipendenteId!,
                  progettoId: r.progettoId!,
                  data: r.data!,
                  oraInizio: r.oraInizio!,
                  oraFine: r.oraFine!,
                  note: r.note,
                  origine: 'IMPORT_EXCEL' as const,
                })),
              }),
            ]
          : []),
      ]);
    } catch (e) {
      console.error('[logbook] import fallito:', e);
      throw new ErroreHttp(500, 'Import non riuscito: nessuna riga è stata salvata');
    }
    const ordinate = [...date].sort();
    res.json({
      importate: nuove.length,
      modificate: modificate.length,
      eliminate: eliminate.length,
      minuti: esito.riepilogo.minuti,
      periodo: `dal ${formattaData(ordinate[0])} al ${formattaData(ordinate[ordinate.length - 1])}`,
    });
  });

  return router;
}
