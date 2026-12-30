// "><(((º> sabusabu <º)))><"
/**
 * firma.js — client Node del motore della firma digitale (shared/firma), per Lettore DDT, OCR Documenti,
 * Verifica Requisiti e Ponte Trimble. Gemello di busta.py (programmi Python).
 *
 *   const firma = require('../shared/firma/firma.js')        // oppure import firma from '…/firma.mjs'
 *   if (firma.eBustaFirmata(buffer, nome)) {
 *     const { contenuto, nomeContenuto, rapporto } = await firma.apri(buffer, nome)
 *     // contenuto = il PDF dentro la busta; rapporto = esito, riepilogo, firme (JSON di firma.py apri)
 *   }
 *
 * eBustaFirmata non ha dipendenze e non lancia processi. apri() esegue `firma.py apri` con il Python di
 * shared/firma/.venv, o di .venv-<NOMEPC> se questo PC ha il suo (FIRMA_PYTHON per cambiarlo, vedi pythonFirma):
 * la verifica (catena, revoca, elenchi eIDAS) sta tutta lì.
 * Il motore si cerca in FIRMA_DIR, poi in <cartella dell'eseguibile>\shared\firma (programmi impacchettati in un
 * .exe, dove questo file sta DENTRO l'eseguibile), poi nella cartella di questo file: vedi candidatiMotore.
 * Errori: codice 'FIRMA_NON_INSTALLATA' (motore assente o .venv mancante: su Windows l'installazione parte da
 * sola in disparte alla prima busta e il messaggio dice di riprovare fra qualche minuto) e
 * 'BUSTA_ILLEGGIBILE' (.p7m rotto o firma staccata, messaggio leggibile per l'utente).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const CARTELLA = __dirname;
// 1.2.840.113549.1.7.2 (SignedData) in DER: è nei primi byte di ogni busta CAdES
const OID_SIGNED_DATA = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02]);
// 1.2.840.113549.1.9.16.1.31 (TimeStampedData, RFC 5544): busta .tsd, documento + marca temporale
const OID_TIMESTAMPED_DATA = Buffer.from([0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x1f]);
// buste che contengono il documento; .p7s = solo firme, il documento è un file a parte
const RX_ESTENSIONI_BUSTA = /\.(p7m|tsd|m7m)\s*$/i;
const RX_BYTERANGE = /\/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]/;

function derConOid(der) {
  const testa = der.subarray(0, 64);
  return der[0] === 0x30 && (testa.includes(OID_SIGNED_DATA) || testa.includes(OID_TIMESTAMPED_DATA));
}

/**
 * Vero se il file è una busta che contiene il documento (.p7m, .tsd, .m7m): per estensione o per contenuto
 * (DER, base64/PEM, messaggio MIME con la marca temporale). I PDF firmati dentro (PAdES) li riconosce ePdfFirmato,
 * le firme staccate (.p7s) eFirmaStaccata.
 */
function eBustaFirmata(buffer, nome) {
  if (nome && RX_ESTENSIONI_BUSTA.test(String(nome))) return true;
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return false;
  if (derConOid(buffer)) return true;
  let testo = buffer.subarray(0, 64 * 1024).toString('latin1').trim();
  // .m7m senza estensione: MIME multipart con una parte di marca (un .eml con un .p7m allegato non lo è)
  const testa = testo.slice(0, 4096).toLowerCase();
  if (/^(mime-version|content-type):/.test(testa) && testa.includes('multipart') &&
      /timestamp|\.tsr\b|\.tst\b/i.test(buffer.toString('latin1'))) return true;
  if (testo.startsWith('-----BEGIN')) testo = testo.split(/\r?\n/).filter((r) => r && !r.startsWith('-----')).join('');
  if (!/^M[IC]/.test(testo)) return false;
  const pulito = testo.replace(/\s+/g, '').slice(0, 4096);
  if (!/^[A-Za-z0-9+/=]+$/.test(pulito)) return false;
  return derConOid(Buffer.from(pulito, 'base64'));
}

/** Vero per un file .p7s (solo firme): si apre con apri(firme, nome, { documento: il file firmato }). */
function eFirmaStaccata(nome) {
  return Boolean(nome) && /\.p7s\s*$/i.test(String(nome));
}

/** Vero se il file è un PDF con una firma dentro (PAdES) o una marca del documento: c'è un /ByteRange. */
function ePdfFirmato(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.subarray(0, 1024).includes('%PDF-')) return false;
  return RX_BYTERANGE.test(buffer.toString('latin1'));
}

/** "contratto.pdf.p7m" → "contratto.pdf", anche .tsd, .m7m, .p7s (il nome vero lo dà poi il motore, che guarda
 *  anche il contenuto). Il nome resta per compatibilità con i programmi che lo usano già. */
