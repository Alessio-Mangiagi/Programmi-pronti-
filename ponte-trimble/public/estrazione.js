// "><(((º> sabusabu <º)))><"
// Pagina «Estrazione SQL» (estrazione.html), 18/12/2026: query scritta a mano su SQL Server, in sola
// lettura, e il risultato caricato come file su Trimble (Viewpoint For Projects) o su SkyTower.
//   1. La query  -> POST /api/estrazione/esegui (prime 500 righe in tabella)
//                   query salvate: GET/POST/DELETE /api/estrazione/query
//   2. Dove       -> interruttore Viewpoint / SkyTower (destinazioni da /api/travaso/stato)
//                   GET /api/estrazione/cartelle?sistema= (Viewpoint: azienda > sede > progetto > cartelle;
//                   SkyTower: commessa > cartelle)
//                   POST /api/estrazione/carica (file nella destinazione) · POST /api/estrazione/file (scarica)
// Stato del database e permessi dell'utente SQL: GET /api/travaso/sql/stato?database=. Con piu' database
// (TRAVASO_SQL_DATABASE con ";", es. TS_DMS_COPIA e ALYCO_COPIA) c'e' un menu; esegui, file, carica e le
// query salvate portano il database scelto. Niente framework;
// script esterno perche' la CSP del server vieta quelli in linea.
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icona = (nome, classe = 'icona') => `<svg class="${classe}" aria-hidden="true"><use href="#i-${nome}"/></svg>`;
const numero = (n) => Number(n || 0).toLocaleString('it-IT');

async function api(percorso, opzioni) {
  const res = await fetch(percorso, opzioni);
  const dati = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
  return dati;
}
const invia = (percorso, corpo, metodo = 'POST') => api(percorso, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) });

// ── 1. la query ───────────────────────────────────────────────────────────
let salvate = [];                 // query salvate (GET /api/estrazione/query)
let eseguita = '';                // testo dell'ultima query eseguita con successo: carica/scarica usano questa
let righeTotali = 0;
const PREF_DATABASE = 'ponte-trimble:estrazione:database';
// database scelto: quello dell'ultima volta, altrimenti '' = il primo che l'utente SQL apre davvero
let database = (() => { try { return localStorage.getItem(PREF_DATABASE) || ''; } catch { return ''; } })();
let eseguitaSu = '';              // database dell'ultima query eseguita: cambiato il database, va rieseguita

function disegnaSalvate(scelta = '') {
  $('#salvate').innerHTML = '<option value="">Nuova query</option>' + salvate
    .slice().sort((a, b) => a.nome.localeCompare(b.nome, 'it'))
    .map((q) => `<option value="${esc(q.id)}">${esc(q.nome)}</option>`).join('');
  $('#salvate').value = scelta;
  $('#elimina').hidden = !scelta;
}

/** Apre una query salvata: testo, nome, formato e (se c'era) la destinazione e la cartella dell'ultima volta. */
function apriSalvata(id) {
  const q = salvate.find((x) => x.id === id);
  $('#elimina').hidden = !q;
  if (!q) { $('#nomeQuery').value = ''; return; }
  $('#query').value = q.query;
  $('#nomeQuery').value = q.nome;
  if (q.database && q.database !== database) scegliDatabase(q.database, false);
  if (!$('#nomeFile').value) $('#nomeFile').value = q.nome;
  scegliFormato(q.formato || 'xlsx');
  if (q.destinazione) {
    // si torna alla destinazione e alla cartella di allora (se quella destinazione e' accesa),
    // mostrandola come scelta senza risfogliare tutto l'albero
    const s = sistemi.find((x) => x.id === (q.destinazione.sistema || 'vfp'));
    if (s?.pronto) scegliSistema(s.id, false);
    percorso = [{ tipo: q.destinazione.tipo, id: q.destinazione.id, nome: q.destinazione.etichetta || 'cartella salvata' }];
    $('#sotto').value = q.destinazione.sotto || '';
    apri(percorso, false);
  }
  esegui();
}

