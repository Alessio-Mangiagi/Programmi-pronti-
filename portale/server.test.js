// Test del portale. Zero dipendenze: node --test (Node >= 18).
//   npm test
//
// server.js, importato come modulo, non apre porte e non tocca data/.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// I test delle app riservate leggono utenti.json. DATA_DIR va spostata PRIMA di
// require('./server.js'), che la risolve una volta sola al caricamento: così i
// test non leggono (né sporcano) i dati veri del portale.
const DATA_TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'portale-test-'));
process.env.DATA_DIR = DATA_TMP;
// Documenti delle commesse (CONTRATTI §14): cartella base e dominio di prova per TUTTO il file. Salvare o importare
// commesse crea le loro cartelle: senza questa riga finirebbero in «Documenti commesse» nella radice della suite.
// PORTALE_REGISTRO_COMMESSE (registro temporaneo) la imposta conRegistroDiProva, più in basso, solo per i suoi test.
process.env.SUITE_DOCUMENTI_DIR = path.join(DATA_TMP, 'Documenti commesse');
process.env.SUITE_DOMINIO_DOCUMENTI = 'documenti.prova.local';
delete process.env.PORTALE_REGISTRO_COMMESSE;
fs.writeFileSync(path.join(DATA_TMP, 'utenti.json'), JSON.stringify([
  { username: 'mrossi', nome: 'Mario Rossi', ruolo: 'utente', apps: ['requisiti'] },
  { username: 'gverdi', nome: 'Giulia Verdi', ruolo: 'utente' },
  // abilitata solo al Magazzino: vede la tessera "DDT e Magazzino" (09/11/2026)
  { username: 'tneri', nome: 'Tea Neri', ruolo: 'utente', apps: ['magazzino'] },
]));
test.after(() => fs.rmSync(DATA_TMP, { recursive: true, force: true }));

const {
  ipMatches, isAdminForApp, clientIp,
  portalHostname, appUrl, isSuiteOrigin,
  loginKey, loginBlockedMs, noteLoginFail, clearLoginFails, LOGIN_MAX_FAIL, LOGIN_MAX_FAIL_IP,
  parseNetstatPid,
  rispondiAssistente, APPS, sottodominio,
  rowsToUsers, csvToRows,
  accessoApp, accessoDiretto, appsUtente, appsPredefinite, appAssegnabili, filtraApps,
  riepilogoAttivita, riepilogoUtenti, calendarioAttivita,
  normalizzaAvviso, unisciAvviso, potaAvvisi, vistaAvvisi, raccogliAvvisi, loadAvvisi,
  ipInterno, validaRichiesta, passwordTemporanea, emailPerRichiesta,
  motivoNoDisattiva,
  segnaPresenza, chiudiPresenzeScadute, inUso, pulisciTestoEvento, PRESENZA_TIMEOUT_MS,
} = require('./server.js');

const reqCon = (host, headers = {}) => ({ headers: Object.assign({ host }, headers), socket: {} });

// ---------------------------------------------------------------------------
// URL delle app: devono seguire l'host da cui arriva la richiesta, altrimenti
// in LAN il pulsante "Apri" manda l'utente sul proprio PC.
// ---------------------------------------------------------------------------
test('portalHostname: toglie la porta', () => {
  assert.equal(portalHostname(reqCon('192.168.1.5:8080')), '192.168.1.5');
  assert.equal(portalHostname(reqCon('localhost:8080')), 'localhost');
  assert.equal(portalHostname(reqCon('srv-cosedil')), 'srv-cosedil');
});

test('portalHostname: IPv6 fra parentesi', () => {
  assert.equal(portalHostname(reqCon('[::1]:8080')), '[::1]');
});

test('portalHostname: Host mancante -> localhost', () => {
  assert.equal(portalHostname({ headers: {} }), 'localhost');
});

test('appUrl: usa host del portale, non localhost', () => {
  const app = { porta: 5050 };
  assert.equal(appUrl(reqCon('192.168.1.5:8080'), app), 'http://192.168.1.5:5050');
  assert.equal(appUrl(reqCon('localhost:8080'), app), 'http://localhost:5050');
});

// ---------------------------------------------------------------------------
// CORS di /api/verify (SSO fra le app della suite).
// ---------------------------------------------------------------------------
test('isSuiteOrigin: loopback e stesso host del portale, su porte della suite', () => {
  const req = reqCon('192.168.1.5:8080');
  assert.ok(isSuiteOrigin('http://localhost:5050', req));
  assert.ok(isSuiteOrigin('http://127.0.0.1:5170', req));
  assert.ok(isSuiteOrigin('http://192.168.1.5:5050', req));    // stesso host del portale
  assert.ok(isSuiteOrigin('http://192.168.1.5:5180', req));
});

test('isSuiteOrigin: nome di rete del server ammesso', () => {
  assert.ok(isSuiteOrigin('http://srv-cosedil:5050', reqCon('srv-cosedil:8080')));
  assert.ok(isSuiteOrigin('http://SRV-COSEDIL:5050', reqCon('srv-cosedil:8080')));
});

test('isSuiteOrigin: altri host della LAN respinti (prima passavano)', () => {
  // Un IP privato DIVERSO da quello del portale non è un'app della suite: è
  // un altro PC. Una pagina ostile lì ospitata non deve leggere /api/verify.
  const req = reqCon('192.168.1.5:8080');
  assert.equal(isSuiteOrigin('http://10.0.0.7:5001', req), false);
  assert.equal(isSuiteOrigin('http://172.16.3.2:5180', req), false);
  assert.equal(isSuiteOrigin('http://192.168.1.99:5050', req), false);
});

test('isSuiteOrigin: porte fuori dalla suite respinte anche su host giusto', () => {
  const req = reqCon('192.168.1.5:8080');
  assert.equal(isSuiteOrigin('http://192.168.1.5:4444', req), false);
  assert.equal(isSuiteOrigin('http://localhost:9999', req), false);
  assert.equal(isSuiteOrigin('http://127.0.0.1', req), false);   // porta 80 implicita
});

test('isSuiteOrigin: internet e host estranei respinti', () => {
  const req = reqCon('192.168.1.5:8080');
  assert.equal(isSuiteOrigin('http://evil.com', req), false);
  assert.equal(isSuiteOrigin('https://cosedilspa.com', req), false);
  assert.equal(isSuiteOrigin('http://172.32.0.1:5050', req), false);
  assert.equal(isSuiteOrigin('http://8.8.8.8:5050', req), false);
  assert.equal(isSuiteOrigin('', req), false);
  assert.equal(isSuiteOrigin('null', req), false);
  assert.equal(isSuiteOrigin('file:///C:/x.html', req), false);
});

test('isSuiteOrigin: un dominio che contiene un IP privato non passa', () => {
  assert.equal(isSuiteOrigin('http://192.168.1.5.evil.com', reqCon('192.168.1.5:8080')), false);
});

// ---------------------------------------------------------------------------
// Freno ai tentativi di login.
// ---------------------------------------------------------------------------
test('login: blocca dopo LOGIN_MAX_FAIL (15) tentativi falliti', () => {
  const k = loginKey('mario', '192.168.1.9');
  clearLoginFails(k);
  assert.equal(LOGIN_MAX_FAIL, 15);
  for (let i = 0; i < LOGIN_MAX_FAIL - 1; i++) noteLoginFail(k);
  assert.equal(loginBlockedMs(k), 0, 'al penultimo tentativo deve ancora poter provare');
  noteLoginFail(k);
  assert.ok(loginBlockedMs(k) > 0, 'all’ultimo scatta il blocco');
  clearLoginFails(k);
});

test('login: il blocco scade', () => {
  const k = loginKey('mario', '192.168.1.9');
  clearLoginFails(k);
  const t0 = 1_000_000;
  for (let i = 0; i < LOGIN_MAX_FAIL; i++) noteLoginFail(k, t0);
  assert.ok(loginBlockedMs(k, t0 + 60_000) > 0, 'dopo un minuto ancora bloccato');
  assert.equal(loginBlockedMs(k, t0 + 16 * 60_000), 0, 'dopo un quarto d\'ora si riprova');
  clearLoginFails(k);
});

test('login: il successo azzera i tentativi', () => {
  const k = loginKey('mario', '192.168.1.9');
  clearLoginFails(k);
  for (let i = 0; i < 4; i++) noteLoginFail(k);
  clearLoginFails(k);
  noteLoginFail(k);
  assert.equal(loginBlockedMs(k), 0);
  clearLoginFails(k);
});

test('login: contatore per solo IP con soglia propria, sopra quella per account', () => {
  // Stesso IP, username sempre diversi: il contatore per utente+IP non scatta
  // mai, quello per IP sì. È il freno alla scansione di account.
  const kIp = loginKey('*', '192.168.1.77');
  clearLoginFails(kIp);
  assert.ok(LOGIN_MAX_FAIL_IP > LOGIN_MAX_FAIL, 'il blocco del PC non deve scattare prima di quello dell’account');
  for (let i = 0; i < LOGIN_MAX_FAIL_IP - 1; i++) noteLoginFail(kIp, Date.now(), LOGIN_MAX_FAIL_IP);
  assert.equal(loginBlockedMs(kIp), 0, 'al penultimo può ancora provare');
  noteLoginFail(kIp, Date.now(), LOGIN_MAX_FAIL_IP);
  assert.ok(loginBlockedMs(kIp) > 0, 'all’ultimo scatta il blocco IP');
  clearLoginFails(kIp);
});

test('login: il blocco è per utente+IP, non per utente', () => {
  const k1 = loginKey('mario', '192.168.1.9');
  const k2 = loginKey('mario', '192.168.1.10');
  clearLoginFails(k1); clearLoginFails(k2);
  for (let i = 0; i < LOGIN_MAX_FAIL; i++) noteLoginFail(k1);
  assert.ok(loginBlockedMs(k1) > 0);
  assert.equal(loginBlockedMs(k2), 0, 'un altro PC non deve restare fuori');
  clearLoginFails(k1); clearLoginFails(k2);
});

test('loginKey: username normalizzato', () => {
  assert.equal(loginKey('  Mario  ', '10.0.0.1'), loginKey('mario', '10.0.0.1'));
});

// ---------------------------------------------------------------------------
// Spegnimento app: lettura dell'output di netstat.
// ---------------------------------------------------------------------------
const NETSTAT = [
  '',
  'Connessioni attive',
  '',
  '  Proto  Indirizzo locale       Indirizzo esterno      Stato           PID',
  '  TCP    0.0.0.0:5050           0.0.0.0:0              LISTENING       4321',
  '  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       9999',
  '  TCP    192.168.1.5:5050       192.168.1.9:51234      ESTABLISHED     4321',
  '  TCP    0.0.0.0:50500          0.0.0.0:0              LISTENING       7777',
  '  TCP    [::]:5050              [::]:0                 LISTENING       4321',
  // netstat senza '-p TCP' (serve per vedere [::1], IPv6): arrivano anche UDP e
  // [::1] - vite legato a "localhost" sta esattamente li'.
  '  UDP    0.0.0.0:5179           *:*                                    2222',
  '  TCP    [::1]:5179             [::]:0                 LISTENING       8852',
].join('\r\n');

test('parseNetstatPid: trova il PID in ascolto sulla porta', () => {
  assert.deepEqual(parseNetstatPid(NETSTAT, 5050), [4321]);
  assert.deepEqual(parseNetstatPid(NETSTAT, 5173), [9999]);
});

test('parseNetstatPid: vede [::1] (IPv6 localhost) e ignora le righe UDP', () => {
  assert.deepEqual(parseNetstatPid(NETSTAT, 5179), [8852]);
});

test('parseNetstatPid: non confonde 5050 con 50500', () => {
  assert.deepEqual(parseNetstatPid(NETSTAT, 50500), [7777]);
});

test('parseNetstatPid: ignora le connessioni non in ascolto', () => {
  // 51234 compare solo come porta remota di una ESTABLISHED: nessuno ascolta lì.
  assert.deepEqual(parseNetstatPid(NETSTAT, 51234), []);
});

test('parseNetstatPid: porta libera -> nessun PID', () => {
  assert.deepEqual(parseNetstatPid(NETSTAT, 6000), []);
  assert.deepEqual(parseNetstatPid('', 5050), []);
});

// ---------------------------------------------------------------------------
// Assistente: non deve rivelare le porte delle app.
// ---------------------------------------------------------------------------
test('assistente: non dice mai la porta', () => {
  const domande = [
    'che porta usa il ddt?', 'porte', 'indirizzo ocr', 'url agente',
    'link scadenzario', 'localhost', 'cosa fa il ddt?', 'quali app ci sono?',
    'come avvio ocr?', 'ciao',
  ];
  for (const d of domande) {
    const { risposta } = rispondiAssistente(d, APPS);
    for (const a of APPS) {
      assert.ok(!risposta.includes(String(a.porta)), `"${d}" rivela la porta ${a.porta}: ${risposta}`);
    }
    assert.ok(!/localhost/i.test(risposta), `"${d}" rivela localhost: ${risposta}`);
  }
});

test('assistente: alla domanda sulla porta risponde comunque qualcosa di utile', () => {
  const { risposta, apps } = rispondiAssistente('che porta usa il ddt?', APPS);
  assert.match(risposta, /scheda .* apre/);
  assert.deepEqual(apps, ['ddt']);
});

test('assistente: vede solo le app che gli passi (adminOnly filtrate a monte)', () => {
  const visibili = APPS.filter((a) => !a.adminOnly);
  const { risposta } = rispondiAssistente('quali app ci sono?', visibili);
  assert.ok(!/Auguri/i.test(risposta), 'app riservata citata a un non-admin');
});

// ---------------------------------------------------------------------------
// Admin per-IP / per-app.
// ---------------------------------------------------------------------------
test('ipMatches: esatto, CIDR e jolly', () => {
  assert.ok(ipMatches('192.168.1.10', '192.168.1.10'));
  // "><(((º> sabusabu <º)))><"
  assert.ok(ipMatches('192.168.1.10', '192.168.1.0/24'));
  assert.ok(ipMatches('192.168.1.10', '*'));
  assert.equal(ipMatches('192.168.2.10', '192.168.1.0/24'), false);
  assert.equal(ipMatches('192.168.1.10', ''), false);
});

