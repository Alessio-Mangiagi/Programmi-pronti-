// "><(((º> sabusabu <º)))><"
/**
 * Grafici della Dashboard per HR (11/12/2026, proposta di interfaccia 9), dati da
 * GET /api/andamento/mesi (server/rotte/andamento.ts):
 *
 * - "Ore lavorate e ore attese, ultimi 12 mesi": una barra per mese (ore lavorate da tutti) e una
 *   tacca scura per le ore attese (contrattuali meno ferie, malattia e permessi approvati). Una sola
 *   scala in ore; il mese corrente arriva fino a oggi.
 * - "Ore per progetto, ultimi 12 mesi": barre orizzontali dal progetto più lavorato, i primi 8 e gli
 *   altri raccolti in "Altri"; a destra ore e costo lordo (il costo è testo, non un secondo asse).
 *
 * Disegnati in HTML (niente librerie): ogni barra è un pulsante con la descrizione completa per i
 * lettori di schermo e un riquadro al passaggio del mouse o al fuoco da tastiera. "Mostra la
 * tabella" mette gli stessi numeri in una tabella. Colore delle barre: blu acciaio del marchio
 * (#1477b8), controllato con il validatore della skill dataviz (fascia di luminosità e contrasto).
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { usaDati } from '../usaDati';

type DatiAndamento = {
  oggi: string;
  mesi: { mese: string; minutiLavorati: number; minutiAttesi: number; minutiAssenze: number }[];
  progetti: { id: number; codice: string; nome: string; minuti: number; costoLordoCent: number }[];
};

const BARRA = '#1477b8';
const NOMI_MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const NOMI_MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const ore = (minuti: number) => Math.round(minuti / 60).toLocaleString('it-IT');
const nomeMese = (m: string, lungo = false) => `${(lungo ? NOMI_MESI_LUNGHI : NOMI_MESI)[Number(m.slice(5, 7)) - 1]} ${lungo ? m.slice(0, 4) : m.slice(2, 4)}`;

/** Massimo "tondo" della scala (1, 2, 2,5, 5 × 10^n) sopra il valore più alto, e i suoi 4 gradini. */
function scala(massimo: number): number[] {
  if (massimo <= 0) return [0, 1];
  const potenza = 10 ** Math.floor(Math.log10(massimo));
  const passo = [1, 2, 2.5, 5, 10].map((f) => (f * potenza) / 4).find((p) => p * 4 >= massimo) ?? potenza * 2.5;
  return [0, 1, 2, 3, 4].map((i) => i * passo);
}

/** Contenitore come i pannelli della Dashboard, con il pulsante della tabella a destra. */
function Riquadro({ titolo, nota, tabella, onTabella, children }: { titolo: string; nota: ReactNode; tabella: boolean; onTabella: () => void; children: ReactNode }) {
  return (
    <section className="scheda min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-gray-100 px-4 py-2.5">
        <h2 className="font-display text-[0.98rem] font-medium text-marchio">{titolo}</h2>
        <button type="button" className="text-[0.82rem] font-medium text-marchio underline-offset-2 hover:underline" onClick={onTabella} aria-pressed={tabella}>
          {tabella ? 'Mostra il grafico' : 'Mostra la tabella'}
        </button>
      </div>
      <div className="p-3">
        {children}
        <p className="mt-2 text-xs text-gray-500">{nota}</p>
      </div>
    </section>
  );
}

/** Riquadro informativo al passaggio su una barra. */
const Suggerimento = ({ children, sinistra }: { children: ReactNode; sinistra: number }) => (
  <div
    role="presentation"
    className="pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-[15rem] -translate-x-1/2 rounded border border-bordo bg-white px-2.5 py-1.5 text-xs text-testo-forte shadow-md"
    style={{ left: `${Math.min(88, Math.max(12, sinistra))}%` }}
  >
    {children}
  </div>
);

