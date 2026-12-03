// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/riepiloghi (solo HR, 03/12/2026): riepiloghi personalizzabili a schermo, in stampa e in Excel.
 *
 * Corpo di /dati e /excel: { da, a, dipendenteIds, progettoIds, config } (filtri come gli altri report,
 * periodo massimo 400 giorni; config = comune/riepiloghi-output.ts#schemaConfigOutput).
 * - POST /dati          numeri delle viste (calendario, per dipendente, per progetto, incrocio)
 * - POST /excel         file .xlsx con il foglio «Dati» da modificare e ricaricare (Importa)
 * - GET  /modelli       modelli salvati
 * - PUT  /modelli       salva un modello (stesso nome = lo sovrascrive)
 * - DELETE /modelli/:id toglie un modello
 */
import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client';
import { schemaConfigOutput, schemaModelloSalvato } from '../../comune/riepiloghi-output';
import { nonTrovato } from '../errori';
import { idDaParametro, richiediAdmin } from '../middleware';
import { inviaExcel } from '../servizi/excel';
import { schemaFiltriReport } from '../servizi/report';
import { caricaRiepilogo, perSchermo } from '../servizi/riepiloghi';
import { creaExcelRiepiloghi } from '../servizi/riepiloghi-excel';

const MAX_MODELLI = 100;

const schemaRichiesta = z.object({ config: schemaConfigOutput.default(schemaConfigOutput.parse({})) }).passthrough();

function leggi(corpo: unknown) {
  const filtri = schemaFiltriReport.parse(corpo);
  const { config } = schemaRichiesta.parse(corpo ?? {});
  return { filtri, config };
}

export function rotteRiepiloghi(prisma: PrismaClient) {
  const router = Router();
  router.use(richiediAdmin);

  router.post('/dati', async (req, res) => {
    const { filtri, config } = leggi(req.body);
    res.json(perSchermo(await caricaRiepilogo(prisma, filtri, config)));
  });

  router.post('/excel', async (req, res) => {
    const { filtri, config } = leggi(req.body);
    const libro = creaExcelRiepiloghi(await caricaRiepilogo(prisma, filtri, config), config);
    await inviaExcel(res, libro, `Copilota - riepiloghi ${filtri.da} ${filtri.a}.xlsx`);
  });

  router.get('/modelli', async (_req, res) => {
    const modelli = await prisma.modelloRiepilogo.findMany({ orderBy: { nome: 'asc' } });
    res.json(
      modelli.flatMap((m) => {
        // Un modello illeggibile (scritto da una versione futura o rovinato) non blocca gli altri.
        const letto = schemaModelloSalvato.omit({ nome: true }).safeParse(JSON.parse(m.config));
        return letto.success ? [{ id: m.id, nome: m.nome, ...letto.data, salvatoDa: m.salvatoDa, aggiornatoIl: m.aggiornatoIl }] : [];
      }),
    );
  });

  router.put('/modelli', async (req, res) => {
    const { nome, ...resto } = schemaModelloSalvato.parse(req.body);
    const esiste = await prisma.modelloRiepilogo.findUnique({ where: { nome } });
    if (!esiste && (await prisma.modelloRiepilogo.count()) >= MAX_MODELLI) {
      res.status(409).json({ errore: `Ci sono già ${MAX_MODELLI} modelli: togline qualcuno prima di salvarne altri` });
      return;
    }
    const config = JSON.stringify(resto);
    const salvatoDa = req.utente!.username;
    const m = await prisma.modelloRiepilogo.upsert({ where: { nome }, create: { nome, config, salvatoDa }, update: { config, salvatoDa } });
    res.status(esiste ? 200 : 201).json({ id: m.id, nome: m.nome, ...resto, salvatoDa, aggiornatoIl: m.aggiornatoIl });
  });

  router.delete('/modelli/:id', async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const m = await prisma.modelloRiepilogo.findUnique({ where: { id } });
    if (!m) throw nonTrovato('Modello');
    await prisma.modelloRiepilogo.delete({ where: { id } });
    res.json({ ok: true });
  });

  return router;
}
