// npm test: Vitest dalla cartella del progetto con la lettera del disco maiuscola.
// Su Windows, lanciato da "c:\..." (minuscolo, come fa spesso il terminale di VS Code), Vitest 4 carica i
// suoi moduli due volte e ogni file fallisce con "Vitest failed to find the runner".
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const vitest = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(r.status ?? 1);