test('isAdminForApp: ruolo, elevazione per app e jolly', () => {
  assert.ok(isAdminForApp({ ruolo: 'admin', adm: [] }, 'ddt'));
  assert.ok(isAdminForApp({ ruolo: 'utente', adm: ['ddt'] }, 'ddt'));
  assert.ok(isAdminForApp({ ruolo: 'utente', adm: ['*'] }, 'portale'));
  assert.equal(isAdminForApp({ ruolo: 'utente', adm: ['ddt'] }, 'ocr'), false);
  assert.equal(isAdminForApp(null, 'ddt'), false);
});

// ---------------------------------------------------------------------------
// Programmi visibili per utente: chi vede cosa, e chi ci entra davvero. La
// stessa funzione governa le card e il gate SSO (/api/verify).
// ---------------------------------------------------------------------------
const normale = { id: 'ocr' };
const soloAdmin = { id: 'auguri', adminOnly: true };
const riservata = { id: 'requisiti', riservata: true };
// mrossi ha un elenco esplicito (solo requisiti), gverdi nessuno (default).
const admin = { username: 'capo', ruolo: 'admin', adm: [] };
const conElenco = { username: 'mrossi', ruolo: 'utente', adm: [] };
const senzaElenco = { username: 'gverdi', ruolo: 'utente', adm: [] };

test("accessoApp: senza elenco proprio si vedono i programmi di tutti", () => {
  assert.ok(accessoApp(normale, senzaElenco));
  assert.equal(accessoApp(riservata, senzaElenco), false, "le riservate no");
  assert.equal(accessoApp(normale, null), false, "senza sessione non entra nessuno");
});

test("accessoApp: con un elenco proprio si vede solo quello", () => {
  assert.ok(accessoApp(riservata, conElenco));
  assert.equal(accessoApp(normale, conElenco), false, "ocr non è nel suo elenco");
});

test("accessoApp: adminOnly resta agli admin del portale", () => {
  assert.ok(accessoApp(soloAdmin, admin));
  assert.equal(accessoApp(soloAdmin, { username: 'mrossi', ruolo: 'utente', adm: ['requisiti'] }), false);
});

test("accessoApp: admin del portale e admin per-IP di quell'app entrano comunque", () => {
  assert.ok(accessoApp(riservata, admin), "admin del portale");
  assert.ok(accessoApp(riservata, { username: 'gverdi', ruolo: 'utente', adm: ['requisiti'] }), 'admin per-IP');
  assert.equal(accessoApp(riservata, { username: 'ignoto', ruolo: 'utente', adm: [] }), false, 'utente che non esiste più');
});

// "DDT e Magazzino" (09/11/2026): una tessera sola, che comprende il Magazzino. La vede (e ci entra:
// la stessa funzione risponde a /api/verify) chi è abilitato a uno dei due; il Magazzino non ha più
// una tessera propria ma resta nel registro (abilitazioni, "da fare", commesse).
test("accessoApp: 'DDT e Magazzino' per chi è abilitato al Lettore DDT o al Magazzino", () => {
  const ddt = APPS.find((a) => a.id === 'ddt');
  const magazzino = APPS.find((a) => a.id === 'magazzino');
  assert.deepEqual(ddt.comprende, ['magazzino']);
  assert.equal(magazzino.dentro, 'ddt');
  const soloMagazzino = { username: 'tneri', ruolo: 'utente', adm: [] };
  assert.ok(accessoApp(ddt, soloMagazzino), 'abilitata al magazzino: vede la tessera unica');
  assert.ok(accessoApp(magazzino, soloMagazzino));
  assert.equal(accessoApp(ddt, conElenco), false, 'mrossi ha solo requisiti: niente DDT e Magazzino');
  assert.ok(accessoApp(ddt, senzaElenco), 'default: tutti e due');
  // /api/verify manda anche "diretto": il Lettore DDT crea l'account solo a chi ha la spunta del DDT,
  // non a chi entra dalla tessera unica perché abilitato al solo Magazzino (un solo login, 09/11/2026)
  assert.equal(accessoDiretto(ddt, soloMagazzino), false, 'solo Magazzino: non è un utente del Lettore DDT');
  assert.ok(accessoDiretto(magazzino, soloMagazzino));
  assert.ok(accessoDiretto(ddt, senzaElenco), 'default: abilitato al Lettore DDT');
  assert.ok(accessoDiretto(ddt, { username: 'chiunque', ruolo: 'admin', adm: [] }), 'admin del portale: sempre');
});

test("appsUtente: elenco esplicito, default per chi non ce l'ha", () => {
  assert.deepEqual(appsUtente('mrossi'), ['requisiti']);
  assert.deepEqual(appsUtente('gverdi'), appsPredefinite());
  assert.deepEqual(appsUtente('ignoto'), []);
});

test("appsPredefinite: tutte tranne adminOnly e riservate", () => {
  const def = appsPredefinite();
  assert.ok(def.includes('ocr'));
  assert.equal(def.includes('requisiti'), false, 'riservata: va spuntata a mano');
  assert.equal(def.includes('auguri'), false, 'adminOnly: segue il ruolo');
});

test("filtraApps: scarta id sconosciuti, adminOnly e doppioni", () => {
  assert.deepEqual(filtraApps(['requisiti', 'requisiti']), ['requisiti']);
  assert.deepEqual(filtraApps(['ocr', 'auguri', 'portale', 'inventata']), ['ocr']);
  assert.deepEqual(filtraApps(null), []);
});

test("appAssegnabili: tutte le app tranne le adminOnly, con il flag riservata", () => {
  const ids = appAssegnabili().map((a) => a.id);
  assert.deepEqual(ids, APPS.filter((a) => !a.adminOnly).map((a) => a.id));
  assert.equal(appAssegnabili().find((a) => a.id === 'requisiti').riservata, true);
});

// Timbri per VFP (06/11/2026): riservata per scelta dell'utente — la vede solo
// chi ha la spunta in Abilitazioni — e la cartella deve poter fare da sottodominio.
test('Timbri per VFP: riservata, assegnabile, fuori dal default, cartella valida come sottodominio', () => {
  const t = APPS.find((a) => a.id === 'timbri');
  assert.ok(t, 'registrata in APPS');
  assert.equal(t.riservata, true);
  assert.equal(appsPredefinite().includes('timbri'), false, 'non arriva a tutti da sola');
  assert.ok(appAssegnabili().some((a) => a.id === 'timbri'), 'ha la sua casella');
  assert.equal(sottodominio(t), 'timbri-vfp');
  assert.ok(fs.existsSync(path.join(__dirname, '..', t.dir, t.launch)), 'il launcher esiste');
});

test('APPS: porte e cartelle tutte diverse (una porta doppia spegnerebbe un programma con l\'altro)', () => {
  const porte = APPS.map((a) => a.porta);
  assert.equal(new Set(porte).size, porte.length);
  const dir = APPS.map((a) => a.dir);
  assert.equal(new Set(dir).size, dir.length);
});

test('clientIp: normalizza IPv6 mappato e ::1', () => {
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '::ffff:192.168.1.9' } }), '192.168.1.9');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '::1' } }), '127.0.0.1');
});

test('clientIp: X-Forwarded-For ignorato senza TRUST_PROXY', () => {
  const req = { headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '192.168.1.9' } };
  assert.equal(clientIp(req), '192.168.1.9', 'un header falsificabile non deve dare admin');
});

// ---------------------------------------------------------------------------
// Import utenti da foglio.
// ---------------------------------------------------------------------------
test('csvToRows + rowsToUsers: legge un CSV con intestazioni', () => {
  const csv = 'username;nome;password;ruolo\nmrossi;Mario Rossi;segreta123;admin\n';
  const users = rowsToUsers(csvToRows(Buffer.from(csv, 'utf8')));
  assert.equal(users.length, 1);
  assert.equal(users[0].username, 'mrossi');
  assert.equal(users[0].ruolo, 'admin');
});

test('rowsToUsers: senza le colonne obbligatorie si ferma', () => {
  assert.throws(() => rowsToUsers([['cognome', 'telefono'], ['Rossi', '123']]), /Intestazioni non riconosciute/);
});

// ---------------------------------------------------------------------------
// Plancia della home: ognuno vede solo le proprie attività.
// ---------------------------------------------------------------------------
const ORA = Date.parse('2026-10-09T10:00:00Z');
const REGISTRO = [
  { ts: '2026-10-09T09:00:00Z', username: 'mrossi', azione: 'login', appId: null },
  { ts: '2026-10-09T09:05:00Z', username: 'mrossi', azione: 'apri', appId: 'scadenzario' },
  { ts: '2026-10-09T09:06:00Z', username: 'gverdi', azione: 'apri', appId: 'ddt' },
  { ts: '2026-10-08T17:00:00Z', username: 'mrossi', azione: 'login', appId: null },
  { ts: '2026-10-08T17:10:00Z', username: 'mrossi', azione: 'avvia', appId: 'ddt' },
  { ts: '2026-10-08T17:20:00Z', username: 'mrossi', azione: 'apri', appId: 'scadenzario' },
  { ts: '2026-10-08T17:30:00Z', username: 'mrossi', azione: 'apri', appId: 'auguri' },
  { ts: '2026-09-20T08:00:00Z', username: 'mrossi', azione: 'apri', appId: 'confronta' },
];
const tutte = () => true;

test('riepilogoAttivita: solo le righe dell\'utente, dalla più recente', () => {
  const r = riepilogoAttivita(REGISTRO, 'mrossi', tutte, ORA);
  assert.ok(r.attivita.every((e) => !('username' in e)), 'non espone lo username');
  assert.equal(r.attivita.length, 7);
  assert.equal(r.attivita[0].appId, 'scadenzario');
  assert.equal(r.attivita[0].ts, '2026-10-09T09:05:00Z');
});

test('riepilogoAttivita: le app non più visibili spariscono dallo storico', () => {
  const r = riepilogoAttivita(REGISTRO, 'mrossi', (id) => id !== 'auguri', ORA);
  assert.ok(!r.attivita.some((e) => e.appId === 'auguri'));
  assert.ok(!r.riprendi.some((e) => e.appId === 'auguri'));
});

test('riepilogoAttivita: riprendi = ultime 3 app distinte', () => {
  const r = riepilogoAttivita(REGISTRO, 'mrossi', tutte, ORA);
  assert.deepEqual(r.riprendi.map((e) => e.appId), ['scadenzario', 'auguri', 'ddt']);
});

test('riepilogoAttivita: numeri su 7 e 30 giorni', () => {
  const r = riepilogoAttivita(REGISTRO, 'mrossi', tutte, ORA);
  assert.equal(r.numeri.aperture7, 4);                       // il 20/9 è fuori dai 7 giorni
  assert.deepEqual(r.numeri.piuUsata, { appId: 'scadenzario', volte: 2 });
  assert.equal(r.numeri.accessiMese, 2);
});

test('riepilogoAttivita: ultimo accesso = quello prima della sessione in corso', () => {
  const r = riepilogoAttivita(REGISTRO, 'mrossi', tutte, ORA);
  assert.equal(r.ultimoAccesso, '2026-10-08T17:00:00Z');
});

test('riepilogoAttivita: utente senza storico', () => {
  const r = riepilogoAttivita(REGISTRO, 'nessuno', tutte, ORA);
  assert.deepEqual(r.attivita, []);
  assert.deepEqual(r.riprendi, []);
  assert.equal(r.numeri.piuUsata, null);
  assert.equal(r.ultimoAccesso, null);
});

// ---------------------------------------------------------------------------
// Plancia degli admin: una riga per utente registrato.
// ---------------------------------------------------------------------------
const UTENTI = [
  { username: 'mrossi', nome: 'Mario Rossi', ruolo: 'utente' },
  { username: 'gverdi', nome: 'Giulia Verdi', ruolo: 'utente' },
  { username: 'mai', nome: 'Mai Entrato', ruolo: 'utente' },
];

test('riepilogoUtenti: una riga per utente, anche chi non è mai entrato', () => {
  const r = riepilogoUtenti(REGISTRO, UTENTI, ORA);
  assert.equal(r.utenti.length, 3);
  const mai = r.utenti.find((u) => u.username === 'mai');
  assert.equal(mai.ultimoAccesso, null);
  assert.equal(mai.accessi30, 0);
  assert.equal(r.utenti[2].username, 'mai', 'chi non è mai entrato va in fondo');
});

test('riepilogoUtenti: ordinati dall\'attività più recente', () => {
  const r = riepilogoUtenti(REGISTRO, UTENTI, ORA);
  assert.deepEqual(r.utenti.slice(0, 2).map((u) => u.username), ['gverdi', 'mrossi']);
});

test('riepilogoUtenti: dati della riga', () => {
  const m = riepilogoUtenti(REGISTRO, UTENTI, ORA).utenti.find((u) => u.username === 'mrossi');
  assert.equal(m.ultimoAccesso, '2026-10-09T09:00:00Z');
  assert.equal(m.accessi30, 2);
  assert.equal(m.aperture30, 5);
  assert.deepEqual(m.ultimaApp, { appId: 'scadenzario', ts: '2026-10-09T09:05:00Z' });
  assert.equal(m.attivoOggi, true);
});

test('riepilogoUtenti: numeri di tutta la suite', () => {
  const n = riepilogoUtenti(REGISTRO, UTENTI, ORA).numeri;
  assert.equal(n.utentiOggi, 2);
  assert.equal(n.utentiTotali, 3);
  assert.equal(n.accessiOggi, 1);
  assert.deepEqual(n.piuUsata, { appId: 'scadenzario', volte: 2 });
});

// ---------------------------------------------------------------------------
// Avvisi dei programmi: le app lasciano un file (shared/avvisi), il portale li
// raccoglie, accorpa le ripetizioni e li tiene finché un admin non li vede.
// ---------------------------------------------------------------------------
test('normalizzaAvviso: scarta senza app o titolo, livello sconosciuto = attenzione', () => {
  assert.equal(normalizzaAvviso(null), null);
  assert.equal(normalizzaAvviso({ app: 'ddt' }), null);
  assert.equal(normalizzaAvviso({ titolo: 'x' }), null);
  const a = normalizzaAvviso({ app: 'ddt', titolo: 'Giro fallito', livello: 'boh', data: 'non una data' }, Date.parse('2026-10-23T08:00:00Z'));
  assert.equal(a.livello, 'attenzione');
  assert.equal(a.data, '2026-10-23T08:00:00.000Z');
  assert.equal(a.testo, '');
});

