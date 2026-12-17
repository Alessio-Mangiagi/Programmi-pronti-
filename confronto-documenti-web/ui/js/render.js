// "><(((º> sabusabu <º)))><"
// render.js — costruisce il report a pagine (diff testuale) dal job completato.
// Struttura dati dal server (per pagina): { status, ops[], boxes[], page_a/b,
// source_a/b, only_in }. Ogni `op` è una riga del diff con type:
//   equal | add | del | change | moved. Per 'change' i lati a/b sono liste di
//   segmenti {s, eq} dove eq=false marca le parole cambiate (diff a livello di
//   parola). 'change' con incerta=true = probabile errore di lettura OCR (modo
//   tollerante): mostrata in grigio, mai nascosta. 'moved' = stessa riga in
//   un'altra posizione. ya/yb = posizione verticale stimata (0-1) sulle pagine.
//   Con «Solo il testo» (p.solo_testo) c'è una card per pagina di A, non ci sono
//   pagine 'missing' e ogni op ha anche pb = pagina di B a cui si riferisce yb
//   (viewer.js la usa per aprire l'anteprima di B sul foglio giusto).
// status pagina: diff | uncertain (sole incerte) | visual (testo uguale,
// grafica diversa) | missing | equal.
// job.riepilogo = numeri e date cambiati: {risultato, idx, tipo, a, b, pagina}.
//
// Ogni riga di differenza è un elemento .line.d con data-r (indice pagina nei
// risultati) e data-o (indice dell'op): la navigazione (diffnav.js), il filtro
// "solo numeri e date" e il clic → anteprima si appoggiano a questi attributi.
import { $, esc, pageLabel } from './dom.js';
import { state } from './state.js';
import { openViewer } from './viewer.js';
import { refreshNav } from './diffnav.js';
import { initRevisione } from './revisione.js';

// Rende una lista di segmenti evidenziando (con <mark>) le parole non uguali.
function segsHtml(list, cls) {
  return list.map(s => s.eq ? esc(s.s) : '<mark class="' + cls + '">' + esc(s.s) + '</mark>').join(' ');
}

// Attributi comuni a una riga di differenza navigabile.
function dAttr(r, o, num) {
  return ' data-r="' + r + '" data-o="' + o + '"' + (num ? ' data-num="1"' : '') +
         ' tabindex="0" title="Apri l’anteprima su questo punto"';
}

// Una riga di diff → HTML. 'change' produce un blocco con DUE righe (rimossa +
// aggiunta) ed evidenziazione parola-per-parola; gli altri type una riga sola.
function opHtml(op, r, o, num) {
  if (op.type === 'equal') return '<div class="line equal">' + esc(op.text) + '</div>';
  if (op.type === 'moved') {
    return '<div class="line moved"><span class="inc-tag">spostata</span>' + esc(op.text) + '</div>';
  }
  if (op.type === 'change' && op.incerta) {
    return '<div class="line d incerta"' + dAttr(r, o, num) + '>' +
           '<span class="inc-tag">incerta</span>' + segsHtml(op.a, 'winc') + ' → ' + segsHtml(op.b, 'winc') + '</div>';
  }
  if (op.type === 'change') {
    const voce = op.voce ? '<span class="inc-tag">voce ' + esc(op.voce) + '</span>' : '';
    return '<div class="line d chg"' + dAttr(r, o, num) + '>' +
             '<div class="line del">' + voce + segsHtml(op.a, 'wdel') + '</div>' +
             '<div class="line add">' + segsHtml(op.b, 'wadd') + '</div>' +
           '</div>';
  }
  return '<div class="line d ' + op.type + '"' + dAttr(r, o, num) + '>' + esc(op.text) + '</div>';
}

// Tag "fonte" del testo (testo embedded / cache / ocr). Se A e B differiscono
// mostra "a/b"; se una manca mostra l'altra; se assenti niente tag.
function srcTag(p) {
  const a = p.source_a, b = p.source_b;
  if (!a && !b) return '';
  const t = (a === b || !b) ? a : (!a ? b : a + '/' + b);
  return '<span class="src-tag">' + esc(t) + '</span>';
}

const BADGE = {
  equal: ['equal', () => 'identica'],
  // esc: only_in è il nome del file, scelto da chi carica (revisione di sicurezza del 14/12/2026)
  missing: ['missing', p => 'solo in ' + esc(p.only_in || '')],
  uncertain: ['uncertain', () => 'solo differenze incerte'],
  visual: ['uncertain', () => 'testo uguale, grafica diversa'],
  diff: ['diff', () => 'differenze'],
};

// Porta in vista una riga di differenza (da riepilogo o navigazione) aprendo
// la sua card e facendola lampeggiare.
export function focusLine(el) {
  if (!el) return;
  el.closest('.page-card')?.classList.add('open');
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('flash');
  void el.offsetWidth;                       // riavvia l'animazione
  el.classList.add('flash');
  el.focus({ preventScroll: true });
}

