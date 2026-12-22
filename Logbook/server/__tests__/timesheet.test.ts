// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/timesheet (12/12/2026): timesheet e pagamenti per dipendente, come il foglio Excel dell'utente.
 *
 * - solo HR; il mese viene dai dati di Copilota (ore del seed di Mario Rossi a novembre 2026);
 * - tariffe per progetto a periodi (sostituzione completa, sovrapposizioni rifiutate);
 * - riga PRES = ore giornaliere da contratto meno le assenze (dal 12/12/2026 sera; la rotta delle presenze da
 *   cartellino non c'è più);
 * - mese inserito a mano: solo passato o in corso, non dove Copilota ha già ore, si toglie e torna Copilota; niente
 *   ore nei festivi né oltre le ore da contratto (12/12/2026 sera);
 * - Excel: sette fogli nell'ordine del file dell'utente, totali e formule giusti.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { durataMinuti } from '../../comune/orari';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let idMario: number;
let prg1: number;
let prg3: number;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findUniqueOrThrow({ where: { matricola: 'IND-0001' } })).id;
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
  prg3 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-003' } })).id;
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

/** Minuti registrati da Mario in un mese, letti dal database (la verità con cui confrontare). */
async function minutiMario(mese: string) {
  const fasce = await db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: idMario, data: { startsWith: mese } } });
  return fasce.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
}

