// "><(((º> sabusabu <º)))><"
/**
 * Pagina "Guida per gli amministratori" (/guida-amministratori, solo amministratori: in App.tsx
 * è dentro <SoloAdmin>, voce "Guida amministratori" del menu in componenti/Layout.tsx).
 *
 * Storia: il 10/12/2026 la guida era nata come sezione richiudibile in cima a Impostazioni; la
 * sera stessa l'utente ha chiesto "le info mettile in una pagina visibile dagli admin e non
 * direttamente nelle impostazioni", quindi ora è una pagina a sé e Impostazioni non la mostra più.
 *
 * Il testo è docs/guida/amministratori.md, letto da Vite al momento della build (?raw) e
 * trasformato in blocchi da src/guida-markdown.ts: la guida del repository e quella dell'app sono
 * lo stesso file, e ogni sua modifica arriva qui alla pubblicazione successiva. Le immagini sono
 * quelle di docs/guida/img elencate in src/guida-immagini.ts.
 *
 * Disposizione: indice dei capitoli a sinistra (dai 1024px resta fermo mentre si scorre, come il
 * menu), testo a destra con un tetto di larghezza per la lettura; sotto i 1024px l'indice sta sopra
 * il testo. I rimandi alla guida completa del repository (README.md…) qui sono solo testo, perché
 * quel file nell'app non c'è.
 */
import { Fragment, useEffect, useMemo, type ReactNode } from 'react';
import testoGuida from '../../docs/guida/amministratori.md?raw';
import { IntestazionePagina } from '../componenti/ui';
import { IMMAGINI_GUIDA } from '../guida-immagini';
import { leggiMarkdown, type Blocco, type Pezzo } from '../guida-markdown';

/** Gli id dei titoli hanno un prefisso: non devono scontrarsi con altri id della pagina. */
const idInPagina = (id: string) => `guida-${id}`;

