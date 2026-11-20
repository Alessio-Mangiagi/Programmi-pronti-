/**
 * La regola di vercel.json che manda le richieste al programma (api/index) invece che ai file statici.
 * Su Vercel i percorsi esclusi non arrivano mai a Express: se la regola esclude per sbaglio una rotta
 * del programma, online risponde 404 mentre in locale funziona (è successo con /guscio/stato).
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { _azzeraDb, db } from '../server/db/index';

const vercel = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
const regola = vercel.rewrites.find((r: { destination: string }) => r.destination === '/api/index');
const alProgramma = new RegExp(`^${regola.source}$`);

/** Le rotte dichiarate nei file del server (router.get('/...'), anche in elenco ['/', '/index.html']). */
function rotteDichiarate(): string[] {
  const file: Array<[string, string]> = [
    ['server/rotte/accesso.ts', ''],
    ['server/rotte/admin.ts', ''],
    ['server/rotte/ddt.ts', ''],
    ['server/magazzino/rotte.ts', '/magazzino'],
    ['server/magazzino/scadenze.ts', '/magazzino'],
    ['server/magazzino/rapporti.ts', '/magazzino'],
    ['server/app.ts', ''],
  ];
  const out = new Set<string>();
  for (const [f, prefisso] of file) {
    const testo = fs.readFileSync(path.resolve(f), 'utf8');
    for (const m of testo.matchAll(/(?:router|app)\.(?:get|post|put|patch|delete)\(\s*(\[[^\]]*\]|'[^']*')/g)) {
      for (const p of m[1].matchAll(/'([^']*)'/g)) {
        out.add((prefisso + p[1]).replace(/:[a-z_]+/gi, 'x'));
      }
    }
  }
  return [...out];
}

describe('vercel.json', () => {
  it('ogni rotta del programma arriva alla funzione (nessuna esclusa per sbaglio)', () => {
    const rotte = rotteDichiarate();
    expect(rotte.length).toBeGreaterThan(60);
    expect(rotte).toEqual(expect.arrayContaining(['/guscio/stato', '/guscio/commessa', '/magazzino/api/prelievi']));
    expect(rotte.filter((p) => !alProgramma.test(p))).toEqual([]);
  });

  it('i file statici li serve Vercel direttamente', () => {
    for (const f of ['/guscio/barra.js', '/assets/index-abc.js', '/lib/xlsx.full.min.js', '/css/app.css', '/admin.css', '/admin.js', '/favicon.ico', '/magazzino/static/js/app.js', '/static/lib/webfonts/fa.woff2']) {
      expect(alProgramma.test(f), f).toBe(false);
    }
  });
});

describe('i test non toccano il database vero', () => {
  it('con DATABASE_URL impostata, sotto i test il database si rifiuta di collegarsi', async () => {
    await _azzeraDb();
    process.env.DATABASE_URL = 'postgres://utente:segreto@finto.neon.tech/db';
    try {
      await expect(db()).rejects.toThrow(/non toccare il database vero/);
    } finally {
      process.env.DATABASE_URL = '';
      await _azzeraDb();
    }
  });
});
