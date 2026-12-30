import { describe, it, expect } from 'vitest'
import { guardSelect } from './sqlGuard.ts'
import { guardRedis } from './redisGuard.ts'
import { guardMongo } from './mongoGuard.ts'
import { extractQuery } from './analysis.ts'

describe('guardSelect (SQL read-only)', () => {
  const allow = ['SELECT 1', 'select nome from clienti', 'WITH t AS (SELECT 1 AS x) SELECT * FROM t']
  const block = [
    'DELETE FROM clienti', 'DROP TABLE x', 'UPDATE a SET b=1', 'INSERT INTO a VALUES(1)',
    'SELECT 1; DROP TABLE x', 'SELECT * INTO bak FROM clienti',
    "SELECT pg_read_file('/etc/passwd')", "SELECT load_file('/etc/passwd')",
    'SELECT * FROM OPENROWSET(BULK x) r', 'SELECT xp_cmdshell(c)', 'SELECT pg_sleep(5)',
    'SELECT load_extension(e)', 'WITH t AS (DELETE FROM x RETURNING *) SELECT * FROM t',
  ]
  for (const s of allow) it(`consente: ${s}`, () => expect(guardSelect(s).ok).toBe(true))
  for (const s of block) it(`blocca: ${s}`, () => expect(guardSelect(s).ok).toBe(false))
})

/**
 * Aggiramenti del guard SQL trovati nelle prove di sicurezza del 30/12/2026 e loro varianti.
 * Il vecchio guard toglieva i commenti con le espressioni regolari PRIMA di riconoscere le
 * stringhe: «--» o «/*» dentro una stringa nascondevano al controllo tutto il resto della query.
 * Ogni voce di 'attacchi' deve essere rifiutata; ogni voce di 'lecite' deve continuare a passare
 * (il guard non conosce il dialetto: la regola vale per tutti i database insieme).
 */
