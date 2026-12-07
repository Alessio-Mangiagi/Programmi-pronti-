// "><(((º> sabusabu <º)))><"
// Pagina «Moduli» (area Documenti, voce 63 del 01/12/2026): da un documento caricato o da un allegato della posta
// si compila una maschera di moduli/<id>.json (rotte /api/moduli/... di vfp_gui.py sopra moduli.py). Prima legge
// il PC; Claude interviene solo sui campi mancanti e solo se MODULI_AI lo permette (con "conferma" serve la
// spunta). L'utente rivede, salva la bozza o conferma: alla conferma nasce il PDF del modulo e i dati del fornitore
// vanno nella sua anagrafica. Le maschere vere arriveranno come altri file JSON: la pagina le elenca da sola.
// Origini del documento (07/12/2026 anche cartella e DMS): file caricato, allegato della posta, file di una cartella
// di MODULI_CARTELLE (numero della cartella + percorso relativo), documento del DMS di origine (id, sola lettura).
// Il server non accetta mai un percorso del disco dalla pagina: solo riferimenti che ha mostrato lui.
'use strict';

const mo = {
  info: null,        // risposta di /api/moduli: moduli, ai, ai_chiave, recenti, estensioni, max_mb, cartelle, dms
  aperto: null,      // {record, modulo, sezioni, esito?} del modulo compilato aperto
  dirty: false,
  dmsPercorso: [],   // cartelle aperte nel DMS, dalla radice: [{id, nome}] (le briciole sopra l'elenco)
};
const MO_ORIGINI = { caricamento: 'File caricato', posta: 'Allegato della posta', cartella: 'Cartella', dms: 'DMS' };

// da dove viene ogni valore: lo si dice accanto al campo, così chi controlla sa cosa ricontrollare
const MO_FONTI = {
  locale: ['b-ok', 'dal documento'], ai: ['b-warn', 'letto da Claude'], manuale: ['b-mute', 'scritto a mano'],
  anagrafica: ['b-info', 'anagrafica fornitore'], fisso: ['b-mute', 'fisso'],
};
const moData = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

// ------------------------------------------------------------------ elenco e nuovo modulo

async function loadModuli() {
  $('#moError').hidden = true;
  try {
    mo.info = await api('/api/moduli');
  } catch (e) {
    $('#moError').textContent = e.message;
    $('#moError').hidden = false;
    return;
  }
  const sel = $('#moModulo');
  const scelto = sel.value;
  sel.innerHTML = mo.info.moduli.map((m) => `<option value="${esc(m.id)}">${esc(m.nome)}</option>`).join('');
  if (scelto && mo.info.moduli.some((m) => m.id === scelto)) sel.value = scelto;
  $('#moNessuno').hidden = mo.info.moduli.length > 0;
  $('#moFile').accept = mo.info.estensioni.join(',');
  $('#moFileHint').textContent = `PDF, Word (.docx), testo o foto, fino a ${mo.info.max_mb} MB.`;
  // Claude: con "no" o senza chiave non si propone; con "auto" lavora da solo; con "conferma" decide la spunta
  const ai = mo.info.ai;
  $('#moAiBox').hidden = ai === 'no' || !mo.info.ai_chiave;
  $('#moAi').disabled = ai === 'auto';
  $('#moAi').checked = ai === 'auto';
  $('#moAiHint').textContent = ai === 'auto'
    ? 'Impostazione «auto»: i campi che il PC non trova li completa Claude (il documento viene inviato ad Anthropic).'
    : 'Solo per i campi che il PC non trova, e solo con questa spunta: il documento viene inviato ad Anthropic.';
  // origini facoltative: pulsante solo se configurate (MODULI_CARTELLE nel .env o cartelle delle commesse del
  // registro della suite; DMS_TIPO e credenziali del DMS)
  const cartelle = mo.info.cartelle || [];
  $('#moCartellaBtn').hidden = !cartelle.length;
  const selC = $('#moCartellaSel');
  const sceltaC = selC.value;
  selC.innerHTML = cartelle.map((c) => `<option value="${c.n}">${esc(c.nome)}</option>`).join('');
  if (sceltaC && cartelle.some((c) => String(c.n) === sceltaC)) selC.value = sceltaC;
  $('#moCartellaSelBox').hidden = cartelle.length < 2;   // una sola cartella: il selettore non serve
  $('#moDmsBtn').hidden = !mo.info.dms;
  $('#moDmsBtnTxt').textContent = mo.info.dms ? `Scegli da ${mo.info.dms}` : 'Scegli dal DMS';
  if (!cartelle.length) $('#moCartellaBox').hidden = true;
  if (!mo.info.dms) $('#moDmsBox').hidden = true;
  renderModuliRecenti();
  if (isAdmin()) loadPostaCommesse();
}

