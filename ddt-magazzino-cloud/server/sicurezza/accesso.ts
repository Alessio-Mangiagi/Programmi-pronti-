/**
 * Chi sta usando il programma, a ogni richiesta, e i controlli d'accesso.
 *
 *  - caricaUtente: dalla sessione all'account vero (riletto dal database a ogni richiesta: un account
 *    disattivato, o con la password cambiata, esce subito e non alla scadenza del cookie);
 *  - richiedeAccesso / richiedeAdmin: 401 / 403;
 *  - richiedeCommessa: le rotte dei dati del DDT lavorano sempre in una commessa abilitata all'account;
 *  - controlloOrigine: difesa dalle richieste forgiate da altri siti (CSRF) per tutto ciò che modifica.
 */
import type { NextFunction, Request, Response } from 'express';
import { db } from '../db/index';
import type { Utente } from './utenti';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      utente?: Utente;
      /** Commessa di lavoro valida per questa richiesta (codice), se scelta e abilitata. */
      commessa?: string;
    }
  }
}

export const eAdmin = (req: Request) => req.utente?.ruolo === 'admin';

/** Commesse che l'account può usare: un amministratore tutte quelle del registro. */
export async function commesseDi(u: Utente): Promise<string[]> {
  const d = await db();
  if (u.ruolo === 'admin') return (await d.q<{ codice: string }>('SELECT codice FROM commesse ORDER BY codice')).map((r) => r.codice);
  if (!u.commesse.length) return [];
  return (await d.q<{ codice: string }>('SELECT codice FROM commesse WHERE codice = ANY($1) ORDER BY codice', [u.commesse])).map((r) => r.codice);
}

export async function caricaUtente(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const s = req.session;
    if (s?.utenteId) {
      const d = await db();
      const u = await d.uno<Utente>(
        'SELECT id, username, nome, ruolo, attivo, deve_cambiare, commesse, versione_sessione, creato_il, creato_da, ultimo_accesso, email, magazzino_limitato FROM utenti WHERE id = $1',
        [s.utenteId]
      );
      if (u && u.attivo && u.versione_sessione === s.versione) {
        req.utente = u;
        if (s.commessa && (u.ruolo === 'admin' ? await esisteCommessa(s.commessa) : u.commesse.includes(s.commessa))) {
          req.commessa = s.commessa;
        }
      } else {
        delete s.utenteId;
        delete s.versione;
        delete s.commessa;
        delete s.commessaScelta;
      }
    }
    next();
  } catch (e) {
    next(e);
  }
}

async function esisteCommessa(codice: string): Promise<boolean> {
  return !!(await (await db()).uno('SELECT 1 FROM commesse WHERE codice = $1', [codice]));
}

export function richiedeAccesso(req: Request, res: Response, next: NextFunction): void {
  if (!req.utente) {
    res.status(401).json({ error: 'Accesso richiesto', errore: 'Accesso richiesto' });
    return;
  }
  // password data dall'amministratore: prima si sceglie la propria (solo cambio password e uscita)
  if (req.utente.deve_cambiare && !/^\/auth\/(me|logout|change-password)$/.test(req.path)) {
    res.status(403).json({ error: 'Prima scegli la tua password', errore: 'Prima scegli la tua password', codice: 'CAMBIA_PASSWORD' });
    return;
  }
  next();
}

export function richiedeAdmin(req: Request, res: Response, next: NextFunction): void {
  richiedeAccesso(req, res, () => {
    if (!eAdmin(req)) {
      res.status(403).json({ error: 'Riservato agli amministratori', errore: 'Riservato agli amministratori' });
      return;
    }
    next();
  });
}

export function richiedeCommessa(req: Request, res: Response, next: NextFunction): void {
  richiedeAccesso(req, res, () => {
    if (!req.commessa) {
      res.status(403).json({
        error: 'Scegli la commessa dalla barra in alto (o chiedi a un amministratore di abilitartene una)',
        codice: 'COMMESSA_DA_SCEGLIERE',
      });
      return;
    }
    next();
  });
}

/**
 * Richieste che modificano qualcosa: solo dalle pagine del programma stesso. Il cookie è SameSite=Lax,
 * ma in più: Content-Type solo JSON (un form di un altro sito non può impostarlo; nel cloud niente invii
 * multipart, le foto arrivano in JSON), Origin uguale all'host se c'è, Sec-Fetch-Site same-origin (o
 * assente, per i client che non lo mandano).
 */
export function controlloOrigine(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  const corpoVuoto = !req.headers['content-length'] || req.headers['content-length'] === '0';
  if (!corpoVuoto && !ct.startsWith('application/json')) {
    res.status(415).json({ error: 'Richiesta rifiutata: corpo non JSON', errore: 'Richiesta rifiutata: corpo non JSON' });
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try {
      host = new URL(String(origin)).host;
    } catch {
      /* origin malformato: rifiutato sotto */
    }
    if (host.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
      res.status(403).json({ error: 'Richiesta rifiutata: arriva da un altro sito', errore: 'Richiesta rifiutata: arriva da un altro sito' });
      return;
    }
  }
  const sfs = req.headers['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
    res.status(403).json({ error: 'Richiesta rifiutata: arriva da un altro sito', errore: 'Richiesta rifiutata: arriva da un altro sito' });
    return;
  }
  next();
}

/** IP di chi usa il programma (su Vercel dall'intestazione del proxy: trust proxy = 1). */
export const ipDi = (req: Request) => String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 45);
