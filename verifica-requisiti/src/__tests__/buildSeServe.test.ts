// "><(((º> sabusabu <º)))><"
/**
 * Prove di scripts/build-se-serve.js: il server parte da dist/, quindi dist/ deve essere ricostruito ogni volta che
 * non corrisponde ai sorgenti (prima bastava che dist\server.js esistesse, e una correzione restava in src/).
 * Qui la build è finta (copia i .ts in .js) e tutto avviene in una cartella temporanea.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

// script CommonJS fuori da src/ (lo usano avvia.bat e `npm start`): si carica con require, senza tipi
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { assicuraBuild, motivoBuild, FILE_IMPRONTA } = require('../../scripts/build-se-serve.js');

let radice: string;
let build: number;

/** Build finta: per ogni src/x.ts scrive dist/x.js con lo stesso contenuto. */
function costruisci(dir: string): boolean {
  build += 1;
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  for (const nome of fs.readdirSync(path.join(dir, 'src'))) {
    fs.copyFileSync(path.join(dir, 'src', nome), path.join(dir, 'dist', nome.replace(/\.ts$/, '.js')));
  }
  return true;
}

beforeEach(() => {
  radice = fs.mkdtempSync(path.join(os.tmpdir(), 'vr-build-'));
  build = 0;
  fs.mkdirSync(path.join(radice, 'src'));
  fs.writeFileSync(path.join(radice, 'src', 'server.ts'), 'avvio();\n');
  fs.writeFileSync(path.join(radice, 'src', 'rotte.ts'), 'rotte();\n');
  fs.writeFileSync(path.join(radice, 'tsconfig.json'), '{}');
  fs.writeFileSync(path.join(radice, 'package.json'), '{"name":"prova"}');
});

afterEach(() => {
  fs.rmSync(radice, { recursive: true, force: true });
});

describe('build-se-serve', () => {
  it('costruisce se dist manca, poi non ricostruisce finché nulla cambia', () => {
    expect(motivoBuild(radice)).toBe('dist mancante');
    expect(assicuraBuild(radice, costruisci)).toMatchObject({ ok: true, costruito: true });
    expect(assicuraBuild(radice, costruisci)).toEqual({ ok: true, costruito: false, motivo: '' });
    expect(build).toBe(1);
  });

  it('un dist già presente ma senza impronta non è fidato (il caso di chi aggiorna da una versione vecchia)', () => {
    costruisci(radice);
    build = 0;
    expect(motivoBuild(radice)).toMatch(/senza impronta/);
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    expect(build).toBe(1);
  });

  it('ricostruisce quando cambia un sorgente, anche se dist/server.js è più recente', () => {
    assicuraBuild(radice, costruisci);
    fs.writeFileSync(path.join(radice, 'src', 'rotte.ts'), 'rotte(); soloEditor();\n');
    const domani = new Date(Date.now() + 86_400_000);
    fs.utimesSync(path.join(radice, 'dist', 'server.js'), domani, domani);
    expect(motivoBuild(radice)).toMatch(/sorgenti sono cambiati/);
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    expect(fs.readFileSync(path.join(radice, 'dist', 'rotte.js'), 'utf8')).toContain('soloEditor');
    expect(motivoBuild(radice)).toBe('');
  });

  it('ricostruisce per un file nuovo, per tsconfig.json e per package.json', () => {
    assicuraBuild(radice, costruisci);
    fs.writeFileSync(path.join(radice, 'src', 'nuovo.ts'), 'x();\n');
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    fs.writeFileSync(path.join(radice, 'tsconfig.json'), '{"strict":true}');
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    fs.writeFileSync(path.join(radice, 'package.json'), '{"name":"prova","version":"2"}');
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    expect(build).toBe(4);
  });

  it('ricostruisce se dist è stato toccato o copiato a metà dopo la build', () => {
    assicuraBuild(radice, costruisci);
    fs.writeFileSync(path.join(radice, 'dist', 'rotte.js'), 'rotte(); // copia vecchia\n');
    expect(motivoBuild(radice)).toMatch(/incompleto o modificato/);
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    fs.rmSync(path.join(radice, 'dist', 'rotte.js'));
    expect(assicuraBuild(radice, costruisci).costruito).toBe(true);
    expect(build).toBe(3);
  });

  it('i soli fine riga diversi (git su un altro PC) non contano come modifica', () => {
    assicuraBuild(radice, costruisci);
    fs.writeFileSync(path.join(radice, 'src', 'rotte.ts'), 'rotte();\r\n');
    expect(motivoBuild(radice)).toBe('');
  });

  it('se la build fallisce non lascia un\'impronta: al prossimo avvio riprova, e intanto dice di non partire', () => {
    assicuraBuild(radice, costruisci);
    fs.writeFileSync(path.join(radice, 'src', 'rotte.ts'), 'errore di sintassi\n');
    expect(assicuraBuild(radice, () => false)).toMatchObject({ ok: false, costruito: false });
    expect(fs.existsSync(path.join(radice, 'dist', FILE_IMPRONTA))).toBe(false);
    expect(motivoBuild(radice)).not.toBe('');
  });
});
