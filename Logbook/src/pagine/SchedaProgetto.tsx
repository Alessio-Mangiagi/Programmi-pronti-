// "><(((º> sabusabu <º)))><"
/**
 * Pagina del progetto (/progetti/nuovo, /progetti/:id), Giorno 17 (24/11/2026): "l'inserimento
 * progetto deve aprire una nuova pagina in cui sono presenti anche le note e la
 * documentazione del progetto". Tutto sulla stessa pagina, senza schede: le sezioni si
 * affiancano in due colonne flex quando c'è spazio e si impilano sul telefono.
 *
 * HR (admin):
 * - Dati del progetto (codice, nome, cliente, stato, date, ore massime, colore, descrizione,
 *   commessa SkyTower) con "Salva" e "Chiudi progetto";
 * - Dipendenti assegnati: si aggiungono uno alla volta con la scelta a ricerca (risposta 2a:
 *   solo gli assegnati registrano ore) e si tolgono (le ore fatte restano);
 * - Avanzamento e Documentazione (componenti/DocumentazioneProgetto.tsx);
 * - Note interne, visibili solo a HR.
 * Dipendente: dati in sola lettura. Dal Giorno 20 (risposta 2 "tutti i dati li inserisce
 * HR") avanzamento e documentazione li gestisce solo HR.
 *
 * Un progetto nuovo mostra solo i dati: il resto compare dopo il primo salvataggio.
 *
 * 11/12/2026: per HR il pulsante "Stampa progetto" apre /progetti/:id/stampa
 * (pagine/StampaProgetto.tsx), la scheda da stampare o salvare in PDF con tutti i dati e i costi.
 *
 * 11/12/2026, interfaccia: in testa una striscia di indicatori (componenti/IndicatoriProgetto.tsx:
 * ore, manodopera, costo totale, dipendenti, avanzamento, giorni alla fine) e, per un progetto già
 * salvato, i dati in sola lettura con il pulsante "Modifica": il modulo si apre solo quando serve,
 * così la pagina si legge prima di tutto come cruscotto del progetto.
 *
 * 11/12/2026, risposta 1c: in fondo, a tutta larghezza, "Presenze del progetto"
 * (componenti/PresenzeProgetto.tsx): le persone assegnate per giorno del mese, l'orario generale di
 * ognuna e i giorni da convalidare. Il pulsante "Presenze" in alto ci porta.
 *
 * 12/12/2026 sera («trasponi il lavoro che abbiamo fatto per i dipendenti nei progetti»): sotto le presenze, a
 * tutta larghezza, "Timesheet e costi del progetto" (componenti/TimesheetProgetto.tsx): il timesheet dei dipendenti
 * letto per progetto, con le ore da scrivere, i costi giorno per giorno, l'andamento, le tariffe e l'Excel con le
 * formule. Il pulsante "Timesheet" in alto ci porta.
 *
 * 12/12/2026 sera (risposte 1b 2b 3b 4a: «queste informazioni una volta inserite alla creazione del progetto poi
 * devono essere visualizzate come riassunto a piè di pagina e modificate tramite pulsante in alto come per modifica
 * info dipendente»), come la scheda dipendente (SchedaDipendente.tsx):
 * - due viste, mai insieme: /progetti/:id è la pagina del progetto; /progetti/:id?vista=dati (pulsante «Modifica
 *   dati» in alto, solo HR) mostra solo il modulo dei dati, «Salva modifiche» e «Annulla» riportano alla pagina.
 *   La vista sta nell'indirizzo, così il tasto Indietro e un link diretto funzionano;
 * - nel modulo, oltre ai dati, il preventivo (euro lordi e ore preventivate), anche alla creazione: il riquadro
 *   Costo della manodopera ora lo mostra soltanto;
 * - «Chiudi progetto» è in alto accanto a «Modifica dati»;
 * - i dati salvati sono un riepilogo in sola lettura in fondo alla pagina, per HR e per i dipendenti; in testa resta
 *   la riga breve con cliente e date.
 *
 * 14/12/2026 (risposte 1a 2b 3a 4c: «da inserire nei progetti e non nella scheda dipendente il totale per anno con gli
 * anni in sequenza e dopo gli export con le metriche dei dipendenti»): sotto gli indicatori, solo HR, la sezione
 * «Totale per anno» (componenti/TotalePerAnnoProgetto.tsx): una riga per dipendente, una colonna per anno dal 2020,
 * con il PDF e l'Excel delle metriche dei dipendenti sul progetto.
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DATA_MINIMA, formattaData, oggiIso } from '../../comune/date';
import { centesimiDaEuro, euroDaCentesimi, formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { erroriPerCampo, schemaProgetto, STATI_PROGETTO } from '../../comune/schemi';
import { api, ErroreApi } from '../api';
import { useAuth } from '../auth';
import { coloreProgetto } from '../colori';
import { CostoManodopera } from '../componenti/CostoManodopera';
import { DocumentazioneProgetto } from '../componenti/DocumentazioneProgetto';
import { Icona } from '../componenti/icone';
import { IndicatoriProgetto } from '../componenti/IndicatoriProgetto';
import { PresenzeProgetto } from '../componenti/PresenzeProgetto';
import { TimesheetProgetto } from '../componenti/TimesheetProgetto';
import { TotalePerAnnoProgetto } from '../componenti/TotalePerAnnoProgetto';
import { SceltaColore } from '../componenti/SceltaColore';
import { corrisponde, SceltaConRicerca } from '../componenti/SceltaConRicerca';
import { Avviso, Caricamento, Campo, classiInput, Etichetta, IntestazionePagina, Pulsante } from '../componenti/ui';
import { dettaglioDipendente, nomiSenzaOmonimie } from '../../comune/omonimi';
import type { Assegnato, Dipendente, Impostazioni, NotaProgetto, Progetto } from '../tipi';
import { usaDati } from '../usaDati';

export const ETICHETTE_STATO_PROGETTO: Record<Progetto['stato'], { testo: string; colore: 'verde' | 'giallo' | 'grigio' }> = {
  ATTIVO: { testo: 'Attivo', colore: 'verde' },
  SOSPESO: { testo: 'Sospeso', colore: 'giallo' },
  CHIUSO: { testo: 'Chiuso', colore: 'grigio' },
};

/**
 * Valori del modulo; `maxOre` è il testo del campo in ore ("9" o "7,5"), convertito in minuti all'invio;
 * `preventivoEuro` ("12.500,00") e `preventivoOre` ("120,5") sono il preventivo, vuoti = non impostato.
 */
