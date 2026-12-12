// "><(((º> sabusabu <º)))><"
/**
 * Sezione «Timesheet e pagamenti» della scheda dipendente (12/12/2026, solo HR). Richiesta: «implementa per
 * dipendente le informazioni basandoti sul foglio excel che ti sto passando. Deve essere interconnesso alle
 * informazioni di ogni dipendente»; risposta 4: una sezione in più con l'esportazione, senza togliere niente.
 *
 * Tutto sulla stessa pagina, una parte sotto l'altra (regola del Giorno 18: niente schede che nascondono i dati):
 * 1. mese da vedere, origine dei numeri, «Scarica Excel» (gli stessi sette fogli del file dell'utente) e, dal
 *    12/12/2026, «Scarica maschera» e «Importa da Excel» (ImportTimesheet.tsx: maschera di più mesi già compilata,
 *    anteprima e conferma dell'import);
 * 2. indicatori del mese (foglio «Riepilogo sintetico»);
 * 3. griglia delle ore (foglio «Timesheet mensile»): presenze da cartellino scritte da HR (risposta 2), ore per
 *    progetto con la tariffa, totale progetti, quadratura presenze − progetti, assenze, totale della giornata;
 * 4. griglia degli importi del giorno col progressivo (foglio «Riepilogo pagamento»);
 * 5. peso di ogni progetto sul pagamento;
 * 6. andamento dei 12 mesi dell'anno (foglio «Andamento mensile») e riepilogo per anno («Riepilogo annuale»);
 * 7. tariffe per progetto a periodi (risposta 1b, TariffeProgetto.tsx).
 *
 * Dal 12/12/2026 sera («le ore devo inserirle nei progetti e si devono scalare dal computo totale. riferito sempre
 * all'anagrafica di inserimento»): nei mesi gestiti da Copilota anche le righe dei progetti (quelli assegnati nella
 * scheda, o con ore) hanno le celle da scrivere. Mentre si scrive la quadratura scala le ore dalle presenze; «Salva
 * le ore» manda presenze e ore insieme (PUT /api/timesheet/:id/ore) e il server le mette nel calendario del
 * dipendente dalle 08:00 con le regole di Copilota, come l'import da Excel; le celle sbagliate tornano in rosso.
 *
 * Mesi passati senza ore in Copilota: «Inserisci questo mese a mano» trasforma la griglia in un modulo (risposta 1:
 * «devo inserire anche le schermate passate per costruire lo storico»). Nelle celle si scrive 8, 7,5 o 7:30, e si
 * può incollare una riga (o più righe di fila) copiata da Excel: i valori riempiono i giorni da quella cella in poi.
 * I numeri li calcola il server (comune/timesheet.ts); qui solo la vista e i moduli.
 */
