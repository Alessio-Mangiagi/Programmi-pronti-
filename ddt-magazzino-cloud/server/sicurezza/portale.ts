// "><(((º> sabusabu <º)))><"
/**
 * Accesso con le credenziali del Portale della suite (18/12/2026).
 *
 * Decisione dell'utente: "tutto deve partire dal portale e le credenziali devono funzionare ovunque".
 * Il Portale gira nella rete dell'ufficio e da Vercel non si raggiunge, quindi qui non gli si può
 * chiedere se una password è giusta. È il Portale che viene da noi, e noi ci fidiamo di quello che ha
 * FIRMATO con la sua chiave (Ed25519). Di quella chiave qui c'è solo la metà pubblica, nella variabile
 * PORTALE_CHIAVE_PUBBLICA: serve a verificare, non a firmare. Senza la variabile tutto questo è spento
 * e il programma funziona come prima, con i suoi account.
 *
 * Due cose arrivano firmate (formato e regole: portale/online.js e shared/suite/CONTRATTI.md nel
 * repository della suite):
 *  1. il BIGLIETTO d'ingresso: chi è entrato nel Portale apre questo programma già entrato
 *     (GET /accesso/portale?b=...). Vale 60 secondi e una volta sola;
 *  2. la COPIA DEGLI UTENTI: l'elenco di chi può usare questo programma, con l'impronta scrypt della
 *     password del Portale (POST /api/portale/utenti). Con quella si entra dalla pagina di accesso
 *     con username (o email) e password del Portale, anche a Portale spento.
 *
 * Gli account restano quelli di questo programma (tabella utenti): commesse abilitate, ruolo e registro
 * delle attività sono legati a loro. Chi arriva dal Portale e non ha ancora un account lo riceve al
 * primo ingresso (creato_da = 'portale'), senza una password sua: entra solo con quella del Portale.
 * Quando il Portale lo toglie dall'elenco (disattivato, o programma non più fra i suoi) l'account
 * nato dal Portale viene disattivato alla copia successiva.
 */
import crypto from 'crypto';
import type { Db } from '../db/index';
import { hashPassword } from './password';
import { normalizzaUsername, USERNAME_RE, type Utente } from './utenti';

/** Id di questo programma nel registro del Portale ("DDT e Magazzino"). */
export const ID_APP = () => (process.env.PORTALE_ID_APP || 'ddt').trim();
/** Chi ha creato gli account nati da un ingresso dal Portale: è così che la copia li riconosce. */
export const CREATO_DAL_PORTALE = 'portale';

const CAMPI = 'id, username, nome, ruolo, attivo, deve_cambiare, commesse, versione_sessione, creato_il, creato_da, ultimo_accesso, email, magazzino_limitato';
// intestazione fissa di una chiave pubblica Ed25519 nella forma SPKI: davanti ai 32 byte della chiave
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

// Le tabelle utenti_portale (la copia) e biglietti_portale (i biglietti già usati) stanno in
// server/db/schema.ts con le altre; la serie dell'ultimo elenco salvato sta in impostazioni
// (chiave 'portale_serie').

/** La chiave pubblica del Portale, o null se non è configurata (allora niente accesso dal Portale). */
function chiavePubblica(): crypto.KeyObject | null {
  const grezza = Buffer.from((process.env.PORTALE_CHIAVE_PUBBLICA || '').trim(), 'base64url');
  if (grezza.length !== 32) return null;
  try {
    return crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, grezza]), format: 'der', type: 'spki' });
  } catch {
    return null;
  }
}

export const portaleAttivo = () => chiavePubblica() !== null;

export interface Biglietto {
  tipo: 'biglietto';
  jti: string;
  exp: number;
  sub: string;
  nome: string;
  email: string;
  admin: boolean;
}
export interface UtentePortale {
  username: string;
  nome: string;
  email: string;
  admin: boolean;
  salt: string;
  hash: string;
}
export interface Elenco {
  tipo: 'utenti';
  serie: number;
  utenti: UtentePortale[];
}

/**
 * Apre una busta firmata dal Portale: "v1.<contenuto base64url>.<firma base64url>".
 * Ritorna il contenuto solo se la firma è del Portale, il tipo è quello atteso, è indirizzata a questo
 * programma (aud), non è scaduta e non è datata nel futuro di oltre un minuto. Altrimenti null: chi
 * chiama non deve sapere perché, e a chi tenta non lo si dice.
 */