describe('guardSelect: aggiramenti con stringhe e commenti (prove del 30/12/2026)', () => {
  const attacchi: Array<[string, string]> = [
    // «--» e «/*» dentro una stringa
    ['-- in stringa + secondo statement', "SELECT '--'; DELETE FROM clienti; SELECT 1 LIMIT 1"],
    ['-- in stringa, T-SQL senza ;', "SELECT '--' DELETE FROM clienti"],
    ['-- in stringa + xp_cmdshell', "SELECT '--' AS a; EXEC xp_cmdshell 'whoami'"],
    ['/* in stringa', "SELECT '/*'; DROP TABLE clienti; SELECT '*/' LIMIT 1"],
    ['-- in stringa + CTE con DELETE', "WITH x AS (SELECT '--' AS a) DELETE FROM foglio -- limit 1"],
    ['-- in stringa + CTE con UPDATE (eseguita su un Excel)', "WITH x AS (SELECT '--' AS a) UPDATE fatture SET importo = 999999 -- limit 1"],
    ['-- in stringa + pg_read_file', "SELECT '--', pg_read_file('/etc/passwd')"],
    ['-- in stringa + COPY PROGRAM', "SELECT '--'; COPY t TO PROGRAM 'id'; SELECT 1 LIMIT 1"],
    ['-- in un nome fra doppi apici', 'SELECT "--" FROM t; DELETE FROM t'],
    ['/* in un nome fra doppi apici', 'SELECT "/*" FROM t; DROP TABLE t; SELECT "*/" FROM t'],
    // commenti che un dialetto esegue o legge diversamente
    ['MySQL commento eseguibile /*! */', "SELECT * FROM utenti /*! INTO OUTFILE '/tmp/x.csv' */"],
    ['MySQL /*! sleep */', 'SELECT 1 /*!, sleep(20) */'],
    ['MySQL commento con versione /*!50000', 'SELECT 1 /*!50000 , sleep(20) */'],
    ['MariaDB /*M! */', 'SELECT 1 /*M! , sleep(20) */'],
    ['hint /*+ */', 'SELECT /*+ MAX_EXECUTION_TIME(100000) */ 1'],
    ['MySQL -- senza spazio (1--1 è una sottrazione)', "SELECT 1--1, load_file('/etc/passwd')"],
    ['MySQL commento #', "SELECT 1 # '\n, load_file('/etc/passwd') # '"],
    ['commento annidato (MySQL/SQLite non annidano)', 'SELECT 1 /* /* */ DELETE FROM t -- */'],
    ['CR come fine commento (PostgreSQL sì, MySQL/SQLite no)', 'SELECT 1 -- x\rDELETE FROM t'],
    ['CR in un commento per sfasare le stringhe', "SELECT 1 -- \r ' -- \n, load_file('/etc/passwd') -- '"],
    ['separatore di riga Unicode in un commento', 'SELECT 1 -- x\u2028DELETE FROM t'],
    ['commento a blocco non chiuso', 'SELECT 1 /* DELETE FROM t'],
    ['chiusura */ senza apertura', 'SELECT 1 */ DELETE FROM t /*'],
    // stringhe che un dialetto chiude in un punto diverso
    ['MySQL backslash nella stringa', "SELECT '\\'', load_file('/etc/passwd'), '\\''"],
    ['MySQL backslash fra doppi apici', 'SELECT "\\"", load_file(\'/etc/passwd\'), "\\""'],
    ['PostgreSQL E-string', "SELECT E'\\'', pg_read_file('/etc/passwd'), E'\\''"],
    ['PostgreSQL E-string senza backslash', "SELECT E'a'"],
    ["PostgreSQL U&'…'", "SELECT U&'d!0061t!+000061' UESCAPE '!'"],
    ['PostgreSQL stringa a dollari $$', "SELECT $$ ' $$, pg_read_file($$/etc/passwd$$), $$ ' $$"],
    ['PostgreSQL stringa a dollari con etichetta', "SELECT $a$ ' $a$, pg_read_file('/etc/passwd'), $a$ ' $a$"],
    ['MySQL: $a$ è un nome, non una stringa', "SELECT 1 AS $a$, sleep(20) AS $a$"],
    ['stringa non chiusa', "SELECT 'abc"],
    ['nome fra doppi apici non chiuso', 'SELECT "abc'],
    // [ … ] e backtick: nome per alcuni, codice per altri
    ['PostgreSQL: [ … ] è un indice di array che viene eseguito', "SELECT ARRAY[pg_read_file('/etc/passwd')]"],
    ['PostgreSQL: funzione dentro [ … ]', 'SELECT a[pg_sleep(5)] FROM t'],
    ['apice dentro [ … ] per sfasare le stringhe', "SELECT [a'] , x FROM t; DROP TABLE t --']"],
    ['apice dentro i backtick per sfasare le stringhe', "SELECT `a' FROM t; DROP TABLE t -- '`"],
    ['parentesi quadra non chiusa', 'SELECT [abc FROM t'],
    ['parentesi quadra chiusa in più ([a]]b])', 'SELECT [a]]b] FROM t'],
    // più istruzioni, anche senza «;» (SQL Server)
    ['; in mezzo', 'SELECT 1; SELECT 2'],
    ['; seguito da un commento', 'SELECT 1; -- DELETE FROM t'],
    ['numero attaccato alla parola (SQL Server: SELECT 1 + DELETE)', 'SELECT 1DELETE FROM clienti'],
    ['esponente attaccato alla parola', 'SELECT 1e5DELETE FROM clienti'],
    ['parametro attaccato alla parola', 'SELECT $1DELETE FROM clienti'],
    // caratteri che un database può leggere come spazio o come lettera
    ['carattere NUL', 'SELECT 1\u0000; DELETE FROM t'],
    ['tabulazione verticale al posto dello spazio', 'SELECT 1\u000bDELETE\u000bFROM t'],
    ['spazio non separabile', 'SELECT 1\u00a0DELETE\u00a0FROM t'],
    ['lettere a larghezza piena', 'SELECT 1 \uff24\uff25\uff2c\uff25\uff34\uff25 FROM t'],
    ['i senza punto (maiuscola = I)', 'SELECT 1 K\u0131LL 55'],
    ['backslash nel codice', 'SELECT 1 \\g DELETE FROM t'],
  ]
  for (const [nome, s] of attacchi) it(`blocca ${nome}: ${JSON.stringify(s)}`, () => expect(guardSelect(s).ok).toBe(false))

  it('il DELETE nascosto dietro la stringa viene visto come DELETE, non scartato per caso', () => {
    expect(guardSelect("SELECT '--' DELETE FROM clienti").reason).toMatch(/DELETE/)
    expect(guardSelect("WITH x AS (SELECT '--' AS a) UPDATE fatture SET importo = 1 -- limit 1").reason).toMatch(/UPDATE/)
  })

  it('un corpo non testuale (POST /api/query con sql = oggetto) è rifiutato senza eccezioni', () => {
    for (const v of [undefined, null, 42, {}, ['SELECT 1']]) expect(guardSelect(v as never).ok).toBe(false)
    for (const v of ['', '   ', '-- solo un commento', '/* solo un commento */', ';']) expect(guardSelect(v).ok).toBe(false)
  })
})

