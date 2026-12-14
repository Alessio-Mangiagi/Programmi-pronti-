// helpers.ts — Utilità condivise: costanti, validazione, gestione cartelle per-commessa,
// scrittura atomica serializzata, CSV, path security. Usate da tutti i moduli route.

import fs from 'fs';
import path from 'path';
import os from 'os';
// "><(((º> sabusabu <º)))><"
import { createHash, randomUUID } from 'crypto';
import { Request } from 'express';
import { config } from '../config';
import { ipReale } from '../utils/richiesta';
import { neutralizzaFormula } from '../utils/csv';
import { eFirmaStaccata, MESSAGGIO_P7S } from '../services/firmaDigitale';

export const appConfig = config;

/**
 * Un parametro di rotta come stringa.
 *
 * Da express 5 i tipi dichiarano `req.params.x` come `string | string[]`: con i
 * wildcard un parametro puo' ripetersi. Le rotte di questa app usano solo
 * segnaposto singoli (`/:id`), quindi in pratica e' sempre una stringa — ma il
 * controllo va fatto una volta qui, non con venti cast sparsi nei file rotta.
 * Parametro assente o vuoto -> stringa vuota, che le validazioni gia' scartano.
 */
export function param(params: Record<string, unknown>, nome: string): string {
  const valore = params[nome];
  if (Array.isArray(valore)) return typeof valore[0] === 'string' ? valore[0] : '';
  return typeof valore === 'string' ? valore : '';
}

// ── Regex condivise per validazione ──────────────────────────────────────────
// commessaId: alphanumerico, underscore, trattino. Max 64 char (previene path traversal)
export const COMMESSA_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// UUID standard: 8-4-4-4-12 hex digits
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── Cartelle base ────────────────────────────────────────────────────────────
// Detecta se il processo è pkg-compiled (executable standalone) o script Node.js
const isPkg = typeof (process as unknown as { pkg?: unknown }).pkg !== 'undefined';
// BASE_DIR: root progetto (necessario per gestire relative paths consistentemente)
export const BASE_DIR = isPkg ? path.dirname(process.execPath) : path.join(__dirname, '..', '..');
// DATA_ROOT: cartella dei dati per commessa (data/<commessaId>/…). DDT_DATA_ROOT solo per i test
// (src/__tests__/env.ts): le commesse finte dei test (__test__, …) non finiscono nell'installazione.
export const DATA_ROOT = process.env.DDT_DATA_ROOT || path.join(BASE_DIR, 'data');
// Cartelle temporanee su OS temp folder per PDF upload e output Excel
export const UPLOAD_FOLDER = path.join(os.tmpdir(), 'pdf_to_xlsx_uploads');
export const OUTPUT_FOLDER = path.join(os.tmpdir(), 'pdf_to_xlsx_outputs');

// Crea cartelle temp se non esistono
[UPLOAD_FOLDER, OUTPUT_FOLDER].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ── Dati per-commessa: data/<commessaId>/{versions,json_exports,autosave,…} ──
// Funzioni di path security: non permette path traversal anche con commessaId malevolo