function OreMensili({ mesi, oggi }: { mesi: DatiAndamento['mesi']; oggi: string }) {
  const [tabella, setTabella] = useState(false);
  const [sopra, setSopra] = useState<number | null>(null);
  const gradini = scala(Math.max(...mesi.map((m) => Math.max(m.minutiLavorati, m.minutiAttesi))) / 60);
  const cima = gradini.at(-1)! * 60;
  const corrente = oggi.slice(0, 7);
  const descrizione = (m: DatiAndamento['mesi'][number]) => {
    const p = m.minutiAttesi ? Math.round((m.minutiLavorati / m.minutiAttesi) * 100) : null;
    return `${nomeMese(m.mese, true)}${m.mese === corrente ? ' (fino a oggi)' : ''}: ${ore(m.minutiLavorati)} h lavorate su ${ore(m.minutiAttesi)} attese${p != null ? ` (${p}%)` : ''}, ${ore(m.minutiAssenze)} h di assenze`;
  };

  return (
    <Riquadro
      titolo="Ore lavorate e ore attese, ultimi 12 mesi"
      tabella={tabella}
      onTabella={() => setTabella(!tabella)}
      nota="Ore attese: giorni lavorativi in forza × ore settimanali / 5, meno ferie, malattia e permessi approvati. Il mese in corso arriva fino a oggi."
    >
      {tabella ? (
        <TabellaMesi mesi={mesi} corrente={corrente} />
      ) : (
        <>
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600" aria-hidden>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: BARRA }} /> Ore lavorate</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3.5 bg-testo-forte" /> Ore attese</span>
          </div>
          <div className="flex gap-2">
            {/* Asse delle ore: etichette a destra della griglia, discrete. */}
            <div className="relative h-48 w-9 shrink-0 text-right text-[0.68rem] text-gray-500" aria-hidden>
              {gradini.map((g) => (
                <span key={g} className="cifre absolute right-0 translate-y-1/2" style={{ bottom: `${(g / gradini.at(-1)!) * 100}%` }}>
                  {g.toLocaleString('it-IT')}
                </span>
              ))}
            </div>
            <div className="relative min-w-0 flex-1">
              <div className="relative h-48">
                {gradini.map((g) => (
                  <span key={g} className="absolute inset-x-0 border-t border-gray-100" style={{ bottom: `${(g / gradini.at(-1)!) * 100}%` }} aria-hidden />
                ))}
                <ul className="absolute inset-0 flex items-end gap-[2px]" aria-label="Ore per mese">
                  {mesi.map((m, i) => (
                    <li key={m.mese} className="relative flex h-full min-w-0 flex-1 items-end justify-center">
                      {sopra === i && <Suggerimento sinistra={50}>{descrizione(m)}</Suggerimento>}
                      <button
                        type="button"
                        aria-label={descrizione(m)}
                        className="group relative flex h-full w-full items-end justify-center focus-visible:outline-none"
                        onMouseEnter={() => setSopra(i)}
                        onMouseLeave={() => setSopra(null)}
                        onFocus={() => setSopra(i)}
                        onBlur={() => setSopra(null)}
                      >
                        <span className={`absolute inset-0 rounded ${sopra === i ? 'bg-ghiaccio/70' : ''} group-focus-visible:ring-2 group-focus-visible:ring-marchio-chiaro`} />
                        <span
                          className="relative w-[62%] max-w-[2.6rem] rounded-t"
                          style={{ height: `${(m.minutiLavorati / cima) * 100}%`, backgroundColor: BARRA, opacity: m.mese === corrente ? 0.65 : 1 }}
                        />
                        {m.minutiAttesi > 0 && (
                          <span className="absolute h-0.5 w-[80%] max-w-[3.2rem] rounded-full bg-testo-forte" style={{ bottom: `calc(${(m.minutiAttesi / cima) * 100}% - 1px)` }} />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-1 flex gap-[2px] text-center text-[0.66rem] text-gray-500" aria-hidden>
                {mesi.map((m) => (
                  <span key={m.mese} className={`min-w-0 flex-1 truncate ${m.mese === corrente ? 'font-semibold text-testo-forte' : ''}`}>
                    {nomeMese(m.mese)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </Riquadro>
  );
}

function TabellaMesi({ mesi, corrente }: { mesi: DatiAndamento['mesi']; corrente: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="cifre w-full text-sm">
        <thead className="intestazione-tabella">
          <tr>
            <th className="px-2 py-1.5 text-left font-semibold">Mese</th>
            <th className="px-2 py-1.5 text-right font-semibold">Lavorate</th>
            <th className="px-2 py-1.5 text-right font-semibold">Attese</th>
            <th className="px-2 py-1.5 text-right font-semibold">%</th>
            <th className="px-2 py-1.5 text-right font-semibold">Assenze</th>
          </tr>
        </thead>
        <tbody>
          {mesi.map((m) => (
            <tr key={m.mese} className="border-t border-gray-100">
              <td className="px-2 py-1 capitalize">
                {nomeMese(m.mese, true)}
                {m.mese === corrente && <span className="text-xs normal-case text-gray-500"> (fino a oggi)</span>}
              </td>
              <td className="px-2 py-1 text-right">{formattaOre(m.minutiLavorati)}</td>
              <td className="px-2 py-1 text-right">{formattaOre(m.minutiAttesi)}</td>
              <td className="px-2 py-1 text-right">{m.minutiAttesi ? `${Math.round((m.minutiLavorati / m.minutiAttesi) * 100)}%` : '—'}</td>
              <td className="px-2 py-1 text-right">{formattaOre(m.minutiAssenze)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Progetti mostrati uno per uno; gli altri si sommano in "Altri" (mai un colore o una riga in più). */
const PRIMI_PROGETTI = 8;

function OrePerProgetto12Mesi({ progetti }: { progetti: DatiAndamento['progetti'] }) {
  const [tabella, setTabella] = useState(false);
  const [sopra, setSopra] = useState<number | null>(null);
  const primi = progetti.slice(0, PRIMI_PROGETTI);
  const resto = progetti.slice(PRIMI_PROGETTI);
  const righe: { id: number | null; codice: string; nome: string; minuti: number; costoLordoCent: number }[] = [
    ...primi,
    ...(resto.length
      ? [{ id: null, codice: 'Altri', nome: `${resto.length} progetti`, minuti: resto.reduce((s, p) => s + p.minuti, 0), costoLordoCent: resto.reduce((s, p) => s + p.costoLordoCent, 0) }]
      : []),
  ];
  const massimo = Math.max(1, ...righe.map((r) => r.minuti));
  const descrizione = (r: (typeof righe)[number]) =>
    `${r.codice} · ${r.nome}: ${ore(r.minuti)} h, costo lordo ${formattaEuro(r.costoLordoCent)}${r.minuti ? ` (${formattaEuro(Math.round(r.costoLordoCent / (r.minuti / 60)))} l'ora)` : ''}`;

  if (righe.length === 0) return null;
  return (
    <Riquadro titolo="Ore per progetto, ultimi 12 mesi" tabella={tabella} onTabella={() => setTabella(!tabella)} nota="Costo lordo: ore × costo orario lordo del dipendente nel mese di ogni giornata.">
      {tabella ? (
        <div className="overflow-x-auto">
          <table className="cifre w-full text-sm">
            <thead className="intestazione-tabella">
              <tr>
                <th className="px-2 py-1.5 text-left font-semibold">Progetto</th>
                <th className="px-2 py-1.5 text-right font-semibold">Ore</th>
                <th className="px-2 py-1.5 text-right font-semibold">Costo lordo</th>
              </tr>
            </thead>
            <tbody>
              {progetti.map((p) => (
                <tr key={p.id} className="border-t border-gray-100">
                  <td className="px-2 py-1">
                    <Link to={`/progetti/${p.id}`} className="text-marchio hover:underline">{p.codice}</Link> <span className="text-gray-500">{p.nome}</span>
                  </td>
                  <td className="px-2 py-1 text-right">{formattaOre(p.minuti)}</td>
                  <td className="px-2 py-1 text-right">{formattaEuro(p.costoLordoCent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-1.5" aria-label="Ore per progetto">
          {righe.map((r, i) => {
            const barra = (
              <>
                <span className="w-20 shrink-0 truncate text-left text-[0.8rem] font-medium text-testo-forte">{r.codice}</span>
                <span className="relative h-4 min-w-0 flex-1">
                  <span className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${Math.max(1, (r.minuti / massimo) * 100)}%`, backgroundColor: BARRA, opacity: r.id == null ? 0.55 : 1 }} />
                </span>
                <span className="cifre w-[9.5rem] shrink-0 text-right text-xs text-gray-600">
                  <span className="font-semibold text-testo-forte">{ore(r.minuti)} h</span> · {formattaEuro(r.costoLordoCent)}
                </span>
              </>
            );
            const eventi = { onMouseEnter: () => setSopra(i), onMouseLeave: () => setSopra(null), onFocus: () => setSopra(i), onBlur: () => setSopra(null) };
            const classi = `relative flex items-center gap-2 rounded px-1 py-0.5 transition-colors ${sopra === i ? 'bg-ghiaccio' : ''} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marchio-chiaro`;
            return (
              <li key={r.id ?? 'altri'} className="relative">
                {sopra === i && <Suggerimento sinistra={50}>{descrizione(r)}</Suggerimento>}
                {r.id != null ? (
                  <Link to={`/progetti/${r.id}`} aria-label={descrizione(r)} className={classi} {...eventi}>
                    {barra}
                  </Link>
                ) : (
                  <div tabIndex={0} aria-label={descrizione(r)} className={classi} {...eventi}>
                    {barra}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Riquadro>
  );
}

/** I due grafici, uno sotto l'altro; nulla finché i dati non arrivano (non rallentano il resto). */
export function GraficiAndamento() {
  const { dati } = usaDati<DatiAndamento>('/api/andamento/mesi');
  if (!dati) return null;
  return (
    <>
      <OreMensili mesi={dati.mesi} oggi={dati.oggi} />
      <OrePerProgetto12Mesi progetti={dati.progetti} />
    </>
  );
}
