// "><(((º> sabusabu <º)))><"
/**
 * File per il consulente paghe (Giorno 44, 26/11/2026, risposta 5a: "Excel/CSV con una riga
 * per dipendente e giorno, da adattare dopo").
 *
 * Non conosciamo ancora il programma del consulente, quindi il file è il più neutro
 * possibile: una tabella sola, una riga per ogni dipendente e ogni giorno del periodo in cui
 * è in forza, con colonne fisse e senza celle unite. Quando si saprà il formato richiesto,
 * basterà cambiare `COLONNE` e la funzione che scrive il file: i numeri vengono tutti da
 * `righeConsulente`, che è provata a parte.
 *
 * Colonne: matricola, cognome, nome, codice fiscale, data, giorno della settimana, tipo di
 * giorno (lavorativo, sabato, domenica, festivo), ore lavorate (numero decimale e h:mm),
 * ferie, malattia, infortunio (1 = giornata intera, solo nei giorni lavorativi), ore di permesso,
 * festività (nome), ore contrattuali del giorno, note.
 * La colonna «Infortunio (giorni)» c'è dal 12/12/2026, quando l'infortunio è diventato un tipo di
 * assenza a sé (prima stava dentro la malattia): sta subito dopo «Malattia», le colonne dopo scalano di una.
 * Contano solo le ore registrate (comprese quelle confermate da timbratura o inserite dal
 * caposquadra) e le assenze APPROVATE: sono gli stessi dati degli altri report
 * (`caricaDatiReport`).
 *
 * Due formati: Excel (.xlsx) e CSV con punto e virgola, virgola decimale e BOM UTF-8, cioè
 * come lo apre un Excel italiano e come lo importano di solito i programmi paghe.
 *
 * Excel con le formule (30/11/2026, richiesta dell'utente «possiamo lavorare e avere le formule incluse»):
 * nel foglio «Presenze» la data è una data vera e le ore h:mm sono = ore decimali / 24; il foglio «Totali per
 * dipendente» somma con SOMMA.PIÙ.SE ore, ferie, malattia, permessi e ore contrattuali di ogni matricola, così
 * correggendo una riga di «Presenze» i totali si aggiornano. «Presenze» resta una tabella piatta, senza righe
 * di totale, perché è quella che si importa. Il CSV resta com'era (un CSV non ha formule).
 */
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { formattaData, giornoSettimana, intervalloDate } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { minutiContrattoGiorno, orarioSettimana } from '../../comune/orario-contratto';
import { stileIntestazione } from './excel';
import { conFormula, dataExcel, FORMATO_DATA, FORMATO_ORE, nuovoLibro, testoFormula } from './excel-formule';
import type { caricaDatiReport } from './report';

type DatiReport = Awaited<ReturnType<typeof caricaDatiReport>>;

const NOMI_GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

export type RigaConsulente = {
  matricola: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  data: string;
  giorno: string;
  tipoGiorno: 'lavorativo' | 'sabato' | 'domenica' | 'festivo';
  minutiLavorati: number;
  ferie: 0 | 1;
  malattia: 0 | 1;
  infortunio: 0 | 1;
  minutiPermesso: number;
  festivita: string;
  minutiContrattuali: number;
  note: string;
};

/** Una riga per dipendente e giorno, ordinata per cognome, nome e data. */
export function righeConsulente(dati: DatiReport): RigaConsulente[] {
  const righe: RigaConsulente[] = [];
  for (const d of dati.dipendenti) {
    const da = d.dataAssunzione > dati.filtri.da ? d.dataAssunzione : dati.filtri.da;
    const a = d.dataCessazione && d.dataCessazione < dati.filtri.a ? d.dataCessazione : dati.filtri.a;
    if (da > a) continue;
    const sueFasce = dati.fasce.filter((f) => f.dipendenteId === d.id);
    const sueAssenze = dati.assenze.filter((x) => x.dipendenteId === d.id);
    for (const data of intervalloDate(da, a)) {
      const g = giornoSettimana(data);
      const festa = dati.festivita.get(data);
      const tipoGiorno = festa ? 'festivo' : g === 6 ? 'sabato' : g === 0 ? 'domenica' : 'lavorativo';
      const lavorativo = tipoGiorno === 'lavorativo';
      const delGiorno = sueAssenze.filter((x) => x.dataInizio <= data && data <= x.dataFine);
      const fasce = sueFasce.filter((f) => f.data === data);
      const note = [...new Set(fasce.map((f) => f.note).filter(Boolean))].join(' | ');
      righe.push({
        matricola: d.matricola,
        cognome: d.cognome,
        nome: d.nome,
        codiceFiscale: d.codiceFiscale ?? '', // facoltativo in anagrafica: cella vuota
        data,
        giorno: NOMI_GIORNI[g],
        tipoGiorno,
        minutiLavorati: fasce.reduce((s, f) => s + f.minuti, 0),
        // Ferie e malattia contano solo nei giorni lavorativi: un sabato dentro una settimana di ferie non è un giorno di ferie.
        ferie: lavorativo && delGiorno.some((x) => x.tipo === 'FERIE') ? 1 : 0,
        malattia: lavorativo && delGiorno.some((x) => x.tipo === 'MALATTIA') ? 1 : 0,
        infortunio: lavorativo && delGiorno.some((x) => x.tipo === 'INFORTUNIO') ? 1 : 0,
        minutiPermesso: delGiorno.filter((x) => x.tipo === 'PERMESSO').reduce((s, x) => s + (x.minutiPermesso ?? 0), 0),
        festivita: festa?.descrizione ?? '',
        // ore da contratto del giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026)
        minutiContrattuali: lavorativo ? (minutiContrattoGiorno(orarioSettimana(d), data) ?? 0) : 0,
        note,
      });
    }
  }
  return righe;
}

