// "><(((º> sabusabu <º)))><"
// Schema dei database per la pagina «Schema database» (public/schema.html), richiesta dell'utente del
// 22/12/2026: "dammi lo schema dei db con la spiegazione di ogni cartella ... inseriscilo all'interno
// di ponte trimble per renderlo consultabile più facilmente".
//
// L'elenco delle tabelle si legge dal vivo (sys.tables + sys.partitions, solo lettura), cosi' una tabella
// nuova compare da sola. Ogni tabella ha:
//   - il modulo (Alyante: le prime due lettere del nome, es. DO = documenti; DMS: la parte prima del "_");
//   - una spiegazione. Due livelli, detti chiaramente nella pagina:
//       "verificata" = scritta guardando colonne e dati veri (le tabelle usate dal Ponte e le principali);
//       "dal nome"   = ricavata dal nome della tabella e dal modulo: un'indicazione, da confermare.
// Le colonne di una tabella si chiedono a parte (elencoColonne), solo per una tabella che esiste.
import { conDatabase, eseguiQueryUtente } from './sorgenti/sql.js';

// ── moduli ───────────────────────────────────────────────────────────────
// Alyante (TeamSystem): prefisso di due lettere -> area. Le aree segnate «(da verificare)» sono dedotte
// dai nomi delle tabelle, non da una documentazione.
const MODULI_ALYANTE = {
  CG: ['Contabilità generale e anagrafiche', 'Anagrafiche generali (CG16), clienti e fornitori (CG44), comuni, conti, codici IVA, pagamenti, ditte.'],
  DO: ['Documenti', 'Ciclo attivo e passivo: ordini, DDT, fatture, note di credito, SAL e contratti. Testata DO11, totali DO13, legame al progetto DO24.'],
  MG: ['Magazzino e articoli', 'Articoli (MG66), descrizioni, depositi, causali, tipi di documento (MG36), dati di clienti e fornitori per il magazzino.'],
  PD: ['Progetti e commesse', 'Anagrafica delle commesse (PD68_PROGETTI), tipi e stati dei progetti, registro delle modifiche (PD0O).'],
  VC: ['Verticale costruzioni (da verificare)', 'Tabelle della verticale edilizia: contratti (VC04), elenco prezzi e articoli (VC02), carburanti e altro.'],
  FW: ['Framework dell\'applicazione', 'Impostazioni interne di Alyante: componenti, parametri, griglie. Non contengono dati di commessa.'],
  _V: ['Viste personalizzate (interne)', 'Tabelle con nome a codice (GUID) create dall\'applicazione per configurazioni personalizzate.'],
  RE: ['Report ed elaborazioni (da verificare)', 'Elaborazioni pianificate e appoggi dei report.'],
  IE: ['Import / export (da verificare)', 'Strutture e mappature per scambio dati con altri sistemi.'],
  CO: ['Contatti e registrazioni (da verificare)', 'Tipi di contatto, anagrafiche di contatto, master dei documenti registrati (CO99).'],
  CI: ['Contabilità analitica (da verificare)', 'Configurazione delle entità e movimenti di contabilità industriale.'],
  EV: ['Estensioni EVO (da verificare)', 'Tabelle EVO: personalizzazioni e moduli aggiuntivi.'],
  VG: ['Verticale (da verificare)', 'Parametri di un modulo verticale; vuote in questa installazione.'],
  FA: ['Fatturazione (da verificare)', 'Parametri di fatturazione e lotti.'],
  GP: ['Integrazioni (da verificare)', 'Log e punti di ingresso di integrazioni.'],
  BU: ['Budget', 'Anagrafiche e tabelle del budget.'],
  GM: ['Attività e regole commerciali (da verificare)', 'Attività e regole di sconto.'],
  GD: ['Distinte (da verificare)', 'Tipi di distinta e destinazioni; vuote in questa installazione.'],
  EF: ['Effetti e scadenze', 'Scadenze di incasso e pagamento, distinte di effetti.'],
  LI: ['Listini', 'Listini di vendita e acquisto.'],
  MO: ['Produzione (da verificare)', 'Materie, cicli e revisioni.'],
  EB: ['Banche', 'Conti banca e collegamenti con i servizi bancari.'],
  CM: ['Categorie commerciali (da verificare)', 'Categorie e collegamenti; vuote in questa installazione.'],
  HM: ['Archivio documentale interno (da verificare)', 'Cartelle e modelli di documenti gestiti da Alyante.'],
  IF: ['Leasing e finanziamenti (da verificare)', 'Tipi e spese accessorie dei contratti di leasing.'],
  LP: ['Servizi esterni (da verificare)', 'Fornitori di servizi e tipi.'],
  PA: ['Provvigioni e royalty (da verificare)', 'Vuote in questa installazione.'],
  PS: ['Parametri di servizio (da verificare)', 'Parametri e riferimenti documentali.'],
  CN: ['Composizioni (da verificare)', 'Indici di materiali e composizioni.'],
  DC: ['Collegamenti con progetti (da verificare)', 'Voci e corrispondenze con i progetti; vuote.'],
  ST: ['Statistiche', 'Anagrafiche e risultati statistici.'],
  SE: ['Esportazioni (da verificare)', 'Parametri generali ed export clienti; vuote.'],
  LE: ['Servizi e richieste dati (da verificare)', 'Servizi e richieste di dati verso l\'esterno.'],
  PC: ['Piano dei conti', 'Descrizioni e stati del piano dei conti (PC03_ANAGPDC).'],
  IN: ['Documenti di integrazione (da verificare)', 'Testate di documenti importati.'],
  TP: ['Cruscotti (da verificare)', 'Configurazione di widget e contesti.'],
  CT: ['Rivalutazioni (da verificare)', 'Parametri e raggruppamenti di rivalutazione.'],
  CS: ['Cespiti', 'Anagrafica dei cespiti (CS04) e ammortamenti.'],
  CP: ['CAP, comuni e indirizzi', 'Regioni, comuni, CAP e abbreviazioni degli indirizzi.'],
  EC: ['Estratto conto (da verificare)', 'Movimenti di estratto conto.'],
  AP: ['Modelli e traduzioni (da verificare)', 'Modelli di stampa e tabelle di traduzione.'],
  IL: ['Marche e famiglie di articoli (da verificare)', 'Marche e famiglie.'],
  RF: ['Rifiuti (da verificare)', 'Codici CER e stati fisici, per i formulari dei rifiuti.'],
  AU: ['Invii automatici (da verificare)', 'Configurazione ed errori di invio.'],
  NU: ['Tabella di numeri', 'Tabella tecnica con numeri progressivi, usata dalle query interne.'],
};

