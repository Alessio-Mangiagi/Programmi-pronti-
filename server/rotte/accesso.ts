/**
 * Accesso singolo e commessa di lavoro.
 *
 *   POST /auth/login             { username, password }
 *   POST /auth/logout
 *   GET  /auth/me
 *   POST /auth/change-password   { currentPassword, newPassword }
 *   GET  /guscio/stato           chi è entrato e la commessa corrente (barra comune DDT | Magazzino)
 *   GET  /guscio/commesse        commesse che l'account può scegliere
 *   POST /guscio/commessa        { codice } → commessa di lavoro della sessione
 *
 * Le forme delle risposte sono quelle che l'interfaccia del Lettore DDT già conosce (Login.tsx, main.tsx,
 * guscio/barra.js): così la parte web si riusa senza riscriverla.
 */
import express, { Request, Response } from 'express';
import { db } from '../db/index';
import { registra } from '../attivita';
import { caricaUtente, commesseDi, eAdmin, ipDi, richiedeAccesso } from '../sicurezza/accesso';
import { problemaPassword, verificaPassword } from '../sicurezza/password';
import { impostaPassword, normalizzaUsername, verificaCredenziali, type Utente } from '../sicurezza/utenti';
import { azzera, bloccoResiduo, chiaveIp, chiaveUtente, MAX_IP, MAX_UTENTE, segnaErrore } from '../sicurezza/tentativi';

const router = express.Router();

/** Ciò che /auth/me e /auth/login restituiscono (forma del Lettore DDT). */
function chiSono(u: Utente, req: Request) {
  return {
    username: u.username,
    displayName: u.nome,
    commessaId: req.session.commessa || '',
    isAdmin: u.ruolo === 'admin',
    ruolo: u.ruolo,
    mustChange: u.deve_cambiare,
    adminSoloDdt: false,
    conPortale: false,
  };
}

function rigenera(req: Request): Promise<void> {
  return new Promise((ok, ko) => req.session.regenerate((e) => (e ? ko(e) : ok())));
}

/** Con una sola commessa possibile non si chiede niente: è quella. */
async function sceltaAutomatica(req: Request, u: Utente): Promise<void> {
  if (req.session.commessaScelta && req.session.commessa) return;
  const mie = await commesseDi(u);
  if (mie.length === 1) {
    req.session.commessa = mie[0];
    req.session.commessaScelta = true;
  }
}

router.post('/auth/login', async (req: Request, res: Response) => {
  const username = normalizzaUsername(req.body?.username);
  const password = String(req.body?.password ?? '');
  if (!username || !password) return res.status(400).json({ error: 'Nome utente e password obbligatori' });
  const d = await db();
  const ip = ipDi(req);
  const chiavi = [chiaveUtente(username, ip), chiaveIp(ip)];
  const blocco = await bloccoResiduo(d, chiavi);
  if (blocco > 0) {
    await registra(d, req, { programma: 'accesso', azione: 'login_bloccato', utente: username });
    res.setHeader('Retry-After', String(Math.ceil(blocco / 1000)));
    return res.status(429).json({ error: `Troppi tentativi falliti. Riprova tra ${Math.ceil(blocco / 60000)} minuti.` });
  }
  const u = await verificaCredenziali(d, username, password);
  if (!u) {
    await segnaErrore(d, chiavi[0], MAX_UTENTE);
    await segnaErrore(d, chiavi[1], MAX_IP);
    await registra(d, req, { programma: 'accesso', azione: 'login_fallito', utente: username });
    return res.status(401).json({ error: 'Credenziali non valide' });
  }
  await azzera(d, chiavi);
  // disattivato: lo si dice solo a chi ha la password giusta (il messaggio non rivela gli account)
  if (!u.attivo) {
    await registra(d, req, { programma: 'accesso', azione: 'login_disattivato', utente: u.username });
    return res.status(403).json({ error: "Account disattivato: rivolgiti all'amministratore" });
  }
  // nuovo id di sessione al login: un cookie piantato prima non diventa mai una sessione autenticata
  await rigenera(req);
  req.session.utenteId = u.id;
  req.session.versione = u.versione_sessione;
  await sceltaAutomatica(req, u);
  await d.esegui('UPDATE utenti SET ultimo_accesso = now() WHERE id = $1', [u.id]);
  req.utente = u;
  await registra(d, req, { programma: 'accesso', azione: 'login', utente: u.username });
  res.json(chiSono(u, req));
});

router.post('/auth/logout', async (req: Request, res: Response) => {
  if (req.utente) await registra(await db(), req, { programma: 'accesso', azione: 'logout' });
  req.session.destroy(() => res.json({ ok: true }));
});

