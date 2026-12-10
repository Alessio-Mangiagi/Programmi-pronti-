// "><(((º> sabusabu <º)))><"
/**
 * Filtri comuni alle pagine Esporta e Riepiloghi (03/12/2026, spostati da Esporta.tsx): periodi rapidi
 * e l'elenco di caselle per scegliere dipendenti e progetti.
 */
import { useState } from 'react';
import { aggiungiGiorni, dataIso, giorniNelMese, oggiIso } from '../../comune/date';
import { corrisponde } from './SceltaConRicerca';

/** Periodi rapidi: mese corrente, mese scorso, anno corrente. */
export function periodiRapidi() {
  const oggi = oggiIso();
  const [a, m] = oggi.split('-').map(Number);
  const ap = m === 1 ? a - 1 : a;
  const mp = m === 1 ? 12 : m - 1;
  return [
    { etichetta: 'Mese corrente', da: dataIso(a, m, 1), a: dataIso(a, m, giorniNelMese(a, m)) },
    { etichetta: 'Mese scorso', da: dataIso(ap, mp, 1), a: dataIso(ap, mp, giorniNelMese(ap, mp)) },
    { etichetta: 'Ultimi 30 giorni', da: aggiungiGiorni(oggi, -29), a: oggi },
    { etichetta: 'Anno corrente', da: dataIso(a, 1, 1), a: dataIso(a, 12, 31) },
  ];
}

/**
 * Elenco di caselle con "tutti/nessuno"; nessuna selezione = tutti (come le API).
 * Con più di 6 voci compare il filtro a caratteri (Giorno 18): restringe solo ciò che si
 * vede, le voci già spuntate restano scelte anche se nascoste dal filtro.
 */
export function Selezione<T extends { id: number }>({
  titolo, elementi, scelti, setScelti, etichetta, testo,
}: {
  titolo: string; elementi: T[]; scelti: number[]; setScelti: (v: number[]) => void; etichetta: (e: T) => string;
  /** Testo su cui cercare (es. nome + matricola + codice fiscale); assente = l'etichetta. */
  testo?: (e: T) => string;
}) {
  const [filtro, setFiltro] = useState('');
  const visibili = elementi.filter((e) => corrisponde(testo ? testo(e) : etichetta(e), filtro));
  return (
    <div className="scheda p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase text-gray-500">{titolo}</span>
        <span className="text-xs text-gray-500">{scelti.length ? `${scelti.length} scelti` : 'tutti'}</span>
      </div>
      {elementi.length > 6 && (
        <input
          type="search"
          aria-label={`Filtra ${titolo.toLowerCase()}`}
          placeholder="Filtra…"
          className="mb-2 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm focus:border-marchio focus:outline-none"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
      )}
      <div className="max-h-56 space-y-0.5 overflow-y-auto text-sm">
        {visibili.length === 0 && <p className="px-1 py-2 text-gray-500">Nessuna voce corrisponde al filtro</p>}
        {visibili.map((e) => (
          <label key={e.id} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-gray-50">
            <input type="checkbox" checked={scelti.includes(e.id)} onChange={(ev) => setScelti(ev.target.checked ? [...scelti, e.id] : scelti.filter((x) => x !== e.id))} />
            {etichetta(e)}
          </label>
        ))}
      </div>
      {scelti.length > 0 && (
        <button type="button" className="mt-2 text-xs text-marchio hover:underline" onClick={() => setScelti([])}>
          Togli la selezione (tutti)
        </button>
      )}
    </div>
  );
}
