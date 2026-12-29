// "><(((º> sabusabu <º)))><"
// Copia della struttura delle commesse da Viewpoint a SkyTower (richiesta dell'utente del 28/12/2026:
// «copiare la struttura delle commesse che ci sono su Trimble, compresi i workflow»).
//
// Per ogni progetto Viewpoint con un codice commessa (lo stesso elenco del protocollo, progettiViewpoint):
//  - il progetto SkyTower della commessa: se manca lo crea (POST /suite/commesse), col nome di Viewpoint;
//  - l'albero completo delle cartelle, sottocartelle specifiche comprese (cartelle vuote, nessun file);
//  - workflow, gruppi di sicurezza e di distribuzione, campi personalizzati, con una sola chiamata
//    POST /suite/commesse/{codice}/struttura. Viewpoint non da' i passi dei workflow: in SkyTower
//    arrivano come scheletri da completare nell'editor; i gruppi come ruoli senza permessi; i campi
//    come metadati mai obbligatori (vedi suite.py, suite_struttura);
//  - le persone dei gruppi di distribuzione (richiesta del 28/12/2026: «popola i ruoli DIST con le
//    persone giuste»), per email: chi ha gia' l'account entra nel ruolo, chi no resta «in attesa»
//    e ci entra da solo al primo accesso dal portale (cde.role_pending_members, migrazione 0049).
//    Nessun invito e nessuna email parte da qui.
// Tutto e' idempotente: quello che c'e' gia' (stesso nome) non si tocca, un secondo giro conta solo
// «esistente». In prova si legge e basta: dice cosa creerebbe. Viewpoint si legge e basta, sempre.
// Un giro alla volta; l'ultimo resta in memoria e in <DATA_DIR>/struttura/ultimo[-prova].json.
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { log } from './log.js';
import { progettiViewpoint } from './protocollo.js';
import { conUtente } from './destinazioni/skytower.js';

const chiaveCommessa = (c) => String(c ?? '').replace(/_/g, '-').replace(/\s+/g, '').toUpperCase();
const VOCI = ['cartelle', 'workflow', 'gruppi', 'campi', 'persone'];
// le voci che tornano come esiti da POST /suite/commesse/{codice}/struttura
const VOCI_SKY = ['workflow', 'gruppi', 'campi', 'persone'];
// I campi di Viewpoint valgono per oggetti diversi; in SkyTower lo schema dei metadati e' dei documenti.
const OGGETTI_DOCUMENTO = new Set(['DOCUMENT', 'DOCUMENTREVISION']);

let inCorso = null;
let ultimo = null;

const fileUltimo = (prova) => path.join(CONFIG.cartellaDati, 'struttura', prova ? 'ultimo-prova.json' : 'ultimo.json');

/** Giro in corso e ultimo giro (anche dopo un riavvio, dal file). */
export function statoStruttura() {
  if (!ultimo) {
    for (const prova of [false, true]) {
      try {
        const letto = JSON.parse(fs.readFileSync(fileUltimo(prova), 'utf8'));
        if (!ultimo || letto.fine > ultimo.fine) ultimo = letto;
      } catch { /* nessun giro ancora */ }
    }
  }
  return { inCorso, ultimo };
}

/**
 * Campi di Viewpoint per lo schema dei metadati di SkyTower: solo quelli dei documenti, uniti per
 * nome (lo stesso campo torna per ogni cartella che lo usa: opzioni unite, lunghezza massima la piu'
 * grande, obbligatorio se lo e' da qualche parte).
 */
