// "><(((º> sabusabu <º)))><"
// Accesso a Viewpoint For Projects con Trimble ID (VFP_ACCESSO=trimble): login dal browser
// (OAuth2 authorization code + PKCE), refresh token conservato, token rinnovato da solo,
// pulsante «Accedi a Viewpoint» quando il login manca. Tutto contro un Viewpoint finto:
// servizio dei token (/token) e una rotta di lettura (/vfp/api/v1/enterprises).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const AZIENDA = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const visto = [];                                   // corpi delle richieste a /token, gia' letti come modulo
const scena = { refreshValido: 'refresh-1', erroreRefresh: null };
const json = (res, stato, dati) => { res.writeHead(stato, { 'content-type': 'application/json' }); res.end(JSON.stringify(dati)); };

const finto = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => { corpo += c; });
  req.on('end', () => {
    if (req.url === '/token' && req.method === 'POST') {
      const m = Object.fromEntries(new URLSearchParams(corpo));
      visto.push(m);
      if (m.client_id !== 'app-cosedil') return json(res, 400, { error: 'invalid_client' });
      if (m.grant_type === 'authorization_code') {
        if (m.code !== 'codice-buono' || !m.code_verifier) return json(res, 400, { error: 'invalid_grant' });
        return json(res, 200, { access_token: 'tok-a', refresh_token: scena.refreshValido, expires_in: 3600 });
      }
      if (m.grant_type === 'refresh_token') {
        if (scena.erroreRefresh) return json(res, 400, { error: scena.erroreRefresh });
        if (m.refresh_token !== scena.refreshValido) return json(res, 400, { error: 'invalid_grant' });
        return json(res, 200, { access_token: 'tok-r', expires_in: 3600 });
      }
      return json(res, 400, { error: 'unsupported_grant_type' });
    }
    if (req.url === '/vfp/api/v1/enterprises') {
      if (!/^Bearer tok-/.test(req.headers.authorization || '')) return json(res, 401, {});
      return json(res, 200, [{ Id: AZIENDA, Name: 'Cosedil S.p.A.' }]);
    }
    json(res, 404, {});
  });
});
await new Promise((ok) => finto.listen(0, '127.0.0.1', ok));
const qui = 'http://127.0.0.1:' + finto.address().port;

const CARTELLA = fs.mkdtempSync(path.join(os.tmpdir(), 'trimble-vfp-tid-test-'));
process.env.COSEDIL_SSO = 'off';
process.env.DATA_DIR = CARTELLA;
process.env.VFP_ATTESA_MS = '1';
process.env.VFP_ACCESSO = 'trimble';
process.env.VFP_EMAIL = 'mario.rossi@esempio.it';
process.env.VFP_CLIENT_ID = 'app-cosedil';
process.env.VFP_CLIENT_SECRET = '';
process.env.VFP_USERNAME = '';
process.env.VFP_PASSWORD = '';
process.env.VFP_AUTH_URL = qui + '/connect/authorize';
process.env.VFP_TOKEN_URL = qui + '/token';
process.env.VFP_STS_URL = qui + '/STS';
process.env.VFP_API_BASE = qui;

const { app } = await import('../server.js');
const { CONFIG } = await import('../src/config.js');
const { _svuotaCacheToken } = await import('../src/trimble/vfp.js');
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = 'http://127.0.0.1:' + server.address().port;

test.after(() => {
  server.close();
  finto.close();
  fs.rmSync(CARTELLA, { recursive: true, force: true });
});

const fileRefresh = () => path.join(CONFIG.cartellaDati, 'vfp-oauth.json');

/** Fa partire il login come il pulsante: restituisce i parametri dell'indirizzo di Trimble. */
async function avviaLogin() {
  const res = await fetch(base + '/api/vfp/accesso', { redirect: 'manual' });
  assert.equal(res.status, 302);
  const dove = new URL(res.headers.get('location'));
  assert.equal(dove.origin + dove.pathname, qui + '/connect/authorize');
  return dove.searchParams;
}

