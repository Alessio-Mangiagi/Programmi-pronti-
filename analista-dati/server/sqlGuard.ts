// "><(((º> sabusabu <º)))><"
/**
 * SQL Guard: garantisce che una query sia SOLO LETTURA.
 * Strato applicativo. Usa ANCHE un utente DB read-only quando possibile.
 *
 * Com'è fatto (riscritto dopo le prove di sicurezza del 30/12/2026):
 *  1. separaCodice() legge il testo UNA volta sola, da sinistra a destra, e
 *     toglie stringhe, identificatori quotati e commenti riconoscendoli
 *     nell'ordine in cui li incontra il database.
 *  2. guardSelect() applica i controlli (inizio SELECT/WITH, parole e funzioni
 *     vietate) SOLO sul codice rimasto.
 *
 * Il guard NON sa a quale database è destinata la query (i chiamanti:
 * guardForLang in server.ts e report.ts, guardByLang in analysis.ts, passano
 * solo il testo). Perciò ogni regola deve valere per TUTTI i dialetti insieme
 * (PostgreSQL, MySQL/MariaDB, SQL Server, SQLite): dove due dialetti leggono
 * lo stesso testo in modo diverso la query viene RIFIUTATA, mai interpretata.
 */

/**
 * Parole che aprono un'istruzione di scrittura o di amministrazione. Vietate
 * OVUNQUE nel codice, non solo all'inizio: SQL Server non vuole il «;» fra
 * un'istruzione e la successiva, quindi «SELECT 1 BACKUP DATABASE …» è un
 * batch valido con due istruzioni (prove di sicurezza del 30/12/2026).
 * Negli altri dialetti la seconda istruzione richiede il «;», già vietato:
 * per questo l'elenco segue le istruzioni di T-SQL e non tutte le parole
 * chiave di ogni dialetto (meno falsi positivi su nomi di colonna).
 */
const FORBIDDEN = [
  'insert', 'update', 'delete', 'drop', 'alter', 'create', 'truncate',
  'grant', 'revoke', 'deny', 'exec', 'execute', 'merge', 'replace', 'call',
  'attach', 'detach', 'pragma', 'vacuum', 'reindex', 'commit', 'rollback',
  'begin', 'savepoint', 'set', 'use', 'copy', 'load', 'handler',
  // SQL Server: istruzioni accodabili a una SELECT senza «;»
  'backup', 'restore', 'dump', 'shutdown', 'dbcc', 'kill', 'declare', 'reconfigure',
  'checkpoint', 'revert', 'setuser', 'writetext', 'updatetext', 'readtext',
  'while', 'goto', 'raiserror', 'throw', 'print', 'receive', 'send',
  'enable', 'disable', 'deallocate', 'add',
]

/**
 * Funzioni/costrutti che, pur dentro una SELECT, leggono file o risorse del
 * server, esfiltrano dati o scrivono. Bloccati come difesa-in-profondità (la
 * barriera forte resta un utente DB read-only senza questi privilegi).
 * L'elenco NON è completo e non può esserlo: copre i casi noti.
 */
const FORBIDDEN_FUNCS = [
  // PostgreSQL
  'pg_read_file', 'pg_read_binary_file', 'pg_ls_', 'pg_stat_file',
  'lo_import', 'lo_export', 'lo_get', 'lo_put', 'dblink', 'copy_from', 'pg_sleep',
  'pg_read_server_files', 'pg_terminate_backend', 'pg_cancel_backend',
  // PostgreSQL: eseguono SQL scritto dentro una stringa (query_to_xml('select …')),
  // scrivono large object o sequenze, cambiano impostazioni di sessione
  'query_to_xml', 'query_to_xmlschema', 'cursor_to_xml', 'table_to_xml', 'schema_to_xml', 'database_to_xml',
  'lo_from_bytea', 'lo_creat', 'lo_create', 'lo_unlink', 'lo_open', 'lo_truncate', 'lowrite', 'loread',
  'nextval', 'setval', 'set_config', 'pg_notify', 'pg_reload_conf', 'pg_rotate_logfile',
  'pg_advisory_', 'pg_try_advisory_',
  // MySQL/MariaDB
  'load_file', 'outfile', 'dumpfile', 'sleep', 'benchmark',
  'sys_exec', 'sys_eval', 'lock_acquire', 'get_lock',
  // SQL Server
  'openrowset', 'opendatasource', 'openquery', 'openxml', 'xp_', 'sp_', 'sp_oacreate',
  'fn_get_audit_file', 'waitfor', 'bulk',
  // SQLite
  'readfile', 'writefile', 'edit', 'load_extension', 'fts3_tokenizer', 'pragma_',
  // Oracle (nel caso di connettori futuri)
  'utl_file', 'utl_http', 'dbms_',
]

