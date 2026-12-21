// "><(((º> sabusabu <º)))><"
/**
 * Vista «A lotti» della scheda Importa: la lettura della risposta incollata (web/ddt/js/rispostaJson.ts),
 * comune alle due viste, e il disegno del componente a elenco vuoto.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { leggiRisposta, riassuntoRisposta, soloJson } from '../web/ddt/js/rispostaJson';

const RISPOSTA = {
  summary: 'x',
  fileName: 'Augusta_parte1.pdf',
  sheets: [
    { name: 'DDT Inerti', headers: ['N°DDT', 'u.m.', 'Quantità'], rows: [['3434', 'kg', 2092], ['3438', 'kg', '9.994,5'], ['3457', 'kg', 'mancante']] },
    { name: 'F3-Anomalie', headers: ['N°'], rows: [] },
  ],
};

describe('risposta incollata', () => {
  it('tiene solo il JSON: via i ``` e le frasi che Gemini mette prima e dopo', () => {
    const testo = `Ecco il risultato:\n\`\`\`json\n${JSON.stringify(RISPOSTA)}\n\`\`\`\nSpero sia utile.`;
    expect(JSON.parse(soloJson(testo))).toEqual(RISPOSTA);
    expect(leggiRisposta(testo).parsed.sheets).toHaveLength(2);
  });

  it('rifiuta con un messaggio chiaro la risposta vuota, il testo che non è JSON e il JSON senza "sheets"', () => {
    expect(() => leggiRisposta('   ')).toThrow(/vuota/);
    expect(() => leggiRisposta('non ho potuto leggere il file')).toThrow(/JSON valido/);
    expect(() => leggiRisposta('{"summary":"x"}')).toThrow(/sheets/);
  });

  it('riassunto per l’elenco: fogli, righe del primo foglio, totale (numeri veri e numeri scritti all’italiana)', () => {
    const r = riassuntoRisposta(leggiRisposta(JSON.stringify(RISPOSTA)).parsed);
    expect(r.fogli).toBe(2);
    expect(r.righe).toBe(3);
    // 2092 + "9.994,5" (= 9994,5 all'italiana) = 12.086,5; "mancante" non conta
    expect(r.totale.replace(/\D/g, '')).toBe('120865');
    expect(riassuntoRisposta({ sheets: [] })).toEqual({ fogli: 0, righe: 0, totale: '' });
  });
});

describe('vista a lotti', () => {
  it('a elenco vuoto mostra il tipo di documento, la zona per i PDF e la lettura senza file', async () => {
    // import con il percorso in una variabile: il controllo dei tipi (tsc) non comprende i file .tsx della
    // pagina, che compila Vite; qui il componente serve solo per disegnarlo
    const percorso = '../web/ddt/js/components/ImportaLotti';
    const { ImportaLotti } = await import(percorso);
    const html = renderToStaticMarkup(
      React.createElement(ImportaLotti, {
        prompts: [{ id: 'ddt', label: 'DDT Calcestruzzo', description: 'quattro fogli', text: 'prompt' }],
        notify: () => undefined,
        onLeggi: () => undefined,
        onAnteprima: () => undefined,
        onCostruisci: () => undefined,
        aperture: 2,
      })
    );
    expect(html).toContain('DDT Calcestruzzo');
    expect(html).toContain('Trascina qui i PDF da leggere');
    expect(html).toContain('Aggiungi una lettura senza scegliere il file');
    expect(html).toContain('Costruisci prompt');
    expect(html).toContain('Gemini aperto 2 volte');
    // senza righe non ci sono né l'avanzamento né il bottone del paniere
    expect(html).not.toContain('Metti nel paniere');
  });
});
