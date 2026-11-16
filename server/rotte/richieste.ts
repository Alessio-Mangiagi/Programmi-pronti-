/**
 * Richieste di account (16/11/2026): chi non ha un account lo chiede dalla pagina di accesso,
 * all'amministratore arriva un'email e lui approva o rifiuta dal pannello.
 *
 *   POST /auth/richiesta                          pubblica: { nome, email, username, password, nota }
 *   GET  /admin/api/richieste                     in attesa + ultime decise
 *   POST /admin/api/richieste/:id/approva         { commesse } → account attivo con la password scelta
 *   POST /admin/api/richieste/:id/rifiuta         { motivo }
 *
 * La rotta pubblica è su internet, quindi:
 *  - la password scelta si cifra subito (scrypt) e non viaggia mai per email;
 *  - l'elenco delle commesse NON si mostra a chi non ha un account: le assegna l'amministratore;
 *  - massimo 3 richieste per PC ogni 15 minuti e 30 richieste in attesa in tutto (niente valanghe di email);
 *  - un campo trappola invisibile: se un programma automatico lo riempie, si finge di accettare e basta;
 *  - approvare chiede comunque il login da amministratore: l'email porta solo al pannello.
 */
import crypto from 'crypto';
import express, { Request, Response } from 'express';
import { db } from '../db/index';
import { registra } from '../attivita';
import { ipDi, richiedeAdmin } from '../sicurezza/accesso';
import { hashPassword, problemaPassword } from '../sicurezza/password';
import { bloccoResiduo, segnaErrore } from '../sicurezza/tentativi';
import { creaUtenteDaRichiesta, normalizzaUsername, problemaUsername, pulisciCommesse } from '../sicurezza/utenti';
import { corpoHtml, emailAdmin, escHtml, indirizzoProgramma, invia, postaAttiva, unaRiga } from '../servizi/posta';

const router = express.Router();

export const MAX_PER_PC = 3;
export const MAX_IN_ATTESA = 30;
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;
const pulito = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