test('unisciAvviso: stessa app+chiave aperta = un avviso col contatore, il livello sale', () => {
  const l = [];
  unisciAvviso(l, { app: 'ddt', titolo: 'A', testo: '', livello: 'attenzione', chiave: 'k', data: '2026-10-23T08:00:00.000Z' }, 'id1');
  unisciAvviso(l, { app: 'ddt', titolo: 'B', testo: 't', livello: 'errore', chiave: 'k', data: '2026-10-23T09:00:00.000Z' }, 'id2');
  unisciAvviso(l, { app: 'ocr', titolo: 'C', testo: '', livello: 'info', chiave: 'k', data: '2026-10-23T09:00:00.000Z' }, 'id3');
  unisciAvviso(l, { app: 'ddt', titolo: 'D', testo: '', livello: 'info', chiave: '', data: '2026-10-23T09:00:00.000Z' }, 'id4');
  assert.equal(l.length, 3);
  assert.deepEqual([l[0].id, l[0].n, l[0].titolo, l[0].livello, l[0].ultimo], ['id1', 2, 'B', 'errore', '2026-10-23T09:00:00.000Z']);
  // Una volta visto, lo stesso problema riapre un avviso nuovo.
  l[0].visto_il = '2026-10-23T10:00:00.000Z';
  unisciAvviso(l, { app: 'ddt', titolo: 'E', testo: '', livello: 'info', chiave: 'k', data: '2026-10-23T11:00:00.000Z' }, 'id5');
  assert.equal(l.length, 4);
});

test('potaAvvisi: tiene tutti gli aperti e gli ultimi 300 visti', () => {
  const l = [];
  for (let i = 0; i < 310; i++) l.push({ id: 'v' + i, visto_il: 'x' });
  l.push({ id: 'aperto', visto_il: '' });
  const p = potaAvvisi(l);
  assert.equal(p.length, 301);
  assert.ok(p.some((a) => a.id === 'aperto'));
  assert.ok(!p.some((a) => a.id === 'v0'));
});

test("vistaAvvisi: aperti per gravità e poi più recenti, nome leggibile dell'app", () => {
  const v = vistaAvvisi([
    { id: 'a', app: 'ddt', livello: 'attenzione', data: '2026-10-01', ultimo: '2026-10-01', visto_il: '' },
    { id: 'b', app: 'vfp', livello: 'attenzione', data: '2026-10-02', ultimo: '2026-10-02', visto_il: '' },
    { id: 'e', app: 'ocr', livello: 'errore', data: '2026-09-01', ultimo: '2026-09-01', visto_il: '' },
    { id: 'c', app: 'ddt', data: '2026-09-01', visto_il: '2026-10-03' },
  ], (id) => ({ ddt: 'Lettore DDT' }[id] || id));
  assert.deepEqual(v.aperti.map((a) => a.id), ['e', 'b', 'a']);
  assert.equal(v.aperti[2].appNome, 'Lettore DDT');
  assert.deepEqual(v.visti.map((a) => a.id), ['c']);
});

test("shared/avvisi + raccogliAvvisi: il file di un'app arriva nel portale e sparisce", () => {
  const { segnala } = require('../shared/avvisi/avvisi.js');
  const prima = process.env.SUITE_AVVISI_DIR;
  process.env.SUITE_AVVISI_DIR = path.join(DATA_TMP, 'avvisi-in');
  try {
    assert.equal(segnala({ app: 'scadenzario', titolo: 'Email non inviata', livello: 'errore', chiave: 'email' }), true);
    assert.equal(segnala({ app: 'scadenzario', titolo: 'Email non inviata', livello: 'errore', chiave: 'email' }), true);
    assert.equal(segnala({ titolo: 'senza app' }), false);
  } finally {
    if (prima === undefined) delete process.env.SUITE_AVVISI_DIR; else process.env.SUITE_AVVISI_DIR = prima;
  }
  // Scrittura in corso: il .tmp non va toccato.
  fs.writeFileSync(path.join(DATA_TMP, 'avvisi-in', 'in-corso.tmp'), '{');
  assert.equal(raccogliAvvisi(), 2);
  const l = loadAvvisi();
  assert.equal(l.length, 1);
  assert.equal(l[0].n, 2);
  assert.deepEqual(fs.readdirSync(path.join(DATA_TMP, 'avvisi-in')), ['in-corso.tmp']);
});

// ---- Presenza nelle app e azioni fatte dentro ----

const T0 = Date.parse('2026-10-14T10:00:00.000Z');
const DDT = { username: 'mrossi', nome: 'Mario Rossi', appId: 'ddt', appNome: 'DDT Suite' };

test('segnaPresenza: il primo segnale apre la sessione, i successivi la allungano', () => {
  let { presenze, chiuse } = segnaPresenza({}, DDT, T0);
  assert.equal(chiuse.length, 0);
  assert.equal(presenze['mrossi|ddt'].inizio, '2026-10-14T10:00:00.000Z');
  ({ presenze, chiuse } = segnaPresenza(presenze, DDT, T0 + 60_000));
  assert.equal(chiuse.length, 0);
  assert.equal(presenze['mrossi|ddt'].inizio, '2026-10-14T10:00:00.000Z');
  assert.equal(presenze['mrossi|ddt'].ultimo, '2026-10-14T10:01:00.000Z');
});

test('segnaPresenza: dopo una pausa lunga chiude la vecchia sessione e ne apre una nuova', () => {
  let presenze = {};
  for (let m = 0; m <= 20; m++) ({ presenze } = segnaPresenza(presenze, DDT, T0 + m * 60_000));   // 10:00 → 10:20
  const dopo = T0 + 20 * 60_000 + PRESENZA_TIMEOUT_MS + 1;
  const r = segnaPresenza(presenze, DDT, dopo);
  assert.equal(r.chiuse.length, 1);
  assert.equal(r.chiuse[0].azione, 'chiudi');
  assert.equal(r.chiuse[0].ts, '2026-10-14T10:20:00.000Z');      // ora dell'ultimo segnale
  assert.equal(r.chiuse[0].durataMin, 20);
  assert.equal(r.presenze['mrossi|ddt'].inizio, new Date(dopo).toISOString());
});

test('chiudiPresenzeScadute: chiude solo chi tace da più del timeout', () => {
  let { presenze } = segnaPresenza({}, DDT, T0);
  ({ presenze } = segnaPresenza(presenze, { ...DDT, appId: 'ocr', appNome: 'OCR' }, T0 + 5 * 60_000));
  const r = chiudiPresenzeScadute(presenze, T0 + 5 * 60_000 + 1000);
  assert.deepEqual(r.chiuse.map((c) => c.appId), ['ddt']);
  assert.deepEqual(Object.keys(r.presenze), ['mrossi|ocr']);
});

test('inUso: solo sessioni vive, filtrabili per utente', () => {
  let { presenze } = segnaPresenza({}, DDT, T0);
  ({ presenze } = segnaPresenza(presenze, { ...DDT, username: 'gverdi', nome: 'Giulia Verdi' }, T0));
  assert.equal(inUso(presenze, null, T0 + 1000).length, 2);
  assert.deepEqual(inUso(presenze, 'gverdi', T0 + 1000).map((x) => x.appId), ['ddt']);
  assert.equal(inUso(presenze, null, T0 + PRESENZA_TIMEOUT_MS + 1).length, 0);
});

test('pulisciTestoEvento: niente a capo né caratteri di controllo, lunghezza tagliata', () => {
  assert.equal(pulisciTestoEvento(['riga1', 'riga2' + String.fromCharCode(9, 7) + 'x'].join(String.fromCharCode(10)), 100), 'riga1 riga2 x');
  assert.equal(pulisciTestoEvento('a'.repeat(300), 200).length, 200);
  assert.equal(pulisciTestoEvento(null, 10), '');
});

test('riepilogoAttivita: chiusura con durata ed evento con dettaglio arrivano alla plancia', () => {
  const reg = [
    { ts: '2026-10-14T10:20:00.000Z', username: 'mrossi', appId: 'ddt', azione: 'chiudi', inizio: '2026-10-14T10:00:00.000Z', durataMin: 20 },
    { ts: '2026-10-14T10:05:00.000Z', username: 'mrossi', appId: 'ddt', azione: 'evento', evento: 'DDT convertito in Excel', dettaglio: 'bolla.pdf' },
    { ts: '2026-10-14T10:25:00.000Z', username: 'mrossi', appId: null, azione: 'logout' },
  ];
  const r = riepilogoAttivita(reg, 'mrossi', () => true, T0 + 30 * 60_000);
  assert.deepEqual(r.attivita.map((e) => e.azione), ['logout', 'chiudi', 'evento']);
  assert.equal(r.attivita[1].durataMin, 20);
  assert.equal(r.attivita[2].dettaglio, 'bolla.pdf');
  assert.equal(r.attivita[0].dettaglio, undefined);
});

test('calendarioAttivita: per giorno locale, accessi/aperture/azioni e utenti distinti', () => {
  const locale = (y, m, d, h) => new Date(y, m - 1, d, h, 30).toISOString();
  const g = calendarioAttivita([
    { ts: locale(2026, 10, 14, 0), username: 'mrossi', azione: 'login' },          // 00:30 locali: è il 14
    { ts: locale(2026, 10, 14, 9), username: 'gverdi', azione: 'login' },
    { ts: locale(2026, 10, 14, 9), username: 'gverdi', appId: 'ddt', azione: 'apri' },
    { ts: locale(2026, 10, 14, 10), username: 'gverdi', appId: 'ddt', azione: 'evento' },
    { ts: locale(2026, 10, 13, 18), username: 'mrossi', appId: 'ddt', azione: 'avvia' },
    { ts: 'non-una-data', username: 'x', azione: 'login' },
    { ts: locale(2026, 10, 12, 8) },                                                   // riga senza utente
  ]);
  assert.deepEqual(g['2026-10-14'], { accessi: 2, aperture: 1, azioni: 1, utenti: 2 });
  assert.deepEqual(g['2026-10-13'], { accessi: 0, aperture: 1, azioni: 0, utenti: 1 });
  assert.deepEqual(Object.keys(g).sort(), ['2026-10-13', '2026-10-14']);
});

test('riepilogoAttivita: il filtro per giorno restringe solo l\'elenco', () => {
  const locale = (d, h) => new Date(2026, 9, d, h).toISOString();
  const reg = [
    { ts: locale(14, 9), username: 'mrossi', azione: 'login' },
    { ts: locale(13, 9), username: 'mrossi', azione: 'login' },
    { ts: locale(13, 10), username: 'mrossi', appId: 'ddt', azione: 'apri' },
  ];
  const ora = new Date(2026, 9, 14, 12).getTime();
  const r = riepilogoAttivita(reg, 'mrossi', () => true, ora, '2026-10-13');
  assert.equal(r.attivita.length, 2);
  assert.equal(r.numeri.aperture7, 1);
  assert.equal(riepilogoAttivita(reg, 'mrossi', () => true, ora).attivita.length, 3);
});

test('assistente: agli insulti chiede rispetto e non suggerisce app', () => {
  for (const q of ['sei uno STUPIDO', 'che app inutile', 'Vaffanculo', 'idiota, dov’è il ddt?']) {
    const r = rispondiAssistente(q, APPS);
    assert.equal(r.insulto, true, q);
    assert.deepEqual(r.apps, []);
    assert.match(r.risposta, /rispetto/);
  }
});

test('assistente: parole che contengono un insulto non scattano', () => {
  for (const q of ['quale app per le bolle?', 'come si scematizza un pdf', 'documenti stupidamente lunghi']) {
    assert.notEqual(rispondiAssistente(q, APPS).insulto, true, q);
  }
});

test('assistente: gli esempi che propone trovano davvero un\'app', () => {
  const visibili = APPS.filter((a) => !a.adminOnly && !a.riservata);
  for (const q of ['cosa fa l\'OCR?', 'quale app per i PDF scansionati?', 'come si avvia il DDT?', 'quali app ci sono?']) {
    assert.ok(rispondiAssistente(q, visibili).apps.length > 0, q);
  }
});

test('assistente: credenziali e password rimandano all\'amministratore', () => {
  for (const q of ['ho dimenticato la password', 'il mio account è bloccato', 'mi servono le credenziali per il ddt', 'non riesco ad accedere']) {
    const r = rispondiAssistente(q, APPS, { emailAdmin: 'admin@cosedil.it' });
    assert.deepEqual(r.contatto, { email: 'admin@cosedil.it' }, q);
    assert.match(r.risposta, /admin@cosedil\.it/);
    assert.match(r.risposta, /Cambia password/);
  }
});

test('assistente: senza indirizzo configurato non ne inventa uno', () => {
  const r = rispondiAssistente('ho dimenticato la password', APPS);
  assert.deepEqual(r.contatto, { email: '' });
  assert.match(r.risposta, /rivolgiti a un amministratore/);
  assert.doesNotMatch(r.risposta, /@/);
});

test('assistente: domande fuori tema o lunghe vanno a una persona, quelle sulle app no', () => {
  const o = { emailAdmin: 'admin@cosedil.it' };
  assert.ok(rispondiAssistente('come faccio il bilancio consolidato?', APPS, o).contatto);
  const lunga = 'devo preparare un report che incroci le bolle del mese con le scadenze dei fornitori e poi '
    + 'confrontare il risultato con la versione di settembre per capire quali fornitori hanno cambiato condizioni';
  const r = rispondiAssistente(lunga, APPS, o);
  assert.ok(r.contatto);
  assert.ok(r.apps.includes('ddt'));
  assert.equal(rispondiAssistente('cosa fa l\'OCR?', APPS, o).contatto, undefined);
});

