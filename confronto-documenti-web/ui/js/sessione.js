// "><(((º> sabusabu <º)))><"
// sessione.js — ONLINE: accesso con la pagina /accesso e cookie di sessione (server.py _password_gate).
//
// Tre compiti:
//  1. Sessione scaduta mentre la pagina è aperta: ogni chiamata a /api/... risponde 401 in JSON. Invece di far
//     comparire errori sparsi in ogni modulo, qui fetch viene avvolta una volta sola: un 401 da questo sito porta
//     alla pagina di accesso, che poi riporta qui (anche sul confronto aperto, ?job=<id>). Un 403 con
//     cambio_password (password da cambiare, reimpostata mentre la pagina era aperta) porta al cambio password.
//     Le chiamate ad altri siti (lo store di Vercel Blob su vercel.com) non si toccano.
//  2. Pulsante «Esci» nella barra in alto (index.html #esciBtn): compare solo se il login è attivo
//     (GET /api/sessione → login true; in locale col login spento resta nascosto) e manda POST /api/esci.
//  3. Utenti senza storico (dal 14/12/2026, strumenti/utenti_online.py): avviso che i confronti si cancellano
//     all'uscita, e all'uscita si svuota anche l'elenco Storico di questo browser (localStorage di storico.js):
//     sul server quei confronti non ci sono più, e sul PC non deve restare traccia neanche dei nomi dei file.
// Va importato per PRIMO in app.js: così fetch è già avvolta quando gli altri moduli fanno le loro chiamate.

const fetchOriginale = window.fetch.bind(window);
let giaInUscita = false;
// Chiave dell'elenco Storico in localStorage: la stessa di storico.js (CHIAVE).
const CHIAVE_STORICO = 'storicoConfronti';

// Porta alla pagina di accesso una volta sola, anche se nello stesso momento falliscono più chiamate.
function vaiAllAccesso(motivo) {
  if (giaInUscita) return;
  giaInUscita = true;
  const torna = location.pathname + location.search;
  location.assign('/accesso?motivo=' + motivo + (torna && torna !== '/' ? '&torna=' + encodeURIComponent(torna) : ''));
}

function stessoSito(risorsa) {
  try {
    const url = new URL(typeof risorsa === 'string' ? risorsa : (risorsa && risorsa.url) || '', location.href);
    return url.origin === location.origin;
  } catch { return false; }
}

window.fetch = async (risorsa, opzioni) => {
  const r = await fetchOriginale(risorsa, opzioni);
  if (stessoSito(risorsa)) {
    if (r.status === 401) vaiAllAccesso('scaduta');
    else if (r.status === 403 && !giaInUscita) {
      // Solo il 403 del cambio password obbligatorio; gli altri 403 (es. «non è un tuo confronto») li gestisce
      // il modulo che ha chiamato. clone(): il corpo resta leggibile anche per lui.
      try {
        if ((await r.clone().json()).cambio_password) { giaInUscita = true; location.assign('/accesso/password'); }
      } catch { /* non JSON */ }
    }
  }
  return r;
};

export async function initSessione() {
  const btn = document.querySelector('#esciBtn');
  if (!btn) return;
  let info;
  try { info = await (await fetchOriginale('/api/sessione')).json(); } catch { return; }
  if (!info || !info.login) return;          // login spento (prove in locale): niente da cui uscire
  btn.hidden = false;
  btn.title = 'Esci (' + (info.nome || info.utente) + ')'
    + (info.senza_storico ? ': i confronti di questa sessione vengono cancellati' : '');
  if (info.senza_storico) {
    // Chi è uscito chiudendo il browser senza «Esci» ha lasciato qui l'elenco dei confronti della sessione di
    // prima (sul server sono già cancellati o lo saranno a breve): si tengono solo quelli di questa sessione,
    // cominciata 8 ore prima della scadenza (server.py SESSIONE_S).
    if (info.scade) {
      const inizio = (info.scade - 8 * 3600) * 1000;
      try {
        const lista = JSON.parse(localStorage.getItem(CHIAVE_STORICO)) || [];
        const tenuti = lista.filter(x => Date.parse(x.creato) >= inizio);
        if (tenuti.length !== lista.length) localStorage.setItem(CHIAVE_STORICO, JSON.stringify(tenuti));
      } catch { /* storage bloccato o elenco illeggibile */ }
    }
    const avviso = document.querySelector('#avvisoEffimero');
    if (avviso) avviso.hidden = false;
    const durata = document.querySelector('#storicoDurata');
    if (durata) {
      durata.textContent = 'Restano disponibili solo fino a quando esci (al più tardi 8 ore dopo l’accesso): '
        + 'poi vengono cancellati, con i loro report.';
    }
  }
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    let vai = '/accesso?motivo=uscito', cancellato = !!info.senza_storico;
    try {
      const esito = await (await fetchOriginale('/api/esci', { method: 'POST' })).json();
      vai = esito.vai || vai;
      cancellato = cancellato || !!esito.storico_cancellato;
    } catch { /* si esce comunque */ }
    if (cancellato) {
      try { localStorage.removeItem(CHIAVE_STORICO); } catch { /* storage bloccato */ }
    }
    giaInUscita = true;
    location.assign(vai);
  });
}
