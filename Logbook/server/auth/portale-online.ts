// "><(((º> sabusabu <º)))><"
/**
 * Credenziali del Portale della suite in Copilota PUBBLICATO SU VERCEL (18/12/2026).
 *
 * Decisione dell'utente: "tutto deve partire dal portale e le credenziali devono funzionare ovunque".
 * Dentro la suite Copilota chiede al Portale se una password è giusta (auth/password-portale.ts). Su
 * Vercel non può: il Portale gira nella rete dell'ufficio e da internet non si raggiunge. Qui il verso
 * si capovolge: è il Portale che viene da Copilota, e Copilota si fida di quello che il Portale ha
 * FIRMATO con la sua chiave (Ed25519). Di quella chiave qui c'è solo la metà pubblica, nella variabile
 * PORTALE_CHIAVE_PUBBLICA: serve a verificare, non a firmare. Senza la variabile tutto questo è spento.
 *
 * Due cose arrivano firmate (formato: portale/online.js e shared/suite/CONTRATTI.md):
 *  1. il BIGLIETTO d'ingresso: chi è entrato nel Portale apre Copilota già entrato
 *     (GET /accesso/portale?b=...). Vale 60 secondi e una volta sola;
 *  2. la COPIA DEGLI UTENTI: chi nel Portale ha Copilota fra i suoi programmi, con l'impronta scrypt
 *     della password del Portale (POST /api/portale/utenti). Con quella il login accetta la password
 *     del Portale anche a Portale spento: verificaPortaleDaCopia è la stessa "verifica del Portale"
 *     che rotte/auth.ts usa già dentro la suite, solo che guarda la copia invece di chiamare il Portale.
 *
 * Regola di Copilota, che resta: il Portale dice CHI è la persona, non crea account. Si entra solo se
 * esiste già un account di Copilota attivo con lo stesso nome utente; ruolo, scheda del dipendente e
 * permessi restano quelli di Copilota. La password propria di Copilota resta valida.
 *
 * Una sola eccezione, decisa dall'utente il 18/12/2026: "il proprietario della suite è il proprietario di
 * Copilota". Chi nel Portale è il proprietario (campo `proprietario` del biglietto e dell'elenco, uno solo)
 * entra nell'account del proprietario di Copilota (LOGBOOK_PROPRIETARIO) anche se lì ha un altro nome
 * utente. Vale solo se Copilota ha UN proprietario: con più nomi non si sa quale, e non si sceglie a caso.
 *
 * La copia sta nella tabella Impostazione (chiave 'portale.utenti'): nessuna tabella nuova, quindi
 * nessuna migrazione del database. Le rotte delle impostazioni leggono solo le loro chiavi: le
 * impronte non arrivano mai al browser.
 */
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { registra } from '../servizi/registro';
import { statoTemporaneo } from '../servizi/stato-temporaneo';
import type { VerificaPortale } from './password-portale';
import { apriSessione, pcFidato } from './sessioni';

/** Id di Copilota nel registro APPS del Portale (lo stesso di auth/password-portale.ts). */
const ID_APP = 'logbook';
const CHIAVE_COPIA = 'portale.utenti';
// intestazione fissa di una chiave pubblica Ed25519 nella forma SPKI: davanti ai 32 byte della chiave
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

type UtentePortale = { username: string; salt: string; hash: string; proprietario?: boolean };
type Copia = { serie: number; utenti: UtentePortale[] };
type Biglietto = { tipo: 'biglietto'; jti: string; exp: number; sub: string; proprietario?: boolean };
type Elenco = { tipo: 'utenti'; serie: number; utenti: unknown[] };

/** La chiave pubblica del Portale, o null se non è configurata. */
function chiavePubblica(): crypto.KeyObject | null {
  const grezza = Buffer.from((process.env.PORTALE_CHIAVE_PUBBLICA ?? '').trim(), 'base64url');
  if (grezza.length !== 32) return null;
  try {
    return crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, grezza]), format: 'der', type: 'spki' });
  } catch {
    return null;
  }
}

/** true se questo Copilota accetta biglietti ed elenchi del Portale (c'è la sua chiave pubblica). */
export const portaleOnlineAttivo = () => chiavePubblica() !== null;

/**
 * Apre una busta firmata dal Portale: "v1.<contenuto base64url>.<firma base64url>".
 * Ritorna il contenuto solo se la firma è del Portale, il tipo è quello atteso, è indirizzata a
 * Copilota, non è scaduta e non è datata nel futuro di oltre un minuto. Altrimenti null.
 */
