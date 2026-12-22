// Pagina delle opzioni dell'estensione. I valori iniziali devono restare uguali a
// quelli di contenuto.js (PREDEFINITE): sono due script separati, senza moduli in comune.
const PREDEFINITE = {
  nomeApp: 'Ponte Trimble',
  modello: 'http://localhost:3011/?vfp_id={id}&vfp_nome={nome}&vfp_url={url}',
  selettoreLink: 'a[href*="/Document/" i]',
  flottante: true,
};

const $ = (id) => document.getElementById(id);
const esito = $('esito');

function mostra(valori) {
  $('nomeApp').value = valori.nomeApp;
  $('modello').value = valori.modello;
  $('selettoreLink').value = valori.selettoreLink;
  $('flottante').checked = Boolean(valori.flottante);
}

function dici(testo, errore = false) {
  esito.textContent = testo;
  esito.classList.toggle('errore', errore);
}

/** Messaggio d'errore, o '' se i valori vanno bene. */
function controlla(valori) {
  if (!valori.nomeApp) return 'Manca il nome sul pulsante.';
  try {
    const u = new URL(valori.modello.replace(/\{(id|nome|url|pagina)\}/g, 'x'));
    if (!['http:', 'https:'].includes(u.protocol)) return 'L\'indirizzo deve iniziare con http:// o https://';
  } catch {
    return 'L\'indirizzo dell\'app non è valido.';
  }
  try {
    document.querySelector(valori.selettoreLink);
  } catch {
    return 'Il selettore CSS non è valido.';
  }
  return '';
}

$('modulo').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const valori = {
    nomeApp: $('nomeApp').value.trim(),
    modello: $('modello').value.trim(),
    selettoreLink: $('selettoreLink').value.trim(),
    flottante: $('flottante').checked,
  };
  const errore = controlla(valori);
  if (errore) return dici(errore, true);
  chrome.storage.sync.set(valori, () => dici('Salvato. Le pagine di Viewpoint già aperte si aggiornano da sole.'));
});

$('ripristina').addEventListener('click', () => {
  chrome.storage.sync.set(PREDEFINITE, () => { mostra(PREDEFINITE); dici('Valori iniziali ripristinati.'); });
});

chrome.storage.sync.get(PREDEFINITE, mostra);
