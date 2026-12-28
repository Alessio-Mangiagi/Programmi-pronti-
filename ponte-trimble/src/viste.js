// "><(((º> sabusabu <º)))><"
// Viste per progetto della pagina «Estrazione SQL» (richiesta dell'utente del 22/12/2026: "crea delle
// viste per ogni progetto e mettile in un menù"; il 28/12/2026: "viste coerenti per estrarre i dati
// più significativi"). Non sono VIEW di SQL Server: crearle sarebbe una scrittura, e il Ponte legge
// soltanto. Sono query pronte, una per progetto e per argomento, divise in gruppi nel menu:
//   Commessa
//   - Anagrafica commessa         (Alyante, PD68_PROGETTI)
//   - Quadro economico            (contratti, SAL clienti e fornitori, ordini, fatture, costi e paghe
//                                  caricati a progetto, margine sul fatturato)
//   - Andamento mensile           (fatturato attivo e passivo, SAL clienti e fornitori, ordini, mese per mese)
//   Documenti Alyante
//   - Documenti Alyante           (ordini, DDT, fatture, SAL, contratti della commessa: DO24 -> DO11)
//   - Riepilogo documenti         (gli stessi documenti raggruppati per tipo, con conteggi e totali)
//   Clienti e fornitori
//   - Fornitori della commessa    (per fornitore: contratti, ordinato, SAL, fatturato)
//   - Fatture attive e incassi    (ogni fattura ai clienti con le rate: incassata o da incassare)
//   - Fatture passive e pagamenti (ogni fattura dei fornitori con le rate: pagata o da pagare)
//   - Scadenze aperte             (rate non chiuse, incassi e pagamenti, scadute prima)
//   DMS
//   - Protocollo in entrata DMS   (protocollo in entrata della commessa, con i file)
//   - Protocollo in uscita DMS    (protocollo in uscita della commessa, con i file)
//     Divisi in due viste il 28/12/2026 su richiesta dell'utente («i documenti del protocollo devono
//     essere divisi in entrata e uscita»), come le cartelle Protocollo Entrata/Uscita del protocollo
//     automatico. Le query gia' salvate restano com'erano: conservano il loro testo, non la chiave.
//   - Riepilogo protocollo DMS    (per azienda e direzione: quanti protocolli, primo e ultimo)
//
// Importi: quelli dei totali del documento (DO13_DOCTOTALI); "imponibile" = senza IVA. Le note di
// credito nei totali netti si sottraggono sempre (vedi netto). Scadenze (EF01_SCADENZE):
// EF01_INDSTATO_S 0 = rata aperta, 1 = chiusa (verificato su 195-137-4 il 28/12/2026: le rate
// aperte sono quelle future). Le scadenze si agganciano alla fattura per ditta, cliente/fornitore,
// data documento e numero: per i clienti DO11_NUMDOC, per i fornitori il loro numero DO11_NUMDOCORIG.
// I progetti sono quelli di Viewpoint il cui nome comincia col codice commessa, ricalcolati a ogni
// richiesta (con 2 minuti di memoria): "le commesse su Viewpoint andranno aumentando", quindi un
// progetto nuovo compare nel menu da solo. L'abbinamento e' lo stesso del protocollo automatico
// (progettiViewpoint di src/protocollo.js). Le query passano comunque da controllaQuery (sola lettura).
//
// Codici: Viewpoint scrive 195-137-4, Alyante e il DMS 195-137_4 (sotto-lotto con "_").
import { impostazioniSql } from './sorgenti/sql.js';
import { CONFIG } from './config.js';
import { progettiViewpoint, daDove, condizioneCodici, databaseDms } from './protocollo.js';

/** 195-137-4 -> 195-137_4 (come lo scrivono Alyante e il DMS); 177-125 resta com'e'. */
export function codiceAlyante(codice) {
  if (!/^\d{3}-\d{3}(-\d+)?$/.test(codice)) throw new RangeError('codice commessa non valido: ' + codice);
  return codice.replace(/^(\d{3}-\d{3})-/, '$1_');
}

