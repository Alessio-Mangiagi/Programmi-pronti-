// "><(((º> sabusabu <º)))><"
// Pagina "Protocollo automatico" (protocollo.html). Legge GET /api/protocollo/stato e lo disegna:
// impostazioni (acceso/spento, orario, prossimo giro, database), giro in corso o ultimo giro
// progetto per progetto, e cosa resta fuori. I bottoni chiamano POST /api/protocollo/prova e
// /api/protocollo/avvia: il server risponde subito (202) e il giro continua in sottofondo,
// quindi mentre c'e' un giro in corso la pagina rilegge lo stato ogni secondo e mezzo.
// Niente framework, JS in file esterno: la CSP del Ponte vieta gli script in linea.
const $ = (sel) => document.querySelector(sel);
const messaggio = $('#messaggio');
let attesa = null;   // timer della rilettura mentre un giro e' in corso

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const numero = (n) => Number(n || 0).toLocaleString('it-IT');
const quando = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

async function api(percorso, metodo = 'GET', corpo) {
  const res = await fetch(percorso, corpo === undefined ? { method: metodo }
    : { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const dati = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
  return dati;
}

function avvisa(testo, errore = false) {
  messaggio.textContent = testo;
  messaggio.classList.toggle('errore', errore);
}

// Esiti di src/travaso.js (e di caricaDocumento in src/trimble/vfp.js) raggruppati in cinque colonne.
// In prova esiste solo "da_fare": nuovo e nuova versione non si distinguono senza caricare.
const GRUPPI = {
  nuovi: ['creato', 'completato', 'da_fare'],
  versioni: ['revisionato'],
  presenti: ['uguale', 'identico', 'saltato', 'ignorato'],
  doppioni: ['doppione'],
  errori: ['errore'],
};
const somma = (conteggi, gruppo) => GRUPPI[gruppo].reduce((t, k) => t + (conteggi?.[k] || 0), 0);

// ── 1. impostazioni ─────────────────────────────────────────────────────
function disegnaImpostazioni(s) {
  const badge = $('#statoAutomatico');
  badge.textContent = 'Automatico: ' + (s.automatico ? 'acceso' : 'spento');
  badge.className = 'badge ' + (s.automatico ? 'badge-ok' : 'badge-neutro');
  $('#valAutomatico').textContent = s.automatico ? 'Acceso' : 'Spento (si avvia solo a mano)';
  // s.orari: gli orari validi di PROTOCOLLO_ORA (uno o piu', avvii multipli in giornata).
  // Server vecchio senza s.orari: si ripiega sul testo grezzo s.ora.
  const orari = Array.isArray(s.orari) && s.orari.length ? s.orari : [s.ora];
  $('#valOra').textContent = orari.length > 1
    ? orari.length + ' volte al giorno, appena possibile dopo le ' + orari.slice(0, -1).join(', ') + ' e le ' + orari.at(-1)
    : 'ogni giorno, appena possibile dopo le ' + orari[0];
  // Il server dice "adesso" quando un orario e' passato e il suo giro non e' ancora fatto:
  // parte al prossimo controllo, entro un minuto.
  const subito = s.prossimo && new Date(s.prossimo) - Date.now() < 60_000;
  const fatto = s.turnoFattoOggi ? ' — oggi già fatto il giro delle ' + s.turnoFattoOggi
    : s.fattoOggi ? ' — oggi già fatto' : '';
  $('#valProssimo').textContent = !s.automatico ? '—'
    : s.inCorso ? 'in corso adesso'
    : subito ? 'appena possibile (entro un minuto)'
    : quando(s.prossimo) + fatto;
  $('#valDatabase').textContent = s.database || 'non trovato';
  disegnaDestinazione(s);
  disegnaQuali(s);
  $('#percorso').textContent = s.cartella || '04_Segreteria';
  $('#notaAccensione').hidden = s.automatico;
  // Un giro alla volta: con un giro in corso i bottoni restano spenti.
  $('#prova').disabled = !!s.inCorso;
  $('#avvia').disabled = !!s.inCorso;
}

// Destinazione (s.destinazione: 'vfp' | 'skytower', dal 28/12/2026). Server vecchio senza il campo = Viewpoint.
const NOMI = { vfp: 'Viewpoint', skytower: 'SkyTower' };
function disegnaDestinazione(s) {
  const dove = s.destinazione || 'vfp';
  for (const b of document.querySelectorAll('.interruttore [data-sistema]')) {
    b.setAttribute('aria-checked', String(b.dataset.sistema === dove));
    b.disabled = !!s.inCorso;   // durante un giro la destinazione non cambia
  }
  $('#nomeDestinazione').textContent = NOMI[dove];
  $('#spiegaDestinazione').textContent = dove === 'skytower'
    ? 'il progetto SkyTower con lo stesso codice commessa (tutte le commesse del DMS; i progetti che mancano li crea il Ponte, con le stesse cartelle, workflow, gruppi e campi degli altri)'
    : 'il progetto Viewpoint il cui nome comincia con lo stesso codice commessa, anche dentro una regione (tutte le commesse del DMS; i progetti che mancano li crea il Ponte, con le stesse cartelle e gli stessi gruppi di distribuzione degli altri)';
  $('#notaDestinazione').textContent = dove === 'skytower'
    ? 'Le chiamate a SkyTower girano a nome di ' + (s.destinazioneUtente || 'chi avvia il giro') + ': serve un amministratore dell\'organizzazione per creare i progetti.'
    : '';
}

// Quali documenti (s.quali: 'giorno' | 'tutto', dal 29/12/2026) e freno dei file vuoti di Viewpoint (s.freno).
let quali = 'giorno';
function disegnaQuali(s) {
  quali = s.quali || 'tutto';     // server vecchio senza il campo: portava tutto
  for (const b of document.querySelectorAll('.interruttore [data-quali]')) {
    b.setAttribute('aria-checked', String(b.dataset.quali === quali));
    b.disabled = !!s.inCorso;
  }
  $('#notaQuali').textContent = quali === 'giorno'
    ? 'Quelli caricati nel DMS nell\'ultimo giorno disponibile, più quelli rimasti indietro dall\'ultimo giro riuscito.'
    : 'Tutto lo storico del protocollo: il primo giro può essere lungo.';
  const freno = $('#freno');
  freno.hidden = !s.freno;
  freno.textContent = s.freno ? 'Viewpoint: l\'ultimo file caricato è rimasto vuoto (' + quando(s.freno.quando)
    + '). I giri automatici fanno solo la prova finché un «Avvia adesso» non riesce. Con SkyTower il problema non c\'è.' : '';
}

async function scegliQuali(scelta) {
  try {
    disegnaImpostazioni(await api('/api/protocollo/quali', 'POST', { quali: scelta }));
    avvisa((scelta === 'giorno' ? 'Solo i documenti dell\'ultimo giorno.' : 'Tutti i documenti.') + ' Vale anche per i giri automatici.');
  } catch (e) {
    avvisa('Scelta non cambiata: ' + e.message, true);
  }
}

async function scegli(sistema) {
  try {
    const s = await api('/api/protocollo/destinazione', 'POST', { sistema });
    disegnaImpostazioni(s);
    avvisa('Destinazione: ' + NOMI[sistema] + '. Vale anche per i giri automatici.');
  } catch (e) {
    avvisa('Destinazione non cambiata: ' + e.message, true);
  }
}

// ── barra di avanzamento ────────────────────────────────────────────────
/**
 * La barra sotto i pulsanti. La usano il richiamo (richiamo-pagina.js, in byte) e il giro (in file).
 * @param {{fatti?:number, totale?:number, testo:string, finita?:boolean}} p  totale 0 = lavoro in corso di durata ignota
 */
function mostraBarra({ fatti = 0, totale = 0, testo, finita = false }) {
  const barra = $('#barra');
  // mai 100% prima della fine: l'ultimo file puo' essere ancora in viaggio
  const percento = finita ? 100 : totale ? Math.min(99, Math.floor((fatti / totale) * 100)) : null;
  $('#avanzamento').hidden = false;
  if (percento === null) barra.removeAttribute('value'); else barra.value = percento;
  barra.classList.toggle('finita', finita);
  $('#barraPercento').textContent = percento === null ? '' : percento + '%';
  $('#barraTesto').textContent = testo;
}

let giroSeguito = false;     // la pagina ha visto il giro in corso: alla fine la barra si chiude, non sparisce
function disegnaBarraGiro(g, inCorso) {
  if (inCorso) {
    giroSeguito = true;
    const a = g.avanzamento || {};
    mostraBarra({ fatti: a.fatti, totale: a.totale, testo: (a.totale ? numero(a.fatti) + ' di ' + numero(a.totale) + ' file · ' : '') + (a.fase || 'In corso') });
  } else if (giroSeguito) {
    giroSeguito = false;
    const errori = somma(g?.conteggi, 'errori');
    if (g?.stato === 'finito') mostraBarra({ finita: true, testo: (g.prova ? 'Prova finita' : 'Trasferimento finito') + (errori ? ' con ' + numero(errori) + (errori === 1 ? ' errore' : ' errori') : ', nessun errore') });
    else $('#avanzamento').hidden = true;      // non riuscito: il motivo e' nel riquadro del giro
  }
}

// ── 2. giro in corso / ultimo giro ──────────────────────────────────────
function disegnaGiro(g, inCorso) {
  const riquadro = $('#riquadroGiro');
  if (!g) { riquadro.hidden = true; return; }
  riquadro.hidden = false;

  $('#titoloGiro').textContent = (inCorso ? 'Giro in corso' : 'Ultimo giro') + (g.prova ? ' — prova' : '')
    + (g.destinazione ? ' · ' + NOMI[g.destinazione] : '')
    + (g.quali === 'giorno' ? ' · ultimo giorno' : g.quali === 'tutto' ? ' · tutto' : '');
  const badge = $('#badgeGiro');
  const etichette = { in_corso: ['in corso', 'badge-corso'], finito: ['finito', 'badge-ok'], errore: ['non riuscito', 'badge-errore'] };
  const [testo, classe] = etichette[g.stato] || [g.stato, 'badge-neutro'];
  badge.textContent = testo;
  badge.className = 'badge ' + classe;

  const tot = (k) => somma(g.conteggi, k);
  const parti = ['Avviato ' + quando(g.avviato) + (g.motivo ? ' (' + g.motivo + ')' : '')];
  if (g.finito) parti.push('finito ' + quando(g.finito));
  // g.dal e' l'ora locale del DMS («2026-12-28 00:00:00»): si mostra com'e', senza passare da un fuso
  if (g.dal) parti.push('documenti caricati dal ' + g.dal.slice(8, 10) + '/' + g.dal.slice(5, 7) + '/' + g.dal.slice(0, 4) + ' ore ' + g.dal.slice(11, 16));
  if (g.progetti?.length) {
    parti.push(g.progetti.length + ' progetti');
    parti.push(numero(tot('nuovi')) + (g.prova ? ' file da portare' : ' file nuovi'));
    if (tot('doppioni')) parti.push(numero(tot('doppioni')) + ' doppioni saltati');
    if (tot('errori')) parti.push(numero(tot('errori')) + ' errori');
  }
  $('#riassuntoGiro').textContent = parti.join(' · ') + '.';
  const avviso = $('#avvisoGiro');
  avviso.hidden = !g.avviso;
  avviso.textContent = g.avviso || '';
  const err = $('#erroreGiro');
  err.hidden = !g.errore;
  err.textContent = g.errore || '';

  // Tabella: un progetto per riga. Il CSV arriva solo dopo che il progetto e' finito.
  const righe = (g.progetti || []).map((p) => {
    const c = p.conteggi || {};
    const fatto = !inCorso || Object.keys(c).length > 0;
    const csv = p.id && fatto && !p.errore
      ? `<a class="finto-link" href="/api/protocollo/rapporto/${encodeURIComponent(p.id)}${g.prova ? '?prova=1' : ''}" download>Rapporto CSV</a>`
      : '';
    const nome = NOMI[g.destinazione] || NOMI.vfp;
    return `<tr>
      <td>${esc(p.progetto)}${p.daCreare ? ` <span class="badge badge-neutro">progetto ${nome} da creare</span>` : ''}${p.creato ? ` <span class="badge badge-ok">progetto ${nome} creato</span>` : ''}${p.errore || p.avviso ? `<span class="errore-riga">${esc(p.errore || p.avviso)}</span>` : ''}</td>
      <td class="num">${numero(p.file)}</td>
      <td class="num">${fatto ? numero(somma(c, 'nuovi')) : '…'}</td>
      <td class="num">${g.prova ? '—' : fatto ? numero(somma(c, 'versioni')) : '…'}</td>
      <td class="num">${fatto ? numero(somma(c, 'presenti')) : '…'}</td>
      <td class="num">${fatto ? numero(somma(c, 'doppioni')) : '…'}</td>
      <td class="num${somma(c, 'errori') ? ' ko' : ''}">${fatto ? numero(somma(c, 'errori')) : '…'}</td>
      <td>${csv}</td>
    </tr>`;
  });
  $('#tabellaProgetti').innerHTML = righe.length
    ? righe.join('')
    : `<tr><td colspan="8" class="vuoto">${inCorso ? 'Lettura dei progetti Viewpoint e del DMS…' : 'Nessun progetto elaborato.'}</td></tr>`;
}

// ── 3. rimasti fuori ────────────────────────────────────────────────────
function disegnaFuori(g) {
  const riquadro = $('#riquadroFuori');
  const fuori = g?.fuori;
  if (!fuori) { riquadro.hidden = true; return; }
  riquadro.hidden = false;

  const commesse = Object.entries(fuori.commesseNonInViewpoint || {}).sort((a, b) => b[1] - a[1]);
  const totale = commesse.reduce((t, [, n]) => t + n, 0) + (fuori.senzaCommessa || 0);
  $('#totaleFuori').textContent = numero(totale) + ' protocolli';
  $('#senzaCommessa').innerHTML = `<strong>${numero(fuori.senzaCommessa)}</strong> protocolli non hanno la commessa nel DMS (campo «Progetto» vuoto): non si sa in quale progetto metterli.`;

  // Vanno tutte le commesse: resta fuori chi nel DMS non ce l'ha e, verso Viewpoint, i codici in due progetti.
  $('#spiegaFuori').textContent = 'Si portano tutte le commesse con un codice nel DMS. Resta fuori solo chi non ha la commessa: va indicata nel DMS.';
  $('#tabellaFuoriBox').hidden = !commesse.length;
  const elenco = $('#elencoSenzaCommessa');
  elenco.hidden = !fuori.elenco?.length;
  elenco.innerHTML = (fuori.elenco || []).map((p) => '<li>' + esc(p.numero) + ' — ' + esc(p.oggetto) + '</li>').join('');
  if (fuori.elenco?.length) $('#senzaCommessa').innerHTML += ' Quelli del periodo di questo giro:';

  // Codici presenti in due progetti Viewpoint: nessuno dei due riceve, per non sbagliare.
  const amb = $('#ambigui');
  amb.hidden = !g.ambigui?.length;
  amb.textContent = g.ambigui?.length ? 'Codici in più di un progetto Viewpoint, quindi saltati: ' + g.ambigui.join(', ') : '';

  $('#tabellaFuori').innerHTML = commesse.length
    ? commesse.map(([codice, n]) => `<tr><td>${esc(codice)}</td><td class="num">${numero(n)}</td></tr>`).join('')
    : '<tr><td colspan="2" class="vuoto">Tutte le commesse del DMS hanno un progetto in Viewpoint.</td></tr>';
}

// ── stato e rilettura ───────────────────────────────────────────────────
async function aggiorna() {
  clearTimeout(attesa);
  try {
    const s = await api('/api/protocollo/stato');
    disegnaImpostazioni(s);
    const g = s.inCorso || s.ultimo;
    disegnaGiro(g, !!s.inCorso);
    disegnaBarraGiro(g, !!s.inCorso);
    disegnaFuori(g);
    if (s.inCorso) attesa = setTimeout(aggiorna, 1500);
    else if (messaggio.dataset.attesa) { avvisa(''); delete messaggio.dataset.attesa; }
  } catch (e) {
    avvisa('Non riesco a leggere lo stato: ' + e.message, true);
    attesa = setTimeout(aggiorna, 10000);
  }
}

async function lancia(prova) {
  // Il giro vero carica davvero su Viewpoint: si chiede conferma, la prova no.
  if (!prova && !confirm('Avviare adesso il giro vero?\n\n' + (quali === 'giorno' ? 'I documenti dell\'ultimo giorno' : 'TUTTI i documenti del protocollo') + ' verranno caricati nei progetti ' + $('#nomeDestinazione').textContent + '. Conviene fare prima una prova e controllarla.')) return;
  try {
    avvisa(prova ? 'Prova avviata: nessun file viene caricato.' : 'Giro avviato.');
    messaggio.dataset.attesa = '1';
    await api('/api/protocollo/' + (prova ? 'prova' : 'avvia'), 'POST');
  } catch (e) {
    avvisa(e.message, true);
    delete messaggio.dataset.attesa;
  }
  aggiorna();
}

for (const b of document.querySelectorAll('.interruttore [data-sistema]')) {
  b.addEventListener('click', () => { if (b.getAttribute('aria-checked') !== 'true') scegli(b.dataset.sistema); });
}
for (const b of document.querySelectorAll('.interruttore [data-quali]')) {
  b.addEventListener('click', () => { if (b.getAttribute('aria-checked') !== 'true') scegliQuali(b.dataset.quali); });
}
$('#prova').addEventListener('click', () => lancia(true));
$('#avvia').addEventListener('click', () => lancia(false));
aggiorna();