async function salva() {
  const nome = $('#nomeQuery').value.trim();
  if (!nome) { $('#nomeQuery').focus(); return messaggioQuery('Dai un nome alla query per salvarla.', true); }
  const dove = destinazione();
  try {
    const { salvata } = await invia('/api/estrazione/query', {
      id: $('#salvate').value || undefined, nome, query: $('#query').value, database, formato,
      destinazione: dove ? { sistema, tipo: dove.tipo, id: dove.id, sotto: $('#sotto').value.trim(), etichetta: percorso.map((p) => p.nome).join(' › ') } : null,
    });
    salvate = salvate.filter((q) => q.id !== salvata.id).concat(salvata);
    disegnaSalvate(salvata.id);
    messaggioQuery('Query salvata.');
  } catch (e) {
    messaggioQuery(e.message, true);
  }
}

async function elimina() {
  const id = $('#salvate').value;
  const q = salvate.find((x) => x.id === id);
  if (!q || !confirm(`Eliminare la query «${q.nome}»?`)) return;
  try {
    await api('/api/estrazione/query/' + encodeURIComponent(id), { method: 'DELETE' });
    salvate = salvate.filter((x) => x.id !== id);
    disegnaSalvate('');
    $('#nomeQuery').value = '';
    messaggioQuery('Query eliminata.');
  } catch (e) {
    messaggioQuery(e.message, true);
  }
}

function messaggioQuery(testo, errore = false) {
  $('#esitoQuery').textContent = testo;
  $('#esitoQuery').classList.toggle('errore', errore);
}

/** Esegue la query: la tabella mostra le prime 500 righe, il file le avra' tutte. */
/**
 * Il contenuto di una cella: un indirizzo web diventa un link in una scheda nuova (la colonna «Apri
 * documento» delle viste del protocollo), i numeri all'italiana, il resto testo. Solo http/https e solo se
 * la cella e' tutta un indirizzo: i valori arrivano dal database, un "javascript:" deve restare testo.
 */
function contenutoCella(colonna, v) {
  if (typeof v === 'number') return esc(v.toLocaleString('it-IT'));
  if (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v)) {
    return `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${colonna === 'Apri documento' ? 'Apri' : esc(v)}</a>`;
  }
  return esc(v);
}

async function esegui() {
  const testo = $('#query').value.trim();
  if (!testo) return messaggioQuery('Scrivi la query.', true);
  $('#esegui').disabled = true;
  messaggioQuery('Eseguo…');
  try {
    const r = await invia('/api/estrazione/esegui', { query: testo, database });
    eseguita = testo;
    eseguitaSu = database;
    righeTotali = r.mostrate;
    $('#query').classList.remove('sbagliato');
    messaggioQuery(r.mostrate ? `${numero(r.mostrate)} righe${r.altre ? ' mostrate: ce ne sono altre, il file le avrà tutte' : ''}.` : 'La query va bene ma non restituisce righe.');
    // «Apri documento» e' l'ultima colonna e con oggetti lunghi finirebbe fuori schermo: resta fissa a destra
    const classe = (c) => (c === 'Apri documento' ? ' class="est-apri"' : numerica(c) ? ' class="num"' : '');
    const numerica = (c) => r.righe.length && r.righe.every((x) => x[c] == null || typeof x[c] === 'number');
    $('#risultato').hidden = !r.colonne.length;
    $('#risultato').innerHTML = `<table><caption class="nascosto-vista">Risultato della query</caption>
      <thead><tr>${r.colonne.map((c) => `<th${c === 'Apri documento' ? ' class="est-apri"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${r.righe.map((x) => `<tr>${r.colonne.map((c) => `<td${classe(c)}>${contenutoCella(c, x[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  } catch (e) {
    eseguita = '';
    righeTotali = 0;
    $('#query').classList.add('sbagliato');
    $('#risultato').hidden = true;
    messaggioQuery(e.message, true);
  }
  $('#esegui').disabled = false;
  aggiornaPulsanti();
}

// ── 2. dove caricarlo ─────────────────────────────────────────────────────
// sistemi = destinazioni da /api/travaso/stato: [{id, nome, breve, pronto, motivo, prova, host}]
// sistema = quella scelta ('vfp' | 'skytower'), ricordata fra una visita e l'altra.
// percorso = dove ci si trova nella destinazione: [{tipo, id, nome}]. Solo un progetto (in SkyTower la
// commessa) o una cartella ricevono file.
const PREF_SISTEMA = 'ponte-trimble:estrazione:sistema';
let sistemi = [];
let sistema = 'vfp';
const statoSistema = () => sistemi.find((x) => x.id === sistema) || {};
const nomeSistema = () => (sistema === 'skytower' ? 'SkyTower' : 'Trimble Viewpoint');
const unProgetto = () => (sistema === 'skytower' ? 'una commessa' : 'un progetto');
let percorso = [];
let formato = 'xlsx';
const ICONE = { azienda: 'azienda', sede: 'azienda', progetto: 'progetto', cartella: 'cartella' };
const destinazione = () => { const q = percorso.at(-1); return q && (q.tipo === 'progetto' || q.tipo === 'cartella') ? q : null; };

function scegliFormato(f) {
  formato = f;
  $('#formato').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.formato === f)));
}