export function campiDocumento(campi) {
  const per = new Map();
  for (const c of campi) {
    if (c.oggetti?.length && !c.oggetti.some((o) => OGGETTI_DOCUMENTO.has(String(o).toUpperCase()))) continue;
    const nome = c.nome.replace(/\s+/g, ' ').trim();
    const gia = per.get(nome);
    if (!gia) { per.set(nome, { nome, tipo: c.tipo, obbligatorio: c.obbligatorio, max: c.max || null, opzioni: [...new Set(c.opzioni)] }); continue; }
    gia.obbligatorio ||= c.obbligatorio;
    gia.max = Math.max(gia.max || 0, c.max || 0) || null;
    gia.opzioni = [...new Set([...gia.opzioni, ...c.opzioni])];
  }
  return [...per.values()];
}

/** Stessi workflow e gruppi una volta sola (Viewpoint puo' ripetere un gruppo ereditato dall'azienda). */
const unici = (voci, chiave) => [...new Map(voci.map((v) => [chiave(v), v])).values()];

/**
 * I gruppi per SkyTower: uno per nome e tipo, con le persone unite per email se Viewpoint ripete
 * lo stesso gruppo. `senzaEmail` (membri che Viewpoint non lega a un'email) resta qui: si conta
 * nel rapporto, a SkyTower non serve.
 */
export function gruppiPerSkyTower(gruppi) {
  const per = new Map();
  for (const g of gruppi) {
    const chiave = g.tipo + ':' + g.nome.trim().toLowerCase();
    const gia = per.get(chiave) || per.set(chiave, { nome: g.nome, tipo: g.tipo, persone: new Map() }).get(chiave);
    for (const p of g.persone || []) if (!gia.persone.has(p.email)) gia.persone.set(p.email, p);
  }
  return [...per.values()].map((g) => ({ ...g, persone: [...g.persone.values()] }));
}

/** L'albero delle cartelle di un progetto Viewpoint: [{nome, figli:[...]}]. */
async function alberoVfp(vfp, tipo, id) {
  const out = [];
  for (const c of (await vfp.sfoglia(tipo, id)).voci) out.push({ nome: c.nome, figli: await alberoVfp(vfp, 'cartella', c.id) });
  return out;
}
const contaAlbero = (albero) => albero.reduce((n, c) => n + 1 + contaAlbero(c.figli), 0);

/**
 * Riproduce l'albero in SkyTower sotto una commessa o una cartella. Per ogni livello legge prima
 * cosa c'e' (una GET), poi crea solo quello che manca: cosi' si contano davvero «creato» ed
 * «esistente», e in prova non si scrive niente (il ramo nuovo si conta tutto «da creare»).
 */
async function copiaAlbero(sky, albero, tipo, id, prova, conti) {
  const presenti = new Map((await sky.sfoglia(tipo, id)).voci.map((v) => [v.nome.trim().toLowerCase(), v.id]));
  for (const c of albero) {
    const gia = presenti.get(c.nome.trim().toLowerCase());
    if (gia) {
      conti.esistente = (conti.esistente || 0) + 1;
      await copiaAlbero(sky, c.figli, 'cartella', gia, prova, conti);
    } else if (prova) {
      conti['da creare'] = (conti['da creare'] || 0) + 1 + contaAlbero(c.figli);
    } else {
      const nuova = await sky.cartellaPerPercorso(tipo, id, c.nome);
      conti.creato = (conti.creato || 0) + 1;
      await copiaAlbero(sky, c.figli, 'cartella', nuova, prova, conti);
    }
  }
}

// ── modello per le commesse che in Viewpoint non ci sono (29/12/2026) ─────────────────────────────
// Il protocollo verso SkyTower crea il progetto anche per le commesse che stanno solo nel DMS, «con la stessa
// struttura di quelle esistenti»: cio' che hanno almeno tre progetti Viewpoint su quattro. Cosi' restano fuori le
// cartelle e i workflow di un cantiere solo. Le persone dei gruppi NON si copiano: sono di un'altra commessa.
const QUOTA = 0.75;
const MODELLO_VALE_MS = 7 * 24 * 3600_000;   // leggere tutti i progetti e' lento: si rifa' una volta a settimana
const fileModello = () => path.join(CONFIG.cartellaDati, 'struttura', 'modello.json');

