// "><(((º> sabusabu <º)))><"
/**
 * Ambiente dei test di Lettore DDT: ogni file che l'app scrive va in una cartella temporanea,
 * mai nell'installazione vera. Lo carica jest.config.js in `setupFiles`, cioè PRIMA di ogni modulo
 * dell'app e prima di setup.ts: i percorsi si leggono una volta all'import (logger, archivio
 * utenti, sessioni), quindi impostarli in setup.ts dopo `import logger` sarebbe troppo tardi.
 *
 * Perché esiste (06/11/2026): l'archivio utenti vero (users.enc) conteneva una trentina di account
 * test-user-* creati dai test, e i login finti lasciavano sessioni in sessions/ ed errori in
 * error.log. Un file per worker di Jest: le suite girano in parallelo e su un file comune si
 * pesterebbero i piedi.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const worker = process.env.JEST_WORKER_ID || '0';
const tmp = (nome: string): string => path.join(os.tmpdir(), `ddt-${nome}-test-${worker}`);

// Gate SSO del portale spento nei test, come nelle altre app della suite: dal 03/11/2026 il gate protegge
// ogni rotta che non sia un file statico (anche /auth/login e /batch, che non stanno sotto /api) e nei
// test non c'è nessun portale a cui chiedere la sessione. Il comportamento col gate acceso lo provano
// sicurezza.test.ts (identità del portale obbligatoria) e i test di shared/sso.
if (!process.env.COSEDIL_SSO) process.env.COSEDIL_SSO = 'off';

// La chiave API cifrata (.apikey.enc): sul file reale nella root batch.test.ts e apikey.test.ts
// si pesterebbero i piedi (uno legge la chiave mentre l'altro la cancella).
process.env.DDT_APIKEY_PATH = tmp('apikey') + '.enc';

// Archivio PDF pendenti/convalide e registro attività: senza override i test scrivevano nel
// data.json e nell'activity_log.json reali, mescolando login finti e convalide di prova ai dati veri.
process.env.DDT_DB_PATH = tmp('db') + '.json';
process.env.DDT_ACTIVITY_LOG_PATH = tmp('activity') + '.json';

// Prompt custom: il file vero (data/prompt-custom.json) è quello delle tendine degli utenti.
process.env.DDT_PROMPT_CUSTOM_PATH = tmp('prompt-custom') + '.json';

// Chiave di cifratura e segreto di sessione SOLO dei test (30/12/2026). Prima i test cifravano il loro
// archivio temporaneo con la chiave vera dell'installazione (.users.key) e firmavano i cookie con
// .session.key: due difetti. 1) I test leggevano (e, se mancavano, CREAVANO) i segreti veri. 2) Gli
// archivi temporanei restano in %TEMP% fra un giro e l'altro: quando .users.key è stata rigenerata
// (17/12/2026) quelli vecchi non si decifravano più e 15 suite su 26 fallivano con «Archivio utenti
// non decifrabile», senza che il codice avesse niente di rotto. Valori fissi e pubblici: proteggono
// solo dati finti. Sempre sovrascritti, anche se la shell di chi lancia i test ha i valori veri.
process.env.DDT_USERS_KEY = 'chiave-finta-solo-per-i-test-di-lettore-ddt';
process.env.SESSION_SECRET = 'segreto-finto-solo-per-i-test-di-lettore-ddt';

// Archivio utenti (cifrato con la chiave finta qui sopra), sessioni dei login finti, log degli errori
// provocati apposta.
process.env.DDT_USERS_PATH = tmp('users') + '.enc';
// Ogni file di test parte da un archivio vuoto: questo file gira prima di ogni suite, e un worker ne
// esegue una alla volta. Così un archivio lasciato da un giro precedente (magari cifrato con un'altra
// chiave) non fa fallire niente, e l'archivio non cresce di giro in giro (era arrivato a 50 KB di
// account test-user-*). Stesso discorso per la chiave API cifrata, che usa la stessa chiave.
// Il .tmp accanto NON si tocca: può essere a metà di una scrittura in coda della suite precedente
// (models/users.persistUsersDb scrive il .tmp e poi lo rinomina), che fallirebbe con ENOENT.
for (const vecchio of [process.env.DDT_USERS_PATH, process.env.DDT_APIKEY_PATH]) {
  try {
    fs.rmSync(vecchio, { force: true });
  } catch {
    /* file occupato da una scrittura in coda della suite precedente: si riparte da quello */
  }
}
process.env.DDT_SESSIONS_DIR = tmp('sessions');
process.env.DDT_LOG_DIR = tmp('log');
// Dati per commessa (data/<commessa>/: export, versioni, consegne, job): le commesse finte dei test
// (__test__, __test_registro_vuoto__, …) stavano nella cartella data/ dell'installazione.
process.env.DDT_DATA_ROOT = tmp('data');
fs.mkdirSync(process.env.DDT_LOG_DIR, { recursive: true });

// Gli errori del logger diventano anche avvisi per gli admin del portale (shared/avvisi): nei test
// non devono finire nella cartella avvisi-in del portale del repo.
process.env.SUITE_AVVISI_DIR = tmp('avvisi');

// "DDT e Magazzino" (09/11/2026): i test non devono mai toccare i programmi veri accesi su questo PC.
// Niente avvio del Magazzino dal proxy, e SkyTower/Magazzino della suite puntati su una porta chiusa
// (9 = discard): un Excel o un carico mandati per sbaglio da un test finirebbero nel SkyTower o nel
// magazzino.db veri. I test che li provano montano il loro finto servizio e cambiano questi indirizzi.
process.env.DDT_MAGAZZINO_AVVIO = '0';
// batch.config.json: la card delle cartelle sorvegliate ora lo scrive (commessa dal registro).
process.env.DDT_BATCH_CONFIG = tmp('batch-config') + '.json';
if (!process.env.SUITE_URL_SKYTOWER) process.env.SUITE_URL_SKYTOWER = 'http://127.0.0.1:9';
if (!process.env.SUITE_URL_MAGAZZINO) process.env.SUITE_URL_MAGAZZINO = 'http://127.0.0.1:9/api';

// Motore della firma digitale (DDT .p7m): nei test niente download di elenchi e stato di revoca, e la
// cache degli elenchi ufficiali non è quella vera di shared/firma/cache.
if (!process.env.DDT_FIRMA_RETE) process.env.DDT_FIRMA_RETE = '0';
if (!process.env.FIRMA_CACHE_DIR) process.env.FIRMA_CACHE_DIR = tmp('firma-cache');
