// "><(((º> sabusabu <º)))><"
/**
 * Excel dei riepiloghi personalizzabili (03/12/2026): un file su cui si lavora e che si ricarica.
 *
 * Il cuore è il foglio «Dati»: una riga per fascia oraria, con l'«ID Copilota» della fascia, una colonna
 * «Elimina» e una «Versione» nascosta. È l'unico foglio che Copilota rilegge (Importa → stesso file): una
 * riga senza ID è un'ora nuova, una con ID e valori cambiati è una correzione, una con X in «Elimina» si
 * cancella (servizi/import-ore.ts). Tutto il resto del file sono formule su «Dati»:
 * - «Calendario»: dipendenti (o dipendenti e progetti) × giorni da lunedì a venerdì, con le assenze;
 * - «Per dipendente» e «Per progetto»: ore, colonne per settimana o mese, assenze, costi, dettaglio;
 * - «Dipendenti × progetti»: l'incrocio con i totali.
 * Cambiando un orario, un progetto o mettendo una X in «Dati», le viste si aggiornano subito in Excel.
 * Le formule guardano le colonne intere di «Dati» (Dati!$G:$G), così valgono anche le righe aggiunte in
 * fondo; ogni formula porta il risultato già calcolato (vedi excel-formule.ts).
 *
 * Libero in Excel: si possono aggiungere fogli e colonne (anche in «Dati»: Copilota riconosce le sue
 * colonne dal nome e ignora le altre), cambiare formati e ordinare le righe.
 */
import ExcelJS from 'exceljs';
import { formattaData } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import {
  dipendentiDelProgetto, ETICHETTE_STATO_PROGETTO_OUTPUT, ETICHETTE_VISTE, gruppiDipendenti, gruppiProgetti, progettiDelDipendente, SIGLE_ASSENZA,
  type ConfigOutput, type Gruppo, type RigaDipendente, type RigaProgetto,
} from '../../comune/riepiloghi-output';
import { stileIntestazione } from './excel';
import {
  conFormula, dataExcel, dataFormula, durataExcel, FORMATO_DATA, FORMATO_EURO_SENZA_ZERO, FORMATO_ORA, FORMATO_ORE, nuovoLibro, orarioExcel,
  pagheDelLibro, testoFormula,
} from './excel-formule';
import type { DatiRiepilogoCompleti } from './riepiloghi';

export const NOME_FOGLIO_DATI = 'Dati';
/** Intestazioni del foglio «Dati» che Copilota rilegge (servizi/import-ore.ts le riconosce dal nome). */
export const COLONNA_ID = 'ID Copilota';
export const COLONNA_ELIMINA = 'Elimina';
export const COLONNA_VERSIONE = 'Versione';

/** Ore con lo zero nascosto: i giorni senza ore restano vuoti a vista. */
const FORMATO_ORE_SENZA_ZERO = '[h]:mm;;""';
const FORMATO_GIORNO = 'ddd dd/mm';
/** Righe vuote in fondo a «Dati» con le formule già pronte, per le ore aggiunte a mano. */
const RIGHE_LIBERE = 300;

const BLU = 'FF0C4577';
const GRIGIO_TESTO = 'FF6B7280';
const SFONDO_GRUPPO = 'FFE8F1F8';
const SFONDO_FESTIVO = 'FFE5E7EB';
const SFONDO_ASSENZA: Record<string, string> = { FERIE: 'FFDBEAFE', MALATTIA: 'FFFDE2E1', INFORTUNIO: 'FFEFE6F7', PERMESSO: 'FFFEF3C7' };

const riempi = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const bordoTotale: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, bottom: { style: 'double' } };

/** Riferimenti alle colonne di «Dati» (lettere fissate quando si crea il foglio). */
type ColonneDati = { id: string; matricola: string; data: string; ore: string; codice: string; elimina: string; lordo?: string; netto?: string };

type CriteriDati = { matricola?: string; codice?: string; giorno?: string; dal?: string; al?: string };

/** Pezzi di formula SOMMA.PIÙ.SE sul foglio «Dati». */
function formuleDati(c: ColonneDati, da: string, a: string) {
  const col = (lettera: string) => `${NOME_FOGLIO_DATI}!$${lettera}:$${lettera}`;
  const periodo = (dal: string, al: string) => `,${col(c.data)},">="&${dataFormula(dal)},${col(c.data)},"<="&${dataFormula(al)}`;
  /**
   * SUMIFS della colonna (lettera di «Dati»: ore o costo) con le righe non eliminate e i criteri dati:
   * matricola e progetto (riferimenti di cella), giorno (riferimento di cella) oppure periodo (dal–al,
   * di default quello del file).
   */
  const somma = (colonna: string, criteri: CriteriDati) => {
    let f = `SUMIFS(${col(colonna)},${col(c.elimina)},"<>X"`;
    if (criteri.matricola) f += `,${col(c.matricola)},${criteri.matricola}`;
    if (criteri.codice) f += `,${col(c.codice)},${criteri.codice}`;
    if (criteri.giorno) f += `,${col(c.data)},${criteri.giorno}`;
    else f += periodo(criteri.dal ?? da, criteri.al ?? a);
    return `${f})`;
  };
  return { somma, ore: (criteri: CriteriDati) => somma(c.ore, criteri) };
}