function briciole() {
  const passi = [{ nome: nomeSistema() }, ...percorso];
  $('#briciola').innerHTML = passi.map((p, i) => (i === passi.length - 1
    ? `<span class="qui" aria-current="location">${esc(p.nome)}</span>`
    : `<button type="button" data-i="${i}">${esc(p.nome)}</button>${icona('freccia')}`)).join('');
  $('#briciola').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => apri(percorso.slice(0, Number(b.dataset.i)), false)));
}

async function apri(nuovo, discesa = true) {
  percorso = nuovo;
  briciole();
  const elenco = $('#elenco');
  elenco.innerHTML = '<li class="scheletro"><i></i><i></i></li>'.repeat(3);
  const qui = percorso.at(-1);
  try {
    const dati = await api('/api/estrazione/cartelle?sistema=' + sistema + (qui ? '&tipo=' + qui.tipo + '&id=' + encodeURIComponent(qui.id) : ''));
    if (percorso !== nuovo) return;               // nel frattempo si e' cliccato altrove (o cambiata destinazione)
    // una sola azienda o una sola sede: niente da scegliere, si scende da soli
    if (discesa && dati.voci.length === 1 && (dati.tipo === 'azienda' || dati.tipo === 'sede')) {
      const v = dati.voci[0];
      return apri([...percorso, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }
    elenco.innerHTML = dati.voci.length
      ? dati.voci.map((v, i) => `<li><button type="button" class="voce" data-i="${i}">${icona(ICONE[v.tipo] || 'cartella')}
          <span class="voce-testo"><span class="voce-nome">${esc(v.nome || '(senza nome)')}</span><span class="voce-dati">${esc(v.tipo)}</span></span>
          ${icona('freccia', 'icona entra')}</button></li>`).join('')
      : `<li class="vuoto"><strong>${destinazione() ? 'Nessuna sottocartella' : 'Niente qui dentro'}</strong>${destinazione() ? 'Il file andrà direttamente qui.'
        : sistema === 'skytower' && !qui ? 'Nessuna commessa collegata: in SkyTower il codice commessa si mette nella scheda Suite del progetto.'
          : 'Torna indietro e scegli un\'altra voce.'}</li>`;
    elenco.querySelectorAll('.voce').forEach((b) => b.addEventListener('click', () => {
      const v = dati.voci[Number(b.dataset.i)];
      apri([...percorso, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }));
  } catch (e) {
    if (percorso !== nuovo) return;
    elenco.innerHTML = `<li class="vuoto"><strong>${esc(nomeSistema())} non risponde</strong>${esc(e.message)}</li>`;
  }
  disegnaScelta();
}

function disegnaScelta() {
  const dove = destinazione();
  const piede = $('#scelta');
  piede.classList.toggle('fatta', Boolean(dove));
  $('#rigaSotto').hidden = !dove;
  $('#sottoNota').textContent = dove?.tipo === 'progetto' ? `(serve: in ${unProgetto()} i file stanno dentro una cartella)` : '(facoltativo)';
  if (dove?.tipo === 'progetto' && !$('#sotto').value.trim()) $('#sotto').value = 'Estrazioni SQL';
  piede.innerHTML = dove
    ? icona('fatto') + `<span><span class="scelta-nome">Va in «${esc(dove.nome)}»</span><span class="scelta-dati">${esc(percorso.map((p) => p.nome).join(' › '))}</span></span>`
    : icona('progetto') + `<span><span class="scelta-nome">Scegli ${unProgetto()} o una cartella di ${esc(nomeSistema())}</span><span class="scelta-dati">${sistema === 'skytower'
      ? 'Entra in una commessa, ed eventualmente in una sua cartella.' : 'Parti dall\'azienda e scendi fino al progetto.'}</span></span>`;
  aggiornaPulsanti();
}

function aggiornaPulsanti() {
  const dove = destinazione();
  const pronta = Boolean(eseguita && righeTotali && $('#query').value.trim() === eseguita && eseguitaSu === database);
  $('#scarica').disabled = !pronta;
  $('#carica').disabled = !pronta || !dove || (dove.tipo === 'progetto' && !$('#sotto').value.trim());
  $('#messaggio').textContent = !eseguita ? 'Esegui prima la query.'
    : $('#query').value.trim() !== eseguita ? 'La query è cambiata: eseguila di nuovo.'
      : eseguitaSu !== database ? 'Hai cambiato database: esegui di nuovo la query.'
      : !righeTotali ? 'La query non restituisce righe.' : !dove ? `Scegli dove metterlo in ${nomeSistema()}.` : '';
  $('#messaggio').classList.remove('errore');
}

/** Il file nel browser, per controllarlo prima di caricarlo. */
async function scarica() {
  $('#scarica').disabled = true;
  try {
    const res = await fetch('/api/estrazione/file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: eseguita, database, formato, nome: $('#nomeFile').value }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).errore || res.statusText);
    const blob = await res.blob();
    const nome = decodeURIComponent((/filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'estrazione.' + formato);
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nome });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    $('#messaggio').textContent = e.message;
    $('#messaggio').classList.add('errore');
  }
  aggiornaPulsanti();
}

async function carica() {
  const dove = destinazione();
  if (!dove) return;
  $('#carica').disabled = true;
  $('#messaggio').textContent = `Eseguo la query e carico su ${nomeSistema()}…`;
  $('#esito').innerHTML = '';
  try {
    const r = await invia('/api/estrazione/carica', { sistema, query: eseguita, database, formato, nome: $('#nomeFile').value, tipo: dove.tipo, id: dove.id, sotto: $('#sotto').value.trim() });
    const come = r.esito === 'revisionato' ? 'come nuova revisione' : r.esito === 'identico' ? '(era già uguale)' : 'come documento nuovo';
    $('#esito').innerHTML = `<div class="avviso avviso-bene">${icona('fatto')}<div><strong>Caricato su ${esc(nomeSistema())} ${esc(come)}:</strong>
      «${esc(r.file.nome)}», ${numero(r.righe)} righe${r.troncato ? ' (tetto raggiunto: TRAVASO_SQL_MAX_RIGHE)' : ''},
      in ${esc([...percorso.map((p) => p.nome), $('#sotto').value.trim()].filter(Boolean).join(' › '))}.</div></div>`;
    $('#messaggio').textContent = '';
  } catch (e) {
    $('#esito').innerHTML = `<div class="avviso avviso-errore">${icona('avviso')}<div><strong>Non caricato.</strong> ${esc(e.message)}</div></div>`;
    $('#messaggio').textContent = '';
  }
  aggiornaPulsanti();
}

/** Intestazione della sezione 1, menu e avviso sui permessi, per il database scelto (GET /api/travaso/sql/stato?database=). */
async function disegnaDatabase() {
  let sql;
  try {
    sql = await api('/api/travaso/sql/stato?database=' + encodeURIComponent(database));
  } catch (e) {
    if (!database) throw e;
    database = '';                    // database ricordato che non c'e' piu' nel .env: si riparte dal predefinito
    sql = await api('/api/travaso/sql/stato');
  }
  // il database scelto non si apre ma un altro si': si lavora su quello (un database non abilitato non blocca)
  const buono = (sql.accessi || []).find((a) => a.accessibile);
  if (sql.accessibile === false && buono) sql = await api('/api/travaso/sql/stato?database=' + encodeURIComponent(buono.nome));
  database = sql.database || '';
  const elenco = sql.databases || [];
  $('#rigaDatabase').hidden = elenco.length < 2;
  $('#database').innerHTML = (sql.accessi?.length ? sql.accessi : elenco.map((nome) => ({ nome, accessibile: true })))
    .map((a) => `<option value="${esc(a.nome)}"${a.accessibile ? '' : ' disabled'}>${esc(a.nome)}${a.accessibile ? '' : ' — non abilitato'}</option>`).join('');
  $('#database').value = database;
  // perche' gli altri sono spenti: detto sotto il menu, con il motivo di SQL Server
  const spenti = (sql.accessi || []).filter((a) => !a.accessibile);
  $('#databaseNota').hidden = !spenti.length;
  $('#databaseNota').textContent = spenti.map((a) => `${a.nome}: ${a.motivo}`).join(' · ');
  if (sql.accessibile === false) messaggioQuery(`Nessun database si apre: ${sql.motivoAccesso}`, true);
  $('#sqlDove').innerHTML = `Database <strong>${esc(sql.database)}</strong> su <strong>${esc(sql.server)}</strong> · solo lettura: SELECT o WITH, una istruzione`;
  // i permessi possono cambiare da un database all'altro: l'avviso e' per quello scelto
  const p = sql.permessi;
  const avviso = !p ? 'Non riesco a verificare i permessi dell\'utente SQL. Il Ponte legge soltanto, ma conviene un utente con il solo ruolo db_datareader.'
    : !p.soloLettura ? `L'utente SQL «${p.utente}» può anche scrivere nel database ${sql.database}. Il Ponte legge soltanto e annulla ogni interrogazione, ma chiedi all'IT un utente con il solo ruolo db_datareader.` : '';
  $('#sqlAvviso').hidden = !avviso;
  $('#sqlAvviso').innerHTML = avviso ? icona('avviso') + '<div>' + esc(avviso) + '</div>' : '';
  return sql;
}

/** Cambia database; con `riesegui` rilancia la query (se c'e'), altrimenti lo fa chi chiama. */
async function scegliDatabase(nome, riesegui = true) {
  database = nome;
  try { localStorage.setItem(PREF_DATABASE, nome); } catch { /* modalita' privata */ }
  $('#database').value = nome;
  try { await disegnaDatabase(); } catch (e) { messaggioQuery(e.message, true); }
  aggiornaPulsanti();
  if (riesegui && $('#query').value.trim()) esegui();
}

/** Pillola in alto e banner «ambiente di prova» per la destinazione scelta. */
function disegnaPillola() {
  const s = statoSistema();
  const pillola = $('#statoViewpoint');
  pillola.className = 'pillola ' + (s.prova ? 'pillola-attenzione' : 'pillola-bene');
  pillola.innerHTML = '<span class="punto"></span>' + esc(s.prova ? s.breve + ' di prova' : s.breve + ' collegato');
  pillola.title = s.host || '';
  $('#inProva').hidden = !s.prova;
  $('#inProvaTesto').textContent = sistema === 'skytower'
    ? 'Questa pagina è collegata a uno SkyTower di prova: i file caricati da qui non vanno nell\'archivio vero.'
    : 'Questa pagina è collegata a un Viewpoint finto su questo PC: i file caricati da qui non arrivano a Trimble.';
  $('#sottoSistema').textContent = s.breve || 'Viewpoint';
  $('#carica').textContent = 'Carica su ' + (s.breve || 'Viewpoint');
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

/** Cambia destinazione: si riparte dalla radice (le cartelle di una non valgono nell'altra). */
function scegliSistema(id, sfoglia = true) {
  if (id === sistema) return;
  sistema = id;
  try { localStorage.setItem(PREF_SISTEMA, id); } catch { /* modalita' privata */ }
  $('#sotto').value = '';
  $('#esito').innerHTML = '';
  disegnaSistemi();
  if (sfoglia) apri([]);
}

// ── avvio ─────────────────────────────────────────────────────────────────
// ── viste per progetto (GET /api/estrazione/viste) ───────────────────────
let viste = { progetti: [] };

/** Riempie il menu dei progetti; `rifai` rilegge subito Viewpoint invece dei dati ricordati (2 minuti). */
async function caricaViste(rifai = false) {
  const nota = $('#vistaNota');
  try {
    viste = await api('/api/estrazione/viste' + (rifai ? '?rifai=1' : ''));
    const scelto = $('#vistaProgetto').value;
    $('#vistaProgetto').innerHTML = '<option value="">Scegli il progetto… (' + viste.progetti.length + ')</option>' + viste.progetti
      .map((p) => `<option value="${esc(p.codice)}">${esc(p.nome)}${p.sede ? ' — ' + esc(p.sede) : ''}</option>`).join('');
    if (viste.progetti.some((p) => p.codice === scelto)) $('#vistaProgetto').value = scelto;
    $('#rigaViste').hidden = false;
    nota.classList.remove('errore');
    nota.textContent = 'Progetti letti da Viewpoint alle ' + new Date(viste.aggiornato).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
      + ': quelli nuovi compaiono da soli.' + (viste.ambigui?.length ? ' Codici in più progetti, esclusi: ' + viste.ambigui.join(', ') + '.' : '');
  } catch (e) {
    // senza Viewpoint le viste non ci sono, ma il resto della pagina funziona
    $('#rigaViste').hidden = false;
    nota.classList.add('errore');
    nota.textContent = 'Viste non disponibili: ' + e.message;
  }
  disegnaVisteTipo();
}

function disegnaVisteTipo() {
  const p = viste.progetti.find((x) => x.codice === $('#vistaProgetto').value);
  $('#vistaTipo').disabled = !p;
  // Viste divise per gruppo (Commessa, Documenti Alyante, Clienti e fornitori, DMS: campo `gruppo` di
  // src/viste.js), nell'ordine in cui arrivano. Una vista senza gruppo (Ponte di una versione vecchia)
  // finisce in «Altre».
  const gruppi = new Map();
  for (const v of p?.viste || []) {
    const g = v.gruppo || 'Altre';
    if (!gruppi.has(g)) gruppi.set(g, []);
    gruppi.get(g).push(v);
  }
  $('#vistaTipo').innerHTML = '<option value="">Scegli la vista…</option>' + [...gruppi]
    .map(([g, elenco]) => `<optgroup label="${esc(g)}">` + elenco
      .map((v) => `<option value="${esc(v.chiave)}">${esc(v.nome)} · ${esc(v.database)}</option>`).join('') + '</optgroup>')
    .join('');
}

/** Applica la vista: query e database, nome del file, cartelle del progetto in «Dove caricarlo», poi esegue. */
async function apriVista() {
  const p = viste.progetti.find((x) => x.codice === $('#vistaProgetto').value);
  const v = p?.viste.find((x) => x.chiave === $('#vistaTipo').value);
  if (!v) return;
  $('#salvate').value = '';
  $('#elimina').hidden = true;
  $('#nomeQuery').value = v.nome + ' ' + p.codice;
  $('#query').value = v.query;
  $('#nomeFile').value = v.nome + ' ' + p.codice;
  if (v.database !== database) await scegliDatabase(v.database, false);
  // in Viewpoint si apre il progetto: l'elenco mostra le sue cartelle, dove caricare il risultato
  if (sistema === 'vfp' && statoSistema().pronto) {
    $('#sotto').value = 'Estrazioni SQL';
    apri([{ tipo: 'progetto', id: p.id, nome: p.nome }], false);
  }
  esegui();
}

$('#vistaProgetto').addEventListener('change', () => { disegnaVisteTipo(); });
$('#vistaTipo').addEventListener('change', apriVista);
$('#vistaAggiorna').addEventListener('click', () => caricaViste(true));

$('#esegui').addEventListener('click', esegui);
$('#query').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); esegui(); } });
$('#query').addEventListener('input', aggiornaPulsanti);
$('#sotto').addEventListener('input', aggiornaPulsanti);
$('#salvate').addEventListener('change', () => apriSalvata($('#salvate').value));
$('#database').addEventListener('change', () => scegliDatabase($('#database').value));
$('#salva').addEventListener('click', salva);
$('#elimina').addEventListener('click', elimina);
$('#scarica').addEventListener('click', scarica);
$('#carica').addEventListener('click', carica);
$('#formato').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => scegliFormato(b.dataset.formato)));

