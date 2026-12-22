// "><(((º> sabusabu <º)))><"
// Pagina «Trasferimento» (trasferimento.html): tre passi e l'avanzamento.
//   1. Da dove  -> GET /api/travaso/sorgente   (cartelle dentro TRAVASO_RADICE, sul server)
//                  oppure un database SQL in sola lettura -> /api/travaso/sql/* (sezione 1b)
//   2. Dove     -> GET /api/travaso/cartelle   (Viewpoint: azienda > sede > progetto > cartelle;
//                                               SkyTower: commessa > cartelle). La destinazione si sceglie
//                                               con l'interruttore in cima alla scheda (GET /api/travaso/stato).
//   3. Controlla e avvia -> POST /api/travaso/anteprima, poi POST /api/travaso/avvia
//   Avanzamento -> GET /api/travaso/stato ogni secondo, POST /api/travaso/ferma
// In tutti e due gli elenchi vale la stessa regola: la cartella scelta e' quella in cui ci
// si trova (l'ultima delle briciole). Niente pulsante «seleziona»: si entra e basta.
// Niente framework; script esterno perche' la CSP del server vieta quelli in linea.
const $ = (sel) => document.querySelector(sel);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icona = (nome, classe = 'icona') => `<svg class="${classe}" aria-hidden="true"><use href="#i-${nome}"/></svg>`;
const numero = (n) => Number(n || 0).toLocaleString('it-IT');

/** 1536 -> "1,5 KB". Unita' come le mostra Esplora file. */
function peso(byte) {
  const unita = ['byte', 'KB', 'MB', 'GB', 'TB'];
  let valore = Number(byte) || 0;
  let i = 0;
  while (valore >= 1024 && i < unita.length - 1) { valore /= 1024; i++; }
  return (i === 0 ? String(valore) : valore.toLocaleString('it-IT', { maximumFractionDigits: valore < 10 ? 1 : 0 })) + ' ' + unita[i];
}

/** 95 -> "circa 2 minuti". Volutamente grossolano: e' una stima. */
function durata(secondi) {
  if (!Number.isFinite(secondi) || secondi < 0) return '';
  if (secondi < 50) return 'meno di un minuto';
  const minuti = Math.round(secondi / 60);
  if (minuti < 60) return 'circa ' + minuti + (minuti === 1 ? ' minuto' : ' minuti');
  const ore = Math.floor(minuti / 60);
  return 'circa ' + ore + (ore === 1 ? ' ora' : ' ore') + (minuti % 60 ? ' e ' + (minuti % 60) + ' minuti' : '');
}

async function api(percorso, opzioni) {
  const res = await fetch(percorso, opzioni);
  const dati = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
  return dati;
}
const invia = (percorso, corpo) => api(percorso, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) });

const scheletro = (righe = 4) => Array.from({ length: righe }, () => '<li class="scheletro"><i></i><i></i></li>').join('');
const vuoto = (titolo, testo) => `<li class="vuoto"><strong>${esc(titolo)}</strong>${esc(testo)}</li>`;

/** Briciole cliccabili: tutte tranne l'ultima, che e' dove ci si trova. */
function briciole(contenitore, passi, vai) {
  contenitore.innerHTML = passi.map((p, i) => (i === passi.length - 1
    ? `<span class="qui" aria-current="location">${esc(p.nome)}</span>`
    : `<button type="button" data-i="${i}">${esc(p.nome)}</button>${icona('freccia')}`)).join('');
  contenitore.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => vai(Number(b.dataset.i))));
}

// ── 1. Da dove ────────────────────────────────────────────────────────────
// sorgente = la cartella di partenza in cui ci si trova (risposta di /api/travaso/sorgente)
let sorgente = null;
let radice = 'Archivio';

async function apriSorgente(percorso) {
  const elenco = $('#elencoDa');
  elenco.innerHTML = scheletro();
  try {
    sorgente = await api('/api/travaso/sorgente?percorso=' + encodeURIComponent(percorso) + '&sistema=' + encodeURIComponent(sistema));
  } catch (e) {
    sorgente = null;
    elenco.innerHTML = vuoto('Non riesco a leggere la cartella', e.message);
    disegnaSceltaDa();
    return aggiornaControllo();
  }
  const pezzi = sorgente.percorso ? sorgente.percorso.split('/') : [];
  briciole($('#briciolaDa'), [{ nome: radice }, ...pezzi.map((nome) => ({ nome }))],
    (i) => apriSorgente(pezzi.slice(0, i).join('/')));

  elenco.innerHTML = sorgente.cartelle.length
    ? sorgente.cartelle.map((c) => `<li><button type="button" class="voce" data-percorso="${esc(c.percorso)}">
        ${icona('cartella')}
        <span class="voce-testo"><span class="voce-nome">${esc(c.nome)}</span>
          <span class="voce-dati">${c.file ? (c.oltre ? 'più di ' : '') + numero(c.file) + (c.file === 1 ? ' documento' : ' documenti') + ' · ' + peso(c.byte) : 'vuota'}</span></span>
        ${icona('freccia', 'icona entra')}</button></li>`).join('')
    : vuoto('Nessuna sottocartella', sorgente.fileDiretti ? 'I documenti sono direttamente in questa cartella.' : 'Questa cartella è vuota.');
  elenco.querySelectorAll('.voce').forEach((b) => b.addEventListener('click', () => apriSorgente(b.dataset.percorso)));
  disegnaSceltaDa();
  aggiornaControllo();
}

function disegnaSceltaDa() {
  const piede = $('#sceltaDa');
  const ok = Boolean(sorgente && sorgente.totale.file);
  piede.classList.toggle('fatta', ok);
  if (!sorgente) { piede.innerHTML = ''; return; }
  const t = sorgente.totale;
  piede.innerHTML = icona(ok ? 'fatto' : 'cartella') + `<span><span class="scelta-nome">${ok ? 'Si trasferisce «' + esc(sorgente.nome) + '»' : 'Qui non ci sono documenti'}</span>
    <span class="scelta-dati">${ok
    ? (t.oltre ? 'più di ' : '') + numero(t.file) + (t.file === 1 ? ' documento' : ' documenti') + ', ' + peso(t.byte) + ', con tutte le sottocartelle'
      + (sorgente.giaTravasata ? ' · già trasferita in ' + esc(nomeSistema()) + ': ' + numero(sorgente.giaTravasata.file) + ' documenti' : '')
    : 'Entra in una cartella che ne contiene.'}</span></span>`;
}

