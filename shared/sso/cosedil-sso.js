// cosedil-sso — Gate SSO condiviso col Portale Suite Cosedil (unica fonte JS).
//
// Questo file è CommonJS di proposito: le app ESM (agente, ocr) lo importano via
// cosedil-sso.mjs, quelle CommonJS (lettore-ddt, Auguri) con require().
// Non aggiungere un package.json in shared/: senza "type" Node legge .js come CJS.
//
// Middleware connect-style (req, res, next): funziona con Express e con il dev
// server di Vite (server.middlewares.use). Verifica la sessione del portale
// inoltrando il cookie del browser a  <portale>/api/verify.
//
// Comportamento:
//   - loggato nel portale          -> passa (next)
//   - non loggato, portale su      -> naviga verso il portale (302) / API 401
//   - loggato ma app riservata     -> 403 "chiedi l'abilitazione" (mai al login)
//   - portale irraggiungibile      -> dipende dal fail mode (vedi sotto)
//
// Fail mode. Di default il gate è CHIUSO: se il portale non risponde nessuno
// entra. Su un server in LAN è l'unica scelta difendibile — col fail-open
// bastava spegnere il portale per usare le app senza login. Su un PC singolo,
// dove l'app deve restare usabile da sola, si torna al vecchio comportamento con
// COSEDIL_SSO_FAIL=open.
//
// Admin per-app: passando { app: 'ocr' } il gate chiede al portale se questa
// sessione è admin PER QUELL'APP (ruolo utente o IP di provenienza, vedi
// data/ip-admin.json nel portale). L'esito finisce in req.cosedil =
// { username, nome, ruolo, email, admin, app, diretto, proprietario }. Poi:
//   { adminPaths: ['/api/admin'] }  -> quelle rotte rispondono 403 ai non-admin
//   { adminOnly: true }             -> l'INTERA app è riservata agli admin
//
// Config via variabili d'ambiente:
//   COSEDIL_SSO=off                        disabilita il gate (passthrough)
//   COSEDIL_PORTAL=http://localhost:8080   URL del portale per la verifica (default); se il nome è
//                                          "localhost" le chiamate vanno a 127.0.0.1 (vedi soloQuestoPc)
//   COSEDIL_PORTAL_PUBBLICO=https://portale.<dominio>   dove mandare il browser
//                                          al login (default = COSEDIL_PORTAL, com'è scritto)
//   COSEDIL_SSO_FAIL=open|closed           portale giù: passa / blocca (default closed)
//
// Profilo del portale (11/11/2026, shared/suite/CONTRATTI.md § 12): profiloPortale(login, app)
// chiede al portale (POST /api/suite/profilo, col token della suite) ruolo, admin, proprietario
// della suite, disattivato, programma abilitato, nome ed email di una persona. I programmi con
// account propri (Analista Dati) lo chiedono a ogni login, anche con la loro password, e allineano
// l'account. `proprietario` arriva anche in req.cosedil e socket.cosedil: dentro le app solo il
// proprietario della suite dà o toglie l'admin.

'use strict';

/**
 * L'indirizzo del portale per le chiamate da server a server: "localhost" diventa 127.0.0.1.
 *
 * Il portale ascolta su 127.0.0.1 (HOST in portale/server.js), ma su Windows il nome "localhost" si risolve
 * prima in ::1: lì il portale non c'è, e qualunque programma del PC può mettersi in ascolto su [::1]:8080 e
 * rispondere al posto suo «sessione valida, amministratore» (e ricevere il token della suite mandato a
 * /api/suite/profilo). Con l'indirizzo scritto in cifre non c'è un nome da risolvere. Gli altri indirizzi
 * (un altro host, [::1] scritto apposta) restano come sono.
 */
function soloQuestoPc(url) {
  try {
    const u = new URL(url);
    if (u.hostname.toLowerCase() !== 'localhost') return url;
    u.hostname = '127.0.0.1';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return url;   // URL malformato: resta com'è, la chiamata fallirà da sola
  }
}

