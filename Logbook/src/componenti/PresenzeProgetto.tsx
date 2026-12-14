// "><(((º> sabusabu <º)))><"
/**
 * Presenze del progetto (11/12/2026), solo HR: le persone assegnate a UN progetto sulle righe e i
 * giorni del mese (lunedì-venerdì) sulle colonne, per inserire le presenze partendo dal progetto.
 * Sta nella pagina Presenze (scegliendo il progetto) e in fondo alla pagina del progetto (risposta 1c).
 *
 * Richieste dell'utente:
 * - "aggiungere la persona singolarmente con la possibilità di settare quello come orario generale
 *   per tutti i giorni ma convalidandolo giornalmente": "Aggiungi una persona" (la assegna al
 *   progetto) e, su ogni riga, "Orario" (giorno tipo, dal giorno scelto in poi);
 * - "il target orario non può superare mai le ore massime anche se sono presenti in altri
 *   progetti" (risposta 2b): il tetto sono le ore da contratto del giorno su tutti i progetti (dal
 *   14/12/2026 quelle del suo giorno nella ripartizione lunedì → venerdì; l'orario generale, che vale
 *   per tutti i giorni, si ferma al giorno più lungo). Il modulo
 *   dell'orario non fa salvare oltre il tetto, le proposte si riducono da sole e il server
 *   ricontrolla tutto alla convalida.
 *
 * Caselle:
 * - ore già registrate sul progetto (verde se la giornata arriva al tetto, gialla se meno);
 * - proposta da convalidare: bordo tratteggiato con le ore proposte (pallino ambra se ridotta);
 *   clic → finestra con le fasce (correggibili), "Convalida", "Scarta", "Apri nel calendario";
 * - proposta dei giorni futuri: ore in grigio chiaro, si convalida a giornata fatta;
 * - FE / MA / IN: ferie, malattia e infortunio (dal 12/12/2026 sera) approvati; ore in grigio: ore su altri progetti; "·" festivo.
 * Sopra ogni colonna con proposte, il pulsante che convalida tutto quel giorno; in alto "Convalida
 * tutti" per il mese.
 *
 * Dati: GET /api/orari-generali/griglia (server/rotte/orari-generali.ts), un'unica chiamata.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { dataIso, formattaData } from '../../comune/date';
import { formattaOre, isOrarioValido, minutiDaOrario, orarioDaMinuti } from '../../comune/orari';
import { minutiTettoGiorno } from '../../comune/orario-contratto';
import { fasceBrevi, minutiFasce, type FasciaOraria, type PropostaOrario } from '../../comune/orario-generale';
import { coppieSovrapposte, type ProblemaBlocco } from '../../comune/registrazioni';
import { api, ErroreApi } from '../api';
import type { Dipendente } from '../tipi';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { SceltaConRicerca } from './SceltaConRicerca';
import { Avviso, Caricamento, classiInput, Modale, Pulsante, StatoVuoto } from './ui';

type OrarioGenerale = { id: number; dipendenteId: number; progettoId: number; fasce: FasciaOraria[]; minuti: number; dataInizio: string; note: string | null; salvatoDa: string };
type GiornoPersona = { minutiProgetto: number; minutiAltri: number; fasce: FasciaOraria[]; assenza?: 'FERIE' | 'MALATTIA' | 'INFORTUNIO' | 'PERMESSO'; minutiPermesso?: number };
type PersonaGriglia = {
  dipendente: { id: number; nome: string; cognome: string; matricola: string; mansione: string | null; stato: string; dataAssunzione: string; dataCessazione: string | null; oreSettimanali: number };
  assegnato: boolean;
  /** Ore da contratto lunedì → venerdì in minuti (14/12/2026, comune/orario-contratto.ts); null = contratto senza ore. */
  orarioMinuti: number[] | null;
  /** Il giorno più lungo della ripartizione: massimo dell'orario generale, che vale per tutti i giorni. */
  tettoMinuti: number | null;
  orario: OrarioGenerale | null;
  giorni: Record<string, GiornoPersona>;
  minutiMese: number;
};
type ProgettoGriglia = { id: number; codice: string; nome: string; colore: string | null; stato: string; maxMinutiGiorno: number | null };
type GrigliaProgetto = { oggi: string; mese: string; giorni: string[]; festivita: Record<string, string>; meseChiuso: boolean; progetto: ProgettoGriglia; persone: PersonaGriglia[]; proposte: PropostaOrario[] };
type VoceConvalida = { orarioId: number; data: string; fasce?: FasciaOraria[] };
type Esito = { tipo: 'successo' | 'errore' | 'attenzione'; testo: string; problemi?: ProblemaBlocco[] };

