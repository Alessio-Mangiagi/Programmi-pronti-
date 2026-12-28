// "><(((º> sabusabu <º)))><"
// SkyTower FINTO: risponde come le rotte /suite di SkyTower usate dai trasferimenti
// (skytower/apps/api/cde_api/modules/suite.py), per provare il Ponte senza avviare SkyTower
// (che vuole Python 3.12, Postgres e il suo archivio di file).
//
// Imita le regole che contano per chi trasferisce:
//  - token di servizio della suite nell'header X-Suite-Token;
//  - si parte dalla commessa; le cartelle si creano una alla volta, e chiedere due volte la
//    stessa (maiuscole a parte) restituisce quella che c'e' (200 invece di 201);
//  - il nome del file diventa il codice a norma: il documento si riconosce dal TITOLO;
//  - con document_id il file diventa la revisione successiva dello stesso documento;
//  - limite di peso per file (200 MB come SkyTower), file vuoto = 422.
// Le rotte vere sono provate nei test di SkyTower (tests/test_api_suite.py).
//
// Uso: node strumenti-prova/skytower-finto.mjs [--porta 8100] [--token <token>] [--guasti ogni500=7]
// Poi http://127.0.0.1:8100 mostra commesse, cartelle e documenti arrivati. Solo 127.0.0.1.
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const uuid = () => crypto.randomUUID();

/**
 * @param {object} [o]
 * @param {string} o.token              token di servizio accettato (X-Suite-Token)
 * @param {Record<string, number>} [o.guasti]  ogni500=N: una chiamata ogni N risponde 500; putRotti=N: un caricamento
 *        ogni N risponde 500 senza salvare; rispostaPersa=N: un caricamento ogni N viene SALVATO ma risponde 500,
 *        come quando la connessione cade dopo che SkyTower ha finito (il caso che puo' creare doppioni)
 * @param {number} [o.maxByte]          peso massimo di un file (SkyTower: 200 MB)
 * @param {number} [o.ritardoMs]        attesa a ogni caricamento, per vedere l'avanzamento
 * @returns {{server: http.Server, stato: object, guasti: object, provocati: Record<string, number>}}
 */
