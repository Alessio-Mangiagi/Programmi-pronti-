// "><(((º> sabusabu <º)))><"
/**
 * Dashboard: la prima pagina dopo il login. Mostra subito cosa richiede attenzione.
 *
 * HR: richieste di assenza da approvare, dipendenti con giorni lavorativi senza ore,
 * ore del mese lavorate vs attese per dipendente, ore per progetto, assenze e festività
 * dei prossimi giorni.
 * Dipendente: le proprie ore del mese, i giorni passati senza ore e le proprie
 * segnalazioni (dal Giorno 20 le ore le inserisce solo HR: il dipendente apre il giorno e,
 * se qualcosa non torna, lo segnala), le proprie richieste e assenze.
 * HR (Giorno 20): segnalazioni aperte dei dipendenti, con il clic che apre quel giorno.
 *
 * Dati: GET /api/dashboard (server/rotte/dashboard.ts).
 *
 * Nuova disposizione (04/12/2026, «la dashboard è difficile da consultare»):
 * - in cima «Da fare»: solo le cose con qualcosa da fare, in evidenza; se non c'è nulla una
 *   riga verde. Prima sei riquadri uguali, anche a zero, e non si capiva dove guardare;
 * - riepilogo del mese in una fascia sola (ore, dipendenti in linea e indietro, assenti oggi);
 * - ore per dipendente: i più indietro in cima, ricerca, filtro «solo indietro», prime 10 righe
 *   e «mostra tutti» (con 70 dipendenti era una lista infinita in ordine alfabetico), stato a
 *   parole e giorni senza ore nella riga stessa;
 * - a destra gli elenchi da gestire, poi i prossimi giorni raggruppati per data e le ore per
 *   progetto con barre ordinate; pannelli vuoti nascosti;
 * - avanzamento solo dei progetti che l'hanno dichiarato.
 * Layout in flexbox con a capo automatico (24/11/2026): due colonne su un monitor, una sul telefono.
 *
 * Ogni voce porta al suo elemento (richiesta del 24/11/2026):
 * - richieste e assenze in arrivo → Assenze con quella richiesta aperta (?apri=<id>);
 * - giorni senza ore → Calendario di quel dipendente; il singolo giorno apre l'editor
 *   (?dipendente=&data=&giorno=);
 * - ore del mese per dipendente → Calendario filtrato su di lui;
 * - progetti → pagina del progetto (HR) o Calendario filtrato sul progetto (dipendente);
 * - documentazione da vedere (HR, Giorno 17) → pagina del progetto;
 * - festività → scheda Festività (HR) o Calendario su quel giorno (dipendente).
 *
 * 11/12/2026 (proposte di interfaccia, miglioria 1): nel riquadro "Richieste da approvare" ogni
 * richiesta ha Approva / Rifiuta (componenti/DecisioneRapida.tsx); il nome porta ancora alla
 * pagina della richiesta per i dettagli.
 *
 * 11/12/2026 (miglioria 12): la pagina si aggiorna da sola tornando su Copilota e ogni 5 minuti
 * (usaAggiornamentoAutomatico in usaDati.ts); sotto il titolo l'ora dell'ultimo aggiornamento.
 * Lo stesso vale per le timbrature da confermare (componenti/Timbratura.tsx).
 *
 * 11/12/2026 (orario generale): in «Da fare» la voce «Orari da convalidare» conta i giorni degli
 * ultimi 62 giorni proposti dall'orario generale e non ancora convalidati né scartati
 * (GET /api/orari-generali/proposte) e porta a Presenze sul progetto e sul mese del più vecchio.
 * Se nessuno usa l'orario generale la voce non compare nemmeno fra quelle «in ordine».
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ETICHETTE_ASSENZA } from '../../comune/assenze';
import { aggiungiGiorni, formattaData } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import type { PropostaOrario } from '../../comune/orario-generale';
import { ETICHETTE_ATTESTATO } from '../../comune/documenti';
import { useAuth } from '../auth';
import { COLORE_FESTIVITA, COLORI_ASSENZA, coloreProgetto } from '../colori';
import { AvanzamentoProgetti, type AvanzamentoProgetto } from '../componenti/AvanzamentoProgetti';
import { DecisioneRapida } from '../componenti/DecisioneRapida';
import { GraficiAndamento } from '../componenti/GraficiAndamento';
import { Icona } from '../componenti/icone';
import { linkGiorno } from '../componenti/Segnalazioni';
import { TimbraturaDipendente, TimbratureDaConfermare } from '../componenti/Timbratura';
import { Avviso, Caricamento, classiInput, IntestazionePagina, Pulsante } from '../componenti/ui';
import type { Festivita, StatoAttestato, TipoAssenza, TipoAttestato } from '../tipi';
import { usaAggiornamentoAutomatico, usaDati } from '../usaDati';

type AssenzaBreve = { id: number; tipo: TipoAssenza; dataInizio: string; dataFine: string; minutiPermesso: number | null; dipendente: string };
type RigaDipendente = { id: number; nome: string; oreSettimanali: number; minutiLavorati: number; minutiAttesi: number; giorniSenzaOre: string[] };
type DatiDashboard = {
  oggi: string;
  mese: { da: string; a: string };
  totaleMinuti: number;
  totaleAttesi: number;
  perDipendente: RigaDipendente[];
  perProgetto: { id: number; codice: string; nome: string; colore: string | null; minuti: number }[];
  richiesteInAttesa: (AssenzaBreve & { creatoIl: string })[];
  prossimeAssenze: AssenzaBreve[];
  prossimeFestivita: Festivita[];
  /** Solo HR: attestati scaduti o in scadenza entro 30 giorni (vuoto per il dipendente). */
  attestatiDaRinnovare: { id: number; tipo: TipoAttestato; titolo: string; dataScadenza: string; stato: StatoAttestato; dipendenteId: number; dipendente: string }[];
  /** Giorno 20: HR le aperte (la più vecchia prima), il dipendente le sue ultime 10. */
  segnalazioni: { id: number; data: string; testo: string; stato: 'APERTA' | 'RISOLTA'; rispostaHr: string | null; creatoIl: string; dipendenteId: number; dipendente: string }[];
  /** Solo HR (Giorno 29): percentuali di avanzamento dichiarate, per progetto non chiuso. */
  avanzamentoProgetti: AvanzamentoProgetto[];
  /** Solo HR (Giorno 17): documentazione di progetto caricata e non ancora vista, la più vecchia prima. */
  documentazioneDaVedere: {
    id: number; titolo: string; data: string; percentuale: number | null; conFile: boolean; autore: string;
    progetto: { id: number; codice: string; colore: string | null };
  }[];
};

