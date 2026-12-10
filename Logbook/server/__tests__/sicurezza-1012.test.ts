// "><(((º> sabusabu <º)))><"
/**
 * Revisione di sicurezza del 10/12/2026 (prima del collaudo della versione online): riproduce
 * le falle confermate e controlla che siano chiuse.
 * - password provate su uno stesso account da molti indirizzi: freno per account (30 errori);
 * - richieste respinte dai freni: una riga nel registro quando il blocco parte, non una per
 *   richiesta; /reimposta con il limite per indirizzo e senza righe per nomi inventati;
 * - raffica in parallelo sul limitatore nel database: passano solo i tentativi ammessi;
 * - account di esempio spento riacceso senza password nuova: rifiutato (password pubblica);
 * - un amministratore non proprietario non tocca account, email e cessazione di un altro
 *   amministratore (il resto della scheda sì); il proprietario sì.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { creaImpronta } from '../auth/password';
import { limitatoreSuDatabase, TENTATIVI_PER_ACCOUNT } from '../servizi/limitatore';
import { avviaServer, OGGI_PROVA } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let ora = Date.UTC(2026, 11, 10, 9, 0);

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
}, 60_000);

afterAll(async () => {
  await db.chiudi();
});

/** Opzioni di una richiesta che arriva dall'indirizzo `ip` (il server di prova si fida del proxy locale). */
const da = (ip: string) => ({ intestazioni: { 'X-Forwarded-For': ip } });

describe('freno per account sul login', () => {
  it('30 password sbagliate da 30 indirizzi diversi bloccano l\'account; il registro scrive il blocco una volta', async () => {
    const server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, adesso: () => ora, limitatoreSuDatabase: true });
    try {
      const login = (password: string, ip: string) =>
        server.anonimo.chiama('POST', '/api/auth/login', { username: 'luca.esposito', password }, da(ip));
      for (let i = 0; i < TENTATIVI_PER_ACCOUNT; i++) expect((await login('Sbagliata1', `10.0.1.${i}`)).stato).toBe(401);
      // Il trentunesimo, da un indirizzo ancora nuovo: bloccato.
      const bloccato = await login('Sbagliata1', '10.0.2.1');
      expect(bloccato.stato).toBe(429);
      expect(bloccato.corpo.errore).toMatch(/5 minuti/);
      // Anche la password giusta aspetta, e altri tentativi respinti non scrivono altre righe.
      for (let i = 2; i < 7; i++) expect((await login(CREDENZIALI_DEMO.passwordDipendenti, `10.0.2.${i}`)).stato).toBe(429);
      const righe = await db.prisma.registroAttivita.count({ where: { username: 'luca.esposito', azione: 'Accesso bloccato per troppi tentativi' } });
      expect(righe).toBe(1);
      // Passata l'attesa la password giusta entra e il conto dell'account si azzera.
      ora += 5 * 60 * 1000 + 1000;
      expect((await login(CREDENZIALI_DEMO.passwordDipendenti, '10.0.3.1')).stato).toBe(200);
      expect(await db.prisma.tentativoAccesso.count({ where: { chiave: 'account|luca.esposito' } })).toBe(0);
    } finally {
      await server.chiudi();
    }
  }, 60_000);
});

describe('password dimenticata, secondo passo', () => {
  it('nomi utente sempre diversi da un indirizzo: si ferma dopo 30 e non scrive righe nel registro', async () => {
    const server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, adesso: () => ora, limitatoreSuDatabase: true });
    try {
      const prima = await db.prisma.registroAttivita.count();
      const stati: number[] = [];
      for (let i = 0; i < 31; i++) {
        const r = await server.anonimo.chiama('POST', '/api/auth/reimposta', { username: `inventato${i}`, codice: '123456', nuova: 'UnaPasswordNuova77' }, da('10.0.4.1'));
        stati.push(r.stato);
      }
      expect(stati.slice(0, 30).every((s) => s === 400)).toBe(true);
      expect(stati[30]).toBe(429);
      expect(await db.prisma.registroAttivita.count()).toBe(prima);
    } finally {
      await server.chiudi();
    }
  }, 60_000);
});

