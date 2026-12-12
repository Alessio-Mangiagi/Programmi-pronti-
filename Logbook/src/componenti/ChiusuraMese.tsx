// "><(((º> sabusabu <º)))><"
/**
 * Chiusura del mese (Giorno 37, 26/11/2026), dentro "Estratti mensili" della pagina Esporta.
 *
 * Mostra lo stato del mese scelto negli estratti (aperto, oppure chiuso da chi e quando) e i
 * pulsanti di HR: "Chiudi mese" apre una finestra con quello che manca (richieste di assenza
 * ancora da decidere, che bloccano la chiusura, e giorni lavorativi senza ore, che sono solo
 * un avviso); "Riapri mese" toglie il blocco per fare una correzione.
 *
 * Un mese chiuso non si modifica più: ore, assenze e festività di quel mese sono rifiutate
 * dal server (server/servizi/mesi-chiusi.ts), così l'estratto dato al consulente paghe resta
 * uguale a quello in Copilota. API: /api/mesi-chiusi.
 *
 * Dal 12/12/2026 sera («alla chiusura chiedi la convalida con la password del hr che sta lavorando in quel momento»)
 * la finestra elenca malattie e infortuni del mese e chiede la password di chi chiude: il server la controlla
 * (server/auth/convalida.ts) e la chiusura resta nel registro attività con chi l'ha convalidata.
 */
import { useState } from 'react';
import { formattaData } from '../../comune/date';
import { api, ErroreApi } from '../api';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { Avviso, Campo, classiInput, Etichetta, Modale, Pulsante } from './ui';

export type MeseChiuso = { mese: string; chiusoIl: string; chiusoDa: string };
type Controllo = {
  nome: string;
  finito: boolean;
  chiuso: MeseChiuso | null;
  richiesteInAttesa: { id: number; dipendente: string; tipo: string; dataInizio: string; dataFine: string }[];
  giorniSenzaOre: { dipendenteId: number; dipendente: string; giorni: string[] }[];
  /** Malattie e infortuni approvati del mese: chi chiude li convalida con la password. */
  malattieInfortuni?: { id: number; dipendente: string; tipo: string; dataInizio: string; dataFine: string; protocollo: string | null }[];
};

const NOMI_TIPO: Record<string, string> = { FERIE: 'ferie', PERMESSO: 'permesso', MALATTIA: 'malattia', INFORTUNIO: 'infortunio' };

