// "><(((º> sabusabu <º)))><"
/**
 * Andamento del mese per gli elenchi (11/12/2026, proposte di interfaccia 3 e 4, solo HR).
 *
 * Gli elenchi dei progetti e dei dipendenti mostrano le ore del mese, l'avanzamento e chi è
 * indietro. Quei numeri li calcola già GET /api/dashboard (ore lavorate e attese per dipendente,
 * ore del mese per progetto, avanzamento dichiarato dei progetti aperti): qui si leggono da lì,
 * senza rotte nuove sul server, e si trasformano in mappe per id. I tipi descrivono solo i campi
 * usati (la risposta completa è in server/rotte/dashboard.ts).
 */
import { useMemo } from 'react';
import { usaDati } from './usaDati';

type RispostaDashboard = {
  oggi: string;
  mese: { da: string; a: string };
  perDipendente: { id: number; minutiLavorati: number; minutiAttesi: number; giorniSenzaOre: string[] }[];
  perProgetto: { id: number; minuti: number }[];
  avanzamentoProgetti: { id: number; punti: { data: string; percentuale: number }[] }[];
  attestatiDaRinnovare: { dipendenteId: number; stato: 'SCADUTO' | 'IN_SCADENZA' | string; titolo: string; dataScadenza: string }[];
};

export type AndamentoDipendente = {
  minutiLavorati: number;
  minutiAttesi: number;
  giorniSenzaOre: number;
  /** Attestati scaduti e in scadenza nei prossimi 30 giorni. */
  attestatiScaduti: number;
  attestatiInScadenza: number;
};

export type AndamentoProgetto = {
  minutiMese: number;
  /** Ultima percentuale dichiarata (solo progetti aperti: la Dashboard non legge i chiusi). */
  avanzamento: { percentuale: number; data: string } | null;
};

/**
 * Andamento del mese corrente; `attivo` false (es. dipendente) non chiama il server.
 * Restituisce le mappe per id e `oggi` (la data del server, la stessa della Dashboard).
 */
export function usaAndamento(attivo: boolean) {
  const { dati } = usaDati<RispostaDashboard>(attivo ? '/api/dashboard' : null);
  return useMemo(() => {
    if (!dati) return null;
    const dipendenti = new Map<number, AndamentoDipendente>();
    for (const d of dati.perDipendente) {
      dipendenti.set(d.id, { minutiLavorati: d.minutiLavorati, minutiAttesi: d.minutiAttesi, giorniSenzaOre: d.giorniSenzaOre.length, attestatiScaduti: 0, attestatiInScadenza: 0 });
    }
    for (const a of dati.attestatiDaRinnovare) {
      const d = dipendenti.get(a.dipendenteId);
      if (!d) continue;
      if (a.stato === 'SCADUTO') d.attestatiScaduti++;
      else d.attestatiInScadenza++;
    }
    const progetti = new Map<number, AndamentoProgetto>();
    for (const p of dati.perProgetto) progetti.set(p.id, { minutiMese: p.minuti, avanzamento: null });
    for (const p of dati.avanzamentoProgetti) {
      const ultimo = p.punti.at(-1);
      if (!ultimo) continue;
      const voce = progetti.get(p.id) ?? { minutiMese: 0, avanzamento: null };
      voce.avanzamento = ultimo;
      progetti.set(p.id, voce);
    }
    return { oggi: dati.oggi, mese: dati.mese, dipendenti, progetti };
  }, [dati]);
}

/**
 * Stato delle ore del mese di un dipendente: lavorate rispetto alle attese, con le stesse soglie
 * della Dashboard (pagine/Dashboard.tsx, statoDi): in linea dal 95%, indietro dal 75%, sotto molto
 * indietro; senza ore attese (es. assunto oggi) nessuno stato.
 */
export function statoOre(lavorati: number, attesi: number): { percentuale: number | null; stato: 'in-linea' | 'indietro' | 'molto-indietro' | 'nessuna-attesa' } {
  if (!attesi) return { percentuale: null, stato: 'nessuna-attesa' };
  const percentuale = Math.round((lavorati / attesi) * 100);
  return { percentuale, stato: percentuale >= 95 ? 'in-linea' : percentuale >= 75 ? 'indietro' : 'molto-indietro' };
}
