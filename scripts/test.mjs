// npm test: Vitest dalla cartella del progetto con la lettera del disco maiuscola.
// Su Windows, lanciato da "c:\..." (minuscolo, come fa spesso il terminale di VS Code), Vitest 4 carica i
// suoi moduli due volte e ogni file fallisce con "Vitest failed to find the runner".
//
// Un solo nuovo tentativo, e solo per il crash del motore (20/11/2026): su Windows con Node 24 il processo
// di un file di test ogni tanto muore dentro PGlite (WebAssembly, "V8_Fatal" / "Worker exited
// unexpectedly") senza che nessun test sia fallito. Un test che fallisce davvero non si ripete mai.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const vitest = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const CRASH = /Worker exited unexpectedly|V8_Fatal|Fatal error in|Fatal JavaScript/;
const FALLITO = /\bFAIL\b|AssertionError|\d+ failed/;

function giro() {
  const r = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r.stdout || '');
  process.stderr.write(r.stderr || '');
  const testo = `${r.stdout}\n${r.stderr}`;
  return { status: r.status ?? 1, crash: CRASH.test(testo), fallito: FALLITO.test(testo.replace(/Worker exited unexpectedly[\s\S]*/, '')) };
}

let esito = giro();
if (esito.status !== 0 && esito.crash && !esito.fallito) {
  console.log('\n[test] crash del motore (non un test fallito): un nuovo tentativo\n');
  esito = giro();
}
process.exit(esito.status);