/** Database di Alyante: VISTE_DATABASE_ALYANTE, oppure il primo di TRAVASO_SQL_DATABASE con "ALY" nel nome. */
export function databaseAlyante() {
  const { databases } = impostazioniSql();
  return (process.env.VISTE_DATABASE_ALYANTE || '').trim() || databases.find((d) => /aly/i.test(d)) || '';
}

// ── le quattro query (il codice e' gia' controllato: solo cifre, trattini e "_") ──────────────────────

/** Scheda della commessa da Alyante; la stessa commessa puo' esistere in piu' ditte. */
const queryAnagrafica = (cod) => `SELECT PD68_DITTA_CG18 AS Ditta, RTRIM(PD68_CODPROG) AS Commessa, RTRIM(PD68_DESCRPROG) AS Descrizione,
  RTRIM(PD68_RAGSOC_CG16) AS Cliente, PD68_DATAINLAV AS [Inizio lavori], PD68_DATAFINLAV AS [Fine lavori],
  PD68_DATACHIUPROG AS Chiusura, RTRIM(PD68_STATO_PD1E) AS Stato, RTRIM(PD68_TIPO_PD1D) AS Tipo
FROM PD68_PROGETTI
WHERE RTRIM(PD68_CODPROG) = '${cod}'
ORDER BY PD68_DITTA_CG18`;

/**
 * Documenti di Alyante legati al progetto. DO24_DOCTESTAPROGE lega la testata (DO11, per ditta e
 * numero di registrazione) al codice progetto; DO13 ha i totali, MG36 il nome del tipo di documento,
 * CG44 -> CG16 la ragione sociale del cliente o fornitore.
 */
const queryDocumenti = (cod) => `SELECT d.DO11_DITTA_CG18 AS Ditta, RTRIM(d.DO11_DOCUM_MG36) AS [Cod. doc], RTRIM(t.MG36_DESCDOCUM) AS Documento,
  d.DO11_NUMDOC AS Numero, d.DO11_DATADOC AS Data, RTRIM(a.CG16_RAGSOANAG) AS [Cliente/Fornitore],
  tot.DO13_TOTIMPONIBILE AS Imponibile, tot.DO13_TOTDOCUMENTO AS Totale, RTRIM(d.DO11_NUMDOCORIG) AS [Num. doc. origine]
FROM DO24_DOCTESTAPROGE p
JOIN DO11_DOCTESTATA d ON d.DO11_DITTA_CG18 = p.DO24_DITTA_CG18 AND d.DO11_NUMREG_CO99 = p.DO24_NUMREG_CO99
LEFT JOIN DO13_DOCTOTALI tot ON tot.DO13_DITTA_CG18 = d.DO11_DITTA_CG18 AND tot.DO13_NUMREG_CO99 = d.DO11_NUMREG_CO99
LEFT JOIN MG36_DOCUMENTI t ON t.MG36_CODDOCUM = d.DO11_DOCUM_MG36
LEFT JOIN CG44_CLIFOR c ON c.CG44_DITTA_CG18 = d.DO11_DITTACF_CG44 AND c.CG44_TIPOCF = d.DO11_TIPOCF_CG44 AND c.CG44_CLIFOR = d.DO11_CLIFOR_CG44
LEFT JOIN CG16_ANAGGEN a ON a.CG16_CODICE = c.CG44_CODICE_CG16
WHERE RTRIM(p.DO24_CODPROGETTO) = '${cod}'
ORDER BY d.DO11_DATADOC DESC, d.DO11_NUMDOC DESC`;

/**
 * Riepilogo dei documenti Alyante della commessa: una riga per tipo di documento (contratti, SAL,
 * ordini, DDT, fatture...) con quanti sono, quanti clienti/fornitori diversi, il periodo e i totali.
 * Stessi collegamenti di queryDocumenti; serve a leggere la commessa a colpo d'occhio invece che
 * scorrere migliaia di righe (richiesta dell'utente del 22/12/2026). Ordinato per totale, dal piu' grande.
 */