export function apriBusta<T extends { tipo: string }>(busta: unknown, tipo: T['tipo'], ora = Date.now()): T | null {
  const chiave = chiavePubblica();
  const parti = String(busta ?? '').split('.');
  if (!chiave || parti.length !== 3 || parti[0] !== 'v1') return null;
  try {
    if (!crypto.verify(null, Buffer.from(`${parti[0]}.${parti[1]}`), chiave, Buffer.from(parti[2], 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(parti[1], 'base64url').toString('utf8'));
    const adesso = Math.floor(ora / 1000);
    if (!c || c.tipo !== tipo || c.aud !== ID_APP) return null;
    if (!(c.exp > adesso) || !(c.iat <= adesso + 60)) return null;
    return c as T;
  } catch {
    return null;
  }
}

async function leggiCopia(prisma: PrismaClient): Promise<Copia> {
  const riga = await prisma.impostazione.findUnique({ where: { chiave: CHIAVE_COPIA } });
  try {
    const c = JSON.parse(riga?.valore ?? '') as Copia;
    return { serie: Number(c.serie) || 0, utenti: Array.isArray(c.utenti) ? c.utenti : [] };
  } catch {
    return { serie: 0, utenti: [] };
  }
}

/**
 * Salva l'elenco arrivato dal Portale. Ritorna quanti utenti ci sono ora, oppure null se è più vecchio
 * di quello già salvato (serie più bassa o uguale): un elenco di ieri non deve rimettere dentro chi è
 * stato tolto oggi. Della copia si tiene solo quello che serve a Copilota: nome utente e impronta.
 */
export async function salvaElenco(prisma: PrismaClient, elenco: Elenco, proprietarioCopilota: string | null = null): Promise<number | null> {
  const serie = Number(elenco.serie);
  if (!Number.isFinite(serie) || !Array.isArray(elenco.utenti)) return null;
  const prima = await leggiCopia(prisma);
  if (serie <= prima.serie) return null;
  const utenti: UtentePortale[] = [];
  for (const u of elenco.utenti as Record<string, unknown>[]) {
    const username = String(u?.username ?? '').trim().toLowerCase();
    const salt = String(u?.salt ?? '');
    const hash = String(u?.hash ?? '');
    if (username && username.length <= 60 && /^[0-9a-f]{16,128}$/i.test(salt) && /^[0-9a-f]{128}$/i.test(hash)) {
      utenti.push({ username, salt, hash, ...(u?.proprietario === true ? { proprietario: true } : {}) });
    }
  }
  const valore = JSON.stringify({ serie, utenti } satisfies Copia);
  await prisma.impostazione.upsert({ where: { chiave: CHIAVE_COPIA }, create: { chiave: CHIAVE_COPIA, valore }, update: { valore } });
  await chiudiSessioniDiChiECambiato(prisma, prima.utenti, utenti, proprietarioCopilota);
  return utenti.length;
}

/**
 * Revisione di sicurezza del 18/12/2026: quando nel Portale una persona cambia password, o viene tolta
 * dall'elenco (disattivata, Copilota non più fra i suoi programmi), le sue sessioni di Copilota si chiudono
 * e i suoi PC fidati si dimenticano, come quando cambia la password di Copilota (rotte/auth.ts). Prima una
 * sessione aperta con la password vecchia, magari da chi l'aveva rubata, restava valida.
 * L'account è quello con lo stesso nome utente; per il proprietario della suite è quello del proprietario
 * di Copilota. Chi nell'elenco di prima non c'era non è toccato: la prima copia non butta fuori nessuno.
 */
async function chiudiSessioniDiChiECambiato(prisma: PrismaClient, prima: UtentePortale[], dopo: UtentePortale[], proprietarioCopilota: string | null) {
  const adesso = new Map(dopo.map((u) => [u.username, u]));
  const nomi = new Set<string>();
  for (const p of prima) {
    const d = adesso.get(p.username);
    if (d && d.hash === p.hash && d.salt === p.salt) continue;
    nomi.add(p.username);
    if (p.proprietario && proprietarioCopilota) nomi.add(proprietarioCopilota);
  }
  if (!nomi.size) return;
  const account = await prisma.utente.findMany({ where: { username: { in: [...nomi] } }, select: { id: true } });
  const id = account.map((a) => a.id);
  if (!id.length) return;
  await prisma.sessione.deleteMany({ where: { utenteId: { in: id } } });
  await prisma.dispositivoFidato.deleteMany({ where: { utenteId: { in: id } } });
}

// Impronta finta per i nomi che nella copia non ci sono: il calcolo si fa lo stesso, così dal tempo di
// risposta non si capisce chi è fra gli utenti del Portale (revisione di sicurezza del 18/12/2026).
const SALT_FINTO = crypto.randomBytes(16).toString('hex');
const HASH_FINTO = '0'.repeat(128);

/** La password è quella del Portale? Stesso calcolo di hashPw in portale/server.js, a tempo costante. */
function passwordDelPortale(password: string, salt: string, hash: string): Promise<boolean> {
  return new Promise((ok) => {
    crypto.scrypt(password, salt, 64, (e, k) => {
      const atteso = Buffer.from(hash, 'hex');
      ok(!e && k.length === atteso.length && crypto.timingSafeEqual(k, atteso));
    });
  });
}

/**
 * La "verifica del Portale" per Copilota su Vercel: come quella di auth/password-portale.ts, ma sulla
 * copia degli utenti invece che chiamando il Portale. null se la chiave del Portale non è configurata
 * (allora il login resta quello di sempre). rotte/auth.ts accetta l'esito solo se il nome utente del
 * Portale è quello di un account di Copilota attivo.
 */
export function verificaPortaleDaCopia(prisma: PrismaClient, proprietarioCopilota: string | null = null): VerificaPortale | null {
  if (!portaleOnlineAttivo()) return null;
  return async (login, password) => {
    const nome = login.trim().toLowerCase();
    const utenti = (await leggiCopia(prisma)).utenti;
    // Il proprietario può scrivere il nome utente del Portale oppure quello che ha in Copilota: in tutti e due
    // i casi la password che conta è la sua del Portale e l'account che si apre è quello del proprietario.
    const voce = utenti.find((u) => u.username === nome)
      ?? (proprietarioCopilota && nome === proprietarioCopilota ? utenti.find((u) => u.proprietario) : undefined);
    // senza voce si calcola lo stesso (su un'impronta finta, sempre falso): stessa durata in tutti i casi
    const giusta = await passwordDelPortale(password, voce?.salt ?? SALT_FINTO, voce?.hash ?? HASH_FINTO);
    if (!voce || !giusta) return null;
    return { username: voce.username, ...(voce.proprietario && proprietarioCopilota ? { account: proprietarioCopilota } : {}) };
  };
}

/** Pagina minima per un ingresso che non si può fare, con la strada per entrare lo stesso. */
const pagina = (titolo: string, testo: string) => `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Copilota · accesso dal Portale</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#1c2b3a">
<h1 style="font-size:1.3rem">${titolo}</h1><p>${testo}</p><p><a href="/">Vai alla pagina di accesso</a></p></body></html>`;

/**
 * Le due rotte del Portale. `codiceAmministratori`: true se in questo Copilota gli amministratori
 * entrano con il codice via email da un PC non ancora fidato (rotte/auth.ts): allora un biglietto non
 * basta, altrimenti chi ha in mano la sessione del Portale di un amministratore salterebbe il codice.
 * `proprietarioCopilota`: nome utente del proprietario di Copilota se è uno solo, altrimenti null; è
 * l'account in cui entra il proprietario della suite (vedi in cima al file).
 */
export function rottePortaleOnline(prisma: PrismaClient, opzioni: { codiceAmministratori: boolean; proprietarioCopilota?: string | null; adesso?: () => number }) {
  const stato = statoTemporaneo(prisma, opzioni.adesso);

  return {
    /**
     * GET /accesso/portale?b=<biglietto>: ingresso dal Portale, già entrati. Se il biglietto vale e
     * c'è un account di Copilota con quel nome utente si apre la sessione e si va alla pagina
     * principale (l'indirizzo col biglietto non resta nella barra). Altrimenti una pagina che spiega.
     */
    async ingresso(req: Request, res: Response) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      const rifiuta = (titolo: string, testo: string) => res.status(403).type('html').send(pagina(titolo, testo));
      const b = apriBusta<Biglietto>(req.query.b, 'biglietto');
      // prenota: la chiave è unica nel database, quindi lo stesso biglietto passa una volta sola
      if (!b || !/^[0-9a-f]{16,64}$/.test(String(b.jti)) || !(await stato.prenota(`biglietto:${b.jti}`, (b.exp + 60) * 1000))) {
        return rifiuta('Ingresso dal Portale non riuscito', 'Il collegamento è scaduto o è già stato usato. Riapri Copilota dal Portale, oppure entra qui con il tuo nome utente e la password del Portale.');
      }
      // il proprietario della suite entra nell'account del proprietario di Copilota, gli altri nel loro
      const nome = b.proprietario === true && opzioni.proprietarioCopilota
        ? opzioni.proprietarioCopilota
        : String(b.sub ?? '').trim().toLowerCase();
      const utente = await prisma.utente.findUnique({ where: { username: nome } });
      // Il proprietario della suite che non trova il suo account: il motivo è nella configurazione di
      // Copilota, e glielo si dice (il biglietto è firmato dal Portale per lui: non è un estraneo).
      if (b.proprietario === true && !utente?.attivo) {
        const motivo = opzioni.proprietarioCopilota
          ? `L'account del proprietario di Copilota ("${opzioni.proprietarioCopilota}", variabile LOGBOOK_PROPRIETARIO) non esiste o è disattivato.`
          : 'In questo Copilota il proprietario non è uno solo: la variabile LOGBOOK_PROPRIETARIO è vuota oppure ha più nomi, e non si può sapere in quale account farti entrare. Si sceglie con la variabile LOGBOOK_PROPRIETARIO_PORTALE = il tuo nome utente di Copilota (uno di quelli di LOGBOOK_PROPRIETARIO).';
        void registra(prisma, { username: String(b.sub ?? '').slice(0, 60), azione: 'Ingresso dal Portale del proprietario rifiutato: account del proprietario di Copilota non trovato', esito: 'NEGATO', ip: req.ip });
        return rifiuta('Sei il proprietario della suite, ma Copilota non sa quale account aprire', motivo);
      }
      if (!utente?.attivo) {
        void registra(prisma, { username: nome.slice(0, 60), azione: 'Ingresso dal Portale rifiutato: nessun account di Copilota', esito: 'NEGATO', ip: req.ip });
        return rifiuta('Non hai ancora un account di Copilota', 'Il Portale ti ha riconosciuto, ma in Copilota non c\'è un account attivo con il tuo nome utente. Chiedi a HR di crearlo.');
      }
      if (utente.ruolo === 'ADMIN' && opzioni.codiceAmministratori && !(await pcFidato(prisma, req, utente.id))) {
        void registra(prisma, { utenteId: utente.id, username: nome, azione: 'Ingresso dal Portale: amministratore da un PC non fidato, serve il codice', esito: 'NEGATO', ip: req.ip });
        return rifiuta('Da questo PC serve anche il codice via email', 'Sei un amministratore di Copilota: la prima volta da ogni PC si entra dalla pagina di accesso, con nome utente, password del Portale e il codice che arriva per email. Dopo, da questo PC entrerai direttamente dal Portale per 30 giorni.');
      }
      await apriSessione(prisma, res, utente.id);
      void registra(prisma, { utenteId: utente.id, username: nome, azione: 'Accesso riuscito dal Portale (biglietto)', ip: req.ip });
      res.redirect(302, '/');
    },

    /**
     * POST /api/portale/utenti  { busta }: il Portale consegna la copia degli utenti. Niente sessione
     * né intestazione CSRF (non c'è un browser): vale solo quello che il Portale ha firmato per
     * Copilota, e solo se è più recente dell'elenco già salvato.
     *   200 { ok, utenti } · 400 busta non valida · 409 elenco più vecchio · 503 chiave non configurata
     */
    async utenti(req: Request, res: Response) {
      res.setHeader('Cache-Control', 'no-store');
      if (!portaleOnlineAttivo()) return res.status(503).json({ ok: false, error: 'Chiave del Portale non configurata (PORTALE_CHIAVE_PUBBLICA)' });
      const elenco = apriBusta<Elenco>(req.body?.busta, 'utenti');
      if (!elenco) return res.status(400).json({ ok: false, error: 'Elenco non valido' });
      const quanti = await salvaElenco(prisma, elenco, opzioni.proprietarioCopilota ?? null);
      if (quanti === null) return res.status(409).json({ ok: false, error: 'Elenco più vecchio di quello già salvato' });
      res.json({ ok: true, utenti: quanti });
    },
  };
}
