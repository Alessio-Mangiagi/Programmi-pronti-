// "><(((º> sabusabu <º)))><"
// Pagina Commesse (solo admin): il registro unico della suite, modificabile
// sul posto. API: GET /api/commesse, PUT /api/commesse, POST /api/commesse/importa.
// Le righe si modificano nei campi; "Salva" manda tutto l'elenco (è il registro
// intero, non una riga per volta: poche decine di righe, nessuna concorrenza).
//
// Documenti delle commesse (07/12/2026, CONTRATTI §14): colonna «Email documenti» (solo la parte prima della @,
// il dominio è fisso) e colonna «Cartella» con il selettore delle cartelle del server (GET/POST /api/cartelle).
// Le regole di proposta (indirizzo e cartella predefinita) sono le stesse di shared/suite/suite_link.js: qui servono
// solo per far vedere subito il risultato, il controllo vero lo fa il server al salvataggio.

let commesse = [];
let sporco = false;
let me = null;
// dominio degli indirizzi e cartella base dei documenti, dal server (variabili SUITE_DOMINIO_DOCUMENTI e SUITE_DOCUMENTI_DIR)
let documenti = { dominio: 'documenti.cosedilspa.com', cartellaBase: '' };

const $ = (id) => document.getElementById(id);
const json = (r) => r.json().catch(() => ({}));
const STATI = [['attiva', 'Attiva'], ['sospesa', 'Sospesa'], ['chiusa', 'Chiusa']];
const VUOTA = { code: '', nome: '', stato: 'attiva', cliente: '', indirizzo: '', note: '', email: '', cartella: '' };
// parte prima della @ ammessa dal server (normalizzaEmailDocumenti): minuscole, cifre, . _ -, non ai bordi
const LOCALE_OK = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const norm = (code) => String(code || '').replace(/\s+/g, '').toUpperCase();

