// "><(((º> sabusabu <º)))><"
/**
 * DDT e Magazzino insieme: un DDT salvato produce l'Excel, finisce nell'archivio della commessa e carica
 * il magazzino a nome di chi l'ha salvato; prelievi, movimenti e scansioni restano per utente.
 */
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { nomeExportSicuro } from '../server/servizi/nomiExport';
import { app, comeAdmin, comeUtente } from './aiuti';

const DDT = {
  summary: 'DDT Cave Etna — 2 consegne',
  fileName: 'Cava Etna marzo.pdf',
  sheets: [
    {
      name: 'F1-Dettaglio DDT',
      headers: ['Cedente', 'P.IVA Cedente', 'N°DDT', 'Data', 'Luogo Destinazione', 'Targa', 'Tipo Materiale', 'Quantità Mc', 'Peso Kg'],
      rows: [
        ['Cave Etna S.r.l.', '02988140873', '118', '03/03/2026', '', 'CT884AB', 'Misto stabilizzato', '14', ''],
        ['Cave Etna S.r.l.', '02988140873', '131', '10/03/2026', '', 'CT884AB', 'Pietrisco 20/40', '8,5', ''],
        ['Cave Etna S.r.l.', '02988140873', '140', '17/03/2026', '', '', '', '5', ''],
      ],
    },
  ],
};

// Il nome corto dell'export: "CAVA" (sigla) + 6 caratteri di impronta del nome intero.
const CORTO = nomeExportSicuro(DDT.fileName)!;

let a: Awaited<ReturnType<typeof app>>;
let mario:Awaited<ReturnType<typeof comeUtente>>['agente'];
let admin: Awaited<ReturnType<typeof comeAdmin>>;

