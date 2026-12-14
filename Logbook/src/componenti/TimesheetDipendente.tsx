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
 * 3. griglia delle ore (foglio «Timesheet mensile»): riga PRES con le ore giornaliere da contratto meno le
 *    assenze (fino al 12/12/2026 sera era il cartellino scritto da HR), ore per progetto con la tariffa, totale
 *    progetti, quadratura PRES − progetti, assenze, totale della giornata;
 * 4. griglia degli importi del giorno col progressivo (foglio «Riepilogo pagamento») e, dal 14/12/2026, la riga
 *    «% sul totale del mese» (quota di ogni giorno sul pagamento del mese, solo a schermo) e la colonna «% sul mese»
 *    (quota di ogni riga, anche nell'Excel: risposte 1a 2a 3b del 14/12/2026);
 * 5. peso di ogni progetto sul pagamento;
 * 6. andamento dei 12 mesi dell'anno (foglio «Andamento mensile») e riepilogo per anno («Riepilogo annuale»): dal
 *    14/12/2026 anni dal 2020 (a 0 quelli senza dati), quali vedere si sceglie coi pulsanti di SceltaAnni.tsx;
 * 7. tariffe per progetto a periodi (risposta 1b, TariffeProgetto.tsx).
 *
 * Dal 12/12/2026 sera («le ore devo inserirle nei progetti e si devono scalare dal computo totale. riferito sempre
 * all'anagrafica di inserimento»): nei mesi gestiti da Copilota anche le righe dei progetti (quelli assegnati nella
 * scheda, o con ore) hanno le celle da scrivere. Mentre si scrive la quadratura scala le ore dalla riga PRES; «Salva
 * le ore» manda le ore (PUT /api/timesheet/:id/ore) e il server le mette nel calendario del dipendente dalle 08:00
 * con le regole di Copilota, come l'import da Excel; le celle sbagliate tornano in rosso.
 *
 * Dal 12/12/2026 sera, seconda richiesta («Pagamento del mese, giorno per giorno (€) si deve aggiornare in automatico
 * all'inserimento delle ore e le ore nel riquadro Ore presenza (cartellino) sostituiscile con le ore giornaliere da
 * contratto. rendi impossibile inserire più ore di quelle massime e blocca le celle dei giorni festivi, sabati e
 * domeniche»):
 * - la riga PRES non si scrive più: sono le ore da contratto del giorno meno le assenze (comune/timesheet.ts#chiudiMese);
 * - tutto il mese (quadratura, importi di ogni riga, pagamento giorno per giorno, progressivo, indicatori, peso dei
 *   progetti) si rifà a ogni cella scritta con lo stesso calcolo del server (`mv`, il mese «dal vivo»);
 * - una cella che porterebbe progetti + assenze del giorno oltre le ore da contratto si ferma al massimo che resta,
 *   con un avviso; il server lo ricontrolla;
 * - festivi, sabati, domeniche e giorni fuori rapporto: celle bloccate (grigie), anche nel mese inserito a mano.
 *
 * Dal 12/12/2026 sera, terza richiesta («nelle schermate rendi inseribili i dati anche in ferie e permessi»): nei mesi
 * gestiti da Copilota anche la riga «Ferie e permessi» ha le celle da scrivere, in ogni giorno lavorativo del mese
 * (anche futuro: le ferie si programmano). Ore da contratto del giorno = un giorno di ferie, meno = un permesso, vuota =
 * niente; con «Salva le ore» diventano assenze approvate (server/servizi/timesheet-assenze.ts). Il massimo del giorno
 * vale insieme ai progetti: scrivere ferie toglie posto ai progetti e viceversa. La malattia restava di sola lettura
 * (vuole il certificato, si inseriva nella pagina Assenze) fino alla richiesta più sotto.
 *
 * Dal 12/12/2026 sera, più tardi («se ho inserito ore lavorate non devo poter inserire ferie o permessi», risposta 2b):
 * un giorno di ferie (le ore da contratto intere) non prende ore lavorate; un permesso sì, ma insieme non oltre le ore
 * da contratto. In un giorno di ferie le celle vuote dei progetti sono ferme (grigie, col motivo) e un valore non si
 * scrive (avviso); in una giornata già piena di ore lo è la cella di ferie e permessi; il resto lo fa il massimo del
 * giorno (un permesso scritto su un giorno con ore si ferma alle ore che restano). Un giorno già fuori regola (per
 * esempio ferie approvate prima in un giorno con ore) ha le celle in rosso. Vale anche nel mese inserito a mano. Il
 * server lo ricontrolla (comune/timesheet.ts#incongruenzaOreFerie).
 *
 * Dal 12/12/2026 sera, ancora dopo («nei dipendenti malattie e infortuni devono poter essere inseriti dal timesheet ma
 * alla chiusura chiedi la convalida con la password del hr che sta lavorando in quel momento», risposte 1c 2a 4b):
 * anche le righe «Malattia» (ASS-02) e «Infortunio» (ASS-03, tipo a sé) hanno le celle da scrivere, celle «M.<data>»
 * e «I.<data>». Valgono la giornata intera: un valore più di zero diventa le ore da contratto (con un avviso), vuota =
 * niente; in un giorno con ore o altre assenze la cella è ferma. Se «Salva le ore» cambia malattia o infortunio il
 * server risponde 428 e si apre la finestra della password (ConvalidaHr.tsx), con il protocollo facoltativo dei
 * periodi nuovi; la richiesta riparte con `convalida`. Senza ore settimanali nel contratto restano di sola lettura.
 *
 * Mesi passati senza ore in Copilota: «Inserisci questo mese a mano» trasforma la griglia in un modulo (risposta 1:
 * «devo inserire anche le schermate passate per costruire lo storico»). Nelle celle si scrive 8, 7,5 o 7:30, e si
 * può incollare una riga (o più righe di fila) copiata da Excel: i valori riempiono i giorni da quella cella in poi.
 * I numeri li calcola comune/timesheet.ts, lo stesso codice sul server e qui; il server resta quello che decide.
 */
import { Fragment, useEffect, useMemo, useState, type ClipboardEvent, type ReactNode } from 'react';
import { formattaData } from '../../comune/date';
import { centesimiDaEuro, euroDaCentesimi, formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { meseLeggibile, spostaMese } from '../../comune/paghe';
import { erroriPerCampo } from '../../comune/schemi';
import {
  chiaveCellaAssenza,
  chiudiMese,
  ferieIntere,
  incongruenzaOreFerie,
  minutiDaTestoOre,
  PREFISSI_ASSENZA,
  minutiDelGiorno,
  quotaDelMese,
  RIGHE_ASSENZA,
  rigaConMinuti,
  scegliPeriodi,
  schemaMeseStorico,
  tariffaDelMese,
  VOCI_ASSENZA,
  voceSanitaria,
  type ConfermaSanitarie,
  type GiornoMese,
  type OrigineTariffa,
  type RiepilogoPeriodi,
  type RigaMese,
  type TariffaPeriodo,
  type TimesheetMese,
  type VoceAssenza,
  type VoceRiga,
} from '../../comune/timesheet';
import { api, ErroreApi, scaricaFile } from '../api';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { ImportTimesheet } from './ImportTimesheet';
import { SceltaAnni, useAnniScelti } from './SceltaAnni';
import { MESE_MINIMO, SceltaMese } from './SceltaMese';
import { TariffeProgetto, type ProgettoScelta } from './TariffeProgetto';
import { ConvalidaHr } from './ConvalidaHr';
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

/** Riga della griglia (lettera delle chiavi «F.<data>», «M.<data>», «I.<data>») → voce di assenza. */
const VOCE_DA_RIGA: Record<string, VoceAssenza> = Object.fromEntries(Object.entries(PREFISSI_ASSENZA).map(([voce, lettera]) => [lettera, voce as VoceAssenza]));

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
/** Percentuale (0-100) → "12,5%" con un decimale fisso, per incolonnare; vuoto se null (giorno senza importo). */
const percentoBreve = (p: number | null) => (p == null ? '' : `${p.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);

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

/**
 * Perché in un giorno non si scrivono ore (festivo, sabato, domenica, fuori dal rapporto di lavoro), o null se è
 * lavorativo: va nel title delle celle bloccate (richiesta del 12/12/2026 sera, «blocca le celle dei giorni
 * festivi, sabati e domeniche»).
 */
function motivoBlocco(g: GiornoMese): string | null {
  if (g.lavorativo) return null;
  const perche = g.festivita ?? (g.giornoSettimana === 6 ? 'Sabato' : g.giornoSettimana === 0 ? 'Domenica' : 'Fuori dal rapporto di lavoro');
  return `${perche}: non si scrivono ore`;
}

/** Colore della quadratura: 0 = in ordine; positiva = ore da contratto non allocate; negativa = più ore sui progetti che PRES. */
function classeQuadratura(minuti: number) {
  if (minuti === 0) return 'text-gray-400';
  return minuti > 0 ? 'bg-[#fdf1d6] text-[#6b4a00]' : 'bg-[#fbe4e1] text-errore';
}

export function TimesheetDipendente({ dipendenteId }: { dipendenteId: number }) {
  const [mese, setMese] = useState<string | null>(null);
  const { dati, errore, caricamento, ricarica } = usaDati<RispostaTimesheet>(`/api/timesheet/${dipendenteId}${mese ? `?mese=${mese}` : ''}`);
  // Celle scritte e non salvate (12/12/2026 sera): ore dei progetti per «<progettoId>.<data>», ferie e permessi per
  // «F.<data>», malattia «M.<data>» e infortunio «I.<data>» (comune/timesheet.ts#chiaveCellaAssenza).
  const [bozzaOre, setBozzaOre] = useState<Record<string, string>>({});
  const [bozzaStorico, setBozzaStorico] = useState<RigaBozza[] | null>(null);
  const [noteStorico, setNoteStorico] = useState('');
  const [errori, setErrori] = useState<Record<string, string>>({});
  // «attenzione»: una cella fermata al massimo del giorno (le ore da contratto).
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo' | 'attenzione'; testo: string } | null>(null);
  const [invio, setInvio] = useState(false);
  // Salvataggio fermo in attesa della password di HR (428 del server: malattia o infortunio cambiati).
  const [daConvalidare, setDaConvalidare] = useState<{ corpo: Record<string, unknown>; conferma: ConfermaSanitarie } | null>(null);

  // Mese nuovo o dati ricaricati: le modifiche non salvate ripartono da zero.
  useEffect(() => {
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
  const oreModificate = Object.keys(bozzaOre).length > 0;
  const inModifica = oreModificate || bozzaStorico != null;
  // Righe dei progetti scrivibili (richiesta del 12/12/2026 sera: «le ore devo inserirle nei progetti e si devono
  // scalare dal computo totale»): mese gestito da Copilota e aperto, non durante il mese a mano; solo i progetti di
  // Copilota, cioè quelli assegnati nella scheda o con ore. Giorni: lavorativi (no fine settimana, festivi, fuori
  // rapporto) e non futuri. Al salvataggio diventano ore in calendario dalle 08:00 (PUT /api/timesheet/:id/ore).
  const celleProgetti = modificabile && dati.oreNeiProgetti && bozzaStorico == null;
  const giornoLavorativo = (data: string) => Boolean(m.giorni.find((x) => x.data === data)?.lavorativo);
  const giornoScrivibile = (data: string) => giornoLavorativo(data) && data <= dati.oggi;

  // ── Mese «dal vivo» (12/12/2026 sera, «Pagamento del mese, giorno per giorno (€) si deve aggiornare in automatico
  // all'inserimento delle ore») ──
  // Le righe si rifanno con i valori scritti e non salvati e il mese si richiude con chiudiMese, lo stesso calcolo
  // del server: quadratura, importi, pagamento giorno per giorno, progressivo e indicatori seguono le celle.
  const minutiCella = (testo: string | undefined) => {
    try {
      return minutiDaTestoOre(testo ?? '') ?? 0;
    } catch {
      return 0; // cella scritta male (o a metà, come «7:»): la segnala il salvataggio
    }
  };
  /** Minuti di una riga di progetto in un giorno: quelli scritti e non salvati, se ci sono, se no quelli del mese. */
  const minutiProgetto = (r: RigaMese, d: string, bozza = bozzaOre) => {
    const scritto = r.progettoId != null ? bozza[`${r.progettoId}.${d}`] : undefined;
    return scritto != null ? minutiCella(scritto) : (r.minuti[d] ?? 0);
  };
  // Righe delle assenze del mese salvato: ferie e permessi (celle «F.<data>»), dal 12/12/2026 sera anche malattia
  // («M.<data>») e infortunio («I.<data>»), a giornata intera e con la password di HR al salvataggio.
  const rigaVoce = (voce: VoceAssenza) => m.assenze.find((r) => r.voce === voce);
  /** Minuti di una riga di assenza in un giorno: quelli scritti e non salvati, se ci sono, se no quelli approvati. */
  const minutiAssenza = (voce: VoceAssenza, d: string, bozza = bozzaOre) => {
    const scritto = bozza[chiaveCellaAssenza(voce, d)];
    return scritto != null ? minutiCella(scritto) : (rigaVoce(voce)?.minuti[d] ?? 0);
  };
  const minutiFerie = (d: string, bozza = bozzaOre) => minutiAssenza('FERIE_PERMESSI', d, bozza);
  /** Malattia e infortunio del giorno (scritti o approvati): giornata intera, niente altro quel giorno. */
  const minutiSanitari = (d: string, bozza = bozzaOre) => minutiAssenza('MALATTIA', d, bozza) + minutiAssenza('INFORTUNIO', d, bozza);
  /** Malattia e infortunio si scrivono nei mesi gestiti da Copilota con le ore da contratto (la giornata intera). */
  const celleSanitarie = celleProgetti && m.orario != null;
  /** Ore da contratto di un giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026); null = contratto senza ore. */
  const contrattoDi = (d: string) => minutiDelGiorno(m, d);
  /** Tutte le ore dei progetti di un giorno, scritte o salvate, tranne quelle del progetto `tranne`. */
  const minutiProgettiGiorno = (d: string, bozza = bozzaOre, tranne?: number) =>
    m.progetti.filter((r) => tranne == null || r.progettoId !== tranne).reduce((s, r) => s + minutiProgetto(r, d, bozza), 0);

  // ── Ferie intere e ore lavorate (12/12/2026 sera, risposta 2b) ──
  const TESTO_GIORNO_PIENO = 'Giornata già piena di ore lavorate: niente ferie né permessi (togli prima delle ore)';
  const TESTO_GIORNO_FERIE = 'Giorno di ferie: niente ore lavorate nello stesso giorno (togli prima le ferie)';
  const TESTO_GIORNO_SANITARIO = 'Giorno di malattia o infortunio: niente ore lavorate né altre assenze (togli prima la malattia o l\'infortunio)';
  const TESTO_GIORNO_OCCUPATO = 'Giorno con ore lavorate o altre assenze: niente malattia né infortunio (togli prima quelle)';
  /** Un testo scritto che vale più di zero ore (anche a metà, come «7:»): quello che la regola deve fermare. */
  const piuDiZero = (testo: string) => {
    try {
      return (minutiDaTestoOre(testo) ?? 0) > 0;
    } catch {
      return /[1-9]/.test(testo);
    }
  };
  /** Giorno di ferie intere (scritte o salvate): le celle dei progetti non prendono ore. */
  const giornoDiFerie = (d: string, bozza = bozzaOre) => ferieIntere(minutiFerie(d, bozza), contrattoDi(d));
  /** Giornata senza posto per ferie o permessi: ore sui progetti (e malattia) arrivano già alle ore da contratto. */
  const giornoPieno = (d: string) => {
    const ore = minutiProgettiGiorno(d);
    const contratto = contrattoDi(d);
    return ore > 0 && (contratto == null || ore + minutiSanitari(d) >= contratto);
  };
  /** Quanto c'è nel giorno oltre alla riga `voce`: progetti e le altre righe di assenza (scritti o salvati). */
  const altroNelGiorno = (voce: VoceAssenza, d: string, bozza = bozzaOre) =>
    minutiProgettiGiorno(d, bozza) + VOCI_ASSENZA.filter((v) => v !== voce).reduce((t, v) => t + minutiAssenza(v, d, bozza), 0);
  /** Motivo di un giorno fuori regola fra ore e ferie/permessi (incongruenzaOreFerie), per le celle in rosso. */
  const fuoriRegola = (data: string, ferie: number, ore: number) => {
    const t = incongruenzaOreFerie(ferie, ore, contrattoDi(data));
    return t ? `Questo giorno ${t}` : undefined;
  };
  /** Messaggio di incongruenza di una cella (griglia o mese a mano), se la cella ha ore in un giorno fuori regola. */
  const incongruenzaCella = (riga: string, data: string): string | undefined => {
    if (riga === 'F') return fuoriRegola(data, minutiFerie(data), minutiProgettiGiorno(data));
    if (riga === 'M' || riga === 'I') {
      // malattia o infortunio con ore o altre assenze nello stesso giorno (scritti, o già così in Copilota)
      const voce = VOCE_DA_RIGA[riga];
      return minutiAssenza(voce, data) > 0 && altroNelGiorno(voce, data) > 0 ? TESTO_GIORNO_SANITARIO : undefined;
    }
    if (riga.startsWith('P')) {
      const r = m.progetti.find((x) => x.progettoId === Number(riga.slice(1)));
      if (!r || minutiProgetto(r, data) <= 0) return undefined;
      return minutiSanitari(data) > 0 ? TESTO_GIORNO_SANITARIO : fuoriRegola(data, minutiFerie(data), minutiProgettiGiorno(data));
    }
    if (riga.startsWith('S') && bozzaStorico) {
      const r0 = bozzaStorico.find((x) => x.chiave === Number(riga.slice(1)));
      if (!r0 || voceSanitaria(r0.voce) || !minutiCella(r0.ore[data])) return undefined;
      const somma = (voce: string) => bozzaStorico.filter((x) => x.voce === voce).reduce((t, x) => t + minutiCella(x.ore[data]), 0);
      return fuoriRegola(data, somma('FERIE_PERMESSI'), somma('PROGETTO'));
    }
    return undefined;
  };
  /**
   * Tariffa di una riga del mese a mano, come la sceglie il server (comune/timesheet.ts#tariffaRiga): quella scritta
   * sulla riga, poi il periodo del progetto nel mese, poi il costo orario lordo del mese.
   */
  const tariffaBozza = (r: RigaBozza): { tariffaCent: number | null; origineTariffa: OrigineTariffa } => {
    let scritta: number | null = null;
    try {
      scritta = centesimiDaEuro(r.tariffa);
    } catch {
      // tariffa scritta male: la segnala il salvataggio, intanto vale quella di riserva
    }
    if (scritta != null) return { tariffaCent: scritta, origineTariffa: 'riga' };
    const t = r.voce === 'PROGETTO' && r.progettoId != null ? tariffaDelMese(dati.tariffe, r.progettoId, m.mese) : null;
    if (t) return { tariffaCent: t.tariffaCent, origineTariffa: 'progetto' };
    return m.pagaCent != null ? { tariffaCent: m.pagaCent, origineTariffa: 'paga' } : { tariffaCent: null, origineTariffa: null };
  };
  /** Una riga del mese a mano come riga del mese, con i minuti e la tariffa scritti. */
  const rigaDaBozza = (r: RigaBozza): RigaMese => {
    const p = r.progettoId != null ? dati.progetti.find((x) => x.id === r.progettoId) : undefined;
    const nomi = r.voce === 'PROGETTO' ? { codice: p?.codice ?? r.codice, descrizione: p?.nome ?? r.descrizione } : RIGHE_ASSENZA[r.voce as VoceAssenza];
    const minuti = Object.fromEntries(Object.entries(r.ore).map(([d, t]) => [d, minutiCella(t)]));
    return rigaConMinuti({ chiave: `S${r.chiave}`, voce: r.voce, progettoId: r.progettoId, ...nomi, ...tariffaBozza(r) }, minuti);
  };
  const righeBozza = bozzaStorico?.map(rigaDaBozza) ?? null;
  const mv: TimesheetMese = righeBozza
    ? chiudiMese(m, righeBozza.filter((r) => r.voce === 'PROGETTO'), righeBozza.filter((r) => r.voce !== 'PROGETTO'))
    : oreModificate
      ? chiudiMese(
          m,
          m.progetti.map((r) => (r.progettoId == null ? r : rigaConMinuti(r, Object.fromEntries([...new Set([...Object.keys(r.minuti), ...m.giorni.map((g) => g.data)])].map((d) => [d, minutiProgetto(r, d)]))))),
          // assenze scritte (ferie e permessi, malattia, infortunio): la riga PRES del giorno scende e il pagamento segue
          m.assenze.map((r) => rigaConMinuti(r, Object.fromEntries([...new Set([...Object.keys(r.minuti), ...m.giorni.map((g) => g.data)])].map((d) => [d, minutiAssenza(r.voce as VoceAssenza, d)])))),
        )
      : m;

  // ── Massimo del giorno (12/12/2026 sera, «rendi impossibile inserire più ore di quelle massime») ──
  /**
   * Testo di una cella dopo il massimo: se con questo valore progetti e assenze del giorno (`altri` = tutto il resto
   * del giorno) superano le ore giornaliere da contratto, la cella si ferma alle ore che restano (vuota se non ne
   * resta nessuna) e un avviso lo dice. Un testo che non è ancora un'ora («7:») passa com'è. Senza ore settimanali
   * nel contratto non c'è massimo. Il server ricontrolla al salvataggio.
   */
  const conMassimo = (data: string, altri: number, testo: string, nome: string, resto = 'altri progetti o assenze'): string => {
    const contratto = contrattoDi(data);
    if (contratto == null || !testo.trim()) return testo;
    let minuti: number;
    try {
      minuti = minutiDaTestoOre(testo) ?? 0;
    } catch {
      return testo;
    }
    const resta = Math.max(0, contratto - altri);
    if (minuti <= resta) return testo;
    setMessaggio({
      tipo: 'attenzione',
      testo: `${formattaData(data)}, ${nome}: al massimo ${formattaOre(resta)} ore. Le ore da contratto del giorno sono ${formattaOre(contratto)}${altri ? `, ${formattaOre(altri)} già su ${resto}` : ''}: ${resta ? `scritto ${formattaOre(resta)} al posto di ${formattaOre(minuti)}` : 'la cella resta vuota'}.`,
    });
    return testoOre(resta);
  };

  // ── Ore dei progetti, ferie e permessi scritti nella griglia (12/12/2026 sera) ──
  const valoreOre = (r: RigaMese, d: string) => bozzaOre[`${r.progettoId}.${d}`] ?? testoOre(r.minuti[d]);
  const valoreAssenza = (voce: VoceAssenza, d: string) => bozzaOre[chiaveCellaAssenza(voce, d)] ?? testoOre(rigaVoce(voce)?.minuti[d]);
  /**
   * Salva le celle cambiate (PUT /api/timesheet/:id/ore): ore dei progetti (`ore`, in calendario) e righe di assenza
   * (`assenze` con la voce: ferie e permessi, malattia, infortunio, che diventano assenze approvate). Il server le
   * ricontrolla con il massimo del giorno e le regole del calendario e delle assenze e, se una cella non va, non salva
   * nulla e dice quali celle segnare in rosso. Se cambiano malattia o infortunio risponde 428: si apre la finestra
   * della password (ConvalidaHr) e la stessa richiesta riparte con `convalida` (inviaOre).
   */
  const salvaOre = async () => {
    setMessaggio(null);
    const nuoviErrori: Record<string, string> = {};
    const celle: { progettoId: number; data: string; minuti: number }[] = [];
    const assenze: { voce: VoceAssenza; data: string; minuti: number }[] = [];
    for (const [chiave, testo] of Object.entries(bozzaOre)) {
      const [id, data] = chiave.split('.');
      const voce = VOCE_DA_RIGA[id] as VoceAssenza | undefined;
      const r = voce ? rigaVoce(voce) : m.progetti.find((x) => x.progettoId === Number(id));
      try {
        const minuti = minutiDaTestoOre(testo) ?? 0;
        if (minuti === (r?.minuti[data] ?? 0)) continue;
        if (voce) assenze.push({ voce, data, minuti });
        else celle.push({ progettoId: Number(id), data, minuti });
      } catch (e) {
        nuoviErrori[voce ? chiave : `P${id}.${data}`] = (e as Error).message;
      }
    }
    if (Object.keys(nuoviErrori).length) {
      setErrori(nuoviErrori);
      setMessaggio({ tipo: 'errore', testo: Object.values(nuoviErrori)[0] });
      return;
    }
    if (!celle.length && !assenze.length) {
      setBozzaOre({});
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      await inviaOre({ mese: m.mese, ore: celle, assenze });
    } catch (e) {
      if (e instanceof ErroreApi && e.stato === 428 && (e.dati as { conferma?: ConfermaSanitarie } | null)?.conferma) {
        // malattia o infortunio cambiati: serve la password di chi salva (finestra ConvalidaHr)
        setDaConvalidare({ corpo: { mese: m.mese, ore: celle, assenze }, conferma: (e.dati as { conferma: ConfermaSanitarie }).conferma });
      } else if (e instanceof ErroreApi) {
        setErrori(e.campi);
        setMessaggio({ tipo: 'errore', testo: e.message });
      }
    } finally {
      setInvio(false);
    }
  };
  /** Manda le celle al server e, se va bene, dice cosa è stato salvato e ricarica il mese. */
  const inviaOre = async (corpo: Record<string, unknown>) => {
    const esito = await api.put<{ celle: number; assenze: number; fasceNuove: number; fasceTolte: number }>(`/api/timesheet/${dipendenteId}/ore`, corpo);
    const parti = [
      ...(esito.celle ? [`${esito.celle} ${esito.celle === 1 ? 'cella' : 'celle'} di ore sui progetti (nel calendario dalle 08:00)`] : []),
      ...(esito.assenze ? [`${esito.assenze} ${esito.assenze === 1 ? 'giorno' : 'giorni'} di assenze (approvate, pagina Assenze)`] : []),
    ];
    setMessaggio({ tipo: 'successo', testo: parti.length ? `Salvato: ${parti.join(' e ')}` : 'Niente da cambiare: i valori sono quelli già salvati' });
    await ricarica();
  };
  /**
   * Password di HR scritta nella finestra: la stessa richiesta con `convalida`. Un errore di password lo mostra la
   * finestra (resta aperta); gli altri errori chiudono la finestra e vanno sulle celle, come un salvataggio normale.
   */
  const convalidaEInvia = async (password: string, protocolli: Record<string, string>) => {
    if (!daConvalidare) return;
    try {
      await inviaOre({ ...daConvalidare.corpo, convalida: { password, protocolli } });
      setDaConvalidare(null);
    } catch (e) {
      if (e instanceof ErroreApi && e.campi.passwordHr) throw e;
      setDaConvalidare(null);
      if (e instanceof ErroreApi) {
        setErrori(e.campi);
        setMessaggio({ tipo: 'errore', testo: e.message });
      } else throw e;
    }
  };
  const annullaModifiche = () => {
    setBozzaOre({});
    setErrori({});
    setMessaggio(null);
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
    const tutti = { ...(controllo.success ? {} : erroriPerCampo(controllo.error)), ...nuoviErrori };
    if (Object.keys(tutti).length) {
      setErrori(tutti);
      setMessaggio({ tipo: 'errore', testo: Object.values(tutti)[0] });
      return;
    }
    setErrori({});
    setInvio(true);
    try {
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
  // Righe: quelle dei progetti scrivibili («P<id>») e Ferie e permessi («F»), o quelle del mese a mano («S<chiave>»);
  // la riga PRES non si scrive più (ore da contratto). Colonne: da lunedì a venerdì, come le righe copiate dal foglio.
  const righeProgetti = celleProgetti ? m.progetti.filter((r) => r.progettoId != null) : [];
  const righeModificabili: string[] = [...righeProgetti.map((r) => `P${r.progettoId}`), ...(celleProgetti ? ['F'] : []), ...(celleSanitarie ? ['M', 'I'] : []), ...(bozzaStorico ?? []).map((r) => `S${r.chiave}`)];
  const giorniModificabili = m.giorni.filter((g) => g.giornoSettimana !== 0 && g.giornoSettimana !== 6).map((g) => g.data);
  /**
   * Scrive una cella. Un giorno che non si scrive (festivo, sabato, domenica, fuori rapporto, futuro) resta com'è anche
   * se ci finisce un valore incollato. Il massimo del giorno si conta dentro l'aggiornamento dello stato, sui valori
   * più recenti: così vale anche per più righe incollate insieme sullo stesso giorno.
   */
  const scriviCella = (riga: string, data: string, testo: string) => {
    if (riga === 'F') {
      // Ferie e permessi: ogni giorno lavorativo del mese, anche futuro (le ferie si programmano). Il resto del giorno
      // sono le ore dei progetti (scritte o salvate) e la malattia approvata.
      if (!giornoLavorativo(data)) return;
      setBozzaOre((b) => {
        // senza ore da contratto ogni ferie vale un giorno intero: con ore sui progetti quel giorno la cella resta com'è
        // (con le ore da contratto ci pensa il massimo del giorno: un permesso si ferma alle ore che restano)
        if (contrattoDi(data) == null && piuDiZero(testo) && minutiProgettiGiorno(data, b) > 0) {
          setMessaggio({ tipo: 'attenzione', testo: `${formattaData(data)}: ${TESTO_GIORNO_PIENO}.` });
          return b;
        }
        return { ...b, [`F.${data}`]: conMassimo(data, minutiProgettiGiorno(data, b) + minutiSanitari(data, b), testo, 'Ferie e permessi', 'progetti, malattia o infortunio') };
      });
    } else if (riga === 'M' || riga === 'I') {
      // Malattia e infortunio (12/12/2026 sera): giornata intera. Ogni giorno lavorativo del mese, come le ferie; un
      // valore più di zero diventa le ore da contratto, in un giorno con altro (ore o altre assenze) non si scrive.
      // la giornata intera sono le ore da contratto di QUEL giorno (ripartizione); un giorno a 0 ore non la prende
      const intera = contrattoDi(data);
      if (!giornoLavorativo(data) || !intera) return;
      const voce = VOCE_DA_RIGA[riga];
      const nome = RIGHE_ASSENZA[voce].descrizione;
      setBozzaOre((b) => {
        const chiave = chiaveCellaAssenza(voce, data);
        if (!piuDiZero(testo)) return { ...b, [chiave]: testo };
        if (altroNelGiorno(voce, data, b) > 0) {
          setMessaggio({ tipo: 'attenzione', testo: `${formattaData(data)}, ${nome}: ${TESTO_GIORNO_OCCUPATO}.` });
          return b;
        }
        if (minutiCella(testo) !== intera) {
          setMessaggio({ tipo: 'attenzione', testo: `${formattaData(data)}, ${nome}: vale la giornata intera, scritto ${formattaOre(intera)} (le ore da contratto). Per toglierla svuota la cella.` });
        }
        return { ...b, [chiave]: testoOre(intera) };
      });
    } else if (riga.startsWith('P')) {
      if (!giornoScrivibile(data)) return;
      const id = Number(riga.slice(1));
      const nome = m.progetti.find((r) => r.progettoId === id)?.codice ?? 'progetto';
      setBozzaOre((b) => {
        // un giorno di ferie intere non prende ore lavorate: la cella resta com'è (un permesso abbassa solo il massimo)
        if (piuDiZero(testo) && (giornoDiFerie(data, b) || minutiSanitari(data, b) > 0)) {
          setMessaggio({ tipo: 'attenzione', testo: `${formattaData(data)}, ${nome}: ${giornoDiFerie(data, b) ? TESTO_GIORNO_FERIE : TESTO_GIORNO_SANITARIO}.` });
          return b;
        }
        // tutto il resto del giorno: gli altri progetti, ferie e permessi, malattia e infortunio (scritti o salvati)
        const altri = minutiProgettiGiorno(data, b, id) + minutiFerie(data, b) + minutiSanitari(data, b);
        return { ...b, [`${id}.${data}`]: conMassimo(data, altri, testo, nome) };
      });
    } else {
      if (!giornoLavorativo(data)) return;
      const chiave = Number(riga.slice(1));
      setBozzaStorico((rr) => {
        if (!rr) return rr;
        const riga0 = rr.find((r) => r.chiave === chiave);
        const nome = riga0 ? rigaDaBozza(riga0).codice || 'riga' : 'riga';
        // come nella griglia dei mesi di Copilota: niente ore in un giorno di ferie intere (e, senza ore da contratto,
        // niente ferie in un giorno con ore); un permesso con le ore lo regola il massimo del giorno qui sotto
        if (riga0 && piuDiZero(testo)) {
          const ferie = rr.filter((r) => r.voce === 'FERIE_PERMESSI').reduce((t, r) => t + minutiCella(r.ore[data]), 0);
          const conOre = rr.some((r) => r.voce === 'PROGETTO' && r.chiave !== chiave && minutiCella(r.ore[data]) > 0);
          if ((riga0.voce === 'PROGETTO' && ferieIntere(ferie, contrattoDi(data))) || (riga0.voce === 'FERIE_PERMESSI' && contrattoDi(data) == null && conOre)) {
            setMessaggio({ tipo: 'attenzione', testo: `${formattaData(data)}, ${nome}: ${riga0.voce === 'PROGETTO' ? TESTO_GIORNO_FERIE : TESTO_GIORNO_PIENO}.` });
            return rr;
          }
        }
        // nel mese a mano progetti e assenze insieme stanno nelle ore da contratto del giorno
        const altri = rr.filter((r) => r.chiave !== chiave).reduce((s, r) => s + minutiCella(r.ore[data]), 0);
        return rr.map((r) => (r.chiave === chiave ? { ...r, ore: { ...r.ore, [data]: conMassimo(data, altri, testo, nome) } } : r));
      });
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

  /** Campo di una cella; in rosso con un errore del server o un giorno fuori regola fra ore e ferie/permessi. */
  const cella = (riga: string, data: string, valore: string, etichetta: string, erroreServer?: string) => {
    const erroreCella = erroreServer ?? incongruenzaCella(riga, data);
    return (
    <input
      aria-label={`${etichetta} ${formattaData(data)}`}
      aria-invalid={erroreCella ? true : undefined}
      inputMode="decimal"
      className={`w-[3.1rem] rounded border px-1 py-0.5 text-right text-[0.78rem] focus:outline-none focus:ring-2 focus:ring-marchio-chiaro ${erroreCella ? 'border-errore bg-[#fde8e6] font-semibold text-[#8e2a1f]' : 'border-gray-200'}`}
      value={valore}
      title={erroreCella}
      onChange={(e) => scriviCella(riga, data, e.target.value)}
      onPaste={(e) => incolla(e, riga, data)}
    />
    );
  };
  /** Cella ferma per la regola fra ore lavorate e ferie (giorno di ferie, giornata piena): grigia, col motivo. */
  const cellaFerma = (data: string, etichetta: string, motivo: string) => (
    <div role="img" aria-label={`${etichetta} ${formattaData(data)}: ${motivo}`} title={motivo} className="ml-auto h-[1.6rem] w-[3.1rem] rounded border border-dashed border-gray-300 bg-gray-100" />
  );

  return (
    <div className={caricamento ? 'opacity-70 transition-opacity' : ''}>
      {/* 1. Mese e azioni */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* «Mese prima» si ferma a gennaio 2020; clic sul mese = calendario dei mesi (SceltaMese.tsx) */}
        <Pulsante variante="leggero" aria-label="Mese prima" disabled={inModifica || m.mese <= MESE_MINIMO} onClick={() => vai(-1)}>
          <Icona nome="sinistra" dimensione={16} />
        </Pulsante>
        <SceltaMese
          mese={m.mese}
          oggiMese={oggiMese}
          disabled={inModifica}
          onChange={(nuovo) => {
            setMessaggio(null);
            setMese(nuovo);
          }}
        />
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
      <ConvalidaHr conferma={daConvalidare?.conferma ?? null} chi={`${dati.dipendente.cognome} ${dati.dipendente.nome}`} onConferma={convalidaEInvia} onAnnulla={() => setDaConvalidare(null)} />
      {m.origine === 'storico' && m.minutiCopilota > 0 && (
        <Avviso tipo="attenzione" className="mb-3">
          In questo mese ci sono anche {formattaOre(m.minutiCopilota)} ore registrate in Copilota che il timesheet non conta, perché il mese è inserito a mano. Togli il
          mese a mano per usarle.
        </Avviso>
      )}
      {mv.totali.importiIncompleti && (
        <Avviso tipo="attenzione" className="mb-3">
          Alcune righe con ore non hanno né tariffa né costo orario lordo per {meseLeggibile(m.mese)}: i loro importi mancano dai totali. Aggiungi una tariffa
          qui sotto o la paga oraria nella scheda.
        </Avviso>
      )}

      {/* 2. Indicatori del mese (dal vivo: seguono le ore scritte e non ancora salvate) */}
      <Indicatori m={mv} />

      {/* 3. Griglia delle ore */}
      <h3 className="mb-1 mt-4 text-sm font-semibold text-testo-forte">Ore del mese</h3>
      <p className="mb-2 text-xs text-gray-500">
        {!modificabile
          ? 'Il mese è chiuso: per correggerlo va riaperto (Esporta → Estratti mensili).'
          : celleProgetti
            ? 'Riga PRES: le ore giornaliere da contratto (la ripartizione da lunedì a venerdì della scheda, es. 30 ore = 5+5+6+7+7; con 40 ore 8 al giorno) meno ferie, permessi e malattia, cioè il massimo da mettere sui progetti quel giorno. Le ore di ogni progetto si scrivono nella sua riga (8, 7,5 o 7:30; si può incollare una riga copiata da Excel): oltre il massimo non si va, sabati, domeniche e festivi sono bloccati. Nella riga Ferie e permessi: le ore da contratto del giorno = un giorno di ferie, meno = un permesso di quelle ore, vuota = niente (anche nei giorni futuri del mese). Mentre scrivi si aggiornano quadratura, importi e pagamento del mese; salvate, le ore entrano nel calendario del dipendente dalle 08:00, con le regole di Copilota, e ferie e permessi diventano assenze approvate (pagina Assenze). A mese in ordine la quadratura fa 0.'
            : bozzaStorico
              ? 'Scrivi le ore di progetti e assenze nei giorni lavorativi (sabati, domeniche e festivi sono bloccati): insieme non superano le ore giornaliere da contratto. Importi e pagamento del mese si aggiornano mentre scrivi.'
              : 'Riga PRES: le ore giornaliere da contratto meno ferie, permessi e malattia. Quadratura = PRES − ore sui progetti: a mese in ordine fa 0.'}
        {modificabile && m.orario == null && ' Il contratto non ha ore settimanali: niente ore da contratto né massimo del giorno (si scrivono in Modifica anagrafica).'}
      </p>
      <div className="scheda overflow-x-auto">
        <table className="cifre w-full border-collapse text-[0.78rem]">
          <IntestazioneGiorni m={m} ultime={['Totale', 'Importo']} />
          <tbody>
            {/* PRES: ore da contratto del giorno meno le assenze, di sola lettura (12/12/2026 sera) */}
            <tr className="border-b border-gray-100">
              <Voce codice="PRES" testo="Ore giornaliere da contratto (meno assenze)" />
              {/* ore da contratto lunedì → venerdì: «8/g» se tutti i giorni sono uguali, altrimenti «5+5+6+7+7» (14/12/2026) */}
              <td className="whitespace-nowrap px-2 text-right text-[0.7rem] text-gray-500" title="Ore da contratto da lunedì a venerdì (ripartizione della scheda del dipendente)">
                {m.orario ? (m.orario.every((x) => x === m.orario![0]) ? `${formattaOre(m.orario[0])}/g` : m.orario.map((x) => formattaOre(x).replace(/:00$/, '')).join('+')) : ''}
              </td>
              {m.giorni.map((g) => (
                <td key={g.data} className={`px-1 py-1 text-right text-gray-600 ${g.lavorativo ? '' : 'bg-gray-50'}`}>
                  {ore(mv.presenze[g.data])}
                </td>
              ))}
              <td className="px-2 text-right font-medium">{ore(mv.totali.presenze)}</td>
              <td />
            </tr>
            {bozzaStorico
              ? bozzaStorico
                  .filter((r) => r.voce === 'PROGETTO')
                  .map((r) => (
                    <RigaModulo key={r.chiave} r={r} viva={righeBozza?.find((x) => x.chiave === `S${r.chiave}`)} indice={bozzaStorico.indexOf(r)} m={m} progetti={dati.progetti} errori={errori} cella={cella} onCambia={cambiaRiga} onTogli={() => setBozzaStorico(bozzaStorico.filter((x) => x.chiave !== r.chiave))} />
                  ))
              : mv.progetti.map((r) =>
                  celleProgetti && r.progettoId != null ? (
                    <RigaLettura
                      key={r.chiave}
                      r={r}
                      m={m}
                      cellaScrivibile={(d) =>
                        !giornoScrivibile(d)
                          ? null
                          : giornoDiFerie(d) && minutiProgetto(r, d) === 0
                            ? cellaFerma(d, r.codice, TESTO_GIORNO_FERIE)
                            : // malattia o infortunio scritti o approvati: la cella vuota del progetto si ferma subito,
                              // come per le ferie intere (quella che ha già ore resta, in rosso, per poterla svuotare)
                              minutiSanitari(d) > 0 && minutiProgetto(r, d) === 0
                              ? cellaFerma(d, r.codice, TESTO_GIORNO_SANITARIO)
                              : cella(`P${r.progettoId}`, d, valoreOre(r, d), r.codice, errori[`P${r.progettoId}.${d}`])
                      }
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
            <RigaTotale codice="TOT-PRJ" testo="Totale ore su progetti" m={m} valore={(d) => ore(mv.perGiorno[d]?.progetti)} totale={ore(mv.totali.progetti)} importo={euro(mv.totali.importoProgetti)} />
            <tr className="border-b border-gray-200">
              <Voce codice="SUBTOT" testo="Quadratura (PRES − progetti)" forte />
              <td />
              {m.giorni.map((g) => {
                const t = mv.perGiorno[g.data];
                const vuoto = !t?.presenze && !t?.progetti;
                const q = t?.quadratura ?? 0;
                return (
                  <td key={g.data} className={`px-1 py-1 text-right ${vuoto ? '' : classeQuadratura(q)}`} title={q > 0 ? 'Ore da contratto non ancora su un progetto' : q < 0 ? 'Più ore sui progetti che ore da contratto' : undefined}>
                    {vuoto ? '' : formattaOre(q)}
                  </td>
                );
              })}
              <td className={`px-2 text-right font-semibold ${classeQuadratura(mv.totali.quadratura)}`}>{formattaOre(mv.totali.quadratura)}</td>
              <td />
            </tr>
            {bozzaStorico
              ? bozzaStorico
                  .filter((r) => r.voce !== 'PROGETTO')
                  .map((r) => <RigaModulo key={r.chiave} r={r} viva={righeBozza?.find((x) => x.chiave === `S${r.chiave}`)} indice={bozzaStorico.indexOf(r)} m={m} progetti={dati.progetti} errori={errori} cella={cella} onCambia={cambiaRiga} />)
              : mv.assenze.map((r) =>
                  // Ferie e permessi scrivibili nei mesi gestiti da Copilota (12/12/2026 sera)
                  celleProgetti && r.voce === 'FERIE_PERMESSI' ? (
                    <RigaLettura
                      key={r.chiave}
                      r={r}
                      m={m}
                      cellaScrivibile={(d) =>
                        !giornoLavorativo(d)
                          ? null
                          : (giornoPieno(d) || minutiSanitari(d) > 0) && minutiFerie(d) === 0
                            ? cellaFerma(d, 'Ferie e permessi', minutiSanitari(d) > 0 ? TESTO_GIORNO_SANITARIO : TESTO_GIORNO_PIENO)
                            : cella('F', d, valoreAssenza('FERIE_PERMESSI', d), 'Ferie e permessi', errori[`F.${d}`])
                      }
                    />
                  ) : celleSanitarie && voceSanitaria(r.voce) ? (
                    // malattia e infortunio (12/12/2026 sera): giornata intera, password di HR al salvataggio
                    <RigaLettura
                      key={r.chiave}
                      r={r}
                      m={m}
                      cellaScrivibile={(d) => {
                        if (!giornoLavorativo(d)) return null;
                        const voce = r.voce as VoceAssenza;
                        const nome = RIGHE_ASSENZA[voce].descrizione;
                        if (minutiAssenza(voce, d) === 0 && altroNelGiorno(voce, d) > 0) return cellaFerma(d, nome, TESTO_GIORNO_OCCUPATO);
                        const chiave = chiaveCellaAssenza(voce, d);
                        return cella(PREFISSI_ASSENZA[voce], d, valoreAssenza(voce, d), nome, errori[chiave]);
                      }}
                    />
                  ) : (
                    <RigaLettura key={r.chiave} r={r} m={m} />
                  ),
                )}
            <RigaTotale codice="TOTALE" testo="Totale giornata (progetti + assenze)" m={m} valore={(d) => ore(mv.perGiorno[d]?.generale)} totale={ore(mv.totali.generale)} importo={euro(mv.totali.importoTotale)} />
          </tbody>
        </table>
      </div>

      {/* Azioni sulla griglia */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {oreModificate && !bozzaStorico && (
          <>
            <Pulsante variante="primario" disabled={invio} onClick={salvaOre}>
              {invio ? 'Salvataggio…' : 'Salva le ore'}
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
            <Pulsante
              variante="leggero"
              onClick={() => {
                setBozzaStorico(null);
                setErrori({});
                setMessaggio(null);
              }}
            >
              Annulla
            </Pulsante>
          </>
        ) : (
          <>
            {puoInserireAMano && !oreModificate && (
              <Pulsante onClick={iniziaStorico}>
                <Icona nome="modifica" dimensione={15} /> Inserisci questo mese a mano
              </Pulsante>
            )}
            {m.origine === 'storico' && modificabile && (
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
        {puoInserireAMano && !bozzaStorico && !oreModificate && (
          <span className="text-xs text-gray-500">Per costruire lo storico: righe di progetti e assenze scritte da te, al posto delle ore di Copilota (qui non ce ne sono).</span>
        )}
      </div>

      {/* 4. Importi del giorno: dal vivo (12/12/2026 sera, «si deve aggiornare in automatico all'inserimento delle ore») */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Pagamento del mese, giorno per giorno (€)</h3>
      {inModifica && <p className="mb-2 text-xs text-gray-500">Con le ore scritte e non ancora salvate.</p>}
      <div className="scheda overflow-x-auto">
        <table className="cifre w-full border-collapse text-[0.74rem]">
          {/* 14/12/2026 («dammi il tot in valore assoluto e %», risposte 1a 2a): accanto al pagamento della riga in €,
              la sua % sul totale del mese, con un decimale (quotaDelMese, come la riga % dei giorni). */}
          <IntestazioneGiorni m={m} ultime={['Ore', 'Pagamento', '% sul mese']} />
          <tbody>
            {[...mv.progetti, ...mv.assenze].map((r, i) => (
              <Fragment key={r.chiave}>
                {i === mv.progetti.length && (
                  <RigaTotale
                    codice="SUBTOT"
                    testo="Subtotale compensi su progetti"
                    m={m}
                    valore={(d) => euroBreve(mv.progetti.reduce((s, x) => s + ((x.minuti[d] ?? 0) * (x.tariffaCent ?? 0)) / 60, 0))}
                    totale={ore(mv.totali.progetti)}
                    importo={euro(mv.totali.importoProgetti)}
                    quota={percentoBreve(quotaDelMese(mv.totali.importoProgetti, mv.totali.importoTotale))}
                  />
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
                  <td className="whitespace-nowrap px-2 text-right">{percentoBreve(quotaDelMese(r.importoCent ?? 0, mv.totali.importoTotale))}</td>
                </tr>
              </Fragment>
            ))}
            <RigaTotale
              codice="TOTALE"
              testo="Totale pagamento maturato"
              m={m}
              valore={(d) => euroBreve(mv.perGiorno[d]?.importo ?? 0)}
              totale={ore(mv.totali.generale)}
              importo={euro(mv.totali.importoTotale)}
              quota={percentoBreve(quotaDelMese(mv.totali.importoTotale, mv.totali.importoTotale))}
            />
            {/* 14/12/2026: quota di ogni giorno sul totale del mese (comune/timesheet.ts#quotaDelMese). Usa `mv`, quindi
                si aggiorna anche mentre si scrivono le ore; in fondo 100% nella colonna «% sul mese» se il mese ha importi. */}
            <RigaTotale
              codice="%"
              testo="% sul totale del mese"
              m={m}
              valore={(d) => percentoBreve(quotaDelMese(mv.perGiorno[d]?.importo ?? 0, mv.totali.importoTotale))}
              totale=""
              importo=""
              quota={percentoBreve(quotaDelMese(mv.totali.importoTotale, mv.totali.importoTotale))}
            />
            <RigaTotale codice="PROG." testo="Progressivo cumulato" m={m} valore={(d) => euroBreve(mv.perGiorno[d]?.progressivo ?? 0)} totale="" importo={euro(mv.totali.importoTotale)} quota="" />
          </tbody>
        </table>
      </div>

      {/* 5. Peso dei progetti */}
      <PesoProgetti m={mv} />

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
      <RiepilogoPerAnno dipendenteId={dipendenteId} r={dati.anni} attivo={m.mese.slice(0, 4)} />

      {/* 7. Tariffe */}
      <h3 className="mb-1 mt-5 text-sm font-semibold text-testo-forte">Tariffe per progetto</h3>
      <TariffeProgetto dipendenteId={dipendenteId} tariffe={dati.tariffe} progetti={dati.progetti} oggi={dati.oggi} onSalvate={ricarica} />
    </div>
  );
}

// ── Pezzi della griglia ─────────────────────────────────────────────────────────────────

/**
 * Intestazione con codice, voce, tariffa, un giorno per colonna (festivi in arancio) e le colonne finali: due (ore e
 * importo), o tre nel pagamento del mese (14/12/2026, «% sul mese» di ogni riga).
 */
function IntestazioneGiorni({ m, ultime }: { m: TimesheetMese; ultime: [string, string] | [string, string, string] }) {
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
        {ultime[2] != null && (
          <th scope="col" className="whitespace-nowrap border-b border-gray-200 px-2 py-1.5 text-right font-semibold" title="Quanto pesa la riga sul totale pagamento del mese">
            {ultime[2]}
          </th>
        )}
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
 * Di sola lettura, oppure (12/12/2026 sera, righe dei progetti e «Ferie e permessi» nei mesi gestiti da Copilota) con le celle dei giorni
 * scrivibili: `cellaScrivibile` dà il campo di un giorno, o null se quel giorno non si scrive (futuro, o bloccato:
 * fine settimana, festivo, fuori rapporto, in grigio). `r` è la riga del mese dal vivo: totale e importo seguono le
 * ore scritte e non ancora salvate.
 */
function RigaLettura({ r, m, cellaScrivibile }: { r: RigaMese; m: TimesheetMese; cellaScrivibile?: (data: string) => ReactNode | null }) {
  const origine = r.origineTariffa === 'progetto' ? 'tariffa del progetto' : r.origineTariffa === 'paga' ? 'costo orario lordo del mese' : r.origineTariffa === 'riga' ? 'scritta sulla riga' : 'nessuna tariffa né paga';
  return (
    <tr className="border-b border-gray-100">
      <Voce codice={r.codice} testo={r.descrizione} />
      <td className={`px-2 text-right ${r.origineTariffa === 'paga' ? 'italic text-gray-500' : 'text-gray-600'}`} title={origine}>
        {r.tariffaCent != null ? euroDaCentesimi(r.tariffaCent) : '—'}
      </td>
      {m.giorni.map((g) => {
        const campo = cellaScrivibile?.(g.data) ?? null;
        // in una riga da scrivere le celle dei giorni non lavorativi si vedono bloccate
        const bloccata = cellaScrivibile ? motivoBlocco(g) : null;
        return (
          <td key={g.data} className={campo ? 'px-0.5 py-0.5 text-right' : `px-1 py-1 text-right ${bloccata ? 'bg-gray-100 text-gray-500' : ''}`} title={bloccata ?? undefined}>
            {campo ?? ore(r.minuti[g.data])}
          </td>
        );
      })}
      <td className="px-2 text-right font-medium">{ore(r.totaleMinuti)}</td>
      <td className="whitespace-nowrap px-2 text-right">{euro(r.importoCent)}</td>
    </tr>
  );
}

/** Riga di totale (grassetto, sfondo chiaro); `quota` = cella della colonna «% sul mese», solo dove la tabella ce l'ha. */
function RigaTotale({ codice, testo, m, valore, totale, importo, quota }: { codice: string; testo: string; m: TimesheetMese; valore: (d: string) => string; totale: string; importo: string; quota?: string }) {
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

/**
 * Riga del mese inserito a mano: progetto (di Copilota o scritto), tariffa facoltativa, ore per giorno. Le celle dei
 * giorni non lavorativi (festivi, sabati, domeniche, fuori rapporto) sono bloccate e mostrano solo l'eventuale valore
 * già salvato; `viva` è la stessa riga calcolata (minuti, tariffa che vale, importo) per totale e importo dal vivo.
 */
function RigaModulo({
  r,
  viva,
  indice,
  m,
  progetti,
  errori,
  cella,
  onCambia,
  onTogli,
}: {
  r: RigaBozza;
  viva?: RigaMese;
  indice: number;
  m: TimesheetMese;
  progetti: ProgettoScelta[];
  errori: Record<string, string>;
  cella: (riga: string, data: string, valore: string, etichetta: string, errore?: string) => ReactNode;
  onCambia: (chiave: number, campi: Partial<RigaBozza>) => void;
  onTogli?: () => void;
}) {
  const p = r.progettoId != null ? progetti.find((x) => x.id === r.progettoId) : undefined;
  const nome = r.voce === 'FERIE_PERMESSI' ? 'Ferie e permessi' : r.voce !== 'PROGETTO' ? RIGHE_ASSENZA[r.voce].descrizione : p ? `${p.codice} ${p.nome}` : r.descrizione || 'Progetto';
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
            <span className="block text-[0.62rem] uppercase tracking-wide text-gray-500">{r.voce === 'PROGETTO' ? p?.codice : RIGHE_ASSENZA[r.voce].codice}</span>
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
          title="Vuota = tariffa del progetto nel mese o costo orario lordo del mese"
          className={`w-[4.2rem] rounded border px-1 py-0.5 text-right text-[0.78rem] ${err('tariffaCent') ? 'border-errore' : 'border-gray-200'}`}
          value={r.tariffa}
          onChange={(e) => onCambia(r.chiave, { tariffa: e.target.value })}
        />
      </td>
      {m.giorni.map((g) => {
        const bloccata = motivoBlocco(g);
        return bloccata ? (
          <td key={g.data} className="bg-gray-100 px-1 py-1 text-right text-gray-500" title={bloccata}>
            {r.ore[g.data] ?? ''}
          </td>
        ) : (
          <td key={g.data} className="px-0.5 py-0.5 text-right">
            {cella(`S${r.chiave}`, g.data, r.ore[g.data] ?? '', nome, err(`minuti.${g.data}`))}
          </td>
        );
      })}
      <td className="px-2 text-right font-medium">{ore(viva?.totaleMinuti)}</td>
      <td className="whitespace-nowrap px-2 text-right" title={viva?.origineTariffa === 'paga' ? 'Al costo orario lordo del mese' : undefined}>
        {euro(viva?.importoCent)}
      </td>
    </tr>
  );
}

// ── Indicatori e riepiloghi ─────────────────────────────────────────────────────────────

/** Indicatori chiave del mese (foglio «Riepilogo sintetico»); `m` è il mese dal vivo, con le ore non ancora salvate. */
function Indicatori({ m }: { m: TimesheetMese }) {
  const t = m.totali;
  const voci: [string, string, string?][] = [
    // riga PRES: ore da contratto meno assenze (12/12/2026 sera)
    ['Ore da contratto', `${formattaOre(t.presenze)} h`],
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
 * Riepilogo per anno con il selettore degli anni (14/12/2026): il server manda tutti gli anni dal 2020 (a 0 quelli
 * senza dati), qui si vedono solo quelli accesi; totale e progressivo si rifanno su quelli (scegliPeriodi).
 * Componente a parte perché gli hook della scelta non stiano dopo i ritorni anticipati di TimesheetDipendente.
 */
function RiepilogoPerAnno({ dipendenteId, r, attivo }: { dipendenteId: number; r: RiepilogoPeriodi; attivo: string }) {
  const anni = useMemo(() => r.periodi.map((p) => p.periodo), [r]);
  const conDati = useMemo(() => r.periodi.filter((p) => p.conDati).map((p) => p.periodo), [r]);
  const scelta = useAnniScelti(`dipendente.${dipendenteId}`, anni, conDati);
  // scelta.visti è un array nuovo a ogni giro: la memo dipende dal suo testo («2024,2026»), che cambia solo con la scelta
  const chiaveVisti = scelta.visti.join(',');
  const visibile = useMemo(() => scegliPeriodi(r, chiaveVisti.split(',')), [r, chiaveVisti]);
  return (
    <>
      <SceltaAnni anni={anni} conDati={conDati} scelta={scelta} />
      {visibile.periodi.length ? (
        <TabellaPeriodi r={visibile} etichetta={(p) => p.periodo} attivo={attivo} finali="totale" tariffaAttuale />
      ) : (
        <p className="scheda px-3 py-2 text-sm text-gray-500">Nessun anno scelto: accendine almeno uno qui sopra.</p>
      )}
    </>
  );
}

/**
 * Matrice per periodo (mesi di un anno o anni): importi per voce, subtotale progetti, assenze, totale, progressivo,
 * poi le ore (PRES da contratto, progetti, quadratura, assenze) e il costo medio orario dei progetti.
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
          {/* 14/12/2026, richiesta «sui mesi che non abbiamo a sistema nel riepilogo annuale deve segnare 0»: un periodo
              senza dati (o un costo medio senza ore) mostra 0, non la cella vuota. */}
          {formato(v ?? 0)}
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
          {riga('PRES', 'PRES', 'Ore da contratto (meno assenze)', r.periodi.map((p) => p.presenze), finaliOre(r.totale.presenze, r.media.presenze), formattaOre)}
          {riga('TOT-PRJ', 'TOT-PRJ', 'Ore su progetti', r.periodi.map((p) => p.progetti), finaliOre(r.totale.progetti, r.media.progetti), formattaOre)}
          {riga('QUAD', 'SUBTOT', 'Quadratura (PRES − progetti)', r.periodi.map((p) => p.quadratura), finaliOre(r.totale.quadratura, r.media.quadratura), formattaOre)}
          {riga('ASS', 'ASS', 'Ore assenze', r.periodi.map((p) => p.assenze), finaliOre(r.totale.assenze, r.media.assenze), formattaOre)}
          {riga('MEDIO', '€/h', 'Costo medio orario progetti', r.periodi.map((p) => p.costoMedioOrarioCent), [e(r.totale.costoMedioOrarioCent ?? 0), ''], e)}
        </tbody>
      </table>
    </div>
  );
}
