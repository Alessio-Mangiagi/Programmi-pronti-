/**
 * Prelievi salvati sul telefono senza rete e inviati dopo: l'ora è quella in cui il prelievo è stato
 * fatto, e la stessa chiave mandata due volte (segnale caduto durante la risposta) non lo duplica.
 */
import crypto from 'crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../server/db/index';
import { caricaDemo } from '../server/magazzino/demo';
import { app, comeAdmin } from './aiuti';

let admin: Awaited<ReturnType<typeof comeAdmin>>;
let cantiere: number;
let articolo: number;
let disponibile: number;

beforeAll(async () => {
  admin = await comeAdmin(await app());
  const d = await db();
  await caricaDemo(d);
  const g = (await d.uno<{ ubicazione_id: number; articolo_id: number; quantita: number }>(
    `SELECT g.ubicazione_id, g.articolo_id, g.quantita FROM giacenze g JOIN ubicazioni u ON u.id = g.ubicazione_id
     WHERE u.tipo = 'cantiere' AND g.quantita >= 10 ORDER BY g.quantita LIMIT 1`
  ))!;
  cantiere = g.ubicazione_id;
  articolo = g.articolo_id;
  disponibile = g.quantita;
});

const conChiave = async (chiave: string) =>
  Number(await (await db()).valore("SELECT COUNT(*) FROM movimenti WHERE chiave_riga LIKE $1", [`prelievo:${chiave}:%`]));

describe('prelievi salvati senza rete', () => {
  it("l'ora è quella del prelievo; il riferimento dice che è stato salvato senza rete", async () => {
    const chiave = crypto.randomUUID();
    const quando = new Date(Date.now() - 3 * 3_600_000).toISOString(); // tre ore fa, in cantiere
    const r = await admin.post('/magazzino/api/prelievi').send({ ubicazione_id: cantiere, righe: [{ articolo_id: articolo, quantita: 2 }], chiave, quando, note: 'Getto pilastri' });
    expect(r.status).toBe(201);
    expect(r.body.riferimento).toMatch(/salvato senza rete/);
    expect(new Date(r.body.movimenti[0].ts).toISOString()).toBe(quando);
    expect(await conChiave(chiave)).toBe(1);
  });

  it('la stessa chiave rimandata non duplica, anche se nel frattempo la giacenza è scesa', async () => {
    const chiave = crypto.randomUUID();
    const corpo = { ubicazione_id: cantiere, righe: [{ articolo_id: articolo, quantita: 3 }], chiave, quando: new Date().toISOString() };
    expect((await admin.post('/magazzino/api/prelievi').send(corpo)).status).toBe(201);
    // qualcun altro preleva quasi tutto: un secondo prelievo "vero" sarebbe insufficiente
    const resto = Number(await (await db()).valore('SELECT quantita FROM giacenze WHERE articolo_id = $1 AND ubicazione_id = $2', [articolo, cantiere]));
    await admin.post('/magazzino/api/prelievi').send({ ubicazione_id: cantiere, righe: [{ articolo_id: articolo, quantita: resto - 1 }] });
    const ancora = await admin.post('/magazzino/api/prelievi').send(corpo);
    expect(ancora.status).toBe(200);
    expect(ancora.body.gia_registrato).toBe(true);
    expect(await conChiave(chiave)).toBe(1);
  });

  it('due invii insieme con la stessa chiave: un prelievo solo', async () => {
    // giacenza rimessa a posto per questo test
    await admin.post('/magazzino/api/movimenti').send({ tipo: 'carico', articolo_id: articolo, quantita: disponibile, a_ubicazione_id: cantiere });
    const chiave = crypto.randomUUID();
    const corpo = { ubicazione_id: cantiere, righe: [{ articolo_id: articolo, quantita: 1 }], chiave };
    const [a, b] = await Promise.all([admin.post('/magazzino/api/prelievi').send(corpo), admin.post('/magazzino/api/prelievi').send(corpo)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await conChiave(chiave)).toBe(1);
  });

  it("ore fuori dagli ultimi 7 giorni respinte; una chiave malformata vale come nessuna chiave", async () => {
    const vecchio = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const futuro = new Date(Date.now() + 3_600_000).toISOString();
    for (const quando of [vecchio, futuro, 'ieri']) {
      expect((await admin.post('/magazzino/api/prelievi').send({ ubicazione_id: cantiere, righe: [{ articolo_id: articolo, quantita: 1 }], quando })).status).toBe(400);
    }
    const r = await admin.post('/magazzino/api/prelievi').send({ ubicazione_id: cantiere, righe: [{ articolo_id: articolo, quantita: 1 }], chiave: "x'; DROP TABLE movimenti; --" });
    expect(r.status).toBe(201);
    expect(r.body.movimenti[0].chiave_riga).toBeNull();
  });
});
