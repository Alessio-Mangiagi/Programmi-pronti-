/**
 * Sessioni nel database (tabella `sessioni`): su Vercel ogni richiesta può arrivare a un'istanza diversa,
 * quindi la sessione non può stare in memoria né su disco. Il cookie porta solo l'id firmato.
 */
import session, { Store, SessionData } from 'express-session';
import { db } from '../db/index';

export const DURATA_MS = 12 * 60 * 60 * 1000; // una giornata di lavoro

class StoreDb extends Store {
  private ultimaPulizia = 0;

  get(sid: string, cb: (err: unknown, s?: SessionData | null) => void): void {
    db()
      .then((d) => d.uno<{ dati: SessionData }>('SELECT dati FROM sessioni WHERE sid = $1 AND scade > now()', [sid]))
      .then((r) => cb(null, r ? r.dati : null), (e) => cb(e));
  }

  set(sid: string, s: SessionData, cb?: (err?: unknown) => void): void {
    const scade = s.cookie?.expires ? new Date(s.cookie.expires) : new Date(Date.now() + DURATA_MS);
    db()
      .then(async (d) => {
        await d.esegui(
          `INSERT INTO sessioni (sid, dati, scade) VALUES ($1, $2, $3)
           ON CONFLICT (sid) DO UPDATE SET dati = EXCLUDED.dati, scade = EXCLUDED.scade`,
          [sid, JSON.stringify(s), scade]
        );
        // una volta ogni tanto via le sessioni scadute (niente processi di sfondo su Vercel)
        if (Date.now() - this.ultimaPulizia > 60 * 60 * 1000) {
          this.ultimaPulizia = Date.now();
          await d.esegui('DELETE FROM sessioni WHERE scade < now()');
          await d.esegui("DELETE FROM tentativi WHERE aggiornato < now() - interval '1 day'");
        }
      })
      .then(() => cb?.(), (e) => cb?.(e));
  }

  touch(sid: string, s: SessionData, cb?: (err?: unknown) => void): void {
    const scade = s.cookie?.expires ? new Date(s.cookie.expires) : new Date(Date.now() + DURATA_MS);
    db()
      .then((d) => d.esegui('UPDATE sessioni SET scade = $2 WHERE sid = $1', [sid, scade]))
      .then(() => cb?.(), (e) => cb?.(e));
  }

  destroy(sid: string, cb?: (err?: unknown) => void): void {
    db()
      .then((d) => d.esegui('DELETE FROM sessioni WHERE sid = $1', [sid]))
      .then(() => cb?.(), (e) => cb?.(e));
  }
}

declare module 'express-session' {
  interface SessionData {
    utenteId?: string;
    versione?: number;
    /** Commessa di lavoro scelta all'ingresso (codice del registro). */
    commessa?: string;
    commessaScelta?: boolean;
  }
}

export function segreto(): string {
  const s = (process.env.SESSION_SECRET || '').trim();
  if (s.length >= 32) return s;
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET mancante o troppo corto (almeno 32 caratteri): impostalo nelle variabili di Vercel');
  }
  return 'segreto-di-sviluppo-locale-da-non-usare-in-produzione';
}

export function middlewareSessione() {
  const sicuro = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : !!process.env.VERCEL;
  return session({
    name: 'ddtmag.sid',
    secret: segreto(),
    store: new StoreDb(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: true,
    cookie: { httpOnly: true, sameSite: 'lax', secure: sicuro, maxAge: DURATA_MS },
  });
}
