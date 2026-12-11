// "><(((º> sabusabu <º)))><"
/**
 * Elenco dei progetti.
 *
 * - HR: tutti i progetti, con ricerca a caratteri e filtro di stato; "Nuovo progetto" e il
 *   clic su una riga aprono la pagina del progetto (/progetti/nuovo, /progetti/:id) con
 *   dati, dipendenti assegnati, documentazione e note (Giorno 17, 24/11/2026: prima era
 *   una finestra).
 * - Dipendente ("I miei progetti"): solo i progetti a cui è assegnato, in sola lettura
 *   (dal Giorno 20 la documentazione la carica solo HR).
 *
 * `?apri=<id>` (link dalla Dashboard) porta direttamente alla pagina del progetto.
 *
 * 11/12/2026 (proposta di interfaccia 3, solo HR): colonne "Ore del mese" e "Andamento". La barra
 * dell'andamento confronta l'avanzamento dichiarato (riempimento) con il tempo passato fra inizio e
 * fine (tacca verticale): rossa se il tempo supera il lavoro di oltre 10 punti. I numeri vengono
 * dalla Dashboard (src/andamento.ts), senza rotte nuove.
 */
import { useState } from 'react';
import { usaAndamento, type AndamentoProgetto } from '../andamento';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { formattaData } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { STATI_PROGETTO } from '../../comune/schemi';
import { useAuth } from '../auth';
import { coloreProgetto } from '../colori';
import { Icona } from '../componenti/icone';
import { tempoTrascorso } from '../componenti/IndicatoriProgetto';
import { Tabella, type Colonna } from '../componenti/Tabella';
import { Avviso, Caricamento, Etichetta, IntestazionePagina, Pulsante, StatoVuoto } from '../componenti/ui';
import type { Progetto } from '../tipi';
import { usaDati } from '../usaDati';
import { ETICHETTE_STATO_PROGETTO } from './SchedaProgetto';

export function Progetti() {
  const { admin, utente } = useAuth();
  const naviga = useNavigate();
  const [parametri] = useSearchParams();
  // Il dipendente vede solo i suoi progetti (il server rifiuta comunque quelli degli altri).
  const { dati, errore, caricamento } = usaDati<Progetto[]>(admin ? '/api/progetti' : `/api/progetti?assegnatiA=${utente?.dipendenteId ?? 0}`);
  const [filtroStato, setFiltroStato] = useState<Progetto['stato'] | ''>(admin ? '' : 'ATTIVO');
  // Ore del mese e avanzamento (solo HR): arrivano dopo l'elenco, le colonne restano vuote finché servono.
  const andamento = usaAndamento(admin);

  const daAprire = Number(parametri.get('apri')) || null;
  if (daAprire) return <Navigate to={`/progetti/${daAprire}`} replace />;

  const colonne: Colonna<Progetto>[] = [
    {
      chiave: 'codice',
      titolo: 'Codice',
      valore: (p) => p.codice,
      render: (p) => (
        <span className="inline-flex items-center gap-2 whitespace-nowrap font-medium">
          <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: coloreProgetto(p) }} />
          {p.codice}
        </span>
      ),
    },
    { chiave: 'nome', titolo: 'Nome', valore: (p) => p.nome, principale: true },
    { chiave: 'cliente', titolo: 'Cliente', valore: (p) => p.cliente },
    { chiave: 'inizio', titolo: 'Inizio', valore: (p) => p.dataInizio, render: (p) => formattaData(p.dataInizio) },
    { chiave: 'fine', titolo: 'Fine', valore: (p) => p.dataFine, render: (p) => (p.dataFine ? formattaData(p.dataFine) : '—') },
    ...(admin
      ? ([
          {
            chiave: 'max',
            titolo: 'Max ore/giorno',
            valore: (p) => p.maxMinutiGiorno,
            render: (p) => (p.maxMinutiGiorno != null ? formattaOre(p.maxMinutiGiorno) : <span className="text-gray-400">nessun limite</span>),
            allinea: 'destra',
          },
          {
            chiave: 'assegnati',
            titolo: 'Dipendenti',
            valore: (p) => p.assegnati ?? 0,
            render: (p) => (p.assegnati ? p.assegnati : <span className="text-[#8e2a1f]" title="Nessuno può registrare ore">nessuno</span>),
            allinea: 'destra',
          },
          {
            chiave: 'oreMese',
            titolo: 'Ore del mese',
            valore: (p) => andamento?.progetti.get(p.id)?.minutiMese ?? 0,
            render: (p) => {
              const minuti = andamento?.progetti.get(p.id)?.minutiMese ?? 0;
              return minuti ? formattaOre(minuti) : <span className="text-gray-400">—</span>;
            },
            allinea: 'destra',
          },
          {
            chiave: 'andamento',
            titolo: 'Andamento',
            // Ordinando per andamento vengono prima i più indietro (tempo − avanzamento più alto).
            valore: (p) => ritardo(p, andamento?.progetti.get(p.id), andamento?.oggi) ?? -1000,
            render: (p) => <BarraAndamento progetto={p} andamento={andamento?.progetti.get(p.id)} oggi={andamento?.oggi} />,
          },
        ] satisfies Colonna<Progetto>[])
      : []),
    {
      chiave: 'stato',
      titolo: 'Stato',
      valore: (p) => p.stato,
      render: (p) => <Etichetta colore={ETICHETTE_STATO_PROGETTO[p.stato].colore}>{ETICHETTE_STATO_PROGETTO[p.stato].testo}</Etichetta>,
    },
  ];

  return (
    <>
      <IntestazionePagina
        titolo={admin ? 'Progetti' : 'I miei progetti'}
        sottotitolo={admin ? 'Progetti e commesse: dati, dipendenti assegnati, documentazione e note' : 'I progetti a cui sei assegnato: sono quelli su cui HR registra le tue ore'}
        azioni={
          admin && (
            <>
              {/* 11/12/2026: i progetti nel tempo (pagine/Cronoprogramma.tsx). */}
              <Pulsante onClick={() => naviga('/cronoprogramma')}>
                <Icona nome="cronoprogramma" dimensione={15} /> Cronoprogramma
              </Pulsante>
              <Pulsante variante="primario" onClick={() => naviga('/progetti/nuovo')}>
                + Nuovo progetto
              </Pulsante>
            </>
          )
        }
      />
      {errore && <Avviso tipo="errore">{errore}</Avviso>}
      {caricamento && !dati && <Caricamento />}
      {dati && (
        <Tabella
          righe={dati.filter((p) => !filtroStato || p.stato === filtroStato)}
          colonne={colonne}
          chiaveRiga={(p) => p.id}
          testoRicerca={(p) => `${p.codice} ${p.nome} ${p.cliente ?? ''} ${p.descrizione ?? ''} ${p.commessaSkytower ?? ''}`}
          onRiga={(p) => naviga(`/progetti/${p.id}`)}
          ordinamentoIniziale={{ chiave: 'codice', verso: 1 }}
          // 11/12/2026: stato vuoto che spiega e propone la prima azione (proposta di interfaccia 6).
          vuoto={
            filtroStato && dati.length > 0 ? (
              <StatoVuoto compatto icona="progetti" titolo={`Nessun progetto ${ETICHETTE_STATO_PROGETTO[filtroStato].testo.toLowerCase()}`} azione={<Pulsante variante="leggero" onClick={() => setFiltroStato('')}>Mostra tutti</Pulsante>} />
            ) : admin ? (
              <StatoVuoto
                compatto
                icona="progetti"
                titolo="Nessun progetto"
                testo="I progetti (o commesse) sono le voci su cui si registrano le ore. Create il primo, poi assegnate i dipendenti che ci lavorano."
                azione={<Pulsante variante="primario" onClick={() => naviga('/progetti/nuovo')}>+ Nuovo progetto</Pulsante>}
              />
            ) : (
              <StatoVuoto compatto icona="progetti" titolo="Non sei assegnato a nessun progetto" testo="HR ti assegna ai progetti su cui lavori: se ne manca uno, rivolgiti all'ufficio del personale." />
            )
          }
          strumenti={
            <select aria-label="Filtra per stato" className="rounded border border-gray-300 bg-white px-2 py-1.5 text-sm" value={filtroStato} onChange={(e) => setFiltroStato(e.target.value as typeof filtroStato)}>
              <option value="">Tutti gli stati</option>
              {STATI_PROGETTO.map((s) => (
                <option key={s} value={s}>
                  {ETICHETTE_STATO_PROGETTO[s].testo}
                </option>
              ))}
            </select>
          }
        />
      )}
    </>
  );
}

