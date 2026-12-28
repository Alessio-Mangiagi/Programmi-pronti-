// "><(((º> sabusabu <º)))><"
/**
 * Estrazioni Excel (Giorno 8): i due report scaricabili da HR.
 *
 * 1. "Calendario lavorato": un foglio per dipendente con l'anagrafica in testa, il
 *    dettaglio giorno per giorno (fasce, progetto, ore, assenze, festività) e i totali
 *    del periodo.
 * 2. "Progetti": per ogni dipendente anagrafica e progetti lavorati con ore (e costo lordo
 *    se in scheda) per progetto e totale; più un foglio riassuntivo dipendenti × progetti.
 *
 * Le ore sono scritte come durate Excel (minuti / 1440, formato [h]:mm): si leggono come
 * nel calendario (7:30) e si possono sommare in Excel. I totali vengono da
 * comune/riepiloghi.ts#calcolaTotali, la stessa funzione del calendario: è ciò che
 * garantisce che i totali dei report coincidano con quelli mostrati in app.
 */
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { Assenza, Dipendente, Festivita, PrismaClient, Progetto, RegistrazioneOraria } from '../../generated/prisma/client';
import { aDateUtc, formattaData, intervalloDate, isDataValida, isFineSettimana } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { descriviOrario, minutiContrattoGiorni, orarioSettimana } from '../../comune/orario-contratto';
import { calcolaTotali, giorniLavorativi, type Totali } from '../../comune/riepiloghi';
import { ETICHETTE_CONTRATTO } from '../../comune/schemi';
import { periodoLeggibile, type PagaPeriodo } from '../../comune/paghe';
import { stileIntestazione } from './excel';
import {
  conFormula, dataExcel, durataExcel, foglioFormula, FORMATO_DATA, FORMATO_EURO_SENZA_ZERO, FORMATO_MESE, FORMATO_ORA, FORMATO_ORE, nuovoLibro, orarioExcel,
  pagheDelLibro, testoFormula,
} from './excel-formule';

const MAX_GIORNI_REPORT = 400;

/** Filtri dei report (corpo JSON di POST /api/esporta/...). Liste vuote = tutti. */
export const schemaFiltriReport = z
  .object({
    da: z.string().refine(isDataValida, 'Data iniziale non valida'),
    a: z.string().refine(isDataValida, 'Data finale non valida'),
    dipendenteIds: z.array(z.coerce.number().int().positive()).default([]),
    progettoIds: z.array(z.coerce.number().int().positive()).default([]),
  })
  .superRefine((f, ctx) => {
    if (!isDataValida(f.da) || !isDataValida(f.a)) return;
    if (f.a < f.da) ctx.addIssue({ code: 'custom', path: ['a'], message: 'La data finale precede quella iniziale' });
    else if ((aDateUtc(f.a).getTime() - aDateUtc(f.da).getTime()) / 86_400_000 > MAX_GIORNI_REPORT) {
      ctx.addIssue({ code: 'custom', path: ['a'], message: `Periodo troppo lungo (massimo ${MAX_GIORNI_REPORT} giorni)` });
    }
  });

export type FiltriReport = z.output<typeof schemaFiltriReport>;

type DatiReport = {
  filtri: FiltriReport;
  // con le paghe per periodo (30/11/2026): i costi usano la paga del mese di ogni giornata
  dipendenti: (Dipendente & { paghe: PagaPeriodo[] })[];
  progetti: Map<number, Progetto>;
  fasce: (RegistrazioneOraria & { minuti: number })[];
  assenze: Assenza[];
  festivita: Map<string, Festivita>;
  totali: Totali;
};

/**
 * Carica i dati del periodo. Dipendenti: quelli scelti, oppure tutti quelli attivi nel
 * periodo o con ore registrate. Fasce: solo dei progetti scelti (se indicati).
 * Assenze: solo APPROVATE (le richieste in attesa o rifiutate non sono assenze).
 */
