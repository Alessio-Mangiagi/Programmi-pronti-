// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/import-massivo (04/12/2026): solo per gli account autorizzati (servizi/import-massivo.ts,
 * `autorizzatiImportMassivo`: LOGBOOK_IMPORT_MASSIVO, oppure proprietari e LOGBOOK_ADMIN_USERNAME) con
 * ruolo di amministratore. Gli altri ricevono 403, anche se sono HR.
 *
 * - GET  /modello    modello .xlsx con un foglio per tipo (Dipendenti, Progetti, Assegnazioni, Assenze, Ore)
 * - POST /leggi      corpo = il file .xlsx: restituisce le righe di ogni foglio riconosciuto, come testo,
 *                    per riempire le griglie della pagina (non salva nulla)
 * - POST /anteprima  corpo = JSON { tipo, righe: string[][] } (inviato come byte, come i file, così vale
 *                    il limite di 10 MB e non quello di 1 MB dei moduli): controlla ogni riga
 * - POST /conferma   stesso corpo: ricontrolla e, senza errori, salva tutto in una transazione
 * - POST /documento/anteprima  corpo = { fogli: { dipendenti?, progetti?, assegnazioni?, assenze?, ore? } }:
 *                    controlla tutte le schede insieme, ognuna con i dati delle precedenti (04/12/2026)
 * - POST /documento/conferma   stesso corpo: salva tutto il documento insieme, o niente
 *
 * Dal 14/12/2026 (controllo di sicurezza, risposta 1b) le due conferme chiedono la convalida di HR quando salvano
 * malattie o infortuni, che entrano già approvati: nel JSON va anche `password`, la password di chi è collegato
 * (server/auth/convalida.ts). Senza, 428 con `serveConvalida` e `sanitarie` (quante sono) e niente salvato; le
 * anteprime dicono già quante sono (`sanitarie`), così l'interfaccia apre subito la finestra della password.
 */
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client';
import { COLONNE_MASSIVO, MAX_RIGHE_MASSIVO, TIPI_MASSIVO, type EsitoMassivo } from '../../comune/import-massivo';
import type { Convalidatore } from '../auth/convalida';
import { ErroreHttp, richiestaNonValida, vietato } from '../errori';
import { richiediAdmin } from '../middleware';
import { caricaLibro, inviaExcel } from '../servizi/excel';
import { analizzaMassivo, creaModelloMassivo, documentoMassivo, grigliaDaLibro, puoImportMassivo, type EsitoDocumento } from '../servizi/import-massivo';

/** Righe al massimo nella risposta dell'anteprima, oltre quelle con errori (limite di Vercel: 4,5 MB). */
const MAX_RIGHE_RISPOSTA = 2000;

/** Password di HR per le conferme con malattia o infortunio; le anteprime la ignorano. */
const password = z.string().max(200).optional();

const schemaRichiesta = z
  .object({
    tipo: z.enum(TIPI_MASSIVO),
    password,
    righe: z.array(z.array(z.string().max(500, 'Cella troppo lunga (massimo 500 caratteri)')).max(20)).max(20000, 'Troppe righe (massimo 20.000)'),
  })
  .superRefine((r, ctx) => {
    if (r.righe.length > MAX_RIGHE_MASSIVO[r.tipo]) ctx.addIssue({ code: 'custom', path: ['righe'], message: `Troppe righe: massimo ${MAX_RIGHE_MASSIVO[r.tipo]}` });
    if (r.righe.some((riga) => riga.length > COLONNE_MASSIVO[r.tipo].length)) ctx.addIssue({ code: 'custom', path: ['righe'], message: 'Una riga ha più celle delle colonne' });
  });

const griglia = z.array(z.array(z.string().max(500, 'Cella troppo lunga (massimo 500 caratteri)')).max(20));
const schemaDocumento = z
  .object({ password, fogli: z.object(Object.fromEntries(TIPI_MASSIVO.map((t) => [t, griglia.optional()])) as Record<(typeof TIPI_MASSIVO)[number], z.ZodOptional<typeof griglia>>) })
  .superRefine((d, ctx) => {
    for (const t of TIPI_MASSIVO) {
      const righe = d.fogli[t];
      if (!righe) continue;
      if (righe.length > MAX_RIGHE_MASSIVO[t]) ctx.addIssue({ code: 'custom', path: ['fogli', t], message: `${t}: troppe righe, massimo ${MAX_RIGHE_MASSIVO[t]}` });
      if (righe.some((r) => r.length > COLONNE_MASSIVO[t].length)) ctx.addIssue({ code: 'custom', path: ['fogli', t], message: `${t}: una riga ha più celle delle colonne` });
    }
  });

/** Esito del documento per la risposta: ogni scheda con le righe tagliate come quelle singole. */
const documentoPerRisposta = (d: EsitoDocumento) => ({
  ...d,
  esiti: Object.fromEntries(Object.entries(d.esiti).map(([t, e]) => [t, perRisposta(e!)])),
});

