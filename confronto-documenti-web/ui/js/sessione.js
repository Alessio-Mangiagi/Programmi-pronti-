// "><(((º> sabusabu <º)))><"
// sessione.js — ONLINE: accesso con la pagina /accesso e cookie di sessione (server.py _password_gate).
//
// Due compiti:
//  1. Sessione scaduta mentre la pagina è aperta: ogni chiamata a /api/... risponde 401 in JSON. Invece di far
//     comparire errori sparsi in ogni modulo, qui fetch viene avvolta una volta sola: un 401 da questo sito porta
//     alla pagina di accesso, che poi riporta qui (anche sul confronto aperto, ?job=<id>). Le chiamate ad altri
//     siti (lo store di Vercel Blob su vercel.com) non si toccano.
//  2. Pulsante «Esci» nella barra in alto (index.html #esciBtn): compare solo se il login è attivo
//     (GET /api/sessione → login true; in locale col login spento resta nascosto) e manda POST /api/esci.
// Va importato per PRIMO in app.js: così fetch è già avvolta quando gli altri moduli fanno le loro chiamate.

const fetchOriginale = window.fetch.bind(window);
let giaInUscita = false;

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
  if (r.status === 401 && stessoSito(risorsa)) vaiAllAccesso('scaduta');
  return r;
};

export async function initSessione() {
  const btn = document.querySelector('#esciBtn');
  if (!btn) return;
  let info;
  try { info = await (await fetchOriginale('/api/sessione')).json(); } catch { return; }
  if (!info || !info.login) return;          // login spento (prove in locale): niente da cui uscire
  btn.hidden = false;
  btn.title = 'Esci (' + info.utente + ')';
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    let vai = '/accesso?motivo=uscito';
    try { vai = (await (await fetchOriginale('/api/esci', { method: 'POST' })).json()).vai || vai; } catch { /* si va comunque */ }
    giaInUscita = true;
    location.assign(vai);
  });
}
