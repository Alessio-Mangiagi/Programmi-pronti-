// "><(((º> sabusabu <º)))><"
/**
 * Utilità ExcelJS comuni a import (Giorno 7) ed estrazioni (Giorno 8): stile delle
 * intestazioni, invio del file al browser e lettura "tollerante" delle celle.
 *
 * Le celle di un file compilato a mano possono contenere lo stesso dato in forme
 * diverse: una data come testo "05/11/2026", come data Excel (ExcelJS la dà come Date
 * in UTC) o come numero seriale; un orario come "8:00", "08.00", frazione di giorno o
 * Date del 30/12/1899. Le funzioni `testoCella`, `dataCella`, `orarioCella` riportano
 * tutto ai formati di Copilota ("AAAA-MM-GG", "HH:MM") o a null se non interpretabile.
 */
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import zlib from 'node:zlib';
import { daDataItaliana, daDateUtc, isDataValida } from '../../comune/date';
import { isOrarioValido, orarioDaMinuti } from '../../comune/orari';

const COLORE_INTESTAZIONE = 'FF0C4577'; // blu del marchio (ARGB)
const COLORE_TESTO_INTESTAZIONE = 'FFFFFFFF';

/** Applica lo stile "intestazione di tabella" a una riga. */
export function stileIntestazione(riga: ExcelJS.Row) {
  riga.font = { bold: true, color: { argb: COLORE_TESTO_INTESTAZIONE } };
  riga.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORE_INTESTAZIONE } };
  riga.alignment = { vertical: 'middle' };
  riga.height = 20;
}

/** Manda il file .xlsx come download (nome con caratteri accentati gestito via filename*). */
export async function inviaExcel(res: Response, libro: ExcelJS.Workbook, nomeFile: string) {
  const dati = Buffer.from(await libro.xlsx.writeBuffer());
  const ascii = nomeFile.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nomeFile)}`);
  res.send(dati);
}

/**
 * Manda un PDF come download, con la stessa intestazione di inviaExcel (nome ASCII per i browser vecchi, filename* con
 * gli accenti). La usano la stampa riassuntiva e, dal 14/12/2026, le metriche dei dipendenti.
 */
export function inviaPdf(res: Response, pdf: Uint8Array, nomeFile: string) {
  const ascii = nomeFile.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nomeFile)}`);
  res.send(Buffer.from(pdf));
}

/**
 * Carica un .xlsx da un Buffer. Solleva un errore leggibile se non è un file Excel valido.
 *
 * 04/12/2026: un file valido per Excel ma scritto da un altro programma (openpyxl, Python) metteva le note
 * delle celle in xl/comments/comment1.xml con indirizzi assoluti; ExcelJS non le trova e si ferma con
 * «Cannot read properties of undefined (reading 'comments')», e Copilota diceva «non è un Excel valido».
 * Se la prima lettura fallisce si riprova senza le note (all'import non servono).
 */
export async function caricaLibro(dati: Buffer): Promise<ExcelJS.Workbook> {
  await controllaEspansione(dati);
  const leggi = async (byte: Buffer) => {
    const libro = new ExcelJS.Workbook();
    // ExcelJS dichiara un tipo Buffer più vecchio di quello di @types/node: stesso oggetto.
    await libro.xlsx.load(byte as unknown as ExcelJS.Buffer);
    return libro;
  };
  try {
    return await leggi(dati);
  } catch {
    try {
      return await leggi(await senzaNote(dati));
    } catch {
      throw new Error('Il file non è un Excel .xlsx valido (i vecchi .xls vanno salvati come .xlsx)');
    }
  }
}

/**
 * Byte al massimo del contenuto scompattato di un .xlsx. Un file di 20.000 righe ne occupa circa 7,5 MB.
 *
 * Verifica di sicurezza del 04/12/2026: un .xlsx è uno zip, e uno zip di pochi KB può contenere centinaia
 * di MB di testo ripetuto. ExcelJS scompattava tutto in memoria: con i 10 MB ammessi dalle rotte si
 * arrivava a gigabyte e il server si fermava. Ora ogni parte si scompatta con un tetto (zlib si ferma al
 * limite), prima di darlo a ExcelJS. Le dimensioni dichiarate nello zip non bastano: si possono falsificare.
 */
export const MAX_XLSX_SCOMPATTATO = 100 * 1024 * 1024;

type ParteZip = { dir: boolean; _data?: { compressedContent?: Uint8Array; compression?: { magic?: string } } };

