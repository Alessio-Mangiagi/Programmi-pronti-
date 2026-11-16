/**
 * Richieste dalla pagina di accesso (16/11/2026): all'amministratore arriva un'email e lui approva o
 * rifiuta dal pannello. Due tipi:
 *
 *  - account:  chi non ha un account lo chiede (nome, email, nome utente, password scelta, nota);
 *  - password: chi ha dimenticato la password ne chiede una nuova, scelta da lui, per il suo nome utente.
 *
 *   POST /auth/richiesta                          pubblica: { nome, email, username, password, nota }
 *   POST /auth/password-dimenticata               pubblica: { username, nome, email, password, nota }
 *   GET  /admin/api/richieste                     in attesa + ultime decise
 *   POST /admin/api/richieste/:id/approva         account: { commesse } → account attivo con la password scelta
 *                                                 password: la password dell'account diventa quella scelta
 *   POST /admin/api/richieste/:id/rifiuta         { motivo }
 *
 * Le rotte pubbliche sono su internet, quindi:
 *  - la password scelta si cifra subito (scrypt) e non viaggia mai per email;
  *  - l'elenco delle commesse NON si mostra a chi non ha un account: le assegna l'amministratore;
 *  - la risposta è sempre la stessa, anche per un nome utente già esistente o già richiesto: la pagina
 *    non dice quali account ci sono (chi sceglie un nome occupato lo saprà dall'amministratore);
 *  - massimo 3 richieste per PC ogni 15 minuti (i due tipi insieme) e 30 in attesa in tutto;
 *  - un campo trappola invisibile: se un programma automatico lo riempie, si finge di accettare e basta;
 *  - approvare chiede comunque il login da amministratore: l'email porta solo al pannello.
 *
 * Password dimenticata, in più: la risposta è sempre la stessa, che il nome utente esista o no (non si
 * scoprono gli account); all'amministratore si mostrano i dati registrati sull'account accanto a quelli
 * scritti da chi chiede; fino alla decisione vale la vecchia password; l'esito si comunica all'email
 * REGISTRATA sull'account, mai a quella scritta nella richiesta.
 */
import crypto from 'crypto';
import express, { Request, Response } from 'express';
import { db, type Db } from '../db/index';
import { registra } from '../attivita';
import { ipDi, richiedeAdmin } from '../sicurezza/accesso';
import { hashPassword, problemaPassword } from '../sicurezza/password';
import { bloccoResiduo, sbloccaUtente, segnaErrore } from '../sicurezza/tentativi';
import { creaUtenteDaRichiesta, EMAIL_RE, normalizzaUsername, problemaUsername, pulisciCommesse } from '../sicurezza/utenti';
import { corpoHtml, emailAdmin, escHtml, indirizzoProgramma, invia, postaAttiva, unaRiga } from '../servizi/posta';

const router = express.Router();

export const MAX_PER_PC = 3;
export const MAX_IN_ATTESA = 30;
const pulito = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

type Tipo = 'account' | 'password';

interface Richiesta {
  id: string;
  tipo: Tipo;
  utente_id: string | null;
  username: string;
  nome: string;
  email: string;
  hash: string;
  nota: string | null;
  ip: string | null;
  stato: 'in_attesa' | 'approvata' | 'rifiutata';
  creato_il: Date;
  email_admin: boolean;
  deciso_da: string | null;
  deciso_il: Date | null;
  motivo: string | null;
}

/** Dati dell'account a cui si riferisce una richiesta di password (dal database, non da chi chiede). */
interface Account {
  id: string;
  username: string;
  nome: string;
  email: string | null;
  ruolo: 'admin' | 'utente';
  attivo: boolean;
  ultimo_accesso: Date | null;
}

const MESSAGGIO_ACCOUNT = "Richiesta inviata. Quando l'amministratore la approva entri con il nome utente e la password che hai scelto.";
const MESSAGGIO_PASSWORD =
  "Richiesta inviata. Se il nome utente esiste, l'amministratore la valuta: quando la approva entri con la nuova password. Fino ad allora vale quella vecchia.";