beforeAll(async () => {
  a = await app();
  admin = await comeAdmin(a);
  mario = (await comeUtente(a, admin, 'mario.rossi', ['101-003'])).agente;
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function binario(res: any, cb: (e: Error | null, b: Buffer) => void) {
  const pezzi: Buffer[] = [];
  res.on('data', (c: Buffer) => pezzi.push(c));
  res.on('end', () => cb(null, Buffer.concat(pezzi)));
}

describe('DDT salvato → Excel, archivio e magazzino', () => {
  it('claude-to-excel restituisce l’Excel e carica il magazzino a nome di chi salva', async () => {
    const r = await mario
      .post('/claude-to-excel')
      .send({ response: '```json\n' + JSON.stringify(DDT) + '\n```', pdfFileName: 'altro.pdf' })
      .buffer(true)
      .parse(binario);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheetml/);
    // "Cava Etna marzo" supera i 10 caratteri: sigla + impronta (server/servizi/nomiExport.ts)
    expect(r.headers['content-disposition']).toContain(`${CORTO}.xlsx`);
    expect(decodeURIComponent(r.headers['x-export-name'])).toBe(`${CORTO}.xlsx`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body);
    expect(CORTO).toMatch(/^CAVA[0-9a-z]{6}$/);
    expect(wb.worksheets.map((w) => w.name)).toContain('F1-Dettaglio DDT');
    const esito = JSON.parse(decodeURIComponent(r.headers['x-magazzino']));
    expect(esito).toMatchObject({ righe: 3, nuove: 2, scartate: 1, ubicazione: 'Cantiere 101-003' });

    const mov = await mario.get('/magazzino/api/movimenti?origine=ddt');
    expect(mov.status).toBe(200);
    expect(mov.body).toHaveLength(2);
    expect(mov.body.every((m: { utente: string; tipo: string }) => m.utente === 'mario.rossi' && m.tipo === 'carico')).toBe(true);
    const giac = await mario.get('/magazzino/api/giacenze');
    expect(giac.body.map((g: { descrizione: string; quantita: number }) => [g.descrizione, g.quantita]).sort()).toEqual([
      ['Misto stabilizzato', 14],
      ['Pietrisco 20/40', 8.5],
    ]);
  });

  it('risalvare lo stesso DDT sostituisce i carichi, non li raddoppia', async () => {
    const r = await mario.post('/claude-to-excel').send({ response: JSON.stringify(DDT) });
    expect(r.status).toBe(200);
    const mov = await mario.get('/magazzino/api/movimenti?origine=ddt');
    expect(mov.body).toHaveLength(2);
  });

  it('doppioni, archivio e fornitori', async () => {
    const dup = await mario.post('/ddt-check-duplicates').send({ ddtNumbers: ['118', '999'] });
    expect(dup.body.duplicates).toEqual([expect.objectContaining({ ddt: '118', file: `${CORTO}.json` })]);
    // l'archivio è degli amministratori, nella commessa scelta
    expect((await mario.get('/json-exports')).status).toBe(403);
    await admin.post('/guscio/commessa').send({ codice: '101-003' });
    const arch = await admin.get('/json-exports');
    expect(arch.body.exports[0]).toMatchObject({ name: `${CORTO}.json`, fileName: 'Cava Etna marzo.pdf', ddtNumbers: ['118', '131', '140'] });
    const forn = await admin.get('/fornitori');
    expect(forn.body.fornitori[0]).toMatchObject({ nome: 'Cave Etna S.r.l.', piva: '02988140873', ddt: 3 });
  });

  it('senza commessa scelta il DDT non si salva', async () => {
    const solo = await comeUtente(a, admin, 'senza.commessa', []);
    const r = await solo.agente.post('/claude-to-excel').send({ response: JSON.stringify(DDT) });
    expect(r.status).toBe(403);
    expect(r.body.codice).toBe('COMMESSA_DA_SCEGLIERE');
  });

  it('paniere: aggiunge, segnala i doppioni, unisce in un Excel', async () => {
    expect((await mario.post('/paniere').send({ label: 'uno', source: 'chat', data: DDT })).status).toBe(200);
    expect((await mario.post('/paniere').send({ label: 'due', source: 'chat', data: DDT })).status).toBe(200);
    const p = await mario.get('/paniere');
    expect(p.body.items).toHaveLength(2);
    expect(p.body.preview.totalRows).toBe(6);
    expect(p.body.doppioni.map((x: { ddt: string }) => x.ddt)).toEqual(['118', '131', '140']);
    const u = await mario.post('/paniere/unisci').send({ nome: 'Marzo' });
    expect(u.status).toBe(200);
    expect(u.headers['content-disposition']).toMatch(/Marzo_/);
    expect((await mario.delete('/paniere')).body.rimosse).toBe(2);
  });

  it('convalida dell’Excel registrata', async () => {
    await mario.post('/log-excel-validation').send({ fileName: 'Cava Etna marzo.xlsx', validated: false });
    await mario.post('/log-excel-validation').send({ fileName: 'Cava Etna marzo.xlsx', validated: true });
    const v = await admin.get('/admin/api/ddt-validations');
    expect(v.body.validations.filter((x: { fileName: string }) => x.fileName === 'Cava Etna marzo.xlsx')).toEqual([
      expect.objectContaining({ username: 'mario.rossi', validated: true }),
    ]);
  });
});

describe('Magazzino: ogni movimento a nome di chi lo fa', () => {
  it('prelievo di più articoli: uno scarico per riga, con utente e causale', async () => {
    const giac = (await mario.get('/magazzino/api/giacenze')).body;
    const cantiere = giac[0].ubicazione_id;
    const [misto, pietrisco] = ['Misto stabilizzato', 'Pietrisco 20/40'].map((d) => giac.find((g: { descrizione: string }) => g.descrizione === d).articolo_id);
    const r = await mario.post('/magazzino/api/prelievi').send({
      ubicazione_id: cantiere,
      note: 'getto fondazioni',
      righe: [{ articolo_id: misto, quantita: 4 }, { articolo_id: pietrisco, quantita: 2.5 }, { articolo_id: misto, quantita: 1 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.utente).toBe('mario.rossi');
    expect(r.body.movimenti.map((m: { quantita: number }) => m.quantita)).toEqual([5, 2.5]);
    expect(r.body.movimenti.every((m: { utente: string; note: string; tipo: string }) => m.utente === 'mario.rossi' && m.note === 'getto fondazioni' && m.tipo === 'scarico')).toBe(true);
    // oltre la giacenza: fermo con l'elenco, poi forzato
    const troppo = await mario.post('/magazzino/api/prelievi').send({ ubicazione_id: cantiere, righe: [{ articolo_id: pietrisco, quantita: 50 }] });
    expect(troppo.status).toBe(400);
    expect(troppo.body.errore).toMatch(/insufficiente/);
    expect(troppo.body.insufficienti[0]).toMatchObject({ disponibile: 6, richiesta: 50 });
  });

  it('movimento singolo, scansione, mezzo spostato: tutto nel registro con l’utente', async () => {
    const art = (await mario.get('/magazzino/api/articoli?q=misto')).body[0];
    const dep = (await mario.get('/magazzino/api/ubicazioni')).body.find((u: { tipo: string }) => u.tipo === 'deposito');
    const cantiere = (await mario.get('/magazzino/api/ubicazioni')).body.find((u: { commessa: string }) => u.commessa === '101-003');
    const t = await mario.post('/magazzino/api/movimenti').send({ tipo: 'trasferimento', articolo_id: art.id, quantita: 3, da_ubicazione_id: cantiere.id, a_ubicazione_id: dep.id });
    expect(t.status).toBe(201);
    expect(t.body.movimenti[0]).toMatchObject({ tipo: 'trasferimento', utente: 'mario.rossi' });
    expect((await mario.get(`/magazzino/api/scansione?codice=${art.codice}`)).body.tipo).toBe('articolo');
    const mezzo = await mario.post('/magazzino/api/mezzi').send({ tipo_mezzo: 'Escavatore', marca: 'CAT', targa: 'ab 123 cd', ubicazione_id: dep.id });
    expect(mezzo.status).toBe(201);
    expect(mezzo.body.mezzo.targa).toBe('AB123CD');
    const sp = await mario.post(`/magazzino/api/mezzi/${mezzo.body.mezzo.id}/sposta`).send({ a_ubicazione_id: cantiere.id, stato: 'in_uso', assegnato_a: 'Squadra B' });
    expect(sp.body.storico[0]).toMatchObject({ utente: 'mario.rossi', stato: 'in_uso', note: 'in uso da Squadra B' });
    expect((await mario.get('/magazzino/api/scansione?codice=AB123CD')).body.tipo).toBe('mezzo');

    const att = await admin.get('/magazzino/api/admin/attivita?giorni=1');
    const azioni = new Set(att.body.filter((x: { utente: string }) => x.utente === 'mario.rossi').map((x: { azione: string }) => x.azione));
    expect([...azioni]).toEqual(expect.arrayContaining(['movimento', 'scansione', 'crea', 'sposta']));
    // i carichi del DDT portano la data del documento (marzo 2026): finestra di un anno
    const riep = await admin.get('/magazzino/api/admin/riepilogo?giorni=365');
    const suo = riep.body.utenti.find((u: { utente: string }) => u.utente === 'mario.rossi');
    expect(suo).toMatchObject({ carico: 2, scarico: 2, trasferimento: 1 });
  });

  it('eliminazioni e area amministrazione solo agli amministratori', async () => {
    const art = (await mario.get('/magazzino/api/articoli')).body[0];
    expect((await mario.delete(`/magazzino/api/articoli/${art.id}`)).status).toBe(403);
    expect((await mario.get('/magazzino/api/admin/riepilogo')).status).toBe(403);
    // Le stesse rotte scritte in un altro modo che Express instrada comunque (maiuscole diverse, barra finale):
    // prima il controllo confrontava il testo del percorso e così si saltava (prove di sicurezza del 30/12/2026).
    const RISERVATA = "Operazione riservata all'amministratore";
    for (const p of ['/magazzino/api/Admin/riepilogo', '/magazzino/api/ADMIN/attivita', '/magazzino/api/aDmin/utenti', '/magazzino/api/admin/riepilogo/', '/Magazzino/API/Admin/riepilogo']) {
      const risposta = await mario.get(p);
      expect([p, risposta.status, risposta.body.errore]).toEqual([p, 403, RISERVATA]);
    }
    for (const p of ['/magazzino/api/Importazioni/upload', '/magazzino/api/importazioni/upload/', '/magazzino/api/Importazioni/ddt', '/magazzino/api/importazioni/DDT/', '/magazzino/api/importazioni/upload', '/magazzino/api/importazioni/ddt']) {
      const risposta = await mario.post(p).send({});
      expect([p, risposta.status, risposta.body.errore]).toEqual([p, 403, RISERVATA]);
    }
    expect((await mario.delete(`/magazzino/api/Articoli/${art.id}/`)).body.errore).toBe(RISERVATA);
    // l'amministratore ci entra comunque scritta, e le rotte non riservate restano aperte a tutti
    expect((await admin.get('/magazzino/api/Admin/riepilogo')).status).toBe(200);
    expect((await mario.get('/magazzino/api/Articoli')).status).toBe(200);
    const r = await admin.delete(`/magazzino/api/articoli/${art.id}`);
    expect(r.body).toMatchObject({ ok: true, disattivato: true });
  });

  it('dashboard, statistiche, etichette, codici, foto e pagina', async () => {
    const d = await mario.get('/magazzino/api/dashboard');
    expect(d.body.ultimi_movimenti[0].utente).toBe('mario.rossi');
    expect(d.body.movimenti_oggi).toBeGreaterThan(0);
    const s = await mario.get('/magazzino/api/statistiche?giorni=30');
    expect(s.body.totali.scarico).toBeGreaterThan(0);
    const e = await mario.get('/magazzino/api/etichette?tipo=ubicazioni');
    expect(e.text).toMatch(/<svg class="qr"/);
    expect((await mario.get('/magazzino/api/codici/MAG-00001.svg')).headers['content-type']).toMatch(/svg/);
    const mezzo = (await mario.get('/magazzino/api/mezzi')).body[0];
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
    const f = await mario.post(`/magazzino/api/mezzi/${mezzo.id}/foto`).send({ dati: jpeg, miniatura: jpeg, nome: 'foto.jpg', larghezza: 10, altezza: 10 });
    expect(f.status).toBe(201);
    expect(f.body.foto[0]).toMatchObject({ principale: 1, utente: 'mario.rossi' });
    const img = await mario.get(`/magazzino/api/mezzi/${mezzo.id}/foto/${f.body.foto[0].id}?dim=min`);
    expect(img.headers['content-type']).toMatch(/image\/jpeg/);
    expect((await mario.post(`/magazzino/api/mezzi/${mezzo.id}/foto`).send({ dati: Buffer.from('non jpeg').toString('base64'), miniatura: jpeg })).status).toBe(400);
    const cfg = await mario.get('/magazzino/config.js');
    expect(cfg.text).toContain('"commessa":"101-003"');
  });

  it('senza accesso il magazzino non risponde', async () => {
    const anon = (await import('supertest')).default(a);
    expect((await anon.get('/magazzino/api/giacenze')).status).toBe(401);
    expect((await anon.get('/magazzino/api/etichette')).status).toBe(401);
  });
});