/** Le voci presenti in abbastanza progetti: [[voce, ...] per progetto] -> [voce], la prima incontrata per chiave. */
function comuni(perProgetto, chiave) {
  const conti = new Map();
  for (const voci of perProgetto) for (const [k, v] of new Map(voci.map((x) => [chiave(x), x]))) {
    const gia = conti.get(k);
    if (gia) gia.n++; else conti.set(k, { n: 1, v });
  }
  const minimo = Math.ceil(perProgetto.length * QUOTA);
  return [...conti.values()].filter((c) => c.n >= minimo).map((c) => c.v);
}

/** L'albero come elenco di percorsi: [['04_Segreteria'], ['04_Segreteria','Protocollo Entrata'], ...]. */
const percorsi = (albero, sopra = []) => albero.flatMap((c) => [[...sopra, c.nome.trim()], ...percorsi(c.figli, [...sopra, c.nome.trim()])]);

const leggiStruttura = async (vfp, id) => ({ cartelle: percorsi(await alberoVfp(vfp, 'progetto', id)), ...(await vfp.strutturaProgetto(id)) });

/**
 * La struttura di UN progetto Viewpoint, nella stessa forma di modelloStruttura: per una commessa che in Viewpoint
 * c'e' il progetto SkyTower nasce uguale al suo, non alla media. Senza persone: quelle le porta «Copia struttura».
 */
export async function strutturaDi(vfp, id) {
  const l = await leggiStruttura(vfp, id);
  return {
    cartelle: l.cartelle, campi: campiDocumento(l.campi),
    workflow: unici(l.workflow, (w) => w.nome.trim().toLowerCase()).map(({ nome, descrizione, attivo, tipo }) => ({ nome, descrizione, attivo, tipo })),
    gruppi: gruppiPerSkyTower(l.gruppi).map((g) => ({ ...g, persone: [] })),
  };
}

/**
 * Porta il modello in un progetto Viewpoint appena creato: le cartelle, e i gruppi di distribuzione (vuoti) che non
 * eredita gia' dalla sede. I workflow Viewpoint li fa solo leggere, e i gruppi di sicurezza danno permessi: quelli
 * che il progetto non eredita non si creano, si restituiscono per dirlo a chi amministra Viewpoint.
 * @returns {Promise<string[]>} nomi di workflow e gruppi di sicurezza che mancano
 */
export async function applicaModelloVfp(vfp, id, modello) {
  for (const nomi of modello.cartelle) await vfp.cartellaPerPercorso('progetto', id, nomi.join('/'));
  const ha = await vfp.strutturaProgetto(id);
  const nome = (x) => x.nome.trim().toLowerCase();
  const gruppi = new Set(ha.gruppi.map((g) => g.tipo + ':' + nome(g)));
  const workflow = new Set(ha.workflow.map(nome));
  const mancano = modello.gruppi.filter((g) => !gruppi.has(g.tipo + ':' + nome(g)));
  for (const g of mancano) if (g.tipo === 'distribuzione') await vfp.creaGruppoDistribuzione({ nome: g.nome, progettoId: id });
  return [...modello.workflow.filter((w) => !workflow.has(nome(w))), ...mancano.filter((g) => g.tipo === 'sicurezza')].map((x) => x.nome);
}

/**
 * La struttura comune ai progetti Viewpoint. Ricordata in <DATA_DIR>/struttura/modello.json per una settimana.
 * @returns {Promise<{quando:string, progetti:number, cartelle:string[][], workflow:object[], gruppi:object[], campi:object[]}>}
 */