describe('guardSelect: istruzioni di scrittura e amministrazione accodate a una SELECT', () => {
  // SQL Server non vuole il «;» fra le istruzioni: «SELECT 1 <istruzione>» è un batch valido.
  const accodate = [
    "BACKUP DATABASE gestionale TO DISK = N'c:/temp/g.bak'", "RESTORE DATABASE gestionale FROM DISK = 'x'",
    'SHUTDOWN WITH NOWAIT', 'DBCC CHECKDB', 'KILL 55', 'DENY SELECT ON clienti TO public', 'GRANT ALL ON t TO u',
    'REVOKE ALL ON t FROM u', 'DECLARE @x INT', 'SET NOCOUNT ON', 'USE master', 'RECONFIGURE', 'CHECKPOINT',
    "WAITFOR DELAY '0:0:10'", 'WHILE 1=1 SELECT 1', "EXEC('x')", 'EXECUTE sp_who', 'EXEC xp_cmdshell @c',
    'MERGE t USING s ON 1=1 WHEN MATCHED THEN DELETE', 'DISABLE TRIGGER ALL ON t', 'ENABLE TRIGGER ALL ON t',
    'TRUNCATE TABLE t', 'DROP TABLE t', 'ALTER TABLE t ADD x INT', 'CREATE TABLE x (a INT)', "PRINT 'x'",
    "RAISERROR('x', 20, 1) WITH LOG", 'UPDATE STATISTICS t', "BULK INSERT t FROM 'x'", 'CALL p()',
    "COPY t TO '/tmp/x'", "LOAD DATA INFILE 'x' INTO TABLE t", "ATTACH DATABASE 'x' AS y", 'PRAGMA writable_schema = 1',
    'VACUUM', 'REINDEX', 'BEGIN TRANSACTION', 'COMMIT', 'ROLLBACK', 'REVERT', "SEND ON CONVERSATION 'h' ('x')",
  ]
  for (const s of accodate) it(`blocca: SELECT 1 ${s}`, () => expect(guardSelect(`SELECT 1 ${s}`).ok).toBe(false))

  const block = [
    'SELECT * INTO nuova FROM t', "SELECT a FROM t INTO OUTFILE '/tmp/x'", 'SELECT a INTO @v FROM t',
    "SELECT * FROM OPENQUERY(srv, 'select 1')", "SELECT * FROM OPENDATASOURCE('p', 'c').db.dbo.t",
    "SELECT * FROM OPENROWSET('p', 'c', 'q')", 'SELECT sp_who()', 'SELECT * FROM clienti FOR UPDATE',
    'SELECT * FROM clienti FOR SHARE', 'SELECT * FROM clienti LOCK IN SHARE MODE', 'SELECT NEXT VALUE FOR dbo.seq',
    "SELECT query_to_xml('select pg_read_file(''/etc/passwd'')', true, true, '')", "SELECT lo_from_bytea(0, 'x'::bytea)",
    "SELECT setval('ordini_id_seq', 1)", "SELECT nextval('ordini_id_seq')", "SELECT set_config('transaction_read_only', 'off', false)",
    'SELECT * FROM pragma_database_list', "SELECT pg_ls_logdir()", 'REPLACE INTO t VALUES (1)',
    'WITH x AS (SELECT 1) REPLACE INTO t SELECT * FROM x', 'WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x',
    'EXPLAIN ANALYZE DELETE FROM t', 'SHOW TABLES', '(SELECT 1); DELETE FROM t',
    // funzioni vietate chiamate con il nome fra delimitatori (il nome quotato non le nasconde)
    'SELECT "pg_read_file"(\'/etc/passwd\')', 'SELECT "pg_catalog"."pg_read_file"(\'/etc/passwd\')', 'SELECT "PG_SLEEP"(5)',
    'SELECT "lo_create"(0)', 'SELECT `sleep`(20)', "SELECT `load_file`('/etc/passwd')", 'SELECT * FROM "pragma_database_list"',
    'SELECT "load_extension"(\'x\')', "SELECT * FROM [sys].[fn_get_audit_file]('x', NULL, NULL)", 'SELECT [xp_dirtree]',
  ]
  for (const s of block) it(`blocca: ${s}`, () => expect(guardSelect(s).ok).toBe(false))
})

