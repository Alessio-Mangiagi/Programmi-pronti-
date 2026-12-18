// "><(((º> sabusabu <º)))><"
/**
 * Prompt per Gemini (web/ddt/js/promptGemini.ts): il prompt del server resta dentro intero, con attorno
 * le istruzioni esplicite; il glossario delle colonne c'è solo per i tipi di documento che lo hanno.
 */
import { describe, expect, it } from 'vitest';
import { PROMPTS } from '../server/servizi/prompts';
import { promptPerGemini } from '../web/ddt/js/promptGemini';

describe('prompt per Gemini', () => {
  it('contiene il prompt del server per intero, fra le istruzioni e le regole sul formato', () => {
    for (const p of PROMPTS) {
      const testo = promptPerGemini(p.text, p.id);
      expect(testo).toContain(p.text.trim());
      expect(testo.indexOf('COME LAVORARE')).toBeLessThan(testo.indexOf(p.text.trim()));
      expect(testo.indexOf('FORMATO DELLA RISPOSTA')).toBeGreaterThan(testo.indexOf(p.text.trim()));
    }
  });

  it('spiega le colonne abbreviate dei DDT; i prompt personalizzati restano senza glossario', () => {
    const ddt = PROMPTS.find((p) => p.id === 'ddt')!;
    expect(promptPerGemini(ddt.text, 'ddt')).toContain('ClRes = classe di resistenza');
    expect(promptPerGemini('Estrai le righe', 'custom-1')).not.toContain('SIGNIFICATO DELLE COLONNE');
    expect(promptPerGemini('Estrai le righe')).not.toContain('SIGNIFICATO DELLE COLONNE');
  });

  it('ogni colonna abbreviata citata nel glossario esiste davvero nel prompt del server', () => {
    const ddt = PROMPTS.find((p) => p.id === 'ddt')!;
    for (const colonna of ['ClRes', 'ClCons', 'ClCem', 'Cloruri', 'A/C', 'ParteOpera', 'SetTeo', 'SetCorr', 'SetDos', 'Err%']) {
      expect(ddt.text).toContain(`"${colonna}"`);
    }
  });
});