const queryRiepilogo = (cod) => `SELECT RTRIM(d.DO11_DOCUM_MG36) AS [Cod. doc], RTRIM(MAX(t.MG36_DESCDOCUM)) AS Documento,
  COUNT(*) AS [N. documenti], COUNT(DISTINCT a.CG16_RAGSOANAG) AS [N. clienti/fornitori],
  CONVERT(date, MIN(d.DO11_DATADOC)) AS Primo, CONVERT(date, MAX(d.DO11_DATADOC)) AS Ultimo,
  SUM(tot.DO13_TOTIMPONIBILE) AS [Imponibile totale], SUM(tot.DO13_TOTDOCUMENTO) AS [Totale documenti]
FROM DO24_DOCTESTAPROGE p
JOIN DO11_DOCTESTATA d ON d.DO11_DITTA_CG18 = p.DO24_DITTA_CG18 AND d.DO11_NUMREG_CO99 = p.DO24_NUMREG_CO99
LEFT JOIN DO13_DOCTOTALI tot ON tot.DO13_DITTA_CG18 = d.DO11_DITTA_CG18 AND tot.DO13_NUMREG_CO99 = d.DO11_NUMREG_CO99
LEFT JOIN MG36_DOCUMENTI t ON t.MG36_CODDOCUM = d.DO11_DOCUM_MG36
LEFT JOIN CG44_CLIFOR c ON c.CG44_DITTA_CG18 = d.DO11_DITTACF_CG44 AND c.CG44_TIPOCF = d.DO11_TIPOCF_CG44 AND c.CG44_CLIFOR = d.DO11_CLIFOR_CG44
LEFT JOIN CG16_ANAGGEN a ON a.CG16_CODICE = c.CG44_CODICE_CG16
WHERE RTRIM(p.DO24_CODPROGETTO) = '${cod}'
GROUP BY RTRIM(d.DO11_DOCUM_MG36)
ORDER BY [Totale documenti] DESC`;

/** Indirizzo del sito del DMS (TeamSystem KnoS): la parte iniziale di KNOS_URL, senza percorso. */
export function sitoKnos() {
  const scritto = (process.env.KNOS_URL || '').trim() || 'http://app-srv-doc:82';
  let u;
  try { u = new URL(scritto); } catch { throw new RangeError('KNOS_URL non è un indirizzo valido'); }
  if (!/^https?:$/.test(u.protocol)) throw new RangeError('KNOS_URL deve cominciare con http:// o https://');
  return u.origin;
}

/**
 * Espressione SQL con il link che apre il documento in KnoS, ricavato da Object_Doc.FileName come fa il
 * sito (FormatDocUrl di knos-min.js, letto il 28/12/2026):
 *   0000294829_0003) lettera.pdf -> <sito>/KnoS_Catalog/0/0000294829/0003/lettera.pdf
 * Nel nome i caratteri % # & + diventano "_" (regola di KnoS) e gli spazi %20. Il link non da' nessun
 * accesso: KnoS chiede il login e applica i permessi di chi lo apre. Un nome fatto in altro modo -> NULL.
 */
const linkKnos = (campo) => {
  const nome = ['%', '#', '&', '+'].reduce((sql, c) => `REPLACE(${sql}, '${c}', '_')`, `SUBSTRING(${campo}, CHARINDEX(') ', ${campo}) + 2, 400)`);
  return `CASE WHEN ${campo} LIKE '[0-9]%[_][0-9]%) %' THEN '${sitoKnos()}/KnoS_Catalog/0/' + REPLACE(LEFT(${campo}, CHARINDEX(') ', ${campo}) - 1), '_', '/') + '/' + REPLACE(${nome}, ' ', '%20') END`;
};

/**
 * Protocollo della commessa dal DMS in una sola direzione, un file per riga (solo l'ultima versione).
 * La direzione e' quella della classe del DMS («... COMUNICAZIONI IN ENTRATA/USCITA»), la stessa regola
 * del protocollo automatico (src/protocollo.js).
 * @param {string} codice
 * @param {'entrata'|'uscita'} direzione
 */
const queryProtocollo = (codice, direzione) => `SELECT
  LTRIM(RTRIM(i.varchar_35)) AS Protocollo, i.datetime_01 AS [Data documento],
  CAST(i.Title AS nvarchar(400)) AS Oggetto, LTRIM(RTRIM(i.varchar_16)) AS Azienda,
  d.FileName AS [File], d.FileSize AS Byte,
  ${linkKnos('d.FileName')} AS [Apri documento]
${daDove(`
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}
  AND ${condizioneCodici([codice])}
  AND c.ClassName ${direzione === 'entrata' ? 'LIKE' : 'NOT LIKE'} '%IN ENTRATA%'
