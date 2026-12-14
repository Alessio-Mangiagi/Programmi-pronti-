// "><(((º> sabusabu <º)))><"
/**
 * Sezione «Timesheet e costi del progetto» della scheda progetto (12/12/2026 sera, solo HR). Richiesta: «trasponi il
 * lavoro che abbiamo fatto per i dipendenti nei progetti per eseguire le medesime operazioni ma sui progetti».
 *
 * È la sezione «Timesheet e pagamenti» del dipendente (TimesheetDipendente.tsx) letta per colonna: una riga per
 * dipendente (assegnato al progetto, o con ore), i numeri presi dal timesheet di ognuno (comune/timesheet-progetto.ts).
 * Tutto sulla stessa pagina, una parte sotto l'altra:
 * 1. mese da vedere e «Scarica Excel» (quattro fogli con le formule vive, servizi/timesheet-progetto-excel.ts);
 * 2. indicatori del mese e del progetto (ore, costo, dipendenti, costo medio, costo fino a oggi e preventivo);
 * 3. griglia delle ore: tariffa di ogni dipendente sul progetto, ore giorno per giorno, totale e importo; sotto le ore
 *    del giorno, il costo del giorno e il progressivo. Nei mesi gestiti da Copilota le celle si scrivono, con le
 *    stesse regole della griglia del dipendente: al massimo la riga PRES del dipendente (ore da contratto meno ferie,
 *    permessi e malattia) meno le ore sugli altri progetti, e non oltre le ore massime del progetto; festivi, sabati,
 *    domeniche, giorni futuri, fuori rapporto o fuori dal periodo del progetto bloccati (grigi, col motivo). Mentre si
 *    scrive tutto il mese si rifà (chiudiMeseProgetto, lo stesso calcolo del server); «Salva le ore» le manda
 *    (PUT /api/timesheet-progetti/:id/ore) e il server le mette nel calendario di ogni dipendente dalle 08:00, tutte o
 *    nessuna; le celle sbagliate tornano in rosso;
 * 4. costi del mese giorno per giorno (€) col progressivo e, dal 14/12/2026, la colonna «% sul mese» di ogni dipendente;
 * 5. peso di ogni dipendente sul costo del mese;
 * 6. andamento dei 12 mesi dell'anno e riepilogo per anno (dal 14/12/2026 anni dal 2020, scelti con SceltaAnni.tsx);
 * 7. tariffe dei dipendenti sul progetto (le stesse della scheda del dipendente, TariffeProgetto.tsx).
 *
 * Regola del 12/12/2026 sera («se ho inserito ore lavorate non devo poter inserire ferie o permessi», risposta 2b): un
 * giorno di ferie del dipendente non prende ore lavorate (cella grigia col motivo, da comune/timesheet-progetto.ts);
 * un permesso abbassa il massimo del giorno. Una cella con più ore del massimo in un giorno di ferie o permesso (già
 * così prima della regola) è rossa: si abbassa o si svuota.
 */
