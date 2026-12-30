// Ponte Trimble: PDF -> file -> Trimble.
// Server unico: serve la UI statica e le API. L'app sta dietro il gate SSO della
// suite (shared/sso) e ascolta su 127.0.0.1: in LAN ci si arriva dal portale.
import express from 'express';
import path from 'node:path';
import multer from 'multer';
import cosedilSSO from '../shared/sso/cosedil-sso.mjs';
import { CONFIG, RADICE, trimbleConfigurato } from './src/config.js';
import { log } from './src/log.js';
import * as archivio from './src/archivio.js';
import { accoda, statoCoda } from './src/coda.js';
import { caricaTraduttori } from './src/pipeline/traduci.js';
import { rotteLavori, ErroreRichiesta } from './src/rotte/lavori.js';
import { rotteTrimble } from './src/rotte/trimble.js';
import { rotteSkyTower } from './src/rotte/skytower.js';
import { rotteFieldView } from './src/rotte/fieldview.js';
import { rotteCollegamenti } from './src/rotte/collegamenti.js';
import { rotteVfp } from './src/rotte/vfp.js';
import { rotteTravaso } from './src/rotte/travaso.js';
import { rotteEstrazione } from './src/rotte/estrazione.js';
import { rotteProtocollo } from './src/rotte/protocollo.js';
import { rotteStruttura } from './src/rotte/struttura.js';
import { rotteSuiteGestionali, PERCORSO_SUITE_GESTIONALI } from './src/rotte/suite-gestionali.js';
import { pianificaProtocollo } from './src/protocollo.js';
import * as clientVfp from './src/trimble/vfp.js';
import { ErroreTrimble } from './src/trimble/client.js';
import { ErroreFieldView } from './src/trimble/fieldview.js';
import { statoDestinazione } from './src/destinazione.js';
import { impostazioniSql, avvisaCollegamento } from './src/sorgenti/sql.js';

export const app = express();

app.disable('x-powered-by');
// Header di sicurezza scritti a mano (niente dipendenza nuova): la pagina carica solo app.js e
// stile.css dalla stessa origine, senza script né stili inline, quindi la CSP può essere stretta.
// frame-ancestors/X-Frame-Options: la UI admin non si incornicia in altre pagine (clickjacking).
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
    + "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '1mb' }));

