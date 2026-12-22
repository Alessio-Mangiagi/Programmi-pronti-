// Pagina "Scarica da Field View": tre scelte (progetto, periodo, quali form), un
// bottone, un elenco con "Scarica PDF". Niente framework, JS in file esterno (CSP).
const $ = (sel) => document.querySelector(sel);
const messaggio = $('#messaggio');
const corpo = $('#tabellaForm');

const PREF = 'ponte-trimble:fieldview';
let form = [];
let totale = 0;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(percorso) {
  const res = await fetch(percorso);
  const dati = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
  return dati;
}

function avvisa(testo, errore = false) {
  messaggio.textContent = testo;
  messaggio.classList.toggle('errore', errore);
}

// ── date ──────────────────────────────────────────────────────────────────
// Giorno locale, non toISOString: di sera l'UTC e' gia' "domani" o ancora "ieri".
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// Stesso giorno N mesi dopo (o prima), oppure l'ultimo del mese: e' la regola con cui il
// server misura i tre mesi (piuMesi in src/trimble/fieldview-lettura.js). Devono restare uguali.
function piuMesi(data, mesi) {
  const r = new Date(data.getFullYear(), data.getMonth() + mesi, 1);
  r.setDate(Math.min(data.getDate(), new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
  return r;
}

function periodo(sigla) {
  const oggi = new Date();
  const al = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate());
  let dal;
  if (sigla === '7g') {
    dal = new Date(al);
    dal.setDate(dal.getDate() - 6);
  } else {
    // Il primo giorno che il server accetta: il periodo deve finire prima di "dal + N mesi".
    // Un solo "+1 giorno" non basta a fine mese (30/11 -> 31/08, e 31/08 + 3 mesi e' il 30/11).
    const mesi = sigla === '3m' ? 3 : 1;
    dal = piuMesi(al, -mesi);
    do { dal.setDate(dal.getDate() + 1); } while (piuMesi(dal, mesi) <= al);
  }
  $('#dal').value = iso(dal);
  $('#al').value = iso(al);
  segnaPeriodo(sigla);
}

function segnaPeriodo(sigla) {
  document.querySelectorAll('[data-periodo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.periodo === sigla)));
}

const dataLeggibile = (testo) => {
  if (!testo) return '—';
  const d = new Date(testo);
  return Number.isNaN(d.getTime()) ? testo : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// ── preferenze: il progetto e le spunte restano quelli dell'ultima volta ──
const leggiPref = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } };
const salvaPref = () => {
  try {
    localStorage.setItem(PREF, JSON.stringify({
      progetto: progettoScelto(), soloNc: $('#soloNc').checked, soloAperti: $('#soloAperti').checked,
    }));
  } catch { /* modalita' privata: si continua senza ricordare */ }
};

// ── progetto: menu se Field View li elenca, altrimenti campo libero ───────
const progettoScelto = () => ($('#progettoScelta').hidden ? $('#progetto').value : $('#progettoScelta').value).trim();

async function caricaProgetti(predefinito) {
  try {
    const { progetti } = await api('/api/fieldview/progetti');
    if (!progetti.length) return;
    const menu = $('#progettoScelta');
    menu.innerHTML = '<option value="">— scegli il progetto —</option>' + progetti
      .map((p) => '<option value="' + esc(p.id) + '"' + (p.id === predefinito ? ' selected' : '') + '>' +
        esc(p.nome ? p.nome + ' (' + p.id + ')' : p.id) + '</option>')
      .join('');
    menu.hidden = false;
    $('#progetto').hidden = true;
    $('label[for="progetto"]').htmlFor = 'progettoScelta';   // l'etichetta segue il controllo visibile
  } catch {
    // Elenco non disponibile su questo tenant: resta il campo dove scrivere il codice.
  }
}

// ── ricerca ───────────────────────────────────────────────────────────────
async function cerca(ev) {
  ev.preventDefault();
  const progetto = progettoScelto();
  const dal = $('#dal').value;
  const al = $('#al').value;
  if (!progetto) return avvisa('Indica il progetto.', true);
  if (!dal || !al) return avvisa('Indica il periodo: data di inizio e di fine.', true);

  const bottone = $('#cercaForm');
  bottone.disabled = true;
  bottone.textContent = 'Cerco…';
  avvisa('Chiedo l\'elenco a Field View…');
  salvaPref();
  try {
    const parametri = new URLSearchParams({ progetto, dal, al });
    if ($('#soloNc').checked) parametri.set('soloNc', '1');
    if ($('#soloAperti').checked) parametri.set('soloAperti', '1');
    const dati = await api('/api/fieldview/form?' + parametri);
    form = dati.form;
    totale = dati.totale;
    $('#filtro').value = '';
    $('#risultati').hidden = false;
    disegna();
    avvisa('');
    $('#risultati').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    avvisa(e.message, true);
  } finally {
    bottone.disabled = false;
    bottone.textContent = 'Cerca i form';
  }
}

function disegna() {
  const testo = $('#filtro').value.trim().toLowerCase();
  const visibili = form.filter((f) => !testo ||
    [f.id, f.tipo, f.titolo, f.posizione, f.stato].some((v) => String(v || '').toLowerCase().includes(testo)));

  $('#conteggio').textContent = '· ' + (visibili.length === form.length ? form.length : visibili.length + ' di ' + form.length) +
    (totale > form.length ? ' (esclusi dalle spunte: ' + (totale - form.length) + ')' : '');

  if (!visibili.length) {
    corpo.innerHTML = '<tr><td colspan="5" class="vuoto">' + (form.length
      ? 'Nessun form corrisponde alla ricerca.'
      : totale ? 'Nel periodo ci sono ' + totale + ' form, ma nessuno rientra nelle spunte scelte.'
        : 'Nessun form creato in questo periodo. Prova un periodo diverso.') + '</td></tr>';
    return;
  }

  corpo.innerHTML = visibili.map((f) =>
    '<tr>' +
      '<td><strong>' + esc(f.id) + '</strong>' +
        '<span class="riga-file">' + esc(f.titolo || f.tipo || '') + '</span>' +
        (f.nonConformita ? '<span class="riga-file"><span class="badge badge-corso">controllo qualità</span></span>' : '') + '</td>' +
      '<td>' + (f.wbs.length ? esc(f.wbs.join(' › ')) : '—') + '</td>' +
      '<td><span class="badge ' + (f.aperto ? 'badge-ambra' : 'badge-ok') + '">' + esc(f.stato || '—') + '</span></td>' +
      '<td>' + esc(dataLeggibile(f.dataStato || f.creato)) + '</td>' +
      '<td><div class="azioni"><button type="button" data-pdf="' + esc(f.id) + '">Scarica PDF</button>' +
        '<span class="esito-riga" aria-live="polite"></span></div></td>' +
    '</tr>').join('');
}

// ── scarico del PDF ───────────────────────────────────────────────────────
// fetch e non un link diretto: Field View genera il PDF al momento e puo' fallire;
// cosi' l'errore resta nella riga invece di aprire una pagina con del JSON.
async function scarica(bottone) {
  const id = bottone.dataset.pdf;
  const esito = bottone.parentElement.querySelector('.esito-riga');
  bottone.disabled = true;
  bottone.textContent = 'Preparo il PDF…';
  esito.textContent = '';
  esito.className = 'esito-riga';
  try {
    const res = await fetch('/api/fieldview/form/' + encodeURIComponent(id) + '/pdf');
    if (!res.ok) {
      const dati = await res.json().catch(() => ({}));
      throw new Error(dati.errore || 'errore ' + res.status);
    }
    const indirizzo = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = indirizzo;
    link.download = 'FieldView-' + id + '.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(indirizzo), 60000);
    esito.textContent = 'scaricato';
    esito.classList.add('ok');
  } catch (e) {
    esito.textContent = e.message;
    esito.classList.add('ko');
  } finally {
    bottone.disabled = false;
    bottone.textContent = 'Scarica PDF';
  }
}

// ── avvio ─────────────────────────────────────────────────────────────────
$('#ricerca').addEventListener('submit', cerca);
$('#filtro').addEventListener('input', disegna);
document.addEventListener('click', (ev) => {
  const bottone = ev.target.closest('button');
  if (bottone?.dataset.periodo) periodo(bottone.dataset.periodo);
  else if (bottone?.dataset.pdf) scarica(bottone);
});
for (const id of ['#dal', '#al']) $(id).addEventListener('input', () => segnaPeriodo(''));

(async () => {
  const pref = leggiPref();
  $('#soloNc').checked = Boolean(pref.soloNc);
  $('#soloAperti').checked = Boolean(pref.soloAperti);
  periodo('1m');

  const badge = $('#statoFieldView');
  try {
    const stato = await api('/api/fieldview/stato');
    const predefinito = pref.progetto || stato.progettoPredefinito || '';
    $('#progetto').value = predefinito;
    if (!stato.configurato) {
      badge.textContent = 'Field View: non collegato';
      $('#cercaForm').disabled = true;
      avvisa('Field View non è ancora collegato (' + stato.motivo + '). Serve l\'intervento dell\'amministratore.', true);
      return;
    }
    badge.textContent = 'Field View: collegato';
    badge.className = 'badge badge-ok';
    caricaProgetti(predefinito);
  } catch (e) {
    badge.textContent = 'Field View: ' + e.message;
    badge.className = 'badge badge-errore';
  }
})();