/** Ore come numero decimale con due cifre (7 ore e mezza → 7,5). */
const oreDecimali = (minuti: number) => Math.round((minuti / 60) * 100) / 100;

const COLONNE: { titolo: string; larghezza: number; valore: (r: RigaConsulente) => string | number }[] = [
  { titolo: 'Matricola', larghezza: 12, valore: (r) => r.matricola },
  { titolo: 'Cognome', larghezza: 18, valore: (r) => r.cognome },
  { titolo: 'Nome', larghezza: 16, valore: (r) => r.nome },
  { titolo: 'Codice fiscale', larghezza: 19, valore: (r) => r.codiceFiscale },
  { titolo: 'Data', larghezza: 12, valore: (r) => formattaData(r.data) },
  { titolo: 'Giorno', larghezza: 11, valore: (r) => r.giorno },
  { titolo: 'Tipo giorno', larghezza: 12, valore: (r) => r.tipoGiorno },
  { titolo: 'Ore lavorate', larghezza: 13, valore: (r) => oreDecimali(r.minutiLavorati) },
  { titolo: 'Ore lavorate (h:mm)', larghezza: 18, valore: (r) => formattaOre(r.minutiLavorati) },
  { titolo: 'Ferie (giorni)', larghezza: 13, valore: (r) => r.ferie },
  { titolo: 'Malattia (giorni)', larghezza: 15, valore: (r) => r.malattia },
  { titolo: 'Infortunio (giorni)', larghezza: 16, valore: (r) => r.infortunio },
  { titolo: 'Permesso (ore)', larghezza: 14, valore: (r) => oreDecimali(r.minutiPermesso) },
  { titolo: 'Festività', larghezza: 24, valore: (r) => r.festivita },
  { titolo: 'Ore contrattuali', larghezza: 15, valore: (r) => oreDecimali(r.minutiContrattuali) },
  { titolo: 'Note', larghezza: 40, valore: (r) => r.note },
];

/** Colonne di «Presenze» usate dalle formule (lettere fisse: l'ordine è quello di COLONNE). */
const COL = { matricola: 'A', data: 'E', ore: 'H', oreHmm: 'I', ferie: 'J', malattia: 'K', infortunio: 'L', permesso: 'M', contrattuali: 'O' } as const;

/**
 * Excel: foglio «Presenze» (intestazione bloccata, filtro sulle colonne, data vera, ore h:mm esatte e ore decimali = h:mm × 24 arrotondate) e
 * foglio «Totali per dipendente» con SOMMA.PIÙ.SE su «Presenze».
 */
