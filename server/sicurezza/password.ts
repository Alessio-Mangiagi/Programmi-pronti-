/**
 * Password: scrypt (libreria standard di Node), sale casuale per account, confronto a tempo costante.
 * Formato salvato: "scrypt$<N>$<sale hex>$<hash hex>". Asincrono: non blocca il server mentre calcola.
 */
import crypto from 'crypto';

const N = 16384;
const R = 8;
const P = 1;
const LUNGHEZZA = 64;
export const MIN_PASSWORD = 8;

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

/** Regole della password scelta da una persona (o data dall'amministratore). '' = va bene. */
export function problemaPassword(password: unknown, username = ''): string {
  const p = String(password ?? '');
  if (p.length < MIN_PASSWORD) return `La password deve avere almeno ${MIN_PASSWORD} caratteri`;
  if (p.length > 200) return 'Password troppo lunga (massimo 200 caratteri)';
  if (username && p.toLowerCase() === username.toLowerCase()) return 'La password non può essere uguale al nome utente';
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