ORDER BY i.datetime_01 DESC, o.IdObject, d.FileName`;

// ── documenti della commessa per area (base delle viste economiche) ─────────────────────────────────

/**
 * Aree dei documenti Alyante, nell'ordine in cui si leggono (dal contratto alla fattura). La condizione
 * e' sul codice del tipo di documento (MG36_CODDOCUM, es. AEC-FOR-FATD); i codici sono quelli trovati
 * in tutto Alyante il 28/12/2026; un tipo nuovo finisce in «Altri documenti» e non sparisce (oggi ci
 * vanno i DDT interni fra cantieri e magazzino AEC_DDTINT*, i resi AEC-FOR-RESO, i carichi di kit e
 * attrezzature: movimenti senza un valore economico per la commessa).
 * Nei LIKE nessun codice contiene "_" (che sarebbe un jolly). SAL e SIL del cliente restano separati:
 * il SIL e' lo stato interno, sommarlo al SAL contabilizzato conterebbe due volte lo stesso avanzamento.
 */
const AREE = [
  ['Contratti e ordini clienti', "LIKE 'AEC-CNT-CLI%'", "LIKE 'AEC-CLI-ORD%'"],
  ['SAL clienti', "LIKE 'CLI-SAL-%'"],
  ['SIL clienti', "LIKE 'CLI-SIL-%'"],
  ['Fatture attive', "LIKE 'AEC-CLI-FAT%'"],
  ['Note di credito a clienti', "LIKE 'AEC-CLI-NC%'", "LIKE 'AEC-C-NC%'"],
  ['Ricavi caricati a progetto', "LIKE 'AEC-RIC-PRJ%'"],
  ['Contratti fornitori', "LIKE 'AEC-CNT-FOR%'"],
  ['Richieste di acquisto', "LIKE 'AEC-RDA%'"],
  ['Ordini fornitori', "LIKE 'AEC-FOR-ORD%'"],
  // FOR-SALN-A = SAL avanzamento NEGATIVO: salvato in positivo, conDocumenti lo cambia di segno
  ['SAL fornitori', "LIKE 'FOR-SAL-%'", "LIKE 'FOR-SALN-%'"],
  ['DDT fornitori', "LIKE 'AEC-FOR-DDT%'", "LIKE 'AEC-FOR-DT-%'"],
  ['Fatture passive', "LIKE 'AEC-FOR-FAT%'", "LIKE 'AEC-FATRIT%'"],
  ['Note di credito da fornitori', "LIKE 'AEC-FOR-NC%'"],
  ['Paghe caricate a progetto', "LIKE 'AEC-PAG-PRJ%'"],
  ['Altri costi caricati a progetto', "LIKE 'AEC-COS-PRJ%'"],
];
const ALTRI = 'Altri documenti';
const quando = (condizioni) => condizioni.map((c) => 'd.DO11_DOCUM_MG36 ' + c).join(' OR ');
const AREA_SQL = 'CASE ' + AREE.map(([nome, ...c]) => `WHEN ${quando(c)} THEN '${nome}'`).join(' ') + ` ELSE '${ALTRI}' END`;
const ORDINE_SQL = 'CASE ' + AREE.map(([, ...c], i) => `WHEN ${quando(c)} THEN ${i + 1}`).join(' ') + ' ELSE 90 END';
const SEGNO_SQL = "CASE WHEN d.DO11_DOCUM_MG36 LIKE 'FOR-SALN-%' THEN -1 ELSE 1 END";

/** Le fatture e le note di credito, per lato: le viste delle fatture e delle scadenze ci lavorano sopra. */
const FATTURE = { clienti: ['Fatture attive', 'Note di credito a clienti'], fornitori: ['Fatture passive', 'Note di credito da fornitori'] };
const inElenco = (nomi) => nomi.map((n) => `'${n}'`).join(', ');

/**
 * Importo netto di un lato: le fatture in piu', le note di credito in meno. Le note di credito sono
 * quasi sempre salvate in positivo, ma qualcuna e' in negativo (AEC-FOR-NC fino a -8.548 il
 * 28/12/2026): ABS le toglie comunque, invece di sommarle per errore.
 */
const netto = (lato, campo = 'imponibile') =>
  `SUM(CASE area WHEN '${FATTURE[lato][0]}' THEN ${campo} WHEN '${FATTURE[lato][1]}' THEN -ABS(${campo}) ELSE 0 END)`;
const somma = (area, campo = 'imponibile') => `SUM(CASE WHEN area = '${area}' THEN ${campo} ELSE 0 END)`;

/**
 * CTE «doc»: un documento Alyante della commessa per riga, con area, controparte e importi. Stessi
 * collegamenti di queryDocumenti (DO24 -> DO11 -> DO13, MG36, CG44 -> CG16). Ragione sociale senza a
 * capo (in CG16 alcune finiscono con CR/LF). Importi mancanti = 0, cosi' le somme non diventano NULL;
 * il SAL negativo dei fornitori (FOR-SALN-*) entra col segno meno.
 * Verificato il 28/12/2026: in DO24 ogni documento e' legato una sola volta alla commessa, niente doppioni.
 */
const conDocumenti = (cod) => `WITH doc AS (
  SELECT d.DO11_DITTA_CG18 AS ditta, RTRIM(d.DO11_DOCUM_MG36) AS cod, RTRIM(t.MG36_DESCDOCUM) AS tipo,
    d.DO11_TIPOCF_CG44 AS tcf, d.DO11_CLIFOR_CG44 AS clifor, d.DO11_NUMDOC AS numero, RTRIM(d.DO11_NUMDOCORIG) AS numero_orig,
    d.DO11_DATADOC AS datadoc, d.DO11_CODPAG_CG62 AS codpag,
    ISNULL(RTRIM(REPLACE(REPLACE(a.CG16_RAGSOANAG, CHAR(13), ' '), CHAR(10), ' ')), '(senza nome)') AS controparte,
    ISNULL(tot.DO13_TOTIMPONIBILE, 0) * ${SEGNO_SQL} AS imponibile, ISNULL(tot.DO13_TOTDOCUMENTO, 0) * ${SEGNO_SQL} AS totale,
    ${AREA_SQL} AS area,
    ${ORDINE_SQL} AS ordine
  FROM DO24_DOCTESTAPROGE p
  JOIN DO11_DOCTESTATA d ON d.DO11_DITTA_CG18 = p.DO24_DITTA_CG18 AND d.DO11_NUMREG_CO99 = p.DO24_NUMREG_CO99
  LEFT JOIN DO13_DOCTOTALI tot ON tot.DO13_DITTA_CG18 = d.DO11_DITTA_CG18 AND tot.DO13_NUMREG_CO99 = d.DO11_NUMREG_CO99
  LEFT JOIN MG36_DOCUMENTI t ON t.MG36_CODDOCUM = d.DO11_DOCUM_MG36
  LEFT JOIN CG44_CLIFOR c ON c.CG44_DITTA_CG18 = d.DO11_DITTACF_CG44 AND c.CG44_TIPOCF = d.DO11_TIPOCF_CG44 AND c.CG44_CLIFOR = d.DO11_CLIFOR_CG44
  LEFT JOIN CG16_ANAGGEN a ON a.CG16_CODICE = c.CG44_CODICE_CG16
  WHERE RTRIM(p.DO24_CODPROGETTO) = '${cod}'
)`;

/**
 * Le rate (EF01_SCADENZE) di una fattura «f» della CTE doc: stessa ditta, cliente/fornitore, data
 * documento e numero. Il numero e' DO11_NUMDOC per i clienti (tcf 0) e quello del fornitore
 * (DO11_NUMDOCORIG) per i fornitori (tcf 1), come lo registra Alyante nelle scadenze.
 */
const STESSA_FATTURA = `s.EF01_DITTA_CG18 = f.ditta AND s.EF01_TIPOCF_CG44 = f.tcf AND s.EF01_CLIFOR_CG44 = f.clifor
    AND s.EF01_DATADOC = f.datadoc
    AND ((f.tcf = 0 AND s.EF01_NUMDOC = f.numero) OR (f.tcf = 1 AND RTRIM(s.EF01_NUMDOCORIG) = f.numero_orig))`;

/**
 * Quadro economico della commessa: una riga per area (contratti, ordini, SAL, DDT, fatture, note di
 * credito) con quanti documenti, quanti clienti/fornitori, il periodo e gli importi; in fondo il margine
 * sul fatturato = fatture attive - fatture passive, tutte e due al netto delle note di credito (imponibile).
 * E' la vista "a colpo d'occhio": dice quanto e' contrattualizzato, ordinato, avanzato e fatturato.
 */
const queryQuadro = (cod) => `${conDocumenti(cod)}
SELECT q.Voce, q.[N. documenti], q.[N. clienti/fornitori], q.Primo, q.Ultimo, q.Imponibile, q.[Totale con IVA]
FROM (
  SELECT ordine, area AS Voce, COUNT(*) AS [N. documenti], COUNT(DISTINCT controparte) AS [N. clienti/fornitori],
    CONVERT(date, MIN(datadoc)) AS Primo, CONVERT(date, MAX(datadoc)) AS Ultimo,
    SUM(imponibile) AS Imponibile, SUM(totale) AS [Totale con IVA]
  FROM doc GROUP BY ordine, area
  UNION ALL
  SELECT 99, 'Margine sul fatturato (attive - passive, al netto delle note di credito)', NULL, NULL, NULL, NULL,
    ${netto('clienti')} - ${netto('fornitori')}, ${netto('clienti', 'totale')} - ${netto('fornitori', 'totale')}
  FROM doc
) q
ORDER BY q.ordine`;

/**
 * Andamento mese per mese: fatturato attivo e passivo netti, margine del mese e progressivo, SAL dei
 * clienti, SAL e ordini dei fornitori (imponibile). Dal mese piu' recente; il progressivo somma dall'inizio della commessa.
 */
const queryMensile = (cod) => `${conDocumenti(cod)}
SELECT CONVERT(char(7), datadoc, 126) AS Mese,
  ${netto('clienti')} AS [Fatturato attivo], ${netto('fornitori')} AS [Fatturato passivo],
  ${netto('clienti')} - ${netto('fornitori')} AS [Margine del mese],
  SUM(${netto('clienti')} - ${netto('fornitori')}) OVER (ORDER BY CONVERT(char(7), datadoc, 126) ROWS UNBOUNDED PRECEDING) AS [Margine progressivo],
  ${somma('SAL clienti')} AS [SAL clienti], ${somma('SAL fornitori')} AS [SAL fornitori], ${somma('Ordini fornitori')} AS [Ordini fornitori],
  COUNT(*) AS [N. documenti]