type Modulo = {
  codice: string; nome: string; cliente: string; dataInizio: string; dataFine: string; stato: Progetto['stato'];
  colore: string; maxOre: string; descrizione: string; commessaSkytower: string; preventivoEuro: string; preventivoOre: string;
};

const VUOTO: Modulo = {
  codice: '', nome: '', cliente: '', dataInizio: oggiIso(), dataFine: '', stato: 'ATTIVO', colore: '', maxOre: '', descrizione: '', commessaSkytower: '',
  preventivoEuro: '', preventivoOre: '',
};

const daProgetto = (p: Progetto): Modulo => ({
  codice: p.codice, nome: p.nome, cliente: p.cliente ?? '', dataInizio: p.dataInizio, dataFine: p.dataFine ?? '', stato: p.stato,
  colore: p.colore ?? '', maxOre: p.maxMinutiGiorno != null ? String(p.maxMinutiGiorno / 60).replace('.', ',') : '',
  descrizione: p.descrizione ?? '', commessaSkytower: p.commessaSkytower ?? '',
  preventivoEuro: euroDaCentesimi(p.preventivoManodoperaCent), preventivoOre: p.preventivoOre == null ? '' : String(p.preventivoOre).replace('.', ','),
});

/** "7,5" → 450 minuti; "" → null; testo non numerico → NaN (lo segnala lo schema). */
const minutiDaOre = (testo: string) => (testo.trim() === '' ? null : Math.round(Number(testo.replace(',', '.')) * 60));

/**
 * Corpo per POST/PUT /api/progetti dai valori del modulo, controllato con lo schema del server (comune/schemi.ts).
 * Gli euro del preventivo si leggono come in Italia (12.500,00; centesimiDaEuro): un testo che non è un importo
 * diventa l'errore del campo. Restituisce il corpo o gli errori per campo.
 */
function corpoDaModulo(valori: Modulo): { corpo: Record<string, unknown> } | { errori: Record<string, string> } {
  const { maxOre, preventivoEuro, preventivoOre, ...resto } = valori;
  let preventivoManodoperaCent: number | null;
  try {
    preventivoManodoperaCent = centesimiDaEuro(preventivoEuro);
  } catch {
    return { errori: { preventivoManodoperaCent: 'Importo non valido (es. 12.500,00)' } };
  }
  const corpo = { ...resto, maxMinutiGiorno: minutiDaOre(maxOre), preventivoManodoperaCent: preventivoManodoperaCent ?? '', preventivoOre: preventivoOre.trim().replace(',', '.') };
  const controllo = schemaProgetto.safeParse(corpo);
  return controllo.success ? { corpo } : { errori: erroriPerCampo(controllo.error) };
}