export function ChiusuraMese({ mese }: { mese: string }) {
  const valido = /^\d{4}-\d{2}$/.test(mese);
  const { dati, ricarica } = usaDati<Controllo>(valido ? `/api/mesi-chiusi/${mese}/controllo` : null);
  const [aperta, setAperta] = useState(false);
  // finestra della password per riaprire un mese chiuso (stessa convalida di HR della chiusura)
  const [riapertura, setRiapertura] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [lavoro, setLavoro] = useState(false);
  const [password, setPassword] = useState('');
  const [errorePassword, setErrorePassword] = useState<string | undefined>();

  if (!valido || !dati) return null;

  const esegui = async (azione: () => Promise<unknown>) => {
    setErrore(null);
    setErrorePassword(undefined);
    setLavoro(true);
    try {
      await azione();
      setAperta(false);
      setRiapertura(false);
      setPassword('');
      ricarica();
    } catch (e) {
      // password mancante (428) o sbagliata (400, campo passwordHr): l'errore va sotto il campo
      if (e instanceof ErroreApi && (e.stato === 428 || e.campi.passwordHr)) setErrorePassword(e.campi.passwordHr ?? 'Scrivi la tua password');
      else setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setLavoro(false);
    }
  };
  const riapri = () => {
    setErrore(null);
    setErrorePassword(undefined);
    setPassword('');
    setRiapertura(true);
  };
  const giorniScoperti = dati.giorniSenzaOre.reduce((s, r) => s + r.giorni.length, 0);

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 text-sm">
      <span className="font-medium text-gray-700">Chiusura di {dati.nome}:</span>
      {dati.chiuso ? (
        <>
          <Etichetta colore="verde">Chiuso</Etichetta>
          <span className="text-gray-600">
            il {formattaData(dati.chiuso.chiusoIl.slice(0, 10))} da {dati.chiuso.chiusoDa}: ore e assenze non si modificano più
          </span>
          <span className="flex-1" />
          <Pulsante onClick={riapri} disabled={lavoro}>
            Riapri mese
          </Pulsante>
        </>
      ) : (
        <>
          <Etichetta colore="grigio">Aperto</Etichetta>
          <span className="text-gray-600">{dati.finito ? 'ore e assenze si possono ancora modificare' : 'si potrà chiudere quando il mese è finito'}</span>
          <span className="flex-1" />
          <Pulsante variante="primario" onClick={() => { setErrore(null); setErrorePassword(undefined); setPassword(''); setAperta(true); }} disabled={!dati.finito}>
            <Icona nome="lucchetto" dimensione={16} /> Chiudi mese
          </Pulsante>
        </>
      )}
      {errore && !aperta && !riapertura && <Avviso tipo="errore" className="basis-full">{errore}</Avviso>}

      <Modale titolo={`Chiudere ${dati.nome}?`} aperta={aperta} onChiudi={() => setAperta(false)}>
        <div className="space-y-3 text-sm">
          <p>Dopo la chiusura ore, assenze e festività di {dati.nome} non si possono più modificare, finché il mese non viene riaperto.</p>
          {dati.richiesteInAttesa.length > 0 && (
            <Avviso tipo="errore">
              <b>Prima vanno decise {dati.richiesteInAttesa.length === 1 ? 'questa richiesta' : 'queste richieste'} di assenza:</b>
              <ul className="mt-1 list-disc pl-5">
                {dati.richiesteInAttesa.map((r) => (
                  <li key={r.id}>
                    {r.dipendente}: {NOMI_TIPO[r.tipo] ?? r.tipo}, {formattaData(r.dataInizio)}
                    {r.dataFine !== r.dataInizio ? ` → ${formattaData(r.dataFine)}` : ''}
                  </li>
                ))}
              </ul>
            </Avviso>
          )}
          {giorniScoperti > 0 ? (
            <Avviso tipo="info">
              <b>
                {giorniScoperti === 1 ? 'Un giorno lavorativo' : `${giorniScoperti} giorni lavorativi`} senza ore né assenza.
              </b>{' '}
              Si può chiudere lo stesso, se è giusto così.
              <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
                {dati.giorniSenzaOre.map((r) => (
                  <li key={r.dipendenteId}>
                    {r.dipendente}: {r.giorni.map((g) => formattaData(g).slice(0, 5)).join(', ')}
                  </li>
                ))}
              </ul>
            </Avviso>
          ) : (
            dati.richiesteInAttesa.length === 0 && <Avviso tipo="successo">Tutto in ordine: nessuna richiesta in attesa e nessun giorno lavorativo senza ore.</Avviso>
          )}
          {(dati.malattieInfortuni?.length ?? 0) > 0 && (
            <Avviso tipo="attenzione">
              <b>Malattie e infortuni del mese da convalidare:</b>
              <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
                {dati.malattieInfortuni!.map((r) => (
                  <li key={r.id}>
                    {r.dipendente}: {NOMI_TIPO[r.tipo] ?? r.tipo}, {formattaData(r.dataInizio)}
                    {r.dataFine !== r.dataInizio ? ` → ${formattaData(r.dataFine)}` : ''}
                    {r.protocollo ? ` · protocollo ${r.protocollo}` : ' · senza protocollo'}
                  </li>
                ))}
              </ul>
            </Avviso>
          )}
          {errore && <Avviso tipo="errore">{errore}</Avviso>}
          {/* Convalida di HR: la password di chi è collegato (non si salva, non va nel registro). */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!lavoro && dati.richiesteInAttesa.length === 0) void esegui(() => api.post('/api/mesi-chiusi', { mese, password }));
            }}
          >
            <Campo etichetta="La tua password (convalida di HR)" obbligatorio errore={errorePassword} aiuto="La stessa con cui sei entrato in Copilota: conferma che chiudi tu il mese">
              <input type="password" autoComplete="current-password" className={classiInput(errorePassword)} value={password} onChange={(e) => setPassword(e.target.value)} disabled={dati.richiesteInAttesa.length > 0} />
            </Campo>
            <div className="mt-3 flex justify-end gap-2 border-t border-gray-100 pt-3">
              <Pulsante type="button" onClick={() => setAperta(false)}>Annulla</Pulsante>
              <Pulsante type="submit" variante="primario" disabled={lavoro || dati.richiesteInAttesa.length > 0 || !password}>
                {lavoro ? 'Chiusura…' : 'Chiudi mese'}
              </Pulsante>
            </div>
          </form>
        </div>
      </Modale>

      {/* Riapertura: anche questa con la password di chi è collegato (il server risponde 428 senza, 400 se sbagliata). */}
      <Modale titolo={`Riaprire ${dati.nome}?`} aperta={riapertura} onChiudi={() => setRiapertura(false)}>
        <form
          className="space-y-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!lavoro) void esegui(() => api.delete(`/api/mesi-chiusi/${mese}`, { password }));
          }}
        >
          <p>Ore e assenze di {dati.nome} torneranno modificabili. Ricorda di richiuderlo dopo la correzione.</p>
          {errore && <Avviso tipo="errore">{errore}</Avviso>}
          <Campo etichetta="La tua password (convalida di HR)" obbligatorio errore={errorePassword} aiuto="La stessa con cui sei entrato in Copilota: conferma che riapri tu il mese">
            <input type="password" autoComplete="current-password" className={classiInput(errorePassword)} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </Campo>
          <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
            <Pulsante type="button" onClick={() => setRiapertura(false)}>Annulla</Pulsante>
            <Pulsante type="submit" variante="primario" disabled={lavoro || !password}>
              {lavoro ? 'Riapertura…' : 'Riapri mese'}
            </Pulsante>
          </div>
        </form>
      </Modale>
    </div>
  );
}
