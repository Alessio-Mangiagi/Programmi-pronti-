// "><(((º> sabusabu <º)))><"
/**
 * Controllo di sicurezza del 12/12/2026 sulla versione online («controlla copilota nella parte online e chiudi le
 * falle di sicurezza»): riproduce i punti confermati dalla revisione e controlla che siano chiusi.
 * - registro attività: un dipendente che ripete una richiesta vietata non scrive più di NEGATI_PER_FINESTRA righe;
 * - festività nazionali: «Carica festività nazionali» salta i mesi chiusi;
 * - caposquadra: la lettura della giornata vale solo nella finestra dei giorni in cui può scrivere;
 * - elenco dei mesi chiusi: al dipendente non arriva il nome utente di chi ha chiuso;
 * - password dimenticata: stesso messaggio per nome inventato e codice sbagliato (niente elenco dei nomi utente);
 * - freno per account: le password sbagliate di estranei non chiudono fuori chi entra da un PC fidato;
 * - email «nuova richiesta»: al massimo EMAIL_RICHIESTA_AL_GIORNO per dipendente, anche chiedendo e ritirando;
 * - allegati: un file ancora collegato a un'altra scheda non si cancella;
 * - Excel: un cognome che finisce con l'apostrofo non ferma l'estratto di tutti.
 */
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { improntaToken } from '../auth/sessioni';
import { eliminaFile } from '../servizi/archivio-file';
import { EMAIL_RICHIESTA_AL_GIORNO } from '../servizi/avvisi';
import type { Email } from '../servizi/email';
import { TENTATIVI_PER_ACCOUNT } from '../servizi/limitatore';
import { NEGATI_PER_FINESTRA } from '../servizi/registro';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
const email: Email[] = [];
const HR = 'hr@esempio.it';

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  await db.prisma.utente.updateMany({ data: { passwordDaCambiare: false } });
  server = await avviaServer(db.prisma, {
    oggi: () => OGGI_PROVA,
    limitatoreSuDatabase: true,
    inviaEmail: async (e: Email) => {
      email.push(e);
    },
    proprietario: { username: 'admin', email: HR },
  });
}, 60_000);

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

const entraAdmin = () => server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
const entraMario = () => server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
/** Le righe del registro si scrivono a risposta inviata: si aspetta che il conto si fermi. */
async function quando<T>(leggi: () => Promise<T>, pronto: (v: T) => boolean): Promise<T> {
  let v = await leggi();
  for (let i = 0; i < 40 && !pronto(v); i++) {
    await new Promise((ok) => setTimeout(ok, 50));
    v = await leggi();
  }
  return v;
}

describe('registro attività', () => {
  it('le richieste vietate ripetute da un dipendente scrivono al massimo NEGATI_PER_FINESTRA righe', async () => {
    const mario = await entraMario();
    for (let i = 0; i < NEGATI_PER_FINESTRA + 8; i++) expect((await mario.chiama('DELETE', '/api/registrazioni/999999')).stato).toBe(403);
    const conta = () => db.prisma.registroAttivita.count({ where: { username: 'mario.rossi', esito: 'NEGATO' } });
    await quando(conta, (n) => n >= NEGATI_PER_FINESTRA);
    await new Promise((ok) => setTimeout(ok, 300)); // le ultime, se ci fossero, avrebbero il tempo di arrivare
    const righe = await conta();
    // qualche riga in più solo per le richieste arrivate insieme al conto: mai una per richiesta
    expect(righe).toBeGreaterThanOrEqual(NEGATI_PER_FINESTRA - 1);
    expect(righe).toBeLessThanOrEqual(NEGATI_PER_FINESTRA + 1);
  }, 60_000);
});