test('ipInterno: reti private e loopback interne, il resto esterno', () => {
  for (const ip of ['10.1.2.3', '172.16.0.9', '172.31.255.1', '192.168.1.50', '127.0.0.1', '::1', 'fd12:3456::1', 'fe80::1', '169.254.3.4']) {
    assert.equal(ipInterno(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2001:4860::8888', '', null]) {
    assert.equal(ipInterno(ip), false, String(ip));
  }
});

test('validaRichiesta: nome, cognome ed email obbligatori; campi ripuliti', () => {
  assert.equal(validaRichiesta({ nome: 'Mario', email: 'm@x.it' }).ok, false);
  assert.equal(validaRichiesta({ nome: 'Mario', cognome: 'Rossi', email: 'non-una-mail' }).ok, false);
  assert.equal(validaRichiesta({ nome: 'Mario', cognome: 'Rossi', email: 'm@x.it', sito: 'spam' }).ok, false);
  const v = validaRichiesta({ nome: ' Mario ', cognome: 'Rossi', email: 'mario.rossi@cosedil.it', username: ' MRossi ', messaggio: 'riga1' + String.fromCharCode(10) + 'riga2' });
  assert.equal(v.ok, true);
  assert.deepEqual(v.dati, { nome: 'Mario', cognome: 'Rossi', email: 'mario.rossi@cosedil.it', username: 'mrossi', messaggio: 'riga1 riga2' });
});

test('passwordTemporanea: 12 caratteri leggibili a gruppi, ogni volta diversa', () => {
  const a = passwordTemporanea();
  assert.match(a, /^[a-km-zA-HJ-NP-Z2-9]{4}-[a-km-zA-HJ-NP-Z2-9]{4}-[a-km-zA-HJ-NP-Z2-9]{4}$/);
  assert.notEqual(a, passwordTemporanea());
});

test('APPS: ogni app ha attività e guida per la home utenti', () => {
  for (const a of APPS) {
    assert.ok(a.fai && a.fai.length < 60, a.id + ' fai');
    assert.ok(a.guida && a.guida.length > 40, a.id + ' guida');
  }
});

test("motivoNoDisattiva: non se stessi, non l'ultimo admin attivo", () => {
  const u = [
    { username: 'capo', ruolo: 'admin' },
    { username: 'vice', ruolo: 'admin', disattivato: true },
    { username: 'mrossi', ruolo: 'utente' },
  ];
  assert.equal(motivoNoDisattiva(u, 'mrossi', 'capo'), '');
  assert.match(motivoNoDisattiva(u, 'capo', 'capo'), /te stesso/);
  assert.match(motivoNoDisattiva(u, 'capo', 'mrossi'), /ultimo amministratore/);
  assert.match(motivoNoDisattiva(u, 'nessuno', 'capo'), /non trovato/);
  // Con un secondo admin attivo il primo si può disattivare.
  u[1].disattivato = false;
  assert.equal(motivoNoDisattiva(u, 'capo', 'vice'), '');
});

// ---------------------------------------------------------------------------
// Suite: email degli utenti, registro commesse, "da fare oggi".
// ---------------------------------------------------------------------------
const suiteSrv = require('./server.js');

// Falla del 30/12/2026: l'email di una richiesta di aiuto la sceglie chi la compila (senza login), e la
// plancia proponeva di mandare lì la password temporanea. Vale solo l'email registrata nell'account.
test('emailPerRichiesta: conta solo l\'email registrata nell\'account, non quella scritta nella richiesta', () => {
  const utenti = [
    { username: 'mrossi' },                                        // nessuna email registrata
    { username: 'gverdi', email: ' Giulia.Verdi@Impresa.it ' },
  ];
  // l'email derivata mrossi@<dominio> NON vale: serve alle app, può non essere una casella vera
  assert.deepStrictEqual(emailPerRichiesta({ username: 'mrossi', email: 'mrossi@' + suiteSrv.SUITE_EMAIL_DOMINIO }, utenti),
    { emailAccount: '', emailVerificata: false });
  assert.deepStrictEqual(emailPerRichiesta({ username: 'mrossi', email: 'chiunque@altrove.example' }, utenti),
    { emailAccount: '', emailVerificata: false });
  // account con email registrata: verificata solo se la richiesta indica proprio quella (maiuscole a parte)
  assert.deepStrictEqual(emailPerRichiesta({ username: 'gverdi', email: 'GIULIA.VERDI@impresa.it' }, utenti),
    { emailAccount: 'giulia.verdi@impresa.it', emailVerificata: true });
  assert.deepStrictEqual(emailPerRichiesta({ username: 'gverdi', email: 'giulia.verdi@impresa.it.attaccante.example' }, utenti),
    { emailAccount: 'giulia.verdi@impresa.it', emailVerificata: false });
  // username che non esiste, o non indicato, o richiesta rovinata: niente a cui mandare
  for (const r of [{ username: 'nessuno', email: 'x@y.it' }, { email: 'x@y.it' }, {}, null]) {
    assert.deepStrictEqual(emailPerRichiesta(r, utenti), { emailAccount: '', emailVerificata: false });
  }
});

test('emailUtente: quella impostata, altrimenti username@dominio', () => {
  assert.strictEqual(suiteSrv.emailUtente({ username: 'mrossi' }), 'mrossi@' + suiteSrv.SUITE_EMAIL_DOMINIO);
  assert.strictEqual(suiteSrv.emailUtente({ username: 'mrossi', email: ' Mario.Rossi@Cosedil.it ' }), 'mario.rossi@cosedil.it');
  assert.strictEqual(suiteSrv.emailUtente(null), '');
  assert.ok(suiteSrv.emailValida('a@b.it') && !suiteSrv.emailValida('senza-chiocciola'));
});

test('commessaDaApp: campi di InCampo, SkyTower e Magazzino', () => {
  assert.deepStrictEqual(suiteSrv.commessaDaApp('incampo', { code: '101-003', name: 'Porto', cantieri: [{ name: 'A', address: 'Via del Porto 1' }] }),
    { code: '101-003', nome: 'Porto', indirizzo: 'Via del Porto 1', cliente: '', note: 'da incampo' });
  assert.deepStrictEqual(suiteSrv.commessaDaApp('skytower', { commessa: 'C-2026-014', name: 'Scuola' }).code, 'C-2026-014');
  assert.strictEqual(suiteSrv.commessaDaApp('magazzino', { commessa: '102-001', ubicazioni: [{ nome: 'Cantiere Messina', indirizzo: 'Molo 3' }] }).nome, 'Cantiere Messina');
  assert.strictEqual(suiteSrv.commessaDaApp('magazzino', { nome: 'senza codice' }), null);
});

test('unisciRegistro: i dati scritti a mano vincono, i codici nuovi si aggiungono', () => {
  const r = suiteSrv.unisciRegistro(
    [{ code: '101-003', nome: 'Porto di Augusta', stato: 'chiusa', cliente: '', indirizzo: '', note: '' }],
    [{ code: ' 101-003', nome: 'Altro nome', cliente: 'AdSP', indirizzo: '' }, { code: '102-001', nome: 'Messina' }, null]);
  assert.strictEqual(r.aggiunte, 1);
  assert.strictEqual(r.completate, 1);
  assert.deepStrictEqual(r.commesse.map((c) => c.code), ['101-003', '102-001']);
  assert.strictEqual(r.commesse[0].nome, 'Porto di Augusta');
  assert.strictEqual(r.commesse[0].stato, 'chiusa');
  assert.strictEqual(r.commesse[0].cliente, 'AdSP');
  assert.strictEqual(r.commesse[1].stato, 'attiva');
});

test('normalizzaVoci: pulisce, ordina per priorità e data, massimo 50', () => {
  const v = suiteSrv.normalizzaVoci([
    { titolo: 'B', priorita: 2, data: '2026-11-10', url: 'javascript:alert(1)', tipo: 'strano' },
    { titolo: 'A', priorita: 1, data: '2026-11-20T10:00:00', url: 'http://localhost:5190/t/1', tipo: 'task' },
    { titolo: 'C', priorita: 1, data: '2026-11-05' },
    { senzaTitolo: true }, null,
    ...Array.from({ length: 60 }, (_, i) => ({ titolo: 'x' + i, priorita: 3 })),
  ]);
  assert.strictEqual(v.length, 50);
  assert.deepStrictEqual(v.slice(0, 3).map((x) => x.titolo), ['C', 'A', 'B']);
  assert.strictEqual(v[1].url, 'http://localhost:5190/t/1');
  assert.strictEqual(v[1].data, '2026-11-20');
  assert.strictEqual(v[2].url, '');
  assert.strictEqual(v[2].tipo, 'avviso');
});

test('daFare: raccoglie dalle app, app spenta = gruppo "spenta", cache per utente', async () => {
  suiteSrv.daFareCache.clear();
  const sessione = { username: 'mrossi', nome: 'Mario Rossi', ruolo: 'utente' };
  const chiamate = [];
  const chiama = async (app, metodo, percorso, opts) => {
    chiamate.push([app, percorso, opts.utente, opts.email, opts.parametri]);
    if (app === 'incampo') return { voci: [{ titolo: 'Gru ferma', priorita: 1, tipo: 'task', url: 'http://localhost:5190/x' }] };
    if (app === 'skytower') { const e = new Error('giù'); e.stato = 503; throw e; }
    return { voci: [] };
  };
  const d = await suiteSrv.daFare(sessione, false, () => true, chiama);
  const perApp = Object.fromEntries(d.gruppi.map((g) => [g.app, g]));
  assert.strictEqual(perApp.incampo.voci[0].titolo, 'Gru ferma');
  assert.strictEqual(perApp.skytower.stato, 'spenta');
  assert.strictEqual(d.totale, 1);
  assert.strictEqual(chiamate[0][2], 'mrossi');
  assert.strictEqual(chiamate[0][3], 'mrossi@' + suiteSrv.SUITE_EMAIL_DOMINIO);
  assert.strictEqual(chiamate[0][4], undefined);
  const n = chiamate.length;
  await suiteSrv.daFare(sessione, false, () => true, chiama);
  assert.strictEqual(chiamate.length, n, 'seconda chiamata entro 60 s: dalla cache');
  suiteSrv.daFareCache.clear();
  await suiteSrv.daFare({ username: 'admin', nome: 'A', ruolo: 'admin' }, true, (app) => app.id !== 'magazzino', chiama);
  const ultime = chiamate.slice(n);
  assert.ok(ultime.every((c) => c[1] === '/suite/da-fare' && c[4] && c[4].admin === 1));
  assert.ok(!ultime.some((c) => c[0] === 'magazzino'), 'app non visibile all\'utente: non interrogata');
});

test('daFarePerHost: i link localhost prendono l\'host con cui è aperto il portale (cookie sid)', () => {
  const dati = { totale: 2, gruppi: [{ app: 'incampo', voci: [
    { titolo: 'Gru ferma', url: 'http://localhost:5190/t/1' },
    { titolo: 'Senza link', url: '' },
  ] }, { app: 'magazzino', voci: [{ titolo: 'Escavatore', url: 'http://localhost:5050/magazzino/#mezzi' }] }] };
  const a = suiteSrv.daFarePerHost(dati, '127.0.0.1:8080');
  assert.strictEqual(a.gruppi[0].voci[0].url, 'http://127.0.0.1:5190/t/1');
  assert.strictEqual(a.gruppi[0].voci[1].url, '');
  assert.strictEqual(a.gruppi[1].voci[0].url, 'http://127.0.0.1:5050/magazzino/#mezzi');
  assert.strictEqual(suiteSrv.daFarePerHost(dati, '192.168.1.5:8080').gruppi[0].voci[0].url, 'http://192.168.1.5:5190/t/1');
  assert.strictEqual(suiteSrv.daFarePerHost(dati, 'localhost:8080').gruppi[0].voci[0].url, 'http://localhost:5190/t/1');
  assert.strictEqual(dati.gruppi[0].voci[0].url, 'http://localhost:5190/t/1', 'la cache non viene modificata');
});

test('importaCommesse: unisce le fonti e salva nel registro', async () => {
  const suiteLink = require('../shared/suite/suite_link.js');
  const tmpReg = path.join(DATA_TMP, 'commesse-test.json');
  const origFile = suiteLink.FILE_COMMESSE;
  // il registro vero non va toccato dai test: si punta a un file temporaneo
  Object.defineProperty(suiteLink, 'FILE_COMMESSE', { value: tmpReg, configurable: true, writable: true });
  const origCommesse = suiteLink.commesse, origSalva = suiteLink.salvaCommesse;
  suiteLink.commesse = (o) => origCommesse(Object.assign({ file: tmpReg }, o));
  suiteLink.salvaCommesse = (l, o) => origSalva(l, Object.assign({ file: tmpReg }, o));
  try {
    const chiama = async (app) => {
      if (app === 'incampo') return [{ code: '101-003', name: 'Porto di Augusta', cantieri: [{ address: 'Via del Porto 1' }] }];
      if (app === 'magazzino') return [{ commessa: '101-003', ubicazioni: [] }, { commessa: '102-001', ubicazioni: [{ nome: 'Cantiere Messina' }] }];
      const e = new Error('giù'); e.stato = 503; throw e;
    };
    const r = await suiteSrv.importaCommesse({ username: 'admin', nome: 'A' }, chiama);
    assert.strictEqual(r.aggiunte, 2);
    assert.deepStrictEqual(r.commesse.map((c) => [c.code, c.nome]), [['101-003', 'Porto di Augusta'], ['102-001', 'Cantiere Messina']]);
    assert.deepStrictEqual(r.fonti.find((f) => f.app === 'skytower').stato, 'spenta');
    assert.ok(fs.existsSync(tmpReg));
  } finally {
    suiteLink.commesse = origCommesse; suiteLink.salvaCommesse = origSalva;
    Object.defineProperty(suiteLink, 'FILE_COMMESSE', { value: origFile, configurable: true, writable: true });
  }
});

test('unisciRegistro soloEsistenti: completa le commesse del registro, non ne aggiunge', () => {
  const r = suiteSrv.unisciRegistro(
    [{ code: '195-137-4', nome: '', cliente: '', stato: 'attiva' }, { code: '101-003', nome: 'Scritto a mano', cliente: '' }],
    [{ code: '195-137-4', nome: 'A19 lotto 4', cliente: 'ANAS' }, { code: '101-003', nome: 'Da Alyante', cliente: 'Cosedil' }, { code: '999-999', nome: 'Solo in Alyante' }],
    { soloEsistenti: true });
  assert.deepStrictEqual(r.commesse.map((c) => [c.code, c.nome, c.cliente]),
    [['101-003', 'Scritto a mano', 'Cosedil'], ['195-137-4', 'A19 lotto 4', 'ANAS']]);
  assert.strictEqual(r.aggiunte, 0);
  assert.strictEqual(r.completate, 2);
});

test('importaCommesse: Alyante (dal Ponte Trimble) completa nome e cliente, senza aggiungere commesse', async () => {
  const suiteLink = require('../shared/suite/suite_link.js');
  const tmpReg = path.join(DATA_TMP, 'commesse-test-alyante.json');
  const origFile = suiteLink.FILE_COMMESSE;
  Object.defineProperty(suiteLink, 'FILE_COMMESSE', { value: tmpReg, configurable: true, writable: true });
  const origCommesse = suiteLink.commesse, origSalva = suiteLink.salvaCommesse;
  suiteLink.commesse = (o) => origCommesse(Object.assign({ file: tmpReg }, o));
  suiteLink.salvaCommesse = (l, o) => origSalva(l, Object.assign({ file: tmpReg }, o));
  try {
    const chiamate = [];
    const chiama = async (app, metodo, percorso, opz) => {
      chiamate.push([app, metodo, percorso, opz && opz.parametri]);
      if (app === 'incampo') return [{ code: '195-137-4', name: '' }];
      if (app === 'trimble') return { commesse: [
        { codice: '195-137_4', codice_suite: '195-137-4', descrizione: 'A19 lotto 4', cliente: 'ANAS' },
        { codice: '101', codice_suite: '101', descrizione: 'Sede', cliente: '' }] };
      const e = new Error('giù'); e.stato = 503; throw e;
    };
    const r = await suiteSrv.importaCommesse({ username: 'admin', nome: 'A' }, chiama);
    assert.deepStrictEqual(chiamate.find((c) => c[0] === 'trimble'), ['trimble', 'GET', '/suite/gestionali/commesse', { max: 5000 }]);
    assert.deepStrictEqual(r.commesse.map((c) => [c.code, c.nome, c.cliente]), [['195-137-4', 'A19 lotto 4', 'ANAS']], 'la 101 di Alyante non entra');
    assert.strictEqual(r.aggiunte, 1);
    assert.deepStrictEqual(r.fonti.find((f) => f.app === 'alyante'), { app: 'alyante', stato: 'ok', n: 2 });
  } finally {
    suiteLink.commesse = origCommesse; suiteLink.salvaCommesse = origSalva;
    Object.defineProperty(suiteLink, 'FILE_COMMESSE', { value: origFile, configurable: true, writable: true });
  }
});

// ---------------------------------------------------------------------------
// Difese aggiunte con la revisione di sicurezza del 03/11/2026.
// ---------------------------------------------------------------------------
const {
  motivoCsrf, decisioneAvvio, usernameValido, NOME_MAX,
  HEADER_PAGINA, HEADER_COMUNI, makeSessionCookie, getSession, chiudiSessioni, loadSecret, SECRET_FILE,
} = require('./server.js');

const reqMut = (method, headers = {}) => ({ method, headers: Object.assign({ host: 'localhost:8080' }, headers), socket: {} });

test('csrf: GET e rotte esenti passano sempre', () => {
  assert.equal(motivoCsrf(reqMut('GET'), '/api/me'), '');
  assert.equal(motivoCsrf(reqMut('POST', { 'x-cosedil-app': '1' }), '/api/presenza'), '', 'presenza: la chiama il backend delle app');
  assert.equal(motivoCsrf(reqMut('POST'), '/api/evento'), '');
});

test('csrf: un form (text/plain) o un POST senza Content-Type JSON viene rifiutato', () => {
  assert.equal(motivoCsrf(reqMut('POST'), '/api/utenti'), 'Content-Type non JSON');
  assert.equal(motivoCsrf(reqMut('POST', { 'content-type': 'text/plain' }), '/api/utenti'), 'Content-Type non JSON');
  assert.equal(motivoCsrf(reqMut('PUT', { 'content-type': 'application/x-www-form-urlencoded' }), '/api/commesse'), 'Content-Type non JSON');
});

test('csrf: JSON dalla stessa origine passa, da un altro sito no', () => {
  const ok = reqMut('POST', { 'content-type': 'application/json; charset=utf-8', origin: 'http://localhost:8080', 'sec-fetch-site': 'same-origin' });
  assert.equal(motivoCsrf(ok, '/api/utenti'), '');
  assert.equal(motivoCsrf(reqMut('DELETE', { 'content-type': 'application/json' }), '/api/utenti/x'), '', 'senza Origin (chiamata dal backend) passa');
  const altraPorta = reqMut('POST', { 'content-type': 'application/json', origin: 'http://localhost:5050' });
  assert.equal(motivoCsrf(altraPorta, '/api/utenti'), 'Origin estranea', 'un\'app della suite su altra porta è same-site ma non same-origin');
  const estraneo = reqMut('POST', { 'content-type': 'application/json', origin: 'https://evil.example' });
  assert.equal(motivoCsrf(estraneo, '/api/utenti'), 'Origin estranea');
  const crossSite = reqMut('POST', { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' });
  assert.equal(motivoCsrf(crossSite, '/api/utenti'), 'richiesta da un altro sito');
});

test('avvio app: già accesa non si rilancia; riavvio forzato solo admin', () => {
  assert.equal(decisioneAvvio({ accesa: false, forza: false, admin: false }), 'avvia');
  assert.equal(decisioneAvvio({ accesa: true, forza: false, admin: false }), 'gia-accesa');
  assert.equal(decisioneAvvio({ accesa: true, forza: true, admin: false }), 'vietato');
  assert.equal(decisioneAvvio({ accesa: true, forza: true, admin: true }), 'riavvia');
});

test('username: solo minuscole, numeri, . _ - e max 40; mai * o /', () => {
  assert.ok(usernameValido('m.rossi'));
  assert.ok(usernameValido('a_b-1'));
  assert.ok(!usernameValido('*'));
  assert.ok(!usernameValido('Mario'));
  assert.ok(!usernameValido('a/b'));
  assert.ok(!usernameValido('m rossi'));
  assert.ok(!usernameValido('a'.repeat(41)));
  assert.ok(!usernameValido(''));
  assert.equal(NOME_MAX, 80);
});

test('logout: i cookie emessi prima non valgono più, quelli nuovi sì', async () => {
  const utenti = JSON.parse(fs.readFileSync(path.join(DATA_TMP, 'utenti.json'), 'utf8'));
  const u = utenti.find((x) => x.username === 'gverdi');
  const cookie = makeSessionCookie(u, []).split(';')[0];
  const req = { headers: { cookie } };
  assert.equal(getSession(req).username, 'gverdi');
  await new Promise((r) => setTimeout(r, 5));   // il logout deve essere DOPO l'emissione del cookie
  chiudiSessioni('gverdi');
  assert.equal(getSession(req), null, 'cookie di prima del logout');
  await new Promise((r) => setTimeout(r, 5));
  const dopo = JSON.parse(fs.readFileSync(path.join(DATA_TMP, 'utenti.json'), 'utf8')).find((x) => x.username === 'gverdi');
  assert.ok(dopo.sessioniDa > 0);
  const nuovo = makeSessionCookie(dopo, []).split(';')[0];
  assert.equal(getSession({ headers: { cookie: nuovo } }).username, 'gverdi', 'nuovo login dopo il logout');
});

test('header di difesa: CSP, niente iframe, nosniff', () => {
  assert.match(HEADER_PAGINA['Content-Security-Policy'], /default-src 'self'/);
  assert.match(HEADER_PAGINA['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(HEADER_PAGINA['Content-Security-Policy'], /script-src 'self'(;|$)/, 'niente script inline');
  assert.equal(HEADER_PAGINA['X-Frame-Options'], 'DENY');
  assert.equal(HEADER_PAGINA['Referrer-Policy'], 'same-origin');
  assert.equal(HEADER_COMUNI['X-Content-Type-Options'], 'nosniff');
  assert.equal(HEADER_PAGINA['X-Content-Type-Options'], 'nosniff');
});

test('segreto di sessione: un file troncato viene rigenerato', () => {
  fs.writeFileSync(SECRET_FILE, Buffer.alloc(10, 1));
  const s = loadSecret();
  assert.ok(s.length >= 32);
  assert.ok(fs.readFileSync(SECRET_FILE).length >= 32);
  assert.ok(!fs.readFileSync(SECRET_FILE).equals(Buffer.alloc(10, 1)));
});

test('freno al login: lo stato finisce su file (condiviso fra 8080 e 8090)', () => {
  const key = loginKey('condiviso', '10.0.0.9');
  clearLoginFails(key);
  noteLoginFail(key);
  const j = JSON.parse(fs.readFileSync(path.join(DATA_TMP, 'login-fails.json'), 'utf8'));
  assert.equal(j[key].n, 1);
  clearLoginFails(key);
  assert.ok(!JSON.parse(fs.readFileSync(path.join(DATA_TMP, 'login-fails.json'), 'utf8'))[key]);
});

// ---------------------------------------------------------------------------
// Password del portale negli altri programmi (POST /api/verifica-password):
// SkyTower, InCampo e VFP Transfer chiedono al portale se la password è giusta.
// ---------------------------------------------------------------------------
const { verificaPasswordApp, trovaUtentePerLogin, ipValido, erroriVerificaApp, VERIFICA_MAX_ERRORI_APP, VERIFICA_FINESTRA_MS } = require('./server.js');

// Utenti con password vera (scrypt come makeUser), aggiunti per questi test e poi tolti:
// gli altri test leggono utenti.json e si aspettano solo mrossi, gverdi e tneri.
function conUtentiPassword(fn) {
  const file = path.join(DATA_TMP, 'utenti.json');
  const prima = fs.readFileSync(file, 'utf8');
  const pw = (password) => {
    const salt = require('node:crypto').randomBytes(16).toString('hex');
    return { salt, hash: require('node:crypto').scryptSync(password, salt, 64).toString('hex') };
  };
  const extra = [
    { username: 'lbianchi', nome: 'Laura Bianchi', ruolo: 'utente', apps: ['incampo'], ...pw('Cantiere-2026!') },
    { username: 'cpappa', nome: 'Carmela Pappalardo', ruolo: 'utente', email: 'carmela@impresa.it', ...pw('Ponteggio-77') },
    { username: 'capo', nome: 'Capo Cantiere', ruolo: 'admin', ...pw('Gru-a-torre-9') },
    { username: 'uscito', nome: 'Ex Collega', ruolo: 'utente', disattivato: true, ...pw('Cantiere-2026!') },
    { username: 'nuovo', nome: 'Appena Creato', ruolo: 'utente', mustChange: true, ...pw('Temporanea-1') },
  ];
  fs.writeFileSync(file, JSON.stringify([...JSON.parse(prima), ...extra]));
  try { return fn(); } finally { fs.writeFileSync(file, prima); }
}
const chiedi = (login, password, app, ip = '10.1.2.3') => verificaPasswordApp({ login, password, app, ip }, '127.0.0.1');

test('verifica-password: username o email + password giusta → chi è, con l\'email per SkyTower/InCampo', () => conUtentiPassword(() => {
  const a = chiedi('LBianchi ', 'Cantiere-2026!', 'incampo');
  assert.equal(a.status, 200);
  assert.deepEqual(a.body, { ok: true, username: 'lbianchi', nome: 'Laura Bianchi', ruolo: 'utente', email: 'lbianchi@cosedilspa.com', admin: false, proprietario: false });
  const b = chiedi('lbianchi@cosedilspa.com', 'Cantiere-2026!', 'incampo');
  assert.equal(b.status, 200, 'email dedotta username@dominio');
  const c = chiedi('Carmela@Impresa.it', 'Ponteggio-77', 'incampo');
  assert.equal(c.body.username, 'cpappa', 'email impostata dall\'admin');
}));

test('Ponte Trimble solo per il proprietario della suite: gli altri admin no, né dalla tessera né da /api/verify', () => {
  const file = path.join(DATA_TMP, 'utenti.json');
  const prima = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, JSON.stringify([...JSON.parse(prima),
    { username: 'boss', nome: 'Proprietario', ruolo: 'admin', proprietario: true },
    { username: 'capo', nome: 'Capo Cantiere', ruolo: 'admin' }]));
  try {
    const trimble = APPS.find((a) => a.id === 'trimble');
    assert.equal(trimble.soloProprietario, true);
    assert.equal(accessoApp(trimble, { username: 'boss', ruolo: 'admin', adm: [] }), true);
    assert.equal(accessoApp(trimble, { username: 'capo', ruolo: 'admin', adm: [] }), false, 'un altro admin del portale non entra');
    assert.equal(accessoApp(trimble, { username: 'capo', ruolo: 'admin', adm: ['trimble', 'portale', '*'] }), false, 'neanche admin per regola IP');
    assert.equal(accessoApp(trimble, { username: 'mrossi', ruolo: 'utente', adm: [] }), false);
    // le altre app riservate agli admin restano agli admin
    assert.equal(accessoApp(APPS.find((a) => a.id === 'auguri'), { username: 'capo', ruolo: 'admin', adm: [] }), true);
  } finally {
    fs.writeFileSync(file, prima);
  }
});

test('verifica-password: password sbagliata o utente inesistente → 401, stesso messaggio', () => conUtentiPassword(() => {
  const a = chiedi('lbianchi', 'sbagliata', 'incampo', '10.9.9.1');
  const b = chiedi('nessuno', 'sbagliata', 'incampo', '10.9.9.1');
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.equal(a.body.error, b.body.error, 'il messaggio non dice se l\'utente esiste');
  clearLoginFails(loginKey('lbianchi', '10.9.9.1')); clearLoginFails(loginKey('nessuno', '10.9.9.1')); clearLoginFails(loginKey('*', '10.9.9.1'));
}));

test('verifica-password: stessi blocchi del login del portale, sull\'IP della persona', () => conUtentiPassword(() => {
  const ip = '10.7.7.7';
  for (let i = 0; i < LOGIN_MAX_FAIL; i++) chiedi('lbianchi@cosedilspa.com', 'sbagliata', 'incampo', ip);
  const bloccato = chiedi('lbianchi', 'Cantiere-2026!', 'incampo', ip);
  assert.equal(bloccato.status, 429, 'email e username contano sullo stesso utente');
  assert.ok(Number(bloccato.headers['Retry-After']) > 0);
  assert.equal(loginBlockedMs(loginKey('lbianchi', ip)) > 0, true, 'blocco anche per il login del portale da quel PC');
  assert.equal(chiedi('lbianchi', 'Cantiere-2026!', 'incampo', '10.7.7.8').status, 200, 'da un altro PC entra');
  clearLoginFails(loginKey('lbianchi', ip)); clearLoginFails(loginKey('*', ip));
}));

test('verifica-password: disattivato, password temporanea, programma non abilitato → 403 con il motivo', () => conUtentiPassword(() => {
  assert.equal(chiedi('uscito', 'Cantiere-2026!', 'incampo').body.motivo, 'disattivato');
  assert.equal(chiedi('nuovo', 'Temporanea-1', 'incampo').body.motivo, 'cambia-password');
  const r = chiedi('lbianchi', 'Cantiere-2026!', 'skytower');
  assert.equal(r.status, 403);
  assert.equal(r.body.motivo, 'non-abilitato', 'SkyTower è riservato e lbianchi non ce l\'ha');
  assert.match(r.body.error, /SkyTower/);
  const adm = chiedi('capo', 'Gru-a-torre-9', 'skytower');
  assert.equal(adm.status, 200, 'l\'admin del portale entra ovunque');
  assert.equal(adm.body.admin, true);
}));

// Tetto per programma (26/11/2026): l'IP lo dichiara chi chiama, quindi cambiandolo a ogni richiesta i
// blocchi per IP non scattano mai. Il conto per programma ferma comunque la raffica.
test('verifica-password: troppe password sbagliate da un programma → 429 per quel programma, qualunque IP dichiari', () => conUtentiPassword(() => {
  const ora = Date.now();
  erroriVerificaApp.clear();
  const ipUsati = [];
  // un IP diverso a ogni tentativo e un nome diverso: nessun blocco per utente o per IP può scattare
  for (let i = 0; i < VERIFICA_MAX_ERRORI_APP; i++) {
    const ip = `10.${50 + (i >> 8)}.${i & 255}.9`;
    ipUsati.push([`fantasma${i}`, ip]);
    assert.equal(verificaPasswordApp({ login: `fantasma${i}`, password: 'sbagliata', app: 'incampo', ip }, '127.0.0.1', ora).status, 401);
  }
  const fermo = verificaPasswordApp({ login: 'lbianchi', password: 'Cantiere-2026!', app: 'incampo', ip: '10.60.0.1' }, '127.0.0.1', ora + 1000);
  assert.equal(fermo.status, 429, 'anche la password giusta aspetta la fine della finestra');
  assert.equal(fermo.body.motivo, 'tetto-programma');
  assert.ok(Number(fermo.headers['Retry-After']) > 0);
  // un altro programma non ne risente
  assert.equal(verificaPasswordApp({ login: 'capo', password: 'Gru-a-torre-9', app: 'skytower', ip: '10.60.0.2' }, '127.0.0.1', ora + 1000).status, 200);
  // finita la finestra il programma torna a funzionare
  const dopo = verificaPasswordApp({ login: 'lbianchi', password: 'Cantiere-2026!', app: 'incampo', ip: '10.60.0.1' }, '127.0.0.1', ora + VERIFICA_FINESTRA_MS + 1);
  assert.equal(dopo.status, 200);
  erroriVerificaApp.clear();
  for (const [nome, ip] of ipUsati) { clearLoginFails(loginKey(nome, ip)); clearLoginFails(loginKey('*', ip)); }
}));

// Dall'11/11/2026 VFP Transfer è nel registro (riservato, senza tessera): passa solo chi ha la spunta o è admin.
test('verifica-password: programma sconosciuto o campi vuoti → 400; VFP Transfer solo a chi ha la spunta', () => conUtentiPassword(() => {
  assert.equal(chiedi('lbianchi', 'Cantiere-2026!', 'inventata').status, 400);
  assert.equal(chiedi('', 'Cantiere-2026!', 'incampo').status, 400);
  assert.equal(chiedi('lbianchi', '', 'incampo').status, 400);
  const no = chiedi('lbianchi', 'Cantiere-2026!', 'vfp-transfer');
  assert.equal(no.status, 403);
  assert.equal(no.body.motivo, 'non-abilitato');
  assert.match(no.body.error, /VFP Transfer/);
  assert.equal(chiedi('capo', 'Gru-a-torre-9', 'vfp-transfer').status, 200, 'l\'admin del portale entra ovunque');
}));

test('trovaUtentePerLogin: un\'email di due utenti non identifica nessuno', () => {
  const lista = [{ username: 'a', email: 'uff@x.it' }, { username: 'b', email: 'UFF@x.it' }, { username: 'c' }];
  assert.equal(trovaUtentePerLogin(lista, 'uff@x.it'), null);
  assert.equal(trovaUtentePerLogin(lista, 'c@cosedilspa.com').username, 'c');
  assert.equal(trovaUtentePerLogin(lista, 'C').username, 'c');
  assert.equal(trovaUtentePerLogin(lista, ''), null);
});

test('ipValido: solo indirizzi, niente testo nel registro', () => {
  assert.equal(ipValido('10.0.0.5'), '10.0.0.5');
  assert.equal(ipValido('::ffff:192.168.1.4'), '192.168.1.4');
  assert.equal(ipValido('::1'), '127.0.0.1');
  assert.equal(ipValido('10.0.0.5\nfalso'), '');
  assert.equal(ipValido('<script>'), '');
});

// ---------------------------------------------------------------------------
// Documentazione per /doc (06/11/2026): la guida è quella con le immagini in docs/guida/,
// e dal server escono solo i file dei nomi ammessi.
// ---------------------------------------------------------------------------
test('fileDocumentazione: guida nuova, capitoli, immagini, README e niente percorsi liberi', () => {
  const { fileDocumentazione } = require('./server.js');
  const guida = fileDocumentazione('guida');
  assert.ok(guida && guida.file.endsWith(path.join('docs', 'guida', 'README.md')) && guida.tipo === 'text/markdown');
  assert.equal(fileDocumentazione('GUIDA').file, guida.file);
  assert.ok(fileDocumentazione('readme').file.endsWith('README.md'));
  const cap = fileDocumentazione('guida/01-entrare.md');
  assert.ok(cap && cap.file.endsWith(path.join('docs', 'guida', '01-entrare.md')));
  const img = fileDocumentazione('guida/img/01-login.png');
  assert.ok(img && img.tipo === 'image/png');
  // capitolo o immagine che non esistono, percorsi strani, estensioni non immagine
  assert.equal(fileDocumentazione('guida/99-non-esiste.md'), null);
  assert.equal(fileDocumentazione('guida/../server.js'), null);
  assert.equal(fileDocumentazione('guida/img/../../../server.js'), null);
  assert.equal(fileDocumentazione('guida/img/..%2f..%2fserver.js'), null);
  assert.equal(fileDocumentazione('guida/img/note.txt'), null);
  assert.equal(fileDocumentazione('../data/utenti.json'), null);
  assert.equal(fileDocumentazione(''), null);
});

// Registro accessi: l'azione "abilita" dice cosa è stato aggiunto e tolto, con i nomi dei programmi.
test('descriviAbilitazioni: aggiunti, tolti, nessun cambiamento', () => {
  const { descriviAbilitazioni } = require('./server.js');
  const d = descriviAbilitazioni('mrossi', ['ddt', 'requisiti'], ['ddt', 'skytower']);
  assert.deepEqual(d.aggiunte, ['skytower']);
  assert.deepEqual(d.tolte, ['requisiti']);
  assert.match(d.dettaglio, /^mrossi: aggiunti SkyTower; tolti Verifica Requisiti$/);
  assert.equal(descriviAbilitazioni('gverdi', ['ddt'], ['ddt']).dettaglio, 'gverdi: nessun cambiamento');
  // id sconosciuto: resta l'id, la riga non si perde
  assert.match(descriviAbilitazioni('x', [], ['boh']).dettaglio, /aggiunti boh/);
});

// Registro accessi: creazione, import ed eliminazione di utenti (prima non lasciavano traccia).
// Il dettaglio dice chi è l'utente (nome, ruolo, programmi) e non contiene mai password o hash.
test('descriviUtente: nome, ruolo, email e programmi, senza segreti', () => {
  const { descriviUtente } = require('./server.js');
  const u = { username: 'mrossi', nome: 'Mario Rossi', ruolo: 'admin', email: 'm.rossi@esempio.it',
    apps: ['ddt', 'skytower'], salt: 'abc', hash: 'segreto' };
  const d = descriviUtente(u);
  assert.equal(d, 'mrossi (Mario Rossi), amministratore, email m.rossi@esempio.it, programmi: DDT e Magazzino, SkyTower');
  assert.doesNotMatch(d, /segreto|abc/);
  // senza elenco proprio (segue il default) e senza email: solo chi è
  assert.equal(descriviUtente({ username: 'gverdi', nome: 'Gino Verdi', ruolo: 'utente' }), 'gverdi (Gino Verdi), utente');
  assert.match(descriviUtente({ username: 'x', nome: 'X', apps: [] }), /programmi: nessuno$/);
});

test('descriviImport: quanti utenti, i primi nomi, righe scartate', () => {
  const { descriviImport } = require('./server.js');
  assert.equal(descriviImport(['a.b'], []), '1 utente creato: a.b');
  assert.equal(descriviImport(['a', 'b'], [{ riga: 3 }]), '2 utenti creati: a, b · 1 riga scartata');
  assert.equal(descriviImport([], [{}, {}]), 'nessun utente creato · 2 righe scartate');
  const tanti = Array.from({ length: 12 }, (_, i) => 'u' + i);
  assert.match(descriviImport(tanti, []), /^12 utenti creati: u0, u1, .*u9, …$/);
});

// ---------------------------------------------------------------------------
// Documenti delle commesse (CONTRATTI §14, 07/12/2026): indirizzo email e cartella in PUT /api/commesse e
// nell'importazione, selettore delle cartelle del server (GET/POST /api/cartelle). Rotte vere, con il server in
// ascolto su una porta a caso come in profilo.test.js. Il registro sta in un file temporaneo
// (PORTALE_REGISTRO_COMMESSE), le cartelle in una base temporanea (SUITE_DOCUMENTI_DIR): il vero
// shared/suite/commesse.json non si tocca mai, e l'ultimo test lo controlla.
// ---------------------------------------------------------------------------
const http = require('node:http');
const suiteLink = require('../shared/suite/suite_link.js');
const {
  preparaDocumentiCommesse, validaCartellaDocumenti, analizzaPercorso, motivoNomeCartella,
} = require('./server.js');

const DOMINIO_PROVA = 'documenti.prova.local';
const REGISTRO_TMP = path.join(DATA_TMP, 'registro-commesse-prova.json');
// foto del registro vero prima di ogni test (il codice in cima al file gira prima dei test)
const fotoRegistroVero = () => {
  try { const s = fs.statSync(suiteLink.FILE_COMMESSE); return { mtime: s.mtimeMs, testo: fs.readFileSync(suiteLink.FILE_COMMESSE, 'utf8') }; } catch { return null; }
};
const REGISTRO_VERO_PRIMA = fotoRegistroVero();

let portaRotte = 0;
async function portaPortale() {
  if (!portaRotte) {
    await new Promise((ok) => suiteSrv.server.listen(0, '127.0.0.1', ok));
    portaRotte = suiteSrv.server.address().port;
  }
  return portaRotte;
}
test.after(() => new Promise((ok) => (portaRotte ? suiteSrv.server.close(() => ok()) : ok())));

/**
 * Esegue `fn` con: registro temporaneo vuoto, una cartella base nuova, il dominio di prova e un amministratore «capo»
 * aggiunto a utenti.json (gli altri test si aspettano solo mrossi, gverdi e tneri: alla fine si rimette tutto com'era).
 */
async function conRegistroDiProva(fn) {
  const fileUtenti = path.join(DATA_TMP, 'utenti.json');
  const utentiPrima = fs.readFileSync(fileUtenti, 'utf8');
  fs.writeFileSync(fileUtenti, JSON.stringify([...JSON.parse(utentiPrima), { username: 'capo', nome: 'Capo Commesse', ruolo: 'admin', sv: 1 }]));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'portale-documenti-'));
  const cartellaBase = path.join(base, 'Documenti commesse');
  const env = { PORTALE_REGISTRO_COMMESSE: REGISTRO_TMP, SUITE_DOCUMENTI_DIR: cartellaBase, SUITE_DOMINIO_DOCUMENTI: DOMINIO_PROVA };
  const prima = {};
  for (const [k, v] of Object.entries(env)) { prima[k] = process.env[k]; process.env[k] = v; }
  fs.rmSync(REGISTRO_TMP, { force: true });
  try {
    return await fn({ base, cartellaBase });
  } finally {
    for (const [k, v] of Object.entries(prima)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.writeFileSync(fileUtenti, utentiPrima);
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(REGISTRO_TMP, { force: true });
  }
}

/** Richiesta al portale in prova come la fa la pagina: JSON (difesa CSRF), cookie di sessione di `chi`. */
async function rotta(metodo, percorso, { corpo, chi = 'capo', intestazioni } = {}) {
  const porta = await portaPortale();
  return new Promise((ok, ko) => {
    const dati = corpo === undefined ? '' : JSON.stringify(corpo);
    const headers = Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json', Connection: 'close' }, intestazioni || {});
    if (chi) {
      const u = JSON.parse(fs.readFileSync(path.join(DATA_TMP, 'utenti.json'), 'utf8')).find((x) => x.username === chi);
      headers.Cookie = makeSessionCookie(u, []).split(';')[0];
    }
    if (dati) headers['Content-Length'] = Buffer.byteLength(dati);
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: percorso, headers }, (res) => {
      let testo = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { testo += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(testo); } catch { /* non JSON */ }
        ok({ status: res.statusCode, json, testo });
      });
    });
    req.on('error', ko);
    req.end(dati);
  });
}
const salvaRegistro = (commesse, opz) => rotta('PUT', '/api/commesse', Object.assign({ corpo: { commesse } }, opz));
const registroSalvato = () => JSON.parse(fs.readFileSync(REGISTRO_TMP, 'utf8')).commesse;

