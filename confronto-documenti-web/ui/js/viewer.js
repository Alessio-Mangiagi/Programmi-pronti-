// viewer.js — visualizzatore a schermo intero delle pagine.
// Due modalità: 'side' (A e B affiancati, scroll sincronizzato) e 'overlay'
// (B sopra A con uno slider che ne svela una porzione, per sovrapporre i due).
// Le immagini pagina arrivano da /api/jobs/<id>/page/<n>/<lato> (server.py).
//
// Documenti SENZA immagine delle pagine (Word, Excel, testo, CSV; 18/12/2026): il server non ha una pagina
// da disegnare e prima il riquadro restava con l'immagine rotta. Ora quel lato mostra il TESTO della pagina,
// ricostruito dalle righe del confronto (p.ops): per A le righe uguali, tolte e la metà «prima» di quelle
// cambiate; per B le uguali, aggiunte e la metà «dopo». Le differenze sono colorate come nel report e quella
// cliccata viene portata in vista. Il server dice quali lati sono così (job.testo_a / job.testo_b); per i
// confronti salvati prima, che non lo dicono, vale l'immagine che non si carica (vedi renderPane).
// Con un lato a testo «Sovrapponi» non ha senso (non ci sono due immagini) e il pulsante sparisce.
//
// Fogli di Excel A GRIGLIA (18/12/2026): se le righe portano la divisione in celle (op.ca per A, op.cb per B =
// quante parole ha ogni cella, messe da server.py _metti_celle) il lato si mostra come una tabella, celle
// incolonnate, con la riga colorata e le parole cambiate evidenziate dentro la loro cella. Una riga senza
// divisione (non corrisponde a una riga intera del foglio) occupa tutta la larghezza.
import { $, esc, pageLabel } from './dom.js';
import { state, viewer } from './state.js';

// Riquadri (bounding box) delle differenze, posizionati in percentuale sulla
// pagina: così restano allineati all'immagine a qualsiasi zoom/larghezza.
function boxesHtml(boxes) {
  return (boxes || []).map(b =>
    '<div class="box" style="left:' + (b.x * 100) + '%;top:' + (b.y * 100) + '%;width:' + (b.w * 100) + '%;height:' + (b.h * 100) + '%"></div>'
  ).join('');
}

let zoom = 1;   // fattore di zoom corrente (condiviso da entrambe le modalità)

function applyZoom() {
  document.querySelectorAll('.page-wrap, .ov-wrap').forEach(w => {
    w.style.width = (zoom * 100) + '%';
  });
  // il testo non si allarga: si ingrandisce il carattere
  document.querySelectorAll('.text-page').forEach(w => { w.style.fontSize = (zoom * 100) + '%'; });
  $('#vZoomReset').textContent = Math.round(zoom * 100) + '%';
}

function setZoom(z) {
  zoom = Math.max(0.5, Math.min(4, z));   // clamp 50%–400%
  applyZoom();
}

// Scroll sincronizzato tra i due pannelli. Sincronizza la POSIZIONE RELATIVA
// (0..1), non i pixel assoluti: così resta allineato anche se A e B hanno
// altezze/larghezze diverse. `syncing` è una guardia anti-eco: scrollare dst
// scatena il suo evento scroll, che senza guardia ri-sincronizzerebbe src in
// un ciclo infinito. Rilasciata al frame successivo (requestAnimationFrame).
let syncing = false;
function syncScroll(src, dst) {
  if (syncing) return;
  syncing = true;
  const rx = src.scrollLeft / Math.max(1, src.scrollWidth - src.clientWidth);   // Math.max(1,..): evita /0 se non scrollabile
  const ry = src.scrollTop / Math.max(1, src.scrollHeight - src.clientHeight);
  dst.scrollLeft = rx * (dst.scrollWidth - dst.clientWidth);
  dst.scrollTop = ry * (dst.scrollHeight - dst.clientHeight);
  requestAnimationFrame(() => { syncing = false; });
}

// URL immagine pagina. ?v=proc chiede la versione pre-processata (vista OCR),
// altrimenti l'originale renderizzato dal PDF.
function pageUrl(page, side) {
  return '/api/jobs/' + state.jobId + '/page/' + page + '/' + side +
         (viewer.proc ? '?v=proc' : '');
}

// Fascia sul punto della differenza cliccata nel report (y = 0..1 stimata
// dal server dalla posizione della riga nel testo: è approssimata).
function bandHtml(y) {
  return y == null ? '' :
    '<div class="focus-band" style="top:calc(' + (y * 100) + '% - 1.4%)" title="Zona della differenza (posizione stimata)"></div>';
}

