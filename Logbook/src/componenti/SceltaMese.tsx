// "><(((º> sabusabu <º)))><"
/**
 * Scelta del mese da un calendario dei mesi (12/12/2026 sera, «quando clicco su dicembre nel foglio di timesheet apri
 * un calendario per selezionare il mese che non va a ritroso oltre il gennaio 2020»).
 *
 * Il nome del mese nell'intestazione del timesheet (del dipendente e del progetto) diventa un pulsante: al clic si apre
 * un riquadro con l'anno (frecce per cambiarlo) e i dodici mesi. I mesi prima di gennaio 2020 (DATA_MINIMA, la stessa
 * data minima di ore e assenze in tutto Copilota; il server rifiuta comunque i mesi prima) non si scelgono, e le frecce
 * dell'anno non vanno oltre. Il mese visto è evidenziato, quello di oggi ha il bordo. Esc o un clic fuori chiudono.
 * Il pulsante «Mese prima» delle pagine si ferma a MESE_MINIMO con la stessa costante.
 */
import { useEffect, useRef, useState } from 'react';
import { DATA_MINIMA } from '../../comune/date';
import { meseLeggibile } from '../../comune/paghe';
import { Icona } from './icone';

/** Primo mese che si può vedere: gennaio 2020. */
export const MESE_MINIMO = DATA_MINIMA.slice(0, 7);
const ANNO_MINIMO = Number(MESE_MINIMO.slice(0, 4));
const NOMI_MESI = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

/**
 * `mese` e `oggiMese` "AAAA-MM"; `onChange` riceve il mese scelto. Gli anni arrivano fino all'anno dopo quello di oggi
 * (ferie programmate), o a quello del mese visto se è più avanti. `disabled` durante le modifiche non salvate, come le
 * frecce.
 */
export function SceltaMese({ mese, oggiMese, onChange, disabled }: { mese: string; oggiMese: string; onChange: (mese: string) => void; disabled?: boolean }) {
  const [aperto, setAperto] = useState(false);
  const [anno, setAnno] = useState(Number(mese.slice(0, 4)));
  const radice = useRef<HTMLDivElement>(null);
  const pulsante = useRef<HTMLButtonElement>(null);
  const annoMassimo = Math.max(Number(oggiMese.slice(0, 4)) + 1, Number(mese.slice(0, 4)));

  // All'apertura si parte dall'anno del mese visto e il fuoco va sul mese scelto; un clic fuori o Esc chiudono.
  useEffect(() => {
    if (!aperto) return;
    setAnno(Number(mese.slice(0, 4)));
    requestAnimationFrame(() => radice.current?.querySelector<HTMLButtonElement>('[aria-current="date"]')?.focus());
    const fuori = (e: MouseEvent) => {
      if (radice.current && !radice.current.contains(e.target as Node)) setAperto(false);
    };
    const tasto = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAperto(false);
        pulsante.current?.focus();
      }
    };
    document.addEventListener('mousedown', fuori);
    document.addEventListener('keydown', tasto);
    return () => {
      document.removeEventListener('mousedown', fuori);
      document.removeEventListener('keydown', tasto);
    };
  }, [aperto, mese]);

  const scegli = (m: string) => {
    setAperto(false);
    pulsante.current?.focus();
    if (m !== mese) onChange(m);
  };

  return (
    <div ref={radice} className="relative">
      <button
        ref={pulsante}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={aperto}
        title="Scegli il mese dal calendario"
        onClick={() => setAperto(!aperto)}
        className="inline-flex min-w-[9rem] items-center justify-center gap-1.5 rounded px-2 py-1 font-display text-base font-bold capitalize text-testo-forte hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-marchio-chiaro disabled:cursor-not-allowed disabled:opacity-60"
      >
        {meseLeggibile(mese)}
        <Icona nome="calendario" dimensione={15} />
      </button>
      {aperto && (
        <div role="dialog" aria-label="Scegli il mese" className="absolute left-0 top-full z-30 mt-1 w-[15.5rem] rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Anno prima"
              disabled={anno <= ANNO_MINIMO}
              onClick={() => setAnno(anno - 1)}
              className="rounded p-1 text-marchio hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Icona nome="sinistra" dimensione={16} />
            </button>
            <strong className="font-display text-sm text-testo-forte" aria-live="polite">
              {anno}
            </strong>
            <button
              type="button"
              aria-label="Anno dopo"
              disabled={anno >= annoMassimo}
              onClick={() => setAnno(anno + 1)}
              className="rounded p-1 text-marchio hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Icona nome="destra" dimensione={16} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {NOMI_MESI.map((nome, i) => {
              const m = `${anno}-${String(i + 1).padStart(2, '0')}`;
              const scelto = m === mese;
              const fuori = m < MESE_MINIMO;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={fuori}
                  aria-label={meseLeggibile(m)}
                  aria-current={scelto ? 'date' : undefined}
                  title={fuori ? 'Prima di gennaio 2020 non si inseriscono dati' : undefined}
                  onClick={() => scegli(m)}
                  className={`rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-marchio-chiaro disabled:cursor-not-allowed disabled:opacity-30 ${
                    scelto ? 'bg-marchio font-semibold text-white' : 'text-testo-forte hover:bg-gray-100'
                  } ${m === oggiMese && !scelto ? 'ring-1 ring-marchio' : ''}`}
                >
                  {nome}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
