/**
 * Archivio dei mezzi: registro degli interventi (a mano, da Excel/CSV, dalle scadenze fatte), documenti
 * (PDF e foto, tipo deciso dai byte), rapporto del registro, permessi degli account limitati.
 */
import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { dataDa, numeroDa, tipoDa, tipoFile } from '../server/magazzino/manutenzioni';
import { app, comeAdmin, comeUtente } from './aiuti';

let admin: Awaited<ReturnType<typeof comeAdmin>>;
let capo: Awaited<ReturnType<typeof comeUtente>>['agente'];
let pala: { id: number; codice: string };
let rullo: { id: number; codice: string };

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex');

async function xlsx(righe: unknown[][], foglio = 'Manutenzioni'): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(foglio);
  righe.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
}

beforeAll(async () => {
  const a = await app();
  admin = await comeAdmin(a);
  const c = await comeUtente(a, admin, 'capo.officina', ['M-77']);
  capo = c.agente;
  await admin.put(`/admin/api/users/${c.id}`).send({ limitato: true });
  const ubi = await admin.post('/magazzino/api/ubicazioni').send({ nome: 'Cantiere M-77', tipo: 'cantiere', commessa: 'M-77' });
  expect(ubi.status).toBe(201);
  const ubiId = ubi.body.ubicazione?.id ?? ubi.body.id;
  const p = await admin.post('/magazzino/api/mezzi').send({ tipo_mezzo: 'Pala gommata', marca: 'Volvo', modello: 'L60', targa: 'AB 123 CD', matricola: 'VOL-9981', ubicazione_id: ubiId });
  pala = p.body.mezzo;
  const r = await admin.post('/magazzino/api/mezzi').send({ tipo_mezzo: 'Rullo compattatore', marca: 'Bomag', matricola: 'BW-120' });
  rullo = r.body.mezzo;
});

