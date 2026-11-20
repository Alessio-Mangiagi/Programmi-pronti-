/**
 * Account dell'accesso singolo: un solo login per DDT e Magazzino. Gli account li crea solo un
 * amministratore (nessuna registrazione libera); il primo amministratore nasce dalle variabili
 * d'ambiente ADMIN_USERNAME / ADMIN_PASSWORD al primo avvio, quando la tabella è vuota.
 *
 * versione_sessione: cambia quando cambiano password, ruolo o stato. Ogni sessione porta la versione con
 * cui è nata: se non coincide più, la sessione non vale (chi aveva la vecchia password resta fuori).
 */
import crypto from 'crypto';
import type { Db } from '../db/index';
import { hashFinto, hashPassword, problemaPassword, verificaPassword } from './password';

export type Ruolo = 'admin' | 'utente';

export interface Utente {
  id: string;
  username: string;
  nome: string;
  ruolo: Ruolo;
  attivo: boolean;
  deve_cambiare: boolean;
  commesse: string[];
  versione_sessione: number;
  creato_il: Date;
  creato_da: string | null;
  ultimo_accesso: Date | null;
  email: string | null;
  magazzino_limitato: boolean;
}

const CAMPI = 'id, username, nome, ruolo, attivo, deve_cambiare, commesse, versione_sessione, creato_il, creato_da, ultimo_accesso, email, magazzino_limitato';
export const USERNAME_RE = /^[a-z0-9][a-z0-9._@-]{2,63}$/;

/** Email dell'account: serve a verificare chi chiede una nuova password e ad avvisare il titolare. */
export const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;
export function pulisciEmail(v: unknown): { email: string | null; errore?: string } {
  const e = String(v ?? '').trim().toLowerCase().slice(0, 200);
  if (!e) return { email: null };
  return EMAIL_RE.test(e) ? { email: e } : { email: null, errore: 'Indirizzo email non valido' };
}

export const normalizzaUsername = (u: unknown) => String(u ?? '').trim().toLowerCase();

export function problemaUsername(u: string): string {
  return USERNAME_RE.test(u) ? '' : 'Nome utente non valido: da 3 a 64 caratteri fra lettere minuscole, numeri, . _ @ -';
}

export async function elencoUtenti(db: Db): Promise<Utente[]> {
  return db.q<Utente>(`SELECT ${CAMPI} FROM utenti ORDER BY ruolo, nome`);
}

export async function utentePerId(db: Db, id: string): Promise<Utente | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return db.uno<Utente>(`SELECT ${CAMPI} FROM utenti WHERE id = $1`, [id]);
}

export async function utentePerUsername(db: Db, username: string): Promise<Utente | null> {
  return db.uno<Utente>(`SELECT ${CAMPI} FROM utenti WHERE username = $1`, [normalizzaUsername(username)]);
}

export async function contaAdminAttivi(db: Db, escluso?: string): Promise<number> {
  return Number(
    await db.valore(`SELECT COUNT(*) FROM utenti WHERE ruolo = 'admin' AND attivo AND id <> COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000')`, [
      escluso || null,
    ])
  );
}

export interface NuovoUtente {
  username: string;
  nome: string;
  password: string;
  ruolo?: Ruolo;
  commesse?: string[];
  deveCambiare?: boolean;
  creatoDa?: string;
  email?: string | null;
}

export async function creaUtente(db: Db, n: NuovoUtente): Promise<Utente> {
  const username = normalizzaUsername(n.username);
  const errore = problemaUsername(username) || problemaPassword(n.password, username);
  if (errore) throw Object.assign(new Error(errore), { status: 400 });
  const nome = String(n.nome || username).trim().slice(0, 80) || username;
  const hash = await hashPassword(n.password);
  try {
    const u = await db.uno<Utente>(
      `INSERT INTO utenti (id, username, nome, hash, ruolo, commesse, deve_cambiare, creato_da, email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${CAMPI}`,
      [crypto.randomUUID(), username, nome, hash, n.ruolo === 'admin' ? 'admin' : 'utente', pulisciCommesse(n.commesse), n.deveCambiare !== false, n.creatoDa || null, n.email || null]
    );
    return u!;
  } catch (e) {
    if (/duplicate|unique/i.test(String((e as Error).message))) {
      throw Object.assign(new Error(`Esiste già un account "${username}"`), { status: 409 });
    }
    throw e;
  }
}

