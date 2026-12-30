import express from 'express';
import session from 'express-session';
import sessionFileStore from 'session-file-store';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import routes from './routes';
// Gate SSO condiviso con le altre app della suite (shared/sso, cartella sorella
// del progetto). I tipi arrivano da shared/sso/cosedil-sso.d.ts; a runtime sia
// src/ sia dist/ stanno un livello sotto la radice dell'app, quindi lo stesso
// path relativo risolve in sviluppo e in build.
import cosedilSSO, { cosedilAttivita } from '../../shared/sso/cosedil-sso';
import { errorHandler } from './utils/errorHandler';
import { accountAncoraValido, ingressoDalPortale } from './middleware/auth';
import { proxyMagazzino } from './services/proxyMagazzino';
import { codicePerMagazzino } from './services/commessaSessione';
import { metricsMiddleware } from './utils/metrics';
import { conRitentativi } from './utils/sessioniFile';
import logger from './utils/logger';
import { config as appCfg, APP_DIR } from './config';

// Recupera il segreto di sessione con fallback:
// 1. Session_SECRET env var (per deployment distribuiti con più istanze)
// 2. .session.key file persistente (per single-process garantisce continuità sessioni)
// 3. Random temporaneo se tutto fallisce (non persiste)
function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length > 0) {
    return process.env.SESSION_SECRET;
  }
  if (appCfg.serverMode) {
    logger.warn(
      'serverMode attivo ma SESSION_SECRET non impostato: imposta la env per mantenere le sessioni valide tra deploy/istanze.'
    );
  }

  // "><(((º> sabusabu <º)))><"
  const keyPath = path.join(__dirname, '..', '.session.key');
  try {
    // Riutilizza segreto esistente se già salvato
    if (fs.existsSync(keyPath)) return fs.readFileSync(keyPath, 'utf8').trim();

    // Genera e salva nuovo segreto con permessi ristretti
    const secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, secret, { encoding: 'utf8', mode: 0o600 });
    return secret;
  } catch (e) {
    logger.warn(`Impossibile persistere il segreto di sessione: ${(e as Error).message}`);
    return crypto.randomBytes(32).toString('hex');
  }
}

// In produzione con filesystem effimero, le chiavi di crittografia diventano inaccessibili
// dopo ogni redeploy. Avvisa se serverMode attivo ma DDT_USERS_KEY non esplicitato.
if (appCfg.serverMode && !process.env.DDT_USERS_KEY) {
  logger.warn(
    'serverMode attivo ma DDT_USERS_KEY non impostato: in hosting con filesystem effimero gli account potrebbero non essere più decifrabili dopo un redeploy. Imposta DDT_USERS_KEY.'
  );
}

const app = express();

// Gate SSO: richiede il login del Portale Suite Cosedil. Portale giù = accesso
// chiuso (COSEDIL_SSO_FAIL=open per il vecchio comportamento; COSEDIL_SSO=off
// per disattivare). Deve stare prima di tutto il resto.
// Due id (09/11/2026, "DDT e Magazzino" è un programma solo): entra chi è abilitato al Lettore DDT
// o al Magazzino; l'admin resta quello di 'ddt'. La sezione DDT chiede comunque l'account DDT.
app.use(cosedilSSO({ app: ['ddt', 'magazzino'] }));

