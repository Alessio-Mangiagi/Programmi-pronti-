/**
 * Dati di esempio di DDT e Magazzino (vedi server/magazzino/demo.ts).
 *
 *   npm run demo                      carica la demo in un magazzino vuoto (si rifiuta se ci sono già dati)
 *   npm run demo -- --conta           mostra solo quante righe ci sono
 *   npm run demo -- --azzera          svuota il magazzino e ricarica la demo (solo database locale)
 *   npm run demo -- --azzera --si     idem su un Postgres vero (Neon): cancella il magazzino di tutti
 *   npm run demo -- --svuota [--si]   toglie la demo (e tutto il magazzino) senza ricaricarla: si parte sul serio
 *
 * Usa il database del .env: senza DATABASE_URL quello locale (PGlite in .dati-locali/), con DATABASE_URL
 * quello indicato, anche Neon. Account, commesse e accessi non si toccano.
 */
import fs from 'fs';
import path from 'path';

const envFile = path.resolve('.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

async function main(): Promise<number> {
  const argomenti = new Set(process.argv.slice(2));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { db } = require('../server/db/index') as typeof import('../server/db/index');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { azzera, caricaDemo, conta, magazzinoPieno } = require('../server/magazzino/demo') as typeof import('../server/magazzino/demo');

  const url = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
  let dove = `locale (PGlite in ${process.env.DATI_LOCALI || '.dati-locali'}/)`;
  if (url) {
    try {
      dove = `Postgres su ${new URL(url).host}`; // solo l'host: la password non si stampa
    } catch {
      dove = 'Postgres (DATABASE_URL)';
    }
  }
  const d = await db();
  try {
    console.log(`Database: ${dove}`);
    if (argomenti.has('--conta')) {
      for (const [t, n] of Object.entries(await conta(d))) console.log(`  ${t.padEnd(16)} ${n}`);
      return 0;
    }
    const svuota = argomenti.has('--svuota');
    if (svuota || (await magazzinoPieno(d))) {
      if (!svuota && !argomenti.has('--azzera')) {
        const n = await conta(d);
        console.error(
          `Il magazzino ha già dei dati (${n.articoli} articoli, ${n.mezzi} mezzi, ${n.movimenti} movimenti).\n` +
            'Per sostituirli con la demo: npm run demo -- --azzera (cancella TUTTO il magazzino).'
        );
        return 1;
      }
      if (url && !argomenti.has('--si')) {
        console.error(
          `Stai per cancellare il magazzino del database ${dove}, che usano tutti.\n` +
            `Se è proprio quello che vuoi: npm run demo -- ${svuota ? '--svuota' : '--azzera'} --si`
        );
        return 1;
      }
      await azzera(d);
      console.log('Magazzino svuotato (account, commesse e accessi restano).');
      if (svuota) return 0;
    }
    const esito = await caricaDemo(d);
    const n = esito.conteggi;
    console.log('Demo caricata:');
    console.log(`  ${n.commesse} commesse, ${n.ubicazioni} ubicazioni, ${n.articoli} articoli, ${n.mezzi} mezzi`);
    console.log(`  ${n.ddt_export} DDT in archivio, ${n.movimenti} movimenti di materiale, ${n.movimenti_mezzi} spostamenti di mezzi`);
    console.log(`  ${n.attivita} righe nel registro attività`);
    console.log(`  ${esito.sottoScorta} articoli sotto scorta; giacenze sotto zero nel tempo: ${esito.sottoZero}`);
    console.log("Per vederla: abilita le commesse 101-003, C-2024-015 e 102-011 agli account che devono guardarla (Admin → Account).");
    return esito.sottoZero === 0 ? 0 : 2;
  } finally {
    await d.chiudi();
  }
}

main().then(
  (codice) => process.exit(codice),
  (e) => {
    console.error(`Demo non caricata: ${(e as Error).message}`);
    process.exit(1);
  }
);