// Porta il pannello sul punto y appena l'immagine ha le sue dimensioni.
function scrollToY(pane, y) {
  if (y == null) return;
  const img = pane.querySelector('img');
  const go = () => { pane.scrollTop = Math.max(0, y * pane.scrollHeight - pane.clientHeight / 2); };
  if (img && !img.complete) img.addEventListener('load', go, { once: true }); else go();
}

// Segmenti di una riga cambiata: le parole diverse evidenziate (stesse classi del report, render.js).
function segsHtml(list, cls) {
  return (list || []).map(s => s.eq ? esc(s.s) : '<mark class="' + cls + '">' + esc(s.s) + '</mark>').join(' ');
}

// Una riga del confronto vista da un lato ('a' o 'b'): '' se da quel lato non c'è (una riga aggiunta non
// esiste in A, una tolta non esiste in B). `qui` = è la differenza cliccata nel report.
function rigaTesto(op, side, qui) {
  const f = qui ? ' focus' : '';
  if (op.type === 'equal') return '<div class="line equal">' + esc(op.text) + '</div>';
  if (op.type === 'moved') return '<div class="line moved' + f + '"><span class="inc-tag">spostata</span>' + esc(op.text) + '</div>';
  if (op.type === 'change') {
    const cls = op.incerta ? 'incerta' : (side === 'a' ? 'del' : 'add');
    const m = op.incerta ? 'winc' : (side === 'a' ? 'wdel' : 'wadd');
    return '<div class="line ' + cls + f + '">' + segsHtml(side === 'a' ? op.a : op.b, m) + '</div>';
  }
  if (op.type === 'del') return side === 'a' ? '<div class="line del' + f + '">' + esc(op.text) + '</div>' : (qui ? '<div class="line vuota focus">— qui in A c’è una riga che in B manca —</div>' : '');
  if (op.type === 'add') return side === 'b' ? '<div class="line add' + f + '">' + esc(op.text) + '</div>' : (qui ? '<div class="line vuota focus">— qui in B c’è una riga che in A manca —</div>' : '');
  return '';
}

// Le parole di una riga viste da un lato, ognuna con «è uguale?»: [[parola, uguale], ...]; null se da quel
// lato la riga non c'è.
function paroleDi(op, side) {
  if (op.type === 'change') {
    return (side === 'a' ? op.a : op.b || []).flatMap(s => String(s.s).split(/\s+/).filter(Boolean).map(w => [w, !!s.eq]));
  }
  if ((op.type === 'add' && side === 'a') || (op.type === 'del' && side === 'b')) return null;
  return String(op.text || '').split(/\s+/).filter(Boolean).map(w => [w, true]);
}

// Parole di una cella → HTML, con le parole cambiate vicine unite in un solo evidenziatore.
function cellaHtml(parole, cls) {
  let html = '', aperto = false;
  parole.forEach(([w, eq], i) => {
    if (!eq && !aperto) { html += '<mark class="' + cls + '">'; aperto = true; }
    if (eq && aperto) { html = html.trimEnd() + '</mark> '; aperto = false; }
    html += esc(w) + (i < parole.length - 1 ? ' ' : '');
  });
  return html + (aperto ? '</mark>' : '');
}

// Una riga della griglia. `conti` = parole per cella (op.ca / op.cb); se mancano, o non tornano con le parole
// che ci sono, la riga va su tutta la larghezza: meglio una riga non incolonnata che una incolonnata male.
function rigaGriglia(op, side, qui, ncol) {
  const parole = paroleDi(op, side);
  const f = qui ? ' focus' : '';
  if (parole === null) {
    return qui ? '<tr class="vuota focus"><td class="g-segno"></td><td colspan="' + ncol + '">— qui in ' +
      (side === 'a' ? 'B' : 'A') + ' c’è una riga che in ' + (side === 'a' ? 'A' : 'B') + ' manca —</td></tr>' : '';
  }
  const tipo = op.type === 'change' ? (op.incerta ? 'incerta' : (side === 'a' ? 'del' : 'add')) : op.type;
  const m = op.incerta ? 'winc' : (side === 'a' ? 'wdel' : 'wadd');
  const segno = tipo === 'del' ? '−' : tipo === 'add' ? '+' : tipo === 'moved' ? '↕' : '';
  const conti = side === 'a' ? op.ca : op.cb;
  let celle;
  if (conti && conti.reduce((s, n) => s + n, 0) === parole.length) {
    let i = 0;
    celle = conti.map(n => '<td>' + cellaHtml(parole.slice(i, i += n), m) + '</td>').join('') +
            (conti.length < ncol ? '<td colspan="' + (ncol - conti.length) + '"></td>' : '');
  } else {
    celle = '<td colspan="' + ncol + '">' + cellaHtml(parole, m) + '</td>';
  }
  return '<tr class="' + tipo + f + '"><td class="g-segno">' + segno + '</td>' + celle + '</tr>';
}

