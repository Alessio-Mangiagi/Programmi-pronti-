// "><(((º> sabusabu <º)))><"
/**
 * Finestra di dettaglio di un giorno per un dipendente: elenco delle fasce orarie
 * (progetto, dalle, alle, note) modificabile, con ore calcolate riga per riga, totale
 * del giorno e sovrapposizioni evidenziate mentre si scrive.
 *
 * "Salva" manda tutta la giornata insieme (PUT /api/registrazioni/giornata): il server
 * ricontrolla tutto e, se qualcosa non va, il giorno resta com'era e gli errori tornano
 * sulle righe giuste ("fasce.N.campo").
 *
 * Dal Giorno 17 il menu dei progetti propone solo quelli a cui il dipendente è assegnato
 * (GET /api/progetti?assegnatiA=), più quelli già presenti nel giorno.
 *
 * `solaLettura` (Giorni 19-20): motivo per cui il giorno si guarda soltanto (sempre per il
 * dipendente, dal Giorno 20 le ore le inserisce solo HR; giorno futuro per tutti).
 * In fondo, le segnalazioni del giorno (componenti/Segnalazioni.tsx): il dipendente segnala
 * cosa non torna, HR le legge qui mentre corregge e le chiude. Campi spenti, niente righe nuove né
 * eliminate, niente "Salva": resta solo "Chiudi". Il server rifiuta comunque (403/400).
 *
 * `avvisi` sono righe informative passate dal calendario (festività, assenze del giorno).
 *
 * Elimina fascia (Giorno 24, risposta 2 del 24/11/2026): la × di una fascia GIÀ SALVATA la
 * cancella subito (DELETE /api/registrazioni/:id, dopo una conferma), senza toccare le altre
 * righe né le modifiche in corso; il calendario si aggiorna con `onModificato`. La × di una
 * riga nuova, mai salvata, la toglie solo dal modulo.
 *
 * Documentazione del giorno (Giorno 28, risposta 3c): per HR, sotto le fasce, allegati e nota
 * sui progetti delle fasce GIÀ SALVATE, che finiscono nella documentazione del progetto
 * (componenti/DocumentazioneGiorno.tsx). Si salva col suo pulsante, non con "Salva giornata".
 *
 * 11/12/2026 (risposta 2b): accanto al totale del giorno il massimo da contratto (ore settimanali / 5,
 * su tutti i progetti); oltre quel tetto la riga diventa rossa e "Salva" si spegne. Il server
 * ricontrolla comunque (servizi/regole-ore.ts, erroreTettoGiorno).
 *
 * `nonLavorativo` (dal 24/11/2026): motivo per cui il giorno non accetta ore (sabato,
 * domenica, festività). La finestra si apre solo se il giorno ha già ore registrate da
 * prima della regola: si possono togliere, non aggiungere né cambiare (lo stesso controllo
 * lo fa il server, server/servizi/regole-ore.ts).
 */
import { useEffect, useMemo, useState } from 'react';
import { formattaData, giornoSettimana } from '../../comune/date';
import { durataMinuti, formattaOre, isOrarioValido, minutiDaOrario, orarioDaMinuti } from '../../comune/orari';
import { coppieSovrapposte, messaggioMassimo, messaggioTettoGiorno, minutiMassimiGiorno, schemaGiornata, superamentiMassimo } from '../../comune/registrazioni';
import { erroriPerCampo } from '../../comune/schemi';
import { api, ErroreApi } from '../api';
import { coloreProgetto } from '../colori';
import type { Dipendente, Progetto, Registrazione } from '../tipi';
import { Avviso, Caricamento, classiInput, Modale, Pulsante } from './ui';
import { Icona } from './icone';
import { DocumentazioneGiorno } from './DocumentazioneGiorno';
import { SegnalazioniGiorno } from './Segnalazioni';

/**
 * Riga del modulo; `id` e `progettoSalvato` ci sono solo per le fasce già salvate: servono a
 * "Elimina fascia" e alla documentazione del giorno, che va sul progetto SALVATO della fascia
 * (non su quello appena cambiato nel menu e non ancora salvato).
 */
type Riga = { chiave: number; id?: number; progettoSalvato?: string; progettoId: string; oraInizio: string; oraFine: string; note: string };

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
let contatore = 0;
const nuovaRiga = (r: Partial<Riga> = {}): Riga => ({ chiave: ++contatore, progettoId: '', oraInizio: '', oraFine: '', note: '', ...r });

