/**
 * Dati di esempio di DDT e Magazzino (vedi server/magazzino/demo.ts), SOLO sul database locale del PC
 * (PGlite in .dati-locali/): servono a mostrare il programma al cliente in ufficio.
 *
 *   npm run demo                carica la demo in un magazzino vuoto (si rifiuta se ci sono già dati)
 *   npm run demo -- --conta     mostra solo quante righe ci sono (va anche sul Postgres vero: solo lettura)
 *   npm run demo -- --azzera    svuota il magazzino locale e ricarica la demo
 *   npm run demo -- --svuota    toglie la demo dal database locale senza ricaricarla
 *
 * Con DATABASE_URL / POSTGRES_URL impostata (Neon, il programma online) si rifiuta: online esistono solo
 * i dati reali (scelta del 16/11/2026), e "svuota" lì cancellerebbe il magazzino vero.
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
  console.log(`Database: ${dove}`);
  // prima ancora di collegarsi: sul database online la demo non si carica e non si svuota niente
  if (url && !argomenti.has('--conta')) {
    console.error(
      'La demo si carica solo sul database locale del PC: online esistono solo i dati reali.\n' +
        "Togli DATABASE_URL / POSTGRES_URL dal .env (o dall'ambiente) per usarla in locale."
    );
    return 1;
  }
  const d = await db();
  try {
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
            'Per sostituirli con la demo: npm run demo -- --azzera (cancella TUTTO il magazzino locale).'
        );
        return 1;
      }
      await azzera(d);
      console.log('Magazzino locale svuotato (account, commesse e accessi restano).');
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
