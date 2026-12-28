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