// DMS (TeamSystem Enterprise DMS): famiglia = parte del nome prima del primo "_".
const MODULI_DMS = {
  Object: ['Documenti archiviati', 'Il cuore del DMS: ogni documento è un oggetto (Object_Object) con i suoi indici (Object_Index), i file (Object_Doc) e i legami con altri oggetti (Object_Linkage).'],
  Class: ['Classi documentali', 'I tipi di documento (es. «COSEDIL - COMUNICAZIONI IN ENTRATA») e gli attributi che ciascuno ha.'],
  Attr: ['Attributi', 'Definizione dei campi (attributi) che le classi usano, es. Protocollo, Data documento, Progetto.'],
  Security: ['Permessi', 'Utenti, gruppi e permessi su classi e stati.'],
  Log: ['Registro attività', 'Registro di tutte le operazioni: oltre 52 milioni di righe.'],
  History: ['Storico azioni sui documenti', 'Chi ha fatto cosa su ogni documento.'],
  Tree: ['Alberi di consultazione', 'Strutture ad albero con cui gli utenti sfogliano l\'archivio.'],
  Workflow: ['Flussi approvativi', 'Workflow e azioni sui documenti.'],
  Extension: ['Estensioni', 'Flag e sottoscrizioni delle estensioni.'],
  Service: ['Servizi di importazione', 'Importazione automatica da cartelle, barcode e PDF.'],
  Language: ['Lingue', 'Testi tradotti dell\'interfaccia.'],
  CMS: ['Pubblicazione', 'Pubblicazione di documenti su portale.'],
  RemoteCS: ['Conservazione sostitutiva', 'Invii e schede del servizio di conservazione.'],
  Catalog: ['Cataloghi', 'Raggruppamenti di classi e permessi.'],
  xt: ['Protocollo (estensione)', 'Tabelle dell\'estensione di protocollo e protocollo informatico.'],
  Temp: ['Appoggi temporanei', 'Tabelle di lavoro, vuote.'],
  Cart: ['Carrello documenti (da verificare)', 'Documenti messi da parte dagli utenti per scaricarli o stamparli insieme.'],
  Fingerprint: ['Dispositivi riconosciuti (da verificare)', 'Impronte dei dispositivi da cui gli utenti accedono.'],
  FileExtensions: ['Estensioni dei file', 'Elenco dei tipi di file (estensioni) che il DMS conosce.'],
  Key: ['Chiavi', 'Chiavi interne dell\'applicazione (anche di cifratura): non contengono documenti.'],
  InfoCS: ['Informazioni di conservazione (da verificare)', 'Dati dei documenti inviati in conservazione.'],
  Polyedro: ['Collegamento Polyedro (da verificare)', 'Attributi e soggetti scambiati con la piattaforma TeamSystem Polyedro.'],
  Event: ['Eventi', 'Eventi del sistema e tracce di accesso al sito.'],
  Search: ['Ricerche salvate (da verificare)', 'Contesti e filtri di ricerca per utente.'],
  Mail: ['Posta', 'Configurazione dell\'invio e della ricezione di e-mail.'],
  System: ['Funzioni di sistema', 'Funzioni usate dagli attributi: protocollo, costanti, GUID, barcode.'],
  Cache: ['Cache', 'Testi e XML tenuti in memoria dall\'applicazione.'],
  Site: ['Sito', 'Impostazioni del sito web del DMS.'],
  Module: ['Moduli attivi', 'Moduli del DMS installati.'],
  Schema: ['Versione dello schema', 'Versione della struttura del database.'],
  Todo: ['Attività da fare', 'Scadenze e azioni assegnate dai workflow.'],
  User: ['Sessioni utente', 'Cookie di accesso degli utenti.'],
  WhiteList: ['Indirizzi ammessi', 'Siti web ammessi dal DMS.'],
  Dossier: ['Fascicoli', 'Configurazione delle azioni sui fascicoli.'],
  Stamp: ['Timbri', 'Configurazione dei timbri sui documenti.'],
  Relation: ['Relazioni', 'Relazioni fra documenti; vuote.'],
  Barcode: ['Barcode', 'Stampa etichette e coda di caricamento da barcode; vuote.'],
  UploadManager: ['Caricamenti', 'Caricamenti da e-mail e da web; vuote.'],
  Encryption: ['Cifratura', 'Attributi e chiavi di cifratura; vuote.'],
};