// Com'è scritto nella configurazione: serve tale e quale per il browser, qui sotto.
const PORTAL_SCRITTO = (process.env.COSEDIL_PORTAL || 'http://localhost:8080').replace(/\/+$/, '');
// PORTAL è l'indirizzo che chiamano il gate e le app (anche COSEDIL_EVENTI, se non impostata): mai "localhost".
const PORTAL = soloQuestoPc(PORTAL_SCRITTO);
// Dietro reverse proxy la verifica resta in locale (PORTAL), ma il browser va
// mandato all'indirizzo pubblico: localhost:8080, per lui, e' il suo PC. Al browser "localhost" resta
// "localhost": il cookie di sessione del portale vale per quel nome, su 127.0.0.1 non lo porterebbe con sé.
const PORTAL_PUBBLICO = (process.env.COSEDIL_PORTAL_PUBBLICO || PORTAL_SCRITTO).replace(/\/+$/, '');
const ENABLED = (process.env.COSEDIL_SSO || 'on').toLowerCase() !== 'off';
const FAIL_OPEN = (process.env.COSEDIL_SSO_FAIL || 'closed').toLowerCase() === 'open';

// Un esito certo (loggato o no) vale 30s: evita di interrogare il portale a ogni
// richiesta. Un portale irraggiungibile vale molto meno: col gate chiuso un blip
// di rete bloccherebbe l'app per l'intera TTL, e non è un blip che vogliamo pagare.
const CACHE_TTL = 30_000;
const CACHE_TTL_IRRAGGIUNGIBILE = 3_000;
const cache = new Map();   // `${sid}|${app}` -> { exp, ok, reachable, admin, username, nome, ruolo }
const CACHE_MAX = 5000;    // oltre: via le voci scadute (e tutte, se non basta): niente crescita infinita

// Estensioni e prefissi che il gate lascia passare senza guardare la sessione: file statici, HMR di Vite.
// Tutto il resto (pagine, API con qualunque nome o maiuscole, download, websocket) richiede il login dal
// portale: prima si proteggevano solo le navigazioni HTML e i percorsi "/api", e una rotta con dati fuori
// da /api (o "/API" maiuscolo, che Express instrada lo stesso) rispondeva senza login (revisione del 03/11/2026).
//
// Revisione di sicurezza del 30/12/2026 (falle «GET che sembra un file statico» e «# nel percorso»):
//  - `.txt` non è più un'estensione libera: un export o un rapporto in testo è un dato, non un file del sito;
//  - codice, stili e font (ESTENSIONI_CODICE) passano ovunque: sono uguali per tutti e non portano dati;
//  - le immagini passano solo al primo livello ("/logo.png", "/favicon-32.png") o sotto le cartelle statiche:
//    "/documenti/7/anteprima.png" è l'anteprima di un documento e vuole il login;
//  - sotto /static/ e /assets/ passa solo ciò che ha un'estensione da file del sito (ESTENSIONI_STATICHE):
//    "/static/rapporto/42" è una rotta, e un allegato messo lì per sbaglio non esce senza login;
//  - un percorso con "#", "..", "\" o una codifica % rotta non è mai un file statico: un browser non li manda,
//    li scrive solo chi cerca di far leggere al gate un percorso diverso da quello che leggerà il router.
// Chi è loggato non nota differenze: il browser manda il cookie anche per le immagini e i file statici.
const ESTENSIONI_CODICE = /\.(css|js|mjs|map|ico|woff2?|ttf|otf|eot|webmanifest)$/i;
const ESTENSIONI_IMMAGINE = /\.(png|jpe?g|gif|svg|webp)$/i;
const ESTENSIONI_STATICHE = /\.(css|js|mjs|map|ico|woff2?|ttf|otf|eot|webmanifest|png|jpe?g|gif|svg|webp|json|wasm)$/i;
const CARTELLE_STATICHE = ['/static/', '/assets/'];
// Il dev server di Vite (HMR): percorsi senza estensione ("/@vite/client"), presenti solo in sviluppo.
const PREFISSI_VITE = ['/@vite', '/@react-refresh', '/node_modules/'];
// La scorciatoia vale solo per le richieste che un browser fa per un file: GET e HEAD. Un POST, PUT o
// DELETE verso "/qualcosa.png" non chiede un file, chiama una rotta. E un percorso con un segmento "api"
// è una rotta con dati anche se finisce come un'immagine (/api/foto/12.jpg, /api/lavori/<id>.txt):
// prima bastava l'estensione a saltare il login (revisione di sicurezza del 13/11/2026).
const METODI_ASSET = new Set(['GET', 'HEAD']);
const SEGMENTO_API = /(^|\/)api(\/|$)/i;

