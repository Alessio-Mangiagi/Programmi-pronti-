// "><(((º> sabusabu <º)))><"
/**
 * Voce 23 (01/12/2026): chi può modificare le checklist e la prova di un requisito su un documento.
 * Regola dell'utente: modifica solo chi è abilitato (anche non amministratore), e abilitano solo gli
 * amministratori. Le rotte vere di requisiti.routes.ts girano su un'app Express di prova dove l'identità arriva da
 * header di test al posto del gate SSO (che qui chiederebbe il portale); cartella dell'app temporanea.
 */
import fs from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

jest.mock('../config', () => {
  const vero = jest.requireActual('../config');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('os'), path = require('path'), fsm = require('fs');
  return { ...vero, APP_DIR: fsm.mkdtempSync(path.join(os.tmpdir(), 'verifica-requisiti-permessi-')) };
});

let server: Server;
let base = '';
let pronto = '';
let inLettura = '';

beforeAll(async () => {
  delete process.env.COSEDIL_SSO;                       // gate "acceso": senza identità niente
  /* eslint-disable @typescript-eslint/no-require-imports */
  const express = require('express');
  require('../utils/logger').default.silent = true;
  const router = require('../routes/requisiti.routes').default;
  const { creaDocumento, salvaTesto } = require('../models/archivio');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const app = express();
  app.use(express.json());
  app.use((req: { header(n: string): string | undefined; cosedil?: unknown }, _res: unknown, next: () => void) => {
    const u = req.header('x-utente');
    if (u) req.cosedil = { username: u, nome: u, ruolo: req.header('x-ruolo') || 'utente', admin: req.header('x-admin') === '1' };
    next();
  });
  app.use(router);
  const d = creaDocumento({ nomeFile: 'durc.pdf', percorso: '', hash: 'h1', mime: 'application/pdf', byte: 10, caricatoDa: 'mrossi', etichette: [] });
  salvaTesto(d.id, [{ numero: 1, testo: 'Documento unico di regolarità contributiva DURC regolare, scadenza 31/12/2099' }]);
  pronto = d.id;
  inLettura = creaDocumento({ nomeFile: 'x.pdf', percorso: '', hash: 'h2', mime: 'application/pdf', byte: 10, caricatoDa: 'mrossi', etichette: [] }).id;
  server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((ok) => server.close(ok));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  fs.rmSync(require('../config').APP_DIR, { recursive: true, force: true });
});

const ADMIN = { 'x-utente': 'alessio_mangiagi', 'x-admin': '1' };
const MROSSI = { 'x-utente': 'mrossi' };
const SET = { nome: 'Subappalto', requisiti: [{ codice: 'R1', titolo: 'DURC', obbligatorio: true, regola: { tipo: 'presenza', termini: ['durc'] } }] };

async function chiama(metodo: string, percorso: string, chi: Record<string, string>, corpo?: unknown) {
  const r = await fetch(base + percorso, {
    method: metodo, headers: { ...chi, 'Content-Type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { stato: r.status, json: (await r.json().catch(() => ({}))) as any };
}

describe('permesso di modificare le checklist', () => {
  it('chi non è abilitato legge ma non scrive, e non vede né cambia l\'elenco', async () => {
    expect((await chiama('GET', '/api/requisiti', MROSSI)).stato).toBe(200);
    const r = await chiama('POST', '/api/requisiti', MROSSI, SET);
    expect(r.stato).toBe(403);
    expect(r.json.error).toMatch(/amministratore/);
    expect((await chiama('GET', '/api/permessi/checklist', MROSSI)).stato).toBe(403);
    expect((await chiama('PUT', '/api/permessi/checklist', MROSSI, { editori: ['mrossi'] })).stato).toBe(403);
  });

  it('l\'amministratore abilita (username normalizzati) e l\'abilitato scrive, anche senza essere admin', async () => {
    const p = await chiama('PUT', '/api/permessi/checklist', ADMIN, { editori: ['MRossi', 'mrossi', ' gaetano.petracca '] });
    expect(p.stato).toBe(200);
    expect(p.json.editorChecklist).toEqual(['gaetano.petracca', 'mrossi']);
    expect(p.json.aggiornatoDa).toBe('alessio_mangiagi');
    const creato = await chiama('POST', '/api/requisiti', MROSSI, SET);
    expect(creato.stato).toBe(201);
    const id = creato.json.set.id;
    expect((await chiama('PUT', `/api/requisiti/${id}`, MROSSI, { ...SET, nome: 'Subappalto 2026' })).stato).toBe(200);
    expect((await chiama('DELETE', `/api/requisiti/${id}`, MROSSI)).stato).toBe(200);
    // tolto dall'elenco: torna in sola lettura
    await chiama('PUT', '/api/permessi/checklist', ADMIN, { editori: ['gaetano.petracca'] });
    expect((await chiama('POST', '/api/requisiti', MROSSI, SET)).stato).toBe(403);
  });

  it('username non validi rifiutati; token di servizio mai abilitato; senza identità niente', async () => {
    const r = await chiama('PUT', '/api/permessi/checklist', ADMIN, { editori: ['mario rossi'] });
    expect(r.stato).toBe(400);
    expect(r.json.error).toMatch(/mario rossi/);
    expect((await chiama('PUT', '/api/permessi/checklist', ADMIN, { editori: 'mrossi' })).stato).toBe(400);
    await chiama('PUT', '/api/permessi/checklist', ADMIN, { editori: ['skytower'] });
    expect((await chiama('POST', '/api/requisiti', { 'x-utente': 'skytower', 'x-ruolo': 'suite' }, SET)).stato).toBe(403);
    expect((await chiama('POST', '/api/requisiti', {}, SET)).stato).toBe(401);
  });
});

describe('prova di un requisito su un documento letto', () => {
  it('dice subito se la regola trova quello che serve', async () => {
    const si = await chiama('POST', '/api/requisiti/prova', MROSSI, { documentoId: pronto, requisito: { regola: { tipo: 'presenza', termini: ['durc'] } } });
    expect(si.stato).toBe(200);
    expect(si.json.risultato.esito).toBe('ok');
    const no = await chiama('POST', '/api/requisiti/prova', MROSSI, { documentoId: pronto, requisito: { regola: { tipo: 'presenza', termini: ['polizza'] } } });
    expect(no.json.risultato.esito).toBe('ko');
    const data = await chiama('POST', '/api/requisiti/prova', MROSSI, {
      documentoId: pronto, requisito: { regola: { tipo: 'scadenza', pattern: 'scadenza (\\d{2}/\\d{2}/\\d{4})', preavvisoGiorni: 30 } } });
    expect(data.json.risultato.esito).toBe('ok');
  });

  it('errori chiari: regola sbagliata, documento non letto o assente', async () => {
    const r = await chiama('POST', '/api/requisiti/prova', MROSSI, { documentoId: pronto, requisito: { regola: { tipo: 'regex', pattern: '(a+)+' } } });
    expect(r.stato).toBe(400);
    expect(r.json.error).toMatch(/annidati/);
    expect((await chiama('POST', '/api/requisiti/prova', MROSSI, { documentoId: inLettura, requisito: SET.requisiti[0] })).stato).toBe(409);
    expect((await chiama('POST', '/api/requisiti/prova', MROSSI, { documentoId: 'doc_nessuno', requisito: SET.requisiti[0] })).stato).toBe(404);
  });
});