FROM doc
WHERE datadoc IS NOT NULL
GROUP BY CONVERT(char(7), datadoc, 126)
ORDER BY Mese DESC`;

/**
 * Fornitori della commessa: per ognuno quanto ha a contratto, ordinato, avanzato a SAL e fatturato
 * (al netto delle note di credito), tutti imponibili, con il numero di documenti e il periodo.
 * Dal fornitore con piu' fatturato; a parita', piu' contratto.
 */
const queryFornitori = (cod) => `${conDocumenti(cod)}
SELECT controparte AS Fornitore, COUNT(*) AS [N. documenti],
  ${somma('Contratti fornitori')} AS Contratti, ${somma('Ordini fornitori')} AS Ordinato,
  ${somma('SAL fornitori')} AS SAL, ${netto('fornitori')} AS [Fatturato netto],
  CONVERT(date, MIN(datadoc)) AS Primo, CONVERT(date, MAX(datadoc)) AS Ultimo
FROM doc
WHERE tcf = 1
GROUP BY controparte
ORDER BY [Fatturato netto] DESC, Contratti DESC`;

/**
 * Fatture (e note di credito) di un lato con le loro rate: condizione di pagamento (CG62), quante
 * rate, quante aperte, quanto resta, prossima e ultima scadenza, e lo stato. «Senza scadenze» = in
 * Alyante la fattura non ha rate (es. compensata o ancora da registrare in contabilita').
 * @param {'clienti'|'fornitori'} lato
 */
function queryFatture(cod, lato) {
  const clienti = lato === 'clienti';
  const [fatta, daFare, resta] = clienti ? ['Incassata', 'Da incassare', 'Da incassare'] : ['Pagata', 'Da pagare', 'Da pagare'];
  return `${conDocumenti(cod)}