/**
 * Il percorso come lo leggerà il router dell'app: senza query, decodificato (%61 → a), con "\" girata in "/",
 * senza barre doppie, in minuscolo. Ritorna null se il percorso è un trucco ("#", "..", codifica % rotta):
 * il chiamante lo tratta come «non è un file statico» / «non è un percorso libero».
 * Serve a eAsset e al confronto con adminPaths: Express instrada "/API/Admin" e "/%61pi/admin" come
 * "/api/admin", quindi il gate deve ragionare sulla stessa forma.
 */
function percorsoNormale(url) {
  const grezzo = String(url || '/');
  if (grezzo.includes('#')) return null;
  let p = grezzo.split('?')[0];
  try { p = decodeURIComponent(p); } catch { return null; }
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  if (p.includes('#') || p.includes('\0') || /(^|\/)\.\.(\/|$)/.test(p)) return null;
  return p;
}

// True se la richiesta è per un file statico che non porta dati dell'utente (regole in testa al blocco).
function eAsset(url, metodo = 'GET') {
  if (!METODI_ASSET.has(String(metodo || 'GET').toUpperCase())) return false;
  const path = percorsoNormale(url);
  if (path === null || SEGMENTO_API.test(path)) return false;
  if (PREFISSI_VITE.some((p) => path.startsWith(p))) return true;
  if (CARTELLE_STATICHE.some((p) => path.startsWith(p))) return ESTENSIONI_STATICHE.test(path);
  if (ESTENSIONI_CODICE.test(path)) return true;
  // immagine al primo livello: logo, icone, favicon. Più in profondità può essere un dato.
  return ESTENSIONI_IMMAGINE.test(path) && path.lastIndexOf('/') === 0;
}

const MSG_NON_LOGGATO = 'Accesso riservato: accedi dal Portale Suite Cosedil';
const MSG_PORTALE_GIU = 'Portale Suite Cosedil non raggiungibile: impossibile verificare l\'accesso. '
  + 'Riprova tra poco o avvisa un amministratore.';
const MSG_NON_ADMIN = 'Riservato agli amministratori';
const MSG_NON_ABILITATO = 'Accesso riservato: questa app è abilitata solo ad alcuni utenti. '
  + 'Chiedi l\'abilitazione a un amministratore del portale.';
// Password provvisoria data da un amministratore: il portale risponde 403 con motivo "cambia-password"
// finché la persona non ne sceglie una sua (30/12/2026). Senza questo una password passata per email o a
// voce apriva subito tutte le app.
const MSG_CAMBIA_PASSWORD = 'Prima scegli la tua password nel Portale Suite Cosedil: quella che hai è provvisoria.';

function leggiSid(cookie) {
  const m = (cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith('sid='));
  return m ? m.slice(4) : '';
}