test('senza login: stato "da collegare", con il pulsante Accedi nelle destinazioni', async () => {
  const st = await (await fetch(base + '/api/vfp/stato')).json();
  assert.equal(st.configurato, false);
  assert.equal(st.accesso, 'trimble');
  assert.equal(st.email, 'mario.rossi@esempio.it');
  assert.match(st.motivo, /login a Viewpoint con Trimble ID \(mario\.rossi@esempio\.it\)/);
  const travaso = await (await fetch(base + '/api/travaso/stato')).json();
  const vfp = travaso.sistemi.find((s) => s.id === 'vfp');
  assert.equal(vfp.pronto, false);
  assert.equal(vfp.login, '/api/vfp/accesso');
  // le letture non partono: 503 con il motivo, non un 502 "di Viewpoint"
  const r = await fetch(base + '/api/vfp/cartelle');
  assert.equal(r.status, 503);
});

test('login: PKCE, mail suggerita, state monouso; poi le letture funzionano', async () => {
  const p = await avviaLogin();
  assert.equal(p.get('client_id'), 'app-cosedil');
  assert.equal(p.get('login_hint'), 'mario.rossi@esempio.it');
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.match(p.get('scope'), /offline_access/);
  assert.match(p.get('redirect_uri'), /\/api\/vfp\/ritorno$/);

  // un ritorno con uno state inventato non collega niente
  const falso = await fetch(base + '/api/vfp/ritorno?code=codice-buono&state=inventato');
  assert.equal(falso.status, 400);

  const ok = await fetch(base + `/api/vfp/ritorno?code=codice-buono&state=${encodeURIComponent(p.get('state'))}`);
  assert.equal(ok.status, 200);
  // il verifier mandato al servizio dei token corrisponde alla challenge della pagina di login
  const scambio = visto.find((m) => m.grant_type === 'authorization_code');
  assert.equal(crypto.createHash('sha256').update(scambio.code_verifier).digest('base64url'), p.get('code_challenge'));
  // lo stesso state non vale una seconda volta
  assert.equal((await fetch(base + `/api/vfp/ritorno?code=codice-buono&state=${encodeURIComponent(p.get('state'))}`)).status, 400);

  // il refresh token sta su disco, la pagina non mostra piu' il pulsante
  assert.equal(JSON.parse(fs.readFileSync(fileRefresh(), 'utf8')).refresh_token, 'refresh-1');
  const st = await (await fetch(base + '/api/vfp/stato')).json();
  assert.equal(st.configurato, true);
  assert.equal(st.motivo, null);
  const vfp = (await (await fetch(base + '/api/travaso/stato')).json()).sistemi.find((s) => s.id === 'vfp');
  assert.equal(vfp.pronto, true);
  assert.equal(vfp.login, null);

  // dopo un riavvio (cache vuota) il token si rinnova da solo con il refresh token salvato
  _svuotaCacheToken();
  const r = await fetch(base + '/api/vfp/cartelle');
  assert.equal(r.status, 200);
  assert.match(JSON.stringify(await r.json()), /Cosedil S\.p\.A\./);
  assert.ok(visto.some((m) => m.grant_type === 'refresh_token' && m.refresh_token === 'refresh-1'));
});

test('login annullato su Trimble: 400 con il motivo', async () => {
  const r = await fetch(base + '/api/vfp/ritorno?error=access_denied');
  assert.equal(r.status, 400);
  assert.match((await r.json()).errore, /rifiutato il login: access_denied/);
});

test('refresh token scaduto: dimenticato, e la pagina chiede di nuovo il login', async () => {
  _svuotaCacheToken();
  scena.erroreRefresh = 'invalid_grant';
  const r = await fetch(base + '/api/vfp/cartelle');
  assert.equal(r.status, 502);
  const testo = JSON.stringify(await r.json());
  assert.match(testo, /scaduto/);
  assert.equal(testo.includes('refresh-1'), false);              // il token non esce mai
  assert.equal(fs.existsSync(fileRefresh()), false);
  const st = await (await fetch(base + '/api/vfp/stato')).json();
  assert.equal(st.configurato, false);
  assert.match(st.motivo, /manca il login/);
  scena.erroreRefresh = null;
});

test('senza VFP_CLIENT_ID: il motivo dice a chi chiederlo', async () => {
  const prima = CONFIG.vfp.clientId;
  CONFIG.vfp.clientId = '';
  try {
    const st = await (await fetch(base + '/api/vfp/stato')).json();
    assert.match(st.motivo, /manca VFP_CLIENT_ID in \.env .*support@4projects\.com/);
    assert.equal((await fetch(base + '/api/vfp/accesso', { redirect: 'manual' })).status, 503);
  } finally {
    CONFIG.vfp.clientId = prima;
  }
});