export async function caricaDatiReport(prisma: PrismaClient, filtri: FiltriReport): Promise<DatiReport> {
  const { da, a, dipendenteIds, progettoIds } = filtri;
  const fasce = await prisma.registrazioneOraria.findMany({
    where: {
      data: { gte: da, lte: a },
      ...(dipendenteIds.length ? { dipendenteId: { in: dipendenteIds } } : {}),
      ...(progettoIds.length ? { progettoId: { in: progettoIds } } : {}),
    },
    orderBy: [{ data: 'asc' }, { oraInizio: 'asc' }],
  });
  const conOre = new Set(fasce.map((f) => f.dipendenteId));
  const dipendenti = await prisma.dipendente.findMany({
    where: dipendenteIds.length
      ? { id: { in: dipendenteIds } }
      : {
          OR: [
            { id: { in: [...conOre] } },
            { dataAssunzione: { lte: a }, OR: [{ dataCessazione: null }, { dataCessazione: { gte: da } }] },
          ],
        },
    orderBy: [{ cognome: 'asc' }, { nome: 'asc' }],
    // paghe per periodo (30/11/2026): costi dei report ed estratti col mese di ogni giornata
    include: { paghe: { orderBy: { dalMese: 'asc' }, select: { dalMese: true, alMese: true, lordoCent: true, nettoCent: true } } },
  });
  const [progetti, assenze, festivita] = await Promise.all([
    prisma.progetto.findMany(),
    prisma.assenza.findMany({
      where: { stato: 'APPROVATA', dipendenteId: { in: dipendenti.map((d) => d.id) }, dataInizio: { lte: a }, dataFine: { gte: da } },
    }),
    prisma.festivita.findMany({ where: { data: { gte: da, lte: a } } }),
  ]);
  return {
    filtri,
    dipendenti,
    progetti: new Map(progetti.map((p) => [p.id, p])),
    fasce: fasce.map((f) => ({ ...f, minuti: durataMinuti(f.oraInizio, f.oraFine) })),
    assenze,
    festivita: new Map(festivita.map((f) => [f.data, f])),
    totali: calcolaTotali(fasce),
  };
}

const NOMI_GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/** Nome di foglio valido e unico (max 31 caratteri, niente []:*?/\). */
function nomeFoglio(libro: ExcelJS.Workbook, desiderato: string): string {
  // Excel (e ExcelJS, che solleva un errore) non accetta un nome che comincia o finisce con l'apostrofo («Nicolo'»)
  // né due fogli uguali a parte le maiuscole: senza queste due regole un solo nome fermava l'export di tutti.
  const base = desiderato.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).replace(/^[\s']+|[\s']+$/g, '') || 'Foglio';
  const esiste = (n: string) => libro.worksheets.some((f) => f.name.toLowerCase() === n.toLowerCase());
  let nome = base;
  for (let i = 2; esiste(nome); i++) nome = `${base.slice(0, 27).replace(/[\s']+$/, '')} (${i})`;
  return nome;
}

/** Blocco anagrafica in testa al foglio (etichetta in grassetto, valore accanto). */
function scriviAnagrafica(foglio: ExcelJS.Worksheet, d: Dipendente, filtri: FiltriReport, titolo: string) {
  foglio.addRow([titolo]).font = { bold: true, size: 14, color: { argb: 'FF0C4577' } };
  const voci: [string, string][] = [
    ['Dipendente', `${d.cognome} ${d.nome}`],
    ['Matricola', d.matricola],
    ['Codice fiscale', d.codiceFiscale ?? ''],
    ['Mansione', d.mansione ?? ''],
    ['Reparto', d.reparto ?? ''],
    // con la ripartizione lunedì → venerdì (14/12/2026): «30 ore settimanali (5+5+6+7+7 ore (lun-ven))»
    ['Contratto', `${ETICHETTE_CONTRATTO[d.tipoContratto]}, ${d.oreSettimanali} ore settimanali${orarioSettimana(d) ? ` (${descriviOrario(orarioSettimana(d))})` : ''}`],
    ['Assunzione', formattaData(d.dataAssunzione) + (d.dataCessazione ? ` — cessazione ${formattaData(d.dataCessazione)}` : '')],
    ['Periodo', `dal ${formattaData(filtri.da)} al ${formattaData(filtri.a)}`],
  ];
  for (const [etichetta, valore] of voci) {
    const riga = foglio.addRow([etichetta, valore]);
    riga.getCell(1).font = { bold: true };
  }
  foglio.addRow([]);
}

