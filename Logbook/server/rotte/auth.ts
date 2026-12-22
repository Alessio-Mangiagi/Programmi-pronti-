// "><(((º> sabusabu <º)))><"
/**
 * Rotte di accesso: /api/auth/login, /codice, /logout, /io, /password.
 *
 * Login con username e password propri di Copilota (scelta 1c). Dentro la suite vale anche la
 * password del Portale (17/12/2026, auth/password-portale.ts): se quella di Copilota non coincide,
 * si chiede al Portale; l'account e i suoi permessi restano quelli di Copilota.
 *
 * Blocco progressivo dei tentativi (Giorno 34, 25/11/2026: "dopo 10 tentativi fai aspettare
 * 5 minuti e dopo sali a 10 e così via"): per la stessa coppia indirizzo+utente, dopo 10
 * password sbagliate si aspetta 5 minuti; altre 10 sbagliate e l'attesa raddoppia (10, 20,
 * 40 minuti… fino a 24 ore). Un accesso riuscito azzera tutto; senza tentativi per 24 ore si
 * riparte da 5 minuti. Lo stesso vale per il cambio password (password attuale sbagliata). Il conto lo tiene
 * servizi/limitatore.ts: in memoria su un PC, nel database su Vercel (Giorno 35).
 * In più, 30 accessi falliti in 15 minuti dallo stesso indirizzo lo fermano qualunque nome
 * provi (Giorno 33).
 *
 * Verifica di sicurezza del Giorno 23 (24/11/2026):
 * - il tentativo si conta PRIMA di controllare la password (prima di ogni await): prima
 *   500 richieste mandate insieme leggevano tutte lo stesso contatore e valevano come una;
 * - nome utente al massimo 60 caratteri e registro dei tentativi con un tetto, così chi
 *   manda migliaia di nomi lunghi non riempie la memoria del server;
 * - per un utente inesistente o disattivato si calcola comunque una password finta: la
 *   risposta impiega lo stesso tempo e non rivela quali nomi utente esistono.
 *
 * Codice via email per gli amministratori (Giorno 34): se l'invio delle email è configurato
 * e dell'amministratore si conosce l'indirizzo (il proprietario: LOGBOOK_PROPRIETARIO_EMAIL;
 * gli altri: l'email della loro scheda dipendente), dopo la password giusta da un PC non
 * ancora "fidato" Copilota manda un codice di 6 cifre e apre la sessione solo con quello
 * (POST /codice). Il PC resta fidato 30 giorni. Così una password rubata non basta. Si
 * spegne con LOGBOOK_CODICE_ACCESSO=0 nel .env (es. se la posta non funziona più).
 *
 * Ogni accesso riuscito, fallito o bloccato finisce nel registro attività (servizi/registro.ts).
 */
import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client';
import { controllaPasswordNuova, creaImpronta, verificaPassword } from '../auth/password';
import type { VerificaPortale } from '../auth/password-portale';
import { apriSessione, chiudiSessione, COOKIE_PC_FIDATO, fidatiDelPc, improntaToken, leggiCookie, nuovoToken, pcFidato, scriviCookie } from '../auth/sessioni';
import { ErroreHttp, richiestaNonValida } from '../errori';
import { richiediLogin } from '../middleware';
import { proprietarioCon, type ConfigProprietario } from './proprietario';
import { puoImportMassivo } from '../servizi/import-massivo';
import { DURATA_CODICE_MS, MAX_CODICI_ORA, registroCodici } from '../servizi/codice-conferma';
import { attesaLeggibile, ErroreTroppiTentativi, limitatoreInMemoria, TENTATIVI_PER_ACCOUNT, type Limitatore } from '../servizi/limitatore';
import { statoTemporaneo } from '../servizi/stato-temporaneo';
import { emailAccountDaAmbiente, mascheraEmail, type InviaEmail } from '../servizi/email';
import { registra } from '../servizi/registro';
import { tieniVivo } from '../vercel';
import { isCaposquadra } from './squadra';

