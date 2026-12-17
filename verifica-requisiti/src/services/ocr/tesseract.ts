/**
 * tesseract.ts — OCR con Tesseract (motore predefinito).
 *
 * Tesseract legge immagini, non PDF: i PDF si rasterizzano prima con pdftoppm
 * (poppler), una pagina per file, e si passa ogni immagine al motore. Un PDF di
 * 40 pagine sono 40 chiamate: lente ma prevedibili, e senza costi per pagina.
 *
 * Confidenza per pagina (17/12/2026): Tesseract scrive, oltre al testo, il TSV parola per parola con la
 * sua confidenza (0-100). La media delle parole lette diventa PaginaTesto.confidenza (0-1), che il motore
 * delle regole confronta con CONFIDENZA_MINIMA: su una scansione illeggibile un requisito mancante
 * diventa "dubbio" invece di "ko".
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { PaginaTesto } from '../../tipi';
import { AdattatoreOcr } from './index';

const esegui = promisify(execFile);

/**
 * Dove sta tesseract.exe: TESSERACT_EXE se impostata, poi l'installazione per tutti (Programmi), poi
 * quella per il solo utente (%LOCALAPPDATA%\Programs, dove la mette winget senza diritti di
 * amministratore: caso visto il 17/12/2026), infine "tesseract" cercato nel PATH.
 */
function trovaTesseract(): string {
  if (process.env.TESSERACT_EXE) return process.env.TESSERACT_EXE;
  const candidati = [
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Tesseract-OCR', 'tesseract.exe'),
    'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Tesseract-OCR', 'tesseract.exe'),
  ].filter((c): c is string => !!c);
  return candidati.find((c) => fs.existsSync(c)) ?? 'tesseract';
}
const TESSERACT = trovaTesseract();
const PDFTOPPM = process.env.PDFTOPPM_EXE || 'pdftoppm';
/** ita+eng: i documenti di cantiere hanno spesso sigle e diciture inglesi. */
const LINGUE = process.env.TESSERACT_LANG || 'ita+eng';
/** 300 DPI: sotto, le scansioni storte perdono le cifre piccole (date, importi). */
const DPI = 300;

async function comandoEsiste(exe: string, args: string[]): Promise<boolean> {
  try {
    await esegui(exe, args, { timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Confidenza media (0-1) delle parole di un TSV di Tesseract; undefined se la pagina non ha parole
 * (pagina bianca: nessun giudizio, non "illeggibile"). Colonne: level ... conf text; le parole sono
 * level 5, conf -1 indica righe di struttura.
 */
export function confidenzaDaTsv(tsv: string): number | undefined {
  const valori: number[] = [];
  for (const riga of tsv.split(/\r?\n/).slice(1)) {
    const campi = riga.split('\t');
    if (campi.length < 12 || campi[0] !== '5') continue;
    const conf = Number(campi[10]);
    if (!Number.isFinite(conf) || conf < 0 || !campi.slice(11).join('\t').trim()) continue;
    valori.push(conf);
  }
  if (valori.length === 0) return undefined;
  return Math.round((valori.reduce((a, b) => a + b, 0) / valori.length) * 10) / 1000;
}

/**
 * Testo e confidenza di un'immagine. Tesseract scrive <base>.txt e <base>.tsv nella cartella di lavoro
 * (una sola lettura per entrambi): due output non si possono mandare insieme su stdout.
 */
async function ocrImmagine(percorso: string, cartella: string, numero: number): Promise<PaginaTesto> {
  const base = path.join(cartella, `out-${numero}`);
  await esegui(TESSERACT, [percorso, base, '-l', LINGUE, 'txt', 'tsv'], {
    timeout: 120000,
    maxBuffer: 20 * 1024 * 1024,
  });
  const testo = fs.readFileSync(base + '.txt', 'utf8');
  let confidenza: number | undefined;
  try {
    confidenza = confidenzaDaTsv(fs.readFileSync(base + '.tsv', 'utf8'));
  } catch {
    confidenza = undefined; // TSV mancante (Tesseract molto vecchio): testo senza giudizio
  }
  return confidenza === undefined ? { numero, testo } : { numero, testo, confidenza };
}

async function ocrPdf(percorso: string): Promise<PaginaTesto[]> {
  if (!(await comandoEsiste(PDFTOPPM, ['-v']))) {
    throw new Error(
      'pdftoppm (poppler) non trovato: serve per convertire il PDF in immagini prima di Tesseract. ' +
        'Installa poppler e mettilo nel PATH, oppure imposta PDFTOPPM_EXE.'
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-ocr-'));
  // "><(((º> sabusabu <º)))><"
  try {
    await esegui(PDFTOPPM, ['-r', String(DPI), '-png', percorso, path.join(tmpDir, 'pag')], {
      timeout: 600000,
    });

    const immagini = fs
      .readdirSync(tmpDir)
      .filter((f) => f.endsWith('.png'))
      .sort(); // pag-01, pag-02, ... l'ordine alfabetico è quello delle pagine

    const pagine: PaginaTesto[] = [];
    for (let i = 0; i < immagini.length; i++) {
      pagine.push(await ocrImmagine(path.join(tmpDir, immagini[i]), tmpDir, i + 1));
    }
    return pagine;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* cartella temporanea: se resta, la pota il sistema */
    }
  }
}

export const tesseract: AdattatoreOcr = {
  nome: 'tesseract',

  async disponibile() {
    return comandoEsiste(TESSERACT, ['--version']);
  },

  async leggi(percorso: string, mime: string) {
    if (mime === 'application/pdf') return ocrPdf(percorso);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-ocr-'));
    try {
      return [await ocrImmagine(percorso, tmpDir, 1)];
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  },
};
