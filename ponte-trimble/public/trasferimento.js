// "><(((º> sabusabu <º)))><"
// Pagina «Trasferimento» (trasferimento.html): tre passi e l'avanzamento.
//   1. Da dove  -> GET /api/travaso/sorgente   (cartelle dentro TRAVASO_RADICE, sul server)
//   2. Dove     -> GET /api/vfp/cartelle       (azienda > sede > progetto > cartelle di Viewpoint)
//   3. Controlla e avvia -> POST /api/travaso/anteprima, poi POST /api/travaso/avvia
//   Avanzamento -> GET /api/travaso/stato ogni secondo, POST /api/travaso/ferma
// In tutti e due gli elenchi vale la stessa regola: la cartella scelta e' quella in cui ci
// si trova (l'ultima delle briciole). Niente pulsante «seleziona»: si entra e basta.
// Niente framework; script esterno perche' la CSP del server vieta quelli in linea.
const $ = (sel) => document.querySelector(sel);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icona = (nome, classe = 'icona') => `<svg class="${classe}" aria-hidden="true"><use href="#i-${nome}"/></svg>`;
const numero = (n) => Number(n || 0).toLocaleString('it-IT');

/** 1536 -> "1,5 KB". Unita' come le mostra Esplora file. */
function peso(byte) {
  const unita = ['byte', 'KB', 'MB', 'GB', 'TB'];
  let valore = Number(byte) || 0;
  let i = 0;
  while (valore >= 1024 && i < unita.length - 1) { valore /= 1024; i++; }
  return (i === 0 ? String(valore) : valore.toLocaleString('it-IT', { maximumFractionDigits: valore < 10 ? 1 : 0 })) + ' ' + unita[i];
}

/** 95 -> "circa 2 minuti". Volutamente grossolano: e' una stima. */
function durata(secondi) {
  if (!Number.isFinite(secondi) || secondi < 0) return '';
  if (secondi < 50) return 'meno di un minuto';
  const minuti = Math.round(secondi / 60);
  if (minuti < 60) return 'circa ' + minuti + (minuti === 1 ? ' minuto' : ' minuti');
  const ore = Math.floor(minuti / 60);
  return 'circa ' + ore + (ore === 1 ? ' ora' : ' ore') + (minuti % 60 ? ' e ' + (minuti % 60) + ' minuti' : '');
}

async function api(percorso, opzioni) {
  const res = await fetch(percorso, opzioni);
  const dati = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
  return dati;
}
const invia = (percorso, corpo) => api(percorso, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) });

const scheletro = (righe = 4) => Array.from({ length: righe }, () => '<li class="scheletro"><i></i><i></i></li>').join('');
const vuoto = (titolo, testo) => `<li class="vuoto"><strong>${esc(titolo)}</strong>${esc(testo)}</li>`;

/** Briciole cliccabili: tutte tranne l'ultima, che e' dove ci si trova. */
function briciole(contenitore, passi, vai) {
  contenitore.innerHTML = passi.map((p, i) => (i === passi.length - 1
    ? `<span class="qui" aria-current="location">${esc(p.nome)}</span>`
    : `<button type="button" data-i="${i}">${esc(p.nome)}</button>${icona('freccia')}`)).join('');
  contenitore.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => vai(Number(b.dataset.i))));
}

// ── 1. Da dove ────────────────────────────────────────────────────────────
// sorgente = la cartella di partenza in cui ci si trova (risposta di /api/travaso/sorgente)
let sorgente = null;
let radice = 'Archivio';