/**
 * Tentativi di login falliti ammessi dallo stesso indirizzo in 15 minuti, qualunque nome
 * utente provi (Giorno 33): ferma chi prova la stessa password su tanti nomi diversi o tiene
 * occupato il server (ogni verifica costa 16 MB di scrypt) cambiando nome a ogni richiesta.
 */
const MAX_TENTATIVI_INDIRIZZO = 30;
const FINESTRA_INDIRIZZO_MS = 15 * 60 * 1000;
/** Oltre questo numero di chiavi i registri dei tentativi si sfoltiscono. */
const MAX_CHIAVI = 5000;
const COOKIE_ATTESA = 'logbook_attesa';

const schemaLogin = z.object({
  // Gli account hanno al massimo 40 caratteri (schemaAccount): 60 lascia margine agli spazi.
  username: z.string().trim().min(1, 'Inserisci il nome utente').max(60, 'Nome utente troppo lungo'),
  password: z.string().min(1, 'Inserisci la password').max(200, 'Password troppo lunga'),
});

const schemaCambioPassword = z.object({
  attuale: z.string().min(1, 'Inserisci la password attuale').max(200, 'Password troppo lunga'),
  nuova: z.string().max(200, 'Password troppo lunga'),
});

type OpzioniAuth = {
  /** Proprietario dal .env: il suo indirizzo riceve il codice di accesso. */
  proprietario?: ConfigProprietario;
  inviaEmail?: InviaEmail | null;
  /** Indirizzi degli account senza scheda dipendente (default: LOGBOOK_EMAIL_ACCOUNT, servizi/email.ts). */
  emailAccount?: Map<string, string>;
  /** false = niente codice via email all'accesso degli amministratori. */
  codiceAccesso?: boolean;
  adesso?: () => number;
  /** Nomi utente ammessi all'import massivo (04/12/2026): /io lo dice all'interfaccia. */
  importMassivo?: string[];
  /** Blocco progressivo dei tentativi: in memoria (default) o sul database (Vercel, app.ts). */
  limitatore?: Limitatore;
  /** Verifica della password del Portale (auth/password-portale.ts); null o assente = spenta. */
  verificaPortale?: VerificaPortale | null;
};

