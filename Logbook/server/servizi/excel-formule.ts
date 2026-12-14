// "><(((º> sabusabu <º)))><"
/**
 * Excel con le formule (30/11/2026). Richiesta dell'utente: «le estrazioni devono produrre un file excel
 * nella quale possiamo lavorare e avere le formule incluse» (risposta 4a: tutti gli Excel di Copilota).
 *
 * Regole comuni a tutti i file:
 * - date vere (non testo) e orari veri: si ordinano, si filtrano e si usano nelle formule;
 * - ore come durate di Excel ([h]:mm), calcolate dove si può (Alle − Dalle) e sommate con SOMMA/SOMMA.SE;
 * - costi = ore × paga oraria, con la paga presa dal foglio «Paghe» (una riga per dipendente e periodo):
 *   cambiando lì una paga, o aggiungendo un periodo, i costi del file si ricalcolano;
 * - ogni formula porta anche il risultato già calcolato, così il file si legge giusto anche dove non si
 *   ricalcola (anteprime, telefono); Excel e LibreOffice lo ricalcolano all'apertura.
 * Le formule sono scritte con i nomi inglesi delle funzioni (SUM, SUMIFS, SUMPRODUCT…), come le vuole il
 * formato .xlsx: un Excel italiano le mostra come SOMMA, SOMMA.PIÙ.SE, MATR.SOMMA.PRODOTTO.
 */
import ExcelJS from 'exceljs';
import { aDateUtc } from '../../comune/date';
import { ordinaPaghe, pagaDelGiorno, type PagaPeriodo } from '../../comune/paghe';
import { stileIntestazione } from './excel';

export const FORMATO_ORE = '[h]:mm';
export const FORMATO_ORA = 'hh:mm';
export const FORMATO_DATA = 'dd/mm/yyyy';
export const FORMATO_MESE = 'mmmm yyyy';
export const FORMATO_EURO = '#,##0.00 "€"';
/** Euro con lo zero nascosto: paga mancante (0) e costo che ne viene restano celle vuote a vista. */
export const FORMATO_EURO_SENZA_ZERO = '#,##0.00 "€";-#,##0.00 "€";""';

/** Minuti → durata di Excel (frazione di giorno). */
export const durataExcel = (minuti: number) => minuti / 1440;
/** "08:30" → orario di Excel (frazione di giorno). */
export const orarioExcel = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h * 60 + m) / 1440;
};
/** "AAAA-MM-GG" → data vera per Excel (mezzanotte UTC: ExcelJS la scrive come quel giorno). */
export const dataExcel = (iso: string) => aDateUtc(iso);
/** Giorno "AAAA-MM-GG" dentro una formula: DATE(aaaa,mm,gg), uguale in ogni lingua di Excel. */
export const dataFormula = (iso: string) => `DATE(${Number(iso.slice(0, 4))},${Number(iso.slice(5, 7))},${Number(iso.slice(8, 10))})`;

/** Scrive una formula con il suo risultato già calcolato. */
export function conFormula(cella: ExcelJS.Cell, formula: string, risultato: number | string | Date | null | undefined, formato?: string) {
  cella.value = { formula, result: risultato ?? undefined } as ExcelJS.CellFormulaValue;
  if (formato) cella.numFmt = formato;
}

/** Testo dentro una formula: tra virgolette, con le virgolette raddoppiate. */
export const testoFormula = (t: string) => `"${t.replace(/"/g, '""')}"`;

/** Riferimento a un foglio dentro una formula: 'Nome con spazi'. */
export const foglioFormula = (nome: string) => `'${nome.replace(/'/g, "''")}'`;

/** Un libro con il ricalcolo completo all'apertura (le formule restano vive anche se i risultati scritti invecchiano). */
export function nuovoLibro(): ExcelJS.Workbook {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Copilota';
  libro.calcProperties = { fullCalcOnLoad: true };
  return libro;
}

// ── Foglio «Paghe» ───────────────────────────────────────────────────────────────────────
export const NOME_FOGLIO_PAGHE = 'Paghe';