interface Richiesta {
  id: string;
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

// ----------------------------------------------------------------------------- richiesta (pubblica)
router.post('/auth/richiesta', async (req: Request, res: Response) => {
  const b = req.body || {};
  const ok = { ok: true, messaggio: "Richiesta inviata. Quando l'amministratore la approva entri con il nome utente e la password che hai scelto." };
  // campo trappola: invisibile alle persone, i programmi automatici lo riempiono
  if (String(b.sito ?? '').trim()) return res.status(201).json(ok);

  const d = await db();
  const ip = ipDi(req);
  const chiave = `richiesta:${ip}`;
  const blocco = await bloccoResiduo(d, [chiave]);
  if (blocco > 0) {
    res.setHeader('Retry-After', String(Math.ceil(blocco / 1000)));
    return res.status(429).json({ error: `Hai già inviato diverse richieste: riprova tra ${Math.ceil(blocco / 60000)} minuti.` });
  }

  const nome = pulito(b.nome, 80);
  const email = pulito(b.email, 200).toLowerCase();
  const username = normalizzaUsername(b.username);
  const password = String(b.password ?? '');
  const nota = pulito(b.nota, 500) || null;
  if (nome.length < 3) return res.status(400).json({ error: 'Scrivi nome e cognome' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Indirizzo email non valido' });
  const erroreUtente = problemaUsername(username) || problemaPassword(password, username);
  if (erroreUtente) return res.status(400).json({ error: erroreUtente });

  // ogni richiesta valida conta per il limite del PC (anche quelle che poi trovano il nome occupato)
  await segnaErrore(d, chiave, MAX_PER_PC);
  const inAttesa = Number(await d.valore(`SELECT COUNT(*) FROM richieste_account WHERE stato = 'in_attesa'`));
  if (inAttesa >= MAX_IN_ATTESA) {
    return res.status(503).json({ error: "Ci sono già molte richieste in attesa: riprova più tardi o contatta l'amministratore." });
  }
  const occupato = await d.valore(
    `SELECT 1 FROM utenti WHERE username = $1 UNION ALL SELECT 1 FROM richieste_account WHERE username = $1 AND stato = 'in_attesa' LIMIT 1`,
    [username]
  );
  if (occupato) return res.status(409).json({ error: 'Nome utente non disponibile: scegline un altro' });

  const id = crypto.randomUUID();
  try {
    await d.esegui(
      `INSERT INTO richieste_account (id, username, nome, email, hash, nota, ip) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, username, nome, email, await hashPassword(password), nota, ip]
    );
  } catch (e) {
    // due richieste insieme con lo stesso nome: l'indice unico ferma la seconda
    if (/duplicate|unique/i.test(String((e as Error).message))) return res.status(409).json({ error: 'Nome utente non disponibile: scegline un altro' });
    throw e;
  }
  await registra(d, req, { programma: 'accesso', azione: 'richiesta_account', utente: username, descrizione: `${nome} <${email}>` });

  // l'avviso all'amministratore: prima della risposta (su Vercel, dopo la risposta la funzione si ferma)
  if (postaAttiva()) {
    const link = `${indirizzoProgramma()}/admin#richieste`;
    const inviata = await invia({
      a: emailAdmin(),
      oggetto: `Richiesta di account: ${unaRiga(nome, 80)} (${username})`,
      testo:
        `${nome} chiede un account per DDT e Magazzino.\n\nNome utente: ${username}\nEmail: ${email}\n` +
        (nota ? `Nota: ${nota}\n` : '') +
        `Da IP: ${ip}\n\nApprova o rifiuta (serve il tuo accesso da amministratore):\n${link}\n`,
      html: corpoHtml(
        'Nuova richiesta di account',
        [
          `<b>${escHtml(nome)}</b> chiede un account per DDT e Magazzino.`,
          `Nome utente: <b>${escHtml(username)}</b><br>Email: ${escHtml(email)}` + (nota ? `<br>Nota: ${escHtml(nota)}` : ''),
          `<span style="color:#6b6f75;font-size:12px">Da IP ${escHtml(ip)}. Approvare chiede il tuo accesso da amministratore: se non aspettavi questa richiesta, rifiutala.</span>`,
        ],
        { testo: 'Apri le richieste', url: link }
      ),
    });
    if (inviata) await d.esegui('UPDATE richieste_account SET email_admin = true WHERE id = $1', [id]);
  }
  res.status(201).json(ok);
});

// ----------------------------------------------------------------------------- amministratore
const pubblica = (r: Richiesta) => ({
  id: r.id,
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
});

router.get('/admin/api/richieste', richiedeAdmin, async (_req: Request, res: Response) => {
  const d = await db();
  const inAttesa = await d.q<Richiesta>(`SELECT * FROM richieste_account WHERE stato = 'in_attesa' ORDER BY creato_il`);
  const decise = await d.q<Richiesta>(`SELECT * FROM richieste_account WHERE stato <> 'in_attesa' ORDER BY deciso_il DESC LIMIT 30`);
  res.json({ inAttesa: inAttesa.map(pubblica), decise: decise.map(pubblica), postaAttiva: postaAttiva() });
});

/** La richiesta ancora in attesa, bloccata per la transazione (due admin che decidono insieme: vince il primo). */
async function inAttesa(t: Awaited<ReturnType<typeof db>>, id: string): Promise<Richiesta> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw Object.assign(new Error('Richiesta non trovata'), { status: 404 });
  const r = await t.uno<Richiesta>('SELECT * FROM richieste_account WHERE id = $1 FOR UPDATE', [id]);
  if (!r) throw Object.assign(new Error('Richiesta non trovata'), { status: 404 });
  if (r.stato !== 'in_attesa') throw Object.assign(new Error(`Richiesta già ${r.stato}`), { status: 409 });
  return r;
}

/** Avviso a chi aveva chiesto: riesce solo con un dominio verificato su Resend (il mittente di prova scrive solo all'admin). */
async function avvisa(r: Richiesta, approvata: boolean, motivo?: string | null): Promise<boolean> {
  if (!postaAttiva()) return false;
  const link = indirizzoProgramma();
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

router.post('/admin/api/richieste/:id/approva', richiedeAdmin, async (req: Request, res: Response) => {
  const d = await db();
  const scelte = pulisciCommesse(req.body?.commesse);
  try {
    const { richiesta, utente } = await d.tx(async (t) => {
      const r = await inAttesa(t, String(req.params.id));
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
      return { richiesta: r, utente: u };
    });
    const avvisato = await avvisa(richiesta, true);
    res.json({ ok: true, username: utente.username, avvisato });
  } catch (e) {
    const s = (e as { status?: number }).status;
    if (!s) throw e;
    res.status(s).json({ error: (e as Error).message });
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
      await registra(t, req, { programma: 'accesso', azione: 'richiesta_rifiutata', descrizione: `${r.username} (${r.nome})${motivo ? ': ' + motivo : ''}` });
      return r;
    });
    const avvisato = await avvisa(r, false, motivo);
    res.json({ ok: true, avvisato });
  } catch (e) {
    const s = (e as { status?: number }).status;
    if (!s) throw e;
    res.status(s).json({ error: (e as Error).message });
  }
});

export default router;