// ── 1b. Da dove: database SQL (solo lettura) ──────────────────────────────
// Dal 18/12/2026 i documenti possono venire anche da SQL Server: una tabella o vista scelta
// dall'elenco, oppure una query scritta a mano (solo SELECT/WITH: il server rifiuta il resto e
// annulla comunque ogni interrogazione, src/sorgenti/sql.js). Poi si scelgono le colonne:
// percorso del file, fino a tre livelli di cartelle, nome del documento e (per le tabelle) un filtro.
//   GET  /api/travaso/sql/stato      server, database (e l'elenco se sono piu' d'uno), permessi dell'utente SQL
//   ogni chiamata porta il database scelto nel menu (?database= o {database}, scelta.database)
//   GET  /api/travaso/sql/tabelle    tabelle e viste
//   GET  /api/travaso/sql/colonne    colonne della tabella scelta
//   POST /api/travaso/sql/query      colonne e prime righe della query scritta
//   POST /api/travaso/sql/anteprima  come arriveranno i file (prime 20 righe) e quante hanno problemi
let origine = 'cartella';          // 'cartella' | 'sql'
let sqlCaricato = false;
let sqlModo = 'tabella';           // 'tabella' | 'query'
let sqlQueryProvata = '';          // la query le cui colonne sono nei menu: cambiato il testo, va riprovata
let sqlPronta = null;              // { scelta, etichetta, righe } dopo un'anteprima riuscita
let giroSql = 0;
const PREF_DATABASE = 'ponte-trimble:trasferimento:database';
// database scelto: quello dell'ultima volta, altrimenti '' = il primo che l'utente SQL apre davvero
let sqlDatabase = (() => { try { return localStorage.getItem(PREF_DATABASE) || ''; } catch { return ''; } })();
const conDb = (url) => url + (url.includes('?') ? '&' : '?') + 'database=' + encodeURIComponent(sqlDatabase);
const SELECT_COLONNE = ['#sqlFile', '#sqlCartella1', '#sqlCartella2', '#sqlCartella3', '#sqlTitolo', '#sqlFiltroColonna'];

/** Cartella o database: cambia pannello e sottotitolo, poi ricontrolla il passo 3. */
function scegliOrigine(nuova) {
  origine = nuova;
  $('#origine').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.origine === nuova)));
  $('#pannelloCartella').hidden = nuova !== 'cartella';
  $('#pannelloSql').hidden = nuova !== 'sql';
  $('#titoloDaSotto').textContent = nuova === 'sql' ? 'I documenti indicati da un database (solo lettura)' : 'La cartella con i documenti da trasferire';
  if (nuova === 'sql' && !sqlCaricato) caricaSql();
  aggiornaControllo();
}

async function caricaSql() {
  sqlCaricato = true;
  try {
    let st;
    try {
      st = await api(conDb('/api/travaso/sql/stato'));
    } catch (e) {
      if (!sqlDatabase) throw e;
      sqlDatabase = '';               // database ricordato che non c'e' piu' nel .env: si riparte dal predefinito
      st = await api('/api/travaso/sql/stato');
    }
    // il database scelto non si apre ma un altro si': si lavora su quello
    const buono = (st.accessi || []).find((a) => a.accessibile);
    if (st.accessibile === false && buono) { sqlDatabase = buono.nome; st = await api(conDb('/api/travaso/sql/stato')); }
    sqlDatabase = st.database || '';
    // piu' database (es. DMS e Alyante sullo stesso server): menu per scegliere, quelli non abilitati spenti
    const elenco = st.databases || [];
    const sql = st;
    $('#sqlDatabaseRiga').hidden = elenco.length < 2;
    $('#sqlDatabase').innerHTML = (sql.accessi?.length ? sql.accessi : elenco.map((nome) => ({ nome, accessibile: true })))
    .map((a) => `<option value="${esc(a.nome)}"${a.accessibile ? '' : ' disabled'}>${esc(a.nome)}${a.accessibile ? '' : ' — non abilitato'}</option>`).join('');
    $('#sqlDatabase').value = sqlDatabase;
    const spenti = (st.accessi || []).filter((a) => !a.accessibile);
    $('#sqlDatabaseNota').hidden = !spenti.length;
    $('#sqlDatabaseNota').textContent = spenti.map((a) => `${a.nome}: ${a.motivo}`).join(' · ');
    $('#sqlDove').innerHTML = 'Database <strong>' + esc(st.database) + '</strong> su <strong>' + esc(st.server) + '</strong> · solo lettura';
    // L'utente SQL dovrebbe poter solo leggere (db_datareader). Il Ponte non scrive comunque, ma va detto.
    const p = st.permessi;
    const avviso = !p ? 'Non riesco a verificare i permessi dell\'utente SQL. Il Ponte legge soltanto, ma conviene un utente con il solo ruolo db_datareader.'
      : !p.soloLettura ? 'L\'utente SQL «' + p.utente + '» può anche scrivere nel database. Il Ponte legge soltanto e annulla ogni interrogazione, ma chiedi all\'IT un utente con il solo ruolo db_datareader.' : '';
    // si puo' scegliere tutto anche senza la cartella dei file: il trasferimento vero la chiede, e qui lo si dice subito
    // Il database dice QUALI file e DOVE metterli; i file veri stanno su disco (il DMS di TeamSystem li tiene
    // nel suo archivio, non nel database): per leggerli serve la cartella dell'archivio, TRAVASO_SQL_RADICI.
    const avvisi = [avviso, !st.pronto && st.motivo ? 'Puoi già scegliere database, tabella o query, colonne e destinazione e vedere l\'anteprima. '
      + 'Per trasferire serve anche la cartella dell\'archivio dei file: il database dice quali documenti e dove metterli, ma i file stanno su disco, '
      + 'non nel database. Va indicata in TRAVASO_SQL_RADICI (chiedi all\'IT il percorso di rete dell\'archivio del DMS).' : ''].filter(Boolean);
    $('#sqlAvviso').hidden = !avvisi.length;
    $('#sqlAvviso').innerHTML = avvisi.length ? icona('avviso') + '<div>' + avvisi.map(esc).join('<br>') + '</div>' : '';
    const { tabelle } = await api(conDb('/api/travaso/sql/tabelle'));
    $('#sqlTabella').innerHTML = '<option value="">Scegli…</option>' + tabelle.map((t) =>
      `<option value="${esc(t.id)}">${esc(t.id)}${t.tipo === 'vista' ? ' (vista)' : ''}</option>`).join('');
  } catch (e) {
    $('#sqlDove').textContent = 'Database non raggiungibile: ' + e.message;
    $('#sqlTabella').innerHTML = '<option value="">—</option>';
  }
  disegnaSceltaSql();
}

