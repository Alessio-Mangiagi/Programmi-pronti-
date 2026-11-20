/**
 * Pannello amministratore: gli account (l'amministratore concede le credenziali), le commesse, il registro.
 *
 *   GET    /admin/api/users                       elenco account
 *   POST   /admin/api/users                       { username, nome, email?, password?, ruolo, commesse }
 *                                                 senza password → temporanea, restituita UNA volta
 *   PUT    /admin/api/users/:id                   { nome?, email?, ruolo?, commesse?, attivo?, limitato? }
 *   POST   /admin/api/users/:id/password          { password? } reimposta (temporanea se vuota)
 *   DELETE /admin/api/users/:id
 *   GET    /admin/api/commesse                    registro delle commesse
 *   POST   /admin/api/commesse                    { codice, nome, cliente, indirizzo, stato, note }
 *   PUT    /admin/api/commesse/:codice            stessi campi tranne codice
 *   DELETE /admin/api/commesse/:codice            solo se non ha dati
 *   GET    /admin/api/logs?programma=&utente=     registro attività (ultime 500 righe)
 *   GET    /admin/api/ddt-validations             Excel scaricati e convalidati
 *   GET    /admin/api/active-accounts?days=30     ultimi accessi
 *
 * Ogni modifica a un account finisce nel registro con chi l'ha fatta. Nessuno può togliersi da solo i
 * privilegi né lasciare il programma senza un amministratore attivo.
 */
import express, { Request, Response } from 'express';
import { db } from '../db/index';
import { registra } from '../attivita';
import { richiedeAdmin } from '../sicurezza/accesso';
import { passwordTemporanea, problemaPassword } from '../sicurezza/password';
import { sbloccaUtente } from '../sicurezza/tentativi';
import { contaAdminAttivi, creaUtente, elencoUtenti, impostaPassword, pulisciCommesse, pulisciEmail, utentePerId, type Utente } from '../sicurezza/utenti';

const router = express.Router();
router.use('/admin/api', richiedeAdmin);

const pubblico = (u: Utente) => ({
  id: u.id,
  username: u.username,
  nome: u.nome,
  ruolo: u.ruolo,
  attivo: u.attivo,
  deveCambiare: u.deve_cambiare,
  commesse: u.commesse,
  creatoIl: u.creato_il,
  creatoDa: u.creato_da,
  ultimoAccesso: u.ultimo_accesso,
  email: u.email,
  limitato: u.magazzino_limitato,
});

async function commesseValide(lista: unknown): Promise<{ commesse: string[]; errore?: string }> {
  const pulite = pulisciCommesse(lista);
  if (!pulite.length) return { commesse: [] };
  const note = new Set(
    (await (await db()).q<{ codice: string }>('SELECT codice FROM commesse WHERE codice = ANY($1)', [pulite])).map((r) => r.codice)
  );
  const ignote = pulite.filter((c) => !note.has(c));
  return ignote.length ? { commesse: [], errore: `Commesse non nel registro: ${ignote.slice(0, 5).join(', ')}` } : { commesse: pulite };
}

// ----------------------------------------------------------------------------- account
router.get('/admin/api/users', async (_req: Request, res: Response) => {
  res.json({ users: (await elencoUtenti(await db())).map(pubblico) });
});

router.post('/admin/api/users', async (req: Request, res: Response) => {
  const b = req.body || {};
  const { commesse, errore } = await commesseValide(b.commesse);
  if (errore) return res.status(400).json({ error: errore });
  const posta = pulisciEmail(b.email);
  if (posta.errore) return res.status(400).json({ error: posta.errore });
  const generata = !String(b.password ?? '').trim();
  const password = generata ? passwordTemporanea() : String(b.password);
  const d = await db();
  try {
    const u = await creaUtente(d, {
      username: b.username,
      nome: b.nome || b.displayName,
      password,
      ruolo: b.ruolo === 'admin' || b.isAdmin === true ? 'admin' : 'utente',
      commesse,
      deveCambiare: true,
      creatoDa: req.utente!.username,
      email: posta.email,
    });
    await registra(d, req, {
      programma: 'accesso',
      azione: 'account_creato',
      descrizione: `${u.username} (${u.ruolo}${u.commesse.length ? ', commesse ' + u.commesse.join(', ') : ''})`,
    });
    res.status(201).json({ user: pubblico(u), password: generata ? password : null });
  } catch (e) {
    const s = (e as { status?: number }).status;
    res.status(s || 500).json({ error: (e as Error).message });
  }
});

