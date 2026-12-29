/**
 * La demo per il cliente: si carica in un magazzino vuoto, non manda mai le giacenze sotto zero, si vede
 * dalle pagine (Magazzino e archivio DDT) e i suoi DDT si comportano come quelli salvati dalla pagina.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { _azzeraDb, db } from '../server/db/index';
import { azzera, caricaDemo, conta, magazzinoPieno } from '../server/magazzino/demo';
import { app, comeAdmin } from './aiuti';

let admin: Awaited<ReturnType<typeof comeAdmin>>;

beforeAll(async () => {
  await _azzeraDb(); // database in memoria nuovo: il magazzino parte vuoto
  admin = await comeAdmin(await app());
});

describe('dati di esempio', () => {
  it('si caricano sani: giacenze mai negative, qualche articolo sotto scorta', async () => {
    const d = await db();
    expect(await magazzinoPieno(d)).toBe(false);
    const esito = await caricaDemo(d);
    expect(esito.sottoZero).toBe(0);
    expect(esito.sottoScorta).toBeGreaterThan(0);
    expect(esito.conteggi).toMatchObject({ commesse: 3, ubicazioni: 5, articoli: 26, mezzi: 12, ddt_export: 16 });
    expect(esito.conteggi.movimenti).toBeGreaterThan(150);
    // niente orari nel futuro
    expect(Number(await d.valore('SELECT COUNT(*) FROM movimenti WHERE ts > now()'))).toBe(0);
    expect(await magazzinoPieno(d)).toBe(true);
  });

  it('si vedono nel Magazzino, con chi ha fatto cosa', async () => {
    expect((await admin.post('/guscio/commessa').send({ codice: '101-003' })).status).toBe(200);
    const dash = await admin.get('/magazzino/api/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.sotto_scorta.length).toBeGreaterThan(0);
    // scadenze dei mezzi: la revisione dell'autocarro è scaduta, il tagliando dell'escavatore è vicino (ore)
    expect(dash.body.scadenze.map((x: { tipo: string; stato: string }) => `${x.tipo}:${x.stato}`)).toEqual(expect.arrayContaining(['revisione:scaduta', 'tagliando:in_scadenza']));
    const giorno = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', weekday: 'short' }).format(new Date());
    // nei giorni lavorativi la plancia mostra già i prelievi di oggi (prima delle 6 possono essere pochi, mai zero)
    if (!['Sat', 'Sun'].includes(giorno)) expect(dash.body.movimenti_oggi).toBeGreaterThan(0);
    const mov = await admin.get('/magazzino/api/movimenti?tipo=scarico');
    expect(mov.body.some((m: { riferimento: string; utente: string }) => /^Prelievo del /.test(m.riferimento) && m.utente === 'salvatore.grasso')).toBe(true);
    const riep = await admin.get('/magazzino/api/admin/riepilogo?giorni=60');
    expect(riep.body.utenti.map((u: { utente: string }) => u.utente)).toEqual(expect.arrayContaining(['marta.colombo', 'fabio.restivo']));
  });

  it('archivio condiviso: per ogni articolo dove si trova e quanto, per ogni mezzo dove sta', async () => {
    const arts = (await admin.get('/magazzino/api/articoli?q=Cemento%20Portland&dove=1')).body;
    const cemento = arts[0];
    expect(cemento.dove.length).toBeGreaterThan(1); // deposito e cantieri
    expect(cemento.dove[0].tipo).toBe('deposito');
    const somma = cemento.dove.reduce((s: number, d: { quantita: number }) => s + d.quantita, 0);
    expect(somma).toBeCloseTo(cemento.totale, 6);
    expect(cemento.dove.every((d: { quantita: number; nome: string }) => d.quantita > 0 && d.nome)).toBe(true);
    // senza ?dove=1 la risposta resta quella di prima
    expect((await admin.get('/magazzino/api/articoli?q=Cemento%20Portland')).body[0].dove).toBeUndefined();
    const mezzi = (await admin.get('/magazzino/api/mezzi?q=Escavatore')).body;
    const inCantiere = mezzi.find((m: { ubicazione_tipo: string }) => m.ubicazione_tipo === 'cantiere');
    expect(inCantiere.ubicazione_commessa).toBeTruthy();
  });

  it("i DDT sono nell'archivio e risalvarli non raddoppia i carichi", async () => {
    const d = await db();
    const fornitori = await admin.get('/fornitori');
    expect(fornitori.status).toBe(200);
    expect(JSON.stringify(fornitori.body)).toContain('Siderurgica Catanese');
    const prima = Number(await d.valore("SELECT COUNT(*) FROM movimenti WHERE tipo = 'carico'"));
    const ricarica = await admin.post('/magazzino/api/importazioni/ddt').send({});
    expect(ricarica.status).toBe(200);
    expect(Number(await d.valore("SELECT COUNT(*) FROM movimenti WHERE tipo = 'carico'"))).toBe(prima);
  });

  it('online (Vercel) demo e svuotamento si rifiutano: lì esistono solo i dati reali', async () => {
    const d = await db();
    const prima = Number(await d.valore('SELECT COUNT(*) FROM movimenti'));
    process.env.VERCEL = '1';
    try {
      await expect(caricaDemo(d)).rejects.toThrow(/solo sul database locale/);
      await expect(azzera(d)).rejects.toThrow(/solo sul database locale/);
    } finally {
      delete process.env.VERCEL;
    }
    expect(Number(await d.valore('SELECT COUNT(*) FROM movimenti'))).toBe(prima);
  });

  it('azzera toglie il magazzino ma lascia account e commesse', async () => {
    const d = await db();
    await azzera(d);
    const n = await conta(d);
    expect(n).toMatchObject({ articoli: 0, mezzi: 0, movimenti: 0, ubicazioni: 1, ddt_export: 0, commesse: 3 });
    expect(Number(await d.valore('SELECT COUNT(*) FROM utenti'))).toBeGreaterThan(0);
    expect((await caricaDemo(d)).sottoZero).toBe(0);
  });
});