export async function modelloStruttura(vfp) {
  try {
    const m = JSON.parse(fs.readFileSync(fileModello(), 'utf8'));
    if (Date.now() - Date.parse(m.quando) < MODELLO_VALE_MS) return m;
  } catch { /* mai letto */ }
  const { progetti } = await progettiViewpoint(vfp);
  if (!progetti.size) throw new Error('nessun progetto Viewpoint da cui prendere la struttura');
  const letti = [];
  for (const p of progetti.values()) letti.push(await leggiStruttura(vfp, p.id));
  const nome = (x) => x.nome.trim().toLowerCase();
  const scelti = new Set(comuni(letti.map((l) => campiDocumento(l.campi)), nome).map(nome));
  const m = {
    quando: new Date().toISOString(), progetti: letti.length,
    // una cartella comune ha sempre il padre comune: l'elenco resta un albero intero
    cartelle: comuni(letti.map((l) => l.cartelle), (c) => c.join('/').toLowerCase()),
    workflow: comuni(letti.map((l) => l.workflow), nome).map(({ nome: n, descrizione, attivo, tipo }) => ({ nome: n, descrizione, attivo, tipo })),
    gruppi: comuni(letti.map((l) => l.gruppi), (g) => g.tipo + ':' + nome(g)).map((g) => ({ nome: g.nome, tipo: g.tipo, persone: [] })),
    // le opzioni si uniscono fra tutti i progetti: un valore usato altrove non deve essere rifiutato
    campi: campiDocumento(letti.flatMap((l) => l.campi)).filter((c) => scelti.has(nome(c))),
  };
  fs.mkdirSync(path.dirname(fileModello()), { recursive: true });
  fs.writeFileSync(fileModello(), JSON.stringify(m, null, 1));
  log.info('struttura: modello letto da Viewpoint', { progetti: m.progetti, cartelle: m.cartelle.length, workflow: m.workflow.length, gruppi: m.gruppi.length, campi: m.campi.length });
  return m;
}

/** Porta il modello in un progetto SkyTower. Idempotente: quello che c'e' gia' non si tocca. */
export async function applicaModello(sky, codice, modello) {
  const albero = [];
  for (const nomi of modello.cartelle) {
    let livello = albero;
    for (const n of nomi) {
      let c = livello.find((x) => x.nome.toLowerCase() === n.toLowerCase());
      if (!c) livello.push(c = { nome: n, figli: [] });
      livello = c.figli;
    }
  }
  await copiaAlbero(sky, albero, 'progetto', codice, false, {});
  await sky.struttura(codice, { workflow: modello.workflow, gruppi: modello.gruppi, campi: modello.campi });
}

const contaEsiti = (voci) => voci.reduce((conti, v) => ({ ...conti, [v.esito]: (conti[v.esito] || 0) + 1 }), {});

/**
 * Un giro di copia della struttura.
 * @param {object} o
 * @param {object} o.vfp       client Viewpoint (src/trimble/vfp.js, o uno finto nei test): sfoglia, strutturaProgetto
 * @param {object} [o.skytower] client SkyTower a nome di un utente (conUtente); predefinito l'utente tecnico
 * @param {boolean} [o.prova]  true = legge e basta, dice cosa creerebbe
 * @param {string[]} [o.codici] solo queste commesse (vuoto = tutte quelle con un progetto Viewpoint)
 * @param {string} [o.motivo]  per il registro
 * @returns {Promise<object>}  il giro: {stato, prova, inizio, fine, errore, conteggi, progetti:[...]}
 */
