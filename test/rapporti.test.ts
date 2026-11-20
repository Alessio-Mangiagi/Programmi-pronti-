/**
 * Rapporti del magazzino sui dati della demo: Excel (intestazione, righe, formati) e pagina da stampare
 * (gruppi, niente codice dai dati, solo script esterni), filtri per ubicazione, tipo e periodo.
 */
import ExcelJS from 'exceljs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../server/db/index';
import { caricaDemo } from '../server/magazzino/demo';
import { app, comeAdmin } from './aiuti';

let a: Awaited<ReturnType<typeof app>>;
let admin: Awaited<ReturnType<typeof comeAdmin>>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function binario(res: any, cb: (e: Error | null, b: Buffer) => void) {
  const pezzi: Buffer[] = [];
  res.on('data', (c: Buffer) => pezzi.push(c));
  res.on('end', () => cb(null, Buffer.concat(pezzi)));
}
async function excel(url: string) {
  const r = await admin.get(url).buffer(true).parse(binario);
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/spreadsheetml/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body);
  return wb.worksheets[0];
}

beforeAll(async () => {
  a = await app();
  admin = await comeAdmin(a);
  await caricaDemo(await db());
});

describe('rapporti', () => {
  it('giacenze in Excel: intestazione in riga 4, una riga per articolo e ubicazione', async () => {
    const ws = await excel('/magazzino/api/rapporti/giacenze?formato=xlsx');
    expect(ws.getCell('A1').value).toBe('Giacenze per ubicazione');
    expect(ws.getRow(4).values).toEqual(expect.arrayContaining(['Ubicazione', 'Articolo', 'Quantità', 'UM']));
    const totale = Number(await (await db()).valore('SELECT COUNT(*) FROM giacenze WHERE quantita > 0.000001'));
    expect(ws.rowCount - 4).toBe(totale);
    expect(typeof ws.getRow(5).getCell(6).value).toBe('number'); // quantità come numero, non testo
  });

  it('giacenze da stampare: raggruppate per ubicazione, con il pulsante di stampa esterno', async () => {
    const r = await admin.get('/magazzino/api/rapporti/giacenze?formato=stampa');
    expect(r.headers['content-type']).toMatch(/html/);
    expect(r.text).toContain('<h1>Giacenze per ubicazione</h1>');
    expect((r.text.match(/<h2>/g) || []).length).toBeGreaterThan(2);
    expect(r.text).toContain('<script src="/magazzino/static/js/stampa.js"></script>');
    expect(r.text.match(/<script/g)).toHaveLength(1); // nessuno script inline (la CSP li vieta)
  });

  it('filtro per ubicazione', async () => {
    const dep = (await (await db()).uno<{ id: number }>("SELECT id FROM ubicazioni WHERE tipo = 'deposito'"))!.id;
    const ws = await excel(`/magazzino/api/rapporti/giacenze?formato=xlsx&ubicazione_id=${dep}`);
    const ubicazioni = new Set<string>();
    ws.eachRow((row, n) => { if (n > 4) ubicazioni.add(String(row.getCell(1).value)); });
    expect([...ubicazioni]).toEqual(['Deposito centrale (Deposito)']);
    expect((await admin.get('/magazzino/api/rapporti/giacenze?ubicazione_id=99999')).status).toBe(404);
  });

  it('movimenti del periodo, anche per tipo; date sbagliate respinte', async () => {
    const ws = await excel('/magazzino/api/rapporti/movimenti?formato=xlsx&dal=2020-01-01&tipo_movimento=scarico');
    expect(ws.rowCount).toBeGreaterThan(20);
    ws.eachRow((row, n) => { if (n > 4) expect(row.getCell(2).value).toBe('scarico'); });
    expect(ws.getRow(5).getCell(1).value).toBeInstanceOf(Date);
    expect((await admin.get('/magazzino/api/rapporti/movimenti?dal=2026-12-01&al=2026-11-01')).status).toBe(400);
    expect((await admin.get('/magazzino/api/rapporti/movimenti?dal=ieri')).status).toBe(400);
    expect((await admin.get('/magazzino/api/rapporti/movimenti?tipo_movimento=furto')).status).toBe(400);
  });

  it('inventari e rettifiche: la differenza ha il segno (in meno quando esce)', async () => {
    const r = await admin.get('/magazzino/api/rapporti/inventario?formato=stampa&dal=2020-01-01');
    expect(r.text).toContain('Inventari e rettifiche');
    const ws = await excel('/magazzino/api/rapporti/inventario?formato=xlsx&dal=2020-01-01');
    const differenze: Array<[string, number]> = [];
    ws.eachRow((row, n) => { if (n > 4) differenze.push([String(row.getCell(5).value), Number(row.getCell(6).value)]); });
    expect(differenze.find(([art]) => art === 'Sabbia lavata 0/4')![1]).toBeLessThan(0); // dilavata: in meno
    expect(differenze.find(([art]) => art.startsWith('Travetto'))![1]).toBeGreaterThan(0); // ritrovati: in più
  });

  it('scadenze dei mezzi', async () => {
    const ws = await excel('/magazzino/api/rapporti/scadenze?formato=xlsx');
    const stati: string[] = [];
    ws.eachRow((row, n) => { if (n > 4) stati.push(String(row.getCell(8).value)); });
    expect(stati).toEqual(expect.arrayContaining(['Scaduta', 'In scadenza']));
  });

  it('i dati nella stampa sono testo, mai codice', async () => {
    const art = await admin.post('/magazzino/api/articoli').send({ descrizione: 'Viti <img src=x onerror=alert(1)>', um: 'pz' });
    const dep = (await (await db()).uno<{ id: number }>("SELECT id FROM ubicazioni WHERE tipo = 'deposito'"))!.id;
    const mov = await admin.post('/magazzino/api/movimenti').send({ tipo: 'carico', articolo_id: art.body.articolo?.id ?? art.body.id, quantita: 5, a_ubicazione_id: dep });
    expect(mov.status).toBeLessThan(300);
    const r = await admin.get(`/magazzino/api/rapporti/giacenze?formato=stampa&ubicazione_id=${dep}`);
    expect(r.text).toContain('Viti &lt;img src=x onerror=alert(1)&gt;');
    expect(r.text).not.toContain('<img src=x');
  });

  it('servono l’accesso e un rapporto esistente', async () => {
    expect((await request(a).get('/magazzino/api/rapporti/giacenze')).status).toBe(401);
    expect((await admin.get('/magazzino/api/rapporti/stipendi')).status).toBe(404);
  });
});