/** Parte prima della @ proposta dal codice (come emailProposta): "C-2024/015" -> "c-2024-015". Vuota senza codice. */
function propostaLocale(code) {
  return String(code || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');
}
const localeDi = (email) => String(email || '').split('@')[0];
/** Parte prima della @ che varrà davvero: quella scritta, altrimenti la proposta (il server fa lo stesso). */
const localeEffettivo = (c) => String(c.locale || '').trim().toLowerCase() || propostaLocale(c.code);

/** Nome della cartella predefinita (come nomeCartellaCommessa): caratteri vietati da Windows -> '-'. */
function nomeCartella(code) {
  const nome = String(code || '').replace(/\s+/g, ' ').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'commessa';
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(nome.split('.')[0]) ? `_${nome}` : nome;
}
const cartellaPredefinita = (code) => `${documenti.cartellaBase}\\${nomeCartella(code)}`;
const cartellaEffettiva = (c) => c.cartella || cartellaPredefinita(c.code);
const stessaCartella = (a, b) => String(a || '').replace(/\\+$/, '').toLowerCase() === String(b || '').replace(/\\+$/, '').toLowerCase();
/** True se la cartella è dentro la cartella base (quella condivisa in rete dall'installatore). */
const dentroBase = (p) => {
  const b = String(documenti.cartellaBase || '').toLowerCase().replace(/\\+$/, '');
  const x = String(p || '').toLowerCase();
  return !!b && (x === b || x.startsWith(b + '\\'));
};

/** Percorso lungo accorciato tenendo la fine (la parte che distingue le commesse): "…\Documenti commesse\101-003". */
function abbrevia(p, max = 30) {
  const s = String(p || '');
  if (s.length <= max) return s;
  const parti = s.split('\\');
  let fine = parti.pop();
  while (parti.length > 1 && fine.length + parti[parti.length - 1].length + 3 <= max) fine = `${parti.pop()}\\${fine}`;
  return `…\\${fine}`;
}

async function loadMe() {
  const r = await fetch('/api/me');
  if (r.status === 401) { window.location.href = '/login'; return false; }
  me = await r.json();
  if (!me.adminPortale) { window.location.href = '/'; return false; }
  $('userName').textContent = me.nome;
  $('avatar').textContent = iniz(me.nome);
  return true;
}

function esito(testo, errore) {
  const el = $('esito');
  el.textContent = testo;
  el.classList.toggle('err', !!errore);
  el.hidden = !testo;
}

// Avvisi del server dopo un salvataggio o un'importazione (cartelle non create, indirizzi cambiati): il registro è
// salvato, ma l'admin deve saperlo. Restano finché non si salva di nuovo.
function mostraAvvisi(lista) {
  const l = Array.isArray(lista) ? lista : [];
  $('avvisiLista').innerHTML = l.map((a) => `<li>${esc(a)}</li>`).join('');
  $('avvisi').hidden = !l.length;
}

function segnaSporco(v = true) {
  sporco = v;
  $('salva').disabled = !v;
}

function renderNumeri(meta) {
  $('kTot').textContent = commesse.length;
  $('kAttive').textContent = commesse.filter((c) => c.stato === 'attiva').length;
  $('kChiuse').textContent = commesse.filter((c) => c.stato !== 'attiva').length;
  $('kFonte').textContent = meta && meta.aggiornato ? `aggiornato ${new Date(meta.aggiornato).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} (${meta.fonte || 'manuale'})` : ' ';
}

// Contenuto della cella «Cartella»: percorso effettivo accorciato (completo nel title), «predefinita» se l'admin non
// ha scelto (si vede solo il nome: dove sta la cartella base lo dice la nota sotto la tabella), pulsante del selettore.
function cellaCartella(c, i) {
  const eff = cartellaEffettiva(c);
  const fuori = c.cartella && !dentroBase(c.cartella);
  const testo = c.cartella ? abbrevia(eff, 26) : `…\\${nomeCartella(c.code)}`;
  const tag = !c.cartella ? '<small class="tag">predefinita</small>'
    : fuori ? '<small class="tag fuori" title="Fuori dalla cartella base condivisa: i colleghi non la vedono dalla rete, se non la condividi a parte">non condivisa</small>'
      : '<small class="tag">scelta</small>';
  return `<span class="cart-val${fuori ? ' fuori' : ''}" title="${esc(eff)}">${esc(testo)}</span>`
    + `<span class="cart-sotto">${tag}<button type="button" class="b mini" data-cartella="${i}" title="Sceglie la cartella del server dove finiscono i documenti di questa commessa">Scegli…</button></span>`;
}

function rigaHtml(c, i) {
  const opt = STATI.map(([v, t]) => `<option value="${v}"${c.stato === v ? ' selected' : ''}>${t}</option>`).join('');
  return `<tr data-i="${i}" class="${c.nuova ? 'nuova' : ''} ${c.stato !== 'attiva' ? 'chiusa' : ''}">
    <td><input class="codice" data-campo="code" value="${esc(c.code)}" maxlength="40" placeholder="101-003" aria-label="Codice" /></td>
    <td><input data-campo="nome" value="${esc(c.nome)}" maxlength="200" placeholder="Nome della commessa" aria-label="Nome" /></td>
    <td><select data-campo="stato" aria-label="Stato">${opt}</select></td>
    <td><input data-campo="cliente" value="${esc(c.cliente)}" maxlength="200" aria-label="Cliente" /></td>
    <td><input data-campo="indirizzo" value="${esc(c.indirizzo)}" maxlength="300" aria-label="Indirizzo" /></td>
    <td><input data-campo="note" value="${esc(c.note)}" maxlength="500" aria-label="Note" /></td>
    <td class="c-mail"><span class="c-mail-in"><input class="locale" data-campo="locale" value="${esc(c.locale)}" maxlength="64" placeholder="${esc(propostaLocale(c.code) || 'codice')}" spellcheck="false" autocomplete="off" aria-label="Email documenti, parte prima della @" title="Indirizzo che riceve i documenti: ${esc(localeEffettivo(c) || '…')}@${esc(documenti.dominio)}" /><span class="dom">@${esc(documenti.dominio)}</span></span></td>
    <td class="c-cart">${cellaCartella(c, i)}</td>
    <td class="az"><button type="button" class="b rosso" data-del="${i}" title="Toglie la riga dal registro (le app che usano già questo codice non cambiano)">Togli</button></td>
  </tr>`;
}

function render() {
  const q = $('cerca').value.trim().toLowerCase();
  const visibili = commesse.map((c, i) => [c, i]).filter(([c]) =>
    !q || [c.code, c.nome, c.cliente, localeEffettivo(c)].some((v) => String(v || '').toLowerCase().includes(q)));
  $('righe').innerHTML = visibili.map(([c, i]) => rigaHtml(c, i)).join('');
  $('vuoto').hidden = commesse.length > 0;
}

async function carica() {
  const r = await fetch('/api/commesse');
  if (r.status === 403 || r.status === 401) { window.location.href = '/'; return; }
  const d = await json(r);
  if (d.documenti) documenti = d.documenti;
  $('notaBase').textContent = `${documenti.cartellaBase || 'Documenti commesse'}\\<codice>`;
  commesse = (d.commesse || []).map((c) => Object.assign({}, VUOTA, c, {
    // commessa già nel registro: l'indirizzo è deciso (salvato o proposto) e non segue più il codice
    locale: localeDi(c.email_effettiva || c.email), emailAMano: true,
  }));
  renderNumeri(d);
  render();
  segnaSporco(false);
}

// Controlli prima di salvare (il server rifà gli stessi): codici vuoti o doppi, parte prima della @ non valida,
// due commesse con lo stesso indirizzo. Rende il numero di problemi per tipo.
function controlla() {
  const visti = new Map();
  const indirizzi = new Map();   // parte prima della @ effettiva -> codice normalizzato
  let codici = 0, email = 0;
  for (const c of commesse) {
    const loc = localeEffettivo(c);
    if (!loc) continue;
    const k = norm(c.code);
    if (indirizzi.has(loc) && indirizzi.get(loc) !== k) indirizzi.set(loc, '#doppio');
    else if (!indirizzi.has(loc)) indirizzi.set(loc, k);
  }
  $('righe').querySelectorAll('tr').forEach((tr) => {
    const c = commesse[Number(tr.dataset.i)];
    const inp = tr.querySelector('input.codice');
    const k = norm(c.code);
    const male = !k || visti.has(k);
    inp.setAttribute('aria-invalid', male ? 'true' : 'false');
    if (male) codici++; else visti.set(k, true);
    const mail = tr.querySelector('input.locale');
    const scritto = String(c.locale || '').trim().toLowerCase();
    const loc = localeEffettivo(c);
    const maleMail = (scritto && (!LOCALE_OK.test(scritto) || scritto.includes('..'))) || (loc && indirizzi.get(loc) === '#doppio');
    mail.setAttribute('aria-invalid', maleMail ? 'true' : 'false');
    if (maleMail) email++;
  });
  return { codici, email };
}

// La riga cambiata dopo il codice: la proposta dell'indirizzo (righe nuove non toccate a mano) e la cartella predefinita.
function aggiornaDocumentiRiga(tr, c) {
  const mail = tr.querySelector('input.locale');
  if (c.nuova && !c.emailAMano) { c.locale = propostaLocale(c.code); mail.value = c.locale; }
  mail.placeholder = propostaLocale(c.code) || 'codice';
  mail.title = `Indirizzo che riceve i documenti: ${localeEffettivo(c) || '…'}@${documenti.dominio}`;
  tr.querySelector('td.c-cart').innerHTML = cellaCartella(c, Number(tr.dataset.i));
}

$('righe').addEventListener('input', (e) => {
  const tr = e.target.closest('tr');
  const campo = e.target.dataset.campo;
  if (!tr || !campo) return;
  const c = commesse[Number(tr.dataset.i)];
  c[campo] = e.target.value;
  if (campo === 'stato') tr.classList.toggle('chiusa', e.target.value !== 'attiva');
  // scritta a mano: non segue più il codice; svuotata: torna a seguirlo (vuota = proposta anche per il server)
  if (campo === 'locale') { c.emailAMano = !!e.target.value.trim(); aggiornaDocumentiRiga(tr, c); }
  if (campo === 'code') aggiornaDocumentiRiga(tr, c);
  segnaSporco(true);
  controlla();
});
$('righe').addEventListener('click', (e) => {
  const scegli = e.target.closest('button[data-cartella]');
  if (scegli) { apriSelettore(Number(scegli.dataset.cartella)); return; }
  const b = e.target.closest('button[data-del]');
  if (!b) return;
  commesse.splice(Number(b.dataset.del), 1);
  render();
  segnaSporco(true);
});
$('cerca').addEventListener('input', render);

$('aggiungi').addEventListener('click', () => {
  $('cerca').value = '';
  commesse.push(Object.assign({}, VUOTA, { nuova: true, locale: '', emailAMano: false }));
  render();
  segnaSporco(true);
  const ultimo = $('righe').querySelector('tr:last-child input.codice');
  if (ultimo) ultimo.focus();
});

$('salva').addEventListener('click', async () => {
  const errori = controlla();
  if (errori.codici) { esito(`${errori.codici} ${errori.codici === 1 ? 'riga ha' : 'righe hanno'} codice vuoto o doppio: correggi prima di salvare.`, true); return; }
  if (errori.email) { esito(`${errori.email} ${errori.email === 1 ? 'indirizzo non va' : 'indirizzi non vanno'}: solo lettere minuscole, cifre, punto, trattino e _, e ogni commessa con il suo. Correggi prima di salvare.`, true); return; }
  $('salva').disabled = true;
  mostraAvvisi([]);   // quelli del salvataggio di prima non valgono più
  // solo i campi del registro: locale/emailAMano/nuova e i campi *_effettiva restano nella pagina
  const lista = commesse.map((c) => ({
    code: c.code, nome: c.nome, stato: c.stato, cliente: c.cliente, indirizzo: c.indirizzo, note: c.note,
    email: String(c.locale || '').trim() ? `${String(c.locale).trim().toLowerCase()}@${documenti.dominio}` : '',
    cartella: c.cartella || '',
  }));
  const r = await fetch('/api/commesse', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commesse: lista }) });
  const d = await json(r);
  if (!r.ok) { esito(d.error || 'Salvataggio non riuscito', true); $('salva').disabled = false; return; }
  esito(`Registro salvato: ${d.commesse.length} commesse. Le app lo leggono subito.`);
  await carica();
  mostraAvvisi(d.avvisi);
});

