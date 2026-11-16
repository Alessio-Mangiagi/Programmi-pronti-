/**
 * Password: scrypt (libreria standard di Node), sale casuale per account, confronto a tempo costante.
 * Formato salvato: "scrypt$<N>$<sale hex>$<hash hex>". Asincrono: non blocca il server mentre calcola.
 */
import crypto from 'crypto';

const N = 16384;
const R = 8;
const P = 1;
const LUNGHEZZA = 64;
export const MIN_PASSWORD = 10;

function scrypt(password: string, sale: Buffer, n: number): Promise<Buffer> {
  return new Promise((ok, ko) =>
    crypto.scrypt(password.normalize('NFKC'), sale, LUNGHEZZA, { N: n, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) =>
      e ? ko(e) : ok(k)
    )
  );
}

export async function hashPassword(password: string): Promise<string> {
  const sale = crypto.randomBytes(16);
  const k = await scrypt(password, sale, N);
  return `scrypt$${N}$${sale.toString('hex')}$${k.toString('hex')}`;
}

export async function verificaPassword(password: string, salvato: string): Promise<boolean> {
  const [alg, n, sale, hash] = String(salvato || '').split('$');
  if (alg !== 'scrypt' || !n || !sale || !hash) return false;
  const atteso = Buffer.from(hash, 'hex');
  const k = await scrypt(String(password), Buffer.from(sale, 'hex'), Number(n));
  return k.length === atteso.length && crypto.timingSafeEqual(k, atteso);
}

// Hash "a vuoto" per gli username che non esistono: il tempo di risposta del login non deve dire
// quali account ci sono.
let finto: Promise<string> | null = null;
export function hashFinto(): Promise<string> {
  if (!finto) finto = hashPassword(crypto.randomBytes(12).toString('hex'));
  return finto;
}

// Le più provate da chi tenta di entrare a caso (il programma online è raggiungibile da internet).
const COMUNI = ['password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'cosedil', 'magazzino', 'admin', 'administrator', 'amministratore', 'benvenuto', 'cambiami', 'letmein', 'iloveyou'];

/**
 * Regole della password scelta da una persona (o data dall'amministratore). '' = va bene.
 * Online il login è esposto a internet (16/11/2026): almeno 10 caratteri, non solo cifre, non una
 * ripetizione (almeno 4 caratteri diversi), non il nome utente, non una delle password più comuni.
 */
export function problemaPassword(password: unknown, username = ''): string {
  const p = String(password ?? '');
  if (p.length < MIN_PASSWORD) return `La password deve avere almeno ${MIN_PASSWORD} caratteri`;
  if (p.length > 200) return 'Password troppo lunga (massimo 200 caratteri)';
  const minuscola = p.toLowerCase();
  const utente = username.toLowerCase();
  if (utente && (minuscola === utente || minuscola.includes(utente))) return 'La password non può contenere il nome utente';
  if (/^\d+$/.test(p)) return 'La password non può essere fatta solo di cifre: aggiungi qualche lettera';
  if (new Set(p).size < 4) return 'La password ripete troppo pochi caratteri: usane almeno 4 diversi';
  const nucleo = minuscola.replace(/[^a-z]/g, '');
  if (COMUNI.some((c) => nucleo === c || minuscola === c)) return 'Questa password è tra le più usate: scegline una meno prevedibile';
  return '';
}

/** Password temporanea leggibile da dettare a voce: 12 caratteri senza quelli che si confondono. */
export function passwordTemporanea(): string {
  const alfabeto = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const byte = crypto.randomBytes(12);
  let s = '';
  for (const b of byte) s += alfabeto[b % alfabeto.length];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}