// ── tabelle spiegate a mano ──────────────────────────────────────────────
// v = verificata sui dati (colonne e righe guardate il 22/12/2026); senza v = dal nome.
const SPIEGATE = {
  // Alyante
  PD68_PROGETTI: ['Anagrafica delle commesse: codice (PD68_CODPROG, es. 195-137_4), descrizione, cliente, date di inizio, fine e chiusura, stato, tipo. Una commessa può esistere in più ditte.', true],
  DO11_DOCTESTATA: ['Testata dei documenti: ditta, numero di registrazione, tipo di documento (DO11_DOCUM_MG36), numero e data, cliente o fornitore, pagamento, note.', true],
  DO13_DOCTOTALI: ['Totali dei documenti: imponibile, IVA, totale documento, sconti, ritenute. Si unisce a DO11 per ditta e numero di registrazione.', true],
  DO24_DOCTESTAPROGE: ['Legame documento → progetto: per ogni documento (ditta + numero di registrazione) il codice progetto (DO24_CODPROGETTO). Serve per i documenti di una commessa.', true],
  DO12_DOCTESTARIF: ['Riferimenti dei documenti (documenti collegati, ordini di origine).'],
  DO71_DOCTESTASTATO: ['Stato dei documenti (evaso, aperto, bloccato).'],
  DO73_DOCCONTROPARTITE: ['Contropartite contabili dei documenti.'],
  DO23_DOCTESTARATEI: ['Ratei e risconti dei documenti.'],
  DO17_DOCTESTAPERS: ['Campi personalizzati della testata dei documenti.'],
  DO18_DOCTESORD: ['Dati d\'ordine della testata.'],
  DO01_TIPIDOC: ['Tipi di documento (configurazione).'],
  MG36_DOCUMENTI: ['Tipi di documento: codice (es. AEC-FOR-ORD) e descrizione (es. ORDINE FORNITORE).', true],
  MG66_ANAGRART: ['Anagrafica degli articoli.'],
  MG87_ARTDESC: ['Descrizioni estese degli articoli.'],
  CG44_CLIFOR: ['Clienti e fornitori per ditta: tipo (cliente/fornitore), codice, collegamento all\'anagrafica generale (CG44_CODICE_CG16), pagamento, conto.', true],
  CG16_ANAGGEN: ['Anagrafica generale di persone e società: ragione sociale (CG16_RAGSOANAG), indirizzo, partita IVA, codice fiscale, contatti.', true],
  CG01_ANAGCOMUNI: ['Comuni italiani.'],
  CG1K_INDANAG: ['Indirizzi delle anagrafiche.'],
  PD0O_LOGPROGETTI: ['Registro delle modifiche ai progetti.'],
  PD1D_TIPIPROGETTI: ['Tipi di progetto.'],
  VC04_ANAGCONTRATTI: ['Anagrafica dei contratti.'],
  VC02_ARTICOLIEPU: ['Articoli dell\'elenco prezzi unitari.'],
  CS04_ANAGCESPITE: ['Anagrafica dei cespiti.'],
  PC03_ANAGPDC: ['Piano dei conti.'],
  EF01_SCADENZE: ['Scadenze di incasso e pagamento.'],
  CO99_MASTERDOC: ['Master dei documenti registrati.'],
  NUMBERS: ['Tabella tecnica di numeri progressivi (1 milione di righe), usata dalle query interne.'],
  // DMS
  Object_Object: ['Un record per documento archiviato: identificativo (IdObject) e classe (IdClass → Class_Class).', true],
  Object_Index: ['Indici del documento: titolo (oggetto) e campi della classe. Per il protocollo: varchar_35 = numero di protocollo, datetime_01 = data documento, varchar_16 = azienda.', true],
  Object_Doc: ['File del documento: nome (FileName), dimensione, MD5, versione (IdDoc = CurrentVersion è l\'ultima). Il contenuto del file NON è qui: sta nella cartella archivio del server.', true],
  Object_Linkage: ['Legami fra documenti: un documento (IdParent) punta a un altro (IdChild) per un attributo (IdAttr). IdAttr 53 = «Progetto», cioè la commessa.', true],
  Class_Class: ['Classi documentali: nome (ClassName), es. «COSEDIL - COMUNICAZIONI IN ENTRATA».', true],
  Class_Attr: ['Attributi di ogni classe e in quale colonna di Object_Index finiscono.', true],
  Attr_Attr: ['Definizione degli attributi (nome, tipo).', true],
  Log_Log: ['Registro di tutte le operazioni del DMS.', true],
  History_ObjectActions: ['Storico delle azioni sui documenti.'],
  Tree_Node: ['Nodi degli alberi di consultazione.'],
  Service_FileImport: ['Importazione automatica da cartella: percorso configurato E:\\TeamSystem Software\\Import\\TEST.', true],
  Offline_MountPoint: ['Volumi offline dell\'archivio: vuota, quindi nessun volume esterno configurato.', true],
  System_Function: ['Funzioni di sistema usate dagli attributi (protocollo, costanti, GUID, barcode).', true],
};