test('analizzaPercorso / validaCartellaDocumenti: unità e rete, barre ripulite; relativi, «..» e caratteri vietati no', () => {
  assert.equal(analizzaPercorso('d:/Dati//Commesse/').percorso, 'D:\\Dati\\Commesse');
  assert.equal(analizzaPercorso('C:\\').percorso, 'C:\\', 'la radice di un\'unità si naviga');
  assert.equal(analizzaPercorso('\\\\srv-cosedil\\Documenti\\101-003').percorso, '\\\\srv-cosedil\\Documenti\\101-003');
  assert.equal(validaCartellaDocumenti('  '), '', 'vuota = predefinita');
  assert.throws(() => validaCartellaDocumenti('D:\\'), /unità intera/, 'come cartella di una commessa un\'unità intera no');
  for (const male of ['Documenti\\101', 'C:relativo', '\\\\?\\C:\\x', '\\\\.\\pipe\\x', 'C:\\a\\..\\Windows', 'C:\\a\\.\\b', 'C:\\a|b', 'C:\\a*', `C:\\${'x'.repeat(400)}`]) {
    assert.throws(() => validaCartellaDocumenti(male), Error, male);
  }
  assert.equal(motivoNomeCartella('Foto cantiere'), '');
  for (const male of ['', ' ', '.', '..', 'a\\b', 'a/b', 'a:b', 'con', 'LPT1.txt', 'fine.', ' davanti', 'x'.repeat(121)]) {
    assert.notEqual(motivoNomeCartella(male), '', JSON.stringify(male));
  }
});