// Cartella root per una commessa. Applica due validazioni:
// 1. Regex whitelist (alphanumerico, _, -)
// 2. path.relative check (blocca ../ traversal)
export function commessaDataDir(commessaId: string): string {
  // Validazione 1: regex whitelist contro caratteri pericolosi
  if (!COMMESSA_ID_RE.test(commessaId)) {
    throw Object.assign(new Error('commessaId non valido'), { statusCode: 400 });
  }

  const base = DATA_ROOT;
  const dir = path.join(base, commessaId);

  // Validazione 2: path.relative check → se il path è esterno a base, startsWith '..'
  // Previene path traversal anche con commessaId='../../etc/passwd'
  const rel = path.relative(base, dir);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw Object.assign(new Error('commessaId non valido'), { statusCode: 400 });
  }

  // Crea cartella se non esiste
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Cartella versioni del progetto (per versionamento storico)
export function commessaVersionsFolder(commessaId: string): string {
  const dir = path.join(commessaDataDir(commessaId), 'versions');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Cartella export JSON (audit trail conversioni PDF)
export function commessaJsonFolder(commessaId: string): string {
  const dir = path.join(commessaDataDir(commessaId), 'json_exports');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Path file autosave (stato sessione ripristinabile)
export function commessaAutosavePath(commessaId: string): string {
  return path.join(commessaDataDir(commessaId), 'project_autosave.json');
}

// ── Nome file di lavoro univoco ─────────────────────────────────────────────
// UPLOAD_FOLDER e OUTPUT_FOLDER sono condivisi da tutte le commesse: un nome
// derivato dal PDF (es. "DDT 001.xlsx") fa collidere due utenti che convertono
// documenti omonimi, e tra la scrittura e l'invio il file dell'uno può finire
// sovrascritto dai dati dell'altro. Il nome sul disco è quindi sempre univoco;
// quello leggibile resta solo nell'header Content-Disposition del download.
export function uniqueOutputPath(commessaId: string, ext: string = '.xlsx'): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const rand = randomUUID().slice(0, 8);
  return path.join(OUTPUT_FOLDER, `${commessaId}_${stamp}_${process.pid}_${rand}${ext}`);
}

// ── Nome leggibile di un export del flusso manuale ──────────────────────────
// Il nome arriva da fuori: il campo "fileName" che Claude riporta nel JSON (il nome del PDF allegato su
// claude.ai) o il nome del PDF caricato nella pagina. Con più PDF allegati insieme Claude li unisce con
// " + ": 19 DDT fanno oltre 1.000 caratteri, e Windows non scrive un file il cui nome supera i 255
// (l'errore è un ENOENT fuorviante). Con quel nome si scrivono la copia JSON dell'archivio
// (data/<commessa>/json_exports), l'Excel scaricato e i documenti mandati a SkyTower e al Magazzino.
//
// 120 e non 255: al nome si aggiungono ".json" e il suffisso del file temporaneo di
// writeFileAtomicSerial, e il percorso intero deve restare sotto i 260 caratteri per i programmi che
// non reggono i percorsi lunghi (Esplora file, backup, il Magazzino in Python).
export const LUNGHEZZA_MAX_NOME_EXPORT = 120;

/**
 * Nome base (senza estensione) con cui archiviare e far scaricare un export, oppure `undefined` se dal
 * nome richiesto non resta niente di utilizzabile (il chiamante ripiega sul nome con la data).
 *
 * - solo l'ultimo pezzo del percorso (niente path traversal) e niente caratteri vietati da Windows;
 * - si toglie l'estensione solo se lo è davvero: un punto seguito da 1-5 lettere o cifre con almeno
 *   una lettera (".pdf", ".xlsx", ".p7m"). I DDT di cantiere hanno i punti nel nome
 *   ("2026.11.03_Vinci_CS_03.13", "2026.11_FORNITORE (19 file)"): togliere tutto dall'ultimo punto
 *   li riduceva a "2026", e ogni riepilogo del mese sovrascriveva il precedente in "2026.json";
 * - oltre LUNGHEZZA_MAX_NOME_EXPORT si accorcia e si chiude con "_" + 8 cifre dell'impronta SHA-1 del
 *   nome intero: lo stesso lotto di PDF dà sempre lo stesso nome (riesportarlo aggiorna il suo export),
 *   due lotti che cominciano con gli stessi file no (non si sovrascrivono).
 *
 * La usano /claude-to-excel (per scrivere) e /ddt-check-duplicates (per riconoscere l'export che si
 * sta rifacendo): devono dare lo stesso nome, quindi il calcolo sta solo qui.
 */
export function nomeExportSicuro(nomeRichiesto: unknown): string | undefined {
  if (typeof nomeRichiesto !== 'string') return undefined;
  const base = path
    .basename(nomeRichiesto)
    // eslint-disable-next-line no-control-regex -- i caratteri di controllo sono proprio ciò che va tolto dai nomi file
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.(?=[A-Za-z0-9]{1,5}$)(?=[0-9]*[A-Za-z])[A-Za-z0-9]+$/, '')
    .trim()
    // Windows scarta punti e spazi in fondo al nome: "DDT." e "DDT" sarebbero lo stesso file
    .replace(/[. ]+$/, '');
  if (!base) return undefined;
  if (base.length <= LUNGHEZZA_MAX_NOME_EXPORT) return base;
  const impronta = createHash('sha1').update(base).digest('hex').slice(0, 8);
  const testa = base
    .slice(0, LUNGHEZZA_MAX_NOME_EXPORT - impronta.length - 1)
    .replace(/[. ]+$/, '');
  return `${testa}_${impronta}`;
}

