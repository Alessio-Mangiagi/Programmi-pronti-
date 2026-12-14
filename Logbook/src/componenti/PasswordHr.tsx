// "><(((º> sabusabu <º)))><"
/**
 * Finestra «Convalida di HR» con la sola password (14/12/2026, controllo di sicurezza, risposta 1b: «password anche
 * lì», cioè anche nella pagina Assenze e nell'import massivo).
 *
 * Malattia e infortunio approvati si salvano solo se chi è collegato riscrive la SUA password: lo controlla il server
 * (server/auth/convalida.ts), che senza password risponde 428 `{serveConvalida:true}`. Chi usa questa finestra:
 * - pagina dell'assenza (pagine/SchedaAssenza.tsx): registra già approvata, approva, modifica, rifiuta, elimina;
 * - «Approva» veloce nell'elenco «Da approvare» e nella Dashboard HR (DecisioneRapida.tsx);
 * - import massivo (ImportMassivo.tsx): «Salva» e «Salva tutto il documento» con righe di malattia o infortunio.
 * Per il timesheet c'è la sorella ConvalidaHr.tsx, che chiede anche il protocollo dei periodi nuovi; per chiudere e
 * riaprire un mese la finestra è dentro ChiusuraMese.tsx.
 *
 * `onConferma` rimanda la richiesta con la password. Se è sbagliata (400, campo `passwordHr`) l'errore resta sotto il
 * campo e la finestra resta aperta; ogni altro errore (es. troppi tentativi, mese chiuso nel frattempo) compare in
 * testa alla finestra. La password vive solo qui: si azzera a ogni chiusura.
 */
import { useState, type ReactNode } from 'react';
import { ErroreApi } from '../api';
import { Avviso, Campo, classiInput, Modale, Pulsante } from './ui';

export function PasswordHr({
  aperta,
  titolo = 'Convalida di HR: malattia e infortunio',
  children,
  testoConferma = 'Convalida e salva',
  onConferma,
  onAnnulla,
}: {
  aperta: boolean;
  titolo?: string;
  /** Cosa si sta convalidando, in chiaro (es. «Malattia di Rossi Mario dal 03/12 al 05/12: approvazione»). */
  children: ReactNode;
  /** Testo del pulsante che conferma. */
  testoConferma?: string;
  /** Rimanda la richiesta con la password; deve sollevare l'errore del server se non riesce. */
  onConferma: (password: string) => Promise<void>;
  onAnnulla: () => void;
}) {
  const [password, setPassword] = useState('');
  const [errorePassword, setErrorePassword] = useState<string | undefined>();
  const [errore, setErrore] = useState<string | null>(null);
  const [lavoro, setLavoro] = useState(false);

  const azzera = () => {
    setPassword('');
    setErrorePassword(undefined);
    setErrore(null);
  };
  const chiudi = () => {
    azzera();
    onAnnulla();
  };

  const invia = async () => {
    if (!password) {
      setErrorePassword('Scrivi la tua password');
      return;
    }
    setErrorePassword(undefined);
    setErrore(null);
    setLavoro(true);
    try {
      await onConferma(password);
      azzera();
    } catch (e) {
      if (e instanceof ErroreApi && e.campi.passwordHr) setErrorePassword(e.campi.passwordHr);
      else setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setLavoro(false);
    }
  };

  return (
    <Modale titolo={titolo} aperta={aperta} onChiudi={chiudi}>
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          // la finestra sta dentro altri moduli (pagina dell'assenza): l'invio non deve arrivare a quelli
          e.stopPropagation();
          if (!lavoro) void invia();
        }}
      >
        <div>{children}</div>
        <p className="text-gray-600">
          Malattia e infortunio diventano assenze approvate solo con la <b>tua</b> password, quella con cui sei entrato in Copilota: resta nel registro attività che li hai
          convalidati tu.
        </p>
        {errore && <Avviso tipo="errore">{errore}</Avviso>}
        <Campo etichetta="La tua password (convalida di HR)" obbligatorio errore={errorePassword}>
          <input type="password" autoComplete="current-password" className={classiInput(errorePassword)} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </Campo>
        <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
          <Pulsante type="button" onClick={chiudi}>
            Annulla
          </Pulsante>
          <Pulsante type="submit" variante="primario" disabled={lavoro || !password}>
            {lavoro ? 'Convalida…' : testoConferma}
          </Pulsante>
        </div>
      </form>
    </Modale>
  );
}