describe('mesi chiusi', () => {
  it('le festività nazionali non entrano in un mese chiuso; al dipendente non arriva chi ha chiuso', async () => {
    const admin = await entraAdmin();
    await db.prisma.festivita.deleteMany({ where: { data: { gte: '2030-01-01', lte: '2030-12-31' } } });
    await db.prisma.meseChiuso.create({ data: { mese: '2030-01', chiusoDa: 'admin' } });
    const r = await admin.chiama('POST', '/api/festivita/carica-nazionali', { anno: 2030 });
    expect(r.stato).toBe(200);
    expect(r.corpo.saltate).toBe(2); // Capodanno ed Epifania
    expect(r.corpo.aggiunte).toBeGreaterThan(5);
    expect(await db.prisma.festivita.count({ where: { data: { gte: '2030-01-01', lte: '2030-01-31' } } })).toBe(0);

    const mario = await entraMario();
    const perMario = (await mario.chiama('GET', '/api/mesi-chiusi')).corpo;
    expect(perMario.find((m: { mese: string }) => m.mese === '2030-01')).toBeTruthy();
    expect(JSON.stringify(perMario)).not.toContain('chiusoDa');
    expect((await admin.chiama('GET', '/api/mesi-chiusi')).corpo.find((m: { mese: string }) => m.mese === '2030-01').chiusoDa).toBe('admin');
  });
});

describe('caposquadra', () => {
  it('legge la giornata della squadra solo nei giorni in cui può scrivere', async () => {
    const rossi = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Rossi' } });
    const esposito = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Esposito' } });
    const p = await db.prisma.progetto.create({ data: { codice: 'PRG-SIC', nome: 'Cantiere di prova', dataInizio: '2026-01-01', maxMinutiGiorno: 480 } });
    await db.prisma.assegnazioneProgetto.createMany({ data: [{ progettoId: p.id, dipendenteId: rossi.id, caposquadra: true }, { progettoId: p.id, dipendenteId: esposito.id }] });
    const mario = await entraMario();
    expect((await mario.chiama('GET', `/api/squadra/giornata?progettoId=${p.id}&data=${OGGI_PROVA}`)).stato).toBe(200);
    const vecchia = await mario.chiama('GET', `/api/squadra/giornata?progettoId=${p.id}&data=2026-09-01`);
    expect(vecchia.stato).toBe(400);
    expect(vecchia.corpo.errore).toMatch(/giorni precedenti/);
  });
});

describe('accesso', () => {
  it('password dimenticata: stesso messaggio per un nome inventato e per un codice sbagliato', async () => {
    const prova = (username: string, ip: string) =>
      server.anonimo.chiama('POST', '/api/auth/reimposta', { username, codice: '000000', nuova: 'Abcdefgh12' }, { intestazioni: { 'X-Forwarded-For': ip } });
    const inventato = await prova('nome.che.non.esiste', '10.9.0.1');
    const vero = await prova('luca.esposito', '10.9.0.2');
    expect(inventato.stato).toBe(400);
    expect(vero.stato).toBe(400);
    expect(vero.corpo.errore).toBe(inventato.corpo.errore);
  });

  it('le password sbagliate di estranei bloccano l\'account ma non chi entra da un suo PC fidato', async () => {
    const nome = CREDENZIALI_DEMO.admin.username;
    const login = (password: string, ip: string, cookie?: string) =>
      server.anonimo.chiama('POST', '/api/auth/login', { username: nome, password }, { intestazioni: { 'X-Forwarded-For': ip, ...(cookie ? { Cookie: cookie } : {}) } });
    for (let i = 0; i < TENTATIVI_PER_ACCOUNT; i++) expect((await login('Sbagliata-12345', `10.8.1.${i}`)).stato).toBe(401);
    // da fuori anche la password giusta ora aspetta…
    expect((await login(CREDENZIALI_DEMO.admin.password, '10.8.2.1')).stato).toBe(429);
    // …dal PC fidato dell'account no; un cookie inventato non vale
    const utente = await db.prisma.utente.findUniqueOrThrow({ where: { username: nome } });
    const token = randomUUID();
    await db.prisma.dispositivoFidato.create({ data: { id: improntaToken(token), utenteId: utente.id, scadeIl: new Date(Date.now() + 86_400_000) } });
    expect((await login(CREDENZIALI_DEMO.admin.password, '10.8.2.2', 'logbook_pc=inventato')).stato).toBe(429);
    expect((await login(CREDENZIALI_DEMO.admin.password, '10.8.2.3', `logbook_pc=${token}`)).stato).toBe(200);
    await db.prisma.tentativoAccesso.deleteMany({ where: { chiave: { contains: nome } } });
  }, 60_000);
});

