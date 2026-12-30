// "><(((º> sabusabu <º)))><"
/**
 * Magazzino Operativo in versione cloud: le rotte di app.py portate su Postgres, montate sotto /magazzino.
 * La pagina (web/magazzino, la stessa del Magazzino della suite) chiama /magazzino/api/...
 *
 * Accesso: serve l'account dell'accesso singolo. Eliminazioni e area /api/admin solo agli amministratori.
 * Ogni movimento e ogni modifica portano l'account di chi l'ha fatta (movimenti.utente e registro attività).
 *
 * Tolto rispetto alla suite: importazione dalle cartelle del Lettore DDT e di VFP Transfer (qui il DDT
 * carica il magazzino direttamente nel salvataggio), dialogo con InCampo e SkyTower, backup su file
 * (il database Postgres ha i suoi backup).
 */
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { db, GIORNO, OGGI, type Db } from '../db/index';
import { registra } from '../attivita';
import { eAdmin, ipDi, richiedeAccesso } from '../sicurezza/accesso';
import { ApiError, attivoDa, corpo, intero, like, messaggioDb, numero, oggiRoma, scelta, testo } from './aiuti';
import { code128Svg, CodiceError, inserisciConCodice, normalizza, normalizzaCodice, qrSvg, risolvi } from './codici';
import { andamentoArticolo, flussi, importazioniPerGiorno, movimentiPerGiorno, totaliPeriodo, ubicazioniAttive } from './statistiche';
import { caricaRighe } from './importaDdt';
import rotteRapporti from './rapporti';
import { controllaMezzo, controllaUbicazione, eLimitato, filtroLimitati, visibili } from './limitati';
import rotteManutenzioni, { documentiMezzo, interventiMezzo } from './manutenzioni';
import rotteScadenze, { GIORNI_AVVISO, noliInScadenza, ORE_AVVISO, scadenzeAperte, scadenzeMezzo } from './scadenze';
import { estraiConsegne } from '../servizi/consegne';
import { chiaveArchivio, nomeExportSicuro, nomeRichiesto } from '../servizi/nomiExport';

const router = express.Router();
const TIPI_UBICAZIONE = ['deposito', 'cantiere', 'officina', 'fornitore', 'altro'] as const;
const STATI_MEZZO = ['disponibile', 'in_uso', 'manutenzione', 'fermo', 'restituito'] as const;
const TIPI_MOVIMENTO = ['carico', 'scarico', 'trasferimento', 'rettifica', 'inventario'] as const;
const PRELIEVO_MAX_RIGHE = 50;
const FOTO_MAX_BYTE = 1_800_000; // la pagina riduce la foto a 1600 px prima di mandarla
const MINI_MAX_BYTE = 200_000;

const PAGINA = path.resolve(__dirname, '..', '..', 'web', 'magazzino', 'index.html');
const PAGINA_PUBBLICA = path.resolve(__dirname, '..', '..', 'public', 'magazzino', 'index.html');

/** Chi sta usando la pagina: lo username dell'account (finisce in movimenti.utente). */
const chi = (req: Request) => req.utente!.username;

async function reg(d: Db, req: Request, azione: string, oggetto: string | null, oggettoId: number | null, descrizione = '') {
  await registra(d, req, { programma: 'magazzino', azione, oggetto, oggettoId, descrizione });
}

async function esiste(d: Db, tabella: 'articoli' | 'mezzi' | 'ubicazioni' | 'movimenti', id: number | null): Promise<number | null> {
  if (id === null || id === undefined) return null;
  const r = await d.uno(`SELECT id FROM ${tabella} WHERE id = $1`, [id]);
  if (!r) {
    const nomi = { articoli: 'Articolo', mezzi: 'Mezzo', ubicazioni: 'Ubicazione', movimenti: 'Movimento' };
    throw new ApiError(`${nomi[tabella]} ${id} non trovato`, 404);
  }
  return id;
}

const idParam = (req: Request, nome = 'id') => {
  const n = Number(req.params[nome]);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError('Identificativo non valido', 404);
  return n;
};

// ----------------------------------------------------------------------------- pagina
function htmlPagina(): string {
  const file = fs.existsSync(PAGINA_PUBBLICA) ? PAGINA_PUBBLICA : PAGINA;
  return fs.readFileSync(file, 'utf8');
}

router.get(['/', '/index.html'], (req: Request, res: Response) => {
  if (req.originalUrl.split('?')[0] === '/magazzino') return res.redirect(301, '/magazzino/');
  if (!req.utente) return res.redirect(302, '/');
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(htmlPagina());
});

/** window.MAGAZZINO: base dei link, programma unico, commessa di sessione (prima stava in un <script> inline). */
router.get('/config.js', (req: Request, res: Response) => {
  const cfg = { base: '/magazzino', unico: true, commessa: req.commessa || '', ddt: '/' };
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/javascript').send(`window.MAGAZZINO = ${JSON.stringify(cfg)};\n`);
});

router.get('/manifest.webmanifest', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('application/manifest+json').sendFile(path.resolve(__dirname, '..', '..', 'web', 'magazzino', 'static', 'manifest.webmanifest'));
});

router.get('/sw.js', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/magazzino/');
  res.type('text/javascript').sendFile(path.resolve(__dirname, '..', '..', 'web', 'magazzino', 'static', 'js', 'sw.js'));
});

// ----------------------------------------------------------------------------- accesso alle API
router.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'magazzino', data: oggiRoma() });
});
router.use('/api', richiedeAccesso);
// Operazioni riservate all'amministratore: area /api/admin, importazioni dal DDT e da file, ogni DELETE.
// Il controllo è agganciato ai percorsi con router.use(), cioè con le stesse regole con cui Express sceglie
// la rotta (maiuscole indifferenti, barra finale facoltativa). Fino al 30/12/2026 si confrontava il testo di
// req.path ("/admin", "/importazioni/upload"): Express instradava lo stesso /api/Admin/utenti e
// /api/importazioni/upload/ e un utente normale, anche limitato a un cantiere, leggeva l'area di
// amministrazione e caricava merce in altre commesse (falla alta delle prove di sicurezza).
// Chi aggiunge una rotta riservata la mette sotto uno di questi percorsi o lo aggiunge all'elenco.
const soloAdmin = (req: Request, res: Response, next: NextFunction): void => {
  if (!eAdmin(req)) {
    res.status(403).json({ errore: "Operazione riservata all'amministratore" });
    return;
  }
  next();
};
router.use(['/api/admin', '/api/importazioni/upload', '/api/importazioni/ddt'], soloAdmin);
router.use('/api', (req: Request, res: Response, next: NextFunction) => (req.method === 'DELETE' ? soloAdmin(req, res, next) : next()));

// account "solo i suoi cantieri": lista di permesso e ubicazioni visibili (limitati.ts)
router.use('/api', filtroLimitati);

// scadenze e manutenzioni dei mezzi (stesse regole d'accesso: DELETE solo agli amministratori)
router.use(rotteScadenze);
// archivio dei mezzi: registro degli interventi (anche da Excel) e documenti
router.use(rotteManutenzioni);
// rapporti in Excel o da stampare (giacenze, movimenti, inventari, scadenze)
router.use(rotteRapporti);

router.get('/api/me', (req: Request, res: Response) => {
  const u = req.utente!;
  res.json({ username: u.username, nome: u.nome, admin: eAdmin(req), limitato: eLimitato(u), qr: true, base: '/magazzino', unico: true, commessa: req.commessa || '', ddt: '/' });
});

/** Registro delle commesse (per il menu "Commessa" delle ubicazioni): solo quelle che l'account vede. */
router.get('/api/commesse', async (req: Request, res: Response) => {
  const d = await db();
  const u = req.utente!;
  const righe = await d.q<{ codice: string; nome: string; stato: string }>(
    u.ruolo === 'admin' ? 'SELECT codice, nome, stato FROM commesse ORDER BY codice' : 'SELECT codice, nome, stato FROM commesse WHERE codice = ANY($1) ORDER BY codice',
    u.ruolo === 'admin' ? [] : [u.commesse]
  );
  res.json(righe.map((c) => ({ code: c.codice, nome: c.nome, stato: c.stato })));
});

