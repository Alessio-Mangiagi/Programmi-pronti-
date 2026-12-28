// "><(((º> sabusabu <º)))><"
// Sezione «Struttura delle commesse in SkyTower» della pagina Protocollo (protocollo.html).
// Legge GET /api/struttura/stato e disegna l'ultimo giro commessa per commessa; i bottoni chiamano
// POST /api/struttura/prova e /api/struttura/avvia, che rispondono subito (202): mentre il giro
// gira la sezione rilegge lo stato ogni 3 secondi. Tutto in un blocco: protocollo.js definisce gia'
// $, esc, api come costanti globali e due script classici non possono ridichiararle.
{
  const q = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const msg = q('#messaggioStruttura');
  let timer = null;

  async function chiedi(percorso, metodo = 'GET') {
    const res = await fetch(percorso, metodo === 'GET' ? {} : { method: metodo, headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const dati = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(dati.errore || res.status + ' ' + res.statusText);
    return dati;
  }

  /** «3 nuovi · 5 già presenti» da un oggetto di conteggi {creato, esistente, 'da creare', 'in attesa'}.
   *  «in attesa» = persone dei gruppi senza account SkyTower: entrano nel ruolo al primo accesso dal portale. */
  function cella(conti = {}) {
    const parti = [];
    if (conti['da creare']) parti.push(`<strong>${conti['da creare']}</strong> da creare`);
    if (conti.creato) parti.push(`<strong>${conti.creato}</strong> creati`);
    if (conti['in attesa']) parti.push(`<strong>${conti['in attesa']}</strong> in attesa dell'account`);
    if (conti.esistente) parti.push(`${conti.esistente} già presenti`);
    return parti.join('<br>') || '—';
  }

  function disegna({ inCorso, ultimo }) {
    const g = inCorso || ultimo;
    const badge = q('#badgeStruttura');
    if (!g) { badge.textContent = 'Mai fatta'; return; }
    badge.textContent = inCorso ? 'In corso…' : g.stato === 'finito' ? (g.prova ? 'Prova finita' : 'Copia finita') : 'Errore';
    badge.className = 'badge ' + (inCorso ? 'badge-neutro' : g.stato === 'finito' && !g.conteggi?.progetti?.errore ? 'badge-ok' : 'badge-errore');
    const c = g.conteggi || {};
    q('#riassuntoStruttura').textContent = inCorso ? `${g.prova ? 'Prova' : 'Copia'} iniziata ${quando(g.inizio)}, ${g.progetti.length} commesse lette finora.`
      : `${g.prova ? 'Prova' : 'Copia'} del ${quando(g.fine)} (${g.motivo || ''}): ${c.progetti?.totale ?? 0} commesse`
        + (c.progetti?.['da creare'] ? `, ${c.progetti['da creare']} progetti da creare` : '')
        + (c.progetti?.creato ? `, ${c.progetti.creato} progetti creati` : '')
        + (c.progetti?.errore ? `, ${c.progetti.errore} con errore` : '') + '.' + (g.errore ? ' Errore: ' + g.errore : '');
    q('#tabellaStruttura').innerHTML = g.progetti.map((r) => `<tr>
      <td>${esc(r.nome)}</td>
      <td>${r.errore ? `<span class="errore-riga">${esc(r.errore)}</span>` : r.daCreare ? 'da creare' : r.creato ? 'creato' : 'già presente'}</td>
      <td class="num">${cella(r.cartelle)}</td><td class="num">${cella(r.workflow)}</td>
      <td class="num">${cella(r.gruppi)}</td>
      <td class="num">${cella(r.persone)}${r.senzaEmail ? `<br>${r.senzaEmail} senza email` : ''}</td>
      <td class="num">${cella(r.campi)}</td></tr>`).join('');
    q('#tabellaStrutturaBox').hidden = !g.progetti.length;
  }

  async function aggiorna() {
    clearTimeout(timer);
    try {
      const s = await chiedi('/api/struttura/stato');
      disegna(s);
      if (s.inCorso) timer = setTimeout(aggiorna, 3000);
    } catch (e) {
      msg.textContent = 'Stato non letto: ' + e.message;
    }
  }

  async function lancia(prova) {
    if (!prova && !confirm('Creare in SkyTower progetti, cartelle, workflow, ruoli, persone dei ruoli e campi che mancano? Nessun invito via email parte.')) return;
    msg.textContent = prova ? 'Prova partita…' : 'Copia partita…';
    try {
      disegna(await chiedi(prova ? '/api/struttura/prova' : '/api/struttura/avvia', 'POST'));
      timer = setTimeout(aggiorna, 1500);
    } catch (e) {
      msg.textContent = e.message;
    }
  }

  q('#provaStruttura').addEventListener('click', () => lancia(true));
  q('#avviaStruttura').addEventListener('click', () => lancia(false));
  aggiorna();
}
