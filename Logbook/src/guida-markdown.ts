// "><(((º> sabusabu <º)))><"
/**
 * Lettore del markdown delle guide (10/12/2026), per mostrare dentro Copilota la guida per gli
 * amministratori (docs/guida/amministratori.md) nella sezione apposita di Impostazioni
 * (componenti/GuidaAmministratori.tsx), senza una seconda copia del testo da tenere allineata.
 *
 * Capisce solo le forme che le guide usano: titoli (#, ##, ###), paragrafi, elenchi numerati e
 * puntati anche annidati (il contenuto di una voce è rientrato sotto il suo segno), immagini su
 * una riga propria, citazioni (>), tabelle con la riga di separazione, righe orizzontali (---);
 * nel testo **grassetto**, `codice` e [collegamenti](indirizzo). I commenti HTML (la firma in
 * cima al file) si saltano. Funzione pura, senza React: si prova in src/guida-markdown.test.ts.
 */

/** Pezzo di testo di una riga: semplice, grassetto, codice o collegamento. */
export type Pezzo =
  | { tipo: 'testo'; testo: string }
  | { tipo: 'grassetto'; testo: string }
  | { tipo: 'codice'; testo: string }
  | { tipo: 'collegamento'; testo: string; indirizzo: string };

/** Blocco della pagina. `voci` di un elenco: ogni voce è a sua volta una lista di blocchi. */
export type Blocco =
  | { tipo: 'titolo'; livello: 1 | 2 | 3; pezzi: Pezzo[]; id: string }
  | { tipo: 'paragrafo'; pezzi: Pezzo[] }
  | { tipo: 'elenco'; numerato: boolean; inizio: number; voci: Blocco[][] }
  | { tipo: 'immagine'; alt: string; file: string }
  | { tipo: 'citazione'; blocchi: Blocco[] }
  | { tipo: 'tabella'; intestazione: Pezzo[][]; righe: Pezzo[][][] }
  | { tipo: 'riga' };

/**
 * Identificativo di un titolo come lo calcola GitHub (minuscole, niente punteggiatura, spazi →
 * trattini): così i rimandi scritti per il repository (#passo-1--il-primo-accesso) valgono anche qui.
 */
