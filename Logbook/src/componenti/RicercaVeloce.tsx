// "><(((º> sabusabu <º)))><"
/**
 * Ricerca veloce (11/12/2026, proposte di interfaccia, miglioria 13): una casella che trova
 * pagine, dipendenti e progetti e porta lì, senza passare dal menu e dagli elenchi.
 *
 * Si apre con Ctrl+K (Cmd+K sul Mac) o col pulsante "Cerca" dell'intestazione (componenti/
 * Layout.tsx). Frecce su/giù per scegliere, Invio per andare, Esc per chiudere.
 *
 * Dati: le pagine sono le voci del menu che l'utente vede già (le passa il Layout); dipendenti
 * (solo HR, GET /api/dipendenti) e progetti (GET /api/progetti: il dipendente riceve solo i
 * suoi, lo decide il server) si caricano alla prima apertura, non a ogni pagina. La regola di
 * ricerca è quella delle tabelle (corrisponde: tutte le parole, in qualunque ordine, senza
 * badare agli accenti).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { coloreProgetto } from '../colori';
import type { Dipendente, Progetto } from '../tipi';
import { Icona, type NomeIcona } from './icone';
import { corrisponde } from './SceltaConRicerca';

export type PaginaCercabile = { a: string; etichetta: string; icona: NomeIcona };

type Risultato = { chiave: string; gruppo: 'Pagine' | 'Dipendenti' | 'Progetti'; titolo: string; dettaglio?: string; a: string; icona?: NomeIcona; colore?: string };

/** Quanti risultati per gruppo: oltre, conviene scrivere qualche lettera in più. */
const PER_GRUPPO = 6;

