// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/timesheet (12/12/2026): timesheet e pagamenti per dipendente, come il foglio Excel dell'utente.
 *
 * - solo HR; il mese viene dai dati di Copilota (ore del seed di Mario Rossi a novembre 2026);
 * - tariffe per progetto a periodi (sostituzione completa, sovrapposizioni rifiutate);
 * - presenze da cartellino scritte da HR, tolte con null; niente sabato e domenica; mese chiuso bloccato;
 * - mese inserito a mano: solo passato o in corso, non dove Copilota ha già ore, si toglie e torna Copilota;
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

  it('salvate, entrano nel mese col loro periodo; il resto usa la paga lorda', async () => {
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

describe('presenze da cartellino', () => {
  it('si scrivono, si tolgono con null, quadratura di conseguenza', async () => {
    const r = await admin.chiama('PUT', `/api/timesheet/${idMario}/presenze`, { mese: '2026-11', giorni: { '2026-11-02': 480, '2026-11-03': 450 } });
    expect(r.stato).toBe(200);
    expect(r.corpo).toEqual({ salvate: 2, tolte: 0 });
    let m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(m.presenze).toMatchObject({ '2026-11-02': 480, '2026-11-03': 450 });
    expect(m.totali.presenze).toBe(930);
    expect(m.totali.quadratura).toBe(930 - m.totali.progetti);
    expect((await admin.chiama('PUT', `/api/timesheet/${idMario}/presenze`, { mese: '2026-11', giorni: { '2026-11-03': null } })).corpo).toEqual({ salvate: 0, tolte: 1 });
    m = (await admin.chiama('GET', `/api/timesheet/${idMario}?mese=2026-11`)).corpo.mese;
    expect(m.totali.presenze).toBe(480);
    const riga = await db.prisma.presenzaCartellino.findFirstOrThrow({ where: { dipendenteId: idMario, data: '2026-11-02' } });
    expect(riga.salvatoDa).toBe(CREDENZIALI_DEMO.admin.username);
  });

  it('niente sabato e domenica, niente giorni di un altro mese, niente mesi chiusi', async () => {
    const sabato = await admin.chiama('PUT', `/api/timesheet/${idMario}/presenze`, { mese: '2026-11', giorni: { '2026-11-07': 480 } });
    expect(sabato.stato).toBe(400);
    expect(sabato.corpo.campi['giorni.2026-11-07']).toMatch(/Sabato e domenica/);
    expect((await admin.chiama('PUT', `/api/timesheet/${idMario}/presenze`, { mese: '2026-11', giorni: { '2026-10-30': 480 } })).stato).toBe(400);
    await db.prisma.meseChiuso.create({ data: { mese: '2025-04', chiusoDa: 'prova' } });
    const chiuso = await admin.chiama('PUT', `/api/timesheet/${idMario}/presenze`, { mese: '2025-04', giorni: { '2025-04-01': 480 } });
    expect(chiuso.stato).toBe(409);
    expect(chiuso.corpo.errore).toMatch(/chiuso/);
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
    expect(dati.anni.periodi[0].periodo).toBe('2025');
    expect(dati.anni.periodi[0].progetti).toBe(960);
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

    // Riepilogo pagamento: importo del giorno = ore del Timesheet × tariffa; il progressivo chiude sul totale.
    const pag = libro.getWorksheet('Riepilogo Pagamento')!;
    expect(formula(pag.getCell('D6'))).toBe("'Timesheet Mensile'!D7*$C6");
    let prog = 0;
    pag.eachRow((x, n) => {
      if (x.getCell(1).value === 'PROG.') prog = n;
    });
    expect(valore(pag.getCell(prog, cTot + 1))).toBeCloseTo(m.totali.importoTotale / 100, 1);

    // Archivio mesi: la colonna di novembre è collegata al Timesheet.
    const arc = libro.getWorksheet('Archivio Mesi')!;
    expect(formula(arc.getCell(6, 3 + 10))).toBe(`'Timesheet Mensile'!${ts.getColumn(cTot).letter}6`);
  });
});
