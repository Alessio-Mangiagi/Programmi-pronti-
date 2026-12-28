// "><(((º> sabusabu <º)))><"
// La pagina Estrazione SQL chiama SkyTower a nome dell'utente del portale, EMAIL compresa.
// Il SkyTower vero (skytower/apps/api/cde_api/modules/suite.py) trova l'utente dall'header
// X-Suite-Email: con il solo X-Suite-Utente cerca <username>@cosedilspa.com e, se non esiste,
// ripiega sull'utente tecnico (che non vede le commesse dell'utente) o risponde 403. Era il guasto
// del 23/12/2026: "GET /api/estrazione/cartelle?sistema=skytower -> 502: Nessun utente SkyTower ...".
// Qui le rotte di estrazione girano su un'app minima che mette in req.cosedil l'utente, come fa il
// gate SSO del portale; il SkyTower finto registra gli header che riceve (stato.ultimoChiama).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { creaSkyTowerFinto } from '../strumenti-prova/skytower-finto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-estrazione-utente-'));
const TOKEN = 'token-di-prova-utente-skytower';
const sky = creaSkyTowerFinto({ token: TOKEN });
await new Promise((ok) => sky.server.listen(0, '127.0.0.1', ok));

// Le variabili vanno messe prima di importare le rotte: config.js le legge all'import.
// SSO spento solo per far passare puoUsareSql; l'utente lo mette il middleware qui sotto.
process.env.COSEDIL_SSO = 'off';
process.env.DATA_DIR = TMP;
process.env.SUITE_URL_SKYTOWER = 'http://127.0.0.1:' + sky.server.address().port;
process.env.SUITE_TOKEN = TOKEN;
process.env.SKYTOWER_PROVA = '1';
process.env.VFP_ATTESA_MS = '1';

const { rotteEstrazione } = await import('../src/rotte/estrazione.js');

const UTENTE = { username: 'a.rossi', nome: 'Anna Rossi', email: 'anna.rossi@esempio.it', admin: true, proprietario: true };
const app = express();
app.use(express.json());
app.use((req, _res, next) => { req.cosedil = UTENTE; next(); });
app.use('/api', rotteEstrazione);
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const BASE = 'http://127.0.0.1:' + server.address().port;

test.after(() => {
  server.close();
  sky.server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('elenco delle commesse di SkyTower: il Ponte manda username ed email del portale', async () => {
  const r = await fetch(BASE + '/api/estrazione/cartelle?sistema=skytower');
  assert.equal(r.status, 200, await r.clone().text());
  const { voci } = await r.json();
  assert.ok(voci.some((v) => v.id === 'C-2024-015'), 'le commesse arrivano da SkyTower');
  assert.deepEqual(sky.stato.ultimoChiama, { utente: UTENTE.username, email: UTENTE.email });
});