router.put('/admin/api/users/:id', async (req: Request, res: Response) => {
  const d = await db();
  const u = await utentePerId(d, String(req.params.id));
  if (!u) return res.status(404).json({ error: 'Account non trovato' });
  const b = req.body || {};
  const io = u.id === req.utente!.id;
  const cambi: string[] = [];
  let ruolo = u.ruolo;
  let attivo = u.attivo;
  let commesse = u.commesse;
  let nome = u.nome;
  let email = u.email;
  let limitato = u.magazzino_limitato;
  if (b.limitato !== undefined) {
    limitato = b.limitato === true;
    if (limitato !== u.magazzino_limitato) cambi.push(limitato ? 'magazzino: solo i suoi cantieri' : 'magazzino: tutto');
  }
  if (b.email !== undefined) {
    const posta = pulisciEmail(b.email);
    if (posta.errore) return res.status(400).json({ error: posta.errore });
    email = posta.email;
    if (email !== u.email) cambi.push(email ? `email ${email}` : 'email tolta');
  }
  if (b.nome !== undefined) {
    nome = String(b.nome).trim().slice(0, 80) || u.nome;
    if (nome !== u.nome) cambi.push(`nome "${nome}"`);
  }
  if (b.ruolo !== undefined) {
    ruolo = b.ruolo === 'admin' ? 'admin' : 'utente';
    if (ruolo !== u.ruolo) {
      if (io) return res.status(400).json({ error: 'Non puoi cambiare il tuo stesso ruolo' });
      if (u.ruolo === 'admin' && (await contaAdminAttivi(d, u.id)) === 0) {
        return res.status(400).json({ error: "Deve restare almeno un amministratore attivo" });
      }
      cambi.push(`ruolo ${ruolo}`);
    }
  }
  if (b.attivo !== undefined) {
    attivo = !!b.attivo;
    if (attivo !== u.attivo) {
      if (io) return res.status(400).json({ error: 'Non puoi disattivare il tuo stesso account' });
      if (!attivo && u.ruolo === 'admin' && (await contaAdminAttivi(d, u.id)) === 0) {
        return res.status(400).json({ error: "Deve restare almeno un amministratore attivo" });
      }
      cambi.push(attivo ? 'riattivato' : 'disattivato');
    }
  }
  if (b.commesse !== undefined) {
    const v = await commesseValide(b.commesse);
    if (v.errore) return res.status(400).json({ error: v.errore });
    commesse = v.commesse;
    const aggiunte = commesse.filter((c) => !u.commesse.includes(c));
    const tolte = u.commesse.filter((c) => !commesse.includes(c));
    if (aggiunte.length) cambi.push(`commesse aggiunte ${aggiunte.join(', ')}`);
    if (tolte.length) cambi.push(`commesse tolte ${tolte.join(', ')}`);
  }
  if (!cambi.length) return res.json({ user: pubblico(u) });
  // ruolo o stato cambiati: le sessioni aperte dell'account si chiudono (versione nuova)
  const chiudi = ruolo !== u.ruolo || attivo !== u.attivo;
  const nuovo = await d.uno<Utente>(
    `UPDATE utenti SET nome = $2, ruolo = $3, attivo = $4, commesse = $5,
       versione_sessione = versione_sessione + $6, email = $7, magazzino_limitato = $8 WHERE id = $1
     RETURNING id, username, nome, ruolo, attivo, deve_cambiare, commesse, versione_sessione, creato_il, creato_da, ultimo_accesso, email, magazzino_limitato`,
    [u.id, nome, ruolo, attivo, commesse, chiudi ? 1 : 0, email, limitato]
  );
  await registra(d, req, { programma: 'accesso', azione: 'account_modificato', descrizione: `${u.username}: ${cambi.join('; ')}` });
  res.json({ user: pubblico(nuovo!) });
});

router.post('/admin/api/users/:id/password', async (req: Request, res: Response) => {
  const d = await db();
  const u = await utentePerId(d, String(req.params.id));
  if (!u) return res.status(404).json({ error: 'Account non trovato' });
  if (u.id === req.utente!.id) return res.status(400).json({ error: 'La tua password la cambi da «Cambia password»' });
  const scelta = String(req.body?.password ?? '').trim();
  if (scelta) {
    const p = problemaPassword(scelta, u.username);
    if (p) return res.status(400).json({ error: p });
  }
  const password = scelta || passwordTemporanea();
  // al primo accesso la persona sceglie la sua; le sessioni aperte si chiudono; via i blocchi
  await impostaPassword(d, u.id, password, true);
  await sbloccaUtente(d, u.username);
  await registra(d, req, { programma: 'accesso', azione: 'password_reimpostata', descrizione: u.username });
  res.json({ ok: true, password: scelta ? null : password });
});