/** Righe dell'esito da mostrare: tutte quelle con errori, poi le altre fino al massimo. */
function perRisposta(esito: EsitoMassivo) {
  if (esito.righe.length <= MAX_RIGHE_RISPOSTA) return { ...esito, righeNonMostrate: 0 };
  const conErrori = esito.righe.filter((r) => r.errori.length);
  const altre = esito.righe.filter((r) => !r.errori.length).slice(0, Math.max(0, MAX_RIGHE_RISPOSTA - conErrori.length));
  const righe = [...conErrori, ...altre].sort((a, b) => a.riga - b.riga);
  return { ...esito, righe, righeNonMostrate: esito.righe.length - righe.length };
}

/** Testo del registro attività per la convalida: «Import massivo: 3 assenze di malattia o infortunio». */
const cosaConvalidi = (n?: number) => `Import massivo: ${n ? `${n} ${n === 1 ? 'assenza' : 'assenze'}` : 'assenze'} di malattia o infortunio`;

export function rotteImportMassivo(prisma: PrismaClient, oggi: () => string, autorizzati: string[], convalida: Convalidatore) {
  const router = Router();
  router.use(richiediAdmin, (req: Request, _res: Response, next: NextFunction) => {
    if (!puoImportMassivo(req.utente, autorizzati)) return next(vietato("L'import massivo è riservato agli account autorizzati"));
    next();
  });
  const corpo = express.raw({ type: 'application/octet-stream', limit: '10mb' });
  const byte = (b: unknown): Buffer => {
    if (!Buffer.isBuffer(b) || !b.length) throw richiestaNonValida('Nessun dato ricevuto');
    return b;
  };
  const richiesta = (b: unknown) => {
    let json: unknown;
    try {
      json = JSON.parse(byte(b).toString('utf8'));
    } catch {
      throw richiestaNonValida('Dati non leggibili');
    }
    return schemaRichiesta.parse(json);
  };

  router.get('/modello', async (_req, res) => {
    await inviaExcel(res, await creaModelloMassivo(prisma), 'Copilota - modello import massivo.xlsx');
  });

  router.post('/leggi', corpo, async (req, res) => {
    let libro;
    try {
      libro = await caricaLibro(byte(req.body));
    } catch (e) {
      throw richiestaNonValida((e as Error).message);
    }
    res.json(grigliaDaLibro(libro));
  });

  router.post('/anteprima', corpo, async (req, res) => {
    const { tipo, righe } = richiesta(req.body);
    res.json(perRisposta((await analizzaMassivo(prisma, tipo, righe, oggi())).esito));
  });

  const documento = (b: unknown) => {
    let json: unknown;
    try {
      json = JSON.parse(byte(b).toString('utf8'));
    } catch {
      throw richiestaNonValida('Dati non leggibili');
    }
    return schemaDocumento.parse(json);
  };

  router.post('/documento/anteprima', corpo, async (req, res) => {
    res.json(documentoPerRisposta(await documentoMassivo(prisma, documento(req.body).fogli, oggi(), req.utente!.id, false)));
  });

  router.post('/documento/conferma', corpo, async (req, res) => {
    const { fogli, password } = documento(req.body);
    // Convalida di HR (14/12/2026). La password, se c'è, si controlla prima di aprire la transazione del documento
    // (dentro non si può: vedi documentoMassivo). Senza password si prova a salvare: se il documento contiene
    // malattie o infortuni la transazione si annulla e si risponde 428, così la finestra della password si apre
    // solo dopo che tutti gli altri controlli sono passati.
    if (password) await convalida(req, password, cosaConvalidi());
    const esito = await documentoMassivo(prisma, fogli, oggi(), req.utente!.id, true, !!password);
    if (esito.serveConvalida) await convalida(req, undefined, cosaConvalidi(esito.sanitarie), { sanitarie: esito.sanitarie });
    if (!esito.salvato) {
      res.status(400).json({ errore: esito.avvisi[0] ?? 'Ci sono errori nel documento: nessuna riga salvata', ...documentoPerRisposta(esito) });
      return;
    }
    res.json(documentoPerRisposta(esito));
  });

  router.post('/conferma', corpo, async (req, res) => {
    const { tipo, righe, password } = richiesta(req.body);
    const analisi = await analizzaMassivo(prisma, tipo, righe, oggi());
    if (!analisi.esito.importabile) {
      res.status(400).json({ errore: analisi.esito.erroreGenerale ?? 'Ci sono errori: nessuna riga salvata', ...perRisposta(analisi.esito) });
      return;
    }
    // Convalida di HR (14/12/2026): malattie e infortuni entrano già approvati, quindi chi salva riscrive la sua
    // password. Ultimo controllo: con errori nelle righe non si arriva qui.
    if (analisi.sanitarie) await convalida(req, password, cosaConvalidi(analisi.sanitarie), { sanitarie: analisi.sanitarie });
    try {
      const { salvate } = await analisi.salva(prisma, req.utente!.id);
      res.json({ tipo, salvate, saltate: analisi.esito.riepilogo.presenti });
    } catch (e) {
      if (e instanceof ErroreHttp) throw e;
      console.error('[logbook] import massivo non riuscito:', e);
      throw new ErroreHttp(500, 'Salvataggio non riuscito: nessuna riga è stata salvata');
    }
  });

  return router;
}
