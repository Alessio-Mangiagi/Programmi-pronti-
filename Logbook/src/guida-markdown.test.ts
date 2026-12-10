// "><(((º> sabusabu <º)))><"
/**
 * Prove del lettore del markdown delle guide (src/guida-markdown.ts) e della guida per gli
 * amministratori mostrata nella pagina /guida-amministratori: forme del markdown usate dalle guide, e controllo che
 * ogni immagine citata in docs/guida/amministratori.md sia fra quelle che l'app impacchetta
 * (src/guida-immagini.ts). Se si aggiunge un'immagine alla guida e la si dimentica lì, questa
 * prova lo dice prima della pubblicazione.
 */
// Il file si legge come lo legge l'app (?raw di Vite): niente moduli di Node, che il tsconfig
// dell'interfaccia (src/) non conosce.
import testoGuida from '../docs/guida/amministratori.md?raw';
import { describe, expect, it } from 'vitest';
import { idDelTitolo, leggiMarkdown, pezziDi, type Blocco } from './guida-markdown';
import { FILE_IMMAGINI_GUIDA } from './guida-immagini';

const nomeFile = (percorso: string) => percorso.slice(percorso.lastIndexOf('/') + 1);

describe('pezzi di una riga', () => {
  it('grassetto, codice e collegamenti in mezzo al testo', () => {
    expect(pezziDi('Menu **Impostazioni** → `Dati` e [la guida](README.md#dipendenti).')).toEqual([
      { tipo: 'testo', testo: 'Menu ' },
      { tipo: 'grassetto', testo: 'Impostazioni' },
      { tipo: 'testo', testo: ' → ' },
      { tipo: 'codice', testo: 'Dati' },
      { tipo: 'testo', testo: ' e ' },
      { tipo: 'collegamento', testo: 'la guida', indirizzo: 'README.md#dipendenti' },
      { tipo: 'testo', testo: '.' },
    ]);
  });

  it('identificativo dei titoli come su GitHub', () => {
    expect(idDelTitolo('Passo 1 — Il primo accesso')).toBe('passo-1--il-primo-accesso');
    expect(idDelTitolo('Impostazioni (solo amministratori)')).toBe('impostazioni-solo-amministratori');
  });
});

describe('blocchi', () => {
  it('titoli, paragrafi su più righe, riga orizzontale, firma saltata', () => {
    const b = leggiMarkdown('<!-- firma -->\n\n# Titolo\n\nUna riga\ne la seguente.\n\n---\n\n## Sezione');
    expect(b.map((x) => x.tipo)).toEqual(['titolo', 'paragrafo', 'riga', 'titolo']);
    expect(b[1]).toEqual({ tipo: 'paragrafo', pezzi: [{ tipo: 'testo', testo: 'Una riga e la seguente.' }] });
  });

  it('elenco numerato con immagine, sottoelenco e testo rientrati nella voce', () => {
    const md = [
      '1. Primo passo.',
      '2. Secondo passo,',
      '   che continua.',
      '',
      '   ![Foto](img/36-password.png)',
      '',
      '3. Terzo:',
      '   - punto a;',
      '   - punto b,',
      '     su due righe.',
      '',
      'Dopo l\'elenco.',
    ].join('\n');
    const [elenco, dopo] = leggiMarkdown(md) as [Extract<Blocco, { tipo: 'elenco' }>, Blocco];
    expect(elenco.numerato).toBe(true);
    expect(elenco.voci).toHaveLength(3);
    expect(elenco.voci[1].map((x) => x.tipo)).toEqual(['paragrafo', 'immagine']);
    expect(elenco.voci[1][0]).toEqual({ tipo: 'paragrafo', pezzi: [{ tipo: 'testo', testo: 'Secondo passo, che continua.' }] });
    const sotto = elenco.voci[2][1] as Extract<Blocco, { tipo: 'elenco' }>;
    expect(sotto.numerato).toBe(false);
    expect(sotto.voci[1]).toEqual([{ tipo: 'paragrafo', pezzi: [{ tipo: 'testo', testo: 'punto b, su due righe.' }] }]);
    expect(dopo.tipo).toBe('paragrafo');
  });

  it('tabella e citazione', () => {
    const b = leggiMarkdown('| A | B |\n|---|---|\n| **x** | y |\n\n> **Importante.** Riga uno\n> riga due.');
    expect(b[0]).toEqual({
      tipo: 'tabella',
      intestazione: [[{ tipo: 'testo', testo: 'A' }], [{ tipo: 'testo', testo: 'B' }]],
      righe: [[[{ tipo: 'grassetto', testo: 'x' }], [{ tipo: 'testo', testo: 'y' }]]],
    });
    expect(b[1]).toEqual({ tipo: 'citazione', blocchi: [{ tipo: 'paragrafo', pezzi: [{ tipo: 'grassetto', testo: 'Importante.' }, { tipo: 'testo', testo: ' Riga uno riga due.' }] }] });
  });
});

describe('guida per gli amministratori', () => {
  const blocchi = leggiMarkdown(testoGuida);

  /** Tutti i blocchi, anche dentro elenchi e citazioni. */
  const tutti = (lista: Blocco[]): Blocco[] =>
    lista.flatMap((b) => [b, ...(b.tipo === 'elenco' ? b.voci.flatMap(tutti) : b.tipo === 'citazione' ? tutti(b.blocchi) : [])]);

  it('si legge tutta: titoli dei passi, tabelle e immagini', () => {
    const titoli = blocchi.filter((b) => b.tipo === 'titolo' && b.livello === 2);
    expect(titoli.length).toBeGreaterThanOrEqual(10);
    expect(tutti(blocchi).filter((b) => b.tipo === 'tabella').length).toBeGreaterThanOrEqual(3);
    expect(tutti(blocchi).filter((b) => b.tipo === 'immagine').length).toBeGreaterThanOrEqual(10);
    // Nessun segno markdown rimasto nel testo dei paragrafi (vorrebbe dire una forma non capita).
    const testi = tutti(blocchi).flatMap((b) => (b.tipo === 'paragrafo' ? b.pezzi : [])).filter((p) => p.tipo === 'testo').map((p) => p.testo);
    expect(testi.filter((t) => /\*\*|!\[|^\s*\d+\.\s|^\s*-\s/.test(t))).toEqual([]);
  });

  it('ogni immagine citata è impacchettata dall\'app', () => {
    const citate = new Set(tutti(blocchi).flatMap((b) => (b.tipo === 'immagine' ? [nomeFile(b.file)] : [])));
    for (const file of citate) expect(FILE_IMMAGINI_GUIDA, file).toContain(file);
  });
});