const nomeMese = (iso: string) => new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00`));
const soloMese = (iso: string) => new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(new Date(`${iso}T12:00:00`));
const periodo = (a: AssenzaBreve) =>
  a.tipo === 'PERMESSO' ? `${formattaData(a.dataInizio)} · ${formattaOre(a.minutiPermesso ?? 0)} h` : a.dataInizio === a.dataFine ? formattaData(a.dataInizio) : `${formattaData(a.dataInizio)} → ${formattaData(a.dataFine)}`;
const plurale = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;

/* ---------- Stato delle ore: una soglia sola per barre, etichette e filtro ---------- */

type Stato = 'in-linea' | 'indietro' | 'molto-indietro' | 'nessuna-attesa';
const percentualeDi = (d: { minutiLavorati: number; minutiAttesi: number }) => (d.minutiAttesi ? Math.round((d.minutiLavorati / d.minutiAttesi) * 100) : null);
function statoDi(d: { minutiLavorati: number; minutiAttesi: number }): Stato {
  const p = percentualeDi(d);
  if (p == null) return 'nessuna-attesa';
  return p >= 95 ? 'in-linea' : p >= 75 ? 'indietro' : 'molto-indietro';
}
const STATI: Record<Stato, { etichetta: string; barra: string; testo: string; sfondo: string }> = {
  'in-linea': { etichetta: 'In linea', barra: 'bg-marchio-verde', testo: 'text-verde-testo', sfondo: 'bg-[#e7f4ea]' },
  indietro: { etichetta: 'Indietro', barra: 'bg-[#e9c46a]', testo: 'text-[#6b4a00]', sfondo: 'bg-[#fdf1d6]' },
  'molto-indietro': { etichetta: 'Molto indietro', barra: 'bg-[#e07a6e]', testo: 'text-[#8e2a1f]', sfondo: 'bg-[#fbe4e1]' },
  'nessuna-attesa': { etichetta: '—', barra: 'bg-gray-300', testo: 'text-gray-500', sfondo: 'bg-gray-100' },
};
const daSistemare = (d: RigaDipendente) => statoDi(d) === 'indietro' || statoDi(d) === 'molto-indietro' || d.giorniSenzaOre.length > 0;

/** Barra lavorato/atteso con la percentuale accanto; oltre il 100% resta piena. */
function Barra({ lavorati, attesi, larga }: { lavorati: number; attesi: number; larga?: boolean }) {
  const p = percentualeDi({ minutiLavorati: lavorati, minutiAttesi: attesi });
  const stato = statoDi({ minutiLavorati: lavorati, minutiAttesi: attesi });
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className={`h-2 overflow-hidden rounded-full bg-gray-200 ${larga ? 'flex-1' : 'w-20 sm:w-28 4xl:w-44'}`} aria-hidden="true">
        <div className={`h-full rounded-full ${STATI[stato].barra}`} style={{ width: `${Math.min(100, p ?? 0)}%` }} />
      </div>
      <span className="cifre w-11 shrink-0 text-right text-xs font-semibold text-gray-600">{p == null ? '—' : `${p}%`}</span>
    </div>
  );
}

const Pastiglia = ({ stato }: { stato: Stato }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[0.72rem] font-semibold ${STATI[stato].sfondo} ${STATI[stato].testo}`}>{STATI[stato].etichetta}</span>
);

/* ---------- Mattoni della pagina ---------- */

function Pannello({ titolo, conteggio, azione, children, id, senzaMargine }: { titolo: string; conteggio?: number; azione?: ReactNode; children: ReactNode; id?: string; senzaMargine?: boolean }) {
  return (
    <section id={id} className="scheda min-w-0 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-gray-100 px-4 py-2.5">
        <h2 className="flex items-center gap-2 font-display text-[0.98rem] font-medium text-marchio">
          {titolo}
          {conteggio != null && <span className="cifre rounded-full bg-ghiaccio px-2 py-0.5 font-ui text-xs font-semibold text-marchio">{conteggio}</span>}
        </h2>
        {azione}
      </div>
      <div className={senzaMargine ? '' : 'p-3'}>{children}</div>
    </section>
  );
}

/** Riga di elenco che porta a un'altra pagina: tutta la riga è cliccabile. */
const RigaLink = ({ a, children }: { a: string; children: ReactNode }) => (
  <li>
    <Link to={a} className="-mx-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1 py-1.5 transition-colors hover:bg-ghiaccio focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marchio-chiaro">
      {children}
    </Link>
  </li>
);

/** Stile dei collegamenti dentro il testo (nomi, giorni). */
const LINK = 'rounded text-marchio hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marchio-chiaro';
const LINK_AZIONE = 'text-sm text-marchio hover:underline';

