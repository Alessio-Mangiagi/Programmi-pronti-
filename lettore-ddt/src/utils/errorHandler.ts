import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import logger from './logger';

export class AppError extends Error {
  public statusCode: number;
  public isOperational: boolean;

  // "><(((º> sabusabu <º)))><"
  constructor(message: string, statusCode: number = 500, isOperational: boolean = true) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;

    Error.captureStackTrace(this, this.constructor);
  }
}

// Errore già registrato per questa risposta (res.locals): il gestore è montato due volte (in fondo
// al router, routes/index.ts, e in fondo all'app, app.ts) e quando il primo passa l'errore avanti
// il secondo non deve registrarlo di nuovo. Sulla risposta e non sull'errore: un oggetto errore
// riusato da più richieste verrebbe altrimenti registrato solo la prima volta.
const REGISTRATO = Symbol('errore registrato');

/** Quello che vede il client per un errore non previsto: il dettaglio resta nel log del server. */
export const MSG_ERRORE_INTERNO =
  'Errore interno del server. Riprova; se continua avvisa un amministratore.';

/**
 * Gestore finale degli errori di Express: registra l'errore e risponde in JSON
 * `{ success: false, error }` con lo stato dell'errore (AppError, `statusCode` di body-parser e
 * simili, 400 per multer, altrimenti 500).
 *
 * Il testo dell'errore va al client solo quando l'errore è PREVISTO: un AppError "operativo" o un
 * errore con uno stato 4xx (corpo non valido, file rifiutato, commessa non valida), scritti per essere
 * letti. Per tutto il resto (stato 500 e oltre) si risponde con MSG_ERRORE_INTERNO: prima usciva
 * `err.message` così com'era, cioè messaggi delle librerie e del codice («Illegal arguments: object,
 * string» di bcrypt, «Cannot read properties of undefined», percorsi dei file del server), che a chi
 * prova richieste costruite apposta dicono com'è fatto il programma (revisione del 30/12/2026, falla
 * n. 10). Il messaggio vero e lo stack restano in error.log.
 *
 * Risposta già partita (res.headersSent: un file in streaming che si interrompe, una rotta che ha
 * risposto e poi è fallita): stato e corpo non si possono più cambiare. Riscriverli faceva lanciare
 * a Express "Cannot set headers after they are sent to the client" dentro il gestore, e quell'errore
 * finiva nel log al posto del guasto vero. Qui si registra l'errore vero e lo si passa a next(err):
 * il gestore predefinito di Express chiude la connessione, così il client vede una risposta
 * interrotta invece di un file troncato che sembra completo.
 */
export const errorHandler = (err: Error, req: Request, res: Response, next: NextFunction): void => {
  const locals = res.locals as Record<symbol, unknown> | undefined;
  if (!locals || locals[REGISTRATO] !== err) {
    logger.error('Error occurred', {
      error: err.message,
      stack: err.stack,
      url: req.url,
      method: req.method,
      ip: req.ip,
      ...(res.headersSent && { rispostaGiaInviata: true }),
    });
    if (locals) locals[REGISTRATO] = err;
  }

  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof multer.MulterError) {
    res.status(400).json({ success: false, error: err.message });
    return;
  }

  const hasStatusCode = (e: Error): e is Error & { statusCode: number } =>
    typeof (e as { statusCode?: unknown }).statusCode === 'number';
  const statusCode =
    err instanceof AppError ? err.statusCode : hasStatusCode(err) ? err.statusCode : 500;
  const previsto =
    err instanceof AppError ? err.isOperational : statusCode >= 400 && statusCode < 500;
  res.status(statusCode).json({
    success: false,
    error: previsto ? err.message || 'Richiesta non valida' : MSG_ERRORE_INTERNO,
    // lo stack solo in sviluppo (npm run dev), mai in produzione né nei test
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

type AsyncRouteHandler = (req: Request, res: Response, next: NextFunction) => unknown;

export const asyncHandler =
  (fn: AsyncRouteHandler) => (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

// ── Errori sfuggiti a tutti i gestori ────────────────────────────────────────
// Prima i due casi facevano la stessa cosa: una riga nel log e process.exit(1) subito. Due difetti,
// visti insieme il 14/12/2026 (un export col nome troppo lungo, vedi routes/helpers.ts):
// 1. winston scrive i file in modo asincrono: uscendo subito la riga non arrivava mai su error.log, e
//    il server spariva senza lasciare scritto il perché;
// 2. il Lettore DDT parte dal Portale senza nessuno che lo riavvii: spegnerlo per un lavoro di contorno
//    andato male lascia tutti gli utenti con «NetworkError» finché qualcuno non lo rilancia.

/** Messaggio e stack di ciò che è stato lanciato (una promessa si può rifiutare anche con una stringa). */
function descrivi(err: unknown): { messaggio: string; stack?: string } {
  if (err instanceof Error) return { messaggio: err.message, stack: err.stack };
  return { messaggio: String(err) };
}

/** Attesa prima di uscire dopo un'eccezione non gestita: il tempo di scrivere la riga su error.log. */
const ATTESA_USCITA_MS = 500;

/**
 * Eccezione sincrona che nessuno ha preso: lo stato del processo non è più affidabile, si esce (e con
 * l'evento 'exit' di server.ts si ferma anche il Magazzino). L'uscita aspetta ATTESA_USCITA_MS perché
 * la causa resti scritta nel log.
 */
export function eccezioneNonGestita(err: unknown): void {
  const { messaggio, stack } = descrivi(err);
  logger.error(`Eccezione non gestita, il server si chiude: ${messaggio}`, { stack });
  setTimeout(() => process.exit(1), ATTESA_USCITA_MS);
}

/**
 * Promessa rifiutata che nessuno ascolta. In questa app sono i lavori lanciati «in coda» a una
 * risposta già decisa (copia dell'export in archivio, invio a SkyTower, carico in Magazzino): il loro
 * fallimento non tocca le richieste degli altri utenti, quindi si registra con lo stack e il server
 * RESTA ACCESO. Resta un difetto da correggere dove nasce: la riga finisce su error.log e, tramite
 * shared/avvisi, fra gli avvisi degli admin del Portale.
 */
export function rifiutoNonGestito(err: unknown): void {
  const { messaggio, stack } = descrivi(err);
  logger.error(`Promessa rifiutata non gestita (il server resta acceso): ${messaggio}`, { stack });
}

process.on('uncaughtException', eccezioneNonGestita);
process.on('unhandledRejection', rifiutoNonGestito);