(async () => {
  const pillola = $('#statoViewpoint');
  const nonPronto = (motivo) => {
    pillola.className = 'pillola pillola-errore';
    pillola.innerHTML = '<span class="punto"></span>Non disponibile';
    $('#nonProntoMotivo').textContent = motivo;
    $('#nonPronto').hidden = false;
    $('#schedaQuery').hidden = true;
    $('#schedaTrimble').hidden = true;
  };
  try {
    const [sql, stato] = await Promise.all([disegnaDatabase(), api('/api/travaso/stato')]);
    // qui basta poter interrogare: la cartella dei file serve solo al Trasferimento
    if (!(sql.interrogabile ?? sql.pronto)) return nonPronto('Database: ' + (sql.motivoInterrogazione || sql.motivo) + '.');
    // basta una destinazione accesa; si riprende quella dell'ultima volta (o ?sistema= nell'indirizzo)
    sistemi = stato.sistemi || [];
    const pronti = sistemi.filter((s) => s.pronto);
    if (!pronti.length) return nonPronto('Nessuna destinazione collegata: ' + sistemi.map((s) => s.nome + ' — ' + (s.motivo || 'non collegato')).join('; ') + '.');
    let preferito = new URLSearchParams(location.search).get('sistema');
    try { preferito ||= localStorage.getItem(PREF_SISTEMA); } catch { /* modalita' privata */ }
    sistema = (pronti.find((s) => s.id === preferito) || pronti[0]).id;
    disegnaSistemi();
    salvate = (await api('/api/estrazione/query')).query || [];
    disegnaSalvate('');
    // arrivo dalla pagina Schema database: query e database gia' scritti nell'indirizzo
    const dalLink = new URLSearchParams(location.search);
    if (dalLink.get('query')) {
      if (dalLink.get('database') && dalLink.get('database') !== database) await scegliDatabase(dalLink.get('database'), false);
      $('#query').value = dalLink.get('query');
      esegui();
    }
    caricaViste();          // non si aspetta: Viewpoint puo' metterci qualche secondo
    apri([]);
    aggiornaPulsanti();
  } catch (e) {
    nonPronto(e.message + '.');
  }
})();