async function apriSorgente(percorso) {
  const elenco = $('#elencoDa');
  elenco.innerHTML = scheletro();
  try {
    sorgente = await api('/api/travaso/sorgente?percorso=' + encodeURIComponent(percorso));
  } catch (e) {
    sorgente = null;
    elenco.innerHTML = vuoto('Non riesco a leggere la cartella', e.message);
    disegnaSceltaDa();
    return aggiornaControllo();
  }
  const pezzi = sorgente.percorso ? sorgente.percorso.split('/') : [];
  briciole($('#briciolaDa'), [{ nome: radice }, ...pezzi.map((nome) => ({ nome }))],
    (i) => apriSorgente(pezzi.slice(0, i).join('/')));

  elenco.innerHTML = sorgente.cartelle.length
    ? sorgente.cartelle.map((c) => `<li><button type="button" class="voce" data-percorso="${esc(c.percorso)}">
        ${icona('cartella')}
        <span class="voce-testo"><span class="voce-nome">${esc(c.nome)}</span>
          <span class="voce-dati">${c.file ? (c.oltre ? 'più di ' : '') + numero(c.file) + (c.file === 1 ? ' documento' : ' documenti') + ' · ' + peso(c.byte) : 'vuota'}</span></span>
        ${icona('freccia', 'icona entra')}</button></li>`).join('')
    : vuoto('Nessuna sottocartella', sorgente.fileDiretti ? 'I documenti sono direttamente in questa cartella.' : 'Questa cartella è vuota.');
  elenco.querySelectorAll('.voce').forEach((b) => b.addEventListener('click', () => apriSorgente(b.dataset.percorso)));
  disegnaSceltaDa();
  aggiornaControllo();
}

function disegnaSceltaDa() {
  const piede = $('#sceltaDa');
  const ok = Boolean(sorgente && sorgente.totale.file);
  piede.classList.toggle('fatta', ok);
  if (!sorgente) { piede.innerHTML = ''; return; }
  const t = sorgente.totale;
  piede.innerHTML = icona(ok ? 'fatto' : 'cartella') + `<span><span class="scelta-nome">${ok ? 'Si trasferisce «' + esc(sorgente.nome) + '»' : 'Qui non ci sono documenti'}</span>
    <span class="scelta-dati">${ok
    ? (t.oltre ? 'più di ' : '') + numero(t.file) + (t.file === 1 ? ' documento' : ' documenti') + ', ' + peso(t.byte) + ', con tutte le sottocartelle'
      + (sorgente.giaTravasata ? ' · già trasferita in parte: ' + numero(sorgente.giaTravasata.file) + ' documenti' : '')
    : 'Entra in una cartella che ne contiene.'}</span></span>`;
}

// ── 2. Dove ───────────────────────────────────────────────────────────────
// percorsoA = dove ci si trova in Viewpoint: [{tipo, id, nome}], dalla radice in giu'.
// Solo un progetto o una cartella possono ricevere documenti.
const NOMI = { azienda: 'azienda', sede: 'sede', progetto: 'progetto', cartella: 'cartella' };
const ICONE = { azienda: 'azienda', sede: 'azienda', progetto: 'progetto', cartella: 'cartella' };
let percorsoA = [];

const destinazione = () => {
  const qui = percorsoA.at(-1);
  return qui && (qui.tipo === 'progetto' || qui.tipo === 'cartella') ? qui : null;
};

