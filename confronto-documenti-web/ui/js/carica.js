// "><(((º> sabusabu <º)))><"
// carica.js — ONLINE: come parte un confronto su Vercel (solo nella copia confronto-documenti-web).
//
// Nell'originale la pagina manda i due file a POST /api/compare in una FormData e poi interroga
// /api/jobs/<id> ogni secondo. Online non si può: le funzioni Vercel accettano al massimo 4,5 MB per
// richiesta, durano al massimo 300 s e due richieste possono finire su istanze diverse. Quindi:
//   1. i due documenti vanno dal browser DIRETTAMENTE allo store Vercel Blob privato, con upload() del
//      client ufficiale (vendor/vercel-blob-client.js, impacchettato da strumenti/prepara.py), che chiede
//      il permesso a POST /api/blob/token (server.py: un token per quel solo file, per un'ora);
//   2. POST /api/compare riceve in JSON solo i pathname nello store e le opzioni, e risponde in streaming:
//      una riga JSON per ogni aggiornamento (stessi campi che compare.js leggeva dal polling) e un'ultima
//      riga con l'esito;
//   3. se l'esito è "continua" (documento lungo: OCR o anteprime non stanno in un giro), si rilancia
//      /api/compare con lo "stato" ricevuto e il lavoro riprende da dove era arrivato.
// I documenti caricati li cancella il server a confronto finito; se il confronto si ferma prima
// (Annulla, errore) li cancella questa pagina con POST /api/blob/elimina. Quelli rimasti comunque
// (pagina chiusa a metà) li toglie la pulizia giornaliera del server.
import { upload } from './vendor/vercel-blob-client.js';

// Confronti avviati da questa pagina e non ancora finiti: id → {status, message}. Li mostra lo Storico
// (storico.js) al posto dello stato che l'originale chiedeva al server, che online non lo conosce.
export const inCorso = new Map();

// Chiudere la pagina ferma i confronti in corso (li porta avanti il browser): si chiede conferma.
window.addEventListener('beforeunload', e => {
  if ([...inCorso.values()].some(x => !['error', 'cancelled'].includes(x.status))) e.preventDefault();
});

function esadecimale(nByte) {
  const a = new Uint8Array(nByte);
  crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Id di un confronto nuovo: 12 esadecimali, lo stesso formato degli id del server (che lo accetta
// al primo giro). Generarlo qui permette di metterlo nello Storico prima che il confronto parta (lotti).
export const nuovoId = () => esadecimale(6);

// Carica un file nello store a caricati/<cartella>/<nome>: il server accetta solo pathname così
// (blob_store.CARICATI_RE). Niente multipart: ogni parte conterebbe come un'operazione del piano.
async function caricaFile(file, cartella, signal, onUploadProgress) {
  const nome = (file.name || 'documento').replace(/[\/\\\x00-\x1f]/g, '_').slice(-200);
  const b = await upload('caricati/' + cartella + '/' + nome, file, {
    access: 'private', handleUploadUrl: '/api/blob/token', abortSignal: signal, onUploadProgress,
  });
  return { pathname: b.pathname, nome: file.name || nome };
}

// Un giro di /api/compare: legge lo streaming riga per riga, passa gli aggiornamenti ad avanzamento()
// e rende l'ultima riga (status done | error | cancelled | continua). Lo streaming che si chiude senza
// ultima riga (rete, funzione chiusa da Vercel) solleva GiroInterrotto: il chiamante può ripetere il giro.
class GiroInterrotto extends Error {}

async function giro(corpo, signal, avanzamento) {
  const r = await fetch('/api/compare', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal,
  });
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json()).error; } catch { /* risposta non JSON (es. 413 di Vercel) */ }
    throw new Error(msg || ('Il server ha risposto ' + r.status + (r.status === 413 ? ': documento troppo grande per un giro.' : '.')));
  }
  const lettore = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', ultima = null;
  for (;;) {
    const { value, done } = await lettore.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const riga = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!riga) continue;
      const msg = JSON.parse(riga);
      if (['done', 'error', 'cancelled', 'continua'].includes(msg.status)) ultima = msg;
      else avanzamento(msg);
    }
  }
  if (!ultima) throw new GiroInterrotto('Connessione interrotta durante il confronto.');
  return ultima;
}

// Confronta due file e rende il job finito (lo stesso oggetto di GET /api/jobs/<id>).
//   opzioni:     campi delle impostazioni (compare.js → opzioni()), stessi nomi e valori della FormData
//   id:          id del confronto (nuovoId() se non dato)
//   signal:      AbortSignal per Annulla
//   avanzamento: callback con {status, message, total_pages, current_page} a ogni aggiornamento
// Errori: Error con il messaggio da mostrare (anche per Annulla: signal.aborted dice se è quello).
export async function confronta({ a, b, opzioni, id = nuovoId(), signal, avanzamento = () => {} }) {
  const aggiorna = msg => {
    inCorso.set(id, { status: msg.status, message: msg.message });
    avanzamento(msg);
  };
  const caricati = [];
  aggiorna({ status: 'queued', message: 'Caricamento file...' });
  try {
    const cartella = esadecimale(16);
    const totale = Math.max(a.size + b.size, 1), fatti = { a: 0, b: 0 };
    const progresso = lato => p => {
      fatti[lato] = p.loaded;
      aggiorna({ status: 'queued', message: 'Caricamento file: ' + Math.round(100 * (fatti.a + fatti.b) / totale) + '%' });
    };
    // uno dopo l'altro: se il secondo fallisce, del primo si sa il pathname e si cancella
    const da = await caricaFile(a, cartella, signal, progresso('a'));
    caricati.push(da.pathname);
    const db = await caricaFile(b, cartella, signal, progresso('b'));
    caricati.push(db.pathname);

    let stato = null, ripetizioni = 0;
    for (;;) {
      let fine;
      try {
        fine = await giro({ a: da, b: db, opzioni, job_id: id, stato }, signal, aggiorna);
      } catch (err) {
        // giro caduto a metà: si ripete con lo stato di prima (al massimo due volte di fila)
        if (err instanceof GiroInterrotto && !signal?.aborted && ripetizioni++ < 2) continue;
        throw err;
      }
      ripetizioni = 0;
      if (fine.status === 'continua') {
        stato = fine.stato;
        aggiorna(fine);
        continue;
      }
      if (fine.status === 'done') {
        inCorso.delete(id);
        return fine;
      }
      caricati.length = 0;                       // errore o annullato dal server: i documenti li ha già tolti lui
      throw new Error(fine.message || 'Confronto interrotto.');
    }
  } catch (err) {
    if (caricati.length) {
      fetch('/api/blob/elimina', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pathnames: caricati }), keepalive: true,
      }).catch(() => {});
    }
    const annullato = !!signal?.aborted;
    const messaggio = annullato ? 'Confronto annullato.' : (err.message || String(err));
    inCorso.set(id, { status: annullato ? 'cancelled' : 'error', message: messaggio });
    throw new Error(messaggio);
  }
}
