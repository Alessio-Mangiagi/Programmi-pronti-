// "><(((º> sabusabu <º)))><"
/**
 * Striscia di indicatori in testa alla pagina del progetto (solo HR), 11/12/2026: ore registrate,
 * costo della manodopera, costo totale, dipendenti assegnati, avanzamento dichiarato e giorni alla
 * fine, leggibili d'un colpo senza scorrere fino al riquadro del costo o alla documentazione.
 *
 * Legge GET /api/costi-progetti/:id/scheda (la stessa risposta della stampa del progetto, solo
 * amministratori): una richiesta sola per tutti i numeri. `aggiorna` cambia quando la pagina salva
 * qualcosa (dati, assegnati) e fa rileggere i numeri.
 *
 * `tempoTrascorso` è esportata: la usa anche l'elenco dei progetti per confrontare il tempo passato
 * con l'avanzamento dichiarato (un progetto è "in ritardo" se il tempo corre più del lavoro).
 */
import { useEffect, type ReactNode } from 'react';
import { formattaData, oggiIso } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { usaDati } from '../usaDati';

/** Solo i campi della scheda che servono qui (la risposta completa è descritta in pagine/StampaProgetto.tsx). */
type SchedaIndicatori = {
  progetto: { dataInizio: string; dataFine: string | null; stato: 'ATTIVO' | 'SOSPESO' | 'CHIUSO' };
  assegnati: { stato: string; caposquadra: boolean }[];
  manodopera: { minuti: number; senzaCosto: number };
  preventivo: { manodoperaCent: number | null; ore: number | null; percentualeCosto: number | null; percentualeOre: number | null };
  noteSpese: { inAttesaCent: number };
  costi: { manodoperaLordoCent: number; noteSpeseCent: number; totaleCent: number };
  avanzamento: { percentuale: number; data: string } | null;
};

const GIORNO_MS = 86_400_000;
/** Percentuale all'italiana: 28,4 e non 28.4 (il server la manda con un decimale). */
const pct = (n: number | null) => `${(n ?? 0).toLocaleString('it-IT')}%`;
/** Giorni di calendario fra due date ISO (b − a), a mezzogiorno per non cadere sui cambi d'ora. */
export const giorniFra = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / GIORNO_MS);

/**
 * Percentuale del tempo del progetto già passata, da 0 a 100; null se manca la data di fine (non si
 * sa quanto dura) o se la fine non viene dopo l'inizio.
 */
export function tempoTrascorso(dataInizio: string, dataFine: string | null, oggi = oggiIso()): number | null {
  if (!dataFine) return null;
  const durata = giorniFra(dataInizio, dataFine);
  if (durata <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((giorniFra(dataInizio, oggi) / durata) * 100)));
}

/**
 * Colore di una percentuale di consumo rispetto al preventivo, come le barre del riquadro del costo:
 * normale fino all'80%, giallo fino al 100%, rosso oltre.
 */
const tonoConsumo = (p: number | null) => (p == null || p <= 80 ? '' : p <= 100 ? 'text-[#8a5a00]' : 'text-[#8e2a1f]');

/** Una casella della striscia: etichetta piccola, numero grande, riga di spiegazione. */
function Casella({ etichetta, valore, dettaglio, tono = '' }: { etichetta: string; valore: ReactNode; dettaglio?: ReactNode; tono?: string }) {
  return (
    <div className="min-w-0 flex-[1_1_9.5rem] px-4 py-3">
      <span className="block font-ui text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-gray-500">{etichetta}</span>
      <span className={`cifre block font-display text-[1.35rem] font-medium leading-tight ${tono || 'text-testo-forte'}`}>{valore}</span>
      {dettaglio && <span className="block text-xs text-gray-500">{dettaglio}</span>}
    </div>
  );
}

/** Testo dei giorni alla fine: "mancano 12 giorni", "finito da 3 giorni", "oggi"; con il tono rosso se è scaduto ma ancora attivo. */
function giorniAllaFine(p: SchedaIndicatori['progetto'], oggi: string): { valore: string; dettaglio: string; tono: string } {
  if (!p.dataFine) return { valore: '—', dettaglio: 'nessuna data di fine', tono: '' };
  const mancano = giorniFra(oggi, p.dataFine);
  const fine = `fine il ${formattaData(p.dataFine)}`;
  if (mancano > 0) return { valore: `${mancano} gg`, dettaglio: `mancano · ${fine}`, tono: mancano <= 14 && p.stato === 'ATTIVO' ? 'text-[#8a5a00]' : '' };
  if (mancano === 0) return { valore: 'oggi', dettaglio: fine, tono: 'text-[#8a5a00]' };
  // Scaduto: rosso solo se il progetto è ancora aperto (un progetto chiuso dopo la fine è normale).
  return { valore: `+${-mancano} gg`, dettaglio: `oltre la fine · ${fine}`, tono: p.stato === 'CHIUSO' ? '' : 'text-[#8e2a1f]' };
}

