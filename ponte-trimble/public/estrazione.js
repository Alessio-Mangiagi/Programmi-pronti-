// "><(((º> sabusabu <º)))><"
// Pagina «Estrazione SQL» (estrazione.html), 18/12/2026: query scritta a mano su SQL Server, in sola
// lettura, e il risultato caricato SEMPRE su Trimble (Viewpoint For Projects) come file.
//   1. La query  -> POST /api/estrazione/esegui (prime 500 righe in tabella)
//                   query salvate: GET/POST/DELETE /api/estrazione/query
//   2. Su Trimble -> GET /api/estrazione/cartelle (azienda > sede > progetto > cartelle)
//                   POST /api/estrazione/carica (file su Trimble) · POST /api/estrazione/file (scarica)
// Stato del database e permessi dell'utente SQL: GET /api/travaso/sql/stato. Niente framework;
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

function disegnaSalvate(scelta = '') {
  $('#salvate').innerHTML = '<option value="">Nuova query</option>' + salvate
    .slice().sort((a, b) => a.nome.localeCompare(b.nome, 'it'))
    .map((q) => `<option value="${esc(q.id)}">${esc(q.nome)}</option>`).join('');
  $('#salvate').value = scelta;
  $('#elimina').hidden = !scelta;
}

/** Apre una query salvata: testo, nome, formato e (se c'era) la cartella di Trimble dell'ultima volta. */
function apriSalvata(id) {
  const q = salvate.find((x) => x.id === id);
  $('#elimina').hidden = !q;
  if (!q) { $('#nomeQuery').value = ''; return; }
  $('#query').value = q.query;
  $('#nomeQuery').value = q.nome;
  if (!$('#nomeFile').value) $('#nomeFile').value = q.nome;
  scegliFormato(q.formato || 'xlsx');
  if (q.destinazione) {
    // si torna alla cartella di allora: la si mostra come scelta, senza risfogliare tutto l'albero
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
      id: $('#salvate').value || undefined, nome, query: $('#query').value, formato,
      destinazione: dove ? { tipo: dove.tipo, id: dove.id, sotto: $('#sotto').value.trim(), etichetta: percorso.map((p) => p.nome).join(' › ') } : null,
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
async function esegui() {
  const testo = $('#query').value.trim();
  if (!testo) return messaggioQuery('Scrivi la query.', true);
  $('#esegui').disabled = true;
  messaggioQuery('Eseguo…');
  try {
    const r = await invia('/api/estrazione/esegui', { query: testo });
    eseguita = testo;
    righeTotali = r.mostrate;
    $('#query').classList.remove('sbagliato');
    messaggioQuery(r.mostrate ? `${numero(r.mostrate)} righe${r.altre ? ' mostrate: ce ne sono altre, il file le avrà tutte' : ''}.` : 'La query va bene ma non restituisce righe.');
    const numerica = (c) => r.righe.length && r.righe.every((x) => x[c] == null || typeof x[c] === 'number');
    $('#risultato').hidden = !r.colonne.length;
    $('#risultato').innerHTML = `<table><caption class="nascosto-vista">Risultato della query</caption>
      <thead><tr>${r.colonne.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${r.righe.map((x) => `<tr>${r.colonne.map((c) => `<td${numerica(c) ? ' class="num"' : ''}>${esc(typeof x[c] === 'number' ? x[c].toLocaleString('it-IT') : x[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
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

// ── 2. su Trimble ─────────────────────────────────────────────────────────
// percorso = dove ci si trova in Viewpoint: [{tipo, id, nome}]. Solo un progetto o una cartella ricevono file.
let percorso = [];
let formato = 'xlsx';
const ICONE = { azienda: 'azienda', sede: 'azienda', progetto: 'progetto', cartella: 'cartella' };
const destinazione = () => { const q = percorso.at(-1); return q && (q.tipo === 'progetto' || q.tipo === 'cartella') ? q : null; };

function scegliFormato(f) {
  formato = f;
  $('#formato').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.formato === f)));
}

function briciole() {
  const passi = [{ nome: 'Trimble Viewpoint' }, ...percorso];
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
    const dati = await api('/api/estrazione/cartelle' + (qui ? '?tipo=' + qui.tipo + '&id=' + encodeURIComponent(qui.id) : ''));
    if (percorso !== nuovo) return;               // nel frattempo si e' cliccato altrove
    // una sola azienda o una sola sede: niente da scegliere, si scende da soli
    if (discesa && dati.voci.length === 1 && (dati.tipo === 'azienda' || dati.tipo === 'sede')) {
      const v = dati.voci[0];
      return apri([...percorso, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }
    elenco.innerHTML = dati.voci.length
      ? dati.voci.map((v, i) => `<li><button type="button" class="voce" data-i="${i}">${icona(ICONE[v.tipo] || 'cartella')}
          <span class="voce-testo"><span class="voce-nome">${esc(v.nome || '(senza nome)')}</span><span class="voce-dati">${esc(v.tipo)}</span></span>
          ${icona('freccia', 'icona entra')}</button></li>`).join('')
      : `<li class="vuoto"><strong>${destinazione() ? 'Nessuna sottocartella' : 'Niente qui dentro'}</strong>${destinazione() ? 'Il file andrà direttamente qui.' : 'Torna indietro e scegli un\'altra voce.'}</li>`;
    elenco.querySelectorAll('.voce').forEach((b) => b.addEventListener('click', () => {
      const v = dati.voci[Number(b.dataset.i)];
      apri([...percorso, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }));
  } catch (e) {
    elenco.innerHTML = `<li class="vuoto"><strong>Trimble non risponde</strong>${esc(e.message)}</li>`;
  }
  disegnaScelta();
}

function disegnaScelta() {
  const dove = destinazione();
  const piede = $('#scelta');
  piede.classList.toggle('fatta', Boolean(dove));
  $('#rigaSotto').hidden = !dove;
  $('#sottoNota').textContent = dove?.tipo === 'progetto' ? '(serve: in un progetto i file stanno dentro una cartella)' : '(facoltativo)';
  if (dove?.tipo === 'progetto' && !$('#sotto').value.trim()) $('#sotto').value = 'Estrazioni SQL';
  piede.innerHTML = dove
    ? icona('fatto') + `<span><span class="scelta-nome">Va in «${esc(dove.nome)}»</span><span class="scelta-dati">${esc(percorso.map((p) => p.nome).join(' › '))}</span></span>`
    : icona('progetto') + '<span><span class="scelta-nome">Scegli un progetto o una cartella di Trimble</span><span class="scelta-dati">Parti dall\'azienda e scendi fino al progetto.</span></span>';
  aggiornaPulsanti();
}

function aggiornaPulsanti() {
  const dove = destinazione();
  const pronta = Boolean(eseguita && righeTotali && $('#query').value.trim() === eseguita);
  $('#scarica').disabled = !pronta;
  $('#carica').disabled = !pronta || !dove || (dove.tipo === 'progetto' && !$('#sotto').value.trim());
  $('#messaggio').textContent = !eseguita ? 'Esegui prima la query.'
    : $('#query').value.trim() !== eseguita ? 'La query è cambiata: eseguila di nuovo.'
      : !righeTotali ? 'La query non restituisce righe.' : !dove ? 'Scegli dove metterlo in Trimble.' : '';
  $('#messaggio').classList.remove('errore');
}

/** Il file nel browser, per controllarlo prima di caricarlo. */
async function scarica() {
  $('#scarica').disabled = true;
  try {
    const res = await fetch('/api/estrazione/file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: eseguita, formato, nome: $('#nomeFile').value }) });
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
  $('#messaggio').textContent = 'Eseguo la query e carico su Trimble…';
  $('#esito').innerHTML = '';
  try {
    const r = await invia('/api/estrazione/carica', { query: eseguita, formato, nome: $('#nomeFile').value, tipo: dove.tipo, id: dove.id, sotto: $('#sotto').value.trim() });
    const come = r.esito === 'revisionato' ? 'come nuova revisione' : r.esito === 'identico' ? '(era già uguale)' : 'come documento nuovo';
    $('#esito').innerHTML = `<div class="avviso avviso-bene">${icona('fatto')}<div><strong>Caricato su Trimble ${esc(come)}:</strong>
      «${esc(r.file.nome)}», ${numero(r.righe)} righe${r.troncato ? ' (tetto raggiunto: TRAVASO_SQL_MAX_RIGHE)' : ''},
      in ${esc([...percorso.map((p) => p.nome), $('#sotto').value.trim()].filter(Boolean).join(' › '))}.</div></div>`;
    $('#messaggio').textContent = '';
  } catch (e) {
    $('#esito').innerHTML = `<div class="avviso avviso-errore">${icona('avviso')}<div><strong>Non caricato.</strong> ${esc(e.message)}</div></div>`;
    $('#messaggio').textContent = '';
  }
  aggiornaPulsanti();
}

// ── avvio ─────────────────────────────────────────────────────────────────
$('#esegui').addEventListener('click', esegui);
$('#query').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); esegui(); } });
$('#query').addEventListener('input', aggiornaPulsanti);
$('#sotto').addEventListener('input', aggiornaPulsanti);
$('#salvate').addEventListener('change', () => apriSalvata($('#salvate').value));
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
    const [sql, stato] = await Promise.all([api('/api/travaso/sql/stato'), api('/api/travaso/stato')]);
    if (!sql.pronto) return nonPronto('Database: ' + sql.motivo + '.');
    const vfp = (stato.sistemi || []).find((s) => s.id === 'vfp') || {};
    if (!vfp.pronto) return nonPronto('Trimble Viewpoint: ' + (vfp.motivo || 'non collegato') + '.');
    pillola.className = 'pillola ' + (vfp.prova ? 'pillola-attenzione' : 'pillola-bene');
    pillola.innerHTML = '<span class="punto"></span>' + (vfp.prova ? 'Viewpoint di prova' : 'Trimble collegato');
    pillola.title = vfp.host || '';
    $('#inProva').hidden = !vfp.prova;
    $('#inProvaTesto').textContent = 'Questa pagina è collegata a un Viewpoint finto su questo PC: i file caricati da qui non arrivano a Trimble.';
    $('#sqlDove').innerHTML = `Database <strong>${esc(sql.database)}</strong> su <strong>${esc(sql.server)}</strong> · solo lettura: SELECT o WITH, una istruzione`;
    const p = sql.permessi;
    const avviso = !p ? 'Non riesco a verificare i permessi dell\'utente SQL. Il Ponte legge soltanto, ma conviene un utente con il solo ruolo db_datareader.'
      : !p.soloLettura ? `L'utente SQL «${p.utente}» può anche scrivere nel database. Il Ponte legge soltanto e annulla ogni interrogazione, ma chiedi all'IT un utente con il solo ruolo db_datareader.` : '';
    $('#sqlAvviso').hidden = !avviso;
    $('#sqlAvviso').innerHTML = avviso ? icona('avviso') + '<div>' + esc(avviso) + '</div>' : '';
    salvate = (await api('/api/estrazione/query')).query || [];
    disegnaSalvate('');
    apri([]);
    aggiornaPulsanti();
  } catch (e) {
    nonPronto(e.message + '.');
  }
})();