// Chiede al portale chi è l'utente di questo cookie (e se è admin per `app`).
// Ritorna sempre un oggetto: reachable=false significa "portale non risponde",
// che è diverso da ok=false ("portale risponde: non sei loggato").
async function verificaSessione(cookie, app) {
  const key = (leggiSid(cookie) || 'none') + '|' + (app || '');
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.exp > now) return hit;
  let out;
  try {
    const u = new URL(PORTAL + '/api/verify');
    if (app) u.searchParams.set('app', app);
    const r = await fetch(u, { headers: { Cookie: cookie || '' } });
    let data = {};
    try { data = await r.json(); } catch { /* corpo non-JSON: ignora */ }
    if (!data || typeof data !== 'object') data = {};
    // «Loggato» lo dice solo il portale, con la sua forma di risposta: 200, JSON, ok === true e uno
    // username. Prima bastava lo stato 200: se all'indirizzo del portale rispondeva un altro programma
    // (portale spento e porta occupata, COSEDIL_PORTAL sbagliato) con una pagina qualsiasi, le app
    // facevano entrare chiunque con utente null (revisione del 30/12/2026). Un 200 con un'altra forma
    // non è il portale: vale come «portale non raggiungibile».
    const eIlPortale = r.status !== 200
      || (data.ok === true && typeof data.username === 'string' && data.username.trim() !== '');
    if (!eIlPortale) throw new Error('risposta 200 che non è del portale');
    out = {
      ok: r.status === 200, reachable: true, admin: r.status === 200 && data.admin === true,
      // 403 = sessione valida ma app riservata a cui questo utente non ha accesso:
      // rimandarlo al login non servirebbe a niente, il login ce l'ha già fatto.
      vietato: r.status === 403,
      // 403 con motivo "cambia-password": la sessione c'è, ma la password è ancora quella provvisoria
      cambiaPassword: r.status === 403 && data.motivo === 'cambia-password',
      username: data.username || null, nome: data.nome || null, ruolo: data.ruolo || null,
      email: data.email || null,   // per le app con utenti propri (InCampo, SkyTower)
      // abilitato proprio a questo id e non solo a un'app che contiene (portale dal 09/11/2026; un portale
      // più vecchio non lo manda: undefined = non si sa, chi lo usa tiene il comportamento di prima)
      diretto: typeof data.diretto === 'boolean' ? data.diretto : undefined,
      // proprietario della suite (portale dall'11/11/2026): solo lui dà o toglie l'admin nelle app
      proprietario: !!data.proprietario,
    };
  } catch {
    out = { ok: false, reachable: false, admin: false, username: null, nome: null, ruolo: null, email: null, proprietario: false };
  }
  out.exp = now + (out.reachable ? CACHE_TTL : CACHE_TTL_IRRAGGIUNGIBILE);
  if (cache.size >= CACHE_MAX) {
    // un client che manda cookie sempre diversi non deve far crescere la memoria per sempre
    for (const [k, v] of cache) if (v.exp <= now) cache.delete(k);
    if (cache.size >= CACHE_MAX) cache.clear();
  }
  cache.set(key, out);
  return out;
}

function rispondi(res, code, isDoc, messaggio, headers) {
  res.statusCode = code;
  for (const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
  if (isDoc) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(messaggio);
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify({ ok: false, error: messaggio }));
}

// Più id app nello stesso programma (09/11/2026: "DDT e Magazzino" è un programma solo, con dentro il
// Lettore DDT e il Magazzino Operativo). Con { app: ['ddt', 'magazzino'] } entra chi è abilitato ad
// ALMENO UNO dei due: si chiede al portale il primo id (quello "di casa", che decide anche l'admin) e,
// solo se lì la risposta non è un sì, gli altri in ordine. req.cosedil.app dice quale id ha aperto la
// porta; admin resta quello del primo id (un admin del Magazzino non diventa admin del Lettore DDT).
// Con una stringa sola il comportamento è quello di sempre.
function idApp(opzione) {
  const lista = Array.isArray(opzione) ? opzione : [opzione];
  return lista.map((a) => String(a || '').trim()).filter(Boolean);
}

// Esito del portale per il primo id che dà accesso; se nessuno lo dà, l'esito del primo id (così
// "non loggato", "riservata" e "portale giù" restano quelli di sempre).
async function verificaPerApp(cookie, apps) {
  if (apps.length <= 1) {
    const v = await verificaSessione(cookie, apps[0] || '');
    return { v, app: apps[0] || '', admin: v.admin };
  }
  const primo = await verificaSessione(cookie, apps[0]);
  if (primo.ok || !primo.reachable) return { v: primo, app: apps[0], admin: primo.admin };
  for (const altro of apps.slice(1)) {
    const v = await verificaSessione(cookie, altro);
    if (v.ok) return { v, app: altro, admin: false };
  }
  return { v: primo, app: apps[0], admin: primo.admin };
}

