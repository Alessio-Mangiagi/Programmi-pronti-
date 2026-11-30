// "><(((º> sabusabu <º)))><"
/**
 * Lettura degli Excel nei test (30/11/2026, Excel con le formule). I file ora hanno formule (con il
 * risultato già scritto) e date vere: `normalizza` sostituisce ogni formula col suo risultato e ogni data
 * con il testo gg/mm/aaaa, così le verifiche sui valori restano quelle di sempre. Le formule si guardano
 * prima di normalizzare, con `formulaDi`.
 */
import ExcelJS from 'exceljs';

/** Formula di una cella ("" se non ne ha). */
export function formulaDi(cella: ExcelJS.Cell): string {
  const v = cella.value;
  return v && typeof v === 'object' && 'formula' in v ? String((v as ExcelJS.CellFormulaValue).formula) : '';
}

/** Formule → risultato, date (dal 1990 in poi; le durate sono Date del 1899) → "gg/mm/aaaa". */
export function normalizza(libro: ExcelJS.Workbook): ExcelJS.Workbook {
  for (const foglio of libro.worksheets) {
    foglio.eachRow((riga) => {
      riga.eachCell((cella) => {
        let v = cella.value;
        if (v && typeof v === 'object' && 'formula' in v) v = (v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue;
        if (v instanceof Date && v.getUTCFullYear() >= 1990) {
          v = `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`;
        }
        if (v !== cella.value) cella.value = v ?? null;
      });
    });
  }
  return libro;
}