function scegliModoSql(modo) {
  sqlModo = modo;
  $('#sqlModo').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.modo === modo)));
  $('#sqlTabellaRiga').hidden = modo !== 'tabella';
  $('#sqlQueryRiga').hidden = modo !== 'query';
  $('#sqlFiltroRiga').hidden = modo !== 'tabella';      // con la query il filtro si scrive nel WHERE
  $('#sqlColonne').hidden = true;
  sqlQueryProvata = '';
  if (modo === 'tabella' && $('#sqlTabella').value) caricaColonneTabella();
  else invalidaSql();
}

/** Riempie i menu delle colonne, tenendo le scelte di prima se la colonna c'e' ancora; propone percorso e nome. */
function riempiColonne(nomi) {
  const opzioni = (vuota) => `<option value="">${vuota}</option>` + nomi.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  const prima = Object.fromEntries(SELECT_COLONNE.map((s) => [s, $(s).value]));
  $('#sqlFile').innerHTML = opzioni('Scegli…');
  for (const s of ['#sqlCartella1', '#sqlCartella2', '#sqlCartella3']) $(s).innerHTML = opzioni('—');
  $('#sqlTitolo').innerHTML = opzioni('Nome del file');
  $('#sqlFiltroColonna').innerHTML = opzioni('Tutte le righe');
  for (const s of SELECT_COLONNE) if (nomi.includes(prima[s])) $(s).value = prima[s];
  if (!$('#sqlFile').value) $('#sqlFile').value = nomi.find((n) => /percors|path|file/i.test(n)) || '';
  if (!$('#sqlTitolo').value) $('#sqlTitolo').value = nomi.find((n) => /descri|titol|oggetto/i.test(n)) || '';
  $('#sqlColonne').hidden = false;
  aggiornaSql();
}

async function caricaColonneTabella() {
  const tabella = $('#sqlTabella').value;
  $('#sqlColonne').hidden = true;
  if (!tabella) return invalidaSql();
  try {
    const { colonne } = await api(conDb('/api/travaso/sql/colonne?tabella=' + encodeURIComponent(tabella)));
    riempiColonne(colonne.map((c) => c.nome));
  } catch (e) {
    invalidaSql(e.message);
  }
}

/** Prova la query scritta: se il server la accetta (solo lettura) arrivano colonne e prime righe. */
async function provaQuerySql() {
  const testo = $('#sqlTesto').value.trim();
  const esito = $('#sqlProvaEsito');
  if (!testo) { esito.textContent = 'Scrivi prima la query.'; return; }
  $('#sqlProva').disabled = true;
  esito.textContent = 'Provo la query…';
  try {
    const r = await invia('/api/travaso/sql/query', { query: testo, database: sqlDatabase });
    sqlQueryProvata = testo;
    $('#sqlTesto').classList.remove('sbagliato');
    esito.textContent = r.righe.length ? `Va bene: ${r.colonne.length} colonne, ecco le prime righe.` : 'La query va bene ma non restituisce righe.';
    riempiColonne(r.colonne);
  } catch (e) {
    sqlQueryProvata = '';
    $('#sqlTesto').classList.add('sbagliato');
    $('#sqlColonne').hidden = true;
    esito.textContent = e.message;
    invalidaSql();
  } finally {
    $('#sqlProva').disabled = false;
  }
}

/**
 * Modello «protocollo entrata/uscita» del DMS (database TS_DMS). Nel DMS ogni documento è un
 * oggetto (Object_Object) di una classe (Class_Class): il protocollo sta nelle classi
 * «<società> - COMUNICAZIONI IN ENTRATA/USCITA». Gli attributi sono in Object_Index
 * (varchar_35 = Protocollo, datetime_01 = Data documento, letti da Class_Attr/Attr_Attr) e i file in
 * Object_Doc: d.IdDoc = d.CurrentVersion tiene solo l'ultima versione di ogni file.
 * Restano fuori «Protocollo Riservato» e le classi CG (pignoramenti, civile...), che non sono
 * comunicazioni. Il nome del file del DMS (es. «0000293852_0002) LT261221-…pdf») è relativo:
 * il Ponte lo cerca sotto TRAVASO_SQL_BASE / TRAVASO_SQL_RADICI, cioè la cartella dei file del DMS.
 */
const QUERY_PROTOCOLLO = `-- Protocollo del DMS: comunicazioni in entrata e in uscita, solo l'ultima versione di ogni file.
-- Cambia anno e società qui sotto (righe "AND ..."); togli una riga per prenderle tutte.
SELECT
  d.FileName AS [File],
  p.Societa,
  CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'Entrata' ELSE 'Uscita' END AS Direzione,
  YEAR(i.datetime_01) AS Anno,
  i.varchar_35 AS Protocollo,
  i.datetime_01 AS [Data documento],
  d.FileSize AS Byte
FROM Object_Object o
JOIN Class_Class c ON c.IdClass = o.IdClass
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion
CROSS APPLY (SELECT LTRIM(RTRIM(LEFT(c.ClassName, CHARINDEX('COMUNICAZIONI', c.ClassName) - 1))) AS grezza) g
CROSS APPLY (SELECT CASE WHEN RIGHT(g.grezza, 1) = '-' THEN RTRIM(LEFT(g.grezza, LEN(g.grezza) - 1)) ELSE g.grezza END AS Societa) p
WHERE (c.ClassName LIKE '%COMUNICAZIONI IN ENTRATA%' OR c.ClassName LIKE '%COMUNICAZIONI IN USCITA%')
  AND YEAR(i.datetime_01) = 2026
  AND p.Societa LIKE '02 - COSEDIL%'
ORDER BY i.datetime_01 DESC, d.FileName`;