// ── Pulizia: elimina i file più vecchi di maxAgeMs ──────────────────────────
// Le cartelle di lavoro in %TEMP% non hanno un tetto di file: senza potatura i
// PDF caricati e gli Excel già scaricati restano lì per sempre.
export function pruneOlderThan(folder: string, maxAgeMs: number): number {
  let removed = 0;
  const cutoff = Date.now() - maxAgeMs;
  try {
    for (const name of fs.readdirSync(folder)) {
      const full = path.join(folder, name);
      try {
        const st = fs.statSync(full);
        if (!st.isFile() || st.mtimeMs >= cutoff) continue;
        fs.unlinkSync(full);
        removed += 1;
      } catch (_) {} // file sparito o in uso: riproveremo al prossimo giro
    }
  } catch (_) {} // cartella assente: niente da potare
  return removed;
}

// ── Pulizia: mantieni solo gli ultimi N file per cartella ──────────────────
// Elimina file più vecchi per limitare crescita disco (es. json_exports, versions)
export function pruneFolder(folder: string, maxFiles: number): void {
  try {
    // Legge tutti i file, ordina per mtime decrescente (più recenti prima)
    const files = fs
      .readdirSync(folder)
      .map((f) => ({ name: f, mtime: fs.statSync(path.join(folder, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);

    // Cancella i file oltre il massimo (mantieni ultimi maxFiles)
    files.slice(maxFiles).forEach((f) => {
      try {
        fs.unlinkSync(path.join(folder, f.name));
      } catch (_) {} // Ignora errori di cancellazione
    });
  } catch (_) {} // Ignora errori di lettura cartella
}

// ── Scrittura file serializzata e atomica per-path ──────────────────────────
// Coda di scrittura per-path: serializza scritte concorrenti su stesso file
// Evita race condition quando più tab/istanze salvano contemporaneamente
// Utilizza tmp → rename (atomic su filesystem) per garantire integrità

const fileWriteQueues = new Map<string, Promise<void>>();

export function writeFileAtomicSerial(filePath: string, content: string): Promise<void> {
  // Ottiene coda precedente per questo path, default Promise.resolve()
  const prev = fileWriteQueues.get(filePath) || Promise.resolve();

  // Crea nuova promise che attende la precedente, poi scrive
  const next = prev
    .catch(() => {}) // Continua anche se precedente fallisce (non bloccare)
    .then(async () => {
      // Scrive su file tmp con timestamp e PID per unicità
      const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      try {
        await fs.promises.writeFile(tmp, content, 'utf8');
        // Rename atomico: fs.promises.rename è atomico su POSIX e Windows
        await fs.promises.rename(tmp, filePath);
      } catch (e) {
        // Scrittura riuscita ma rename fallito (file di destinazione aperto da un altro programma,
        // EPERM): il temporaneo non deve restare accanto agli export. Se non c'è, pazienza.
        await fs.promises.unlink(tmp).catch(() => {});
        throw e;
      }
    });

  // Registra nuova promise nella coda
  fileWriteQueues.set(filePath, next);

  // Cleanup: rimuovi entry dalla Map quando la coda si completa
  // Previene memory leak su cartelle con molti file.
  // then(pulisci, pulisci) e NON finally(pulisci): finally restituisce una promessa nuova che, se la
  // scrittura fallisce, viene rifiutata anche lei, e nessuno la ascolta. Era un `unhandledRejection`,
  // cioè process.exit(1) (utils/errorHandler): un nome di file troppo lungo o un disco pieno
  // spegnevano il server a metà richiesta («NetworkError» nella pagina). L'errore della scrittura
  // arriva comunque al chiamante con `next`.
  const pulisci = (): void => {
    if (fileWriteQueues.get(filePath) === next) fileWriteQueues.delete(filePath);
  };
  next.then(pulisci, pulisci);

  return next;
}

// ── Limiti di validazione e policy ──────────────────────────────────────────
// Whitelist file extension e MIME type per bloccare upload non-PDF camuflati
export const ALLOWED_EXTENSIONS = new Set(['pdf']);
export const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'application/x-pdf']);
// PDF firmati digitalmente in busta .p7m (CAdES, 06/11/2026): il browser li manda con tipi diversi
// secondo il sistema (spesso octet-stream o vuoto). Il contenuto lo controlla poi il motore della firma.
export const P7M_MIME_TYPES = new Set([
  'application/pkcs7-mime',
  'application/x-pkcs7-mime',
  'application/pkcs7-signature',
  'application/x-pkcs7-signature',
  'application/octet-stream',
  '',
]);
// Buste con la marca temporale accanto (01/12/2026): .tsd (RFC 5544, tipo registrato
// application/timestamped-data) e .m7m (messaggio MIME di Dike/ArubaSign, che alcuni sistemi dichiarano
// multipart/mixed). Quasi sempre il sistema non le conosce e arrivano come octet-stream o senza tipo; i
// tipi .p7m restano ammessi perché qualche programma di firma registra le estensioni tutte allo stesso modo.
export const TSD_M7M_MIME_TYPES = new Set([
  ...P7M_MIME_TYPES,
  'application/timestamped-data',
  'multipart/mixed',
]);

/** Filtro dei caricamenti (multer): PDF con tipo PDF, oppure busta firmata .p7m, .tsd, .m7m. */
export function fileAmmesso(file: { originalname?: string; mimetype?: string }): boolean {
  const ext = path
    .extname(file.originalname || '')
    .toLowerCase()
    .slice(1);
  const mime = String(file.mimetype || '').toLowerCase();
  if (ext === 'p7m') return P7M_MIME_TYPES.has(mime);
  if (ext === 'tsd' || ext === 'm7m') return TSD_M7M_MIME_TYPES.has(mime);
  return ALLOWED_EXTENSIONS.has(ext) && ALLOWED_MIME_TYPES.has(mime);
}

/**
 * Perché un caricamento va rifiutato, o null se va bene. Il .p7s ha un messaggio suo: è un file di firma
 * legittimo, e chi lo carica deve sapere che manca il documento e dove caricare la coppia, non leggere
 * "solo PDF".
 */
export function motivoRifiuto(file: { originalname?: string; mimetype?: string }): string | null {
  if (eFirmaStaccata(file.originalname)) return MESSAGGIO_P7S;
  if (fileAmmesso(file)) return null;
  return 'Solo file PDF (anche firmati digitalmente .p7m, .tsd, .m7m) sono consentiti';
}
// Max file size PDF: 50MB per prevenire DoS (disk exhaustion)
export const MAX_PDF_SIZE = 50 * 1024 * 1024;
// Max elementi array per prevenire DoS (memory/parsing)
export const MAX_ARRAY_ITEMS = 10000;

// Valida che un valore sia array e non superi limite massimo
export function isBoundedArray(value: unknown, max: number = MAX_ARRAY_ITEMS): boolean {
  return Array.isArray(value) && value.length <= max;
}

// ── CSV ─────────────────────────────────────────────────────────────────────
// Converte headers + rows in CSV RFC 4180 conforme (escape quote, CRLF)
export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  // Helper escape: se valore contiene , " newline → wrap in quotes e raddoppia "
  const esc = (v: string | number | null): string => {
    const s = typeof v === 'number' ? String(v) : neutralizzaFormula(String(v ?? ''));
    return /[,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  // Crea righe CSV: header + data rows, separati da CRLF (\r\n per Windows)
  return [[...headers], ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
}

// IP reale del client, anche dietro il reverse proxy (vedi utils/richiesta)
export function clientIp(req: Request): string {
  return ipReale(req);
}