export function apriBusta<T extends { tipo: string }>(busta: unknown, tipo: T['tipo'], ora = Date.now()): T | null {
  const chiave = chiavePubblica();
  const parti = String(busta ?? '').split('.');
  if (!chiave || parti.length !== 3 || parti[0] !== 'v1') return null;
  try {
    if (!crypto.verify(null, Buffer.from(`${parti[0]}.${parti[1]}`), chiave, Buffer.from(parti[2], 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(parti[1], 'base64url').toString('utf8'));
    const adesso = Math.floor(ora / 1000);
    if (!c || c.tipo !== tipo || c.aud !== ID_APP()) return null;
    if (!(c.exp > adesso) || !(c.iat <= adesso + 60)) return null;
    return c as T;
  } catch {
    return null;
  }
}

/** La password è quella del Portale? Stesso calcolo di hashPw in portale/server.js, a tempo costante. */
function passwordDelPortale(password: string, salt: string, hash: string): Promise<boolean> {
  return new Promise((ok) => {
    crypto.scrypt(password, salt, 64, (e, k) => {
      const atteso = Buffer.from(hash, 'hex');
      ok(!e && k.length === atteso.length && crypto.timingSafeEqual(k, atteso));
    });
  });
}

// Impronta finta per i nomi che nella copia non ci sono (vedi accessoConPasswordPortale).
const SALT_FINTO = crypto.randomBytes(16).toString('hex');
const HASH_FINTO = '0'.repeat(128);

/**
 * Salva l'elenco arrivato dal Portale e allinea gli account nati dal Portale.
 * Ritorna quanti utenti ci sono ora, oppure null se l'elenco è più vecchio di quello già salvato
 * (serie più bassa o uguale): un elenco di ieri non deve rimettere dentro chi è stato tolto oggi.
 */
export async function salvaElenco(db: Db, elenco: Elenco): Promise<number | null> {
  const serie = Number(elenco.serie);
  if (!Number.isFinite(serie) || !Array.isArray(elenco.utenti)) return null;
  // solo voci ben fatte: un nome utente che qui non potrebbe esistere non entra nella copia
  const utenti = elenco.utenti
    .map((u) => ({
      username: normalizzaUsername(u?.username), nome: String(u?.nome || u?.username || '').slice(0, 80),
      email: String(u?.email || '').trim().toLowerCase().slice(0, 200), admin: u?.admin === true,
      salt: String(u?.salt || ''), hash: String(u?.hash || ''),
    }))
    .filter((u) => USERNAME_RE.test(u.username) && /^[0-9a-f]{16,128}$/i.test(u.salt) && /^[0-9a-f]{128}$/i.test(u.hash));
  return db.tx(async (t) => {
    const prima = Number((await t.valore<{ serie: number }>(`SELECT valore FROM impostazioni WHERE chiave = 'portale_serie'`))?.serie ?? 0);
    if (serie <= prima) return null;
    // Revisione di sicurezza del 18/12/2026: chi nel Portale ha cambiato password, o è uscito dall'elenco,
    // perde le sessioni aperte qui (versione_sessione sale, come al cambio della password del programma).
    // Prima una sessione aperta con la password vecchia, magari da chi l'aveva rubata, restava valida.
    // Si guarda la copia di prima: chi non c'era non è toccato, la prima copia non butta fuori nessuno.
    const vecchi = await t.q<{ username: string; salt: string; hash: string }>('SELECT username, salt, hash FROM utenti_portale');
    const nuovi = new Map(utenti.map((u) => [u.username, u]));
    const cambiati = vecchi
      .filter((v) => { const n = nuovi.get(v.username); return !n || n.hash.toLowerCase() !== v.hash.toLowerCase() || n.salt.toLowerCase() !== v.salt.toLowerCase(); })
      .map((v) => v.username);
    if (cambiati.length) await t.esegui('UPDATE utenti SET versione_sessione = versione_sessione + 1 WHERE username = ANY($1)', [cambiati]);
    await t.esegui('DELETE FROM utenti_portale');
    for (const u of utenti) {
      await t.esegui('INSERT INTO utenti_portale (username, nome, email, admin, salt, hash) VALUES ($1, $2, $3, $4, $5, $6)', [
        u.username, u.nome, u.email, u.admin, u.salt, u.hash,
      ]);
    }
    await t.esegui(
      `INSERT INTO impostazioni (chiave, valore) VALUES ('portale_serie', $1)
       ON CONFLICT (chiave) DO UPDATE SET valore = EXCLUDED.valore, aggiornato = now()`,
      [JSON.stringify({ serie })]
    );
    // Account nati dal Portale: fuori dall'elenco = disattivati (e sessioni chiuse: caricaUtente rilegge
    // "attivo" a ogni richiesta); nell'elenco = attivi, con nome, email e ruolo di adesso. Gli account
    // creati qui dall'amministratore non si toccano: hanno la loro password e le loro regole.
    const nomi = utenti.map((u) => u.username);
    await t.esegui(`UPDATE utenti SET attivo = false WHERE creato_da = $1 AND attivo AND NOT (username = ANY($2))`, [CREATO_DAL_PORTALE, nomi]);
    for (const u of utenti) {
      await t.esegui(
        `UPDATE utenti SET attivo = true, nome = $2, email = NULLIF($3, ''), ruolo = $4,
                versione_sessione = versione_sessione + (CASE WHEN ruolo <> $4 THEN 1 ELSE 0 END)
         WHERE username = $1 AND creato_da = $5`,
        [u.username, u.nome, u.email, u.admin ? 'admin' : 'utente', CREATO_DAL_PORTALE]
      );
    }
    return utenti.length;
  });
}

/**
 * L'account di questo programma per una persona riconosciuta dal Portale; lo crea se manca.
 * Un account nuovo nasce senza una password utilizzabile (hash di una stringa a caso che nessuno
 * conosce) e senza commesse: un utente normale le riceve dall'amministratore, un admin le ha tutte.
 * Ritorna null se lo username non è valido per questo programma.
 */
export async function accountDalPortale(db: Db, chi: { username: string; nome: string; email: string; admin: boolean }): Promise<Utente | null> {
  const username = normalizzaUsername(chi.username);
  if (!USERNAME_RE.test(username)) return null;
  const gia = await db.uno<Utente>(`SELECT ${CAMPI} FROM utenti WHERE username = $1`, [username]);
  if (gia) return gia;
  const hash = await hashPassword(crypto.randomBytes(32).toString('hex'));
  try {
    return await db.uno<Utente>(
      `INSERT INTO utenti (id, username, nome, hash, ruolo, deve_cambiare, creato_da, email)
       VALUES ($1, $2, $3, $4, $5, false, $6, NULLIF($7, '')) RETURNING ${CAMPI}`,
      [crypto.randomUUID(), username, String(chi.nome || username).slice(0, 80), hash, chi.admin ? 'admin' : 'utente', CREATO_DAL_PORTALE, chi.email || '']
    );
  } catch (e) {
    // due ingressi insieme: il secondo trova l'account appena creato dal primo
    if (/duplicate|unique/i.test(String((e as Error).message))) return db.uno<Utente>(`SELECT ${CAMPI} FROM utenti WHERE username = $1`, [username]);
    throw e;
  }
}

/**
 * Login con le credenziali del Portale: `login` è lo username o l'email del Portale.
 * Ritorna l'account di questo programma (creato se manca) oppure null. Si chiama solo dopo che la
 * password propria del programma non ha funzionato: quella resta valida come prima.
 */
export async function accessoConPasswordPortale(db: Db, login: string, password: string): Promise<Utente | null> {
  if (!portaleAttivo()) return null;
  const l = String(login || '').trim().toLowerCase();
  const righe = await db.q<UtentePortale>('SELECT username, nome, email, admin, salt, hash FROM utenti_portale WHERE username = $1 OR (email <> \'\' AND email = $1)', [l]);
  // un'email di due persone non identifica nessuno (stessa regola del Portale)
  const voce = righe.find((r) => r.username === l) || (righe.length === 1 ? righe[0] : null);
  // Senza voce si calcola lo stesso, su un'impronta finta (sempre falso): la risposta dura uguale e dal
  // tempo non si capisce chi è fra gli utenti del Portale (revisione di sicurezza del 18/12/2026).
  const giusta = await passwordDelPortale(password, voce?.salt ?? SALT_FINTO, voce?.hash ?? HASH_FINTO);
  if (!voce || !giusta) return null;
  return accountDalPortale(db, voce);
}

/**
 * Biglietto d'ingresso: lo apre, lo segna usato e ritorna l'account. null se non vale (firma, scadenza,
 * altro programma, già usato) o se la chiave del Portale non è configurata.
 */
export async function accessoConBiglietto(db: Db, busta: unknown): Promise<Utente | null> {
  const b = apriBusta<Biglietto>(busta, 'biglietto');
  if (!b || typeof b.jti !== 'string' || !/^[0-9a-f]{16,64}$/.test(b.jti)) return null;
  await db.esegui('DELETE FROM biglietti_portale WHERE scade < now()');
  // la chiave primaria fa da arbitro: due richieste con lo stesso biglietto, ne passa una
  const nuovo = await db.esegui('INSERT INTO biglietti_portale (jti, scade) VALUES ($1, to_timestamp($2)) ON CONFLICT (jti) DO NOTHING', [b.jti, b.exp + 60]);
  if (nuovo !== 1) return null;
  return accountDalPortale(db, { username: b.sub, nome: b.nome, email: b.email, admin: b.admin === true });
}
