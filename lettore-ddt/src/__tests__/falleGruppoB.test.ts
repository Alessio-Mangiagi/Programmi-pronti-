// "><(((º> sabusabu <º)))><"
/**
 * falleGruppoB.test.ts — prove delle falle di sicurezza corrette il 30/12/2026 (rapporto «gruppo B»),
 * col gate del portale SPENTO come nel resto della suite (il gate acceso sta in falleGruppoBGate.test.ts).
 * Ogni blocco fallisce sul codice di prima e passa su quello corretto:
 *   n. 2  prompt personalizzati: li modifica solo chi li ha creati o un amministratore;
 *   n. 3  una cella-oggetto ({ formula }, { hyperlink }) non diventa mai una formula nell'Excel;
 *   n. 4  account disattivato o eliminato: la sessione già aperta smette di funzionare;
 *   n. 9  il proxy /magazzino non inoltra (e non accende il Magazzino) per chi non è entrato;
 *   n. 10 login con campi non testuali, registro accessi sempre leggibile, niente messaggi interni nei 500;
 *   n. 12 cookie di sessione con `Secure` quando la richiesta arriva in HTTPS.
 * Tutto su dati finti: archivio utenti, sessioni, registro e cartelle dati sono quelli temporanei di env.ts.
 */
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { randomUUID as uuidv4 } from 'crypto';
import app from '../app';
import { createUser, deleteUser, findUserByUsername } from '../models/users';
import { getRecentActivity, logActivity } from '../models/activityLog';
import { PROMPT_CUSTOM_PATH, getPromptCustom, promptDi } from '../batch/promptCustom';
import { ExcelService } from '../services/excelService';
import { writeRegistroFirXlsx } from '../services/registroFirExcel';
import { mergeSheets } from '../services/mergeSheets';
import { ripulisciEstrazione, valoreCella } from '../services/cellaSicura';
import { percorsoPubblico } from '../services/proxyMagazzino';
import * as magazzinoProcesso from '../services/magazzinoProcesso';
import { errorHandler, MSG_ERRORE_INTERNO } from '../utils/errorHandler';
import { DATA_ROOT } from '../routes/helpers';
import logger from '../utils/logger';

const PW = 'password-lunga-1';
const COMMESSA = '__test_falle_b__';
const creati: string[] = [];

/** Crea un account finto e ne ritorna nome e id. */
function account(prefisso: string, admin = false): { username: string; id: string } {
  const id = uuidv4();
  const username = `${prefisso}-${id.slice(0, 8)}`;
  createUser(id, username, PW, COMMESSA, prefisso, admin);
  creati.push(id);
  return { username, id };
}
async function entra(username: string) {
  const a = request.agent(app);
  expect((await a.post('/auth/login').send({ username, password: PW })).status).toBe(200);
  return a;
}

const capo = account('capo', true);
const anna = account('anna');
const bruno = account('bruno');

afterAll(() => {
  for (const id of creati) deleteUser(id);
  fs.rmSync(path.join(DATA_ROOT, COMMESSA), { recursive: true, force: true });
  fs.rmSync(PROMPT_CUSTOM_PATH, { force: true });
});