/** Intestazione del foglio: titolo, periodo e una riga di spiegazione. Restituisce la riga dopo. */
function testata(foglio: ExcelJS.Worksheet, titolo: string, dati: DatiRiepilogoCompleti, nota: string) {
  foglio.addRow([titolo]).font = { bold: true, size: 14, color: { argb: BLU } };
  foglio.addRow([`Periodo dal ${formattaData(dati.da)} al ${formattaData(dati.a)}`]).font = { bold: true };
  foglio.addRow([nota]).font = { italic: true, size: 9, color: { argb: GRIGIO_TESTO } };
  foglio.addRow([]);
}

function rigaGruppo(foglio: ExcelJS.Worksheet, titolo: string, colonne: number) {
  const riga = foglio.addRow([titolo]);
  riga.font = { bold: true, color: { argb: BLU } };
  for (let c = 1; c <= colonne; c++) riga.getCell(c).fill = riempi(SFONDO_GRUPPO);
  return riga;
}


export function creaExcelRiepiloghi(dati: DatiRiepilogoCompleti, config: ConfigOutput): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const { base } = dati;
  const conCosti = config.colonne.costi || config.colonne.costiNetti;
  const paghe = pagheDelLibro(base.dipendenti);

  // I fogli delle viste si creano per primi (sono le prime schede del file), «Dati» subito dopo; le
  // formule delle viste conoscono già le lettere delle colonne di «Dati», fissate qui.
  const colonneDati: { chiave: keyof ColonneDati | 'dipendente' | 'dalle' | 'alle' | 'progetto' | 'note' | 'versione'; titolo: string; larghezza: number }[] = [
    { chiave: 'id', titolo: COLONNA_ID, larghezza: 11 },
    { chiave: 'matricola', titolo: 'Matricola', larghezza: 12 },
    { chiave: 'dipendente', titolo: 'Dipendente', larghezza: 26 },
    { chiave: 'data', titolo: 'Data', larghezza: 12 },
    { chiave: 'dalle', titolo: 'Dalle', larghezza: 8 },
    { chiave: 'alle', titolo: 'Alle', larghezza: 8 },
    { chiave: 'ore', titolo: 'Ore', larghezza: 8 },
    { chiave: 'codice', titolo: 'Codice progetto', larghezza: 15 },
    { chiave: 'progetto', titolo: 'Nome progetto', larghezza: 28 },
    ...(config.colonne.note ? [{ chiave: 'note' as const, titolo: 'Note', larghezza: 32 }] : []),
    { chiave: 'elimina', titolo: COLONNA_ELIMINA, larghezza: 9 },
    ...(config.colonne.costi ? [{ chiave: 'lordo' as const, titolo: 'Costo lordo', larghezza: 13 }] : []),
    ...(config.colonne.costiNetti ? [{ chiave: 'netto' as const, titolo: 'Costo netto', larghezza: 13 }] : []),
    { chiave: 'versione', titolo: COLONNA_VERSIONE, larghezza: 22 },
  ];
  const lettera = (chiave: string) => {
    const i = colonneDati.findIndex((c) => c.chiave === chiave);
    return i < 0 ? '' : String.fromCharCode(65 + i); // al massimo 14 colonne: A–N
  };
  const cd: ColonneDati = {
    id: lettera('id'), matricola: lettera('matricola'), data: lettera('data'), ore: lettera('ore'), codice: lettera('codice'), elimina: lettera('elimina'),
    lordo: lettera('lordo') || undefined, netto: lettera('netto') || undefined,
  };
  const fd = formuleDati(cd, dati.da, dati.a);

  const gruppiD = gruppiDipendenti(dati, config);
  const gruppiP = gruppiProgetti(dati, config);
  const progettiOrdinati = gruppiP.flatMap((g) => g.righe);

  for (const vista of config.viste) {
    if (vista === 'calendario') foglioCalendario(libro, dati, config, gruppiD, fd);
    if (vista === 'perDipendente') foglioPerDipendente(libro, dati, config, gruppiD, fd, cd);
    if (vista === 'perProgetto') foglioPerProgetto(libro, dati, config, gruppiP, fd, cd);
    if (vista === 'incrocio') foglioIncrocio(libro, dati, gruppiD, progettiOrdinati, fd, cd);
  }

  // ── «Dati» ──
  const foglio = libro.addWorksheet(NOME_FOGLIO_DATI, { views: [{ state: 'frozen', ySplit: 1 }] });
  foglio.columns = colonneDati.map((c) => ({ header: c.titolo, key: c.chiave, width: c.larghezza }));
  stileIntestazione(foglio.getRow(1));
  foglio.getColumn('versione').hidden = true;
  foglio.getColumn('id').font = { color: { argb: GRIGIO_TESTO } };
  foglio.getCell(`${cd.id}1`).note = 'Lascia vuoto per le ore nuove. Non cambiarlo sulle righe esistenti: serve a Copilota per riconoscere la fascia.';
  foglio.getCell(`${cd.elimina}1`).note = 'Scrivi X per cancellare la fascia quando ricarichi il file in Copilota (Importa).';
  const dipPerId = new Map(base.dipendenti.map((d) => [d.id, d]));
  const scriviFormule = (riga: ExcelJS.Row, minuti: number | null, costo?: { lordo: number; netto: number }) => {
    const n = riga.number;
    const dalle = `${lettera('dalle')}${n}`;
    const alle = `${lettera('alle')}${n}`;
    conFormula(riga.getCell('ore'), `IF(AND(ISNUMBER(${dalle}),ISNUMBER(${alle})),${alle}-${dalle},"")`, minuti == null ? '' : durataExcel(minuti), FORMATO_ORE);
    const ore = `${cd.ore}${n}`;
    if (cd.lordo) conFormula(riga.getCell('lordo'), `IF(${ore}="","",${ore}*24*${paghe.formula('lorda', `$${cd.matricola}${n}`, `$${cd.data}${n}`)})`, costo ? costo.lordo : '', FORMATO_EURO_SENZA_ZERO);
    if (cd.netto) conFormula(riga.getCell('netto'), `IF(${ore}="","",${ore}*24*${paghe.formula('netta', `$${cd.matricola}${n}`, `$${cd.data}${n}`)})`, costo ? costo.netto : '', FORMATO_EURO_SENZA_ZERO);
  };
  for (const f of dati.fasce) {
    const d = dipPerId.get(f.dipendenteId);
    const p = base.progetti.get(f.progettoId);
    if (!d || !p) continue;
    const riga = foglio.addRow({
      id: f.id, matricola: d.matricola, dipendente: `${d.cognome} ${d.nome}`, data: dataExcel(f.data), dalle: orarioExcel(f.oraInizio), alle: orarioExcel(f.oraFine),
      codice: p.codice, progetto: p.nome, ...(config.colonne.note ? { note: f.note ?? '' } : {}), elimina: '', versione: f.aggiornatoIl.toISOString(),
    });
    const ore = f.minuti / 60;
    scriviFormule(riga, f.minuti, {
      lordo: ore * paghe.risultato('lorda', d.matricola, f.data),
      netto: ore * paghe.risultato('netta', d.matricola, f.data),
    });
  }
  const primaLibera = foglio.rowCount + 1;
  for (let k = 0; k < RIGHE_LIBERE; k++) scriviFormule(foglio.getRow(primaLibera + k), null);
  const ultima = primaLibera + RIGHE_LIBERE - 1;
  for (let r = 2; r <= ultima; r++) {
    foglio.getCell(`${cd.data}${r}`).numFmt = FORMATO_DATA;
    foglio.getCell(`${lettera('dalle')}${r}`).numFmt = FORMATO_ORA;
    foglio.getCell(`${lettera('alle')}${r}`).numFmt = FORMATO_ORA;
    foglio.getCell(`${cd.matricola}${r}`).numFmt = '@';
    foglio.getCell(`${cd.matricola}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Elenchi!$A$2:$A$${Math.max(2, base.dipendenti.length + 1)}`] };
    foglio.getCell(`${cd.codice}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Elenchi!$D$2:$D$${Math.max(2, base.progetti.size + 1)}`] };
    foglio.getCell(`${cd.elimina}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"X"'] };
  }
  foglio.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: colonneDati.length - 1 } };

  // ── «Assenze» (solo lettura: si gestiscono in Copilota) ──
  if (config.colonne.assenze) {
    const fa = libro.addWorksheet('Assenze', { views: [{ state: 'frozen', ySplit: 1 }] });
    fa.columns = [{ width: 12 }, { width: 26 }, { width: 11 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 50 }];
    stileIntestazione(fa.addRow(['Matricola', 'Dipendente', 'Tipo', 'Dal', 'Al', 'Ore permesso', 'Nota']));
    const tipi: Record<string, string> = { FERIE: 'Ferie', MALATTIA: 'Malattia', INFORTUNIO: 'Infortunio', PERMESSO: 'Permesso' };
    for (const x of [...base.assenze].sort((p, q) => p.dataInizio.localeCompare(q.dataInizio))) {
      const d = dipPerId.get(x.dipendenteId);
      if (!d) continue;
      const riga = fa.addRow([d.matricola, `${d.cognome} ${d.nome}`, tipi[x.tipo], dataExcel(x.dataInizio), dataExcel(x.dataFine), x.tipo === 'PERMESSO' ? durataExcel(x.minutiPermesso ?? 0) : null, x.noteHr ?? '']);
      riga.getCell(4).numFmt = FORMATO_DATA;
      riga.getCell(5).numFmt = FORMATO_DATA;
      riga.getCell(6).numFmt = FORMATO_ORE;
    }
    fa.getCell('G1').note = 'Le assenze si gestiscono in Copilota (richiesta e approvazione): le modifiche fatte qui non vengono ricaricate.';
  }

  if (conCosti) paghe.scrivi(libro);

  // ── «Elenchi»: matricole e codici validi, per i menu a tendina di «Dati» ──
  const el = libro.addWorksheet('Elenchi');
  el.columns = [{ width: 12 }, { width: 28 }, { width: 3 }, { width: 15 }, { width: 34 }];
  stileIntestazione(el.addRow(['Matricola', 'Dipendente', '', 'Codice progetto', 'Progetto']));
  const progettiElenco = [...base.progetti.values()].sort((p, q) => p.codice.localeCompare(q.codice));
  for (let i = 0; i < Math.max(base.dipendenti.length, progettiElenco.length); i++) {
    const d = base.dipendenti[i];
    const p = progettiElenco[i];
    el.addRow([d?.matricola ?? null, d ? `${d.cognome} ${d.nome}` : null, null, p?.codice ?? null, p ? `${p.nome}${p.stato === 'CHIUSO' ? ' (chiuso)' : ''}` : null]);
  }

  // ── «Istruzioni» ──
  const ist = libro.addWorksheet('Istruzioni');
  ist.columns = [{ width: 26 }, { width: 100 }];
  ist.addRow(['Copilota — riepiloghi da modificare e ricaricare']).font = { bold: true, size: 14, color: { argb: BLU } };
  ist.addRow([`Periodo dal ${formattaData(dati.da)} al ${formattaData(dati.a)} · ${dati.totale.fasce} fasce · ${formattaOre(dati.totale.minuti)} ore`]);
  ist.addRow([]);
  const righe: [string, string][] = [
    ['Dove si modifica', `Solo nel foglio «${NOME_FOGLIO_DATI}»: una riga per fascia oraria. Le altre viste (${config.viste.map((v) => ETICHETTE_VISTE[v]).join(', ')}) sono formule e si aggiornano da sole.`],
    ['Correggere', 'Cambia data, orari, matricola, codice progetto o note sulla riga. Non toccare la colonna «ID Copilota».'],
    ['Aggiungere', `Scrivi una riga nuova in fondo con l'«ID Copilota» vuoto (le formule sono già pronte per ${RIGHE_LIBERE} righe). Matricola e codice progetto hanno il menu a tendina (foglio «Elenchi»).`],
    ['Cancellare', 'Scrivi X nella colonna «Elimina». Togliere la riga dal foglio NON la cancella in Copilota (viene solo ignorata).'],
    ['Ricaricare', 'In Copilota: Importa → scegli questo file. L\'anteprima mostra le ore nuove, quelle modificate e quelle da cancellare, con gli errori riga per riga; con anche un solo errore non si salva nulla.'],
    ['Modifiche nel frattempo', 'Se una fascia è stata cambiata in Copilota dopo che hai scaricato il file, la riga viene segnalata e non sovrascritta: riscarica il file.'],
    ['Regole', 'Valgono le stesse di Copilota: niente ore nel fine settimana, nei festivi, in ferie, malattia o infortunio, nei giorni futuri, nei mesi chiusi, su progetti a cui il dipendente non è assegnato; le fasce non si sovrappongono.'],
    ['Libertà', 'Puoi aggiungere fogli, colonne (anche in «Dati»), formule e formati: Copilota rilegge solo le sue colonne di «Dati», riconosciute dal nome.'],
    ['Sigle del calendario', 'FE ferie · MA malattia · IN infortunio · PE permesso (giallo, con le ore lavorate) · colonna grigia = festivo.'],
    ...(conCosti ? ([['Costi', 'Ore × paga oraria del mese, presa dal foglio «Paghe»: cambiando lì una paga i costi si ricalcolano.']] as [string, string][]) : []),
  ];
  for (const r of righe) {
    const riga = ist.addRow(r);
    riga.getCell(1).font = { bold: true };
    riga.alignment = { wrapText: true, vertical: 'top' };
  }
  return libro;
}

