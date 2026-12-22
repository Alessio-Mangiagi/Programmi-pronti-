// "><(((º> sabusabu <º)))><"
// Pagina «Schema database» (schema.html). Legge GET /api/estrazione/schema?database= (tabelle, moduli,
// spiegazioni) e, aprendo una tabella, GET /api/estrazione/schema/colonne. Filtri tutti nel browser:
// modulo, testo, «solo con dati», «solo spiegate». «Prova» apre Estrazione SQL con la query già scritta
// (estrazione.html?database=…&query=…). L'elenco dei database viene da /api/travaso/sql/stato.
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const numero = (n) => Number(n || 0).toLocaleString('it-IT');

async function api(percorso) {
  const res = await fetch(percorso);
  const dati = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
  return dati;
}

let schema = null;         // risposta di /api/estrazione/schema
let modulo = '';           // modulo scelto ('' = tutti)
const MAX_RIGHE = 400;     // righe disegnate per volta: Alyante ha 3.362 tabelle

function errore(testo) {
  $('#errore').hidden = !testo;
  $('#erroreTesto').textContent = testo || '';
}

function pillola(classe, testo) {
  $('#statoSchema').className = 'pillola ' + classe;
  $('#statoSchema').innerHTML = '<span class="punto"></span>' + esc(testo);
}

// ── database ────────────────────────────────────────────────────────────
async function disegnaDatabases() {
  const sql = await api('/api/travaso/sql/stato');
  const elenco = sql.databases || [];
  const scatola = $('#databases');
  scatola.innerHTML = elenco.map((d) => `<button type="button" role="radio" aria-checked="false" data-db="${esc(d)}">${esc(d)}</button>`).join('');
  scatola.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => caricaSchema(b.dataset.db)));
  const voluto = new URLSearchParams(location.search).get('database');
  return elenco.find((d) => d === voluto) || elenco[0] || '';
}

async function caricaSchema(database) {
  $('#databases').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.db === database)));
  pillola('pillola-corso', 'Lettura di ' + database + '…');
  $('#tabelle').innerHTML = '<tr><td colspan="6" class="vuoto">Lettura dello schema…</td></tr>';
  errore('');
  try {
    schema = await api('/api/estrazione/schema?database=' + encodeURIComponent(database));
    modulo = '';
    const conDati = schema.tabelle.filter((t) => t.righe > 0).length;
    $('#riassunto').textContent = `${database} · ${numero(schema.tabelle.length)} tabelle, ${numero(conDati)} con dati, ${schema.moduli.length} moduli · letto alle `
      + new Date(schema.aggiornato).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    pillola('pillola-bene', database);
    disegnaModuli();
    disegnaTabelle();
  } catch (e) {
    pillola('pillola-errore', 'Non disponibile');
    errore('Non riesco a leggere lo schema: ' + e.message);
    $('#tabelle').innerHTML = '';
  }
}

// ── moduli: schede cliccabili, ordinate per righe ───────────────────────
function disegnaModuli() {
  const soloDati = $('#soloDati').checked;
  const moduli = schema.moduli.filter((m) => !soloDati || m.conDati > 0);
  $('#moduli').innerHTML = `<button type="button" class="sch-modulo${modulo ? '' : ' scelto'}" data-m="">
      <span class="sch-modulo-codice">Tutti</span><span class="sch-modulo-nome">tutti i moduli</span></button>`
    + moduli.map((m) => `<button type="button" class="sch-modulo${m.codice === modulo ? ' scelto' : ''}" data-m="${esc(m.codice)}" title="${esc(m.descrizione)}">
      <span class="sch-modulo-codice">${esc(m.codice)}</span>
      <span class="sch-modulo-nome">${esc(m.nome || 'senza spiegazione')}</span>
      <span class="sch-modulo-dati">${numero(m.tabelle)} tabelle · ${numero(m.conDati)} con dati · ${numero(m.righe)} righe</span>
    </button>`).join('');
  $('#moduli').querySelectorAll('.sch-modulo').forEach((b) => b.addEventListener('click', () => {
    modulo = b.dataset.m;
    disegnaModuli();
    disegnaTabelle();
  }));
}