// Riquadro di un lato senza immagine: il testo della pagina, dalle righe del confronto. A griglia se le righe
// di questo lato portano la divisione in celle (foglio di Excel), altrimenti riga per riga.
function renderTesto(pane, side, p, focus) {
  const ops = p.ops || [];
  const chiave = side === 'a' ? 'ca' : 'cb';
  const ncol = ops.reduce((n, op) => Math.max(n, (op[chiave] || []).length), 0);
  if (ncol > 1) {
    pane.innerHTML = '<div class="text-page griglia"><table class="foglio"><tbody>' +
      ops.map(op => rigaGriglia(op, side, op === focus, ncol)).join('') + '</tbody></table></div>';
    pane.querySelector('.text-page').style.fontSize = (zoom * 100) + '%';
    portaSulFocus(pane);
    return;
  }
  const righe = ops.map(op => rigaTesto(op, side, op === focus)).join('');
  pane.innerHTML = '<div class="text-page">' +
    (righe || '<div class="line equal">— nessun testo —</div>') + '</div>';
  pane.querySelector('.text-page').style.fontSize = (zoom * 100) + '%';
  portaSulFocus(pane);
}

// Porta il riquadro di testo sulla differenza cliccata (o in cima). Si misura la posizione vera della riga
// dentro il riquadro che scorre; a visualizzatore ancora chiuso le misure sono zero, per questo openViewer
// lo richiama dopo averlo aperto.
function portaSulFocus(pane) {
  if (!pane.querySelector('.text-page')) return;
  const qui = pane.querySelector('.focus');
  pane.scrollTop = qui
    ? Math.max(0, qui.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - pane.clientHeight / 2)
    : 0;
}

// `testo` = questo lato non ha immagini (job.testo_a / testo_b): si mostra il testo. Se l'immagine c'è ma non
// si carica (confronto salvato prima che il server lo dicesse, o anteprima non più nello store) si ripiega
// sul testo allo stesso modo, invece di lasciare il riquadro con l'immagine rotta.
function renderPane(paneId, side, page, boxes, missingName, y, p, focus, testo) {
  const pane = $(paneId);
  if (missingName) {
    pane.innerHTML = '<div class="pane-empty">Pagina non presente in<br><b>' + esc(missingName) + '</b></div>';
    return;
  }
  if (testo) { renderTesto(pane, side, p, focus); return; }
  pane.innerHTML =
    '<div class="page-wrap">' +
      '<img src="' + pageUrl(page, side) + '" alt="pagina ' + page + '">' +
      boxesHtml(boxes) + bandHtml(y) +
    '</div>';
  pane.querySelector('img').addEventListener('error', () => {
    renderTesto(pane, side, p, focus);
    $('#vMode').style.display = 'none';        // senza l'immagine non c'è niente da sovrapporre
  }, { once: true });
  scrollToY(pane, y);
}

function renderOverlay(p, y, pageB) {
  $('#vOverlay').innerHTML =
    '<div class="ov-wrap">' +
      '<span class="ov-corner a">A</span><span class="ov-corner b">B</span>' +
      '<img src="' + pageUrl(p.page_a, 'a') + '" alt="A">' +
      '<img class="top" src="' + pageUrl(pageB, 'b') + '" alt="B">' +
      '<div class="ov-divider"></div>' +
      boxesHtml(p.boxes) + bandHtml(y) +
    '</div>';
  applySlider($('#ovSlider').value);
  scrollToY($('#vOverlay'), y);
}

// Slider overlay: v = % (0..100). Ritaglia il bordo sinistro dell'immagine B
// (quella sopra) con clip-path inset, così a sinistra si vede A e a destra B;
// la linea divisoria segue la stessa percentuale.
function applySlider(v) {
  const top = document.querySelector('.ov-wrap img.top');
  const div = document.querySelector('.ov-divider');
  if (top) top.style.clipPath = 'inset(0 0 0 ' + v + '%)';
  if (div) div.style.left = v + '%';
}

function setMode(mode) {
  viewer.mode = mode;
  $('#viewer').classList.toggle('mode-overlay', mode === 'overlay');
  $('#vOverlayWrap').classList.toggle('on', mode === 'overlay');
  $('#vMode').textContent = mode === 'overlay' ? 'Affianca' : 'Sovrapponi';
}