test('preparaDocumentiCommesse: proposta se manca, minuscolo, doppioni anche fra proposte', () => {
  const ok = preparaDocumentiCommesse([{ code: '101-003' }, { code: 'C-2024/015', email: 'Scuola.Giarre' }, null, { nome: 'senza codice' }]);
  assert.deepEqual(ok.commesse.filter((c) => c.code).map((c) => c.email), [`101-003@${DOMINIO_PROVA}`, `scuola.giarre@${DOMINIO_PROVA}`]);
  assert.match(preparaDocumentiCommesse([{ code: '101/003' }, { code: '101-003' }]).errore, /101\/003.*101-003/);
  assert.equal(preparaDocumentiCommesse([{ code: '101-003', email: 'a' }, { code: ' 101-003', email: 'A' }]).errore, undefined, 'stesso codice due volte: la stessa commessa');
});

test('PUT /api/commesse: indirizzo proposto se manca, scritto a mano salvato in minuscolo; GET con i campi di prima più quelli effettivi', () => conRegistroDiProva(async ({ cartellaBase }) => {
  const r = await salvaRegistro([
    { code: '101-003', nome: 'Porto di Augusta' },
    { code: 'C-2024/015', nome: 'Scuola primaria', email: 'Scuola.Giarre' },
    { code: '102-001', nome: 'Messina', email: `Ufficio-Messina@${DOMINIO_PROVA.toUpperCase()}` },
  ]);
  assert.equal(r.status, 200, r.testo);
  assert.deepEqual(r.json.avvisi, []);
  const salvate = Object.fromEntries(registroSalvato().map((c) => [c.code, c]));
  assert.equal(salvate['101-003'].email, `101-003@${DOMINIO_PROVA}`, 'la proposta finisce nel registro: l\'indirizzo è deciso alla creazione');
  assert.equal(salvate['C-2024/015'].email, `scuola.giarre@${DOMINIO_PROVA}`);
  assert.equal(salvate['102-001'].email, `ufficio-messina@${DOMINIO_PROVA}`);
  assert.equal(salvate['101-003'].cartella, '');
  // la lettura resta per tutti, con i campi di sempre (altri programmi li usano) e quelli nuovi
  const g = await rotta('GET', '/api/commesse', { chi: 'capo' });
  assert.equal(g.status, 200);
  assert.deepEqual(g.json.documenti, { dominio: DOMINIO_PROVA, cartellaBase });
  assert.equal(g.json.fonte, 'manuale');
  assert.ok(g.json.aggiornato);
  const c = g.json.commesse.find((x) => x.code === 'C-2024/015');
  for (const campo of ['code', 'nome', 'stato', 'cliente', 'indirizzo', 'note', 'email', 'cartella']) assert.ok(campo in c, campo);
  assert.equal(c.email_effettiva, `scuola.giarre@${DOMINIO_PROVA}`);
  assert.equal(c.cartella_effettiva, path.join(cartellaBase, 'C-2024-015'), '"/" non va nel nome di una cartella');
  // un utente normale legge le commesse e gli indirizzi, ma nessun percorso del server (li sceglie solo l'admin)
  const u = await rotta('GET', '/api/commesse', { chi: 'mrossi' });
  assert.equal(u.status, 200);
  assert.deepEqual(u.json.documenti, { dominio: DOMINIO_PROVA });
  const cu = u.json.commesse.find((x) => x.code === 'C-2024/015');
  for (const campo of ['code', 'nome', 'stato', 'cliente', 'indirizzo', 'note', 'email', 'email_effettiva']) assert.ok(campo in cu, campo);
  assert.ok(!('cartella' in cu) && !('cartella_effettiva' in cu), JSON.stringify(cu));
  assert.ok(!u.testo.includes(cartellaBase.replace(/\\/g, '\\\\')), 'nessun percorso del server nella risposta');
  // solo gli admin salvano
  assert.equal((await salvaRegistro([{ code: '101-003' }], { chi: 'mrossi' })).status, 403);
}));