// Attività per la plancia admin del portale: presenza (il keepalive della
// pagina pinga ogni 10s, quindi il portale sa quando l'utente chiude DDT) e le
// azioni che contano, scritte nel registro solo se vanno a buon fine.
// Il dettaglio è un nome file o di versione, mai il contenuto del DDT.
const testo = (v: unknown): string => (typeof v === 'string' ? v : '');
app.use(
  cosedilAttivita({
    app: 'ddt',
    eventi: [
      {
        percorso: '/auth/login',
        azione: 'Accesso a DDT',
        dettaglio: (req) => testo(req.body?.username),
      },
      { percorso: '/auth/logout', azione: 'Uscita da DDT' },
      {
        percorso: '/claude-to-excel',
        azione: 'DDT convertito in Excel',
        dettaglio: (req) => testo(req.body?.pdfFileName),
      },
      {
        percorso: '/log-excel-validation',
        azione: 'Excel verificato',
        dettaglio: (req) =>
          testo(req.body?.fileName) +
          // validated=false arriva al download (Excel ancora da controllare), non è un rifiuto
          (req.body?.validated === true ? ' · convalidato' : ' · da convalidare'),
      },
      {
        percorso: '/batch/jobs',
        azione: 'Conversione batch avviata',
        dettaglio: (req) => testo(req.body?.inputDir),
      },
      { percorso: /^\/batch\/jobs\/[^/]+\/cancel$/, azione: 'Conversione batch annullata' },
      { percorso: /^\/batch\/jobs\/[^/]+\/al-paniere$/, azione: 'Risultati batch nel paniere' },
      {
        percorso: '/paniere',
        azione: 'Estrazione aggiunta al paniere',
        dettaglio: (req) => testo(req.body?.label),
      },
      { percorso: '/paniere/da-archivio', azione: "Estrazioni dall'archivio al paniere" },
      { metodo: 'DELETE', percorso: '/paniere', azione: 'Paniere svuotato' },
      {
        percorso: '/paniere/unisci',
        azione: 'Paniere unito in un Excel',
        dettaglio: (req) => testo(req.body?.nome),
      },
      {
        percorso: '/versions',
        azione: 'Versione salvata',
        dettaglio: (req) => testo(req.body?.name),
      },
      { metodo: 'DELETE', percorso: /^\/versions\/[^/]+$/, azione: 'Versione eliminata' },
      { percorso: '/export/csv', azione: 'Esportazione CSV' },
      { percorso: '/export/json', azione: 'Esportazione JSON' },
    ],
  })
);

// Dietro reverse proxy/HTTPS (Nginx, Caddy, Render, ecc.) per cookie secure e req.ip corretti.
if (appCfg.trustProxy) app.set('trust proxy', 1);

// ── Cookie di sessione e HTTPS (revisione di sicurezza del 30/12/2026, falla n. 12) ──────────────
// Prima il cookie ddt_sid aveva `Secure` solo con "secureCookies": true in config.json, che di serie è
// false: anche quando la suite stava dietro HTTPS (SUITE_DOMINIO + Caddy) il cookie usciva senza, e un
// browser lo avrebbe rimandato in chiaro alla prima richiesta http:// verso lo stesso nome.
//  - "secureCookies": true  → `Secure` sempre (e senza HTTPS il cookie non viene emesso: è voluto);
//  - altrimenti 'auto'      → `Secure` da solo quando la richiesta è arrivata in HTTPS, niente in HTTP
//    (l'uso di sempre su http://localhost o in LAN continua a funzionare, senza toccare config.json).
// Che la richiesta sia arrivata in HTTPS, dietro un proxy, lo dice X-Forwarded-Proto: express-session
// ci crede con "trustProxy": true oppure, qui sotto, quando la suite dichiara di stare dietro il suo
// proxy (SUITE_DOMINIO: le app ascoltano solo su 127.0.0.1 e le espone Caddy). `proxy: true` vale solo
// per questa decisione sul cookie: req.ip e i limiti per indirizzo restano quelli di utils/richiesta.
const DIETRO_PROXY_SUITE = !!String(process.env.SUITE_DOMINIO || '').trim();
const HOST_LOCALE = /^(127\.|localhost$|::1$|\[::1\]$)/i.test(String(appCfg.host || '').trim());
if (!HOST_LOCALE && !appCfg.secureCookies && !appCfg.trustProxy && !DIETRO_PROXY_SUITE) {
  logger.warn(
    `In ascolto su ${appCfg.host} senza HTTPS: il cookie di sessione e i dati viaggiano in chiaro sulla rete. ` +
      "Per l'uso da altri PC metti il programma dietro HTTPS (SUITE_DOMINIO + Caddy della suite, oppure " +
      'un reverse proxy con "trustProxy": true e "secureCookies": true in config.json).'
  );
}

// Store sessioni persistente su file system. Le sessioni sopravvivono ai riavvii (single-process).
// Per architetture multi-istanza usare store condiviso come Redis o Database.
const FileStore = sessionFileStore(session);
// DDT_SESSIONS_DIR solo per i test (src/__tests__/env.ts): le sessioni dei login finti non
// devono finire nella cartella sessions/ dell'installazione.
const sessionsDir = process.env.DDT_SESSIONS_DIR || path.join(APP_DIR, 'sessions');
try {
  if (!fs.existsSync(sessionsDir)) fs.mkdirSync(sessionsDir, { recursive: true });
} catch (_) {}

