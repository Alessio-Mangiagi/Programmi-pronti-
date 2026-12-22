// "><(((º> sabusabu <º)))><"
// Il Ponte Trimble e' solo del proprietario della suite (18/12/2026): ammessoAlPonte in server.js,
// seconda difesa dopo soloProprietario del portale. Qui il gate SSO e' ACCESO (gli altri test lo
// spengono): un file a parte perche' server.js legge COSEDIL_SSO e PONTE_AMMESSI al caricamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-proprietario-'));
process.env.COSEDIL_SSO = 'on';
process.env.DATA_DIR = TMP;
process.env.PONTE_AMMESSI = 'Ospite.Fidato';
const { ammessoAlPonte } = await import('../server.js');
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('entra solo il proprietario della suite (o chi e\' in PONTE_AMMESSI)', () => {
  assert.equal(ammessoAlPonte({ cosedil: { username: 'a.mangiagi', admin: true, proprietario: true } }), true);
  assert.equal(ammessoAlPonte({ cosedil: { username: 'm.colombo', admin: true, proprietario: false } }), false, 'un altro amministratore no');
  assert.equal(ammessoAlPonte({ cosedil: { username: 'ospite.fidato', admin: true, proprietario: false } }), true);
  assert.equal(ammessoAlPonte({}), false, 'senza utente del portale no');
});
