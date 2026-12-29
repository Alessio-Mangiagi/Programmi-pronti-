// Test con il database PGlite in memoria (DB_MEMORIA=1): ogni file di test ha il suo database pulito.
// Un file per volta: PGlite occupa memoria e i test girano comunque in pochi secondi.
import { defineConfig } from 'vitest/config';

// Su Windows si lancia con `npm test` (scripts/test.mjs): da "c:\..." minuscolo Vitest 4 non parte.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Un processo per file: ogni file apre il suo PGlite (Postgres in WebAssembly) e la memoria si libera
    // del tutto alla fine. Con "threads" la memoria WebAssembly si accumulava fra i file e V8 andava in
    // errore fatale a intermittenza (20/11/2026, dal settimo file di test).
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      // Nella build di Vercel (dove girano i test prima di pubblicare) ci sono le variabili di produzione:
      // si spengono qui, così i test non toccano Neon, non mandano email vere e non si credono online.
      DATABASE_URL: '',
      POSTGRES_URL: '',
      RESEND_API_KEY: '',
      ADMIN_EMAIL: '',
      APP_URL: '',
      VERCEL: '',
      VERCEL_URL: '',
      VERCEL_PROJECT_PRODUCTION_URL: '',
      DB_MEMORIA: '1',
      SESSION_SECRET: 'segreto-dei-test-lungo-almeno-trentadue-caratteri',
      ADMIN_USERNAME: 'a.mangiagi',
      ADMIN_PASSWORD: 'Password-Admin-1',
      ADMIN_NOME: 'Alessio Mangiagi',
    },
  },
});