/**
 * Account da una richiesta approvata (16/11/2026): la password è quella che la persona ha scelto nel
 * modulo, già cifrata; non deve cambiarla al primo accesso. Ruolo sempre "utente" (admin si diventa dal
 * pannello, con una scelta esplicita).
 */
export async function creaUtenteDaRichiesta(
  db: Db,
  r: { username: string; nome: string; email: string; hash: string; commesse: string[]; creatoDa: string }
): Promise<Utente> {
  if (!r.hash.startsWith('scrypt$')) throw Object.assign(new Error('Richiesta senza password: va rifatta'), { status: 409 });
  try {
    const u = await db.uno<Utente>(
      `INSERT INTO utenti (id, username, nome, hash, ruolo, commesse, deve_cambiare, creato_da, email)
       VALUES ($1, $2, $3, $4, 'utente', $5, false, $6, $7) RETURNING ${CAMPI}`,
      [crypto.randomUUID(), r.username, r.nome, r.hash, pulisciCommesse(r.commesse), r.creatoDa, r.email]
    );
    return u!;
  } catch (e) {
    if (/duplicate|unique/i.test(String((e as Error).message))) {
      throw Object.assign(new Error(`Esiste già un account "${r.username}"`), { status: 409 });
    }
    throw e;
  }
}

export function pulisciCommesse(lista: unknown): string[] {
  if (!Array.isArray(lista)) return [];
  const out: string[] = [];
  for (const c of lista.slice(0, 300)) {
    const s = String(c ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * Username e password giusti → l'utente (anche se disattivato: lo decide chi chiama, e lo dice solo a
 * chi ha la password giusta). Sbagliati o account inesistente → null, nello stesso tempo.
 */
export async function verificaCredenziali(db: Db, username: string, password: string): Promise<Utente | null> {
  const riga = await db.uno<Utente & { hash: string }>(`SELECT ${CAMPI}, hash FROM utenti WHERE username = $1`, [
    normalizzaUsername(username),
  ]);
  if (!riga) {
    await verificaPassword(password, await hashFinto());
    return null;
  }
  if (!(await verificaPassword(password, riga.hash))) return null;
  const { hash: _hash, ...utente } = riga;
  return utente;
}

/** Nuova password: le sessioni aperte prima smettono di valere. */
export async function impostaPassword(db: Db, id: string, password: string, deveCambiare: boolean): Promise<void> {
  const hash = await hashPassword(password);
  await db.esegui(
    `UPDATE utenti SET hash = $2, deve_cambiare = $3, versione_sessione = versione_sessione + 1 WHERE id = $1`,
    [id, hash, deveCambiare]
  );
}

/** Primo amministratore: solo se non c'è ancora nessun account e le variabili ci sono. */
export async function creaAdminDaAmbiente(db: Db): Promise<void> {
  const username = normalizzaUsername(process.env.ADMIN_USERNAME);
  const password = String(process.env.ADMIN_PASSWORD || '');
  if (!username || !password) return;
  const ci = Number(await db.valore('SELECT COUNT(*) FROM utenti'));
  if (ci > 0) return;
  try {
    await creaUtente(db, {
      username,
      nome: process.env.ADMIN_NOME || username,
      password,
      ruolo: 'admin',
      deveCambiare: false,
      creatoDa: 'avvio (ADMIN_USERNAME)',
    });
    console.log(`[accesso] creato il primo amministratore "${username}"`);
  } catch (e) {
    // due istanze che partono insieme: la seconda trova l'account già creato
    if ((e as { status?: number }).status !== 409) console.error(`[accesso] amministratore non creato: ${(e as Error).message}`);
  }
}
