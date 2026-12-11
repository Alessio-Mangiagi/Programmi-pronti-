// "><(((º> sabusabu <º)))><"
/**
 * Hook per caricare dati da una GET con stati di caricamento ed errore, e ricaricarli
 * dopo un salvataggio. Evita di ripetere lo stesso useEffect in ogni pagina.
 * Se `percorso` è null non carica nulla (es. filtri non ancora pronti).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export function usaDati<T>(percorso: string | null) {
  const [dati, setDati] = useState<T | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [caricamento, setCaricamento] = useState(percorso !== null);

  const ricarica = useCallback(async () => {
    if (percorso === null) return;
    setCaricamento(true);
    setErrore(null);
    try {
      setDati(await api.get<T>(percorso));
    } catch (e) {
      setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setCaricamento(false);
    }
  }, [percorso]);

  useEffect(() => {
    ricarica();
  }, [ricarica]);

  return { dati, errore, caricamento, ricarica, setDati };
}

/**
 * Aggiornamento automatico (11/12/2026, proposte di interfaccia, miglioria 12): richiama
 * `ricarica` quando si torna su Copilota (scheda del browser di nuovo visibile o finestra di
 * nuovo in primo piano, es. il telefono riaperto in cantiere) e, mentre la pagina è visibile,
 * ogni `ogniMs`. Così la Dashboard non chiede di premere "Aggiorna".
 *
 * `minimoMs` evita raffiche: fra due aggiornamenti automatici passa almeno quel tempo (focus e
 * visibilità arrivano spesso insieme). A pagina nascosta non si chiama il server.
 * I dati già a schermo restano mentre arrivano i nuovi (usaDati non li azzera), quindi niente
 * sfarfallio.
 */
export function usaAggiornamentoAutomatico(ricarica: () => void, { ogniMs = 5 * 60_000, minimoMs = 30_000 } = {}) {
  const ultimo = useRef(Date.now());
  // Sempre l'ultima `ricarica`, senza rifare gli ascoltatori a ogni render.
  const funzione = useRef(ricarica);
  funzione.current = ricarica;

  useEffect(() => {
    const forse = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ultimo.current < minimoMs) return;
      ultimo.current = Date.now();
      funzione.current();
    };
    document.addEventListener('visibilitychange', forse);
    window.addEventListener('focus', forse);
    const orologio = window.setInterval(forse, ogniMs);
    return () => {
      document.removeEventListener('visibilitychange', forse);
      window.removeEventListener('focus', forse);
      window.clearInterval(orologio);
    };
  }, [ogniMs, minimoMs]);
}
