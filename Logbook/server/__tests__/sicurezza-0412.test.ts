// "><(((º> sabusabu <º)))><"
/**
 * Verifica di sicurezza del 04/12/2026: prova d'attacco su tutte le rotte delle API.
 * - senza login: ogni rotta protetta risponde 401;
 * - un dipendente sulle funzioni di HR: 403, mai un 2xx;
 * - un amministratore che non è proprietario né autorizzato all'import massivo: 403;
 * - dati di un altro dipendente (assenze, ore, calendario, file, note spese, segnalazioni): 403;
 * - campi che il dipendente non deve poter scegliere (dipendente, stato, ruolo, __proto__) ignorati;
 * - CSRF, cookie di sessione, uscita, percorsi di file, errori senza dettagli interni;
 * - file .xlsx "bomba" (pochi KB che diventano centinaia di MB): rifiutato subito.
 */
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CREDENZIALI_DEMO, semina } from '../../prisma/seed';
import { caricaLibro } from '../servizi/excel';
import { avviaServer, OGGI_PROVA, type ClientProva } from './client-prova';
import { creaDbProva, type DbProva } from './db-prova';

let db: DbProva;
let server: Awaited<ReturnType<typeof avviaServer>>;
let admin: ClientProva;
let mario: ClientProva;
let giulia: ClientProva;
let idMario: number;
let idGiulia: number;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