export async function eseguiStruttura({ vfp, skytower, prova = false, codici = [], motivo = 'a mano' } = {}) {
  if (inCorso) throw new Error('la copia della struttura sta già girando: aspettare che finisca');
  const sky = skytower || conUtente({});
  const giro = { stato: 'in corso', prova, motivo, inizio: new Date().toISOString(), fine: null, errore: null, conteggi: {}, progetti: [] };
  inCorso = giro;
  try {
    const { progetti, ambigui } = await progettiViewpoint(vfp);
    if (ambigui.length) log.avviso('struttura: commesse con più progetti Viewpoint, saltate', { ambigui });
    const scelte = new Set(codici.map(chiaveCommessa));
    const suSkyTower = new Set((await sky.commesse()).map((c) => chiaveCommessa(c.commessa)));
    for (const [codice, progetto] of progetti) {
      if (scelte.size && !scelte.has(chiaveCommessa(codice))) continue;
      const riga = { codice, nome: progetto.nome, daCreare: false, creato: false, errore: null, cartelle: {}, workflow: {}, gruppi: {}, campi: {}, persone: {}, senzaEmail: 0 };
      giro.progetti.push(riga);
      try {
        const albero = await alberoVfp(vfp, 'progetto', progetto.id);
        const letta = await vfp.strutturaProgetto(progetto.id);
        const corpo = {
          workflow: unici(letta.workflow, (w) => w.nome.trim().toLowerCase()).map(({ nome, descrizione, attivo, tipo }) => ({ nome, descrizione, attivo, tipo })),
          gruppi: gruppiPerSkyTower(letta.gruppi),
          campi: campiDocumento(letta.campi),
        };
        riga.senzaEmail = letta.gruppi.reduce((n, g) => n + (g.senzaEmail || 0), 0);
        if (!suSkyTower.has(chiaveCommessa(codice))) {
          if (prova) {
            // nessun progetto da interrogare: tutto quello che c'e' in Viewpoint sarebbe da creare
            riga.daCreare = true;
            riga.cartelle = { 'da creare': contaAlbero(albero) };
            for (const k of ['workflow', 'gruppi', 'campi']) riga[k] = corpo[k].length ? { 'da creare': corpo[k].length } : {};
            const persone = corpo.gruppi.reduce((n, g) => n + g.persone.length, 0);
            riga.persone = persone ? { 'da creare': persone } : {};
            continue;
          }
          await sky.creaCommessa({ codice, nome: progetto.nome });
          suSkyTower.add(chiaveCommessa(codice));
          riga.creato = true;
          log.info('struttura: progetto SkyTower creato', { commessa: codice, nome: progetto.nome });
        }
        await copiaAlbero(sky, albero, 'progetto', codice, prova, riga.cartelle);
        const esiti = await sky.struttura(codice, { prova, ...corpo });
        for (const k of VOCI_SKY) riga[k] = contaEsiti(esiti?.[k] || []);
      } catch (e) {
        riga.errore = e.message;
        log.avviso('struttura: commessa non riuscita', { commessa: codice, motivo: e.message });
      }
    }
    giro.stato = 'finito';
  } catch (e) {
    giro.stato = 'errore';
    giro.errore = e.message;
  } finally {
    giro.fine = new Date().toISOString();
    for (const k of VOCI) {
      giro.conteggi[k] = {};
      for (const r of giro.progetti) for (const [esito, n] of Object.entries(r[k])) giro.conteggi[k][esito] = (giro.conteggi[k][esito] || 0) + n;
    }
    giro.conteggi.progetti = { 'da creare': giro.progetti.filter((r) => r.daCreare).length, creato: giro.progetti.filter((r) => r.creato).length,
      errore: giro.progetti.filter((r) => r.errore).length, totale: giro.progetti.length };
    // membri dei gruppi senza email in Viewpoint: non si possono portare, il rapporto li conta
    const senzaEmail = giro.progetti.reduce((n, r) => n + (r.senzaEmail || 0), 0);
    if (senzaEmail) giro.conteggi.persone['senza email'] = senzaEmail;
    inCorso = null;
    ultimo = giro;
    try {
      fs.mkdirSync(path.dirname(fileUltimo(prova)), { recursive: true });
      fs.writeFileSync(fileUltimo(prova), JSON.stringify(giro, null, 1));
    } catch (e) {
      log.avviso('struttura: rapporto non salvato', { motivo: e.message });
    }
    log.info(`struttura${prova ? ' (prova)' : ''} finita`, { motivo, conteggi: giro.conteggi, errore: giro.errore });
  }
  return giro;
}