function cosedilSSO(opts = {}) {
  const portal = (opts.portal || PORTAL_PUBBLICO).replace(/\/+$/, '');
  const apps = idApp(opts.app);                                 // id app per l'admin per-app (uno o più)
  const adminPaths = Array.isArray(opts.adminPaths) ? opts.adminPaths : [];
  const adminOnly = !!opts.adminOnly;
  const failOpen = opts.failOpen != null ? !!opts.failOpen : FAIL_OPEN;

  return async function cosedilSSOMiddleware(req, res, next) {
    try {
      if (!ENABLED) return next();
      const url = req.url || '/';
      const isDoc = (req.headers.accept || '').includes('text/html');
      // Fail-closed: passano solo gli asset statici (e l'HMR di Vite), e solo in GET/HEAD; tutto il
      // resto richiede la sessione del portale, qualunque sia il nome della rotta.
      if (!isDoc && eAsset(url, req.method)) return next();

      const esito = await verificaPerApp(req.headers.cookie, apps);
      const v = { ...esito.v, admin: esito.admin };
      // Identità + admin per-app a disposizione dell'app (rotte, UI, log); app = id che ha dato l'accesso.
      if (v.ok) req.cosedil = { username: v.username, nome: v.nome, ruolo: v.ruolo, email: v.email, admin: v.admin, app: esito.app, diretto: v.diretto, proprietario: !!v.proprietario };

      if (v.ok) {
        // Il confronto con adminPaths si fa sul percorso come lo instrada Express (minuscolo, decodificato,
        // senza barre doppie): prima "/API/admin/utenti" non cominciava per "/api/admin" e un utente normale
        // riceveva i dati degli amministratori. Un percorso-trucco (null) vale come rotta admin: si rifiuta.
        const normale = percorsoNormale(url);
        const rottaAdmin = adminOnly
          || (adminPaths.length > 0 && (normale === null
            || adminPaths.some((pre) => normale.startsWith(String(pre).toLowerCase()))));
        if (rottaAdmin && !v.admin) return rispondi(res, 403, isDoc, MSG_NON_ADMIN);
        return next();
      }

      if (v.cambiaPassword) {
        // La pagina va al portale, che apre da sé il cambio password; le chiamate ricevono il motivo.
        if (isDoc) { res.statusCode = 302; res.setHeader('Location', portal + '/'); return res.end(); }
        return rispondi(res, 403, isDoc, MSG_CAMBIA_PASSWORD);
      }
      if (v.vietato) return rispondi(res, 403, isDoc, MSG_NON_ABILITATO);

      if (!v.reachable) {
        // Portale giù: col gate aperto l'app resta usabile da sola (PC singolo),
        // col gate chiuso (default) non entra nessuno.
        if (failOpen) return next();
        return rispondi(res, 503, isDoc, MSG_PORTALE_GIU, { 'Retry-After': '10' });
      }

      // Portale raggiungibile e sessione assente/scaduta: al login.
      if (isDoc) {
        res.statusCode = 302;
        res.setHeader('Location', portal + '/');
        return res.end();
      }
      return rispondi(res, 401, isDoc, MSG_NON_LOGGATO);
    } catch (e) {
      // Un imprevisto nel gate non deve diventare una porta aperta: col gate
      // chiuso si risponde 503 come per il portale giù.
      if (failOpen) return next();
      return rispondi(res, 503, (req.headers.accept || '').includes('text/html'), MSG_PORTALE_GIU);
    }
  };
}

// Handshake di Socket.IO: io.use(cosedilSocketIO({ app: 'auguri', adminOnly: true })).
// I socket non passano dal middleware HTTP: senza questo, chi si collega via
// websocket parla con l'app senza aver mai fatto login.
function cosedilSocketIO(opts = {}) {
  const app = idApp(opts.app)[0] || '';   // socket di una sola app: vale il primo id
  const adminOnly = !!opts.adminOnly;
  const failOpen = opts.failOpen != null ? !!opts.failOpen : FAIL_OPEN;

  return async function cosedilSocketGate(socket, next) {
    try {
      if (!ENABLED) return next();
      const v = await verificaSessione(socket.handshake.headers.cookie, app);
      if (v.ok) {
        if (adminOnly && !v.admin) return next(new Error(MSG_NON_ADMIN));
        socket.cosedil = { username: v.username, nome: v.nome, ruolo: v.ruolo, email: v.email, admin: v.admin, proprietario: !!v.proprietario };
        return next();
      }
      if (v.cambiaPassword) return next(new Error(MSG_CAMBIA_PASSWORD));
      if (v.vietato) return next(new Error(MSG_NON_ABILITATO));
      // "><(((º> sabusabu <º)))><"
      if (!v.reachable) return failOpen ? next() : next(new Error(MSG_PORTALE_GIU));
      return next(new Error(MSG_NON_LOGGATO));
    } catch {
      return failOpen ? next() : next(new Error(MSG_PORTALE_GIU));
    }
  };
}