SELECT f.tipo AS Documento, ${clienti ? 'f.numero' : 'f.numero_orig'} AS Numero, CONVERT(date, f.datadoc) AS Data,
  f.controparte AS ${clienti ? 'Cliente' : 'Fornitore'}, f.imponibile AS Imponibile, f.totale AS [Totale con IVA],
  RTRIM(pg.CG62_DESCPAG) AS Pagamento, r.rate AS Rate, r.aperte AS [Rate aperte], r.resta AS [${resta}],
  CONVERT(date, r.prossima) AS [Prossima scadenza], CONVERT(date, r.ultima) AS [Ultima scadenza],
  CASE WHEN r.rate = 0 THEN 'Senza scadenze' WHEN r.aperte = 0 THEN '${fatta}' ELSE '${daFare}' END AS Stato
FROM doc f
OUTER APPLY (
  SELECT COUNT(*) AS rate, SUM(CASE WHEN s.EF01_INDSTATO_S = 0 THEN 1 ELSE 0 END) AS aperte,
    ISNULL(SUM(CASE WHEN s.EF01_INDSTATO_S = 0 THEN s.EF01_IMPEFF_S ELSE 0 END), 0) AS resta,
    MIN(CASE WHEN s.EF01_INDSTATO_S = 0 THEN s.EF01_SCADE_S END) AS prossima, MAX(s.EF01_SCADE_S) AS ultima
  FROM EF01_SCADENZE s
  WHERE ${STESSA_FATTURA}
) r
LEFT JOIN CG62_CONDPAGDES pg ON pg.CG62_CODPAG = f.codpag
WHERE f.area IN (${inElenco(FATTURE[lato])})
ORDER BY f.datadoc DESC, Numero DESC`;
}

/**
 * Rate ancora aperte (EF01_INDSTATO_S = 0) delle fatture della commessa, incassi e pagamenti insieme,
 * dalla piu' vecchia: prima le scadute. «Giorni» = giorni che mancano alla scadenza (negativo = scaduta
 * da tanti giorni).
 */
const queryScadenze = (cod) => `${conDocumenti(cod)}
SELECT CASE f.tcf WHEN 0 THEN 'Incasso' ELSE 'Pagamento' END AS Tipo,
  CONVERT(date, s.EF01_SCADE_S) AS Scadenza, DATEDIFF(day, CAST(GETDATE() AS date), s.EF01_SCADE_S) AS Giorni,
  CASE WHEN s.EF01_SCADE_S < CAST(GETDATE() AS date) THEN 'Scaduta' ELSE 'Da scadere' END AS Stato,
  f.controparte AS [Cliente/Fornitore], f.tipo AS Documento,
  CASE f.tcf WHEN 0 THEN CAST(f.numero AS varchar(40)) ELSE f.numero_orig END AS Numero,
  CONVERT(date, f.datadoc) AS [Data documento], s.EF01_NUMRATA AS Rata, s.EF01_TOTRATE AS [Su rate], s.EF01_IMPEFF_S AS Importo
