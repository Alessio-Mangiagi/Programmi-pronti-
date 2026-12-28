// "><(((º> sabusabu <º)))><"
/**
 * Import massivo (04/12/2026). Criteri "fatto quando":
 * - lo usano solo gli account autorizzati (e /io lo dice); un altro HR riceve 403;
 * - dipendenti, progetti, assegnazioni, assenze e ore si caricano da griglia con codici leggibili;
 * - un solo errore blocca tutto; ciò che c'è già si salta; dopo la correzione si salva;
 * - il modello .xlsx compilato si rilegge in griglie.
 */
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { carattereControllo } from '../../comune/codiceFiscale';
import { COLONNE_MASSIVO } from '../../comune/import-massivo';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { creaImpronta } from '../auth/password';
import { autorizzatiImportMassivo } from '../servizi/import-massivo';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let altroHr: ClientProva;
let mario: ClientProva;

const cf = (primi15: string) => primi15 + carattereControllo(primi15);
const invia = (client: ClientProva, percorso: string, tipo: string, righe: string[][]) =>
  client.chiama('POST', `/api/import-massivo/${percorso}`, undefined, { grezzo: Buffer.from(JSON.stringify({ tipo, righe })) });

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  await db.prisma.utente.create({ data: { username: 'hr.secondo', passwordHash: await creaImpronta('SecondoHr2026!x'), ruolo: 'ADMIN' } });
  server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, importMassivo: ['admin'] });
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  altroHr = await server.accedi('hr.secondo', 'SecondoHr2026!x');
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
});

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

describe('chi lo vede', () => {
  it('solo gli autorizzati con ruolo HR', async () => {
    expect((await admin.chiama('GET', '/api/auth/io')).corpo.importMassivo).toBe(true);
    expect((await altroHr.chiama('GET', '/api/auth/io')).corpo.importMassivo).toBe(false);
    expect((await mario.chiama('GET', '/api/auth/io')).corpo.importMassivo).toBe(false);
    expect((await admin.chiama('GET', '/api/import-massivo/modello')).stato).toBe(200);
    expect((await altroHr.chiama('GET', '/api/import-massivo/modello')).stato).toBe(403);
    expect((await invia(altroHr, 'anteprima', 'progetti', [['X']])).stato).toBe(403);
    expect((await mario.chiama('GET', '/api/import-massivo/modello')).stato).toBe(403);
  });

  it('elenco: LOGBOOK_IMPORT_MASSIVO, altrimenti proprietari e amministratore dell\'installazione', () => {
    const proprietario = { tutti: [{ username: 'alessio_mangiagi' }, { username: 'gaetano.petracca' }] };
    expect(autorizzatiImportMassivo({ LOGBOOK_ADMIN_USERNAME: 'Admin' }, proprietario)).toEqual(['alessio_mangiagi', 'gaetano.petracca', 'admin']);
    expect(autorizzatiImportMassivo({ LOGBOOK_IMPORT_MASSIVO: 'Uno, due', LOGBOOK_ADMIN_USERNAME: 'admin' }, proprietario)).toEqual(['uno', 'due']);
  });
});