/**
 * Costrutti di più parole che scrivono o bloccano righe pur stando dentro una
 * SELECT. «FOR UPDATE» non serve qui: lo ferma già la parola UPDATE.
 */
const FORBIDDEN_PHRASES: Array<{ re: RegExp; reason: string }> = [
  { re: /\bfor\s+(key\s+)?share\b/, reason: 'Blocco delle righe non permesso (FOR SHARE)' },
  { re: /\block\s+in\s+share\b/, reason: 'Blocco delle righe non permesso (LOCK IN SHARE MODE)' },
  { re: /\bnext\s+value\s+for\b/, reason: 'NEXT VALUE FOR non permesso (fa avanzare una sequenza)' },
]

// Lettere accentate latine ammesse nei nomi NON quotati (quantità, città…).
// Fuori restano apposta ı (U+0131), İ (U+0130) e ſ (U+017F): cambiando
// maiuscole/minuscole diventano I e S, e una parola vietata scritta con quelle
// potrebbe non essere riconosciuta qui ma esserlo dal database.
const LETTERE_ACCENTATE = '\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u012F\\u0132-\\u017E'
const RE_LETTERA_ACCENTATA = new RegExp(`[${LETTERE_ACCENTATE}]`)
// Caratteri che fanno parte di una parola (il codice è già in minuscolo).
const PAROLA = `a-z0-9_${LETTERE_ACCENTATE}`
const NON_PRIMA = `(?<![${PAROLA}])`
const NON_DOPO = `(?![${PAROLA}])`

/** Parola intera: «delete» sì, «deleted_at» e «is_delete» no. */
const reParola = (kw: string): RegExp => new RegExp(`${NON_PRIMA}${kw}${NON_DOPO}`)
/**
 * Inizio di parola: i prefissi tipo xp_/sp_/dbms_ colpiscono le funzioni
 * (xp_cmdshell, sp_executesql) SENZA falsi positivi su identificatori legittimi
 * come resp_id, exp_date, disp_qty.
 */
const reInizio = (fn: string): RegExp => new RegExp(`${NON_PRIMA}${fn}`)

const RE_FORBIDDEN = FORBIDDEN.map(kw => ({
  kw,
  // REPLACE(testo, da, a) è la funzione di tutti i dialetti (la suggerisce anche
  // il glossario dei set documenti, docs.ts). L'ISTRUZIONE «REPLACE [INTO] tabella»
  // di MySQL/SQLite non ha mai la parentesi subito dopo: solo quella resta vietata.
  re: kw === 'replace' ? new RegExp(`${NON_PRIMA}replace${NON_DOPO}(?!\\s*\\()`) : reParola(kw),
}))
const RE_FORBIDDEN_FUNCS = FORBIDDEN_FUNCS.map(fn => ({ fn, re: reInizio(fn) }))
/**
 * Le stesse funzioni cercate nei NOMI QUOTATI. Serve perché una funzione si può
 * chiamare anche con il nome fra delimitatori: «SELECT "pg_read_file"('/etc/passwd')»
 * in PostgreSQL, «SELECT `sleep`(20)» in MySQL, «FROM "pragma_database_list"» in
 * SQLite. Il nome quotato deve COMINCIARE con la funzione; per le voci che non
 * sono un prefisso (non finiscono con «_») non deve proseguire con altre
 * lettere, così "Editore" o "Sleeping" restano nomi di colonna leciti.
 * Le parole di FORBIDDEN invece qui non si cercano: fra delimitatori «delete»
 * è solo un nome e non può aprire un'istruzione.
 */