export function IndicatoriProgetto({ progettoId, aggiorna }: { progettoId: number; aggiorna?: unknown }) {
  const { dati, errore, ricarica } = usaDati<SchedaIndicatori>(`/api/costi-progetti/${progettoId}/scheda`);
  // Dopo un salvataggio nella pagina (dati del progetto, assegnati) i numeri si rileggono.
  // Il primo giro non serve: usaDati ha appena caricato.
  useEffect(() => {
    if (aggiorna !== undefined) ricarica();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aggiorna]);

  // Errore: niente striscia (i riquadri sotto mostrano già i loro errori); in caricamento uno spazio della stessa altezza.
  if (errore) return null;
  if (!dati) return <div className="scheda mb-4 h-[4.6rem] animate-pulse bg-ghiaccio/60" aria-hidden />;

  const oggi = oggiIso();
  const { manodopera: m, preventivo: pr, costi, avanzamento: av, progetto: p } = dati;
  const attivi = dati.assegnati.filter((a) => a.stato === 'ATTIVO');
  const capisquadra = dati.assegnati.filter((a) => a.caposquadra).length;
  const tempo = tempoTrascorso(p.dataInizio, p.dataFine, oggi);
  const fine = giorniAllaFine(p, oggi);
  // In ritardo: il tempo passato supera di oltre 10 punti l'avanzamento dichiarato (solo progetti aperti).
  const inRitardo = av != null && tempo != null && p.stato !== 'CHIUSO' && tempo - av.percentuale > 10;

  return (
    <section aria-label="Indicatori del progetto" className="scheda mb-4 flex flex-wrap divide-gray-100 sm:divide-x">
      <Casella
        etichetta="Ore registrate"
        valore={`${formattaOre(m.minuti)} h`}
        dettaglio={pr.ore != null ? `su ${pr.ore.toLocaleString('it-IT')} h preventivate (${pct(pr.percentualeOre)})` : 'nessun preventivo di ore'}
        tono={tonoConsumo(pr.percentualeOre)}
      />
      <Casella
        etichetta="Manodopera lorda"
        valore={formattaEuro(costi.manodoperaLordoCent)}
        dettaglio={pr.manodoperaCent != null ? `${pct(pr.percentualeCosto)} di ${formattaEuro(pr.manodoperaCent)}` : m.senzaCosto > 0 ? 'parziale: ore senza paga' : 'nessun preventivo'}
        tono={tonoConsumo(pr.percentualeCosto)}
      />
      <Casella
        etichetta="Costo totale"
        valore={formattaEuro(costi.totaleCent)}
        dettaglio={`note spese ${formattaEuro(costi.noteSpeseCent)}${dati.noteSpese.inAttesaCent > 0 ? ` · ${formattaEuro(dati.noteSpese.inAttesaCent)} in attesa` : ''}`}
      />
      <Casella
        etichetta="Dipendenti"
        valore={attivi.length}
        dettaglio={[capisquadra ? `${capisquadra} caposquadra` : null, dati.assegnati.length > attivi.length ? `${dati.assegnati.length - attivi.length} cessati` : null].filter(Boolean).join(' · ') || 'assegnati'}
      />
      <Casella
        etichetta="Avanzamento"
        valore={av ? `${av.percentuale}%` : '—'}
        dettaglio={
          av
            ? `al ${formattaData(av.data)}${tempo != null ? ` · tempo ${tempo}%` : ''}${inRitardo ? ' · indietro' : ''}`
            : tempo != null
              ? `non dichiarato · tempo ${tempo}%`
              : 'non dichiarato'
        }
        tono={inRitardo ? 'text-[#8e2a1f]' : ''}
      />
      <Casella etichetta="Alla fine" valore={fine.valore} dettaglio={fine.dettaglio} tono={fine.tono} />
    </section>
  );
}