// ------------------------------------------------------------------ posta delle commesse (solo admin)
// Ricevitore di <codice>@documenti.cosedilspa.com (ricevitore_posta.py): gli allegati finiscono nelle cartelle delle
// commesse, che qui sopra compaiono come origine «cartella». La scheda serve all'admin per vedere cosa e' arrivato e
// cosa e' finito in quarantena (allegato pericoloso, mittente falsificato, antivirus), con il motivo.
async function loadPostaCommesse() {
  let d;
  try { d = await api('/api/posta-commesse'); } catch { return; }
  const box = $('#moPostaCommesse');
  box.hidden = !d.attiva && !d.registro.length;   // ricevitore mai acceso: la scheda non serve
  if (box.hidden) return;
  $('#moPcStato').textContent = d.attivo
    ? `Ricevitore attivo sulla porta ${d.porta}: indirizzi <codice>@${d.dominio}.`
    : `Ricevitore spento${d.errore ? `: ${d.errore}` : ''}. Le email gia' ricevute restano qui sotto.`;
  $('#moPcEmpty').hidden = d.registro.length > 0;
  const esiti = { consegnata: ['b-ok', 'Consegnata'], quarantena: ['b-err', 'Quarantena'] };
  $('#moPc').innerHTML = d.registro.map((r) => {
    const [c, l] = esiti[r.esito] || ['b-mute', r.esito];
    return `<tr><td>${esc(fmtFull(r.data))}</td><td class="mono small">${esc(r.mittente)}</td><td>${esc(r.commesse || r.destinatari)}</td>
      <td>${esc(r.oggetto)}</td><td>${esc(r.allegati)}</td>
      <td><span class="badge ${c}" title="${esc(r.motivo)}">${esc(l)}</span>${r.motivo ? `<div class="hint">${esc(r.motivo)}</div>` : ''}</td></tr>`;
  }).join('');
}

function renderModuliRecenti() {
  const righe = mo.info ? mo.info.recenti : [];
  $('#moRecentiEmpty').hidden = righe.length > 0;
  const stato = { bozza: ['b-warn', 'Bozza'], confermato: ['b-ok', 'Confermato'] };
  $('#moRecenti').innerHTML = righe.map((r) => {
    const [c, l] = stato[r.stato] || ['b-mute', r.stato];
    return `<tr>
      <td>${esc(fmtFull(r.creato))}</td><td>${esc(r.modulo_nome)}</td><td>${esc(r.nome_file || '')}</td>
      <td>${esc(MO_ORIGINI[r.origine] || r.origine || '')}</td><td>${esc(r.utente || '')}</td>
      <td>${r.stato === 'bozza' && r.mancanti ? (r.mancanti === 1 ? '1 campo' : `${fmtNum(r.mancanti)} campi`) : '—'}</td>
      <td><span class="badge ${c}">${esc(l)}</span></td>
      <td><button class="btn btn-ghost btn-sm" type="button" data-mo-apri="${esc(r.id)}">Apri</button></td></tr>`;
  }).join('');
}

$('#moRecenti').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mo-apri]');
  if (!b) return;
  try { apriModulo(await api(`/api/moduli/record?id=${encodeURIComponent(b.dataset.moApri)}`)); } catch (err) { toast(err.message, 'err'); }
});