router.get('/auth/me', (req: Request, res: Response) => {
  if (!req.utente) return res.status(401).json({ error: 'Non autenticato' });
  res.json(chiSono(req.utente, req));
});

router.post('/auth/change-password', richiedeAccesso, async (req: Request, res: Response) => {
  const u = req.utente!;
  const attuale = String(req.body?.currentPassword ?? '');
  const nuova = String(req.body?.newPassword ?? '');
  const d = await db();
  const ip = ipDi(req);
  const chiave = chiaveUtente(u.username, ip);
  // stesso freno del login: con una sessione rubata non si prova la password attuale a raffica
  const blocco = await bloccoResiduo(d, [chiave]);
  if (blocco > 0) return res.status(429).json({ error: `Troppi tentativi falliti. Riprova tra ${Math.ceil(blocco / 60000)} minuti.` });
  const riga = await d.uno<{ hash: string }>('SELECT hash FROM utenti WHERE id = $1', [u.id]);
  if (!riga || !(await verificaPassword(attuale, riga.hash))) {
    await segnaErrore(d, chiave, MAX_UTENTE);
    return res.status(401).json({ error: 'Password attuale errata' });
  }
  const problema = problemaPassword(nuova, u.username);
  if (problema) return res.status(400).json({ error: problema });
  if (await verificaPassword(nuova, riga.hash)) return res.status(400).json({ error: 'La nuova password deve essere diversa da quella attuale' });
  await impostaPassword(d, u.id, nuova, false);
  // la sessione di chi l'ha cambiata resta valida (le altre no: versione nuova)
  req.session.versione = u.versione_sessione + 1;
  await registra(d, req, { programma: 'accesso', azione: 'password_cambiata' });
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------- commessa di lavoro
async function elencoCommesse(u: Utente) {
  const d = await db();
  const codici = await commesseDi(u);
  const righe = codici.length
    ? await d.q<{ codice: string; nome: string; cliente: string | null; stato: string }>(
        'SELECT codice, nome, cliente, stato FROM commesse WHERE codice = ANY($1) ORDER BY codice',
        [codici]
      )
    : [];
  return righe
    .filter((c) => u.ruolo === 'admin' || c.stato !== 'chiusa')
    .map((c) => ({ codice: c.codice, nome: c.nome, cliente: c.cliente || '', cartella: c.codice, stato: c.stato }));
}

async function commessaCorrente(req: Request) {
  if (!req.commessa) return null;
  const c = await (await db()).uno<{ codice: string; nome: string }>('SELECT codice, nome FROM commesse WHERE codice = $1', [req.commessa]);
  return c ? { codice: c.codice, nome: c.nome, cartella: c.codice, codiceRegistro: c.codice, precedente: false } : null;
}

router.get('/guscio/stato', richiedeAccesso, async (req: Request, res: Response) => {
  const u = req.utente!;
  await sceltaAutomatica(req, u);
  if (req.session.commessa && !req.commessa) {
    // la commessa scelta prima non è più abilitata (o non esiste più): ricarica il contesto
    await new Promise<void>((ok) => caricaUtente(req, res, () => ok()));
  }
  const commessa = await commessaCorrente(req);
  if (!commessa) req.session.commessaScelta = false;
  res.json({
    portale: null,
    ddt: { account: true, username: u.username, displayName: u.nome, admin: eAdmin(req) },
    commessa,
    scelta: !!(commessa && req.session.commessaScelta),
    utilizzabile: !!commessa,
  });
});

router.get('/guscio/commesse', richiedeAccesso, async (req: Request, res: Response) => {
  const u = req.utente!;
  const commesse = await elencoCommesse(u);
  res.json({
    commesse,
    precedenti: [],
    proposta: req.commessa || (commesse.length === 1 ? commesse[0].codice : ''),
    limitata: u.ruolo !== 'admin',
  });
});

router.post('/guscio/commessa', richiedeAccesso, async (req: Request, res: Response) => {
  const codice = String(req.body?.codice ?? '').trim();
  if (!codice) return res.status(400).json({ error: 'Scegli una commessa' });
  const ammesse = await elencoCommesse(req.utente!);
  const voce = ammesse.find((c) => c.codice === codice);
  if (!voce) return res.status(403).json({ error: 'Questa commessa non è abilitata sul tuo account' });
  req.session.commessa = voce.codice;
  req.session.commessaScelta = true;
  req.commessa = voce.codice;
  await registra(await db(), req, { programma: 'ddt', azione: 'commessa_scelta', descrizione: `${voce.codice}${voce.nome ? ' · ' + voce.nome : ''}` });
  res.json({ ok: true, commessa: await commessaCorrente(req) });
});

export default router;
