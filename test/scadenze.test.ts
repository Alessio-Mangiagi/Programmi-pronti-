/**
 * Scadenze e manutenzioni dei mezzi: stato (scaduta / in scadenza / ok) per data e per ore motore,
 * ripetizione automatica quando si segna "fatta", plancia, elenco mezzi, noli in scadenza, permessi.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { oggiRoma } from '../server/magazzino/aiuti';
import { piuMesi, statoScadenza } from '../server/magazzino/scadenze';
import { app, comeAdmin, comeUtente } from './aiuti';

let admin: Awaited<ReturnType<typeof comeAdmin>>;
let pino: Awaited<ReturnType<typeof comeUtente>>['agente'];
let escavatore: number;
const giorniDaOggi = (n: number) => new Date(Date.parse(oggiRoma() + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  const a = await app();
  admin = await comeAdmin(a);
  pino = (await comeUtente(a, admin, 'pino.mezzi', ['T-1'])).agente;
  const r = await admin.post('/magazzino/api/mezzi').send({ tipo_mezzo: 'Escavatore cingolato', marca: 'Caterpillar', modello: '320' });
  escavatore = r.body.mezzo.id;
});

describe('calcoli', () => {
  it('più mesi, anche a fine mese', () => {
    expect(piuMesi('2026-01-31', 1)).toBe('2026-02-28');
    expect(piuMesi('2028-01-31', 1)).toBe('2028-02-29');
    expect(piuMesi('2026-11-20', 12)).toBe('2027-11-20');
  });
  it('stato: il più urgente fra data e ore', () => {
    const base = { id: 1, mezzo_id: 1, tipo: 'tagliando', descrizione: null, ogni_mesi: null, ogni_ore: null, fatta_il: null, fatta_da: null, nota_fatta: null };
    expect(statoScadenza({ ...base, data_scadenza: '2026-11-19', ore_scadenza: null }, '2026-11-20').stato).toBe('scaduta');
    expect(statoScadenza({ ...base, data_scadenza: '2026-12-15', ore_scadenza: null }, '2026-11-20').stato).toBe('in_scadenza');
    expect(statoScadenza({ ...base, data_scadenza: '2027-06-01', ore_scadenza: 1000, ore_motore: 960 }, '2026-11-20')).toMatchObject({ stato: 'in_scadenza', ore_mancanti: 40 });
    expect(statoScadenza({ ...base, data_scadenza: null, ore_scadenza: 1000, ore_motore: 1000 }, '2026-11-20').stato).toBe('scaduta');
    expect(statoScadenza({ ...base, data_scadenza: '2027-06-01', ore_scadenza: null }, '2026-11-20').stato).toBe('ok');
  });
});

describe('scadenze dei mezzi', () => {
  it('si creano per data o per ore; senza nessuna delle due no', async () => {
    expect((await pino.post(`/magazzino/api/mezzi/${escavatore}/scadenze`).send({ tipo: 'bollo' })).status).toBe(400);
    expect((await pino.post(`/magazzino/api/mezzi/${escavatore}/scadenze`).send({ tipo: 'revisione', data_scadenza: giorniDaOggi(-3), ogni_mesi: 12 })).status).toBe(201);
    expect((await pino.post(`/magazzino/api/mezzi/${escavatore}/scadenze`).send({ tipo: 'tagliando', descrizione: 'Tagliando 500 h', ore_scadenza: 1000, ogni_ore: 500 })).status).toBe(201);
    expect((await pino.post(`/magazzino/api/mezzi/${escavatore}/scadenze`).send({ tipo: 'assicurazione', data_scadenza: giorniDaOggi(200) })).status).toBe(201);
    expect((await pino.post('/magazzino/api/mezzi/99999/scadenze').send({ tipo: 'bollo', data_scadenza: giorniDaOggi(5) })).status).toBe(404);
  });

  it('plancia ed elenco mezzi: la revisione è scaduta, il tagliando arriva con le ore', async () => {
    let dash = (await pino.get('/magazzino/api/dashboard')).body;
    expect(dash.scadenze.map((s: { tipo: string; stato: string }) => `${s.tipo}:${s.stato}`)).toEqual(['revisione:scaduta']);
    expect((await pino.put(`/magazzino/api/mezzi/${escavatore}/ore`).send({ ore: 960 })).status).toBe(200);
    dash = (await pino.get('/magazzino/api/dashboard')).body;
    expect(dash.scadenze.map((s: { tipo: string; stato: string }) => `${s.tipo}:${s.stato}`)).toEqual(['revisione:scaduta', 'tagliando:in_scadenza']);
    const m = (await pino.get('/magazzino/api/mezzi?q=Caterpillar')).body[0];
    expect(m).toMatchObject({ scadenze_vicine: 2, scadenze_passate: 1, ore_motore: 960 });
    // nella scheda del mezzo anche quella lontana, in fondo
    const scheda = (await pino.get(`/magazzino/api/scansione?codice=${m.codice}`)).body;
    expect(scheda.scadenze.aperte.map((s: { tipo: string }) => s.tipo)).toEqual(['revisione', 'tagliando', 'assicurazione']);
  });

  it('segnata fatta: la ricorrente riparte da sola (12 mesi dalla scadenza, 500 ore dalle ore del lavoro)', async () => {
    const aperte = (await pino.get('/magazzino/api/scadenze')).body.scadenze;
    const revisione = aperte.find((s: { tipo: string }) => s.tipo === 'revisione');
    const r1 = await pino.post(`/magazzino/api/scadenze/${revisione.id}/fatta`).send({ nota: 'Revisione presso officina Rossi' });
    expect(r1.status).toBe(200);
    expect(r1.body.prossima.data_scadenza).toBe(piuMesi(revisione.data_scadenza, 12));
    expect((await pino.post(`/magazzino/api/scadenze/${revisione.id}/fatta`).send({})).status).toBe(409);

    const tagliando = aperte.find((s: { tipo: string }) => s.tipo === 'tagliando');
    const r2 = await pino.post(`/magazzino/api/scadenze/${tagliando.id}/fatta`).send({ ore: 985 });
    expect(r2.body.prossima.ore_scadenza).toBe(1485);
    const m = (await pino.get('/magazzino/api/mezzi?q=Caterpillar')).body[0];
    expect(m.ore_motore).toBe(985); // il contaore letto al tagliando aggiorna quello del mezzo
    expect(m.scadenze_vicine).toBe(0);
    const scheda = (await pino.get(`/magazzino/api/scansione?codice=${m.codice}`)).body;
    expect(scheda.scadenze.fatte).toHaveLength(2);
    expect(scheda.scadenze.fatte.find((f: { tipo: string }) => f.tipo === 'revisione')).toMatchObject({ fatta_da: 'pino.mezzi', nota_fatta: 'Revisione presso officina Rossi' });
  });

  it('noli che finiscono entro 7 giorni nella plancia', async () => {
    await pino.post('/magazzino/api/mezzi').send({ tipo_mezzo: 'Piattaforma aerea', proprieta: 'nolo', ditta: 'Noleggi Etna', nolo_dal: giorniDaOggi(-20), nolo_al: giorniDaOggi(3) });
    await pino.post('/magazzino/api/mezzi').send({ tipo_mezzo: 'Gru', proprieta: 'nolo', ditta: 'Noleggi Etna', nolo_al: giorniDaOggi(40) });
    const noli = (await pino.get('/magazzino/api/dashboard')).body.noli_in_scadenza;
    expect(noli.map((n: { tipo_mezzo: string; giorni_mancanti: number }) => `${n.tipo_mezzo}:${n.giorni_mancanti}`)).toEqual(['Piattaforma aerea:3']);
  });

  it('eliminare una scadenza è da amministratori; tutto finisce nel registro', async () => {
    const s = (await pino.get('/magazzino/api/scadenze')).body.scadenze[0];
    expect((await pino.delete(`/magazzino/api/scadenze/${s.id}`)).status).toBe(403);
    expect((await admin.delete(`/magazzino/api/scadenze/${s.id}`)).status).toBe(200);
    const att = (await admin.get('/magazzino/api/admin/attivita?giorni=1&utente=pino.mezzi')).body;
    const azioni = (att.righe || att).map((r: { azione: string }) => r.azione);
    expect(azioni).toEqual(expect.arrayContaining(['scadenza', 'manutenzione', 'ore_motore']));
  });
});
