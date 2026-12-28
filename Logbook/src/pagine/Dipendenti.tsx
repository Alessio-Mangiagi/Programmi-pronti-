// "><(((º> sabusabu <º)))><"
/**
 * Elenco dei dipendenti (solo HR): ricerca per nome, matricola, codice fiscale, mansione
 * o reparto; filtro attivi/cessati; clic su una riga per aprire la scheda.
 *
 * 11/12/2026 (proposta di interfaccia 4): colonne "Ore del mese" (lavorate su attese, colori e
 * soglie della Dashboard, più i giorni senza ore fino a ieri) e "Ferie residue" (saldo di
 * GET /api/saldi, vuoto se HR non ha scritto la quota); accanto al nome un segno per gli attestati
 * scaduti o in scadenza nei prossimi 30 giorni. Ore e attestati vengono dalla Dashboard
 * (src/andamento.ts): nessuna rotta nuova. Il contratto va fra le colonne dei soli schermi larghi.
 */
import { useMemo, useState } from 'react';
import type { Saldo } from '../../comune/saldi';
import { formattaOre } from '../../comune/orari';
import { statoOre, usaAndamento, type AndamentoDipendente } from '../andamento';
import { useNavigate } from 'react-router-dom';
import { formattaEuro } from '../../comune/importi';
import { ETICHETTE_CONTRATTO } from '../../comune/schemi';
import { Icona } from '../componenti/icone';
import { Tabella, type Colonna } from '../componenti/Tabella';
import { Avviso, Caricamento, Etichetta, IntestazionePagina, Pulsante, StatoVuoto } from '../componenti/ui';
import type { Dipendente } from '../tipi';
import { usaDati } from '../usaDati';

/** Saldo di un dipendente da GET /api/saldi (null se la quota non è stata scritta). */
type RigaSaldo = { dipendenteId: number; saldo: Saldo | null };

const COLORI_ORE = {
  'in-linea': 'text-verde-testo',
  indietro: 'text-[#6b4a00]',
  'molto-indietro': 'text-[#8e2a1f]',
  'nessuna-attesa': 'text-gray-500',
} as const;
const numero = (n: number) => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 }).format(n);

/** Segno degli attestati accanto al nome: rosso se ce n'è almeno uno scaduto, giallo se solo in scadenza. */
function SegnoAttestati({ a }: { a?: AndamentoDipendente }) {
  if (!a || (!a.attestatiScaduti && !a.attestatiInScadenza)) return null;
  const scaduti = a.attestatiScaduti > 0;
  const testo = [scaduti ? `${a.attestatiScaduti} scadut${a.attestatiScaduti === 1 ? 'o' : 'i'}` : null, a.attestatiInScadenza ? `${a.attestatiInScadenza} in scadenza` : null].filter(Boolean).join(', ');
  return (
    <span
      className={`ml-2 inline-flex items-center gap-1 rounded-full px-1.5 py-px align-middle text-[0.68rem] font-semibold ${scaduti ? 'bg-[#fbe4e1] text-[#8e2a1f]' : 'bg-[#fdf1d6] text-[#6b4a00]'}`}
      title={`Attestati: ${testo}`}
    >
      <Icona nome="attestato" dimensione={11} />
      {a.attestatiScaduti + a.attestatiInScadenza}
    </span>
  );
}