/** Durata della riga in minuti, o null se gli orari non sono (ancora) validi. */
function durataRiga(r: Riga): number | null {
  if (!isOrarioValido(r.oraInizio) || !isOrarioValido(r.oraFine) || r.oraFine <= r.oraInizio) return null;
  return durataMinuti(r.oraInizio, r.oraFine);
}

export function EditorGiornata({
  dipendenteId,
  nomeDipendente,
  data,
  avvisi = [],
  nonLavorativo,
  solaLettura,
  onChiudi,
  onSalvato,
  onModificato,
}: {
  dipendenteId: number;
  nomeDipendente: string;
  data: string;
  avvisi?: { tipo: 'info' | 'attenzione'; testo: string }[];
  nonLavorativo?: string | null;
  solaLettura?: string | null;
  onChiudi: () => void;
  onSalvato: () => void;
  /** Una fascia eliminata subito: il calendario ricarica senza chiudere la finestra. */
  onModificato?: () => void;
}) {
  const soloVista = Boolean(solaLettura);
  // Giorno non lavorativo: si possono solo togliere le ore rimaste; sola lettura: niente di niente.
  const bloccato = Boolean(nonLavorativo) || soloVista;
  const [righe, setRighe] = useState<Riga[] | null>(null);
  const [progetti, setProgetti] = useState<Progetto[]>([]);
  // Progetti a cui il dipendente è assegnato (Giorno 17): solo su questi si aggiungono ore.
  const [assegnati, setAssegnati] = useState<Set<number>>(new Set());
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const [fatto, setFatto] = useState<string | null>(null);
  // Tetto giornaliero da contratto: serve la scheda del dipendente (solo HR la legge; in sola lettura non serve).
  // Dal 14/12/2026 sono le ore di QUEL giorno nella ripartizione lunedì → venerdì (oreGiorni della scheda).
  const [tetto, setTetto] = useState<number | null>(null);
  useEffect(() => {
    if (soloVista) return;
    api
      .get<Dipendente>(`/api/dipendenti/${dipendenteId}`)
      .then((d) => setTetto(minutiMassimiGiorno(d, data)))
      .catch(() => setTetto(null));
  }, [dipendenteId, data, soloVista]);

  useEffect(() => {
    Promise.all([
      api.get<Registrazione[]>(`/api/registrazioni?dipendenteId=${dipendenteId}&da=${data}&a=${data}`),
      api.get<Progetto[]>('/api/progetti'),
      api.get<Progetto[]>(`/api/progetti?assegnatiA=${dipendenteId}`),
    ])
      .then(([fasce, prog, suoi]) => {
        setProgetti(prog);
        setAssegnati(new Set(suoi.map((p) => p.id)));
        setRighe(fasce.map((f) => nuovaRiga({ id: f.id, progettoSalvato: String(f.progettoId), progettoId: String(f.progettoId), oraInizio: f.oraInizio, oraFine: f.oraFine, note: f.note ?? '' })));
      })
      .catch((e: Error) => setMessaggio(e.message));
  }, [dipendenteId, data]);

  // Progetti selezionabili: quelli assegnati al dipendente e non chiusi, più quelli già
  // usati in questo giorno (ore di prima su un progetto chiuso o da cui è stato tolto:
  // restano correggibili, stessa tolleranza del server).
  const progettiScelta = useMemo(() => {
    const usati = new Set((righe ?? []).map((r) => r.progettoId));
    return progetti.filter((p) => (assegnati.has(p.id) && p.stato !== 'CHIUSO') || usati.has(String(p.id)));
  }, [progetti, assegnati, righe]);

  const sovrapposte = useMemo(() => {
    const indici = new Set<number>();
    for (const [i, j] of coppieSovrapposte(righe ?? [])) {
      indici.add(i);
      indici.add(j);
    }
    return indici;
  }, [righe]);

  // Ore per progetto nel giorno e progetti oltre le ore massime giornaliere (regola 2b:
  // il server rifiuta il salvataggio, qui lo si mostra e si disattiva "Salva").
  const perProgetto = useMemo(() => {
    const fasce = (righe ?? []).filter((r) => r.progettoId).map((r) => ({ progettoId: Number(r.progettoId), oraInizio: r.oraInizio, oraFine: r.oraFine }));
    const minuti = new Map<number, number>();
    for (const f of fasce) {
      if (!isOrarioValido(f.oraInizio) || !isOrarioValido(f.oraFine) || f.oraFine <= f.oraInizio) continue;
      minuti.set(f.progettoId, (minuti.get(f.progettoId) ?? 0) + durataMinuti(f.oraInizio, f.oraFine));
    }
    const oltre = superamentiMassimo(fasce, new Map(progetti.map((p) => [p.id, p.maxMinutiGiorno])));
    return { minuti, oltre };
  }, [righe, progetti]);

  if (!righe) {
    return (
      <Modale titolo={`Ore del ${formattaData(data)}`} aperta onChiudi={onChiudi} larghezza="max-w-4xl">
        {messaggio ? <Avviso tipo="errore">{messaggio}</Avviso> : <Caricamento />}
      </Modale>
    );
  }

  const aggiorna = (chiave: number, campo: keyof Riga, valore: string) => setRighe((rr) => rr!.map((r) => (r.chiave === chiave ? { ...r, [campo]: valore } : r)));

  /** Nuova riga che parte dalla fine dell'ultima (o alle 08:00) e dura un'ora. */
  const aggiungi = () => {
    const ultima = righe[righe.length - 1];
    const inizio = ultima && isOrarioValido(ultima.oraFine) ? ultima.oraFine : '08:00';
    const fine = minutiDaOrario(inizio) + 60 < 24 * 60 ? orarioDaMinuti(minutiDaOrario(inizio) + 60) : '23:59';
    setRighe([...righe, nuovaRiga({ oraInizio: inizio, oraFine: fine, progettoId: ultima?.progettoId ?? '' })]);
  };

  const totale = righe.reduce((s, r) => s + (durataRiga(r) ?? 0), 0);
  const oltreTetto = tetto != null && totale > tetto;

  const salva = async () => {
    setMessaggio(null);
    const corpo = {
      dipendenteId,
      data,
      fasce: righe.map((r) => ({ progettoId: r.progettoId, oraInizio: r.oraInizio, oraFine: r.oraFine, note: r.note })),
    };
    const controllo = schemaGiornata.safeParse(corpo);
    if (!controllo.success) {
      setErrori(erroriPerCampo(controllo.error));
      setMessaggio('Correggi le righe evidenziate');
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      await api.put('/api/registrazioni/giornata', corpo);
      onSalvato();
    } catch (err) {
      if (err instanceof ErroreApi) {
        setErrori(err.campi);
        setMessaggio(err.message);
      }
    } finally {
      setInvio(false);
    }
  };

  const err = (i: number, campo: string) => errori[`fasce.${i}.${campo}`];

  /**
   * × di una riga: se la fascia è già salvata la cancella subito sul server (con conferma),
   * altrimenti la toglie solo dal modulo. Le altre righe, anche se modificate, restano come sono.
   */
  const elimina = async (r: Riga) => {
    setFatto(null);
    if (!r.id) {
      setRighe(righe.filter((x) => x.chiave !== r.chiave));
      return;
    }
    const progetto = progetti.find((p) => String(p.id) === r.progettoId);
    if (!window.confirm(`Eliminare subito la fascia ${r.oraInizio}-${r.oraFine}${progetto ? ` (${progetto.codice})` : ''}? Le altre righe restano come sono.`)) return;
    setMessaggio(null);
    try {
      await api.delete(`/api/registrazioni/${r.id}`);
      setRighe((rr) => rr!.filter((x) => x.chiave !== r.chiave));
      setErrori({});
      setFatto(`Fascia ${r.oraInizio}-${r.oraFine} eliminata.`);
      onModificato?.();
    } catch (e) {
      setMessaggio(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modale titolo={`${nomeDipendente} — ${GIORNI[giornoSettimana(data)]} ${formattaData(data)}`} aperta onChiudi={onChiudi} larghezza="max-w-4xl">
      <div className="space-y-3">
        {avvisi.map((a) => (
          <Avviso key={a.testo} tipo={a.tipo}>
            {a.testo}
          </Avviso>
        ))}
        {messaggio && <Avviso tipo="errore">{messaggio}</Avviso>}
        {fatto && <Avviso tipo="successo">{fatto}</Avviso>}
        {errori.data && <Avviso tipo="errore">{errori.data}</Avviso>}
        {soloVista && <Avviso tipo="info">{solaLettura}</Avviso>}
        {!bloccato && assegnati.size === 0 && (
          <Avviso tipo="attenzione">
            {nomeDipendente} non è assegnato a nessun progetto: HR lo assegna dalla pagina del progetto (Progetti → progetto → Dipendenti assegnati).
          </Avviso>
        )}
        {bloccato && !soloVista && (
          <Avviso tipo="attenzione">
            {nonLavorativo}: non si registrano ore. Le ore rimaste da prima si possono solo togliere: la × elimina subito la fascia.
          </Avviso>
        )}

        {/*
          Fasce in flexbox (24/11/2026). Ogni riga è un contenitore flex che va a capo: da
          1024px progetto, orari, ore, note ed elimina stanno su una riga sotto l'intestazione;
          sotto i 1024px l'intestazione sparisce, ogni campo mostra la sua etichetta e sul
          telefono progetto e note prendono una riga intera.
        */}
        <div className="cifre text-sm">
          <div className="hidden gap-2 px-1 pb-1 text-xs font-semibold uppercase text-gray-500 lg:flex">
            <span className="min-w-0 flex-[2_1_14rem]">Progetto</span>
            <span className="flex-[0_0_7rem]">Dalle</span>
            <span className="flex-[0_0_7rem]">Alle</span>
            <span className="flex-[0_0_3.5rem] text-right">Ore</span>
            <span className="min-w-0 flex-[3_1_8rem]">Note</span>
            <span className="flex-[0_0_2.25rem]" />
          </div>
          <ul className="space-y-2 lg:space-y-1">
            {righe.map((r, i) => {
              const durata = durataRiga(r);
              const progetto = progetti.find((p) => String(p.id) === r.progettoId);
              const errRiga = err(i, 'progettoId') || err(i, 'oraInizio') || err(i, 'oraFine') || err(i, 'note');
              return (
                <li
                  key={r.chiave}
                  className={`flex flex-wrap items-end gap-2 rounded border p-2 lg:items-start lg:border-transparent lg:p-1 ${sovrapposte.has(i) ? 'border-[#eba79f] bg-[#fdf3f2]' : 'border-gray-200'}`}
                >
                  <label className="min-w-0 flex-[2_1_14rem]">
                    <span className="mb-0.5 block text-xs text-gray-500 lg:hidden">Progetto</span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: progetto ? coloreProgetto(progetto) : '#e5e7eb' }} />
                      <select disabled={bloccato} aria-label={`Progetto riga ${i + 1}`} className={classiInput(err(i, 'progettoId'))} value={r.progettoId} onChange={(e) => aggiorna(r.chiave, 'progettoId', e.target.value)}>
                        <option value="">— scegli —</option>
                        {progettiScelta.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.codice} · {p.nome}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <label className="min-w-0 flex-[1_0_6.5rem] lg:flex-[0_0_7rem]">
                    <span className="mb-0.5 block text-xs text-gray-500 lg:hidden">Dalle</span>
                    <input disabled={bloccato} type="time" step={300} aria-label={`Inizio riga ${i + 1}`} className={classiInput(err(i, 'oraInizio') || (sovrapposte.has(i) ? 'x' : undefined))} value={r.oraInizio} onChange={(e) => aggiorna(r.chiave, 'oraInizio', e.target.value)} />
                  </label>
                  <label className="min-w-0 flex-[1_0_6.5rem] lg:flex-[0_0_7rem]">
                    <span className="mb-0.5 block text-xs text-gray-500 lg:hidden">Alle</span>
                    <input disabled={bloccato} type="time" step={300} aria-label={`Fine riga ${i + 1}`} className={classiInput(err(i, 'oraFine'))} value={r.oraFine} onChange={(e) => aggiorna(r.chiave, 'oraFine', e.target.value)} />
                  </label>
                  <span className="flex-[0_0_3.5rem] py-1.5 text-right font-medium">{durata === null ? '—' : formattaOre(durata)}</span>
                  <label className="min-w-0 flex-[3_1_8rem]">
                    <span className="mb-0.5 block text-xs text-gray-500 lg:hidden">Note</span>
                    <input disabled={bloccato} aria-label={`Note riga ${i + 1}`} className={classiInput(err(i, 'note'))} value={r.note} onChange={(e) => aggiorna(r.chiave, 'note', e.target.value)} maxLength={500} />
                  </label>
                  <button
                    type="button"
                    disabled={soloVista}
                    aria-label={r.id ? `Elimina fascia ${r.oraInizio}-${r.oraFine}` : `Togli riga ${i + 1}`}
                    title={r.id ? 'Elimina subito questa fascia' : 'Togli questa riga (non ancora salvata)'}
                    className="flex-[0_0_2.25rem] rounded px-2 py-1.5 text-errore hover:bg-[#fdf3f2] disabled:invisible"
                    onClick={() => elimina(r)}
                  >
                    <Icona nome="chiudi" dimensione={16} />
                  </button>
                  {(errRiga || sovrapposte.has(i)) && <div className="basis-full text-xs text-errore">{errRiga ?? 'Fascia sovrapposta a un\'altra riga'}</div>}
                </li>
              );
            })}
            {righe.length === 0 && <li className="px-1 py-4 text-center text-gray-500">Nessuna fascia registrata in questo giorno.</li>}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-1 pt-2">
            <Pulsante variante="leggero" onClick={aggiungi} disabled={bloccato}>
              + Aggiungi fascia
            </Pulsante>
            <span>
              <span className="mr-2 text-gray-500">totale del giorno</span>
              <span className={`font-semibold ${oltreTetto ? 'text-errore' : 'text-marchio'}`}>{formattaOre(totale)}</span>
              {tetto != null && <span className={`ml-1 text-xs ${oltreTetto ? 'font-semibold text-errore' : 'text-gray-500'}`}>/ max {formattaOre(tetto)} da contratto</span>}
            </span>
          </div>
        </div>

        {perProgetto.minuti.size > 0 && (
          <div className="flex flex-wrap gap-2 text-xs">
            {[...perProgetto.minuti.entries()].map(([id, minuti]) => {
              const p = progetti.find((x) => x.id === id);
              if (!p) return null;
              const oltre = p.maxMinutiGiorno != null && minuti > p.maxMinutiGiorno;
              return (
                <span key={id} className={`cifre inline-flex items-center gap-1.5 rounded border px-2 py-1 ${oltre ? 'border-[#eba79f] bg-[#fdf3f2] text-[#8e2a1f]' : 'border-gray-200 text-gray-700'}`}>
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: coloreProgetto(p) }} />
                  {p.codice} <b>{formattaOre(minuti)}</b>
                  {p.maxMinutiGiorno != null ? <span>/ max {formattaOre(p.maxMinutiGiorno)}</span> : <span className="text-gray-400">nessun limite</span>}
                </span>
              );
            })}
          </div>
        )}
        {perProgetto.oltre.map((o) => (
          <Avviso key={o.progettoId} tipo="errore">
            {messaggioMassimo(progetti.find((p) => p.id === o.progettoId)?.codice ?? '?', o.minuti, o.massimo)}
          </Avviso>
        ))}
        {oltreTetto && tetto != null && <Avviso tipo="errore">{messaggioTettoGiorno(nomeDipendente, totale, tetto)}</Avviso>}

        {/* Solo chi può scrivere (HR, giorno non futuro): progetti delle fasce salvate e non chiusi. */}
        {!soloVista && (
          <DocumentazioneGiorno
            data={data}
            nomeDipendente={nomeDipendente}
            progetti={progetti.filter((p) => p.stato !== 'CHIUSO' && righe.some((r) => r.progettoSalvato === String(p.id)))}
          />
        )}

        <SegnalazioniGiorno dipendenteId={dipendenteId} data={data} />

        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-3">
          <Pulsante onClick={onChiudi}>{soloVista ? 'Chiudi' : 'Annulla'}</Pulsante>
          {/* Giorno non lavorativo: si salva solo per togliere tutte le ore rimaste da prima. */}
          {!soloVista && (
            <Pulsante variante="primario" onClick={salva} disabled={invio || sovrapposte.size > 0 || perProgetto.oltre.length > 0 || oltreTetto || (bloccato && righe.length > 0)}>
              {invio ? 'Salvataggio…' : 'Salva giornata'}
            </Pulsante>
          )}
        </div>
      </div>
    </Modale>
  );
}