// ----------------------------------------------------------------------------- riepilogo
router.get('/api/dashboard', async (_req: Request, res: Response) => {
  const d = await db();
  const vis = visibili(res);
  // account limitato: solo i suoi cantieri ($1 = le sue ubicazioni); niente scorte e importazioni generali
  const fv = vis ? [vis] : [];
  const sottoScorta = vis ? [] : await d.q(
    `SELECT a.id, a.codice, a.descrizione, a.um, a.scorta_minima, COALESCE(SUM(g.quantita), 0) AS totale
     FROM articoli a LEFT JOIN giacenze g ON g.articolo_id = a.id
     WHERE a.attivo = 1 AND a.scorta_minima IS NOT NULL GROUP BY a.id
     HAVING COALESCE(SUM(g.quantita), 0) < a.scorta_minima ORDER BY a.descrizione LIMIT 20`
  );
  const ultimi = await d.q(
    `SELECT m.id, m.ts, m.tipo, m.quantita, m.riferimento, m.origine, m.utente, m.note, a.codice, a.descrizione, a.um,
            ud.nome AS da_nome, ua.nome AS a_nome
     FROM movimenti m JOIN articoli a ON a.id = m.articolo_id
     LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id LEFT JOIN ubicazioni ua ON ua.id = m.a_ubicazione_id
     ${vis ? 'WHERE (m.da_ubicazione_id = ANY($1) OR m.a_ubicazione_id = ANY($1))' : ''}
     ORDER BY m.id DESC LIMIT 10`,
    fv
  );
  const perUbicazione = await d.q(
    `SELECT u.id, u.nome, u.tipo,
       COUNT(DISTINCT CASE WHEN g.quantita > 0 THEN g.articolo_id END) AS articoli,
       (SELECT COUNT(*) FROM mezzi m WHERE m.ubicazione_id = u.id AND m.attivo = 1 AND m.stato <> 'restituito') AS mezzi
     FROM ubicazioni u LEFT JOIN giacenze g ON g.ubicazione_id = u.id WHERE u.attivo = 1 ${vis ? 'AND u.id = ANY($1)' : ''}
     GROUP BY u.id ORDER BY (u.tipo = 'deposito') DESC, u.nome`,
    fv
  );
  const ultima = vis ? null : await d.uno('SELECT ts, sorgente, esito FROM importazioni ORDER BY id DESC LIMIT 1');
  const neiCantieri = <T extends { ubicazione_id?: number | null }>(l: T[]) => (vis ? l.filter((x) => x.ubicazione_id != null && vis.includes(Number(x.ubicazione_id))) : l);
  res.json({
    articoli: Number(await d.valore('SELECT COUNT(*) FROM articoli WHERE attivo = 1')),
    mezzi: Number(await d.valore(`SELECT COUNT(*) FROM mezzi WHERE attivo = 1 AND stato <> 'restituito' ${vis ? 'AND ubicazione_id = ANY($1)' : ''}`, fv)),
    ubicazioni: Number(await d.valore(`SELECT COUNT(*) FROM ubicazioni WHERE attivo = 1 ${vis ? 'AND id = ANY($1)' : ''}`, fv)),
    movimenti_oggi: Number(await d.valore(`SELECT COUNT(*) FROM movimenti WHERE ${GIORNO('ts')} = ${OGGI} ${vis ? 'AND (da_ubicazione_id = ANY($1) OR a_ubicazione_id = ANY($1))' : ''}`, fv)),
    sotto_scorta: sottoScorta,
    ultimi_movimenti: ultimi,
    per_ubicazione: perUbicazione,
    ultima_importazione: ultima,
    // da guardare: scadenze dei mezzi passate o vicine (30 giorni / 50 ore) e noli che finiscono entro 7 giorni
    scadenze: neiCantieri(await scadenzeAperte(d, true)).slice(0, 12),
    noli_in_scadenza: neiCantieri(await noliInScadenza(d)),
    avviso: { giorni: GIORNI_AVVISO, ore: ORE_AVVISO },
  });
});

// ----------------------------------------------------------------------------- dettagli e scansione
const SQL_MOV = `SELECT m.*, a.codice, a.descrizione, a.um, ud.nome AS da_nome, ua.nome AS a_nome FROM movimenti m
  JOIN articoli a ON a.id = m.articolo_id
  LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id LEFT JOIN ubicazioni ua ON ua.id = m.a_ubicazione_id`;

async function dettaglioArticolo(d: Db, id: number, vis: number[] | null = null) {
  const a = await d.uno('SELECT * FROM articoli WHERE id = $1', [id]);
  if (!a) throw new ApiError('Articolo non trovato', 404);
  // account limitato: giacenze e movimenti solo dei suoi cantieri
  const giacenze = await d.q<{ quantita: number }>(
    `SELECT g.ubicazione_id, u.nome AS ubicazione, u.tipo, u.indirizzo, u.lat, u.lng, g.quantita, g.ultimo_movimento
     FROM giacenze g JOIN ubicazioni u ON u.id = g.ubicazione_id WHERE g.articolo_id = $1 AND g.quantita <> 0
     ${vis ? 'AND g.ubicazione_id = ANY($2)' : ''} ORDER BY g.quantita DESC`,
    vis ? [id, vis] : [id]
  );
  const movimenti = await d.q(
    `${SQL_MOV} WHERE m.articolo_id = $1 ${vis ? 'AND (m.da_ubicazione_id = ANY($2) OR m.a_ubicazione_id = ANY($2))' : ''} ORDER BY m.id DESC LIMIT 20`,
    vis ? [id, vis] : [id]
  );
  return { tipo: 'articolo', articolo: a, giacenze, totale: giacenze.reduce((s, g) => s + g.quantita, 0), movimenti };
}

async function fotoMezzo(d: Db, mezzoId: number) {
  return d.q(
    `SELECT id, mezzo_id, nome_originale, larghezza, altezza, byte, principale, nota, utente, caricato_il
     FROM foto_mezzi WHERE mezzo_id = $1 ORDER BY principale DESC, id DESC`,
    [mezzoId]
  );
}

async function dettaglioMezzo(d: Db, id: number) {
  const m = await d.uno(
    `SELECT m.*, u.nome AS ubicazione, u.indirizzo AS ubicazione_indirizzo, u.lat AS ubicazione_lat,
            u.lng AS ubicazione_lng, u.commessa AS ubicazione_commessa
     FROM mezzi m LEFT JOIN ubicazioni u ON u.id = m.ubicazione_id WHERE m.id = $1`,
    [id]
  );
  if (!m) throw new ApiError('Mezzo non trovato', 404);
  const storico = await d.q(
    `SELECT s.*, ud.nome AS da_nome, ua.nome AS a_nome FROM movimenti_mezzi s
     LEFT JOIN ubicazioni ud ON ud.id = s.da_ubicazione_id LEFT JOIN ubicazioni ua ON ua.id = s.a_ubicazione_id
     WHERE s.mezzo_id = $1 ORDER BY s.id DESC LIMIT 20`,
    [id]
  );
  return {
    tipo: 'mezzo',
    mezzo: m,
    storico,
    foto: await fotoMezzo(d, id),
    scadenze: await scadenzeMezzo(d, id),
    interventi: await interventiMezzo(d, id),
    documenti: await documentiMezzo(d, id),
  };
}

async function dettaglioUbicazione(d: Db, id: number) {
  const u = await d.uno('SELECT * FROM ubicazioni WHERE id = $1', [id]);
  if (!u) throw new ApiError('Ubicazione non trovata', 404);
  const giacenze = await d.q(
    `SELECT g.articolo_id, a.codice, a.descrizione, a.um, g.quantita FROM giacenze g
     JOIN articoli a ON a.id = g.articolo_id WHERE g.ubicazione_id = $1 AND g.quantita <> 0 ORDER BY a.descrizione`,
    [id]
  );
  const mezzi = await d.q(
    'SELECT id, codice, tipo_mezzo, marca, modello, targa, stato FROM mezzi WHERE ubicazione_id = $1 AND attivo = 1 ORDER BY tipo_mezzo',
    [id]
  );
  return { tipo: 'ubicazione', ubicazione: u, giacenze, mezzi };
}

router.get('/api/scansione', async (req: Request, res: Response) => {
  const codice = String(req.query.codice ?? '');
  const d = await db();
  const esito = await risolvi(d, codice);
  if (!esito) {
    // ultima spiaggia: ricerca testuale, per chi digita invece di scansionare
    const q = like(codice.trim());
    const articoli = await d.q(
      `SELECT id, codice, descrizione, um FROM articoli WHERE attivo = 1 AND (descrizione ILIKE $1 OR codice ILIKE $1) ORDER BY descrizione LIMIT 8`,
      [q]
    );
    const vis = visibili(res);
    const mezzi = await d.q(
      `SELECT id, codice, tipo_mezzo, marca, modello, targa FROM mezzi WHERE attivo = 1 AND
       (tipo_mezzo ILIKE $1 OR targa ILIKE $1 OR matricola ILIKE $1 OR codice ILIKE $1) ${vis ? 'AND ubicazione_id = ANY($2)' : ''} ORDER BY tipo_mezzo LIMIT 8`,
      vis ? [q, vis] : [q]
    );
    return res.status(404).json({ tipo: null, codice, suggerimenti: { articoli, mezzi }, errore: 'Codice non trovato' });
  }
  // account limitato: ubicazioni e mezzi solo dei suoi cantieri; un articolo sì, con le sole sue giacenze
  if (esito.tipo === 'ubicazione') controllaUbicazione(res, esito.id);
  if (esito.tipo === 'mezzo') await controllaMezzo(d, res, esito.id);
  await reg(d, req, 'scansione', esito.tipo, esito.id, normalizzaCodice(codice));
  if (esito.tipo === 'articolo') return res.json(await dettaglioArticolo(d, esito.id, visibili(res)));
  if (esito.tipo === 'mezzo') return res.json(await dettaglioMezzo(d, esito.id));
  res.json(await dettaglioUbicazione(d, esito.id));
});

// ----------------------------------------------------------------------------- ubicazioni
router.get('/api/ubicazioni', async (req: Request, res: Response) => {
  const tutte = req.query.tutte === '1';
  const vis = visibili(res);
  const filtri = [tutte ? '' : 'u.attivo = 1', vis ? 'u.id = ANY($1)' : ''].filter(Boolean);
  res.json(
    await (await db()).q(
      `SELECT u.*, (SELECT COUNT(*) FROM giacenze g WHERE g.ubicazione_id = u.id AND g.quantita > 0) AS articoli,
              (SELECT COUNT(*) FROM mezzi m WHERE m.ubicazione_id = u.id AND m.attivo = 1) AS mezzi
       FROM ubicazioni u ${filtri.length ? 'WHERE ' + filtri.join(' AND ') : ''} ORDER BY (u.tipo = 'deposito') DESC, u.nome`,
      vis ? [vis] : []
    )
  );
});

