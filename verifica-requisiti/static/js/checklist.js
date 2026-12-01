// "><(((º> sabusabu <º)))><"
/* checklist.js — editor a campi delle checklist (voce 23, 01/12/2026), al posto del JSON scritto a mano.
 *
 * Caricato PRIMA di app.js: app.js chiama EditorChecklist.mostra() quando si sceglie una checklist e
 * EditorChecklist.leggi() quando si salva. Per ogni requisito: codice, titolo, obbligatorio, tipo di regola e
 * solo i parametri di quel tipo; «Prova» lo applica a un documento già letto (POST /api/requisiti/prova) senza
 * salvare. La scheda «JSON» resta per chi vuole incollare o copiare la definizione intera.
 *
 * Permessi (scelta dell'utente): modifica solo chi è abilitato, e abilitano solo gli amministratori. Chi non è
 * abilitato vede tutto in sola lettura; gli amministratori vedono in più il riquadro «Chi può modificare le
 * checklist» (GET/PUT /api/permessi/checklist). Il server fa comunque lo stesso controllo su ogni scrittura.
 */
'use strict';

const TIPI_REGOLA = [
  { tipo: 'presenza', nome: 'Deve contenere', aiuto: 'Il documento contiene almeno uno di questi termini.' },
  { tipo: 'assenza', nome: 'Non deve contenere', aiuto: 'Nessuno di questi termini deve comparire.' },
  { tipo: 'scadenza', nome: 'Data non scaduta', aiuto: 'Trova una data col pattern e controlla che non sia passata.' },
  { tipo: 'numero', nome: 'Numero in un intervallo', aiuto: 'Trova un numero col pattern e lo confronta con minimo e massimo.' },
  { tipo: 'regex', nome: 'Valore trovato con un pattern', aiuto: 'Basta che il pattern trovi qualcosa nel testo.' },
  { tipo: 'firma', nome: 'Firma digitale valida', aiuto: 'Firma .p7m/.tsd/.m7m o dentro il PDF, verificata. Firmatari attesi facoltativi.' },
  { tipo: 'manuale', nome: 'Controllo a mano', aiuto: 'Il programma non decide: lo segna da controllare.' },
];
// quali campi servono a ogni tipo: gli altri restano nascosti e non vengono salvati
const CAMPI_REGOLA = {
  presenza: ['termini'], assenza: ['termini'], firma: ['termini'], manuale: [],
  regex: ['pattern', 'gruppo'], scadenza: ['pattern', 'gruppo', 'preavvisoGiorni'], numero: ['pattern', 'gruppo', 'min', 'max'],
};

const EditorChecklist = {
  set: null,          // checklist mostrata (com'era sul server)
  modificabile: false,
  vista: 'campi',     // 'campi' | 'json'

  /** Mostra la checklist; con modificabile=false tutti i campi sono in sola lettura. */
  mostra(set, { modificabile }) {
    this.set = set;
    this.modificabile = !!modificabile;
    document.querySelector('#cl-nome').value = set ? set.nome || '' : '';
    document.querySelector('#cl-descrizione').value = set ? set.descrizione || '' : '';
    const box = document.querySelector('#cl-requisiti');
    box.textContent = '';
    (set ? set.requisiti : []).forEach((r) => box.appendChild(rigaRequisito(r)));
    document.querySelector('#editor-checklist').value = set
      ? JSON.stringify({ nome: set.nome, descrizione: set.descrizione, requisiti: set.requisiti }, null, 2) : '';
    this.applicaPermesso();
    riempiDocumentiProva();
  },

  /** La checklist com'è nell'editor (vista campi o JSON), pronta per il PUT. Lancia un Error leggibile. */
  leggi() {
    if (this.vista === 'json') {
      try { return JSON.parse(document.querySelector('#editor-checklist').value); } catch (e) {
        throw new Error(`JSON non valido: ${e.message}`);
      }
    }
    const requisiti = [...document.querySelectorAll('#cl-requisiti .requisito')].map(leggiRequisito);
    return { nome: document.querySelector('#cl-nome').value.trim(), descrizione: document.querySelector('#cl-descrizione').value.trim() || undefined, requisiti };
  },

  applicaPermesso() {
    const m = this.modificabile;
    document.querySelectorAll('#editor-checklist-box input, #editor-checklist-box select, #editor-checklist-box textarea')
      .forEach((x) => { if (x.id !== 'cl-doc-prova') x.disabled = !m; });
    document.querySelectorAll('.solo-editor').forEach((x) => { x.hidden = !m; });
    document.querySelector('#nota-permesso').hidden = m;
  },

  /** Passa da campi a JSON e viceversa portando con sé le modifiche non salvate. */
  cambiaVista(vista) {
    if (vista === this.vista) return;
    if (vista === 'json') {
      document.querySelector('#editor-checklist').value = JSON.stringify(this.leggi(), null, 2);
    } else {
      const set = this.leggi();                 // JSON scritto male: errore, si resta sul JSON
      const box = document.querySelector('#cl-requisiti');
      box.textContent = '';
      (set.requisiti || []).forEach((r) => box.appendChild(rigaRequisito(r)));
      document.querySelector('#cl-nome').value = set.nome || '';
      document.querySelector('#cl-descrizione').value = set.descrizione || '';
      this.applicaPermesso();
    }
    this.vista = vista;
    document.querySelector('#editor-campi').hidden = vista !== 'campi';
    document.querySelector('#editor-json').hidden = vista !== 'json';
    document.querySelector('#vista-campi').setAttribute('aria-pressed', String(vista === 'campi'));
    document.querySelector('#vista-json').setAttribute('aria-pressed', String(vista === 'json'));
  },
};