/** Porta a un pannello della stessa pagina. */
const scorriA = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

const ChipAssenza = ({ tipo }: { tipo: TipoAssenza }) => (
  <span className="rounded border px-1.5 py-0.5 text-xs" style={{ backgroundColor: COLORI_ASSENZA[tipo].sfondo, color: COLORI_ASSENZA[tipo].testo, borderColor: COLORI_ASSENZA[tipo].bordo }}>
    {ETICHETTE_ASSENZA[tipo]}
  </span>
);

type Azione = { chiave: string; numero: number; titolo: string; testo: string; a?: string; vai?: () => void };

/** Una cosa da fare: numero grande, cosa significa e dove si risolve. */
function CosaDaFare({ azione }: { azione: Azione }) {
  const corpo = (
    <span className="scheda scheda-attiva flex h-full items-center gap-3 border-l-4 !border-l-[#e9c46a] px-4 py-3">
      <span className="cifre font-display text-[1.9rem] font-medium leading-none text-[#6b4a00]">{azione.numero}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-ui text-sm font-semibold text-testo-forte">{azione.titolo}</span>
        <span className="block text-xs text-gray-500">{azione.testo}</span>
      </span>
      <Icona nome="destra" dimensione={16} className="shrink-0 text-marchio" aria-hidden="true" />
    </span>
  );
  const classi = 'min-w-0 flex-[1_1_14rem] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marchio-chiaro rounded-lg';
  if (azione.a) return <Link to={azione.a} className={classi}>{corpo}</Link>;
  return <button type="button" onClick={azione.vai} className={classi}>{corpo}</button>;
}

/** Fascia «Da fare»: le azioni con qualcosa dentro; se non ce ne sono, una riga verde. */
function DaFare({ azioni, controllate }: { azioni: Azione[]; controllate: string[] }) {
  return (
    <section aria-label="Da fare" className="mb-5">
      <div className="sopratitolo mb-2">Da fare</div>
      {azioni.length > 0 ? (
        <>
          <div className="flex flex-wrap gap-3">
            {azioni.map((a) => <CosaDaFare key={a.chiave} azione={a} />)}
          </div>
          {controllate.length > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-500">
              <Icona nome="spunta" dimensione={14} className="text-verde-testo" aria-hidden="true" /> In ordine: {controllate.join(' · ')}
            </p>
          )}
        </>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-[#cfe8d6] bg-[#f1f9f3] px-4 py-3 text-sm text-verde-testo">
          <Icona nome="spunta" dimensione={18} aria-hidden="true" />
          <span>
            <b className="font-semibold">Tutto in ordine.</b> Nessuna cosa da fare: {controllate.join(', ')}.
          </span>
        </div>
      )}
    </section>
  );
}

/** Un numero della fascia di riepilogo. */
function Cifra({ etichetta, valore, dettaglio, vai, a }: { etichetta: string; valore: ReactNode; dettaglio?: ReactNode; vai?: () => void; a?: string }) {
  const corpo = (
    <>
      <span className="block font-ui text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-gray-500">{etichetta}</span>
      <span className="cifre block font-display text-[1.45rem] font-medium leading-tight text-testo-forte">{valore}</span>
      {dettaglio && <span className="block truncate text-xs text-gray-500">{dettaglio}</span>}
    </>
  );
  const classi = 'block min-w-0 flex-[1_1_9rem] px-4 py-3 text-left';
  if (a) return <Link to={a} className={`${classi} transition-colors hover:bg-ghiaccio`}>{corpo}</Link>;
  if (vai) return <button type="button" onClick={vai} className={`${classi} transition-colors hover:bg-ghiaccio`}>{corpo}</button>;
  return <div className={classi}>{corpo}</div>;
}

/* ---------- Ore per dipendente (HR) ---------- */

const RIGHE_INIZIALI = 10;
type Filtro = 'tutti' | 'da-sistemare';
type Ordine = 'stato' | 'nome' | 'ore';