function datiUbicazione(b: unknown) {
  const d = corpo(b);
  const lat = numero(d, 'lat');
  const lng = numero(d, 'lng');
  if ((lat === null) !== (lng === null)) throw new ApiError('Latitudine e longitudine vanno insieme');
  if (lat !== null && lng !== null && !(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) throw new ApiError('Coordinate fuori intervallo');
  return {
    nome: testo(d, 'nome', true, 120)!,
    tipo: scelta(d, 'tipo', TIPI_UBICAZIONE, 'cantiere'),
    commessa: testo(d, 'commessa', false, 80),
    indirizzo: testo(d, 'indirizzo'),
    lat,
    lng,
    note: testo(d, 'note', false, 500),
    attivo: attivoDa(d.attivo),
  };
}

router.post('/api/ubicazioni', async (req: Request, res: Response) => {
  const u = datiUbicazione(req.body);
  const d = await db();
  const riga = await d.tx(async (t) => {
    const r = await inserisciConCodice(t, 'ubicazioni', 'UBI', (codice) =>
      t.uno(
        `INSERT INTO ubicazioni (codice, nome, tipo, commessa, indirizzo, lat, lng, note, attivo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [codice, u.nome, u.tipo, u.commessa, u.indirizzo, u.lat, u.lng, u.note, u.attivo]
      )
    );
    await reg(t, req, 'crea', 'ubicazione', r!.id, u.nome);
    return r;
  });
  res.status(201).json(riga);
});

router.put('/api/ubicazioni/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'ubicazioni', id);
  const u = datiUbicazione(req.body);
  const riga = await d.tx(async (t) => {
    const r = await t.uno(
      `UPDATE ubicazioni SET nome=$2, tipo=$3, commessa=$4, indirizzo=$5, lat=$6, lng=$7, note=$8, attivo=$9 WHERE id=$1 RETURNING *`,
      [id, u.nome, u.tipo, u.commessa, u.indirizzo, u.lat, u.lng, u.note, u.attivo]
    );
    await reg(t, req, 'modifica', 'ubicazione', id, u.nome);
    return r;
  });
  res.json(riga);
});

router.delete('/api/ubicazioni/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'ubicazioni', id);
  const usata =
    (await d.uno('SELECT 1 FROM movimenti WHERE da_ubicazione_id = $1 OR a_ubicazione_id = $1 LIMIT 1', [id])) ||
    (await d.uno('SELECT 1 FROM mezzi WHERE ubicazione_id = $1 LIMIT 1', [id]));
  if (usata) {
    await d.tx(async (t) => {
      await t.esegui('UPDATE ubicazioni SET attivo = 0 WHERE id = $1', [id]);
      await reg(t, req, 'disattiva', 'ubicazione', id);
    });
    return res.json({ ok: true, disattivata: true, messaggio: 'Ubicazione con movimenti o mezzi: disattivata, non cancellata' });
  }
  await d.tx(async (t) => {
    await t.esegui('DELETE FROM ubicazioni WHERE id = $1', [id]);
    await reg(t, req, 'elimina', 'ubicazione', id);
  });
  res.json({ ok: true });
});

/** Un cantiere per ogni commessa del registro che ancora non ne ha uno (al posto di "Importa da InCampo"). */
router.post('/api/cantieri-da-commesse', async (req: Request, res: Response) => {
  const d = await db();
  const esito = await d.tx(async (t) => {
    const senza = await t.q<{ codice: string; nome: string; indirizzo: string | null }>(
      `SELECT c.codice, c.nome, c.indirizzo FROM commesse c
       WHERE c.stato <> 'chiusa' AND NOT EXISTS (SELECT 1 FROM ubicazioni u WHERE u.commessa = c.codice) ORDER BY c.codice`
    );
    let nuove = 0;
    for (const c of senza) {
      let nome = c.nome ? `Cantiere ${c.nome}` : `Cantiere ${c.codice}`;
      if (await t.uno('SELECT 1 FROM ubicazioni WHERE lower(nome) = lower($1)', [nome])) nome = `Cantiere ${c.codice}`;
      if (await t.uno('SELECT 1 FROM ubicazioni WHERE lower(nome) = lower($1)', [nome])) continue;
      await inserisciConCodice(t, 'ubicazioni', 'UBI', (codice) =>
        t.esegui(`INSERT INTO ubicazioni (codice, nome, tipo, commessa, indirizzo, note) VALUES ($1, $2, 'cantiere', $3, $4, 'Creata dal registro delle commesse')`, [
          codice,
          nome,
          c.codice,
          c.indirizzo,
        ])
      );
      nuove++;
    }
    if (nuove) await reg(t, req, 'crea', 'ubicazione', null, `${nuove} cantieri dal registro delle commesse`);
    return { nuove, commesse: senza.length };
  });
  res.json({ ok: true, ...esito });
});

// ----------------------------------------------------------------------------- articoli
router.get('/api/articoli', async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  const p: unknown[] = [];
  const vis = visibili(res);
  if (vis) p.push(vis);
  let sql = `SELECT a.*, COALESCE((SELECT SUM(quantita) FROM giacenze g WHERE g.articolo_id = a.id ${vis ? 'AND g.ubicazione_id = ANY($1)' : ''}), 0) AS totale FROM articoli a WHERE 1=1 `;
  if (req.query.tutti !== '1') sql += 'AND a.attivo = 1 ';
  if (q) {
    p.push(like(q));
    const n = `$${p.length}`;
    sql += `AND (a.descrizione ILIKE ${n} OR a.codice ILIKE ${n} OR a.codice_esterno ILIKE ${n} OR a.categoria ILIKE ${n}) `;
  }
  const d = await db();
  const articoli = await d.q<Record<string, unknown> & { id: number }>(sql + 'ORDER BY a.descrizione LIMIT 500', p);
  // ?dove=1: per ogni articolo, in quali ubicazioni c'è e quanto (archivio condiviso: tutti i magazzini e
  // i cantieri, anche delle altre commesse). Prima il deposito, poi dove ce n'è di più.
  if (req.query.dove === '1' && articoli.length) {
    const righe = await d.q<{ articolo_id: number; ubicazione_id: number; nome: string; tipo: string; commessa: string | null; quantita: number }>(
      `SELECT g.articolo_id, u.id AS ubicazione_id, u.nome, u.tipo, u.commessa, g.quantita
       FROM giacenze g JOIN ubicazioni u ON u.id = g.ubicazione_id
       WHERE g.articolo_id = ANY($1) AND g.quantita > 0.000001 ${vis ? 'AND u.id = ANY($2)' : ''}
       ORDER BY (u.tipo = 'deposito') DESC, g.quantita DESC, u.nome`,
      vis ? [articoli.map((x) => x.id), vis] : [articoli.map((x) => x.id)]
    );
    const per = new Map<number, unknown[]>();
    for (const r of righe) {
      const { articolo_id, ...resto } = r;
      if (!per.has(articolo_id)) per.set(articolo_id, []);
      per.get(articolo_id)!.push(resto);
    }
    for (const x of articoli) (x as Record<string, unknown>).dove = per.get(x.id) || [];
  }
  res.json(articoli);
});

function datiArticolo(b: unknown) {
  const d = corpo(b);
  const descrizione = testo(d, 'descrizione', true, 200)!;
  return {
    descrizione,
    descrizione_norm: normalizza(descrizione),
    um: testo(d, 'um', false, 10) || 'pz',
    codice_esterno: normalizzaCodice(d.codice_esterno) || null,
    categoria: testo(d, 'categoria', false, 60),
    fornitore: testo(d, 'fornitore', false, 120),
    scorta_minima: numero(d, 'scorta_minima'),
    note: testo(d, 'note', false, 500),
    attivo: attivoDa(d.attivo),
  };
}

router.post('/api/articoli', async (req: Request, res: Response) => {
  const a = datiArticolo(req.body);
  const d = await db();
  const riga = await d.tx(async (t) => {
    const r = await inserisciConCodice(t, 'articoli', 'MAG', (codice) =>
      t.uno(
        `INSERT INTO articoli (codice, codice_esterno, descrizione, descrizione_norm, um, categoria, fornitore, scorta_minima, note, attivo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [codice, a.codice_esterno, a.descrizione, a.descrizione_norm, a.um, a.categoria, a.fornitore, a.scorta_minima, a.note, a.attivo]
      )
    );
    await reg(t, req, 'crea', 'articolo', r!.id, a.descrizione);
    return r;
  });
  res.status(201).json(riga);
});

router.put('/api/articoli/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'articoli', id);
  const a = datiArticolo(req.body);
  const riga = await d.tx(async (t) => {
    const r = await t.uno(
      `UPDATE articoli SET codice_esterno=$2, descrizione=$3, descrizione_norm=$4, um=$5, categoria=$6, fornitore=$7,
         scorta_minima=$8, note=$9, attivo=$10 WHERE id=$1 RETURNING *`,
      [id, a.codice_esterno, a.descrizione, a.descrizione_norm, a.um, a.categoria, a.fornitore, a.scorta_minima, a.note, a.attivo]
    );
    await reg(t, req, 'modifica', 'articolo', id, a.descrizione);
    return r;
  });
  res.json(riga);
});

router.delete('/api/articoli/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'articoli', id);
  if (await d.uno('SELECT 1 FROM movimenti WHERE articolo_id = $1 LIMIT 1', [id])) {
    await d.tx(async (t) => {
      await t.esegui('UPDATE articoli SET attivo = 0 WHERE id = $1', [id]);
      await reg(t, req, 'disattiva', 'articolo', id);
    });
    return res.json({ ok: true, disattivato: true, messaggio: 'Articolo con movimenti: disattivato' });
  }
  await d.tx(async (t) => {
    await t.esegui('DELETE FROM articoli WHERE id = $1', [id]);
    await reg(t, req, 'elimina', 'articolo', id);
  });
  res.json({ ok: true });
});