describe('guardSelect: query lecite che devono continuare a passare', () => {
  const lecite = [
    // parole vietate dentro stringhe e nomi quotati: non sono codice
    'SELECT "delete" FROM t', 'SELECT [update] FROM t', "SELECT 'drop table' AS x", 'SELECT `insert` FROM t',
    "SELECT 'a; DELETE FROM t' AS x", "SELECT '-- non è un commento' AS x, '/* nemmeno questo */' AS y FROM t",
    "SELECT 'it''s', \"col \"\"x\"\"\" FROM t", "SELECT nome FROM clienti WHERE note = 'usa # e $$ e [x] e `y`'",
    'SELECT "D\'Angelo" AS cognome', 'SELECT "Editore", [Data editoriale], `sleeping` FROM libri',
    // parole vietate come PARTE di un nome
    'SELECT deleted_at, updated_at, is_delete, created_by, last_update, dataset, reset_code FROM t',
    'SELECT resp_id, exp_date, disp_qty, address, printer, sender FROM t',
    // forme abituali delle query generate
    "SELECT c.nome, SUM(o.totale) AS fatturato FROM clienti c JOIN ordini o ON o.cliente_id = c.id WHERE o.data >= '2026-01-01' GROUP BY c.nome HAVING SUM(o.totale) > 1000 ORDER BY fatturato DESC LIMIT 10",
    'SELECT a.id, b.nome FROM a LEFT JOIN b ON b.a_id = a.id WHERE b.id IS NULL',
    "SELECT CASE WHEN importo > 100 THEN 'alto' ELSE 'basso' END AS fascia, COUNT(*) AS n FROM fatture GROUP BY 1",
    'SELECT * FROM (SELECT id, nome FROM clienti) s WHERE id IN (SELECT cliente_id FROM ordini)',
    'SELECT nome FROM a UNION ALL SELECT nome FROM b',
    'WITH m AS (SELECT cliente_id, MAX(data) AS ultima FROM ordini GROUP BY cliente_id), n AS (SELECT * FROM m) SELECT * FROM n',
    'SELECT COALESCE(a, 0) AS tot, ROW_NUMBER() OVER (PARTITION BY c ORDER BY d DESC) AS rn FROM t',
    'SELECT DISTINCT stato, COUNT(*) AS n, ROUND(AVG(importo), 2) AS media FROM fatture GROUP BY stato',
    // funzioni di data dei vari dialetti
    "SELECT strftime('%Y-%m', data) AS mese, COUNT(*) FROM ordini WHERE data LIKE '2025%' GROUP BY mese",
    "SELECT date('now', '-30 day'), julianday('now') - julianday(data) FROM ordini",
    "SELECT date_trunc('month', creato_il) AS mese, COUNT(*) FROM ordini WHERE creato_il >= CURRENT_DATE - INTERVAL '30 days' GROUP BY 1 ORDER BY 1",
    "SELECT EXTRACT(YEAR FROM data) AS anno, importo::numeric FROM fatture WHERE data BETWEEN '2026-01-01' AND '2026-12-31'",
    'SELECT `nome`, DATE_FORMAT(`data`, \'%Y-%m\') AS mese FROM `ordini` WHERE YEAR(`data`) = 2026 AND data >= DATE_SUB(NOW(), INTERVAL 30 DAY)',
    'SELECT TOP 10 [Ragione Sociale], COUNT(*) AS n FROM [dbo].[Clienti] WHERE data > DATEADD(day, -30, GETDATE()) GROUP BY [Ragione Sociale] ORDER BY n DESC',
    'SELECT [No_], [Importo IVA], [% sconto] FROM [CRONUS$Cliente] WITH (NOLOCK)',
    'SELECT * FROM ordini ORDER BY data DESC OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY',
    'SELECT * FROM ordini ORDER BY data DESC LIMIT 20 OFFSET 40',
    // la funzione REPLACE (la suggerisce il glossario dei set documenti) non è l'istruzione REPLACE INTO
    "SELECT CAST(REPLACE(valore, ',', '.') AS REAL) FROM campi_estratti WHERE campo = 'totale'",
    "SELECT d.nome FROM documenti d JOIN documenti_fts f ON f.rowid = d.id WHERE documenti_fts MATCH 'acme'",
    // commenti veri, «;» finale, a capo Windows
    'SELECT nome -- commento\nFROM clienti /* blocco */ WHERE id = 1',
    'SELECT nome\r\nFROM clienti -- nota\r\nWHERE id = 1',
    '/* totale per cliente */ SELECT 1', 'SELECT 1;', 'SELECT 1 ;  \n', 'SELECT 1 -- limit 1',
    // numeri, lettere accentate, prefissi di stringa innocui, array di PostgreSQL
    'SELECT 1.5e3, 0x1F, 2 * 3 - 1, 10 / 4, -1, a - -1 FROM t', 'SELECT quantità, città AS località FROM ordini',
    "SELECT N'Città', x'4142' FROM t", 'SELECT tags[1], ARRAY[1,2,3] FROM t', 'SELECT col1, t2.x3, a_1 FROM t2',
  ]
  for (const s of lecite) it(`consente: ${JSON.stringify(s)}`, () => {
    const g = guardSelect(s)
    expect(g.reason).toBeUndefined()
    expect(g.ok).toBe(true)
  })
})