function OrePerDipendente({ righe, mese, filtroIniziale, onFiltro }: { righe: RigaDipendente[]; mese: string; filtroIniziale: Filtro; onFiltro: (f: Filtro) => void }) {
  const [testo, setTesto] = useState('');
  const [ordine, setOrdine] = useState<Ordine>('stato');
  const [tutte, setTutte] = useState(false);
  const filtro = filtroIniziale;
  const elenco = useMemo(() => {
    const cerca = testo.trim().toLowerCase();
    const base = righe.filter((d) => (filtro === 'tutti' || daSistemare(d)) && (!cerca || d.nome.toLowerCase().includes(cerca)));
    // «Prima chi è indietro»: giorni senza ore, poi gravità dello stato, poi percentuale; chi è in linea per nome.
    const gravita = (d: RigaDipendente) => ({ 'molto-indietro': 0, indietro: 1, 'nessuna-attesa': 2, 'in-linea': 3 })[statoDi(d)];
    const perc = (d: RigaDipendente) => (statoDi(d) === 'in-linea' ? 0 : (percentualeDi(d) ?? 0));
    const perNome = (a: RigaDipendente, b: RigaDipendente) => a.nome.localeCompare(b.nome, 'it');
    return [...base].sort((a, b) =>
      ordine === 'nome' ? perNome(a, b) : ordine === 'ore' ? b.minutiLavorati - a.minutiLavorati : b.giorniSenzaOre.length - a.giorniSenzaOre.length || gravita(a) - gravita(b) || perc(a) - perc(b) || perNome(a, b),
    );
  }, [righe, testo, filtro, ordine]);
  const visibili = tutte || testo ? elenco : elenco.slice(0, RIGHE_INIZIALI);
  const quanteDaSistemare = righe.filter(daSistemare).length;
  const bottoneFiltro = (valore: Filtro, etichetta: string) => (
    <button
      type="button"
      onClick={() => onFiltro(valore)}
      aria-pressed={filtro === valore}
      className={`px-3 py-1.5 font-ui text-xs font-semibold transition-colors first:rounded-l last:rounded-r ${filtro === valore ? 'bg-marchio text-white' : 'bg-white text-gray-600 hover:bg-ghiaccio'}`}
    >
      {etichetta}
    </button>
  );

  return (
    <Pannello titolo={`Ore di ${mese} per dipendente`} conteggio={righe.length} id="ore-dipendenti" senzaMargine>
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-3 py-2">
        <input
          type="search"
          value={testo}
          onChange={(e) => setTesto(e.target.value)}
          placeholder="Cerca un dipendente…"
          aria-label="Cerca un dipendente"
          className={`${classiInput()} !w-auto min-w-0 flex-[1_1_12rem] !py-1.5 text-sm`}
        />
        <div className="inline-flex overflow-hidden rounded border border-gray-300" role="group" aria-label="Quali dipendenti">
          {bottoneFiltro('tutti', 'Tutti')}
          {bottoneFiltro('da-sistemare', `Da sistemare (${quanteDaSistemare})`)}
        </div>
        <label className="flex items-center gap-1.5 text-xs text-gray-500">
          Ordina
          <select value={ordine} onChange={(e) => setOrdine(e.target.value as Ordine)} className="rounded border border-gray-300 bg-white px-2 py-1.5 text-xs text-testo focus:outline-none focus:ring-2 focus:ring-marchio-chiaro">
            <option value="stato">prima chi è indietro</option>
            <option value="nome">per nome</option>
            <option value="ore">per ore lavorate</option>
          </select>
        </label>
      </div>

      {elenco.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-gray-500">{filtro === 'da-sistemare' && !testo ? 'Nessun dipendente da sistemare: tutti in linea.' : 'Nessun dipendente trovato.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="cifre w-full text-sm">
            <thead>
              <tr className="intestazione-tabella">
                <th className="px-3 py-2 text-left">Dipendente</th>
                <th className="px-2 py-2 text-right">Lavorate</th>
                <th className="hidden px-2 py-2 text-right sm:table-cell">Attese</th>
                <th className="px-3 py-2 text-left">Avanzamento</th>
                <th className="hidden px-3 py-2 text-left md:table-cell">Stato</th>
              </tr>
            </thead>
            <tbody>
              {visibili.map((d) => {
                const stato = statoDi(d);
                return (
                  <tr key={d.id} className="border-t border-gray-100 transition-colors hover:bg-ghiaccio">
                    <td className="px-3 py-2">
                      <Link className={`font-medium ${LINK}`} to={`/calendario?dipendente=${d.id}`}>
                        {d.nome}
                      </Link>
                      {d.giorniSenzaOre.length > 0 && (
                        <Link
                          to={`/calendario?dipendente=${d.id}&data=${d.giorniSenzaOre[0]}`}
                          className="ml-2 inline-block rounded-full bg-[#fdf1d6] px-2 py-0.5 text-[0.72rem] font-semibold text-[#6b4a00] hover:underline"
                          title={`Giorni senza ore: ${d.giorniSenzaOre.map((g) => formattaData(g).slice(0, 5)).join(', ')}`}
                        >
                          {plurale(d.giorniSenzaOre.length, 'giorno senza ore', 'giorni senza ore')}
                        </Link>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right font-semibold text-testo-forte">{formattaOre(d.minutiLavorati)}</td>
                    <td className="hidden px-2 py-2 text-right text-gray-500 sm:table-cell">{formattaOre(d.minutiAttesi)}</td>
                    <td className="px-3 py-2">
                      <Barra lavorati={d.minutiLavorati} attesi={d.minutiAttesi} />
                    </td>
                    <td className="hidden px-3 py-2 md:table-cell">
                      <Pastiglia stato={stato} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!testo && elenco.length > RIGHE_INIZIALI && (
        <div className="border-t border-gray-100 px-3 py-2 text-center">
          <button type="button" className={`${LINK_AZIONE} font-semibold`} onClick={() => setTutte((v) => !v)}>
            {tutte ? 'Mostra meno' : `Mostra tutti (${elenco.length})`}
          </button>
        </div>
      )}
    </Pannello>
  );
}

/* ---------- Pannelli comuni ---------- */

/** Ore del mese per progetto: barre orizzontali in proporzione al progetto con più ore. */
function OrePerProgetto({ progetti, admin, titolo }: { progetti: DatiDashboard['perProgetto']; admin: boolean; titolo: string }) {
  if (!progetti.length) return null;
  const massimo = Math.max(...progetti.map((p) => p.minuti));
  return (
    <Pannello titolo={titolo} conteggio={progetti.length}>
      <ul className="space-y-0.5 text-sm">
        {progetti.map((p) => (
          <li key={p.id}>
            <Link
              to={admin ? `/progetti/${p.id}` : `/calendario?progetto=${p.id}`}
              className="-mx-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded px-1 py-1.5 transition-colors hover:bg-ghiaccio focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marchio-chiaro"
              title={admin ? `Apri il progetto ${p.nome}` : `Le tue ore su ${p.nome}`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: coloreProgetto(p) }} />
                <b className="shrink-0 font-semibold text-testo-forte">{p.codice}</b>
                <span className="min-w-0 truncate text-gray-600">{p.nome}</span>
              </span>
              <b className="cifre text-right font-semibold text-testo-forte">{formattaOre(p.minuti)}</b>
              <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
                <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (p.minuti / massimo) * 100)}%`, backgroundColor: coloreProgetto(p) }} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Pannello>
  );
}

/** Assenze e festività dei prossimi 14 giorni, raggruppate per giorno d'inizio. */
function ProssimiGiorni({ dati, admin }: { dati: DatiDashboard; admin: boolean }) {
  const domani = aggiungiGiorni(dati.oggi, 1);
  const voci = [
    ...dati.prossimeAssenze.map((a) => ({ chiave: `a${a.id}`, data: a.dataInizio < dati.oggi ? dati.oggi : a.dataInizio, assenza: a, festa: null as Festivita | null })),
    ...dati.prossimeFestivita.map((f) => ({ chiave: `f${f.id}`, data: f.data, assenza: null as AssenzaBreve | null, festa: f })),
  ].sort((x, y) => x.data.localeCompare(y.data));
  const gruppi = new Map<string, typeof voci>();
  for (const v of voci) gruppi.set(v.data, [...(gruppi.get(v.data) ?? []), v]);
  const titoloGiorno = (g: string) =>
    g === dati.oggi ? 'Oggi' : g === domani ? 'Domani' : new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${g}T12:00:00`));

  return (
    <Pannello titolo="Prossimi giorni" azione={<Link className={LINK_AZIONE} to={admin ? '/assenze?scheda=tutte' : '/assenze'}>Assenze →</Link>}>
      {voci.length === 0 ? (
        <p className="text-sm text-gray-500">Nessuna assenza o festività in programma.</p>
      ) : (
        <div className="space-y-3">
          {[...gruppi.entries()].map(([giorno, elenco]) => (
            <div key={giorno}>
              <div className="mb-0.5 font-ui text-xs font-semibold text-gray-500 first-letter:uppercase">{titoloGiorno(giorno)}</div>
              <ul className="text-sm">
                {elenco.map((v) =>
                  v.assenza ? (
                    <RigaLink key={v.chiave} a={`/assenze?apri=${v.assenza.id}`}>
                      <ChipAssenza tipo={v.assenza.tipo} />
                      {admin && <span className="font-medium text-testo-forte">{v.assenza.dipendente}</span>}
                      <span className="text-gray-500">{periodo(v.assenza)}</span>
                    </RigaLink>
                  ) : (
                    <RigaLink key={v.chiave} a={admin ? '/assenze?scheda=festivita' : `/calendario?data=${v.festa!.data}`}>
                      <span className="rounded px-1.5 py-0.5 text-xs" style={{ backgroundColor: COLORE_FESTIVITA.sfondo, color: COLORE_FESTIVITA.testo }}>
                        Festività
                      </span>
                      <span className="text-testo-forte">{v.festa!.descrizione}</span>
                    </RigaLink>
                  ),
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Pannello>
  );
}

/* ---------- Pagina ---------- */

export function Dashboard() {
  const { admin } = useAuth();
  const { dati, errore, caricamento, ricarica } = usaDati<DatiDashboard>('/api/dashboard');
  usaAggiornamentoAutomatico(ricarica);
  // Ora dell'ultimo caricamento riuscito, mostrata sotto il titolo.
  const [aggiornata, setAggiornata] = useState<string | null>(null);
  useEffect(() => {
    if (dati) setAggiornata(new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date()));
  }, [dati]);

  if (errore) return <Avviso tipo="errore">Impossibile caricare la dashboard: {errore}</Avviso>;
  if (caricamento && !dati) return <Caricamento />;
  if (!dati) return null;
  return admin ? <DashboardHr dati={dati} ricarica={ricarica} aggiornata={aggiornata} /> : <DashboardDipendente dati={dati} ricarica={ricarica} aggiornata={aggiornata} />;
}

/** "Situazione di dicembre 2026 al 11/12/2026 · aggiornata alle 10:32". */
const sottotitolo = (dati: DatiDashboard, aggiornata: string | null) =>
  `Situazione di ${nomeMese(dati.oggi)} al ${formattaData(dati.oggi)}${aggiornata ? ` · aggiornata alle ${aggiornata}` : ''}`;

function DashboardHr({ dati, ricarica, aggiornata }: { dati: DatiDashboard; ricarica: () => void; aggiornata: string | null }) {
  const [filtro, setFiltro] = useState<Filtro>('tutti');
  const conGiorniMancanti = dati.perDipendente.filter((d) => d.giorniSenzaOre.length);
  const giorniMancanti = conGiorniMancanti.reduce((s, d) => s + d.giorniSenzaOre.length, 0);
  const assentiOggi = dati.prossimeAssenze.filter((a) => a.dataInizio <= dati.oggi && dati.oggi <= a.dataFine);
  const inLinea = dati.perDipendente.filter((d) => statoDi(d) === 'in-linea').length;
  const indietro = dati.perDipendente.filter((d) => statoDi(d) === 'indietro' || statoDi(d) === 'molto-indietro').length;
  const scaduti = dati.attestatiDaRinnovare.filter((a) => a.stato === 'SCADUTO').length;
  const progettiConAvanzamento = dati.avanzamentoProgetti.filter((p) => p.punti.length > 0);
  // Giorni dell'orario generale da convalidare (fino a oggi), riletti a ogni aggiornamento della pagina.
  const { dati: orari, ricarica: ricaricaOrari } = usaDati<{ proposte: PropostaOrario[] }>(`/api/orari-generali/proposte?da=${aggiungiGiorni(dati.oggi, -61)}&a=${dati.oggi}`);
  useEffect(() => {
    if (aggiornata) ricaricaOrari();
  }, [aggiornata]);
  const daConvalidare = (orari?.proposte ?? []).filter((p) => !p.futura);
  const piuVecchia = daConvalidare[0];
  const mostraDaSistemare = () => {
    setFiltro('da-sistemare');
    scorriA('ore-dipendenti')();
  };

  // Le voci di «Da fare»: con qualcosa dentro vanno in evidenza, a zero finiscono in «In ordine».
  const voci: (Azione & { nomeInOrdine: string })[] = [
    { chiave: 'richieste', numero: dati.richiesteInAttesa.length, titolo: 'Richieste da approvare', testo: 'ferie, permessi e malattie da decidere', vai: scorriA('richieste'), nomeInOrdine: 'richieste' },
    { chiave: 'giorni', numero: giorniMancanti, titolo: 'Giorni senza ore', testo: `${plurale(conGiorniMancanti.length, 'dipendente', 'dipendenti')}, fino a ieri`, vai: mostraDaSistemare, nomeInOrdine: 'giorni senza ore' },
    { chiave: 'segnalazioni', numero: dati.segnalazioni.length, titolo: 'Segnalazioni aperte', testo: 'dai dipendenti, da verificare', vai: scorriA('segnalazioni'), nomeInOrdine: 'segnalazioni' },
    { chiave: 'attestati', numero: dati.attestatiDaRinnovare.length, titolo: 'Attestati da rinnovare', testo: scaduti ? `${scaduti} già scaduti, gli altri entro 30 giorni` : 'in scadenza entro 30 giorni', vai: scorriA('attestati-da-rinnovare'), nomeInOrdine: 'attestati' },
    ...(daConvalidare.length
      ? [
          {
            chiave: 'orari',
            numero: daConvalidare.length,
            titolo: 'Orari da convalidare',
            testo: `orario generale, ${plurale(new Set(daConvalidare.map((p) => p.progettoId)).size, 'progetto', 'progetti')}`,
            a: `/presenze?progetto=${piuVecchia.progettoId}&mese=${piuVecchia.data.slice(0, 7)}`,
            nomeInOrdine: 'orari generali',
          },
        ]
      : []),
    { chiave: 'documentazione', numero: dati.documentazioneDaVedere.length, titolo: 'Documentazione da vedere', testo: `su ${plurale(new Set(dati.documentazioneDaVedere.map((d) => d.progetto.id)).size, 'progetto', 'progetti')}`, vai: scorriA('documentazione-da-vedere'), nomeInOrdine: 'documentazione' },
  ];
  const azioni = voci.filter((v) => v.numero > 0);
  const controllate = voci.filter((v) => v.numero === 0).map((v) => v.nomeInOrdine);

  return (
    <>
      <IntestazionePagina titolo="Dashboard HR" sottotitolo={sottotitolo(dati, aggiornata)} azioni={<Pulsante onClick={ricarica}>Aggiorna</Pulsante>} />

      {/* Giorno 42: HR conferma o rifiuta le timbrature. */}
      <TimbratureDaConfermare onCambio={ricarica} />

      <DaFare azioni={azioni} controllate={controllate} />

      {/* Riepilogo del mese in una fascia sola. */}
      <section aria-label="Riepilogo del mese" className="scheda mb-5 flex flex-wrap divide-gray-100 sm:divide-x">
        <div className="min-w-0 flex-[2_1_16rem] px-4 py-3">
          <span className="block font-ui text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-gray-500">Ore di {soloMese(dati.oggi)}</span>
          <span className="cifre block font-display text-[1.45rem] font-medium leading-tight text-testo-forte">
            {formattaOre(dati.totaleMinuti)} <span className="font-sans text-sm font-normal text-gray-500">su {formattaOre(dati.totaleAttesi)} attese</span>
          </span>
          <div className="mt-1.5">
            <Barra lavorati={dati.totaleMinuti} attesi={dati.totaleAttesi} larga />
          </div>
        </div>
        <Cifra etichetta="In linea" valore={<span className="text-verde-testo">{inLinea}</span>} dettaglio={`su ${plurale(dati.perDipendente.length, 'dipendente', 'dipendenti')}`} />
        <Cifra etichetta="Indietro" valore={<span className={indietro ? 'text-[#8e2a1f]' : ''}>{indietro}</span>} dettaglio={indietro ? 'clic per vederli' : 'nessuno'} vai={indietro ? mostraDaSistemare : undefined} />
        <Cifra etichetta="Assenti oggi" valore={assentiOggi.length} dettaglio={assentiOggi.map((a) => a.dipendente).join(', ') || 'nessuno'} a="/assenze?scheda=tutte" />
      </section>

      <div className="flex flex-wrap items-start gap-4">
        {/* Colonna principale: le ore. */}
        <div className="flex min-w-0 flex-[2_1_36rem] flex-col gap-4">
          <OrePerDipendente righe={dati.perDipendente} mese={soloMese(dati.oggi)} filtroIniziale={filtro} onFiltro={setFiltro} />
          {progettiConAvanzamento.length > 0 && (
            <Pannello titolo="Avanzamento dei progetti" id="avanzamento-progetti" azione={<Link className={LINK_AZIONE} to="/progetti">Tutti i progetti →</Link>}>
              <AvanzamentoProgetti progetti={progettiConAvanzamento} />
              {progettiConAvanzamento.length < dati.avanzamentoProgetti.length && (
                <p className="mt-2 text-xs text-gray-500">
                  {plurale(dati.avanzamentoProgetti.length - progettiConAvanzamento.length, 'altro progetto aperto non ha', 'altri progetti aperti non hanno')} ancora un avanzamento dichiarato.
                </p>
              )}
            </Pannello>
          )}
          {/* 11/12/2026 (proposta di interfaccia 9): ore lavorate e attese e ore per progetto sugli ultimi 12 mesi. */}
          <GraficiAndamento />
        </div>

        {/* Colonna laterale: cosa gestire, poi i prossimi giorni e i progetti. */}
        <div className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4">
          {dati.richiesteInAttesa.length > 0 && (
            <Pannello titolo="Richieste da approvare" conteggio={dati.richiesteInAttesa.length} id="richieste" azione={<Link className={LINK_AZIONE} to="/assenze">Assenze →</Link>}>
              <ul className="divide-y divide-gray-100 text-sm">
                {dati.richiesteInAttesa.map((a) => (
                  // Riga divisa in due: a sinistra il collegamento alla richiesta, a destra la decisione
                  // rapida (un pulsante dentro un collegamento non è valido e aprirebbe la pagina).
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                    <Link to={`/assenze?apri=${a.id}`} className="-mx-1 flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1 py-0.5 transition-colors hover:bg-ghiaccio focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marchio-chiaro">
                      <ChipAssenza tipo={a.tipo} />
                      <span className="font-medium text-testo-forte">{a.dipendente}</span>
                      <span className="basis-full text-xs text-gray-500">
                        {periodo(a)} · chiesta il {formattaData(a.creatoIl.slice(0, 10))}
                      </span>
                    </Link>
                    <DecisioneRapida id={a.id} descrizione={`${ETICHETTE_ASSENZA[a.tipo]} di ${a.dipendente}, ${periodo(a)}`} onFatto={ricarica} />
                  </li>
                ))}
              </ul>
            </Pannello>
          )}

          {conGiorniMancanti.length > 0 && (
            <Pannello titolo="Giorni senza ore (fino a ieri)" conteggio={giorniMancanti} id="giorni-senza-ore">
              <ul className="divide-y divide-gray-100 text-sm">
                {conGiorniMancanti.map((d) => (
                  <li key={d.id} className="py-1.5">
                    {/* Nome → calendario del dipendente sul primo giorno mancante; giorno → editor di quel giorno. */}
                    <Link className={`font-medium ${LINK}`} to={`/calendario?dipendente=${d.id}&data=${d.giorniSenzaOre[0]}`}>
                      {d.nome}
                    </Link>
                    <span className="ml-2 text-xs text-gray-500">{plurale(d.giorniSenzaOre.length, 'giorno', 'giorni')}:</span>{' '}
                    {d.giorniSenzaOre.map((g, i) => (
                      <span key={g}>
                        {i > 0 && ', '}
                        <Link className={`cifre ${LINK}`} to={`/calendario?dipendente=${d.id}&data=${g}&giorno=${g}`} title={`Registra le ore del ${formattaData(g)}`}>
                          {formattaData(g).slice(0, 5)}
                        </Link>
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </Pannello>
          )}

          {dati.segnalazioni.length > 0 && (
            <Pannello titolo="Segnalazioni dei dipendenti" conteggio={dati.segnalazioni.length} id="segnalazioni">
              <ul className="divide-y divide-gray-100 text-sm">
                {dati.segnalazioni.map((s) => (
                  <RigaLink key={s.id} a={linkGiorno(s)}>
                    <span className="font-medium text-testo-forte">{s.dipendente}</span>
                    <span className="cifre text-xs text-gray-500">{formattaData(s.data)}</span>
                    <span className="min-w-0 basis-full truncate text-gray-600">{s.testo}</span>
                  </RigaLink>
                ))}
              </ul>
            </Pannello>
          )}

          {dati.attestatiDaRinnovare.length > 0 && (
            <Pannello titolo="Attestati da rinnovare" conteggio={dati.attestatiDaRinnovare.length} id="attestati-da-rinnovare">
              <ul className="divide-y divide-gray-100 text-sm">
                {dati.attestatiDaRinnovare.map((a) => (
                  <RigaLink key={a.id} a={`/dipendenti/${a.dipendenteId}?scheda=attestati`}>
                    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${a.stato === 'SCADUTO' ? 'bg-[#fbe4e1] text-[#8e2a1f]' : 'bg-[#fdf1d6] text-[#6b4a00]'}`}>
                      {a.stato === 'SCADUTO' ? 'Scaduto' : 'In scadenza'}
                    </span>
                    <span className="font-medium text-testo-forte">{a.dipendente}</span>
                    <span className="cifre ml-auto text-xs text-gray-500">{formattaData(a.dataScadenza)}</span>
                    <span className="basis-full text-xs text-gray-600">
                      {a.titolo} · {ETICHETTE_ATTESTATO[a.tipo]}
                    </span>
                  </RigaLink>
                ))}
              </ul>
            </Pannello>
          )}

          {dati.documentazioneDaVedere.length > 0 && (
            <Pannello titolo="Documentazione da vedere" conteggio={dati.documentazioneDaVedere.length} id="documentazione-da-vedere">
              <ul className="divide-y divide-gray-100 text-sm">
                {dati.documentazioneDaVedere.map((d) => (
                  <RigaLink key={d.id} a={`/progetti/${d.progetto.id}`}>
                    <span className="inline-flex items-center gap-1.5 font-medium text-testo-forte">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: coloreProgetto(d.progetto) }} />
                      {d.progetto.codice}
                    </span>
                    <span className="min-w-0 text-gray-700">{d.titolo}</span>
                    {d.percentuale != null && <span className="cifre rounded bg-ghiaccio px-1.5 text-xs font-semibold text-marchio">{d.percentuale}%</span>}
                    {d.conFile && <Icona nome="allegato" dimensione={14} className="text-gray-500" aria-label="con file" />}
                    <span className="basis-full text-xs text-gray-500">
                      {d.autore} · {formattaData(d.data)}
                    </span>
                  </RigaLink>
                ))}
              </ul>
            </Pannello>
          )}

          <ProssimiGiorni dati={dati} admin />
          <OrePerProgetto progetti={dati.perProgetto} admin titolo={`Ore per progetto a ${soloMese(dati.oggi)}`} />
        </div>
      </div>
    </>
  );
}

function DashboardDipendente({ dati, ricarica, aggiornata }: { dati: DatiDashboard; ricarica: () => void; aggiornata: string | null }) {
  const { utente } = useAuth();
  const io = dati.perDipendente[0];
  const stato = io ? statoDi(io) : 'nessuna-attesa';
  const mancano = io ? Math.max(0, io.minutiAttesi - io.minutiLavorati) : 0;
  const giorni = io?.giorniSenzaOre ?? [];

  return (
    <>
      <IntestazionePagina titolo={`Ciao, ${utente?.nomeVisualizzato}`} sottotitolo={sottotitolo(dati, aggiornata)} azioni={<Pulsante onClick={ricarica}>Aggiorna</Pulsante>} />

      {/* Giorno 42: il dipendente timbra entrata e uscita. */}
      <TimbraturaDipendente />

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[2_1_32rem] flex-col gap-4">
          {/* Le mie ore: il numero che conta, grande, con lo stato a parole. */}
          {io && (
            <section className="scheda min-w-0 px-5 py-4" aria-label="Le mie ore del mese">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="sopratitolo">Le mie ore di {soloMese(dati.oggi)}</div>
                  <div className="cifre mt-1 font-display text-[2.2rem] font-medium leading-none text-testo-forte">
                    {formattaOre(io.minutiLavorati)} <span className="font-sans text-base font-normal text-gray-500">su {formattaOre(io.minutiAttesi)} attese</span>
                  </div>
                </div>
                <Pastiglia stato={stato} />
              </div>
              <div className="mt-3">
                <Barra lavorati={io.minutiLavorati} attesi={io.minutiAttesi} larga />
              </div>
              <p className="mt-2 text-xs text-gray-500">
                {stato === 'in-linea' || stato === 'nessuna-attesa' ? 'Sei in linea con le ore previste finora.' : `Mancano ${formattaOre(mancano)} h rispetto alle ore previste fino a ieri.`}{' '}
                <Link className={LINK} to="/calendario">
                  Apri il calendario →
                </Link>
              </p>
            </section>
          )}

          <Pannello titolo="Giorni passati senza ore" conteggio={giorni.length || undefined} id="giorni-senza-ore">
            {giorni.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-verde-testo">
                <Icona nome="spunta" dimensione={16} aria-hidden="true" /> Tutto in ordine: nessun giorno lavorativo senza ore.
              </p>
            ) : (
              <>
                {/* Giorno 20: le ore le inserisce HR; il dipendente apre il giorno e segnala. */}
                <p className="mb-2 text-sm text-gray-600">Le ore le inserisce HR. Se in uno di questi giorni hai lavorato, aprilo e manda una segnalazione.</p>
                <ul className="divide-y divide-gray-100 text-sm">
                  {giorni.map((g) => (
                    <RigaLink key={g} a={`/calendario?data=${g}&giorno=${g}`}>
                      <span className="capitalize">{new Intl.DateTimeFormat('it-IT', { weekday: 'long' }).format(new Date(`${g}T12:00:00`))}</span>
                      <span className="cifre">{formattaData(g)}</span>
                      <span className="ml-auto text-xs font-semibold text-marchio">Apri e segnala →</span>
                    </RigaLink>
                  ))}
                </ul>
              </>
            )}
          </Pannello>

          <OrePerProgetto progetti={dati.perProgetto} admin={false} titolo={`Le mie ore per progetto a ${soloMese(dati.oggi)}`} />
        </div>

        <div className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4">
          {dati.richiesteInAttesa.length > 0 && (
            <Pannello titolo="Le mie richieste in attesa" conteggio={dati.richiesteInAttesa.length} azione={<Link className={LINK_AZIONE} to="/assenze">Le mie assenze →</Link>}>
              <ul className="divide-y divide-gray-100 text-sm">
                {dati.richiesteInAttesa.map((a) => (
                  <RigaLink key={a.id} a={`/assenze?apri=${a.id}`}>
                    <ChipAssenza tipo={a.tipo} />
                    <span className="text-gray-600">{periodo(a)}</span>
                    <span className="ml-auto text-xs text-gray-500">in attesa di HR</span>
                  </RigaLink>
                ))}
              </ul>
            </Pannello>
          )}

          <ProssimiGiorni dati={dati} admin={false} />

          {/* Segnalazioni (Giorno 20): le ultime, con lo stato e la risposta di HR. */}
          <Pannello titolo="Le mie segnalazioni" id="segnalazioni">
            {dati.segnalazioni.length === 0 && <p className="text-sm text-gray-500">Nessuna segnalazione. Se nelle tue ore qualcosa non torna, apri il giorno nel calendario e segnalalo.</p>}
            <ul className="divide-y divide-gray-100 text-sm">
              {dati.segnalazioni.map((s) => (
                <RigaLink key={s.id} a={`/calendario?data=${s.data}&giorno=${s.data}`}>
                  <span className="cifre text-gray-600">{formattaData(s.data)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[0.72rem] font-semibold ${s.stato === 'APERTA' ? 'bg-[#fdf1d6] text-[#6b4a00]' : 'bg-[#e7f4ea] text-verde-testo'}`}>
                    {s.stato === 'APERTA' ? 'In attesa di HR' : 'Risolta'}
                  </span>
                  <span className="min-w-0 basis-full truncate text-gray-700">{s.testo}</span>
                  {s.rispostaHr && <span className="basis-full text-xs text-marchio">HR: {s.rispostaHr}</span>}
                </RigaLink>
              ))}
            </ul>
          </Pannello>
        </div>
      </div>
    </>
  );
}
