// "><(((º> sabusabu <º)))><"
/**
 * Finestra «Convalida di HR» per malattia e infortunio (12/12/2026 sera, richiesta «nei dipendenti malattie e
 * infortuni devono poter essere inseriti dal timesheet ma alla chiusura chiedi la convalida con la password del hr che
 * sta lavorando in quel momento», risposte 1c e 2a).
 *
 * Quando il server risponde 428 a «Salva le ore» della griglia (TimesheetDipendente.tsx) o alla conferma dell'import
 * (ImportTimesheet.tsx), arriva `conferma` (ConfermaSanitarie in comune/timesheet.ts): i giorni di malattia e
 * infortunio che cambiano e i periodi nuovi. Qui si mostrano, si chiede la password di chi è collegato e, per ogni
 * periodo nuovo, il protocollo del certificato (facoltativo, solo lettere, numeri, / e -: niente dati sanitari).
 * `onConferma` rimanda la richiesta con password e protocolli; se la password è sbagliata (400, campo passwordHr)
 * l'errore resta sotto il campo e la finestra resta aperta.
 */
import { useState } from 'react';
import { schemaProtocollo } from '../../comune/assenze';
import { formattaData } from '../../comune/date';
import type { ConfermaSanitarie } from '../../comune/timesheet';
import { ErroreApi } from '../api';
import { Avviso, Campo, classiInput, Modale, Pulsante } from './ui';

const NOME: Record<string, string> = { MALATTIA: 'Malattia', INFORTUNIO: 'Infortunio' };

/** Giorni in testo breve, in ordine: «03/12, 04/12». */
const giorni = (date: string[]) => [...date].sort().map((d) => formattaData(d).slice(0, 5)).join(', ');

export function ConvalidaHr({
  conferma,
  chi,
  onConferma,
  onAnnulla,
}: {
  /** Cosa convalidare; null = finestra chiusa. */
  conferma: ConfermaSanitarie | null;
  /** Di chi sono le assenze (nome del dipendente), per il testo in testa. */
  chi: string;
  onConferma: (password: string, protocolli: Record<string, string>) => Promise<void>;
  onAnnulla: () => void;
}) {
  const [password, setPassword] = useState('');
  const [protocolli, setProtocolli] = useState<Record<string, string>>({});
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string | null>(null);
  const [lavoro, setLavoro] = useState(false);

  const chiudi = () => {
    setPassword('');
    setProtocolli({});
    setErrori({});
    setErrore(null);
    onAnnulla();
  };

  const invia = async () => {
    // protocolli controllati qui con la stessa regola del server (comune/assenze.ts#schemaProtocollo)
    const nuoviErrori: Record<string, string> = {};
    const scritti: Record<string, string> = {};
    for (const [chiave, testo] of Object.entries(protocolli)) {
      const letto = schemaProtocollo.safeParse(testo);
      if (!letto.success) nuoviErrori[chiave] = letto.error.issues[0].message;
      else if (letto.data) scritti[chiave] = letto.data;
    }
    if (!password) nuoviErrori.passwordHr = 'Scrivi la tua password';
    setErrori(nuoviErrori);
    setErrore(null);
    if (Object.keys(nuoviErrori).length) return;
    setLavoro(true);
    try {
      await onConferma(password, scritti);
      setPassword('');
      setProtocolli({});
    } catch (e) {
      if (e instanceof ErroreApi && e.campi.passwordHr) setErrori({ passwordHr: e.campi.passwordHr });
      else setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setLavoro(false);
    }
  };

  if (!conferma) return null;
  // giorni tolti (da malattia o infortunio a niente), per voce: non hanno protocollo da chiedere
  const tolti = (['MALATTIA', 'INFORTUNIO'] as const)
    .map((voce) => ({ voce, date: conferma.cambi.filter((c) => c.voce === voce && c.dopo === 0).map((c) => c.data) }))
    .filter((x) => x.date.length);

  return (
    <Modale titolo="Convalida di HR: malattia e infortunio" aperta onChiudi={chiudi} larghezza="max-w-xl">
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!lavoro) void invia();
        }}
      >
        <p>
          Stai cambiando malattia o infortunio di <b>{chi}</b>. Diventano assenze approvate solo con la <b>tua</b> password, quella con cui sei entrato in
          Copilota: resta nel registro attività che li hai convalidati tu.
        </p>
        {conferma.periodi.length > 0 && (
          <div>
            <p className="mb-1 font-semibold text-testo-forte">Periodi nuovi</p>
            <ul className="space-y-2">
              {conferma.periodi.map((p) => (
                <li key={p.chiave} className="rounded border border-gray-200 px-3 py-2">
                  <span className="font-medium">
                    {NOME[p.tipo]}: {formattaData(p.dataInizio)}
                    {p.dataFine !== p.dataInizio ? ` → ${formattaData(p.dataFine)}` : ''}
                  </span>
                  <Campo
                    className="mt-1.5"
                    etichetta="Protocollo del certificato (facoltativo)"
                    errore={errori[p.chiave]}
                    aiuto="Solo il numero: niente diagnosi né informazioni sanitarie. Si può aggiungere anche dopo, nella pagina Assenze"
                  >
                    <input
                      className={classiInput(errori[p.chiave])}
                      value={protocolli[p.chiave] ?? ''}
                      onChange={(e) => setProtocolli((x) => ({ ...x, [p.chiave]: e.target.value }))}
                      maxLength={40}
                    />
                  </Campo>
                </li>
              ))}
            </ul>
          </div>
        )}
        {tolti.map((x) => (
          <p key={x.voce}>
            <b>{NOME[x.voce]} tolta</b> nei giorni {giorni(x.date)}.
          </p>
        ))}
        {conferma.periodi.length === 0 && tolti.length === 0 && <p>Cambiano dei giorni di malattia o infortunio già registrati.</p>}
        {errore && <Avviso tipo="errore">{errore}</Avviso>}
        <Campo etichetta="La tua password (convalida di HR)" obbligatorio errore={errori.passwordHr}>
          <input type="password" autoComplete="current-password" className={classiInput(errori.passwordHr)} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </Campo>
        <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
          <Pulsante type="button" onClick={chiudi}>
            Annulla
          </Pulsante>
          <Pulsante type="submit" variante="primario" disabled={lavoro || !password}>
            {lavoro ? 'Convalida…' : 'Convalida e salva'}
          </Pulsante>
        </div>
      </form>
    </Modale>
  );
}