// ── Calendario ─────────────────────────────────────────────────────────────────────────────

function foglioCalendario(libro: ExcelJS.Workbook, dati: DatiRiepilogoCompleti, config: ConfigOutput, gruppi: Gruppo<RigaDipendente>[], fd: ReturnType<typeof formuleDati>) {
  const perProgetto = config.righeCalendario === 'dipendenteProgetto';
  const foglio = libro.addWorksheet(ETICHETTE_VISTE.calendario, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  testata(foglio, 'Calendario ore lavorate', dati, 'Ore da lunedì a venerdì (h:mm) · FE ferie · MA malattia · IN infortunio · PE permesso · grigio = festivo · si aggiorna dal foglio «Dati»');
  const fisse = perProgetto ? 3 : 2; // Matricola, Dipendente, (Progetto)
  const intest = foglio.addRow(['Matricola', 'Dipendente', ...(perProgetto ? ['Progetto'] : []), ...dati.giorni.map((g) => dataExcel(g)), 'Totale']);
  stileIntestazione(intest);
  intest.height = 30;
  dati.giorni.forEach((_, i) => {
    const c = intest.getCell(fisse + 1 + i);
    c.numFmt = FORMATO_GIORNO;
    c.alignment = { textRotation: 90, horizontal: 'center' };
  });
  intest.height = 52;
  foglio.views = [{ state: 'frozen', xSplit: fisse, ySplit: intest.number }];
  foglio.getColumn(1).width = 11;
  foglio.getColumn(2).width = 24;
  if (perProgetto) foglio.getColumn(3).width = 13;
  for (let i = 0; i < dati.giorni.length; i++) foglio.getColumn(fisse + 1 + i).width = 6;
  const colTotale = fisse + dati.giorni.length + 1;
  foglio.getColumn(colTotale).width = 9;
  const riga1Giorno = intest.number;
  const colonna = (n: number) => foglio.getColumn(n).letter;

  const scriviRiga = (d: RigaDipendente, p: RigaProgetto | null, conAssenze: boolean) => {
    const riga = foglio.addRow([d.matricola, perProgetto && p ? '' : d.nome, ...(perProgetto ? [p ? p.codice : ''] : [])]);
    if (perProgetto && p) {
      riga.getCell(2).value = `  ${p.nome}`;
      riga.getCell(2).font = { color: { argb: GRIGIO_TESTO } };
      riga.getCell(1).font = { color: { argb: GRIGIO_TESTO } };
    } else riga.font = { bold: perProgetto };
    const n = riga.number;
    const codice = p ? `$C${n}` : undefined;
    dati.giorni.forEach((g, i) => {
      const c = riga.getCell(fisse + 1 + i);
      const minuti = p ? (d.perProgettoGiorno[`${p.id}|${g}`] ?? 0) : (d.perGiorno[g] ?? 0);
      const somma = fd.ore({ matricola: `$A${n}`, codice, giorno: `${colonna(fisse + 1 + i)}$${riga1Giorno}` });
      const assenza = conAssenze ? d.assenzePerGiorno[g] : undefined;
      if (assenza && assenza.tipo !== 'PERMESSO') {
        conFormula(c, `IF(${somma}=0,${testoFormula(SIGLE_ASSENZA[assenza.tipo])},${somma})`, minuti ? durataExcel(minuti) : SIGLE_ASSENZA[assenza.tipo], FORMATO_ORE_SENZA_ZERO);
      } else conFormula(c, somma, durataExcel(minuti), FORMATO_ORE_SENZA_ZERO);
      c.alignment = { horizontal: 'center' };
      if (dati.festivita[g]) c.fill = riempi(SFONDO_FESTIVO);
      else if (assenza) c.fill = riempi(SFONDO_ASSENZA[assenza.tipo]);
      if (assenza?.tipo === 'PERMESSO') c.note = `Permesso ${formattaOre(assenza.minuti ?? 0)}`;
    });
    conFormula(riga.getCell(colTotale), fd.ore({ matricola: `$A${n}`, codice }), durataExcel(p ? (d.perProgetto[p.id] ?? 0) : d.minuti), FORMATO_ORE);
    riga.getCell(colTotale).font = { bold: true };
  };

  for (const g of gruppi) {
    if (g.titolo) rigaGruppo(foglio, g.titolo, colTotale);
    for (const d of g.righe) {
      scriviRiga(d, null, true);
      if (perProgetto) for (const p of progettiDelDipendente(d, dati.progetti, config)) scriviRiga(d, p, false);
    }
  }
  // Totali per giorno: direttamente da «Dati», così non contano due volte le righe per progetto.
  const tot = foglio.addRow(['', 'TOTALE GIORNO']);
  tot.font = { bold: true };
  dati.giorni.forEach((g, i) => {
    const minuti = dati.dipendenti.reduce((s, d) => s + (d.perGiorno[g] ?? 0), 0);
    const c = tot.getCell(fisse + 1 + i);
    conFormula(c, fd.ore({ giorno: `${colonna(fisse + 1 + i)}$${riga1Giorno}` }), durataExcel(minuti), FORMATO_ORE_SENZA_ZERO);
    c.border = bordoTotale;
    c.alignment = { horizontal: 'center' };
  });
  conFormula(tot.getCell(colTotale), fd.ore({}), durataExcel(dati.totale.minuti), FORMATO_ORE);
  tot.getCell(colTotale).border = bordoTotale;
}


// ── Per dipendente ─────────────────────────────────────────────────────────────────────────

type Colonna = { titolo: string; larghezza: number; formato?: string; scrivi: (cella: ExcelJS.Cell, n: number) => void; totale?: 'somma' | 'nessuno' };

/**
 * Tabella con gruppi, righe principali (tipo "R") e righe di dettaglio (tipo "D"): l'ultima colonna,
 * nascosta, dice il tipo; subtotali e totale sommano solo le righe "R" (SOMMA.SE sul tipo), così il
 * dettaglio non conta due volte.
 */
function tabellaConGruppi<T, S>(
  foglio: ExcelJS.Worksheet,
  colonne: (riga: T | null, sotto: S | null) => Colonna[],
  gruppi: Gruppo<T>[],
  dettaglio: (r: T) => S[],
  risultatiTotali: (righe: T[]) => (number | null)[],
) {
  const intestazioni = colonne(null, null);
  const nCol = intestazioni.length;
  const colTipo = nCol + 1;
  stileIntestazione(foglio.addRow(intestazioni.map((c) => c.titolo)));
  const intest = foglio.rowCount;
  foglio.views = [{ state: 'frozen', ySplit: intest, xSplit: 2 }];
  intestazioni.forEach((c, i) => (foglio.getColumn(i + 1).width = c.larghezza));
  foglio.getColumn(colTipo).hidden = true;
  const lettera = (n: number) => foglio.getColumn(n).letter;
  const lt = lettera(colTipo);

  const scrivi = (r: T, s: S | null) => {
    const riga = foglio.addRow([]);
    colonne(r, s).forEach((c, i) => {
      const cella = riga.getCell(i + 1);
      c.scrivi(cella, riga.number);
      if (c.formato) cella.numFmt = c.formato;
    });
    riga.getCell(colTipo).value = s ? 'D' : 'R';
    if (s) riga.font = { color: { argb: GRIGIO_TESTO } };
    return riga;
  };
  const subtotale = (titolo: string, da: number, a: number, righe: T[], finale: boolean) => {
    const riga = foglio.addRow([titolo]);
    riga.font = { bold: true, ...(finale ? { size: 12 } : {}) };
    const risultati = risultatiTotali(righe);
    intestazioni.forEach((c, i) => {
      if (i < 2 || c.totale === 'nessuno') return;
      const l = lettera(i + 1);
      conFormula(riga.getCell(i + 1), `SUMIFS(${l}${da}:${l}${a},${lt}${da}:${lt}${a},"R")`, risultati[i] ?? 0, c.formato);
      riga.getCell(i + 1).border = bordoTotale;
    });
  };

  const prima = foglio.rowCount + 1;
  const tutte: T[] = [];
  for (const g of gruppi) {
    if (g.titolo) rigaGruppo(foglio, g.titolo, nCol);
    const inizio = foglio.rowCount + 1;
    for (const r of g.righe) {
      scrivi(r, null);
      for (const s of dettaglio(r)) scrivi(r, s);
    }
    tutte.push(...g.righe);
    if (g.titolo) subtotale(`Totale ${g.titolo}`, inizio, foglio.rowCount, g.righe, false);
  }
  foglio.addRow([]);
  subtotale('TOTALE', prima, foglio.rowCount, tutte, true);
}

function foglioPerDipendente(
  libro: ExcelJS.Workbook, dati: DatiRiepilogoCompleti, config: ConfigOutput, gruppi: Gruppo<RigaDipendente>[], fd: ReturnType<typeof formuleDati>, cd: ColonneDati,
) {
  const foglio = libro.addWorksheet(ETICHETTE_VISTE.perDipendente, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  testata(foglio, 'Riepilogo per dipendente', dati, `Ore (h:mm) e costi dal foglio «Dati»${config.dettaglio ? '; in grigio i progetti di ogni dipendente' : ''}`);
  const colonne = (d: RigaDipendente | null, p: RigaProgetto | null): Colonna[] => {
    const mat = (n: number) => `$A${n}`;
    const cod = (n: number) => (p ? `$C${n}` : undefined);
    return [
      { titolo: 'Matricola', larghezza: 11, scrivi: (c) => (c.value = d?.matricola ?? null) },
      { titolo: 'Dipendente', larghezza: 26, scrivi: (c) => (c.value = p ? `  ${p.nome}` : (d?.nome ?? null)) },
      ...(config.dettaglio ? [{ titolo: 'Progetto', larghezza: 13, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = p?.codice ?? '') }] : []),
      ...(config.colonne.anagrafica
        ? [
            { titolo: 'Reparto', larghezza: 16, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = p ? '' : (d?.reparto ?? '')) },
            { titolo: 'Mansione', larghezza: 18, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = p ? '' : (d?.mansione ?? '')) },
          ]
        : []),
      ...dati.colonneTempo.map((t) => ({
        titolo: t.etichetta, larghezza: 11, formato: FORMATO_ORE_SENZA_ZERO,
        scrivi: (c: ExcelJS.Cell, n: number) => conFormula(c, fd.ore({ matricola: mat(n), codice: cod(n), dal: t.da, al: t.a }), durataExcel(p ? (d!.perProgettoTempo[`${p.id}|${t.chiave}`] ?? 0) : (d!.perTempo[t.chiave] ?? 0))),
      })),
      {
        titolo: 'Ore', larghezza: 10, formato: FORMATO_ORE,
        scrivi: (c, n) => conFormula(c, fd.ore({ matricola: mat(n), codice: cod(n) }), durataExcel(p ? (d!.perProgetto[p.id] ?? 0) : d!.minuti)),
      },
      ...(config.colonne.assenze
        ? [
            // Ore attese: formula giorni × ore settimanali / 5 quando dà lo stesso numero di Copilota; con la ripartizione
            // lunedì → venerdì (14/12/2026, es. 5+5+6+7+7) la somma dipende dai giorni della settimana del periodo e
            // la formula non torna: allora il valore calcolato.
            {
              titolo: 'Ore attese', larghezza: 10, formato: FORMATO_ORE,
              scrivi: (c: ExcelJS.Cell) => {
                if (p) return undefined;
                if (Math.round((d!.giorniLavorativi * d!.oreSettimanali * 60) / 5) === d!.minutiAttesi) return conFormula(c, `${d!.giorniLavorativi}*${d!.oreSettimanali}/5/24`, durataExcel(d!.minutiAttesi));
                c.value = durataExcel(d!.minutiAttesi);
              },
            },
            { titolo: 'Ferie (gg)', larghezza: 9, scrivi: (c: ExcelJS.Cell) => (c.value = p ? null : d!.ferieGiorni || null) },
            { titolo: 'Malattia (gg)', larghezza: 11, scrivi: (c: ExcelJS.Cell) => (c.value = p ? null : d!.malattiaGiorni || null) },
            { titolo: 'Infortunio (gg)', larghezza: 12, scrivi: (c: ExcelJS.Cell) => (c.value = p ? null : d!.infortunioGiorni || null) },
            { titolo: 'Permessi', larghezza: 9, formato: FORMATO_ORE_SENZA_ZERO, scrivi: (c: ExcelJS.Cell) => (c.value = p ? null : durataExcel(d!.permessiMinuti)) },
          ]
        : []),
      ...(cd.lordo
        ? [{
            titolo: 'Costo lordo', larghezza: 13, formato: FORMATO_EURO_SENZA_ZERO,
            scrivi: (c: ExcelJS.Cell, n: number) => conFormula(c, fd.somma(cd.lordo!, { matricola: mat(n), codice: cod(n) }), p ? (d!.costoLordoPerProgetto[p.id] ?? 0) : d!.costoLordo),
          }]
        : []),
      ...(cd.netto
        ? [{
            titolo: 'Costo netto', larghezza: 13, formato: FORMATO_EURO_SENZA_ZERO,
            scrivi: (c: ExcelJS.Cell, n: number) => conFormula(c, fd.somma(cd.netto!, { matricola: mat(n), codice: cod(n) }), p ? (d!.costoNettoPerProgetto[p.id] ?? 0) : d!.costoNetto),
          }]
        : []),
    ];
  };
  tabellaConGruppi(foglio, colonne, gruppi, (d) => (config.dettaglio ? progettiDelDipendente(d, dati.progetti, config) : []), (righe) =>
    colonne(null, null).map((c) => totaleDipendenti(c.titolo, righe, dati)),
  );
}

