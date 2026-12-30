// "><(((º> sabusabu <º)))><"
/**
 * ambientePython.ts — quale ambiente Python (venv) di un'app sorella si può usare su questo PC.
 *
 * Il Lettore DDT non ha un Python suo: presta quello di altri programmi della suite (il Magazzino
 * Operativo per avviarlo, la webapp OCR per PaddleOCR). La suite può stare in una cartella condivisa
 * fra due PC (OneDrive), e un venv creato su un PC arriva sull'altro ma lì non parte ("No Python
 * at ..."): dentro ha il percorso assoluto del Python con cui è stato creato. Per questo ogni app
 * può avere, accanto all'ambiente comune (`.venv`), quello del singolo PC (`.venv-<NOMEPC>`, lo
 * creano i suoi avvia.bat/installa.bat), e qui si sceglie quello che può partire.
 *
 * È la stessa regola di shared\avvia\ambiente-python.bat (launcher .bat), di shared/firma/firma.js
 * (pythonFirma) e di ocr-documenti/server/config.ts (pythonOcr). La usano src/batch/pulisci.ts
 * (PaddleOCR) e src/services/magazzinoProcesso.ts (avvio del Magazzino).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

/** Nome di questo PC come lo scrive %COMPUTERNAME% nei .bat (maiuscolo). */
export function nomePc(): string {
  return (process.env.COMPUTERNAME || os.hostname() || '').toUpperCase();
}

/**
 * Interprete del venv nella cartella `dir` se può partire su questo PC, altrimenti null.
 * Non lo lancia: chi chiama gira a ogni richiesta di stato della pagina.
 *
 * Un venv di Windows non ha un Python suo: Scripts/python.exe è un lanciatore che legge
 * `home = ...` da pyvenv.cfg e avvia il Python installato lì; se quella cartella non ha
 * python.exe il venv è di un altro PC. pyvenv.cfg illeggibile (file di OneDrive non ancora
 * scaricato): si dà per buono, come prima di questo controllo. Su Linux/macOS bin/python è un
 * collegamento al Python vero: se è rotto existsSync risponde già false.
 */
export function pythonDelVenv(dir: string): string | null {
  const win = path.join(dir, 'Scripts', 'python.exe');
  if (fs.existsSync(win)) {
    let cfg: string;
    try {
      cfg = fs.readFileSync(path.join(dir, 'pyvenv.cfg'), 'utf8');
    } catch {
      return win;
    }
    const home = /^\s*home\s*=\s*(.+?)\s*$/m.exec(cfg)?.[1];
    return !home || fs.existsSync(path.join(home, 'python.exe')) ? win : null;
  }
  const unix = path.join(dir, 'bin', 'python');
  return fs.existsSync(unix) ? unix : null;
}

/**
 * Interprete dell'ambiente `nome` (predefinito `.venv`) dell'app nella cartella `app`: prima
 * quello di questo PC (`<nome>-<NOMEPC>`), poi quello comune (`<nome>`). null se nessuno dei due
 * c'è o può partire. `pc` si passa solo nei test.
 */
export function pythonDelPc(app: string, nome = '.venv', pc = nomePc()): string | null {
  for (const cartella of pc ? [`${nome}-${pc}`, nome] : [nome]) {
    const python = pythonDelVenv(path.join(app, cartella));
    if (python) return python;
  }
  return null;
}