/**
 * Controlli comuni alle due richieste pubbliche. Ritorna i dati puliti, oppure ha già risposto (null).
 * Ogni richiesta valida conta per il limite del PC, anche quelle che poi non vengono salvate.
 */
async function preparaRichiesta(req: Request, res: Response, okFinto: object): Promise<{ d: Db; ip: string; nome: string; email: string; username: string; password: string; nota: string | null } | null> {
  const b = req.body || {};
  // campo trappola: invisibile alle persone, i programmi automatici lo riempiono
  if (String(b.sito ?? '').trim()) {
    res.status(201).json(okFinto);
    return null;
  }
  const d = await db();
  const ip = ipDi(req);
  const chiave = `richiesta:${ip}`;
  const blocco = await bloccoResiduo(d, [chiave]);
  if (blocco > 0) {
    res.setHeader('Retry-After', String(Math.ceil(blocco / 1000)));
    res.status(429).json({ error: `Hai già inviato diverse richieste: riprova tra ${Math.ceil(blocco / 60000)} minuti.` });
    return null;
  }
  const nome = pulito(b.nome, 80);
  const email = pulito(b.email, 200).toLowerCase();
  const username = normalizzaUsername(b.username);
  const password = String(b.password ?? '');
  const nota = pulito(b.nota, 500) || null;
  let errore = '';
  if (nome.length < 3) errore = 'Scrivi nome e cognome';
  else if (!EMAIL_RE.test(email)) errore = 'Indirizzo email non valido';
  else errore = problemaUsername(username) || problemaPassword(password, username);
  if (errore) {
    res.status(400).json({ error: errore });
    return null;
  }
  await segnaErrore(d, chiave, MAX_PER_PC);
  const inAttesa = Number(await d.valore(`SELECT COUNT(*) FROM richieste_account WHERE stato = 'in_attesa'`));
  if (inAttesa >= MAX_IN_ATTESA) {
    res.status(503).json({ error: "Ci sono già molte richieste in attesa: riprova più tardi o contatta l'amministratore." });
    return null;
  }
  return { d, ip, nome, email, username, password, nota };
}

