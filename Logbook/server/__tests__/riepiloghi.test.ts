// "><(((º> sabusabu <º)))><"
/**
 * Riepiloghi personalizzabili (03/12/2026). Criteri "fatto quando":
 * - le viste a schermo hanno gli stessi totali degli altri report;
 * - l'Excel ha le viste scelte, il foglio «Dati» con una riga per fascia e le formule su «Dati»;
 * - il file scaricato, modificato in Excel (orario cambiato, X in Elimina, riga nuova) e ricaricato da
 *   Importa applica esattamente quelle tre cose; un file non modificato non salva nulla;
 * - una fascia cambiata in Copilota dopo l'esportazione non viene sovrascritta;
 * - i modelli si salvano, si rileggono e si tolgono; tutto è solo per HR.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isFineSettimana } from '../../comune/date';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';
import { formulaDi } from './excel-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;

const PERIODO = { da: '2026-11-01', a: OGGI_PROVA };

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

async function scaricaExcel(corpo: object) {
  const r = await admin.chiama('POST', '/api/riepiloghi/excel', corpo);
  expect(r.stato).toBe(200);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(r.corpo);
  return libro;
}

/** Colonna del foglio «Dati» con quell'intestazione. */
function colonna(foglio: ExcelJS.Worksheet, titolo: string): number {
  let trovata = 0;
  foglio.getRow(1).eachCell((c, n) => {
    if (c.value === titolo) trovata = n;
  });
  if (!trovata) throw new Error(`Colonna ${titolo} mancante`);
  return trovata;
}

const anteprima = async (libro: ExcelJS.Workbook) => admin.chiama('POST', '/api/importa/anteprima', undefined, { grezzo: Buffer.from(await libro.xlsx.writeBuffer()) });
const conferma = async (libro: ExcelJS.Workbook) => admin.chiama('POST', '/api/importa/conferma', undefined, { grezzo: Buffer.from(await libro.xlsx.writeBuffer()) });

describe('dati a schermo', () => {
  it('hanno gli stessi totali del riepilogo di Esporta, per dipendente e per progetto', async () => {
    const r = await admin.chiama('POST', '/api/riepiloghi/dati', { ...PERIODO, config: { colonneTempo: 'settimana', colonne: { costi: true } } });
    expect(r.stato).toBe(200);
    const esporta = await admin.chiama('POST', '/api/esporta/riepilogo', PERIODO);
    expect(r.corpo.totale.minuti).toBe(esporta.corpo.minuti);
    expect(r.corpo.totale.minuti).toBeGreaterThan(0);
    const sommaDip = r.corpo.dipendenti.reduce((s: number, d: { minuti: number }) => s + d.minuti, 0);
    const sommaProg = r.corpo.progetti.reduce((s: number, p: { minuti: number }) => s + p.minuti, 0);
    expect(sommaDip).toBe(r.corpo.totale.minuti);
    expect(sommaProg).toBe(r.corpo.totale.minuti);
    // Colonne per settimana: la loro somma è il totale di ogni dipendente.
    for (const d of r.corpo.dipendenti) {
      expect(Object.values(d.perTempo as Record<string, number>).reduce((s, m) => s + m, 0)).toBe(d.minuti);
    }
    // Solo lunedì-venerdì nel calendario.
    expect(r.corpo.giorni.every((g: string) => !isFineSettimana(g))).toBe(true);
    expect(r.corpo.fasce).toBeUndefined();
  });

  it('sono solo per HR e rifiutano una configurazione sbagliata', async () => {
    expect((await mario.chiama('POST', '/api/riepiloghi/dati', PERIODO)).stato).toBe(403);
    expect((await mario.chiama('POST', '/api/riepiloghi/excel', PERIODO)).stato).toBe(403);
    expect((await admin.chiama('POST', '/api/riepiloghi/dati', { ...PERIODO, config: { viste: [] } })).stato).toBe(400);
    expect((await admin.chiama('POST', '/api/riepiloghi/dati', { ...PERIODO, config: { ordina: 'a caso' } })).stato).toBe(400);
  });
});