beforeAll(async () => {
  db = await creaDbProva();
  await semina(db.prisma, OGGI_PROVA);
  // "admin" è HR ma non proprietario e non autorizzato all'import massivo.
  server = await avviaServer(db.prisma, { oggi: () => OGGI_PROVA, proprietario: { username: 'titolare', email: 't@esempio.it' }, importMassivo: ['titolare'] });
  admin = await server.accedi(CREDENZIALI_DEMO.admin.username, CREDENZIALI_DEMO.admin.password);
  mario = await server.accedi('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti);
  giulia = await server.accedi('giulia.bianchi', CREDENZIALI_DEMO.passwordDipendenti);
  idMario = (await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Rossi' } })).id;
  idGiulia = (await db.prisma.dipendente.findFirstOrThrow({ where: { cognome: 'Bianchi' } })).id;
}, 60_000);

afterAll(async () => {
  await server.chiudi();
  await db.chiudi();
});

/** Rotte che richiedono il login (metodo, percorso). */
const PROTETTE: [string, string][] = [
  ['GET', '/api/dipendenti'], ['GET', '/api/dipendenti/1'], ['POST', '/api/dipendenti'], ['PUT', '/api/dipendenti/1'],
  ['GET', '/api/progetti'], ['GET', '/api/progetti/1'], ['POST', '/api/progetti'],
  ['GET', '/api/registrazioni'], ['PUT', '/api/registrazioni/giornata'], ['DELETE', '/api/registrazioni/1'],
  ['GET', '/api/calendario'], ['GET', '/api/assenze'], ['POST', '/api/assenze'], ['DELETE', '/api/assenze/1'],
  ['GET', '/api/festivita'], ['GET', '/api/importa/modello'], ['POST', '/api/importa/anteprima'],
  ['POST', '/api/esporta/mese'], ['POST', '/api/riepiloghi/dati'], ['GET', '/api/riepiloghi/modelli'],
  ['GET', '/api/import-massivo/modello'], ['POST', '/api/import-massivo/documento/conferma'],
  ['GET', '/api/dashboard'], ['GET', '/api/file/1'], ['POST', '/api/file'], ['GET', '/api/attestati'],
  ['GET', '/api/documenti-dipendente'], ['GET', '/api/impostazioni'], ['GET', '/api/documenti-progetto'],
  ['GET', '/api/note-progetto'], ['GET', '/api/segnalazioni'], ['GET', '/api/proprietario/stato'],
  ['POST', '/api/proprietario/backup'], ['GET', '/api/mesi-chiusi'], ['GET', '/api/saldi'],
  ['GET', '/api/costi-progetti'], ['GET', '/api/timbrature/mie'], ['POST', '/api/timbrature/entrata'],
  ['GET', '/api/squadra'], ['GET', '/api/note-spese'], ['GET', '/api/registro'],
];

/** Funzioni riservate ad HR: un dipendente deve ricevere 403. */
const SOLO_HR: [string, string, unknown?][] = [
  ['GET', '/api/dipendenti/prossima-matricola'], ['GET', '/api/dipendenti/mansioni'],
  ['POST', '/api/dipendenti', { nome: 'X', cognome: 'Y' }], ['PUT', '/api/dipendenti/ID_MARIO', { nome: 'Hacker' }],
  ['POST', '/api/dipendenti/ID_GIULIA/disattiva'], ['POST', '/api/dipendenti/ID_GIULIA/riattiva'],
  ['PUT', '/api/dipendenti/ID_MARIO/account', { ruolo: 'ADMIN' }],
  ['POST', '/api/progetti', { codice: 'X', nome: 'X' }], ['PUT', '/api/progetti/1', { nome: 'X' }],
  ['GET', '/api/progetti/1/dipendenti'], ['POST', '/api/progetti/1/dipendenti', { dipendenteId: 1 }],
  ['PUT', '/api/progetti/1/dipendenti/ID_MARIO/caposquadra', { caposquadra: true }],
  ['DELETE', '/api/progetti/1/dipendenti/ID_GIULIA'],
  ['PUT', '/api/registrazioni/giornata', { dipendenteId: 'ID_MARIO', data: OGGI_PROVA, fasce: [] }],
  ['POST', '/api/registrazioni/blocco', {}], ['DELETE', '/api/registrazioni/1'],
  ['POST', '/api/assenze/1/decisione', { stato: 'APPROVATA' }],
  ['POST', '/api/festivita', { data: '2026-12-31', nome: 'X' }], ['DELETE', '/api/festivita/1'],
  ['POST', '/api/festivita/carica-nazionali', { anno: 2027 }],
  ['GET', '/api/importa/modello'], ['POST', '/api/importa/anteprima'], ['POST', '/api/importa/conferma'],
  ['POST', '/api/esporta/riepilogo', {}], ['POST', '/api/esporta/consulente', {}], ['POST', '/api/esporta/consulente-csv', {}],
  ['POST', '/api/esporta/calendario', {}], ['POST', '/api/esporta/mese', {}], ['POST', '/api/esporta/mese/calendario', {}],
  ['POST', '/api/esporta/mese/giorni', {}], ['POST', '/api/esporta/progetti', {}],
  ['POST', '/api/riepiloghi/dati', {}], ['POST', '/api/riepiloghi/excel', {}], ['GET', '/api/riepiloghi/modelli'],
  ['PUT', '/api/riepiloghi/modelli', {}], ['DELETE', '/api/riepiloghi/modelli/1'],
  ['GET', '/api/import-massivo/modello'], ['POST', '/api/import-massivo/leggi'], ['POST', '/api/import-massivo/anteprima'],
  ['POST', '/api/import-massivo/conferma'], ['POST', '/api/import-massivo/documento/anteprima'], ['POST', '/api/import-massivo/documento/conferma'],
  ['GET', '/api/attestati'], ['POST', '/api/attestati', {}], ['PUT', '/api/attestati/1', {}], ['DELETE', '/api/attestati/1'],
  ['GET', '/api/documenti-dipendente'], ['POST', '/api/documenti-dipendente', {}], ['DELETE', '/api/documenti-dipendente/1'],
  ['GET', '/api/impostazioni'], ['PUT', '/api/impostazioni/avvisi', {}], ['POST', '/api/impostazioni/avvisi/prova'],
  ['PUT', '/api/impostazioni/skytower', {}], ['DELETE', '/api/impostazioni/skytower'], ['POST', '/api/impostazioni/skytower/prova'],
  ['GET', '/api/impostazioni/skytower/commesse'],
  ['PATCH', '/api/documenti-progetto/1/revisione', {}], ['DELETE', '/api/documenti-progetto/1'], ['POST', '/api/documenti-progetto/1/skytower'],
  ['GET', '/api/note-progetto'], ['POST', '/api/note-progetto', {}], ['DELETE', '/api/note-progetto/1'],
  ['PATCH', '/api/segnalazioni/1', { stato: 'CHIUSA' }],
  ['POST', '/api/proprietario/dati-esempio'], ['POST', '/api/proprietario/cancellazione/codice'], ['POST', '/api/proprietario/cancellazione', {}],
  ['POST', '/api/proprietario/backup'], ['GET', '/api/proprietario/account'], ['PUT', '/api/proprietario/account/1/ruolo', { ruolo: 'ADMIN' }],
  ['GET', '/api/mesi-chiusi/2026-11/controllo'], ['POST', '/api/mesi-chiusi', { mese: '2026-10' }], ['DELETE', '/api/mesi-chiusi/2026-10'],
  ['PUT', '/api/saldi/ID_MARIO', {}], ['DELETE', '/api/saldi/ID_MARIO'],
  ['GET', '/api/costi-progetti'], ['GET', '/api/costi-progetti/1'], ['PUT', '/api/costi-progetti/1/preventivo', {}],
  ['GET', '/api/timbrature'], ['POST', '/api/timbrature/1/conferma'], ['POST', '/api/timbrature/1/rifiuta'],
  ['POST', '/api/note-spese/1/decisione', { stato: 'APPROVATA' }], ['POST', '/api/note-spese/1/rimborsata'],
  ['GET', '/api/registro'],
];

/** Login con fetch e invio di un corpo JSON scritto a mano (il client di prova lo manderebbe come byte). */
async function jsonGrezzo(username: string, password: string, metodo: string, percorso: string, corpo: string) {
  const login = await server.anonimo.chiama('POST', '/api/auth/login', { username, password });
  const cookie = (login.intestazioni.get('set-cookie') ?? '').split(';')[0];
  const r = await fetch(server.base + percorso, { method: metodo, headers: { Cookie: cookie, 'X-Logbook': '1', 'Content-Type': 'application/json' }, body: corpo });
  const testo = await r.text();
  return { stato: r.status, testo };
}

const sostituisci = (testo: string) => testo.replaceAll('ID_MARIO', String(idMario)).replaceAll('ID_GIULIA', String(idGiulia));
const corpoCon = (corpo: unknown) => (corpo === undefined ? undefined : JSON.parse(sostituisci(JSON.stringify(corpo)).replace(`"${idMario}"`, String(idMario))));

describe('controllo degli accessi su tutte le rotte', () => {
  it('senza login ogni rotta protetta risponde 401', async () => {
    const sbagliate: string[] = [];
    for (const [metodo, percorso] of PROTETTE) {
      const r = await server.anonimo.chiama(metodo, percorso, metodo === 'GET' ? undefined : {});
      if (r.stato !== 401) sbagliate.push(`${metodo} ${percorso} → ${r.stato}`);
    }
    expect(sbagliate).toEqual([]);
  }, 60_000);

  it('un dipendente non arriva a nessuna funzione di HR (403, niente cambia nel database)', async () => {
    const prima = await Promise.all([db.prisma.dipendente.count(), db.prisma.progetto.count(), db.prisma.registrazioneOraria.count(), db.prisma.utente.count({ where: { ruolo: 'ADMIN' } })]);
    const sbagliate: string[] = [];
    for (const [metodo, percorso, corpo] of SOLO_HR) {
      const r = await mario.chiama(metodo, sostituisci(percorso), corpoCon(corpo));
      if (r.stato !== 403) sbagliate.push(`${metodo} ${percorso} → ${r.stato}`);
    }
    expect(sbagliate).toEqual([]);
    const dopo = await Promise.all([db.prisma.dipendente.count(), db.prisma.progetto.count(), db.prisma.registrazioneOraria.count(), db.prisma.utente.count({ where: { ruolo: 'ADMIN' } })]);
    expect(dopo).toEqual(prima);
    expect((await db.prisma.dipendente.findUniqueOrThrow({ where: { id: idMario } })).nome).not.toBe('Hacker');
  }, 60_000);

  it("un amministratore che non è proprietario né autorizzato non usa proprietario e import massivo", async () => {
    for (const [metodo, percorso] of [
      ['POST', '/api/proprietario/backup'], ['GET', '/api/proprietario/account'], ['POST', '/api/proprietario/dati-esempio'],
      ['PUT', '/api/proprietario/account/1/ruolo'], ['GET', '/api/import-massivo/modello'], ['POST', '/api/import-massivo/documento/conferma'],
    ]) {
      const r = await admin.chiama(metodo, percorso, metodo === 'GET' ? undefined : { ruolo: 'ADMIN' });
      expect(r.stato, `${metodo} ${percorso}`).toBe(403);
    }
  });
});

describe('dati degli altri dipendenti', () => {
  it('Mario non legge ore, calendario, assenze, saldi, segnalazioni e scheda di Giulia', async () => {
    for (const percorso of [
      `/api/dipendenti/${idGiulia}`, `/api/registrazioni?dipendenteId=${idGiulia}&da=2026-11-01&a=2026-11-30`,
      `/api/calendario?dipendenteId=${idGiulia}&da=2026-11-01&a=2026-11-30`, `/api/assenze?dipendenteId=${idGiulia}`,
      `/api/segnalazioni?dipendenteId=${idGiulia}`, `/api/progetti?assegnatiA=${idGiulia}`,
    ]) {
      const r = await mario.chiama('GET', percorso);
      expect(r.stato, percorso).toBe(403);
    }
    // Elenchi "liberi": contengono solo Mario.
    const dipendenti = await mario.chiama('GET', '/api/dipendenti');
    expect(dipendenti.corpo.map((d: { id: number }) => d.id)).toEqual([idMario]);
    const saldi = await mario.chiama('GET', '/api/saldi');
    expect(JSON.stringify(saldi.corpo)).not.toContain(`"dipendenteId":${idGiulia}`);
  });

  it('assenza, nota spese e file di Giulia: Mario non li vede, non li modifica, non li cancella', async () => {
    const file = await giulia.chiama('POST', '/api/file', undefined, { grezzo: PDF, intestazioni: { 'X-Nome-File': 'certificato.pdf' } });
    expect(file.stato).toBe(201);
    const fileId = file.corpo.id;
    const assenza = await giulia.chiama('POST', '/api/assenze', { tipo: 'FERIE', dataInizio: '2027-02-01', dataFine: '2027-02-02', fileId });
    expect(assenza.stato).toBe(201);
    const nota = await giulia.chiama('POST', '/api/note-spese', { data: '2026-11-20', categoria: 'ALTRO', importoCent: 1000, descrizione: 'prova', fileId: (await giulia.chiama('POST', '/api/file', undefined, { grezzo: PDF, intestazioni: { 'X-Nome-File': 's.pdf' } })).corpo.id });
    const segn = await giulia.chiama('POST', '/api/segnalazioni', { data: '2026-11-20', testo: 'prova' });

    expect((await mario.chiama('GET', `/api/file/${fileId}`)).stato).toBe(403);
    expect((await mario.chiama('GET', `/api/assenze/${assenza.corpo.id}`)).stato).toBe(403);
    expect((await mario.chiama('PUT', `/api/assenze/${assenza.corpo.id}`, { tipo: 'FERIE', dataInizio: '2027-02-01', dataFine: '2027-02-05' })).stato).toBe(403);
    expect((await mario.chiama('DELETE', `/api/assenze/${assenza.corpo.id}`)).stato).toBe(403);
    if (nota.stato === 201) {
      expect((await mario.chiama('PUT', `/api/note-spese/${nota.corpo.id}`, { data: '2026-11-20', categoria: 'ALTRO', importoCent: 999999, descrizione: 'x' })).stato).toBe(403);
      expect((await mario.chiama('DELETE', `/api/note-spese/${nota.corpo.id}`)).stato).toBe(403);
    }
    if (segn.stato === 201) expect((await mario.chiama('DELETE', `/api/segnalazioni/${segn.corpo.id}`)).stato).toBe(403);
    // Mario non può nemmeno allegare il file di Giulia a una sua assenza.
    const furto = await mario.chiama('POST', '/api/assenze', { tipo: 'FERIE', dataInizio: '2027-03-01', dataFine: '2027-03-01', fileId });
    expect(furto.stato).toBeGreaterThanOrEqual(400);
    expect(await db.prisma.assenza.count({ where: { id: assenza.corpo.id } })).toBe(1);
  });

  it('i campi che il dipendente non sceglie vengono ignorati (dipendente, stato, ruolo, __proto__)', async () => {
    const r = await mario.chiama('POST', '/api/assenze', { tipo: 'FERIE', dataInizio: '2027-04-01', dataFine: '2027-04-01', dipendenteId: idGiulia, stato: 'APPROVATA' });
    expect([201, 403]).toContain(r.stato);
    if (r.stato === 201) {
      expect(r.corpo.dipendenteId).toBe(idMario);
      expect(r.corpo.stato).toBe('RICHIESTA');
    }
    const grezzo = '{"tipo":"FERIE","dataInizio":"2027-04-02","dataFine":"2027-04-02","__proto__":{"ruolo":"ADMIN"},"constructor":{"prototype":{"ruolo":"ADMIN"}}}';
    const p = await jsonGrezzo('mario.rossi', CREDENZIALI_DEMO.passwordDipendenti, 'POST', '/api/assenze', grezzo);
    expect(p.stato).toBeLessThan(500);
    if (p.stato === 201) expect(JSON.parse(p.testo).dipendenteId).toBe(idMario);
    expect(({} as Record<string, unknown>).ruolo).toBeUndefined();
    expect((await mario.chiama('GET', '/api/impostazioni')).stato).toBe(403);
  });
});

describe('sessione, CSRF ed errori', () => {
  it('una richiesta che modifica senza intestazione di sicurezza è respinta anche col login', async () => {
    const r = await admin.chiama('POST', '/api/festivita', { data: '2026-12-31', descrizione: 'CSRF' }, { senzaCsrf: true });
    expect(r.stato).toBe(403);
    expect(await db.prisma.festivita.count({ where: { descrizione: 'CSRF' } })).toBe(0);
  });

  it('cookie di sessione HttpOnly e SameSite; dopo l\'uscita non vale più', async () => {
    const login = await server.anonimo.chiama('POST', '/api/auth/login', { username: 'giulia.bianchi', password: CREDENZIALI_DEMO.passwordDipendenti });
    const setCookie = login.intestazioni.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=(Lax|Strict)/i);
    const cookie = setCookie.split(';')[0];
    const chiama = (metodo: string, percorso: string) => fetch(server.base + percorso, { method: metodo, headers: { Cookie: cookie, 'X-Logbook': '1' } });
    expect((await chiama('GET', '/api/auth/io')).status).toBe(200);
    expect((await chiama('POST', '/api/auth/logout')).status).toBeLessThan(300);
    expect((await chiama('GET', '/api/dashboard')).status).toBe(401);
  });

  it('cookie inventato o manomesso: non collegato', async () => {
    for (const cookie of ['logbook_sessione=1', 'logbook_sessione=../../etc/passwd', `logbook_sessione=${'a'.repeat(5000)}`, "logbook_sessione=' OR 1=1 --"]) {
      const r = await fetch(server.base + '/api/dashboard', { headers: { Cookie: cookie } });
      expect(r.status, cookie.slice(0, 40)).toBe(401);
    }
  });

  it('login: stesso messaggio per utente inesistente e password sbagliata', async () => {
    const a = await server.anonimo.chiama('POST', '/api/auth/login', { username: 'nessuno.qui', password: 'Sbagliata123!' });
    const b = await server.anonimo.chiama('POST', '/api/auth/login', { username: 'giulia.bianchi', password: 'Sbagliata123!' });
    expect(a.stato).toBe(b.stato);
    expect(a.corpo.errore).toBe(b.corpo.errore);
  });

  it('id e percorsi strani: 400 o 404, mai 500 né file del server', async () => {
    for (const percorso of ['/api/file/..%2F..%2Fpackage.json', '/api/file/1e309', '/api/file/-1', '/api/dipendenti/0x10', "/api/progetti/1'%20OR%20'1'='1", '/api/file/%00']) {
      const r = await admin.chiama('GET', percorso);
      expect([400, 403, 404], percorso).toContain(r.stato);
      expect(JSON.stringify(r.corpo)).not.toMatch(/"name"\s*:\s*"logbook"|at \w+ \(|node_modules|prisma\./i);
    }
  });

  it('JSON malformato o enorme: errore pulito, senza dettagli interni', async () => {
    const { username, password } = CREDENZIALI_DEMO.admin;
    const rotto = await jsonGrezzo(username, password, 'POST', '/api/festivita', '{"data":');
    expect(rotto.stato).toBe(400);
    expect(rotto.testo).not.toMatch(/at \w+ \(|node_modules|SyntaxError|\n/);
    const enorme = await jsonGrezzo(username, password, 'POST', '/api/festivita', JSON.stringify({ descrizione: 'x'.repeat(2_000_000) }));
    expect(enorme.stato).toBe(413);
  });
});

describe('file Excel "bomba"', () => {
  /** Un .xlsx di pochi KB con un foglio che, scompattato, pesa `mb` megabyte. */
  async function bomba(mb: number): Promise<Buffer> {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
    zip.file('xl/worksheets/sheet1.xml', ' '.repeat(mb * 1024 * 1024));
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  }

  it('è rifiutato subito, senza scompattarlo tutto in memoria', async () => {
    const file = await bomba(300);
    expect(file.length).toBeLessThan(1024 * 1024);
    const t = performance.now();
    await expect(caricaLibro(file)).rejects.toThrow(/troppo grande/);
    expect(performance.now() - t).toBeLessThan(3000);
    // Import classico: l'anteprima risponde con l'errore del file; import massivo: 400.
    const r = await admin.chiama('POST', '/api/importa/anteprima', undefined, { grezzo: file });
    expect(r.corpo.importabile).toBe(false);
    expect(r.corpo.erroreFile).toMatch(/troppo grande/);
    const conferma = await admin.chiama('POST', '/api/importa/conferma', undefined, { grezzo: file });
    expect(conferma.stato).toBe(400);
  }, 60_000);
});
