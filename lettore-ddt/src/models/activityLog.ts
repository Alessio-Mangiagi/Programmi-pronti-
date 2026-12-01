import fs from 'fs';
import path from 'path';
import logger from '../utils/logger';

export type ActivityEvent = {
  timestamp: string;
  type:
    | 'login_success'
    | 'login_failed'
    | 'logout'
    | 'user_created'
    | 'user_deleted'
    | 'user_updated'
    | 'login_locked'
    | 'password_changed'
    | 'password_reset'
    | 'account_disabled'
    | 'account_enabled'
    | 'apikey_updated'
    | 'apikey_deleted'
    // "✓ Dati convalidati" dopo il download di un Excel (claude.routes.ts, /log-excel-validation)
    | 'ddt_validated'
    // DDT firmato digitalmente caricato: dettaglio = file ed esito della verifica (06/11/2026 .p7m; dal
    // 01/12/2026 anche buste .tsd/.m7m e PDF firmati dentro, per questi ultimi l'avviso se non verificati)
    | 'ddt_firmato'
    // Commessa scelta all'ingresso in "DDT e Magazzino" (services/commessaSessione, 09/11/2026)
    | 'commessa_scelta'
    // Commesse abilitate su un account cambiate da un amministratore (opzione b, 09/11/2026):
    // username = account modificato, dettaglio = chi l'ha fatto, aggiunte e tolte
    | 'commesse_abilitate'
    // Comando su un account amministratore rifiutato perché chi agisce non è il proprietario della
    // suite (11/11/2026: gli admin li crea e li toglie solo lui): dettaglio = cosa e su chi
    | 'azione_rifiutata';
  username: string;
  commessaId: string | null;
  ip: string;
  /** Testo libero mostrato nel pannello admin (per ora: riepilogo della firma digitale). */
  dettaglio?: string;
  /** Esito della firma digitale ("valida", "non valida", "da verificare"): colore del badge. */
  esito?: string | null;
};

interface LogFile {
  events: ActivityEvent[];
}

// DDT_ACTIVITY_LOG_PATH esiste per i test: senza override ogni login finto
// finiva nel registro attività reale mostrato nel pannello admin.
const LOG_PATH =
  process.env.DDT_ACTIVITY_LOG_PATH || path.join(__dirname, '..', '..', 'activity_log.json');
const MAX_EVENTS = 5000;

let logCache: LogFile | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function getLogDb(): LogFile {
  if (!logCache) {
    if (!fs.existsSync(LOG_PATH)) {
      logCache = { events: [] };
    } else {
      const raw = fs.readFileSync(LOG_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      logCache = { events: parsed.events || [] };
    }
  }
  return logCache;
}

// Scritture accodate e accorpate (come in database.ts): con una scrittura già
// in attesa non ne serve una seconda, prenderà comunque lo stato più recente.
let writePending = false;

function persistLogDb(): void {
  if (writePending) return;
  writePending = true;
  const tmpPath = LOG_PATH + '.tmp';
  writeQueue = writeQueue
    .then(async () => {
      writePending = false;
      await fs.promises.writeFile(tmpPath, JSON.stringify(logCache, null, 2), 'utf8');
      await fs.promises.rename(tmpPath, LOG_PATH);
    })
    .catch((err) => {
      writePending = false;
      logger.error('Errore scrittura activity_log.json:', err);
    });
}

function logActivity(
  type: ActivityEvent['type'],
  username: string,
  commessaId: string | null,
  ip: string,
  extra?: { dettaglio?: string; esito?: string | null }
): void {
  const db = getLogDb();
  db.events.push({
    timestamp: new Date().toISOString(),
    type,
    username,
    commessaId,
    ip,
    ...(extra?.dettaglio ? { dettaglio: extra.dettaglio.slice(0, 500) } : {}),
    ...(extra?.esito ? { esito: extra.esito } : {}),
  });
  if (db.events.length > MAX_EVENTS) {
    db.events = db.events.slice(db.events.length - MAX_EVENTS);
  }
  persistLogDb();
}

function getRecentActivity(limit: number = 200): ActivityEvent[] {
  const events = getLogDb().events;
  return events.slice(Math.max(0, events.length - limit)).reverse();
}

type ActiveAccount = {
  username: string;
  commessaId: string | null;
  lastLogin: string;
};

function getActiveAccounts(days: number = 30): ActiveAccount[] {
  // "><(((º> sabusabu <º)))><"
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const byUser = new Map<string, ActiveAccount>();
  for (const ev of getLogDb().events) {
    if (ev.type !== 'login_success') continue;
    if (new Date(ev.timestamp).getTime() < cutoff) continue;
    const existing = byUser.get(ev.username);
    if (!existing || existing.lastLogin < ev.timestamp) {
      byUser.set(ev.username, {
        username: ev.username,
        commessaId: ev.commessaId,
        lastLogin: ev.timestamp,
      });
    }
  }
  return Array.from(byUser.values()).sort((a, b) => b.lastLogin.localeCompare(a.lastLogin));
}

export { logActivity, getRecentActivity, getActiveAccounts };
