// "><(((º> sabusabu <º)))><"
/**
 * Presenze (/presenze, solo HR), 11/12/2026, proposta di interfaccia 7: tutti i dipendenti sulle
 * righe e i giorni del mese (da lunedì a venerdì) sulle colonne, per vedere d'un colpo chi ha
 * lavorato, chi era assente e quali giorni sono rimasti vuoti.
 *
 * Ogni casella:
 * - ore del giorno (verde se arrivano alle ore attese del giorno = ore settimanali / 5, giallo se meno);
 * - FE / MA / PE per ferie, malattia e permesso approvati (il permesso con le ore lavorate);
 * - sigla minuscola tratteggiata per una richiesta ancora in attesa;
 * - rossa se il giorno è passato (fino a ieri), lavorativo, il dipendente era in forza e non ha né
 *   ore né assenza: è il "giorno vuoto" da sistemare, come nella Dashboard;
 * - grigia per i festivi, vuota per i giorni futuri e fuori dal rapporto di lavoro.
 * Clic su una casella: il Calendario di quel dipendente su quel giorno; clic sul nome: la scheda.
 *
 * Nessuna rotta nuova: i numeri sono quelli dei Riepiloghi (POST /api/riepiloghi/dati, vista
 * calendario: stesse fasce e stesse assenze approvate delle estrazioni), più le richieste in attesa
 * (GET /api/assenze?stato=RICHIESTA) e le date di assunzione e cessazione (GET /api/dipendenti).
 *
 * Dall'11/12/2026 (risposta 1c) in alto si sceglie anche un PROGETTO: la griglia diventa quella del
 * progetto (componenti/PresenzeProgetto.tsx), con le sole persone assegnate, l'orario generale di
 * ognuna e i giorni da convalidare. `?progetto=<id>&mese=<AAAA-MM>` aprono direttamente quella vista
 * (link della Dashboard, "Orari da convalidare").
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { aggiungiGiorni, dataIso, formattaData, giorniNelMese } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { minutiContrattoGiorno, orarioSettimana } from '../../comune/orario-contratto';
import { SIGLE_ASSENZA, type DatiRiepilogo, type TipoAssenzaGiorno } from '../../comune/riepiloghi-output';
import { api } from '../api';
import { useAuth } from '../auth';
import { Icona } from '../componenti/icone';
import { PresenzeProgetto } from '../componenti/PresenzeProgetto';
import { SceltaConRicerca } from '../componenti/SceltaConRicerca';
import { Avviso, Caricamento, IntestazionePagina, StatoVuoto } from '../componenti/ui';
import { coloreProgetto } from '../colori';
import type { Assenza, Dipendente, Progetto } from '../tipi';
import { usaDati } from '../usaDati';
import { corrisponde } from '../componenti/SceltaConRicerca';

const NOMI_MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const INIZIALI_GIORNO = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];

/** Ore in forma corta per le caselle: 8, 7,5, 6:15 (i quarti d'ora restano in ore e minuti). */
function oreCorte(minuti: number): string {
  if (minuti % 60 === 0) return String(minuti / 60);
  if (minuti % 30 === 0) return (minuti / 60).toLocaleString('it-IT');
  return formattaOre(minuti);
}

/** Primo e ultimo giorno del mese "AAAA-MM". */
function estremi(mese: string) {
  const [anno, m] = mese.split('-').map(Number);
  return { da: dataIso(anno, m, 1), a: dataIso(anno, m, giorniNelMese(anno, m)), anno, m };
}
const spostaMese = (mese: string, n: number) => {
  const { anno, m } = estremi(mese);
  const indice = anno * 12 + (m - 1) + n;
  return `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, '0')}`;
};

type Casella =
  | { tipo: 'ore'; minuti: number; piena: boolean; attesa?: TipoAssenzaGiorno }
  | { tipo: 'assenza'; assenza: TipoAssenzaGiorno; minuti: number; attesa?: undefined }
  | { tipo: 'vuoto'; attesa?: TipoAssenzaGiorno }
  | { tipo: 'festivo'; nome: string }
  | { tipo: 'futuro'; attesa?: TipoAssenzaGiorno }
  | { tipo: 'fuori' };

