// Foglio etichette: il tasto Stampa (niente onclick inline: la CSP lo vieterebbe).
document.getElementById('stampa').addEventListener('click', () => window.print());