// Apre (o aggiorna) il visualizzatore sulla pagina `idx`. Usata anche per
// ridisegnare dopo cambio modalità/zoom/vista, quindi è idempotente.
// `focus` (facoltativo) = op del report cliccata: porta le due pagine sulla
// sua posizione (ya/yb) e la segna con una fascia.
export function openViewer(idx, focus) {
  if (!state.job) return;
  viewer.idx = Math.max(0, Math.min(idx, state.job.results.length - 1));   // clamp negli estremi
  // "><(((º> sabusabu <º)))><"
  const p = state.job.results[viewer.idx];

  // Confronto «Solo il testo» (server.py run_compare, solo_testo.py): il report segue le pagine di A e il
  // testo di una pagina di A può stare su un'altra pagina di B, o a cavallo di due. Ogni op porta allora
  // `pb` = la pagina di B a cui si riferisce yb: l'anteprima di B si apre lì invece che su p.page_b, che è
  // solo la pagina dove il testo comincia. I riquadri delle immagini (p.boxes) valgono per p.page_b.
  const pageB = focus?.pb ?? p.page_b;
  const boxesB = pageB === p.page_b ? p.boxes : [];

  $('#vPage').textContent = pageLabel({ ...p, page_b: pageB }) + ' · ' + (viewer.idx + 1) + '/' + state.job.results.length;
  $('#vNameA').textContent = state.job.name_a;
  $('#vNameB').textContent = state.job.name_b;

  const missing = p.status === 'missing';
  // lati senza immagine (Word, Excel, testo): niente sovrapposizione, e la vista OCR solo se c'è un'immagine
  const testoA = !!state.job.testo_a, testoB = !!state.job.testo_b;
  const senzaSovrapponi = missing || testoA || testoB;
  $('#vMode').style.display = senzaSovrapponi ? 'none' : '';
  $('#vProc').style.display = (missing || (testoA && testoB)) ? 'none' : '';
  if (senzaSovrapponi && viewer.mode === 'overlay') setMode('side');

  if (viewer.mode === 'overlay') {
    renderOverlay(p, focus?.ya, pageB);
  } else {
    renderPane('#vPaneA', 'a', p.page_a, p.boxes, p.page_a == null ? state.job.name_a : null, focus?.ya, p, focus, testoA);
    renderPane('#vPaneB', 'b', pageB, boxesB, pageB == null ? state.job.name_b : null, focus?.yb, p, focus, testoB);
  }
  applyZoom();

  $('#vPrev').disabled = viewer.idx === 0;
  $('#vNext').disabled = viewer.idx === state.job.results.length - 1;
  $('#viewer').classList.add('open');
  document.body.style.overflow = 'hidden';
  // i riquadri di testo si portano sulla differenza adesso che il visualizzatore è visibile (prima non si misura)
  portaSulFocus($('#vPaneA'));
  portaSulFocus($('#vPaneB'));
}

function closeViewer() {
  $('#viewer').classList.remove('open');
  document.body.style.overflow = '';
}

// Collega controlli del visualizzatore (slider, modalità, navigazione, tastiera).
export function initViewer() {
  $('#ovSlider').addEventListener('input', e => applySlider(e.target.value));

  $('#vZoomIn').addEventListener('click', () => setZoom(zoom + 0.25));
  $('#vZoomOut').addEventListener('click', () => setZoom(zoom - 0.25));
  $('#vZoomReset').addEventListener('click', () => setZoom(1));

  const coreA = $('#vPaneA'), coreB = $('#vPaneB');
  coreA.addEventListener('scroll', () => syncScroll(coreA, coreB));
  coreB.addEventListener('scroll', () => syncScroll(coreB, coreA));

  $('#vMode').addEventListener('click', () => {
    setMode(viewer.mode === 'overlay' ? 'side' : 'overlay');
    openViewer(viewer.idx);
  });

  $('#vProc').addEventListener('click', () => {
    viewer.proc = !viewer.proc;
    $('#vProc').classList.toggle('active', viewer.proc);
    $('#vProc').textContent = viewer.proc ? 'Vista originale' : 'Vista OCR';
    openViewer(viewer.idx);
  });

  $('#vClose').addEventListener('click', closeViewer);
  $('#vPrev').addEventListener('click', () => openViewer(viewer.idx - 1));
  $('#vNext').addEventListener('click', () => openViewer(viewer.idx + 1));
  document.addEventListener('keydown', e => {
    if (!$('#viewer').classList.contains('open')) return;
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowLeft') $('#vPrev').click();
    if (e.key === 'ArrowRight') $('#vNext').click();
  });
}
