// "><(((º> sabusabu <º)))><"
/**
 * Stampa della schermata (12/12/2026, risposta 1c: «stampare tutte le schermate» oltre alla stampa riassuntiva di
 * Esporta). Il pulsante «Stampa» sta nell'intestazione comune (Layout.tsx), quindi c'è in ogni pagina senza toccarle
 * una per una.
 *
 * Come funziona: prima di window.print() mette la classe `stampa-schermata` su <html>; le regole di stampa in
 * src/index.css legate a quella classe tolgono lo scorrimento orizzontale delle tabelle, rimpiccioliscono le griglie
 * larghe (timesheet di un mese intero) e ripetono le intestazioni delle tabelle su ogni foglio. La classe si toglie a
 * stampa finita (evento afterprint), così le stampe dedicate che già esistono (Riepiloghi, estratti mensili, scheda del
 * progetto) e il Ctrl+P del browser restano come prima.
 *
 * In cima al foglio va la riga `RigaStampa`: programma, pagina, data e ora di stampa e chi ha stampato, perché un foglio
 * staccato dallo schermo si capisca da solo.
 */
import { useEffect, useState } from 'react';
import { Icona } from './icone';

const CLASSE = 'stampa-schermata';

/** Pulsante dell'intestazione: sul telefono solo l'icona, da 640px anche la scritta. */
export function PulsanteStampa() {
  const stampa = () => {
    const html = document.documentElement;
    html.classList.add(CLASSE);
    const togli = () => {
      html.classList.remove(CLASSE);
      window.removeEventListener('afterprint', togli);
    };
    window.addEventListener('afterprint', togli);
    window.print();
  };
  return (
    <button type="button" className="inline-flex shrink-0 items-center gap-1.5 rounded p-1.5 text-marchio transition-colors hover:text-marchio-hover" onClick={stampa} aria-label="Stampa questa schermata" title="Stampa questa schermata">
      <Icona nome="stampa" dimensione={16} />
      <span className="hidden sm:inline">Stampa</span>
    </button>
  );
}

/**
 * Riga che si vede solo sul foglio stampato (classe `solo-stampa`, src/index.css): «Copilota · <titolo della pagina> ·
 * stampata il 12/12/2026 alle 16:50 da …». Data e ora si aggiornano all'evento beforeprint, quindi anche col Ctrl+P.
 */
export function RigaStampa({ utente }: { utente?: string }) {
  const [adesso, setAdesso] = useState(() => new Date());
  const [titolo, setTitolo] = useState('');
  useEffect(() => {
    const prima = () => {
      setAdesso(new Date());
      // Titolo della pagina: il primo h1 del contenuto (IntestazionePagina), altrimenti niente.
      setTitolo(document.querySelector('main h1')?.textContent?.trim() ?? '');
    };
    window.addEventListener('beforeprint', prima);
    return () => window.removeEventListener('beforeprint', prima);
  }, []);
  const data = adesso.toLocaleDateString('it-IT');
  const ora = adesso.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="solo-stampa mb-2 border-b border-gray-300 pb-1 text-[8pt] text-gray-600">
      <b className="text-marchio">Copilota</b>
      {titolo && ` · ${titolo}`} · stampata il {data} alle {ora}
      {utente && ` da ${utente}`}
    </div>
  );
}