/** Riempie la query con il modello del protocollo, la prova e sceglie cartelle Società › Entrata/Uscita › Anno. */
async function modelloProtocollo() {
  if (sqlDatabase && !/dms/i.test(sqlDatabase)) {
    $('#sqlProvaEsito').textContent = 'Il modello vale per il database del DMS: sceglilo sopra in «Database».';
    return;
  }
  scegliModoSql('query');
  $('#sqlTesto').value = QUERY_PROTOCOLLO;
  await provaQuerySql();
  if (!sqlQueryProvata) return;
  $('#sqlFile').value = 'File';
  ['Societa', 'Direzione', 'Anno'].forEach((c, n) => { $(['#sqlCartella1', '#sqlCartella2', '#sqlCartella3'][n]).value = c; });
  // Nome del documento = nome del file: più file dello stesso protocollo hanno lo stesso oggetto,
  // e con lo stesso nome Viewpoint li tratterebbe come revisioni dello stesso documento.
  $('#sqlTitolo').value = '';
  aggiornaSql();
}

/** La scelta come la vuole il server, o null se manca qualcosa. */
function sceltaSql() {
  if (!$('#sqlFile').value || $('#sqlColonne').hidden) return null;
  const cartelle = ['#sqlCartella1', '#sqlCartella2', '#sqlCartella3'].map((s) => $(s).value).filter(Boolean);
  const base = { database: sqlDatabase, colonnaFile: $('#sqlFile').value, colonneCartelle: cartelle, colonnaTitolo: $('#sqlTitolo').value };
  if (sqlModo === 'query') return sqlQueryProvata ? { ...base, query: sqlQueryProvata } : null;
  if (!$('#sqlTabella').value) return null;
  const filtro = $('#sqlFiltroColonna').value ? { colonna: $('#sqlFiltroColonna').value, valore: $('#sqlFiltroValore').value.trim() } : null;
  return { ...base, tabella: $('#sqlTabella').value, ...(filtro ? { filtro } : {}) };
}

function invalidaSql(errore = '') {
  sqlPronta = null;
  $('#sqlEsempi').hidden = true;
  disegnaSceltaSql(errore);
  aggiornaControllo();
}

/** Anteprima delle righe: come arrivano i file (cartelle e nome) e quante righe hanno problemi. */
async function aggiornaSql() {
  const mio = ++giroSql;
  const scelta = sceltaSql();
  if (!scelta) return invalidaSql();
  sqlPronta = null;
  disegnaSceltaSql('', true);
  try {
    const a = await invia('/api/travaso/sql/anteprima', { scelta, sistema });
    if (mio !== giroSql) return;
    sqlPronta = { scelta, etichetta: a.etichetta, righe: a.righe, problemi: a.problemi, troncato: a.troncato };
    $('#sqlEsempi').hidden = !a.esempi.length;
    $('#sqlEsempi').innerHTML = `<table><caption class="nascosto-vista">Prime righe del database</caption>
      <thead><tr><th>Arriva come</th><th>Nome del documento</th></tr></thead><tbody>${a.esempi.map((x) =>
      `<tr><td>${esc(x.relativo)}${x.errore ? '<br><span class="errore">' + esc(x.errore) + '</span>' : ''}</td><td>${esc(x.titolo || '—')}</td></tr>`).join('')}</tbody></table>`;
    disegnaSceltaSql();
  } catch (e) {
    if (mio !== giroSql) return;
    invalidaSql(e.message);
    return;
  }
  aggiornaControllo();
}

function disegnaSceltaSql(errore = '', inCorso = false) {
  const piede = $('#sceltaSql');
  const ok = Boolean(sqlPronta && sqlPronta.righe);
  piede.classList.toggle('fatta', ok);
  if (inCorso) { piede.innerHTML = icona('documento') + '<span><span class="scelta-nome">Leggo il database…</span></span>'; return; }
  piede.innerHTML = ok
    ? icona('fatto') + `<span><span class="scelta-nome">Si trasferiscono le righe di «${esc(sqlPronta.etichetta)}»</span>
        <span class="scelta-dati">${numero(sqlPronta.righe)} righe${sqlPronta.troncato ? ' (tetto raggiunto: TRAVASO_SQL_MAX_RIGHE)' : ''}${sqlPronta.problemi ? ' · ' + numero(sqlPronta.problemi) + ' con problemi, segnati nel rapporto' : ''}</span></span>`
    : icona('documento') + `<span><span class="scelta-nome">${errore ? 'Scelta da correggere' : sqlPronta ? 'Nessuna riga' : 'Scegli tabella e colonne'}</span>
        <span class="scelta-dati">${esc(errore || (sqlPronta ? 'Con questa scelta il database non restituisce righe.' : sqlModo === 'query' ? 'Scrivi la query, provala, poi scegli la colonna con il percorso del file.' : 'Serve almeno la colonna con il percorso del file.'))}</span></span>`;
}

$('#origine').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => scegliOrigine(b.dataset.origine)));
$('#sqlModo').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => scegliModoSql(b.dataset.modo)));
$('#sqlTabella').addEventListener('change', caricaColonneTabella);
// altro database: tabelle, colonne e query provata di prima non valgono piu'
$('#sqlDatabase').addEventListener('change', () => {
  sqlDatabase = $('#sqlDatabase').value;
  try { localStorage.setItem(PREF_DATABASE, sqlDatabase); } catch { /* modalita' privata */ }
  sqlQueryProvata = '';
  $('#sqlColonne').hidden = true;
  $('#sqlTabella').innerHTML = '<option value="">Caricamento…</option>';
  invalidaSql();
  caricaSql();
});
$('#sqlProva').addEventListener('click', provaQuerySql);
$('#sqlModelloProtocollo').addEventListener('click', modelloProtocollo);
$('#sqlTesto').addEventListener('input', () => {
  // testo cambiato dopo la prova: le colonne nei menu potrebbero non esserci piu'
  if (sqlQueryProvata && $('#sqlTesto').value.trim() !== sqlQueryProvata) { sqlQueryProvata = ''; $('#sqlColonne').hidden = true; $('#sqlProvaEsito').textContent = 'Query cambiata: provala di nuovo.'; invalidaSql(); }
});
for (const s of SELECT_COLONNE) $(s).addEventListener('change', aggiornaSql);
let attesaFiltro = null;
$('#sqlFiltroValore').addEventListener('input', () => { clearTimeout(attesaFiltro); attesaFiltro = setTimeout(aggiornaSql, 500); });