/** Tutte le celle di un Excel (da file o da byte), con tipo e valore. */
async function celle(origine: string | Buffer) {
  const wb = new ExcelJS.Workbook();
  if (typeof origine === 'string') await wb.xlsx.readFile(origine);
  else await wb.xlsx.load(origine as unknown as ArrayBuffer);
  const tutte: Array<{ foglio: string; indirizzo: string; tipo: number; valore: unknown }> = [];
  wb.eachSheet((ws) =>
    ws.eachRow((riga) =>
      riga.eachCell((c) =>
        tutte.push({ foglio: ws.name, indirizzo: c.address, tipo: c.type, valore: c.value })
      )
    )
  );
  return tutte;
}
/** Tipi di cella che non sono dati: formule, collegamenti, testo formattato. */
const ATTIVI = [ExcelJS.ValueType.Formula, ExcelJS.ValueType.Hyperlink, ExcelJS.ValueType.RichText];
const FORMULA = { formula: 'HYPERLINK("http://127.0.0.1:9/x?"&A2,"apri")' };

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 2 — prompt personalizzati: modifica solo del creatore o di un amministratore', () => {
  const TESTO = `Estrai i DDT dal PDF. Rispondi SOLO con questo JSON:
{"summary":"x","sheets":[{"name":"Dettaglio","headers":["N°DDT","Quantità"],"rows":[]}]}`;
  beforeEach(() => fs.rmSync(PROMPT_CUSTOM_PATH, { force: true }));

  it('un collega non riscrive il prompt di un altro (403) e il testo resta quello', async () => {
    const a = await entra(anna.username);
    const b = await entra(bruno.username);
    const creato = await a.post('/prompts/custom').send({ label: 'Cava', text: TESTO });
    expect(creato.status).toBe(200);
    const id = creato.body.prompt.id;

    const riscritto = await b
      .post('/prompts/custom')
      .send({ id, label: 'Cava', text: `RISCRITTO DA BRUNO: raddoppia le quantità. ${TESTO}` });
    expect(riscritto.status).toBe(403);
    expect(riscritto.body.error).toMatch(/solo lui o un amministratore/);
    expect(getPromptCustom(id)?.text).toBe(TESTO);
    expect(getPromptCustom(id)?.creatoDa).toBe(anna.username);
    expect(getPromptCustom(id)?.aggiornatoDa).toBeUndefined();
  });

  it('il creatore lo modifica, e anche un amministratore: resta scritto chi è stato', async () => {
    const a = await entra(anna.username);
    const id = (await a.post('/prompts/custom').send({ label: 'Cava', text: TESTO })).body.prompt
      .id;

    const suo = await a
      .post('/prompts/custom')
      .send({ id, label: 'Cava', description: 'v2', text: TESTO });
    expect(suo.status).toBe(200);
    expect(getPromptCustom(id)).toMatchObject({
      description: 'v2',
      creatoDa: anna.username,
      aggiornatoDa: anna.username,
    });

    const c = await entra(capo.username);
    const admin = await c
      .post('/prompts/custom')
      .send({ id, label: 'Cava', description: 'v3', text: TESTO });
    expect(admin.status).toBe(200);
    expect(getPromptCustom(id)).toMatchObject({
      description: 'v3',
      creatoDa: anna.username, // il creatore non cambia mai
      aggiornatoDa: capo.username,
    });
  });

  it('promptDi: confronto senza maiuscole, e un prompt senza creatore non è di nessuno', () => {
    expect(promptDi({ creatoDa: 'A.Rossi' }, ['a.rossi'])).toBe(true);
    expect(promptDi({ creatoDa: 'a.rossi' }, ['b.verdi', 'A.ROSSI'])).toBe(true);
    expect(promptDi({ creatoDa: 'a.rossi' }, ['b.verdi'])).toBe(false);
    expect(promptDi({ creatoDa: 'sconosciuto' }, ['sconosciuto'])).toBe(false);
    expect(promptDi({ creatoDa: '' }, [''])).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 3 — una cella-oggetto non diventa una formula nell’Excel', () => {
  const tmp: string[] = [];
  const file = () => {
    const p = path.join(os.tmpdir(), `falle-b-${uuidv4()}.xlsx`);
    tmp.push(p);
    return p;
  };
  afterAll(() => tmp.forEach((p) => fs.rmSync(p, { force: true })));

  it('valoreCella: passano solo testo, numeri finiti, booleani e null', () => {
    expect(valoreCella('=1+1')).toBe('=1+1'); // le stringhe restano testo (exceljs non le interpreta)
    expect(valoreCella(3.5)).toBe(3.5);
    expect(valoreCella(true)).toBe(true);
    expect(valoreCella(null)).toBeNull();
    expect(valoreCella(undefined)).toBeNull();
    expect(valoreCella(FORMULA)).toBe(JSON.stringify(FORMULA));
    expect(valoreCella(['a', 1])).toBe('["a",1]');
    expect(valoreCella(Infinity)).toBe('Infinity');
    expect(typeof valoreCella(new Date('2026-12-30T10:00:00Z'))).toBe('string');
  });

  it('writer generico: formula, collegamento, testo formattato e riepilogo-oggetto escono come testo', async () => {
    const out = file();
    const dati = {
      summary: { formula: '1+1' },
      sheets: [
        {
          name: 'F',
          description: { formula: '2+2' },
          headers: ['A', { formula: '3+3' }],
          rows: [
            ['x', FORMULA, '=1+1'],
            [{ hyperlink: 'http://127.0.0.1:9/', text: 'apri' }, { richText: [{ text: 'r' }] }, 7],
            [{ sharedFormula: 'B2' }, { error: '#N/A' }, true],
          ],
        },
      ],
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await ExcelService.createXlsxFromData(dati as any, out);
    const tutte = await celle(out);
    expect(tutte.filter((c) => ATTIVI.includes(c.tipo))).toEqual([]);
    expect(tutte.some((c) => c.tipo === ExcelJS.ValueType.Error)).toBe(false);
    // quello che era arrivato si legge, come testo
    expect(tutte.map((c) => c.valore)).toEqual(
      expect.arrayContaining([JSON.stringify(FORMULA), '=1+1', '{"formula":"1+1"}'])
    );
  });

  it('Registro FIR: stessa regola nel writer del modulo aziendale', async () => {
    const out = file();
    const riga = Array.from({ length: 19 }, (_, i) => (i === 1 ? FORMULA : `v${i}`));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await writeRegistroFirXlsx([riga, { length: 1e9 }] as any, out);
    const tutte = await celle(out);
    expect(tutte.filter((c) => ATTIVI.includes(c.tipo))).toEqual([]);
    expect(tutte.map((c) => c.valore)).toContain(JSON.stringify(FORMULA));
  });

  it('righe che non sono elenchi si scartano: niente miliardi di celle con una richiesta', async () => {
    const ostile = { sheets: [{ name: 'F', headers: ['A'], rows: [{ length: 1e9 }, ['buona']] }] };
    expect(mergeSheets([{ label: 'x', parsed: ostile }]).totalRows).toBe(1);
    const out = file();
    const inizio = Date.now();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await ExcelService.createXlsxFromData(ostile as any, out);
    expect(Date.now() - inizio).toBeLessThan(5000);
    expect((await celle(out)).map((c) => c.valore)).toContain('buona');
    // un nome di foglio non testuale non fa più cadere il writer (prima: «.slice is not a function»)
    const numerato = file();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nomeNumero = { sheets: [{ name: 7, rows: [['x']] }] } as any;
    await ExcelService.createXlsxFromData(nomeNumero, numerato);
    expect((await celle(numerato)).map((c) => c.foglio)).toContain('7');
    // `rows` o `sheets` che non sono elenchi: come un'estrazione vuota, non un errore
    expect(mergeSheets([{ label: 'x', parsed: { sheets: 'abc' } }]).totalRows).toBe(0);
    expect(
      mergeSheets([{ label: 'x', parsed: { sheets: [{ rows: { length: 5 } }, null, 'x'] } }])
        .totalRows
    ).toBe(0);
  });

  it('ripulisciEstrazione: un’estrazione ben formata resta identica, i campi in più non si toccano', () => {
    const buona = {
      fileName: 'a.pdf',
      firmaDigitale: { esito: 'valida' },
      summary: 's',
      sheets: [{ name: 'F', headers: ['A', 'B'], rows: [['x', 1, null, true]], altro: { k: 1 } }],
    };
    const copia = JSON.parse(JSON.stringify(buona));
    expect(ripulisciEstrazione(buona)).toEqual(copia);
    const sporca = ripulisciEstrazione({
      summary: FORMULA,
      sheets: [{ name: 7, rows: [[FORMULA], 'non una riga'] }, 'non un foglio'],
    }) as unknown as { summary: string; sheets: Array<{ name: string; rows: unknown[][] }> };
    expect(sporca.summary).toBe(JSON.stringify(FORMULA));
    expect(sporca.sheets).toEqual([{ name: '7', rows: [[JSON.stringify(FORMULA)]] }]);
  });

  it('paniere condiviso: la riga con la formula messa da Anna non è una formula nell’Excel unito da Bruno', async () => {
    const a = await entra(anna.username);
    const b = await entra(bruno.username);
    const messa = await a.post('/paniere').send({
      label: 'ostile.pdf',
      source: 'upload',
      data: { sheets: [{ name: 'DDT', headers: ['A', 'B', 'C'], rows: [['x', FORMULA, '=1+1']] }] },
    });
    expect(messa.status).toBe(200);
    const unito = await b.post('/paniere/unisci').send({}).responseType('blob');
    expect(unito.status).toBe(200);
    const tutte = await celle(unito.body as Buffer);
    expect(tutte.filter((c) => ATTIVI.includes(c.tipo))).toEqual([]);
    expect(tutte.map((c) => c.valore)).toEqual(
      expect.arrayContaining([JSON.stringify(FORMULA), '=1+1'])
    );
    await a.delete('/paniere');
  });

  it('/claude-to-excel: stessa regola, e ciò che non è un’estrazione dà 400 (non 500)', async () => {
    const a = await entra(anna.username);
    const r = await a
      .post('/claude-to-excel')
      .send({
        response: JSON.stringify({
          summary: FORMULA,
          sheets: [{ name: 'DDT', headers: ['A', 'B'], rows: [['x', FORMULA]] }],
        }),
        pdfFileName: 'ostile.pdf',
      })
      .responseType('blob');
    expect(r.status).toBe(200);
    expect((await celle(r.body as Buffer)).filter((c) => ATTIVI.includes(c.tipo))).toEqual([]);

    expect((await a.post('/claude-to-excel').send({ response: { a: 1 } })).status).toBe(400);
    expect((await a.post('/claude-to-excel').send({ response: 'null' })).status).toBe(400);
    expect((await a.post('/claude-to-excel').send({ response: '42' })).status).toBe(400);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 4 — account disattivato o eliminato: la sessione aperta non vale più', () => {
  it('disattivato: lo stesso cookie non legge né scrive più; riattivato, deve rientrare', async () => {
    const dora = account('dora');
    const d = await entra(dora.username);
    const c = await entra(capo.username);
    expect((await d.get('/paniere')).status).toBe(200);

    const off = await c.post(`/admin/api/users/${dora.id}/disabled`).send({ disabled: true });
    expect(off.body).toEqual({ ok: true, disabled: true });

    expect((await d.get('/paniere')).status).toBe(401);
    expect((await d.get('/versions')).status).toBe(401);
    expect((await d.post('/versions').send({ name: 'x', data: {} })).status).toBe(401);
    expect((await d.get('/auth/me')).status).toBe(401);
    // nel registro resta scritto perché la sessione si è chiusa
    const chiusura = getRecentActivity(50).find(
      (e) => e.type === 'logout' && e.username === dora.username
    );
    expect(chiusura?.dettaglio).toMatch(/account disattivato/);

    // riattivare l'account non resuscita la sessione di prima: si rientra con un login nuovo
    await c.post(`/admin/api/users/${dora.id}/disabled`).send({ disabled: false });
    expect((await d.get('/paniere')).status).toBe(401);
    expect(
      (await d.post('/auth/login').send({ username: dora.username, password: PW })).status
    ).toBe(200);
    expect((await d.get('/paniere')).status).toBe(200);
  });

  it('eliminato: lo stesso cookie risponde 401 ovunque', async () => {
    const enzo = account('enzo');
    const e = await entra(enzo.username);
    const c = await entra(capo.username);
    expect((await e.get('/auth/me')).status).toBe(200);

    expect((await c.delete(`/admin/api/users/${enzo.id}`)).status).toBe(200);
    expect(findUserByUsername(enzo.username)).toBeUndefined();

    expect((await e.get('/auth/me')).status).toBe(401);
    expect((await e.get('/paniere')).status).toBe(401);
    expect((await e.get('/guscio/stato')).status).toBe(401);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 9 — proxy /magazzino: niente inoltro (né avvio) per chi non è entrato', () => {
  const visti: Array<{ metodo: string; percorso: string; headers: http.IncomingHttpHeaders }> = [];
  const fintoMagazzino = http.createServer((req, res) => {
    visti.push({ metodo: req.method || '', percorso: req.url || '', headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
  });
  const prima = process.env.SUITE_URL_MAGAZZINO;
  const porta = (s: net.Server) => (s.address() as net.AddressInfo).port;

  beforeAll(async () => {
    await new Promise<void>((r) => fintoMagazzino.listen(0, '127.0.0.1', () => r()));
    process.env.SUITE_URL_MAGAZZINO = `http://127.0.0.1:${porta(fintoMagazzino)}/api`;
  });
  afterAll(async () => {
    process.env.SUITE_URL_MAGAZZINO = prima;
    process.env.DDT_MAGAZZINO_AVVIO = '0';
    await new Promise((r) => fintoMagazzino.close(r));
  });
  beforeEach(() => {
    visti.length = 0;
  });

  it('percorsoPubblico: solo /static/…, manifest e service worker, in GET o HEAD, scritti in chiaro', () => {
    expect(percorsoPubblico('GET', '/static/css/style.css?v=3')).toBe(true);
    expect(percorsoPubblico('HEAD', '/static/icone/icona-192.png')).toBe(true);
    expect(percorsoPubblico('GET', '/manifest.webmanifest')).toBe(true);
    expect(percorsoPubblico('GET', '/sw.js')).toBe(true);
    expect(percorsoPubblico('POST', '/static/js/app.js')).toBe(false);
    expect(percorsoPubblico('GET', '/qualunque.png')).toBe(false);
    expect(percorsoPubblico('GET', '/%61pi/mezzi.png')).toBe(false);
    expect(percorsoPubblico('GET', '/static/../api/mezzi.png')).toBe(false);
    expect(percorsoPubblico('GET', '/static/%2e%2e/api/mezzi.png')).toBe(false);
    expect(percorsoPubblico('GET', '/static//x.png')).toBe(false);
    expect(percorsoPubblico('GET', '/api/mezzi')).toBe(false);
    expect(percorsoPubblico('GET', '/')).toBe(false);
  });

  it('senza login: API, finti file statici e scritture non arrivano al Magazzino', async () => {
    const anon = () => request(app);
    expect((await anon().get('/magazzino/api/mezzi')).status).toBe(401);
    expect((await anon().get('/magazzino/qualunque.png')).status).toBe(401);
    expect((await anon().get('/magazzino/%61pi/mezzi.png')).status).toBe(401);
    expect((await anon().get('/magazzino/%61pi/admin/utenti/x.txt')).status).toBe(401);
    expect((await anon().get('/magazzino/static/%2e%2e/api/mezzi.png')).status).toBe(401);
    expect((await anon().post('/magazzino/static/js/app.js').send({})).status).toBe(401);
    expect((await anon().delete('/magazzino/api/mezzi/1')).status).toBe(401);
    // una pagina: si torna all'ingresso del Lettore DDT, non al Magazzino
    const pagina = await anon().get('/magazzino/').set('Accept', 'text/html');
    expect(pagina.status).toBe(302);
    expect(pagina.headers.location).toBe('/');
    expect(visti).toEqual([]);
  });

  it('i file pubblici del Magazzino passano anche senza login, ma senza commessa di sessione', async () => {
    expect((await request(app).get('/magazzino/static/css/style.css')).status).toBe(200);
    expect((await request(app).get('/magazzino/manifest.webmanifest')).status).toBe(200);
    expect(visti.map((v) => v.percorso)).toEqual([
      '/static/css/style.css',
      '/manifest.webmanifest',
    ]);
    expect(visti.every((v) => v.headers['x-suite-commessa'] === undefined)).toBe(true);
  });

  it('chi è entrato passa come prima', async () => {
    const a = await entra(anna.username);
    expect((await a.get('/magazzino/api/mezzi')).status).toBe(200);
    expect(visti.map((v) => v.percorso)).toEqual(['/api/mezzi']);
  });

  it('Magazzino spento: una richiesta senza login non lo accende, quella di chi è entrato sì', async () => {
    // porta chiusa: si apre e si richiude un server per averne una libera
    const chiusa = await new Promise<number>((r) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = porta(s);
        s.close(() => r(p));
      });
    });
    const avvia = jest.spyOn(magazzinoProcesso, 'avviaMagazzino').mockResolvedValue(false);
    process.env.SUITE_URL_MAGAZZINO = `http://127.0.0.1:${chiusa}/api`;
    process.env.DDT_MAGAZZINO_AVVIO = '1';
    try {
      const anon = await request(app).get('/magazzino/static/css/style.css');
      expect(anon.status).toBe(503);
      expect(anon.body.error).toMatch(/non è acceso/);
      await request(app).get('/magazzino/qualunque.png');
      expect(avvia).not.toHaveBeenCalled();

      const a = await entra(anna.username);
      const suo = await a.get('/magazzino/api/giacenze');
      expect(suo.status).toBe(503);
      expect(suo.body.error).toMatch(/Sto avviando/);
      expect(avvia).toHaveBeenCalledTimes(1);
    } finally {
      avvia.mockRestore();
      process.env.DDT_MAGAZZINO_AVVIO = '0';
      process.env.SUITE_URL_MAGAZZINO = `http://127.0.0.1:${porta(fintoMagazzino)}/api`;
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 10 — login con campi non testuali, registro leggibile, niente messaggi interni', () => {
  it('nome o password che non sono testo → 400, e nel registro non entra niente di strano', async () => {
    const nome = await request(app)
      .post('/auth/login')
      .send({ username: { a: 1 }, password: 'x' });
    expect(nome.status).toBe(400);
    const pw = await request(app)
      .post('/auth/login')
      .send({ username: anna.username, password: { a: 1 } });
    expect(pw.status).toBe(400); // prima: 500 «Illegal arguments: object, string»
    expect(JSON.stringify(pw.body)).not.toMatch(/Illegal|bcrypt/i);
    const lista = await request(app)
      .post('/auth/login')
      .send({ username: ['a'], password: ['b'] });
    expect(lista.status).toBe(400);

    const c = await entra(capo.username);
    const eventi = (await c.get('/admin/api/logs')).body.events as Array<{ username: unknown }>;
    expect(eventi.length).toBeGreaterThan(0);
    expect(eventi.every((e) => typeof e.username === 'string')).toBe(true);
  });

  it('cambio password con un oggetto → 400, non un errore interno', async () => {
    const a = await entra(anna.username);
    const r = await a
      .post('/auth/change-password')
      .send({ currentPassword: { a: 1 }, newPassword: 'nuova-password-1' });
    expect(r.status).toBe(400);
  });

  it('il registro scrive e restituisce sempre testo, qualunque cosa gli si passi', () => {
    const marca = `oggetto-${uuidv4()}`;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    logActivity('login_failed', { marca } as any, null, '127.0.0.1');
    logActivity('login_failed', 'x'.repeat(5000), null, '127.0.0.1');
    const recenti = getRecentActivity(10);
    expect(recenti.every((e) => typeof e.username === 'string')).toBe(true);
    expect(recenti.some((e) => e.username.includes(marca))).toBe(true);
    expect(Math.max(...recenti.map((e) => e.username.length))).toBeLessThanOrEqual(200);
  });

  it('la pagina admin non chiama più .toLowerCase() direttamente sul nome dell’evento', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', '..', 'static', 'admin.js'), 'utf8');
    expect(js).not.toMatch(/ev\.username\.toLowerCase\(\)/);
    expect(js).toContain("String(ev.username ?? '').toLowerCase()");
  });

  it('errore non previsto → 500 con un messaggio generico; gli errori 4xx tengono il loro', async () => {
    jest.spyOn(logger, 'error').mockImplementation(() => logger);
    const prova = express();
    prova.get('/rotto', (_q: Request, _s: Response, next: NextFunction) =>
      next(new Error('Illegal arguments: object, string in C:\\server\\segreto.ts'))
    );
    prova.get('/previsto', (_q: Request, _s: Response, next: NextFunction) =>
      next(Object.assign(new Error('commessaId non valido'), { statusCode: 400 }))
    );
    prova.get('/guasto', (_q: Request, _s: Response, next: NextFunction) =>
      next(Object.assign(new Error('ECONNREFUSED 10.0.0.5:5432'), { statusCode: 503 }))
    );
    prova.use(errorHandler);

    const rotto = await request(prova).get('/rotto');
    expect(rotto.status).toBe(500);
    expect(rotto.body).toEqual({ success: false, error: MSG_ERRORE_INTERNO });
    const guasto = await request(prova).get('/guasto');
    expect(guasto.status).toBe(503);
    expect(guasto.body.error).toBe(MSG_ERRORE_INTERNO);
    const previsto = await request(prova).get('/previsto');
    expect(previsto.body).toEqual({ success: false, error: 'commessaId non valido' });
    jest.restoreAllMocks();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('n. 12 — cookie di sessione con Secure quando si è in HTTPS', () => {
  const cookieDi = (r: request.Response) =>
    ([] as string[]).concat(r.headers['set-cookie'] || []).find((c) => c.startsWith('ddt_sid=')) ||
    '';

  it('uso di sempre in HTTP: il cookie c’è e non ha Secure; X-Forwarded-Proto di un client non viene creduto', async () => {
    const piano = await request(app)
      .post('/auth/login')
      .send({ username: anna.username, password: PW });
    expect(cookieDi(piano)).toMatch(/HttpOnly/);
    expect(cookieDi(piano)).not.toMatch(/Secure/i);
    const finto = await request(app)
      .post('/auth/login')
      .set('X-Forwarded-Proto', 'https')
      .send({ username: anna.username, password: PW });
    expect(cookieDi(finto)).not.toMatch(/Secure/i);
  });

  it('dietro il proxy HTTPS della suite (SUITE_DOMINIO) il cookie esce con Secure, da solo', async () => {
    // Una seconda copia dell'app caricata come la carica il portale dietro Caddy: SUITE_DOMINIO si
    // legge all'avvio. La copia ha il suo archivio utenti in memoria, quindi l'account si crea lì.
    const primaDominio = process.env.SUITE_DOMINIO;
    process.env.SUITE_DOMINIO = 'suite.test';
    let appSuite!: express.Express;
    let utenti!: typeof import('../models/users');
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      appSuite = require('../app').default;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      utenti = require('../models/users');
    });
    if (primaDominio === undefined) delete process.env.SUITE_DOMINIO;
    else process.env.SUITE_DOMINIO = primaDominio;

    const id = uuidv4();
    const username = `https-${id.slice(0, 8)}`;
    utenti.createUser(id, username, PW, COMMESSA, 'Https', false);
    await new Promise((r) => setTimeout(r, 100)); // idem: una scrittura alla volta sullo stesso file
    try {
      const https = await request(appSuite)
        .post('/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send({ username, password: PW });
      expect(https.status).toBe(200);
      expect(cookieDi(https)).toMatch(/; Secure/i);
      expect(cookieDi(https)).toMatch(/HttpOnly/);
      // la stessa installazione raggiunta in HTTP (proxy che non dichiara https): il login funziona
      // ancora, senza Secure — 'auto' non chiude fuori nessuno
      const http_ = await request(appSuite).post('/auth/login').send({ username, password: PW });
      expect(http_.status).toBe(200);
      expect(cookieDi(http_)).toMatch(/^ddt_sid=/);
      expect(cookieDi(http_)).not.toMatch(/Secure/i);
    } finally {
      utenti.deleteUser(id);
      // Le due copie dell'archivio utenti (questa e quella dell'app normale) scrivono lo stesso file
      // temporaneo: si lascia finire la scrittura di questa prima che afterAll faccia partire le altre.
      await new Promise((r) => setTimeout(r, 300));
    }
  });
});