import { Fragment, useEffect, useMemo, useState, type ClipboardEvent, type ReactNode } from 'react';
import { formattaData } from '../../comune/date';
import { centesimiDaEuro, euroDaCentesimi, formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { meseLeggibile, spostaMese } from '../../comune/paghe';
import { erroriPerCampo } from '../../comune/schemi';
import {
  minutiDaTestoOre,
  schemaMeseStorico,
  type RiepilogoPeriodi,
  type RigaMese,
  type TariffaPeriodo,
  type TimesheetMese,
  type VoceRiga,
} from '../../comune/timesheet';
import { api, ErroreApi, scaricaFile } from '../api';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { ImportTimesheet } from './ImportTimesheet';
import { TariffeProgetto, type ProgettoScelta } from './TariffeProgetto';
import { Avviso, Caricamento, classiInput, Etichetta, Pulsante } from './ui';

type RispostaTimesheet = {
  oggi: string;
  dipendente: { id: number; nome: string; cognome: string; matricola: string; stato: string };
  mese: TimesheetMese;
  anno: RiepilogoPeriodi;
  anni: RiepilogoPeriodi;
  meseChiuso: boolean;
  /** 12/12/2026 sera: nel mese le ore dei progetti si scrivono nella griglia (mese gestito da Copilota, aperto, già cominciato). */
  oreNeiProgetti: boolean;
  storico: { note: string | null; salvatoDa: string; aggiornatoIl: string } | null;
  tariffe: TariffaPeriodo[];
  progetti: ProgettoScelta[];
};

/** Riga del mese inserito a mano, come nei campi (ore e tariffa come testo). */
type RigaBozza = { chiave: number; voce: VoceRiga; progettoId: number | null; codice: string; descrizione: string; tariffa: string; ore: Record<string, string> };

const INIZIALI = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
let prossimaChiave = 1;

/** Minuti → testo di una cella: "8" per le ore intere, "7:30" altrimenti; vuoto per lo zero. */
const testoOre = (m: number | undefined) => (!m ? '' : m % 60 === 0 ? String(m / 60) : formattaOre(m));
/** Minuti → "7:30" nelle celle di sola lettura; vuoto per lo zero. */
const ore = (m: number | undefined) => (m ? formattaOre(m) : '');
/** Centesimi (anche con decimali) → "1.234,56 €"; vuoto per lo zero. */
const euro = (c: number | null | undefined) => (c ? formattaEuro(Math.round(c)) : '');
/** Euro senza simbolo per le celle strette della griglia degli importi. */
const euroBreve = (c: number) => (Math.round(c) ? (Math.round(c) / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');

const daRiga = (r: RigaMese): RigaBozza => ({
  chiave: prossimaChiave++,
  voce: r.voce,
  progettoId: r.progettoId,
  // un progetto di Copilota si riconosce dall'id: codice e nome si scrivono solo per quelli che non ci sono
  codice: r.progettoId == null && r.voce === 'PROGETTO' ? r.codice : '',
  descrizione: r.progettoId == null && r.voce === 'PROGETTO' ? r.descrizione : '',
  tariffa: r.origineTariffa === 'riga' && r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '',
  ore: Object.fromEntries(Object.entries(r.minuti).map(([d, m]) => [d, testoOre(m)])),
});

/** Colore della quadratura: 0 = in ordine; positiva = presenze non allocate; negativa = più ore sui progetti che presenze. */
function classeQuadratura(minuti: number) {
  if (minuti === 0) return 'text-gray-400';
  return minuti > 0 ? 'bg-[#fdf1d6] text-[#6b4a00]' : 'bg-[#fbe4e1] text-errore';
}

export function TimesheetDipendente({ dipendenteId }: { dipendenteId: number }) {
  const [mese, setMese] = useState<string | null>(null);
  const { dati, errore, caricamento, ricarica } = usaDati<RispostaTimesheet>(`/api/timesheet/${dipendenteId}${mese ? `?mese=${mese}` : ''}`);
  const [bozzaPres, setBozzaPres] = useState<Record<string, string>>({});
  // Ore dei progetti scritte e non salvate, per «<progettoId>.<data>» (12/12/2026 sera).
  const [bozzaOre, setBozzaOre] = useState<Record<string, string>>({});
  const [bozzaStorico, setBozzaStorico] = useState<RigaBozza[] | null>(null);
  const [noteStorico, setNoteStorico] = useState('');
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const [invio, setInvio] = useState(false);

  // Mese nuovo o dati ricaricati: le modifiche non salvate ripartono da zero.
  useEffect(() => {
    setBozzaPres({});
    setBozzaOre({});
    setBozzaStorico(null);
    setErrori({});
  }, [dati]);

  const m = dati?.mese;
  const meseCorrente = m?.mese ?? null;
  const vai = (n: number) => {
    if (!meseCorrente) return;
    setMessaggio(null);
    setMese(spostaMese(meseCorrente, n));
  };

  if (!dati || !m) return errore ? <Avviso tipo="errore">{errore}</Avviso> : <Caricamento />;

  const modificabile = !dati.meseChiuso;
  const oggiMese = dati.oggi.slice(0, 7);
  // «Inserisci questo mese a mano» solo nei mesi di prima di Copilota (12/12/2026 sera): in quelli gestiti da
  // Copilota le ore dei progetti si scrivono direttamente nelle loro righe e vanno in calendario, come con l'import.
  const puoInserireAMano = modificabile && m.origine === 'copilota' && m.minutiCopilota === 0 && m.mese <= oggiMese && !dati.oreNeiProgetti;
  const presModificate = Object.keys(bozzaPres).length > 0;
  const oreModificate = Object.keys(bozzaOre).length > 0;
  const inModifica = presModificate || oreModificate || bozzaStorico != null;
  // Righe dei progetti scrivibili (richiesta del 12/12/2026 sera: «le ore devo inserirle nei progetti e si devono
  // scalare dal computo totale»): mese gestito da Copilota e aperto, non durante il mese a mano; solo i progetti di
  // Copilota, cioè quelli assegnati nella scheda o con ore. Giorni: lavorativi (no fine settimana, festivi, fuori
  // rapporto) e non futuri. Al salvataggio diventano ore in calendario dalle 08:00 (PUT /api/timesheet/:id/ore).
  const celleProgetti = modificabile && dati.oreNeiProgetti && bozzaStorico == null;
  const giornoScrivibile = (data: string) => {
    const g = m.giorni.find((x) => x.data === data);
    return Boolean(g?.lavorativo) && data <= dati.oggi;
  };

  // ── Valori «dal vivo»: mentre si scrive, totali e quadratura seguono le celle (gli importi al salvataggio) ──
  const minutiCella = (testo: string | undefined) => {
    try {
      return minutiDaTestoOre(testo ?? '') ?? 0;
    } catch {
      return 0; // cella scritta male: la segnala il salvataggio
    }
  };
  const presGiorno = (d: string) => (bozzaPres[d] != null ? minutiCella(bozzaPres[d]) : (m.presenze[d] ?? 0));
  const sommaBozza = (d: string, progetti: boolean) => (bozzaStorico ?? []).filter((r) => (r.voce === 'PROGETTO') === progetti).reduce((s, r) => s + minutiCella(r.ore[d]), 0);
  /** Minuti di una riga di progetto in un giorno: quelli scritti e non salvati, se ci sono, se no quelli del mese. */
  const minutiProgetto = (r: RigaMese, d: string) => {
    const scritto = r.progettoId != null ? bozzaOre[`${r.progettoId}.${d}`] : undefined;
    return scritto != null ? minutiCella(scritto) : (r.minuti[d] ?? 0);
  };
  // Le ore scritte nei progetti si scalano subito dalle presenze nella quadratura, prima ancora di salvare.
  const prjGiorno = (d: string) => (bozzaStorico ? sommaBozza(d, true) : oreModificate ? m.progetti.reduce((s, r) => s + minutiProgetto(r, d), 0) : (m.perGiorno[d]?.progetti ?? 0));
  const assGiorno = (d: string) => (bozzaStorico ? sommaBozza(d, false) : (m.perGiorno[d]?.assenze ?? 0));
  const sommaGiorni = (f: (d: string) => number) => m.giorni.reduce((s, g) => s + f(g.data), 0);
  const totPres = sommaGiorni(presGiorno);
  const totPrj = sommaGiorni(prjGiorno);
  const totAss = sommaGiorni(assGiorno);

  // ── Presenze ──
  const valorePres = (d: string) => bozzaPres[d] ?? testoOre(m.presenze[d]);
  /** Giorni cambiati da mandare al server (null = togli), o gli errori delle celle scritte male. */
  const presenzeDaSalvare = () => {
    const giorni: Record<string, number | null> = {};
    const nuoviErrori: Record<string, string> = {};
    for (const [d, testo] of Object.entries(bozzaPres)) {
      try {
        const minuti = minutiDaTestoOre(testo);
        if ((minuti ?? 0) !== (m.presenze[d] ?? 0)) giorni[d] = minuti || null;
      } catch (e) {
        nuoviErrori[`PRES.${d}`] = (e as Error).message;
      }
    }
    return { giorni, nuoviErrori };
  };
  const salvaPresenze = async () => {
    setMessaggio(null);
    const { giorni, nuoviErrori } = presenzeDaSalvare();
    if (Object.keys(nuoviErrori).length) {
      setErrori(nuoviErrori);
      setMessaggio({ tipo: 'errore', testo: Object.values(nuoviErrori)[0] });
      return;
    }
    if (!Object.keys(giorni).length) return setBozzaPres({});
    setInvio(true);
    try {
      const r = await api.put<{ salvate: number; tolte: number }>(`/api/timesheet/${dipendenteId}/presenze`, { mese: m.mese, giorni });
      setMessaggio({ tipo: 'successo', testo: `Presenze salvate (${r.salvate} giorni scritti${r.tolte ? `, ${r.tolte} tolti` : ''})` });
      await ricarica();
    } catch (e) {
      if (e instanceof ErroreApi) setMessaggio({ tipo: 'errore', testo: e.message });
    } finally {
      setInvio(false);
    }
  };

  // ── Ore dei progetti scritte nella griglia (12/12/2026 sera) ──
  const valoreOre = (r: RigaMese, d: string) => bozzaOre[`${r.progettoId}.${d}`] ?? testoOre(r.minuti[d]);
  /**
   * Salva presenze e ore dei progetti cambiate in una volta (PUT /api/timesheet/:id/ore): il server le ricontrolla
   * con le regole del calendario e, se una cella non va, non salva nulla e dice quali celle segnare in rosso.
   */
  const salvaOre = async () => {
    setMessaggio(null);
    const pres = presenzeDaSalvare();
    const nuoviErrori: Record<string, string> = { ...pres.nuoviErrori };
    const celle: { progettoId: number; data: string; minuti: number }[] = [];
    for (const [chiave, testo] of Object.entries(bozzaOre)) {
      const [id, data] = chiave.split('.');
      const r = m.progetti.find((x) => x.progettoId === Number(id));
      try {
        const minuti = minutiDaTestoOre(testo) ?? 0;
        if (minuti !== (r?.minuti[data] ?? 0)) celle.push({ progettoId: Number(id), data, minuti });
      } catch (e) {
        nuoviErrori[`P${id}.${data}`] = (e as Error).message;
      }
    }
    if (Object.keys(nuoviErrori).length) {
      setErrori(nuoviErrori);
      setMessaggio({ tipo: 'errore', testo: Object.values(nuoviErrori)[0] });
      return;
    }
    if (!celle.length && !Object.keys(pres.giorni).length) {
      setBozzaOre({});
      setBozzaPres({});
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      const esito = await api.put<{ presenze: number; celle: number; fasceNuove: number; fasceTolte: number }>(`/api/timesheet/${dipendenteId}/ore`, { mese: m.mese, presenze: pres.giorni, ore: celle });
      const parti = [esito.celle ? `${esito.celle} ${esito.celle === 1 ? 'cella' : 'celle'} di ore sui progetti, nel calendario dalle 08:00` : '', esito.presenze ? `${esito.presenze} ${esito.presenze === 1 ? 'giorno' : 'giorni'} di presenze` : ''].filter(Boolean);
      setMessaggio({ tipo: 'successo', testo: `Salvato: ${parti.join(' e ')}` });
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
  const annullaModifiche = () => {
    setBozzaPres({});
    setBozzaOre({});
    setErrori({});
  };

  // ── Mese inserito a mano ──
  const iniziaStorico = () => {
    setMessaggio(null);
    setNoteStorico(dati.storico?.note ?? '');
    setBozzaStorico([...m.progetti, ...m.assenze].map(daRiga));
  };
  const cambiaRiga = (chiave: number, campi: Partial<RigaBozza>) => setBozzaStorico((rr) => rr && rr.map((r) => (r.chiave === chiave ? { ...r, ...campi } : r)));
  const aggiungiRiga = (valore: string) => {
    if (!valore || !bozzaStorico) return;
    const progettoId = valore === 'libero' ? null : Number(valore);
    const riga: RigaBozza = { chiave: prossimaChiave++, voce: 'PROGETTO', progettoId, codice: '', descrizione: '', tariffa: '', ore: {} };
    // i progetti stanno prima delle assenze, come nella griglia
    const primaAssenza = bozzaStorico.findIndex((r) => r.voce !== 'PROGETTO');
    setBozzaStorico(primaAssenza < 0 ? [...bozzaStorico, riga] : [...bozzaStorico.slice(0, primaAssenza), riga, ...bozzaStorico.slice(primaAssenza)]);
  };
  const salvaStorico = async () => {
    if (!bozzaStorico) return;
    setMessaggio(null);
    const nuoviErrori: Record<string, string> = {};
    const righe = bozzaStorico.map((r, i) => {
      let tariffaCent: number | null = null;
      try {
        tariffaCent = centesimiDaEuro(r.tariffa);
      } catch {
        nuoviErrori[`righe.${i}.tariffaCent`] = 'Tariffa non valida (es. 45,00)';
      }
      const minuti: Record<string, number> = {};
      for (const [d, testo] of Object.entries(r.ore)) {
        try {
          const x = minutiDaTestoOre(testo);
          if (x) minuti[d] = x;
        } catch (e) {
          nuoviErrori[`righe.${i}.minuti.${d}`] = (e as Error).message;
        }
      }
      return { voce: r.voce, progettoId: r.progettoId, codice: r.codice, descrizione: r.descrizione, tariffaCent, minuti };
    });
    const controllo = schemaMeseStorico(m.mese).safeParse({ righe, note: noteStorico });
    const pres = presenzeDaSalvare();
    const tutti = { ...(controllo.success ? {} : erroriPerCampo(controllo.error)), ...nuoviErrori, ...pres.nuoviErrori };
    if (Object.keys(tutti).length) {
      setErrori(tutti);
      setMessaggio({ tipo: 'errore', testo: Object.values(tutti)[0] });
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      // presenze e righe si salvano insieme: prima le presenze cambiate, poi il mese
      if (Object.keys(pres.giorni).length) await api.put(`/api/timesheet/${dipendenteId}/presenze`, { mese: m.mese, giorni: pres.giorni });
      await api.put(`/api/timesheet/${dipendenteId}/storico/${m.mese}`, { righe, note: noteStorico });
      setMessaggio({ tipo: 'successo', testo: `${meseLeggibile(m.mese)} salvato: entra nell'andamento dell'anno e nel riepilogo per anno` });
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
  const togliStorico = async () => {
    if (!window.confirm(`Togliere ${meseLeggibile(m.mese)} inserito a mano? Torneranno a valere le ore di Copilota (in questo mese ${m.minutiCopilota ? formattaOre(m.minutiCopilota) : 'nessuna'}).`)) return;
    setInvio(true);
    try {
      await api.delete(`/api/timesheet/${dipendenteId}/storico/${m.mese}`);
      setMessaggio({ tipo: 'successo', testo: `${meseLeggibile(m.mese)} inserito a mano tolto` });
      await ricarica();
    } catch (e) {
      if (e instanceof ErroreApi) setMessaggio({ tipo: 'errore', testo: e.message });
    } finally {
      setInvio(false);
    }
  };

  const scarica = async () => {
    setMessaggio(null);
    try {
      await scaricaFile(`/api/timesheet/${dipendenteId}/excel?mese=${m.mese}`);
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    }
  };

  // ── Incolla da Excel: valori separati da tabulazione (giorni) e da a capo (righe) ──
  // Righe: PRES, poi le righe dei progetti scrivibili («P<id>») o quelle del mese a mano («S<chiave>»).
  const righeProgetti = celleProgetti ? m.progetti.filter((r) => r.progettoId != null) : [];
  const righeModificabili: string[] = ['PRES', ...righeProgetti.map((r) => `P${r.progettoId}`), ...(bozzaStorico ?? []).map((r) => `S${r.chiave}`)];
  const giorniModificabili = m.giorni.filter((g) => g.giornoSettimana !== 0 && g.giornoSettimana !== 6).map((g) => g.data);
  const scriviCella = (riga: string, data: string, testo: string) => {
    if (riga === 'PRES') setBozzaPres((b) => ({ ...b, [data]: testo }));
    else if (riga.startsWith('P')) {
      // un giorno che non si scrive (festivo, futuro…) resta com'è anche se ci finisce un valore incollato
      if (giornoScrivibile(data)) setBozzaOre((b) => ({ ...b, [`${riga.slice(1)}.${data}`]: testo }));
    } else {
      const chiave = Number(riga.slice(1));
      setBozzaStorico((rr) => rr && rr.map((r) => (r.chiave === chiave ? { ...r, ore: { ...r.ore, [data]: testo } } : r)));
    }
  };
  const incolla = (e: ClipboardEvent<HTMLInputElement>, riga: string, data: string) => {
    const testo = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(testo.trim())) return; // un valore solo: incolla normale
    e.preventDefault();
    const righe = testo.replace(/\r/g, '').replace(/\n$/, '').split('\n');
    const r0 = righeModificabili.indexOf(riga);
    const g0 = giorniModificabili.indexOf(data);
    righe.forEach((linea, i) => {
      const destinazione = righeModificabili[r0 + i];
      if (!destinazione) return;
      linea.split('\t').forEach((valore, j) => {
        const d = giorniModificabili[g0 + j];
        // nei fogli lo zero è una cella vuota
        if (d) scriviCella(destinazione, d, valore.trim() === '0' ? '' : valore.trim());
      });
    });
  };

  const cella = (riga: string, data: string, valore: string, etichetta: string, erroreCella?: string) => (
    <input
      aria-label={`${etichetta} ${formattaData(data)}`}
      inputMode="decimal"
      className={`w-[3.1rem] rounded border px-1 py-0.5 text-right text-[0.78rem] focus:outline-none focus:ring-2 focus:ring-marchio-chiaro ${erroreCella ? 'border-errore' : 'border-gray-200'}`}
      value={valore}
      title={erroreCella}
      onChange={(e) => scriviCella(riga, data, e.target.value)}
      onPaste={(e) => incolla(e, riga, data)}
    />
  );

  return (
    <div className={caricamento ? 'opacity-70 transition-opacity' : ''}>
      {/* 1. Mese e azioni */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Pulsante variante="leggero" aria-label="Mese prima" disabled={inModifica} onClick={() => vai(-1)}>
          <Icona nome="sinistra" dimensione={16} />
        </Pulsante>
        <strong className="min-w-[9rem] text-center font-display text-base capitalize text-testo-forte">{meseLeggibile(m.mese)}</strong>
        <Pulsante variante="leggero" aria-label="Mese dopo" disabled={inModifica} onClick={() => vai(1)}>
          <Icona nome="destra" dimensione={16} />
        </Pulsante>
        {m.mese !== oggiMese && (
          <Pulsante variante="leggero" disabled={inModifica} onClick={() => setMese(oggiMese)}>
            Mese di oggi
          </Pulsante>
        )}
        {m.origine === 'storico' ? <Etichetta colore="blu">Inserito a mano</Etichetta> : <Etichetta colore="verde">Dati di Copilota</Etichetta>}
        {dati.meseChiuso && <Etichetta colore="grigio">Mese chiuso</Etichetta>}
        <Pulsante className="ml-auto" onClick={scarica} disabled={inModifica}>
          <Icona nome="scarica" dimensione={15} /> Scarica Excel
        </Pulsante>
        <ImportTimesheet
          dipendenteId={dipendenteId}
          meseVisto={m.mese}
          oggiMese={oggiMese}
          bloccato={inModifica}
          onImportato={() => {
            setMessaggio(null);
            void ricarica();
          }}
        />
      </div>
      {messaggio && <Avviso tipo={messaggio.tipo} className="mb-3">{messaggio.testo}</Avviso>}
      {m.origine === 'storico' && m.minutiCopilota > 0 && (
        <Avviso tipo="attenzione" className="mb-3">
          In questo mese ci sono anche {formattaOre(m.minutiCopilota)} ore registrate in Copilota che il timesheet non conta, perché il mese è inserito a mano. Togli il
          mese a mano per usarle.
        </Avviso>
      )}
      {m.totali.importiIncompleti && (
        <Avviso tipo="attenzione" className="mb-3">
          Alcune righe con ore non hanno né tariffa né paga oraria lorda per {meseLeggibile(m.mese)}: i loro importi mancano dai totali. Aggiungi una tariffa
          qui sotto o la paga oraria nella scheda.
        </Avviso>
      )}

      {/* 2. Indicatori del mese */}
      <Indicatori m={m} />

      {/* 3. Griglia delle ore */}
      <h3 className="mb-1 mt-4 text-sm font-semibold text-testo-forte">Ore del mese</h3>
      <p className="mb-2 text-xs text-gray-500">
        {!modificabile
          ? 'Il mese è chiuso: per correggerlo va riaperto (Esporta → Estratti mensili).'
          : celleProgetti
            ? 'Presenze da cartellino nella riga PRES, ore di ogni progetto nella sua riga (8, 7,5 o 7:30; si può incollare una riga copiata da Excel). Le ore dei progetti si scalano subito dalle presenze nella quadratura e, salvate, entrano nel calendario del dipendente dalle 08:00, con le regole di Copilota. A mese in ordine la quadratura fa 0.'
            : 'Le presenze da cartellino si scrivono nella riga PRES (8, 7,5 o 7:30; si può incollare una riga copiata da Excel). Quadratura = presenze − ore sui progetti: a mese in ordine fa 0.'}
      </p>
      <div className="scheda overflow-x-auto">
        <table className="cifre w-full border-collapse text-[0.78rem]">
          <IntestazioneGiorni m={m} ultime={['Totale', 'Importo']} />
          <tbody>
            <tr className="border-b border-gray-100">
              <Voce codice="PRES" testo="Ore presenza (cartellino)" />
              <td />
              {m.giorni.map((g) => (
                <td key={g.data} className="px-0.5 py-0.5 text-right">
                  {modificabile && g.giornoSettimana !== 0 && g.giornoSettimana !== 6 ? cella('PRES', g.data, valorePres(g.data), 'Presenze', errori[`PRES.${g.data}`]) : ore(m.presenze[g.data])}
                </td>
              ))}
              <td className="px-2 text-right font-medium">{ore(totPres)}</td>
              <td />
            </tr>
            {bozzaStorico
              ? bozzaStorico.filter((r) => r.voce === 'PROGETTO').map((r) => <RigaModulo key={r.chiave} r={r} indice={bozzaStorico.indexOf(r)} m={m} progetti={dati.progetti} errori={errori} cella={cella} onCambia={cambiaRiga} onTogli={() => setBozzaStorico(bozzaStorico.filter((x) => x.chiave !== r.chiave))} />)
              : m.progetti.map((r) =>
                  celleProgetti && r.progettoId != null ? (
                    <RigaLettura
                      key={r.chiave}
                      r={r}
                      m={m}
                      cellaScrivibile={(d) => (giornoScrivibile(d) ? cella(`P${r.progettoId}`, d, valoreOre(r, d), r.codice, errori[`P${r.progettoId}.${d}`]) : null)}
                      totaleVivo={m.giorni.reduce((s, g) => s + minutiProgetto(r, g.data), 0)}
                    />
                  ) : (
                    <RigaLettura key={r.chiave} r={r} m={m} />
                  ),
                )}
            {bozzaStorico && (
              <tr className="border-b border-gray-100">
                <td colSpan={3} className="sticky left-0 bg-white px-3 py-1">
                  <select aria-label="Aggiungi una riga di progetto" className={`${classiInput()} max-w-[22rem] py-1 text-xs`} value="" onChange={(e) => aggiungiRiga(e.target.value)}>
                    <option value="">+ Aggiungi un progetto…</option>
                    <option value="libero">Progetto che non è in Copilota (scrivi codice e nome)</option>
                    {dati.progetti
                      .filter((p) => !bozzaStorico.some((r) => r.progettoId === p.id))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.codice} · {p.nome}
                        </option>
                      ))}
                  </select>
                </td>
                <td colSpan={m.giorni.length + 2} />
              </tr>
            )}
            <RigaTotale codice="TOT-PRJ" testo="Totale ore su progetti" m={m} valore={(d) => ore(prjGiorno(d))} totale={ore(totPrj)} importo={bozzaStorico ? '' : euro(m.totali.importoProgetti)} />
            <tr className="border-b border-gray-200">
              <Voce codice="SUBTOT" testo="Quadratura (presenze − progetti)" forte />
              <td />
              {m.giorni.map((g) => {
                const q = presGiorno(g.data) - prjGiorno(g.data);
                const vuoto = !presGiorno(g.data) && !prjGiorno(g.data);
                return (
                  <td key={g.data} className={`px-1 py-1 text-right ${vuoto ? '' : classeQuadratura(q)}`} title={q > 0 ? 'Presenze non ancora su un progetto' : q < 0 ? 'Più ore sui progetti che presenze' : undefined}>
                    {vuoto ? '' : formattaOre(q)}
                  </td>
                );
              })}
              <td className={`px-2 text-right font-semibold ${classeQuadratura(totPres - totPrj)}`}>{formattaOre(totPres - totPrj)}</td>
              <td />
            </tr>
            {bozzaStorico
              ? bozzaStorico.filter((r) => r.voce !== 'PROGETTO').map((r) => <RigaModulo key={r.chiave} r={r} indice={bozzaStorico.indexOf(r)} m={m} progetti={dati.progetti} errori={errori} cella={cella} onCambia={cambiaRiga} />)
              : m.assenze.map((r) => <RigaLettura key={r.chiave} r={r} m={m} />)}
            <RigaTotale codice="TOTALE" testo="Totale giornata (progetti + assenze)" m={m} valore={(d) => ore(prjGiorno(d) + assGiorno(d))} totale={ore(totPrj + totAss)} importo={bozzaStorico ? '' : euro(m.totali.importoTotale)} />
          </tbody>
        </table>
      </div>

      {/* Azioni sulla griglia */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {(presModificate || oreModificate) && !bozzaStorico && (
          <>
            {/* con ore dei progetti cambiate si salva tutto insieme sulla rotta delle ore; solo presenze come prima */}
            <Pulsante variante="primario" disabled={invio} onClick={oreModificate ? salvaOre : salvaPresenze}>
              {invio ? 'Salvataggio…' : oreModificate ? 'Salva le ore' : 'Salva presenze'}
            </Pulsante>
            <Pulsante variante="leggero" onClick={annullaModifiche}>
              Annulla
            </Pulsante>
          </>
        )}
        {bozzaStorico ? (
          <>
            <input aria-label="Nota del mese inserito a mano" placeholder="Nota (es. dal foglio di marzo)" className={`${classiInput()} max-w-[22rem]`} value={noteStorico} onChange={(e) => setNoteStorico(e.target.value)} />
            <Pulsante variante="primario" disabled={invio} onClick={salvaStorico}>
              {invio ? 'Salvataggio…' : 'Salva il mese'}
            </Pulsante>
            <Pulsante variante="leggero" onClick={() => { setBozzaStorico(null); setBozzaPres({}); setErrori({}); }}>
              Annulla
            </Pulsante>
          </>
        ) : (
          <>
            {puoInserireAMano && !presModificate && !oreModificate && (
              <Pulsante onClick={iniziaStorico}>
                <Icona nome="modifica" dimensione={15} /> Inserisci questo mese a mano
              </Pulsante>
            )}
            {m.origine === 'storico' && modificabile && !presModificate && (
              <>
                <Pulsante onClick={iniziaStorico}>
                  <Icona nome="modifica" dimensione={15} /> Modifica il mese a mano
                </Pulsante>
                <Pulsante variante="pericolo" disabled={invio} onClick={togliStorico}>
                  Togli il mese a mano
                </Pulsante>
              </>
            )}
          </>
        )}
        {m.origine === 'storico' && dati.storico && !bozzaStorico && (
          <span className="text-xs text-gray-500">
            Inserito a mano da {dati.storico.salvatoDa} il {new Date(dati.storico.aggiornatoIl).toLocaleDateString('it-IT')}
            {dati.storico.note ? ` · ${dati.storico.note}` : ''}
          </span>
        )}
        {puoInserireAMano && !bozzaStorico && !presModificate && !oreModificate && (
          <span className="text-xs text-gray-500">Per costruire lo storico: righe di progetti e assenze scritte da te, al posto delle ore di Copilota (qui non ce ne sono).</span>
        )}
      </div>

      {/* 4. Importi del giorno */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Pagamento del mese, giorno per giorno (€)</h3>
      <div className="scheda overflow-x-auto">
        <table className="cifre w-full border-collapse text-[0.74rem]">
          <IntestazioneGiorni m={m} ultime={['Ore', 'Pagamento']} />
          <tbody>
            {[...m.progetti, ...m.assenze].map((r, i) => (
              <Fragment key={r.chiave}>
                {i === m.progetti.length && (
                  <RigaTotale codice="SUBTOT" testo="Subtotale compensi su progetti" m={m} valore={(d) => euroBreve(m.progetti.reduce((s, x) => s + ((x.minuti[d] ?? 0) * (x.tariffaCent ?? 0)) / 60, 0))} totale={ore(m.totali.progetti)} importo={euro(m.totali.importoProgetti)} />
                )}
                <tr className="border-b border-gray-100">
                  <Voce codice={r.codice} testo={r.descrizione} />
                  <td className="px-2 text-right text-gray-600">{r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}</td>
                  {m.giorni.map((g) => (
                    <td key={g.data} className="px-1 py-1 text-right">
                      {euroBreve(((r.minuti[g.data] ?? 0) * (r.tariffaCent ?? 0)) / 60)}
                    </td>
                  ))}
                  <td className="px-2 text-right">{ore(r.totaleMinuti)}</td>
                  <td className="whitespace-nowrap px-2 text-right">{euro(r.importoCent)}</td>
                </tr>
              </Fragment>
            ))}
            <RigaTotale codice="TOTALE" testo="Totale pagamento maturato" m={m} valore={(d) => euroBreve(m.perGiorno[d]?.importo ?? 0)} totale={ore(m.totali.generale)} importo={euro(m.totali.importoTotale)} />
            <RigaTotale codice="PROG." testo="Progressivo cumulato" m={m} valore={(d) => euroBreve(m.perGiorno[d]?.progressivo ?? 0)} totale="" importo={euro(m.totali.importoTotale)} />
          </tbody>
        </table>
      </div>

      {/* 5. Peso dei progetti */}
      <PesoProgetti m={m} />

      {/* 6. Andamento dell'anno e riepilogo per anno */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Andamento {m.mese.slice(0, 4)}, mese per mese</h3>
      <p className="mb-2 text-xs text-gray-500">Clic su un mese per aprirlo. «a mano» = mese inserito a mano.</p>
      <TabellaPeriodi
        r={dati.anno}
        etichetta={(p) => meseLeggibile(p.periodo).replace(/ \d{4}$/, '')}
        attivo={m.mese}
        onPeriodo={inModifica ? undefined : (p) => setMese(p)}
        finali="media"
      />
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Riepilogo per anno</h3>
      <TabellaPeriodi r={dati.anni} etichetta={(p) => p.periodo} attivo={m.mese.slice(0, 4)} finali="totale" tariffaAttuale />

      {/* 7. Tariffe */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Tariffe per progetto</h3>
      <TariffeProgetto dipendenteId={dipendenteId} tariffe={dati.tariffe} progetti={dati.progetti} oggi={dati.oggi} onSalvate={ricarica} />
    </div>
  );
}

// ── Pezzi della griglia ─────────────────────────────────────────────────────────────────

/** Intestazione con codice, voce, tariffa, un giorno per colonna (festivi in arancio) e due colonne finali. */
function IntestazioneGiorni({ m, ultime }: { m: TimesheetMese; ultime: [string, string] }) {
  return (
    <thead className="intestazione-tabella">
      <tr>
        <th scope="col" className="sticky left-0 z-[1] min-w-[15rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
          Progetto / voce
        </th>
        <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
          €/h
        </th>
        {m.giorni.map((g) => (
          <th
            key={g.data}
            scope="col"
            className={`min-w-[2.6rem] border-b border-gray-200 px-0.5 py-1 text-center align-bottom font-semibold ${g.festivita ? 'bg-[#fdf1d6]' : ''} ${g.fuoriRapporto ? 'text-gray-400' : ''}`}
            title={`${formattaData(g.data)}${g.festivita ? ` · ${g.festivita}` : ''}${g.fuoriRapporto ? ' · fuori dal rapporto di lavoro' : ''}`}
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
      </tr>
    </thead>
  );
}

/** Prima cella di una riga: codice piccolo sopra, voce sotto. */
function Voce({ codice, testo, forte = false }: { codice: string; testo: string; forte?: boolean }) {
  return (
    <th scope="row" className={`sticky left-0 z-[1] max-w-[18rem] bg-white px-3 py-1 text-left ${forte ? 'font-semibold' : 'font-normal'}`}>
      <span className="block text-[0.62rem] uppercase tracking-wide text-gray-500">{codice}</span>
      <span className="block truncate" title={testo}>
        {testo}
      </span>
    </th>
  );
}

/**
 * Riga di un progetto o di un'assenza: ore per giorno, totale, importo; la tariffa dice da dove viene.
 * Di sola lettura, oppure (12/12/2026 sera, righe dei progetti nei mesi gestiti da Copilota) con le celle dei giorni
 * scrivibili: `cellaScrivibile` dà il campo di un giorno, o null se quel giorno non si scrive (fine settimana,
 * festivo, futuro, fuori rapporto); `totaleVivo` è il totale con i valori scritti e non ancora salvati.
 */
function RigaLettura({ r, m, cellaScrivibile, totaleVivo }: { r: RigaMese; m: TimesheetMese; cellaScrivibile?: (data: string) => ReactNode | null; totaleVivo?: number }) {
  const origine = r.origineTariffa === 'progetto' ? 'tariffa del progetto' : r.origineTariffa === 'paga' ? 'paga oraria lorda del mese' : r.origineTariffa === 'riga' ? 'scritta sulla riga' : 'nessuna tariffa né paga';
  // con ore cambiate e non salvate l'importo di prima sarebbe sbagliato: lo ricalcola il server al salvataggio
  const cambiata = totaleVivo != null && totaleVivo !== r.totaleMinuti;
  return (
    <tr className="border-b border-gray-100">
      <Voce codice={r.codice} testo={r.descrizione} />
      <td className={`px-2 text-right ${r.origineTariffa === 'paga' ? 'italic text-gray-500' : 'text-gray-600'}`} title={origine}>
        {r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}
      </td>
      {m.giorni.map((g) => {
        const campo = cellaScrivibile?.(g.data) ?? null;
        return (
          <td key={g.data} className={campo ? 'px-0.5 py-0.5 text-right' : 'px-1 py-1 text-right'}>
            {campo ?? ore(r.minuti[g.data])}
          </td>
        );
      })}
      <td className="px-2 text-right font-medium">{ore(totaleVivo ?? r.totaleMinuti)}</td>
      <td className="whitespace-nowrap px-2 text-right" title={cambiata ? 'Si ricalcola al salvataggio' : undefined}>
        {cambiata ? '…' : euro(r.importoCent)}
      </td>
    </tr>
  );
}

/** Riga di totale (grassetto, sfondo chiaro). */
function RigaTotale({ codice, testo, m, valore, totale, importo }: { codice: string; testo: string; m: TimesheetMese; valore: (d: string) => string; totale: string; importo: string }) {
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
    </tr>
  );
}

/** Riga del mese inserito a mano: progetto (di Copilota o scritto), tariffa facoltativa, ore per giorno. */
function RigaModulo({
  r,
  indice,
  m,
  progetti,
  errori,
  cella,
  onCambia,
  onTogli,
}: {
  r: RigaBozza;
  indice: number;
  m: TimesheetMese;
  progetti: ProgettoScelta[];
  errori: Record<string, string>;
  cella: (riga: string, data: string, valore: string, etichetta: string, errore?: string) => ReactNode;
  onCambia: (chiave: number, campi: Partial<RigaBozza>) => void;
  onTogli?: () => void;
}) {
  const p = r.progettoId != null ? progetti.find((x) => x.id === r.progettoId) : undefined;
  const nome = r.voce === 'FERIE_PERMESSI' ? 'Ferie e permessi' : r.voce === 'MALATTIA' ? 'Malattia' : p ? `${p.codice} ${p.nome}` : r.descrizione || 'Progetto';
  const err = (campo: string) => errori[`righe.${indice}.${campo}`];
  return (
    <tr className="border-b border-gray-100 bg-[#fbfcfe]">
      <th scope="row" className="sticky left-0 z-[1] max-w-[18rem] bg-white px-3 py-1 text-left font-normal">
        {r.voce === 'PROGETTO' && r.progettoId == null ? (
          <span className="flex gap-1">
            <input aria-label="Codice del progetto" placeholder="Codice" className={`${classiInput(err('codice'))} w-[5.5rem] px-1.5 py-0.5 text-xs`} value={r.codice} onChange={(e) => onCambia(r.chiave, { codice: e.target.value })} />
            <input aria-label="Nome del progetto" placeholder="Nome del progetto" className={`${classiInput(err('descrizione'))} px-1.5 py-0.5 text-xs`} value={r.descrizione} onChange={(e) => onCambia(r.chiave, { descrizione: e.target.value })} />
          </span>
        ) : (
          <>
            <span className="block text-[0.62rem] uppercase tracking-wide text-gray-500">{r.voce === 'PROGETTO' ? p?.codice : r.voce === 'FERIE_PERMESSI' ? 'ASS-01' : 'ASS-02'}</span>
            <span className="block truncate" title={nome}>
              {r.voce === 'PROGETTO' ? p?.nome : nome}
            </span>
          </>
        )}
        {onTogli && (
          <button type="button" className="text-[0.68rem] text-errore hover:underline" onClick={onTogli}>
            togli riga
          </button>
        )}
      </th>
      <td className="px-1">
        <input
          aria-label={`Tariffa ${nome}`}
          inputMode="decimal"
          placeholder={r.voce === 'PROGETTO' && r.progettoId != null ? 'progetto' : 'paga'}
          title="Vuota = tariffa del progetto nel mese o paga oraria lorda del mese"
          className={`w-[4.2rem] rounded border px-1 py-0.5 text-right text-[0.78rem] ${err('tariffaCent') ? 'border-errore' : 'border-gray-200'}`}
          value={r.tariffa}
          onChange={(e) => onCambia(r.chiave, { tariffa: e.target.value })}
        />
      </td>
      {m.giorni.map((g) => (
        <td key={g.data} className="px-0.5 py-0.5 text-right">
          {g.giornoSettimana !== 0 && g.giornoSettimana !== 6 ? cella(`S${r.chiave}`, g.data, r.ore[g.data] ?? '', nome, err(`minuti.${g.data}`)) : ''}
        </td>
      ))}
      <td colSpan={2} />
    </tr>
  );
}

// ── Indicatori e riepiloghi ─────────────────────────────────────────────────────────────

/** Indicatori chiave del mese (foglio «Riepilogo sintetico»). */
function Indicatori({ m }: { m: TimesheetMese }) {
  const t = m.totali;
  const voci: [string, string, string?][] = [
    ['Presenze', `${formattaOre(t.presenze)} h`],
    ['Ore su progetti', `${formattaOre(t.progetti)} h`],
    ['Quadratura', `${formattaOre(t.quadratura)} h`, t.quadratura === 0 ? 'text-verde-testo' : t.quadratura > 0 ? 'text-[#6b4a00]' : 'text-errore'],
    ['Assenze', `${formattaOre(t.assenze)} h`],
    ['Compenso progetti', formattaEuro(t.importoProgetti)],
    ['Assenze retribuite', formattaEuro(t.importoAssenze)],
    ['Totale mese (lordo)', formattaEuro(t.importoTotale), 'text-marchio'],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
      {voci.map(([etichetta, valore, classe]) => (
        <div key={etichetta} className="rounded border border-gray-200 bg-white px-3 py-2">
          <dt className="text-[0.7rem] font-semibold uppercase tracking-wide text-gray-500">{etichetta}</dt>
          <dd className={`cifre font-display text-lg font-semibold ${classe ?? 'text-testo-forte'}`}>{valore}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Peso di ogni progetto sul pagamento del mese (tabella del «Riepilogo sintetico»). */
function PesoProgetti({ m }: { m: TimesheetMese }) {
  const conOre = m.progetti.filter((r) => r.totaleMinuti > 0);
  if (!conOre.length) return null;
  const totale = m.totali.importoTotale;
  return (
    <>
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Progetti del mese</h3>
      <div className="scheda overflow-x-auto">
        <table className="cifre w-full border-collapse text-[0.8rem]">
          <thead className="intestazione-tabella">
            <tr>
              {['Codice', 'Progetto', 'Tariffa (€/h)', 'Ore', 'Importo', '% sul pagamento'].map((t, i) => (
                <th key={t} scope="col" className={`border-b border-gray-200 px-3 py-1.5 font-semibold ${i < 2 ? 'text-left' : 'text-right'}`}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {conOre.map((r) => (
              <tr key={r.chiave} className="border-b border-gray-100">
                <td className="px-3 py-1">{r.codice}</td>
                <td className="px-3 py-1">{r.descrizione}</td>
                <td className="px-3 py-1 text-right">{r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}</td>
                <td className="px-3 py-1 text-right">{formattaOre(r.totaleMinuti)}</td>
                <td className="px-3 py-1 text-right">{formattaEuro(r.importoCent ?? 0)}</td>
                <td className="px-3 py-1 text-right">{totale > 0 ? `${(((r.importoCent ?? 0) / totale) * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%` : '—'}</td>
              </tr>
            ))}
            <tr className="bg-ghiaccio/60 font-semibold">
              <td className="px-3 py-1" colSpan={3}>
                Totale progetti
              </td>
              <td className="px-3 py-1 text-right">{formattaOre(m.totali.progetti)}</td>
              <td className="px-3 py-1 text-right">{formattaEuro(m.totali.importoProgetti)}</td>
              <td className="px-3 py-1 text-right">{totale > 0 ? `${((m.totali.importoProgetti / totale) * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%` : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-gray-500">La percentuale è sul pagamento totale del mese, assenze retribuite comprese (come nel foglio originale).</p>
    </>
  );
}

/**
 * Matrice per periodo (mesi di un anno o anni): importi per voce, subtotale progetti, assenze, totale, progressivo,
 * poi le ore (presenze, progetti, quadratura, assenze) e il costo medio orario dei progetti.
 */
function TabellaPeriodi({
  r,
  etichetta,
  attivo,
  onPeriodo,
  finali,
  tariffaAttuale = false,
}: {
  r: RiepilogoPeriodi;
  etichetta: (p: RiepilogoPeriodi['periodi'][number]) => string;
  attivo: string;
  onPeriodo?: (periodo: string) => void;
  finali: 'media' | 'totale';
  tariffaAttuale?: boolean;
}) {
  const progetti = useMemo(() => r.voci.filter((v) => v.voce === 'PROGETTO'), [r]);
  const assenze = useMemo(() => r.voci.filter((v) => v.voce !== 'PROGETTO'), [r]);
  const colonnaAttiva = (p: string) => (p === attivo ? 'bg-ghiaccio' : '');
  const riga = (chiave: string, codice: string, testo: string, valori: (number | null)[], fine: [string, string], formato: (x: number) => string, opzioni: { forte?: boolean; tariffa?: number | null } = {}) => (
    <tr key={chiave} className={`border-b border-gray-100 ${opzioni.forte ? 'bg-ghiaccio/60 font-semibold' : ''}`}>
      <Voce codice={codice} testo={testo} forte={opzioni.forte} />
      {tariffaAttuale && <td className="px-2 text-right text-gray-600">{opzioni.tariffa != null ? euroDaCentesimi(opzioni.tariffa) : ''}</td>}
      {valori.map((v, i) => (
        <td key={r.periodi[i].periodo} className={`px-2 py-1 text-right ${colonnaAttiva(r.periodi[i].periodo)}`}>
          {v ? formato(v) : ''}
        </td>
      ))}
      <td className="whitespace-nowrap px-2 text-right font-medium">{fine[0]}</td>
      <td className="whitespace-nowrap px-2 text-right">{fine[1]}</td>
    </tr>
  );
  const e = (c: number) => formattaEuro(Math.round(c));
  const finaliEuro = (totale: number) => (finali === 'media' ? ([e(totale), e(r.periodi.filter((p) => p.importoTotale > 0).length ? totale / r.periodi.filter((p) => p.importoTotale > 0).length : 0)] as [string, string]) : ([e(totale), ''] as [string, string]));
  const finaliOre = (totale: number, media: number) => [formattaOre(totale), finali === 'media' ? formattaOre(media) : ''] as [string, string];
  return (
    <div className="scheda overflow-x-auto">
      <table className="cifre w-full border-collapse text-[0.76rem]">
        <thead className="intestazione-tabella">
          <tr>
            <th scope="col" className="sticky left-0 z-[1] min-w-[15rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
              Voce
            </th>
            {tariffaAttuale && (
              <th scope="col" className="border-b border-gray-200 px-2 py-1.5 text-right font-semibold">
                €/h oggi
              </th>
            )}
            {r.periodi.map((p) => (
              <th key={p.periodo} scope="col" className={`border-b border-gray-200 px-2 py-1 text-right font-semibold capitalize ${colonnaAttiva(p.periodo)}`}>
                {onPeriodo ? (
                  <button type="button" className="capitalize text-marchio hover:underline" onClick={() => onPeriodo(p.periodo)} title={`Apri ${meseLeggibile(p.periodo)}`}>
                    {etichetta(p)}
                  </button>
                ) : (
                  etichetta(p)
                )}
                {p.origine === 'storico' && <span className="block text-[0.6rem] font-normal normal-case text-gray-500">a mano</span>}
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
          {progetti.map((v) => riga(v.chiave, v.codice, v.descrizione, v.importi, finaliEuro(v.totaleImporto), e, { tariffa: v.tariffaAttualeCent }))}
          {riga('SUBTOT', 'SUBTOT', 'Subtotale compensi su progetti (€)', r.periodi.map((p) => p.importoProgetti), finaliEuro(r.totale.importoProgetti), e, { forte: true })}
          {assenze.map((v) => riga(v.chiave, v.codice, v.descrizione, v.importi, finaliEuro(v.totaleImporto), e, { tariffa: v.tariffaAttualeCent }))}
          {riga('TOTALE', 'TOTALE', 'Totale pagamento (€)', r.periodi.map((p) => p.importoTotale), finaliEuro(r.totale.importoTotale), e, { forte: true })}
          {riga('PROG', 'PROG.', 'Progressivo cumulato (€)', r.periodi.map((p) => p.progressivo), [e(r.totale.importoTotale), ''], e)}
          {riga('PRES', 'PRES', 'Ore presenza', r.periodi.map((p) => p.presenze), finaliOre(r.totale.presenze, r.media.presenze), formattaOre)}
          {riga('TOT-PRJ', 'TOT-PRJ', 'Ore su progetti', r.periodi.map((p) => p.progetti), finaliOre(r.totale.progetti, r.media.progetti), formattaOre)}
          {riga('QUAD', 'SUBTOT', 'Quadratura (presenze − progetti)', r.periodi.map((p) => p.quadratura), finaliOre(r.totale.quadratura, r.media.quadratura), formattaOre)}
          {riga('ASS', 'ASS', 'Ore assenze', r.periodi.map((p) => p.assenze), finaliOre(r.totale.assenze, r.media.assenze), formattaOre)}
          {riga('MEDIO', '€/h', 'Costo medio orario progetti', r.periodi.map((p) => p.costoMedioOrarioCent), [r.totale.costoMedioOrarioCent != null ? e(r.totale.costoMedioOrarioCent) : '', ''], e)}
        </tbody>
      </table>
    </div>
  );
}