test('PUT /api/commesse: dominio sbagliato o indirizzo non valido → 400 con il codice, niente salvato', () => conRegistroDiProva(async () => {
  const dominio = await salvaRegistro([{ code: '101-003', email: 'ufficio@gmail.com' }]);
  assert.equal(dominio.status, 400);
  assert.match(dominio.json.error, /101-003/);
  assert.match(dominio.json.error, /@documenti\.prova\.local/);
  for (const email of ['-trattino', 'due..punti', 'con spazio', 'città', `a@b@${DOMINIO_PROVA}`]) {
    const r = await salvaRegistro([{ code: '101-003' }, { code: '102-001', email }]);
    assert.equal(r.status, 400, email);
    assert.match(r.json.error, /102-001/, email);
  }
  assert.ok(!fs.existsSync(REGISTRO_TMP), 'con un errore non si salva niente');
}));

test('PUT /api/commesse: lo stesso indirizzo su due commesse → 400 che le nomina tutte e due', () => conRegistroDiProva(async () => {
  const r = await salvaRegistro([{ code: '101-003', email: 'ufficio' }, { code: '102-001', email: `Ufficio@${DOMINIO_PROVA}` }]);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /ufficio@documenti\.prova\.local/);
  assert.match(r.json.error, /101-003/);
  assert.match(r.json.error, /102-001/);
  // anche quando una delle due è la proposta dell'altra
  const p = await salvaRegistro([{ code: '101-003' }, { code: '102-001', email: '101-003' }]);
  assert.equal(p.status, 400);
  assert.match(p.json.error, /101-003.*102-001/);
}));

test('PUT /api/commesse: cartella relativa, con «..», caratteri vietati o troppo lunga → 400', () => conRegistroDiProva(async () => {
  for (const cartella of ['Documenti\\101-003', 'relativa', 'C:\\Dati\\..\\Windows', '\\\\server\\condivisa\\..\\altro', 'C:\\Dati\\a|b', `C:\\${'x'.repeat(400)}`, 'D:\\']) {
    const r = await salvaRegistro([{ code: '101-003', cartella }]);
    assert.equal(r.status, 400, cartella);
    assert.match(r.json.error, /101-003/, cartella);
  }
  assert.ok(!fs.existsSync(REGISTRO_TMP));
}));

test('PUT /api/commesse: crea le cartelle delle commesse non chiuse (predefinita o scelta), non quelle chiuse', () => conRegistroDiProva(async ({ base, cartellaBase }) => {
  const scelta = path.join(base, 'Archivio cantieri', 'Scuola Giarre');
  const r = await salvaRegistro([
    { code: '101-003', stato: 'attiva' },
    { code: '099-014', stato: 'chiusa' },
    { code: 'C-2024-015', stato: 'sospesa', cartella: scelta.replace(/\\/g, '/') },
  ]);
  assert.equal(r.status, 200, r.testo);
  assert.deepEqual(r.json.avvisi, []);
  assert.ok(fs.statSync(path.join(cartellaBase, '101-003')).isDirectory(), 'predefinita, con la cartella base che mancava');
  assert.ok(!fs.existsSync(path.join(cartellaBase, '099-014')), 'commessa chiusa: niente cartella');
  assert.ok(fs.statSync(scelta).isDirectory(), 'scelta, con i livelli che mancavano');
  const c = r.json.commesse.find((x) => x.code === 'C-2024-015');
  assert.equal(c.cartella, scelta, 'salvata con le barre di Windows');
  assert.equal(c.cartella_effettiva, scelta);
  // salvare di nuovo con le cartelle già lì non è un problema
  assert.deepEqual((await salvaRegistro(registroSalvato())).json.avvisi, []);
}));

test('PUT /api/commesse: cartella che non si può creare → salvato lo stesso, con un avviso', () => conRegistroDiProva(async ({ base }) => {
  const file = path.join(base, 'un-file.txt');
  fs.writeFileSync(file, 'non sono una cartella');
  const r = await salvaRegistro([{ code: '101-003' }, { code: '102-001', cartella: path.join(file, 'sotto') }]);
  assert.equal(r.status, 200, r.testo);
  assert.equal(r.json.avvisi.length, 1);
  assert.match(r.json.avvisi[0], /102-001/);
  assert.match(r.json.avvisi[0], /un-file\.txt/);
  assert.deepEqual(registroSalvato().map((c) => c.code), ['101-003', '102-001'], 'il registro è salvato');
  // due commesse nella stessa cartella: avviso, non errore
  const doppia = await salvaRegistro([{ code: '101-003', cartella: path.join(base, 'comune') }, { code: '102-001', cartella: path.join(base, 'COMUNE') }]);
  assert.equal(doppia.status, 200);
  assert.ok(doppia.json.avvisi.some((a) => /101-003 e 102-001/.test(a)), doppia.testo);
}));

test('importaCommesse: le commesse nuove prendono l\'indirizzo proposto (con -2 se è già preso) e la cartella', () => conRegistroDiProva(async ({ cartellaBase }) => {
  assert.equal((await salvaRegistro([{ code: '101-003', nome: 'Porto' }])).status, 200);
  const chiama = async (app) => {
    if (app === 'incampo') return [{ code: 'C-2025-001', name: 'Nuova' }, { code: '101/003', name: 'Stesso numero scritto diverso' }];
    const e = new Error('giù'); e.stato = 503; throw e;
  };
  const r = await suiteSrv.importaCommesse({ username: 'capo', nome: 'Capo' }, chiama);
  const per = Object.fromEntries(r.commesse.map((c) => [c.code, c]));
  assert.equal(per['C-2025-001'].email, `c-2025-001@${DOMINIO_PROVA}`);
  assert.equal(per['101-003'].email, `101-003@${DOMINIO_PROVA}`, 'quella di prima non cambia');
  assert.equal(per['101/003'].email, `101-003-2@${DOMINIO_PROVA}`, 'la proposta era già della 101-003');
  assert.ok(r.avvisi.some((a) => /101\/003/.test(a) && /101-003-2@/.test(a)), JSON.stringify(r.avvisi));
  assert.ok(fs.statSync(path.join(cartellaBase, 'C-2025-001')).isDirectory());
  assert.equal(registroSalvato().find((c) => c.code === 'C-2025-001').email, `c-2025-001@${DOMINIO_PROVA}`, 'salvata nel registro di prova');
}));

