// "><(((º> sabusabu <º)))><"
/**
 * Password del Portale della suite valida anche in Copilota (17/12/2026).
 *
 * Decisione dell'utente: "le password inserite sul portale devono valere ovunque l'utente sia
 * autorizzato ad entrare". Quando la password scritta nel login di Copilota non coincide con
 * quella dell'account di Copilota, il server chiede al Portale se è la password del Portale di
 * quella persona: POST <portale>/api/verifica-password con l'header X-Suite-Token, lo stesso
 * contratto di SkyTower e InCampo (shared/suite/CONTRATTI.md § 2b). La password propria di
 * Copilota resta valida come riserva.
 *
 * Copilota resta indipendente dalla suite (README, "Dentro e fuori dalla suite"): non importa
 * niente da shared/. Il token si legge da SUITE_TOKEN oppure dal file ../shared/suite/.token
 * accanto alla cartella di Copilota; senza token (Copilota fuori dalla suite, su Vercel) la
 * verifica è spenta e il login funziona come prima. Si spegne anche con
 * LOGBOOK_PASSWORD_PORTALE=0 o COSEDIL_SSO=off.
 *
 * Il Portale applica le sue regole: contatori dei tentativi, account disattivato, password
 * provvisoria da cambiare, programma "logbook" fra quelli della persona (gli admin entrano
 * ovunque). Qui si accetta solo se lo username del Portale è lo stesso dell'account di
 * Copilota: ruoli e permessi restano quelli di Copilota.
 */
import fs from 'node:fs';
import path from 'node:path';
import { RADICE_APP } from '../database-url';

/** Id di Copilota nel registro APPS del Portale (portale/server.js). */
const ID_APP = 'logbook';

/**
 * Risposta utile del Portale: chi è la persona, se la password è giusta.
 * `account` (18/12/2026, solo dalla copia di Copilota online, auth/portale-online.ts): il nome utente
 * dell'account di Copilota da aprire quando non è lo stesso del Portale. Oggi vale per una persona sola:
 * il proprietario della suite, che entra come proprietario di Copilota.
 */
export type EsitoPortale = { username: string; account?: string };

/** Funzione che verifica login e password sul Portale: null se no (o Portale non raggiungibile). */
export type VerificaPortale = (login: string, password: string, ip: string) => Promise<EsitoPortale | null>;

/** Token della suite: variabile SUITE_TOKEN oppure file shared/suite/.token del monorepo. */
function tokenSuite(): string {
  const daEnv = process.env.SUITE_TOKEN?.trim();
  if (daEnv) return daEnv;
  try {
    return fs.readFileSync(path.resolve(RADICE_APP, '..', 'shared', 'suite', '.token'), 'utf8').trim();
  } catch {
    return ''; // Copilota fuori dalla suite: nessun token, nessuna verifica
  }
}

/**
 * Verifica predefinita, o null quando è spenta (fuori dalla suite o spenta a mano).
 * Indirizzo del Portale: COSEDIL_PORTAL, la stessa variabile del gate SSO delle altre app,
 * altrimenti il Portale sullo stesso PC (http://127.0.0.1:8080).
 */
export function verificaPortalePredefinita(): VerificaPortale | null {
  if (process.env.LOGBOOK_PASSWORD_PORTALE?.trim() === '0') return null;
  if (process.env.COSEDIL_SSO?.trim().toLowerCase() === 'off') return null;
  const token = tokenSuite();
  if (!token) return null;
  const portale = (process.env.COSEDIL_PORTAL?.trim() || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  return async (login, password, ip) => {
    try {
      const r = await fetch(portale + '/api/verifica-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Suite-Token': token },
        // ip: quello della persona, che il Portale usa per i suoi blocchi dei tentativi
        body: JSON.stringify({ login, password, app: ID_APP, ip }),
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) return null; // 401 password sbagliata, 403 disattivato/non abilitato, 429 bloccato
      const dati = (await r.json()) as { ok?: boolean; username?: unknown };
      return dati.ok && typeof dati.username === 'string' ? { username: dati.username.trim().toLowerCase() } : null;
    } catch {
      return null; // Portale spento o lento: vale solo la password di Copilota
    }
  };
}