export type DipendenteConPaghe = { matricola: string; cognome: string; nome: string; paghe: PagaPeriodo[] };

/**
 * Paghe di un file: `formula` dà la formula della paga oraria (euro) di una matricola in un giorno, presa
 * dal foglio «Paghe»: SUMPRODUCT((matricola)*(Dal<=giorno)*((Al vuoto)+(Al>=giorno))*paga), 0 se nessun
 * periodo copre il giorno; `risultato` lo stesso numero calcolato qui, per la cella già pronta; `scrivi`
 * aggiunge il foglio (in fondo, dopo gli altri). Le formule guardano fino a `ultimaRiga`: le paghe di
 * Copilota più spazio per quelle aggiunte a mano.
 */
export function pagheDelLibro(dipendenti: DipendenteConPaghe[]) {
  const righe = dipendenti.reduce((n, d) => n + d.paghe.length, 0);
  const ultimaRiga = Math.max(500, righe + 101);
  const r = (c: string) => `${NOME_FOGLIO_PAGHE}!$${c}$2:$${c}$${ultimaRiga}`;
  const perMatricola = new Map(dipendenti.map((d) => [d.matricola, d.paghe] as const));
  return {
    ultimaRiga,
    /** `matricola` e `giorno`: riferimenti di cella, o valori già pronti per la formula (testoFormula, dataFormula). */
    formula(tipo: 'lorda' | 'netta', matricola: string, giorno: string): string {
      return `SUMPRODUCT((${r('A')}=${matricola})*(${r('C')}<=${giorno})*((${r('D')}="")+(${r('D')}>=${giorno}))*${r(tipo === 'lorda' ? 'E' : 'F')})`;
    },
    risultato(tipo: 'lorda' | 'netta', matricola: string, giornoIso: string): number {
      const p = pagaDelGiorno(perMatricola.get(matricola), giornoIso);
      const cent = tipo === 'lorda' ? p?.lordoCent : p?.nettoCent;
      return (cent ?? 0) / 100;
    },
    scrivi(libro: ExcelJS.Workbook) {
      const foglio = libro.addWorksheet(NOME_FOGLIO_PAGHE, { views: [{ state: 'frozen', ySplit: 1 }] });
      foglio.columns = [{ width: 12 }, { width: 28 }, { width: 13 }, { width: 20 }, { width: 16 }, { width: 16 }, { width: 3 }, { width: 70 }];
      stileIntestazione(foglio.addRow(['Matricola', 'Dipendente', 'Dal', 'Al (vuoto = in corso)', 'Costo lordo €/h', 'Paga netta €/h']));
      for (const d of dipendenti) {
        for (const p of ordinaPaghe(d.paghe)) {
          // ultimo giorno del mese: Date.UTC(anno, mese, 0) = giorno 0 del mese dopo
          const fine = p.alMese ? new Date(Date.UTC(Number(p.alMese.slice(0, 4)), Number(p.alMese.slice(5, 7)), 0)) : null;
          const riga = foglio.addRow([d.matricola, `${d.cognome} ${d.nome}`, dataExcel(`${p.dalMese}-01`), fine, p.lordoCent / 100, p.nettoCent == null ? null : p.nettoCent / 100]);
          riga.getCell(3).numFmt = FORMATO_DATA;
          riga.getCell(4).numFmt = FORMATO_DATA;
          riga.getCell(5).numFmt = FORMATO_EURO;
          riga.getCell(6).numFmt = FORMATO_EURO;
        }
      }
      const nota = [
        'Da qui vengono le paghe di tutti i costi del file: cambiando una paga o aggiungendo un periodo',
        `(fino alla riga ${ultimaRiga}) i costi degli altri fogli si ricalcolano.`,
        'Dal = primo giorno del mese, Al = ultimo giorno del mese (vuoto se il periodo è in corso).',
        'Un mese senza paga dà costo vuoto. La paga netta è facoltativa.',
      ];
      nota.forEach((t, k) => {
        const c = foglio.getCell(k + 1, 8);
        c.value = t;
        c.font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };
      });
      return foglio;
    },
  };
}