// 04/12/2026: codice fiscale e reparto solo sugli schermi larghi (la tabella usciva a destra e la colonna
// Stato era tagliata); sul telefono lo stato sta accanto al nome. Restano cercabili.
// 11/12/2026: colonne costruite con l'andamento del mese e i saldi (arrivano dopo l'elenco).
const colonneDipendenti = (andamento: ReturnType<typeof usaAndamento>, saldi: Map<number, Saldo | null> | null): Colonna<Dipendente>[] => [
  { chiave: 'matricola', titolo: 'Matricola', valore: (d) => d.matricola },
  // principale: sul telefono il nome fa da titolo della scheda (componenti/Tabella.tsx).
  {
    chiave: 'nome',
    titolo: 'Cognome e nome',
    valore: (d) => `${d.cognome} ${d.nome}`,
    render: (d) => (
      <span className="font-medium">
        {d.cognome} {d.nome}
        <SegnoAttestati a={andamento?.dipendenti.get(d.id)} />
      </span>
    ),
    principale: true,
    classe: 'whitespace-nowrap',
  },
  { chiave: 'cf', titolo: 'Codice fiscale', valore: (d) => d.codiceFiscale, classe: 'font-mono text-xs', secondaria: true },
  { chiave: 'mansione', titolo: 'Mansione', valore: (d) => d.mansione },
  { chiave: 'reparto', titolo: 'Reparto', valore: (d) => d.reparto, secondaria: true },
  { chiave: 'contratto', titolo: 'Contratto', valore: (d) => ETICHETTE_CONTRATTO[d.tipoContratto], classe: 'whitespace-nowrap', secondaria: true },
  { chiave: 'ore', titolo: 'Ore sett.', valore: (d) => d.oreSettimanali, allinea: 'destra' },
  {
    chiave: 'oreMese',
    titolo: 'Ore del mese',
    // Ordinando: prima chi è più indietro (percentuale più bassa).
    valore: (d) => {
      const a = andamento?.dipendenti.get(d.id);
      return a ? (statoOre(a.minutiLavorati, a.minutiAttesi).percentuale ?? 1000) : null;
    },
    render: (d) => {
      const a = andamento?.dipendenti.get(d.id);
      if (!a) return <span className="text-gray-400">—</span>;
      const { percentuale, stato } = statoOre(a.minutiLavorati, a.minutiAttesi);
      return (
        <span className="whitespace-nowrap" title={`${formattaOre(a.minutiLavorati)} lavorate su ${formattaOre(a.minutiAttesi)} attese${a.giorniSenzaOre ? `; ${a.giorniSenzaOre} giorni senza ore` : ''}`}>
          <span className={`cifre font-medium ${COLORI_ORE[stato]}`}>{formattaOre(a.minutiLavorati)}</span>
          <span className="cifre text-xs text-gray-500"> / {formattaOre(a.minutiAttesi)}{percentuale != null ? ` · ${percentuale}%` : ''}</span>
          {a.giorniSenzaOre > 0 && <span className="ml-1.5 rounded bg-[#fbe4e1] px-1 text-[0.68rem] font-semibold text-[#8e2a1f]">{a.giorniSenzaOre} gg vuoti</span>}
        </span>
      );
    },
    allinea: 'destra',
  },
  {
    chiave: 'ferie',
    titolo: 'Ferie residue',
    valore: (d) => saldi?.get(d.id)?.ferie.residue ?? null,
    render: (d) => {
      const s = saldi?.get(d.id);
      if (!s) return <span className="text-gray-400" title="Quota di ferie non ancora scritta nella scheda">—</span>;
      return <span className={`cifre ${s.ferie.residue < 0 ? 'text-[#8e2a1f]' : ''}`}>{numero(s.ferie.residue)} g</span>;
    },
    allinea: 'destra',
  },
  { chiave: 'lordo', titolo: 'Costo lordo in corso', valore: (d) => d.costoOrarioLordoCent ?? null, render: (d) => formattaEuro(d.costoOrarioLordoCent), allinea: 'destra' },
  {
    chiave: 'account',
    titolo: 'Account',
    valore: (d) => d.utente?.username ?? null,
    render: (d) => (d.utente ? <span className={d.utente.attivo ? '' : 'text-gray-400 line-through'}>{d.utente.username}</span> : <span className="text-gray-400">—</span>),
  },
  {
    chiave: 'stato',
    titolo: 'Stato',
    valore: (d) => d.stato,
    accantoAlTitolo: true,
    render: (d) => (d.stato === 'ATTIVO' ? <Etichetta colore="verde">Attivo</Etichetta> : <Etichetta colore="grigio">Cessato</Etichetta>),
  },
];

export function Dipendenti() {
  const naviga = useNavigate();
  const { dati, errore, caricamento } = usaDati<Dipendente[]>('/api/dipendenti');
  const [filtroStato, setFiltroStato] = useState<'ATTIVO' | 'CESSATO' | ''>('ATTIVO');
  // Pagina solo HR: andamento del mese (Dashboard) e saldi di ferie e permessi di tutti gli attivi.
  const andamento = usaAndamento(true);
  const { dati: righeSaldi } = usaDati<RigaSaldo[]>('/api/saldi');
  const saldi = useMemo(() => (righeSaldi ? new Map(righeSaldi.map((r) => [r.dipendenteId, r.saldo])) : null), [righeSaldi]);
  const colonne = useMemo(() => colonneDipendenti(andamento, saldi), [andamento, saldi]);

  const righe = (dati ?? []).filter((d) => !filtroStato || d.stato === filtroStato);

  return (
    <>
      <IntestazionePagina
        titolo="Dipendenti"
        sottotitolo="Anagrafica, contratto, costi orari e account di accesso"
        azioni={
          <Pulsante variante="primario" onClick={() => naviga('/dipendenti/nuovo')}>
            + Nuovo dipendente
          </Pulsante>
        }
      />
      {errore && <Avviso tipo="errore">{errore}</Avviso>}
      {caricamento && !dati && <Caricamento />}
      {dati && (
        <Tabella
          righe={righe}
          colonne={colonne}
          chiaveRiga={(d) => d.id}
          testoRicerca={(d) => `${d.nome} ${d.cognome} ${d.matricola} ${d.codiceFiscale ?? ''} ${d.mansione ?? ''} ${d.reparto ?? ''} ${d.email ?? ''}`}
          onRiga={(d) => naviga(`/dipendenti/${d.id}`)}
          ordinamentoIniziale={{ chiave: 'nome', verso: 1 }}
          // 11/12/2026: stato vuoto che spiega e propone la prima azione (proposta di interfaccia 6).
          vuoto={
            filtroStato && (dati?.length ?? 0) > 0 ? (
              <StatoVuoto compatto icona="dipendenti" titolo={filtroStato === 'CESSATO' ? 'Nessun dipendente cessato' : 'Nessun dipendente attivo'} azione={<Pulsante variante="leggero" onClick={() => setFiltroStato('')}>Mostra tutti</Pulsante>} />
            ) : (
              <StatoVuoto
                compatto
                icona="dipendenti"
                titolo="Nessun dipendente"
                testo="Aggiungeteli uno alla volta oppure tutti insieme da un Excel con Importa → Import massivo."
                azione={<Pulsante variante="primario" onClick={() => naviga('/dipendenti/nuovo')}>+ Nuovo dipendente</Pulsante>}
              />
            )
          }
          strumenti={
            <select
              aria-label="Filtra per stato"
              className="rounded border border-gray-300 bg-white px-2 py-1.5 text-sm"
              value={filtroStato}
              onChange={(e) => setFiltroStato(e.target.value as typeof filtroStato)}
            >
              <option value="ATTIVO">Solo attivi</option>
              <option value="CESSATO">Solo cessati</option>
              <option value="">Tutti</option>
            </select>
          }
        />
      )}
    </>
  );
}