const NOMI_MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const INIZIALI_GIORNO = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const NOMI_GIORNO = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/** Ore in forma corta per le caselle: 8, 7,5, 6:15. */
function oreCorte(minuti: number): string {
  if (minuti % 60 === 0) return String(minuti / 60);
  if (minuti % 30 === 0) return (minuti / 60).toLocaleString('it-IT');
  return formattaOre(minuti);
}
/** "AAAA-MM" spostato di n mesi. */
export function spostaMese(mese: string, n: number): string {
  const [anno, m] = mese.split('-').map(Number);
  const indice = anno * 12 + (m - 1) + n;
  return `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, '0')}`;
}
const giornoDellaSettimana = (data: string) => new Date(`${data}T12:00:00`).getDay();
const chiave = (dipendenteId: number, data: string) => `${dipendenteId}|${data}`;

/** Messaggio d'errore leggibile, con i problemi giorno per giorno se il server li manda. */
function esitoDaErrore(e: unknown): Esito {
  if (e instanceof ErroreApi) {
    const dati = e.dati as { problemi?: ProblemaBlocco[] } | null;
    return { tipo: 'errore', testo: e.message, problemi: dati?.problemi?.slice(0, 15) };
  }
  return { tipo: 'errore', testo: String(e) };
}

export function PresenzeProgetto({ progettoId, mese, onMese, aggiorna, onAssegnazione, conTitolo = false }: {
  progettoId: number;
  mese: string;
  /** Se c'è, il componente mostra le frecce del mese (nella pagina del progetto). */
  onMese?: (mese: string) => void;
  /** Cambia quando fuori cambia qualcosa (es. assegnazioni nella pagina del progetto): si ricarica. */
  aggiorna?: number;
  /** Dopo "Aggiungi una persona": la pagina del progetto rilegge l'elenco dei dipendenti assegnati. */
  onAssegnazione?: () => void;
  conTitolo?: boolean;
}) {
  const { dati, errore, caricamento, ricarica } = usaDati<GrigliaProgetto>(`/api/orari-generali/griglia?progettoId=${progettoId}&mese=${mese}`);
  useEffect(() => {
    if (aggiorna) ricarica();
    // Solo al cambio di `aggiorna`: il primo caricamento lo fa già usaDati.
  }, [aggiorna]);

  const [orarioDi, setOrarioDi] = useState<PersonaGriglia | null>(null);
  const [daAprire, setDaAprire] = useState<number | null>(null);
  const [aperta, setAperta] = useState<{ persona: PersonaGriglia; proposta: PropostaOrario } | null>(null);
  const [aggiungi, setAggiungi] = useState(false);
  const [esito, setEsito] = useState<Esito | null>(null);
  const [invio, setInvio] = useState(false);

  // Proposte per persona e giorno; quelle convalidabili (fino a oggi) anche per giorno.
  const { perCasella, perGiorno, pendenti } = useMemo(() => {
    const perCasella = new Map<string, PropostaOrario>();
    const perGiorno = new Map<string, PropostaOrario[]>();
    for (const p of dati?.proposte ?? []) {
      perCasella.set(chiave(p.dipendenteId, p.data), p);
      if (!p.futura) perGiorno.set(p.data, [...(perGiorno.get(p.data) ?? []), p]);
    }
    return { perCasella, perGiorno, pendenti: (dati?.proposte ?? []).filter((p) => !p.futura) };
  }, [dati]);

  // Dopo "Aggiungi una persona" si apre subito il suo orario, appena la griglia la contiene.
  useEffect(() => {
    if (daAprire == null || !dati) return;
    const p = dati.persone.find((x) => x.dipendente.id === daAprire);
    if (p) {
      setOrarioDi(p);
      setDaAprire(null);
    }
  }, [dati, daAprire]);

  const convalida = async (voci: VoceConvalida[]) => {
    setEsito(null);
    setInvio(true);
    try {
      const r = await api.post<{ convalidate: number; minuti: number; problemi: ProblemaBlocco[]; totaleProblemi: number }>('/api/orari-generali/convalida', { voci });
      setEsito({
        tipo: r.totaleProblemi ? 'attenzione' : 'successo',
        testo: `Convalidati ${r.convalidate} ${r.convalidate === 1 ? 'giorno' : 'giorni'}, ${formattaOre(r.minuti)} ore.${r.totaleProblemi ? ` ${r.totaleProblemi} non convalidati:` : ''}`,
        problemi: r.problemi.slice(0, 15),
      });
      setAperta(null);
      await ricarica();
    } catch (e) {
      setEsito(esitoDaErrore(e));
    } finally {
      setInvio(false);
    }
  };
  const scarta = async (voci: { orarioId: number; data: string }[]) => {
    setEsito(null);
    setInvio(true);
    try {
      const r = await api.post<{ scartate: number }>('/api/orari-generali/scarta', { voci });
      setEsito({ tipo: 'successo', testo: `${r.scartate === 1 ? 'Scartato 1 giorno' : `Scartati ${r.scartate} giorni`}: niente ore per quei giorni.` });
      setAperta(null);
      await ricarica();
    } catch (e) {
      setEsito(esitoDaErrore(e));
    } finally {
      setInvio(false);
    }
  };

  const [anno, m] = mese.split('-').map(Number);
  const titoloMese = `${NOMI_MESI[m - 1]} ${anno}`;
  const nomi = new Map((dati?.persone ?? []).map((p) => [p.dipendente.id, `${p.dipendente.cognome} ${p.dipendente.nome}`]));

  return (
    <section className={conTitolo ? 'scheda p-3 sm:p-4' : ''} aria-label="Presenze del progetto" id="presenze-progetto">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {conTitolo && <h2 className="mr-2 text-sm font-semibold uppercase text-gray-500">Presenze del progetto</h2>}
        {onMese && (
          <div className="flex items-center gap-1">
            <button type="button" className="rounded p-1.5 text-marchio hover:bg-ghiaccio" onClick={() => onMese(spostaMese(mese, -1))} aria-label="Mese precedente">
              <Icona nome="sinistra" dimensione={18} />
            </button>
            <span className="min-w-[8.5rem] text-center font-display font-medium capitalize text-testo-forte">{titoloMese}</span>
            <button type="button" className="rounded p-1.5 text-marchio hover:bg-ghiaccio" onClick={() => onMese(spostaMese(mese, 1))} aria-label="Mese successivo">
              <Icona nome="destra" dimensione={18} />
            </button>
          </div>
        )}
        {dati?.meseChiuso && (
          <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700" title="Mese chiuso da HR: niente convalide">
            <Icona nome="lucchetto" dimensione={14} /> Mese chiuso
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {pendenti.length > 0 && (
            <>
              <span className="text-sm font-semibold text-marchio">{pendenti.length === 1 ? '1 giorno da convalidare' : `${pendenti.length} giorni da convalidare`}</span>
              <Pulsante variante="primario" disabled={invio} onClick={() => convalida(pendenti.map((p) => ({ orarioId: p.orarioId, data: p.data })))}>
                <Icona nome="spunta" dimensione={15} /> Convalida tutti
              </Pulsante>
            </>
          )}
          {dati && dati.progetto.stato !== 'CHIUSO' && (
            <Pulsante onClick={() => setAggiungi(true)}>
              <Icona nome="aggiungi" dimensione={15} /> Aggiungi una persona
            </Pulsante>
          )}
        </div>
      </div>

      <Legenda />
      {esito && (
        <Avviso tipo={esito.tipo} className="mb-2">
          {esito.testo}
          {esito.problemi && esito.problemi.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
              {esito.problemi.map((p, i) => (
                <li key={i}>
                  <b>{nomi.get(p.dipendenteId) ?? p.dipendente}</b>, {formattaData(p.data)}: {p.messaggio}
                </li>
              ))}
            </ul>
          )}
        </Avviso>
      )}
      {errore && <Avviso tipo="errore">{errore}</Avviso>}
      {!dati && !errore && <Caricamento />}

      {dati && dati.persone.length === 0 && (
        <StatoVuoto
          icona="dipendenti"
          titolo="Nessuno su questo progetto"
          testo="Aggiungi le persone che ci lavorano: per ognuna puoi impostare l'orario generale, poi lo convalidi giorno per giorno."
          azione={
            dati.progetto.stato !== 'CHIUSO' ? (
              <Pulsante variante="primario" onClick={() => setAggiungi(true)}>
                <Icona nome="aggiungi" dimensione={15} /> Aggiungi una persona
              </Pulsante>
            ) : undefined
          }
        />
      )}

      {dati && dati.persone.length > 0 && (
        <div className={`overflow-x-auto ${conTitolo ? '' : 'scheda'} ${caricamento ? 'opacity-60 transition-opacity' : ''}`}>
          <table className="cifre w-full border-collapse text-[0.78rem]">
            <thead className="intestazione-tabella">
              <tr>
                <th scope="col" className="sticky left-0 z-[1] min-w-[13rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
                  Persona e orario generale
                </th>
                {dati.giorni.map((g) => {
                  const daFare = dati.meseChiuso ? [] : (perGiorno.get(g) ?? []);
                  return (
                    <th key={g} scope="col" className={`w-8 border-b border-gray-200 px-0 py-1 text-center align-bottom font-semibold ${g === dati.oggi ? 'text-marchio' : ''} ${giornoDellaSettimana(g) === 1 ? 'border-l border-l-gray-200' : ''}`} title={formattaData(g)}>
                      {daFare.length > 0 && (
                        <button
                          type="button"
                          disabled={invio}
                          onClick={() => convalida(daFare.map((p) => ({ orarioId: p.orarioId, data: p.data })))}
                          className="mx-auto mb-0.5 flex items-center justify-center rounded bg-marchio px-1 text-[0.62rem] font-semibold leading-4 text-white hover:bg-marchio-hover disabled:opacity-50"
                          title={`Convalida il ${formattaData(g)}: ${daFare.length === 1 ? '1 persona' : `${daFare.length} persone`}`}
                          aria-label={`Convalida il ${formattaData(g)}`}
                        >
                          ✓{daFare.length}
                        </button>
                      )}
                      <span className="block text-[0.62rem] font-normal text-gray-500">{INIZIALI_GIORNO[giornoDellaSettimana(g)]}</span>
                      {Number(g.slice(8))}
                    </th>
                  );
                })}
                <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">Ore</th>
              </tr>
            </thead>
            <tbody>
              {dati.persone.map((p) => (
                <tr key={p.dipendente.id} className="border-b border-gray-100 last:border-0">
                  <th scope="row" className="sticky left-0 z-[1] bg-white px-3 py-1 text-left font-normal">
                    <Link to={`/dipendenti/${p.dipendente.id}`} className="block truncate font-medium text-testo-forte hover:text-marchio hover:underline">
                      {p.dipendente.cognome} {p.dipendente.nome}
                    </Link>
                    <span className="flex items-center gap-1 text-[0.68rem] text-gray-500">
                      {p.orario ? (
                        <span className="truncate" title={`Orario generale dal ${formattaData(p.orario.dataInizio)}${p.orario.note ? ` · ${p.orario.note}` : ''}`}>
                          {fasceBrevi(p.orario.fasce)} · {oreCorte(p.orario.minuti)} h
                        </span>
                      ) : (
                        <span className="italic">nessun orario</span>
                      )}
                      {p.assegnato && p.dipendente.stato === 'ATTIVO' && dati.progetto.stato !== 'CHIUSO' && (
                        <button type="button" className="ml-auto shrink-0 rounded px-1 text-marchio hover:bg-ghiaccio" onClick={() => setOrarioDi(p)} title={p.orario ? 'Cambia o togli l\'orario generale' : 'Imposta l\'orario generale per tutti i giorni'}>
                          {p.orario ? 'Orario' : '+ Orario'}
                        </button>
                      )}
                    </span>
                  </th>
                  {dati.giorni.map((g) => (
                    <td key={g} className={`p-0.5 ${giornoDellaSettimana(g) === 1 ? 'border-l border-gray-100' : ''}`}>
                      <Casella persona={p} data={g} festivo={dati.festivita[g]} proposta={perCasella.get(chiave(p.dipendente.id, g))} onProposta={(proposta) => setAperta({ persona: p, proposta })} />
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-2 text-right font-medium">{formattaOre(p.minutiMese)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {orarioDi && dati && (
        <ModaleOrario
          persona={orarioDi}
          progetto={dati.progetto}
          dalIniziale={dataIso(anno, m, 1)}
          onChiudi={() => setOrarioDi(null)}
          onSalvato={(testo) => {
            setOrarioDi(null);
            setEsito({ tipo: 'successo', testo });
            ricarica();
          }}
        />
      )}
      {aperta && dati && (
        <ModaleProposta
          persona={aperta.persona}
          proposta={aperta.proposta}
          invio={invio}
          onChiudi={() => setAperta(null)}
          onConvalida={(fasce) => convalida([{ orarioId: aperta.proposta.orarioId, data: aperta.proposta.data, ...(fasce ? { fasce } : {}) }])}
          onScarta={() => scarta([{ orarioId: aperta.proposta.orarioId, data: aperta.proposta.data }])}
        />
      )}
      {aggiungi && dati && (
        <ModaleAggiungi
          progetto={dati.progetto}
          presenti={new Set(dati.persone.filter((p) => p.assegnato).map((p) => p.dipendente.id))}
          onChiudi={() => setAggiungi(false)}
          onAggiunta={(id) => {
            setAggiungi(false);
            setDaAprire(id);
            ricarica();
            onAssegnazione?.();
          }}
        />
      )}
    </section>
  );
}

/** Una casella persona × giorno (i colori sono spiegati nella legenda). */
function Casella({ persona, data, festivo, proposta, onProposta }: { persona: PersonaGriglia; data: string; festivo?: string; proposta?: PropostaOrario; onProposta: (p: PropostaOrario) => void }) {
  const base = 'flex h-7 w-full min-w-[1.9rem] items-center justify-center rounded text-[0.72rem] leading-none';
  const d = persona.dipendente;
  const g = persona.giorni[data];
  const quando = formattaData(data);
  if (festivo) return <span className={`${base} bg-gray-100 text-gray-400`} title={`${quando}: ${festivo}`}>·</span>;
  if (data < d.dataAssunzione || (d.dataCessazione && data > d.dataCessazione)) return <span className={`${base} text-gray-300`} title={`${quando}: fuori dal rapporto di lavoro`} />;
  const altri = g?.minutiAltri ? ` · ${formattaOre(g.minutiAltri)} su altri progetti` : '';
  const permesso = g?.assenza === 'PERMESSO' ? ` · permesso${g.minutiPermesso ? ` di ${formattaOre(g.minutiPermesso)}` : ''}` : '';
  if (g?.minutiProgetto) {
    // giornata piena = arriva alle ore da contratto di QUEL giorno (ripartizione lunedì → venerdì)
    const tettoGiorno = minutiTettoGiorno(persona.orarioMinuti, data);
    const piena = tettoGiorno == null || g.minutiProgetto + g.minutiAltri >= tettoGiorno;
    return (
      <Link
        to={`/calendario?dipendente=${d.id}&data=${data}&giorno=${data}`}
        className={`${base} ${piena ? 'bg-[#e7f4ea] text-verde-testo' : 'bg-[#fff8e6] text-[#6b4a00]'} font-medium hover:brightness-95`}
        title={`${quando}: ${formattaOre(g.minutiProgetto)} ore sul progetto (${fasceBrevi(g.fasce)})${altri}${permesso}`}
      >
        {oreCorte(g.minutiProgetto)}
      </Link>
    );
  }
  if (proposta) {
    const ridotta = proposta.minuti < proposta.minutiPrevisti;
    return (
      <button
        type="button"
        onClick={() => onProposta(proposta)}
        className={`${base} relative ${proposta.futura ? 'text-gray-400 hover:bg-gray-50' : 'bg-white font-semibold text-marchio outline-dashed outline-1 -outline-offset-2 outline-marchio hover:bg-ghiaccio'}`}
        title={`${quando}: ${proposta.futura ? 'previsto dall\'orario generale' : 'da convalidare'}, ${formattaOre(proposta.minuti)} ore${proposta.nota ? ` · ${proposta.nota}` : altri}`}
      >
        {oreCorte(proposta.minuti)}
        {ridotta && <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#d9a400]" aria-hidden="true" />}
      </button>
    );
  }
  if (g?.assenza === 'FERIE' || g?.assenza === 'MALATTIA' || g?.assenza === 'INFORTUNIO') {
    const a = INTERE[g.assenza];
    return (
      <span className={`${base} font-semibold ${a.classi}`} title={`${quando}: ${a.nome} approvat${g.assenza === 'INFORTUNIO' ? 'o' : 'a'}`}>
        {a.sigla}
      </span>
    );
  }
  if (g?.minutiAltri) return <span className={`${base} text-gray-400`} title={`${quando}: ${formattaOre(g.minutiAltri)} ore su altri progetti${permesso}`}>{oreCorte(g.minutiAltri)}</span>;
  return <span className={base} />;
}

/** Assenze di tutto il giorno: colori, sigla e nome nella casella (come la legenda). */
const INTERE = {
  FERIE: { classi: 'bg-[#dceaf7] text-[#0c4577]', sigla: 'FE', nome: 'ferie' },
  MALATTIA: { classi: 'bg-[#f3e1f0] text-[#6d2a63]', sigla: 'MA', nome: 'malattia' },
  INFORTUNIO: { classi: 'bg-[#e6e3f7] text-[#3b2d82]', sigla: 'IN', nome: 'infortunio' },
} as const;

/** Legenda dei colori delle caselle. */
function Legenda() {
  const voce = (classi: string, testo: string, segno: ReactNode = '') => (
    <span className="inline-flex items-center gap-1.5">
      <span className={`relative inline-flex h-4 min-w-[1.25rem] items-center justify-center rounded px-0.5 text-[0.6rem] font-semibold ${classi}`}>{segno}</span>
      {testo}
    </span>
  );
  return (
    <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600" aria-label="Legenda">
      {voce('bg-[#e7f4ea] text-verde-testo', 'ore registrate', '8')}
      {voce('outline-dashed outline-1 -outline-offset-1 outline-marchio text-marchio', 'da convalidare', '8')}
      {voce('outline-dashed outline-1 -outline-offset-1 outline-marchio text-marchio', 'ridotta per il massimo', <>5<span className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-[#d9a400]" /></>)}
      {voce('text-gray-400', 'prevista (giorno futuro)', '8')}
      {voce('text-gray-400', 'ore su altri progetti', '3')}
      {voce('bg-[#dceaf7] text-[#0c4577]', 'ferie', 'FE')}
      {voce('bg-[#f3e1f0] text-[#6d2a63]', 'malattia', 'MA')}
      {voce(INTERE.INFORTUNIO.classi, 'infortunio', 'IN')}
      {voce('bg-gray-100 text-gray-400', 'festivo', '·')}
    </p>
  );
}

/** Righe di fasce orarie modificabili (stesse regole del pannello del calendario: 1-6, senza sovrapposizioni). */
type Riga = FasciaOraria & { chiave: number };
let contatore = 0;
const riga = (f: FasciaOraria): Riga => ({ ...f, chiave: ++contatore });
function EditorFasce({ righe, onCambia, disattivato }: { righe: Riga[]; onCambia: (r: Riga[]) => void; disattivato?: boolean }) {
  const sovrapposte = new Set(coppieSovrapposte(righe).flat());
  const aggiorna = (k: number, campo: 'oraInizio' | 'oraFine', valore: string) => onCambia(righe.map((r) => (r.chiave === k ? { ...r, [campo]: valore } : r)));
  return (
    <div>
      <ul className="space-y-1">
        {righe.map((f, i) => (
          <li key={f.chiave} className="flex items-center gap-1.5">
            <input type="time" step={300} disabled={disattivato} aria-label={`Inizio fascia ${i + 1}`} className={classiInput(sovrapposte.has(i) ? 'x' : undefined)} value={f.oraInizio} onChange={(e) => aggiorna(f.chiave, 'oraInizio', e.target.value)} />
            <span className="text-gray-400">–</span>
            <input type="time" step={300} disabled={disattivato} aria-label={`Fine fascia ${i + 1}`} className={classiInput(f.oraFine && f.oraInizio && f.oraFine <= f.oraInizio ? 'x' : undefined)} value={f.oraFine} onChange={(e) => aggiorna(f.chiave, 'oraFine', e.target.value)} />
            <button type="button" className="rounded px-1.5 py-1 text-errore hover:bg-[#fdf3f2] disabled:invisible" disabled={disattivato || righe.length === 1} onClick={() => onCambia(righe.filter((x) => x.chiave !== f.chiave))} aria-label={`Togli fascia ${i + 1}`}>
              <Icona nome="chiudi" dimensione={14} />
            </button>
          </li>
        ))}
      </ul>
      {sovrapposte.size > 0 && <p className="mt-0.5 text-xs text-errore">Le fasce si sovrappongono fra loro.</p>}
      {righe.length < 6 && !disattivato && (
        <Pulsante variante="leggero" className="mt-1 !px-2 !py-0.5" onClick={() => onCambia([...righe, riga({ oraInizio: righe[righe.length - 1]?.oraFine || '08:00', oraFine: '' })])}>
          + Aggiungi fascia
        </Pulsante>
      )}
    </div>
  );
}
const fasceValide = (righe: FasciaOraria[]) => righe.length > 0 && righe.every((f) => isOrarioValido(f.oraInizio) && isOrarioValido(f.oraFine) && f.oraFine > f.oraInizio) && coppieSovrapposte(righe).length === 0;
const senzaChiave = (righe: Riga[]): FasciaOraria[] => righe.map(({ oraInizio, oraFine }) => ({ oraInizio, oraFine })).sort((a, b) => a.oraInizio.localeCompare(b.oraInizio));

/**
 * Giorno tipo proposto per un orario nuovo: 08-12 e 13-17, accorciato se il tetto da contratto è più
 * basso (part-time 6 ore → 08-12 e 13-15), così il modulo parte già dentro il massimo.
 */
function giornoTipo(tetto: number | null): FasciaOraria[] {
  const durata = tetto == null ? 480 : Math.min(480, tetto);
  if (durata <= 240) return [{ oraInizio: '08:00', oraFine: orarioDaMinuti(minutiDaOrario('08:00') + durata) }];
  return [
    { oraInizio: '08:00', oraFine: '12:00' },
    { oraInizio: '13:00', oraFine: orarioDaMinuti(minutiDaOrario('13:00') + durata - 240) },
  ];
}

/** Riga con il totale delle fasce e il massimo da contratto (e del progetto), rossa se si va oltre. */
function TotaleEMassimo({ minuti, altri = 0, tetto, maxProgetto }: { minuti: number; altri?: number; tetto: number | null; maxProgetto: number | null }) {
  const oltreTetto = tetto != null && minuti + altri > tetto;
  const oltreProgetto = maxProgetto != null && minuti > maxProgetto;
  return (
    <p className={`cifre text-sm ${oltreTetto || oltreProgetto ? 'font-semibold text-errore' : 'text-gray-700'}`}>
      Totale <b>{formattaOre(minuti)}</b> ore
      {altri > 0 && <> + {formattaOre(altri)} su altri progetti</>}
      {tetto != null && <> · massimo {formattaOre(tetto)} al giorno da contratto</>}
      {maxProgetto != null && <> · massimo del progetto {formattaOre(maxProgetto)}</>}
    </p>
  );
}

/** Finestra dell'orario generale di una persona sul progetto: fasce, dal giorno, nota; salva o togli. */
function ModaleOrario({ persona, progetto, dalIniziale, onChiudi, onSalvato }: { persona: PersonaGriglia; progetto: ProgettoGriglia; dalIniziale: string; onChiudi: () => void; onSalvato: (testo: string) => void }) {
  const nome = `${persona.dipendente.cognome} ${persona.dipendente.nome}`;
  const [righe, setRighe] = useState<Riga[]>(() => (persona.orario?.fasce ?? giornoTipo(persona.tettoMinuti)).map(riga));
  const [dal, setDal] = useState(persona.orario?.dataInizio ?? dalIniziale);
  const [note, setNote] = useState(persona.orario?.note ?? '');
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const valide = fasceValide(righe);
  const minuti = valide ? minutiFasce(righe) : 0;
  const oltre = (persona.tettoMinuti != null && minuti > persona.tettoMinuti) || (progetto.maxMinutiGiorno != null && minuti > progetto.maxMinutiGiorno);

  const salva = async () => {
    setErrore(null);
    setInvio(true);
    try {
      await api.put('/api/orari-generali', { dipendenteId: persona.dipendente.id, progettoId: progetto.id, dataInizio: dal, fasce: senzaChiave(righe), note });
      onSalvato(`Orario generale di ${nome} salvato: dal ${formattaData(dal)} ogni giorno lavorativo è da convalidare.`);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setInvio(false);
    }
  };
  const togli = async () => {
    if (!persona.orario || !window.confirm(`Togliere l'orario generale di ${nome}? I giorni ancora da convalidare spariscono; le ore già convalidate restano.`)) return;
    setInvio(true);
    try {
      await api.delete(`/api/orari-generali/${persona.orario.id}`);
      onSalvato(`Orario generale di ${nome} tolto.`);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setInvio(false);
    }
  };

  return (
    <Modale titolo={`Orario generale · ${nome}`} aperta onChiudi={onChiudi}>
      <div className="space-y-3 text-sm">
        <p className="text-gray-600">
          Progetto <b>{progetto.codice}</b> {progetto.nome}. Dal giorno scelto, ogni giorno lavorativo l'orario compare <b>da convalidare</b> nella griglia: non conta nelle ore finché non lo convalidi. Sabati, domeniche, festivi e ferie si saltano da soli.
        </p>
        <div>
          <span className="mb-1 block text-xs font-semibold text-gray-600">Fasce del giorno tipo</span>
          <EditorFasce righe={righe} onCambia={setRighe} />
        </div>
        <TotaleEMassimo minuti={minuti} tetto={persona.tettoMinuti} maxProgetto={progetto.maxMinutiGiorno} />
        <div className="flex flex-wrap gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-gray-600">Dal giorno</span>
            <input type="date" className={classiInput()} value={dal} onChange={(e) => setDal(e.target.value)} />
          </label>
          <label className="block min-w-0 flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-600">Nota (facoltativa, va sulle ore convalidate)</span>
            <input className={classiInput()} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        {errore && <Avviso tipo="errore">{errore}</Avviso>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
          {persona.orario ? (
            <Pulsante variante="pericolo" disabled={invio} onClick={togli}>
              Togli orario
            </Pulsante>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <Pulsante onClick={onChiudi}>Annulla</Pulsante>
            <Pulsante variante="primario" disabled={invio || !valide || oltre || !dal} onClick={salva}>
              {invio ? 'Salvataggio…' : 'Salva orario generale'}
            </Pulsante>
          </span>
        </div>
      </div>
    </Modale>
  );
}

/** Finestra di un giorno da convalidare: fasce proposte (correggibili), convalida o scarta. */
function ModaleProposta({ persona, proposta, invio, onChiudi, onConvalida, onScarta }: {
  persona: PersonaGriglia;
  proposta: PropostaOrario;
  invio: boolean;
  onChiudi: () => void;
  onConvalida: (fasce?: FasciaOraria[]) => void;
  onScarta: () => void;
}) {
  const nome = `${persona.dipendente.cognome} ${persona.dipendente.nome}`;
  const giorno = persona.giorni[proposta.data];
  const [righe, setRighe] = useState<Riga[]>(() => (proposta.fasce.length ? proposta.fasce : persona.orario?.fasce ?? []).map(riga));
  const valide = fasceValide(righe);
  const minuti = valide ? minutiFasce(righe) : 0;
  const altri = giorno?.minutiAltri ?? 0;
  // massimo di questo giorno: le sue ore da contratto (il server ricontrolla alla convalida)
  const tettoGiorno = minutiTettoGiorno(persona.orarioMinuti, proposta.data);
  const oltre = tettoGiorno != null && minuti + altri > tettoGiorno;
  const modificate = JSON.stringify(senzaChiave(righe)) !== JSON.stringify(proposta.fasce);
  const quando = `${NOMI_GIORNO[giornoDellaSettimana(proposta.data)]} ${formattaData(proposta.data)}`;

  return (
    <Modale titolo={`${nome} · ${quando}`} aperta onChiudi={onChiudi}>
      <div className="space-y-3 text-sm">
        {persona.orario && (
          <p className="text-gray-600">
            Orario generale: <b className="cifre">{fasceBrevi(persona.orario.fasce)}</b> ({formattaOre(persona.orario.minuti)} ore).
          </p>
        )}
        {proposta.nota && <Avviso tipo="attenzione">{proposta.nota}.</Avviso>}
        {proposta.futura && <Avviso tipo="info">Giorno futuro: si convalida a giornata fatta. Puoi già scartarlo se sai che quel giorno non lavorerà sul progetto.</Avviso>}
        <div>
          <span className="mb-1 block text-xs font-semibold text-gray-600">Fasce da convalidare</span>
          <EditorFasce righe={righe} onCambia={setRighe} disattivato={proposta.futura} />
        </div>
        <TotaleEMassimo minuti={minuti} altri={altri} tetto={tettoGiorno} maxProgetto={null} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
          <span className="flex flex-wrap gap-2">
            <Pulsante variante="pericolo" disabled={invio} onClick={onScarta} title="Quel giorno l'orario non vale: nessuna ora, e il giorno non si propone più">
              Scarta il giorno
            </Pulsante>
            <Link to={`/calendario?dipendente=${persona.dipendente.id}&data=${proposta.data}`} className="self-center text-sm text-marchio hover:underline">
              Apri nel calendario
            </Link>
          </span>
          <Pulsante variante="primario" disabled={invio || proposta.futura || !valide || oltre || (minuti === 0 && righe.length > 0)} onClick={() => onConvalida(modificate ? senzaChiave(righe) : undefined)}>
            <Icona nome="spunta" dimensione={15} /> {modificate ? 'Convalida con le correzioni' : 'Convalida'}
          </Pulsante>
        </div>
      </div>
    </Modale>
  );
}

/** "Aggiungi una persona": sceglie un dipendente attivo non ancora assegnato e lo assegna al progetto. */
function ModaleAggiungi({ progetto, presenti, onChiudi, onAggiunta }: { progetto: ProgettoGriglia; presenti: Set<number>; onChiudi: () => void; onAggiunta: (dipendenteId: number) => void }) {
  const { dati: dipendenti } = usaDati<Dipendente[]>('/api/dipendenti');
  const [scelto, setScelto] = useState('');
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const opzioni = (dipendenti ?? [])
    .filter((d) => d.stato === 'ATTIVO' && !presenti.has(d.id))
    .map((d) => ({ valore: String(d.id), etichetta: `${d.cognome} ${d.nome}`, dettaglio: [d.matricola, d.mansione].filter(Boolean).join(' · ') }));

  const aggiungi = async () => {
    setErrore(null);
    setInvio(true);
    try {
      await api.post(`/api/progetti/${progetto.id}/dipendenti`, { dipendenteId: Number(scelto) });
      onAggiunta(Number(scelto));
    } catch (e) {
      setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setInvio(false);
    }
  };

  return (
    <Modale titolo={`Aggiungi una persona a ${progetto.codice}`} aperta onChiudi={onChiudi}>
      <div className="space-y-3 text-sm">
        <p className="text-gray-600">La persona viene assegnata al progetto; subito dopo si apre il suo orario generale.</p>
        {!dipendenti ? (
          <Caricamento />
        ) : opzioni.length === 0 ? (
          <Avviso tipo="info">Tutti i dipendenti attivi sono già su questo progetto.</Avviso>
        ) : (
          <SceltaConRicerca etichetta="Dipendente" opzioni={opzioni} valore={scelto} onCambia={setScelto} segnaposto="Cerca per nome o matricola…" />
        )}
        {errore && <Avviso tipo="errore">{errore}</Avviso>}
        <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
          <Pulsante onClick={onChiudi}>Annulla</Pulsante>
          <Pulsante variante="primario" disabled={!scelto || invio} onClick={aggiungi}>
            {invio ? 'Aggiunta…' : 'Aggiungi e imposta l\'orario'}
          </Pulsante>
        </div>
      </div>
    </Modale>
  );
}