export function SchedaProgetto() {
  const { id } = useParams();
  const nuovo = id === 'nuovo';
  const { admin, oggi } = useAuth();
  const naviga = useNavigate();
  const posizione = useLocation();
  const [parametri, setParametri] = useSearchParams();
  // Vista «Modifica dati» (solo HR): solo il modulo dei dati, senza le sezioni della pagina. Un progetto nuovo ha solo
  // il modulo. Per un dipendente ?vista=dati non vale: vede sempre la pagina.
  const vistaDati = nuovo || (admin && parametri.get('vista') === 'dati');
  const [progetto, setProgetto] = useState<Progetto | null>(null);
  // Mese mostrato in "Presenze del progetto" e contatore che fa rileggere i dipendenti assegnati
  // quando la griglia ne aggiunge uno ("Aggiungi una persona").
  const [mesePresenze, setMesePresenze] = useState(() => oggi.slice(0, 7));
  const [assegnazioni, setAssegnazioni] = useState(0);
  // 14/12/2026: ore o tariffe salvate nel timesheet del progetto → il totale per anno in cima si rilegge.
  const [oreSalvate, setOreSalvate] = useState(0);
  const [errore, setErrore] = useState<string | null>(null);
  const [caricamento, setCaricamento] = useState(!nuovo);
  // Esito dell'ultimo salvataggio dei dati o di «Chiudi progetto», in cima alla pagina.
  const [esito, setEsito] = useState<{ tipo: 'successo' | 'errore'; testo: string } | null>(null);
  const [chiusura, setChiusura] = useState(false);
  // Cambia a ogni salvataggio dei dati: fa rileggere gli indicatori in testa (date, stato).
  const [versione, setVersione] = useState<number | undefined>(undefined);
  // Collegamento a SkyTower: serve a mostrare "Invia a SkyTower" e il menu delle commesse (solo HR).
  const { dati: impostazioni } = usaDati<Impostazioni>(admin ? '/api/impostazioni' : null);
  const skytowerAttivo = Boolean(impostazioni?.skytower.attivo);

  useEffect(() => {
    if (nuovo) {
      setProgetto(null);
      setCaricamento(false);
      return;
    }
    setCaricamento(true);
    setErrore(null);
    setEsito(null);
    api
      .get<Progetto>(`/api/progetti/${id}`)
      .then(setProgetto)
      .catch((e: Error) => setErrore(e.message))
      .finally(() => setCaricamento(false));
  }, [id, nuovo]);

  /**
   * «Modifica dati»: apre la vista del modulo. `daPagina` nello stato della cronologia dice a `tornaAlProgetto` che
   * può fare un passo indietro invece di aggiungere una voce nuova (come «Modifica anagrafica» del dipendente).
   */
  const apriDati = () => {
    setEsito(null);
    setParametri({ vista: 'dati' }, { state: { daPagina: true } });
    window.scrollTo({ top: 0 });
  };

  /** Ritorno alla pagina dopo «Salva modifiche» o «Annulla»; con un link diretto a ?vista=dati sostituisce l'indirizzo. */
  const tornaAlProgetto = () => {
    if ((posizione.state as { daPagina?: boolean } | null)?.daPagina) naviga(-1);
    else setParametri({}, { replace: true });
    window.scrollTo({ top: 0 });
  };

  /** «Chiudi progetto» in alto (risposta 3b): salva i dati di oggi con lo stato CHIUSO, dopo la conferma. */
  const chiudiProgetto = async () => {
    if (!progetto || !window.confirm(`Chiudere il progetto ${progetto.codice}? Non si potranno più registrare ore.`)) return;
    setEsito(null);
    const r = corpoDaModulo({ ...daProgetto(progetto), stato: 'CHIUSO' });
    if ('errori' in r) {
      setEsito({ tipo: 'errore', testo: `Il progetto non si chiude: ${Object.values(r.errori)[0]}. Correggi i dati con «Modifica dati».` });
      return;
    }
    setChiusura(true);
    try {
      const chiuso = await api.put<Progetto>(`/api/progetti/${progetto.id}`, r.corpo);
      setProgetto(chiuso);
      setVersione((v) => (v ?? 0) + 1);
      setEsito({ tipo: 'successo', testo: `Progetto ${chiuso.codice} chiuso: non si possono più registrare ore` });
    } catch (e) {
      setEsito({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setChiusura(false);
    }
  };

  if (caricamento) return <Caricamento />;
  // Al primo giro dopo un cambio di indirizzo il caricamento non è ancora partito: niente errore finto.
  if (!nuovo && !progetto) return errore ? <Avviso tipo="errore">{errore}</Avviso> : <Caricamento />;
  if (nuovo && !admin) return <Avviso tipo="errore">Solo HR crea i progetti</Avviso>;

  const stato = progetto ? ETICHETTE_STATO_PROGETTO[progetto.stato] : null;
  // Pulsanti a contorno dell'intestazione (Presenze, Timesheet, Stampa progetto).
  const classeContorno =
    'inline-flex items-center gap-1.5 rounded border border-marchio bg-white px-3 py-1.5 font-display text-[0.8rem] font-medium uppercase tracking-[0.05em] text-marchio transition-colors hover:bg-marchio hover:text-white';
  // Riga breve in testa (risposta 2b): cliente e date; il resto dei dati è nel riepilogo in fondo.
  const riassunto = progetto ? [progetto.cliente, `dal ${formattaData(progetto.dataInizio)}${progetto.dataFine ? ` al ${formattaData(progetto.dataFine)}` : ''}`].filter(Boolean).join(' · ') : '';

  return (
    <>
      <IntestazionePagina
        sopratitolo={progetto ? (vistaDati ? `${progetto.codice} · Modifica dati` : progetto.codice) : undefined}
        titolo={progetto ? progetto.nome : 'Nuovo progetto'}
        sottotitolo={
          !progetto
            ? 'Compila dati e preventivo e salva: poi potrai assegnare i dipendenti e caricare la documentazione'
            : vistaDati
              ? 'Dati del progetto e preventivo. «Salva modifiche» o «Annulla» riportano alla pagina del progetto.'
              : riassunto
        }
        azioni={
          <>
            {stato && <Etichetta colore={stato.colore}>{stato.testo}</Etichetta>}
            {/* Pagina del progetto, HR: «Modifica dati» apre il modulo da solo; «Chiudi progetto» accanto (risposta 3b). */}
            {admin && progetto && !vistaDati && (
              <Pulsante variante="primario" onClick={apriDati}>
                <Icona nome="modifica" dimensione={14} /> Modifica dati
              </Pulsante>
            )}
            {admin && progetto && !vistaDati && progetto.stato !== 'CHIUSO' && (
              <Pulsante variante="pericolo" disabled={chiusura} onClick={chiudiProgetto}>
                {chiusura ? 'Chiusura…' : 'Chiudi progetto'}
              </Pulsante>
            )}
            {admin && progetto && !vistaDati && (
              <button type="button" onClick={() => document.getElementById('presenze-progetto')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className={classeContorno}>
                <Icona nome="presenze" dimensione={15} /> Presenze
              </button>
            )}
            {admin && progetto && !vistaDati && (
              <button type="button" onClick={() => document.getElementById('timesheet-progetto')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className={classeContorno}>
                <Icona nome="riepiloghi" dimensione={15} /> Timesheet
              </button>
            )}
            {/* 11/12/2026: stampa del progetto con tutti i dati e i costi (solo HR: ci sono i costi orari). */}
            {admin && progetto && !vistaDati && (
              <Link to={`/progetti/${progetto.id}/stampa`} className={classeContorno}>
                <Icona nome="stampa" dimensione={15} /> Stampa progetto
              </Link>
            )}
            {progetto && vistaDati ? (
              <button type="button" className="text-sm text-marchio hover:underline" onClick={tornaAlProgetto}>
                ← Torna al progetto
              </button>
            ) : (
              <Link to="/progetti" className="text-sm text-marchio hover:underline">
                ← {admin ? 'Torna all\'elenco' : 'I miei progetti'}
              </Link>
            )}
          </>
        }
      />

      {esito && !vistaDati && (
        <Avviso tipo={esito.tipo} className="mb-3">
          {esito.testo}
        </Avviso>
      )}

      {/* Vista «Modifica dati» (o progetto nuovo): solo il modulo, dati e preventivo. */}
      {vistaDati && (
        <DatiProgetto
          key={progetto?.id ?? 'nuovo'}
          progetto={progetto}
          skytowerAttivo={skytowerAttivo}
          onAnnulla={progetto ? tornaAlProgetto : undefined}
          onSalvato={(p) => {
            setProgetto(p);
            setEsito({ tipo: 'successo', testo: 'Dati del progetto salvati' });
            setVersione((v) => (v ?? 0) + 1);
            tornaAlProgetto();
          }}
        />
      )}

      {!vistaDati && progetto && (
        <>
          {/* 11/12/2026: indicatori del progetto in una fascia sola, solo HR (ci sono i costi). */}
          {admin && <IndicatoriProgetto progettoId={progetto.id} aggiorna={versione} />}

          {/* 14/12/2026 (risposte 1a 3a 4c): totale per anno del progetto in cima, anni in fila dal 2020, con il PDF e
              l'Excel delle metriche dei dipendenti. Si rimonta quando il timesheet qui sotto salva ore o tariffe. */}
          {admin && <TotalePerAnnoProgetto key={`anni-${versione ?? 0}-${oreSalvate}`} progettoId={progetto.id} />}

          {admin ? (
            /* Due colonne flex: a sinistra dipendenti e note; a destra avanzamento, documentazione e (dal
               04/12/2026, per equilibrare le colonne) il costo della manodopera. I dati sono in fondo. */
            <div className="flex flex-wrap items-start gap-4">
              <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-4">
                <DipendentiAssegnati key={`assegnati-${assegnazioni}`} progetto={progetto} onCambio={() => setVersione((v) => (v ?? 0) + 1)} />
                <NoteInterne progettoId={progetto.id} />
              </div>
              <div className="flex min-w-0 flex-[1.3_1_32rem] flex-col gap-4">
                <DocumentazioneProgetto progetto={progetto} skytowerAttivo={skytowerAttivo} />
                {/* Giorno 41: costo della manodopera e confronto con il preventivo, solo HR. */}
                <CostoManodopera progettoId={progetto.id} />
              </div>
            </div>
          ) : (
            <Avviso tipo="info">Avanzamento e documentazione del progetto li gestisce HR.</Avviso>
          )}

          {/* 11/12/2026: presenze partendo dal progetto, con orario generale e convalida giorno per giorno (solo HR). */}
          {admin && (
            <div className="mt-4 scroll-mt-20">
              <PresenzeProgetto
                conTitolo
                progettoId={progetto.id}
                mese={mesePresenze}
                onMese={setMesePresenze}
                aggiorna={versione}
                onAssegnazione={() => setAssegnazioni((n) => n + 1)}
              />
            </div>
          )}

          {/* 12/12/2026 sera: timesheet e costi del progetto, le stesse operazioni del timesheet del dipendente (solo HR). */}
          {admin && (
            <section id="timesheet-progetto" className="scheda mt-4 scroll-mt-20 p-3 sm:p-4" aria-labelledby="titolo-timesheet-progetto">
              <h2 id="titolo-timesheet-progetto" className="mb-3 text-sm font-semibold uppercase text-gray-500">
                Timesheet e costi del progetto
              </h2>
              <TimesheetProgetto key={`ts-${versione ?? 0}-${assegnazioni}`} progettoId={progetto.id} onCambio={() => setOreSalvate((n) => n + 1)} />
            </section>
          )}

          {/* 12/12/2026 sera (risposte 2b 4a): i dati del progetto come riepilogo a piè di pagina, per tutti. */}
          <RiepilogoProgetto progetto={progetto} completo={admin} />
        </>
      )}
    </>
  );
}

/**
 * Riepilogo dei dati del progetto in sola lettura, in fondo alla pagina. Per il dipendente: codice, cliente, ore
 * massime e descrizione; per HR (`completo`) anche stato, date, commessa SkyTower e preventivo, con il rimando a
 * «Modifica dati» in alto.
 */
function RiepilogoProgetto({ progetto: p, completo = false }: { progetto: Progetto; completo?: boolean }) {
  const voce = (etichetta: string, valore: ReactNode, classe = '') => (
    <div>
      <dt className="text-xs text-gray-500">{etichetta}</dt>
      <dd className={classe}>{valore}</dd>
    </div>
  );
  return (
    <section id="dati-progetto" className="scheda mt-4 scroll-mt-20 p-3 sm:p-4" aria-labelledby="titolo-dati-progetto">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="titolo-dati-progetto" className="text-sm font-semibold uppercase text-gray-500">
          Dati del progetto
        </h2>
        {completo && <span className="text-xs text-gray-500">Si cambiano con «Modifica dati» in alto</span>}
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm [&>div]:min-w-0 [&>div]:flex-[1_1_10rem]">
        <div>
          <dt className="text-xs text-gray-500">Codice</dt>
          <dd className="flex items-center gap-1.5 font-medium">
            <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: coloreProgetto(p) }} />
            {p.codice}
          </dd>
        </div>
        {voce('Nome', p.nome)}
        {voce('Cliente', p.cliente ?? '—')}
        {completo && voce('Stato', ETICHETTE_STATO_PROGETTO[p.stato].testo)}
        {completo && voce('Inizio', formattaData(p.dataInizio), 'cifre')}
        {completo && voce('Fine', p.dataFine ? formattaData(p.dataFine) : 'non indicata', 'cifre')}
        {voce('Ore massime al giorno', p.maxMinutiGiorno != null ? formattaOre(p.maxMinutiGiorno) : 'nessun limite', 'cifre')}
        {completo && voce('Commessa SkyTower', p.commessaSkytower ?? '—', p.commessaSkytower ? 'font-mono' : '')}
        {completo && voce('Preventivo manodopera', p.preventivoManodoperaCent != null ? formattaEuro(p.preventivoManodoperaCent) : 'non impostato', 'cifre')}
        {completo && voce('Ore preventivate', p.preventivoOre != null ? formattaOre(Math.round(p.preventivoOre * 60)) : 'non impostate', 'cifre')}
      </dl>
      {p.descrizione && <p className="mt-3 whitespace-pre-line text-sm text-gray-700">{p.descrizione}</p>}
    </section>
  );
}

/**
 * Modulo dei dati (HR), da solo nella vista «Modifica dati» o per un progetto nuovo: dati e, dal 12/12/2026 sera,
 * preventivo (euro lordi e ore). Crea o salva; `onSalvato` riceve il progetto salvato (la pagina torna alla vista
 * del progetto e mostra l'esito in cima); `onAnnulla`, solo per un progetto già salvato, torna senza salvare.
 * «Chiudi progetto» è nell'intestazione della pagina (risposta 3b); qui lo stato si cambia dal menu.
 */
function DatiProgetto({
  progetto,
  skytowerAttivo,
  onSalvato,
  onAnnulla,
}: {
  progetto: Progetto | null;
  skytowerAttivo: boolean;
  onSalvato: (p: Progetto) => void;
  onAnnulla?: () => void;
}) {
  const naviga = useNavigate();
  const [modulo, setModulo] = useState<Modulo>(progetto ? daProgetto(progetto) : VUOTO);
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const [invio, setInvio] = useState(false);
  // Commesse di SkyTower per il suggerimento del campo (solo se il collegamento c'è).
  const { dati: commesse } = usaDati<{ codice: string; nome: string }[]>(skytowerAttivo ? '/api/impostazioni/skytower/commesse' : null);

  const campo = (nome: keyof Modulo) => ({
    value: modulo[nome],
    onChange: (e: { target: { value: string } }) => setModulo((m) => ({ ...m, [nome]: e.target.value })),
  });

  /** Salva i valori (corpoDaModulo: stesso controllo del server); errori sui campi e in cima al modulo. */
  const invia = async (valori: Modulo) => {
    setMessaggio(null);
    const r = corpoDaModulo(valori);
    if ('errori' in r) {
      setErrori(r.errori);
      setMessaggio({ tipo: 'errore', testo: 'Controlla i campi evidenziati' });
      return;
    }
    const { corpo } = r;
    setErrori({});
    setInvio(true);
    try {
      if (progetto) {
        const salvato = await api.put<Progetto>(`/api/progetti/${progetto.id}`, corpo);
        // La pagina torna alla vista del progetto e mostra l'esito in cima.
        onSalvato(salvato);
      } else {
        const creato = await api.post<Progetto>('/api/progetti', corpo);
        naviga(`/progetti/${creato.id}`, { replace: true });
      }
    } catch (err) {
      if (err instanceof ErroreApi) {
        setErrori(err.campi);
        setMessaggio({ tipo: 'errore', testo: err.message });
      }
    } finally {
      setInvio(false);
    }
  };

  const salva = (e: FormEvent) => {
    e.preventDefault();
    invia(modulo);
  };

  return (
    <form onSubmit={salva} className="scheda max-w-4xl space-y-3 p-3 sm:p-4" noValidate>
      <h2 className="text-sm font-semibold uppercase text-gray-500">Dati del progetto</h2>
      {messaggio && <Avviso tipo={messaggio.tipo}>{messaggio.testo}</Avviso>}
      <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_10rem]">
        <Campo etichetta="Codice" obbligatorio errore={errori.codice}>
          <input className={`${classiInput(errori.codice)} uppercase`} {...campo('codice')} />
        </Campo>
        <Campo etichetta="Stato" errore={errori.stato}>
          <select className={classiInput(errori.stato)} {...campo('stato')}>
            {STATI_PROGETTO.map((s) => (
              <option key={s} value={s}>
                {ETICHETTE_STATO_PROGETTO[s].testo}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <Campo etichetta="Nome" obbligatorio errore={errori.nome}>
        <input className={classiInput(errori.nome)} {...campo('nome')} />
      </Campo>
      <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*:first-child]:flex-[2_1_14rem] [&>*:last-child]:flex-[1_1_10rem]">
        <Campo etichetta="Cliente" errore={errori.cliente}>
          <input className={classiInput(errori.cliente)} {...campo('cliente')} />
        </Campo>
        <Campo etichetta="Ore massime al giorno" errore={errori.maxMinutiGiorno} aiuto="Per dipendente; vuoto = nessun limite">
          <input inputMode="decimal" placeholder="es. 8" className={`${classiInput(errori.maxMinutiGiorno)} text-right`} {...campo('maxOre')} />
        </Campo>
      </div>
      <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_9rem]">
        <Campo etichetta="Data inizio" obbligatorio errore={errori.dataInizio}>
          <input type="date" min={DATA_MINIMA} className={classiInput(errori.dataInizio)} {...campo('dataInizio')} />
        </Campo>
        <Campo etichetta="Data fine" errore={errori.dataFine}>
          <input type="date" min={DATA_MINIMA} className={classiInput(errori.dataFine)} {...campo('dataFine')} />
        </Campo>
        {/* Niente <Campo> (che è un <label>): il menu dei colori contiene più pulsanti. */}
        <div className="text-sm">
          <span className="mb-1 block font-ui text-[0.82rem] font-semibold text-gray-600">Colore nel calendario</span>
          <SceltaColore
            valore={modulo.colore}
            onCambia={(colore) => setModulo((m) => ({ ...m, colore }))}
            automatico={coloreProgetto({ id: progetto?.id ?? 0, colore: null })}
            errore={errori.colore}
          />
          {errori.colore && <span className="mt-0.5 block text-xs text-errore">{errori.colore}</span>}
        </div>
      </div>
      <Campo etichetta="Descrizione" errore={errori.descrizione}>
        <textarea rows={3} className={classiInput(errori.descrizione)} placeholder="Oggetto dei lavori, luogo, referenti…" {...campo('descrizione')} maxLength={2000} />
      </Campo>
      <Campo
        etichetta="Commessa SkyTower"
        errore={errori.commessaSkytower}
        aiuto={skytowerAttivo ? 'Codice della commessa in cui inviare la documentazione (scrivi o scegli dai suggerimenti)' : 'Serve il collegamento a SkyTower in Impostazioni per inviare la documentazione'}
      >
        <input className={`${classiInput(errori.commessaSkytower)} font-mono`} list="commesse-skytower" placeholder="es. 101-003" {...campo('commessaSkytower')} />
        <datalist id="commesse-skytower">
          {commesse?.map((c) => (
            <option key={c.codice} value={c.codice}>
              {c.nome}
            </option>
          ))}
        </datalist>
      </Campo>
      {/*
        Preventivo (risposta 1b del 12/12/2026 sera): si scrive con i dati, anche alla creazione. Il riquadro Costo della
        manodopera lo confronta con le ore registrate (barre del consumo) e non ha più un suo modulo.
      */}
      <fieldset className="border-t border-gray-100 pt-3">
        <legend className="mb-2 text-sm font-semibold uppercase text-gray-500">Preventivo</legend>
        <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_12rem]">
          <Campo etichetta="Preventivo manodopera (€ lordi)" errore={errori.preventivoManodoperaCent} aiuto="Es. 12.500,00; vuoto = non impostato">
            <input inputMode="decimal" className={`${classiInput(errori.preventivoManodoperaCent)} text-right`} placeholder="non impostato" {...campo('preventivoEuro')} />
          </Campo>
          <Campo etichetta="Ore preventivate" errore={errori.preventivoOre} aiuto="Es. 400 oppure 120,5; vuoto = non impostate">
            <input inputMode="decimal" className={`${classiInput(errori.preventivoOre)} text-right`} placeholder="non impostate" {...campo('preventivoOre')} />
          </Campo>
        </div>
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-3">
        <div className="flex gap-2">
          {!progetto && <Pulsante onClick={() => naviga('/progetti')}>Annulla</Pulsante>}
          {progetto && onAnnulla && <Pulsante onClick={onAnnulla}>Annulla</Pulsante>}
          <Pulsante type="submit" variante="primario" disabled={invio}>
            {invio ? 'Salvataggio…' : progetto ? 'Salva modifiche' : 'Crea progetto'}
          </Pulsante>
        </div>
      </div>
    </form>
  );
}

/**
 * Dipendenti assegnati (risposte 2a 3a): si aggiungono uno alla volta scegliendo da un
 * campo a ricerca (nome, matricola, codice fiscale); omonimi distinti dal codice fiscale.
 * `onCambio` avvisa la pagina dopo ogni aggiunta, tolta o nomina, per aggiornare gli indicatori.
 */
function DipendentiAssegnati({ progetto, onCambio }: { progetto: Progetto; onCambio?: () => void }) {
  const { dati: assegnati, errore, ricarica } = usaDati<Assegnato[]>(`/api/progetti/${progetto.id}/dipendenti`);
  const { dati: dipendenti } = usaDati<Dipendente[]>('/api/dipendenti');
  const [scelto, setScelto] = useState('');
  const [filtro, setFiltro] = useState('');
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);

  // Nomi distinti dal codice fiscale se due dipendenti si chiamano allo stesso modo.
  const nomi = useMemo(() => nomiSenzaOmonimie(dipendenti ?? assegnati?.map((a) => a.dipendente) ?? []), [dipendenti, assegnati]);
  const giaDentro = new Set((assegnati ?? []).map((a) => a.dipendente.id));
  const opzioni = (dipendenti ?? [])
    .filter((d) => d.stato === 'ATTIVO' && !giaDentro.has(d.id))
    .map((d) => ({ valore: String(d.id), etichetta: nomi.get(d.id) ?? `${d.cognome} ${d.nome}`, dettaglio: dettaglioDipendente(d) }))
    .sort((a, b) => a.etichetta.localeCompare(b.etichetta, 'it'));
  const visibili = (assegnati ?? []).filter((a) => corrisponde(`${a.dipendente.cognome} ${a.dipendente.nome} ${a.dipendente.matricola} ${a.dipendente.codiceFiscale ?? ''} ${a.dipendente.mansione ?? ''}`, filtro));

  const esegui = async (azione: () => Promise<string>) => {
    setMessaggio(null);
    try {
      setMessaggio({ tipo: 'successo', testo: await azione() });
      ricarica();
      onCambio?.();
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    }
  };

  // Giorno 43: HR nomina o toglie il caposquadra del progetto.
  const cambiaCaposquadra = (a: Assegnato, caposquadra: boolean) => {
    const nome = `${a.dipendente.cognome} ${a.dipendente.nome}`;
    esegui(async () => {
      await api.put(`/api/progetti/${progetto.id}/dipendenti/${a.dipendente.id}/caposquadra`, { caposquadra });
      return caposquadra ? `${nome} è caposquadra di ${progetto.codice}: può inserire le ore della squadra su questo progetto` : `${nome} non è più caposquadra di ${progetto.codice}`;
    });
  };

  const aggiungi = () => {
    if (!scelto) return;
    esegui(async () => {
      await api.post(`/api/progetti/${progetto.id}/dipendenti`, { dipendenteId: Number(scelto) });
      setScelto('');
      return `${nomi.get(Number(scelto))} assegnato a ${progetto.codice}`;
    });
  };

  const togli = (a: Assegnato) => {
    const nome = nomi.get(a.dipendente.id) ?? `${a.dipendente.cognome} ${a.dipendente.nome}`;
    const avviso = a.minuti > 0 ? `\nHa già ${formattaOre(a.minuti)} ore sul progetto: restano, ma non potrà registrarne altre.` : '';
    if (!window.confirm(`Togliere ${nome} dal progetto ${progetto.codice}?${avviso}`)) return;
    esegui(async () => {
      await api.delete(`/api/progetti/${progetto.id}/dipendenti/${a.dipendente.id}`);
      return `${nome} tolto da ${progetto.codice}`;
    });
  };

  return (
    <section className="scheda p-3 sm:p-4" aria-labelledby="titolo-assegnati">
      <h2 id="titolo-assegnati" className="mb-1 text-sm font-semibold uppercase text-gray-500">
        Dipendenti assegnati {assegnati && <span className="cifre font-normal normal-case text-gray-400">({assegnati.length})</span>}
      </h2>
      <p className="mb-3 text-xs text-gray-500">Solo i dipendenti assegnati possono avere ore su questo progetto. Chi ha la spunta Caposquadra può inserire le ore della squadra.</p>
      {progetto.stato !== 'CHIUSO' && (
        <div className="mb-3 flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-[1_1_16rem]">
            <SceltaConRicerca
              etichetta="Dipendente da assegnare"
              segnaposto="Cerca per nome, matricola o codice fiscale…"
              opzioni={opzioni}
              valore={scelto}
              onCambia={setScelto}
              vuoto={dipendenti ? 'Nessun dipendente attivo da aggiungere' : 'Caricamento…'}
            />
          </div>
          <Pulsante variante="primario" onClick={aggiungi} disabled={!scelto}>
            Assegna
          </Pulsante>
        </div>
      )}
      {messaggio && (
        <Avviso tipo={messaggio.tipo} className="mb-2">
          {messaggio.testo}
        </Avviso>
      )}
      {errore && <Avviso tipo="errore">{errore}</Avviso>}
      {(assegnati?.length ?? 0) > 5 && (
        <input
          type="search"
          aria-label="Filtra i dipendenti assegnati"
          placeholder="Filtra…"
          className="mb-2 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-marchio focus:outline-none sm:w-64"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
      )}
      {!assegnati && !errore && <Caricamento />}
      <ul className="cifre divide-y divide-gray-100 text-sm">
        {visibili.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
            <Link to={`/dipendenti/${a.dipendente.id}`} className="min-w-0 flex-[1_1_10rem] font-medium text-testo-forte hover:text-marchio hover:underline">
              {nomi.get(a.dipendente.id) ?? `${a.dipendente.cognome} ${a.dipendente.nome}`}
              {a.dipendente.stato === 'CESSATO' && <span className="ml-1 text-xs font-normal text-gray-400">(cessato)</span>}
            </Link>
            <span className="text-xs text-gray-500">matr. {a.dipendente.matricola}</span>
            <span className="font-mono text-xs text-gray-500">{a.dipendente.codiceFiscale}</span>
            <span className="w-16 text-right" title="Ore registrate su questo progetto">
              {formattaOre(a.minuti)} h
            </span>
            <label className="flex cursor-pointer items-center gap-1 text-xs text-gray-700" title="Il caposquadra può inserire le ore dei dipendenti assegnati, solo su questo progetto">
              <input type="checkbox" className="h-3.5 w-3.5 accent-[#0c4577]" checked={a.caposquadra} disabled={a.dipendente.stato === 'CESSATO'} onChange={(e) => cambiaCaposquadra(a, e.target.checked)} />
              Caposquadra
            </label>
            <button type="button" className="rounded px-2 py-0.5 text-xs text-errore hover:bg-[#fdf3f2]" onClick={() => togli(a)}>
              Togli
            </button>
          </li>
        ))}
        {assegnati && visibili.length === 0 && (
          <li className="py-4 text-center text-gray-500">{filtro ? 'Nessuno corrisponde al filtro' : 'Nessun dipendente assegnato: nessuno può registrare ore su questo progetto'}</li>
        )}
      </ul>
    </section>
  );
}