async function apriDestinazione(nuovoPercorso, discesa = true) {
  percorsoA = nuovoPercorso;
  const elenco = $('#elencoA');
  elenco.innerHTML = scheletro();
  briciole($('#briciolaA'), [{ nome: 'Viewpoint' }, ...percorsoA], (i) => apriDestinazione(percorsoA.slice(0, i), false));
  const qui = percorsoA.at(-1);
  try {
    const dati = await api('/api/vfp/cartelle' + (qui ? '?tipo=' + qui.tipo + '&id=' + encodeURIComponent(qui.id) : ''));
    // Una sola azienda, o una sola sede: non c'e' niente da scegliere, si scende da soli.
    // Solo scendendo (discesa:true): tornando indietro dalle briciole si resta dove si e' cliccato.
    if (discesa && dati.voci.length === 1 && (dati.tipo === 'azienda' || dati.tipo === 'sede')) {
      const v = dati.voci[0];
      return apriDestinazione([...percorsoA, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }
    elenco.innerHTML = dati.voci.length
      ? dati.voci.map((v, i) => `<li><button type="button" class="voce" data-i="${i}">
          ${icona(ICONE[v.tipo] || 'cartella')}
          <span class="voce-testo"><span class="voce-nome">${esc(v.nome || '(senza nome)')}</span>
            <span class="voce-dati">${esc(NOMI[v.tipo] || v.tipo)}</span></span>
          ${icona('freccia', 'icona entra')}</button></li>`).join('')
      : vuoto(qui?.tipo === 'cartella' ? 'Nessuna sottocartella' : 'Niente qui dentro',
        destinazione() ? 'I documenti andranno direttamente qui.' : 'Torna indietro e scegli un\'altra voce.');
    elenco.querySelectorAll('.voce').forEach((b) => b.addEventListener('click', () => {
      const v = dati.voci[Number(b.dataset.i)];
      apriDestinazione([...percorsoA, { tipo: v.tipo, id: v.id, nome: v.nome }]);
    }));
  } catch (e) {
    elenco.innerHTML = vuoto('Viewpoint non risponde', e.message);
  }
  disegnaSceltaA();
  aggiornaControllo();
}

function disegnaSceltaA() {
  const piede = $('#sceltaA');
  const dove = destinazione();
  piede.classList.toggle('fatta', Boolean(dove));
  // In un progetto i documenti non possono stare nella radice: lì la cartella nuova è obbligatoria.
  $('#rigaSotto').hidden = !dove;
  $('#sottoNota').textContent = dove?.tipo === 'progetto' ? '(serve: in un progetto i documenti stanno dentro una cartella)' : '(facoltativo)';
  if (dove?.tipo === 'progetto' && !$('#sotto').value.trim()) $('#sotto').value = 'Archivio DMS';
  piede.innerHTML = dove
    ? icona('fatto') + `<span><span class="scelta-nome">Arrivano in «${esc(dove.nome)}»</span>
        <span class="scelta-dati">${esc(percorsoA.map((p) => p.nome).join(' › '))}</span></span>`
    : icona('progetto') + `<span><span class="scelta-nome">Scegli un progetto o una cartella</span>
        <span class="scelta-dati">${percorsoA.length ? 'Ancora un passo: entra in un progetto.' : 'Parti dall\'azienda e scendi fino al progetto.'}</span></span>`;
}

// ── 3. Controlla e avvia ──────────────────────────────────────────────────
let anteprima = null;
let giroControllo = 0;        // le risposte arrivate dopo che la scelta e' cambiata si buttano

/** Cio' che parte con «Avvia»: null finche' manca qualcosa. */
function richiesta() {
  const dove = destinazione();
  if (!sorgente || !sorgente.totale.file || !dove) return null;
  const sotto = $('#sotto').value.trim();
  if (dove.tipo === 'progetto' && !sotto) return null;
  return {
    sorgente: sorgente.percorso, tipo: dove.tipo, id: dove.id, sotto,
    etichetta: [...percorsoA.map((p) => p.nome), sotto].filter(Boolean).join(' › '),
  };
}

function messaggio(testo, errore = false) {
  $('#messaggio').textContent = testo;
  $('#messaggio').classList.toggle('errore', errore);
}

async function aggiornaControllo() {
  const mio = ++giroControllo;
  const dati = richiesta();
  anteprima = null;
  $('#avvia').disabled = true;
  $('#riepilogo').hidden = true;
  $('#avvisiControllo').innerHTML = '';
  $('#sotto').classList.toggle('sbagliato', destinazione()?.tipo === 'progetto' && !$('#sotto').value.trim());
  if (!dati) {
    $('#controlloSotto').textContent = !sorgente?.totale.file ? 'Scegli da dove e dove: qui vedrai cosa sta per partire.'
      : !destinazione() ? 'Manca la destinazione: scegli un progetto o una cartella di Viewpoint.'
        : 'Indica il nome della cartella nuova dentro il progetto.';
    return messaggio('');
  }
  $('#controlloSotto').textContent = 'Controllo cosa c\'è da trasferire…';
  messaggio('');
  try {
    const esito = await invia('/api/travaso/anteprima', dati);
    if (mio !== giroControllo) return;
    anteprima = esito;
    $('#nNuovi').textContent = numero(esito.nuovi);
    $('#nCambiati').textContent = numero(esito.cambiati);
    $('#nUguali').textContent = numero(esito.uguali);
    $('#nPeso').textContent = peso(esito.byteDaPortare);
    $('#riepilogo').hidden = false;

    const daFare = esito.nuovi + esito.cambiati;
    $('#controlloSotto').textContent = daFare
      ? `«${sorgente.nome}» → ${dati.etichetta}`
      : 'È già tutto trasferito: non c\'è niente di nuovo da portare.';
    const avvisi = [];
    if (esito.troppoGrandi.length) {
      avvisi.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>${numero(esito.troppoGrandi.length)} file superano il limite di dimensione</strong> e non verranno caricati:
        <ul>${esito.troppoGrandi.slice(0, 5).map((f) => '<li>' + esc(f) + '</li>').join('')}</ul></div></div>`);
    }
    if (esito.illeggibili.length) {
      avvisi.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>${numero(esito.illeggibili.length)} file non si riescono a leggere</strong>:
        <ul>${esito.illeggibili.slice(0, 5).map((f) => '<li>' + esc(f.file) + '</li>').join('')}</ul></div></div>`);
    }
    if (esito.vuoti) {
      avvisi.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>${numero(esito.vuoti)} file sono vuoti</strong> (0 byte) e verranno saltati.</div></div>`);
    }
    $('#avvisiControllo').innerHTML = avvisi.join('');
    $('#avvia').disabled = !daFare;
  } catch (e) {
    if (mio !== giroControllo) return;
    $('#controlloSotto').textContent = 'Il controllo non è riuscito.';
    messaggio(e.message, true);
  }
}

async function avvia() {
  const dati = richiesta();
  if (!dati) return;
  $('#avvia').disabled = true;
  messaggio('Avvio…');
  try {
    const { lavoro } = await invia('/api/travaso/avvia', dati);
    mostraLavoro(lavoro);
    segui();
  } catch (e) {
    $('#avvia').disabled = false;
    messaggio(e.message, true);
  }
}

// ── avanzamento ───────────────────────────────────────────────────────────
const ESITI = {
  creato: ['Nuovo', 'pillola-bene'], revisionato: ['Nuova revisione', 'pillola-corso'], completato: ['Completato', 'pillola-bene'],
  uguale: ['Già presente', 'pillola-neutra'], identico: ['Già presente', 'pillola-neutra'],
  ignorato: ['Vuoto, saltato', 'pillola-attenzione'], errore: ['Non riuscito', 'pillola-errore'],
};
const STATI = {
  in_corso: ['Trasferimento in corso', 'In corso', 'pillola-corso'],
  finito: ['Trasferimento finito', 'Finito', 'pillola-bene'],
  fermato: ['Trasferimento fermato', 'Fermato', 'pillola-attenzione'],
  errore: ['Trasferimento non partito', 'Errore', 'pillola-errore'],
};
let timer = null;
let ultimoLavoro = null;

function mostraLavoro(lavoro) {
  ultimoLavoro = lavoro;
  $('#scelte').hidden = true;
  $('#controllo').hidden = true;
  $('#avanzamento').hidden = false;

  const [occhiello, parola, classe] = STATI[lavoro.stato] || STATI.in_corso;
  const inCorso = lavoro.stato === 'in_corso';
  $('#avanzamentoOcchiello').textContent = occhiello;
  $('#titoloAvanzamento').textContent = lavoro.sorgente;
  $('#avanzamentoDove').textContent = 'verso ' + (lavoro.destinazione.etichetta || 'Viewpoint');
  $('#avanzamentoStato').className = 'pillola ' + classe;
  $('#avanzamentoStato').innerHTML = '<span class="punto"></span>' + parola;

  const barra = $('#barra');
  barra.max = Math.max(lavoro.totale, 1);
  barra.value = lavoro.fatti;
  barra.classList.toggle('finita', lavoro.stato === 'finito');
  $('#barraFatti').textContent = `${numero(lavoro.fatti)} di ${numero(lavoro.totale)} documenti`;

  // Stima dal peso gia' passato, non dal numero di file: un PDF da 200 MB non vale un .txt.
  const trascorsi = (new Date(lavoro.finito || Date.now()) - new Date(lavoro.iniziato)) / 1000;
  const pezzi = [peso(lavoro.byteFatti) + ' di ' + peso(lavoro.byteTotali)];
  if (inCorso && lavoro.byteFatti > 0 && trascorsi > 3) {
    pezzi.push(durata((lavoro.byteTotali - lavoro.byteFatti) / (lavoro.byteFatti / trascorsi)) + ' alla fine');
  } else if (!inCorso) {
    pezzi.push('durata: ' + (trascorsi < 60 ? Math.max(1, Math.round(trascorsi)) + ' secondi' : durata(trascorsi).replace('circa ', '')));
  }
  $('#barraResto').textContent = pezzi.join(' · ');

  const c = lavoro.conteggi;
  $('#aCreati').textContent = numero((c.creato || 0) + (c.completato || 0));
  $('#aRevisioni').textContent = numero(c.revisionato);
  $('#aUguali').textContent = numero((c.uguale || 0) + (c.identico || 0));
  $('#aErrori').textContent = numero(c.errore);
  $('#aErrori').parentElement.classList.toggle('accesa', Boolean(c.errore));

  $('#righe').innerHTML = lavoro.ultime.length
    ? lavoro.ultime.map((r) => {
      const [nome, tinta] = ESITI[r.esito] || [r.esito, 'pillola-neutra'];
      return `<tr><td>${esc(r.file)}${r.esito === 'errore' ? '<span class="dettaglio">' + esc(r.dettaglio) + '</span>' : ''}</td>
        <td><span class="pillola ${tinta}">${esc(nome)}</span></td><td class="destra">${peso(r.byte)}</td></tr>`;
    }).join('')
    : `<tr><td colspan="3" class="vuoto">${inCorso ? 'Preparo l\'elenco dei documenti…' : 'Nessun documento.'}</td></tr>`;

  // Cosa e' successo, in una frase, quando non gira piu'.
  const fine = [];
  if (lavoro.stato === 'errore') {
    fine.push(`<div class="avviso avviso-errore">${icona('avviso')}<div><strong>Il trasferimento non è partito.</strong> ${esc(lavoro.errore)}</div></div>`);
  } else if (lavoro.stato === 'fermato') {
    fine.push(`<div class="avviso avviso-attenzione">${icona('avviso')}<div><strong>Fermato a ${numero(lavoro.fatti)} documenti su ${numero(lavoro.totale)}.</strong>
      Niente è andato perso: ripartendo con le stesse scelte si riprende da qui.</div></div>`);
  } else if (lavoro.stato === 'finito' && c.errore) {
    fine.push(`<div class="avviso avviso-errore">${icona('avviso')}<div><strong>${numero(c.errore)} documenti non sono arrivati.</strong>
      Gli altri sono a posto. «Riprova i non riusciti» ritenta solo quelli.</div></div>`);
  } else if (lavoro.stato === 'finito') {
    fine.push(`<div class="avviso avviso-bene">${icona('fatto')}<div><strong>Tutto trasferito.</strong>
      In Viewpoint i file appena arrivati restano «in elaborazione» per qualche minuto: è normale.</div></div>`);
  }
  $('#esitoFinale').innerHTML = fine.join('');

  $('#ferma').hidden = !inCorso;
  $('#riprova').hidden = !(lavoro.stato === 'finito' && c.errore) && lavoro.stato !== 'fermato';
  $('#riprova').textContent = lavoro.stato === 'fermato' ? 'Riprendi' : 'Riprova i non riusciti';
  $('#nuovo').hidden = inCorso;
  $('#rapporto').hidden = inCorso || !lavoro.fatti;
  // «Riprova» è il pulsante principale quando c'è: «Nuovo trasferimento» passa in secondo piano.
  $('#nuovo').className = 'bottone ' + ($('#riprova').hidden ? 'bottone-primario' : 'bottone-secondario');
}

/** Interroga lo stato ogni secondo finche' il lavoro gira. */
function segui() {
  clearInterval(timer);
  timer = setInterval(async () => {
    try {
      const { lavoro } = await api('/api/travaso/stato');
      if (!lavoro) return clearInterval(timer);
      mostraLavoro(lavoro);
      if (lavoro.stato !== 'in_corso') clearInterval(timer);
    } catch { /* un'interrogazione persa non conta: si riprova fra un secondo */ }
  }, 1000);
}

function tornaAllaScelta() {
  clearInterval(timer);
  $('#avanzamento').hidden = true;
  $('#scelte').hidden = false;
  $('#controllo').hidden = false;
  // la cartella di partenza si rilegge: ora risulta «già trasferita»
  apriSorgente(sorgente?.percorso || '');
}

// ── avvio ─────────────────────────────────────────────────────────────────
$('#avvia').addEventListener('click', avvia);
$('#ferma').addEventListener('click', async () => {
  $('#ferma').disabled = true;
  $('#ferma').textContent = 'Mi fermo dopo questo file…';
  try { await invia('/api/travaso/ferma'); } finally { $('#ferma').disabled = false; $('#ferma').textContent = 'Ferma'; }
});
// Riprova / Riprendi: stesso lavoro di prima. Il registro salta cio' che e' gia' arrivato.
$('#riprova').addEventListener('click', async () => {
  const l = ultimoLavoro;
  if (!l) return;
  try {
    const { lavoro } = await invia('/api/travaso/avvia', { sorgente: l.sorgentePercorso ?? l.sorgente, ...l.destinazione });
    mostraLavoro(lavoro);
    segui();
  } catch (e) {
    $('#esitoFinale').innerHTML = `<div class="avviso avviso-errore">${icona('avviso')}<div>${esc(e.message)}</div></div>`;
  }
});
$('#nuovo').addEventListener('click', tornaAllaScelta);

let attesaSotto = null;
$('#sotto').addEventListener('input', () => {
  clearTimeout(attesaSotto);
  attesaSotto = setTimeout(aggiornaControllo, 400);     // non un controllo a ogni tasto
});

(async () => {
  const pillola = $('#statoViewpoint');
  let stato;
  try {
    stato = await api('/api/travaso/stato');
  } catch (e) {
    pillola.className = 'pillola pillola-errore';
    pillola.innerHTML = '<span class="punto"></span>Server non raggiungibile';
    $('#nonProntoMotivo').textContent = e.message + '.';
    $('#nonPronto').hidden = false;
    $('#scelte').hidden = true;
    $('#controllo').hidden = true;
    return;
  }
  radice = stato.radice || radice;
  if (!stato.pronto) {
    pillola.className = 'pillola pillola-errore';
    pillola.innerHTML = '<span class="punto"></span>Non disponibile';
    $('#nonProntoMotivo').textContent = stato.motivo.charAt(0).toUpperCase() + stato.motivo.slice(1) + '.';
    $('#nonPronto').hidden = false;
    $('#scelte').hidden = true;
    $('#controllo').hidden = true;
    return;
  }
  // «Collegato» vuol dire solo che ci sono utente e password: il primo elenco delle cartelle
  // dice se Viewpoint risponde davvero. E se il server parla con il Viewpoint finto di prova
  // va detto in chiaro: quei file non arrivano a Trimble.
  if (stato.viewpoint?.prova) {
    pillola.className = 'pillola pillola-attenzione';
    pillola.innerHTML = '<span class="punto"></span>Viewpoint di prova';
    $('#inProva').hidden = false;
  } else {
    pillola.className = 'pillola pillola-bene';
    pillola.innerHTML = '<span class="punto"></span>Viewpoint collegato';
    pillola.title = stato.viewpoint?.host || '';
  }

  apriSorgente('');
  apriDestinazione([]);
  // Un trasferimento gia' in corso (avviato da un'altra scheda, o prima di ricaricare): lo si mostra subito.
  if (stato.lavoro?.stato === 'in_corso') {
    mostraLavoro(stato.lavoro);
    segui();
  }
})();