function nomeSenzaP7m(nome) {
  let n = path.basename(String(nome || 'documento.pdf.p7m'));
  while (/\.(p7m|tsd|m7m|p7s)$/i.test(n)) n = n.slice(0, -4);
  return n || 'documento.pdf';
}

/** Cartelle dove può stare il motore (firma.py, installa.bat e, installato, .venv), nell'ordine in cui si provano. */
function candidatiMotore() {
  const candidati = [];
  // 1. indicata a mano: motore installato altrove (es. una sola copia per più programmi sullo stesso PC)
  if (process.env.FIRMA_DIR) candidati.push(path.resolve(process.env.FIRMA_DIR));
  // 2. accanto all'eseguibile: nei programmi impacchettati (Lettore DDT con pkg) questo file sta dentro l'exe,
  //    dove Python non legge firma.py e non si può creare .venv; gli script di build ci copiano il motore con
  //    shared/firma/copia-motore.bat. Con node.exe normale la cartella non esiste e si passa oltre.
  candidati.push(path.join(path.dirname(process.execPath), 'shared', 'firma'));
  // 3. la cartella di questo file: programmi lanciati dal repo o da una copia della suite
  candidati.push(CARTELLA);
  return candidati;
}

/** La prima cartella candidata che contiene firma.py, oppure null se il motore non c'è da nessuna parte. */
function cartellaMotore() {
  return candidatiMotore().find((c) => fs.existsSync(path.join(c, 'firma.py'))) || null;
}

/**
 * Nome di questo PC, come lo scrive Windows in %COMPUTERNAME% (maiuscolo): è il suffisso dell'ambiente Python
 * "di questo PC" (.venv-<NOMEPC>). Stessa regola in busta.py (nome_pc) e in installa.bat, che usa %COMPUTERNAME%.
 */