export function creaExcelConsulente(dati: DatiReport): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const foglio = libro.addWorksheet('Presenze', { views: [{ state: 'frozen', ySplit: 1 }] });
  foglio.columns = COLONNE.map((c) => ({ header: c.titolo, width: c.larghezza }));
  stileIntestazione(foglio.getRow(1));
  const righe = righeConsulente(dati);
  for (const r of righe) {
    const riga = foglio.addRow(COLONNE.map((c) => c.valore(r)));
    riga.getCell(COL.data).value = dataExcel(r.data);
    riga.getCell(COL.data).numFmt = FORMATO_DATA;
    // 15/12/2026: il valore esatto è la durata h:mm (minuti / 1440); le ore decimali sono il suo arrotondamento.
    // Prima era il contrario (h:mm = ore arrotondate / 24): 3:20 = 3,33 ore tornava 3:19 in Excel, e i totali
    // perdevano un centesimo di ora per ogni giorno non multiplo di 0,01 h.
    riga.getCell(COL.oreHmm).value = r.minutiLavorati / 1440;
    riga.getCell(COL.oreHmm).numFmt = FORMATO_ORE;
    conFormula(riga.getCell(COL.ore), `ROUND(${COL.oreHmm}${riga.number}*24,2)`, oreDecimali(r.minutiLavorati));
  }
  foglio.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLONNE.length } };

  // Totali per dipendente: SOMMA.PIÙ.SE sulle righe di «Presenze» della sua matricola.
  const totali = libro.addWorksheet('Totali per dipendente', { views: [{ state: 'frozen', ySplit: 1 }] });
  totali.columns = [{ width: 12 }, { width: 18 }, { width: 16 }, { width: 13 }, { width: 18 }, { width: 13 }, { width: 15 }, { width: 16 }, { width: 14 }, { width: 15 }];
  stileIntestazione(totali.addRow(['Matricola', 'Cognome', 'Nome', 'Ore lavorate', 'Ore lavorate (h:mm)', 'Ferie (giorni)', 'Malattia (giorni)', 'Infortunio (giorni)', 'Permesso (ore)', 'Ore contrattuali']));
  const ultima = Math.max(2, righe.length + 1);
  const zona = (col: string) => `Presenze!$${col}$2:$${col}$${ultima}`;
  const dipendenti = [...new Map(righe.map((r) => [r.matricola, r] as const)).values()];
  for (const d of dipendenti) {
    const sue = righe.filter((r) => r.matricola === d.matricola);
    const somma = (f: (r: RigaConsulente) => number) => sue.reduce((s, r) => s + f(r), 0);
    const riga = totali.addRow([d.matricola, d.cognome, d.nome]);
    const n = riga.number;
    const se = (col: string) => `SUMIFS(${zona(col)},${zona(COL.matricola)},${testoFormula(d.matricola)})`;
    // totale esatto dalle durate h:mm; le ore decimali sono il suo arrotondamento (15/12/2026)
    conFormula(riga.getCell(4), `ROUND(E${n}*24,2)`, oreDecimali(somma((r) => r.minutiLavorati)));
    conFormula(riga.getCell(5), se(COL.oreHmm), somma((r) => r.minutiLavorati) / 1440, FORMATO_ORE);
    conFormula(riga.getCell(6), se(COL.ferie), somma((r) => r.ferie));
    conFormula(riga.getCell(7), se(COL.malattia), somma((r) => r.malattia));
    conFormula(riga.getCell(8), se(COL.infortunio), somma((r) => r.infortunio));
    conFormula(riga.getCell(9), se(COL.permesso), somma((r) => oreDecimali(r.minutiPermesso)));
    conFormula(riga.getCell(10), se(COL.contrattuali), somma((r) => oreDecimali(r.minutiContrattuali)));
  }
  const fine = totali.rowCount;
  const piede = totali.addRow(['TOTALE']);
  piede.font = { bold: true };
  for (const [c, lettera] of [[4, 'D'], [5, 'E'], [6, 'F'], [7, 'G'], [8, 'H'], [9, 'I'], [10, 'J']] as const) {
    const risultato = (() => {
      const tutte = (f: (r: RigaConsulente) => number) => righe.reduce((s, r) => s + f(r), 0);
      // somma delle ore decimali dei dipendenti (ognuna già arrotondata, come la colonna D sopra)
      if (c === 4) return dipendenti.reduce((s, d) => s + oreDecimali(righe.filter((r) => r.matricola === d.matricola).reduce((t, r) => t + r.minutiLavorati, 0)), 0);
      if (c === 5) return tutte((r) => r.minutiLavorati) / 1440;
      if (c === 6) return tutte((r) => r.ferie);
      if (c === 7) return tutte((r) => r.malattia);
      if (c === 8) return tutte((r) => r.infortunio);
      if (c === 9) return tutte((r) => oreDecimali(r.minutiPermesso));
      return tutte((r) => oreDecimali(r.minutiContrattuali));
    })();
    conFormula(piede.getCell(c), dipendenti.length ? `SUM(${lettera}2:${lettera}${fine})` : '0', risultato, c === 5 ? FORMATO_ORE : undefined);
  }
  return libro;
}

/** Una cella CSV: virgola decimale per i numeri; virgolette se il testo contiene ; " o a capo. */
function cellaCsv(v: string | number): string {
  if (typeof v === 'number') return String(v).replace('.', ',');
  // Un testo che comincia con = + - @ verrebbe letto da Excel come formula: lo si disinnesca.
  const testo = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[;"\r\n]/.test(testo) ? `"${testo.replace(/"/g, '""')}"` : testo;
}

/** CSV per Excel italiano: separatore ;, virgola decimale, righe CRLF, BOM UTF-8 in testa. */
export function creaCsvConsulente(dati: DatiReport): string {
  const righe = [COLONNE.map((c) => c.titolo), ...righeConsulente(dati).map((r) => COLONNE.map((c) => c.valore(r)))];
  return '﻿' + righe.map((r) => r.map(cellaCsv).join(';')).join('\r\n') + '\r\n';
}

/** Manda il CSV come download (stessa gestione del nome di inviaExcel). */
export function inviaCsv(res: Response, testo: string, nomeFile: string) {
  const ascii = nomeFile.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nomeFile)}`);
  res.send(Buffer.from(testo, 'utf8'));
}
