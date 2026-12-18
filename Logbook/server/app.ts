// "><(((º> sabusabu <º)))><"
/**
 * Applicazione Express di Copilota: monta le rotte /api e la gestione degli errori.
 *
 * Separata da server/index.ts (che la mette in ascolto) così i test possono usarla
 * senza aprire porte. Il client Prisma si passa da fuori: i test ne danno uno legato
 * a un database temporaneo.
 *
 * Ordine dei middleware (conta):
 * 1. JSON e CSRF su tutte le /api;
 * 2. /api/salute e /api/auth/login restano aperte;
 * 3. tutto il resto richiede il login; le singole rotte restringono poi per ruolo
 *    (richiediAdmin) o per dipendente (dipendenteAmmesso).
 */
import express from 'express';
import { normalizzaPercorso } from '../comune/percorso';
import type { PrismaClient } from '../generated/prisma/client';
import { oggiItalia } from '../comune/date';
import { gestoreErrori } from './errori';
import { caricaUtente, controlloCsrf, richiediLogin, richiediPasswordCambiata } from './middleware';
import { rotteAuth } from './rotte/auth';
import { verificaPortalePredefinita, type VerificaPortale } from './auth/password-portale';
import { rottePortaleOnline, verificaPortaleDaCopia } from './auth/portale-online';
import { rotteAssenze } from './rotte/assenze';
import { rotteCalendario } from './rotte/calendario';
import { rotteDashboard } from './rotte/dashboard';
import { rotteEsporta } from './rotte/esporta';
import { rotteFestivita } from './rotte/festivita';
import { rotteImporta } from './rotte/importa';
import { rotteDipendenti } from './rotte/dipendenti';
import { rotteProgetti } from './rotte/progetti';
import { rotteRegistrazioni } from './rotte/registrazioni';
import { rotteRiepiloghi } from './rotte/riepiloghi';
import { rotteAndamento } from './rotte/andamento';
import { rotteOrariGenerali } from './rotte/orari-generali';
import { rotteTimesheet } from './rotte/timesheet';
import { rotteTimesheetProgetti } from './rotte/timesheet-progetti';
import { rotteImportMassivo } from './rotte/import-massivo';
import { autorizzatiImportMassivo } from './servizi/import-massivo';
import { rotteAttestati, rotteDocumentiDipendente } from './rotte/attestati';
import { rotteFile } from './rotte/file';
import { rotteImpostazioni } from './rotte/impostazioni';
import { rotteDocumentiProgetto, rotteNoteProgetto } from './rotte/documentazione-progetto';
import { rotteSegnalazioni } from './rotte/segnalazioni';
import { proprietariDi, proprietarioDaAmbiente, rotteProprietario, type ConfigProprietario } from './rotte/proprietario';
import { cartellaDocumentiPredefinita } from './servizi/archivio-file';
import { creaAvvisi, indirizzoDaAmbiente } from './servizi/avvisi';
import { invioDaAmbiente, type InviaEmail } from './servizi/email';
import { limitatoreInMemoria, limitatoreSuDatabase } from './servizi/limitatore';
import { creaConvalida } from './auth/convalida';
import { registroRichieste, rotteRegistro } from './servizi/registro';
import { suPostgres } from './database-url';
import { suVercel } from './vercel';
import { rotteMesiChiusi } from './servizi/mesi-chiusi';
import { rotteSaldi } from './rotte/saldi';
import { rotteCostiProgetti } from './rotte/costi-progetti';
import { rotteTimbrature } from './rotte/timbrature';
import { rotteSquadra } from './rotte/squadra';
import { rotteNoteSpese } from './rotte/note-spese';

/**
 * Opzioni:
 * - `oggi` fissa la data corrente (test: regole sulle date future, dashboard);
 * - `cartellaInterfaccia`: in produzione la cartella dist/ con l'interfaccia già
 *   compilata, servita dallo stesso server delle API (una sola porta, niente Vite);
 * - `cartellaDocumenti`: dove salvare i file caricati (default data/documenti o
 *   LOGBOOK_DOCUMENTI_DIR; i test ne passano una temporanea);
 * - `proprietario`, `inviaEmail`, `adesso`: proprietario di Copilota, invio delle email e
 *   orologio per i codici di conferma (default dal .env: LOGBOOK_PROPRIETARIO,
 *   LOGBOOK_PROPRIETARIO_EMAIL, LOGBOOK_SMTP_*; i test passano i loro).
 */