// Dati del DMS e di Alyante per le ALTRE app della suite (23/12/2026, CONTRATTI § 16): prima del gate SSO
// perche' chi chiama e' un programma con il token di servizio, non una persona con la sessione del portale.
// La rotta controlla da se' il token e offre solo letture pronte (src/gestionali.js).
app.use(PERCORSO_SUITE_GESTIONALI, rotteSuiteGestionali);
// adminOnly: l'app usa le credenziali Trimble aziendali e scrive sul tenant, quindi
// e' riservata agli admin del portale — che la nascondano o no le card della home,
// qui il gate risponde 403 a chiunque altro arrivi per URL diretto.
app.use(cosedilSSO({ app: 'trimble', adminOnly: true }));
// Solo il proprietario della suite (scelta dell'utente del 18/12/2026: "il ponte lo uso io e soltanto
// io"). Il portale lo impone gia' (soloProprietario in portale/server.js: tessera, avvio, /api/verify);
// questa e' la seconda difesa, nel caso il portale cambi o lasci passare. Il flag `proprietario` arriva
// dal portale in req.cosedil. PONTE_AMMESSI (username separati da virgole, vuota = nessuno) apre ad
// altri senza toccare il codice. Con COSEDIL_SSO=off (sviluppo, demo, test) non c'e' login: passa.
const SSO_ACCESO = String(process.env.COSEDIL_SSO || 'on').toLowerCase() !== 'off';
const PONTE_AMMESSI = String(process.env.PONTE_AMMESSI || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
export function ammessoAlPonte(req) {
  if (!SSO_ACCESO) return true;
  const u = req.cosedil;
  return Boolean(u?.username && (u.proprietario || PONTE_AMMESSI.includes(String(u.username).toLowerCase())));
}
app.use((req, res, next) => {
  if (ammessoAlPonte(req)) return next();
  // senza identita' il gate SSO lascia passare solo gli asset statici (css, js, icone): idem qui
  const documento = (req.headers.accept || '').includes('text/html');
  if (!req.cosedil && req.method === 'GET' && !documento && !req.path.startsWith('/api')) return next();
  res.status(403);
  if (documento) return res.type('html').send('<!doctype html><meta charset="utf-8"><title>Accesso negato</title><p>Il Ponte Trimble è riservato al proprietario della suite.</p>');
  return res.json({ errore: 'Il Ponte Trimble è riservato al proprietario della suite' });
});
app.use(express.static(path.join(RADICE, 'public')));

app.get('/api/salute', (req, res) => {
  res.json({
    ok: true,
    versione: process.env.npm_package_version || '0.1.0',
    coda: statoCoda(),
    destinazione: statoDestinazione(),
    trimble: { configurato: trimbleConfigurato() },
    utente: req.cosedil?.username ?? null,
  });
});

app.use('/api', rotteLavori);
app.use('/api', rotteTrimble);
app.use('/api', rotteSkyTower);     // documenti presi da SkyTower (shared/suite)

app.use('/api', rotteFieldView);    // da Field View: elenco form e PDF (pagina fieldview.html)
app.use('/api', rotteCollegamenti); // bottoni "Vai a" verso le altre app
app.use('/api', rotteVfp);          // Viewpoint For Projects: scarico (estensione-vfp/) e caricamento
app.use('/api', rotteTravaso);      // pagina Trasferimento: una cartella del server -> Viewpoint
app.use('/api', rotteEstrazione);   // pagina Estrazione SQL: query in sola lettura -> file -> Trimble Viewpoint
app.use('/api', rotteProtocollo);   // protocollo automatico: DMS (entrata/uscita) -> progetti Viewpoint, ogni mattina
app.use('/api', rotteStruttura);    // copia della struttura delle commesse Viewpoint -> SkyTower (cartelle, workflow, gruppi, campi)

app.use('/api', (req, res) => res.status(404).json({ errore: 'rotta inesistente: ' + req.method + ' ' + req.originalUrl }));

// Gestore unico degli errori: il client riceve sempre { errore, dettaglio? } in JSON,
// lo stack resta nel log.
app.use((err, req, res, next) => {
  let stato = 500;
  let dettaglio;

  if (err instanceof ErroreRichiesta) stato = err.stato;
  else if (err instanceof ErroreTrimble || err instanceof ErroreFieldView) {
    stato = 502;                       // l'errore e' a monte: distinguerlo dai nostri 500
    // il corpo della risposta di Trimble/Field View (tenant, endpoint, dettagli interni) va nel
    // log, non al browser: al client basta sapere che il servizio a monte ha risposto male
    dettaglio = undefined;
    if (err.corpo) log.avviso('risposta a monte: ' + String(err.corpo).slice(0, 600));
  } else if (err instanceof multer.MulterError) {
    stato = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  }

  const dove = req.method + ' ' + req.originalUrl + ' -> ' + stato + ': ' + err.message;
  if (err instanceof ErroreRichiesta) log.avviso(dove);        // errore atteso: niente stack
  else if (stato >= 500) log.errore(dove, { stack: err.stack });
  else log.avviso(dove);

  res.status(stato).json({ errore: err.message, dettaglio });
});

async function avvia(tentativo = 0) {
  // I traduttori si leggono all'avvio: chi ne consegna uno vede subito, in
  // console, se e' stato accettato o cosa manca al contratto.
  const traduttori = await caricaTraduttori();
  log.info('traduttori caricati: ' + (traduttori.caricati.join(', ') || 'nessuno'));
  for (const e of traduttori.errori) log.avviso('traduttore scartato -> ' + e);

  const ripresi = await archivio.recuperaInterrotti();
  for (const id of ripresi) accoda(id);
  if (ripresi.length) log.info('lavori ripresi dopo il riavvio: ' + ripresi.length);

  const server = app.listen(CONFIG.porta, CONFIG.host, () => {
    log.info('in ascolto su http://' + CONFIG.host + ':' + CONFIG.porta);
    // Stessa cartella su due PC: si vede subito quale configurazione e quali dati usa questo Ponte
    log.info('configurazione: ' + (CONFIG.profiloPc ? CONFIG.profiloPc + ' sopra .env' : '.env') + ' — dati in ' + CONFIG.cartellaDati);
    const dest = statoDestinazione();
    // "><(((º> sabusabu <º)))><"
    log.info('destinazione: ' + dest.nome + (dest.configurata ? '' : ' — NON configurata: ' + dest.motivo));
    // Collegamento al SQL Server non cifrato o con la verifica del certificato spenta (TRAVASO_SQL_CIFRATURA=0,
    // TRAVASO_SQL_CERTIFICATO_FIDATO=1): scelta ammessa ma rischiosa, va detta in testa al log a ogni avvio.
    if (impostazioniSql().server) avvisaCollegamento();
    // Protocollo automatico: parte solo con PROTOCOLLO_AUTOMATICO=1 (src/protocollo.js). Solo qui,
    // non all'import: i test importano server.js e non devono accendere timer.
    pianificaProtocollo(() => clientVfp);
  });

  // Istanza precedente ancora in chiusura: qualche secondo di pazienza prima di arrendersi.
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && tentativo < 5) {
      log.avviso('porta ' + CONFIG.porta + ' occupata, ritento tra 2s (' + (tentativo + 1) + '/5)');
      setTimeout(() => avvia(tentativo + 1), 2000);
      return;
    }
    log.errore('avvio fallito: ' + e.message);
    process.exit(1);
  });
  return server;
}

// Importato dai test: nessun listen. Eseguito da `npm start`: parte.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(RADICE, 'server.js')) {
  avvia();
}