// ── un requisito ────────────────────────────────────────────────────────────
function campoTesto(etichetta, nome, valore, { tipo = 'text', aiuto = '', largo = false } = {}) {
  const box = document.createElement('label');
  box.className = `cl-campo${largo ? ' cl-largo' : ''}`;
  box.dataset.campo = nome;
  const t = document.createElement('span');
  t.className = 'etichetta';
  t.textContent = etichetta;
  const input = nome === 'termini' ? document.createElement('textarea') : document.createElement('input');
  if (nome === 'termini') input.rows = 3; else input.type = tipo;
  input.className = 'campo';
  input.name = nome;
  input.value = valore ?? '';
  box.append(t, input);
  if (aiuto) {
    const a = document.createElement('span');
    a.className = 'nota';
    a.textContent = aiuto;
    box.appendChild(a);
  }
  return box;
}

function rigaRequisito(r = {}) {
  const regola = r.regola || { tipo: 'presenza', termini: [] };
  const card = document.createElement('div');
  card.className = 'requisito';
  if (r.id) card.dataset.id = r.id;

  const testa = document.createElement('div');
  testa.className = 'cl-riga';
  testa.append(campoTesto('Codice', 'codice', r.codice || ''), campoTesto('Titolo', 'titolo', r.titolo || '', { largo: true }));
  const obbl = document.createElement('label');
  obbl.className = 'cl-check';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.name = 'obbligatorio';
  cb.checked = r.obbligatorio !== false;
  obbl.append(cb, document.createTextNode(' Obbligatorio'));
  testa.appendChild(obbl);

  const regolaRiga = document.createElement('div');
  regolaRiga.className = 'cl-riga';
  const tipoBox = document.createElement('label');
  tipoBox.className = 'cl-campo';
  const tipoTitolo = document.createElement('span');
  tipoTitolo.className = 'etichetta';
  tipoTitolo.textContent = 'Regola';
  const sel = document.createElement('select');
  sel.className = 'campo';
  sel.name = 'tipo';
  TIPI_REGOLA.forEach((t) => {
    const o = document.createElement('option');
    o.value = t.tipo;
    o.textContent = t.nome;
    sel.appendChild(o);
  });
  sel.value = regola.tipo;
  const aiutoTipo = document.createElement('span');
  aiutoTipo.className = 'nota';
  tipoBox.append(tipoTitolo, sel, aiutoTipo);
  regolaRiga.append(
    tipoBox,
    campoTesto('Termini (uno per riga)', 'termini', (regola.termini || []).join('\n'), { largo: true }),
    campoTesto('Pattern (espressione regolare)', 'pattern', regola.pattern || '', { largo: true, aiuto: 'Con un gruppo tra parentesi per il valore, es. scadenza (\\d{2}/\\d{2}/\\d{4})' }),
    campoTesto('Gruppo', 'gruppo', regola.gruppo ?? '', { tipo: 'number' }),
    campoTesto('Preavviso (giorni)', 'preavvisoGiorni', regola.preavvisoGiorni ?? '', { tipo: 'number' }),
    campoTesto('Minimo', 'min', regola.min ?? '', { tipo: 'number' }),
    campoTesto('Massimo', 'max', regola.max ?? '', { tipo: 'number' }),
  );
  const descr = campoTesto('Descrizione (facoltativa)', 'descrizione', r.descrizione || '', { largo: true });

  const azioni = document.createElement('div');
  azioni.className = 'riga-bottoni cl-azioni';
  const bottone = (testo, icona, fn, soloEditor = true) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn btn-piccolo${soloEditor ? ' solo-editor' : ''}`;
    b.innerHTML = `<i class="fas fa-${icona}"></i> `;
    b.appendChild(document.createTextNode(testo));
    b.addEventListener('click', fn);
    return b;
  };
  const esito = document.createElement('div');
  esito.className = 'cl-esito-prova';
  azioni.append(
    bottone('Prova sul documento', 'flask', () => provaRequisito(card, esito), false),
    bottone('Su', 'arrow-up', () => card.previousElementSibling && card.parentNode.insertBefore(card, card.previousElementSibling)),
    bottone('Giù', 'arrow-down', () => card.nextElementSibling && card.parentNode.insertBefore(card.nextElementSibling, card)),
    bottone('Togli', 'trash', () => card.remove()),
  );

  card.append(testa, regolaRiga, descr, azioni, esito);
  const aggiornaTipo = () => {
    const ammessi = CAMPI_REGOLA[sel.value] || [];
    regolaRiga.querySelectorAll('[data-campo]').forEach((c) => { c.hidden = !ammessi.includes(c.dataset.campo); });
    aiutoTipo.textContent = (TIPI_REGOLA.find((t) => t.tipo === sel.value) || {}).aiuto || '';
    const termini = regolaRiga.querySelector('[data-campo="termini"] .etichetta');
    termini.textContent = sel.value === 'firma' ? 'Firmatari attesi (nome o codice fiscale, uno per riga, facoltativo)' : 'Termini (uno per riga)';
  };
  sel.addEventListener('change', aggiornaTipo);
  aggiornaTipo();
  return card;
}

function leggiRequisito(card) {
  const v = (n) => { const x = card.querySelector(`[name="${n}"]`); return x ? x.value.trim() : ''; };
  const num = (n) => (v(n) === '' ? undefined : Number(v(n)));
  const tipo = v('tipo');
  const ammessi = CAMPI_REGOLA[tipo] || [];
  const regola = { tipo };
  if (ammessi.includes('termini')) regola.termini = v('termini').split('\n').map((t) => t.trim()).filter(Boolean);
  if (ammessi.includes('pattern')) regola.pattern = v('pattern');
  for (const n of ['gruppo', 'preavvisoGiorni', 'min', 'max']) if (ammessi.includes(n) && num(n) !== undefined) regola[n] = num(n);
  const r = { codice: v('codice'), titolo: v('titolo'), obbligatorio: card.querySelector('[name="obbligatorio"]').checked, regola };
  if (v('descrizione')) r.descrizione = v('descrizione');
  if (card.dataset.id) r.id = card.dataset.id;
  return r;
}

// ── prova di un requisito su un documento letto ─────────────────────────────
function riempiDocumentiProva() {
  const sel = document.querySelector('#cl-doc-prova');
  const scelto = sel.value;
  sel.textContent = '';
  const pronti = (typeof stato !== 'undefined' ? stato.documenti : []).filter((d) => d.stato === 'pronto');
  if (!pronti.length) {
    const o = document.createElement('option');
    o.value = '';
    o.textContent = 'Nessun documento letto: caricane uno nella scheda Documenti';
    sel.appendChild(o);
  }
  pronti.forEach((d) => {
    const o = document.createElement('option');
    o.value = d.id;
    o.textContent = d.nomeFile;
    sel.appendChild(o);
  });
  if (scelto && pronti.some((d) => d.id === scelto)) sel.value = scelto;
}

async function provaRequisito(card, box) {
  const documentoId = document.querySelector('#cl-doc-prova').value;
  box.textContent = '';
  if (!documentoId) { box.textContent = 'Scegli prima un documento letto qui sotto («Documento per le prove»).'; return; }
  try {
    const { risultato } = await API.provaRequisito(documentoId, leggiRequisito(card));
    const classi = { ok: 'badge-verde', ko: 'badge-rosso', dubbio: 'badge-giallo' };
    const b = document.createElement('span');
    b.className = `badge ${classi[risultato.esito] || 'badge-blu'}`;
    b.textContent = risultato.esito;
    box.append(b, document.createTextNode(` ${risultato.motivo}${risultato.valore ? ` — valore: ${risultato.valore}` : ''}`));
    const primo = (risultato.riscontri || [])[0];
    if (primo) {
      const e = document.createElement('div');
      e.className = 'nota';
      e.textContent = `Pagina ${primo.pagina}: «${primo.estratto}»`;
      box.appendChild(e);
    }
  } catch (e) {
    box.textContent = e.message;
  }
}

// ── chi può modificare (solo amministratori) ────────────────────────────────
async function caricaPermessiChecklist() {
  try {
    const p = await API.permessiChecklist();
    document.querySelector('#permessi-editori').value = p.editorChecklist.join('\n');
    document.querySelector('#permessi-info').textContent = p.aggiornatoIl
      ? `Ultima modifica: ${new Date(p.aggiornatoIl).toLocaleString('it-IT')} da ${p.aggiornatoDa}.` : 'Nessuno abilitato: per ora modificano solo gli amministratori.';
  } catch (e) {
    document.querySelector('#permessi-info').textContent = e.message;
  }
}

document.querySelector('#permessi-salva').addEventListener('click', async () => {
  const editori = document.querySelector('#permessi-editori').value.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  try {
    await API.salvaPermessiChecklist(editori);
    await caricaPermessiChecklist();
    notifica('Elenco salvato: le persone abilitate possono modificare le checklist.');
  } catch (e) {
    notifica(e.message, 'errore');
  }
});

document.querySelector('#cl-aggiungi').addEventListener('click', () => {
  const card = rigaRequisito({ codice: `R${document.querySelectorAll('#cl-requisiti .requisito').length + 1}`, obbligatorio: true });
  document.querySelector('#cl-requisiti').appendChild(card);
  card.querySelector('[name="titolo"]').focus();
});
document.querySelector('#vista-campi').addEventListener('click', () => {
  try { EditorChecklist.cambiaVista('campi'); } catch (e) { notifica(e.message, 'errore'); }
});
document.querySelector('#vista-json').addEventListener('click', () => EditorChecklist.cambiaVista('json'));
