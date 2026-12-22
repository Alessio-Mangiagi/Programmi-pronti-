// "><(((º> sabusabu <º)))><"
// Viste per progetto della pagina «Estrazione SQL» (richiesta dell'utente del 22/12/2026: "crea delle
// viste per ogni progetto e mettile in un menù"). Non sono VIEW di SQL Server: crearle sarebbe una
// scrittura, e il Ponte legge soltanto. Sono query pronte, una per progetto e per argomento:
//   - Anagrafica commessa   (Alyante, PD68_PROGETTI)
//   - Documenti Alyante     (ordini, DDT, fatture, SAL, contratti della commessa: DO24 -> DO11)
//   - Riepilogo documenti   (gli stessi documenti Alyante raggruppati per tipo, con conteggi e totali)
//   - Protocollo DMS        (protocollo in entrata e in uscita della commessa, con i file)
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

/** Protocollo in entrata e in uscita della commessa dal DMS, un file per riga (solo l'ultima versione). */
const queryProtocollo = (codice) => `SELECT
  CASE WHEN c.ClassName LIKE '%IN ENTRATA%' THEN 'Entrata' ELSE 'Uscita' END AS Direzione,
  LTRIM(RTRIM(i.varchar_35)) AS Protocollo, i.datetime_01 AS [Data documento],
  CAST(i.Title AS nvarchar(400)) AS Oggetto, LTRIM(RTRIM(i.varchar_16)) AS Azienda,
  d.FileName AS [File], d.FileSize AS Byte
${daDove(`
JOIN Object_Index i ON i.IdObject = o.IdObject
JOIN Object_Doc d ON d.IdObject = o.IdObject AND d.IdDoc = d.CurrentVersion`)}
  AND ${condizioneCodici([codice])}
ORDER BY i.datetime_01 DESC, o.IdObject, d.FileName`;

/**
 * Le viste di un progetto (codice come in Viewpoint, es. 195-137-4). Una vista il cui database non
 * e' in TRAVASO_SQL_DATABASE non c'e'.
 * @returns {{chiave:string, nome:string, database:string, query:string}[]}
 */
export function vistePerCodice(codice) {
  const aly = databaseAlyante();
  const dms = databaseDms();
  const cod = codiceAlyante(codice);
  const viste = [];
  if (aly) {
    viste.push({ chiave: 'anagrafica', nome: 'Anagrafica commessa', database: aly, query: queryAnagrafica(cod) });
    viste.push({ chiave: 'documenti', nome: 'Documenti Alyante', database: aly, query: queryDocumenti(cod) });
    viste.push({ chiave: 'riepilogo', nome: 'Riepilogo documenti Alyante', database: aly, query: queryRiepilogo(cod) });
  }
  if (dms && !/aly/i.test(dms)) viste.push({ chiave: 'protocollo', nome: 'Protocollo DMS', database: dms, query: queryProtocollo(codice) });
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
