// "><(((º> sabusabu <º)))><"
// password.js — cambio password (ui/accesso/password.html), sul modello di portale/assets/js/password.js.
//
// GET /api/sessione dice chi è entrato e se il cambio è obbligatorio (deve_cambiare: primo accesso o password
// reimpostata da chi amministra); senza sessione si torna alla pagina di accesso.
// POST /api/password {attuale, nuova} (server.py cambia_password): 200 {ok, vai} con il cookie nuovo, 400 regole
// (almeno 8 caratteri, diversa dall'attuale), 403 password attuale errata, 429 troppi tentativi.
// «Esci» manda POST /api/esci: per chi non ha storico chiude anche la sessione dei confronti.

const form = document.getElementById('form');
const err = document.getElementById('err');
const btn = document.getElementById('btn');
const caps = document.getElementById('caps');

(async function chiSei() {
  try {
    const r = await fetch('/api/sessione');
    if (r.status === 401) { location.replace('/accesso'); return; }
    const info = await r.json();
    if (!info.login) { location.replace('/'); return; }
    document.getElementById('sub').textContent = `Ciao ${info.nome}, imposta una nuova password.`;
    document.getElementById('note').hidden = !info.deve_cambiare;
  } catch { /* rete assente: il modulo resta usabile, l'invio dirà l'errore */ }
})();

// Avviso del blocco maiuscole su tutti e tre i campi.
document.querySelectorAll('input[type="password"]').forEach(el => {
  const controlla = e => { if (typeof e.getModifierState === 'function') caps.hidden = !e.getModifierState('CapsLock'); };
  el.addEventListener('keydown', controlla);
  el.addEventListener('keyup', controlla);
  el.addEventListener('input', () => el.removeAttribute('aria-invalid'));
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const attuale = document.getElementById('attuale').value;
  const nuova = document.getElementById('nuova').value;
  const conferma = document.getElementById('conferma').value;
  // Stessi controlli del server, qui per dirlo subito senza un giro di rete.
  if (!attuale) { err.textContent = 'Scrivi la password attuale.'; return; }
  if (nuova.length < 8) { err.textContent = 'La nuova password deve avere almeno 8 caratteri.'; return; }
  if (nuova !== conferma) {
    err.textContent = 'Le due password non coincidono.';
    document.getElementById('conferma').setAttribute('aria-invalid', 'true');
    return;
  }
  if (nuova === attuale) { err.textContent = 'La nuova password deve essere diversa da quella attuale.'; return; }

  btn.disabled = true; btn.textContent = 'Aggiornamento…';
  try {
    const r = await fetch('/api/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attuale, nuova }),
    });
    let data = {};
    try { data = await r.json(); } catch { /* risposta non JSON */ }
    if (r.ok && data.ok) { location.replace(data.vai || '/'); return; }
    if (r.status === 401) { location.replace('/accesso?motivo=scaduta'); return; }
    err.textContent = data.error || ('Aggiornamento non riuscito (risposta ' + r.status + ').');
    if (r.status === 403) document.getElementById('attuale').setAttribute('aria-invalid', 'true');
  } catch {
    err.textContent = 'Errore di rete. Controlla la connessione e riprova.';
  }
  btn.disabled = false; btn.textContent = 'Aggiorna password';
});

document.getElementById('esci').addEventListener('click', async () => {
  let vai = '/accesso?motivo=uscito';
  try { vai = (await (await fetch('/api/esci', { method: 'POST' })).json()).vai || vai; } catch { /* si esce comunque */ }
  location.replace(vai);
});