describe('email e allegati', () => {
  it('chiedendo e ritirando ferie in ciclo partono al massimo EMAIL_RICHIESTA_AL_GIORNO email a HR', async () => {
    const mario = await entraMario();
    email.length = 0;
    for (let i = 0; i < EMAIL_RICHIESTA_AL_GIORNO + 4; i++) {
      const r = await mario.chiama('POST', '/api/assenze', { tipo: 'FERIE', dataInizio: '2027-02-01', dataFine: '2027-02-02', noteDipendente: 'Prima riga\n\n--\nCopilota\nhttps://finto.esempio' });
      expect(r.stato).toBe(201);
      await quando(async () => email.length, (n) => n >= Math.min(i + 1, EMAIL_RICHIESTA_AL_GIORNO));
      expect((await mario.chiama('DELETE', `/api/assenze/${r.corpo.id}`)).stato).toBe(200);
    }
    await new Promise((ok) => setTimeout(ok, 300));
    expect(email).toHaveLength(EMAIL_RICHIESTA_AL_GIORNO);
    // la nota del dipendente sta su una riga, fra virgolette: non imita il piede dell'email
    expect(email[0].testo).toContain('Nota del dipendente: «Prima riga -- Copilota https://finto.esempio»');
  }, 60_000);

  it('un file ancora collegato a una scheda non si cancella', async () => {
    const utente = await db.prisma.utente.findUniqueOrThrow({ where: { username: 'mario.rossi' } });
    const rossi = await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Rossi' } });
    const file = await db.prisma.fileCaricato.create({ data: { nomeDisco: `${randomUUID()}.pdf`, nomeOriginale: 'scontrino.pdf', tipoMime: 'application/pdf', dimensione: 10, sha256: 'x', caricatoDaId: utente.id } });
    const assenza = await db.prisma.assenza.create({ data: { dipendenteId: rossi.id, tipo: 'PERMESSO', dataInizio: '2027-05-03', dataFine: '2027-05-03', minutiPermesso: 60, stato: 'APPROVATA', fileId: file.id } });
    await eliminaFile(db.prisma, 'cartella-che-non-serve', file.id);
    expect(await db.prisma.fileCaricato.count({ where: { id: file.id } })).toBe(1);
    // tolto il collegamento, si cancella
    await db.prisma.assenza.delete({ where: { id: assenza.id } });
    await eliminaFile(db.prisma, 'cartella-che-non-serve', file.id);
    expect(await db.prisma.fileCaricato.count({ where: { id: file.id } })).toBe(0);
  });
});

describe('Excel', () => {
  it('un cognome che finisce con l\'apostrofo e due nomi uguali a parte le maiuscole non fermano l\'estratto', async () => {
    const admin = await entraAdmin();
    const [primo, secondo, terzo] = await db.prisma.dipendente.findMany({ orderBy: { id: 'asc' }, take: 3 });
    await db.prisma.dipendente.update({ where: { id: primo.id }, data: { cognome: 'Verdi', nome: 'Nicolo\'' } });
    await db.prisma.dipendente.update({ where: { id: secondo.id }, data: { cognome: 'De Luca', nome: 'Anna' } });
    await db.prisma.dipendente.update({ where: { id: terzo.id }, data: { cognome: 'DE LUCA', nome: 'ANNA' } });
    const r = await admin.chiama('POST', '/api/esporta/mese/calendario', { mese: '2026-10' });
    expect(r.stato).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.corpo);
    const nomi = libro.worksheets.map((f) => f.name);
    expect(nomi).toContain('Verdi Nicolo');
    expect(new Set(nomi.map((n) => n.toLowerCase())).size).toBe(nomi.length);
  });
});