// Parole frequenti nei nomi delle tabelle -> italiano chiaro (per le spiegazioni «dal nome»).
const PAROLE = [
  ['DOCTESTATA', 'testata documenti'], ['DOCTESTA', 'testata documenti'], ['DOCCORPO', 'righe documenti'], ['CORPO', 'righe'],
  ['TOTALI', 'totali'], ['CLIFOR', 'clienti e fornitori'], ['ANAGGEN', 'anagrafica generale'], ['ANAGRART', 'anagrafica articoli'],
  ['ANAG', 'anagrafica '], ['ART', 'articoli '], ['PROGETTI', 'progetti'], ['PROGE', 'progetti'], ['PROG', 'progetti '],
  ['CONTRATTI', 'contratti'], ['SCADENZE', 'scadenze'], ['PARAM', 'parametri '], ['CONFIG', 'configurazione '], ['CONF', 'configurazione '],
  ['TIPI', 'tipi '], ['LOG', 'registro '], ['STATI', 'stati '], ['STATO', 'stato '], ['DESCR', 'descrizioni '], ['DESC', 'descrizioni '],
  ['DOCUM', 'documenti '], ['DOC', 'documenti '], ['RIF', 'riferimenti '], ['DITTA', 'ditta '], ['BANCHE', 'banche '], ['BANCA', 'banca '],
  ['COMUNI', 'comuni'], ['LISTINI', 'listini'], ['LIST', 'listini '], ['MOV', 'movimenti '], ['CAUS', 'causali '], ['DEPOS', 'depositi '],
  ['CESPITE', 'cespiti'], ['FORN', 'fornitori '], ['CLI', 'clienti '], ['IVA', 'IVA '], ['PAG', 'pagamenti '], ['PERS', 'personalizzazioni '],
];

function dalNome(nome) {
  // DO11_DOCTESTATA -> "DOCTESTATA"; Object_Index -> "Index"
  const parte = nome.includes('_') ? nome.slice(nome.indexOf('_') + 1) : nome;
  let resto = parte.toUpperCase();
  const pezzi = [];
  for (const [chiave, testo] of PAROLE) {
    if (resto.includes(chiave)) { pezzi.push(testo.trim()); resto = resto.replace(chiave, ' '); }
  }
  return pezzi.length ? 'Dal nome: ' + [...new Set(pezzi)].join(', ') + '.' : '';
}