function renderRiepilogo(job) {
  const box = $('#riepilogo');
  const items = job.riepilogo || [];
  if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML =
    '<h3>Numeri e date cambiati <span class="count">' + items.length + '</span></h3>' +
    '<ul>' + items.map(n =>
      '<li><button type="button" class="rie-item" data-r="' + n.risultato + '" data-o="' + n.idx + '">' +
        '<span class="rie-pag">pag. ' + esc(String(n.pagina)) + '</span>' +
        '<span class="rie-tipo">' + esc(n.tipo) + '</span>' +
        '<span class="rie-a">' + esc(n.a || '(assente)') + '</span>' +
        '<span class="rie-arrow">→</span>' +
        '<span class="rie-b">' + esc(n.b || '(assente)') + '</span>' +
      '</button></li>').join('') +
    '</ul>';
  box.querySelectorAll('.rie-item').forEach(b => b.addEventListener('click', () => {
    focusLine(document.querySelector('.line.d[data-r="' + b.dataset.r + '"][data-o="' + b.dataset.o + '"]'));
  }));
}

// Firma digitale dei documenti firmati (server.py, apri_busta): buste .p7m, .tsd e .m7m (marca temporale
// accanto) e PDF firmati dentro (PAdES). job.firma_a / job.firma_b = {esito, riepilogo, formato, documento,
// avviso, marche[{data, esito, ente, motivo}], firme[{firmatario, codice_fiscale, ente, tipo, esito, motivi, note,
// data_firma, marca_temporale, marca_esterna}]} oppure null se il documento non è firmato; job.firma_nota =
// confronto fra le due firme. Colore dall'esito: verde valida, rosso non valida, giallo da verificare, grigio non
// firmato. Il riquadro compare solo se almeno uno è firmato. I confronti nello storico di prima della voce 122
// non hanno formato, marche, note e avviso: tutto qui li tratta come facoltativi.
const ESITO_FIRMA = {
  'valida': ['valida', 'Firma valida'],
  'non valida': ['non-valida', 'Firma NON valida'],
  'da verificare': ['da-verificare', 'Firma da verificare'],
};
// Documento solo marcato (busta .tsd/.m7m o PDF con la sola marca del documento, senza firme): il badge parla
// di marca, non di firma, perché nessuno ha firmato.
const ESITO_MARCA = {
  'valida': ['valida', 'Marca temporale valida'],
  'non valida': ['non-valida', 'Marca temporale NON valida'],
  'da verificare': ['da-verificare', 'Marca temporale da verificare'],
};
// Come è firmato il documento, sotto il nome: stesse etichette di _FORMATI_FIRMA in server.py (il .p7m è il caso
// di sempre e non si scrive).
const FORMATI_FIRMA = {
  'tsd': 'busta .tsd con marca temporale',
  'm7m': 'busta .m7m con marca temporale',
  'pades': 'firma dentro il PDF',
};
const dataIt = s => (s ? new Date(s).toLocaleDateString('it-IT') : '');
const elenco = (voci, cls) => ((voci || []).length
  ? '<ul class="' + cls + '">' + voci.map(m => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '');

function cardFirma(lato, nome, f) {
  if (!f) {
    return '<div class="firma-card nessuna"><div class="firma-head"><span class="firma-lato">' + lato + '</span>' +
           '<span class="firma-badge nessuna">Non firmato</span></div>' +
           '<p class="firma-nome">' + esc(nome || '') + '</p></div>';
  }
  const soloMarca = !(f.firme || []).length && (f.marche || []).length > 0;
  const [cls, testo] = (soloMarca ? ESITO_MARCA : ESITO_FIRMA)[f.esito]
    || ['da-verificare', soloMarca ? 'Marca temporale non verificata' : 'Firma non verificata'];
  // marca esterna = della busta .tsd/.m7m o del documento PDF: vale anche per le firme dentro (come in Dike)
  const esterna = f.formato === 'pades' ? ' (del PDF)' : ' (della busta)';
  const firmatari = (f.firme || []).map(x =>
    '<li><b>' + esc(x.firmatario || '?') + '</b>' +
      (x.codice_fiscale ? ' · ' + esc(x.codice_fiscale) : '') +
      (x.ente ? ' · ' + esc(x.ente) : '') +
      (x.tipo ? ' · ' + esc(x.tipo) : '') +
      (x.marca_temporale ? ' · marca temporale' + (x.marca_esterna ? esterna : '') + ' del ' + dataIt(x.marca_temporale)
                         : x.data_firma ? ' · firmato il ' + dataIt(x.data_firma) + ' (data dichiarata)' : '') +
      elenco(x.motivi, 'firma-motivi') +
      elenco(x.note, 'firma-motivi firma-note') +      // note: informazioni, non cambiano l'esito
    '</li>').join('');
  // marche esterne: una riga ciascuna, col perché se è stata verificata e non è valida (una marca non verificata,
  // nella versione autonoma, dice già "non verificata" nella riga stessa)
  const marche = (f.marche || []).map(m =>
    '<li><b>Marca temporale</b>' + (m.data ? ' del ' + dataIt(m.data) : '') +
      (m.ente ? ' · ' + esc(m.ente) : '') + ' · ' + esc(m.esito || 'non verificata') +
      (m.motivo && m.esito && m.esito !== 'valida' ? elenco([m.motivo], 'firma-motivi') : '') +
    '</li>').join('');
  const formato = FORMATI_FIRMA[f.formato] ? ' · ' + FORMATI_FIRMA[f.formato] : '';
  return '<div class="firma-card ' + cls + '"><div class="firma-head"><span class="firma-lato">' + lato + '</span>' +
         '<span class="firma-badge ' + cls + '">' + testo + '</span></div>' +
         '<p class="firma-nome">' + esc(nome || '') + (f.documento ? ' → ' + esc(f.documento) : '') + esc(formato) + '</p>' +
         // avviso: PDF firmato dentro la cui firma il motore non ha potuto leggere (il confronto si è fatto lo stesso)
         (f.avviso ? '<p class="firma-nota">' + esc(f.avviso) + '</p>' : '') +
         '<ul class="firma-firmatari">' + firmatari + marche + '</ul></div>';
}

function renderFirme(job) {
  const box = $('#firme');
  if (!box) return;
  if (!job.firma_a && !job.firma_b) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = '<h3>Firma digitale</h3>' +
    (job.firma_nota ? '<p class="firma-nota">' + esc(job.firma_nota) + '</p>' : '') +
    '<div class="firma-griglia">' + cardFirma('A', job.name_a, job.firma_a) + cardFirma('B', job.name_b, job.firma_b) + '</div>';
}

// Costruisce il report a pagine dal job completato e lo mostra.
export function render(job) {
  state.job = job;
  const sum = $('#summary');
  const ok = job.diff_count === 0;
  sum.className = 'summary ' + (ok ? 'ok' : 'warn');
  sum.textContent = (ok ? '✓ ' : '≠ ') + job.message;
  $('#dlDocx').href = '/api/jobs/' + state.jobId + '/report.docx';
  $('#dlPdf').href = '/api/jobs/' + state.jobId + '/report.pdf';
  $('#dlXlsx').href = '/api/jobs/' + state.jobId + '/report.xlsx';
  $('#resNames').textContent = (job.name_a || '') + '  ↔  ' + (job.name_b || '');

  const numeri = new Set((job.riepilogo || []).map(n => n.risultato + ':' + n.idx));
  renderFirme(job);
  renderRiepilogo(job);

  const wrap = $('#pages');
  wrap.innerHTML = '';
  job.results.forEach((p, r) => {
    // Card per pagina: quelle con differenze o mancanti nascono espanse
    // (.open); identiche, sole incerte e sole grafiche restano chiuse.
    const card = document.createElement('div');
    card.className = 'page-card shell' + (p.status === 'diff' || p.status === 'missing' ? ' open' : '');
    const [badge, label] = BADGE[p.status] || BADGE.diff;
    const lines = p.ops.map((op, o) => opHtml(op, r, o, numeri.has(r + ':' + o))).join('');

    card.innerHTML =
      '<div class="core">' +
        '<div class="page-head">' +
          '<div class="left"><span class="page-num">' + pageLabel(p) + '</span>' +
          '<span class="badge ' + badge + '">' + label(p) + '</span>' + srcTag(p) + '</div>' +
          '<div class="left">' +
            '<button class="eye-btn">' +
              '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>' +
              'Anteprima</button>' +
            '<svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>' +
          '</div>' +
        '</div>' +
        '<div class="page-body">' + (lines || '<div class="line equal">— nessun testo —</div>') + '</div>' +
      '</div>';

    // Click sull'intestazione = espandi/collassa la card.
    card.querySelector('.page-head').addEventListener('click', () => card.classList.toggle('open'));
    // Click sull'occhio = apri l'anteprima immagini; stopPropagation così non
    // fa anche il toggle della card sottostante.
    card.querySelector('.eye-btn').addEventListener('click', e => {
      e.stopPropagation();
      openViewer(r);
    });
    wrap.appendChild(card);
  });

  // Clic (o Invio) su una riga di differenza = anteprima su quel punto.
  wrap.querySelectorAll('.line.d').forEach(el => {
    const go = () => openViewer(+el.dataset.r, state.job.results[+el.dataset.r].ops[+el.dataset.o]);
    el.addEventListener('click', e => { if (!e.target.closest('.rev')) go(); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  });

  initRevisione(job);
  refreshNav();
  $('#results').style.display = 'block';
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
