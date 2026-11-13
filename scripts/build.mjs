// Build per Vercel (e per l'avvio in locale): tutto ciò che il browser scarica finisce in public/.
//   public/                 interfaccia del Lettore DDT (Vite) + guscio/, lib/, css/ della suite
//   public/admin.html       pannello amministratore (account e commesse)
//   public/magazzino/static pagina del Magazzino (file così come sono, senza build)
// La pagina /magazzino/ e /magazzino/config.js le serve la funzione (dipendono da chi è entrato).
import { cpSync, existsSync, mkdirSync, rmSync } from 'fs';
import { execSync } from 'child_process';

const PUB = 'public';
rmSync(PUB, { recursive: true, force: true });
mkdirSync(PUB, { recursive: true });

execSync('npx vite build --config web/ddt/vite.config.mjs', { stdio: 'inherit' });

// file della suite caricati dalla pagina fuori dal bundle (script e fogli di stile classici)
for (const d of ['lib', 'guscio', 'css']) cpSync(`web/ddt/${d}`, `${PUB}/${d}`, { recursive: true });
// fa.min.css (icone) cerca i font in /static/lib/webfonts, come nella suite
cpSync('web/ddt/lib/webfonts', `${PUB}/static/lib/webfonts`, { recursive: true });
for (const f of ['js/loading.js', 'js/enhancements.js', 'js/keepalive.js', 'favicon.ico', 'cosedil.svg', 'cosedil-favicon.png']) {
  if (existsSync(`web/ddt/${f}`)) cpSync(`web/ddt/${f}`, `${PUB}/${f}`);
}
cpSync('web/admin', PUB, { recursive: true });
mkdirSync(`${PUB}/magazzino`, { recursive: true });
cpSync('web/magazzino/static', `${PUB}/magazzino/static`, { recursive: true });
cpSync('web/magazzino/index.html', `${PUB}/magazzino/index.html`);
console.log('build: public/ pronta');