/** Alyante, DMS o altro, dal nome del database (stesse regole di src/viste.js e databaseDms). */
export const tipoDatabase = (db) => (/aly/i.test(db) ? 'alyante' : /dms/i.test(db) ? 'dms' : 'altro');

function moduloDi(tipo, nome) {
  if (tipo === 'dms') return nome.includes('_') ? nome.slice(0, nome.indexOf('_')) : nome;
  if (tipo === 'alyante') return nome.slice(0, 2).toUpperCase();
  return nome.includes('_') ? nome.slice(0, nome.indexOf('_')) : nome.slice(0, 2);
}

// ── lettura dal vivo, con 10 minuti di memoria per database ─────────────
const MEMORIA_MS = 10 * 60_000;
const ricordati = new Map();   // database -> { quando, dati }

/**
 * Tabelle del database con righe, numero di colonne, modulo e spiegazione; moduli con i totali.
 * @param {string} database  uno di TRAVASO_SQL_DATABASE (lo controlla conDatabase)
 */
export async function schemaDatabase(database, { rifai = false } = {}) {
  const r = ricordati.get(database);
  if (!rifai && r && Date.now() - r.quando < MEMORIA_MS) return r.dati;
  const { righe } = await conDatabase(database, () => eseguiQueryUtente(`SELECT s.name AS schema_nome, t.name AS nome,
  (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)) AS righe,
  (SELECT COUNT(*) FROM sys.columns c WHERE c.object_id = t.object_id) AS colonne
FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id
ORDER BY t.name`, 20000));
  const tipo = tipoDatabase(database);
  const nomiModuli = tipo === 'dms' ? MODULI_DMS : tipo === 'alyante' ? MODULI_ALYANTE : {};
  const moduli = new Map();
  const tabelle = righe.map((t) => {
    const modulo = moduloDi(tipo, t.nome);
    const m = moduli.get(modulo) || { codice: modulo, tabelle: 0, conDati: 0, righe: 0 };
    m.tabelle += 1;
    if (Number(t.righe) > 0) m.conDati += 1;
    m.righe += Number(t.righe) || 0;
    moduli.set(modulo, m);
    const [spiegazione, verificata] = SPIEGATE[t.nome] || [dalNome(t.nome), false];
    return { nome: t.nome, schema: t.schema_nome, modulo, righe: Number(t.righe) || 0, colonne: Number(t.colonne) || 0, spiegazione, verificata: Boolean(verificata) };
  });
  const dati = {
    database, tipo, aggiornato: new Date().toISOString(),
    moduli: [...moduli.values()]
      .map((m) => ({ ...m, nome: nomiModuli[m.codice]?.[0] || '', descrizione: nomiModuli[m.codice]?.[1] || '' }))
      .sort((a, b) => b.righe - a.righe),
    tabelle,
  };
  ricordati.set(database, { quando: Date.now(), dati });
  return dati;
}

/**
 * Colonne di una tabella (nome, tipo, lunghezza, null ammesso, chiave primaria). La tabella deve
 * esistere nello schema letto: cosi' il nome che finisce nella query non viene mai dall'utente.
 */
export async function elencoColonne(database, tabella) {
  const schema = await schemaDatabase(database);
  const t = schema.tabelle.find((x) => x.nome === tabella);
  if (!t) throw new RangeError('tabella non trovata in ' + database + ': ' + tabella);
  const nome = t.nome.replace(/'/g, "''");
  const { righe } = await conDatabase(database, () => eseguiQueryUtente(`SELECT c.name AS colonna, ty.name AS tipo, c.max_length AS lunghezza,
  c.is_nullable AS vuota_ammessa,
  CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
    WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id AND ic.column_id = c.column_id) THEN 1 ELSE 0 END AS chiave
FROM sys.columns c JOIN sys.types ty ON ty.user_type_id = c.user_type_id
WHERE c.object_id = OBJECT_ID(N'${nome}')
ORDER BY c.column_id`, 2000));
  return { database, tabella: t.nome, spiegazione: t.spiegazione, colonne: righe.map((c) => ({
    nome: c.colonna, tipo: c.tipo, lunghezza: Number(c.lunghezza), vuota: Boolean(Number(c.vuota_ammessa)), chiave: Boolean(Number(c.chiave)),
  })) };
}

/** Per i test. */
export function _dimenticaSchema() { ricordati.clear(); }
