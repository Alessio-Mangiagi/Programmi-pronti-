/**
 * Freno ai tentativi di login, nel database (le istanze di Vercel non condividono la memoria).
 * Due contatori: utente+IP (5 errori → 15 minuti: chi sbaglia apposta non blocca il collega che entra da
 * un altro PC) e solo IP (30 errori → 15 minuti: frena chi prova molti nomi utente).
 */
import type { Db } from '../db/index';

export const MAX_UTENTE = 5;
export const MAX_IP = 30;
export const BLOCCO_MS = 15 * 60 * 1000;

export const chiaveUtente = (username: string, ip: string) => `u:${username}|${ip}`;
export const chiaveIp = (ip: string) => `ip:${ip}`;

/** Millisecondi di blocco residui sul più severo dei contatori (0 = si può provare). */
export async function bloccoResiduo(d: Db, chiavi: string[]): Promise<number> {
  const r = await d.uno<{ fino: Date | null }>(
    'SELECT MAX(bloccato_fino) AS fino FROM tentativi WHERE chiave = ANY($1) AND bloccato_fino > now()',
    [chiavi]
  );
  return r?.fino ? Math.max(0, new Date(r.fino).getTime() - Date.now()) : 0;
}

export async function segnaErrore(d: Db, chiave: string, massimo: number): Promise<void> {
  // finestra: un errore dopo 15 minuti di calma riparte da 1
  await d.esegui(
    `INSERT INTO tentativi (chiave, falliti, aggiornato) VALUES ($1, 1, now())
     ON CONFLICT (chiave) DO UPDATE SET
       falliti = CASE WHEN tentativi.aggiornato < now() - interval '15 minutes' THEN 1 ELSE tentativi.falliti + 1 END,
       aggiornato = now()`,
    [chiave]
  );
  await d.esegui(
    `UPDATE tentativi SET bloccato_fino = now() + ($2 || ' milliseconds')::interval, falliti = 0
     WHERE chiave = $1 AND falliti >= $3`,
    [chiave, String(BLOCCO_MS), massimo]
  );
  if (Math.random() < 0.05) await pulisci(d); // ogni tanto, non a ogni errore
}

/** Righe vecchie (contatori scaduti da più di un giorno): via, così la tabella non cresce con gli IP di passaggio. */
export async function pulisci(d: Db): Promise<void> {
  await d.esegui(`DELETE FROM tentativi WHERE aggiornato < now() - interval '1 day' AND (bloccato_fino IS NULL OR bloccato_fino < now())`);
}

export async function azzera(d: Db, chiavi: string[]): Promise<void> {
  await d.esegui('DELETE FROM tentativi WHERE chiave = ANY($1)', [chiavi]);
}

/** Sblocco da parte dell'amministratore (reset della password): via i blocchi di quell'utente da ogni PC. */
export async function sbloccaUtente(d: Db, username: string): Promise<void> {
  await d.esegui('DELETE FROM tentativi WHERE chiave LIKE $1', [`u:${username}|%`]);
}