describe('limitatore nel database con richieste in parallelo', () => {
  it('25 tentativi insieme sulla stessa chiave: ne passano 10 e il blocco sale di un livello solo', async () => {
    const limitatore = limitatoreSuDatabase(db.prisma, () => ora);
    const esiti = await Promise.allSettled(Array.from({ length: 25 }, () => limitatore.tentativo('prova|raffica')));
    expect(esiti.filter((e) => e.status === 'fulfilled')).toHaveLength(10);
    const riga = await db.prisma.tentativoAccesso.findUniqueOrThrow({ where: { chiave: 'prova|raffica' } });
    expect(riga.livello).toBe(1);
    expect(riga.bloccatoFino.getTime()).toBeGreaterThan(ora);
  });
});

describe('account di esempio e account degli amministratori', () => {
  let server: Awaited<ReturnType<typeof avviaServer>>;

  beforeAll(async () => {
    // "titolare" è il proprietario; "admin" (dei dati di esempio) è un amministratore come gli altri.
    await db.prisma.utente.create({
      data: { username: 'titolare', passwordHash: await creaImpronta('TitolareProva2026'), ruolo: 'ADMIN', attivo: true, passwordDaCambiare: false },
    });
    server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, proprietario: { username: 'titolare', email: 't@esempio.it' } });
  });

  afterAll(async () => {
    await server.chiudi();
  });

  /** Scheda (id e dati) del dipendente collegato all'account `username`. */
  async function schedaDi(username: string) {
    const u = await db.prisma.utente.findUniqueOrThrow({ where: { username }, include: { dipendente: true } });
    return u.dipendente!;
  }

  it('un account di esempio spento non si riaccende con la password pubblica', async () => {
    const titolare = await server.accedi('titolare', 'TitolareProva2026');
    await db.prisma.utente.update({ where: { username: 'chiara.ferrari' }, data: { attivo: false } });
    const { id } = await schedaDi('chiara.ferrari');
    const senza = await titolare.chiama('PUT', `/api/dipendenti/${id}/account`, { username: 'chiara.ferrari', attivo: true });
    expect(senza.stato).toBe(400);
    expect(senza.corpo.campi.password).toMatch(/pubblica/);
    expect((await db.prisma.utente.findUniqueOrThrow({ where: { username: 'chiara.ferrari' } })).attivo).toBe(false);
    const con = await titolare.chiama('PUT', `/api/dipendenti/${id}/account`, { username: 'chiara.ferrari', password: 'PasswordNuova2026', attivo: true });
    expect(con.stato).toBe(200);
    expect(con.corpo.attivo).toBe(true);
  });

  it('un amministratore non proprietario non tocca l\'account di un altro amministratore', async () => {
    // giulia.bianchi diventa amministratrice: "admin" non deve poter prendere il suo account.
    await db.prisma.utente.update({ where: { username: 'giulia.bianchi' }, data: { ruolo: 'ADMIN' } });
    const admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
    const giulia = await schedaDi('giulia.bianchi');
    const password = await admin.chiama('PUT', `/api/dipendenti/${giulia.id}/account`, { username: 'giulia.bianchi', password: 'PresaInMano2026xx', attivo: true });
    expect(password.stato).toBe(403);
    // Corpo della scheda come lo manda l'interfaccia, senza paghe (assenti = periodi invariati).
    const { id, matricola, nome, cognome, codiceFiscale, email: suaEmail, telefono, mansione, reparto, dataAssunzione, dataCessazione, tipoContratto, oreSettimanali, stato } = giulia;
    const scheda = { matricola, nome, cognome, codiceFiscale, email: suaEmail, telefono, mansione, reparto, dataAssunzione, dataCessazione, tipoContratto, oreSettimanali, stato };
    const email = await admin.chiama('PUT', `/api/dipendenti/${id}`, { ...scheda, email: 'intruso@esempio.it' });
    expect(email.stato).toBe(403);
    expect((await admin.chiama('POST', `/api/dipendenti/${id}/disattiva`, {})).stato).toBe(403);
    // Il resto della scheda (stessa email) HR lo modifica come prima.
    const altroCampo = await admin.chiama('PUT', `/api/dipendenti/${id}`, { ...scheda, telefono: '3331234567' });
    expect(altroCampo.stato).toBe(200);
    // Il proprietario sì.
    const titolare = await server.accedi('titolare', 'TitolareProva2026');
    expect((await titolare.chiama('PUT', `/api/dipendenti/${id}/account`, { username: 'giulia.bianchi', password: 'DaTitolare2026xx', attivo: true })).stato).toBe(200);
  });
});
