// Bottoni "Vai a" verso le altre app, nella barra delle pagine. Comune alle due pagine.
// L'elenco lo decide il server (/api/collegamenti, da .env): qui si disegna e basta.
// Si aprono in una nuova scheda: chi ha un elenco di form davanti non lo perde.
(async () => {
  const contenitore = document.querySelector('#collegamenti');
  if (!contenitore) return;
  try {
    const res = await fetch('/api/collegamenti');
    if (!res.ok) return;
    const { collegamenti = [] } = await res.json();
    if (!collegamenti.length) return;

    const etichetta = document.createElement('span');
    etichetta.className = 'sottile';
    etichetta.textContent = 'Vai a';
    contenitore.append(etichetta);

    for (const voce of collegamenti) {
      const link = document.createElement('a');
      link.className = 'vai-a';
      link.href = voce.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = voce.nome + ' ↗';
      link.title = 'Apri ' + voce.nome + ' in una nuova scheda';
      contenitore.append(link);
    }
    contenitore.hidden = false;
  } catch {
    // Senza elenco la pagina funziona lo stesso: i bottoni semplicemente non compaiono.
  }
})();