$('#moCarica').addEventListener('click', async () => {
  const file = $('#moFile').files[0];
  if (!file) { toast('Scegli prima il documento da leggere.', 'info'); return; }
  if (!$('#moModulo').value) { toast('Nessun modulo disponibile.', 'info'); return; }
  const btn = $('#moCarica');
  setLoading(btn, true);
  try {
    // corpo = il file così com'è (come i documenti dei mezzi): niente limite JSON, letto a blocchi dal server
    const q = new URLSearchParams({ modulo: $('#moModulo').value, nome: file.name, ai: $('#moAi').checked ? '1' : '0' });
    const res = await fetch(`/api/moduli/carica?${q}`, { method: 'POST', headers: { 'X-VFP-UI': '1', 'Content-Type': 'application/octet-stream' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { window.location.replace('/login.html'); return; }
    if (!res.ok) throw new Error(data.error || `errore ${res.status}`);
    $('#moFile').value = '';
    apriModulo(data);
  } catch (e) {
    toast(`Lettura non riuscita: ${e.message}`, 'err', 8000);
  } finally {
    setLoading(btn, false);
  }
});

// un solo riquadro di scelta aperto alla volta (posta, cartella, DMS): ridurre la pagina a quello che serve
function moApriScelta(id) {
  $$('#moHome .mo-scelta').forEach((el) => { el.hidden = el.id !== id; });
}

// compila il modulo scelto da un documento indicato per riferimento (posta, cartella, DMS) e lo apre
async function moCompilaDa(btn, url, rif) {
  if (!$('#moModulo').value) { toast('Nessun modulo disponibile.', 'info'); return; }
  setLoading(btn, true);
  try {
    apriModulo(await api(url, { method: 'POST', body: { modulo: $('#moModulo').value, ai: $('#moAi').checked, ...rif } }));
  } catch (err) {
    toast(`Lettura non riuscita: ${err.message}`, 'err', 8000);
  } finally {
    setLoading(btn, false);
  }
}

$('#moPostaBtn').addEventListener('click', async () => {
  const btn = $('#moPostaBtn');
  setLoading(btn, true);
  try {
    const { allegati } = await api('/api/moduli/posta');
    moApriScelta('moPostaBox');
    $('#moPostaEmpty').hidden = allegati.length > 0;
    $('#moPosta').innerHTML = allegati.map((a) => `<tr><td>${esc(a.nome)}</td><td class="muted small mono">${esc(a.email)}</td>
      <td>${esc(fmtSize(a.byte))}</td><td><button class="btn btn-ghost btn-sm" type="button" data-mo-rif="${esc(a.rif)}">Compila</button></td></tr>`).join('');
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    setLoading(btn, false);
  }
});

$('#moPosta').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mo-rif]');
  if (b) moCompilaDa(b, '/api/moduli/da-posta', { rif: b.dataset.moRif });
});

// ------------------------------------------------------------------ origine «cartella» (MODULI_CARTELLE)

async function loadCartella() {
  const n = $('#moCartellaSel').value || '0';
  const cerca = $('#moCartellaCerca').value.trim();
  try {
    const d = await api(`/api/moduli/cartella?${new URLSearchParams({ n, cerca })}`);
    $('#moCartellaEmpty').hidden = d.file.length > 0;
    $('#moCartellaEmpty').textContent = cerca ? 'Nessun documento con questo nome.' : 'Nessun documento leggibile in questa cartella.';
    // più recenti prima: le scansioni appena arrivate sono in cima; oltre il limite si cerca per nome
    $('#moCartellaInfo').textContent = `${d.nome}: ${d.file.length === 1 ? '1 documento' : `${fmtNum(d.file.length)} documenti`}, i più recenti prima.`
      + (d.troncato ? ' Ce ne sono altri: cerca per nome per trovarli.' : '');
    $('#moCartella').innerHTML = d.file.map((f) => {
      const i = f.rel.lastIndexOf('/');
      const nome = i >= 0 ? `<span class="muted">${esc(f.rel.slice(0, i + 1))}</span>${esc(f.rel.slice(i + 1))}` : esc(f.rel);
      return `<tr><td class="mo-rel">${nome}</td><td>${esc(fmtFull(f.modificato))}</td><td>${esc(fmtSize(f.byte))}</td>
        <td><button class="btn btn-ghost btn-sm" type="button" data-mo-rel="${esc(f.rel)}">Compila</button></td></tr>`;
    }).join('');
  } catch (e) {
    $('#moCartella').innerHTML = '';
    $('#moCartellaEmpty').hidden = false;
    $('#moCartellaEmpty').textContent = e.message;
    $('#moCartellaInfo').textContent = '';
  }
}

$('#moCartellaBtn').addEventListener('click', async () => {
  const btn = $('#moCartellaBtn');
  moApriScelta('moCartellaBox');
  setLoading(btn, true);
  await loadCartella();
  setLoading(btn, false);
});
$('#moCartellaSel').addEventListener('change', loadCartella);
let moCercaTimer = null;   // la ricerca parte quando si smette di scrivere: niente giro della cartella a ogni tasto
$('#moCartellaCerca').addEventListener('input', () => {
  clearTimeout(moCercaTimer);
  moCercaTimer = setTimeout(loadCartella, 350);
});
$('#moCartella').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mo-rel]');
  // n = chiave della cartella ("0", "1"... per MODULI_CARTELLE, "c:<codice>" per le cartelle delle commesse)
  if (b) moCompilaDa(b, '/api/moduli/da-cartella', { n: $('#moCartellaSel').value || '0', rel: b.dataset.moRel });
});

// ------------------------------------------------------------------ origine «DMS» (SkyTower o SeedDMS, sola lettura)

