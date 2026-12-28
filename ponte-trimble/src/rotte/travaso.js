// "><(((º> sabusabu <º)))><"
// API della pagina Trasferimento (public/trasferimento.html): scegliere una cartella di
// partenza dentro TRAVASO_RADICE, scegliere la destinazione (Viewpoint For Projects o
// SkyTower), vedere cosa partirebbe, avviare il travaso e seguirne l'avanzamento.
// Il motore e il lavoro in corso stanno in src/travaso.js; le destinazioni in
// src/destinazioni/ (index.js le elenca, una per sistema).
//
// Ogni richiesta che riguarda la destinazione porta "sistema": 'vfp' (predefinito, come prima
// che ci fosse SkyTower) oppure 'skytower'.
//
// Da dove: una cartella dentro TRAVASO_RADICE (origine 'cartella', come prima) oppure un database
// SQL Server (origine 'sql', dal 18/12/2026): tabella/vista o query scritta dall'utente, e colonne
// scelte nella pagina. Il database si usa SOLO IN LETTURA: vedi src/sorgenti/sql.js (controllo della
// query, transazione sempre annullata, avviso se l'utente SQL puo' scrivere). Rotte /travaso/sql/*.
import express from 'express';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { ErroreRichiesta } from './errori.js';
import { SISTEMI, sistema as prendiSistema, statoSistemi } from '../destinazioni/index.js';
import {
  travasa, rapportoCsv, travasoConfigurato, sfogliaSorgente, cartellaSorgente,
  avviaLavoro, fermaLavoro, statoLavoro, righeLavoro,
} from '../travaso.js';
import {
  statoSql, motivoSql, permessiUtente, conDatabase, verificaDatabases, elencaTabelle, elencaColonne, provaQuery, preparaSorgenteSql, MAX_COLONNE_CARTELLE,
} from '../sorgenti/sql.js';

export const rotteTravaso = express.Router();

/** I controlli sui parametri lanciano RangeError: e' un 400, non un guasto. */
const daRichiesta = (e) => (e instanceof RangeError ? new ErroreRichiesta(e.message) : e);

/**
 * Chi sta usando il Ponte, nella forma che vogliono le destinazioni (`s.per(chi)`): username, nome ed
 * EMAIL dell'utente del portale. L'email serve a SkyTower: le chiamate /suite girano a nome
 * dell'utente SkyTower con quella email (X-Suite-Email, modules/suite.py di SkyTower). Con il solo
 * username SkyTower prova <username>@cosedilspa.com e, se non c'e', ripiega sull'utente tecnico (che
 * non vede le commesse dell'utente) o risponde 403. Usata anche da src/rotte/estrazione.js.
 */
export const chiE = (req) => ({ utente: req.cosedil?.username, nome: req.cosedil?.nome, email: req.cosedil?.email });

/** Cosa manca alla cartella di partenza, in parole per l'utente; null se c'e'. */
function mancaRadice() {
  if (!CONFIG.travaso.radice) return 'non è stata indicata la cartella di partenza (TRAVASO_RADICE in .env)';
  if (!travasoConfigurato()) return 'la cartella di partenza non si trova: ' + CONFIG.travaso.radice;
  return null;
}

/**
 * Chi puo' usare l'origine SQL: SOLO il proprietario della suite (scelta dell'utente del 18/12/2026,
 * "solo io lo uso"). Il flag `proprietario` arriva dal portale in req.cosedil (shared/sso). In piu',
 * facoltativo, gli username di TRAVASO_SQL_AMMESSI (separati da virgole; vuota = nessun altro).
 * Con COSEDIL_SSO=off (sviluppo, demo, test) non c'e' nessun login e si lascia passare, come nelle
 * altre app della suite: mai cosi' su un server.
 */