test('/api/cartelle: solo amministratori, e il POST passa dalla difesa CSRF', () => conRegistroDiProva(async ({ base }) => {
  assert.equal((await rotta('GET', '/api/cartelle', { chi: 'mrossi' })).status, 403);
  assert.equal((await rotta('GET', `/api/cartelle?percorso=${encodeURIComponent(base)}`, { chi: 'mrossi' })).status, 403);
  assert.equal((await rotta('POST', '/api/cartelle', { chi: 'mrossi', corpo: { percorso: base, nome: 'x' } })).status, 403);
  assert.equal((await rotta('GET', '/api/cartelle', { chi: null })).status, 401);
  const form = await rotta('POST', '/api/cartelle', { corpo: { percorso: base, nome: 'x' }, intestazioni: { 'Content-Type': 'text/plain' } });
  assert.equal(form.status, 403);
  assert.match(form.json.error, /Richiesta rifiutata/);
  const altroSito = await rotta('POST', '/api/cartelle', { corpo: { percorso: base, nome: 'x' }, intestazioni: { Origin: 'http://localhost:5050' } });
  assert.equal(altroSito.status, 403);
  assert.ok(!fs.existsSync(path.join(base, 'x')), 'nessuna cartella creata');
  // anche la lettura: un altro sito che apre l'indirizzo come pagina (il cookie Lax viaggia) non fa leggere \\server\…
  const q = `/api/cartelle?percorso=${encodeURIComponent(base)}`;
  const navigazione = await rotta('GET', q, { intestazioni: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' } });
  assert.equal(navigazione.status, 403);
  assert.match(navigazione.json.error, /Richiesta rifiutata/);
  assert.equal((await rotta('GET', q, { intestazioni: { Accept: 'text/html' } })).status, 403, 'senza Accept JSON non è la pagina');
  assert.equal((await rotta('GET', q, { intestazioni: { 'Sec-Fetch-Site': 'same-site' } })).status, 403, 'un\'altra app della suite: no');
  assert.equal((await rotta('GET', q, { intestazioni: { 'Sec-Fetch-Site': 'same-origin' } })).status, 200, 'la pagina Commesse: sì');
}));

test('GET /api/cartelle: solo sottocartelle in ordine, niente file né cartelle nascoste o di sistema', () => conRegistroDiProva(async ({ base, cartellaBase }) => {
  const dir = path.join(base, 'elenco');
  for (const d of ['beta', 'Alfa', 'cantiere 10', 'cantiere 9', '.git', '$tmp', 'System Volume Information']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'leggimi.txt'), 'un file');
  const r = await rotta('GET', `/api/cartelle?percorso=${encodeURIComponent(dir)}`);
  assert.equal(r.status, 200, r.testo);
  assert.deepEqual(r.json.cartelle.map((c) => c.nome), ['Alfa', 'beta', 'cantiere 9', 'cantiere 10']);
  assert.deepEqual(r.json.cartelle.map((c) => c.percorso), ['Alfa', 'beta', 'cantiere 9', 'cantiere 10'].map((n) => path.join(dir, n)));
  assert.equal(r.json.percorso, dir);
  assert.equal(r.json.padre, base);
  assert.equal(r.json.troncato, false);
  // senza percorso: in cima la cartella base (qui non ancora creata), poi le unità
  const radici = await rotta('GET', '/api/cartelle');
  assert.equal(radici.status, 200);
  assert.deepEqual(radici.json.cartelle[0], { nome: 'Documenti commesse', percorso: cartellaBase, base: true, esiste: false });
  assert.equal(radici.json.percorso, '');
  assert.equal(radici.json.padre, null);
  if (process.platform === 'win32') assert.ok(radici.json.cartelle.some((c) => c.percorso === `${path.parse(os.tmpdir()).root.toUpperCase()}`), 'c\'è l\'unità dei file temporanei');
  // da una radice d'unità si torna all'elenco delle unità
  if (process.platform === 'win32') assert.equal((await rotta('GET', `/api/cartelle?percorso=${encodeURIComponent('C:\\')}`)).json.padre, '');
  // percorso relativo, inesistente o che è un file
  assert.equal((await rotta('GET', '/api/cartelle?percorso=relativa')).status, 400);
  const manca = await rotta('GET', `/api/cartelle?percorso=${encodeURIComponent(path.join(dir, 'non-esiste'))}`);
  assert.equal(manca.status, 404);
  assert.match(manca.json.error, /non esiste/);
  assert.equal((await rotta('GET', `/api/cartelle?percorso=${encodeURIComponent(path.join(dir, 'leggimi.txt'))}`)).status, 404);
}));

test('GET /api/cartelle: al massimo 500 cartelle, con troncato', () => conRegistroDiProva(async ({ base }) => {
  const dir = path.join(base, 'tante');
  for (let i = 0; i < 503; i++) fs.mkdirSync(path.join(dir, `c${String(i).padStart(3, '0')}`), { recursive: true });
  const r = await rotta('GET', `/api/cartelle?percorso=${encodeURIComponent(dir)}`);
  assert.equal(r.json.cartelle.length, 500);
  assert.equal(r.json.troncato, true);
  assert.equal(r.json.cartelle[499].nome, 'c499');
}));

test('POST /api/cartelle: crea la sottocartella; nomi cattivi, doppioni e percorsi sbagliati rifiutati', () => conRegistroDiProva(async ({ base }) => {
  const r = await rotta('POST', '/api/cartelle', { corpo: { percorso: base, nome: '  Foto cantiere  ' } });
  assert.equal(r.status, 200, r.testo);
  assert.equal(r.json.percorso, path.join(base, 'Foto cantiere'));
  assert.ok(fs.statSync(r.json.percorso).isDirectory());
  assert.equal((await rotta('POST', '/api/cartelle', { corpo: { percorso: base, nome: 'Foto cantiere' } })).status, 409, 'c\'è già');
  const prima = fs.readdirSync(base).sort();
  for (const nome of ['', '   ', '.', '..', '..\\..\\Windows', 'a\\b', 'a/b', 'a:b', 'con', 'LPT1.txt', 'nome?', 'fine.', 'x'.repeat(121), null]) {
    const c = await rotta('POST', '/api/cartelle', { corpo: { percorso: base, nome } });
    assert.equal(c.status, 400, JSON.stringify(nome));
    assert.match(c.json.error, /Nome della cartella non valido/, JSON.stringify(nome));
  }
  assert.deepEqual(fs.readdirSync(base).sort(), prima, 'nessuna cartella creata dai nomi cattivi');
  assert.equal((await rotta('POST', '/api/cartelle', { corpo: { percorso: 'relativa', nome: 'x' } })).status, 400);
  assert.equal((await rotta('POST', '/api/cartelle', { corpo: { percorso: path.join(base, 'manca'), nome: 'x' } })).status, 404);
  assert.equal((await rotta('DELETE', '/api/cartelle', { corpo: {} })).status, 405);
}));

test('il registro vero (shared/suite/commesse.json) non è stato toccato dai test', () => {
  assert.deepEqual(fotoRegistroVero(), REGISTRO_VERO_PRIMA);
});

// ---------------------------------------------------------------------------
// Revisione di sicurezza del 30/12/2026: email doppie, blocco dei tentativi di login, password provvisoria,
// id di programma sconosciuto in /api/verify. Rotte vere, come qui sopra, con utenti di prova scritti in
// utenti.json (e rimessi com'erano alla fine di ogni test).
// ---------------------------------------------------------------------------
const cryptoProva = require('node:crypto');
const conPassword = (password) => {
  const salt = cryptoProva.randomBytes(16).toString('hex');
  return { salt, hash: cryptoProva.scryptSync(password, salt, 64).toString('hex') };
};
const DOMINIO_EMAIL = suiteSrv.SUITE_EMAIL_DOMINIO;

/** Esegue `fn` con questi utenti in più in utenti.json e i contatori dei tentativi di 127.0.0.1 azzerati. */
async function conUtentiDiProva(extra, fn) {
  const fileUtenti = path.join(DATA_TMP, 'utenti.json');
  const prima = fs.readFileSync(fileUtenti, 'utf8');
  fs.writeFileSync(fileUtenti, JSON.stringify([...JSON.parse(prima), ...extra]));
  const azzera = () => { for (const u of ['*', ...extra.map((x) => x.username)]) for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) clearLoginFails(loginKey(u, ip)); };
  azzera();
  try { return await fn(); } finally { fs.writeFileSync(fileUtenti, prima); azzera(); }
}
const UTENTI_SICUREZZA = () => [
  { username: 'boss', nome: 'Il Titolare', ruolo: 'admin', proprietario: true, sv: 1, ...conPassword('Titolare-2026!') },
  { username: 'adm2', nome: 'Secondo Admin', ruolo: 'admin', sv: 1, ...conPassword('Secondo-2026!') },
  { username: 'mario', nome: 'Mario Bianchi', ruolo: 'utente', email: 'mario.bianchi@ditta.test', sv: 1, ...conPassword('Mario-2026!!') },
  { username: 'tizio', nome: 'Tizio Caio', ruolo: 'utente', email: `spia2@${DOMINIO_EMAIL}`, sv: 1, ...conPassword('Tizio-2026!!') },
  { username: 'provv', nome: 'Appena Arrivato', ruolo: 'utente', mustChange: true, sv: 1, ...conPassword('Provvisoria-1') },
];

test('utenti: un admin non può dare a un utente l\'email (impostata o dedotta) di un altro', () => conUtentiDiProva(UTENTI_SICUREZZA(), async () => {
  const crea = (corpo) => rotta('POST', '/api/utenti', { chi: 'adm2', corpo: Object.assign({ nome: 'Spia', password: 'Password-lunga-1' }, corpo) });
  // l'email DEDOTTA del titolare (boss@dominio): prima passava, e /api/verify presentava «spia» alle app con quell'email
  const dedotta = await crea({ username: 'spia', email: `boss@${DOMINIO_EMAIL}` });
  assert.equal(dedotta.status, 409, dedotta.testo);
  assert.match(dedotta.json.error, /Email già usata/);
  assert.equal((await crea({ username: 'spia', email: 'Mario.Bianchi@ditta.test' })).status, 409, 'email impostata di un altro, maiuscole diverse');
  // lo username nuovo darebbe un'email dedotta che è quella impostata per tizio
  assert.equal((await crea({ username: 'spia2' })).status, 409, 'email dedotta dal nuovo username già di un altro');
  // modifica: stessa regola, anche svuotando il campo (torna l'email dedotta)
  const cambia = (chi, email) => rotta('PUT', `/api/utenti/${chi}/email`, { chi: 'boss', corpo: { email } });
  assert.equal((await cambia('mario', `boss@${DOMINIO_EMAIL}`)).status, 409);
  assert.equal((await cambia('mario', `adm2@${DOMINIO_EMAIL}`)).status, 409);
  // un'email libera si può dare, e la propria si può riscrivere
  assert.equal((await crea({ username: 'nuova', email: 'nuova.persona@ditta.test' })).status, 200);
  assert.equal((await cambia('mario', 'mario.bianchi@ditta.test')).status, 200);
  assert.equal(suiteSrv.emailOccupata([{ username: 'a' }, { username: 'b', email: `a@${DOMINIO_EMAIL}` }], `a@${DOMINIO_EMAIL}`, 'a'), true);
  assert.equal(suiteSrv.emailOccupata([{ username: 'a' }], `a@${DOMINIO_EMAIL}`, 'a'), false, 'la propria non conta');
}));

test('login: un accesso riuscito non azzera il contatore del PC', () => conUtentiDiProva(UTENTI_SICUREZZA(), async () => {
  const login = (username, password) => rotta('POST', '/api/login', { chi: null, corpo: { username, password } });
  // Chi ha un account suo prova una password comune su tanti username e ogni tanto fa il proprio login:
  // prima il login riuscito azzerava il contatore per IP e il tetto di 50 non scattava mai.
  for (let i = 0; i < LOGIN_MAX_FAIL_IP - 1; i++) assert.equal((await login(`vittima${i}`, 'Estate2026!')).status, 401);
  assert.equal((await login('mario', 'Mario-2026!!')).status, 200, 'il login vero funziona ancora');
  assert.equal((await login('vittima-ultima', 'Estate2026!')).status, 401, 'il cinquantesimo errore');
  const dopo = await login('mario', 'Mario-2026!!');
  assert.equal(dopo.status, 429, 'il PC è bloccato anche se in mezzo c\'è stato un login riuscito');
}));

test('login: username lungo o non testuale non gonfia il registro e non rompe il server', () => conUtentiDiProva(UTENTI_SICUREZZA(), async () => {
  const fileLog = path.join(DATA_TMP, 'accessi.log');
  const dimensione = () => { try { return fs.statSync(fileLog).size; } catch { return 0; } };
  const login = (corpo, intestazioni) => rotta('POST', '/api/login', { chi: null, corpo, intestazioni });
  // porta il PC al blocco: da bloccato ogni richiesta scrive una riga «login-bloccato» con lo username
  for (let i = 0; i < LOGIN_MAX_FAIL_IP; i++) await login({ username: `x${i}`, password: 'sbagliata-1' });
  const prima = dimensione();
  const r = await login({ username: 'A'.repeat(10_000), password: 'x' });
  assert.equal(r.status, 429);
  assert.ok(dimensione() - prima < 1000, `il registro cresce di ${dimensione() - prima} byte per una richiesta con username da 10 KB`);
  assert.equal(suiteSrv.nomeLogin('  MARIO  '), 'mario');
  assert.equal(suiteSrv.nomeLogin({ a: 1 }), '', 'un oggetto non è uno username');
  assert.ok(suiteSrv.nomeLogin('a'.repeat(5000)).length <= 100);
  assert.equal(loginKey('A'.repeat(5000), '1.2.3.4').length <= 110, true);
}));

test('login: solo JSON dalla stessa origine (niente login fatto fare da un altro sito)', () => conUtentiDiProva(UTENTI_SICUREZZA(), async () => {
  const corpo = { username: 'mario', password: 'Mario-2026!!' };
  const testo = await rotta('POST', '/api/login', { chi: null, corpo, intestazioni: { 'Content-Type': 'text/plain' } });
  assert.equal(testo.status, 403, 'un form di un altro sito manda text/plain');
  const estranea = await rotta('POST', '/api/login', { chi: null, corpo, intestazioni: { Origin: 'http://sito-ostile.example' } });
  assert.equal(estranea.status, 403);
  const altroSito = await rotta('POST', '/api/login', { chi: null, corpo, intestazioni: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(altroSito.status, 403);
  assert.equal((await rotta('POST', '/api/login', { chi: null, corpo })).status, 200, 'la pagina di login continua a funzionare');
  // campi non testuali: credenziali sbagliate, non un errore del server
  assert.equal((await rotta('POST', '/api/login', { chi: null, corpo: { username: { $ne: '' }, password: ['x'] } })).status, 401);
}));

test('password provvisoria: la sessione serve solo a cambiarla, /api/verify non apre i programmi', () => conUtentiDiProva(UTENTI_SICUREZZA(), async () => {
  const v = await rotta('GET', '/api/verify?app=ddt', { chi: 'provv' });
  assert.equal(v.status, 403, v.testo);
  assert.equal(v.json.motivo, 'cambia-password');
  assert.equal((await rotta('GET', '/api/verify', { chi: 'provv' })).status, 403);
  // le rotte del portale: solo /api/me e /api/password
  assert.equal((await rotta('GET', '/api/me', { chi: 'provv' })).status, 200);
  const apps = await rotta('GET', '/api/apps', { chi: 'provv' });
  assert.equal(apps.status, 403);
  assert.equal(apps.json.motivo, 'cambia-password');
  assert.equal((await rotta('POST', '/api/launch/ddt', { chi: 'provv', corpo: {} })).status, 403);
  // scelta la password, tutto si apre (il cookie di prima non vale più: sv è cambiata, se ne fa uno nuovo)
  const cambio = await rotta('POST', '/api/password', { chi: 'provv', corpo: { attuale: 'Provvisoria-1', nuova: 'Una-mia-password-9' } });
  assert.equal(cambio.status, 200, cambio.testo);
  assert.equal((await rotta('GET', '/api/verify?app=ddt', { chi: 'provv' })).status, 200);
  assert.equal((await rotta('GET', '/api/apps', { chi: 'provv' })).status, 200);
  // chi non ha la password provvisoria non è toccato
  assert.equal((await rotta('GET', '/api/verify?app=ddt', { chi: 'mario' })).status, 200);
}));

test('/api/verify: un id di programma sconosciuto è un rifiuto, non un via libera', () => conUtentiDiProva(UTENTI_SICUREZZA(), async () => {
  // mrossi (in cima al file) ha un elenco suo con il solo "requisiti"; gverdi segue il default
  assert.equal((await rotta('GET', '/api/verify?app=requisiti', { chi: 'mrossi' })).status, 200);
  // prima "Requisiti" (maiuscola) o un id inventato non erano nel registro e passavano senza controllo
  for (const id of ['Requisiti', 'REQUISITI', 'boh', 'ddt ', '../ddt']) {
    const r = await rotta('GET', `/api/verify?app=${encodeURIComponent(id)}`, { chi: 'mario' });
    assert.equal(r.status, 403, id);
    assert.equal(r.json.motivo, 'programma-sconosciuto', id);
  }
  assert.equal((await rotta('GET', '/api/verify', { chi: 'mario' })).status, 200, 'senza ?app resta la verifica della sola sessione');
}));