router.get('/api/articoli/:id', async (req: Request, res: Response) => {
  res.json(await dettaglioArticolo(await db(), idParam(req), visibili(res)));
});

function periodo(req: Request): { giorni: number; ubi: number | null } {
  const g = Number(req.query.giorni ?? 30);
  if (!Number.isFinite(g)) throw new ApiError('giorni non valido');
  const ubi = Number(req.query.ubicazione_id);
  return { giorni: Math.max(1, Math.min(Math.trunc(g), 730)), ubi: Number.isInteger(ubi) && ubi > 0 ? ubi : null };
}

router.get('/api/articoli/:id/andamento', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'articoli', id);
  res.json(await andamentoArticolo(d, id, periodo(req).giorni));
});

// ----------------------------------------------------------------------------- giacenze e movimenti
router.get('/api/giacenze', async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  const ubi = Number(req.query.ubicazione_id);
  const p: unknown[] = [];
  let sql = `SELECT g.articolo_id, g.ubicazione_id, g.quantita, g.ultimo_movimento, a.codice, a.descrizione, a.um,
               a.categoria, a.scorta_minima, u.nome AS ubicazione, u.tipo AS ubicazione_tipo
             FROM giacenze g JOIN articoli a ON a.id = g.articolo_id JOIN ubicazioni u ON u.id = g.ubicazione_id
             WHERE g.quantita <> 0 `;
  if (q) {
    p.push(like(q));
    sql += `AND (a.descrizione ILIKE $${p.length} OR a.codice ILIKE $${p.length} OR u.nome ILIKE $${p.length}) `;
  }
  if (Number.isInteger(ubi) && ubi > 0) {
    p.push(ubi);
    sql += `AND g.ubicazione_id = $${p.length} `;
  }
  const vis = visibili(res);
  if (vis) {
    p.push(vis);
    sql += `AND g.ubicazione_id = ANY($${p.length}) `;
  }
  res.json(await (await db()).q(sql + 'ORDER BY a.descrizione, u.nome LIMIT 1000', p));
});

router.get('/api/movimenti', async (req: Request, res: Response) => {
  const p: unknown[] = [];
  let sql = `${SQL_MOV} WHERE 1=1 `;
  for (const [campo, col] of [['articolo_id', 'm.articolo_id'], ['tipo', 'm.tipo'], ['origine', 'm.origine'], ['utente', 'm.utente'], ['data', 'm.data']] as const) {
    const v = String(req.query[campo] ?? '').trim();
    if (v) {
      p.push(campo === 'articolo_id' ? Number(v) || 0 : v);
      sql += `AND ${col} = $${p.length} `;
    }
  }
  const ubi = Number(req.query.ubicazione_id);
  if (Number.isInteger(ubi) && ubi > 0) {
    p.push(ubi);
    sql += `AND (m.da_ubicazione_id = $${p.length} OR m.a_ubicazione_id = $${p.length}) `;
  }
  const q = String(req.query.q ?? '').trim();
  if (q) {
    p.push(like(q));
    sql += `AND (a.descrizione ILIKE $${p.length} OR m.riferimento ILIKE $${p.length} OR m.fornitore ILIKE $${p.length} OR m.utente ILIKE $${p.length}) `;
  }
  const vis = visibili(res);
  if (vis) {
    p.push(vis);
    sql += `AND (m.da_ubicazione_id = ANY($${p.length}) OR m.a_ubicazione_id = ANY($${p.length})) `;
  }
  p.push(Math.min(Number(req.query.limite) || 200, 2000));
  res.json(await (await db()).q(sql + `ORDER BY m.id DESC LIMIT $${p.length}`, p));
});

async function giacenza(d: Db, art: number, ubi: number): Promise<number> {
  return Number((await d.valore('SELECT quantita FROM giacenze WHERE articolo_id = $1 AND ubicazione_id = $2', [art, ubi])) || 0);
}

router.post('/api/movimenti', async (req: Request, res: Response) => {
  const b = corpo(req.body);
  const d = await db();
  const tipo = scelta(b, 'tipo', TIPI_MOVIMENTO);
  const art = (await esiste(d, 'articoli', intero(b, 'articolo_id', true)))!;
  let da = await esiste(d, 'ubicazioni', intero(b, 'da_ubicazione_id'));
  let a = await esiste(d, 'ubicazioni', intero(b, 'a_ubicazione_id'));
  // account limitato: partenza e arrivo solo nei suoi cantieri (niente prelievi dal deposito)
  controllaUbicazione(res, da);
  controllaUbicazione(res, a);
  const origine = scelta(b, 'origine', ['manuale', 'scansione'] as const, 'manuale');
  let qta: number;
  if (tipo === 'carico') {
    qta = numero(b, 'quantita', true, true)!;
    da = null;
    if (!a) throw new ApiError("Il carico vuole un'ubicazione di arrivo");
  } else if (tipo === 'scarico') {
    qta = numero(b, 'quantita', true, true)!;
    a = null;
    if (!da) throw new ApiError("Lo scarico vuole un'ubicazione di partenza");
  } else if (tipo === 'trasferimento') {
    qta = numero(b, 'quantita', true, true)!;
    if (!da || !a || da === a) throw new ApiError('Il trasferimento vuole partenza e arrivo diversi');
  } else if (tipo === 'rettifica') {
    // quantità con segno: +5 aggiunge, -5 toglie, nell'ubicazione indicata
    const q = numero(b, 'quantita', true)!;
    const ubi = a || da;
    if (!ubi || q === 0) throw new ApiError("La rettifica vuole un'ubicazione e una quantità diversa da zero");
    [da, a] = q > 0 ? [null, ubi] : [ubi, null];
    qta = Math.abs(q);
  } else {
    // inventario: la quantità è il conteggio reale, il movimento è la differenza
    const conteggio = numero(b, 'quantita', true)!;
    const ubi = a || da;
    if (!ubi || conteggio < 0) throw new ApiError("L'inventario vuole un'ubicazione e un conteggio");
    const delta = conteggio - (await giacenza(d, art, ubi));
    if (Math.abs(delta) < 1e-9) return res.json({ ok: true, invariato: true, messaggio: 'Giacenza già uguale al conteggio' });
    [da, a] = delta > 0 ? [null, ubi] : [ubi, null];
    qta = Math.abs(delta);
  }
  if ((tipo === 'scarico' || tipo === 'trasferimento') && !b.forza) {
    const disponibile = await giacenza(d, art, da!);
    if (qta > disponibile + 1e-9) {
      const um = (await d.valore<string>('SELECT um FROM articoli WHERE id = $1', [art])) || '';
      const dove = await d.valore<string>('SELECT nome FROM ubicazioni WHERE id = $1', [da]);
      // "insufficiente" è la parola che la pagina riconosce per proporre "Registrare comunque?": non cambiarla
      throw new ApiError(`Giacenza insufficiente in ${dove}: disponibili ${fmt(disponibile)} ${um}`.trimEnd() + `, richiesti ${fmt(qta)}.`);
    }
  }
  const id = await d.tx(async (t) => {
    const r = await t.uno<{ id: number }>(
      `INSERT INTO movimenti (data, tipo, articolo_id, quantita, da_ubicazione_id, a_ubicazione_id, riferimento, fornitore, origine, utente, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [testo(b, 'data', false, 10), tipo, art, qta, da, a, testo(b, 'riferimento', false, 120), testo(b, 'fornitore', false, 120), origine, chi(req), testo(b, 'note', false, 500)]
    );
    const nomi = new Map((await t.q<{ id: number; nome: string }>('SELECT id, nome FROM ubicazioni WHERE id = ANY($1)', [[da || 0, a || 0]])).map((u) => [u.id, u.nome]));
    await reg(t, req, 'movimento', 'articolo', art, `${tipo} ${fmt(qta)} ` + [da ? `da ${nomi.get(da)}` : '', a ? `a ${nomi.get(a)}` : ''].filter(Boolean).join(' '));
    return r!.id;
  });
  res.status(201).json({ ok: true, id, ...(await dettaglioArticolo(d, art)) });
});

const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * Prelievo del materiale usato: più articoli in una volta da un'ubicazione, scelti dal selettore della
 * vista Prelievo. Ogni riga è uno scarico con lo stesso riferimento e l'account di chi preleva.
 */
router.post('/api/prelievi', async (req: Request, res: Response) => {
  const b = corpo(req.body);
  const d = await db();
  const ubi = (await esiste(d, 'ubicazioni', intero(b, 'ubicazione_id', true)))!;
  controllaUbicazione(res, ubi);
  // Prelievi salvati sul telefono senza rete (20/11/2026): "chiave" unica del prelievo (se il segnale cade
  // mentre il server risponde, il telefono lo rimanda: già registrato = nessun doppione) e "quando" fatto.
  const chiave = typeof b.chiave === 'string' && /^[0-9a-f-]{36}$/i.test(b.chiave) ? b.chiave.toLowerCase() : null;
  const giaRegistrato = async () => {
    if (!chiave) return null;
    const mov = await d.q(
      `SELECT m.*, a.codice, a.descrizione, a.um, ud.nome AS da_nome FROM movimenti m JOIN articoli a ON a.id = m.articolo_id
       LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id WHERE m.chiave_riga LIKE $1 ORDER BY m.id`,
      [`prelievo:${chiave}:%`]
    );
    if (!mov.length) return null;
    return { ok: true, gia_registrato: true, riferimento: mov[0].riferimento, utente: mov[0].utente, ubicazione: mov[0].da_nome, movimenti: mov, forzati: 0 };
  };
  const gia = await giaRegistrato();
  if (gia) return res.json(gia);
  let quando: Date | null = null;
  if (b.quando !== undefined && b.quando !== null && b.quando !== '') {
    quando = new Date(String(b.quando));
    const ora = Date.now();
    if (!Number.isFinite(quando.getTime()) || quando.getTime() > ora + 5 * 60_000 || quando.getTime() < ora - 7 * 86_400_000) {
      throw new ApiError('Ora del prelievo non valida: deve essere degli ultimi 7 giorni');
    }
  }
  const righeIn = b.righe;
  if (!Array.isArray(righeIn) || !righeIn.length) throw new ApiError("Il prelievo vuole almeno un articolo (campo 'righe')");
  if (righeIn.length > PRELIEVO_MAX_RIGHE) throw new ApiError(`Troppi articoli in un prelievo (massimo ${PRELIEVO_MAX_RIGHE})`);
  const origine = scelta(b, 'origine', ['manuale', 'scansione'] as const, 'manuale');
  const note = testo(b, 'note', false, 500);
  // una riga per articolo: due righe dello stesso articolo si sommano
  const richieste = new Map<number, number>();
  for (const r of righeIn) {
    if (!r || typeof r !== 'object') throw new ApiError("Ogni riga del prelievo è {articolo_id, quantita}");
    const riga = r as Record<string, unknown>;
    const art = (await esiste(d, 'articoli', intero(riga, 'articolo_id', true)))!;
    richieste.set(art, (richieste.get(art) || 0) + numero(riga, 'quantita', true, true)!);
  }
  const nomeUbi = (await d.valore<string>('SELECT nome FROM ubicazioni WHERE id = $1', [ubi]))!;
  const insufficienti: Array<Record<string, unknown>> = [];
  for (const [art, qta] of richieste) {
    const disponibile = await giacenza(d, art, ubi);
    if (qta > disponibile + 1e-9) {
      const a = await d.uno<{ codice: string; descrizione: string; um: string }>('SELECT codice, descrizione, um FROM articoli WHERE id = $1', [art]);
      insufficienti.push({ articolo_id: art, codice: a!.codice, descrizione: a!.descrizione, um: a!.um, disponibile, richiesta: qta });
    }
  }
  if (insufficienti.length && !b.forza) {
    const elenco = insufficienti
      .map((i) => `${i.descrizione}: disponibili ${fmt(i.disponibile as number)} ${i.um || ''}`.trimEnd() + `, richiesti ${fmt(i.richiesta as number)}`)
      .join('; ');
    throw new ApiError(`Giacenza insufficiente in ${nomeUbi}: ${elenco}.`, 400, { insufficienti });
  }
  const adesso = quando || new Date();
  const ora = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' }).format(adesso);
  const riferimento = testo(b, 'riferimento', false, 120) || `Prelievo del ${ora}${quando ? ' (salvato senza rete)' : ''}`;
  let ids: number[];
  try {
    ids = await d.tx(async (t) => {
      const out: number[] = [];
      for (const [art, qta] of richieste) {
        const r = await t.uno<{ id: number }>(
          `INSERT INTO movimenti (ts, data, tipo, articolo_id, quantita, da_ubicazione_id, riferimento, origine, utente, note, chiave_riga)
           VALUES ($1, $2, 'scarico', $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [adesso.toISOString(), oggiRoma(adesso), art, qta, ubi, riferimento, origine, chi(req), note, chiave ? `prelievo:${chiave}:${art}` : null]
        );
        out.push(r!.id);
        await reg(t, req, 'movimento', 'articolo', art, `scarico ${fmt(qta)} da ${nomeUbi} (prelievo${quando ? ', salvato senza rete' : ''})`);
      }
      return out;
    });
  } catch (e) {
    // due invii dello stesso prelievo insieme: il secondo trova la chiave già usata
    const doppio = chiave && (e as { code?: string }).code === '23505' ? await giaRegistrato() : null;
    if (doppio) return res.json(doppio);
    throw e;
  }
  const movimenti = await d.q(
    `SELECT m.*, a.codice, a.descrizione, a.um, ud.nome AS da_nome FROM movimenti m JOIN articoli a ON a.id = m.articolo_id
     LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id WHERE m.id = ANY($1) ORDER BY m.id`,
    [ids]
  );
  res.status(201).json({ ok: true, riferimento, utente: chi(req), ubicazione: nomeUbi, movimenti, forzati: insufficienti.length });
});