router.delete('/admin/api/users/:id', async (req: Request, res: Response) => {
  const d = await db();
  const u = await utentePerId(d, String(req.params.id));
  if (!u) return res.status(404).json({ error: 'Account non trovato' });
  if (u.id === req.utente!.id) return res.status(400).json({ error: 'Non puoi eliminare il tuo stesso account' });
  if (u.ruolo === 'admin' && (await contaAdminAttivi(d, u.id)) === 0) {
    return res.status(400).json({ error: "Deve restare almeno un amministratore attivo" });
  }
  await d.esegui('DELETE FROM utenti WHERE id = $1', [u.id]);
  // il registro tiene chi era: movimenti e DDT restano a suo nome
  await registra(d, req, { programma: 'accesso', azione: 'account_eliminato', descrizione: `${u.username} (${u.nome}, ${u.ruolo})` });
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------- commesse
const STATI = ['attiva', 'sospesa', 'chiusa'];
const CODICE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$/;

function datiCommessa(b: Record<string, unknown>) {
  const t = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
  const stato = String(b.stato || 'attiva');
  return {
    nome: t(b.nome, 200) || '',
    cliente: t(b.cliente, 200),
    indirizzo: t(b.indirizzo, 300),
    note: t(b.note, 500),
    stato: STATI.includes(stato) ? stato : 'attiva',
  };
}

router.get('/admin/api/commesse', async (_req: Request, res: Response) => {
  const d = await db();
  const commesse = await d.q(
    `SELECT c.*, (SELECT COUNT(*) FROM ddt_export e WHERE e.commessa = c.codice) AS ddt,
            (SELECT COUNT(*) FROM utenti u WHERE c.codice = ANY(u.commesse)) AS account
     FROM commesse c ORDER BY c.codice`
  );
  res.json({ commesse, registro: commesse.map((c) => ({ codice: c.codice, nome: c.nome, cliente: c.cliente, cartella: c.codice })), precedenti: [] });
});

router.post('/admin/api/commesse', async (req: Request, res: Response) => {
  const codice = String(req.body?.codice ?? '').replace(/\s+/g, ' ').trim();
  if (!CODICE_RE.test(codice)) return res.status(400).json({ error: 'Codice non valido (es. 101-003): lettere, numeri, spazi, . _ / -, max 40' });
  const c = datiCommessa(req.body || {});
  const d = await db();
  const n = await d.esegui(
    `INSERT INTO commesse (codice, nome, cliente, indirizzo, note, stato) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
    [codice, c.nome, c.cliente, c.indirizzo, c.note, c.stato]
  );
  if (!n) return res.status(409).json({ error: `La commessa ${codice} c'è già` });
  await registra(d, req, { programma: 'accesso', azione: 'commessa_creata', descrizione: `${codice} ${c.nome}`.trim() });
  res.status(201).json({ ok: true, codice });
});

router.put('/admin/api/commesse/:codice', async (req: Request, res: Response) => {
  const codice = String(req.params.codice);
  const c = datiCommessa(req.body || {});
  const d = await db();
  const n = await d.esegui(
    `UPDATE commesse SET nome = $2, cliente = $3, indirizzo = $4, note = $5, stato = $6 WHERE codice = $1`,
    [codice, c.nome, c.cliente, c.indirizzo, c.note, c.stato]
  );
  if (!n) return res.status(404).json({ error: 'Commessa non trovata' });
  await registra(d, req, { programma: 'accesso', azione: 'commessa_modificata', descrizione: `${codice}: ${c.stato}` });
  res.json({ ok: true });
});

router.delete('/admin/api/commesse/:codice', async (req: Request, res: Response) => {
  const codice = String(req.params.codice);
  const d = await db();
  const usi = await d.uno<{ ddt: number; ubi: number }>(
    `SELECT (SELECT COUNT(*) FROM ddt_export WHERE commessa = $1) AS ddt,
            (SELECT COUNT(*) FROM ubicazioni WHERE commessa = $1) AS ubi`,
    [codice]
  );
  if (usi && (usi.ddt || usi.ubi)) {
    return res.status(409).json({ error: `La commessa ha dati (${usi.ddt} DDT, ${usi.ubi} ubicazioni): chiudila invece di eliminarla` });
  }
  const n = await d.esegui('DELETE FROM commesse WHERE codice = $1', [codice]);
  if (!n) return res.status(404).json({ error: 'Commessa non trovata' });
  await d.esegui('UPDATE utenti SET commesse = array_remove(commesse, $1)', [codice]);
  await registra(d, req, { programma: 'accesso', azione: 'commessa_eliminata', descrizione: codice });
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------- registri
router.get('/admin/api/logs', async (req: Request, res: Response) => {
  const p: unknown[] = [];
  let where = 'WHERE 1=1';
  for (const [campo, col] of [['programma', 'programma'], ['utente', 'utente'], ['commessa', 'commessa']] as const) {
    const v = String(req.query[campo] ?? '').trim();
    if (v) {
      p.push(v);
      where += ` AND ${col} = $${p.length}`;
    }
  }
  const events = await (await db()).q(
    `SELECT ts, programma, utente AS username, ip, azione AS type, oggetto, commessa AS "commessaId", descrizione AS dettaglio
     FROM attivita ${where} ORDER BY id DESC LIMIT 500`,
    p
  );
  res.json({ events });
});

router.get('/admin/api/ddt-validations', async (_req: Request, res: Response) => {
  const validations = await (await db()).q(
    `SELECT ts AS timestamp, username, commessa AS "commessaId", file AS "fileName", convalidato AS validated
     FROM ddt_convalide ORDER BY id DESC LIMIT 500`
  );
  res.json({ validations });
});

router.get('/admin/api/active-accounts', async (req: Request, res: Response) => {
  const giorni = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const accounts = await (await db()).q(
    `SELECT username, nome, ruolo, ultimo_accesso AS "lastLogin" FROM utenti
     WHERE ultimo_accesso > now() - ($1 || ' days')::interval ORDER BY ultimo_accesso DESC`,
    [String(giorni)]
  );
  res.json({ accounts });
});

export default router;
