// "><(((º> sabusabu <º)))><"
/**
 * Errori HTTP con messaggio per l'utente e gestore unico degli errori di Express.
 *
 * Le rotte lanciano ErroreHttp (o lasciano passare errori di Zod/Prisma); Express 5
 * inoltra da solo al gestore anche gli errori delle funzioni async. Il client riceve
 * sempre JSON nella forma { errore: string, campi?: { nomeCampo: messaggio } }:
 * `campi` serve ai moduli per mostrare l'errore accanto al campo sbagliato. `dati` (12/12/2026 sera) aggiunge altro
 * al corpo, per esempio i periodi di malattia da convalidare del 428 di server/auth/convalida.ts.
 */
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client';

export class ErroreHttp extends Error {
  constructor(
    public stato: number,
    messaggio: string,
    public campi?: Record<string, string>,
    public dati?: Record<string, unknown>,
  ) {
    super(messaggio);
  }
}

export const nonTrovato = (cosa: string) => new ErroreHttp(404, `${cosa} non trovato`);
export const vietato = (messaggio = 'Non hai i permessi per questa operazione') => new ErroreHttp(403, messaggio);
export const richiestaNonValida = (messaggio: string, campi?: Record<string, string>) => new ErroreHttp(400, messaggio, campi);

/** Trasforma gli errori di Zod in { campo: primo messaggio } (percorsi annidati con il punto). */
function campiDaZod(err: ZodError): Record<string, string> {
  const campi: Record<string, string> = {};
  for (const problema of err.issues) {
    const chiave = problema.path.join('.') || '_';
    campi[chiave] ??= problema.message;
  }
  return campi;
}

/** Gestore finale degli errori: da montare per ultimo in server/app.ts. */
export function gestoreErrori(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ErroreHttp) {
    res.status(err.stato).json({ ...(err.dati ?? {}), errore: err.message, ...(err.campi ? { campi: err.campi } : {}) });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ errore: 'Alcuni campi non sono validi', campi: campiDaZod(err) });
    return;
  }
  // Violazione di un vincolo unico non intercettata prima dalla rotta (es. due salvataggi
  // contemporanei con la stessa matricola): 409 invece di un 500 incomprensibile.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    res.status(409).json({ errore: 'Esiste già un elemento con questo valore (campo che deve essere unico)' });
    return;
  }
  // Riferimento a un elemento che non esiste (dipendente, progetto, file…) non controllato prima dalla rotta
  // (15/12/2026): 400 con un messaggio, non un errore interno.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
    res.status(400).json({ errore: 'La richiesta si riferisce a un elemento che non esiste (o che è ancora usato altrove)' });
    return;
  }
  // Corpo JSON malformato (express.json)
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ errore: 'Richiesta non leggibile (JSON non valido)' });
    return;
  }
  // Corpo oltre il limite di express.raw/express.json (es. file oltre 20 MB): 413 chiaro.
  if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ errore: 'File troppo grande: massimo 20 MB' });
    return;
  }
  console.error('[logbook] errore non gestito:', err);
  res.status(500).json({ errore: 'Errore interno del server' });
}
