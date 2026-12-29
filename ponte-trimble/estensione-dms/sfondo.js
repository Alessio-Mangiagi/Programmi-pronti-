// "><(((º> sabusabu <º)))><"
// Scarica UN documento da KnoS con la sessione aperta in questo browser e lo manda al Ponte, che lo controlla
// con peso e MD5 del DMS (src/richiamo.js). Non legge password ne' cookie e non salva niente: li aggiunge il
// browser, come quando si clicca il link. Accetta solo link ai documenti del sito indicato nel manifest e
// risponde solo alla pagina del Ponte.
const SITO_DMS = new URL(chrome.runtime.getManifest().host_permissions[0].replace('*', '')).origin;
const PERCORSO = '/KnoS_Catalog/';

async function richiama({ chiave, url }, ponte) {
  const u = new URL(url);
  if (u.origin !== SITO_DMS || !u.pathname.startsWith(PERCORSO)) return { ok: false, errore: 'link non ammesso' };

  let res;
  try {
    res = await fetch(u, { credentials: 'include', cache: 'no-store' });
  } catch {
    // rete assente, oppure KnoS ha rimandato al sito di accesso, che l'estensione non puo' leggere
    return { ok: false, accesso: true, errore: 'KnoS non risponde o chiede l\'accesso' };
  }
  const paginaWeb = /text\/html/i.test(res.headers.get('content-type') || '') && !/\.html?$/i.test(u.pathname);
  if (res.status === 401 || res.status === 403 || paginaWeb) return { ok: false, accesso: true, errore: 'KnoS chiede l\'accesso, o il documento non è permesso' };
  if (!res.ok) return { ok: false, errore: 'KnoS risponde ' + res.status };

  const invio = await fetch(ponte + '/api/protocollo/richiamo/' + encodeURIComponent(chiave), {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/octet-stream' }, body: await res.blob(),
  });
  if (invio.ok) return { ok: true };
  const { errore } = await invio.json().catch(() => ({}));
  return { ok: false, errore: errore || 'il Ponte risponde ' + invio.status };
}

chrome.runtime.onMessage.addListener((messaggio, mittente, rispondi) => {
  if (mittente.id !== chrome.runtime.id || !mittente.url) return false;
  richiama(messaggio, new URL(mittente.url).origin).then(rispondi, (e) => rispondi({ ok: false, errore: e.message }));
  return true;                              // la risposta arriva dopo
});