async function loadDms() {
  const cartella = mo.dmsPercorso[mo.dmsPercorso.length - 1];
  $('#moDmsBriciole').innerHTML = mo.dmsPercorso.map((c, i) => {
    const ultima = i === mo.dmsPercorso.length - 1;
    return `${i ? '<span class="sep">/</span>' : ''}<button type="button" data-mo-livello="${i}"${ultima ? ' aria-current="location"' : ''}>${esc(c.nome)}</button>`;
  }).join('');
  try {
    const { voci } = await api(`/api/moduli/dms?cartella=${encodeURIComponent(cartella.id)}`);
    $('#moDmsEmpty').hidden = voci.length > 0;
    $('#moDmsEmpty').textContent = 'Cartella vuota.';
    // prima le cartelle, poi i documenti (come in un esplora risorse)
    voci.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'folder' ? -1 : 1));
    $('#moDms').innerHTML = voci.map((v) => {
      const cart = v.tipo === 'folder';
      const azione = cart
        ? `<button class="btn btn-ghost btn-sm" type="button" data-mo-dms-cartella="${v.id}" data-nome="${esc(v.nome)}">Apri</button>`
        : `<button class="btn btn-ghost btn-sm" type="button" data-mo-dms-doc="${v.id}">Compila</button>`;
      return `<tr><td><span class="mo-dms-nome">${icon(cart ? 'folder' : 'file')}${esc(v.nome)}</span></td>
        <td class="muted small">${esc(v.descrizione || '')}</td><td>${azione}</td></tr>`;
    }).join('');
  } catch (e) {
    $('#moDms').innerHTML = '';
    $('#moDmsEmpty').hidden = false;
    $('#moDmsEmpty').textContent = e.message;   // DMS spento, credenziali sbagliate, cartella non visibile
  }
}

$('#moDmsBtn').addEventListener('click', async () => {
  const btn = $('#moDmsBtn');
  moApriScelta('moDmsBox');
  if (!mo.dmsPercorso.length) mo.dmsPercorso = [{ id: 1, nome: mo.info.dms }];   // radice = 1
  setLoading(btn, true);
  await loadDms();
  setLoading(btn, false);
});
$('#moDmsBriciole').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mo-livello]');
  if (!b || b.hasAttribute('aria-current')) return;
  mo.dmsPercorso = mo.dmsPercorso.slice(0, Number(b.dataset.moLivello) + 1);
  loadDms();
});
$('#moDms').addEventListener('click', (e) => {
  const c = e.target.closest('[data-mo-dms-cartella]');
  if (c) {
    mo.dmsPercorso.push({ id: Number(c.dataset.moDmsCartella), nome: c.dataset.nome });
    loadDms();
    return;
  }
  const d = e.target.closest('[data-mo-dms-doc]');
  if (d) moCompilaDa(d, '/api/moduli/da-dms', { doc: Number(d.dataset.moDmsDoc) });
});

// ------------------------------------------------------------------ modulo compilato aperto

