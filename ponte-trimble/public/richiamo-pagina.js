// "><(((º> sabusabu <º)))><"
// Pulsante «Richiama i file e carica» della pagina Protocollo. I file del DMS si aprono solo con l'accesso
// KnoS dell'utente, quindi li scarica il browser: questa pagina chiede al Ponte quali mancano
// (GET /api/protocollo/richiamo), li passa uno alla volta a estensione-dms/ (window.postMessage) e alla fine
// avvia il giro (POST /api/protocollo/avvia). Usa $, api, numero, esc, mostraBarra e aggiorna di protocollo.js,
// caricato prima. KnoS risponde uguale a chi non e' entrato e a chi non puo' vedere quel documento: un rifiuto
// isolato si salta, dopo RIFIUTI_DI_FILA rifiuti consecutivi ci si ferma senza insistere sugli altri.
const ATTESA_FILE_MS = 10 * 60_000;       // un file grande su una rete lenta
const RIFIUTI_DI_FILA = 3;
let richiamoInCorso = false;

/** Un file attraverso l'estensione: { ok, errore?, accesso?, ferma? }. Non lancia mai. */
function conEstensione({ chiave, url }) {
  return new Promise((fatto) => {
    const fine = (esito) => { clearTimeout(tempo); removeEventListener('message', ascolta); fatto(esito); };
    const ascolta = (e) => {
      if (e.source === window && e.origin === location.origin && e.data?.ponteDms === 'esito' && e.data.chiave === chiave) fine(e.data);
    };
    const tempo = setTimeout(() => fine({ ok: false, errore: 'nessuna risposta in 10 minuti' }), ATTESA_FILE_MS);
    addEventListener('message', ascolta);
    window.postMessage({ ponteDms: 'richiama', chiave, url }, location.origin);
  });
}

const mega = (byte) => (byte / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB';

async function richiamaECarica() {
  if (richiamoInCorso) return;
  const stato = $('#statoRichiamo');
  const elencoErrori = $('#erroriRichiamo');
  const installa = $('#installaEstensione');
  elencoErrori.hidden = true;
  installa.hidden = Boolean(document.documentElement.dataset.ponteDms);
  if (!installa.hidden) { stato.textContent = 'Estensione non trovata in questo browser.'; return; }

  richiamoInCorso = true;
  $('#richiama').disabled = true;
  try {
    stato.textContent = 'Cerco i file che mancano…';
    const r = await api('/api/protocollo/richiamo');
    const note = [
      r.altri ? numero(r.altri) + (r.discoPieno ? ' restano fuori: sul disco di questo computer non c\'è abbastanza spazio' : ' restano per la prossima volta') : '',
      r.troppoGrandi.length ? numero(r.troppoGrandi.length) + ' troppo grandi per ' + NOMI[r.destinazione] : '',
      r.senzaLink ? numero(r.senzaLink) + ' senza link' : '',
    ].filter(Boolean).join(', ');
    if (!r.file.length && !r.presenti) { stato.textContent = 'Nessun file da richiamare' + (note ? ' (' + note + ')' : '') + '.'; return; }
    const totale = r.file.reduce((n, f) => n + f.byte, 0);
    if (!confirm((r.file.length ? 'Richiamare ' + numero(r.file.length) + ' file dal DMS (' + mega(totale) + ') e caricarli' : 'I file sono già qui: caricarli')
      + ' su ' + NOMI[r.destinazione] + '?\n\n' + (note ? 'Fuori da questo giro: ' + note + '.\n\n' : '')
      + 'Bisogna essere già entrati in KnoS in questo browser. Lasciare aperta la pagina fino alla fine.')) { stato.textContent = ''; return; }

    const errori = [];
    let presi = 0;
    let fermo = false;
    let byteFatti = 0;
    let rifiuti = 0;
    for (const [i, f] of r.file.entries()) {
      stato.textContent = 'Fase 1 di 2: richiamo dei file dal DMS.';
      mostraBarra({ fatti: byteFatti, totale, testo: `file ${i + 1} di ${r.file.length} (${mega(byteFatti)} di ${mega(totale)}): ${f.nome}` });
      const esito = await conEstensione(f);
      byteFatti += f.byte;
      if (esito.ok) { presi++; rifiuti = 0; continue; }
      errori.push(f.commessa + ' · ' + f.nome + ': ' + esito.errore);
      rifiuti = esito.accesso ? rifiuti + 1 : 0;
      // con meno file della soglia, «tutti rifiutati» vuol dire comunque non entrato
      if (esito.ferma || rifiuti >= RIFIUTI_DI_FILA || rifiuti === r.file.length) { fermo = true; break; }
    }
    elencoErrori.hidden = !errori.length;
    elencoErrori.innerHTML = errori.map((e) => '<li>' + esc(e) + '</li>').join('');
    const riassunto = numero(presi) + ' file richiamati su ' + numero(r.file.length) + (note ? ' (' + note + ')' : '') + '.';
    if (fermo || (!presi && !r.presenti)) $('#avanzamento').hidden = true;
    if (fermo) { stato.textContent = riassunto + ' Fermato: entrare in KnoS in questo browser e riprovare. Niente è stato caricato.'; return; }
    if (!presi && !r.presenti) { stato.textContent = riassunto + ' Niente da caricare.'; return; }
    await api('/api/protocollo/avvia', 'POST');
    stato.textContent = riassunto + ' Fase 2 di 2: caricamento, l\'esito è qui sotto.';
    aggiorna();
  } catch (e) {
    stato.textContent = 'Richiamo non riuscito: ' + e.message;
    $('#avanzamento').hidden = true;
  } finally {
    richiamoInCorso = false;
    $('#richiama').disabled = false;
  }
}

$('#richiama').addEventListener('click', richiamaECarica);