export function puoUsareSql(req) {
  if (String(process.env.COSEDIL_SSO || '').toLowerCase() === 'off') return true;
  const u = req.cosedil;
  if (!u?.username) return false;
  if (u.proprietario) return true;
  const ammessi = String(process.env.TRAVASO_SQL_AMMESSI || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return ammessi.includes(String(u.username).toLowerCase());
}
const RISERVATO_SQL = 'la scelta «Database SQL» è riservata al proprietario della suite';

/**
 * Origine SQL pronta e permessa a chi chiede; 403 se non e' il proprietario, 503 con il motivo se manca la configurazione.
 * `file: false` per le rotte che servono solo a SCEGLIERE (tabelle, colonne, prova della query, anteprima delle
 * righe): bastano server e utente SQL, la cartella dei file (TRAVASO_SQL_RADICI) serve solo per trasferire.
 */
function sqlPronto(req, { file = true } = {}) {
  if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato: ' + RISERVATO_SQL, 403);
  const motivo = motivoSql({ file });
  if (motivo) throw new ErroreRichiesta('Database SQL non disponibile: ' + motivo, 503);
}

/** La destinazione scelta, pronta all'uso; 503 se manca qualcosa per usarla. Con origine SQL la cartella di partenza non serve. */
// origine 'scelta' = solo per sfogliare la destinazione mentre si sceglie: basta una delle due origini
// utilizzabile per scegliere (la cartella di partenza, oppure il database che si interroga).
function sistemaPronto(nome, origine = 'cartella', req = null) {
  if (origine === 'sql') sqlPronto(req);
  else if (origine === 'scelta' && mancaRadice()) sqlPronto(req, { file: false });
  else {
    const radice = mancaRadice();
    if (radice) throw new ErroreRichiesta('Trasferimento non disponibile: ' + radice, 503);
  }
  let s;
  try { s = prendiSistema(nome || 'vfp'); } catch (e) { throw new ErroreRichiesta(e.message); }
  const motivo = s.motivo();
  if (motivo) throw new ErroreRichiesta(`${s.nome} non è collegato: ${motivo}`, 503);
  return s;
}

/** Destinazione dal corpo della richiesta: {sistema?, tipo: progetto|cartella, id, sotto?}. */
function destinazione(corpo, s) {
  const tipo = String(corpo?.tipo || '');
  const id = String(corpo?.id || '').trim();
  if (tipo !== 'progetto' && tipo !== 'cartella') throw new ErroreRichiesta(`scegliere un progetto o una cartella di ${s.breve}`);
  if (!s.valida(tipo, id)) throw new ErroreRichiesta('destinazione non valida');
  return { sistema: corpo?.sistema || 'vfp', tipo, id, sotto: String(corpo?.sotto || '').trim().slice(0, 300) };
}

// Stato della pagina: la cartella di partenza, le destinazioni (pronte o no, e se sono finte),
// il lavoro in corso o l'ultimo finito.
rotteTravaso.get('/travaso/stato', async (req, res, next) => {
  try {
    const radice = mancaRadice();
    const sistemi = await statoSistemi();
    const pronti = sistemi.filter((s) => s.pronto);
    const vfp = sistemi.find((s) => s.id === 'vfp');
    // agli altri utenti l'origine SQL non esiste: niente server ne' database, e la pagina non la mostra
    const ammesso = puoUsareSql(req);
    const sql = ammesso ? statoSql() : { pronto: false, motivo: RISERVATO_SQL, server: null, database: null, riservato: true };
    // il lavoro avviato dal database porta la scelta (tabella o query): la vede solo chi puo' usarla
    const lavoro = statoLavoro();
    if (lavoro && !ammesso) delete lavoro.scelta;
    // pronto se c'e' almeno una origine (cartella o database) e almeno una destinazione. Il database conta gia'
    // se si puo' interrogare: si sceglie tutto e si guarda l'anteprima; per trasferire serve anche la cartella
    // dei file (sql.pronto), e l'avvio lo dice con il motivo.
    const origine = !radice || Boolean(sql.interrogabile);
    res.json({
      pronto: origine && pronti.length > 0,
      cartellaPronta: !radice,
      motivoCartella: radice,
      sql,
      motivo: !origine ? radice : (pronti.length ? null : 'nessuna destinazione è collegata: ' + sistemi.map((s) => s.nome + ' — ' + s.motivo).join('; ')),
      // solo il nome dell'ultima cartella: il percorso completo del server non serve al browser
      radice: CONFIG.travaso.radice ? path.basename(path.resolve(CONFIG.travaso.radice)) : null,
      sistemi,
      lavoro,
      // come prima di SkyTower, per chi legge solo questo: a quale Viewpoint si parla e se e' quello finto
      viewpoint: { host: vfp.host, prova: vfp.prova },
    });
  } catch (e) {
    next(e);
  }
});

// ?percorso= relativo a TRAVASO_RADICE (&sistema= per sapere se e' gia' stata portata li').
rotteTravaso.get('/travaso/sorgente', (req, res, next) => {
  try {
    const radice = mancaRadice();
    if (radice) throw new ErroreRichiesta('Trasferimento non disponibile: ' + radice, 503);
    const nome = String(req.query.sistema || 'vfp');
    if (!SISTEMI[nome]) throw new ErroreRichiesta('destinazione sconosciuta: ' + nome);
    res.json(sfogliaSorgente(String(req.query.percorso || ''), nome));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ?sistema=&tipo=&id= -> un livello dell'archivio della destinazione, per sceglierla.
// Senza tipo: il primo livello (aziende di Viewpoint, commesse di SkyTower).
rotteTravaso.get('/travaso/cartelle', async (req, res, next) => {
  try {
    const s = sistemaPronto(String(req.query.sistema || 'vfp'), 'scelta', req);
    res.json(await s.per(chiE(req)).sfoglia(String(req.query.tipo || 'radice'), String(req.query.id || '')));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ── origine SQL: database in sola lettura ─────────────────────────────────

/** La scelta SQL dal corpo: {tabella, colonnaFile, colonneCartelle[], colonnaTitolo?, filtro?} oppure {query, ...}. */
const sceltaDa = (corpo) => (corpo && typeof corpo.scelta === 'object' && corpo.scelta) || {};
// Il database della richiesta: ?database= (GET) o {database} (POST); vuoto = il predefinito.
// conDatabase rifiuta (400) un nome che non e' in TRAVASO_SQL_DATABASE.
const databaseDa = (req) => req.query?.database || req.body?.database || '';

// Stato del collegamento e permessi dell'utente SQL (avviso se puo' scrivere: dovrebbe avere solo db_datareader).
rotteTravaso.get('/travaso/sql/stato', async (req, res, next) => {
  try {
    if (!puoUsareSql(req)) throw new ErroreRichiesta('Accesso negato: ' + RISERVATO_SQL, 403);
    // ?database= : stato e permessi dell'utente SQL su quel database (i permessi cambiano da uno all'altro).
    // accessi = quali database dell'elenco l'utente SQL apre davvero: la pagina spegne gli altri nel menu.
    // Senza ?database= si parte dal primo accessibile, cosi' un database non abilitato non blocca l'altro.
    // ?verifica=1 rifa' la prova subito (dopo che l'IT ha abilitato un database).
    const accessi = statoSql().interrogabile ? await verificaDatabases({ rifai: req.query.verifica === '1' }) : [];
    const chiesto = databaseDa(req) || accessi.find((a) => a.accessibile)?.nome || '';
    res.json(await conDatabase(chiesto, async () => {
      const stato = statoSql();
      const qui = accessi.find((a) => a.nome === stato.database);
      return {
        ...stato, accessi, accessibile: qui ? qui.accessibile : null, motivoAccesso: qui?.motivo ?? null,
        permessi: stato.interrogabile && qui?.accessibile !== false ? await permessiUtente() : null, maxColonneCartelle: MAX_COLONNE_CARTELLE,
      };
    }));
  } catch (e) {
    next(daRichiesta(e));
  }
});

rotteTravaso.get('/travaso/sql/tabelle', async (req, res, next) => {
  try {
    sqlPronto(req, { file: false });
    res.json({ tabelle: await conDatabase(databaseDa(req), elencaTabelle) });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ?tabella=schema.nome&database=
rotteTravaso.get('/travaso/sql/colonne', async (req, res, next) => {
  try {
    sqlPronto(req, { file: false });
    res.json({ colonne: await conDatabase(databaseDa(req), () => elencaColonne(String(req.query.tabella || ''))) });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {query, database?} -> colonne e prime 20 righe. Solo SELECT/WITH: il resto e' rifiutato con 400 (controllaQuery).
rotteTravaso.post('/travaso/sql/query', async (req, res, next) => {
  try {
    sqlPronto(req, { file: false });
    res.json(await conDatabase(databaseDa(req), () => provaQuery(req.body?.query, 20)));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {scelta, sistema?} -> come verranno i file: prime righe tradotte (percorso -> cartelle di destinazione) e
// quante righe hanno problemi. Non tocca la destinazione: per i conteggi veri c'e' /travaso/anteprima.
rotteTravaso.post('/travaso/sql/anteprima', async (req, res, next) => {
  try {
    sqlPronto(req, { file: false });
    const p = await preparaSorgenteSql(sceltaDa(req.body), { sistema: String(req.body?.sistema || 'vfp') });
    res.json({
      righe: p.righe, troncato: p.troncato, doppioni: p.doppioni, fuori: p.fuori,
      problemi: p.voci.filter((v) => v.errore).length,
      esempi: p.voci.slice(0, 20).map(({ relativo, titolo, errore }) => ({ relativo, titolo: titolo || '', errore: errore || '' })),
      etichetta: p.etichetta,
    });
  } catch (e) {
    next(daRichiesta(e));
  }
});

/** Da dove, per anteprima e avvio: {sorgente} per la cartella, {elenco, fileStato, ...} per il database. */
async function origineDa(corpo, sistema) {
  if (corpo?.origine !== 'sql') return { origine: 'cartella', sorgente: corpo?.sorgente };
  const p = await preparaSorgenteSql(sceltaDa(corpo), { sistema });
  if (!p.voci.length) throw new RangeError('il database non restituisce righe con questa scelta');
  const { _tabella, ...scelta } = p.scelta;
  return { origine: 'sql', elenco: p.voci, fileStato: p.fileStato, nomeSorgente: p.etichetta, scelta };
}

// {sistema?, sorgente, tipo, id, sotto?} -> cosa partirebbe, senza caricare niente: quanti
// documenti nuovi, quanti cambiati (nuova revisione), quanti gia' portati.
rotteTravaso.post('/travaso/anteprima', async (req, res, next) => {
  try {
    const s = sistemaPronto(req.body?.sistema, req.body?.origine, req);
    const dove = destinazione(req.body, s);
    const da = await origineDa(req.body, dove.sistema);
    const partenza = da.origine === 'sql' ? { elenco: da.elenco, fileStato: da.fileStato } : { sorgente: cartellaSorgente(da.sorgente).assoluto };
    let pesi = { totale: 0, byte: 0 };
    const { righe } = await travasa({ ...partenza, ...dove, prova: true, destinazione: s.per(chiE(req)), inizio: (i) => { pesi = i; } });
    const conta = (filtro) => righe.filter(filtro);
    const nuovi = conta((r) => r.esito === 'da_fare' && r.dettaglio === 'nuovo');
    const cambiati = conta((r) => r.esito === 'da_fare' && r.dettaglio !== 'nuovo');
    res.json({
      totale: pesi.totale, byte: pesi.byte,
      nuovi: nuovi.length, cambiati: cambiati.length, uguali: conta((r) => r.esito === 'uguale').length,
      vuoti: conta((r) => r.esito === 'ignorato').length,
      illeggibili: conta((r) => r.esito === 'errore').map((r) => ({ file: r.file, dettaglio: r.dettaglio })).slice(0, 50),
      byteDaPortare: [...nuovi, ...cambiati].reduce((n, r) => n + r.byte, 0),
      // oltre il peso che la destinazione accetta: lo si scopre prima di partire
      troppoGrandi: righe.filter((r) => r.byte > s.maxFileByte()).map((r) => r.file).slice(0, 50),
      maxFileMB: Math.round(s.maxFileByte() / 1024 / 1024),
    });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {sistema?, sorgente, tipo, id, sotto?, etichetta?} -> 202 con il lavoro. Uno alla volta: 409 se ce n'e' gia' uno.
rotteTravaso.post('/travaso/avvia', async (req, res, next) => {
  try {
    const s = sistemaPronto(req.body?.sistema, req.body?.origine, req);
    const dove = destinazione(req.body, s);
    if (statoLavoro()?.stato === 'in_corso') throw new ErroreRichiesta('c\'è già un trasferimento in corso', 409);
    const da = await origineDa(req.body, dove.sistema);
    res.status(202).json({
      lavoro: avviaLavoro({
        ...da, ...dove, etichetta: req.body?.etichetta,
        utente: req.cosedil?.username ?? null, destinazione: s.per(chiE(req)),
      }),
    });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// Ferma dopo il file in corso. Niente va perso: ripartendo si riprende da dove si era arrivati.
rotteTravaso.post('/travaso/ferma', (req, res) => res.json({ lavoro: fermaLavoro() }));

// Rapporto completo dell'ultimo lavoro (anche mentre gira).
rotteTravaso.get('/travaso/rapporto.csv', (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trasferimento-rapporto.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(rapportoCsv(righeLavoro()));
});
