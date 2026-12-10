// "><(((º> sabusabu <º)))><"
/**
 * Sezione "Guida per gli amministratori" della pagina Impostazioni (10/12/2026, richiesta
 * dell'utente: "metti la guida amministratori come pagina con le immagini in una sezione apposita
 * nelle impostazioni").
 *
 * Il testo è docs/guida/amministratori.md, letto da Vite al momento della build (?raw) e
 * trasformato in blocchi da src/guida-markdown.ts: la guida del repository e quella dell'app sono
 * lo stesso file, e ogni sua modifica arriva qui alla pubblicazione successiva. Le immagini sono
 * quelle di docs/guida/img elencate in src/guida-immagini.ts.
 *
 * La sezione è chiusa di serie (Impostazioni resta corta) e si apre con "Apri la guida", oppure da
 * sola arrivando con /impostazioni#guida. Indice dei capitoli in cima; i rimandi alla guida
 * completa del repository (README.md…) qui sono solo testo, perché quel file nell'app non c'è.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import testoGuida from '../../docs/guida/amministratori.md?raw';
import { IMMAGINI_GUIDA } from '../guida-immagini';
import { leggiMarkdown, type Blocco, type Pezzo } from '../guida-markdown';
import { Pulsante } from './ui';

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
        // Il titolo del documento (#) lo dà già l'intestazione della sezione.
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
  const posizione = useLocation();
  const [aperta, setAperta] = useState(posizione.hash === '#guida');
  const blocchi = useMemo(() => leggiMarkdown(testoGuida), []);
  const capitoli = blocchi.filter((b): b is Extract<Blocco, { tipo: 'titolo' }> => b.tipo === 'titolo' && b.livello === 2);

  // Arrivando con /impostazioni#guida (es. da un collegamento) la sezione si apre e si mostra.
  useEffect(() => {
    if (posizione.hash !== '#guida') return;
    setAperta(true);
    document.getElementById('guida')?.scrollIntoView({ block: 'start' });
  }, [posizione.hash]);

  return (
    <section id="guida" className="scheda min-w-0 basis-full scroll-mt-20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-medium text-marchio">Guida per gli amministratori</h2>
          <p className="text-sm text-gray-600">
            Passo passo: primo accesso, preparazione di Copilota, lavoro di ogni giorno, fine mese, regole di sicurezza e giro di prova per il collaudo.
          </p>
        </div>
        <Pulsante variante={aperta ? 'secondario' : 'primario'} onClick={() => setAperta((a) => !a)} aria-expanded={aperta} aria-controls="guida-testo">
          {aperta ? 'Chiudi la guida' : 'Apri la guida'}
        </Pulsante>
      </div>
      {aperta && (
        <div id="guida-testo" className="mt-4 space-y-4 border-t border-gray-100 pt-4">
          <nav aria-label="Capitoli della guida" className="rounded bg-gray-50 p-3 text-sm">
            <p className="mb-1 font-semibold text-testo-forte">Capitoli</p>
            <ol className="columns-1 list-decimal gap-6 pl-5 sm:columns-2">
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
          <div className="max-w-4xl space-y-3 text-sm leading-relaxed text-gray-800">
            <Blocchi blocchi={blocchi} />
          </div>
          <div className="flex justify-end">
            <Pulsante onClick={() => { setAperta(false); document.getElementById('guida')?.scrollIntoView({ block: 'start' }); }}>Chiudi la guida</Pulsante>
          </div>
        </div>
      )}
    </section>
  );
}