export type OpzioniApp = {
  oggi?: () => string;
  cartellaInterfaccia?: string;
  cartellaDocumenti?: string;
  proprietario?: ConfigProprietario;
  inviaEmail?: InviaEmail | null;
  adesso?: () => number;
  /** false spegne il codice via email all'accesso degli amministratori (default: LOGBOOK_CODICE_ACCESSO diverso da 0). */
  codiceAccesso?: boolean;
  /** true forza il blocco dei tentativi sul database anche su SQLite (test). */
  limitatoreSuDatabase?: boolean;
  /** Cartella delle copie di sicurezza (i test ne passano una temporanea). */
  cartellaBackup?: string;
  /** Percorso sotto cui vive Copilota, es. "/copilota" (default: LOGBOOK_PERCORSO; vuoto = radice). */
  percorso?: string;
  /** Nomi utente ammessi all'import massivo (default: servizi/import-massivo.ts#autorizzatiImportMassivo). */
  importMassivo?: string[];
  /**
   * Verifica della password del Portale della suite (auth/password-portale.ts). Default: accesa se c'è
   * il token della suite, spenta nei test (VITEST) perché non chiamino un Portale vero; null = spenta.
   */
  verificaPortale?: VerificaPortale | null;
  /** Account di Copilota del proprietario della suite quando i proprietari sono più d'uno (default: LOGBOOK_PROPRIETARIO_PORTALE). */
  proprietarioDelPortale?: string;
};

