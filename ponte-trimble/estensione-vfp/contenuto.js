// Estensione "Ponte Trimble per Viewpoint For Projects" — script che gira dentro le
// pagine di VFP e aggiunge un pulsante accanto a ogni documento dell'elenco.
//
// Come riconosce un documento: un link il cui indirizzo contiene l'id del documento
// (di default .../Document/<Qualcosa>/<id>, come https://uk.4projects.com/Document/Detail/<id>).
// La pagina di VFP non e' nostra e puo' cambiare: per questo selettore e modello
// dell'indirizzo sono impostazioni (pagina delle opzioni), non costanti nel codice.
//
// Lo script non manda niente a nessuno: al clic apre una nuova scheda sull'app scelta,
// passandole nell'indirizzo id, nome e link del documento.
(() => {
  const PREDEFINITE = {
    nomeApp: 'Ponte Trimble',
    // Segnaposto: {id} {nome} {url} = il documento; {pagina} = la pagina di VFP aperta.
    modello: 'http://localhost:3011/?vfp_id={id}&vfp_nome={nome}&vfp_url={url}',
    selettoreLink: 'a[href*="/Document/" i]',
    flottante: true,
  };
  const SEGNATO = 'data-cosedil-ponte';
  const inCima = window.top === window;

  let impostazioni = { ...PREDEFINITE };
  let riconosciuti = 0;
  let flottante = null;

  /** Id del documento dall'indirizzo del link; '' se il link non porta a un documento. */
  function idDaLink(href) {
    try {
      const u = new URL(href, location.href);
      const nelPercorso = /\/document\/[a-z]+\/([^/?#]+)/i.exec(u.pathname);
      return (nelPercorso && decodeURIComponent(nelPercorso[1])) ||
        u.searchParams.get('documentId') || u.searchParams.get('DocumentId') || '';
    } catch {
      return '';
    }
  }

  /** Indirizzo dell'app con i segnaposto riempiti; null se non e' un http(s) valido. */
  function indirizzo(dati) {
    const pieno = impostazioni.modello.replace(/\{(id|nome|url|pagina)\}/g, (_, chiave) => encodeURIComponent(dati[chiave] || ''));
    try {
      const u = new URL(pieno);
      return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
    } catch {
      return null;
    }
  }

  function apri(dati) {
    const meta = indirizzo({ ...dati, pagina: location.href });
    if (meta) window.open(meta, '_blank', 'noopener');
    else alert('Ponte Trimble: l\'indirizzo dell\'app nelle opzioni dell\'estensione non è valido.');
  }

  function pulsante(dati) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cosedil-ponte-btn';
    b.textContent = '↗ ' + impostazioni.nomeApp;
    b.title = 'Apri "' + (dati.nome || dati.id) + '" in ' + impostazioni.nomeApp;
    // La riga di VFP ha i suoi clic (selezione, apertura): il nostro non deve arrivarci.
    b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); apri(dati); });
    return b;
  }

  /** Un pulsante per riga: il primo link-documento della riga, gli altri si saltano. */
  function passa() {
    let link;
    try {
      link = document.querySelectorAll(impostazioni.selettoreLink);
    } catch {
      return;                               // selettore scritto male nelle opzioni
    }
    for (const a of link) {
      const riga = a.closest('tr, [role="row"], li') || a.parentElement;
      if (!riga || riga.hasAttribute(SEGNATO)) continue;
      const id = idDaLink(a.href);
      if (!id) continue;
      riga.setAttribute(SEGNATO, '1');
      const nome = (a.textContent || a.title || '').trim().replace(/\s+/g, ' ').slice(0, 200);
      a.insertAdjacentElement('afterend', pulsante({ id, nome, url: a.href }));
      riconosciuti++;
    }
    aggiornaFlottante();
  }

  // Pulsante fisso in basso a destra (solo nella pagina principale, non nei riquadri):
  // porta all'app anche dove l'elenco non viene riconosciuto, e nel suggerimento dice
  // quanti documenti ha trovato — e' il primo posto dove guardare se i pulsanti mancano.
  function aggiornaFlottante() {
    if (!inCima || !impostazioni.flottante) { flottante?.remove(); flottante = null; return; }
    if (!flottante) {
      flottante = document.createElement('button');
      flottante.type = 'button';
      flottante.className = 'cosedil-ponte-flottante';
      flottante.addEventListener('click', () => apri({}));
      document.body.append(flottante);
    }
    // Solo se cambia: riscrivere il testo e' una modifica della pagina, che risveglia
    // l'osservatore qui sotto, che richiama questa funzione... ogni 300 ms, per sempre.
    const testo = '↗ ' + impostazioni.nomeApp;
    if (flottante.textContent !== testo) flottante.textContent = testo;
    flottante.title = riconosciuti
      ? 'Documenti riconosciuti in questa pagina: ' + riconosciuti
      : 'Nessun documento riconosciuto in questa pagina: apre ' + impostazioni.nomeApp + ' senza un documento';
  }

  function togliTutto() {
    document.querySelectorAll('.cosedil-ponte-btn').forEach((b) => b.remove());
    document.querySelectorAll('[' + SEGNATO + ']').forEach((r) => r.removeAttribute(SEGNATO));
    riconosciuti = 0;
  }

  // VFP carica e ridisegna l'elenco senza cambiare pagina: si ripassa a ogni modifica,
  // ma al massimo una volta ogni 300 ms.
  let inAttesa = null;
  const osservatore = new MutationObserver(() => {
    if (inAttesa) return;
    inAttesa = setTimeout(() => { inAttesa = null; passa(); }, 300);
  });

  chrome.storage.sync.get(PREDEFINITE, (salvate) => {
    impostazioni = { ...PREDEFINITE, ...salvate };
    passa();
    osservatore.observe(document.documentElement, { childList: true, subtree: true });
  });

  // Opzioni cambiate: si ridisegna senza ricaricare la pagina di VFP.
  chrome.storage.onChanged.addListener((modifiche, area) => {
    if (area !== 'sync') return;
    for (const [chiave, { newValue }] of Object.entries(modifiche)) {
      if (chiave in PREDEFINITE) impostazioni[chiave] = newValue ?? PREDEFINITE[chiave];
    }
    togliTutto();
    passa();
  });
})();