describe('Excel', () => {
  it('ha le viste scelte, il foglio Dati con una riga per fascia e le formule su Dati', async () => {
    const libro = await scaricaExcel({ ...PERIODO, config: { viste: ['calendario', 'perProgetto'], colonne: { costi: true, assenze: true } } });
    expect(libro.worksheets.map((f) => f.name)).toEqual(['Calendario', 'Per progetto', 'Dati', 'Assenze', 'Paghe', 'Elenchi', 'Istruzioni']);
    const dati = libro.getWorksheet('Dati')!;
    const fasce = await db.prisma.registrazioneOraria.count({ where: { data: { gte: PERIODO.da, lte: PERIODO.a } } });
    const cId = colonna(dati, 'ID Copilota');
    let conId = 0;
    dati.eachRow((r, n) => {
      if (n > 1 && r.getCell(cId).value) conId++;
    });
    expect(conId).toBe(fasce);
    expect(dati.getColumn(colonna(dati, 'Versione')).hidden).toBe(true);
    // Ore = Alle − Dalle anche sulle righe libere in fondo, per le ore aggiunte a mano.
    expect(formulaDi(dati.getRow(2).getCell(colonna(dati, 'Ore')))).toMatch(/^IF\(AND\(ISNUMBER/);
    expect(formulaDi(dati.getRow(fasce + 50).getCell(colonna(dati, 'Ore')))).toMatch(/^IF\(AND\(ISNUMBER/);
    // Le viste sommano «Dati» saltando le righe con X in Elimina.
    const cal = libro.getWorksheet('Calendario')!;
    let formula = '';
    cal.eachRow((r) => r.eachCell((c) => (formula ||= formulaDi(c))));
    expect(formula).toContain('SUMIFS(Dati!$G:$G,Dati!$K:$K,"<>X"');
  });

  it('i totali scritti nel file sono quelli a schermo', async () => {
    const schermo = await admin.chiama('POST', '/api/riepiloghi/dati', PERIODO);
    const libro = await scaricaExcel({ ...PERIODO, config: { viste: ['incrocio'] } });
    const foglio = libro.getWorksheet('Dipendenti × progetti')!;
    let totale: ExcelJS.Cell | undefined;
    foglio.eachRow((r) => {
      if (r.getCell(2).value === 'TOTALE') totale = r.getCell(r.cellCount);
    });
    const risultato = (totale!.value as ExcelJS.CellFormulaValue).result;
    const seriale = risultato instanceof Date ? risultato.getTime() / 86_400_000 + 25569 : Number(risultato);
    expect(Math.round(seriale * 1440)).toBe(schermo.corpo.totale.minuti);
  });
});

describe('modifica in Excel e ricarica', () => {
  it('un file non modificato non salva nulla', async () => {
    const libro = await scaricaExcel(PERIODO);
    const r = await anteprima(libro);
    expect(r.stato).toBe(200);
    expect(r.corpo.importabile).toBe(false);
    expect(r.corpo.erroreFile).toContain('non ha differenze');
    expect(r.corpo.riepilogo.invariate).toBeGreaterThan(0);
    expect(r.corpo.riepilogo).toMatchObject({ nuove: 0, modificate: 0, eliminate: 0, conErrori: 0 });
  });

  it('orario cambiato, X in Elimina e riga nuova: in anteprima e poi salvati', async () => {
    const libro = await scaricaExcel(PERIODO);
    const dati = libro.getWorksheet('Dati')!;
    const c = (t: string) => colonna(dati, t);
    const idModificata = Number(dati.getRow(2).getCell(c('ID Copilota')).value);
    const idEliminata = Number(dati.getRow(3).getCell(c('ID Copilota')).value);
    const prima = await db.prisma.registrazioneOraria.findUniqueOrThrow({ where: { id: idModificata } });
    // Fine un'ora dopo l'inizio: sempre valida e senza sovrapposizioni.
    const nuovaFine = `${String(Number(prima.oraInizio.slice(0, 2)) + 1).padStart(2, '0')}:${prima.oraInizio.slice(3)}`;
    dati.getRow(2).getCell(c('Alle')).value = nuovaFine;
    dati.getRow(3).getCell(c('Elimina')).value = 'X';

    // Riga nuova al posto di quella cancellata (stesso dipendente, giorno e orario): la fascia che il file
    // cancella non conta più nelle sovrapposizioni.
    const eliminata = await db.prisma.registrazioneOraria.findUniqueOrThrow({ where: { id: idEliminata }, include: { dipendente: true, progetto: true } });
    const nuova = { matricola: eliminata.dipendente.matricola, codice: eliminata.progetto.codice, data: eliminata.data, dalle: eliminata.oraInizio, alle: eliminata.oraFine };
    const [aa, mm, gg] = nuova.data.split('-');
    const libera = dati.getRow(dati.actualRowCount + 1);
    libera.getCell(c('Matricola')).value = nuova.matricola;
    libera.getCell(c('Data')).value = `${gg}/${mm}/${aa}`;
    libera.getCell(c('Dalle')).value = nuova.dalle;
    libera.getCell(c('Alle')).value = nuova.alle;
    libera.getCell(c('Codice progetto')).value = nuova.codice;
    libera.getCell(c('Note')).value = 'aggiunta in Excel';
    // Colonne e fogli aggiunti a mano non disturbano.
    dati.getRow(1).getCell(dati.columnCount + 2).value = 'Mia colonna';
    libro.addWorksheet('Miei conti').addRow(['qualsiasi cosa']);

    const r = await anteprima(libro);
    expect(r.stato).toBe(200);
    expect(r.corpo.righe.filter((x: { errori: string[] }) => x.errori.length)).toEqual([]);
    expect(r.corpo.riepilogo).toMatchObject({ nuove: 1, modificate: 1, eliminate: 1, conErrori: 0 });
    expect(r.corpo.importabile).toBe(true);
    const modificata = r.corpo.righe.find((x: { idFascia: number }) => x.idFascia === idModificata);
    expect(modificata.azione).toBe('modificata');
    expect(modificata.prima).toContain(prima.oraFine);

    const ok = await conferma(libro);
    expect(ok.stato).toBe(200);
    expect(ok.corpo).toMatchObject({ importate: 1, modificate: 1, eliminate: 1 });
    expect((await db.prisma.registrazioneOraria.findUniqueOrThrow({ where: { id: idModificata } })).oraFine).toBe(nuovaFine);
    expect(await db.prisma.registrazioneOraria.findUnique({ where: { id: idEliminata } })).toBeNull();
    const aggiunta = await db.prisma.registrazioneOraria.findFirstOrThrow({ where: { note: 'aggiunta in Excel' } });
    expect(aggiunta).toMatchObject({ data: nuova.data, oraInizio: nuova.dalle, oraFine: nuova.alle, origine: 'IMPORT_EXCEL', dipendenteId: eliminata.dipendenteId });

    // Lo stesso file ricaricato: la fascia eliminata non c'è più (ignorata), quella cambiata ora è uguale.
    const di_nuovo = await anteprima(libro);
    expect(di_nuovo.corpo.riepilogo.modificate).toBe(0);
    expect(di_nuovo.corpo.righe.find((x: { idFascia: number }) => x.idFascia === idEliminata).ignorata).toContain('già cancellata');
  });

  it('una fascia cambiata in Copilota dopo l\'esportazione non viene sovrascritta', async () => {
    const libro = await scaricaExcel(PERIODO);
    const dati = libro.getWorksheet('Dati')!;
    const c = (t: string) => colonna(dati, t);
    const id = Number(dati.getRow(2).getCell(c('ID Copilota')).value);
    await new Promise((fine) => setTimeout(fine, 5)); // aggiornatoIl diverso al millisecondo
    await db.prisma.registrazioneOraria.update({ where: { id }, data: { note: 'cambiata da un collega' } });
    dati.getRow(2).getCell(c('Note')).value = 'la mia correzione';
    const r = await anteprima(libro);
    const riga = r.corpo.righe.find((x: { idFascia: number }) => x.idFascia === id);
    expect(riga.errori.join(' ')).toContain('cambiata in Copilota dopo che hai scaricato il file');
    expect(r.corpo.importabile).toBe(false);
  });

  it('ID ripetuti, X sbagliata e fasce sparite sono errori riga per riga', async () => {
    const libro = await scaricaExcel(PERIODO);
    const dati = libro.getWorksheet('Dati')!;
    const c = (t: string) => colonna(dati, t);
    dati.getRow(3).getCell(c('ID Copilota')).value = dati.getRow(2).getCell(c('ID Copilota')).value;
    dati.getRow(4).getCell(c('Elimina')).value = 'sì';
    dati.getRow(5).getCell(c('ID Copilota')).value = 999999;
    const r = await anteprima(libro);
    const errori = (n: number) => r.corpo.righe.find((x: { riga: number }) => x.riga === n).errori.join(' ');
    expect(errori(3)).toContain('ID ripetuto');
    expect(errori(4)).toContain('scrivi X');
    expect(errori(5)).toContain("non c'è più in Copilota");
    expect(r.corpo.importabile).toBe(false);
  });

  it('nei mesi chiusi non si corregge né si cancella', async () => {
    const libro = await scaricaExcel(PERIODO);
    const dati = libro.getWorksheet('Dati')!;
    dati.getRow(2).getCell(colonna(dati, 'Elimina')).value = 'X';
    await db.prisma.meseChiuso.create({ data: { mese: '2026-11', chiusoDa: 'prova' } });
    try {
      const r = await anteprima(libro);
      expect(r.corpo.righe.find((x: { riga: number }) => x.riga === 2).errori.join(' ')).toContain('è chiuso');
      expect(r.corpo.importabile).toBe(false);
    } finally {
      await db.prisma.meseChiuso.delete({ where: { mese: '2026-11' } });
    }
  });
});

describe('modelli salvati', () => {
  it('si salvano, si sovrascrivono con lo stesso nome, si rileggono e si tolgono', async () => {
    const config = { viste: ['perDipendente'], raggruppaDipendenti: 'reparto', ordina: 'ore', colonne: { costi: true } };
    const creato = await admin.chiama('PUT', '/api/riepiloghi/modelli', { nome: 'Mensile cantiere', config, dipendenteIds: [1, 2] });
    expect(creato.stato).toBe(201);
    const sovrascritto = await admin.chiama('PUT', '/api/riepiloghi/modelli', { nome: 'Mensile cantiere', config: { ...config, ordina: 'nome' } });
    expect(sovrascritto.stato).toBe(200);
    const elenco = await admin.chiama('GET', '/api/riepiloghi/modelli');
    expect(elenco.corpo).toHaveLength(1);
    expect(elenco.corpo[0]).toMatchObject({ nome: 'Mensile cantiere', dipendenteIds: [], config: { ordina: 'nome', raggruppaDipendenti: 'reparto', viste: ['perDipendente'] } });
    expect((await admin.chiama('PUT', '/api/riepiloghi/modelli', { nome: '  ', config })).stato).toBe(400);
    expect((await mario.chiama('GET', '/api/riepiloghi/modelli')).stato).toBe(403);
    expect((await admin.chiama('DELETE', `/api/riepiloghi/modelli/${elenco.corpo[0].id}`)).stato).toBe(200);
    expect((await admin.chiama('GET', '/api/riepiloghi/modelli')).corpo).toEqual([]);
  });
});
