// "><(((º> sabusabu <º)))><"
/**
 * Approva / Rifiuta una richiesta di assenza senza aprirne la pagina (11/12/2026, miglioria 1
 * delle proposte di interfaccia: «oggi bisogna aprire ogni richiesta per deciderla»).
 *
 * Si usa nella scheda "Da approvare" di Assenze e nel riquadro "Richieste da approvare" della
 * Dashboard HR. Chiama la stessa API della pagina dell'assenza, POST /api/assenze/:id/decisione
 * (server/rotte/assenze.ts): quindi valgono gli stessi controlli (mese chiuso, sovrapposizioni,
 * ore già registrate nel periodo) e parte la stessa email di esito al dipendente.
 *
 * "Approva" decide subito; "Rifiuta" apre una piccola finestra che chiede il motivo, obbligatorio
 * come nella pagina dell'assenza (il dipendente lo legge). Se il server rifiuta, il messaggio
 * compare sotto i pulsanti. I clic non arrivano alla riga che li contiene (stopPropagation):
 * altrimenti la tabella aprirebbe anche la pagina dell'assenza.
 *
 * Dal 14/12/2026 approvare una malattia o un infortunio chiede la convalida di HR: il server risponde 428 e qui si
 * apre la finestra della password (PasswordHr.tsx), che rimanda l'approvazione con `password` nel corpo.
 */
import { useState, type MouseEvent } from 'react';
import { api, ErroreApi } from '../api';
import { PasswordHr } from './PasswordHr';
import { Campo, classiInput, Modale, Pulsante } from './ui';

export function DecisioneRapida({ id, descrizione, onFatto }: { id: number; descrizione: string; onFatto: (esito: 'APPROVATA' | 'RIFIUTATA') => void }) {
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [rifiuto, setRifiuto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [erroreMotivo, setErroreMotivo] = useState<string | undefined>();
  // true = il server ha chiesto la password di HR per approvare (malattia o infortunio)
  const [convalida, setConvalida] = useState(false);

  const decidi = async (stato: 'APPROVATA' | 'RIFIUTATA', noteHr?: string) => {
    setInvio(true);
    setErrore(null);
    try {
      await api.post(`/api/assenze/${id}/decisione`, { stato, ...(noteHr ? { noteHr } : {}) });
      setRifiuto(false);
      onFatto(stato);
    } catch (e) {
      // malattia o infortunio: serve la password di chi approva (finestra PasswordHr)
      if (e instanceof ErroreApi && e.stato === 428) {
        setConvalida(true);
        return;
      }
      const testo = e instanceof ErroreApi || e instanceof Error ? e.message : String(e);
      // Nella finestra del rifiuto l'errore resta lì dentro; altrimenti sotto i pulsanti.
      if (stato === 'RIFIUTATA') setErroreMotivo(testo);
      else setErrore(testo);
    } finally {
      setInvio(false);
    }
  };

  const ferma = (e: MouseEvent) => e.stopPropagation();

  return (
    <div className="flex flex-col items-start gap-1" onClick={ferma}>
      <div className="flex flex-wrap gap-1.5">
        <Pulsante variante="primario" className="px-2.5 py-1 text-[0.72rem]" disabled={invio} onClick={() => decidi('APPROVATA')} aria-label={`Approva: ${descrizione}`}>
          Approva
        </Pulsante>
        <Pulsante
          variante="pericolo"
          className="px-2.5 py-1 text-[0.72rem]"
          disabled={invio}
          onClick={() => {
            setMotivo('');
            setErroreMotivo(undefined);
            setRifiuto(true);
          }}
          aria-label={`Rifiuta: ${descrizione}`}
        >
          Rifiuta
        </Pulsante>
      </div>
      {errore && <span role="alert" className="max-w-72 text-xs text-errore">{errore}</span>}
      <Modale titolo="Rifiuta la richiesta" aperta={rifiuto} onChiudi={() => setRifiuto(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!motivo.trim()) {
              setErroreMotivo('Indica il motivo del rifiuto: il dipendente lo leggerà');
              return;
            }
            decidi('RIFIUTATA', motivo.trim());
          }}
        >
          <p className="text-sm text-gray-700">{descrizione}</p>
          <Campo etichetta="Motivo del rifiuto" obbligatorio errore={erroreMotivo} aiuto="Il dipendente lo legge nella sua richiesta e nell'email di esito">
            <textarea rows={3} maxLength={500} autoFocus className={classiInput(erroreMotivo)} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </Campo>
          <div className="flex justify-end gap-2">
            <Pulsante onClick={() => setRifiuto(false)}>Annulla</Pulsante>
            <Pulsante type="submit" variante="pericolo" disabled={invio}>
              {invio ? 'Invio…' : 'Rifiuta'}
            </Pulsante>
          </div>
        </form>
      </Modale>
      <PasswordHr
        aperta={convalida}
        testoConferma="Convalida e approva"
        onAnnulla={() => setConvalida(false)}
        onConferma={async (password) => {
          // gli errori (password sbagliata, mese chiuso…) restano nella finestra: li mostra PasswordHr
          await api.post(`/api/assenze/${id}/decisione`, { stato: 'APPROVATA', password });
          setConvalida(false);
          onFatto('APPROVATA');
        }}
      >
        <b>{descrizione}: approvazione.</b>
      </PasswordHr>
    </div>
  );
}
