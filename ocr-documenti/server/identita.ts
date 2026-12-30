// "><(((º> sabusabu <º)))><"
// Chi è il chiamante, e quando una richiesta SENZA identità è ancora ammessa.
//
// Punto unico della regola (prove di sicurezza del 30/12/2026). Prima, chi arrivava senza
// identità era trattato da amministratore in tre file diversi (accessoLavori.ts, cartella.ts,
// riferimenti.ts: `!identificato || admin`), sul presupposto «niente identità = niente gate =
// sviluppo, una persona sola sul suo PC». Il presupposto non reggeva: il gate di
// shared/sso/cosedil-sso.js lascia passare la richiesta SENZA `req.cosedil` anche quando è
// montato, con COSEDIL_SSO=off e con COSEDIL_SSO_FAIL=open a portale irraggiungibile. In quei
// casi `GET /api/utente` senza cookie rispondeva {"utente":null,"admin":true} e
// `PUT /api/cartella` passava, da tutta la rete se il server era esposto.
//
// La regola, adesso:
//   - «senza identità = tutto permesso» vale SOLO nello sviluppo locale, cioè quando il backend
//     non è esposto (`esposto()` qui sotto: non è produzione, ascolta su un indirizzo locale e il
//     dev server di Vite non è aperto alla rete) e quindi server.ts non monta il gate;
//   - in ogni altro avvio l'identità è obbligatoria: chi non ce l'ha non è amministratore, non
//     vede i lavori di nessuno e `richiediIdentita` gli risponde 401 su tutte le /api, tranne
//     quelle con un'autenticazione loro o senza dati (elenco passato da server.ts).
import type { NextFunction, Request, Response } from 'express'

/** Le variabili d'ambiente che decidono se il backend è esposto. */
export interface AmbienteAvvio { NODE_ENV?: string; OCR_BIND_HOST?: string; HOST?: string }

const INDIRIZZO_LOCALE = /^(127\.0\.0\.1|localhost|::1)$/i
/** True se `host` è un indirizzo di questa macchina soltanto (loopback). */
export const eIndirizzoLocale = (host: string | undefined): boolean => INDIRIZZO_LOCALE.test(String(host ?? '').trim())

/** Interfaccia su cui ascolta il backend: OCR_BIND_HOST, di default solo loopback. */
export const bindHost = (env: AmbienteAvvio = process.env): string => env.OCR_BIND_HOST || '127.0.0.1'

/**
 * True se al backend si può arrivare senza passare dal gate SSO del dev server di Vite, o da
 * un altro PC: allora server.ts monta il gate anche qui e l'identità diventa obbligatoria.
 *  - NODE_ENV=production: il frontend compilato lo serve il backend stesso (tools/avvio-prod.mjs);
 *  - OCR_BIND_HOST non locale: il backend ascolta in rete;
 *  - HOST=0.0.0.0: è il dev server di Vite ad ascoltare in rete (vite.config.ts, stessa prova)
 *    e a inoltrare le /api a questo backend, che altrimenti vedrebbe solo richieste «locali»
 *    senza identità. Col gate anche qui il cookie inoltrato da Vite viene verificato e ogni
 *    utente resta se stesso.
 */
export const esposto = (env: AmbienteAvvio = process.env): boolean =>
  env.NODE_ENV === 'production' || !eIndirizzoLocale(bindHost(env)) || env.HOST === '0.0.0.0'

/** True se in questo avvio una richiesta senza identità può tutto: solo sviluppo locale. */
export const senzaIdentitaPermesso = (env: AmbienteAvvio = process.env): boolean => !esposto(env)

/** La regola per questo processo, letta una volta all'avvio. */
export const SENZA_IDENTITA_PERMESSO = senzaIdentitaPermesso()

/** Identità del chiamante, come la mette il gate SSO in `req.cosedil`. */
export interface Chi {
  identificato: boolean    // false = la richiesta non porta un'identità verificata dal Portale
  utente?: string
  admin: boolean           // admin dell'app nel Portale (sempre false senza identità)
  tuttoPermesso: boolean   // true = senza identità MA in sviluppo locale: una persona sola sul suo PC
}

/**
 * Legge l'identità dalla richiesta (senza dipendere dai tipi di express). `senzaIdentita` è la
 * regola dell'avvio (SENZA_IDENTITA_PERMESSO): si passa a mano solo nei test.
 */
export const chiDa = (req: unknown, senzaIdentita = SENZA_IDENTITA_PERMESSO): Chi => {
  const c = (req as { cosedil?: { username?: string | null; admin?: boolean } } | null | undefined)?.cosedil
  if (!c?.username) return { identificato: false, admin: false, tuttoPermesso: senzaIdentita }
  return { identificato: true, utente: c.username, admin: !!c.admin, tuttoPermesso: false }
}

/**
 * True se `chi` può fare ciò che è riservato all'amministratore dell'app: lo è nel Portale,
 * oppure siamo nello sviluppo locale. Le rotte riservate chiedono questo, mai `!identificato`.
 */
export const comeAdmin = (chi: Chi): boolean => chi.admin || chi.tuttoPermesso

export const MSG_SENZA_IDENTITA = 'Accesso riservato: accedi dal Portale Suite Cosedil. '
  + 'Questa richiesta non porta un\'identità verificata (portale non raggiungibile, oppure verifica spenta con COSEDIL_SSO=off).'

const SEGMENTO_API = /(^|\/)api(\/|$)/
// Express instrada senza distinguere maiuscole e ignora la barra finale: "/API/Utente/" è
// /api/utente. Il confronto con l'elenco delle rotte libere si fa sulla stessa forma.
const formaRotta = (p: string): string => (p.toLowerCase().replace(/\/+$/, '') || '/')

/**
 * Middleware da montare in server.ts DOPO il gate SSO e prima di ogni rotta: quando l'identità
 * è obbligatoria (vedi `esposto`) rifiuta con 401 le richieste che non ce l'hanno. Serve nei
 * due casi in cui il gate lascia passare senza identità (COSEDIL_SSO=off, COSEDIL_SSO_FAIL=open
 * col portale giù) e per ogni rotta che in futuro venisse fatta saltare al gate.
 * Senza identità passano solo:
 *  - le rotte in `libere` (autenticazione propria, come il token di suite di
 *    server/suite-ocr.ts, o nessun dato: /api/health, /api/ping);
 *  - GET e HEAD fuori da /api: la pagina e i file statici di dist/, che non portano dati.
 * Tutto il resto (ogni /api, con qualunque maiuscola, e ogni POST/PUT/DELETE) risponde 401.
 */
export const richiediIdentita = (opz: { libere?: string[]; senzaIdentita?: boolean } = {}) => {
  const senzaIdentita = opz.senzaIdentita ?? SENZA_IDENTITA_PERMESSO
  const libere = new Set((opz.libere ?? []).map(formaRotta))
  return (req: Request, res: Response, next: NextFunction): void => {
    if (senzaIdentita || chiDa(req, false).identificato) return next()
    const rotta = formaRotta(req.path)
    if (libere.has(rotta)) return next()
    if (!SEGMENTO_API.test(rotta) && (req.method === 'GET' || req.method === 'HEAD')) return next()
    res.status(401).json({ ok: false, error: MSG_SENZA_IDENTITA })
  }
}
