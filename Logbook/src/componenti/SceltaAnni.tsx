// "><(((º> sabusabu <º)))><"
/**
 * Selettore degli anni del «Riepilogo per anno» nei timesheet del dipendente e del progetto (14/12/2026, richiesta
 * «sul riepilogo per anno devo poter vedere anche gli anni passati segnati come 0 e poter decidere quali anni
 * vedere, quindi crea un selettore»; risposte 1a anni dal 2020, 2a un pulsante per anno, 4a solo a schermo: l'Excel
 * ha sempre tutti gli anni; 3a non data, applicata la proposta: all'apertura gli anni con dati, scelta ricordata).
 *
 * Il server manda tutti gli anni dal 2020 a oggi (comune/timesheet.ts#costruisciAnni, gli anni senza dati a 0);
 * qui si sceglie quali colonne vedere e la tabella si rifà con scegliPeriodi / scegliPeriodiProgetto.
 *
 * La scelta è ricordata nel browser, per scheda (chiave «logbook.riepilogoAnni.<dipendente|progetto>.<id>»), come
 * differenza rispetto agli anni con dati: `mostrati` = anni senza dati accesi a mano, `nascosti` = anni con dati
 * spenti a mano. Così un anno che riceve dati dopo (es. l'anno nuovo) compare da solo, senza toccare la scelta.
 */
import { useState } from 'react';

type Preferenza = { mostrati: string[]; nascosti: string[] };
const VUOTA: Preferenza = { mostrati: [], nascosti: [] };

/** Preferenza salvata nel browser; vuota se non c'è, se è rovinata o se il browser non dà l'accesso all'archivio. */
function leggi(nome: string): Preferenza {
  try {
    const p = JSON.parse(localStorage.getItem(nome) ?? 'null') as Partial<Preferenza> | null;
    const elenco = (x: unknown) => (Array.isArray(x) ? x.filter((a): a is string => typeof a === 'string') : []);
    return p ? { mostrati: elenco(p.mostrati), nascosti: elenco(p.nascosti) } : VUOTA;
  } catch {
    return VUOTA;
  }
}

/**
 * Anni da vedere nel riepilogo per anno. `anni` = tutte le colonne del server, in ordine; `conDati` = quelle con
 * dati (senza dati in nessun anno vale l'anno più recente, per non partire da una tabella vuota). Restituisce gli
 * anni visti (in ordine) e le azioni dei pulsanti.
 */
export function useAnniScelti(chiave: string, anni: readonly string[], conDati: readonly string[]) {
  const nome = `logbook.riepilogoAnni.${chiave}`;
  const [pref, setPref] = useState<Preferenza>(() => leggi(nome));
  // Altra scheda nello stesso componente (es. si passa a un altro dipendente): si rilegge la sua preferenza.
  const [nomeLetto, setNomeLetto] = useState(nome);
  if (nomeLetto !== nome) {
    setNomeLetto(nome);
    setPref(leggi(nome));
  }
  const base = conDati.length ? conDati : anni.slice(-1);
  const visti = anni.filter((a) => (base.includes(a) || pref.mostrati.includes(a)) && !pref.nascosti.includes(a));
  const salva = (p: Preferenza) => {
    setPref(p);
    try {
      // tornati agli anni con dati: niente da ricordare
      if (!p.mostrati.length && !p.nascosti.length) localStorage.removeItem(nome);
      else localStorage.setItem(nome, JSON.stringify(p));
    } catch {
      /* archivio del browser non disponibile: la scelta vale finché la pagina resta aperta */
    }
  };
  return {
    visti,
    /** Accende o spegne un anno. */
    cambia: (anno: string) => {
      const mostrati = pref.mostrati.filter((a) => a !== anno);
      const nascosti = pref.nascosti.filter((a) => a !== anno);
      if (visti.includes(anno)) {
        if (base.includes(anno)) nascosti.push(anno);
      } else if (!base.includes(anno)) mostrati.push(anno);
      salva({ mostrati, nascosti });
    },
    /** Tutti gli anni dal 2020. */
    tutti: () => salva({ mostrati: anni.filter((a) => !base.includes(a)), nascosti: [] }),
    /** Solo gli anni con dati (la vista di partenza). */
    soloConDati: () => salva(VUOTA),
  };
}

/**
 * Riga di pulsanti, uno per anno (acceso = colonna visibile), più «Tutti» e «Solo anni con dati». Un anno senza dati
 * ha il numero in corsivo e lo dice passando col mouse: la sua colonna segna 0.
 */
export function SceltaAnni({
  anni,
  conDati,
  scelta,
}: {
  anni: readonly string[];
  conDati: readonly string[];
  scelta: ReturnType<typeof useAnniScelti>;
}) {
  return (
    <div className="mb-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Anni da vedere nel riepilogo per anno">
        <span className="mr-0.5 text-xs text-gray-500">Anni:</span>
        {anni.map((a) => {
          const acceso = scelta.visti.includes(a);
          const vuoto = !conDati.includes(a);
          return (
            <button
              key={a}
              type="button"
              aria-pressed={acceso}
              title={`${acceso ? 'Nascondi' : 'Mostra'} il ${a}${vuoto ? ' (nessun dato: segna 0)' : ''}`}
              onClick={() => scelta.cambia(a)}
              className={`cifre rounded border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                acceso ? 'border-marchio bg-marchio text-white' : 'border-gray-300 bg-white text-gray-600 hover:bg-ghiaccio'
              } ${vuoto ? 'italic' : ''}`}
            >
              {a}
            </button>
          );
        })}
        <span className="mx-1 text-gray-300" aria-hidden>
          |
        </span>
        <button type="button" className="text-xs font-medium text-marchio hover:underline" onClick={scelta.tutti}>
          Tutti
        </button>
        <button type="button" className="text-xs font-medium text-marchio hover:underline" onClick={scelta.soloConDati}>
          Solo anni con dati
        </button>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Clic su un anno per mostrarlo o nasconderlo (in corsivo gli anni senza dati, che segnano 0). Totale e progressivo
        sono sugli anni mostrati. La scelta resta su questo computer.
      </p>
    </div>
  );
}