// ---------------------------------------------------------------------------
// Attività nelle app: presenza e azioni, verso il registro del portale.
//
// La plancia degli admin vuole sapere quando un utente ha CHIUSO un'app e cosa
// ci ha fatto dentro. Il portale non vede le schede delle app, quindi glielo
// dice il backend dell'app, inoltrando il cookie del browser come fa il gate:
//   - presenza: a ogni richiesta del browser (pagine, API, ping di keepalive)
//     si segnala "la sta usando", al massimo una volta al minuto per utente e
//     app. Quando i segnali smettono il portale chiude la sessione d'uso.
//   - eventi: le rotte elencate in `eventi`, se vanno a buon fine (status <400),
//     scrivono un'azione nel registro, es. "DDT convertito in Excel".
//
// Tutto fire-and-forget: un portale giù o lento non rallenta né rompe l'app.
//
// Config: COSEDIL_EVENTI=http://host:porta (default: il portale del gate).
// Il portale che avvia un'app la imposta da sé verso se stesso.

const EVENTI = (process.env.COSEDIL_EVENTI || PORTAL).replace(/\/+$/, '');
const PRESENZA_OGNI = 60_000;
const ultimaPresenza = new Map();   // `${sid}|${app}` -> ms dell'ultimo segnale

// Token di servizio della suite (shared/suite/suite_link.js), letto una volta.
// Il portale accetta presenza ed eventi solo con questo token: il cookie da solo
// non basta, perché un utente potrebbe chiamare /api/evento dal proprio browser e
// scrivere righe a piacere nel suo storico (revisione di sicurezza del
// 03/11/2026, portale punto 15). Il browser il token non lo ha, il backend sì.
let tokenSuite = null;
function leggiTokenSuite() {
  if (tokenSuite === null) {
    try { tokenSuite = require('../suite/suite_link.js').token(); } catch { tokenSuite = ''; }
  }
  return tokenSuite;
}

function inviaAlPortale(percorso, cookie, corpo) {
  return fetch(EVENTI + percorso, {
    method: 'POST',
    headers: {
      Cookie: cookie || '', 'Content-Type': 'application/json', 'X-Cosedil-App': corpo.appId,
      'X-Suite-Token': leggiTokenSuite(),
    },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(5000),
  }).then((r) => r.ok, () => false);
}

// Segnale di presenza, limitato a uno al minuto. Ritorna true se è partito.
function segnalaPresenza(cookie, app, ora = Date.now()) {
  const sid = leggiSid(cookie);
  if (!ENABLED || !sid || !app) return false;
  const key = sid + '|' + app;
  const prima = ultimaPresenza.get(key);
  if (prima && ora - prima < PRESENZA_OGNI) return false;
  if (ultimaPresenza.size > 5000) ultimaPresenza.clear();   // sid vecchi: niente crescita infinita
  ultimaPresenza.set(key, ora);
  inviaAlPortale('/api/presenza', cookie, { appId: app });
  return true;
}

// Un'azione fatta nell'app, a nome dell'utente del cookie. Usabile anche a mano
// da una rotta: registraEvento(req, 'ddt', 'Versione salvata', nome).
function registraEvento(req, app, azione, dettaglio) {
  const cookie = req && req.headers && req.headers.cookie;
  if (!ENABLED || !leggiSid(cookie) || !app || !azione) return Promise.resolve(false);
  return inviaAlPortale('/api/evento', cookie, { appId: app, azione, dettaglio: dettaglio || '' });
}

function percorsoDi(req) {
  return String(req.path || req.url || '/').split('?')[0];
}