export function Presenze() {
  const { oggi } = useAuth();
  const naviga = useNavigate();
  const [parametri, setParametri] = useSearchParams();
  const meseDaLink = parametri.get('mese') ?? '';
  const [mese, setMese] = useState(/^\d{4}-(0[1-9]|1[0-2])$/.test(meseDaLink) ? meseDaLink : oggi.slice(0, 7));
  // Progetto scelto (11/12/2026): vuoto = tutti i dipendenti, come prima. Resta nell'indirizzo.
  const progettoId = parametri.get('progetto') ?? '';
  const scegliProgetto = (valore: string) =>
    setParametri(
      (p) => {
        if (valore) p.set('progetto', valore);
        else p.delete('progetto');
        return p;
      },
      { replace: true },
    );
  const { dati: progetti } = usaDati<Progetto[]>('/api/progetti');
  const [cerca, setCerca] = useState('');
  const [soloVuoti, setSoloVuoti] = useState(false);
  const { da, a, anno, m } = estremi(mese);
  const ieri = aggiungiGiorni(oggi, -1);

  // Riepilogo del mese (POST): si ricarica a ogni cambio di mese.
  const [dati, setDati] = useState<DatiRiepilogo | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  useEffect(() => {
    // Con un progetto scelto la griglia la carica PresenzeProgetto: qui non serve il riepilogo di tutti.
    if (progettoId) return;
    let valido = true;
    setDati(null);
    setErrore(null);
    api
      .post<DatiRiepilogo>('/api/riepiloghi/dati', { da, a, dipendenteIds: [], progettoIds: [], config: { viste: ['calendario'] } })
      .then((d) => valido && setDati(d))
      .catch((e: Error) => valido && setErrore(e.message));
    return () => {
      valido = false;
    };
  }, [da, a, progettoId]);
  const { dati: inAttesa } = usaDati<Assenza[]>(`/api/assenze?stato=RICHIESTA&da=${da}&a=${a}`);
  const { dati: anagrafica } = usaDati<Dipendente[]>('/api/dipendenti');

  // Richieste in attesa per dipendente e giorno: la sigla tratteggiata nelle caselle.
  const attese = useMemo(() => {
    const mappa = new Map<string, TipoAssenzaGiorno>();
    for (const r of inAttesa ?? []) {
      for (let g = r.dataInizio < da ? da : r.dataInizio; g <= r.dataFine && g <= a; g = aggiungiGiorni(g, 1)) mappa.set(`${r.dipendenteId}|${g}`, r.tipo);
    }
    return mappa;
  }, [inAttesa, da, a]);
  // dal 14/12/2026 anche le ore da contratto lunedì → venerdì (ripartizione della scheda), per la casella «piena»
  const rapporto = useMemo(() => new Map((anagrafica ?? []).map((d) => [d.id, { dal: d.dataAssunzione, al: d.dataCessazione, orario: orarioSettimana(d) }])), [anagrafica]);

  // Caselle di ogni dipendente, calcolate una volta per mese e dati.
  const righe = useMemo(() => {
    if (!dati) return [];
    return dati.dipendenti.map((d) => {
      const r = rapporto.get(d.id);
      // ore attese di un giorno: quelle della ripartizione (senza anagrafica, le ore settimanali come prima ÷ 5)
      const orario = r?.orario ?? orarioSettimana({ oreSettimanali: d.oreSettimanali });
      const attesoGiorno = (g: string) => minutiContrattoGiorno(orario, g) ?? 0;
      let vuoti = 0;
      const caselle = dati.giorni.map((g): Casella => {
        if (dati.festivita[g]) return { tipo: 'festivo', nome: dati.festivita[g] };
        if (r && (g < r.dal || (r.al && g > r.al))) return { tipo: 'fuori' };
        const attesa = attese.get(`${d.id}|${g}`);
        const assenza = d.assenzePerGiorno[g];
        const minuti = d.perGiorno[g] ?? 0;
        if (assenza && assenza.tipo !== 'PERMESSO') return { tipo: 'assenza', assenza: assenza.tipo, minuti };
        if (assenza) return { tipo: 'assenza', assenza: 'PERMESSO', minuti };
        if (minuti > 0) return { tipo: 'ore', minuti, piena: minuti >= attesoGiorno(g), attesa };
        if (g > ieri) return { tipo: 'futuro', attesa };
        vuoti++;
        return { tipo: 'vuoto', attesa };
      });
      return { d, caselle, vuoti };
    });
  }, [dati, rapporto, attese, ieri]);

  const visibili = righe.filter((r) => (!soloVuoti || r.vuoti > 0) && corrisponde(`${r.d.nome} ${r.d.matricola} ${r.d.mansione ?? ''} ${r.d.reparto ?? ''}`, cerca));
  const totaleVuoti = righe.reduce((s, r) => s + r.vuoti, 0);
  const richieste = new Set((inAttesa ?? []).map((r) => r.id)).size;

  return (
    <>
      <IntestazionePagina
        titolo="Presenze"
        sottotitolo={progettoId ? 'Persone del progetto, orario generale e giorni da convalidare' : 'Ore, assenze e giorni vuoti di tutti i dipendenti, giorno per giorno'}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" className="rounded p-1.5 text-marchio hover:bg-ghiaccio" onClick={() => setMese(spostaMese(mese, -1))} aria-label="Mese precedente">
            <Icona nome="sinistra" dimensione={18} />
          </button>
          <span className="min-w-[9.5rem] text-center font-display text-lg font-medium capitalize text-testo-forte">
            {NOMI_MESI[m - 1]} {anno}
          </span>
          <button type="button" className="rounded p-1.5 text-marchio hover:bg-ghiaccio" onClick={() => setMese(spostaMese(mese, 1))} aria-label="Mese successivo">
            <Icona nome="destra" dimensione={18} />
          </button>
          {mese !== oggi.slice(0, 7) && (
            <button type="button" className="ml-1 rounded px-2 py-1 text-sm text-marchio hover:bg-ghiaccio" onClick={() => setMese(oggi.slice(0, 7))}>
              Questo mese
            </button>
          )}
        </div>
        <div className="w-full sm:w-72">
          <SceltaConRicerca
            etichetta="Progetto"
            opzioni={[
              { valore: '', etichetta: 'Tutti i dipendenti' },
              ...(progetti ?? []).map((p) => ({ valore: String(p.id), etichetta: `${p.codice} · ${p.nome}`, dettaglio: p.stato === 'CHIUSO' ? 'chiuso' : (p.cliente ?? undefined), colore: coloreProgetto(p) })),
            ]}
            valore={progettoId}
            onCambia={scegliProgetto}
            segnaposto="Inserisci partendo da un progetto…"
          />
        </div>
        {!progettoId && (
        <>
        <input
          type="search"
          aria-label="Cerca dipendente"
          placeholder="Cerca dipendente…"
          className="rounded border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-marchio focus:outline-none"
          value={cerca}
          onChange={(e) => setCerca(e.target.value)}
        />
        <label className="flex cursor-pointer items-center gap-1.5 text-sm text-gray-700">
          <input type="checkbox" className="h-4 w-4 accent-[#0c4577]" checked={soloVuoti} onChange={(e) => setSoloVuoti(e.target.checked)} />
          Solo chi ha giorni vuoti
        </label>
        </>
        )}
        {!progettoId && dati && (
          <span className="ml-auto text-sm text-gray-600">
            <span className={totaleVuoti ? 'font-semibold text-[#8e2a1f]' : ''}>{totaleVuoti} giorni vuoti</span>
            {richieste > 0 && (
              <>
                {' · '}
                <Link to="/assenze?scheda=attesa" className="text-marchio hover:underline">
                  {richieste} {richieste === 1 ? 'richiesta' : 'richieste'} in attesa
                </Link>
              </>
            )}
          </span>
        )}
      </div>

      {progettoId && <PresenzeProgetto key={progettoId} progettoId={Number(progettoId)} mese={mese} />}

      {!progettoId && <Legenda />}

      {!progettoId && errore && <Avviso tipo="errore">{errore}</Avviso>}
      {!progettoId && !dati && !errore && <Caricamento />}
      {!progettoId && dati && (
        <div className="scheda overflow-x-auto">
          <table className="cifre w-full border-collapse text-[0.78rem]">
            <thead className="intestazione-tabella">
              <tr>
                <th scope="col" className="sticky left-0 z-[1] min-w-[11rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
                  Dipendente
                </th>
                {dati.giorni.map((g) => {
                  const giorno = new Date(`${g}T12:00:00`).getDay();
                  return (
                    <th key={g} scope="col" className={`w-8 border-b border-gray-200 px-0 py-1 text-center font-semibold ${g === oggi ? 'text-marchio' : ''} ${giorno === 1 ? 'border-l border-l-gray-200' : ''}`} title={formattaData(g)}>
                      <span className="block text-[0.62rem] font-normal text-gray-500">{INIZIALI_GIORNO[giorno]}</span>
                      {Number(g.slice(8))}
                    </th>
                  );
                })}
                <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">Ore</th>
                <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold" title="Giorni lavorativi passati senza ore né assenza">
                  Vuoti
                </th>
              </tr>
            </thead>
            <tbody>
              {visibili.map(({ d, caselle, vuoti }) => (
                <tr key={d.id} className="border-b border-gray-100 last:border-0">
                  <th scope="row" className="sticky left-0 z-[1] bg-white px-3 py-1 text-left font-normal">
                    <Link to={`/dipendenti/${d.id}`} className="block truncate font-medium text-testo-forte hover:text-marchio hover:underline">
                      {d.nome}
                    </Link>
                    <span className="block truncate text-[0.68rem] text-gray-500">{d.mansione ?? d.matricola}</span>
                  </th>
                  {caselle.map((c, i) => {
                    const g = dati.giorni[i];
                    const lunedi = new Date(`${g}T12:00:00`).getDay() === 1;
                    return (
                      <td key={g} className={`p-0.5 ${lunedi ? 'border-l border-gray-100' : ''}`}>
                        <CasellaGiorno casella={c} giorno={g} onApri={() => naviga(`/calendario?dipendente=${d.id}&data=${g}`)} />
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-2 text-right font-medium">{formattaOre(d.minuti)}</td>
                  <td className={`px-2 text-right ${vuoti ? 'font-semibold text-[#8e2a1f]' : 'text-gray-400'}`}>{vuoti || '—'}</td>
                </tr>
              ))}
              {visibili.length === 0 && (
                <tr>
                  <td colSpan={dati.giorni.length + 3} className="px-3">
                    {soloVuoti && !cerca ? (
                      <StatoVuoto compatto icona="spunta" titolo="Nessun giorno vuoto" testo="Tutti i giorni lavorativi passati del mese hanno ore o un'assenza." />
                    ) : (
                      <StatoVuoto compatto icona="cerca" titolo="Nessun dipendente da mostrare" testo="Cambia la ricerca o togli la spunta «Solo chi ha giorni vuoti»." />
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const COLORI_ASSENZA: Record<TipoAssenzaGiorno, string> = {
  FERIE: 'bg-[#dceaf7] text-[#0c4577]',
  MALATTIA: 'bg-[#f3e1f0] text-[#6d2a63]',
  // infortunio (tipo a sé dal 12/12/2026 sera): indaco, diverso dalla malattia qui viola
  INFORTUNIO: 'bg-[#e6e3f7] text-[#3b2d82]',
  PERMESSO: 'bg-[#fdf1d6] text-[#6b4a00]',
};
const NOMI_ASSENZA: Record<TipoAssenzaGiorno, string> = { FERIE: 'ferie', MALATTIA: 'malattia', INFORTUNIO: 'infortunio', PERMESSO: 'permesso' };

/** Una casella della griglia; i colori sono spiegati nella legenda. */
function CasellaGiorno({ casella: c, giorno, onApri }: { casella: Casella; giorno: string; onApri: () => void }) {
  const base = 'flex h-7 w-full min-w-[1.9rem] items-center justify-center rounded text-[0.72rem] leading-none';
  // Richiesta in attesa: bordo tratteggiato e sigla minuscola sopra quello che c'è già.
  const attesa = 'attesa' in c && c.attesa ? c.attesa : undefined;
  const bordo = attesa ? 'outline-dashed outline-1 -outline-offset-2 outline-[#0c4577]' : '';
  const titoloAttesa = attesa ? ` · richiesta di ${NOMI_ASSENZA[attesa]} in attesa` : '';
  const data = formattaData(giorno);
  const pulsante = (classi: string, contenuto: ReactNode, titolo: string) => (
    <button type="button" onClick={onApri} title={`${data}: ${titolo}${titoloAttesa}`} className={`${base} ${classi} ${bordo} transition-[filter] hover:brightness-95`}>
      {contenuto}
    </button>
  );
  switch (c.tipo) {
    case 'festivo':
      return <span className={`${base} bg-gray-100 text-gray-400`} title={`${data}: ${c.nome}`}>·</span>;
    case 'fuori':
      return <span className={`${base} text-gray-300`} title={`${data}: fuori dal rapporto di lavoro`} />;
    case 'futuro':
      return attesa ? pulsante('text-[#0c4577]', SIGLE_ASSENZA[attesa].toLowerCase(), 'giorno futuro') : <span className={base} />;
    case 'vuoto':
      return pulsante('bg-[#fbe4e1] font-semibold text-[#8e2a1f]', attesa ? SIGLE_ASSENZA[attesa].toLowerCase() : '!', 'nessuna ora né assenza');
    case 'assenza':
      return pulsante(
        `${COLORI_ASSENZA[c.assenza]} font-semibold`,
        c.assenza === 'PERMESSO' && c.minuti ? <span className="flex flex-col items-center gap-px"><span className="text-[0.58rem]">PE</span>{oreCorte(c.minuti)}</span> : SIGLE_ASSENZA[c.assenza],
        `${NOMI_ASSENZA[c.assenza]} approvata${c.minuti ? `, ${formattaOre(c.minuti)} ore lavorate` : ''}`,
      );
    case 'ore':
      return pulsante(c.piena ? 'bg-[#e7f4ea] text-verde-testo' : 'bg-[#fff8e6] text-[#6b4a00]', oreCorte(c.minuti), `${formattaOre(c.minuti)} ore${c.piena ? '' : ', meno delle ore attese'}`);
  }
}

/** Legenda dei colori delle caselle. */
function Legenda() {
  const voce = (classi: string, testo: string, segno: ReactNode = '') => (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-flex h-4 min-w-[1.25rem] items-center justify-center rounded px-0.5 text-[0.6rem] font-semibold ${classi}`}>{segno}</span>
      {testo}
    </span>
  );
  return (
    <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600" aria-label="Legenda">
      {voce('bg-[#e7f4ea] text-verde-testo', 'ore piene', '8')}
      {voce('bg-[#fff8e6] text-[#6b4a00]', 'meno delle attese', '4')}
      {voce(COLORI_ASSENZA.FERIE, 'ferie', 'FE')}
      {voce(COLORI_ASSENZA.MALATTIA, 'malattia', 'MA')}
      {voce(COLORI_ASSENZA.INFORTUNIO, 'infortunio', 'IN')}
      {voce(COLORI_ASSENZA.PERMESSO, 'permesso', 'PE')}
      {voce('outline-dashed outline-1 -outline-offset-1 outline-[#0c4577] text-[#0c4577]', 'richiesta in attesa', 'fe')}
      {voce('bg-[#fbe4e1] text-[#8e2a1f]', 'giorno vuoto', '!')}
      {voce('bg-gray-100 text-gray-400', 'festivo', '·')}
    </p>
  );
}
