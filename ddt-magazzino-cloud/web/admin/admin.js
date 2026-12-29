// "><(((º> sabusabu <º)))><"
// Pannello amministratore: account (l'amministratore concede le credenziali), commesse, registri.
// Nessun gestore inline: tutto con ascoltatori (la pagina ha una CSP che vieta il JavaScript inline).
'use strict';

(function () {
  const $ = (s, el) => (el || document).querySelector(s);
  const h = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  let io = null;
  let commesse = [];
  let account = [];

  async function api(url, opt) {
    const o = Object.assign({ credentials: 'include', headers: {} }, opt || {});
    if (o.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
    const r = await fetch(url, o);
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) { location.href = '/?dopo=' + encodeURIComponent('/admin' + (/^#[a-z]+$/.test(location.hash) ? location.hash : '')); throw new Error('Accesso richiesto'); }
    if (!r.ok) throw new Error(d.error || d.errore || `Errore ${r.status}`);
    return d;
  }
  function toast(msg, errore) {
    const el = document.createElement('div');
    el.className = 'toast' + (errore ? ' errore' : '');
    el.textContent = msg;
    $('#toast').appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }

  // Finestra di dialogo: html del corpo, poi leggi(corpo) → dati da salvare o null per restare aperta
  function finestra(titolo, corpoHtml, salva, testoOk) {
    const d = $('#finestra');
    $('#finestra-titolo').textContent = titolo;
    $('#finestra-corpo').innerHTML = corpoHtml;
    $('#finestra-ok').textContent = testoOk || 'Salva';
    $('#finestra-ok').hidden = !salva;
    $('#finestra-annulla').textContent = salva ? 'Annulla' : 'Chiudi';
    d.returnValue = '';
    d.showModal();
    $('#finestra-form').onsubmit = async (e) => {
      if (e.submitter && e.submitter.value !== 'ok') return;
      e.preventDefault();
      try { if (await salva($('#finestra-corpo'))) d.close(); } catch (err) { toast(err.message, true); }
    };
  }

  const spunteCommesse = (scelte, nome) => commesse.length
    ? commesse.map((c) => `<label><input type="checkbox" name="${nome}" value="${h(c.codice)}" ${scelte.includes(c.codice) ? 'checked' : ''}> <b>${h(c.codice)}</b> ${h(c.nome || '')}${c.stato !== 'attiva' ? ` <span class="badge ambra">${h(c.stato)}</span>` : ''}</label>`).join('')
    : '<span class="muto">Nessuna commessa nel registro: aggiungile nella scheda Commesse.</span>';
  const spuntate = (box, nome) => [...box.querySelectorAll(`input[name="${nome}"]:checked`)].map((x) => x.value);

  function mostraPassword(username, password) {
    finestra(`Credenziali di ${username}`, `<p>Comunica a voce o di persona:</p>
      <p>Nome utente <span class="password">${h(username)}</span></p>
      <p>Password temporanea <span class="password">${h(password)}</span></p>
      <p class="muto">La vedi solo adesso: il programma non la conserva. Al primo accesso la persona ne sceglie una sua.</p>`, null);
  }

  // ------------------------------------------------------------------ account
  async function caricaAccount() {
    account = (await api('/admin/api/users')).users;
    disegnaAccount();
  }
  function disegnaAccount() {
    const q = $('#cerca-account').value.trim().toLowerCase();
    const righe = account.filter((u) => !q || `${u.nome} ${u.username}`.toLowerCase().includes(q));
    $('#righe-account').innerHTML = righe.map((u) => {
      const sono = io && u.id === io.id;
      return `<tr class="${u.attivo ? '' : 'spento'}">
        <td><b>${h(u.nome)}</b><br><span class="muto">${h(u.username)}${u.email ? ` · ${h(u.email)}` : ''}</span>${u.creatoDa ? `<br><span class="muto">creato da ${h(u.creatoDa)}</span>` : ''}</td>
        <td>${u.ruolo === 'admin' ? '<span class="badge blu">Amministratore</span>' : 'Utente'}</td>
        <td>${u.attivo ? '<span class="badge verde">Attivo</span>' : '<span class="badge rosso">Disattivato</span>'}${u.deveCambiare ? '<br><span class="badge ambra">password da scegliere</span>' : ''}</td>
        <td>${u.ruolo === 'admin' ? '<span class="muto">tutte</span>' : u.commesse.length ? u.commesse.map((c) => `<span class="badge">${h(c)}</span>`).join('') : '<span class="muto">nessuna</span>'}${u.ruolo !== 'admin' && u.limitato ? '<br><span class="badge ambra" title="Nel Magazzino vede e usa solo le ubicazioni di queste commesse">Magazzino: solo i suoi cantieri</span>' : ''}</td>
        <td class="muto">${quando(u.ultimoAccesso)}</td>
        <td class="az">${sono ? '<span class="muto">sei tu</span>' : `
          <button class="btn sec piccolo" data-az="commesse" data-id="${u.id}">Commesse</button>
          <button class="btn sec piccolo" data-az="email" data-id="${u.id}">Email</button>
          ${u.ruolo !== 'admin' ? `<button class="btn sec piccolo" data-az="limitato" data-id="${u.id}" title="Nel Magazzino: solo le ubicazioni delle sue commesse, oppure tutto">${u.limitato ? 'Magazzino: tutto' : 'Solo i suoi cantieri'}</button>` : ''}
          <button class="btn sec piccolo" data-az="password" data-id="${u.id}">Password</button>
          <button class="btn sec piccolo" data-az="ruolo" data-id="${u.id}">${u.ruolo === 'admin' ? 'Rendi utente' : 'Rendi admin'}</button>
          <button class="btn sec piccolo" data-az="attivo" data-id="${u.id}">${u.attivo ? 'Disattiva' : 'Riattiva'}</button>
          <button class="btn rosso piccolo" data-az="elimina" data-id="${u.id}">Elimina</button>`}</td></tr>`;
    }).join('') || '<tr><td colspan="6" class="muto">Nessun account.</td></tr>';
  }

  $('#righe-account').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-az]');
    if (!b) return;
    const u = account.find((x) => x.id === b.dataset.id);
    if (!u) return;
    try {
      if (b.dataset.az === 'commesse') {
        finestra(`Commesse di ${u.nome}`, `<p class="muto">${u.ruolo === 'admin' ? 'È amministratore: vede comunque tutte le commesse.' : 'Le commesse in cui può lavorare (DDT e cantieri del magazzino).'}</p><div class="spunte">${spunteCommesse(u.commesse, 'c')}</div>`,
          async (box) => { await api(`/admin/api/users/${u.id}`, { method: 'PUT', body: { commesse: spuntate(box, 'c') } }); toast('Commesse aggiornate'); await caricaAccount(); return true; });
      } else if (b.dataset.az === 'limitato') {
        const nuovo = !u.limitato;
        if (nuovo && !confirm(`${u.nome}: nel Magazzino vedrà e userà solo le ubicazioni delle sue commesse (${u.commesse.join(', ') || 'nessuna'}): niente deposito, cantieri di altri, anagrafiche, importazioni e statistiche generali. Confermi?`)) return;
        await api(`/admin/api/users/${u.id}`, { method: 'PUT', body: { limitato: nuovo } });
        toast(nuovo ? 'Ora vede solo i suoi cantieri' : 'Ora vede tutto il magazzino'); await caricaAccount();
      } else if (b.dataset.az === 'email') {
        finestra(`Email di ${u.nome}`, `<label>Email<input name="email" type="email" maxlength="200" value="${h(u.email || '')}"></label>
          <p class="muto">Se chiede una nuova password con «Password dimenticata?», la confronti con questa e l’esito gli arriva qui (non all’indirizzo scritto nella richiesta). Vuota = nessuna email.</p>`,
          async (box) => { await api(`/admin/api/users/${u.id}`, { method: 'PUT', body: { email: box.querySelector('[name="email"]').value } }); toast('Email aggiornata'); await caricaAccount(); return true; });
      } else if (b.dataset.az === 'password') {
        finestra(`Nuova password per ${u.nome}`, `<label>Password (vuota = temporanea generata)<input name="pw" type="text" minlength="10" maxlength="200"></label>
          <p class="muto">Le sessioni aperte di ${h(u.username)} si chiudono e al prossimo accesso sceglierà una password sua.</p>`,
          async (box) => {
            const pw = box.querySelector('[name="pw"]').value.trim();
            const r = await api(`/admin/api/users/${u.id}/password`, { method: 'POST', body: { password: pw } });
            await caricaAccount();
            if (r.password) setTimeout(() => mostraPassword(u.username, r.password), 50); else toast('Password impostata');
            return true;
          }, 'Reimposta');
      } else if (b.dataset.az === 'ruolo') {
        const nuovo = u.ruolo === 'admin' ? 'utente' : 'admin';
        if (!confirm(nuovo === 'admin' ? `${u.nome} diventa amministratore: vedrà tutte le commesse e questo pannello. Confermi?` : `${u.nome} torna utente: vedrà solo le commesse abilitate. Confermi?`)) return;
        await api(`/admin/api/users/${u.id}`, { method: 'PUT', body: { ruolo: nuovo } });
        toast('Ruolo aggiornato'); await caricaAccount();
      } else if (b.dataset.az === 'attivo') {
        if (u.attivo && !confirm(`Disattivare ${u.nome}? Esce subito e non può più entrare; dati e storico restano.`)) return;
        await api(`/admin/api/users/${u.id}`, { method: 'PUT', body: { attivo: !u.attivo } });
        toast(u.attivo ? 'Account disattivato' : 'Account riattivato'); await caricaAccount();
      } else if (b.dataset.az === 'elimina') {
        if (!confirm(`Eliminare definitivamente l'account ${u.username}? I DDT e i movimenti fatti restano a suo nome. Se vuoi solo bloccarlo, usa Disattiva.`)) return;
        await api(`/admin/api/users/${u.id}`, { method: 'DELETE' });
        toast('Account eliminato'); await caricaAccount();
      }
    } catch (err) { toast(err.message, true); }
  });
  $('#cerca-account').addEventListener('input', disegnaAccount);

  $('#f-nuovo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const corpo = { nome: f.nome.value.trim(), email: f.email.value.trim(), username: f.username.value.trim(), ruolo: f.ruolo.value, password: f.password.value.trim(), commesse: spuntate(f, 'nc') };
    try {
      const r = await api('/admin/api/users', { method: 'POST', body: corpo });
      f.reset();
      $('#esito-nuovo').innerHTML = `<div class="avviso">Account <b>${h(r.user.username)}</b> creato.${r.password ? '' : ' Comunica la password che hai scelto: al primo accesso la cambierà.'}</div>`;
      if (r.password) mostraPassword(r.user.username, r.password);
      await caricaAccount();
    } catch (err) { $('#esito-nuovo').innerHTML = `<div class="avviso errore">${h(err.message)}</div>`; }
  });

  // ------------------------------------------------------------------ richieste di account (16/11/2026)
  let richieste = [];
  function badgeRichieste(n) {
    const b = $('#n-richieste');
    b.textContent = n;
    b.hidden = !n;
  }
  const TIPO = (x) => (x.tipo === 'password' ? '<span class="badge ambra">Password dimenticata</span>' : '<span class="badge blu">Nuovo account</span>');
  /** Password dimenticata: i dati registrati sull'account accanto a quelli scritti da chi chiede, differenze in rosso. */
  function confronto(x) {
    const a = x.account;
    if (!a) return '<span class="badge rosso">L’account non esiste più</span>';
    const diverso = (v, w) => String(v || '').trim().toLowerCase() !== String(w || '').trim().toLowerCase();
    const avvisi = [
      a.ruolo === 'admin' ? 'È un AMMINISTRATORE' : '',
      !a.attivo ? 'Account disattivato' : '',
      a.email && diverso(a.email, x.email) ? 'L’email non è quella registrata' : '',
      diverso(a.nome, x.nome) ? 'Il nome non è quello registrato' : '',
    ].filter(Boolean);
    return `<span class="muto">Sull’account:</span> <b>${h(a.nome)}</b>${a.email ? ` · ${h(a.email)}` : ' · <span class="muto">nessuna email registrata</span>'}<br>
      <span class="muto">Nella richiesta:</span> <b>${h(x.nome)}</b> · ${h(x.email)}${avvisi.length ? `<br>${avvisi.map((v) => `<span class="badge rosso">${h(v)}</span>`).join(' ')}` : ''}`;
  }
  async function caricaRichieste() {
    const r = await api('/admin/api/richieste');
    richieste = r.inAttesa;
    badgeRichieste(richieste.length);
    $('#nota-posta').textContent = (r.postaAttiva
      ? 'Ogni nuova richiesta ti arriva anche per email. '
      : 'Email non configurate (RESEND_API_KEY e ADMIN_EMAIL su Vercel): le richieste arrivano solo qui. ')
      + 'Nuovo account: approvando scegli le commesse e la persona entra con la password che ha scelto. Password dimenticata: prima di approvare verifica che sia davvero il titolare (per esempio per telefono).';
    $('#righe-richieste').innerHTML = richieste.map((x) => `<tr>
      <td class="muto" style="white-space:nowrap">${quando(x.creatoIl)}</td>
      <td>${TIPO(x)}</td>
      <td>${x.tipo === 'password' ? confronto(x) : `<b>${h(x.nome)}</b><br><span class="muto">${h(x.email)}</span>${x.accountEsistente ? '<br><span class="badge rosso">Esiste già un account con questo nome utente</span>' : ''}`}</td>
      <td>${h(x.username)}</td>
      <td>${h(x.nota || '')}</td>
      <td class="muto">${h(x.ip || '')}</td>
      <td class="az"><button class="btn piccolo" data-richiesta="approva" data-id="${h(x.id)}">Approva</button>
        <button class="btn rosso piccolo" data-richiesta="rifiuta" data-id="${h(x.id)}">Rifiuta</button></td></tr>`).join('')
      || '<tr><td colspan="7" class="muto">Nessuna richiesta in attesa.</td></tr>';
    $('#righe-decise').innerHTML = r.decise.map((x) => `<tr>
      <td class="muto" style="white-space:nowrap">${quando(x.decisoIl)}</td>
      <td>${TIPO(x)}</td>
      <td>${h(x.nome)} <span class="muto">${h(x.email)}</span></td>
      <td>${h(x.username)}</td>
      <td>${x.stato === 'approvata' ? '<span class="badge verde">Approvata</span>' : `<span class="badge rosso">Rifiutata</span>${x.motivo ? ` <span class="muto">${h(x.motivo)}</span>` : ''}`}</td>
      <td>${h(x.decisoDa || '')}</td></tr>`).join('')
      || '<tr><td colspan="6" class="muto">Ancora nessuna.</td></tr>';
  }
  $('#righe-richieste').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-richiesta]');
    if (!b) return;
    const x = richieste.find((r) => r.id === b.dataset.id);
    if (!x) return;
    const pw = x.tipo === 'password';
    const esito = (r, cosa) => toast(r.avvisato
      ? `${cosa}: ${pw ? 'avviso inviato all’email registrata sull’account' : `${x.nome} è stato avvisato per email`}`
      : `${cosa}. Avvisa tu ${x.nome}: l’email automatica alla persona non è partita`);
    try {
      if (b.dataset.richiesta === 'approva' && pw) {
        finestra(`Nuova password per ${x.username}`, `<div class="avviso">${confronto(x)}</div>
          ${x.nota ? `<p class="muto">Messaggio: ${h(x.nota)}</p>` : ''}
          <p>La password dell’account diventa quella scelta nella richiesta; le sessioni aperte si chiudono e il blocco dei tentativi si toglie.</p>
          <p><b>Chi approvi entra nel suo account.</b> Verifica prima che sia davvero il titolare, per esempio con una telefonata.</p>
          <label class="spunta"><input type="checkbox" name="verificato"> Ho verificato che la richiesta è del titolare dell’account</label>`,
          async (box) => {
            if (!box.querySelector('[name="verificato"]').checked) { toast('Prima conferma di aver verificato che è il titolare', true); return false; }
            const r = await api(`/admin/api/richieste/${x.id}/approva`, { method: 'POST', body: {} });
            esito(r, 'Password cambiata');
            await caricaRichieste();
            return true;
          }, 'Cambia la password');
      } else if (b.dataset.richiesta === 'approva') {
        if (!commesse.length) await caricaCommesse();
        finestra(`Approva ${x.nome}`, `${x.accountEsistente ? `<div class="avviso errore">Esiste già un account <b>${h(x.username)}</b>: approvare non è possibile. Se è la stessa persona, dille di usare «Password dimenticata»; altrimenti rifiuta chiedendo un altro nome utente.</div>` : ''}<p>Nome utente <b>${h(x.username)}</b> · ${h(x.email)}</p>
          ${x.nota ? `<p class="muto">Nota: ${h(x.nota)}</p>` : ''}
          <p class="muto">Scegli le commesse in cui può lavorare. Entra subito con la password che ha scelto; il ruolo è Utente (puoi renderlo amministratore dopo, dalla scheda Account).</p>
          <div class="spunte">${spunteCommesse([], 'rc')}</div>`,
          async (box) => {
            const r = await api(`/admin/api/richieste/${x.id}/approva`, { method: 'POST', body: { commesse: spuntate(box, 'rc') } });
            esito(r, 'Account creato');
            await caricaRichieste();
            return true;
          }, 'Approva');
      } else {
        finestra(pw ? `Rifiuta la nuova password per ${x.username}` : `Rifiuta la richiesta di ${x.nome}`,
          `${pw ? '<p class="muto">La password dell’account resta quella di prima.</p>' : ''}<label>Motivo <span class="muto">(facoltativo, lo legge ${pw ? 'il titolare dell’account' : 'la persona'} se l’email parte)</span><input name="motivo" maxlength="300"></label>`,
          async (box) => {
            const r = await api(`/admin/api/richieste/${x.id}/rifiuta`, { method: 'POST', body: { motivo: box.querySelector('[name="motivo"]').value } });
            esito(r, 'Richiesta rifiutata');
            await caricaRichieste();
            return true;
          }, 'Rifiuta');
      }
    } catch (err) { toast(err.message, true); }
  });

  // ------------------------------------------------------------------ commesse
  async function caricaCommesse() {
    commesse = (await api('/admin/api/commesse')).commesse;
    $('#nuovo-commesse').innerHTML = spunteCommesse([], 'nc');
    const stati = { attiva: 'verde', sospesa: 'ambra', chiusa: '' };
    $('#righe-commesse').innerHTML = commesse.map((c) => `<tr class="${c.stato === 'chiusa' ? 'spento' : ''}">
      <td><b>${h(c.codice)}</b></td><td>${h(c.nome)}${c.indirizzo ? `<br><span class="muto">${h(c.indirizzo)}</span>` : ''}</td><td>${h(c.cliente || '')}</td>
      <td><span class="badge ${stati[c.stato] || ''}">${h(c.stato)}</span></td><td class="num">${c.ddt}</td><td class="num">${c.account}</td>
      <td class="az"><button class="btn sec piccolo" data-mod="${h(c.codice)}">Modifica</button> <button class="btn rosso piccolo" data-del="${h(c.codice)}">Elimina</button></td></tr>`).join('')
      || '<tr><td colspan="7" class="muto">Nessuna commessa: aggiungi la prima qui sopra.</td></tr>';
  }
  $('#f-commessa').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/admin/api/commesse', { method: 'POST', body: { codice: f.codice.value, nome: f.nome.value, cliente: f.cliente.value, indirizzo: f.indirizzo.value } });
      f.reset(); toast('Commessa aggiunta'); await caricaCommesse();
    } catch (err) { toast(err.message, true); }
  });
  $('#righe-commesse').addEventListener('click', async (e) => {
    const mod = e.target.closest('[data-mod]');
    const del = e.target.closest('[data-del]');
    try {
      if (mod) {
        const c = commesse.find((x) => x.codice === mod.dataset.mod);
        finestra(`Commessa ${c.codice}`, `<div class="griglia">
          <label class="pieno">Nome<input name="nome" value="${h(c.nome)}" maxlength="200"></label>
          <label>Cliente<input name="cliente" value="${h(c.cliente || '')}" maxlength="200"></label>
          <label>Stato<select name="stato">${['attiva', 'sospesa', 'chiusa'].map((s) => `<option ${s === c.stato ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label class="pieno">Indirizzo<input name="indirizzo" value="${h(c.indirizzo || '')}" maxlength="300"></label>
          <label class="pieno">Note<input name="note" value="${h(c.note || '')}" maxlength="500"></label></div>
          <p class="muto">Una commessa chiusa resta nell'archivio ma gli utenti non la scelgono più.</p>`,
          async (box) => {
            const v = (n) => box.querySelector(`[name="${n}"]`).value;
            await api(`/admin/api/commesse/${encodeURIComponent(c.codice)}`, { method: 'PUT', body: { nome: v('nome'), cliente: v('cliente'), stato: v('stato'), indirizzo: v('indirizzo'), note: v('note') } });
            toast('Commessa aggiornata'); await caricaCommesse(); return true;
          });
      } else if (del) {
        if (!confirm(`Eliminare la commessa ${del.dataset.del}? Si può solo se non ha ancora DDT né cantieri.`)) return;
        await api(`/admin/api/commesse/${encodeURIComponent(del.dataset.del)}`, { method: 'DELETE' });
        toast('Commessa eliminata'); await caricaCommesse();
      }
    } catch (err) { toast(err.message, true); }
  });

  // ------------------------------------------------------------------ registri
  const NOMI_AZIONI = { login: 'Accesso', logout: 'Uscita', login_fallito: 'Password sbagliata', login_bloccato: 'Accesso bloccato', login_disattivato: 'Accesso di un account disattivato',
    password_cambiata: 'Password cambiata', password_reimpostata: 'Password reimpostata', account_creato: 'Account creato', account_modificato: 'Account modificato',
    account_eliminato: 'Account eliminato', richiesta_account: 'Richiesta di account', richiesta_approvata: 'Richiesta approvata', richiesta_rifiutata: 'Richiesta rifiutata', richiesta_password: 'Richiesta di nuova password', password_da_richiesta: 'Password cambiata su richiesta', richiesta_password_rifiutata: 'Richiesta di password rifiutata', commessa_creata: 'Commessa creata', commessa_modificata: 'Commessa modificata', commessa_eliminata: 'Commessa eliminata',
    commessa_scelta: 'Commessa scelta', ddt_salvato: 'DDT salvato', ddt_convalidato: 'Excel convalidato', prompt_salvato: 'Prompt salvato',
    movimento: 'Movimento', scansione: 'Scansione', crea: 'Creazione', modifica: 'Modifica', elimina: 'Eliminazione', disattiva: 'Disattivazione',
    sposta: 'Spostamento mezzo', importazione: 'Importazione', foto: 'Foto', elimina_foto: 'Foto eliminata', elimina_movimento: 'Movimento eliminato' };
  let registro = [];
  async function caricaRegistro() {
    const p = $('#f-programma').value;
    registro = (await api('/admin/api/logs' + (p ? `?programma=${encodeURIComponent(p)}` : ''))).events;
    $('#righe-registro').innerHTML = registro.map((e) => `<tr><td class="muto" style="white-space:nowrap">${quando(e.ts)}</td><td>${h(e.username || '')}</td><td>${h(e.programma)}</td>
      <td>${h(NOMI_AZIONI[e.type] || e.type)}</td><td>${h(e.commessaId || '')}</td><td>${h(e.dettaglio || '')}</td><td class="muto">${h(e.ip || '')}</td></tr>`).join('')
      || '<tr><td colspan="7" class="muto">Niente da mostrare.</td></tr>';
  }
  $('#f-programma').addEventListener('change', () => caricaRegistro().catch((e) => toast(e.message, true)));
  $('#csv-registro').addEventListener('click', () => {
    const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const csv = ['Quando;Chi;Programma;Azione;Commessa;Dettaglio;IP', ...registro.map((e) => [quando(e.ts), e.username, e.programma, NOMI_AZIONI[e.type] || e.type, e.commessaId, e.dettaglio, e.ip].map(q).join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `registro-attivita_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  });
  async function caricaConvalide() {
    const v = (await api('/admin/api/ddt-validations')).validations;
    $('#righe-convalide').innerHTML = v.map((x) => `<tr><td class="muto">${quando(x.timestamp)}</td><td>${h(x.username)}</td><td>${h(x.commessaId)}</td><td>${h(x.fileName)}</td>
      <td>${x.validated ? '<span class="badge verde">Convalidato</span>' : '<span class="badge ambra">Da controllare</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="muto">Nessun Excel scaricato ancora.</td></tr>';
  }
  async function caricaAccessi() {
    const a = (await api('/admin/api/active-accounts?days=30')).accounts;
    $('#righe-accessi').innerHTML = a.map((x) => `<tr><td><b>${h(x.nome)}</b> <span class="muto">${h(x.username)}</span></td><td>${x.ruolo === 'admin' ? 'Amministratore' : 'Utente'}</td><td>${quando(x.lastLogin)}</td></tr>`).join('')
      || '<tr><td colspan="3" class="muto">Nessun accesso negli ultimi 30 giorni.</td></tr>';
  }

  // ------------------------------------------------------------------ schede e avvio
  const CARICA = { account: async () => { await caricaCommesse(); await caricaAccount(); }, richieste: async () => { await caricaCommesse(); await caricaRichieste(); }, commesse: caricaCommesse, registro: caricaRegistro, convalide: caricaConvalide, accessi: caricaAccessi };
  function apriScheda(nome) {
    const b = document.querySelector(`.schede [data-scheda="${nome}"]`);
    if (!b) return Promise.resolve();
    document.querySelectorAll('.schede button').forEach((x) => x.classList.toggle('attiva', x === b));
    document.querySelectorAll('.scheda').forEach((s) => { s.hidden = s.id !== `s-${nome}`; });
    return CARICA[nome]();
  }
  document.querySelector('.schede').addEventListener('click', (e) => {
    const b = e.target.closest('[data-scheda]');
    if (!b) return;
    history.replaceState(null, '', b.dataset.scheda === 'account' ? location.pathname : `#${b.dataset.scheda}`);
    apriScheda(b.dataset.scheda).catch((err) => toast(err.message, true));
  });
  $('#esci').addEventListener('click', async () => {
    await fetch('/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    location.href = '/';
  });

  (async () => {
    try {
      const me = await api('/auth/me');
      if (!me.isAdmin) { document.querySelector('main').innerHTML = '<div class="card"><h2>Riservato agli amministratori</h2><p><a href="/">Torna al Lettore DDT</a></p></div>'; return; }
      const utenti = (await api('/admin/api/users')).users;
      io = utenti.find((u) => u.username === me.username) || null;
      $('#io').textContent = `${me.displayName} · amministratore`;
      const scheda = location.hash.slice(1);
      await apriScheda(CARICA[scheda] ? scheda : 'account');
      // quante richieste aspettano: il numero accanto alla scheda, anche se si apre su Account
      if (scheda !== 'richieste') api('/admin/api/richieste').then((r) => badgeRichieste(r.inAttesa.length)).catch(() => {});
    } catch (err) { toast(err.message, true); }
  })();
})();