/** Punti di ritardo: tempo trascorso − avanzamento dichiarato; null se manca uno dei due o il progetto è chiuso. */
function ritardo(p: Progetto, a: AndamentoProgetto | undefined, oggi: string | undefined): number | null {
  if (!oggi || p.stato === 'CHIUSO' || !a?.avanzamento) return null;
  const tempo = tempoTrascorso(p.dataInizio, p.dataFine, oggi);
  return tempo == null ? null : tempo - a.avanzamento.percentuale;
}

/**
 * Barra dell'andamento: riempimento = avanzamento dichiarato, tacca = tempo trascorso.
 * Verde se il lavoro tiene il passo col tempo, rossa se è indietro di oltre 10 punti.
 * Senza avanzamento dichiarato mostra solo il tempo; senza data di fine solo l'avanzamento.
 */
function BarraAndamento({ progetto: p, andamento: a, oggi }: { progetto: Progetto; andamento?: AndamentoProgetto; oggi?: string }) {
  if (!oggi || p.stato === 'CHIUSO') return <span className="text-gray-400">—</span>;
  const tempo = tempoTrascorso(p.dataInizio, p.dataFine, oggi);
  const fatto = a?.avanzamento?.percentuale ?? null;
  if (tempo == null && fatto == null) return <span className="text-xs text-gray-400">non dichiarato</span>;
  const indietro = (ritardo(p, a, oggi) ?? 0) > 10;
  const testo = [fatto != null ? `${fatto}%` : null, tempo != null ? `tempo ${tempo}%` : null].filter(Boolean).join(' · ');
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" title={`Avanzamento dichiarato ${fatto != null ? `${fatto}%` : 'non indicato'}${tempo != null ? `, tempo trascorso ${tempo}%` : ''}${indietro ? ': indietro' : ''}`}>
      <span className="relative h-2 w-20 shrink-0 overflow-hidden rounded-full bg-gray-100">
        {fatto != null && <span className={`absolute inset-y-0 left-0 rounded-full ${indietro ? 'bg-[#c0392b]' : 'bg-[#65bc7b]'}`} style={{ width: `${fatto}%` }} />}
        {tempo != null && <span className="absolute inset-y-[-2px] w-0.5 bg-testo-forte" style={{ left: `calc(${tempo}% - 1px)` }} />}
      </span>
      <span className={`cifre text-xs ${indietro ? 'font-semibold text-[#8e2a1f]' : 'text-gray-600'}`}>{testo}</span>
    </span>
  );
}
