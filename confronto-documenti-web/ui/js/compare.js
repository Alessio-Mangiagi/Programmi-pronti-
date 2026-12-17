// "><(((º> sabusabu <º)))><"
// compare.js — avvio del confronto e barra di avanzamento.
// ONLINE: il lavoro con il server lo fa carica.js (documenti nello store Vercel Blob, /api/compare in
// streaming a giri); qui restano, come nell'originale, i pulsanti, la barra e il disegno del report.
// Nell'originale c'era il polling di /api/jobs/<id>: online gli stessi campi arrivano dallo streaming.
import { $ } from './dom.js';
import { state } from './state.js';
import { render } from './render.js';
import { ricorda } from './storico.js';
import { confronta, nuovoId } from './carica.js';

let controllo = null;   // AbortController del confronto in corso (pulsante Annulla)

// Aggiorna messaggio, contatore e barra con un aggiornamento del server (stessi campi del polling
// dell'originale: message, total_pages, current_page).
function mostraAvanzamento(job) {
  $('#progMsg').textContent = job.message || '...';
  if (job.total_pages > 0) {
    $('#progCount').textContent = (job.current_page || 0) + ' / ' + job.total_pages;
    // barra = riempimento via scaleX(0..1) sul progresso pagine
    $('#progBar').style.transform = 'scaleX(' + ((job.current_page || 0) / job.total_pages) + ')';
  }
}

// Impostazioni correnti del confronto (usate anche dai lotti). I nomi dei campi e i valori ('1'/'0')
// sono quelli della FormData dell'originale: server.py li legge e li valida allo stesso modo.
export function opzioni() {
  return {
    model: $('#model').value,                         // motore OCR: tesseract
    dpi: $('#dpi').value,                             // risoluzione rendering pagine
    lang: $('#lang').value,                           // lingue OCR (Tesseract)
    solo_testo: $('#solo_testo').checked ? '1' : '0', // solo il testo: impaginazione, a capo e forma ignorati
    tolerant: $('#tolerant').checked ? '1' : '0',     // confronto tollerante al rumore OCR
    preprocess: $('#preprocess').checked ? '1' : '0', // pulizia scansioni pre-OCR
    ripetute: $('#ripetute').checked ? '1' : '0',     // intestazioni/piè di pagina ripetuti ignorati
    ignore: $('#ignore').value,                       // righe da ignorare (testo in chiaro, una per riga)
  };
}

// Collega il pulsante "Avvia confronto" e l'annullamento.
export function initCompare() {
  $('#go').addEventListener('click', async () => {
    const id = nuovoId();
    controllo = new AbortController();
    state.jobId = id;

    $('#go').disabled = true;
    $('#results').style.display = 'none';
    $('#pages').innerHTML = '';
    $('#progress').style.display = 'block';
    $('#progMsg').textContent = 'Caricamento file...';
    $('#progCount').textContent = '';
    $('#progBar').style.transform = 'scaleX(0)';
    $('#cancelBtn').style.display = '';
    ricorda(id, state.a.name, state.b.name);

    try {
      const job = await confronta({
        a: state.a, b: state.b, opzioni: opzioni(), id, signal: controllo.signal, avanzamento: mostraAvanzamento,
      });
      mostraAvanzamento(job);
      $('#progBar').style.transform = 'scaleX(1)';
      render(job);
      history.replaceState(null, '', '?job=' + id + '#results');   // link diretto al confronto
    } catch (err) {
      $('#progMsg').textContent = controllo.signal.aborted ? err.message : 'Errore: ' + err.message;
    } finally {
      $('#go').disabled = false;
      $('#cancelBtn').style.display = 'none';
      document.querySelector('.bar').classList.remove('pulse');
      controllo = null;
    }
  });

  // Annulla: chiude lo streaming (il server se ne accorge e si ferma) e carica.js cancella i documenti caricati.
  $('#cancelBtn').addEventListener('click', () => {
    if (controllo) controllo.abort();
  });
}