export function creaSkyTowerFinto({ token, guasti = {}, maxByte = 200 * 1024 * 1024, ritardoMs = 0 } = {}) {
  const stato = {
    commesse: [
      { codice: 'C-2024-015', nome: 'Scuola Via Roma', id: uuid() },
      { codice: 'C-2026-021', nome: 'Viadotto Ragusa-Catania', id: uuid() },
    ],
    cartelle: [],          // {id, name, parent_id, progetto}
    documenti: [],         // {id, title, identifier, cartella, progetto, revisioni:[{id, codice, filename, byte, sha256}]}
    richieste: 0,
    // a nome di chi e' arrivata l'ultima chiamata /suite (X-Suite-Utente / X-Suite-Email): i test
    // controllano che il Ponte mandi anche l'email del portale, che il SkyTower vero usa per trovare l'utente
    ultimoChiama: null,
    creaVietato: false,    // true = POST /suite/commesse risponde 403 (utente non amministratore)
  };
  const passate = {};
  const provocati = {};
  const guasto = (nome) => {
    const ogni = Number(guasti[nome]);
    if (!(ogni >= 1)) return false;
    passate[nome] = (passate[nome] || 0) + 1;
    if (passate[nome] % ogni) return false;
    provocati[nome] = (provocati[nome] || 0) + 1;
    return true;
  };
  const progetto = (codice) => stato.commesse.find((c) => c.codice.toUpperCase() === decodeURIComponent(codice).trim().toUpperCase());
  const json = (res, codice, dati) => { res.writeHead(codice, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(dati)); };
  const errore = (res, codice, messaggio) => json(res, codice, { detail: messaggio });
  const vocePerCartella = (c) => ({ id: c.id, name: c.name, parent_id: c.parent_id, scrivibile: true });
  const ultima = (d) => d.revisioni.at(-1);

  const server = http.createServer((req, res) => {
    const pezzi = [];
    req.on('data', (c) => pezzi.push(c));
    req.on('end', () => {
      try {
        servi(req, res, Buffer.concat(pezzi));
      } catch (e) {
        errore(res, 500, e.message);
      }
    });
  });

  function servi(req, res, corpo) {
    stato.richieste++;
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.split('/').filter(Boolean);
    if (req.method === 'GET' && url.pathname === '/') return pagina(res);
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });
    if (p[0] !== 'suite') return errore(res, 404, 'rotta sconosciuta');
    if (req.headers['x-suite-token'] !== token) return errore(res, 403, 'Token di servizio della suite non valido');
    stato.ultimoChiama = { utente: req.headers['x-suite-utente'] || null, email: req.headers['x-suite-email'] || null };
    if (guasto('ogni500')) return errore(res, 500, 'guasto provocato');

    // GET /suite/commesse
    if (req.method === 'GET' && p[1] === 'commesse' && p.length === 2) {
      return json(res, 200, stato.commesse.map((c) => ({ project_id: c.id, code: c.codice, name: c.nome, status: 'ACTIVE', commessa: c.codice })));
    }
    // POST /suite/commesse {codice, nome}: crea il progetto della commessa (protocollo automatico, 28/12/2026).
    // Come SkyTower: gia' presente = 200 con quello; stato.creaVietato = l'utente non e' admin (403).
    if (req.method === 'POST' && p[1] === 'commesse' && p.length === 2) {
      const { codice, nome } = JSON.parse(corpo.toString('utf8') || '{}');
      if (!codice || !nome) return errore(res, 422, 'codice e nome obbligatori');
      const gia = progetto(codice);
      const voce = (c) => ({ project_id: c.id, code: c.codice.replace(/[^A-Z0-9]/gi, '').slice(-6), name: c.nome, status: 'SETUP', commessa: c.codice });
      if (gia) return json(res, 200, voce(gia));
      if (stato.creaVietato) return errore(res, 403, "Solo un amministratore dell'organizzazione può creare il progetto di una commessa");
      const nuova = { codice: String(codice).trim(), nome: String(nome).trim(), id: uuid() };
      stato.commesse.push(nuova);
      return json(res, 201, voce(nuova));
    }
    // GET /suite/cartelle/{id}/documenti?titolo=
    if (req.method === 'GET' && p[1] === 'cartelle' && p[3] === 'documenti') {
      if (!stato.cartelle.some((c) => c.id === p[2])) return errore(res, 404, 'Cartella non trovata');
      const titolo = url.searchParams.get('titolo');
      const items = stato.documenti.filter((d) => d.cartella === p[2] && (titolo == null || d.title.toLowerCase() === titolo.trim().toLowerCase()))
        .map((d) => ({ id: d.id, identifier: d.identifier, title: d.title, revision_id: ultima(d).id, revision_code: ultima(d).codice,
          state: 'WIP', filename: ultima(d).filename, size_bytes: ultima(d).byte }));
      return json(res, 200, { items });
    }
    if (p[1] !== 'commesse' || !p[2]) return errore(res, 404, 'rotta sconosciuta');
    const prog = progetto(p[2]);
    if (!prog) return errore(res, 404, `Nessun progetto SkyTower collegato alla commessa ${p[2]}`);

    // POST /suite/commesse/{c}/struttura {prova, workflow, gruppi, campi}: come SkyTower (suite.py), quello che c'e'
    // gia' (stesso nome) e' "esistente", il resto "creato" o, in prova, "da creare". Tutto in prog.struttura.
    // Le persone dei gruppi: "esistente" se gia' nel ruolo, altrimenti "in attesa" (nel finto nessuno ha
    // l'account: come in SkyTower vero, entreranno nel ruolo al primo accesso), in prova "da creare".
    if (req.method === 'POST' && p[3] === 'struttura') {
      const { prova = false, workflow = [], gruppi = [], campi = [] } = JSON.parse(corpo.toString('utf8') || '{}');
      prog.struttura ??= { workflow: {}, gruppi: {}, campi: {} };
      prog.struttura.persone ??= {};
      const nuovo = prova ? 'da creare' : 'creato';
      const porta = (dove, voci, chiave) => voci.map((v) => {
        const k = chiave(v);
        if (prog.struttura[dove][k]) return { nome: v.nome, esito: 'esistente' };
        if (!prova) prog.struttura[dove][k] = v;
        return { nome: v.nome, esito: nuovo };
      });
      return json(res, 200, {
        commessa: prog.codice, prova,
        workflow: porta('workflow', workflow, (w) => w.nome.toUpperCase()),
        gruppi: porta('gruppi', gruppi, (g) => g.tipo + ':' + g.nome.toUpperCase()),
        campi: porta('campi', campi, (c) => c.nome),
        persone: gruppi.flatMap((g) => (g.persone || []).map((pe) => {
          const k = g.tipo + ':' + g.nome.toUpperCase() + ':' + pe.email.toLowerCase();
          if (prog.struttura.persone[k]) return { gruppo: g.nome, email: pe.email, esito: 'esistente' };
          if (!prova) prog.struttura.persone[k] = pe;
          return { gruppo: g.nome, email: pe.email, esito: prova ? 'da creare' : 'in attesa' };
        })),
      });
    }
    // GET /suite/commesse/{c}/cartelle?parent_id=
    if (req.method === 'GET' && p[3] === 'cartelle') {
      const padre = url.searchParams.get('parent_id') || null;
      if (padre && !stato.cartelle.some((c) => c.id === padre && c.progetto === prog.id)) return errore(res, 404, 'Cartella non trovata in questo progetto');
      return json(res, 200, { commessa: prog.codice, cartelle: stato.cartelle.filter((c) => c.progetto === prog.id && c.parent_id === padre)
        .sort((a, b) => a.name.localeCompare(b.name, 'it')).map(vocePerCartella) });
    }
    // POST /suite/commesse/{c}/cartelle {nome, parent_id}
    if (req.method === 'POST' && p[3] === 'cartelle') {
      const dati = JSON.parse(corpo.toString('utf8') || '{}');
      const nome = String(dati.nome || '').trim();
      if (!nome || nome === '.' || nome === '..' || /[\\/]/.test(nome) || nome.length > 200) return errore(res, 422, 'Nome di cartella non valido');
      const padre = dati.parent_id || null;
      if (padre && !stato.cartelle.some((c) => c.id === padre && c.progetto === prog.id)) return errore(res, 404, 'Cartella non trovata in questo progetto');
      const uguale = stato.cartelle.find((c) => c.progetto === prog.id && c.parent_id === padre && c.name.toLowerCase() === nome.toLowerCase());
      if (uguale) return json(res, 200, vocePerCartella(uguale));
      const nuova = { id: uuid(), name: nome, parent_id: padre, progetto: prog.id };
      stato.cartelle.push(nuova);
      return json(res, 201, vocePerCartella(nuova));
    }
    // POST /suite/commesse/{c}/documenti  (il file e' il corpo)
    if (req.method === 'POST' && p[3] === 'documenti') {
      if (corpo.length > maxByte) return errore(res, 413, 'File oltre il limite: caricarlo da SkyTower');
      if (!corpo.length) return errore(res, 422, 'File vuoto');
      if (guasto('putRotti')) return errore(res, 500, 'guasto provocato: caricamento non riuscito');
      const q = url.searchParams;
      const nomeFile = q.get('filename') || decodeURIComponent(req.headers['x-suite-nome-file'] || '') || 'documento.pdf';
      const estensione = path.extname(nomeFile);
      let doc;
      if (q.get('document_id')) {
        doc = stato.documenti.find((d) => d.id === q.get('document_id') && d.progetto === prog.id);
        if (!doc) return errore(res, 404, 'Documento non trovato in questa commessa');
        if (q.get('container_id') && q.get('container_id') !== doc.cartella) return errore(res, 409, 'Il documento sta in un\'altra cartella');
      } else {
        if (!q.get('title')) return errore(res, 422, 'Titolo obbligatorio per un nuovo documento');
        if (String(q.get('title')).length > 300) return errore(res, 422, 'title: al massimo 300 caratteri');
        const cartella = q.get('container_id');
        if (!stato.cartelle.some((c) => c.id === cartella && c.progetto === prog.id)) return errore(res, 404, 'Cartella non trovata in questo progetto');
        const numero = stato.documenti.filter((d) => d.progetto === prog.id).length + 1;
        doc = { id: uuid(), title: q.get('title'), identifier: `${prog.codice}-COS-ZZ-ZZ-RP-Z-${String(numero).padStart(4, '0')}`, cartella, progetto: prog.id, revisioni: [] };
        stato.documenti.push(doc);
      }
      const revisione = { id: uuid(), codice: 'P' + String(doc.revisioni.length + 1).padStart(2, '0'), filename: doc.identifier + estensione,
        byte: corpo.length, sha256: crypto.createHash('sha256').update(corpo).digest('hex'), originale: nomeFile };
      return setTimeout(() => {
        doc.revisioni.push(revisione);
        if (guasto('rispostaPersa')) return errore(res, 500, 'guasto provocato: salvato, ma la risposta si e\' persa');
        json(res, 201, { document_id: doc.id, revision_id: revisione.id, identifier: doc.identifier, filename: revisione.filename,
          revision_code: revisione.codice, state: 'WIP', container_id: doc.cartella, project_id: prog.id });
      }, ritardoMs);
    }
    return errore(res, 404, 'rotta sconosciuta');
  }

  // ── pagina: commesse, cartelle e documenti arrivati ─────────────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ramo(progettoId, padre) {
    const cartelle = stato.cartelle.filter((c) => c.progetto === progettoId && c.parent_id === padre).sort((a, b) => a.name.localeCompare(b.name, 'it'));
    const documenti = padre ? stato.documenti.filter((d) => d.cartella === padre).sort((a, b) => a.title.localeCompare(b.title, 'it')) : [];
    if (!cartelle.length && !documenti.length) return '';
    return '<ul>' + cartelle.map((c) => `<li class="c">📁 ${esc(c.name)}${ramo(progettoId, c.id)}</li>`).join('') +
      documenti.map((d) => `<li>📄 <b>${esc(d.title)}</b> <code>${esc(d.identifier)}</code> — ${d.revisioni.map((r) =>
        `${r.codice}: ${esc(r.originale)} (${r.byte.toLocaleString('it-IT')} byte)`).join(' · ')}</li>`).join('') + '</ul>';
  }
  function pagina(res) {
    const revisioni = stato.documenti.reduce((n, d) => n + d.revisioni.length, 0);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="it"><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>SkyTower finto</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;max-width:70rem;color:#12283c}h1{color:#0c4577;margin:0}
ul{list-style:none;padding-left:1.4rem;margin:.2rem 0}li.c{margin-top:.3rem}code{font-size:.75em;color:#7a8794}
.avviso{background:#fff6d6;border-left:4px solid #e0a800;padding:.6rem 1rem;margin:1rem 0}.n{color:#557}</style>
<h1>SkyTower — FINTO</h1><p class="n">Server di prova delle rotte /suite: nessun dato arriva al vero SkyTower. Si aggiorna ogni 5 secondi.</p>
<div class="avviso">Documenti: <b>${stato.documenti.length}</b> · revisioni: <b>${revisioni}</b> · cartelle: <b>${stato.cartelle.length}</b> · richieste: ${stato.richieste}</div>
${stato.commesse.map((c) => `<h2>🏗️ ${esc(c.codice)} · ${esc(c.nome)}</h2>${ramo(c.id, null) || '<p class="n">nessuna cartella</p>'}`).join('')}</html>`);
  }

  return { server, stato, guasti, provocati };
}

// ── avvio da riga di comando ──────────────────────────────────────────────
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argomenti = process.argv.slice(2);
  const valore = (nome, predefinito) => (argomenti.includes(nome) ? argomenti[argomenti.indexOf(nome) + 1] : predefinito);
  const porta = Number(valore('--porta', 8100));
  const token = valore('--token', 'token-di-prova');
  const { server } = creaSkyTowerFinto({
    token, ritardoMs: Number(valore('--ritardo', 0)),
    guasti: Object.fromEntries(String(valore('--guasti', '')).split(',').filter(Boolean).map((v) => v.split('=')).map(([k, n]) => [k, Number(n)])),
  });
  server.listen(porta, '127.0.0.1', () => {
    console.log(`SkyTower FINTO in ascolto su http://127.0.0.1:${porta}`);
    console.log(`Per il Ponte: SUITE_URL_SKYTOWER=http://127.0.0.1:${porta}  SUITE_TOKEN=${token}  SKYTOWER_PROVA=1`);
  });
}