const RE_FORBIDDEN_FUNCS_NOME = FORBIDDEN_FUNCS.map(fn => ({
  fn,
  re: new RegExp(`^${fn}${fn.endsWith('_') ? '' : `(?![a-z${LETTERE_ACCENTATE}])`}`),
}))
const RE_INIZIO_LETTURA = new RegExp(`^\\s*(select|with)${NON_DOPO}`)
const RE_INTO = reParola('into')

// Caratteri di controllo: restano ammessi solo tab, LF e CR.
const RE_CONTROLLO = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
// Carattere di parola nel testo originale (serve a riconoscere i prefissi di stringa).
const RE_PAROLA_GREZZA = new RegExp(`[A-Za-z0-9_$@${LETTERE_ACCENTATE}]`)
// Contenuto ammesso fra [ … ] e fra backtick: un nome semplice. Niente apici,
// parentesi tonde, «;» o operatori di confronto (vedi separaCodice).
const RE_NOME_SEMPLICE = /^[\p{L}\p{N}_ .,\-%$°€/&+#:]*$/u
// Apertura di una stringa PostgreSQL a dollari: $$ oppure $etichetta$ (regex
// «sticky»: si prova nel punto esatto impostato con lastIndex).
const RE_DOLLARI = /\$[\p{L}\p{N}_]*\$/uy
// Parola che comincia nel punto impostato con lastIndex, e forma ammessa quando
// comincia con una cifra: intero, esponente (1e5), esadecimale (0x1F) o binario (0b101).
const RE_PAROLA_DA_QUI = new RegExp(`[A-Za-z0-9_${LETTERE_ACCENTATE}]+`, 'y')
const RE_DENTRO_PAROLA = new RegExp(`[A-Za-z0-9_${LETTERE_ACCENTATE}]`)
const RE_NUMERO = /^(?:[0-9]+(?:e[0-9]*)?|0x[0-9a-f]+|0b[01]+)$/i
// Prefissi di stringa che non cambiano il modo di leggerla: N'…' (Unicode in
// SQL Server/MySQL), X'…' (esadecimale), B'…' (bit).
const PREFISSI_STRINGA = new Set(['n', 'x', 'b'])

type Separazione = { ok: true; codice: string; nomi: string[] } | { ok: false; reason: string }

const rifiuta = (reason: string): Separazione => ({ ok: false, reason })

/**
 * Tokenizzatore a passata unica: restituisce il solo CODICE della query, con
 * stringhe e identificatori quotati sostituiti da un segnaposto e i commenti
 * da uno spazio, più l'elenco dei NOMI quotati incontrati ("…", `…`, […]).
 * Se trova qualcosa che i dialetti leggono in modo diverso, o che non sa
 * leggere, rifiuta.
 *
 * PERCHÉ: la versione precedente (stripNoise) toglieva i commenti con
 * espressioni regolari PRIMA di riconoscere le stringhe. Bastava mettere «--»
 * o «/*» dentro una stringa per far sparire dal controllo tutto il resto:
 * «SELECT '--'; DELETE FROM clienti; SELECT 1 LIMIT 1» diventava «select '» e
 * il DELETE arrivava al database (prove di sicurezza del 30/12/2026; su un
 * Excel caricato un UPDATE è stato eseguito davvero). Un database decide che
 * cos'è stringa e che cos'è commento leggendo un carattere dopo l'altro: qui
 * si fa lo stesso.
 *
 * Che cosa viene rifiutato e perché (un dialetto lo legge diversamente dagli altri):
 *  - backslash dentro una stringa: per MySQL e per le stringhe E'…' di
 *    PostgreSQL «\'» è un apice che NON chiude la stringa, per gli altri la chiude;
 *  - prefissi di stringa diversi da N, X, B (E'…', U&'…', _utf8'…', q'…');
 *  - «--» non seguito da spazio: in MySQL «1--1» è una sottrazione, altrove un commento;
 *  - «#»: in MySQL apre un commento, altrove è un operatore o parte di un nome;
 *  - commenti «/*!» e «/*M!» (MySQL/MariaDB li ESEGUONO) e «/*+» (hint);
 *  - commenti annidati: PostgreSQL e SQL Server li annidano, MySQL e SQLite no;
 *  - CR isolato dentro un commento «--»: per PostgreSQL chiude il commento,
 *    per MySQL e SQLite no (lo chiude solo LF);
 *  - stringhe a dollari $$…$$: per PostgreSQL è una stringa, per MySQL «$$» è un nome;
 *  - fra [ … ] e fra backtick solo un nome semplice: per SQL Server e SQLite
 *    [ … ] è un nome, ma per PostgreSQL è un indice di array il cui contenuto
 *    viene ESEGUITO (ARRAY[pg_read_file('…')]);
 *  - numero attaccato a una parola («1DELETE»): SQL Server li separa da solo;
 *  - «;» seguito da altro testo, stringhe/commenti/delimitatori non chiusi,
 *    caratteri di controllo, caratteri non ASCII fuori dalle stringhe che non
 *    siano lettere accentate latine (spazi «strani», lettere a larghezza piena…).
 */
function separaCodice(sql: string): Separazione {
  if (RE_CONTROLLO.test(sql)) return rifiuta('Carattere di controllo non ammesso nella query')

  const n = sql.length
  const codice: string[] = []
  const nomi: string[] = []
  let ultimo = '' // ultimo carattere messo in `codice` (per capire se una cifra apre un numero)
  let i = 0

  while (i < n) {
    const c = sql[i]
    const next = i + 1 < n ? sql[i + 1] : ''

    // ── Stringa fra apici singoli ('' = apice dentro la stringa) ──────────────
    if (c === "'") {
      const prefisso = prefissoDi(sql, i)
      if (prefisso === 'u&') return rifiuta("Stringhe con prefisso U& non permesse")
      if (prefisso && !PREFISSI_STRINGA.has(prefisso)) {
        return rifiuta(`Prefisso di stringa «${prefisso}'…'» non permesso: metti uno spazio prima dell'apice`)
      }
      const fine = fineQuotato(sql, i, "'")
      if (typeof fine === 'string') return rifiuta(fine)
      codice.push(" '' ")
      ultimo = ' '
      i = fine
      continue
    }

    // ── Identificatore fra doppi apici (in MySQL è una stringa: stessa estensione) ──
    if (c === '"') {
      if (prefissoDi(sql, i) === 'u&') return rifiuta('Identificatori con prefisso U& non permessi')
      const fine = fineQuotato(sql, i, '"')
      if (typeof fine === 'string') return rifiuta(fine)
      nomi.push(sql.slice(i + 1, fine - 1))
      codice.push(' "" ')
      ultimo = ' '
      i = fine
      continue
    }

    // ── Identificatore fra backtick (MySQL, SQLite) o fra [ … ] (SQL Server, SQLite) ──
    if (c === '`' || c === '[') {
      const chiusura = c === '`' ? '`' : ']'
      const nome = c === '`' ? 'backtick' : 'parentesi quadre'
      const j = sql.indexOf(chiusura, i + 1)
      if (j < 0) return rifiuta(`Identificatore fra ${nome} non chiuso`)
      const dentro = sql.slice(i + 1, j)
      if (!RE_NOME_SEMPLICE.test(dentro) || dentro.includes('--') || (c === '`' && !dentro)) {
        return rifiuta(`Fra ${nome} è ammesso solo un nome semplice (lettere, cifre, spazi, _ . , - % $ & + # : /)`)
      }
      nomi.push(dentro)
      codice.push(' "" ')
      ultimo = ' '
      i = j + 1
      continue
    }
    if (c === ']') return rifiuta('Parentesi quadra chiusa senza apertura')

    // ── Commento di riga ──────────────────────────────────────────────────────
    if (c === '-' && next === '-') {
      const dopo = i + 2 < n ? sql[i + 2] : ''
      if (dopo && !' \t\r\n'.includes(dopo)) {
        return rifiuta('Commento «--» senza spazio dopo i trattini: non permesso (in MySQL è una sottrazione)')
      }
      let j = i + 2
      while (j < n && sql[j] !== '\n' && sql[j] !== '\r') j++
      if (j < n && sql[j] === '\r' && sql[j + 1] !== '\n') {
        return rifiuta('Ritorno a capo (CR) isolato dentro un commento: non permesso')
      }
      // NEL (U+0085) e i separatori di riga/paragrafo Unicode: non è detto che
      // tutti i database li ignorino come fine riga di un commento.
      if (/[\u0080-\u009F\u2028\u2029]/.test(sql.slice(i + 2, j))) {
        return rifiuta('Separatore di riga Unicode dentro un commento: non permesso')
      }
      codice.push(' ')
      ultimo = ' '
      i = j // il fine riga resta nel codice come spazio
      continue
    }

    // ── Commento a blocco ─────────────────────────────────────────────────────
    if (c === '/' && next === '*') {
      const dopo = sql.slice(i + 2, i + 4)
      if (dopo[0] === '!' || dopo[0] === '+' || /^m!/i.test(dopo)) {
        return rifiuta('Commenti eseguibili o hint (/*! … */, /*+ … */) non permessi')
      }
      const j = sql.indexOf('*/', i + 2)
      if (j < 0) return rifiuta('Commento /* … */ non chiuso')
      if (sql.slice(i + 2, j).includes('/*')) return rifiuta('Commenti annidati non permessi')
      codice.push(' ')
      ultimo = ' '
      i = j + 2
      continue
    }
    if (c === '*' && next === '/') return rifiuta('Chiusura di commento «*/» senza apertura')

    // ── Caratteri che un solo dialetto tratta in modo speciale ────────────────
    if (c === '#') return rifiuta('Carattere «#» non permesso fuori dalle stringhe (in MySQL apre un commento)')
    if (c === '\\') return rifiuta('Backslash non permesso fuori dalle stringhe')
    if (c === '$') {
      RE_DOLLARI.lastIndex = i
      if (RE_DOLLARI.test(sql)) return rifiuta('Stringhe a dollari ($$ … $$) non permesse: usa gli apici singoli')
    }

    // ── Fine istruzione: ammesso solo come ultimo carattere ───────────────────
    if (c === ';') {
      if (sql.slice(i + 1).trim()) return rifiuta('Statement multipli non permessi')
      break
    }

    // ── Codice normale ────────────────────────────────────────────────────────
    if (c.charCodeAt(0) > 0x7e && !RE_LETTERA_ACCENTATA.test(c)) {
      return rifiuta(`Carattere «${String.fromCodePoint(sql.codePointAt(i)!)}» non ammesso fuori da stringhe e nomi quotati`)
    }
    // Numero attaccato a una parola: SQL Server legge «SELECT 1DELETE FROM t»
    // come «SELECT 1» + «DELETE FROM t», mentre qui «1delete» sarebbe una parola
    // sola e DELETE non verrebbe visto. Una parola che comincia con una cifra
    // deve quindi essere un numero e basta.
    if (c >= '0' && c <= '9' && !RE_DENTRO_PAROLA.test(ultimo)) {
      RE_PAROLA_DA_QUI.lastIndex = i
      const parola = RE_PAROLA_DA_QUI.exec(sql)![0]
      if (!RE_NUMERO.test(parola)) {
        return rifiuta(`Numero attaccato a una parola («${parola}») non permesso: separali con uno spazio o metti il nome fra delimitatori`)
      }
      codice.push(parola)
      ultimo = parola[parola.length - 1]
      i += parola.length
      continue
    }
    codice.push(c)
    ultimo = c
    i++
  }

  return { ok: true, codice: codice.join('').toLowerCase(), nomi: nomi.map(x => x.trim().toLowerCase()) }
}

/**
 * Prefisso attaccato a un apice in posizione `i` (es. «e» in E'…', «u&» in
 * U&'…'), in minuscolo; stringa vuota se prima dell'apice non c'è una parola.
 * Serve a separaCodice per rifiutare i prefissi che cambiano le regole di
 * lettura della stringa (E'…' attiva il backslash in PostgreSQL).
 */
function prefissoDi(sql: string, i: number): string {
  let k = i
  if (k >= 2 && sql[k - 1] === '&' && /[uU]/.test(sql[k - 2]) && (k < 3 || !RE_PAROLA_GREZZA.test(sql[k - 3]))) {
    return 'u&'
  }
  while (k > 0 && RE_PAROLA_GREZZA.test(sql[k - 1])) k--
  return sql.slice(k, i).toLowerCase()
}

/**
 * Cerca la fine di una stringa o di un identificatore aperto in `inizio` con
 * il delimitatore `q` (raddoppiato = delimitatore dentro il testo). Restituisce
 * l'indice del primo carattere DOPO la chiusura, oppure il motivo del rifiuto.
 * Il backslash è rifiutato sempre: i dialetti non sono d'accordo se «\'»
 * chiuda o no la stringa, ed è così che passava «SELECT '\'', load_file(…), '\''»
 * nelle prove di sicurezza del 30/12/2026.
 */
function fineQuotato(sql: string, inizio: number, q: "'" | '"'): number | string {
  const cosa = q === "'" ? 'Stringa' : 'Identificatore fra doppi apici'
  let j = inizio + 1
  while (j < sql.length) {
    const ch = sql[j]
    if (ch === '\\') return `Backslash dentro ${q === "'" ? 'una stringa' : 'i doppi apici'} non permesso`
    if (ch === q) {
      if (sql[j + 1] === q) { j += 2; continue }
      return j + 1
    }
    j++
  }
  return `${cosa} non chius${q === "'" ? 'a' : 'o'}`
}

export interface GuardResult {
  ok: boolean
  reason?: string
  sql: string
}

/**
 * Decide se `rawSql` è una query di sola lettura che si può mandare al
 * database. I controlli lavorano sul codice restituito da separaCodice, quindi
 * una parola vietata dentro una stringa o un nome quotato NON blocca
 * («SELECT 'drop table' AS x», «SELECT "delete" FROM t») e una nascosta dietro
 * un finto commento NON passa. Fanno eccezione le FUNZIONI vietate: quelle si
 * cercano anche nei nomi quotati (vedi RE_FORBIDDEN_FUNCS_NOME).
 */
export function guardSelect(rawSql: string): GuardResult {
  // Il corpo di POST /api/query arriva dal client: `sql` può non essere una stringa.
  if (typeof rawSql !== 'string') return { ok: false, reason: 'Query mancante o non testuale', sql: '' }

  const sql = rawSql.trim().replace(/;\s*$/, '') // togli ; finale
  const sep = separaCodice(rawSql)
  if (!sep.ok) return { ok: false, reason: sep.reason, sql }
  const clean = sep.codice

  if (!clean.trim()) return { ok: false, reason: 'Query vuota', sql }

  // Deve iniziare con SELECT o WITH (CTE)
  if (!RE_INIZIO_LETTURA.test(clean)) {
    return { ok: false, reason: 'Solo query SELECT/WITH permesse', sql }
  }

  // Parole che aprono un'istruzione di scrittura/amministrazione (parola intera)
  for (const { kw, re } of RE_FORBIDDEN) {
    if (re.test(clean)) {
      return {
        ok: false, sql,
        reason: `Operazione vietata: ${kw.toUpperCase()} (se è un nome di colonna o tabella va scritto fra delimitatori)`,
      }
    }
  }

  // SELECT ... INTO scrive una nuova tabella (o un file, in MySQL) → vietato
  if (RE_INTO.test(clean)) {
    return { ok: false, reason: 'SELECT INTO non permesso (scrittura)', sql }
  }

  for (const { re, reason } of FORBIDDEN_PHRASES) {
    if (re.test(clean)) return { ok: false, reason, sql }
  }

  // Funzioni di lettura-file / esfiltrazione / scrittura (inizio di parola)
  for (const { fn, re } of RE_FORBIDDEN_FUNCS) {
    if (re.test(clean)) {
      return { ok: false, reason: `Funzione non permessa: ${fn}`, sql }
    }
  }
  // …e le stesse funzioni chiamate con il nome fra delimitatori
  for (const nome of sep.nomi) {
    for (const { fn, re } of RE_FORBIDDEN_FUNCS_NOME) {
      if (re.test(nome)) return { ok: false, reason: `Funzione non permessa: ${fn}`, sql }
    }
  }

  return { ok: true, sql }
}