$('importa').addEventListener('click', async () => {
  if (sporco && !confirm('Ci sono modifiche non salvate: l\'importazione le scarta. Continuo?')) return;
  $('importa').disabled = true;
  esito('Chiedo le commesse a InCampo, SkyTower e Magazzino…');
  const r = await fetch('/api/commesse/importa', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  const d = await json(r);
  $('importa').disabled = false;
  if (!r.ok) { esito(d.error || 'Importazione non riuscita', true); return; }
  const fonti = (d.fonti || []).map((f) => `${f.app}: ${f.stato === 'ok' ? f.n + ' lette' : f.stato}`).join(' · ');
  esito(`Importate: ${d.aggiunte} nuove, ${d.completate} completate. ${fonti}`);
  await carica();
  mostraAvvisi(d.avvisi);
});

// ---------------------------------------------------------------------------- selettore delle cartelle
// Finestra che naviga le cartelle del server (GET /api/cartelle) per la riga `sel.riga`. La scelta resta nella pagina
// finché non si preme «Salva», come gli altri campi.
const sel = { riga: -1, percorso: '', padre: null };

function esitoCart(testo, errore) {
  $('cartEsito').innerHTML = testo ? `<span class="${errore ? 'ko' : 'ok'}">${esc(testo)}</span>` : '';
}

/** Mostra il contenuto di `percorso` ('' = cartella base e unità). Rende '' se è andata, altrimenti il messaggio d'errore. */
async function vaiA(percorso) {
  $('cartNuovaForm').hidden = true;
  $('cartLista').innerHTML = '<li class="cart-vuota">Carico…</li>';
  // Accept JSON: il server rifiuta le letture di cartelle che non lo chiedono (difesa da un altro sito che apre l'indirizzo)
  const r = await fetch('/api/cartelle' + (percorso ? `?percorso=${encodeURIComponent(percorso)}` : ''), { headers: { Accept: 'application/json' } });
  const d = await json(r);
  if (r.status === 401 || r.status === 403) { window.location.href = '/'; return 'Riservato agli amministratori'; }
  if (!r.ok) { $('cartLista').innerHTML = ''; return d.error || 'Cartella non leggibile'; }
  sel.percorso = d.percorso || '';
  sel.padre = d.padre;
  if (d.cartellaBase) documenti.cartellaBase = d.cartellaBase;
  const radici = !sel.percorso;
  $('cartDove').textContent = radici ? 'Cartella base e unità del server' : sel.percorso;
  $('cartDove').title = sel.percorso;
  const voci = (d.cartelle || []).map((x) => {
    // la cartella base non ancora creata (si crea al primo salvataggio) non si apre
    const spenta = x.base && x.esiste === false;
    const nota = x.base ? `<small>${spenta ? 'cartella base, non ancora creata: nasce al primo salvataggio' : 'cartella base, condivisa in rete'}</small>` : x.unita ? '<small>unità</small>' : '';
    return `<li><button type="button" class="cart-voce${x.base ? ' base' : ''}${x.unita ? ' unita' : ''}" data-vai="${esc(x.percorso)}"${spenta ? ' disabled' : ''} title="${esc(x.percorso)}"><span class="cart-ic" aria-hidden="true"></span><span class="cart-nome">${esc(x.nome)}</span>${nota}</button></li>`;
  });
  if (!voci.length) voci.push('<li class="cart-vuota">Nessuna sottocartella. Puoi usare questa o crearne una con «Nuova cartella».</li>');
  if (d.troncato) voci.push('<li class="cart-vuota">Mostrate solo le prime 500 cartelle.</li>');
  $('cartLista').innerHTML = voci.join('');
  $('cartLista').scrollTop = 0;
  // «Usa questa cartella» e «Nuova cartella» solo dentro una cartella vera (non nell'elenco delle unità, non in C:\)
  const unitaIntera = /^[A-Za-z]:\\$/.test(sel.percorso);
  $('cartSu').disabled = radici;
  $('cartNuova').disabled = radici;
  $('cartUsa').disabled = radici || unitaIntera;
  $('cartUsa').title = unitaIntera ? 'Scegli una cartella, non un\'unità intera' : '';
  $('cartFuori').hidden = radici || dentroBase(sel.percorso);
  return '';
}

async function apriSelettore(i) {
  sel.riga = i;
  const c = commesse[i];
  const indirizzo = `${localeEffettivo(c) || '…'}@${documenti.dominio}`;
  $('cartSotto').innerHTML = `Commessa <b>${esc(c.code || 'nuova')}</b>: le email a <code>${esc(indirizzo)}</code> finiscono qui. Adesso: <code>${esc(cartellaEffettiva(c))}</code>${c.cartella ? '' : ' (predefinita)'}.`;
  esitoCart('');
  $('dlgCartella').showModal();
  // si parte dalla cartella scelta, altrimenti dalla cartella base; se non si apre, dall'elenco delle unità
  const errore = await vaiA(c.cartella || documenti.cartellaBase);
  if (errore) {
    await vaiA('');
    if (c.cartella) esitoCart(`${errore} Scegline un'altra.`, true);
  }
}

function scegli(valore) {
  const c = commesse[sel.riga];
  if (!c) return;
  // la cartella predefinita scelta a mano resta «predefinita»: così segue il codice se cambia
  c.cartella = valore && !stessaCartella(valore, cartellaPredefinita(c.code)) ? valore : '';
  $('dlgCartella').close();
  const tr = $('righe').querySelector(`tr[data-i="${sel.riga}"]`);
  if (tr) tr.querySelector('td.c-cart').innerHTML = cellaCartella(c, sel.riga);
  segnaSporco(true);
}

$('cartLista').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-vai]');
  if (!b) return;
  esitoCart('');
  const errore = await vaiA(b.dataset.vai);
  if (errore) esitoCart(errore, true);
});
$('cartSu').addEventListener('click', async () => {
  esitoCart('');
  const errore = await vaiA(sel.padre || '');
  if (errore) esitoCart(errore, true);
});
$('cartUsa').addEventListener('click', () => scegli(sel.percorso));
$('cartPredefinita').addEventListener('click', () => scegli(''));
$('cartAnnulla').addEventListener('click', () => $('dlgCartella').close());
$('cartNuova').addEventListener('click', () => {
  $('cartNuovaForm').hidden = false;
  $('cartNuovoNome').value = '';
  $('cartNuovoNome').focus();
});
$('cartNuovaAnnulla').addEventListener('click', () => { $('cartNuovaForm').hidden = true; });
$('cartNuovaForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nome = $('cartNuovoNome').value.trim();
  if (!nome) { $('cartNuovoNome').focus(); return; }
  const r = await fetch('/api/cartelle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ percorso: sel.percorso, nome }) });
  const d = await json(r);
  if (!r.ok) { esitoCart(d.error || 'Cartella non creata', true); return; }
  // si entra nella cartella appena creata: è quasi sempre quella da usare
  const errore = await vaiA(d.percorso);
  esitoCart(errore || `Cartella creata: ${d.percorso}`, !!errore);
});

$('logout').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' } }); window.location.href = '/login'; });
window.addEventListener('beforeunload', (e) => { if (sporco) { e.preventDefault(); e.returnValue = ''; } });

(async () => { if (await loadMe()) await carica(); })();