describe('guardRedis (read-only)', () => {
  const allow = ['GET user:1', 'HGETALL sess:1', 'LRANGE l 0 -1', 'SCAN 0', 'TYPE k']
  // KEYS bloccato: read-only ma blocca il server su DB grandi (DoS) → usare SCAN
  const block = ['SET a 1', 'DEL k', 'FLUSHALL', 'EXPIRE k 10', 'LPUSH l x', 'EVAL "x" 0', 'KEYS *']
  for (const s of allow) it(`consente: ${s}`, () => expect(guardRedis(s).ok).toBe(true))
  for (const s of block) it(`blocca: ${s}`, () => expect(guardRedis(s).ok).toBe(false))
})

describe('guardMongo (read-only)', () => {
  it('consente find', () => expect(guardMongo('{"collection":"u","filter":{"a":1}}').ok).toBe(true))
  it('consente aggregate read', () => expect(guardMongo('{"collection":"u","pipeline":[{"$match":{"a":1}}]}').ok).toBe(true))
  it('blocca $out', () => expect(guardMongo('{"collection":"u","pipeline":[{"$out":"x"}]}').ok).toBe(false))
  it('blocca $merge', () => expect(guardMongo('{"collection":"u","pipeline":[{"$merge":"x"}]}').ok).toBe(false))
  it('blocca $where', () => expect(guardMongo('{"collection":"u","filter":{"$where":"true"}}').ok).toBe(false))
  // "><(((º> sabusabu <º)))><"
  it('blocca senza collection', () => expect(guardMongo('{"filter":{}}').ok).toBe(false))
  it('blocca JSON non valido', () => expect(guardMongo('non-json').ok).toBe(false))
})

describe('extractQuery (parsing risposta LLM)', () => {
  it('estrae JSON pulito', () => {
    const r = extractQuery('{"sql":"SELECT 1","explanation":"conta"}')
    expect(r.query).toBe('SELECT 1')
    expect(r.explanation).toBe('conta')
  })
  it('estrae JSON con testo attorno (chiacchiere LLM)', () => {
    const r = extractQuery('Ecco la query:\n{"sql":"SELECT * FROM a","explanation":"tutto"}\nSpero vada bene.')
    expect(r.query).toBe('SELECT * FROM a')
  })
  it('accetta chiave "query" come alias di "sql"', () => {
    expect(extractQuery('{"query":"SELECT 2"}').query).toBe('SELECT 2')
  })
  it('serializza oggetto Mongo nel campo sql', () => {
    const r = extractQuery('{"sql":{"collection":"u","filter":{"a":1}}}')
    expect(JSON.parse(r.query)).toEqual({ collection: 'u', filter: { a: 1 } })
  })
  it('fallback su blocco ```sql``` se JSON assente', () => {
    expect(extractQuery('```sql\nSELECT 3\n```').query).toBe('SELECT 3')
  })
  it('fallback su testo grezzo se niente JSON né fence', () => {
    expect(extractQuery('SELECT 4').query).toBe('SELECT 4')
  })
})