// ── tabelle ─────────────────────────────────────────────────────────────
function filtrate() {
  const testo = $('#cerca').value.trim().toLowerCase();
  const soloDati = $('#soloDati').checked;
  const soloSpiegate = $('#soloSpiegate').checked;
  return schema.tabelle.filter((t) => (!modulo || t.modulo === modulo)
    && (!soloDati || t.righe > 0)
    && (!soloSpiegate || t.spiegazione)
    && (!testo || t.nome.toLowerCase().includes(testo) || (t.spiegazione || '').toLowerCase().includes(testo)));
}

function disegnaTabelle() {
  if (!schema) return;
  const m = schema.moduli.find((x) => x.codice === modulo);
  $('#moduloScelto').textContent = m ? `${m.codice} — ${m.nome || 'senza spiegazione'}${m.descrizione ? ': ' + m.descrizione : ''}` : 'Tutti i moduli';
  const elenco = filtrate();
  $('#conteggio').textContent = '(' + numero(elenco.length) + ')';
  const righe = elenco.slice(0, MAX_RIGHE).map((t, i) => `<tr data-i="${i}">
      <td><strong>${esc(t.nome)}</strong></td>
      <td>${esc(t.modulo)}</td>
      <td>${t.spiegazione ? esc(t.spiegazione.replace(/^Dal nome: /, '')) + ` <span class="sch-etichetta ${t.verificata ? 'sch-verificata' : ''}">${t.verificata ? 'verificata' : 'dal nome'}</span>` : '<span class="sch-vuota">—</span>'}</td>
      <td class="destra">${numero(t.righe)}</td>
      <td class="destra">${numero(t.colonne)}</td>
      <td class="sch-azioni"><button type="button" class="sch-link" data-azione="colonne">Colonne</button>
        <a class="sch-link" href="estrazione.html?database=${encodeURIComponent(schema.database)}&query=${encodeURIComponent('SELECT TOP 100 * FROM [' + t.nome + ']')}">Prova</a></td>
    </tr>`);
  $('#tabelle').innerHTML = righe.length
    ? righe.join('') + (elenco.length > MAX_RIGHE ? `<tr><td colspan="6" class="vuoto">Altre ${numero(elenco.length - MAX_RIGHE)} tabelle: scegli un modulo o cerca per vederle.</td></tr>` : '')
    : '<tr><td colspan="6" class="vuoto"><strong>Nessuna tabella</strong>Togli un filtro o cerca un\'altra parola.</td></tr>';
  $('#tabelle').querySelectorAll('[data-azione="colonne"]').forEach((b) => b.addEventListener('click', () => {
    const tr = b.closest('tr');
    apriColonne(tr, elenco[Number(tr.dataset.i)]);
  }));
}

/** Sotto la riga della tabella, le sue colonne (chiave primaria segnata). Secondo clic: si chiude. */
async function apriColonne(tr, t) {
  const aperta = tr.nextElementSibling?.classList.contains('sch-colonne');
  if (aperta) { tr.nextElementSibling.remove(); return; }
  const riga = document.createElement('tr');
  riga.className = 'sch-colonne';
  riga.innerHTML = '<td colspan="6">Lettura delle colonne…</td>';
  tr.after(riga);
  try {
    const c = await api('/api/estrazione/schema/colonne?database=' + encodeURIComponent(schema.database) + '&tabella=' + encodeURIComponent(t.nome));
    riga.innerHTML = `<td colspan="6"><ul class="sch-elenco-colonne">${c.colonne.map((x) => `<li${x.chiave ? ' class="chiave"' : ''}>
        <strong>${esc(x.nome)}</strong> <span>${esc(x.tipo)}${x.lunghezza > 0 && /char|binary/.test(x.tipo) ? '(' + x.lunghezza + ')' : ''}${x.chiave ? ' · chiave' : ''}${x.vuota ? '' : ' · obbligatoria'}</span></li>`).join('')}</ul></td>`;
  } catch (e) {
    riga.innerHTML = `<td colspan="6" class="dettaglio">${esc(e.message)}</td>`;
  }
}

let attesa = null;
$('#cerca').addEventListener('input', () => { clearTimeout(attesa); attesa = setTimeout(disegnaTabelle, 150); });
$('#soloDati').addEventListener('change', () => { disegnaModuli(); disegnaTabelle(); });
$('#soloSpiegate').addEventListener('change', disegnaTabelle);

(async () => {
  try {
    const db = await disegnaDatabases();
    if (!db) throw new Error('nessun database in TRAVASO_SQL_DATABASE');
    await caricaSchema(db);
  } catch (e) {
    pillola('pillola-errore', 'Non disponibile');
    errore(e.message);
  }
})();
