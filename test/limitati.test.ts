/**
 * Account "solo i suoi cantieri" sui dati della demo: un capocantiere della commessa 101-003 vede e
 * usa solo il Cantiere Sede Acireale. Ogni elenco filtrato, niente deposito né cantieri di altri,
 * le rotte non previste chiuse; un account normale e l'amministratore vedono tutto come prima.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../server/db/index';
import { caricaDemo } from '../server/magazzino/demo';
import { app, comeAdmin, comeUtente } from './aiuti';

type Agente = Awaited<ReturnType<typeof comeAdmin>>;
let admin: Agente;
let capo: Agente;
let collega: Agente;
let capoId: string;
let cantiere: number; // Cantiere Sede Acireale (101-003)
let deposito: number;

beforeAll(async () => {
  const a = await app();
  admin = await comeAdmin(a);
  const d = await db();
  await caricaDemo(d);
  const c = await comeUtente(a, admin, 'capo.acireale', ['101-003']);
  capo = c.agente;
  capoId = c.id;
  collega = (await comeUtente(a, admin, 'ufficio.tecnico', ['101-003'])).agente; // stesse commesse, non limitato
  const r = await admin.put(`/admin/api/users/${capoId}`).send({ limitato: true });
  expect(r.body.user.limitato).toBe(true);
  cantiere = (await d.valore<number>("SELECT id FROM ubicazioni WHERE commessa = '101-003'"))!;
  deposito = (await d.valore<number>("SELECT id FROM ubicazioni WHERE tipo = 'deposito'"))!;
});

describe('account limitato ai suoi cantieri', () => {
  it('lo sa la pagina; il registro e il pannello lo mostrano', async () => {
    expect((await capo.get('/magazzino/api/me')).body.limitato).toBe(true);
    expect((await collega.get('/magazzino/api/me')).body.limitato).toBe(false);
    const utenti = (await admin.get('/admin/api/users')).body.users;
    expect(utenti.find((u: { username: string }) => u.username === 'capo.acireale').limitato).toBe(true);
  });

  it('ogni elenco resta nel suo cantiere', async () => {
    const ubi = (await capo.get('/magazzino/api/ubicazioni')).body;
    expect(ubi.map((u: { id: number }) => u.id)).toEqual([cantiere]);
    const giac = (await capo.get('/magazzino/api/giacenze')).body;
    expect(giac.length).toBeGreaterThan(0);
    expect(giac.every((g: { ubicazione_id: number }) => g.ubicazione_id === cantiere)).toBe(true);
    const mov = (await capo.get('/magazzino/api/movimenti?limite=500')).body;
    expect(mov.length).toBeGreaterThan(0);
    expect(mov.every((m: { da_ubicazione_id: number | null; a_ubicazione_id: number | null }) => m.da_ubicazione_id === cantiere || m.a_ubicazione_id === cantiere)).toBe(true);
    const mezzi = (await capo.get('/magazzino/api/mezzi')).body;
    expect(mezzi.length).toBeGreaterThan(0);
    expect(mezzi.every((m: { ubicazione_id: number }) => m.ubicazione_id === cantiere)).toBe(true);
    // il collega con le stesse commesse ma non limitato vede tutto
    expect((await collega.get('/magazzino/api/ubicazioni')).body.length).toBe(5);
  });

  it('articoli: il catalogo sì, ma quantità e "dove" solo del suo cantiere', async () => {
    const cemento = (await capo.get('/magazzino/api/articoli?q=Cemento%20Portland&dove=1')).body[0];
    expect(cemento.dove.map((x: { ubicazione_id: number }) => x.ubicazione_id)).toEqual([cantiere]);
    expect(cemento.totale).toBeCloseTo(cemento.dove[0].quantita, 6);
    const tutto = (await collega.get('/magazzino/api/articoli?q=Cemento%20Portland&dove=1')).body[0];
    expect(tutto.dove.length).toBeGreaterThan(1);
    const scheda = (await capo.get(`/magazzino/api/articoli/${cemento.id}`)).body;
    expect(scheda.giacenze.every((g: { ubicazione_id: number }) => g.ubicazione_id === cantiere)).toBe(true);
  });

  it('plancia: solo il suo cantiere, niente scorte generali', async () => {
    const dash = (await capo.get('/magazzino/api/dashboard')).body;
    expect(dash.sotto_scorta).toEqual([]);
    expect(dash.per_ubicazione.map((u: { id: number }) => u.id)).toEqual([cantiere]);
    expect(dash.ubicazioni).toBe(1);
    expect(dash.ultima_importazione).toBeNull();
    const d = await db();
    for (const s of [...dash.scadenze, ...dash.noli_in_scadenza]) {
      expect(await d.valore('SELECT ubicazione_id FROM mezzi WHERE codice = $1', [s.codice])).toBe(cantiere);
    }
  });

  it('niente deposito né cantieri di altri: movimenti, prelievi, scansioni, mezzi, rapporti', async () => {
    const d = await db();
    const art = (await d.valore<number>("SELECT articolo_id FROM giacenze WHERE ubicazione_id = $1 AND quantita > 5 LIMIT 1", [cantiere]))!;
    // prelievo nel suo cantiere: sì
    expect((await capo.post('/magazzino/api/prelievi').send({ ubicazione_id: cantiere, righe: [{ articolo_id: art, quantita: 1 }] })).status).toBe(201);
    // dal deposito: no
    expect((await capo.post('/magazzino/api/prelievi').send({ ubicazione_id: deposito, righe: [{ articolo_id: art, quantita: 1 }], forza: true })).status).toBe(403);
    expect((await capo.post('/magazzino/api/movimenti').send({ tipo: 'trasferimento', articolo_id: art, quantita: 1, da_ubicazione_id: deposito, a_ubicazione_id: cantiere })).status).toBe(403);
    expect((await capo.post('/magazzino/api/movimenti').send({ tipo: 'trasferimento', articolo_id: art, quantita: 1, da_ubicazione_id: cantiere, a_ubicazione_id: deposito })).status).toBe(403);
    // scansioni: il deposito e un mezzo altrove no, il suo mezzo sì
    const codDep = await d.valore<string>('SELECT codice FROM ubicazioni WHERE id = $1', [deposito]);
    expect((await capo.get(`/magazzino/api/scansione?codice=${codDep}`)).status).toBe(403);
    const altrove = (await d.uno<{ id: number; codice: string }>('SELECT id, codice FROM mezzi WHERE ubicazione_id <> $1 AND ubicazione_id IS NOT NULL LIMIT 1', [cantiere]))!;
    expect((await capo.get(`/magazzino/api/scansione?codice=${altrove.codice}`)).status).toBe(403);
    expect((await capo.get(`/magazzino/api/mezzi/${altrove.id}/foto`)).status).toBe(403);
    expect((await capo.post(`/magazzino/api/mezzi/${altrove.id}/sposta`).send({ a_ubicazione_id: cantiere })).status).toBe(403);
    const suo = (await d.uno<{ id: number; codice: string }>('SELECT id, codice FROM mezzi WHERE ubicazione_id = $1 LIMIT 1', [cantiere]))!;
    expect((await capo.get(`/magazzino/api/scansione?codice=${suo.codice}`)).status).toBe(200);
    expect((await capo.post(`/magazzino/api/mezzi/${suo.id}/sposta`).send({ a_ubicazione_id: deposito })).status).toBe(403);
    // rapporti: il deposito no; senza filtro solo il suo cantiere
    expect((await capo.get(`/magazzino/api/rapporti/giacenze?ubicazione_id=${deposito}`)).status).toBe(403);
    const stampa = (await capo.get('/magazzino/api/rapporti/giacenze?formato=stampa')).text;
    expect(stampa).toContain('Cantiere Sede Acireale');
    expect(stampa).not.toContain('Deposito centrale');
    // il collega non limitato invece può
    expect((await collega.post('/magazzino/api/movimenti').send({ tipo: 'trasferimento', articolo_id: art, quantita: 1, da_ubicazione_id: cantiere, a_ubicazione_id: deposito })).status).toBe(201);
  });

  it('rotte non previste: chiuse (lista di permesso)', async () => {
    for (const [metodo, url] of [
      ['get', '/magazzino/api/statistiche'],
      ['get', '/magazzino/api/importazioni'],
      ['get', '/magazzino/api/etichette'],
      ['get', '/magazzino/api/articoli/1/andamento'],
      ['post', '/magazzino/api/ubicazioni'],
      ['post', '/magazzino/api/articoli'],
      ['post', '/magazzino/api/mezzi'],
      ['put', '/magazzino/api/mezzi/1'],
      ['post', '/magazzino/api/mezzi/1/scadenze'],
      ['post', '/magazzino/api/cantieri-da-commesse'],
    ] as const) {
      const r = await capo[metodo](url).send({});
      expect(r.status, `${metodo} ${url}`).toBe(403);
    }
  });

  it('tolto il limite, vede di nuovo tutto (subito, senza rientrare)', async () => {
    await admin.put(`/admin/api/users/${capoId}`).send({ limitato: false });
    expect((await capo.get('/magazzino/api/ubicazioni')).body.length).toBe(5);
    expect((await capo.get('/magazzino/api/statistiche')).status).toBe(200);
  });

  it('un amministratore non è mai limitato', async () => {
    const io = (await admin.get('/admin/api/users')).body.users.find((u: { username: string }) => u.username === 'a.mangiagi');
    await admin.put(`/admin/api/users/${io.id}`).send({ limitato: true });
    expect((await admin.get('/magazzino/api/ubicazioni')).body.length).toBe(5);
    expect((await admin.get('/magazzino/api/me')).body.limitato).toBe(false);
  });
});