/** Porta al titolo `id` della guida senza cambiare l'indirizzo (il router non deve rientrare). */
function vaiA(id: string) {
  document.getElementById(idInPagina(id))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function Pezzi({ pezzi }: { pezzi: Pezzo[] }) {
  return (
    <>
      {pezzi.map((p, i) => {
        if (p.tipo === 'grassetto') return <b key={i} className="font-semibold text-testo-forte">{p.testo}</b>;
        if (p.tipo === 'codice') return <code key={i} className="rounded bg-gray-100 px-1 text-[0.9em]">{p.testo}</code>;
        if (p.tipo === 'collegamento') {
          if (/^https?:\/\//.test(p.indirizzo)) {
            return <a key={i} href={p.indirizzo} target="_blank" rel="noopener noreferrer" className="text-marchio underline">{p.testo}</a>;
          }
          if (p.indirizzo.startsWith('#')) {
            const id = p.indirizzo.slice(1);
            return <a key={i} href={`#${idInPagina(id)}`} onClick={(e) => { e.preventDefault(); vaiA(id); }} className="text-marchio underline">{p.testo}</a>;
          }
          // README.md#… e altri file del repository: nell'app non ci sono, resta il nome.
          return <span key={i} className="font-medium text-testo-forte" title="Nella guida completa (docs/guida del programma)">{p.testo}</span>;
        }
        return <Fragment key={i}>{p.testo}</Fragment>;
      })}
    </>
  );
}

function Blocchi({ blocchi }: { blocchi: Blocco[] }): ReactNode {
  return blocchi.map((b, i) => {
    switch (b.tipo) {
      case 'titolo':
        // Il titolo del documento (#) lo dà già l'intestazione della pagina.
        if (b.livello === 1) return null;
        return b.livello === 2 ? (
          <h3 key={i} id={idInPagina(b.id)} className="scroll-mt-20 pt-2 font-display text-lg font-medium text-marchio">
            <Pezzi pezzi={b.pezzi} />
          </h3>
        ) : (
          <h4 key={i} id={idInPagina(b.id)} className="scroll-mt-20 font-ui text-base font-semibold text-testo-forte">
            <Pezzi pezzi={b.pezzi} />
          </h4>
        );
      case 'paragrafo':
        return <p key={i}><Pezzi pezzi={b.pezzi} /></p>;
      case 'riga':
        return <hr key={i} className="border-gray-100" />;
      case 'immagine': {
        const indirizzo = IMMAGINI_GUIDA[b.file.slice(b.file.lastIndexOf('/') + 1)];
        if (!indirizzo) return <p key={i} className="text-xs italic text-gray-500">[Immagine: {b.alt}]</p>;
        return (
          <figure key={i} className="space-y-1">
            {/* Clic: l'immagine a grandezza piena in un'altra scheda. */}
            <a href={indirizzo} target="_blank" rel="noopener noreferrer" title="Apri l'immagine a grandezza piena">
              <img src={indirizzo} alt={b.alt} loading="lazy" className="max-h-[32rem] w-auto max-w-full rounded border border-gray-200 shadow-sm" />
            </a>
            <figcaption className="text-xs text-gray-500">{b.alt}</figcaption>
          </figure>
        );
      }
      case 'citazione':
        return (
          <div key={i} className="space-y-2 rounded border-l-4 border-[#e9c46a] bg-[#fdf1d6] px-3 py-2">
            <Blocchi blocchi={b.blocchi} />
          </div>
        );
      case 'tabella':
        return (
          <div key={i} className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  {b.intestazione.map((c, j) => (
                    <th key={j} className="border-b border-gray-200 bg-gray-50 px-2 py-1.5 text-left font-semibold text-testo-forte"><Pezzi pezzi={c} /></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.righe.map((riga, r) => (
                  <tr key={r} className="align-top">
                    {riga.map((c, j) => (
                      <td key={j} className="border-b border-gray-100 px-2 py-1.5"><Pezzi pezzi={c} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'elenco': {
        const Lista = b.numerato ? 'ol' : 'ul';
        return (
          <Lista key={i} start={b.numerato ? b.inizio : undefined} className={`space-y-1.5 pl-6 ${b.numerato ? 'list-decimal' : 'list-disc'}`}>
            {b.voci.map((voce, v) => (
              <li key={v} className="space-y-2 pl-1">
                <Blocchi blocchi={voce} />
              </li>
            ))}
          </Lista>
        );
      }
    }
  });
}

export function GuidaAmministratori() {
  const blocchi = useMemo(() => leggiMarkdown(testoGuida), []);
  const capitoli = blocchi.filter((b): b is Extract<Blocco, { tipo: 'titolo' }> => b.tipo === 'titolo' && b.livello === 2);

  // Il router non riporta in cima cambiando pagina: arrivando da Aiuto (già scorsa in basso) la
  // guida si aprirebbe a metà. Qui si parte sempre dall'inizio.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <>
      <IntestazionePagina
        titolo="Guida per gli amministratori"
        sopratitolo="Amministrazione"
        sottotitolo="Passo passo: primo accesso, preparazione di Copilota, lavoro di ogni giorno, fine mese, regole di sicurezza e giro di prova per il collaudo. Visibile solo agli amministratori."
      />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* Indice: dai 1024px colonna ferma a sinistra (sotto l'intestazione alta 3,5rem), con
            scorrimento suo se la finestra è bassa; più stretto, sta sopra il testo. */}
        <nav
          aria-label="Capitoli della guida"
          className="scheda p-4 text-sm lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:w-72 lg:shrink-0 lg:overflow-y-auto"
        >
          <p className="mb-2 font-semibold text-testo-forte">Capitoli</p>
          <ol className="list-decimal space-y-1 pl-5 sm:columns-2 sm:gap-6 lg:columns-1">
            {capitoli.map((c) => (
              <li key={c.id}>
                <a href={`#${idInPagina(c.id)}`} onClick={(e) => { e.preventDefault(); vaiA(c.id); }} className="text-marchio hover:underline">
                  <Pezzi pezzi={c.pezzi} />
                </a>
              </li>
            ))}
          </ol>
        </nav>
        {/* Tetto di larghezza per la lettura; le immagini restano nella colonna del testo. */}
        <article id="guida-testo" className="scheda min-w-0 max-w-4xl flex-1 space-y-3 p-4 text-sm leading-relaxed text-gray-800 md:p-6">
          <Blocchi blocchi={blocchi} />
          <div className="flex justify-end border-t border-gray-100 pt-3">
            <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="text-marchio hover:underline">
              Torna all'inizio
            </button>
          </div>
        </article>
      </div>
    </>
  );
}