FROM doc f
JOIN EF01_SCADENZE s ON ${STESSA_FATTURA}
WHERE f.area IN (${inElenco([...FATTURE.clienti, ...FATTURE.fornitori])}) AND s.EF01_INDSTATO_S = 0
ORDER BY s.EF01_SCADE_S, Tipo`;

/**
 * Riepilogo del protocollo DMS della commessa: per azienda (varchar_16 dell'indice) e direzione,
 * quanti protocolli, quanti file (ultima versione) e quanto pesano, il primo e l'ultimo. Stessa
 * scelta dei protocolli di queryProtocollo (daDove + condizioneCodici di src/protocollo.js).
 */
const queryRiepilogoProtocollo = (codice) => `SELECT ISNULL(NULLIF(LTRIM(RTRIM(i.varchar_16)), ''), '(senza azienda)') AS Azienda,
  CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'Entrata' ELSE 'Uscita' END AS Direzione,
  COUNT(DISTINCT o.IdObject) AS Protocolli, COUNT(d.FileName) AS [File], CAST(SUM(CAST(d.FileSize AS bigint)) / 1048576.0 AS decimal(12, 1)) AS MB,
  CONVERT(date, MIN(i.datetime_01)) AS Primo, CONVERT(date, MAX(i.datetime_01)) AS Ultimo