/**
 * Report 1: calendario lavorato, un foglio per dipendente. Dal 30/11/2026 con le formule: data vera,
 * Dalle/Alle orari veri, Ore = Alle − Dalle, totale = SOMMA delle ore, «di cui» per progetto = SOMMA.SE,
 * ore attese = giorni lavorativi × ore settimanali / 5.
 */
export function creaReportCalendario(dati: DatiReport): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const { filtri } = dati;
  // Solo lunedì-venerdì (Giorno 25: "nelle estrazioni per la stampa deve sempre essere
  // escluso sabato e domenica"); i totali sotto restano quelli di tutto il periodo.
  const giorni = intervalloDate(filtri.da, filtri.a).filter((g) => !isFineSettimana(g));
  const festivi = new Set(dati.festivita.keys());

  for (const d of dati.dipendenti) {
    const foglio = libro.addWorksheet(nomeFoglio(libro, `${d.cognome} ${d.nome}`), { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    foglio.columns = [{ width: 18 }, { width: 12 }, { width: 8 }, { width: 8 }, { width: 14 }, { width: 30 }, { width: 9 }, { width: 22 }, { width: 24 }, { width: 30 }];
    scriviAnagrafica(foglio, d, filtri, 'Calendario lavorato');

    const intestazione = foglio.addRow(['Data', 'Giorno', 'Dalle', 'Alle', 'Progetto', 'Descrizione progetto', 'Ore', 'Assenza', 'Festività', 'Note']);
    stileIntestazione(intestazione);
    foglio.views = [{ state: 'frozen', ySplit: intestazione.number }];
    const primaRiga = intestazione.number + 1;

    const fasce = dati.fasce.filter((f) => f.dipendenteId === d.id);
    const assenze = dati.assenze.filter((x) => x.dipendenteId === d.id);
    for (const g of giorni) {
      const delGiorno = fasce.filter((f) => f.data === g);
      const assenza = assenze
        .filter((x) => x.dataInizio <= g && g <= x.dataFine)
        .map((x) => (x.tipo === 'FERIE' ? 'Ferie' : x.tipo === 'MALATTIA' ? 'Malattia' : x.tipo === 'INFORTUNIO' ? 'Infortunio' : `Permesso ${formattaOre(x.minutiPermesso ?? 0)}`))
        .join(', ');
      const festa = dati.festivita.get(g)?.descrizione ?? '';
      const giorno = NOMI_GIORNI[aDateUtc(g).getUTCDay()];
      const righe = delGiorno.length ? delGiorno : [null];
      righe.forEach((f, i) => {
        const p = f ? dati.progetti.get(f.progettoId) : undefined;
        const riga = foglio.addRow([
          dataExcel(g), giorno, f ? orarioExcel(f.oraInizio) : null, f ? orarioExcel(f.oraFine) : null, p?.codice ?? '', p?.nome ?? '',
          null, i === 0 ? assenza : '', i === 0 ? festa : '', f?.note ?? '',
        ]);
        riga.getCell(1).numFmt = FORMATO_DATA;
        riga.getCell(3).numFmt = FORMATO_ORA;
        riga.getCell(4).numFmt = FORMATO_ORA;
        // Ore della fascia = Alle − Dalle: correggendo un orario, ore e totali si aggiornano
        if (f) conFormula(riga.getCell(7), `D${riga.number}-C${riga.number}`, durataExcel(f.minuti), FORMATO_ORE);
        if (festa) riga.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
        if (assenza) riga.getCell(8).font = { color: { argb: 'FF1E3A8A' } };
      });
    }
    // Sabato e domenica non sono in elenco, ma le loro ore entrano nei totali: una riga per progetto.
    const perProgettoWeekend = new Map<number, number>();
    for (const f of fasce) if (isFineSettimana(f.data)) perProgettoWeekend.set(f.progettoId, (perProgettoWeekend.get(f.progettoId) ?? 0) + f.minuti);
    for (const [idProgetto, minuti] of perProgettoWeekend) {
      const p = dati.progetti.get(idProgetto);
      const riga = foglio.addRow(['', 'sab. e dom.', null, null, p?.codice ?? '', `${p?.nome ?? ''} (ore di sabato e domenica, non in elenco)`, durataExcel(minuti)]);
      riga.getCell(7).numFmt = FORMATO_ORE;
    }
    const ultimaRiga = foglio.rowCount;
    const zonaOre = `G${primaRiga}:G${ultimaRiga}`;

    // Totali del periodo: ore lavorate (anche per progetto), assenze, ore contrattuali attese.
    foglio.addRow([]);
    const minutiTotali = dati.totali.perDipendente[d.id] ?? 0;
    const inizioRapporto = d.dataAssunzione > filtri.da ? d.dataAssunzione : filtri.da;
    const fineRapporto = d.dataCessazione && d.dataCessazione < filtri.a ? d.dataCessazione : filtri.a;
    const giorniRapporto = inizioRapporto <= fineRapporto ? giorniLavorativi(inizioRapporto, fineRapporto, festivi) : [];
    const lavorativi = giorniRapporto.length;
    // ore attese: ore da contratto di ogni giorno lavorativo (ripartizione lunedì → venerdì, 14/12/2026)
    const orarioDip = orarioSettimana(d);
    const minutiAttesi = minutiContrattoGiorni(orarioDip, giorniRapporto);
    const giorniAssenza = (tipo: string) =>
      assenze.filter((x) => x.tipo === tipo).reduce((s, x) => s + giorniLavorativi(x.dataInizio < filtri.da ? filtri.da : x.dataInizio, x.dataFine > filtri.a ? filtri.a : x.dataFine, festivi).length, 0);
    const minutiPermessi = assenze.filter((x) => x.tipo === 'PERMESSO').reduce((s, x) => s + (x.minutiPermesso ?? 0), 0);

    const totale = foglio.addRow(['TOTALE ORE LAVORATE']);
    totale.font = { bold: true };
    conFormula(totale.getCell(7), `SUM(${zonaOre})`, durataExcel(minutiTotali), FORMATO_ORE);
    totale.getCell(7).border = { top: { style: 'thin' }, bottom: { style: 'double' } };
    for (const [idProgetto, minuti] of Object.entries(dati.totali.perDipendenteProgetto)
      .filter(([chiave]) => chiave.startsWith(`${d.id}|`))
      .map(([chiave, m]) => [Number(chiave.split('|')[1]), m] as const)
      .sort((x, y) => (dati.progetti.get(x[0])?.codice ?? '').localeCompare(dati.progetti.get(y[0])?.codice ?? ''))) {
      const p = dati.progetti.get(idProgetto);
      const riga = foglio.addRow(['  di cui', '', '', '', p?.codice ?? '', p?.nome ?? '']);
      // «di cui» = SOMMA.SE della colonna Ore sulle righe di quel progetto
      conFormula(riga.getCell(7), `SUMIF(E${primaRiga}:E${ultimaRiga},${testoFormula(p?.codice ?? '')},${zonaOre})`, durataExcel(minuti), FORMATO_ORE);
    }
    const rGiorni = foglio.addRow(['Giorni lavorativi nel periodo', '', '', '', '', '', lavorativi]).number;
    const attese = foglio.addRow(['Ore contrattuali attese']);
    // Giorni tutti uguali → formula giorni × ore del giorno, come prima; ripartizione con giorni diversi → il valore
    // calcolato (la somma dipende da quali giorni della settimana cadono nel periodo).
    // (giorni uguali → ogni giorno vale proprio ore settimanali / 5)
    if (orarioDip && orarioDip.every((x) => x === orarioDip[0])) conFormula(attese.getCell(7), `G${rGiorni}*${d.oreSettimanali}/5/24`, durataExcel(minutiAttesi), FORMATO_ORE);
    else {
      attese.getCell(7).value = durataExcel(minutiAttesi);
      attese.getCell(7).numFmt = FORMATO_ORE;
    }
    foglio.addRow(['Ferie (giorni)', '', '', '', '', '', giorniAssenza('FERIE')]);
    foglio.addRow(['Malattia (giorni)', '', '', '', '', '', giorniAssenza('MALATTIA')]);
    foglio.addRow(['Infortunio (giorni)', '', '', '', '', '', giorniAssenza('INFORTUNIO')]);
    const permessi = foglio.addRow(['Permessi (ore)', '', '', '', '', '', durataExcel(minutiPermessi)]);
    permessi.getCell(7).numFmt = FORMATO_ORE;
  }
  if (!dati.dipendenti.length) libro.addWorksheet('Nessun dato').addRow(['Nessun dipendente nel periodo e con i filtri scelti']);
  return libro;
}

const NOME_ORE_MESE = 'Ore per mese';

/**
 * Report 2: progetti lavorati per dipendente, con totali e foglio riassuntivo. Dal 30/11/2026 con le formule:
 * il foglio «Ore per mese» ha una riga per dipendente, progetto e mese con ore, costo lordo del mese (dal foglio
 * «Paghe») e costo = ore × paga; ore e costi degli altri fogli sono SOMMA.PIÙ.SE di quel foglio. Cambiando
 * una paga nel foglio «Paghe» tutto si ricalcola.
 */
export function creaReportProgetti(dati: DatiReport): ExcelJS.Workbook {
  const libro = nuovoLibro();
  const { filtri, totali } = dati;
  const paghe = pagheDelLibro(dati.dipendenti);
  const coppie = Object.entries(totali.perDipendenteProgetto).map(([chiave, minuti]) => {
    const [dipendenteId, progettoId] = chiave.split('|').map(Number);
    return { dipendenteId, progettoId, minuti };
  });
  const progettiUsati = [...new Set(coppie.map((c) => c.progettoId))]
    .map((id) => dati.progetti.get(id)!)
    .sort((x, y) => x.codice.localeCompare(y.codice));

  // Righe di «Ore per mese» (calcolate prima: gli altri fogli le sommano). Ordine: dipendente, progetto, mese.
  type RigaMese = { d: DatiReport['dipendenti'][number]; p: Progetto; mese: string; minuti: number; costo: number };
  const righeMese: RigaMese[] = [];
  for (const d of dati.dipendenti) {
    const perChiave = new Map<string, number>();
    for (const f of dati.fasce) if (f.dipendenteId === d.id) perChiave.set(`${f.progettoId}|${f.data.slice(0, 7)}`, (perChiave.get(`${f.progettoId}|${f.data.slice(0, 7)}`) ?? 0) + f.minuti);
    const chiavi = [...perChiave.keys()].sort((a, b) => {
      const [pa, ma] = a.split('|');
      const [pb, mb] = b.split('|');
      return dati.progetti.get(Number(pa))!.codice.localeCompare(dati.progetti.get(Number(pb))!.codice) || ma.localeCompare(mb);
    });
    for (const k of chiavi) {
      const [idProgetto, mese] = k.split('|');
      const minuti = perChiave.get(k)!;
      righeMese.push({ d, p: dati.progetti.get(Number(idProgetto))!, mese, minuti, costo: (minuti / 60) * paghe.risultato('lorda', d.matricola, `${mese}-01`) });
    }
  }
  const ultima = Math.max(2, righeMese.length + 1);
  const om = (col: string) => `${foglioFormula(NOME_ORE_MESE)}!$${col}$2:$${col}$${ultima}`;
  /** SOMMA.PIÙ.SE di una colonna di «Ore per mese» per matricola (e progetto). */
  const sommaMese = (col: 'F' | 'H', matricola: string, codice?: string) =>
    `SUMIFS(${om(col)},${om('A')},${testoFormula(matricola)}${codice ? `,${om('C')},${testoFormula(codice)}` : ''})`;
  const costoDi = (dipendenteId: number, progettoId?: number) =>
    righeMese.filter((r) => r.d.id === dipendenteId && (progettoId == null || r.p.id === progettoId)).reduce((somma, r) => somma + r.costo, 0);

  // Foglio 1: un blocco per dipendente.
  const foglio = libro.addWorksheet('Progetti per dipendente', { pageSetup: { fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  foglio.columns = [{ width: 18 }, { width: 34 }, { width: 26 }, { width: 12 }, { width: 16 }];
  foglio.addRow(['Ore per progetto']).font = { bold: true, size: 14, color: { argb: 'FF0C4577' } };
  foglio.addRow(['Periodo', `dal ${formattaData(filtri.da)} al ${formattaData(filtri.a)}`]).getCell(1).font = { bold: true };
  foglio.addRow([]);
  for (const d of dati.dipendenti) {
    const suoi = coppie.filter((c) => c.dipendenteId === d.id).sort((x, y) => dati.progetti.get(x.progettoId)!.codice.localeCompare(dati.progetti.get(y.progettoId)!.codice));
    const titolo = foglio.addRow([`${d.cognome} ${d.nome}`, `Matricola ${d.matricola}${d.codiceFiscale ? ` · CF ${d.codiceFiscale}` : ''}`, [d.mansione, d.reparto].filter(Boolean).join(' · ')]);
    titolo.font = { bold: true, size: 12 };
    titolo.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F1F8' } };
    stileIntestazione(foglio.addRow(['Codice', 'Progetto', 'Cliente', 'Ore', 'Costo lordo']));
    const primaRiga = foglio.rowCount + 1;
    for (const c of suoi) {
      const p = dati.progetti.get(c.progettoId)!;
      const riga = foglio.addRow([p.codice, p.nome, p.cliente ?? '']);
      conFormula(riga.getCell(4), sommaMese('F', d.matricola, p.codice), durataExcel(c.minuti), FORMATO_ORE);
      conFormula(riga.getCell(5), sommaMese('H', d.matricola, p.codice), costoDi(d.id, p.id), FORMATO_EURO_SENZA_ZERO);
    }
    if (!suoi.length) foglio.addRow(['', 'Nessuna ora registrata nel periodo']).font = { italic: true, color: { argb: 'FF6B7280' } };
    const minuti = totali.perDipendente[d.id] ?? 0;
    const tot = foglio.addRow(['TOTALE']);
    tot.font = { bold: true };
    if (suoi.length) {
      conFormula(tot.getCell(4), `SUM(D${primaRiga}:D${tot.number - 1})`, durataExcel(minuti), FORMATO_ORE);
      conFormula(tot.getCell(5), `SUM(E${primaRiga}:E${tot.number - 1})`, costoDi(d.id), FORMATO_EURO_SENZA_ZERO);
    } else {
      tot.getCell(4).value = 0;
      tot.getCell(4).numFmt = FORMATO_ORE;
    }
    tot.getCell(4).border = { top: { style: 'thin' }, bottom: { style: 'double' } };
    const nota = d.paghe.length
      ? `Costo orario lordo: ${d.paghe.map((pg) => `${formattaEuro(pg.lordoCent)} ${periodoLeggibile(pg)}`).join('; ')} (foglio «Paghe»)`
      : 'Costo orario lordo non indicato in scheda (si può scrivere nel foglio «Paghe»)';
    foglio.addRow(['', nota]).font = { italic: true, color: { argb: 'FF6B7280' } };
    foglio.addRow([]);
  }
  const generale = foglio.addRow(['TOTALE COMPLESSIVO']);
  generale.font = { bold: true, size: 12 };
  conFormula(generale.getCell(4), `SUM(${om('F')})`, durataExcel(totali.totale), FORMATO_ORE);
  conFormula(generale.getCell(5), `SUM(${om('H')})`, righeMese.reduce((somma, r) => somma + r.costo, 0), FORMATO_EURO_SENZA_ZERO);

  // Foglio 2: matrice dipendenti × progetti con totali di riga e di colonna (ore) e costo lordo per dipendente.
  const matrice = libro.addWorksheet('Riepilogo');
  matrice.columns = [{ width: 28 }, { width: 12 }, ...progettiUsati.map(() => ({ width: 12 })), { width: 12 }, { width: 14 }];
  stileIntestazione(matrice.addRow(['Dipendente', 'Matricola', ...progettiUsati.map((p) => p.codice), 'Totale', 'Costo lordo']));
  const colonna = (n: number) => matrice.getColumn(n).letter;
  const cTotale = progettiUsati.length + 3;
  for (const d of dati.dipendenti) {
    const riga = matrice.addRow([`${d.cognome} ${d.nome}`, d.matricola]);
    progettiUsati.forEach((p, k) => conFormula(riga.getCell(k + 3), sommaMese('F', d.matricola, p.codice), durataExcel(totali.perDipendenteProgetto[`${d.id}|${p.id}`] ?? 0), FORMATO_ORE));
    conFormula(riga.getCell(cTotale), progettiUsati.length ? `SUM(C${riga.number}:${colonna(cTotale - 1)}${riga.number})` : '0', durataExcel(totali.perDipendente[d.id] ?? 0), FORMATO_ORE);
    conFormula(riga.getCell(cTotale + 1), sommaMese('H', d.matricola), costoDi(d.id), FORMATO_EURO_SENZA_ZERO);
  }
  const ultimaDip = matrice.rowCount;
  const piede = matrice.addRow(['TOTALE']);
  piede.font = { bold: true };
  for (let c = 3; c <= cTotale + 1; c++) {
    const lettera = colonna(c);
    const risultato =
      c === cTotale + 1 ? righeMese.reduce((somma, r) => somma + r.costo, 0) : durataExcel(c === cTotale ? totali.totale : (totali.perProgetto[progettiUsati[c - 3].id] ?? 0));
    conFormula(piede.getCell(c), dati.dipendenti.length ? `SUM(${lettera}2:${lettera}${ultimaDip})` : '0', risultato, c === cTotale + 1 ? FORMATO_EURO_SENZA_ZERO : FORMATO_ORE);
  }

  // Foglio 3: ore per dipendente, progetto e mese, con la paga del mese e il costo (la base dei costi del file).
  const mesi = libro.addWorksheet(NOME_ORE_MESE, { views: [{ state: 'frozen', ySplit: 1 }] });
  mesi.columns = [{ width: 12 }, { width: 26 }, { width: 12 }, { width: 30 }, { width: 16 }, { width: 10 }, { width: 15 }, { width: 14 }];
  stileIntestazione(mesi.addRow(['Matricola', 'Dipendente', 'Codice', 'Progetto', 'Mese', 'Ore', 'Costo lordo €/h', 'Costo lordo']));
  for (const r of righeMese) {
    const riga = mesi.addRow([r.d.matricola, `${r.d.cognome} ${r.d.nome}`, r.p.codice, r.p.nome, dataExcel(`${r.mese}-01`), durataExcel(r.minuti)]);
    riga.getCell(5).numFmt = FORMATO_MESE;
    riga.getCell(6).numFmt = FORMATO_ORE;
    conFormula(riga.getCell(7), paghe.formula('lorda', `A${riga.number}`, `E${riga.number}`), paghe.risultato('lorda', r.d.matricola, `${r.mese}-01`), FORMATO_EURO_SENZA_ZERO);
    conFormula(riga.getCell(8), `F${riga.number}*24*G${riga.number}`, r.costo, FORMATO_EURO_SENZA_ZERO);
  }
  paghe.scrivi(libro);
  return libro;
}