async function salva(d: Db, r: { tipo: Tipo; utenteId: string | null; username: string; nome: string; email: string; hash: string; nota: string | null; ip: string }): Promise<string | null> {
  const id = crypto.randomUUID();
  try {
    await d.esegui(
      `INSERT INTO richieste_account (id, tipo, utente_id, username, nome, email, hash, nota, ip) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, r.tipo, r.utenteId, r.username, r.nome, r.email, r.hash, r.nota, r.ip]
    );
    return id;
  } catch (e) {
    // già una richiesta in attesa con lo stesso nome utente (anche due insieme: l'indice unico ferma la seconda)
    if (/duplicate|unique/i.test(String((e as Error).message))) return null;
    throw e;
  }
}

/** Avviso all'amministratore: prima della risposta (su Vercel, dopo la risposta la funzione si ferma). */
async function avvisaAdmin(d: Db, id: string, oggetto: string, testo: string, titolo: string, righe: string[]): Promise<void> {
  if (!postaAttiva()) return;
  const link = `${indirizzoProgramma()}/admin#richieste`;
  const inviata = await invia({
    a: emailAdmin(),
    oggetto,
    testo: `${testo}\nApprova o rifiuta (serve il tuo accesso da amministratore):\n${link}\n`,
    html: corpoHtml(titolo, righe, { testo: 'Apri le richieste', url: link }),
  });
  if (inviata) await d.esegui('UPDATE richieste_account SET email_admin = true WHERE id = $1', [id]);
}

// ----------------------------------------------------------------------------- nuovo account (pubblica)
router.post('/auth/richiesta', async (req: Request, res: Response) => {
  const ok = { ok: true, messaggio: MESSAGGIO_ACCOUNT };
  const p = await preparaRichiesta(req, res, ok);
  if (!p) return;
  const { d, ip, nome, email, username, password, nota } = p;
  // La risposta è la stessa in ogni caso (16/11/2026): prima "nome utente non disponibile" diceva a
  // chiunque quali account esistono. Un nome già di un account si salva lo stesso, segnalato
  // all'amministratore (spesso è la stessa persona: le dirà di usare "Password dimenticata"); un
  // nome con già una richiesta in attesa non si salva (resta da decidere la prima).
  const hash = await hashPassword(password);
  const esiste = !!(await d.valore('SELECT 1 FROM utenti WHERE username = $1', [username]));
  const id = await salva(d, { tipo: 'account', utenteId: null, username, nome, email, hash, nota, ip });
  if (!id) {
    await registra(d, req, { programma: 'accesso', azione: 'richiesta_account', utente: username, descrizione: `${nome} <${email}>: già una richiesta in attesa con questo nome utente, ignorata` });
    return res.status(201).json(ok);
  }
  await registra(d, req, { programma: 'accesso', azione: 'richiesta_account', utente: username, descrizione: `${nome} <${email}>${esiste ? ' · esiste già un account con questo nome utente' : ''}` });
  await avvisaAdmin(
    d,
    id,
    `Richiesta di account: ${unaRiga(nome, 80)} (${username})`,
    `${nome} chiede un account per DDT e Magazzino.\n\nNome utente: ${username}\nEmail: ${email}\n${nota ? `Nota: ${nota}\n` : ''}Da IP: ${ip}\n` +
      (esiste ? `\nATTENZIONE: esiste già un account con questo nome utente. Se è la stessa persona, dille di usare "Password dimenticata"; altrimenti rifiuta chiedendo un altro nome.\n` : ''),
    'Nuova richiesta di account',
    [
      `<b>${escHtml(nome)}</b> chiede un account per DDT e Magazzino.`,
      `Nome utente: <b>${escHtml(username)}</b><br>Email: ${escHtml(email)}` + (nota ? `<br>Nota: ${escHtml(nota)}` : ''),
      ...(esiste ? [`<b style="color:#b3261e">Esiste già un account con questo nome utente.</b> Se è la stessa persona, dille di usare «Password dimenticata»; altrimenti rifiuta chiedendo un altro nome.`] : []),
      `<span style="color:#6b6f75;font-size:12px">Da IP ${escHtml(ip)}. Approvare chiede il tuo accesso da amministratore: se non aspettavi questa richiesta, rifiutala.</span>`,
    ]
  );
  res.status(201).json(ok);
});

// ----------------------------------------------------------------------------- password dimenticata (pubblica)
router.post('/auth/password-dimenticata', async (req: Request, res: Response) => {
  const ok = { ok: true, messaggio: MESSAGGIO_PASSWORD };
  const p = await preparaRichiesta(req, res, ok);
  if (!p) return;
  const { d, ip, nome, email, username, password, nota } = p;
  // la password si cifra sempre, anche per nomi inesistenti: il tempo di risposta non dice se l'account c'è
  const hash = await hashPassword(password);
  const acc = await d.uno<Account>('SELECT id, username, nome, email, ruolo, attivo, ultimo_accesso FROM utenti WHERE username = $1', [username]);
  if (!acc) {
    // nessun account: niente salvato né email, ma resta nel registro (chi prova nomi a caso si vede)
    await registra(d, req, { programma: 'accesso', azione: 'richiesta_password', utente: username, descrizione: `${nome} <${email}>: nome utente inesistente, ignorata` });
    return res.status(201).json(ok);
  }
  const id = await salva(d, { tipo: 'password', utenteId: acc.id, username, nome, email, hash, nota, ip });
  if (!id) {
    // già una richiesta in attesa per quell'account: stessa risposta, la prima resta quella da decidere
    await registra(d, req, { programma: 'accesso', azione: 'richiesta_password', utente: username, descrizione: `${nome} <${email}>: già una richiesta in attesa, ignorata` });
    return res.status(201).json(ok);
  }
  await registra(d, req, { programma: 'accesso', azione: 'richiesta_password', utente: username, descrizione: `${nome} <${email}>` });
  const attenzione = [
    acc.ruolo === 'admin' ? 'È un account AMMINISTRATORE.' : '',
    !acc.attivo ? "L'account è disattivato (approvare non lo riattiva)." : '',
    acc.email && acc.email !== email ? "L'email scritta NON è quella registrata sull'account." : '',
    acc.nome.toLowerCase() !== nome.toLowerCase() ? 'Il nome scritto NON è quello registrato sull\'account.' : '',
  ].filter(Boolean);
  await avvisaAdmin(
    d,
    id,
    `Password dimenticata: ${username}${acc.ruolo === 'admin' ? ' (AMMINISTRATORE)' : ''}`,
    `Qualcuno chiede una nuova password per l'account ${username}.\n\n` +
      `Sull'account: ${acc.nome}${acc.email ? ` <${acc.email}>` : ' (nessuna email registrata)'}\n` +
      `Nella richiesta: ${nome} <${email}>\n${nota ? `Nota: ${nota}\n` : ''}Da IP: ${ip}\n` +
      (attenzione.length ? `\nATTENZIONE: ${attenzione.join(' ')}\n` : '') +
      `\nPrima di approvare verifica che sia davvero lui (per esempio per telefono): chi approvi entra nel suo account.\n`,
    'Richiesta di nuova password',
    [
      `Qualcuno chiede una nuova password per l'account <b>${escHtml(username)}</b>.`,
      `Sull'account: <b>${escHtml(acc.nome)}</b>${acc.email ? ` · ${escHtml(acc.email)}` : ' · nessuna email registrata'}<br>` +
        `Nella richiesta: <b>${escHtml(nome)}</b> · ${escHtml(email)}` +
        (nota ? `<br>Nota: ${escHtml(nota)}` : ''),
      ...(attenzione.length ? [`<b style="color:#b3261e">${attenzione.map(escHtml).join('<br>')}</b>`] : []),
      `<span style="color:#6b6f75;font-size:12px">Da IP ${escHtml(ip)}. Prima di approvare verifica che sia davvero lui (per esempio per telefono): chi approvi entra nel suo account. Fino alla tua decisione vale la vecchia password.</span>`,
    ]
  );
  res.status(201).json(ok);
});

// ----------------------------------------------------------------------------- amministratore
async function conAccount(d: Db, righe: Richiesta[]) {
  const ids = righe.map((r) => r.utente_id).filter(Boolean) as string[];
  const conti = new Map(
    ids.length ? (await d.q<Account>('SELECT id, username, nome, email, ruolo, attivo, ultimo_accesso FROM utenti WHERE id = ANY($1)', [ids])).map((a) => [a.id, a]) : []
  );
  // richieste di account per un nome che è già di un account: l'amministratore deve saperlo
  const nomi = righe.filter((r) => r.tipo === 'account' && r.stato === 'in_attesa').map((r) => r.username);
  const occupati = new Set(nomi.length ? (await d.q<{ username: string }>('SELECT username FROM utenti WHERE username = ANY($1)', [nomi])).map((x) => x.username) : []);
  return righe.map((r) => {
    const acc = r.utente_id ? conti.get(r.utente_id) : undefined;
    return {
      id: r.id,
      tipo: r.tipo,
      accountEsistente: r.tipo === 'account' && occupati.has(r.username),
      username: r.username,
      nome: r.nome,
      email: r.email,
      nota: r.nota,
      ip: r.ip,
      stato: r.stato,
      creatoIl: r.creato_il,
      emailAdmin: r.email_admin,
      decisoDa: r.deciso_da,
      decisoIl: r.deciso_il,
      motivo: r.motivo,
      account: acc ? { nome: acc.nome, email: acc.email, ruolo: acc.ruolo, attivo: acc.attivo, ultimoAccesso: acc.ultimo_accesso } : null,
    };
  });
}

router.get('/admin/api/richieste', richiedeAdmin, async (_req: Request, res: Response) => {
  const d = await db();
  const inAttesa = await d.q<Richiesta>(`SELECT * FROM richieste_account WHERE stato = 'in_attesa' ORDER BY creato_il`);
  const decise = await d.q<Richiesta>(`SELECT * FROM richieste_account WHERE stato <> 'in_attesa' ORDER BY deciso_il DESC LIMIT 30`);
  res.json({ inAttesa: await conAccount(d, inAttesa), decise: await conAccount(d, decise), postaAttiva: postaAttiva() });
});

/** La richiesta ancora in attesa, bloccata per la transazione (due admin che decidono insieme: vince il primo). */
async function inAttesa(t: Db, id: string): Promise<Richiesta> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw Object.assign(new Error('Richiesta non trovata'), { status: 404 });
  const r = await t.uno<Richiesta>('SELECT * FROM richieste_account WHERE id = $1 FOR UPDATE', [id]);
  if (!r) throw Object.assign(new Error('Richiesta non trovata'), { status: 404 });
  if (r.stato !== 'in_attesa') throw Object.assign(new Error(`Richiesta già ${r.stato}`), { status: 409 });
  return r;
}

/**
 * Esito a chi aveva chiesto. Riesce solo con un dominio verificato su Resend (il mittente di prova scrive
 * solo all'amministratore). Password: all'email REGISTRATA sull'account (il vero titolare), mai a quella
 * scritta nella richiesta, che potrebbe essere di chiunque.
 */
async function avvisaEsito(d: Db, r: Richiesta, approvata: boolean, motivo?: string | null): Promise<boolean> {
  if (!postaAttiva()) return false;
  const link = indirizzoProgramma();
  if (r.tipo === 'password') {
    const registrata = r.utente_id ? await d.valore<string>('SELECT email FROM utenti WHERE id = $1', [r.utente_id]) : null;
    if (!registrata) return false;
    return invia({
      a: registrata,
      oggetto: approvata ? 'Password del tuo account DDT e Magazzino cambiata' : 'Richiesta di nuova password non approvata',
      testo: approvata
        ? `La password dell'account ${r.username} è stata cambiata con quella scelta nella richiesta. Entra su ${link}.\nSe non l'hai chiesta tu, avvisa subito l'amministratore.\n`
        : `Una richiesta di nuova password per l'account ${r.username} non è stata approvata: la tua password resta quella di prima.${motivo ? `\nMotivo: ${motivo}` : ''}\nSe non l'hai chiesta tu, avvisa l'amministratore.\n`,
      html: approvata
        ? corpoHtml('Password cambiata', [`La password dell'account <b>${escHtml(r.username)}</b> è stata cambiata con quella scelta nella richiesta.`, "Se non l'hai chiesta tu, avvisa subito l'amministratore."], { testo: 'Entra', url: link })
        : corpoHtml('Richiesta non approvata', [`Una richiesta di nuova password per l'account <b>${escHtml(r.username)}</b> non è stata approvata: la tua password resta quella di prima.` + (motivo ? `<br>Motivo: ${escHtml(motivo)}` : ''), "Se non l'hai chiesta tu, avvisa l'amministratore."]),
    });
  }
  return invia({
    a: r.email,
    oggetto: approvata ? 'Il tuo account DDT e Magazzino è attivo' : 'La tua richiesta di account DDT e Magazzino',
    testo: approvata
      ? `Ciao ${r.nome},\n\nil tuo account è stato approvato. Entra su ${link} con il nome utente ${r.username} e la password che hai scelto.\n`
      : `Ciao ${r.nome},\n\nla tua richiesta di account non è stata approvata.${motivo ? `\nMotivo: ${motivo}` : ''}\nPer chiarimenti rivolgiti all'amministratore.\n`,
    html: approvata
      ? corpoHtml('Account attivo', [`Ciao ${escHtml(r.nome)},`, `il tuo account è stato approvato. Entra con il nome utente <b>${escHtml(r.username)}</b> e la password che hai scelto.`], { testo: 'Entra', url: link })
      : corpoHtml('Richiesta non approvata', [`Ciao ${escHtml(r.nome)},`, 'la tua richiesta di account non è stata approvata.' + (motivo ? `<br>Motivo: ${escHtml(motivo)}` : ''), "Per chiarimenti rivolgiti all'amministratore."]),
  });
}

function rispondiErrore(res: Response, e: unknown): void {
  const s = (e as { status?: number }).status;
  if (!s) throw e;
  res.status(s).json({ error: (e as Error).message });
}

router.post('/admin/api/richieste/:id/approva', richiedeAdmin, async (req: Request, res: Response) => {
  const d = await db();
  const scelte = pulisciCommesse(req.body?.commesse);
  try {
    const esito = await d.tx(async (t) => {
      const r = await inAttesa(t, String(req.params.id));
      if (r.tipo === 'password') {
        // la password dell'account diventa quella scelta; le sessioni aperte si chiudono; via i blocchi
        if (!r.hash.startsWith('scrypt$')) throw Object.assign(new Error('Richiesta senza password: va rifatta'), { status: 409 });
        const n = await t.esegui('UPDATE utenti SET hash = $2, deve_cambiare = false, versione_sessione = versione_sessione + 1 WHERE id = $1', [r.utente_id, r.hash]);
        if (!n) throw Object.assign(new Error("L'account non esiste più"), { status: 409 });
        await sbloccaUtente(t, r.username);
        await t.esegui(`UPDATE richieste_account SET stato = 'approvata', hash = '', deciso_da = $2, deciso_il = now() WHERE id = $1`, [r.id, req.utente!.username]);
        await registra(t, req, { programma: 'accesso', azione: 'password_da_richiesta', descrizione: `${r.username}: password cambiata con quella della richiesta (${r.nome} <${r.email}>, IP ${r.ip})` });
        return { r, username: r.username };
      }
      const note = new Set((await t.q<{ codice: string }>('SELECT codice FROM commesse WHERE codice = ANY($1)', [scelte])).map((c) => c.codice));
      const ignote = scelte.filter((c) => !note.has(c));
      if (ignote.length) throw Object.assign(new Error(`Commesse non nel registro: ${ignote.slice(0, 5).join(', ')}`), { status: 400 });
      const u = await creaUtenteDaRichiesta(t, { username: r.username, nome: r.nome, email: r.email, hash: r.hash, commesse: scelte, creatoDa: req.utente!.username });
      await t.esegui(`UPDATE richieste_account SET stato = 'approvata', hash = '', deciso_da = $2, deciso_il = now() WHERE id = $1`, [r.id, req.utente!.username]);
      await registra(t, req, {
        programma: 'accesso',
        azione: 'richiesta_approvata',
        descrizione: `${u.username} (${u.nome})${u.commesse.length ? ', commesse ' + u.commesse.join(', ') : ', nessuna commessa'}`,
      });
      return { r, username: u.username };
    });
    const avvisato = await avvisaEsito(d, esito.r, true);
    res.json({ ok: true, tipo: esito.r.tipo, username: esito.username, avvisato });
  } catch (e) {
    rispondiErrore(res, e);
  }
});

router.post('/admin/api/richieste/:id/rifiuta', richiedeAdmin, async (req: Request, res: Response) => {
  const d = await db();
  const motivo = pulito(req.body?.motivo, 300) || null;
  try {
    const r = await d.tx(async (t) => {
      const r = await inAttesa(t, String(req.params.id));
      await t.esegui(`UPDATE richieste_account SET stato = 'rifiutata', hash = '', deciso_da = $2, deciso_il = now(), motivo = $3 WHERE id = $1`, [
        r.id,
        req.utente!.username,
        motivo,
      ]);
      await registra(t, req, {
        programma: 'accesso',
        azione: r.tipo === 'password' ? 'richiesta_password_rifiutata' : 'richiesta_rifiutata',
        descrizione: `${r.username} (${r.nome})${motivo ? ': ' + motivo : ''}`,
      });
      return r;
    });
    const avvisato = await avvisaEsito(d, r, false, motivo);
    res.json({ ok: true, avvisato });
  } catch (e) {
    rispondiErrore(res, e);
  }
});

export default router;