export function creaApp(prisma: PrismaClient, opzioni: OpzioniApp = {}) {
  // Data di Copilota nel fuso italiano anche se il server è altrove (su Vercel l'orologio è UTC).
  const oggi = opzioni.oggi ?? (() => oggiItalia());
  const cartellaDocumenti = opzioni.cartellaDocumenti ?? cartellaDocumentiPredefinita();
  const app = express();
  app.disable('x-powered-by');
  // Copilota aperto per nome (27/11/2026): con LOGBOOK_PERCORSO=/copilota l'indirizzo è
  // http://<nome del PC>/copilota. Qui, prima di tutto il resto, il prefisso viene TOLTO
  // dall'indirizzo della richiesta: rotte, file statici e API restano scritti come alla
  // radice e non sanno nulla del percorso. La pagina compilata punta già agli indirizzi col
  // prefisso (base di vite.config.ts) e il browser li aggiunge alle API (src/percorso.ts).
  // Chi arriva senza prefisso su una pagina (vecchio segnalibro, icona del desktop, card del
  // Portale su http://127.0.0.1:5210) viene mandato a quella col prefisso: senza, il router
  // del browser non riconoscerebbe l'indirizzo. Le API e i file (indirizzi con estensione)
  // rispondono anche senza prefisso: servono ai controlli di avvio (/api/salute).
  const percorso = normalizzaPercorso(opzioni.percorso ?? process.env.LOGBOOK_PERCORSO);
  if (percorso) {
    app.use((req, res, next) => {
      if (req.url === percorso || req.url.startsWith(`${percorso}/`) || req.url.startsWith(`${percorso}?`)) {
        const resto = req.url.slice(percorso.length);
        req.url = resto.startsWith('/') ? resto : `/${resto}`;
        return next();
      }
      const soloPercorso = req.path;
      const pagina = (req.method === 'GET' || req.method === 'HEAD') && soloPercorso !== '/api' && !soloPercorso.startsWith('/api/') && !/\.[A-Za-z0-9]+$/.test(soloPercorso);
      // Solo indirizzi che cominciano con una barra sola: "//altro.sito" in Location sarebbe un salto a un altro sito.
      if (pagina && !req.url.startsWith('//')) return res.redirect(302, `${percorso}${req.url}`);
      next();
    });
  }
  // Intestazioni di sicurezza su ogni risposta (verifica del Giorno 23): niente indirizzo
  // della pagina mandato ad altri siti, niente "indovinare" il tipo dei file.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  // Verifica del Giorno 33: raggiunto in HTTPS (proxy della suite), Copilota dice al browser
  // di non tornare mai in HTTP per un anno; in HTTP l'intestazione non si manda (sarebbe ignorata).
  app.use((req, res, next) => {
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  // Dietro un proxy (Vite in sviluppo, Caddy in produzione) req.ip deve essere quello
  // del browser, non del proxy: serve al limite dei tentativi di login.
  // Su Vercel (Giorno 35) davanti c'è sempre la rete di Vercel, che non è "loopback": lì ci
  // si fida del primo proxy, altrimenti req.ip sarebbe il suo e req.secure sempre false.
  app.set('trust proxy', suVercel() ? 1 : 'loopback');

  const api = express.Router();
  // Le risposte delle API contengono dati personali (ore, costi, assenze): browser e proxy
  // non le devono conservare (Giorno 33). I file hanno già la loro regola in rotte/file.ts.
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '1mb' }));
  api.use(controlloCsrf);
  api.use(caricaUtente(prisma));

  /** Controllo di vita: non richiede login e non tocca il database. */
  api.get('/salute', (_req, res) => {
    res.json({ ok: true, app: 'logbook' });
  });

  /**
   * Data di Copilota (Giorno 19): l'interfaccia decide cos'è "oggi" con questa, non con
   * l'orologio del PC, e avvisa se il PC ha un'altra data. Dal Giorno 20 le ore le inserisce
   * solo HR e i giorni futuri restano chiusi: spostare la data del computer non apre nulla,
   * perché il controllo lo fa il server. Senza login di proposito: è solo la data.
   */
  api.get('/oggi', (_req, res) => {
    res.json({ oggi: oggi(), adesso: new Date().toISOString() });
  });

  // Giorno 34: ogni operazione che modifica o esporta dati finisce nel registro attività.
  api.use(registroRichieste(prisma));
  const proprietario = opzioni.proprietario ?? proprietarioDaAmbiente();
  const importMassivo = (opzioni.importMassivo ?? autorizzatiImportMassivo(process.env, proprietario)).map((u) => u.toLowerCase());
  const inviaEmail = opzioni.inviaEmail !== undefined ? opzioni.inviaEmail : invioDaAmbiente();
  // 26/11/2026: avvisi via email (richieste, esiti, ore mancanti, attestati): servizi/avvisi.ts.
  const avvisi = creaAvvisi(prisma, { inviaEmail, emailProprietario: proprietario.email, indirizzo: indirizzoDaAmbiente(), adesso: opzioni.adesso });
  // 12/12/2026 sera: convalida di HR con la propria password (malattia e infortunio dal timesheet, chiusura del mese).
  // Blocco dei tentativi sbagliati come il login: nel database su PostgreSQL (Vercel), in memoria sul PC.
  const convalida = creaConvalida(prisma, (opzioni.limitatoreSuDatabase ?? suPostgres()) ? limitatoreSuDatabase(prisma, opzioni.adesso) : limitatoreInMemoria(opzioni.adesso));

  /**
   * Avvisi del giorno chiamati da Vercel Cron (vercel-build.mjs li pianifica ogni mattina).
   * Vercel manda "Authorization: Bearer <CRON_SECRET>": senza la variabile, o con un valore
   * diverso, la rotta risponde come se non esistesse. Sta prima del login di proposito.
   */
  api.get('/cron/avvisi', async (req, res) => {
    const segreto = process.env.CRON_SECRET;
    if (!segreto || req.get('authorization') !== `Bearer ${segreto}`) {
      res.status(404).json({ errore: 'Risorsa non trovata' });
      return;
    }
    res.json(await avvisi.giornaliero(oggi()));
  });
  // Blocco dei tentativi di accesso. Senza memoria che dura (PostgreSQL = Vercel) sta nel database.
  // Creato qui e non dentro rotteAuth (15/12/2026) perché serve anche alle rotte dei dipendenti: quando HR dà una
  // password nuova il blocco dell'account si toglie (limitatoreAccessi.sblocca).
  const limitatoreAccessi = (opzioni.limitatoreSuDatabase ?? suPostgres()) ? limitatoreSuDatabase(prisma, opzioni.adesso) : limitatoreInMemoria(opzioni.adesso);
  const codiceAccesso = opzioni.codiceAccesso ?? process.env.LOGBOOK_CODICE_ACCESSO?.trim() !== '0';
  // "Il proprietario della suite è il proprietario di Copilota" (18/12/2026, auth/portale-online.ts): vale
  // solo se Copilota ha un proprietario solo; con più nomi in LOGBOOK_PROPRIETARIO non si sa quale.
  const proprietari = proprietariDi(proprietario).map((p) => p.username.toLowerCase()).filter(Boolean);
  // Con più proprietari lo dice LOGBOOK_PROPRIETARIO_PORTALE: il nome utente di Copilota (uno di quelli di
  // LOGBOOK_PROPRIETARIO, altrimenti non vale) in cui entra il proprietario della suite.
  const scelto = (opzioni.proprietarioDelPortale ?? process.env.LOGBOOK_PROPRIETARIO_PORTALE ?? '').trim().toLowerCase();
  const proprietarioUnico = scelto && proprietari.includes(scelto) ? scelto : (proprietari.length === 1 ? proprietari[0] : null);
  // Password del Portale nel login. Dentro la suite si chiede al Portale (verificaPortalePredefinita, serve
  // il token della suite); su Vercel, dove il Portale non si raggiunge, si guarda la copia degli utenti che
  // il Portale ha consegnato firmata (verificaPortaleDaCopia, serve PORTALE_CHIAVE_PUBBLICA). Nessuna delle
  // due = login di sempre. Nei test (VITEST) spenta, salvo che il test passi la sua.
  const verificaPortale = opzioni.verificaPortale !== undefined
    ? opzioni.verificaPortale
    : (process.env.VITEST ? null : (verificaPortalePredefinita() ?? verificaPortaleDaCopia(prisma, proprietarioUnico)));
  api.use(
    '/auth',
    rotteAuth(prisma, {
      proprietario, inviaEmail, adesso: opzioni.adesso, importMassivo,
      limitatore: limitatoreAccessi, codiceAccesso, verificaPortale }),
  );

  // Da qui in poi serve il login, e una password non provvisoria (Giorno 24, risposta 1a).
  api.use(richiediLogin);
  api.use(richiediPasswordCambiata);
  // tutti i proprietari (LOGBOOK_PROPRIETARIO può essere un elenco dal 30/11/2026)
  api.use('/dipendenti', rotteDipendenti(prisma, proprietariDi(proprietario).map((p) => p.username), oggi, (nome) => limitatoreAccessi.sblocca(nome)));
  api.use('/progetti', rotteProgetti(prisma, avvisi));
  api.use('/registrazioni', rotteRegistrazioni(prisma, oggi));
  api.use('/calendario', rotteCalendario(prisma));
  api.use('/assenze', rotteAssenze(prisma, cartellaDocumenti, convalida, avvisi));
  api.use('/festivita', rotteFestivita(prisma));
  api.use('/importa', rotteImporta(prisma, oggi));
  api.use('/esporta', rotteEsporta(prisma, oggi));
  // 03/12/2026: riepiloghi personalizzabili (schermo, stampa, Excel da ricaricare).
  api.use('/riepiloghi', rotteRiepiloghi(prisma));
  // 11/12/2026: numeri dei grafici della Dashboard sugli ultimi 12 mesi (solo HR, sola lettura).
  api.use('/andamento', rotteAndamento(prisma, oggi));
  // 11/12/2026: orario generale per dipendente e progetto, proposto ogni giorno e convalidato da HR.
  api.use('/orari-generali', rotteOrariGenerali(prisma, oggi));
  // 12/12/2026: timesheet e pagamenti per dipendente (tariffe per progetto, presenze, storico, Excel), solo HR.
  api.use('/timesheet', rotteTimesheet(prisma, oggi, cartellaDocumenti, convalida));
  // 12/12/2026 sera: lo stesso timesheet letto per progetto (righe = dipendenti), con griglia, tariffe ed Excel.
  api.use('/timesheet-progetti', rotteTimesheetProgetti(prisma, oggi));
  // 04/12/2026: import massivo (dipendenti, progetti, assegnazioni, assenze, ore), solo per gli autorizzati.
  api.use('/import-massivo', rotteImportMassivo(prisma, oggi, importMassivo, convalida));
  api.use('/dashboard', rotteDashboard(prisma, oggi));
  // Giorno 15 (24/11/2026): file, attestati, documenti del dipendente, impostazioni.
  api.use('/file', rotteFile(prisma, cartellaDocumenti));
  api.use('/attestati', rotteAttestati(prisma, cartellaDocumenti, oggi));
  api.use('/documenti-dipendente', rotteDocumentiDipendente(prisma, cartellaDocumenti));
  api.use('/impostazioni', rotteImpostazioni(prisma, { avvisi, emailProprietario: proprietario.email, postaConfigurata: Boolean(inviaEmail) }));
  // Giorno 17 (24/11/2026): documentazione di avanzamento e note interne dei progetti.
  api.use('/documenti-progetto', rotteDocumentiProgetto(prisma, cartellaDocumenti, oggi));
  api.use('/note-progetto', rotteNoteProgetto(prisma));
  // Giorno 20: segnalazioni dei dipendenti a HR (le ore le inserisce solo HR).
  api.use('/segnalazioni', rotteSegnalazioni(prisma, oggi));
  // 25/11/2026: dati di esempio e "Cancella tutti i dati" con codice via email, solo per il
  // proprietario (server/rotte/proprietario.ts).
  api.use(
    '/proprietario',
    rotteProprietario(prisma, {
      cartellaDocumenti,
      oggi,
      proprietario,
      inviaEmail,
      adesso: opzioni.adesso,
      cartellaBackup: opzioni.cartellaBackup,
    }),
  );
  // Giorno 37 (26/11/2026): chiusura del mese (servizi/mesi-chiusi.ts).
  api.use('/mesi-chiusi', rotteMesiChiusi(prisma, oggi, convalida));
  // Giorno 38 (26/11/2026): saldo ferie e permessi (rotte/saldi.ts, calcolo in comune/saldi.ts).
  api.use('/saldi', rotteSaldi(prisma, oggi));
  // Giorno 41 (26/11/2026): costo della manodopera per commessa, solo HR (rotte/costi-progetti.ts).
  api.use('/costi-progetti', rotteCostiProgetti(prisma));
  // Giorno 42 (26/11/2026): timbratura del dipendente, che diventa ore solo dopo l'ok di HR.
  api.use('/timbrature', rotteTimbrature(prisma, oggi, opzioni.adesso));
  // Giorno 43 (26/11/2026): il caposquadra scrive le ore della sua squadra sul suo progetto.
  api.use('/squadra', rotteSquadra(prisma, oggi));
  // Giorno 45 (26/11/2026): note spese con scontrino, approvate e rimborsate da HR.
  api.use('/note-spese', rotteNoteSpese(prisma, cartellaDocumenti, oggi));
  // Giorno 34: registro attività, solo amministratori (voce del menu).
  api.use('/registro', rotteRegistro(prisma));

  /** Qualsiasi altra /api: 404 in JSON (non la pagina HTML di Express). */
  api.use((_req, res) => {
    res.status(404).json({ errore: 'Risorsa non trovata' });
  });

  // Portale della suite → Copilota online (18/12/2026, auth/portale-online.ts). Stanno FUORI dal router
  // delle API di proposito: la consegna degli utenti la fa il server del Portale, che non è un browser e
  // non manda l'intestazione X-Logbook (controlloCsrf la rifiuterebbe); a proteggerla è la firma del
  // Portale. L'ingresso col biglietto è una pagina, non un'API: su Vercel ci arriva per la regola
  // /accesso/portale di scripts/vercel-build.mjs. Il codice via email vale se è acceso e c'è la posta.
  const portale = rottePortaleOnline(prisma, { codiceAmministratori: codiceAccesso && Boolean(inviaEmail), proprietarioCopilota: proprietarioUnico, adesso: opzioni.adesso });
  app.post('/api/portale/utenti', express.json({ limit: '1mb' }), portale.utenti);
  app.get('/accesso/portale', portale.ingresso);

  app.use('/api', api);

  // Produzione: file dell'interfaccia e, per ogni altro indirizzo (es. /calendario
  // ricaricato dal browser), index.html — le pagine le gestisce React Router.
  if (opzioni.cartellaInterfaccia) {
    const cartella = opzioni.cartellaInterfaccia;
    // Pagine dell'interfaccia (verifica di sicurezza del Giorno 23):
    // - frame-ancestors 'none' + X-Frame-Options: nessun sito (nemmeno un'altra app della
    //   suite sullo stesso indirizzo) può mostrare Copilota dentro un riquadro e far cliccare
    //   l'utente collegato senza che se ne accorga. Il Portale apre Copilota in una scheda sua;
    // - script, fogli di stile e chiamate solo da Copilota stesso; 'unsafe-inline' sugli
    //   stili serve alle proprietà style di React. I file caricati hanno una politica loro
    //   (server/rotte/file.ts).
    app.use((_req, res, next) => {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
          "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      );
      res.setHeader('X-Frame-Options', 'DENY');
      next();
    });
    app.use(express.static(cartella, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      // index.html mai in cache: dopo un aggiornamento il browser prende subito i file nuovi.
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: cartella });
    });
  }

  app.use(gestoreErrori);
  return app;
}