router.delete('/api/movimenti/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'movimenti', id);
  await d.tx(async (t) => {
    const m = await t.uno<{ tipo: string; quantita: number; articolo_id: number }>('SELECT tipo, quantita, articolo_id FROM movimenti WHERE id = $1', [id]);
    await t.esegui('DELETE FROM movimenti WHERE id = $1', [id]);
    await reg(t, req, 'elimina_movimento', 'articolo', m!.articolo_id, `${m!.tipo} ${fmt(m!.quantita)} (movimento ${id})`);
  });
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------- mezzi
router.get('/api/mezzi', async (req: Request, res: Response) => {
  const p: unknown[] = [];
  let sql = `SELECT m.*, u.nome AS ubicazione, u.tipo AS ubicazione_tipo, u.commessa AS ubicazione_commessa,
               (SELECT COUNT(*) FROM scadenze_mezzi s WHERE s.mezzo_id = m.id AND s.fatta_il IS NULL AND (
                  (s.data_scadenza IS NOT NULL AND s.data_scadenza < ${OGGI} + ${GIORNI_AVVISO + 1}) OR
                  (s.ore_scadenza IS NOT NULL AND m.ore_motore IS NOT NULL AND s.ore_scadenza - m.ore_motore <= ${ORE_AVVISO}))) AS scadenze_vicine,
               (SELECT COUNT(*) FROM scadenze_mezzi s WHERE s.mezzo_id = m.id AND s.fatta_il IS NULL AND (
                  (s.data_scadenza IS NOT NULL AND s.data_scadenza < ${OGGI}) OR
                  (s.ore_scadenza IS NOT NULL AND m.ore_motore IS NOT NULL AND s.ore_scadenza <= m.ore_motore))) AS scadenze_passate,
               (SELECT id FROM foto_mezzi f WHERE f.mezzo_id = m.id ORDER BY f.principale DESC, f.id DESC LIMIT 1) AS foto_id,
               (SELECT COUNT(*) FROM foto_mezzi f WHERE f.mezzo_id = m.id) AS n_foto
             FROM mezzi m LEFT JOIN ubicazioni u ON u.id = m.ubicazione_id WHERE 1=1 `;
  if (req.query.tutti !== '1') sql += 'AND m.attivo = 1 ';
  const vis = visibili(res);
  if (vis) {
    p.push(vis);
    sql += `AND m.ubicazione_id = ANY($${p.length}) `;
  }
  const q = String(req.query.q ?? '').trim();
  if (q) {
    p.push(like(q));
    const n = `$${p.length}`;
    sql += `AND (m.tipo_mezzo ILIKE ${n} OR m.marca ILIKE ${n} OR m.modello ILIKE ${n} OR m.targa ILIKE ${n} OR m.matricola ILIKE ${n} OR m.codice ILIKE ${n} OR m.ditta ILIKE ${n}) `;
  }
  for (const campo of ['stato', 'proprieta'] as const) {
    const v = String(req.query[campo] ?? '').trim();
    if (v) {
      p.push(v);
      sql += `AND m.${campo} = $${p.length} `;
    }
  }
  res.json(await (await db()).q(sql + 'ORDER BY m.tipo_mezzo, m.marca LIMIT 500', p));
});

function datiMezzo(b: unknown) {
  const d = corpo(b);
  return {
    tipo_mezzo: testo(d, 'tipo_mezzo', true, 80)!,
    marca: testo(d, 'marca', false, 60),
    modello: testo(d, 'modello', false, 60),
    targa: normalizzaCodice(d.targa) || null,
    matricola: testo(d, 'matricola', false, 60),
    proprieta: scelta(d, 'proprieta', ['proprio', 'nolo'] as const, 'proprio'),
    ditta: testo(d, 'ditta', false, 120),
    piva: testo(d, 'piva', false, 16),
    nolo_dal: testo(d, 'nolo_dal', false, 10),
    nolo_al: testo(d, 'nolo_al', false, 10),
    note: testo(d, 'note', false, 500),
    attivo: attivoDa(d.attivo),
  };
}

router.post('/api/mezzi', async (req: Request, res: Response) => {
  const b = corpo(req.body);
  const m = datiMezzo(b);
  const d = await db();
  const stato = scelta(b, 'stato', STATI_MEZZO, 'disponibile');
  const ubi = await esiste(d, 'ubicazioni', intero(b, 'ubicazione_id'));
  const id = await d.tx(async (t) => {
    const r = await inserisciConCodice(t, 'mezzi', 'MEZ', (codice) =>
      t.uno<{ id: number }>(
        `INSERT INTO mezzi (codice, tipo_mezzo, marca, modello, targa, matricola, proprieta, ditta, piva, nolo_dal, nolo_al, stato, ubicazione_id, note, attivo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
        [codice, m.tipo_mezzo, m.marca, m.modello, m.targa, m.matricola, m.proprieta, m.ditta, m.piva, m.nolo_dal, m.nolo_al, stato, ubi, m.note, m.attivo]
      )
    );
    if (ubi) {
      await t.esegui('INSERT INTO movimenti_mezzi (mezzo_id, a_ubicazione_id, stato, utente, note) VALUES ($1, $2, $3, $4, $5)', [
        r!.id,
        ubi,
        stato,
        chi(req),
        'Registrazione in anagrafica',
      ]);
    }
    await reg(t, req, 'crea', 'mezzo', r!.id, m.tipo_mezzo);
    return r!.id;
  });
  res.status(201).json(await dettaglioMezzo(d, id));
});

router.put('/api/mezzi/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'mezzi', id);
  const m = datiMezzo(req.body);
  await d.tx(async (t) => {
    await t.esegui(
      `UPDATE mezzi SET tipo_mezzo=$2, marca=$3, modello=$4, targa=$5, matricola=$6, proprieta=$7, ditta=$8, piva=$9,
         nolo_dal=$10, nolo_al=$11, note=$12, attivo=$13 WHERE id=$1`,
      [id, m.tipo_mezzo, m.marca, m.modello, m.targa, m.matricola, m.proprieta, m.ditta, m.piva, m.nolo_dal, m.nolo_al, m.note, m.attivo]
    );
    await reg(t, req, 'modifica', 'mezzo', id, m.tipo_mezzo);
  });
  res.json(await dettaglioMezzo(d, id));
});

router.post('/api/mezzi/:id/sposta', async (req: Request, res: Response) => {
  const id = idParam(req);
  const b = corpo(req.body);
  const d = await db();
  await esiste(d, 'mezzi', id);
  const m = (await d.uno<{ ubicazione_id: number | null; stato: (typeof STATI_MEZZO)[number]; assegnato_a: string | null }>(
    'SELECT ubicazione_id, stato, assegnato_a FROM mezzi WHERE id = $1',
    [id]
  ))!;
  const a = await esiste(d, 'ubicazioni', intero(b, 'a_ubicazione_id'));
  // account limitato: solo i mezzi dei suoi cantieri, e solo verso i suoi cantieri
  await controllaMezzo(d, res, id);
  controllaUbicazione(res, a);
  const stato = scelta(b, 'stato', STATI_MEZZO, m.stato);
  // "In uso da": chi ha il mezzo. Si azzera quando il mezzo non è più in uso.
  let assegnato = 'assegnato_a' in b ? testo(b, 'assegnato_a', false, 80) : m.assegnato_a;
  if (stato !== 'in_uso') assegnato = null;
  if (a === null && stato === m.stato && assegnato === m.assegnato_a) throw new ApiError('Indicare una nuova ubicazione, un nuovo stato o chi lo usa');
  const nuova = a !== null ? a : m.ubicazione_id;
  let nota = testo(b, 'note', false, 500);
  if (assegnato && assegnato !== m.assegnato_a) nota = `in uso da ${assegnato}` + (nota ? ` · ${nota}` : '');
  await d.tx(async (t) => {
    await t.esegui('UPDATE mezzi SET ubicazione_id = $2, stato = $3, assegnato_a = $4 WHERE id = $1', [id, nuova, stato, assegnato]);
    await t.esegui(
      'INSERT INTO movimenti_mezzi (mezzo_id, da_ubicazione_id, a_ubicazione_id, stato, origine, utente, note) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, m.ubicazione_id, nuova, stato, scelta(b, 'origine', ['manuale', 'scansione'] as const, 'manuale'), chi(req), nota]
    );
    const nomeUbi = nuova ? await t.valore<string>('SELECT nome FROM ubicazioni WHERE id = $1', [nuova]) : null;
    await reg(t, req, 'sposta', 'mezzo', id, stato + (nomeUbi ? ` a ${nomeUbi}` : '') + (assegnato ? `, in uso da ${assegnato}` : ''));
  });
  res.json(await dettaglioMezzo(d, id));
});

router.get('/api/mezzi/:id', async (req: Request, res: Response) => {
  res.json(await dettaglioMezzo(await db(), idParam(req)));
});

router.delete('/api/mezzi/:id', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'mezzi', id);
  await d.tx(async (t) => {
    await t.esegui('DELETE FROM movimenti_mezzi WHERE mezzo_id = $1', [id]);
    await t.esegui('DELETE FROM foto_mezzi WHERE mezzo_id = $1', [id]);
    await t.esegui('DELETE FROM mezzi WHERE id = $1', [id]);
    await reg(t, req, 'elimina', 'mezzo', id);
  });
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------- foto dei mezzi
// La pagina riduce ogni foto (1600 px, JPEG) e ne fa la miniatura (320 px) prima di mandarla, una foto per
// richiesta: su Vercel una richiesta non può superare 4,5 MB e il server non ha librerie per le immagini.
router.get('/api/mezzi/:id/foto', async (req: Request, res: Response) => {
  const id = idParam(req);
  const d = await db();
  await esiste(d, 'mezzi', id);
  await controllaMezzo(d, res, id);
  res.json(await fotoMezzo(d, id));
});

function jpeg(b64: unknown, massimo: number, cosa: string): Buffer {
  const s = String(b64 ?? '').replace(/^data:image\/jpeg;base64,/, '');
  if (!s || !/^[A-Za-z0-9+/=]+$/.test(s)) throw new ApiError(`${cosa}: dati non validi`);
  const buf = Buffer.from(s, 'base64');
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new ApiError(`${cosa}: non è un'immagine JPEG`);
  if (buf.length > massimo) throw new ApiError(`${cosa}: troppo grande (massimo ${Math.round(massimo / 1000)} kB)`);
  return buf;
}

router.post('/api/mezzi/:id/foto', async (req: Request, res: Response) => {
  const id = idParam(req);
  const b = corpo(req.body);
  const d = await db();
  await esiste(d, 'mezzi', id);
  const dati = jpeg(b.dati, FOTO_MAX_BYTE, 'Foto');
  const mini = jpeg(b.miniatura, MINI_MAX_BYTE, 'Miniatura');
  const nota = String(b.nota ?? '').trim().slice(0, 200) || null;
  const nome = path.basename(String(b.nome ?? 'foto.jpg')).slice(0, 120);
  const larghezza = Math.max(0, Math.trunc(Number(b.larghezza) || 0));
  const altezza = Math.max(0, Math.trunc(Number(b.altezza) || 0));
  const fid = await d.tx(async (t) => {
    const haPrincipale = await t.uno('SELECT 1 FROM foto_mezzi WHERE mezzo_id = $1 AND principale = 1', [id]);
    const r = await t.uno<{ id: number }>(
      `INSERT INTO foto_mezzi (mezzo_id, dati, miniatura, nome_originale, larghezza, altezza, byte, principale, nota, utente)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [id, dati, mini, nome, larghezza, altezza, dati.length, haPrincipale ? 0 : 1, nota, chi(req)]
    );
    await reg(t, req, 'foto', 'mezzo', id, '1 foto caricata');
    return r!.id;
  });
  res.status(201).json({ ok: true, salvate: [fid], errori: [], foto: await fotoMezzo(d, id) });
});

router.get('/api/mezzi/:id/foto/:fid', async (req: Request, res: Response) => {
  const id = idParam(req);
  const fid = idParam(req, 'fid');
  const mini = req.query.dim === 'min';
  await controllaMezzo(await db(), res, id);
  const r = await (await db()).uno<{ img: Buffer }>(`SELECT ${mini ? 'miniatura' : 'dati'} AS img FROM foto_mezzi WHERE id = $1 AND mezzo_id = $2`, [fid, id]);
  if (!r) throw new ApiError('Foto non trovata', 404);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type('image/jpeg').send(Buffer.from(r.img));
});

router.post('/api/mezzi/:id/foto/:fid/principale', async (req: Request, res: Response) => {
  const id = idParam(req);
  const fid = idParam(req, 'fid');
  const d = await db();
  if (!(await d.uno('SELECT 1 FROM foto_mezzi WHERE id = $1 AND mezzo_id = $2', [fid, id]))) throw new ApiError('Foto non trovata', 404);
  await d.esegui('UPDATE foto_mezzi SET principale = CASE WHEN id = $1 THEN 1 ELSE 0 END WHERE mezzo_id = $2', [fid, id]);
  res.json({ ok: true, foto: await fotoMezzo(d, id) });
});

router.delete('/api/mezzi/:id/foto/:fid', async (req: Request, res: Response) => {
  const id = idParam(req);
  const fid = idParam(req, 'fid');
  const d = await db();
  const r = await d.uno<{ principale: number; nome_originale: string }>('SELECT principale, nome_originale FROM foto_mezzi WHERE id = $1 AND mezzo_id = $2', [fid, id]);
  if (!r) throw new ApiError('Foto non trovata', 404);
  await d.tx(async (t) => {
    await t.esegui('DELETE FROM foto_mezzi WHERE id = $1', [fid]);
    if (r.principale) await t.esegui('UPDATE foto_mezzi SET principale = 1 WHERE id = (SELECT MAX(id) FROM foto_mezzi WHERE mezzo_id = $1)', [id]);
    await reg(t, req, 'elimina_foto', 'mezzo', id, r.nome_originale || `foto ${fid}`);
  });
  res.json({ ok: true, foto: await fotoMezzo(d, id) });
});

// ----------------------------------------------------------------------------- importazioni (dal DDT)
// Nel cloud il DDT carica il magazzino nel momento in cui si salva: qui si vede cosa è entrato, e un
// amministratore può ricaricare nel magazzino tutti i DDT salvati o importare a mano un export JSON.
router.get('/api/importazioni', async (_req: Request, res: Response) => {
  const d = await db();
  res.json({
    cloud: true,
    ddt_dir: 'DDT salvati nel programma',
    ddt_dir_ok: true,
    mezzi_dir: '',
    mezzi_dir_ok: false,
    intervallo_sec: 0,
    commesse: (await d.q<{ commessa: string }>('SELECT DISTINCT commessa FROM ddt_export ORDER BY commessa')).map((r) => r.commessa),
    storico: await d.q('SELECT * FROM importazioni ORDER BY id DESC LIMIT 100'),
  });
});

router.get('/api/importazioni/stato', async (_req: Request, res: Response) => {
  const d = await db();
  const ultime = new Map(
    (
      await d.q<{ chiave: string; ts: Date; righe: number; nuove: number; esito: string; dettaglio: string | null }>(
        `SELECT DISTINCT ON (chiave) chiave, ts, righe, nuove, esito, dettaglio FROM importazioni WHERE sorgente = 'ddt' ORDER BY chiave, id DESC`
      )
    ).map((r) => [r.chiave, r])
  );
  const perCommessa = new Map<string, { commessa: string; file: string; modificato: Date | null; export: unknown[]; errore: null; ultima_lettura: Date | null }>();
  for (const e of await d.q<{ commessa: string; nome: string; salvato_il: Date; righe: number }>(
    `SELECT commessa, nome, salvato_il, COALESCE(jsonb_array_length(dati->'sheets'->0->'rows'), 0) AS righe FROM ddt_export ORDER BY commessa, salvato_il DESC`
  )) {
    const voce = perCommessa.get(e.commessa) || { commessa: e.commessa, file: '', modificato: null, export: [], errore: null, ultima_lettura: null };
    const ult = ultime.get(`${e.commessa}/${e.nome}`);
    voce.modificato = voce.modificato || e.salvato_il;
    if (ult && (!voce.ultima_lettura || ult.ts > voce.ultima_lettura)) voce.ultima_lettura = ult.ts;
    voce.export.push({
      export: e.nome,
      salvato_il: e.salvato_il,
      righe_registro: e.righe,
      stato: !ult ? 'da_leggere' : ult.esito !== 'ok' ? 'errore' : 'letto',
      importato_il: ult?.ts || null,
      righe: ult?.righe || 0,
      nuove: ult?.nuove || 0,
      dettaglio: ult?.dettaglio || null,
    });
    perCommessa.set(e.commessa, voce);
  }
  res.json({
    ciclo: { attivo: false, cloud: true, in_corso: null, intervallo_sec: 0, ultimo_fine: null, prossimo: null },
    ddt: [...perCommessa.values()],
    mezzi: { pratiche: 0, importate: 0, da_leggere: 0, errori: 0, voci: [] },
    per_giorno: await importazioniPerGiorno(d, 14),
    errori: await d.q("SELECT ts, sorgente, chiave, dettaglio FROM importazioni WHERE esito <> 'ok' ORDER BY id DESC LIMIT 10"),
  });
});

/** Ricarica nel magazzino i carichi di tutti i DDT salvati (o di una commessa): idempotente. */
router.post('/api/importazioni/ddt', async (req: Request, res: Response) => {
  const d = await db();
  const commessa = String(req.body?.commessa ?? '').trim();
  const exports = await d.q<{ commessa: string; nome: string; dati: unknown; utente: string | null }>(
    `SELECT commessa, nome, dati, utente FROM ddt_export ${commessa ? 'WHERE commessa = $1' : ''} ORDER BY salvato_il`,
    commessa ? [commessa] : []
  );
  const esiti = [];
  for (const e of exports) {
    const righe = estraiConsegne(e.dati, e.commessa, e.nome);
    const r = await d.tx((t) => caricaRighe(t, righe, e.commessa, e.nome, e.utente || chi(req)));
    esiti.push({ export: e.nome, commessa: e.commessa, ...r });
  }
  await reg(d, req, 'importazione', 'ddt', null, `ricaricati ${esiti.length} DDT salvati`);
  res.json({ ok: true, esiti, totale: esiti.length });
});

router.post('/api/importazioni/mezzi', (_req: Request, res: Response) => {
  res.status(404).json({ errore: 'Nella versione cloud i mezzi a nolo si registrano dalla vista Mezzi (VFP Transfer non è collegato)' });
});

/** Un export JSON del Lettore DDT caricato a mano: entra come un DDT salvato nella commessa indicata. */
router.post('/api/importazioni/upload', async (req: Request, res: Response) => {
  const b = corpo(req.body);
  const commessa = String(b.commessa ?? '').trim();
  const d = await db();
  if (!commessa || !(await d.uno('SELECT 1 FROM commesse WHERE codice = $1', [commessa]))) throw new ApiError('Indica una commessa del registro');
  const parsed = b.dati;
  // Nome dell'export = chiave in archivio e dei carichi: quello corto di servizi/nomiExport (mai oltre
  // 10 caratteri), lo stesso che darebbe il Lettore DDT allo stesso file. `nomeDiPrima` è la regola in
  // uso fino al 14/12/2026 (fino a 120 caratteri): se quel file è già stato caricato con il nome lungo
  // si aggiorna quella riga, così i suoi carichi si sostituiscono invece di raddoppiare.
  const nomeDiPrima = path.basename(String(b.nome || 'export.json')).replace(/[^\w .()-]/g, '_').slice(0, 120) || 'export.json';
  const nomeCorto = `${nomeExportSicuro(String(b.nome || '')) ?? 'export'}.json`;
  if (!estraiConsegne(parsed, commessa, nomeCorto).length) throw new ApiError("Il file non è un export DDT del Lettore DDT: manca un foglio con N°DDT e Fornitore/Cedente");
  let nome = nomeCorto;
  const esito = await d.tx(async (t) => {
    nome = await chiaveArchivio(t, commessa, [nomeDiPrima], nomeRichiesto(parsed, '').dichiarato, nomeCorto);
    const righe = estraiConsegne(parsed, commessa, nome);
    await t.esegui(
      `INSERT INTO ddt_export (commessa, nome, dati, utente) VALUES ($1, $2, $3, $4)
       ON CONFLICT (commessa, nome) DO UPDATE SET dati = EXCLUDED.dati, salvato_il = now(), utente = EXCLUDED.utente`,
      [commessa, nome, JSON.stringify(parsed), chi(req)]
    );
    const r = await caricaRighe(t, righe, commessa, nome, chi(req));
    await reg(t, req, 'importazione', 'upload', null, `${nome}: ${r.righe} righe`);
    return r;
  });
  res.json({ ok: true, esiti: [{ export: nome, ...esito }] });
});

// ----------------------------------------------------------------------------- statistiche
router.get('/api/statistiche', async (req: Request, res: Response) => {
  const { giorni, ubi } = periodo(req);
  const d = await db();
  res.json({
    giorni,
    ubicazione_id: ubi,
    totali: await totaliPeriodo(d, giorni, ubi),
    per_giorno: await movimentiPerGiorno(d, giorni, ubi),
    flussi: await flussi(d, giorni, ubi),
    ubicazioni: await ubicazioniAttive(d, giorni),
  });
});

// ----------------------------------------------------------------------------- presenze e amministrazione
router.post('/api/presenza', async (req: Request, res: Response) => {
  const u = req.utente!;
  await (await db()).esegui(
    `INSERT INTO presenze (utente, nome, admin, vista, ip, dal, ultimo) VALUES ($1, $2, $3, $4, $5, now(), now())
     ON CONFLICT (utente) DO UPDATE SET nome = EXCLUDED.nome, admin = EXCLUDED.admin, vista = EXCLUDED.vista, ip = EXCLUDED.ip,
       dal = CASE WHEN presenze.ultimo < now() - interval '2 minutes' THEN now() ELSE presenze.dal END, ultimo = now()`,
    [u.username, u.nome, u.ruolo === 'admin', String(req.body?.vista ?? '').slice(0, 40), ipDi(req)]
  );
  res.json({ ok: true });
});

router.get('/api/admin/backup', (_req: Request, res: Response) => {
  res.json({
    cloud: true,
    attivo: true,
    cartella: 'Database Postgres (Neon)',
    ore: 0,
    tenere: 0,
    copie: [],
    messaggio: 'Nella versione cloud i backup li fa il database (Neon: ripristino a un istante passato dal pannello di Neon). Nessuna copia da fare a mano.',
  });
});
router.post('/api/admin/backup', (_req: Request, res: Response) => {
  res.status(400).json({ errore: 'Nella versione cloud i backup li fa il database Postgres: vedi il pannello di Neon (ripristino a un istante passato).' });
});

function dalGiorni(giorni: number): string {
  const base = new Date(`${oggiRoma()}T12:00:00Z`);
  return new Date(base.getTime() - (giorni - 1) * 86400000).toISOString().slice(0, 10);
}

router.get('/api/admin/riepilogo', async (req: Request, res: Response) => {
  const { giorni } = periodo(req);
  const dal = dalGiorni(giorni);
  const d = await db();
  type Riga = { utente: string; carico: number; scarico: number; trasferimento: number; rettifica: number; movimenti: number; scansioni: number; importazioni: number; anagrafiche: number; ultima: string | null };
  const perUtente = new Map<string, Riga>();
  const di = (u: string | null) => {
    const k = u || '?';
    if (!perUtente.has(k)) perUtente.set(k, { utente: k, carico: 0, scarico: 0, trasferimento: 0, rettifica: 0, movimenti: 0, scansioni: 0, importazioni: 0, anagrafiche: 0, ultima: null });
    return perUtente.get(k)!;
  };
  const piuRecente = (a: string | null, b: Date | string) => {
    const s = b instanceof Date ? b.toISOString() : String(b);
    return !a || s > a ? s : a;
  };
  for (const r of await d.q<{ utente: string | null; tipo: string; n: number; ultimo: Date }>(
    `SELECT utente, tipo, COUNT(*) AS n, MAX(ts) AS ultimo FROM movimenti
     WHERE COALESCE(data, ${GIORNO('ts')}::text) >= $1 GROUP BY utente, tipo`,
    [dal]
  )) {
    const u = di(r.utente);
    const k = (r.tipo === 'inventario' ? 'rettifica' : r.tipo) as 'carico' | 'scarico' | 'trasferimento' | 'rettifica';
    u[k] += r.n;
    u.movimenti += r.n;
    u.ultima = piuRecente(u.ultima, r.ultimo);
  }
  for (const r of await d.q<{ utente: string | null; azione: string; n: number; ultimo: Date }>(
    `SELECT utente, azione, COUNT(*) AS n, MAX(ts) AS ultimo FROM attivita
     WHERE programma = 'magazzino' AND ${GIORNO('ts')}::text >= $1 GROUP BY utente, azione`,
    [dal]
  )) {
    const u = di(r.utente);
    if (r.azione === 'scansione') u.scansioni += r.n;
    else if (r.azione === 'importazione') u.importazioni += r.n;
    else if (['crea', 'modifica', 'elimina', 'disattiva', 'sposta'].includes(r.azione)) u.anagrafiche += r.n;
    u.ultima = piuRecente(u.ultima, r.ultimo);
  }
  const utenti = [...perUtente.values()].sort((a, b) => String(b.ultima || '').localeCompare(String(a.ultima || '')));
  const mezziInUso = await d.q(
    `SELECT m.id, m.codice, m.tipo_mezzo, m.marca, m.modello, m.targa, m.assegnato_a, m.stato, u.nome AS ubicazione,
       (SELECT MAX(ts) FROM movimenti_mezzi s WHERE s.mezzo_id = m.id) AS dal,
       (SELECT utente FROM movimenti_mezzi s WHERE s.mezzo_id = m.id ORDER BY s.id DESC LIMIT 1) AS registrato_da
     FROM mezzi m LEFT JOIN ubicazioni u ON u.id = m.ubicazione_id WHERE m.attivo = 1 AND m.stato = 'in_uso'
     ORDER BY (m.assegnato_a IS NULL), m.assegnato_a, m.tipo_mezzo`
  );
  const perGiorno = new Map<string, Record<string, number>>();
  for (const r of await d.q<{ g: string; utente: string; n: number }>(
    `SELECT ${GIORNO('ts')}::text AS g, utente, COUNT(*) AS n FROM attivita WHERE programma = 'magazzino' AND ${GIORNO('ts')}::text >= $1 GROUP BY 1, 2`,
    [dal]
  )) {
    perGiorno.set(r.g, { ...(perGiorno.get(r.g) || {}), [r.utente]: r.n });
  }
  const collegati = await d.q(
    `SELECT utente, nome, admin, vista, ip, dal, ultimo FROM presenze WHERE ultimo > now() - interval '2 minutes' ORDER BY ultimo DESC`
  );
  res.json({
    giorni,
    utenti,
    mezzi_in_uso: mezziInUso,
    collegati,
    attivita_oggi: Number(await d.valore(`SELECT COUNT(*) FROM attivita WHERE programma = 'magazzino' AND ${GIORNO('ts')} = ${OGGI}`)),
    utenti_attivi: utenti.length,
    per_giorno: [...perGiorno.entries()].sort().map(([data, u]) => ({ data, utenti: u })),
  });
});

router.get('/api/admin/attivita', async (req: Request, res: Response) => {
  const { giorni } = periodo(req);
  const p: unknown[] = [dalGiorni(giorni)];
  let sql = `SELECT a.*,
      CASE a.oggetto WHEN 'articolo' THEN (SELECT descrizione FROM articoli x WHERE x.id = a.oggetto_id)
        WHEN 'mezzo' THEN (SELECT tipo_mezzo || ' ' || COALESCE(marca, '') || ' ' || COALESCE(targa, '') FROM mezzi x WHERE x.id = a.oggetto_id)
        WHEN 'ubicazione' THEN (SELECT nome FROM ubicazioni x WHERE x.id = a.oggetto_id) END AS oggetto_nome,
      CASE a.oggetto WHEN 'articolo' THEN (SELECT codice FROM articoli x WHERE x.id = a.oggetto_id)
        WHEN 'mezzo' THEN (SELECT codice FROM mezzi x WHERE x.id = a.oggetto_id)
        WHEN 'ubicazione' THEN (SELECT codice FROM ubicazioni x WHERE x.id = a.oggetto_id) END AS oggetto_codice
    FROM attivita a WHERE a.programma = 'magazzino' AND ${GIORNO('a.ts')}::text >= $1 `;
  for (const campo of ['utente', 'azione', 'oggetto'] as const) {
    const v = String(req.query[campo] ?? '').trim();
    if (v) {
      p.push(v);
      sql += `AND a.${campo} = $${p.length} `;
    }
  }
  const q = String(req.query.q ?? '').trim();
  if (q) {
    p.push(like(q));
    sql += `AND (a.descrizione ILIKE $${p.length} OR a.utente ILIKE $${p.length} OR a.ip ILIKE $${p.length}) `;
  }
  p.push(Math.min(Number(req.query.limite) || 300, 5000));
  res.json(await (await db()).q(sql + `ORDER BY a.id DESC LIMIT $${p.length}`, p));
});

router.get('/api/admin/utenti', async (_req: Request, res: Response) => {
  const d = await db();
  const nomi = new Set<string>();
  for (const r of await d.q<{ u: string }>("SELECT DISTINCT utente AS u FROM attivita WHERE programma = 'magazzino' AND utente IS NOT NULL")) nomi.add(r.u);
  for (const r of await d.q<{ u: string }>('SELECT DISTINCT utente AS u FROM movimenti WHERE utente IS NOT NULL')) nomi.add(r.u);
  res.json([...nomi].sort());
});

// ----------------------------------------------------------------------------- codici ed etichette
router.get('/api/codici/:testo', async (req: Request, res: Response) => {
  const t = String(req.params.testo).replace(/\.svg$/, '');
  try {
    const svg = req.query.formato === 'qr' ? await qrSvg(t) : code128Svg(t);
    res.type('image/svg+xml').send(svg);
  } catch (e) {
    if (e instanceof CodiceError) throw new ApiError(e.message);
    throw e;
  }
});

const escHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

router.get('/api/etichette', async (req: Request, res: Response) => {
  const tipo = String(req.query.tipo || 'articoli');
  if (!['articoli', 'mezzi', 'ubicazioni'].includes(tipo)) throw new ApiError('tipo non valido');
  const ids = String(req.query.ids || '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  const righe = await (await db()).q(
    `SELECT * FROM ${tipo} WHERE attivo = 1 ${ids.length ? 'AND id = ANY($1)' : ''} ORDER BY id`,
    ids.length ? [ids] : []
  );
  const voci = [];
  for (const r of righe) {
    let titolo: string;
    let sotto: string;
    if (tipo === 'articoli') {
      titolo = r.descrizione;
      sotto = `UM: ${r.um}` + (r.categoria ? ` · ${r.categoria}` : '');
    } else if (tipo === 'mezzi') {
      titolo = [r.tipo_mezzo, r.marca, r.modello].filter(Boolean).join(' ');
      sotto = [r.targa ? `Targa ${r.targa}` : '', r.matricola ? `Matr. ${r.matricola}` : ''].filter(Boolean).join(' · ');
    } else {
      titolo = r.nome;
      sotto = r.tipo;
    }
    let code = '';
    try {
      code = code128Svg(r.codice, 40, 1, 4);
    } catch {
      /* codice non stampabile in Code 128: resta il QR */
    }
    voci.push({ codice: r.codice, titolo, sotto, code128: code, qr: await qrSvg(r.codice) });
  }
  const corpoHtml = voci.length
    ? `<div class="foglio">${voci
        .map(
          (v) => `<div class="etichetta"><div class="riga">${v.qr}<div><div class="titolo">${escHtml(v.titolo)}</div><div class="sotto">${escHtml(v.sotto)}</div></div></div>
      <div class="code">${v.code128}</div><div class="marchio">COSEDIL · MAGAZZINO</div></div>`
        )
        .join('')}</div>`
    : '<p class="vuoto">Nessuna voce da stampare.</p>';
  const modello = fs.readFileSync(path.resolve(__dirname, '..', '..', 'web', 'magazzino', 'etichette.html'), 'utf8');
  res.setHeader('Cache-Control', 'no-store');
  res
    .type('html')
    .send(modello.replaceAll('{{TIPO}}', () => escHtml(tipo)).replace('{{N}}', () => String(voci.length)).replace('{{CORPO}}', () => corpoHtml));
});

// ----------------------------------------------------------------------------- errori
// eslint-disable-next-line @typescript-eslint/no-unused-vars
router.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof ApiError) return res.status(err.status).json({ errore: err.message, ...err.extra });
  const m = messaggioDb(err as { code?: string });
  if (m) {
    console.warn(`[magazzino] vincolo del database su ${req.path}: ${err.message}`);
    return res.status(m.status).json({ errore: m.messaggio });
  }
  next(err);
});

export default router;
