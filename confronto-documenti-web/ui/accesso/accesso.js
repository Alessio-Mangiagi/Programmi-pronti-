// "><(((º> sabusabu <º)))><"
// accesso.js — logica della pagina di accesso (ui/accesso/index.html), sul modello di portale/assets/js/login.js.
//
// Manda username e password a POST /api/accesso (server.py accesso). Il server:
//   200 {ok, vai}  → ha messo il cookie di sessione confronto_sessione; si va a `vai` (la pagina chiesta prima
//                    del login, già controllata dal server: solo percorsi di questo sito);
//   401 {error}    → credenziali non valide;
//   429 {error}    → troppi tentativi falliti da questo indirizzo, blocco di 15 minuti come nel Portale;
//   503 {error}    → login non configurato online (manca la password nelle variabili del progetto).
// Parametri dell'indirizzo che la pagina capisce:
//   ?torna=<percorso>  dove tornare dopo l'accesso (lo mette server.py quando manda qui chi non è entrato);
//   ?motivo=scaduta    la sessione è finita mentre la pagina era aperta (ui/js/sessione.js);
//   ?motivo=uscito     si è premuto «Esci».

const form = document.getElementById('form');
const err = document.getElementById('err');
const btn = document.getElementById('btn');
const user = document.getElementById('username');
const pass = document.getElementById('password');
const occhio = document.getElementById('occhio');
const caps = document.getElementById('caps');
const parametri = new URLSearchParams(location.search);

// Messaggio sopra i campi. info=true per gli avvisi neutri (uscita, sessione scaduta), in blu e non in rosso.
function avvisa(testo, info = false) {
  err.textContent = testo || '';
  err.classList.toggle('info', !!info);
}

const MOTIVI = {
  scaduta: 'La sessione è scaduta: accedi di nuovo per continuare.',
  uscito: 'Sei uscito da Confronto Documenti.',
};
if (MOTIVI[parametri.get('motivo')]) avvisa(MOTIVI[parametri.get('motivo')], true);

// Mostra / nasconde la password. Il fuoco torna nel campo, così si continua a scrivere.
occhio.addEventListener('click', () => {
  const visibile = pass.type === 'password';
  pass.type = visibile ? 'text' : 'password';
  occhio.setAttribute('aria-pressed', String(visibile));
  occhio.setAttribute('aria-label', visibile ? 'Nascondi la password' : 'Mostra la password');
  pass.focus();
});

// Avviso del blocco maiuscole: getModifierState dice lo stato a ogni tasto premuto nel campo password.
function controllaMaiuscole(e) {
  if (typeof e.getModifierState === 'function') caps.hidden = !e.getModifierState('CapsLock');
}
pass.addEventListener('keydown', controllaMaiuscole);
pass.addEventListener('keyup', controllaMaiuscole);
pass.addEventListener('blur', () => { caps.hidden = true; });

// Riscrivendo nei campi si toglie il bordo rosso dell'errore precedente.
[user, pass].forEach(el => el.addEventListener('input', () => el.removeAttribute('aria-invalid')));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  // Controllo dei campi vuoti qui e non con quello del browser (novalidate nel form): il messaggio resta
  // nello stesso posto e nella stessa lingua degli errori del server.
  if (!user.value.trim() || !pass.value) {
    avvisa('Scrivi username e password.');
    (user.value.trim() ? pass : user).focus();
    return;
  }
  avvisa('');
  btn.disabled = true; btn.textContent = 'Accesso…';
  try {
    const r = await fetch('/api/accesso', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: user.value, password: pass.value, torna: parametri.get('torna') || '/' }),
    });
    let data = {};
    try { data = await r.json(); } catch { /* risposta non JSON: messaggio generico sotto */ }
    if (r.ok && data.ok) {
      // replace: «indietro» dal programma non deve riportare sulla pagina di accesso.
      location.replace(data.vai || '/');
      return;
    }
    avvisa(data.error || ('Accesso non riuscito (risposta ' + r.status + ').'));
    if (r.status === 401) {
      // Non si dice quale dei due è sbagliato (come nel Portale): si svuota la password e si riparte da lì.
      pass.value = '';
      pass.setAttribute('aria-invalid', 'true');
      pass.focus();
    }
  } catch {
    avvisa('Errore di rete. Controlla la connessione e riprova.');
  }
  btn.disabled = false; btn.textContent = 'Entra';
});