describe('lettura', () => {
  it('solo HR', async () => {
    expect((await mario.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).stato).toBe(403);
    expect((await admin.chiama('GET', '/api/timesheet/99999?mese=2026-11')).stato).toBe(404);
    expect((await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2019-12`)).stato).toBe(400);
  });

  it('il mese viene dalle ore di Copilota; senza mese è quello di oggi', async () => {
    const r = await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`);
    expect(r.stato).toBe(200);
    expect(r.corpo.mese.origine).toBe('copilota');
    expect(r.corpo.mese.totali.progetti).toBe(await minutiMario('2026-11'));
    expect(r.corpo.mese.totali.progetti).toBeGreaterThan(0);
    expect(r.corpo.anno.periodi).toHaveLength(12);
    expect(r.corpo.anni.periodi.at(-1).periodo).toBe('2026');
    expect(r.corpo.progetti.some((p: { assegnato: boolean }) => p.assegnato)).toBe(true);
    const oggi = await admin.chiama('GET', `/api/timesheet/${idMario}`);
    expect(oggi.corpo.mese.mese).toBe(OGGI_PROVA.slice(0, 7));
  });
});

describe('tariffe per progetto', () => {
  it('sovrapposizioni rifiutate sul periodo giusto; progetto inesistente rifiutato', async () => {
    const r = await admin.chiama('PUT', `/api/timesheet/${idMario}/tariffe`, {
      tariffe: [
        { progettoId: prg1, dalMese: '2026-01', alMese: '2026-11', tariffaCent: 4000 },
        { progettoId: prg1, dalMese: '2026-10', alMese: null, tariffaCent: 4500 },
      ],
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.campi['tariffe.1.dalMese']).toMatch(/Si sovrappone/);
    const fantasma = await admin.chiama('PUT', `/api/timesheet/${idMario}/tariffe`, { tariffe: [{ progettoId: 99999, dalMese: '2026-01', alMese: null, tariffaCent: 4000 }] });
    expect(fantasma.stato).toBe(400);
  });

  it('salvate, entrano nel mese col loro periodo; il resto usa il costo lordo', async () => {
    const r = await admin.chiama('PUT', `/api/timesheet/${idMario}/tariffe`, {
      tariffe: [
        { progettoId: prg1, dalMese: '2026-01', alMese: '2026-10', tariffaCent: 4000 },
        { progettoId: prg1, dalMese: '2026-11', alMese: null, tariffaCent: 4500 },
      ],
    });
    expect(r.stato).toBe(200);
    const nov = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo;
    expect(nov.tariffe).toHaveLength(2);
    const riga1 = nov.mese.progetti.find((x: { progettoId: number }) => x.progettoId === prg1);
    expect(riga1).toMatchObject({ tariffaCent: 4500, origineTariffa: 'progetto' });
    expect(riga1.importoCent).toBe(Math.round((riga1.totaleMinuti * 4500) / 60));
    const ott = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-10`)).corpo;
    expect(ott.mese.progetti.find((x: { progettoId: number }) => x.progettoId === prg1)?.tariffaCent).toBe(4000);
    const altra = nov.mese.progetti.find((x: { progettoId: number }) => x.progettoId !== prg1);
    if (altra) expect(['paga', null]).toContain(altra.origineTariffa);
  });
});

describe('riga PRES: ore giornaliere da contratto', () => {
  it('ore da contratto del giorno nei giorni lavorativi, meno le assenze; la rotta del cartellino non c\'è più', async () => {
    const m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    // Mario: 40 ore settimanali → 8 ogni giorno da lunedì a venerdì (ripartizione del 14/12/2026)
    expect(m.orario).toEqual([480, 480, 480, 480, 480]);
    type Giorno = { data: string; lavorativo: boolean };
    const senzaAssenze = m.giorni.filter((g: Giorno) => g.lavorativo && !m.perGiorno[g.data].assenze);
    expect(senzaAssenze.length).toBeGreaterThan(0);
    for (const g of senzaAssenze) expect(m.presenze[g.data]).toBe(480);
    for (const g of m.giorni.filter((x: Giorno) => x.lavorativo && m.perGiorno[x.data].assenze)) expect(m.presenze[g.data] ?? 0).toBe(Math.max(0, 480 - m.perGiorno[g.data].assenze));
    for (const g of m.giorni.filter((x: Giorno) => !x.lavorativo)) expect(m.presenze[g.data]).toBeUndefined();
    expect(m.totali.quadratura).toBe(m.totali.presenze - m.totali.progetti);
    expect((await admin.chiama('PUT', `/api/timesheet/${idMario}/presenze`, { mese: '2026-11', giorni: { '2026-11-02': 480 } })).stato).toBe(404);
  });
});

describe('mese inserito a mano', () => {
  const righe = () => [
    { voce: 'PROGETTO', progettoId: prg3, codice: '', descrizione: '', tariffaCent: null, minuti: { '2025-03-03': 480, '2025-03-04': 240 } },
    { voce: 'PROGETTO', progettoId: null, codice: 'OLD-1', descrizione: 'Cantiere di prima', tariffaCent: 3000, minuti: { '2025-03-04': 240 } },
    { voce: 'FERIE_PERMESSI', progettoId: null, codice: '', descrizione: '', tariffaCent: 2000, minuti: { '2025-03-05': 480 } },
  ];

  it('non nei mesi futuri né dove Copilota ha già ore', async () => {
    expect((await admin.chiama('PUT', `/api/timesheet/${idMario}/storico/2026-12`, { righe: righe() })).stato).toBe(400);
    const conOre = await admin.chiama('PUT', `/api/timesheet/${idMario}/storico/2026-11`, { righe: [] });
    expect(conOre.stato).toBe(409);
    expect(conOre.corpo.errore).toMatch(/già .* ore registrate in Copilota/);
  });

  it('si salva, vale nel mese e nello storico degli anni, si corregge e si toglie', async () => {
    const r = await admin.chiama('PUT', `/api/timesheet/${idMario}/storico/2025-03`, { righe: righe(), note: 'Dal foglio di marzo' });
    expect(r.stato).toBe(200);
    let dati = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2025-03`)).corpo;
    expect(dati.mese.origine).toBe('storico');
    expect(dati.storico).toMatchObject({ note: 'Dal foglio di marzo', salvatoDa: CREDENZIALI_DEMO.admin.username });
    expect(dati.mese.totali.progetti).toBe(960);
    expect(dati.mese.totali.assenze).toBe(480);
    const vecchio = dati.mese.progetti.find((x: { codice: string }) => x.codice === 'OLD-1');
    expect(vecchio).toMatchObject({ tariffaCent: 3000, importoCent: 12000, origineTariffa: 'riga' });
    // dal 14/12/2026 gli anni partono dal 2020 (a 0 quelli senza dati): il 2025 è il sesto
    expect(dati.anni.periodi[0]).toMatchObject({ periodo: '2020', conDati: false, importoTotale: 0 });
    const anno2025 = dati.anni.periodi.find((p: { periodo: string }) => p.periodo === '2025');
    expect(anno2025).toMatchObject({ conDati: true, progetti: 960 });
    // correzione: un mese a mano già salvato si riscrive intero (qui resta solo la prima riga)
    expect((await admin.chiama('PUT', `/api/timesheet/${idMario}/storico/2025-03`, { righe: righe().slice(0, 1) })).stato).toBe(200);
    dati = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2025-03`)).corpo;
    expect(dati.mese.totali.progetti).toBe(720);
    expect(dati.mese.totali.assenze).toBe(0);
    expect((await admin.chiama('DELETE', `/api/timesheet/${idMario}/storico/2025-03`)).stato).toBe(204);
    expect((await admin.chiama('DELETE', `/api/timesheet/${idMario}/storico/2025-03`)).stato).toBe(404);
    dati = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2025-03`)).corpo;
    expect(dati.mese.origine).toBe('copilota');
    expect(dati.storico).toBeNull();
  });

  it('festivo, ore lavorate con ferie, oltre le ore da contratto: 400 con le celle del giorno, nulla salvato (12/12/2026 sera)', async () => {
    // 02/06/2026 Festa della Repubblica; il 03/06 progetto 6 h in un giorno di ferie (8 h: niente ore lavorate);
    // il 05/06 due progetti 6 h + 3 h = 9 h, oltre le 8 da contratto
    const r = await admin.chiama('PUT', `/api/timesheet/${idMario}/storico/2026-06`, {
      righe: [
        { voce: 'PROGETTO', progettoId: prg3, minuti: { '2026-06-02': 240, '2026-06-03': 360, '2026-06-04': 480, '2026-06-05': 360 } },
        { voce: 'FERIE_PERMESSI', minuti: { '2026-06-03': 480 } },
        { voce: 'PROGETTO', progettoId: prg1, minuti: { '2026-06-05': 180 } },
      ],
    });
    expect(r.stato).toBe(400);
    expect(r.corpo.errore).toMatch(/festivo .*non si scrivono ore \(e altri 2 giorni: celle in rosso\)\. Non è stato salvato nulla/);
    expect(r.corpo.campi['righe.0.minuti.2026-06-02']).toMatch(/festivo/);
    expect(r.corpo.campi['righe.0.minuti.2026-06-03']).toMatch(/ha ore lavorate sui progetti ed è un giorno di ferie/);
    expect(r.corpo.campi['righe.1.minuti.2026-06-03']).toBe(r.corpo.campi['righe.0.minuti.2026-06-03']);
    expect(r.corpo.campi['righe.0.minuti.2026-06-05']).toMatch(/al massimo a 8:00 ore/);
    expect(r.corpo.campi['righe.2.minuti.2026-06-05']).toBe(r.corpo.campi['righe.0.minuti.2026-06-05']);
    expect(r.corpo.campi['righe.0.minuti.2026-06-04']).toBeUndefined();
    expect(await db.prisma.meseStorico.count({ where: { dipendenteId: idMario, mese: '2026-06' } })).toBe(0);
  });

  it('righe non valide rifiutate con il campo giusto', async () => {
    const r = await admin.chiama('PUT', `/api/timesheet/${idMario}/storico/2025-03`, { righe: [{ voce: 'PROGETTO', progettoId: null, minuti: {} }] });
    expect(r.stato).toBe(400);
    expect(r.corpo.campi['righe.0.descrizione']).toMatch(/Scegli un progetto/);
  });
});