// Middleware: app.use(cosedilAttivita({ app: 'ddt', eventi: [
//   { metodo: 'POST', percorso: '/claude-to-excel', azione: 'DDT convertito in Excel',
//     dettaglio: (req) => req.body && req.body.pdfFileName },
// ] }))
// `percorso` è una stringa esatta o una RegExp; `dettaglio` legge req.body a
// risposta finita, quindi il parser JSON può stare anche dopo questo middleware.
function cosedilAttivita(opts = {}) {
  const app = opts.app || '';
  const eventi = Array.isArray(opts.eventi) ? opts.eventi : [];
  return function cosedilAttivitaMiddleware(req, res, next) {
    try {
      segnalaPresenza(req.headers.cookie, app);
      const metodo = String(req.method || 'GET').toUpperCase();
      const percorso = percorsoDi(req);
      const ev = eventi.find((e) => String(e.metodo || 'POST').toUpperCase() === metodo
        && (e.percorso instanceof RegExp ? e.percorso.test(percorso) : e.percorso === percorso));
      if (ev && typeof res.on === 'function') {
        res.on('finish', () => {
          if (res.statusCode >= 400) return;
          let dettaglio = '';
          try { dettaglio = typeof ev.dettaglio === 'function' ? String(ev.dettaglio(req) || '') : ''; } catch { /* dettaglio facoltativo */ }
          registraEvento(req, app, ev.azione, dettaglio);
        });
      }
    } catch { /* il registro non deve mai bloccare l'app */ }
    next();
  };
}

// Profilo del portale di chi ha scritto `login` (username o email) per il programma `app`
// (CONTRATTI § 12). Non lancia mai. Ritorna una Promise di:
//   { ok: true, trovato: true, username, nome, email, ruolo, admin, proprietario, disattivato, mustChange, abilitato }
//   { ok: true, trovato: false }                       nessun utente del portale (account solo dell'app)
//   { ok: false, reachable: false }                    portale giù o SSO spento: l'app tiene l'account com'è
//   { ok: false, reachable: true, status, errore }     token sbagliato (403), programma sconosciuto (400)
// admin = ruolo admin del portale e account attivo, mai la regola IP; abilitato = attivo e con quel
// programma fra i suoi. username ed email in minuscolo, come verifica_password del modulo Python.
async function profiloPortale(login, app, opzioni = {}) {
  const base = { ok: false, reachable: true, status: 0, errore: '', trovato: false };
  if (!ENABLED) return { ...base, reachable: false, errore: 'Verifica col portale spenta (COSEDIL_SSO=off)' };
  let r;
  let dati = {};
  try {
    r = await fetch(PORTAL + '/api/suite/profilo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Suite-Token': leggiTokenSuite() },
      body: JSON.stringify({ login: String(login || ''), app: String(app || '') }),
      signal: AbortSignal.timeout(opzioni.timeout || 4000),
    });
    try { dati = await r.json(); } catch { dati = {}; }
  } catch {
    return { ...base, reachable: false, errore: 'Portale non raggiungibile' };
  }
  if (!r.ok || !dati.ok) return { ...base, status: r.status, errore: String(dati.error || 'Risposta del portale non valida') };
  if (!dati.trovato || !dati.username) return { ...base, ok: true, status: r.status };
  return {
    ...base, ok: true, status: r.status, trovato: true,
    username: String(dati.username).trim().toLowerCase(), nome: dati.nome || null,
    email: String(dati.email || '').trim().toLowerCase() || null, ruolo: dati.ruolo || null,
    admin: !!dati.admin, proprietario: !!dati.proprietario, disattivato: !!dati.disattivato,
    mustChange: !!dati.mustChange, abilitato: !!dati.abilitato,
  };
}

module.exports = cosedilSSO;
module.exports.default = cosedilSSO;          // interop con gli import ESM/TS
module.exports.cosedilSSO = cosedilSSO;
module.exports.cosedilSocketIO = cosedilSocketIO;
module.exports.verificaSessione = verificaSessione;
module.exports.profiloPortale = profiloPortale;
module.exports.leggiSid = leggiSid;
module.exports.eAsset = eAsset;
module.exports.percorsoNormale = percorsoNormale;
module.exports.PORTAL = PORTAL;
module.exports.soloQuestoPc = soloQuestoPc;
module.exports.PORTAL_PUBBLICO = PORTAL_PUBBLICO;
module.exports.FAIL_OPEN = FAIL_OPEN;
module.exports.cosedilAttivita = cosedilAttivita;
module.exports.segnalaPresenza = segnalaPresenza;
module.exports.registraEvento = registraEvento;
module.exports.EVENTI = EVENTI;
