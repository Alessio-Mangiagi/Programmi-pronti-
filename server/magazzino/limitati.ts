/**
 * Account "solo i suoi cantieri" (20/11/2026): per il personale di cantiere o esterno. Nel Magazzino
 * vede e usa solo le ubicazioni delle commesse abilitate al suo account (giacenze, movimenti,
 * prelievi, mezzi, scadenze, rapporti); niente deposito, cantieri di altri, anagrafiche, importazioni,
 * statistiche generali. Il Lettore DDT era già diviso per commessa.
 *
 * Lista di permesso: per un account limitato ogni rotta del Magazzino non elencata qui risponde 403.
 * Così una rotta aggiunta in futuro nasce chiusa, e va aperta di proposito, con il suo filtro.
 * Gli amministratori non sono mai limitati.
 */
import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../db/index';
import { db } from '../db/index';
import type { Utente } from '../sicurezza/utenti';
import { ApiError } from './aiuti';

/** Rotte aperte agli account limitati (percorsi relativi a /magazzino/api). Ognuna filtra i suoi dati. */
export const PERMESSE: ReadonlyArray<readonly [string, RegExp]> = [
  ['GET', /^\/me$/],
  ['GET', /^\/commesse$/],
  ['GET', /^\/dashboard$/],
  ['GET', /^\/scansione$/],
  ['GET', /^\/ubicazioni$/],
  ['GET', /^\/articoli$/],
  ['GET', /^\/articoli\/\d+$/],
  ['GET', /^\/giacenze$/],
  ['GET', /^\/movimenti$/],
  ['GET', /^\/mezzi$/],
  ['GET', /^\/mezzi\/\d+\/foto(\/\d+)?$/],
  ['GET', /^\/scadenze$/],
  ['GET', /^\/documenti\/\d+$/],
  ['GET', /^\/rapporti\/[a-z]+$/],
  ['GET', /^\/codici\/[^/]+$/],
  ['POST', /^\/movimenti$/],
  ['POST', /^\/prelievi$/],
  ['POST', /^\/mezzi\/\d+\/sposta$/],
  ['POST', /^\/presenza$/],
  ['POST', /^\/scadenze\/\d+\/fatta$/],
  ['POST', /^\/mezzi\/\d+\/interventi$/],
  ['POST', /^\/mezzi\/\d+\/documenti$/],
  ['PUT', /^\/mezzi\/\d+\/ore$/],
];

export const eLimitato = (u: Utente | undefined) => !!u && u.ruolo !== 'admin' && !!u.magazzino_limitato;

/** Le ubicazioni che l'account vede: null = tutte (non limitato). */
export const visibili = (res: Response): number[] | null => (Array.isArray(res.locals.visibili) ? res.locals.visibili : null);

export async function ubicazioniDelleCommesse(d: Db, commesse: string[]): Promise<number[]> {
  if (!commesse.length) return [];
  return (await d.q<{ id: number }>('SELECT id FROM ubicazioni WHERE commessa = ANY($1) ORDER BY id', [commesse])).map((r) => r.id);
}

/** Dopo il controllo d'accesso del Magazzino: per gli account limitati, lista di permesso e ubicazioni visibili. */
export async function filtroLimitati(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const u = req.utente;
    if (!eLimitato(u)) return next();
    if (!PERMESSE.some(([metodo, percorso]) => metodo === req.method && percorso.test(req.path))) {
      res.status(403).json({ errore: 'Non disponibile per il tuo account: lavori solo nei cantieri delle tue commesse' });
      return;
    }
    res.locals.visibili = await ubicazioniDelleCommesse(await db(), u!.commesse);
    next();
  } catch (e) {
    next(e);
  }
}

const FUORI = 'Ubicazione fuori dai cantieri delle tue commesse';

/** L'ubicazione è fra quelle dell'account? (null = nessuna ubicazione indicata: va bene) */
export function controllaUbicazione(res: Response, id: number | null | undefined): void {
  const v = visibili(res);
  if (v && id != null && !v.includes(Number(id))) throw new ApiError(FUORI, 403);
}

/** Il mezzo sta in un cantiere dell'account? Un mezzo senza ubicazione non è di nessun cantiere. */
export async function controllaMezzo(d: Db, res: Response, mezzoId: number): Promise<void> {
  const v = visibili(res);
  if (!v) return;
  const ubi = await d.valore<number>('SELECT ubicazione_id FROM mezzi WHERE id = $1', [mezzoId]);
  if (ubi == null || !v.includes(Number(ubi))) throw new ApiError('Mezzo fuori dai cantieri delle tue commesse', 403);
}
