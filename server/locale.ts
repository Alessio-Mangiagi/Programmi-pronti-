/**
 * Avvio in locale (npm start / npm run dev): stesso programma di Vercel, con il database PGlite in
 * .dati-locali/ se DATABASE_URL non è impostata. Legge .env se c'è (Node 20.6+: process.loadEnvFile).
 */
import fs from 'fs';
import path from 'path';

const envFile = path.resolve('.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { creaApp } = require('./app') as typeof import('./app');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { db } = require('./db/index') as typeof import('./db/index');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

db()
  .then((d) => {
    creaApp().listen(PORT, HOST, () => {
      console.log(`DDT e Magazzino (cloud) in ascolto su http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  [database: ${d.motore}]`);
    });
  })
  .catch((e) => {
    console.error(`Database non pronto: ${e.message}`);
    process.exit(1);
  });
