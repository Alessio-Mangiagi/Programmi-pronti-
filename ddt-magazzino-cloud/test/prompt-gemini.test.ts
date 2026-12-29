// "><(((º> sabusabu <º)))><"
/**
 * Prompt scritti per esteso (server/servizi/prompts.ts + promptComuni.ts), uguali per Gemini e per
 * Claude: ogni preset è completo (metodo, istruzioni, formato), lo schema JSON al suo interno è valido e
 * ogni colonna spiegata esiste davvero. I prompt personalizzati vengono avvolti dalla pagina.
 */
import { describe, expect, it } from 'vitest';
import { COME_LAVORARE, TITOLO_FORMATO } from '../server/servizi/promptComuni';
import { PROMPTS } from '../server/servizi/prompts';
import { promptPerGemini } from '../web/ddt/js/promptGemini';

/** Lo schema JSON dentro il prompt: dalla riga che comincia con {"summary" alla riga del formato. */
function schemaDi(testo: string): { sheets: { name: string; headers: string[]; rows: unknown[][] }[] } {
  const inizio = testo.indexOf('{"summary"');
  const fine = testo.indexOf(TITOLO_FORMATO);
  return JSON.parse(testo.slice(inizio, fine).trim());
}

describe('prompt preimpostati', () => {
  it('ogni preset è completo: metodo, tipo di documento, schema e formato, in quest’ordine', () => {
    for (const p of PROMPTS) {
      const posizioni = [COME_LAVORARE.slice(0, 40), 'TIPO DI DOCUMENTO:', 'SCHEMA DELLA RISPOSTA', TITOLO_FORMATO].map((t) => p.text.indexOf(t));
      expect(posizioni.every((n) => n >= 0), p.id).toBe(true);
      expect([...posizioni].sort((a, b) => a - b), p.id).toEqual(posizioni);
      // la pagina lo copia per Gemini così com'è, senza avvolgerlo una seconda volta
      expect(promptPerGemini(p.text)).toBe(p.text);
    }
  });

  it('lo schema dentro ogni preset è JSON valido; le righe di esempio hanno tante celle quante le colonne', () => {
    for (const p of PROMPTS) {
      const schema = schemaDi(p.text);
      expect(schema.sheets.length, p.id).toBeGreaterThan(0);
      for (const foglio of schema.sheets) {
        expect(foglio.headers.length, `${p.id} ${foglio.name}`).toBeGreaterThan(0);
        for (const riga of foglio.rows) expect(riga.length, `${p.id} ${foglio.name}`).toBe(foglio.headers.length);
      }
    }
  });

  it('i fogli e le colonne che il magazzino e i riepiloghi leggono per nome non sono cambiati', () => {
    const fogli = (id: string) => schemaDi(PROMPTS.find((p) => p.id === id)!.text).sheets;
    expect(fogli('ddt').map((f) => f.name)).toEqual(['F1-Dettaglio DDT', 'F2-Riepilogo Cls', 'F3-Composizione', 'F4-Anomalie']);
    expect(fogli('ddt')[0].headers).toEqual(['Fornitore', 'P.IVA Fornitore', 'N°DDT', 'Data', 'OraCarico', 'Targa', 'WBS', 'ParteOpera', 'ClRes', 'ClCons', 'ClCem', 'Cloruri', 'A/C', 'm³', 'Note', 'OraArrivo', 'IniScarico', 'FinScarico']);
    expect(fogli('ddt-scan')[0].headers).toEqual(['Fornitore', 'P.IVA Fornitore', 'Data', 'N°DDT', 'Descrizione', 'OraCarico', 'OraScarico', 'Vettore', 'Targa', 'u.m.', 'Quantità', 'Destinazione/WBS']);
    expect(fogli('ddt-inerti')[0].headers).toEqual(['Cedente', 'P.IVA Cedente', 'N°DDT', 'Data', 'Cessionario', 'Luogo Destinazione', 'Causale', 'A Mezzo', 'Targa', 'Tipo Materiale', 'Quantità Mc', 'Peso Kg', 'N. Colli', 'Ora Ritiro', 'Note']);
    expect(fogli('registro-fir')[0].headers).toHaveLength(19);
  });

  it('le sigle delle colonne del calcestruzzo sono spiegate nel prompt', () => {
    const ddt = PROMPTS.find((p) => p.id === 'ddt')!.text;
    for (const sigla of ['ClRes', 'ClCons', 'ClCem', 'Cloruri', 'A/C', 'ParteOpera', 'SetTeo', 'SetCorr', 'SetDos', 'Err%']) {
      expect(ddt, sigla).toContain(`${sigla} = `);
    }
  });
});

describe('prompt personalizzati per Gemini', () => {
  it('un prompt del costruttore viene avvolto da metodo e formato, e resta dentro intero', () => {
    const testo = promptPerGemini('Estrai le righe del verbale in un foglio "Verbale".');
    expect(testo).toContain('Estrai le righe del verbale in un foglio "Verbale".');
    expect(testo.indexOf('COME LAVORARE')).toBeLessThan(testo.indexOf('Estrai le righe'));
    expect(testo.indexOf(TITOLO_FORMATO)).toBeGreaterThan(testo.indexOf('Estrai le righe'));
  });
});