/** Risultato già calcolato dei subtotali per dipendente (le formule lo ricalcolano in Excel). */
function totaleDipendenti(titolo: string, righe: RigaDipendente[], dati: DatiRiepilogoCompleti): number | null {
  const s = (f: (d: RigaDipendente) => number) => righe.reduce((t, d) => t + f(d), 0);
  const tempo = dati.colonneTempo.find((t) => t.etichetta === titolo);
  if (tempo) return durataExcel(s((d) => d.perTempo[tempo.chiave] ?? 0));
  switch (titolo) {
    case 'Ore': return durataExcel(s((d) => d.minuti));
    case 'Ore attese': return durataExcel(s((d) => d.minutiAttesi));
    case 'Ferie (gg)': return s((d) => d.ferieGiorni);
    case 'Malattia (gg)': return s((d) => d.malattiaGiorni);
    case 'Infortunio (gg)': return s((d) => d.infortunioGiorni);
    case 'Permessi': return durataExcel(s((d) => d.permessiMinuti));
    case 'Costo lordo': return s((d) => d.costoLordo);
    case 'Costo netto': return s((d) => d.costoNetto);
    default: return null;
  }
}

// ── Per progetto ───────────────────────────────────────────────────────────────────────────

function foglioPerProgetto(
  libro: ExcelJS.Workbook, dati: DatiRiepilogoCompleti, config: ConfigOutput, gruppi: Gruppo<RigaProgetto>[], fd: ReturnType<typeof formuleDati>, cd: ColonneDati,
) {
  const foglio = libro.addWorksheet(ETICHETTE_VISTE.perProgetto, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  testata(foglio, 'Riepilogo per progetto', dati, `Ore (h:mm) e costi dal foglio «Dati»${config.dettaglio ? '; in grigio i dipendenti di ogni progetto' : ''}`);
  const conPreventivo = config.colonne.costi;
  const colonne = (p: RigaProgetto | null, d: RigaDipendente | null): Colonna[] => {
    const cod = (n: number) => `$A${n}`;
    const mat = (n: number) => (d ? `$C${n}` : undefined);
    const lOre = (n: number) => foglio.getRow(n).getCell(colOre).address;
    return [
      { titolo: 'Codice', larghezza: 13, scrivi: (c) => (c.value = p?.codice ?? null) },
      { titolo: 'Progetto', larghezza: 30, scrivi: (c) => (c.value = d ? `  ${d.nome}` : (p?.nome ?? null)) },
      ...(config.dettaglio ? [{ titolo: 'Matricola', larghezza: 11, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = d?.matricola ?? '') }] : []),
      ...(config.colonne.anagrafica || config.colonne.datiProgetto ? [{ titolo: 'Cliente', larghezza: 20, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = d ? '' : (p?.cliente ?? '')) }] : []),
      // 11/12/2026: dati del progetto (colonne.datiProgetto), come nella stampa; date come testo gg/mm/aaaa.
      ...(config.colonne.datiProgetto
        ? [
            { titolo: 'Inizio', larghezza: 11, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = d || !p ? '' : formattaData(p.dataInizio)) },
            { titolo: 'Fine', larghezza: 11, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = d || !p?.dataFine ? '' : formattaData(p.dataFine)) },
            { titolo: 'Stato', larghezza: 10, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = d || !p ? '' : (ETICHETTE_STATO_PROGETTO_OUTPUT[p.stato] ?? p.stato)) },
            { titolo: 'Commessa', larghezza: 12, totale: 'nessuno' as const, scrivi: (c: ExcelJS.Cell) => (c.value = d ? '' : (p?.commessaSkytower ?? '')) },
          ]
        : []),
      ...dati.colonneTempo.map((t) => ({
        titolo: t.etichetta, larghezza: 11, formato: FORMATO_ORE_SENZA_ZERO,
        scrivi: (c: ExcelJS.Cell, n: number) => {
          const minuti = d ? dati.dipendenti.find((x) => x.id === d.id)!.perProgettoTempo[`${p!.id}|${t.chiave}`] ?? 0 : (p!.perTempo[t.chiave] ?? 0);
          conFormula(c, fd.ore({ codice: cod(n), matricola: mat(n), dal: t.da, al: t.a }), durataExcel(minuti));
        },
      })),
      { titolo: 'Ore', larghezza: 10, formato: FORMATO_ORE, scrivi: (c, n) => conFormula(c, fd.ore({ codice: cod(n), matricola: mat(n) }), durataExcel(d ? (p!.perDipendente[d.id] ?? 0) : p!.minuti)) },
      ...(cd.lordo
        ? [{
            titolo: 'Costo lordo', larghezza: 13, formato: FORMATO_EURO_SENZA_ZERO,
            scrivi: (c: ExcelJS.Cell, n: number) => conFormula(c, fd.somma(cd.lordo!, { codice: cod(n), matricola: mat(n) }), d ? (d.costoLordoPerProgetto[p!.id] ?? 0) : p!.costoLordo),
          }]
        : []),
      ...(cd.netto
        ? [{
            titolo: 'Costo netto', larghezza: 13, formato: FORMATO_EURO_SENZA_ZERO,
            scrivi: (c: ExcelJS.Cell, n: number) => conFormula(c, fd.somma(cd.netto!, { codice: cod(n), matricola: mat(n) }), d ? (d.costoNettoPerProgetto[p!.id] ?? 0) : p!.costoNetto),
          }]
        : []),
      ...(conPreventivo
        ? [
            { titolo: 'Preventivo ore', larghezza: 13, scrivi: (c: ExcelJS.Cell) => (c.value = d ? null : (p?.preventivoOre ?? null)) },
            { titolo: 'Preventivo €', larghezza: 13, formato: FORMATO_EURO_SENZA_ZERO, scrivi: (c: ExcelJS.Cell) => (c.value = d ? null : (p?.preventivoEuro ?? null)) },
            {
              titolo: 'Ore usate', larghezza: 10, formato: '0%', totale: 'nessuno' as const,
              scrivi: (c: ExcelJS.Cell, n: number) => {
                if (d || !p?.preventivoOre) return;
                const cellaPrev = foglio.getRow(n).getCell(colPrevOre).address;
                conFormula(c, `IF(${cellaPrev}>0,${lOre(n)}*24/${cellaPrev},"")`, p.minuti / 60 / p.preventivoOre);
              },
            },
          ]
        : []),
    ];
  };
  const titoli = colonne(null, null).map((c) => c.titolo);
  const colOre = titoli.indexOf('Ore') + 1;
  const colPrevOre = titoli.indexOf('Preventivo ore') + 1;
  const tuttiDip = dati.dipendenti;
  tabellaConGruppi(foglio, colonne, gruppi, (p) => (config.dettaglio ? dipendentiDelProgetto(p, tuttiDip, config) : []), (righe) =>
    titoli.map((t) => totaleProgetti(t, righe, dati)),
  );
}