function nomePc() {
  return String(process.env.COMPUTERNAME || os.hostname() || '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
}

/**
 * L'interprete con le librerie di verifica, nell'ordine: FIRMA_PYTHON, l'ambiente di questo PC
 * (.venv-<NOMEPC>) se c'è, altrimenti il .venv del motore trovato.
 * Perché due ambienti (30/12/2026): un .venv contiene il percorso assoluto del Python con cui è stato creato.
 * Quando la cartella della suite è la stessa su due PC (OneDrive, copia) il .venv di uno non parte sull'altro
 * ("No Python at ..."). installa.bat in quel caso crea .venv-<NOMEPC> accanto, senza toccare .venv: ogni PC
 * usa il suo e nessuno rompe quello dell'altro.
 */
function pythonFirma() {
  if (process.env.FIRMA_PYTHON) return process.env.FIRMA_PYTHON;
  const cartella = cartellaMotore() || CARTELLA;
  const eseguibile = process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';
  const pc = nomePc();
  if (pc) {
    const delPc = path.join(cartella, '.venv-' + pc, eseguibile);
    if (fs.existsSync(delPc)) return delPc;
  }
  return path.join(cartella, '.venv', eseguibile);
}

// Installazione automatica alla prima busta (solo Windows, solo senza FIRMA_PYTHON): i programmi lanciati dal repo
// la fanno già nei loro avvia.bat, ma un .exe copiato su un PC o un servizio avviato in altro modo non passa di lì.
// installa.bat ha un lock suo: se più programmi lo lanciano insieme lavora uno solo. Al massimo un tentativo ogni
// 10 minuti per processo: se finisce senza .venv (manca Python, niente rete) non si riprova a ogni documento e il
// messaggio dice di lanciarlo a mano, così l'amministratore vede l'errore.
const RIPROVA_INSTALLAZIONE_MS = 10 * 60 * 1000;
let ultimaInstallazione = 0;

/** Avvia installa.bat in disparte. Rende 'avviata' | 'in corso' | 'non riuscita' | 'manuale' (non si può da qui). */
function avviaInstallazione(cartella) {
  if (process.platform !== 'win32' || process.env.FIRMA_PYTHON || !cartella) return 'manuale';
  if (!fs.existsSync(path.join(cartella, 'installa.bat'))) return 'manuale';
  if (fs.existsSync(path.join(cartella, '.installazione.lock'))) return 'in corso';
  if (Date.now() - ultimaInstallazione < RIPROVA_INSTALLAZIONE_MS) return 'non riuscita';
  try {
    // cwd = cartella del motore, così cmd non deve quotare percorsi con spazi e parentesi ("Program Files (x86)").
    // '.\' esplicito: con NoDefaultCurrentDirectoryInExePath=1 (impostata da alcuni ambienti per sicurezza) cmd non
    // cerca i comandi senza percorso nella cartella corrente. Processo staccato e senza finestra: sopravvive a chi
    // l'ha chiesto e non trattiene la richiesta in corso.
    const figlio = spawn('cmd.exe', ['/d', '/c', '.\\installa.bat'],
      { cwd: cartella, detached: true, stdio: 'ignore', windowsHide: true });
    figlio.on('error', () => {});
    figlio.unref();
    ultimaInstallazione = Date.now();
    return 'avviata';
  } catch {
    return 'manuale';
  }
}

/** Messaggio per chi ha caricato la busta quando il motore non è pronto (codice FIRMA_NON_INSTALLATA). */
function messaggioNonInstallato(cartella) {
  if (!cartella) {
    return 'Componente firma digitale non trovato: copiare la cartella shared\\firma della suite accanto al ' +
      `programma o indicarla con FIRMA_DIR (cercato in: ${candidatiMotore().join('; ')})`;
  }
  const stato = avviaInstallazione(cartella);
  if (stato === 'avviata' || stato === 'in corso') {
    return 'Componente firma digitale in installazione (la prima volta prepara Python, librerie ed elenchi ' +
      'ufficiali, serve la rete): riprovare fra qualche minuto';
  }
  return `Componente firma digitale non installato: lanciare ${path.join(cartella, 'installa.bat')} ` +
    '(serve Python 3.12 e la rete)';
}

function errore(codice, messaggio) {
  const e = new Error(messaggio);
  e.code = codice;
  return e;
}

/**
 * Apre il file firmato e verifica le firme.
 * @param {Buffer} buffer  il file .p7m / .tsd / .m7m / PDF firmato dentro / .p7s (o un file qualunque: se non è
 *                         firmato torna com'è; un PDF firmato dentro torna com'è, col rapporto)
 * @param {string} nome    nome originale (serve a ricavare quello del documento contenuto)
 * @param {{rete?: boolean, verifica?: boolean, timeoutMs?: number, documento?: Buffer}} [opzioni]
 *                         documento = il file firmato, per una firma staccata .p7s
 * @returns {Promise<{contenuto: Buffer, nomeContenuto: string, rapporto: object}>}
 */
async function apri(buffer, nome, opzioni = {}) {
  const { rete = true, verifica = true, timeoutMs = 180_000, documento = null } = opzioni;
  const cartella = cartellaMotore();
  const py = pythonFirma();
  if (!cartella || !fs.existsSync(py)) throw errore('FIRMA_NON_INSTALLATA', messaggioNonInstallato(cartella));
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'firma-'));
  try {
    const entrata = path.join(tmp, 'busta.p7m');
    const uscita = path.join(tmp, 'contenuto');
    await fs.promises.writeFile(entrata, buffer);
    const args = [path.join(cartella, 'firma.py'), 'apri', entrata, '--nome', String(nome || 'documento.p7m'), '--estrai', uscita];
    if (documento) {
      const doc = path.join(tmp, 'documento');
      await fs.promises.writeFile(doc, documento);
      args.push('--documento', doc);
    }
    if (!rete) args.push('--senza-rete');
    if (!verifica) args.push('--senza-verifica');
    const { codice, stdout, stderr } = await new Promise((resolve) => {
      execFile(py, args, { cwd: cartella, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' } },
      (err, out, errOut) => resolve({ codice: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: out, stderr: errOut }));
    });
    const righe = String(stdout).trim().split(/\r?\n/);
    let rapporto = {};
    try { rapporto = JSON.parse(righe[righe.length - 1] || '{}'); } catch { /* stdout vuoto: errore sotto */ }
    if (codice === 2) throw errore('BUSTA_ILLEGGIBILE', rapporto.errore || 'Busta firmata illeggibile');
    // "No Python at '...'": lo scrive python.exe di un .venv quando il Python con cui è stato creato non c'è più
    // (ambiente arrivato da un altro PC con la cartella condivisa, o Python disinstallato). Per chi usa il
    // programma è un motore non installato: parte installa.bat, che crea l'ambiente di questo PC (.venv-<NOMEPC>).
    if (codice !== 0 && /No Python at /.test(String(stderr))) throw errore('FIRMA_NON_INSTALLATA', messaggioNonInstallato(cartella));
    if (codice !== 0) throw errore('FIRMA_ERRORE', `Verifica della firma non riuscita: ${String(stderr).slice(-500)}`);
    const contenuto = await fs.promises.readFile(uscita);
    return { contenuto, nomeContenuto: rapporto.nome_contenuto || nomeSenzaP7m(nome), rapporto };
  } finally {
    fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  eBustaFirmata, ePdfFirmato, eFirmaStaccata, apri, nomeSenzaP7m, pythonFirma, cartellaMotore, candidatiMotore, nomePc,
};