// ── 2. Dove ───────────────────────────────────────────────────────────────
// sistemi = le destinazioni (da /api/travaso/stato): [{id, nome, breve, pronto, motivo, prova, host}]
// sistema = quella scelta ('vfp' | 'skytower'), ricordata fra una visita e l'altra.
// percorsoA = dove ci si trova nella destinazione: [{tipo, id, nome}], dalla radice in giu'.
// Solo un progetto (in SkyTower: una commessa) o una cartella possono ricevere documenti.
const PREF_SISTEMA = 'ponte-trimble:trasferimento:sistema';
let sistemi = [];
let sistema = 'vfp';
const statoSistema = () => sistemi.find((x) => x.id === sistema) || {};
const nomeSistema = () => statoSistema().breve || 'Viewpoint';
/** Come si chiama il progetto nella destinazione scelta: in SkyTower e' la commessa. */
const progettoSi = () => (sistema === 'skytower' ? 'commessa' : 'progetto');
const NOMI = { azienda: 'azienda', sede: 'sede', progetto: 'progetto', cartella: 'cartella' };
const ICONE = { azienda: 'azienda', sede: 'azienda', progetto: 'progetto', cartella: 'cartella' };
let percorsoA = [];

const destinazione = () => {
  const qui = percorsoA.at(-1);
  return qui && (qui.tipo === 'progetto' || qui.tipo === 'cartella') ? qui : null;
};