function moInput(c, valore, chiuso) {
  const id = `mof_${esc(c.id)}`;
  const dis = chiuso ? ' disabled' : '';
  if (c.tipo === 'testo_lungo') return `<textarea id="${id}" name="${esc(c.id)}" rows="3"${dis}>${esc(valore)}</textarea>`;
  if (c.tipo === 'scelta') {
    return `<select id="${id}" name="${esc(c.id)}"${dis}><option value=""></option>${(c.opzioni || []).map((o) =>
      `<option${o === valore ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  }
  if (c.tipo === 'data') return `<input id="${id}" name="${esc(c.id)}" type="date" value="${esc(valore)}"${dis}>`;
  return `<input id="${id}" name="${esc(c.id)}" type="text" value="${esc(valore)}"${dis}>`;
}

function apriModulo(dati) {
  mo.aperto = dati;
  setMoDirty(false);
  const { record: rec, modulo } = dati;
  const chiuso = rec.stato === 'confermato';
  $('#moHome').hidden = true;
  $('#moEditor').hidden = false;
  $('#moTitle').textContent = modulo.nome;
  $('#moSub').textContent = ` · ${rec.origine.nome_file || ''} · ${chiuso ? 'confermato' : 'bozza'}`;
  $('#moPdf').hidden = !chiuso;
  $('#moPdf').href = `/api/moduli/file?id=${encodeURIComponent(rec.id)}&quale=pdf`;
  $('#moDoc').href = `/api/moduli/file?id=${encodeURIComponent(rec.id)}&quale=documento`;
  $('#moSalva').hidden = chiuso;
  $('#moConferma').hidden = chiuso;
  $('#moAnagBox').hidden = chiuso || !modulo.chiave_fornitore;
  $('#moAnag').checked = false;
  // avvisi della lettura: scansione senza testo, Claude, valori diversi dall'anagrafica del fornitore
  const avvisi = [];
  const es = dati.esito;
  if (es && !es.leggibile) avvisi.push(es.ai_usata ? 'Documento senza testo leggibile sul PC: i campi li ha letti Claude, ricontrollali.' : 'Documento senza testo leggibile sul PC (scansione o foto): compila i campi a mano' + (es.ai_possibile ? ' oppure ricaricalo con la spunta di Claude.' : '.'));
  if (es && es.nota_ai) avvisi.push(`Claude: ${esc(es.nota_ai)}`);
  if (es && es.fornitore && es.fornitore.registrato) avvisi.push(`Fornitore già registrato${es.fornitore.nome ? `: <strong>${esc(es.fornitore.nome)}</strong>` : ''}. I suoi dati vengono dall'anagrafica e non dal documento.`);
  const notati = modulo.campi.filter((c) => (rec.valori[c.id] || {}).nota);
  if (notati.length) avvisi.push(`<strong>Da controllare:</strong> ${notati.map((c) => esc(c.etichetta)).join(', ')} (vedi la nota sotto il campo).`);
  $('#moWarn').hidden = !avvisi.length;
  $('#moWarnText').innerHTML = avvisi.join('<br>');
  const mancanti = new Set(rec.mancanti || []);
  $('#moForm').innerHTML = `<div class="field-grid">${modulo.campi.filter((c) => c.ambito !== 'fisso').map((c) => {
    const v = rec.valori[c.id] || {};
    const [cl, lb] = MO_FONTI[v.fonte] || [];
    return `<div class="field${c.tipo === 'testo_lungo' ? ' mz-wide' : ''}${mancanti.has(c.id) ? ' mo-manca' : ''}" data-campo="${esc(c.id)}">
      <label for="mof_${esc(c.id)}">${esc(c.etichetta)}${c.obbligatorio ? ' <span class="mz-req">*</span>' : ''}${c.ambito === 'fornitore' ? ' <span class="mz-tag">fornitore</span>' : ''}
        ${lb && v.valore ? ` <span class="badge ${cl}">${esc(lb)}</span>` : ''}</label>
      ${moInput(c, v.valore || '', chiuso)}
      <p class="hint mz-note">${esc(v.nota || c.aiuto || '')}</p>
    </div>`;
  }).join('')}</div>`;
  $('#moSezioni').hidden = !(dati.sezioni || []).length;
  $('#moSezioniTesto').innerHTML = (dati.sezioni || []).map((z) => `<h3>${esc(z.titolo)}</h3><p class="mo-testo">${esc(z.testo)}</p>`).join('');
  window.scrollTo({ top: 0 });
}

function setMoDirty(on) {
  mo.dirty = on;
  const rec = mo.aperto && mo.aperto.record;
  $('#moSaveState').textContent = on ? 'Modifiche non salvate' : rec && rec.aggiornato ? `Salvato ${fmtAgo(rec.aggiornato)}` : '';
  $('#moSaveState').classList.toggle('is-dirty', on);
}

$('#moForm').addEventListener('input', () => setMoDirty(true));

function leggiModuloForm() {
  const out = {};
  $$('#moForm [name]').forEach((el) => { out[el.name] = el.value; });
  return out;
}

async function salvaModulo(conferma) {
  const btn = conferma ? $('#moConferma') : $('#moSalva');
  setLoading(btn, true);
  try {
    const dati = await api('/api/moduli/salva', { method: 'POST', body: {
      id: mo.aperto.record.id, modifiche: leggiModuloForm(), conferma, aggiorna_anagrafica: $('#moAnag').checked } });
    apriModulo(dati);
    toast(conferma ? 'Modulo confermato: il PDF è pronto da scaricare.' : 'Bozza salvata.', 'ok');
  } catch (e) {
    // anagrafica: un dato diverso da quello registrato del fornitore si cambia solo con la spunta esplicita
    toast(e.message, 'err', 9000);
  } finally {
    setLoading(btn, false);
  }
}

$('#moSalva').addEventListener('click', () => salvaModulo(false));
$('#moConferma').addEventListener('click', () => salvaModulo(true));
$('#moBack').addEventListener('click', () => {
  if (mo.dirty && !window.confirm('Ci sono modifiche non salvate: uscire lo stesso?')) return;
  mo.aperto = null;
  $('#moEditor').hidden = true;
  $('#moHome').hidden = false;
  loadModuli();
});

$('#moReload').addEventListener('click', () => { if ($('#moEditor').hidden) loadModuli(); });