app.use(
  session({
    // conRitentativi: le scritture della stessa sessione da richieste parallele si scontrano su Windows
    // (EPERM nel rename); session-file-store ritenta solo le letture (utils/sessioniFile.ts)
    store: conRitentativi(
      new FileStore({
        path: sessionsDir,
        ttl: 12 * 60 * 60, // TTL 12h, sincronizzato con cookie.maxAge
        retries: 2,
        reapInterval: 60 * 60, // Pulizia automatica sessioni scadute ogni ora
        logFn: () => {}, // Silenzia log del store file
      })
    ),
    // Nome proprio e non il default "connect.sid": i cookie valgono per host,
    // non per porta, e Lettore DDT e Verifica Requisiti sono entrambe Express
    // sullo stesso PC. Con lo stesso nome, la prima che scrive in sessione
    // butterebbe fuori l'altra ("Accesso richiesto").
    name: 'ddt_sid',
    secret: getSessionSecret(),
    resave: false,
    saveUninitialized: false,
    rolling: true, // Rinnova la scadenza a ogni richiesta attiva (non req inattive)
    // undefined = vale il "trust proxy" di Express (config trustProxy); true = crede a X-Forwarded-Proto
    proxy: DIETRO_PROXY_SUITE ? true : undefined,
    cookie: {
      httpOnly: true, // Blocca accesso da JavaScript (previene XSS token steal)
      sameSite: 'lax', // Mitiga CSRF
      secure: appCfg.secureCookies ? true : 'auto', // vedi sopra: 'auto' = Secure quando si è in HTTPS
      maxAge: 12 * 60 * 60 * 1000, // 12h
    },
  })
);

// Account disattivato o eliminato dopo il login: la sessione aperta smette di valere alla prima
// richiesta (vedi accountAncoraValido). Subito dopo la sessione e prima di tutto ciò che la usa:
// ingressoDalPortale, il proxy /magazzino, il parser dei corpi grandi, le rotte.
app.use(accountAncoraValido);

// Chi è nel Portale entra senza seconda password se ha un account DDT con lo stesso username
// (vedi ingressoDalPortale). Dopo la sessione, perché la apre lui; prima delle rotte, perché
// /auth/me e requireAuth la vedano già in questa richiesta.
app.use(ingressoDalPortale);

// Sezione Magazzino di "DDT e Magazzino" (contratto C2): /magazzino/* va al Magazzino Operativo su
// 127.0.0.1:5200, con la commessa scelta all'ingresso in X-Suite-Commessa. Dopo gate e sessione (login
// del portale e commessa), PRIMA dei parser del corpo: il corpo (anche le foto multipart) va inoltrato
// intatto. Fuori dal router: rate limit, CORS e intestazioni di sicurezza le decide il Magazzino.
app.use('/magazzino', proxyMagazzino({ commessaPer: codicePerMagazzino }));

// Corpi JSON. Il limite normale è 1 MB: basta a login, paniere, versioni piccole, admin. Le rotte
// che ricevono estrazioni o versioni di progetto grosse accettano fino a 50 MB, ma solo da chi ha
// già una sessione: prima il parser da 50 MB stava davanti a tutto e chiunque raggiungesse la
// porta poteva tenerlo occupato con corpi enormi (revisione di sicurezza del 03/11/2026).
// La sessione sta sopra di proposito: il parser grande deve sapere se l'utente è autenticato.
// I PDF passano da multer; nessun client manda form urlencoded: lì basta poco.
const ROTTE_CORPO_GRANDE = [
  '/claude-to-excel',
  '/prepare-claude',
  '/versions',
  '/paniere',
  '/project',
  '/json-exports',
  '/log-excel-validation',
  '/ddt-check-duplicates',
  '/batch',
  '/export',
];
const jsonGrande = express.json({ limit: '50mb' });
app.use(ROTTE_CORPO_GRANDE, (req, res, next) =>
  req.session?.userId ? jsonGrande(req, res, next) : next()
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Middleware di telemetria che traccia latenza e metriche Prometheus
app.use(metricsMiddleware);

// Carica tutte le route (auth, data, claude, admin, system, versions)
app.use('/', routes);

// Handler globale di errori (fallback per eccezioni non catchate)
app.use(errorHandler);

export default app;