async function apriDestinazione(nuovoPercorso, discesa = true) {
  percorsoA = nuovoPercorso;
  const elenco = $('#elencoA');
  elenco.innerHTML = scheletro();
  briciole($('#briciolaA'), [{ nome: nomeSistema() }, ...percorsoA], (i) => apriDestinazione(percorsoA.slice(0, i), false));
  const qui = percorsoA.at(-1);
  try {
    const scelto = sistema;
    const dati = await api('/api/travaso/cartelle?sistema=' + scelto + (qui ? '&tipo=' + qui.tipo + '&id=' + encodeURIComponent(qui.id) : ''));
    if (scelto !== sistema) return;            // nel frattempo si e' cambiata destinazione: risposta vecchia
    // Una sola azienda, o una sola sede: non c'e' niente da scegliere, si scende da soli.
    // Solo scendendo (discesa:true): tornando indietro dalle briciole si resta dove si e' cliccato.
    if (discesa && dati.voci.length === 1 && (dati.tipo === 'azienda' || dati.tipo === 'sede')) {
      const v = dati.voci[0];
      return apriDestinazione([...percorsoA, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }
    elenco.innerHTML = dati.voci.length
      ? dati.voci.map((v, i) => `<li><button type="button" class="voce" data-i="${i}">
          ${icona(ICONE[v.tipo] || 'cartella')}
          <span class="voce-testo"><span class="voce-nome">${esc(v.nome || '(senza nome)')}</span>
            <span class="voce-dati">${esc(v.tipo === 'progetto' ? progettoSi() : NOMI[v.tipo] || v.tipo)}</span></span>
          ${icona('freccia', 'icona entra')}</button></li>`).join('')
      : vuoto(qui?.tipo === 'cartella' ? 'Nessuna sottocartella' : 'Niente qui dentro',
        destinazione() ? 'I documenti andranno direttamente qui.'
          : sistema === 'skytower' && !qui ? 'Nessuna commessa collegata: in SkyTower il codice commessa si mette nella scheda Suite del progetto.'
            : 'Torna indietro e scegli un\'altra voce.');
    elenco.querySelectorAll('.voce').forEach((b) => b.addEventListener('click', () => {
      const v = dati.voci[Number(b.dataset.i)];
      apriDestinazione([...percorsoA, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }));
  } catch (e) {
    elenco.innerHTML = vuoto(nomeSistema() + ' non risponde', e.message);
  }
  disegnaSceltaA();
  aggiornaControllo();
}

function disegnaSceltaA() {
  const piede = $('#sceltaA');
  const dove = destinazione();
  piede.classList.toggle('fatta', Boolean(dove));
  // In un progetto i documenti non possono stare nella radice: lì la cartella nuova è obbligatoria.
  $('#rigaSotto').hidden = !dove;
  $('#sottoNota').textContent = dove?.tipo !== 'progetto' ? '(facoltativo)'
    : sistema === 'skytower' ? '(serve: in una commessa i documenti stanno dentro una cartella)' : '(serve: in un progetto i documenti stanno dentro una cartella)';
  if (dove?.tipo === 'progetto' && !$('#sotto').value.trim()) $('#sotto').value = 'Archivio DMS';
  piede.innerHTML = dove
    ? icona('fatto') + `<span><span class="scelta-nome">Arrivano in «${esc(dove.nome)}»</span>
        <span class="scelta-dati">${esc(percorsoA.map((p) => p.nome).join(' › '))}</span></span>`
    : icona('progetto') + `<span><span class="scelta-nome">Scegli ${sistema === 'skytower' ? 'una commessa' : 'un progetto'} o una cartella</span>
        <span class="scelta-dati">${sistema === 'skytower' ? 'Entra in una commessa, ed eventualmente in una sua cartella.'
          : percorsoA.length ? 'Ancora un passo: entra in un progetto.' : 'Parti dall\'azienda e scendi fino al progetto.'}</span></span>`;
}

// ── 3. Controlla e avvia ──────────────────────────────────────────────────
let anteprima = null;
let giroControllo = 0;        // le risposte arrivate dopo che la scelta e' cambiata si buttano

/** Cio' che parte con «Avvia»: null finche' manca qualcosa. */
/** C'e' qualcosa da trasferire dall'origine scelta (cartella con documenti, o righe del database)? */
const origineScelta = () => (origine === 'sql' ? Boolean(sqlPronta && sqlPronta.righe) : Boolean(sorgente && sorgente.totale.file));
/** Nome dell'origine per i messaggi. */
const nomeOrigine = () => (origine === 'sql' ? sqlPronta?.etichetta || 'database SQL' : sorgente?.nome || '');

function richiesta() {
  const dove = destinazione();
  if (!origineScelta() || !dove) return null;
  const sotto = $('#sotto').value.trim();
  if (dove.tipo === 'progetto' && !sotto) return null;
  return {
    sistema, ...(origine === 'sql' ? { origine: 'sql', scelta: sqlPronta.scelta } : { sorgente: sorgente.percorso }), tipo: dove.tipo, id: dove.id, sotto,
    etichetta: [nomeSistema(), ...percorsoA.map((p) => p.nome), sotto].filter(Boolean).join(' › '),
  };
}

function messaggio(testo, errore = false) {
  $('#messaggio').textContent = testo;
  $('#messaggio').classList.toggle('errore', errore);
}

async function aggiornaControllo() {
  const mio = ++giroControllo;
  const dati = richiesta();
  anteprima = null;
  $('#avvia').disabled = true;
  $('#riepilogo').hidden = true;
  $('#avvisiControllo').innerHTML = '';
  $('#sotto').classList.toggle('sbagliato', destinazione()?.tipo === 'progetto' && !$('#sotto').value.trim());
  if (!dati) {
    $('#controlloSotto').textContent = !origineScelta() ? 'Scegli da dove e dove: qui vedrai cosa sta per partire.'
      : !destinazione() ? `Manca la destinazione: scegli ${sistema === 'skytower' ? 'una commessa' : 'un progetto'} o una cartella di ${nomeSistema()}.`
        : 'Indica il nome della cartella nuova dentro il progetto.';
    return messaggio('');
  }
  $('#controlloSotto').textContent = 'Controllo cosa c\'è da trasferire…';
  messaggio('');
  try {
    const esito = await invia('/api/travaso/anteprima', dati);
    if (mio !== giroControllo) return;
    anteprima = esito;
    $('#nNuovi').textContent = numero(esito.nuovi);
    $('#nCambiati').textContent = numero(esito.cambiati);
    $('#nUguali').textContent = numero(esito.uguali);
    $('#nPeso').textContent = peso(esito.byteDaPortare);
    $('#riepilogo').hidden = false;

    const daFare = esito.nuovi + esito.cambiati;
    // "Già tutto trasferito" solo se qualcosa è stato davvero trovato e risulta già portato:
    // con zero file leggibili (colonna sbagliata, cartella dei file non raggiungibile) il
    // vecchio messaggio faceva credere che il lavoro fosse fatto, mentre non era partito nulla.
    $('#controlloSotto').textContent = daFare
      ? `«${nomeOrigine()}» → ${dati.etichetta}`
      : esito.illeggibili.length && !esito.uguali
        ? 'Nessun file da trasferire: il Ponte non riesce a leggere i file indicati (vedi sotto il motivo).'
        : 'È già tutto trasferito: non c\'è niente di nuovo da portare.';
    const avvisi = [];
    if (esito.troppoGrandi.length) {
      avvisi.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>${numero(esito.troppoGrandi.length)} file superano i ${numero(esito.maxFileMB)} MB</strong> che ${esc(nomeSistema())} accetta, e non verranno caricati:
        <ul>${esito.troppoGrandi.slice(0, 5).map((f) => '<li>' + esc(f) + '</li>').join('')}</ul></div></div>`);
    }
    if (esito.illeggibili.length) {
      avvisi.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>${numero(esito.illeggibili.length)} file non si riescono a leggere</strong>:
        <ul>${esito.illeggibili.slice(0, 5).map((f) => '<li>' + esc(f.file) + (f.dettaglio ? ' — ' + esc(f.dettaglio) : '') + '</li>').join('')}</ul></div></div>`);
    }
    if (esito.vuoti) {
      avvisi.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>${numero(esito.vuoti)} file sono vuoti</strong> (0 byte) e verranno saltati.</div></div>`);
    }
    $('#avvisiControllo').innerHTML = avvisi.join('');
    $('#avvia').disabled = !daFare;
  } catch (e) {
    if (mio !== giroControllo) return;
    $('#controlloSotto').textContent = 'Il controllo non è riuscito.';
    messaggio(e.message, true);
  }
}

async function avvia() {
  const dati = richiesta();
  if (!dati) return;
  $('#avvia').disabled = true;
  messaggio('Avvio…');
  try {
    const { lavoro } = await invia('/api/travaso/avvia', dati);
    mostraLavoro(lavoro);
    segui();
  } catch (e) {
    $('#avvia').disabled = false;
    messaggio(e.message, true);
  }
}

// ── avanzamento ───────────────────────────────────────────────────────────
const ESITI = {
  creato: ['Nuovo', 'pillola-bene'], revisionato: ['Nuova revisione', 'pillola-corso'], completato: ['Completato', 'pillola-bene'],
  uguale: ['Già presente', 'pillola-neutra'], identico: ['Già presente', 'pillola-neutra'],
  ignorato: ['Vuoto, saltato', 'pillola-attenzione'], errore: ['Non riuscito', 'pillola-errore'],
};
const STATI = {
  in_corso: ['Trasferimento in corso', 'In corso', 'pillola-corso'],
  finito: ['Trasferimento finito', 'Finito', 'pillola-bene'],
  fermato: ['Trasferimento fermato', 'Fermato', 'pillola-attenzione'],
  errore: ['Trasferimento non partito', 'Errore', 'pillola-errore'],
};
let timer = null;
let ultimoLavoro = null;

function mostraLavoro(lavoro) {
  ultimoLavoro = lavoro;
  $('#scelte').hidden = true;
  $('#controllo').hidden = true;
  $('#avanzamento').hidden = false;

  const [occhiello, parola, classe] = STATI[lavoro.stato] || STATI.in_corso;
  const inCorso = lavoro.stato === 'in_corso';
  $('#avanzamentoOcchiello').textContent = occhiello;
  $('#titoloAvanzamento').textContent = lavoro.sorgente;
  $('#avanzamentoDove').textContent = 'verso ' + (lavoro.destinazione.etichetta || nomeSistema());
  $('#avanzamentoStato').className = 'pillola ' + classe;
  $('#avanzamentoStato').innerHTML = '<span class="punto"></span>' + parola;

  const barra = $('#barra');
  barra.max = Math.max(lavoro.totale, 1);
  barra.value = lavoro.fatti;
  barra.classList.toggle('finita', lavoro.stato === 'finito');
  $('#barraFatti').textContent = `${numero(lavoro.fatti)} di ${numero(lavoro.totale)} documenti`;

  // Stima dal peso gia' passato, non dal numero di file: un PDF da 200 MB non vale un .txt.
  const trascorsi = (new Date(lavoro.finito || Date.now()) - new Date(lavoro.iniziato)) / 1000;
  const pezzi = [peso(lavoro.byteFatti) + ' di ' + peso(lavoro.byteTotali)];
  if (inCorso && lavoro.byteFatti > 0 && trascorsi > 3) {
    pezzi.push(durata((lavoro.byteTotali - lavoro.byteFatti) / (lavoro.byteFatti / trascorsi)) + ' alla fine');
  } else if (!inCorso) {
    pezzi.push('durata: ' + (trascorsi < 60 ? Math.max(1, Math.round(trascorsi)) + ' secondi' : durata(trascorsi).replace('circa ', '')));
  }
  $('#barraResto').textContent = pezzi.join(' · ');

  const c = lavoro.conteggi;
  $('#aCreati').textContent = numero((c.creato || 0) + (c.completato || 0));
  $('#aRevisioni').textContent = numero(c.revisionato);
  $('#aUguali').textContent = numero((c.uguale || 0) + (c.identico || 0));
  $('#aErrori').textContent = numero(c.errore);
  $('#aErrori').parentElement.classList.toggle('accesa', Boolean(c.errore));

  $('#righe').innerHTML = lavoro.ultime.length
    ? lavoro.ultime.map((r) => {
      const [nome, tinta] = ESITI[r.esito] || [r.esito, 'pillola-neutra'];
      return `<tr><td>${esc(r.file)}${r.esito === 'errore' ? '<span class="dettaglio">' + esc(r.dettaglio) + '</span>' : ''}</td>
        <td><span class="pillola ${tinta}">${esc(nome)}</span></td><td class="destra">${peso(r.byte)}</td></tr>`;
    }).join('')
    : `<tr><td colspan="3" class="vuoto">${inCorso ? 'Preparo l\'elenco dei documenti…' : 'Nessun documento.'}</td></tr>`;

  // Cosa e' successo, in una frase, quando non gira piu'.
  const fine = [];
  if (lavoro.stato === 'errore') {
    fine.push(`<div class="avviso avviso-errore">${icona('avviso')}<div><strong>Il trasferimento non è partito.</strong> ${esc(lavoro.errore)}</div></div>`);
  } else if (lavoro.stato === 'fermato') {
    fine.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>Fermato a ${numero(lavoro.fatti)} documenti su ${numero(lavoro.totale)}.</strong>
      Niente è andato perso: ripartendo con le stesse scelte si riprende da qui.</div></div>`);
  } else if (lavoro.stato === 'finito' && c.errore) {
    fine.push(`<div class="avviso avviso-errore">${icona('avviso')}<div><strong>${numero(c.errore)} documenti non sono arrivati.</strong>
      Gli altri sono a posto. «Riprova i non riusciti» ritenta solo quelli.</div></div>`);
  } else if (lavoro.stato === 'finito') {
    fine.push(`<div class="avviso avviso-bene">${icona('fatto')}<div><strong>Tutto trasferito.</strong>
      ${lavoro.destinazione.sistema === 'skytower'
        ? 'In SkyTower i documenti arrivano in lavorazione (WIP): da lì si condividono e si pubblicano.'
        : 'In Viewpoint i file appena arrivati restano «in elaborazione» per qualche minuto: è normale.'}</div></div>`);
  }
  $('#esitoFinale').innerHTML = fine.join('');

  $('#ferma').hidden = !inCorso;
  $('#riprova').hidden = !(lavoro.stato === 'finito' && c.errore) && lavoro.stato !== 'fermato';
  $('#riprova').textContent = lavoro.stato === 'fermato' ? 'Riprendi' : 'Riprova i non riusciti';
  $('#nuovo').hidden = inCorso;
  $('#rapporto').hidden = inCorso || !lavoro.fatti;
  // «Riprova» è il pulsante principale quando c'è: «Nuovo trasferimento» passa in secondo piano.
  $('#nuovo').className = 'bottone ' + ($('#riprova').hidden ? 'bottone-primario' : 'bottone-secondario');
}

/** Interroga lo stato ogni secondo finche' il lavoro gira. */
function segui() {
  clearInterval(timer);
  timer = setInterval(async () => {
    try {
      const { lavoro } = await api('/api/travaso/stato');
      if (!lavoro) return clearInterval(timer);
      mostraLavoro(lavoro);
      if (lavoro.stato !== 'in_corso') clearInterval(timer);
    } catch { /* un'interrogazione persa non conta: si riprova fra un secondo */ }
  }, 1000);
}

function tornaAllaScelta() {
  clearInterval(timer);
  $('#avanzamento').hidden = true;
  $('#scelte').hidden = false;
  $('#controllo').hidden = false;
  // la cartella di partenza si rilegge: ora risulta «già trasferita»; il database si riinterroga
  if (origine === 'sql') aggiornaSql();
  else apriSorgente(sorgente?.percorso || '');
}

// ── avvio ─────────────────────────────────────────────────────────────────
$('#avvia').addEventListener('click', avvia);
$('#ferma').addEventListener('click', async () => {
  $('#ferma').disabled = true;
  $('#ferma').textContent = 'Mi fermo dopo questo file…';
  try { await invia('/api/travaso/ferma'); } finally { $('#ferma').disabled = false; $('#ferma').textContent = 'Ferma'; }
});
// Riprova / Riprendi: stesso lavoro di prima. Il registro salta cio' che e' gia' arrivato.
$('#riprova').addEventListener('click', async () => {
  const l = ultimoLavoro;
  if (!l) return;
  try {
    // stesso lavoro: per il database si rimanda la scelta salvata nel lavoro (tabella o query e colonne)
    const da = l.origine === 'sql' ? { origine: 'sql', scelta: l.scelta } : { sorgente: l.sorgentePercorso ?? l.sorgente };
    const { lavoro } = await invia('/api/travaso/avvia', { ...da, ...l.destinazione });
    mostraLavoro(lavoro);
    segui();
  } catch (e) {
    $('#esitoFinale').innerHTML = `<div class="avviso avviso-errore">${icona('avviso')}<div>${esc(e.message)}</div></div>`;
  }
});
$('#nuovo').addEventListener('click', tornaAllaScelta);

let attesaSotto = null;
$('#sotto').addEventListener('input', () => {
  clearTimeout(attesaSotto);
  attesaSotto = setTimeout(aggiornaControllo, 400);     // non un controllo a ogni tasto
});

/**
 * Pillola in alto e avviso di prova, per la destinazione scelta. «Collegato» vuol dire che ci
 * sono le credenziali (Viewpoint) o che risponde (SkyTower): il primo elenco delle cartelle
 * dice se funziona davvero. Se il server parla con un servizio finto di prova va detto in
 * chiaro: quei file non arrivano davvero.
 */
function disegnaPillola() {
  const pillola = $('#statoViewpoint');
  const s = statoSistema();
  pillola.title = s.host || '';
  if (s.prova) {
    pillola.className = 'pillola pillola-attenzione';
    pillola.innerHTML = '<span class="punto"></span>' + esc(s.breve) + ' di prova';
    $('#inProvaTesto').textContent = `Questa pagina è collegata a un ${s.breve} finto su questo PC: i file trasferiti da qui non arrivano ${s.id === 'vfp' ? 'a Trimble' : 'al vero SkyTower'}.`;
  } else {
    pillola.className = 'pillola pillola-bene';
    pillola.innerHTML = '<span class="punto"></span>' + esc(s.breve || 'Destinazione') + ' collegato';
  }
  $('#inProva').hidden = !s.prova;
}

/** L'interruttore Viewpoint / SkyTower. Una destinazione non pronta si vede, spenta, con il motivo. */
function disegnaSistemi() {
  const scatola = $('#sistemi');
  scatola.innerHTML = sistemi.map((s) => `<button type="button" role="radio" aria-checked="${s.id === sistema}" data-sistema="${esc(s.id)}"
      ${s.pronto ? '' : 'disabled'} title="${esc(s.pronto ? s.nome : s.nome + ': ' + s.motivo)}">${esc(s.breve)}</button>`).join('');
  scatola.hidden = sistemi.length < 2;
  scatola.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => scegliSistema(b.dataset.sistema)));
  const spenti = sistemi.filter((s) => !s.pronto);
  // Una destinazione che aspetta solo il login dal browser (Viewpoint con Trimble ID) ha il
  // pulsante per farlo: si apre in un'altra scheda, poi si ricarica questa pagina.
  $('#sistemiNota').innerHTML = spenti.map((s) => esc(s.breve + ': ' + s.motivo)
    + (s.login ? ` <a class="bottone bottone-secondario" href="${esc(s.login)}" target="_blank" rel="noopener">Accedi a ${esc(s.breve)}</a>` : '')).join(' · ');
  $('#sistemiNota').hidden = !spenti.length;
  disegnaPillola();
}

function scegliSistema(id) {
  if (id === sistema) return;
  sistema = id;
  try { localStorage.setItem(PREF_SISTEMA, id); } catch { /* modalita' privata */ }
  $('#sotto').value = '';
  disegnaSistemi();
  apriDestinazione([]);
  apriSorgente(sorgente?.percorso || '');          // «gia' trasferita» vale per destinazione
  if (origine === 'sql') aggiornaSql();             // anche dal database: il registro e' per destinazione
}

(async () => {
  const pillola = $('#statoViewpoint');
  let stato;
  try {
    stato = await api('/api/travaso/stato');
  } catch (e) {
    pillola.className = 'pillola pillola-errore';
    pillola.innerHTML = '<span class="punto"></span>Server non raggiungibile';
    $('#nonProntoMotivo').textContent = e.message + '.';
    $('#nonPronto').hidden = false;
    $('#scelte').hidden = true;
    $('#controllo').hidden = true;
    return;
  }
  radice = stato.radice || radice;
  if (!stato.pronto) {
    pillola.className = 'pillola pillola-errore';
    pillola.innerHTML = '<span class="punto"></span>Non disponibile';
    $('#nonProntoMotivo').textContent = stato.motivo.charAt(0).toUpperCase() + stato.motivo.slice(1) + '.';
    $('#nonPronto').hidden = false;
    $('#scelte').hidden = true;
    $('#controllo').hidden = true;
    return;
  }
  sistemi = stato.sistemi || [];
  // ?sistema=skytower nell'indirizzo (un link da un'altra app) vince sulla scelta dell'ultima volta
  let preferito = new URLSearchParams(location.search).get('sistema');
  if (!preferito) { try { preferito = localStorage.getItem(PREF_SISTEMA); } catch { /* modalita' privata */ } }
  // la destinazione dell'ultima volta, se si puo' usare; altrimenti la prima pronta
  sistema = (sistemi.find((x) => x.id === preferito && x.pronto) || sistemi.find((x) => x.pronto) || { id: 'vfp' }).id;
  disegnaSistemi();
  // Da dove: l'interruttore Cartella / Database SQL c'e' solo se si possono usare tutte e due. Il database
  // si puo' usare per scegliere appena si interroga (la cartella dei file serve solo per trasferire).
  $('#origineRiga').hidden = !(stato.cartellaPronta && (stato.sql?.interrogabile ?? stato.sql?.pronto));
  if (stato.cartellaPronta) apriSorgente('');
  else scegliOrigine('sql');
  apriDestinazione([]);
  // Un trasferimento gia' in corso (avviato da un'altra scheda, o prima di ricaricare): lo si mostra subito.
  if (stato.lavoro?.stato === 'in_corso') {
    mostraLavoro(stato.lavoro);
    segui();
  }
})();