async function controllaEspansione(dati: Buffer) {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(dati); // legge solo l'indice dello zip, non scompatta
  } catch {
    return; // non è uno zip: ci pensa caricaLibro a dire che non è un Excel valido
  }
  const troppo = new Error('Il file Excel è troppo grande una volta aperto: dividilo in più file');
  let restano = MAX_XLSX_SCOMPATTATO;
  for (const parte of Object.values(zip.files) as unknown as ParteZip[]) {
    if (parte.dir) continue;
    const compresso = parte._data?.compressedContent;
    if (!compresso) continue;
    const metodo = parte._data?.compression?.magic;
    let byte: number;
    if (metodo === '\x00\x00') byte = compresso.length; // non compresso
    else {
      try {
        byte = zlib.inflateRawSync(compresso, { maxOutputLength: restano + 1 }).length;
      } catch (e) {
        if ((e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw troppo;
        continue; // parte rovinata: la segnala ExcelJS
      }
    }
    restano -= byte;
    if (restano < 0) throw troppo;
  }
}

/** Lo stesso .xlsx senza note delle celle: relazioni «comments» e «vmlDrawing» e <legacyDrawing> tolti. */
async function senzaNote(dati: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(dati);
  const tolti = new Set<string>(); // Id delle relazioni tolte, per foglio
  for (const nome of Object.keys(zip.files).filter((n) => /^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(n))) {
    const xml = await zip.file(nome)!.async('string');
    const pulito = xml.replace(/<Relationship\b[^>]*\/relationships\/(?:comments|vmlDrawing)"[^>]*\/>/g, (rel) => {
      const id = /\bId="([^"]+)"/.exec(rel)?.[1];
      if (id) tolti.add(`${nome}|${id}`);
      return '';
    });
    zip.file(nome, pulito);
    const foglio = nome.replace('_rels/', '').replace(/\.rels$/, '');
    const xmlFoglio = await zip.file(foglio)?.async('string');
    if (xmlFoglio) zip.file(foglio, xmlFoglio.replace(/<legacyDrawing\b[^>]*\/>/g, ''));
  }
  for (const nome of Object.keys(zip.files)) {
    if (/^xl\/(?:comments|drawings\/(?:vmlDrawing|commentsDrawing))/i.test(nome) || /^xl\/comments\d*\.xml$/i.test(nome)) zip.remove(nome);
  }
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}

/**
 * Valore "semplice" della cella: risolve formule, testo formattato e collegamenti. Esportato per l'import del
 * timesheet (servizi/timesheet-import.ts), che deve distinguere numeri, orari e testo nelle celle delle ore.
 */
export function valoreGrezzo(cella: ExcelJS.Cell): unknown {
  const v = cella.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return v.result; // formula
    // Formula senza risultato salvato: ExcelJS non scrive il risultato 0 (riga PRES di un giorno tutto di ferie,
    // trovato il 12/12/2026 sera), e un file mai aperto in Excel non ne ha. Si legge come cella vuota.
    if ('formula' in v || 'sharedFormula' in v) return null;
    if ('richText' in v) return v.richText.map((p) => p.text).join(''); // testo formattato
    if ('text' in v) return v.text; // collegamento ipertestuale
  }
  return v;
}

/** Testo della cella, spazi tolti; "" se vuota. */
export function testoCella(cella: ExcelJS.Cell): string {
  const v = valoreGrezzo(cella);
  if (v == null) return '';
  if (v instanceof Date) return daDateUtc(v);
  return String(v).trim();
}

/** Data della cella come "AAAA-MM-GG", o null se non è una data riconoscibile. */
export function dataCella(cella: ExcelJS.Cell): string | null {
  const v = valoreGrezzo(cella);
  if (v instanceof Date) return daDateUtc(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // Numero seriale Excel: giorni dal 30/12/1899. La parte dopo la virgola è l'ora e si toglie (15/12/2026:
    // arrotondando, una data con l'ora dal mezzogiorno in poi diventava il giorno dopo).
    return daDateUtc(new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000));
  }
  if (typeof v === 'string') {
    const t = v.trim();
    if (isDataValida(t)) return t; // già AAAA-MM-GG
    return daDataItaliana(t.replace(/[.-]/g, '/'));
  }
  return null;
}

/** Orario della cella come "HH:MM", o null se non è un orario riconoscibile. */
export function orarioCella(cella: ExcelJS.Cell): string | null {
  const v = valoreGrezzo(cella);
  if (v instanceof Date) return orarioDaMinuti(v.getUTCHours() * 60 + v.getUTCMinutes());
  if (typeof v === 'number' && v >= 0 && v < 1) return orarioDaMinuti(Math.round(v * 1440) % 1440);
  if (typeof v === 'string') {
    const m = /^(\d{1,2})[:.](\d{2})$/.exec(v.trim());
    if (!m) return null;
    const orario = `${m[1].padStart(2, '0')}:${m[2]}`;
    return isOrarioValido(orario) ? orario : null;
  }
  return null;
}
