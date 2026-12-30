// "><(((º> sabusabu <º)))><"
/**
 * Ricostruisce dist/ quando non corrisponde più ai sorgenti di src/.
 *
 * Verifica Requisiti parte dal codice compilato (`npm start` = `node dist/server.js`), e dist/ non è nel repo: un
 * aggiornamento dei sorgenti (git pull, sincronizzazione della cartella condivisa) non lo tocca. avvia.bat
 * ricompilava solo se dist\server.js mancava, quindi dopo un aggiornamento il server girava ancora col codice
 * vecchio: il 30/12/2026 la copia in uso non aveva il controllo `requireEditorChecklist` sulle checklist, presente
 * nei sorgenti da giorni. Una correzione di sicurezza che resta in src/ e non arriva a chi usa l'app non serve.
 *
 * Come decide: dopo ogni build riuscita scrive in dist/.impronta.json due impronte SHA-256, quella dei sorgenti
 * (src/, tsconfig.json, package.json) e quella dei .js prodotti. All'avvio le ricalcola: se una delle due è diversa
 * (sorgenti cambiati, dist copiato a metà dalla sincronizzazione o toccato a mano, impronta assente) ricompila.
 * Si confrontano i contenuti e non le date: in una cartella sincronizzata fra due PC le date non dicono chi è più
 * nuovo (dist\server.js può essere di ieri accanto a file di due settimane fa).
 *
 * Se la build fallisce esce con 1 e NON lascia partire il server: meglio un errore chiaro che il codice vecchio.
 *
 * Lo chiamano avvia.bat (prima di `npm start`) e lo script `prestart` di package.json (per chi lancia `npm start`
 * a mano). Uso: node scripts/build-se-serve.js
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

/** File dell'impronta, dentro dist/ così sparisce insieme a lui. */
const FILE_IMPRONTA = '.impronta.json';

/** Elenco ordinato dei file sotto `cartella` che passano `tieni(percorsoRelativo)`; [] se la cartella non c'è. */
function elenca(cartella, tieni) {
  const trovati = [];
  const visita = (dir, relativo) => {
    let voci;
    try {
      voci = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const voce of voci) {
      const rel = relativo ? `${relativo}/${voce.name}` : voce.name;
      if (voce.isDirectory()) visita(path.join(dir, voce.name), rel);
      else if (voce.isFile() && tieni(rel)) trovati.push(rel);
    }
  };
  visita(cartella, '');
  return trovati.sort();
}

/**
 * Impronta SHA-256 di un insieme di file: nome e contenuto di ognuno, in ordine. I fine riga si uniformano (CRLF ->
 * LF) perché git li cambia da un PC all'altro (core.autocrlf) senza che il codice sia diverso.
 */
function impronta(cartella, relativi) {
  const h = crypto.createHash('sha256');
  for (const rel of relativi) {
    h.update(`\0${rel}\0`);
    h.update(fs.readFileSync(path.join(cartella, rel), 'utf8').replace(/\r\n/g, '\n'));
  }
  return h.digest('hex');
}

/** Impronta di ciò da cui dipende la build: tutto src/, più tsconfig.json e package.json (opzioni e dipendenze). */
function improntaSorgenti(radice) {
  const file = elenca(path.join(radice, 'src'), () => true).map((r) => `src/${r}`);
  for (const extra of ['tsconfig.json', 'package.json']) {
    if (fs.existsSync(path.join(radice, extra))) file.push(extra);
  }
  return impronta(radice, file);
}

/** Impronta del codice che il server esegue davvero: i .js di dist/ (non le mappe, non l'impronta stessa). */
function improntaProdotti(radice) {
  const dist = path.join(radice, 'dist');
  return impronta(dist, elenca(dist, (rel) => rel.endsWith('.js')));
}

/** Le impronte salvate dall'ultima build riuscita, o null se mancano o non si leggono. */
function leggiImpronta(radice) {
  try {
    const dati = JSON.parse(fs.readFileSync(path.join(radice, 'dist', FILE_IMPRONTA), 'utf8'));
    return typeof dati.sorgenti === 'string' && typeof dati.prodotti === 'string' ? dati : null;
  } catch {
    return null;
  }
}

/** Perché serve ricompilare (testo per chi guarda la finestra), oppure '' se dist/ è quello dei sorgenti. */
function motivoBuild(radice) {
  if (!fs.existsSync(path.join(radice, 'dist', 'server.js'))) return 'dist mancante';
  const salvata = leggiImpronta(radice);
  if (!salvata) return 'dist costruito senza impronta: non si sa da quali sorgenti';
  if (salvata.sorgenti !== improntaSorgenti(radice)) return 'i sorgenti sono cambiati dopo l\'ultima build';
  if (salvata.prodotti !== improntaProdotti(radice)) return 'dist incompleto o modificato dopo l\'ultima build';
  return '';
}

/** Compila con il TypeScript del progetto (stesso comando di `npm run build`). true se è andata bene. */
function compila(radice) {
  const tsc = path.join(radice, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(tsc)) {
    console.error('TypeScript non trovato in node_modules: eseguire "npm install" in questa cartella.');
    return false;
  }
  return spawnSync(process.execPath, [tsc], { cwd: radice, stdio: 'inherit' }).status === 0;
}

/**
 * Porta dist/ in pari con i sorgenti. Ritorna { ok, costruito, motivo }.
 *  - dist già in pari: non fa nulla (ok true, costruito false);
 *  - altrimenti toglie la vecchia impronta, compila e, solo se la build riesce, scrive quella nuova. L'impronta dei
 *    sorgenti è calcolata PRIMA di compilare: se un file cambia durante la build, al prossimo avvio si ricompila.
 * `costruisci` si può sostituire nei test (riceve la radice, ritorna true/false).
 */
function assicuraBuild(radice, costruisci = compila) {
  const motivo = motivoBuild(radice);
  if (!motivo) return { ok: true, costruito: false, motivo: '' };
  const file = path.join(radice, 'dist', FILE_IMPRONTA);
  fs.rmSync(file, { force: true });
  const sorgenti = improntaSorgenti(radice);
  if (!costruisci(radice) || !fs.existsSync(path.join(radice, 'dist', 'server.js'))) {
    return { ok: false, costruito: false, motivo };
  }
  fs.writeFileSync(file, JSON.stringify({ sorgenti, prodotti: improntaProdotti(radice) }, null, 1));
  return { ok: true, costruito: true, motivo };
}

module.exports = { assicuraBuild, motivoBuild, improntaSorgenti, improntaProdotti, FILE_IMPRONTA };

if (require.main === module) {
  const radice = path.resolve(__dirname, '..');
  const motivo = motivoBuild(radice);
  if (motivo) console.log(`Build necessaria (${motivo})...`);
  const esito = assicuraBuild(radice);
  if (!esito.ok) {
    console.error('Build non riuscita: il server non parte con il codice vecchio. Correggere gli errori sopra.');
    process.exit(1);
  }
  if (esito.costruito) console.log('Build completata.');
}