/** Note interne del progetto: solo HR le scrive e le legge. */
function NoteInterne({ progettoId }: { progettoId: number }) {
  const { dati: note, errore, ricarica } = usaDati<NotaProgetto[]>(`/api/note-progetto?progettoId=${progettoId}`);
  const [testo, setTesto] = useState('');
  const [errori, setErrori] = useState<Record<string, string>>({});

  const aggiungi = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/note-progetto', { progettoId, testo });
      setTesto('');
      setErrori({});
      ricarica();
    } catch (err) {
      if (err instanceof ErroreApi) setErrori({ testo: err.campi.testo ?? err.message });
    }
  };

  const elimina = async (n: NotaProgetto) => {
    if (!window.confirm('Eliminare questa nota?')) return;
    await api.delete(`/api/note-progetto/${n.id}`);
    ricarica();
  };

  return (
    <section className="scheda p-3 sm:p-4" aria-labelledby="titolo-note">
      <h2 id="titolo-note" className="mb-1 text-sm font-semibold uppercase text-gray-500">
        Note interne
      </h2>
      <p className="mb-2 text-xs text-gray-500">Visibili solo a HR.</p>
      <form onSubmit={aggiungi} className="flex flex-wrap items-end gap-2" noValidate>
        <Campo etichetta="Nuova nota" errore={errori.testo} className="min-w-0 flex-[1_1_16rem]">
          <textarea rows={2} className={classiInput(errori.testo)} value={testo} onChange={(e) => setTesto(e.target.value)} maxLength={4000} />
        </Campo>
        <Pulsante type="submit" variante="primario" disabled={!testo.trim()}>
          Aggiungi
        </Pulsante>
      </form>
      {errore && <Avviso tipo="errore">{errore}</Avviso>}
      <ul className="mt-3 divide-y divide-gray-100 text-sm">
        {note?.map((n) => (
          <li key={n.id} className="py-2">
            <div className="flex flex-wrap items-baseline gap-2 text-xs text-gray-500">
              <span className="cifre">{formattaData(n.creatoIl.slice(0, 10))}</span>
              <span>{n.autore}</span>
              <button type="button" className="ml-auto rounded px-1.5 text-errore hover:bg-[#fdf3f2]" onClick={() => elimina(n)}>
                Elimina
              </button>
            </div>
            <p className="whitespace-pre-line text-gray-800">{n.testo}</p>
          </li>
        ))}
        {note && note.length === 0 && <li className="py-3 text-center text-gray-500">Nessuna nota</li>}
      </ul>
    </section>
  );
}
