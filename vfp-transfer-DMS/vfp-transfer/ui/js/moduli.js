// "><(((º> sabusabu <º)))><"
// Pagina «Moduli» (area Documenti, voce 63 del 01/12/2026): da un documento caricato o da un allegato della posta
// si compila una maschera di moduli/<id>.json (rotte /api/moduli/... di vfp_gui.py sopra moduli.py). Prima legge
// il PC; Claude interviene solo sui campi mancanti e solo se MODULI_AI lo permette (con "conferma" serve la
// spunta). L'utente rivede, salva la bozza o conferma: alla conferma nasce il PDF del modulo e i dati del fornitore
// vanno nella sua anagrafica. Le maschere vere arriveranno come altri file JSON: la pagina le elenca da sola.
'use strict';

const mo = {
  info: null,        // risposta di /api/moduli: moduli, ai, ai_chiave, recenti, estensioni, max_mb
  aperto: null,      // {record, modulo, sezioni, esito?} del modulo compilato aperto
  dirty: false,
};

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
  renderModuliRecenti();
}

function renderModuliRecenti() {
  const righe = mo.info ? mo.info.recenti : [];
  $('#moRecentiEmpty').hidden = righe.length > 0;
  const stato = { bozza: ['b-warn', 'Bozza'], confermato: ['b-ok', 'Confermato'] };
  const origine = { caricamento: 'File caricato', posta: 'Allegato della posta' };
  $('#moRecenti').innerHTML = righe.map((r) => {
    const [c, l] = stato[r.stato] || ['b-mute', r.stato];
    return `<tr>
      <td>${esc(fmtFull(r.creato))}</td><td>${esc(r.modulo_nome)}</td><td>${esc(r.nome_file || '')}</td>
      <td>${esc(origine[r.origine] || r.origine || '')}</td><td>${esc(r.utente || '')}</td>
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

$('#moPostaBtn').addEventListener('click', async () => {
  const btn = $('#moPostaBtn');
  setLoading(btn, true);
  try {
    const { allegati } = await api('/api/moduli/posta');
    $('#moPostaBox').hidden = false;
    $('#moPostaEmpty').hidden = allegati.length > 0;
    $('#moPosta').innerHTML = allegati.map((a) => `<tr><td>${esc(a.nome)}</td><td class="muted small mono">${esc(a.email)}</td>
      <td>${esc(fmtSize(a.byte))}</td><td><button class="btn btn-ghost btn-sm" type="button" data-mo-rif="${esc(a.rif)}">Compila</button></td></tr>`).join('');
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    setLoading(btn, false);
  }
});

$('#moPosta').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mo-rif]');
  if (!b) return;
  setLoading(b, true);
  try {
    apriModulo(await api('/api/moduli/da-posta', { method: 'POST', body: { modulo: $('#moModulo').value, rif: b.dataset.moRif, ai: $('#moAi').checked } }));
  } catch (err) {
    toast(`Lettura non riuscita: ${err.message}`, 'err', 8000);
  } finally {
    setLoading(b, false);
  }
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