function totaleProgetti(titolo: string, righe: RigaProgetto[], dati: DatiRiepilogoCompleti): number | null {
  const s = (f: (p: RigaProgetto) => number) => righe.reduce((t, p) => t + f(p), 0);
  const tempo = dati.colonneTempo.find((t) => t.etichetta === titolo);
  if (tempo) return durataExcel(s((p) => p.perTempo[tempo.chiave] ?? 0));
  switch (titolo) {
    case 'Ore': return durataExcel(s((p) => p.minuti));
    case 'Costo lordo': return s((p) => p.costoLordo);
    case 'Costo netto': return s((p) => p.costoNetto);
    case 'Preventivo ore': return s((p) => p.preventivoOre ?? 0);
    case 'Preventivo €': return s((p) => p.preventivoEuro ?? 0);
    default: return null;
  }
}

// ── Incrocio ───────────────────────────────────────────────────────────────────────────────

function foglioIncrocio(
  libro: ExcelJS.Workbook, dati: DatiRiepilogoCompleti, gruppi: Gruppo<RigaDipendente>[], progetti: RigaProgetto[], fd: ReturnType<typeof formuleDati>, _cd: ColonneDati,
) {
  const foglio = libro.addWorksheet(ETICHETTE_VISTE.incrocio, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  testata(foglio, 'Ore per dipendente e progetto', dati, 'Ore (h:mm) dal foglio «Dati»');
  const intest = foglio.addRow(['Matricola', 'Dipendente', ...progetti.map((p) => p.codice), 'Totale']);
  stileIntestazione(intest);
  progetti.forEach((p, i) => (intest.getCell(3 + i).note = p.nome));
  foglio.views = [{ state: 'frozen', xSplit: 2, ySplit: intest.number }];
  foglio.getColumn(1).width = 11;
  foglio.getColumn(2).width = 26;
  progetti.forEach((_, i) => (foglio.getColumn(3 + i).width = 12));
  const colTot = 3 + progetti.length;
  foglio.getColumn(colTot).width = 10;
  const rIntest = intest.number;
  const lettera = (n: number) => foglio.getColumn(n).letter;
  for (const g of gruppi) {
    if (g.titolo) rigaGruppo(foglio, g.titolo, colTot);
    for (const d of g.righe) {
      const riga = foglio.addRow([d.matricola, d.nome]);
      const n = riga.number;
      progetti.forEach((p, i) => conFormula(riga.getCell(3 + i), fd.ore({ matricola: `$A${n}`, codice: `${lettera(3 + i)}$${rIntest}` }), durataExcel(d.perProgetto[p.id] ?? 0), FORMATO_ORE_SENZA_ZERO));
      conFormula(riga.getCell(colTot), fd.ore({ matricola: `$A${n}` }), durataExcel(d.minuti), FORMATO_ORE);
      riga.getCell(colTot).font = { bold: true };
    }
  }
  const tot = foglio.addRow(['', 'TOTALE']);
  tot.font = { bold: true };
  progetti.forEach((p, i) => {
    conFormula(tot.getCell(3 + i), fd.ore({ codice: `${lettera(3 + i)}$${rIntest}` }), durataExcel(p.minuti), FORMATO_ORE);
    tot.getCell(3 + i).border = bordoTotale;
  });
  conFormula(tot.getCell(colTot), fd.ore({}), durataExcel(dati.totale.minuti), FORMATO_ORE);
  tot.getCell(colTot).border = bordoTotale;
}