describe('dalla griglia', () => {
  it('dipendenti: errori riga per riga, già presenti saltati, poi salvati con paga e mansione', async () => {
    const mario = await db.prisma.dipendente.findFirstOrThrow({ where: { matricola: 'IND-0001' } });
    const righe = [
      ['150', 'Verdi', 'Anna', cf('VRDNNA90A41H501'), 'Tempo indeterminato', '40', '02/11/2026', '', 'Saldatrice', 'Produzione', '', '', '21,50', '12'],
      ['DET 151', 'Neri', 'Bruno', cf('NREBRN88C12F205'), 'determinato', '30', '2026-11-02', '', 'Operaio', 'Produzione', '', '', '', ''],
      ['', '', '', '', '', '', '', '', '', '', '', '', '', ''], // riga vuota: non conta
      ['1', mario.cognome, mario.nome, mario.codiceFiscale!, 'IND', '40', '03/02/2020', '', '', '', '', '', '', ''], // già presente
      ['152', 'Gialli', 'Carla', 'CODICEFISCALE00', 'a progetto', '40', '31/11/2026', '', '', '', '', '', '', ''], // tre errori
    ];
    const a = await invia(admin, 'anteprima', 'dipendenti', righe);
    expect(a.stato).toBe(200);
    expect(a.corpo.riepilogo).toMatchObject({ nuove: 2, presenti: 1, conErrori: 1 });
    const sbagliata = a.corpo.righe.find((r: { riga: number }) => r.riga === 5);
    expect(sbagliata.errori.join(' ')).toMatch(/Contratto "a progetto" non riconosciuto/);
    expect(sbagliata.errori.join(' ')).toMatch(/assunzione non valida/);
    expect((await invia(admin, 'conferma', 'dipendenti', righe)).stato).toBe(400);
    expect(await db.prisma.dipendente.count({ where: { cognome: { in: ['Verdi', 'Neri'] } } })).toBe(0);

    const c = await invia(admin, 'conferma', 'dipendenti', righe.slice(0, 4));
    expect(c.stato).toBe(200);
    expect(c.corpo).toMatchObject({ salvate: 2, saltate: 1 });
    const anna = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Verdi' }, include: { paghe: true } });
    expect(anna).toMatchObject({ matricola: 'IND-0150', tipoContratto: 'INDETERMINATO', costoOrarioLordoCent: 2150 });
    expect(anna.paghe).toMatchObject([{ dalMese: '2026-11', alMese: null, lordoCent: 2150, nettoCent: 1200 }]);
    expect((await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Neri' } })).matricola).toBe('DET-0151');
    expect(await db.prisma.mansione.count({ where: { nome: 'Saldatrice' } })).toBe(1);
  });

  it('progetti e assegnazioni con codici leggibili', async () => {
    const p = await invia(admin, 'conferma', 'progetti', [
      ['prg-150', 'Palestra comunale', 'Comune di Prova', '01/11/2026', '', '', '9', '1200', '30.000,00', ''],
      ['PRG-001', 'Già presente', '', '01/01/2026', '', '', '', '', '', ''],
    ]);
    expect(p.corpo).toMatchObject({ salvate: 1, saltate: 1 });
    expect(await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-150' } })).toMatchObject({ maxMinutiGiorno: 540, preventivoOre: 1200, preventivoManodoperaCent: 3_000_000 });

    const errata = await invia(admin, 'anteprima', 'assegnazioni', [['PRG-150', '150', 'sì'], ['PRG-999', '151', ''], ['PRG-150', '150', 'forse']]);
    expect(errata.corpo.riepilogo.conErrori).toBe(2);
    const a = await invia(admin, 'conferma', 'assegnazioni', [['PRG-150', '150', 'sì'], ['PRG-150', 'DET-0151', '']]);
    expect(a.corpo).toMatchObject({ salvate: 2 });
    const capo = await db.prisma.assegnazioneProgetto.findFirstOrThrow({ where: { progetto: { codice: 'PRG-150' }, dipendente: { matricola: 'IND-0150' } } });
    expect(capo.caposquadra).toBe(true);

    // Un cessato si assegna (per caricare le ore passate); le ore dopo la cessazione restano rifiutate.
    await db.prisma.dipendente.create({
      data: { matricola: 'IND-0160', nome: 'Ugo', cognome: 'Cessato', codiceFiscale: cf('CSSUGO70A01H501'), dataAssunzione: '2026-01-07', dataCessazione: '2026-11-13', stato: 'CESSATO', tipoContratto: 'INDETERMINATO', oreSettimanali: 40 },
    });
    const cessato = await invia(admin, 'conferma', 'assegnazioni', [['PRG-150', '160', '']]);
    expect(cessato.stato).toBe(200);
    expect(cessato.corpo.salvate).toBe(1);
    const ore = await invia(admin, 'anteprima', 'ore', [['160', '12/11/2026', '08:00', '12:00', 'PRG-150', ''], ['160', '16/11/2026', '08:00', '12:00', 'PRG-150', '']]);
    expect(ore.corpo.righe.find((r: { riga: number }) => r.riga === 1).errori).toEqual([]);
    expect(ore.corpo.righe.find((r: { riga: number }) => r.riga === 2).errori.join(' ')).toContain('cessato il 13/11/2026');
  });

  it('assenze approvate, con le sovrapposizioni bloccate', async () => {
    const righe = [
      ['150', 'Ferie', '09/11/2026', '10/11/2026', '', '', 'concordate'],
      ['150', 'Permesso', '12/11/2026', '12/11/2026', '2:30', '', ''],
      ['150', 'Malattia', '10/11/2026', '11/11/2026', '', 'ABC-123', ''], // si sovrappone alla riga 1
    ];
    const a = await invia(admin, 'anteprima', 'assenze', righe);
    expect(a.corpo.righe.find((r: { riga: number }) => r.riga === 3).errori.join(' ')).toContain('Si sovrappone alla riga 1');
    const c = await invia(admin, 'conferma', 'assenze', righe.slice(0, 2));
    expect(c.corpo.salvate).toBe(2);
    const salvate = await db.prisma.assenza.findMany({ where: { dipendente: { matricola: 'IND-0150' } }, orderBy: { dataInizio: 'asc' } });
    expect(salvate).toMatchObject([{ tipo: 'FERIE', stato: 'APPROVATA', noteHr: 'concordate' }, { tipo: 'PERMESSO', minutiPermesso: 150 }]);
    expect(salvate[0].decisoDaId).not.toBeNull();
  });

  it('ore con le regole dell\'import classico', async () => {
    const righe = [
      ['150', '16/11/2026', '08:00', '12:00', 'PRG-150', ''],
      ['150', '21/11/2026', '08:00', '12:00', 'PRG-150', ''], // sabato
      ['150', '10/11/2026', '08:00', '12:00', 'PRG-150', ''], // in ferie
    ];
    const a = await invia(admin, 'anteprima', 'ore', righe);
    const errori = (n: number) => a.corpo.righe.find((r: { riga: number }) => r.riga === n).errori.join(' ');
    expect(errori(1)).toBe('');
    expect(errori(2)).toContain('fine settimana');
    expect(errori(3)).toContain('ferie');
    // il numero di riga nei messaggi è quello della griglia (colonna #), non quello del foglio interno
    const sovrapposte = await invia(admin, 'anteprima', 'ore', [['150', '16/11/2026', '08:00', '12:00', 'PRG-150', ''], ['150', '16/11/2026', '11:00', '13:00', 'PRG-150', '']]);
    expect(sovrapposte.corpo.righe.find((r: { riga: number }) => r.riga === 2).errori.join(' ')).toContain('Si sovrappone alla riga 1 (08:00-12:00)');
    const c = await invia(admin, 'conferma', 'ore', righe.slice(0, 1));
    expect(c.corpo.salvate).toBe(1);
    expect(await db.prisma.registrazioneOraria.count({ where: { dipendente: { matricola: 'IND-0150' } } })).toBe(1);
  });

  it('niente di nuovo, righe troppo lunghe e tipi sconosciuti', async () => {
    const r = await invia(admin, 'anteprima', 'progetti', [['PRG-001', 'x', '', '01/01/2026', '', '', '', '', '', '']]);
    expect(r.corpo.importabile).toBe(false);
    expect(r.corpo.erroreGenerale).toContain('Niente di nuovo');
    expect((await invia(admin, 'anteprima', 'clienti', [['a']])).stato).toBe(400);
    expect((await invia(admin, 'anteprima', 'assegnazioni', [['a', 'b', 'c', 'd']])).stato).toBe(400);
  });
});

describe('dal modello .xlsx', () => {
  it('il modello compilato si rilegge in griglie, una per foglio; la riga d\'esempio si ignora', async () => {
    const m = await admin.chiama('GET', '/api/import-massivo/modello');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(m.corpo);
    expect(libro.worksheets.map((f) => f.name)).toEqual(['Istruzioni', 'Dipendenti', 'Progetti', 'Assegnazioni', 'Assenze', 'Ore', 'Elenchi']);
    libro.getWorksheet('Progetti')!.addRow(['PRG-160', 'Magazzino nord', '', new Date(Date.UTC(2026, 10, 2)), '', 'Attivo', '', '', 15000, '']);
    const r = await admin.chiama('POST', '/api/import-massivo/leggi', undefined, { grezzo: Buffer.from(await libro.xlsx.writeBuffer()) });
    expect(r.stato).toBe(200);
    expect(r.corpo.fogli.progetti).toHaveLength(2); // esempio + la riga scritta
    expect(r.corpo.fogli.progetti[1]).toEqual(['PRG-160', 'Magazzino nord', '', '02/11/2026', '', 'Attivo', '', '', '15000', '']);
    expect(r.corpo.fogli.dipendenti[0]).toEqual(COLONNE_MASSIVO.dipendenti.map((c) => c.esempio));
    const a = await invia(admin, 'anteprima', 'progetti', r.corpo.fogli.progetti);
    expect(a.corpo.riepilogo).toMatchObject({ nuove: 1, ignorate: 1, conErrori: 0 });
  });
});

describe('file scritti da altri programmi', () => {
  it('note delle celle salvate come fa openpyxl (indirizzi assoluti): il file si legge lo stesso', async () => {
    const { default: JSZip } = await import('jszip');
    const libro = new ExcelJS.Workbook();
    const foglio = libro.addWorksheet('Progetti');
    foglio.addRow(COLONNE_MASSIVO.progetti.map((c) => c.titolo));
    foglio.getCell('A1').note = 'Nota sull\'intestazione';
    foglio.addRow(['PRG-170', 'Scritto da Python', '', '02/11/2026', '', '', '', '', '', '']);
    // Come openpyxl: note in xl/comments/comment1.xml e relazioni con indirizzi assoluti.
    const zip = await JSZip.loadAsync(Buffer.from(await libro.xlsx.writeBuffer()));
    const vecchia = Object.keys(zip.files).find((n) => /^xl\/comments\d+\.xml$/.test(n))!;
    zip.file('xl/comments/comment1.xml', await zip.file(vecchia)!.async('string'));
    zip.remove(vecchia);
    const rels = 'xl/worksheets/_rels/sheet1.xml.rels';
    zip.file(rels, (await zip.file(rels)!.async('string')).replace(/Target="\.\.\/comments\d+\.xml"/, 'Target="/xl/comments/comment1.xml"'));
    const file = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    // ExcelJS da solo si ferma; Copilota no.
    await expect(new ExcelJS.Workbook().xlsx.load(file as unknown as ExcelJS.Buffer)).rejects.toThrow();
    const r = await admin.chiama('POST', '/api/import-massivo/leggi', undefined, { grezzo: file });
    expect(r.stato).toBe(200);
    expect(r.corpo.fogli.progetti[0].slice(0, 2)).toEqual(['PRG-170', 'Scritto da Python']);
  });
});

describe('tutto il documento insieme', () => {
  const inviaDoc = (percorso: string, fogli: object) =>
    admin.chiama('POST', `/api/import-massivo/documento/${percorso}`, undefined, { grezzo: Buffer.from(JSON.stringify({ fogli })) });
  // Ogni scheda usa i dati delle precedenti, che NON sono ancora in Copilota.
  const fogli = () => ({
    dipendenti: [['180', 'Storico', 'Sergio', cf('STRSRG60A01H501'), 'Tempo indeterminato', '40', '15/03/2005', '', 'Muratore', 'Produzione', '', '', '20', '']],
    progetti: [['PRG-180', 'Cantiere del documento', '', '01/10/2026', '', 'Attivo', '', '', '', '']],
    assegnazioni: [['PRG-180', '180', '']],
    assenze: [['180', 'Ferie', '02/11/2026', '03/11/2026', '', '', '']],
    ore: [['180', '04/11/2026', '08:00', '12:00', 'PRG-180', ''], ['180', '05/11/2026', '08:00', '12:00', 'PRG-180', '']],
  });

  it('il controllo vede i dati delle schede precedenti e non lascia nulla nel database', async () => {
    const r = await inviaDoc('anteprima', fogli());
    expect(r.stato).toBe(200);
    expect(r.corpo.importabile).toBe(true);
    expect(r.corpo.salvato).toBe(false);
    expect(r.corpo.salvate).toEqual({ dipendenti: 1, progetti: 1, assegnazioni: 1, assenze: 1, ore: 2 });
    expect(await db.prisma.dipendente.count({ where: { cognome: 'Storico' } })).toBe(0);
    expect(await db.prisma.progetto.count({ where: { codice: 'PRG-180' } })).toBe(0);
  });

  it('un errore in una scheda (ore in ferie) blocca tutto il documento', async () => {
    const conErrore = { ...fogli(), ore: [['180', '02/11/2026', '08:00', '12:00', 'PRG-180', '']] };
    const r = await inviaDoc('conferma', conErrore);
    expect(r.stato).toBe(400);
    expect(r.corpo.esiti.ore.righe[0].errori.join(' ')).toContain('ferie');
    expect(await db.prisma.dipendente.count({ where: { cognome: 'Storico' } })).toBe(0);
    // dipendente sbagliato: le schede dopo sono controllate senza di lui e lo dicono
    const senzaDip = { ...fogli(), dipendenti: [['180', 'Storico', 'Sergio', 'SBAGLIATO', 'Tempo indeterminato', '40', '15/03/2005', '', '', '', '', '', '', '']] };
    const r2 = await inviaDoc('anteprima', senzaDip);
    expect(r2.corpo.importabile).toBe(false);
    expect(r2.corpo.avvisi.join(' ')).toContain('controllata senza le righe di Dipendenti');
  });

  it('il salvataggio scrive tutte le schede insieme; assunzione del 2005 accettata', async () => {
    const r = await inviaDoc('conferma', fogli());
    expect(r.stato).toBe(200);
    expect(r.corpo.salvato).toBe(true);
    const sergio = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Storico' }, include: { paghe: true } });
    expect(sergio.dataAssunzione).toBe('2005-03-15');
    expect(sergio.paghe[0].dalMese).toBe('2005-03');
    expect(await db.prisma.registrazioneOraria.count({ where: { dipendenteId: sergio.id } })).toBe(2);
    expect(await db.prisma.assenza.count({ where: { dipendenteId: sergio.id, stato: 'APPROVATA' } })).toBe(1);
    // lo stesso documento di nuovo: tutto già presente, ore comprese (identiche = saltate, non sovrapposte)
    const di_nuovo = await inviaDoc('anteprima', fogli());
    expect(di_nuovo.corpo.esiti.dipendenti.riepilogo.presenti).toBe(1);
    expect(di_nuovo.corpo.esiti.ore.riepilogo).toMatchObject({ presenti: 2, conErrori: 0 });
    expect(di_nuovo.corpo.avvisi.join(' ')).toContain('Niente di nuovo');
  });
});
