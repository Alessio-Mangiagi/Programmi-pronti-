// "><(((º> sabusabu <º)))><"
// Gira nella pagina Protocollo del Ponte: dice alla pagina che l'estensione c'e' e passa le sue richieste a
// sfondo.js (una pagina non puo' leggere un altro sito, l'estensione si'). Messaggi con window.postMessage:
//   pagina -> { ponteDms: 'richiama', chiave, url }      estensione -> { ponteDms: 'esito', chiave, ok, errore?, accesso? }
document.documentElement.dataset.ponteDms = chrome.runtime.getManifest().version;

window.addEventListener('message', async (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.ponteDms !== 'richiama') return;
  const { chiave, url } = e.data;
  let esito;
  try {
    esito = await chrome.runtime.sendMessage({ chiave, url });
  } catch (err) {
    // succede dopo un aggiornamento dell'estensione, finche' la pagina non si ricarica
    esito = { ok: false, ferma: true, errore: 'l\'estensione non risponde: ricaricare la pagina (' + err.message + ')' };
  }
  window.postMessage({ ponteDms: 'esito', chiave, ...esito }, location.origin);
});
