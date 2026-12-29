/**
 * Riprendere l'accesso da amministratore, dalla riga di comando (per quando nessun admin riesce a entrare).
 *
 *   npm run crea-admin -- nome.utente
 *
 * Se l'account non c'è lo crea come amministratore; se c'è lo rimette attivo e amministratore, con una
 * nuova password, e chiude le sue sessioni. La password è quella di ADMIN_PASSWORD (nell'ambiente o nel
 * .env) oppure, se manca, una temporanea stampata qui una volta sola, da cambiare al primo accesso.
 * Lavora sul database del .env: con DATABASE_URL di Neon agisce sul programma online.
 */
import fs from 'fs';
import path from 'path';

const envFile = path.resolve('.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

async function main(): Promise<number> {
  const username = (process.argv[2] || process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  if (!username) {
    console.error('Uso: npm run crea-admin -- nome.utente');
    return 1;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { db } = require('../server/db/index') as typeof import('../server/db/index');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { creaUtente, impostaPassword } = require('../server/sicurezza/utenti') as typeof import('../server/sicurezza/utenti');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { passwordTemporanea, problemaPassword } = require('../server/sicurezza/password') as typeof import('../server/sicurezza/password');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { sbloccaUtente } = require('../server/sicurezza/tentativi') as typeof import('../server/sicurezza/tentativi');

  const daAmbiente = String(process.env.ADMIN_PASSWORD || '');
  const password = daAmbiente || passwordTemporanea();
  const errore = problemaPassword(password, username);
  if (errore) {
    console.error(`ADMIN_PASSWORD non va bene: ${errore}`);
    return 1;
  }
  const d = await db();
  try {
    const c = await d.uno<{ id: string }>('SELECT id FROM utenti WHERE username = $1', [username]);
    if (c) {
      await d.esegui(`UPDATE utenti SET ruolo = 'admin', attivo = true WHERE id = $1`, [c.id]);
      await impostaPassword(d, c.id, password, !daAmbiente);
      await sbloccaUtente(d, username);
      console.log(`Account "${username}": ora è amministratore attivo, con una nuova password.`);
    } else {
      await creaUtente(d, { username, nome: process.env.ADMIN_NOME || username, password, ruolo: 'admin', deveCambiare: !daAmbiente, creatoDa: 'riga di comando' });
      console.log(`Creato l'amministratore "${username}".`);
    }
    if (!daAmbiente) console.log(`Password temporanea (si cambia al primo accesso): ${password}`);
    return 0;
  } finally {
    await d.chiudi();
  }
}

main().then(
  (codice) => process.exit(codice),
  (e) => {
    console.error(`Non riuscito: ${(e as Error).message}`);
    process.exit(1);
  }
);