import { useEffect, useMemo, useState, type ClipboardEvent, type ReactNode } from 'react';
import { formattaData } from '../../comune/date';
import { euroDaCentesimi, formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { meseLeggibile, spostaMese } from '../../comune/paghe';
import { minutiDaTestoOre, quotaDelMese } from '../../comune/timesheet';
import {
  chiudiMeseProgetto,
  rigaDipendenteConMinuti,
  scegliPeriodiProgetto,
  type ProgettoDelTimesheet,
  type RiepilogoProgetto,
  type RigaDipendente,
  type TimesheetMeseProgetto,
} from '../../comune/timesheet-progetto';
import { api, ErroreApi, scaricaFile } from '../api';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { SceltaAnni, useAnniScelti } from './SceltaAnni';
import { MESE_MINIMO, SceltaMese } from './SceltaMese';
import { TariffeDipendentiProgetto, type DipendenteScelta, type TariffaDipendente } from './TariffeProgetto';
import { Avviso, Caricamento, Etichetta, Pulsante } from './ui';

type RispostaTimesheetProgetto = {
  oggi: string;
  progetto: ProgettoDelTimesheet;
  mese: TimesheetMeseProgetto;
  anno: RiepilogoProgetto;
  anni: RiepilogoProgetto;
  meseChiuso: boolean;
  /** Mese aperto, già cominciato e gestito da Copilota: le celle si scrivono (righe col mese a mano escluse). */
  scrivibile: boolean;
  meseInizio: string;
  tariffe: TariffaDipendente[];
  dipendenti: DipendenteScelta[];
};

const INIZIALI = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
/** Minuti → testo di una cella: "8" per le ore intere, "7:30" altrimenti; vuoto per lo zero. */
const testoOre = (m: number | undefined) => (!m ? '' : m % 60 === 0 ? String(m / 60) : formattaOre(m));
/** Minuti → "7:30" nelle celle di sola lettura; vuoto per lo zero. */
const ore = (m: number | undefined) => (m ? formattaOre(m) : '');
/** Centesimi (anche con decimali) → "1.234,56 €"; vuoto per lo zero. */
const euro = (c: number | null | undefined) => (c ? formattaEuro(Math.round(c)) : '');
/** Euro senza simbolo per le celle strette della griglia degli importi. */
const euroBreve = (c: number) => (Math.round(c) ? (Math.round(c) / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
/** Percentuale con un decimale («68,4%»), vuota se manca (come in TimesheetDipendente: colonna «% sul mese»). */
const percentoBreve = (p: number | null) => (p == null ? '' : `${p.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const percentuale = (x: number) => `${(x * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`;

export function TimesheetProgetto({ progettoId }: { progettoId: number }) {
  const [mese, setMese] = useState<string | null>(null);
  const { dati, errore, caricamento, ricarica } = usaDati<RispostaTimesheetProgetto>(`/api/timesheet-progetti/${progettoId}${mese ? `?mese=${mese}` : ''}`);
  // Celle scritte e non salvate: «<dipendenteId>.<data>» → testo della cella.
  const [bozza, setBozza] = useState<Record<string, string>>({});
  // Errori per cella dal server: chiavi «D<dipendenteId>.<data>».
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo' | 'attenzione'; testo: string } | null>(null);
  const [invio, setInvio] = useState(false);

  // Mese nuovo o dati ricaricati: le modifiche non salvate ripartono da zero.
  useEffect(() => {
    setBozza({});
    setErrori({});
  }, [dati]);

  if (!dati) return errore ? <Avviso tipo="errore">{errore}</Avviso> : <Caricamento />;
  const m = dati.mese;
  const oggiMese = dati.oggi.slice(0, 7);
  const modificato = Object.keys(bozza).length > 0;
  const vai = (meseNuovo: string) => {
    setMessaggio(null);
    setMese(meseNuovo);
  };

  // ── Mese «dal vivo»: le righe con i valori scritti e non salvati, richiuse con lo stesso calcolo del server ──
  const minutiCella = (testo: string | undefined) => {
    try {
      return minutiDaTestoOre(testo ?? '') ?? 0;
    } catch {
      return 0; // cella scritta male (o a metà, come «7:»): la segnala il salvataggio
    }
  };
  const rigaViva = (r: RigaDipendente) => {
    const scritte = Object.entries(bozza).filter(([k]) => k.startsWith(`${r.dipendenteId}.`));
    if (!scritte.length) return r;
    const minuti = { ...r.minuti };
    for (const [k, testo] of scritte) minuti[k.slice(k.indexOf('.') + 1)] = minutiCella(testo);
    return rigaDipendenteConMinuti(r, minuti);
  };
  const mv = modificato ? chiudiMeseProgetto(m, m.righe.map(rigaViva)) : m;

  // ── Celle da scrivere ──
  const celleAperte = dati.scrivibile && !dati.meseChiuso;
  /** Una cella si scrive se il mese è scrivibile e il giorno non è bloccato per quel dipendente. */
  const scrivibile = (r: RigaDipendente, data: string) => celleAperte && !(data in r.bloccati);
  const valore = (r: RigaDipendente, data: string) => bozza[`${r.dipendenteId}.${data}`] ?? testoOre(r.minuti[data]);
  /**
   * Scrive una cella fermandola al massimo del giorno del dipendente sul progetto (riga PRES meno gli altri progetti,
   * non oltre le ore massime del progetto); un valore oltre diventa il massimo, con un avviso. Il server ricontrolla.
   */
  const scriviCella = (r: RigaDipendente, data: string, testo: string) => {
    if (!scrivibile(r, data)) return;
    let finale = testo;
    const massimo = r.massimi[data];
    if (massimo != null && testo.trim()) {
      try {
        const minuti = minutiDaTestoOre(testo) ?? 0;
        if (minuti > massimo) {
          finale = testoOre(massimo);
          setMessaggio({
            tipo: 'attenzione',
            testo: `${formattaData(data)}, ${r.descrizione}: al massimo ${formattaOre(massimo)} ore su questo progetto (ore da contratto meno assenze e altri progetti${dati.progetto.maxMinutiGiorno != null ? `, ore massime del progetto ${formattaOre(dati.progetto.maxMinutiGiorno)}` : ''}): ${massimo ? `scritto ${formattaOre(massimo)} al posto di ${formattaOre(minuti)}` : 'la cella resta vuota'}.`,
          });
        }
      } catch {
        /* testo non ancora un'ora: passa com'è */
      }
    }
    setBozza((b) => ({ ...b, [`${r.dipendenteId}.${data}`]: finale }));
  };
  // Incolla da Excel: valori separati da tabulazione (giorni) e da a capo (righe dei dipendenti), da lunedì a venerdì.
  const giorniFeriali = m.giorni.filter((g) => g.giornoSettimana !== 0 && g.giornoSettimana !== 6).map((g) => g.data);
  const incolla = (e: ClipboardEvent<HTMLInputElement>, r0: RigaDipendente, data: string) => {
    const testo = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(testo.trim())) return; // un valore solo: incolla normale
    e.preventDefault();
    const i0 = m.righe.indexOf(r0);
    const g0 = giorniFeriali.indexOf(data);
    testo
      .replace(/\r/g, '')
      .replace(/\n$/, '')
      .split('\n')
      .forEach((linea, i) => {
        const r = m.righe[i0 + i];
        if (!r) return;
        linea.split('\t').forEach((v, j) => {
          const d = giorniFeriali[g0 + j];
          if (d) scriviCella(r, d, v.trim() === '0' ? '' : v.trim());
        });
      });
  };

  const salva = async () => {
    setMessaggio(null);
    const sbagliate: Record<string, string> = {};
    const celle: { dipendenteId: number; data: string; minuti: number }[] = [];
    for (const [chiave, testo] of Object.entries(bozza)) {
      const [id, data] = chiave.split('.');
      const r = m.righe.find((x) => x.dipendenteId === Number(id));
      try {
        const minuti = minutiDaTestoOre(testo) ?? 0;
        if (minuti !== (r?.minuti[data] ?? 0)) celle.push({ dipendenteId: Number(id), data, minuti });
      } catch (e) {
        sbagliate[`D${id}.${data}`] = (e as Error).message;
      }
    }
    if (Object.keys(sbagliate).length) {
      setErrori(sbagliate);
      setMessaggio({ tipo: 'errore', testo: Object.values(sbagliate)[0] });
      return;
    }
    if (!celle.length) {
      setBozza({});
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      const esito = await api.put<{ celle: number; dipendenti: number }>(`/api/timesheet-progetti/${progettoId}/ore`, { mese: m.mese, ore: celle });
      setMessaggio({
        tipo: 'successo',
        testo: `Salvato: ${esito.celle} ${esito.celle === 1 ? 'cella' : 'celle'} di ${esito.dipendenti} ${esito.dipendenti === 1 ? 'dipendente' : 'dipendenti'}, nel calendario dalle 08:00`,
      });
      await ricarica();
    } catch (e) {
      if (e instanceof ErroreApi) {
        setErrori(e.campi);
        setMessaggio({ tipo: 'errore', testo: e.message });
      }
    } finally {
      setInvio(false);
    }
  };

  const scarica = async () => {
    setMessaggio(null);
    try {
      await scaricaFile(`/api/timesheet-progetti/${progettoId}/excel?mese=${m.mese}`);
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    }
  };

  const cella = (r: RigaDipendente, data: string) => {
    // rossa con un errore del server o con più ore del massimo in un giorno di ferie o permesso del dipendente
    const oltre = r.ferie[data] > 0 && minutiDaTestoOreSicuro(valore(r, data)) > (r.massimi[data] ?? Infinity);
    const err =
      errori[`D${r.dipendenteId}.${data}`] ??
      (oltre ? `Questo giorno ha ferie o un permesso e le ore passano il massimo (${formattaOre(r.massimi[data] ?? 0)}): un giorno di ferie non prende ore lavorate, con un permesso le ore restano entro il contratto` : undefined);
    return (
      <input
        aria-label={`${r.descrizione} ${formattaData(data)}`}
        aria-invalid={err ? true : undefined}
        inputMode="decimal"
        className={`w-[3.1rem] rounded border px-1 py-0.5 text-right text-[0.78rem] focus:outline-none focus:ring-2 focus:ring-marchio-chiaro ${err ? 'border-errore bg-[#fde8e6] font-semibold text-[#8e2a1f]' : 'border-gray-200'}`}
        value={valore(r, data)}
        title={err ?? (r.massimi[data] != null ? `Al massimo ${formattaOre(r.massimi[data])}` : undefined)}
        onChange={(e) => scriviCella(r, data, e.target.value)}
        onPaste={(e) => incolla(e, r, data)}
      />
    );
  };

  const t = mv.totali;
  const p = dati.progetto;
  // Costo e ore fino a oggi: il riepilogo per anno (salvato) più quello che cambia nel mese mentre si scrive.
  const costoFinoAOggi = dati.anni.totale.importo + (t.importoCent - m.totali.importoCent);
  const oreFinoAOggi = dati.anni.totale.minuti + (t.minuti - m.totali.minuti);

  return (
    <div className={caricamento ? 'opacity-70 transition-opacity' : ''}>
      {/* 1. Mese e azioni */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* «Mese prima» si ferma a gennaio 2020; clic sul mese = calendario dei mesi (SceltaMese.tsx) */}
        <Pulsante variante="leggero" aria-label="Mese prima" disabled={modificato || m.mese <= MESE_MINIMO} onClick={() => vai(spostaMese(m.mese, -1))}>
          <Icona nome="sinistra" dimensione={16} />
        </Pulsante>
        <SceltaMese mese={m.mese} oggiMese={oggiMese} disabled={modificato} onChange={vai} />
        <Pulsante variante="leggero" aria-label="Mese dopo" disabled={modificato} onClick={() => vai(spostaMese(m.mese, 1))}>
          <Icona nome="destra" dimensione={16} />
        </Pulsante>
        {m.mese !== oggiMese && (
          <Pulsante variante="leggero" disabled={modificato} onClick={() => vai(oggiMese)}>
            Mese di oggi
          </Pulsante>
        )}
        {dati.meseChiuso && <Etichetta colore="grigio">Mese chiuso</Etichetta>}
        <Pulsante className="ml-auto" onClick={scarica} disabled={modificato}>
          <Icona nome="scarica" dimensione={15} /> Scarica Excel
        </Pulsante>
      </div>
      {messaggio && <Avviso tipo={messaggio.tipo} className="mb-3">{messaggio.testo}</Avviso>}
      {t.importiIncompleti && (
        <Avviso tipo="attenzione" className="mb-3">
          Alcuni dipendenti con ore non hanno né tariffa su questo progetto né costo orario lordo per {meseLeggibile(m.mese)}: i loro importi mancano dai totali. Aggiungi una
          tariffa qui sotto o la paga oraria nella loro scheda.
        </Avviso>
      )}

      {/* 2. Indicatori (dal vivo) */}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {(
          [
            ['Ore del mese', `${formattaOre(t.minuti)} h`],
            ['Costo del mese', formattaEuro(t.importoCent), 'text-marchio'],
            ['Dipendenti con ore', String(t.dipendenti)],
            ['Costo medio orario', t.costoMedioOrarioCent != null ? `${formattaEuro(t.costoMedioOrarioCent)}/h` : '—'],
            ['Costo fino a oggi', formattaEuro(costoFinoAOggi), undefined, `${formattaOre(oreFinoAOggi)} h${p.preventivoOre ? ` su ${p.preventivoOre.toLocaleString('it-IT')} preventivate` : ''}`],
            [
              'Preventivo usato',
              p.preventivoManodoperaCent ? percentuale(costoFinoAOggi / p.preventivoManodoperaCent) : '—',
              p.preventivoManodoperaCent && costoFinoAOggi > p.preventivoManodoperaCent ? 'text-errore' : undefined,
              p.preventivoManodoperaCent ? `su ${formattaEuro(p.preventivoManodoperaCent)}` : 'nessun preventivo nei dati',
            ],
          ] as [string, string, string?, string?][]
        ).map(([etichetta, v, classe, sotto]) => (
          <div key={etichetta} className="rounded border border-gray-200 bg-white px-3 py-2">
            <dt className="text-[0.7rem] font-semibold uppercase tracking-wide text-gray-500">{etichetta}</dt>
            <dd className={`cifre font-display text-lg font-semibold ${classe ?? 'text-testo-forte'}`}>{v}</dd>
            {sotto && <dd className="text-[0.7rem] text-gray-500">{sotto}</dd>}
          </div>
        ))}
      </dl>

      {/* 3. Griglia delle ore */}
      <h3 className="mb-1 mt-4 text-sm font-semibold text-testo-forte">Ore dei dipendenti sul progetto</h3>
      <p className="mb-2 text-xs text-gray-500">
        {dati.meseChiuso
          ? 'Il mese è chiuso: per correggerlo va riaperto (Esporta → Estratti mensili).'
          : celleAperte
            ? "Una riga per dipendente, le ore del suo timesheet. Scrivi le ore di ognuno (8, 7,5 o 7:30; si può incollare un blocco copiato da Excel): al massimo le sue ore da contratto del giorno meno ferie, permessi, malattia e ore sugli altri progetti (e non oltre le ore massime del progetto). Festivi, sabati, domeniche, giorni futuri e giorni fuori dal rapporto o dal periodo del progetto sono bloccati. Mentre scrivi si aggiornano costi e indicatori; salvate, le ore entrano nel calendario di ogni dipendente dalle 08:00, con le regole di Copilota."
            : m.mese > oggiMese
              ? 'Il mese non è ancora cominciato: le ore si scrivono dal primo giorno del mese.'
              : `Prima di ${meseLeggibile(dati.meseInizio)} Copilota non aveva ore registrate: i mesi passati si inseriscono a mano nel timesheet di ogni dipendente.`}
      </p>
      {m.righe.length === 0 ? (
        <p className="scheda px-3 py-4 text-sm italic text-gray-500">Nessun dipendente assegnato o con ore in {meseLeggibile(m.mese)}. Si assegnano nella sezione «Dipendenti assegnati».</p>
      ) : (
        <div className="scheda overflow-x-auto">
          <table className="cifre w-full border-collapse text-[0.78rem]">
            <IntestazioneGiorni m={m} prima="Dipendente" ultime={['Totale', 'Importo']} />
            <tbody>
              {mv.righe.map((r, i) => {
                const base = m.righe[i];
                return (
                  <tr key={r.dipendenteId} className="border-b border-gray-100">
                    <Voce codice={r.codice + (r.assegnato ? '' : ' · non assegnato')} testo={r.descrizione} sotto={r.origine === 'storico' ? 'mese inserito a mano' : undefined} />
                    <td className={`px-2 text-right ${r.origineTariffa === 'paga' ? 'italic text-gray-500' : 'text-gray-600'}`} title={r.origineTariffa === 'progetto' ? 'Tariffa del dipendente su questo progetto' : r.origineTariffa === 'paga' ? 'Costo orario lordo del mese (nessuna tariffa sul progetto)' : r.origineTariffa === 'riga' ? 'Scritta nel mese inserito a mano' : 'Nessuna tariffa né paga'}>
                      {r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}
                    </td>
                    {m.giorni.map((g) => {
                      const campo = scrivibile(base, g.data);
                      const motivo = base.bloccati[g.data];
                      return (
                        <td key={g.data} className={campo ? 'px-0.5 py-0.5 text-right' : `px-1 py-1 text-right ${celleAperte && motivo ? 'bg-gray-100 text-gray-500' : ''}`} title={campo ? undefined : motivo}>
                          {campo ? cella(base, g.data) : ore(r.minuti[g.data])}
                        </td>
                      );
                    })}
                    <td className="px-2 text-right font-medium">{ore(r.totaleMinuti)}</td>
                    <td className="whitespace-nowrap px-2 text-right">{euro(r.importoCent)}</td>
                  </tr>
                );
              })}
              <RigaTotale codice="TOT-ORE" testo="Ore sul progetto del giorno" m={m} valore={(d) => ore(mv.perGiorno[d]?.minuti)} totale={ore(t.minuti)} importo={euro(t.importoCent)} />
              <RigaTotale codice="COSTO" testo="Costo del giorno (€)" m={m} valore={(d) => euroBreve(mv.perGiorno[d]?.importo ?? 0)} totale="" importo={euro(t.importoCent)} />
              <RigaTotale codice="PROG." testo="Progressivo del mese (€)" m={m} valore={(d) => euroBreve(mv.perGiorno[d]?.progressivo ?? 0)} totale="" importo="" />
            </tbody>
          </table>
        </div>
      )}
      {modificato && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Pulsante variante="primario" disabled={invio} onClick={salva}>
            {invio ? 'Salvataggio…' : 'Salva le ore'}
          </Pulsante>
          <Pulsante
            variante="leggero"
            onClick={() => {
              setBozza({});
              setErrori({});
              setMessaggio(null);
            }}
          >
            Annulla
          </Pulsante>
        </div>
      )}

      {/* 4. Costi del giorno per dipendente (dal vivo) */}
      {m.righe.length > 0 && (
        <>
          <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Costi del mese, giorno per giorno (€)</h3>
          {modificato && <p className="mb-2 text-xs text-gray-500">Con le ore scritte e non ancora salvate.</p>}
          <div className="scheda overflow-x-auto">
            <table className="cifre w-full border-collapse text-[0.74rem]">
              {/* 14/12/2026 (risposte 1a 2a 4b): accanto al costo del mese di ogni dipendente, la sua % sul costo del mese */}
              <IntestazioneGiorni m={m} prima="Dipendente" ultime={['Ore', 'Costo', '% sul mese']} />
              <tbody>
                {mv.righe.map((r) => (
                  <tr key={r.dipendenteId} className="border-b border-gray-100">
                    <Voce codice={r.codice} testo={r.descrizione} />
                    <td className="px-2 text-right text-gray-600">{r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}</td>
                    {m.giorni.map((g) => (
                      <td key={g.data} className="px-1 py-1 text-right">
                        {euroBreve(((r.minuti[g.data] ?? 0) * (r.tariffaCent ?? 0)) / 60)}
                      </td>
                    ))}
                    <td className="px-2 text-right">{ore(r.totaleMinuti)}</td>
                    <td className="whitespace-nowrap px-2 text-right">{euro(r.importoCent)}</td>
                    <td className="whitespace-nowrap px-2 text-right">{percentoBreve(quotaDelMese(r.importoCent ?? 0, t.importoCent))}</td>
                  </tr>
                ))}
                <RigaTotale codice="TOTALE" testo="Costo del giorno" m={m} valore={(d) => euroBreve(mv.perGiorno[d]?.importo ?? 0)} totale={ore(t.minuti)} importo={euro(t.importoCent)} quota={percentoBreve(quotaDelMese(t.importoCent, t.importoCent))} />
                <RigaTotale codice="PROG." testo="Progressivo cumulato" m={m} valore={(d) => euroBreve(mv.perGiorno[d]?.progressivo ?? 0)} totale="" importo={euro(t.importoCent)} quota="" />
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* 5. Peso dei dipendenti sul costo del mese */}
      <PesoDipendenti m={mv} />

      {/* 6. Andamento dell'anno e riepilogo per anno */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Andamento {m.mese.slice(0, 4)}, mese per mese</h3>
      <p className="mb-2 text-xs text-gray-500">Clic su un mese per aprirlo.</p>
      <TabellaPeriodi r={dati.anno} etichetta={(x) => meseLeggibile(x).replace(/ \d{4}$/, '')} attivo={m.mese} onPeriodo={modificato ? undefined : vai} finali="media" />
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Riepilogo per anno</h3>
      <RiepilogoPerAnno progettoId={progettoId} r={dati.anni} attivo={m.mese.slice(0, 4)} />

      {/* 7. Tariffe dei dipendenti sul progetto */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Tariffe dei dipendenti su questo progetto</h3>
      <TariffeDipendentiProgetto progettoId={progettoId} tariffe={dati.tariffe} dipendenti={dati.dipendenti} oggi={dati.oggi} onSalvate={ricarica} />
    </div>
  );
}

// ── Pezzi della griglia ─────────────────────────────────────────────────────────────────

/**
 * Intestazione con la voce, la tariffa, un giorno per colonna (festivi in arancio) e le colonne finali: due (ore e
 * importo), o tre nei costi del mese (14/12/2026, «% sul mese» di ogni dipendente).
 */
function IntestazioneGiorni({ m, prima, ultime }: { m: TimesheetMeseProgetto; prima: string; ultime: [string, string] | [string, string, string] }) {
  return (
    <thead className="intestazione-tabella">
      <tr>
        <th scope="col" className="sticky left-0 z-[1] min-w-[14rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
          {prima}
        </th>
        <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
          €/h
        </th>
        {m.giorni.map((g) => (
          <th
            key={g.data}
            scope="col"
            className={`min-w-[2.6rem] border-b border-gray-200 px-0.5 py-1 text-center align-bottom font-semibold ${g.festivita ? 'bg-[#fdf1d6]' : ''} ${g.aperto ? '' : 'text-gray-400'}`}
            title={`${formattaData(g.data)}${g.festivita ? ` · ${g.festivita}` : ''}${g.aperto ? '' : ' · progetto non aperto'}`}
          >
            <span className="block text-[0.62rem] font-normal text-gray-500">{INIZIALI[g.giornoSettimana]}</span>
            {Number(g.data.slice(8))}
          </th>
        ))}
        <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
          {ultime[0]}
        </th>
        <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
          {ultime[1]}
        </th>
        {ultime[2] != null && (
          <th scope="col" className="whitespace-nowrap border-b border-gray-200 px-2 py-1.5 text-right font-semibold" title="Quanto pesa il dipendente sul costo del mese">
            {ultime[2]}
          </th>
        )}
      </tr>
    </thead>
  );
}

/** Prima cella di una riga: codice piccolo sopra, voce sotto (e una nota piccola, se c'è). */
function Voce({ codice, testo, sotto, forte = false }: { codice: string; testo: string; sotto?: string; forte?: boolean }) {
  return (
    <th scope="row" className={`sticky left-0 z-[1] max-w-[18rem] bg-white px-3 py-1 text-left ${forte ? 'font-semibold' : 'font-normal'}`}>
      <span className="block text-[0.62rem] uppercase tracking-wide text-gray-500">{codice}</span>
      <span className="block truncate" title={testo}>
        {testo}
      </span>
      {sotto && <span className="block text-[0.62rem] italic text-gray-500">{sotto}</span>}
    </th>
  );
}

/** Riga di totale (grassetto, sfondo chiaro); `quota` = cella della colonna «% sul mese», solo dove la tabella ce l'ha. */
function RigaTotale({ codice, testo, m, valore, totale, importo, quota }: { codice: string; testo: string; m: TimesheetMeseProgetto; valore: (d: string) => string; totale: string; importo: string; quota?: string }) {
  return (
    <tr className="border-b border-gray-200 bg-ghiaccio/60 font-semibold">
      <Voce codice={codice} testo={testo} forte />
      <td />
      {m.giorni.map((g) => (
        <td key={g.data} className="px-1 py-1 text-right">
          {valore(g.data)}
        </td>
      ))}
      <td className="px-2 text-right">{totale}</td>
      <td className="whitespace-nowrap px-2 text-right">{importo}</td>
      {quota != null && <td className="whitespace-nowrap px-2 text-right">{quota}</td>}
    </tr>
  );
}

/** Peso di ogni dipendente sul costo del mese; `m` è il mese dal vivo. */
function PesoDipendenti({ m }: { m: TimesheetMeseProgetto }) {
  const conOre = m.righe.filter((r) => r.totaleMinuti > 0);
  if (!conOre.length) return null;
  const totale = m.totali.importoCent;
  return (
    <>
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Dipendenti del mese</h3>
      <div className="scheda overflow-x-auto">
        <table className="cifre w-full border-collapse text-[0.8rem]">
          <thead className="intestazione-tabella">
            <tr>
              {['Matricola', 'Dipendente', 'Tariffa (€/h)', 'Ore', 'Importo', '% sul costo del mese'].map((x, i) => (
                <th key={x} scope="col" className={`border-b border-gray-200 px-3 py-1.5 font-semibold ${i < 2 ? 'text-left' : 'text-right'}`}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {conOre.map((r) => (
              <tr key={r.dipendenteId} className="border-b border-gray-100">
                <td className="px-3 py-1">{r.codice}</td>
                <td className="px-3 py-1">{r.descrizione}</td>
                <td className="px-3 py-1 text-right">{r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}</td>
                <td className="px-3 py-1 text-right">{formattaOre(r.totaleMinuti)}</td>
                <td className="px-3 py-1 text-right">{formattaEuro(r.importoCent ?? 0)}</td>
                <td className="px-3 py-1 text-right">{totale > 0 ? percentuale((r.importoCent ?? 0) / totale) : '—'}</td>
              </tr>
            ))}
            <tr className="bg-ghiaccio/60 font-semibold">
              <td className="px-3 py-1" colSpan={3}>
                Totale
              </td>
              <td className="px-3 py-1 text-right">{formattaOre(m.totali.minuti)}</td>
              <td className="px-3 py-1 text-right">{formattaEuro(m.totali.importoCent)}</td>
              <td className="px-3 py-1 text-right">{totale > 0 ? '100%' : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

/**
 * Riepilogo per anno del progetto con il selettore degli anni (14/12/2026, come nel timesheet del dipendente): anni
 * dal 2020, all'apertura quelli con ore sul progetto; totale e progressivo sugli anni accesi (scegliPeriodiProgetto).
 * «Costo fino a oggi» in alto resta su tutti gli anni (usa dati.anni, non questa scelta).
 */
function RiepilogoPerAnno({ progettoId, r, attivo }: { progettoId: number; r: RiepilogoProgetto; attivo: string }) {
  const anni = useMemo(() => r.periodi.map((p) => p.periodo), [r]);
  const conDati = useMemo(() => r.periodi.filter((p) => p.minuti > 0 || p.importo > 0).map((p) => p.periodo), [r]);
  const scelta = useAnniScelti(`progetto.${progettoId}`, anni, conDati);
  // scelta.visti è un array nuovo a ogni giro: la memo dipende dal suo testo, che cambia solo con la scelta
  const chiaveVisti = scelta.visti.join(',');
  const visibile = useMemo(() => scegliPeriodiProgetto(r, chiaveVisti.split(',')), [r, chiaveVisti]);
  return (
    <>
      <SceltaAnni anni={anni} conDati={conDati} scelta={scelta} />
      {visibile.periodi.length ? (
        <TabellaPeriodi r={visibile} etichetta={(x) => x} attivo={attivo} finali="totale" />
      ) : (
        <p className="scheda px-3 py-2 text-sm text-gray-500">Nessun anno scelto: accendine almeno uno qui sopra.</p>
      )}
    </>
  );
}

/** Matrice per periodo (mesi di un anno o anni): costo per dipendente, totale, progressivo, ore e costo medio orario. */
function TabellaPeriodi({
  r,
  etichetta,
  attivo,
  onPeriodo,
  finali,
}: {
  r: RiepilogoProgetto;
  etichetta: (periodo: string) => string;
  attivo: string;
  onPeriodo?: (periodo: string) => void;
  finali: 'media' | 'totale';
}) {
  const colonnaAttiva = (x: string) => (x === attivo ? 'bg-ghiaccio' : '');
  const e = (c: number) => formattaEuro(Math.round(c));
  const riga = (chiave: string, codice: string, testo: string, valori: (number | null)[], fine: [string, string], formato: (x: number) => string, forte = false, tariffa?: number | null): ReactNode => (
    <tr key={chiave} className={`border-b border-gray-100 ${forte ? 'bg-ghiaccio/60 font-semibold' : ''}`}>
      <Voce codice={codice} testo={testo} forte={forte} />
      <td className="px-2 text-right text-gray-600">{tariffa != null ? euroDaCentesimi(tariffa) : ''}</td>
      {valori.map((v, i) => (
        <td key={r.periodi[i].periodo} className={`px-2 py-1 text-right ${colonnaAttiva(r.periodi[i].periodo)}`}>
          {/* 14/12/2026, «sui mesi che non abbiamo a sistema nel riepilogo annuale deve segnare 0»: come nel timesheet
              del dipendente, un periodo senza dati mostra 0 e non la cella vuota. */}
          {formato(v ?? 0)}
        </td>
      ))}
      <td className="whitespace-nowrap px-2 text-right font-medium">{fine[0]}</td>
      <td className="whitespace-nowrap px-2 text-right">{fine[1]}</td>
    </tr>
  );
  const conImporto = r.periodi.filter((x) => x.importo > 0).length;
  const fineEuro = (totale: number): [string, string] => [e(totale), finali === 'media' ? e(conImporto ? totale / conImporto : 0) : ''];
  return (
    <div className="scheda overflow-x-auto">
      <table className="cifre w-full border-collapse text-[0.76rem]">
        <thead className="intestazione-tabella">
          <tr>
            <th scope="col" className="sticky left-0 z-[1] min-w-[14rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
              Dipendente
            </th>
            <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
              €/h oggi
            </th>
            {r.periodi.map((x) => (
              <th key={x.periodo} scope="col" className={`border-b border-gray-200 px-2 py-1 text-right font-semibold capitalize ${colonnaAttiva(x.periodo)}`}>
                {onPeriodo ? (
                  <button type="button" className="capitalize text-marchio hover:underline" onClick={() => onPeriodo(x.periodo)} title={`Apri ${meseLeggibile(x.periodo)}`}>
                    {etichetta(x.periodo)}
                  </button>
                ) : (
                  etichetta(x.periodo)
                )}
              </th>
            ))}
            <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
              Totale
            </th>
            <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
              {finali === 'media' ? 'Media mese' : ''}
            </th>
          </tr>
        </thead>
        <tbody>
          {r.voci.map((v) => riga(`D${v.dipendenteId}`, v.codice, v.descrizione, v.importi, fineEuro(v.totaleImporto), e, false, v.tariffaAttualeCent))}
          {riga('TOTALE', 'TOTALE', 'Costo del progetto (€)', r.periodi.map((x) => x.importo), fineEuro(r.totale.importo), e, true)}
          {riga('PROG', 'PROG.', 'Progressivo cumulato (€)', r.periodi.map((x) => x.progressivo), [e(r.totale.importo), ''], e)}
          {riga('ORE', 'ORE', 'Ore sul progetto', r.periodi.map((x) => x.minuti), [formattaOre(r.totale.minuti), finali === 'media' ? formattaOre(r.media.minuti) : ''], formattaOre)}
          {riga('DIP', 'DIP.', 'Dipendenti con ore', r.periodi.map((x) => x.dipendenti), ['', ''], String)}
          {riga('MEDIO', '€/h', 'Costo medio orario', r.periodi.map((x) => x.costoMedioOrarioCent), [e(r.totale.costoMedioOrarioCent ?? 0), ''], e)}
        </tbody>
      </table>
    </div>
  );
}

/** Minuti di un testo scritto in una cella, 0 se non è (ancora) un'ora valida. */
function minutiDaTestoOreSicuro(testo: string): number {
  try {
    return minutiDaTestoOre(testo) ?? 0;
  } catch {
    return 0;
  }
}
