// "><(((º> sabusabu <º)))><"
/**
 * Correzioni del 15/12/2026 (caccia ai bug sul server con i dati di esempio): ogni prova qui sotto riproduce un
 * difetto trovato quel giorno e controlla che non torni.
 * OGGI_PROVA è lunedì 23/11/2026.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type ExcelJS from 'exceljs';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { dataCella } from '../servizi/excel';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
const id: Record<string, number> = {};
let prg1 = 0;

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  server = await avviaServer(db.prisma);
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  for (const d of await db.prisma.dipendente.findMany()) id[d.cognome] = d.id;
  prg1 = (await db.prisma.progetto.findUniqueOrThrow({ where: { codice: 'PRG-001' } })).id;
});
afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const permesso = (dipendenteId: number, data: string, minuti: number) =>
  admin.chiama('POST', '/api/assenze', { dipendenteId, tipo: 'PERMESSO', dataInizio: data, dataFine: data, minutiPermesso: minuti, stato: 'APPROVATA' });
const giornata = (dipendenteId: number, fasce: [string, string][], data = OGGI_PROVA) =>
  admin.chiama('PUT', '/api/registrazioni/giornata', { dipendenteId, data, fasce: fasce.map(([oraInizio, oraFine]) => ({ progettoId: prg1, oraInizio, oraFine })) });

describe('identificativi e parametri fuori misura: 400, non errore interno', () => {
  it('id enormi nell\'indirizzo e nella query', async () => {
    expect((await admin.chiama('GET', '/api/assenze/9223372036854775808')).stato).toBe(400);
    expect((await admin.chiama('GET', '/api/registrazioni?dipendenteId=99999999999999999999')).stato).toBe(400);
    expect((await admin.chiama('GET', '/api/timesheet/9999999999999999999')).stato).toBe(400);
    expect((await admin.chiama('GET', '/api/progetti/2147483648')).stato).toBe(400);
  });

  it('chiusura del mese: solo mesi fra il 2020 e il 2100', async () => {
    expect((await admin.chiama('POST', '/api/mesi-chiusi', { mese: '0000-01', password: CREDENZIALI_DEMO.admin.password })).stato).toBe(400);
    expect((await admin.chiama('GET', '/api/mesi-chiusi/9999-12/controllo')).stato).toBe(400);
    expect(await db.prisma.meseChiuso.count()).toBe(0);
  });
});

describe('assenze: periodo e permessi', () => {
  it('dipendente inesistente, giorni non lavorativi, fuori dal rapporto di lavoro', async () => {
    const ferie = (dipendenteId: number, dataInizio: string, dataFine: string) => admin.chiama('POST', '/api/assenze', { dipendenteId, tipo: 'FERIE', dataInizio, dataFine });
    const inesistente = await ferie(99999, '2027-02-01', '2027-02-02');
    expect(inesistente.stato).toBe(400);
    expect(inesistente.corpo.errore).toMatch(/inesistente/i);
    // domenica 22/11/2026, e ferie su sabato e domenica soltanto
    expect((await permesso(id.Bianchi, '2026-11-22', 120)).stato).toBe(400);
    expect((await ferie(id.Bianchi, '2027-02-06', '2027-02-07')).stato).toBe(400);
    // Rossi è assunto dal 03/02/2020
    const prima = await mario.chiama('POST', '/api/assenze', { tipo: 'FERIE', dataInizio: '2020-01-06', dataFine: '2020-01-10' });
    expect(prima.stato).toBe(400);
    expect(prima.corpo.errore).toMatch(/assunto/);
    await db.prisma.dipendente.update({ where: { id: id.Russo }, data: { stato: 'CESSATO', dataCessazione: '2026-12-31' } });
    expect((await ferie(id.Russo, '2027-03-01', '2027-03-05')).stato).toBe(400);
    await db.prisma.dipendente.update({ where: { id: id.Russo }, data: { stato: 'ATTIVO', dataCessazione: null } });
  });

  it('più permessi nello stesso giorno non passano le ore da contratto, anche senza ore lavorate', async () => {
    const giorno = '2026-12-01'; // martedì, futuro: nessuna ora
    expect((await permesso(id.Rossi, giorno, 300)).stato).toBe(201);
    const troppo = await permesso(id.Rossi, giorno, 300);
    expect(troppo.stato).toBe(409);
    expect(troppo.corpo.errore).toMatch(/altri permessi/);
    expect((await permesso(id.Rossi, giorno, 120)).stato).toBe(201); // 5:00 + 2:00 su 8:00
    // un permesso solo più lungo della giornata (Ferrari: 30 ore, 6 al giorno)
    expect((await permesso(id.Ferrari, giorno, 600)).stato).toBe(409);
  });
});

describe('ore e assenze', () => {
  it('con un permesso approvato le ore del giorno si fermano alle ore da contratto meno il permesso', async () => {
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: id.Esposito, data: OGGI_PROVA } });
    expect((await permesso(id.Esposito, OGGI_PROVA, 120)).stato).toBe(201);
    const otto = await giornata(id.Esposito, [['08:00', '12:00'], ['13:00', '17:00']]);
    expect(otto.stato).toBe(400);
    expect(otto.corpo.errore).toMatch(/permesso approvato di 2:00/);
    const blocco = await admin.chiama('POST', '/api/registrazioni/blocco', { dipendenteIds: [id.Esposito], progettoId: prg1, date: [OGGI_PROVA], fasce: [{ oraInizio: '08:00', oraFine: '12:00' }, { oraInizio: '13:00', oraFine: '17:00' }] });
    expect(blocco.stato).toBe(400);
    expect(JSON.stringify(blocco.corpo)).toMatch(/permesso approvato di 2:00/);
    expect((await giornata(id.Esposito, [['08:00', '12:00'], ['13:00', '15:00']])).stato).toBe(200);
    // togliere tutto resta sempre possibile
    expect((await giornata(id.Esposito, [])).stato).toBe(200);
  });

  it('il giorno di infortunio dice «infortunio», non «malattia»', async () => {
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: id.Bianchi, data: OGGI_PROVA } });
    const inf = await admin.chiama('POST', '/api/assenze', { dipendenteId: id.Bianchi, tipo: 'INFORTUNIO', dataInizio: OGGI_PROVA, dataFine: OGGI_PROVA, stato: 'APPROVATA', password: CREDENZIALI_DEMO.admin.password });
    expect(inf.stato).toBe(201);
    const r = await giornata(id.Bianchi, [['08:00', '09:00']]);
    expect(r.stato).toBe(400);
    expect(r.corpo.errore).toMatch(/infortunio approvata/);
  });

  it('HR che risalva la giornata non ricrea le fasce rimaste uguali (id e origine restano)', async () => {
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: id.Rossi, data: OGGI_PROVA } });
    const prima = (await giornata(id.Rossi, [['08:00', '12:00'], ['13:00', '16:00']])).corpo as { id: number; oraInizio: string }[];
    await db.prisma.registrazioneOraria.updateMany({ where: { id: { in: prima.map((f) => f.id) } }, data: { origine: 'CAPOSQUADRA' } });
    const uguale = (await giornata(id.Rossi, [['08:00', '12:00'], ['13:00', '16:00']])).corpo as { id: number; origine: string }[];
    expect(uguale.map((f) => f.id)).toEqual(prima.map((f) => f.id));
    expect(uguale.every((f) => f.origine === 'CAPOSQUADRA')).toBe(true);
    // una fascia cambiata: l'altra resta quella di prima, la nuova nasce dall'interfaccia
    const cambiata = (await giornata(id.Rossi, [['08:00', '12:00'], ['13:00', '15:00']])).corpo as { id: number; origine: string; oraFine: string }[];
    expect(cambiata.find((f) => f.oraFine === '12:00')).toMatchObject({ id: prima[0].id, origine: 'CAPOSQUADRA' });
    expect(cambiata.find((f) => f.oraFine === '15:00')!.origine).toBe('INTERFACCIA');
    expect(cambiata).toHaveLength(2);
  });
});

describe('accessi e permessi', () => {
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
  const carica = (c: ClientProva, nome: string) => c.chiama('POST', '/api/file', undefined, { grezzo: PDF, intestazioni: { 'X-Nome-File': encodeURIComponent(nome) } });

  it('un amministratore tornato dipendente non apre più i file riservati a HR che aveva caricato', async () => {
    await db.prisma.utente.update({ where: { username: 'luca.esposito' }, data: { ruolo: 'ADMIN' } });
    const daAdmin = await server.accedi('luca.esposito', CREDENZIALI_DEMO.passwordDipendenti);
    const file = await carica(daAdmin, 'contratto-rossi.pdf');
    expect(file.stato).toBe(201);
    expect((await daAdmin.chiama('POST', '/api/documenti-dipendente', { dipendenteId: id.Rossi, titolo: 'Contratto', fileId: file.corpo.id })).stato).toBe(201);
    expect((await daAdmin.chiama('GET', `/api/file/${file.corpo.id}`)).stato).toBe(200);
    // documentazione scritta da HR su un progetto a cui lui stesso è assegnato (PRG-001), con il suo file
    const allegato = await carica(daAdmin, 'verbale.pdf');
    const doc = await daAdmin.chiama('POST', '/api/documenti-progetto', { progettoId: prg1, data: '2026-11-20', titolo: 'Verbale riservato', nota: 'nota di HR', fileId: allegato.corpo.id });
    expect(doc.stato).toBe(201);
    // e un documento che aveva caricato da dipendente, prima del Giorno 20: quello resta suo
    const luca = await db.prisma.utente.findUniqueOrThrow({ where: { username: 'luca.esposito' } });
    await db.prisma.documentoProgetto.create({ data: { progettoId: prg1, autoreId: luca.id, data: '2026-11-19', titolo: 'Rapportino mio', daHr: false } });
    await db.prisma.utente.update({ where: { username: 'luca.esposito' }, data: { ruolo: 'DIPENDENTE' } });
    const daDipendente = await server.accedi('luca.esposito', CREDENZIALI_DEMO.passwordDipendenti);
    expect((await daDipendente.chiama('GET', `/api/file/${file.corpo.id}`)).stato).toBe(403);
    expect((await daDipendente.chiama('GET', `/api/file/${allegato.corpo.id}`)).stato).toBe(403);
    const visibili = (await daDipendente.chiama('GET', '/api/documenti-progetto')).corpo as { titolo: string }[];
    expect(visibili.map((d) => d.titolo)).toEqual(['Rapportino mio']);
    // un file suo non ancora collegato a niente resta apribile
    const suo = await carica(daDipendente, 'scontrino.pdf');
    expect((await daDipendente.chiama('GET', `/api/file/${suo.corpo.id}`)).stato).toBe(200);
  });

  it('la password nuova data da HR toglie il blocco per troppi tentativi', async () => {
    let ultimo = 0;
    for (let i = 0; i < 11; i++) ultimo = (await server.anonimo.chiama('POST', '/api/auth/login', { username: 'giulia.bianchi', password: 'sbagliata-di-sicuro' })).stato;
    expect(ultimo).toBe(429);
    const nuova = 'NuovaDaHr-2026x';
    expect((await admin.chiama('PUT', `/api/dipendenti/${id.Bianchi}/account`, { username: 'giulia.bianchi', password: nuova, attivo: true })).stato).toBe(200);
    expect((await server.anonimo.chiama('POST', '/api/auth/login', { username: 'giulia.bianchi', password: nuova })).stato).toBe(200);
    // e una password più lunga di quella che il login accetta non si può dare
    expect((await admin.chiama('PUT', `/api/dipendenti/${id.Bianchi}/account`, { username: 'giulia.bianchi', password: `Ab1${'x'.repeat(198)}`, attivo: true })).stato).toBe(400);
  });

  it('i file scaricati con una GET finiscono nel registro attività; una data impossibile nel filtro non rompe', async () => {
    expect((await admin.chiama('GET', `/api/timesheet/${id.Rossi}/excel?mese=2026-11`)).stato).toBe(200);
    const conta = () => db.prisma.registroAttivita.count({ where: { azione: 'Dati scaricati (Excel o PDF)' } });
    for (let i = 0; i < 40 && !(await conta()); i++) await new Promise((ok) => setTimeout(ok, 25));
    expect(await conta()).toBe(1);
    expect((await admin.chiama('GET', '/api/registro?da=2026-13-45')).stato).toBe(200);
  });

  it('attestato spostato su un dipendente inesistente: 404, non errore interno', async () => {
    const a = await db.prisma.attestato.create({ data: { dipendenteId: id.Rossi, tipo: 'ALTRO', titolo: 'Corso di prova', dataRilascio: '2026-01-10' } });
    const r = await admin.chiama('PUT', `/api/attestati/${a.id}`, { dipendenteId: 99999, tipo: 'ALTRO', titolo: 'Corso di prova', dataRilascio: '2026-01-10' });
    expect(r.stato).toBe(404);
  });
});

describe('timesheet: centesimi', () => {
  it('il totale del mese coincide col progressivo dell\'ultimo giorno anche con righe che non fanno centesimi tondi', async () => {
    // Giuseppe Russo: paga 25,67 €/h e due fasce da 7 minuti su due progetti diversi (7 × 25,67 / 60 = 2,9948 € l'una).
    // Le due righe arrotondate una per una perdono un centesimo rispetto all'importo esatto del mese.
    await db.prisma.pagaOraria.updateMany({ where: { dipendenteId: id.Russo }, data: { lordoCent: 2567 } });
    await db.prisma.tariffaProgetto.deleteMany({ where: { dipendenteId: id.Russo } });
    const fasce = await db.prisma.registrazioneOraria.findMany({ where: { dipendenteId: id.Russo, data: { gte: '2026-11-01', lte: '2026-11-30' } }, orderBy: { id: 'asc' } });
    const progetti = [...new Set(fasce.map((f) => f.progettoId))];
    expect(progetti.length).toBeGreaterThan(1);
    // nel mese restano solo quelle due fasce
    await db.prisma.registrazioneOraria.deleteMany({ where: { dipendenteId: id.Russo, data: { gte: '2026-11-01', lte: '2026-11-30' } } });
    await db.prisma.assenza.deleteMany({ where: { dipendenteId: id.Russo } });
    await db.prisma.registrazioneOraria.createMany({
      data: progetti.slice(0, 2).map((progettoId, i) => ({ dipendenteId: id.Russo, progettoId, data: `2026-11-0${3 + i}`, oraInizio: '08:00', oraFine: '08:07' })),
    });
    const m = (await admin.chiama('GET', `/api/timesheet/${id.Russo}?mese=2026-11`)).corpo.mese;
    const giorni = Object.keys(m.perGiorno).sort();
    const ultimo = m.perGiorno[giorni[giorni.length - 1]].progressivo;
    expect(Number.isInteger(m.totali.importoTotale)).toBe(true);
    expect(Math.round(ultimo)).toBe(m.totali.importoTotale);
    // la somma delle righe arrotondate una per una è un centesimo sotto: è il caso che prima dava il totale sbagliato
    const righe = [...m.progetti, ...m.assenze].reduce((s: number, r: { importoCent: number | null }) => s + (r.importoCent ?? 0), 0);
    expect(m.totali.importoTotale - righe).toBe(1);
  });
});

describe('Excel', () => {
  it('una data con l\'ora (numero seriale con la virgola) resta nel suo giorno', () => {
    // 46370 = 14/12/2026; ,75 = le 18:00
    expect(dataCella({ value: 46370.75 } as ExcelJS.Cell)).toBe('2026-12-14');
    expect(dataCella({ value: 46370 } as ExcelJS.Cell)).toBe('2026-12-14');
  });

  it('la maschera del timesheet si ricarica anche con una ripartizione delle ore non uniforme', async () => {
    await db.prisma.dipendente.update({ where: { id: id.Ferrari }, data: { oreGiorni: '5+5+6+7+7' } });
    const maschera = await admin.chiama('GET', `/api/timesheet/${id.Ferrari}/maschera?da=2026-11&a=2026-11`);
    expect(maschera.stato).toBe(200);
    const anteprima = await admin.chiama('POST', `/api/timesheet/${id.Ferrari}/importa/anteprima`, undefined, { grezzo: maschera.corpo });
    expect(anteprima.stato).toBe(200);
    expect(JSON.stringify(anteprima.corpo)).not.toMatch(/Importo non valido/);
  });
});