export function RicercaVeloce({ pagine, admin }: { pagine: PaginaCercabile[]; admin: boolean }) {
  const naviga = useNavigate();
  const [aperta, setAperta] = useState(false);
  const [testo, setTesto] = useState('');
  const [scelta, setScelta] = useState(0);
  const [dipendenti, setDipendenti] = useState<Dipendente[] | null>(null);
  const [progetti, setProgetti] = useState<Progetto[] | null>(null);
  const elenco = useRef<HTMLUListElement>(null);

  // Ctrl+K / Cmd+K ovunque nell'app; di nuovo per chiudere.
  useEffect(() => {
    const tasto = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAperta((a) => !a);
      }
    };
    window.addEventListener('keydown', tasto);
    return () => window.removeEventListener('keydown', tasto);
  }, []);

  // Alla prima apertura carica dipendenti e progetti; se una chiamata fallisce si cerca nel resto.
  useEffect(() => {
    if (!aperta) return;
    setTesto('');
    setScelta(0);
    if (admin && dipendenti === null) api.get<Dipendente[]>('/api/dipendenti').then(setDipendenti, () => setDipendenti([]));
    if (progetti === null) api.get<Progetto[]>('/api/progetti').then(setProgetti, () => setProgetti([]));
  }, [aperta, admin, dipendenti, progetti]);

  const risultati = useMemo<Risultato[]>(() => {
    const q = testo.trim();
    const p = pagine
      .filter((v) => !q || corrisponde(v.etichetta, q))
      .map((v) => ({ chiave: `p${v.a}`, gruppo: 'Pagine' as const, titolo: v.etichetta, a: v.a, icona: v.icona }));
    // Senza testo solo le pagine: dipendenti e progetti servono quando si cerca qualcosa.
    if (!q) return p;
    const d = (dipendenti ?? [])
      .filter((x) => corrisponde(`${x.cognome} ${x.nome} ${x.matricola} ${x.mansione ?? ''}`, q))
      .slice(0, PER_GRUPPO)
      .map((x) => ({ chiave: `d${x.id}`, gruppo: 'Dipendenti' as const, titolo: `${x.cognome} ${x.nome}`, dettaglio: [x.matricola, x.mansione].filter(Boolean).join(' · '), a: `/dipendenti/${x.id}`, icona: 'dipendenti' as const }));
    const g = (progetti ?? [])
      .filter((x) => corrisponde(`${x.codice} ${x.nome} ${x.cliente ?? ''}`, q))
      .slice(0, PER_GRUPPO)
      .map((x) => ({ chiave: `g${x.id}`, gruppo: 'Progetti' as const, titolo: `${x.codice} · ${x.nome}`, dettaglio: x.cliente ?? undefined, a: `/progetti/${x.id}`, colore: coloreProgetto(x) }));
    return [...p.slice(0, PER_GRUPPO), ...d, ...g];
  }, [testo, pagine, dipendenti, progetti]);

  // La voce scelta resta visibile scorrendo con le frecce.
  useEffect(() => {
    elenco.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [scelta]);

  const vai = (r: Risultato | undefined) => {
    if (!r) return;
    setAperta(false);
    naviga(r.a);
  };

  const tasti = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setScelta((s) => Math.min(s + 1, risultati.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setScelta((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      vai(risultati[scelta]);
    } else if (e.key === 'Escape') {
      setAperta(false);
    }
  };

  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <>
      <button
        type="button"
        onClick={() => setAperta(true)}
        className="inline-flex shrink-0 items-center gap-1.5 rounded border border-gray-300 px-2 py-1 text-gray-600 transition-colors hover:border-marchio hover:text-marchio"
        aria-label="Cerca pagine, dipendenti e progetti"
        title={`Cerca (${mac ? '⌘' : 'Ctrl'}+K)`}
      >
        <Icona nome="cerca" dimensione={16} />
        <span className="hidden lg:inline">Cerca</span>
        <kbd className="hidden rounded border border-gray-200 bg-fondo px-1 font-sans text-[0.68rem] text-gray-500 lg:inline">{mac ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      {aperta &&
        createPortal(
          <div className="fixed inset-0 z-40 flex items-start justify-center bg-[#212326]/45 p-2 pt-[10vh] sm:p-4 sm:pt-[12vh]" onMouseDown={() => setAperta(false)}>
            <div role="dialog" aria-modal="true" aria-label="Ricerca veloce" className="scheda w-full max-w-xl overflow-hidden shadow-[0_12px_40px_rgba(12,69,119,0.18)]" onMouseDown={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 border-b border-bordo px-3">
                <Icona nome="cerca" dimensione={18} className="shrink-0 text-gray-400" />
                <input
                  autoFocus
                  type="search"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="ricerca-veloce-risultati"
                  aria-activedescendant={risultati[scelta] ? `rv-${risultati[scelta].chiave}` : undefined}
                  placeholder={admin ? 'Cerca una pagina, un dipendente, un progetto…' : 'Cerca una pagina o un progetto…'}
                  className="min-w-0 flex-1 bg-transparent py-3 text-base focus:outline-none"
                  value={testo}
                  onChange={(e) => {
                    setTesto(e.target.value);
                    setScelta(0);
                  }}
                  onKeyDown={tasti}
                />
                <kbd className="hidden shrink-0 rounded border border-gray-200 bg-fondo px-1.5 text-[0.68rem] text-gray-500 sm:inline">Esc</kbd>
              </div>
              <ul ref={elenco} id="ricerca-veloce-risultati" role="listbox" className="max-h-[60vh] overflow-y-auto py-1">
                {risultati.length === 0 && <li className="px-4 py-6 text-center text-sm text-gray-500">Nessun risultato per «{testo.trim()}»</li>}
                {risultati.map((r, i) => (
                  <li key={r.chiave} role="presentation">
                    {/* Intestazione del gruppo davanti al suo primo risultato. */}
                    {(i === 0 || risultati[i - 1].gruppo !== r.gruppo) && (
                      <div className="px-4 pb-1 pt-2 font-ui text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-gray-500">{r.gruppo}</div>
                    )}
                    <div
                      id={`rv-${r.chiave}`}
                      role="option"
                      aria-selected={i === scelta}
                      onMouseEnter={() => setScelta(i)}
                      onClick={() => vai(r)}
                      className={`mx-1 flex cursor-pointer items-center gap-3 rounded px-3 py-2 text-sm ${i === scelta ? 'bg-ghiaccio text-marchio' : 'text-gray-800'}`}
                    >
                      {r.colore ? (
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.colore }} aria-hidden />
                      ) : (
                        r.icona && <Icona nome={r.icona} dimensione={16} className="shrink-0 text-gray-500" />
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{r.titolo}</span>
                      {r.dettaglio && <span className="hidden min-w-0 truncate text-xs text-gray-500 sm:inline">{r.dettaglio}</span>}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-bordo bg-fondo px-4 py-2 text-[0.72rem] text-gray-500">
                <span>↑ ↓ per scegliere</span>
                <span>Invio per aprire</span>
                <span>Esc per chiudere</span>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