export function idDelTitolo(testo: string): string {
  return testo
    .toLowerCase()
    .replace(/[*`]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** Spezza una riga in pezzi: **grassetto**, `codice`, [testo](indirizzo); il resto è testo. */
export function pezziDi(riga: string): Pezzo[] {
  const pezzi: Pezzo[] = [];
  const forme = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let ultimo = 0;
  for (const m of riga.matchAll(forme)) {
    if (m.index > ultimo) pezzi.push({ tipo: 'testo', testo: riga.slice(ultimo, m.index) });
    if (m[1] !== undefined) pezzi.push({ tipo: 'grassetto', testo: m[1] });
    else if (m[2] !== undefined) pezzi.push({ tipo: 'codice', testo: m[2] });
    else pezzi.push({ tipo: 'collegamento', testo: m[3], indirizzo: m[4] });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < riga.length) pezzi.push({ tipo: 'testo', testo: riga.slice(ultimo) });
  return pezzi;
}

const SEGNO_VOCE = /^(\d+)\.\s+|^[-*]\s+/;
const IMMAGINE = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/;
const rientro = (riga: string) => riga.length - riga.trimStart().length;
const vuota = (riga: string) => riga.trim() === '';
const celle = (riga: string) =>
  riga
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => pezziDi(c.trim()));

/** true se la riga apre un blocco diverso dal paragrafo (e quindi chiude il paragrafo in corso). */
function apreBlocco(riga: string): boolean {
  const t = riga.trimStart();
  return /^#{1,3}\s/.test(t) || /^---+\s*$/.test(t) || t.startsWith('>') || t.startsWith('|') || IMMAGINE.test(t) || SEGNO_VOCE.test(t);
}

/** Legge le righe (già senza rientro comune) e restituisce i blocchi. */
function blocchiDi(righe: string[]): Blocco[] {
  const blocchi: Blocco[] = [];
  let i = 0;
  while (i < righe.length) {
    const riga = righe[i];
    const t = riga.trim();
    if (vuota(riga)) {
      i++;
      continue;
    }
    const titolo = /^(#{1,3})\s+(.*)$/.exec(t);
    if (titolo) {
      blocchi.push({ tipo: 'titolo', livello: titolo[1].length as 1 | 2 | 3, pezzi: pezziDi(titolo[2]), id: idDelTitolo(titolo[2]) });
      i++;
      continue;
    }
    if (/^---+$/.test(t)) {
      blocchi.push({ tipo: 'riga' });
      i++;
      continue;
    }
    const immagine = IMMAGINE.exec(t);
    if (immagine) {
      blocchi.push({ tipo: 'immagine', alt: immagine[1], file: immagine[2] });
      i++;
      continue;
    }
    if (t.startsWith('>')) {
      // Citazione: righe consecutive che cominciano con ">", lette a loro volta come blocchi.
      const dentro: string[] = [];
      while (i < righe.length && righe[i].trim().startsWith('>')) dentro.push(righe[i++].trim().replace(/^>\s?/, ''));
      blocchi.push({ tipo: 'citazione', blocchi: blocchiDi(dentro) });
      continue;
    }
    if (t.startsWith('|')) {
      // Tabella: intestazione, riga di separazione |---|, poi le righe finché comincia con "|".
      const tabella: string[] = [];
      while (i < righe.length && righe[i].trim().startsWith('|')) tabella.push(righe[i++]);
      const [testa, , ...corpo] = tabella;
      blocchi.push({ tipo: 'tabella', intestazione: celle(testa), righe: corpo.map(celle) });
      continue;
    }
    const segno = SEGNO_VOCE.exec(t);
    if (segno) {
      // Elenco: ogni voce prende le righe seguenti rientrate più del suo segno (anche dopo righe
      // vuote) e le legge come blocchi; l'elenco finisce alla prima riga non rientrata che non è
      // una voce dello stesso tipo.
      const numerato = segno[1] !== undefined;
      const base = rientro(riga);
      const voci: Blocco[][] = [];
      while (i < righe.length) {
        // Righe vuote fra due voci: l'elenco continua se dopo c'è un'altra voce (controllata sotto).
        let k = i;
        while (k < righe.length && vuota(righe[k])) k++;
        const r = righe[k] ?? '';
        const s = SEGNO_VOCE.exec(r.trimStart());
        if (!s || rientro(r) !== base || (s[1] !== undefined) !== numerato) break;
        const larghezza = base + s[0].length;
        const contenuto = [r.trimStart().slice(s[0].length)];
        i = k + 1;
        while (i < righe.length) {
          const succ = righe[i];
          if (vuota(succ)) {
            // Una riga vuota resta nella voce solo se dopo c'è altro contenuto rientrato.
            let j = i;
            while (j < righe.length && vuota(righe[j])) j++;
            if (j < righe.length && rientro(righe[j]) > base) {
              contenuto.push(...righe.slice(i, j).map(() => ''));
              i = j;
              continue;
            }
            break;
          }
          if (rientro(succ) > base) contenuto.push(succ.slice(Math.min(larghezza, rientro(succ))));
          else if (!apreBlocco(succ)) contenuto.push(succ.trim()); // riga che continua il testo della voce
          else break;
          i++;
        }
        voci.push(blocchiDi(contenuto));
      }
      blocchi.push({ tipo: 'elenco', numerato, inizio: numerato ? Number(segno[1]) : 1, voci });
      continue;
    }
    // Paragrafo: righe consecutive fino a una vuota o all'inizio di un altro blocco.
    const testo: string[] = [t];
    i++;
    while (i < righe.length && !vuota(righe[i]) && !apreBlocco(righe[i])) testo.push(righe[i++].trim());
    blocchi.push({ tipo: 'paragrafo', pezzi: pezziDi(testo.join(' ')) });
  }
  return blocchi;
}

/** Legge un documento markdown intero (commenti HTML esclusi) e ne restituisce i blocchi. */
export function leggiMarkdown(testo: string): Blocco[] {
  const senzaCommenti = testo.replace(/<!--[\s\S]*?-->/g, '');
  return blocchiDi(senzaCommenti.replace(/\r\n?/g, '\n').split('\n'));
}