export function rotteAuth(prisma: PrismaClient, opzioni: OpzioniAuth = {}) {
  const router = Router();
  const adesso = opzioni.adesso ?? Date.now;
  const limitatore = opzioni.limitatore ?? limitatoreInMemoria(adesso);
  // Giorno 35: codici e accessi in attesa del codice stanno nel database (su Vercel la
  // richiesta dopo può arrivare a un altro processo): chiave "attesa:<impronta del cookie>".
  const stato = statoTemporaneo(prisma, adesso);
  const codici = registroCodici(stato, 'accesso', adesso);
  // Giorno 40: codici per scegliere una password nuova quando si è dimenticata quella vecchia.
  const codiciReimposta = registroCodici(stato, 'reimposta', adesso);
  const emailAccount = opzioni.emailAccount ?? emailAccountDaAmbiente();
  /** Tentativi falliti per indirizzo nella finestra di 15 minuti; `segnalato`: blocco già scritto nel registro. */
  const perIndirizzo = new Map<string, { conta: number; dal: number; segnalato?: boolean }>();
  /** Impronta di una password casuale: si verifica contro questa quando l'utente non esiste. */
  const improntaFinta = creaImpronta(randomBytes(18).toString('base64'));
  function sfoltisci<T>(mappa: Map<string, T>, scaduta: (v: T) => boolean) {
    if (mappa.size < MAX_CHIAVI) return;
    // Prima via le chiavi scadute; se non basta, le più vecchie (la Map tiene l'ordine di inserimento).
    for (const [k, v] of mappa) if (scaduta(v)) mappa.delete(k);
    for (const k of mappa.keys()) {
      if (mappa.size < MAX_CHIAVI / 2) break;
      mappa.delete(k);
    }
  }

  /** Limite per indirizzo (Giorno 33): 30 tentativi in 15 minuti. I login riusciti si scalano dopo. */
  function registraIndirizzo(ip: string) {
    const ora = adesso();
    sfoltisci(perIndirizzo, (v) => ora - v.dal >= FINESTRA_INDIRIZZO_MS);
    let t = perIndirizzo.get(ip);
    if (!t || ora - t.dal >= FINESTRA_INDIRIZZO_MS) t = { conta: 0, dal: ora };
    perIndirizzo.set(ip, t);
    if (t.conta >= MAX_TENTATIVI_INDIRIZZO) {
      const resta = FINESTRA_INDIRIZZO_MS - (ora - t.dal);
      // Solo il primo rifiuto della finestra vale come "blocco appena partito" (registro attività).
      const primo = !t.segnalato;
      t.segnalato = true;
      throw new ErroreTroppiTentativi(resta, primo, `Troppi tentativi sbagliati da questo indirizzo: riprova fra ${attesaLeggibile(resta)}`);
    }
    t.conta += 1;
  }

  /**
   * Registro attività dei tentativi respinti dai freni (10/12/2026): una riga quando il blocco
   * parte, nessuna per le richieste respinte dopo. Prima ogni richiesta di un ciclo anonimo
   * scriveva una riga che resta 400 giorni: si riempiva il database e si coprivano le righe vere.
   */
  function registraBlocco(req: Request, nome: string, e: unknown) {
    if (e instanceof ErroreTroppiTentativi && !e.appenaBloccato) return;
    void registra(prisma, { username: nome, azione: 'Accesso bloccato per troppi tentativi', dettaglio: e instanceof Error ? e.message : null, esito: 'NEGATO', ip: req.ip });
  }

  /**
   * Indirizzo a cui mandare un codice a questo account, se lo si conosce.
   * `uso`: 'accesso' = codice dopo la password da un PC nuovo; 'reimposta' = «Password dimenticata».
   * Gli indirizzi di LOGBOOK_EMAIL_ACCOUNT valgono solo per 'reimposta' (22/12/2026): un amministratore
   * senza scheda entra con la sola password, ma può rifarsela da solo se la dimentica.
   */
  function emailDelCodice(utente: { username: string; dipendente: { email: string | null } | null }, uso: 'accesso' | 'reimposta'): string | undefined {
    // un proprietario (anche uno dei tanti di LOGBOOK_PROPRIETARIO) riceve il codice alla sua email del .env
    const p = proprietarioCon(opzioni.proprietario, utente.username);
    if (p) return p.email || undefined;
    // la scheda dipendente prima; per chi non ne ha una, l'indirizzo scritto in LOGBOOK_EMAIL_ACCOUNT
    return utente.dipendente?.email || (uso === 'reimposta' ? emailAccount.get(utente.username) : undefined) || undefined;
  }

  const ip = (req: Request) => req.ip ?? 'sconosciuto';

  router.post('/login', async (req, res) => {
    const { username, password } = schemaLogin.parse(req.body);
    const nome = username.toLowerCase();
    const chiave = `${ip(req)}|${nome}`;
    // Freno per account (10/12/2026): la coppia indirizzo + nome si aggira cambiando indirizzo
    // (proxy, cloud), quindi gli errori su uno stesso nome utente si contano anche da tutti gli
    // indirizzi insieme, con una soglia più alta (TENTATIVI_PER_ACCOUNT) per non far bloccare
    // troppo facilmente un collega a chi conosce il suo nome utente.
    // Controllo di sicurezza del 12/12/2026: il freno per account lo può far scattare chiunque conosca un nome
    // utente (31 password sbagliate da fuori) e chiudeva fuori anche il titolare, proprietario compreso, con attese
    // che raddoppiano. Chi entra da un PC fidato di quell'account (cookie del codice via email, che da fuori non si
    // può inventare) ha un conto a parte: gli errori di estranei non lo bloccano, e il suo resta comunque limitato.
    const daPcFidato = leggiCookie(req, COOKIE_PC_FIDATO)
      ? await prisma.utente.findUnique({ where: { username: nome }, select: { id: true } }).then((u) => (u ? pcFidato(prisma, req, u.id) : false))
      : false;
    const chiaveAccount = daPcFidato ? `account-fidato|${nome}` : `account|${nome}`;
    // Prima il blocco progressivo della coppia, poi quello dell'account, poi il limite
    // dell'indirizzo: un tentativo già bloccato non costa nulla e non consuma i successivi.
    try {
      await limitatore.tentativo(chiave);
      await limitatore.tentativo(chiaveAccount, TENTATIVI_PER_ACCOUNT);
      registraIndirizzo(ip(req));
    } catch (e) {
      registraBlocco(req, nome, e);
      throw e;
    }

    let utente = await prisma.utente.findUnique({ where: { username: nome }, include: { dipendente: { select: { email: true } } } });
    // Stesso messaggio (e stesso tempo, con l'impronta finta) per utente inesistente e
    // password sbagliata: non si rivela quali nomi utente esistono.
    let ok = utente?.attivo ? await verificaPassword(password, utente.passwordHash) : (await verificaPassword(password, await improntaFinta), false);
    // Password del Portale (17/12/2026): se quella di Copilota non coincide si chiede al Portale, anche per
    // un nome che qui non esiste (stesso comportamento, non si rivela chi ha un account). Vale solo se il
    // Portale riconosce la stessa persona: il suo username deve essere quello dell'account di Copilota.
    let conPortale = false;
    if (!ok && opzioni.verificaPortale) {
      const esito = await opzioni.verificaPortale(nome, password, ip(req));
      // Il proprietario della suite è il proprietario di Copilota (18/12/2026): il Portale lo riconosce e dice
      // quale account di Copilota aprire (esito.account), anche se qui ha un altro nome utente. Per tutti gli
      // altri resta la regola di sempre: stesso nome utente. Da qui in poi `utente` è l'account che si apre.
      const nomeAccount = esito ? (esito.account ?? esito.username) : null;
      if (esito?.account && esito.account !== nome) {
        utente = await prisma.utente.findUnique({ where: { username: esito.account }, include: { dipendente: { select: { email: true } } } });
      }
      // l'account trovato deve essere proprio quello indicato dal Portale: se ha riconosciuto un'altra persona
      // (nome diverso e nessun account indicato) non si entra
      conPortale = !!(nomeAccount && utente?.attivo && utente.username === nomeAccount);
      ok = conPortale;
    }
    if (!ok || !utente) {
      void registra(prisma, { utenteId: utente?.id, username: nome, azione: 'Accesso fallito', esito: 'NEGATO', ip: req.ip });
      throw new ErroreHttp(401, 'Nome utente o password non corretti');
    }
    await limitatore.riuscito(chiave);
    await limitatore.riuscito(chiaveAccount);
    // Il login riuscito non conta fra i tentativi dell'indirizzo (tanti colleghi dallo stesso router).
    const t = perIndirizzo.get(ip(req));
    if (t) t.conta -= 1;

    // Amministratore da un PC non ancora fidato: serve anche il codice via email.
    const email = utente.ruolo === 'ADMIN' && opzioni.codiceAccesso !== false && opzioni.inviaEmail ? emailDelCodice(utente, 'accesso') : undefined;
    if (email && !(await pcFidato(prisma, req, utente.id))) {
      const nuovo = await codici.nuovo(utente.id);
      if (!nuovo) throw new ErroreHttp(429, 'Hai chiesto troppi codici nell\'ultima ora: riprova più tardi');
      try {
        await opzioni.inviaEmail!({
          a: email,
          oggetto: `Copilota: codice di accesso ${nuovo.codice}`,
          testo:
            `Codice di accesso: ${nuovo.codice}\n\n` +
            `Qualcuno ha inserito la password dell'account "${utente.username}" di Copilota da un PC non ancora riconosciuto.\n` +
            `Il codice vale ${DURATA_CODICE_MS / 60000} minuti e una volta sola.\n\n` +
            `Se non sei stato tu, la tua password è conosciuta da altri: entra e cambiala subito.`,
        });
      } catch (e) {
        await codici.annulla(utente.id);
        console.error('[logbook] invio del codice di accesso non riuscito:', e);
        void registra(prisma, { utenteId: utente.id, username: nome, azione: 'Codice di accesso non inviato (posta non funzionante)', esito: 'ERRORE', ip: req.ip });
        throw new ErroreHttp(502, 'Invio del codice via email non riuscito: riprova fra poco. Se la posta non funziona, sul server si può mettere LOGBOOK_CODICE_ACCESSO=0 nel file .env');
      }
      console.log(`[logbook] accesso ${JSON.stringify(nome)}: codice di accesso inviato a ${mascheraEmail(email)}`);
      const token = nuovoToken();
      await stato.scrivi(`attesa:${improntaToken(token)}`, { utenteId: utente.id }, nuovo.scade);
      scriviCookie(res, COOKIE_ATTESA, token, DURATA_CODICE_MS / 1000);
      void registra(prisma, { utenteId: utente.id, username: nome, azione: 'Password giusta, codice di accesso inviato per email', ip: req.ip });
      res.json({ ok: false, codiceRichiesto: true, inviatoA: mascheraEmail(email) });
      return;
    }

    await apriSessione(prisma, res, utente.id);
    void registra(prisma, { utenteId: utente.id, username: nome, azione: conPortale ? 'Accesso riuscito con la password del Portale' : 'Accesso riuscito', ip: req.ip });
    res.json({ ok: true });
  });

  /** Secondo passo dell'accesso di un amministratore: il codice ricevuto per email. */
  router.post('/codice', async (req, res) => {
    const { codice } = z.object({ codice: z.string().trim().regex(/^\d{6}$/, 'Il codice è di 6 cifre') }).parse(req.body);
    const token = leggiCookie(req, COOKIE_ATTESA);
    const chiaveAttesa = token ? `attesa:${improntaToken(token)}` : '';
    const attesa = token ? await stato.leggi<{ utenteId: number }>(chiaveAttesa) : null;
    if (!token || !attesa) throw new ErroreHttp(400, 'Nessun accesso in attesa del codice: rifai il login', { codice: 'Rifai il login' });
    // Freno per account (26/11/2026), oltre ai 5 tentativi per codice: chi ha la password non
    // può provare codici all'infinito chiedendone sempre di nuovi.
    const chiaveAccount = `codice|${attesa.utenteId}`;
    await limitatore.tentativo(chiaveAccount);
    const esito = await codici.verifica(attesa.utenteId, codice);
    if (esito === 'ok') await limitatore.riuscito(chiaveAccount);
    const utente = await prisma.utente.findUnique({ where: { id: attesa.utenteId } });
    if (esito !== 'ok' || !utente?.attivo) {
      const messaggi = {
        ok: 'Account non più attivo',
        assente: 'Codice non più valido: rifai il login',
        scaduto: 'Il codice è scaduto: rifai il login',
        sbagliato: 'Codice sbagliato',
        esaurito: 'Troppi tentativi sbagliati: rifai il login per ricevere un codice nuovo',
      } as const;
      if (esito !== 'sbagliato') await stato.togli(chiaveAttesa);
      void registra(prisma, { utenteId: attesa.utenteId, username: utente?.username ?? '?', azione: `Codice di accesso rifiutato (${esito})`, esito: 'NEGATO', ip: req.ip });
      throw new ErroreHttp(400, messaggi[esito], { codice: messaggi[esito] });
    }
    await stato.togli(chiaveAttesa);
    scriviCookie(res, COOKIE_ATTESA, '', 0);
    await fidatiDelPc(prisma, res, utente.id);
    await apriSessione(prisma, res, utente.id);
    void registra(prisma, { utenteId: utente.id, username: utente.username, azione: 'Accesso riuscito con codice via email', ip: req.ip });
    res.json({ ok: true });
  });

  /**
   * Password dimenticata, primo passo (Giorno 40, 26/11/2026): manda un codice di 6 cifre
   * all'email dell'account (anagrafica del dipendente, o quella del proprietario).
   * La risposta è sempre la stessa, che l'account esista o no e che abbia un'email o no:
   * da fuori non si scopre quali nomi utente esistono. Chi non ha un'email in anagrafica
   * deve rivolgersi a HR, e il messaggio lo dice a tutti.
   * Freni: limite dei tentativi per indirizzo (lo stesso del login) e al massimo 5 codici
   * all'ora per account (servizi/codice-conferma.ts).
   */
  router.post('/dimenticata', async (req, res) => {
    const { username } = z.object({ username: z.string().trim().min(1, 'Inserisci il nome utente').max(60, 'Nome utente troppo lungo') }).parse(req.body);
    const nome = username.toLowerCase();
    if (!opzioni.inviaEmail) throw new ErroreHttp(400, 'Su questo Copilota la posta non è configurata: per una password nuova rivolgiti a HR');
    registraIndirizzo(ip(req));
    const inviaEmail = opzioni.inviaEmail;
    // Tutto il lavoro parte a risposta già data (26/11/2026): prima la ricerca dell'account e
    // la creazione del codice avvenivano prima di rispondere, e il tempo in più rivelava a un
    // anonimo quali nomi utente esistono.
    const lavoro = (async () => {
    const utente = await prisma.utente.findUnique({ where: { username: nome }, include: { dipendente: { select: { email: true } } } });
    const email = utente?.attivo ? emailDelCodice(utente, 'reimposta') : undefined;
    // Righe nel log del server (22/12/2026): la risposta è uguale in tutti i casi, quindi senza queste
    // righe non si capiva perché una mail non arrivava (su Vercel: indirizzi dei proprietari scambiati
    // nella variabile). Mai il codice, e l'indirizzo solo mascherato.
    const chi = JSON.stringify(nome);
    if (!utente?.attivo) console.log(`[logbook] password dimenticata ${chi}: nessun codice, account inesistente o disattivato`);
    else if (!email) {
      const manca = proprietarioCon(opzioni.proprietario, utente.username) ? 'è un proprietario senza indirizzo in LOGBOOK_PROPRIETARIO_EMAIL (stessa posizione del nome in LOGBOOK_PROPRIETARIO)' : "l'account non ha un'email in anagrafica né in LOGBOOK_EMAIL_ACCOUNT";
      console.log(`[logbook] password dimenticata ${chi}: nessun codice, ${manca}`);
    }
    if (utente && email) {
      const nuovo = await codiciReimposta.nuovo(utente.id);
      if (!nuovo) console.log(`[logbook] password dimenticata ${chi}: nessun codice, già ${MAX_CODICI_ORA} codici chiesti nell'ultima ora`);
      if (nuovo) {
        await inviaEmail({
            a: email,
            oggetto: `Copilota: codice per la password nuova ${nuovo.codice}`,
            testo:
              `Codice: ${nuovo.codice}\n\n` +
              `Qualcuno ha chiesto di scegliere una password nuova per l'account "${utente.username}" di Copilota.\n` +
              `Il codice vale ${DURATA_CODICE_MS / 60000} minuti e una volta sola.\n\n` +
              `Se non sei stato tu non fare nulla: la password resta quella di prima.`,
          })
          .then(() => console.log(`[logbook] password dimenticata ${chi}: codice inviato a ${mascheraEmail(email)}`))
          .catch(async (e) => {
            await codiciReimposta.annulla(utente.id);
            console.error('[logbook] invio del codice per la password nuova non riuscito:', e);
          });
      }
      void registra(prisma, { utenteId: utente.id, username: nome, azione: 'Password dimenticata: codice richiesto', esito: nuovo ? 'OK' : 'NEGATO', ip: req.ip });
    }
    })().catch((e) => console.error('[logbook] richiesta di password nuova non riuscita:', e));
    tieniVivo(lavoro);
    res.json({ ok: true, messaggio: "Se l'account esiste e ha un'email in anagrafica, il codice è in arrivo a quell'indirizzo. Se non arriva entro qualche minuto, rivolgiti a HR." });
  });

  /**
   * Password dimenticata, secondo passo: codice ricevuto + password nuova. Il codice ha 5
   * tentativi; in più vale il blocco progressivo (10 errori → attese crescenti) sulla coppia
   * indirizzo + nome utente. Riuscito: password cambiata (non più provvisoria), sessioni e
   * PC fidati dimenticati. Non apre una sessione: si rientra dal login, e gli amministratori
   * ripassano dal codice di accesso.
   */
  router.post('/reimposta', async (req, res) => {
    const { username, codice, nuova } = z
      .object({
        username: z.string().trim().min(1, 'Inserisci il nome utente').max(60, 'Nome utente troppo lungo'),
        codice: z.string().trim().regex(/^\d{6}$/, 'Il codice è di 6 cifre'),
        nuova: z.string().max(200, 'Password troppo lunga'),
      })
      .parse(req.body);
    const nome = username.toLowerCase();
    // Limite per indirizzo anche qui (10/12/2026), come su /login e /dimenticata: le chiavi
    // sotto contengono il nome utente, e cambiandolo a ogni richiesta un solo indirizzo
    // scriveva nel database (TentativoAccesso e registro) senza mai fermarsi.
    registraIndirizzo(ip(req));
    const chiave = `reimposta|${ip(req)}|${nome}`;
    await limitatore.tentativo(chiave);
    // Freno anche per account, senza indirizzo (26/11/2026): con molti indirizzi diversi i
    // tentativi sul codice di una stessa persona non devono moltiplicarsi.
    const chiaveAccount = `reimposta-account|${nome}`;
    await limitatore.tentativo(chiaveAccount);
    const utente = await prisma.utente.findUnique({ where: { username: nome } });
    // Prima le regole uguali per tutti: un codice giusto non va consumato per una password
    // che poi è rifiutata. La regola più severa degli amministratori si applica solo a codice
    // giusto: prima il messaggio "almeno 12 caratteri" diceva a un anonimo chi è amministratore.
    const debolezza = controllaPasswordNuova(nuova, 'DIPENDENTE');
    if (debolezza) throw richiestaNonValida(debolezza, { nuova: debolezza });
    const esito = utente?.attivo ? await codiciReimposta.verifica(utente.id, codice, { consuma: false }) : 'assente';
    if (esito !== 'ok' || !utente) {
      // Un solo messaggio per tutti i casi (controllo di sicurezza del 12/12/2026): prima «Codice sbagliato» contro
      // «Codice non valido: chiedine uno nuovo» diceva a un anonimo se il nome utente esiste, cosa che /dimenticata
      // nasconde apposta. Il motivo preciso resta nel registro attività, per HR.
      const messaggio = 'Codice non valido o scaduto: controllalo, oppure chiedine uno nuovo';
      // Nel registro solo i codici rifiutati di account veri (10/12/2026): un nome inventato non
      // racconta nulla a HR e serviva solo a riempire il registro.
      if (utente) void registra(prisma, { utenteId: utente.id, username: nome, azione: `Password dimenticata: codice rifiutato (${esito})`, esito: 'NEGATO', ip: req.ip });
      throw new ErroreHttp(400, messaggio, { codice: messaggio });
    }
    const debolezzaRuolo = controllaPasswordNuova(nuova, utente.ruolo);
    if (debolezzaRuolo) throw richiestaNonValida(debolezzaRuolo, { nuova: debolezzaRuolo });
    await codiciReimposta.annulla(utente.id);
    await limitatore.riuscito(chiave);
    await limitatore.riuscito(chiaveAccount);
    // Il blocco del login per troppi errori non ha più senso: la password è nuova.
    await limitatore.riuscito(`${ip(req)}|${nome}`);
    await limitatore.riuscito(`account|${nome}`);
    await limitatore.riuscito(`account-fidato|${nome}`);
    await prisma.utente.update({ where: { id: utente.id }, data: { passwordHash: await creaImpronta(nuova), passwordDaCambiare: false } });
    await prisma.sessione.deleteMany({ where: { utenteId: utente.id } });
    await prisma.dispositivoFidato.deleteMany({ where: { utenteId: utente.id } });
    void registra(prisma, { utenteId: utente.id, username: nome, azione: 'Password dimenticata: password cambiata con il codice', ip: req.ip });
    res.json({ ok: true });
  });

  router.post('/logout', async (req, res) => {
    await chiudiSessione(prisma, req, res);
    res.json({ ok: true });
  });

  /** Chi sono: usato dal frontend all'apertura per sapere se mostrare login o app. */
  router.get('/io', richiediLogin, async (req, res) => {
    // Giorno 43: caposquadra di almeno un progetto attivo → l'interfaccia mostra "La mia squadra".
    res.json({
      ...req.utente,
      caposquadra: await isCaposquadra(prisma, req.utente!.dipendenteId),
      // 04/12/2026: la scheda «Import massivo» di Importa si vede solo agli autorizzati.
      importMassivo: puoImportMassivo(req.utente, opzioni.importMassivo ?? []),
    });
  });

  /** Cambio della propria password: chiede quella attuale e chiude le altre sessioni. */
  router.post('/password', richiediLogin, async (req, res) => {
    const { attuale, nuova } = schemaCambioPassword.parse(req.body);
    // Ogni verifica costa (scrypt, 16 MB): stesso blocco progressivo del login, per utente.
    const chiave = `password|${req.utente!.id}`;
    await limitatore.tentativo(chiave);
    const utente = await prisma.utente.findUniqueOrThrow({ where: { id: req.utente!.id } });
    if (!(await verificaPassword(attuale, utente.passwordHash))) {
      throw richiestaNonValida('La password attuale non è corretta', { attuale: 'Password non corretta' });
    }
    await limitatore.riuscito(chiave);
    const debolezza = controllaPasswordNuova(nuova, utente.ruolo);
    if (debolezza) throw richiestaNonValida(debolezza, { nuova: debolezza });
    // Una password provvisoria "cambiata" con sé stessa resterebbe quella nota a HR o al README.
    if (nuova === attuale) throw richiestaNonValida('La nuova password deve essere diversa da quella attuale', { nuova: 'Uguale a quella attuale' });
    // Cambiata dall'utente: non è più provvisoria (Giorno 24, risposta 1a).
    await prisma.utente.update({ where: { id: utente.id }, data: { passwordHash: await creaImpronta(nuova), passwordDaCambiare: false } });
    // Chi conosceva la vecchia password ed era collegato altrove viene scollegato, e i PC
    // fidati si dimenticano: al prossimo accesso da quelli serve di nuovo il codice.
    await prisma.sessione.deleteMany({ where: { utenteId: utente.id } });
    await prisma.dispositivoFidato.deleteMany({ where: { utenteId: utente.id } });
    await apriSessione(prisma, res, utente.id);
    res.json({ ok: true });
  });

  return router;
}