describe('Excel', () => {
  it('sette fogli nell\'ordine del file dell\'utente, totali e formule del mese', async () => {
    const r = await admin.chiama('GET', `/api/timesheet/${idMario}/excel?mese=2026-11`);
    expect(r.stato).toBe(200);
    expect(r.intestazioni.get('content-type')).toMatch(/spreadsheetml/);
    expect(r.intestazioni.get('content-disposition')).toMatch(/timesheet Rossi Mario 2026-11/);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    expect(libro.worksheets.map((w) => w.name)).toEqual(['Timesheet Mensile', 'Riepilogo Pagamento', 'Riepilogo Sintetico', 'Andamento Mensile', 'Riepilogo Annuale', 'Archivio Mesi', 'Archivio Anni']);

    const m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    const ts = libro.getWorksheet('Timesheet Mensile')!;
    expect(String(ts.getCell('B2').value)).toMatch(/Rossi Mario/);
    expect(ts.getCell('A6').value).toBe('PRES');
    // Righe di totale: si cercano per codice in colonna A.
    const riga = (codice: string) => {
      let trovata = 0;
      ts.eachRow((x, n) => {
        if (!trovata && x.getCell(1).value === codice) trovata = n;
      });
      return ts.getRow(trovata);
    };
    const cTot = 4 + m.giorni.length;
    const valore = (c: ExcelJS.Cell) => (typeof c.value === 'object' && c.value && 'result' in c.value ? Number(c.value.result) : Number(c.value));
    const formula = (c: ExcelJS.Cell) => (c.value as ExcelJS.CellFormulaValue).formula;
    expect(valore(riga('TOT-PRJ').getCell(cTot))).toBeCloseTo(m.totali.progetti / 60, 5);
    expect(valore(riga('PRES').getCell(cTot))).toBeCloseTo(m.totali.presenze / 60, 5);
    expect(valore(riga('TOTALE').getCell(cTot + 1))).toBeCloseTo(m.totali.importoTotale / 100, 1);
    expect(formula(riga('SUBTOT').getCell(4))).toBe(`D6-D${riga('TOT-PRJ').number}`);
    expect(formula(riga('PRES').getCell(cTot))).toMatch(/^SUM\(D6:/);
    // PRES dal 12/12/2026 sera: C6 = ore giornaliere da contratto, ogni giorno lavorativo = C6 − assenze del giorno
    expect(ts.getCell('B6').value).toBe('Ore giornaliere da contratto (meno assenze)');
    expect(valore(ts.getCell('C6'))).toBe(8);
    const lavorativo = m.giorni.findIndex((g: { lavorativo: boolean }) => g.lavorativo);
    expect(formula(ts.getCell(6, 4 + lavorativo))).toMatch(/^MAX\(0,\$C\$6-SUM\([A-Z]+\d+:[A-Z]+\d+\)\)$/);

    // Riepilogo pagamento: importo del giorno = ore del Timesheet × tariffa; il progressivo chiude sul totale.
    const pag = libro.getWorksheet('Riepilogo Pagamento')!;
    expect(formula(pag.getCell('D6'))).toBe("'Timesheet Mensile'!D7*$C6");
    let prog = 0;
    pag.eachRow((x, n) => {
      if (x.getCell(1).value === 'PROG.') prog = n;
    });
    expect(valore(pag.getCell(prog, cTot + 1))).toBeCloseTo(m.totali.importoTotale / 100, 1);
    // 14/12/2026 («dammi il tot in valore assoluto e %», risposta 3b): colonna «% sul totale del mese» con la formula
    // importo della riga ÷ totale pagamento maturato; 100% sul totale, un decimale, zero nascosto.
    const cPct = cTot + 2;
    expect(pag.getCell(4, cPct).value).toBe('% sul totale del mese');
    let rTotPag = 0;
    pag.eachRow((x, n) => {
      if (x.getCell(1).value === 'TOTALE') rTotPag = n;
    });
    const imp = pag.getColumn(cTot + 1).letter;
    expect(formula(pag.getCell(6, cPct))).toBe(`IF($${imp}$${rTotPag}>0,${imp}6/$${imp}$${rTotPag},"")`);
    expect(valore(pag.getCell(6, cPct))).toBeCloseTo((m.progetti[0].importoCent ?? 0) / m.totali.importoTotale, 6);
    expect(valore(pag.getCell(rTotPag, cPct))).toBe(1);
    expect(pag.getCell(6, cPct).numFmt).toBe('0.0%;-0.0%;""');

    // Archivio mesi: la colonna di novembre è collegata al Timesheet.
    const arc = libro.getWorksheet('Archivio Mesi')!;
    // 15/12/2026: le ore da contratto contano solo se il mese ha dati (riga TOTALE > 0), come nei conti di Copilota.
    const colTot = ts.getColumn(cTot).letter;
    expect(formula(arc.getCell(6, 3 + 10))).toBe(`IF('Timesheet Mensile'!${colTot}${riga('TOTALE').number}>0,'Timesheet Mensile'!${colTot}6,0)`);

    // 14/12/2026 («sui mesi che non abbiamo a sistema nel riepilogo annuale deve segnare 0»): nell'Andamento mensile
    // un mese senza dati vale 0 con un formato che lo scrive (FORMATO_EURO), non la cella vuota.
    const anno = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.anno;
    const meseVuoto = anno.periodi.findIndex((p: { importoTotale: number }) => p.importoTotale === 0);
    expect(meseVuoto).toBeGreaterThanOrEqual(0);
    const and = libro.getWorksheet('Andamento Mensile')!;
    let rTotAnd = 0;
    and.eachRow((x, n) => {
      if (!rTotAnd && x.getCell(1).value === 'TOTALE') rTotAnd = n;
    });
    const zero = and.getCell(rTotAnd, 3 + meseVuoto);
    // ExcelJS non salva un risultato 0 in cache (resta solo la formula): lo ricalcola Excel all'apertura
    // (calcProperties.fullCalcOnLoad in excel-formule.ts#nuovoLibro).
    expect((zero.value as ExcelJS.CellFormulaValue).result ?? 0).toBe(0);
    expect(zero.numFmt).toBe('#,##0.00 "€"');
  });

  it('ripartizione con giorni diversi (14/12/2026): riga 3 con le ore di ogni giorno, formule e convalida puntano lì', async () => {
    // Mario per questa prova: 30 ore scritte 5+5+6+7+7 (scritte nel database, la scheda la controlla anagrafiche.test)
    await db.prisma.dipendente.update({ where: { id: idMario }, data: { oreSettimanali: 30, oreGiorni: '5+5+6+7+7' } });
    try {
      const m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
      expect(m.orario).toEqual([300, 300, 360, 420, 420]);
      const valore = (c: ExcelJS.Cell) => (typeof c.value === 'object' && c.value && 'result' in c.value ? Number(c.value.result) : Number(c.value));
      const formula = (c: ExcelJS.Cell) => (c.value as ExcelJS.CellFormulaValue).formula;
      const leggi = async (url: string, foglio: string) => {
        const libro = new ExcelJS.Workbook();
        await libro.xlsx.load((await admin.chiama('GET', url)).corpo);
        return libro.getWorksheet(foglio)!;
      };
      const ts = await leggi(`/api/timesheet/${idMario}/excel?mese=2026-11`, 'Timesheet Mensile');
      expect(ts.getCell('C6').value).toBe('5+5+6+7+7');
      // mercoledì 04/11/2026: 6 ore nella riga 3, e PRES del giorno = D$3 − assenze, non più $C$6
      const i = m.giorni.findIndex((g: { data: string }) => g.data === '2026-11-04');
      const col = ts.getColumn(4 + i).letter;
      expect(valore(ts.getCell(3, 4 + i))).toBe(6);
      expect(formula(ts.getCell(6, 4 + i))).toMatch(new RegExp(`^MAX\\(0,${col}\\$3-SUM\\(`));
      expect(valore(ts.getCell(6, 4 + i))).toBeCloseTo((m.presenze['2026-11-04'] ?? 0) / 60, 5);
      // maschera di import: la convalida del giorno confronta con la riga 3 della sua colonna
      // (nella maschera il foglio del mese si chiama «AAAA-MM»)
      const maschera = await leggi(`/api/timesheet/${idMario}/maschera?da=2026-11&a=2026-11`, '2026-11');
      const conConvalida = [7, 8, 9, 10, 11, 12].map((r) => maschera.getCell(r, 4 + i).dataValidation).find((v) => v?.formulae?.length);
      expect(conConvalida?.formulae?.[0]).toMatch(new RegExp(`<=${col}\\$3$`));
    } finally {
      await db.prisma.dipendente.update({ where: { id: idMario }, data: { oreSettimanali: 40, oreGiorni: null } });
    }
  });
});