describe('conversioni', () => {
  it('numeri all’italiana e all’inglese, con simboli e unità', () => {
    expect(numeroDa('1.234,50', 'x')).toBe(1234.5);
    expect(numeroDa('1,234.50', 'x')).toBe(1234.5);
    expect(numeroDa('1.500', 'x')).toBe(1500);
    expect(numeroDa('€ 300', 'x')).toBe(300);
    expect(numeroDa('12,5 h', 'x')).toBe(12.5);
    expect(numeroDa('', 'x')).toBeNull();
    expect(() => numeroDa('-4', 'Costo')).toThrow(/negativo/);
    expect(() => numeroDa('boh', 'Costo')).toThrow(/serve un numero/);
  });
  it('date da testo, Date e numero di serie di Excel', () => {
    expect(dataDa('03/02/2025')).toBe('2025-02-03');
    expect(dataDa('2025-02-03 00:00')).toBe('2025-02-03');
    expect(dataDa(new Date(Date.UTC(2024, 11, 31)))).toBe('2024-12-31');
    expect(dataDa(45658)).toBe('2025-01-01');
    expect(() => dataDa('31/02/2025')).toThrow(/non valida/);
    expect(() => dataDa('01/01/1900')).toThrow(/non valida/);
  });
  it('tipo da testo libero', () => {
    expect(tipoDa('Tagliando 500 ore')).toBe('ordinaria');
    expect(tipoDa('RIPARAZIONE')).toBe('straordinaria');
    expect(tipoDa('Gomme / cingoli')).toBe('gomme');
    expect(tipoDa('')).toBe('altro');
    expect(() => tipoDa('lavaggio')).toThrow(/non riconosciuto/);
  });
  it('tipo del file dai primi byte', () => {
    expect(tipoFile(PDF)).toBe('application/pdf');
    expect(tipoFile(PNG)).toBe('image/png');
    expect(tipoFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(tipoFile(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
  });
});

describe('registro degli interventi', () => {
  it('a mano: salva, aggiorna il contaore, rifiuta il doppione e la data futura', async () => {
    const dati = { data: '2026-10-02', tipo: 'straordinaria', descrizione: 'Sostituzione tubo idraulico braccio', ore: '1.250', officina: 'Officina Rossi', costo: '380,00' };
    const r = await admin.post(`/magazzino/api/mezzi/${pala.id}/interventi`).send(dati);
    expect(r.status).toBe(201);
    expect((await admin.post(`/magazzino/api/mezzi/${pala.id}/interventi`).send(dati)).status).toBe(409);
    expect((await admin.post(`/magazzino/api/mezzi/${pala.id}/interventi`).send({ ...dati, data: '2099-01-01' })).status).toBe(400);
    expect((await admin.post(`/magazzino/api/mezzi/${pala.id}/interventi`).send({ data: '2026-10-02' })).status).toBe(400);
    const scheda = (await admin.get(`/magazzino/api/scansione?codice=${pala.codice}`)).body;
    expect(scheda.mezzo.ore_motore).toBe(1250);
    expect(scheda.interventi[0]).toMatchObject({ data: '2026-10-02', tipo: 'straordinaria', ore: 1250, costo: 380, officina: 'Officina Rossi', origine: 'manuale' });
  });

  it('modifica e (solo admin) elimina', async () => {
    const i = (await admin.get(`/magazzino/api/scansione?codice=${pala.codice}`)).body.interventi[0];
    expect((await admin.put(`/magazzino/api/interventi/${i.id}`).send({ ...i, costo: '410' })).status).toBe(200);
    const dopo = (await admin.get(`/magazzino/api/scansione?codice=${pala.codice}`)).body.interventi[0];
    expect(dopo.costo).toBe(410);
    expect((await capo.delete(`/magazzino/api/interventi/${i.id}`)).status).toBe(403);
  });

  it('la scadenza segnata fatta entra nel registro', async () => {
    const s = await admin.post(`/magazzino/api/mezzi/${pala.id}/scadenze`).send({ tipo: 'tagliando', descrizione: 'Tagliando 1500 h', ore_scadenza: 1500 });
    expect(s.status).toBe(201);
    const aperta = (await admin.get(`/magazzino/api/scansione?codice=${pala.codice}`)).body.scadenze.aperte[0];
    expect((await admin.post(`/magazzino/api/scadenze/${aperta.id}/fatta`).send({ data: '2026-11-10', ore: 1490, nota: 'Olio e filtri' })).status).toBe(200);
    const l = (await admin.get(`/magazzino/api/scansione?codice=${pala.codice}`)).body.interventi;
    expect(l[0]).toMatchObject({ data: '2026-11-10', tipo: 'ordinaria', descrizione: 'Tagliando 1500 h', ore: 1490, note: 'Olio e filtri', origine: 'scadenza' });
  });
});

describe('caricamento da Excel e CSV', () => {
  it('anteprima senza salvare, poi salvataggio; ricaricato non crea doppioni', async () => {
    const dati = await xlsx([
      ['Storico manutenzioni flotta'],
      [],
      ['Targa', 'Data intervento', 'Tipo', 'Lavori eseguiti', 'Contaore', 'Fornitore', 'Importo', 'Colonna strana'],
      ['AB-123-CD', new Date(Date.UTC(2025, 2, 14)), 'Tagliando', 'Tagliando 1000 ore', 1000, 'Volvo Service', 520.5, 'x'],
      ['BW-120', '20/06/2025', 'collaudo', 'Verifica annuale', '', '', '1.200,00', ''],
      ['XX-999', '01/07/2025', 'Riparazione', 'Mezzo sconosciuto', '', '', '', ''],
      ['BW-120', '31/02/2025', 'Riparazione', 'Data sbagliata', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
    ]);
    const a = await admin.post('/magazzino/api/interventi/importa').send({ nome: 'storico.xlsx', dati });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ valide: 2, doppioni: 0, errori: 2, salvate: 0 });
    expect(a.body.colonne.ignorate).toEqual(['Colonna strana']);
    expect(a.body.righe.find((r: { riga: number }) => r.riga === 6).errore).toMatch(/XX-999.*non trovato/);
    expect((await admin.get(`/magazzino/api/scansione?codice=${rullo.codice}`)).body.interventi).toHaveLength(0);

    const s = await admin.post('/magazzino/api/interventi/importa').send({ nome: 'storico.xlsx', dati, conferma: true });
    expect(s.body.salvate).toBe(2);
    const rul = (await admin.get(`/magazzino/api/scansione?codice=${rullo.codice}`)).body.interventi;
    expect(rul[0]).toMatchObject({ data: '2025-06-20', tipo: 'revisione', costo: 1200, origine: 'excel' });

    const di_nuovo = await admin.post('/magazzino/api/interventi/importa').send({ nome: 'storico.xlsx', dati });
    expect(di_nuovo.body).toMatchObject({ valide: 0, doppioni: 2 });
  });

  it('dalla scheda del mezzo la colonna Mezzo può mancare; CSV col punto e virgola', async () => {
    const csv = 'Data;Tipo;Descrizione lavori;Costo €\n05/01/2025;Gomme;"Due pneumatici; anteriori";"640,00"\n';
    const dati = Buffer.from(csv, 'utf8').toString('base64');
    expect((await admin.post('/magazzino/api/interventi/importa').send({ nome: 'gomme.csv', dati })).status).toBe(400);
    const r = await admin.post('/magazzino/api/interventi/importa').send({ nome: 'gomme.csv', dati, mezzo_id: rullo.id, conferma: true });
    expect(r.body.salvate).toBe(1);
    const l = (await admin.get(`/magazzino/api/scansione?codice=${rullo.codice}`)).body.interventi;
    expect(l.find((i: { tipo: string }) => i.tipo === 'gomme')).toMatchObject({ descrizione: 'Due pneumatici; anteriori', costo: 640 });
  });

  it('modello Excel con il codice del mezzo; .xls rifiutato', async () => {
    const m = await admin.get(`/magazzino/api/interventi/modello?mezzo_id=${pala.id}`).buffer(true).parse((res, cb) => {
      const parti: Buffer[] = [];
      res.on('data', (c: Buffer) => parti.push(c));
      res.on('end', () => cb(null, Buffer.concat(parti)));
    });
    expect(m.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(m.body);
    const ws = wb.getWorksheet('Manutenzioni')!;
    expect(ws.getCell('A1').value).toBe('Mezzo (codice, targa o matricola)');
    expect(ws.getCell('A2').value).toBe(pala.codice);
    const xls = await admin.post('/magazzino/api/interventi/importa').send({ nome: 'vecchio.xls', dati: Buffer.from('abcdefgh').toString('base64') });
    expect(xls.body.errore).toMatch(/\.xls/);
  });
});

describe('documenti del mezzo', () => {
  it('PDF e PNG si caricano e si scaricano; un HTML no', async () => {
    const r = await admin.post(`/magazzino/api/mezzi/${pala.id}/documenti`).send({ nome: 'libretto.pdf', categoria: 'libretto', dati: PDF.toString('base64'), scade_il: '2027-05-31' });
    expect(r.status).toBe(201);
    expect((await admin.post(`/magazzino/api/mezzi/${pala.id}/documenti`).send({ nome: 'targa.png', categoria: 'altro', titolo: 'Foto targa', dati: PNG.toString('base64') })).status).toBe(201);
    const html = await admin.post(`/magazzino/api/mezzi/${pala.id}/documenti`).send({ nome: 'x.pdf', categoria: 'altro', dati: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') });
    expect(html.status).toBe(400);
    expect((await admin.post(`/magazzino/api/mezzi/${pala.id}/documenti`).send({ nome: 'x.pdf', categoria: 'boh', dati: PDF.toString('base64') })).status).toBe(400);

    const docs = (await admin.get(`/magazzino/api/scansione?codice=${pala.codice}`)).body.documenti;
    expect(docs.map((x: { titolo: string }) => x.titolo).sort()).toEqual(['Foto targa', 'libretto']);
    const lib = docs.find((x: { categoria: string }) => x.categoria === 'libretto');
    expect(lib).toMatchObject({ tipo_file: 'application/pdf', scade_il: '2027-05-31', byte: PDF.length });
    expect(lib.dati).toBeUndefined(); // nella scheda solo i dati, non il file

    const f = await admin.get(`/magazzino/api/documenti/${lib.id}?scarica=1`);
    expect(f.status).toBe(200);
    expect(f.headers['content-type']).toMatch(/application\/pdf/);
    expect(f.headers['content-disposition']).toMatch(/^attachment; filename="libretto.pdf"/);
  });

  it('documento collegato a un intervento dello stesso mezzo, non di un altro', async () => {
    const i = (await admin.get(`/magazzino/api/scansione?codice=${rullo.codice}`)).body.interventi[0];
    expect((await admin.post(`/magazzino/api/mezzi/${pala.id}/documenti`).send({ nome: 'f.pdf', categoria: 'fattura', intervento_id: i.id, dati: PDF.toString('base64') })).status).toBe(400);
    expect((await admin.post(`/magazzino/api/mezzi/${rullo.id}/documenti`).send({ nome: 'f.pdf', categoria: 'fattura', intervento_id: i.id, dati: PDF.toString('base64') })).status).toBe(201);
    const l = (await admin.get(`/magazzino/api/scansione?codice=${rullo.codice}`)).body.interventi;
    expect(l.find((x: { id: number }) => x.id === i.id).documenti).toBe(1);
  });
});

describe('account limitato ai suoi cantieri', () => {
  it('sui mezzi del suo cantiere registra interventi e documenti; niente Excel né mezzi di altri', async () => {
    expect((await capo.post(`/magazzino/api/mezzi/${pala.id}/interventi`).send({ data: '2026-11-15', tipo: 'verifica', descrizione: 'Controllo livelli' })).status).toBe(201);
    expect((await capo.post(`/magazzino/api/mezzi/${pala.id}/documenti`).send({ nome: 'r.pdf', categoria: 'rapporto', dati: PDF.toString('base64') })).status).toBe(201);
    expect((await capo.post(`/magazzino/api/mezzi/${rullo.id}/interventi`).send({ data: '2026-11-15', descrizione: 'Non mio' })).status).toBe(403);
    expect((await capo.post('/magazzino/api/interventi/importa').send({ nome: 'a.csv', dati: 'YQ==' })).status).toBe(403);
    const docRullo = (await admin.get(`/magazzino/api/scansione?codice=${rullo.codice}`)).body.documenti[0];
    expect((await capo.get(`/magazzino/api/documenti/${docRullo.id}`)).status).toBe(403);
  });
});

describe('rapporto del registro', () => {
  it('interventi del periodo con il costo totale', async () => {
    const r = await admin.get('/magazzino/api/rapporti/manutenzioni?formato=stampa&dal=2025-01-01&al=2026-12-31');
    expect(r.status).toBe(200);
    expect(r.text).toContain('Registro manutenzioni dei mezzi');
    expect(r.text).toContain('Sostituzione tubo idraulico braccio');
    expect(r.text).toMatch(/costo totale/);
  });
});