${daDove(`
JOIN Object_Index i ON i.IdObject = o.IdObject
LEFT JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}
  AND ${condizioneCodici([codice])}
GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(i.varchar_16)), ''), '(senza azienda)'), CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'Entrata' ELSE 'Uscita' END
ORDER BY Protocolli DESC, Azienda`;

/**
 * Le viste di un progetto (codice come in Viewpoint, es. 195-137-4), nell'ordine del menu. Una vista il
 * cui database non e' in TRAVASO_SQL_DATABASE non c'e'. `gruppo` = intestazione nel menu della pagina
 * (optgroup in public/estrazione.js). Le chiavi restano stabili: le query salvate e i test le usano.
 * @returns {{chiave:string, nome:string, gruppo:string, database:string, query:string}[]}
 */
export function vistePerCodice(codice) {
  const aly = databaseAlyante();
  const dms = databaseDms();
  const cod = codiceAlyante(codice);
  const viste = [];
  const vista = (gruppo, chiave, nome, database, query) => viste.push({ chiave, nome, gruppo, database, query });
  if (aly) {
    vista('Commessa', 'anagrafica', 'Anagrafica commessa', aly, queryAnagrafica(cod));
    vista('Commessa', 'quadro', 'Quadro economico', aly, queryQuadro(cod));
    vista('Commessa', 'mensile', 'Andamento mensile', aly, queryMensile(cod));
    vista('Documenti Alyante', 'documenti', 'Documenti Alyante', aly, queryDocumenti(cod));
    vista('Documenti Alyante', 'riepilogo', 'Riepilogo documenti Alyante', aly, queryRiepilogo(cod));
    vista('Clienti e fornitori', 'fornitori', 'Fornitori della commessa', aly, queryFornitori(cod));
    vista('Clienti e fornitori', 'fatture-attive', 'Fatture attive e incassi', aly, queryFatture(cod, 'clienti'));
    vista('Clienti e fornitori', 'fatture-passive', 'Fatture passive e pagamenti', aly, queryFatture(cod, 'fornitori'));
    vista('Clienti e fornitori', 'scadenze', 'Scadenze aperte', aly, queryScadenze(cod));
  }
  if (dms && !/aly/i.test(dms)) {
    vista('DMS', 'protocollo-entrata', 'Protocollo in entrata DMS', dms, queryProtocollo(codice, 'entrata'));
    vista('DMS', 'protocollo-uscita', 'Protocollo in uscita DMS', dms, queryProtocollo(codice, 'uscita'));
    vista('DMS', 'riepilogo-protocollo', 'Riepilogo protocollo DMS', dms, queryRiepilogoProtocollo(codice));
  }
  return viste;
}

// ── elenco per il menu ────────────────────────────────────────────────────
const MEMORIA_MS = 2 * 60_000;
let ricordato = null;     // { quando, dati }

/**
 * Progetti Viewpoint con le loro viste, ordinati per codice. Ricalcolato al massimo ogni 2 minuti
 * (`rifai` = subito): i progetti nuovi compaiono senza riavviare il Ponte.
 * @param {object} vfp  client Viewpoint (src/trimble/vfp.js)
 */
export async function elencoViste(vfp, { rifai = false } = {}) {
  if (!rifai && ricordato && Date.now() - ricordato.quando < MEMORIA_MS) return ricordato.dati;
  const { progetti, ambigui } = await progettiViewpoint(vfp, { escluse: CONFIG.protocollo.sediEscluse });
  const dati = {
    aggiornato: new Date().toISOString(),
    database: { alyante: databaseAlyante() || null, dms: databaseDms() || null },
    ambigui,
    progetti: [...progetti.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'it', { numeric: true }))
      .map(([codice, p]) => ({ codice, nome: p.nome, id: p.id, sede: p.sede, viste: vistePerCodice(codice) })),
  };
  ricordato = { quando: Date.now(), dati };
  return dati;
}

/** Per i test: dimentica l'elenco ricordato. */
export function _dimenticaViste() { ricordato = null; }
