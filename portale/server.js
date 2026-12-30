// Portale Suite Cosedil — server zero-dipendenze (solo moduli core Node).
// - Serve il portale e la pagina di amministrazione.
// - Login utenti (hash scrypt) con sessione firmata via cookie (stateless HMAC).
// - Registra gli accessi: chi apre/avvia quale programma, con data e ora.
//
// Avvio:  node server.js   (oppure doppio click su avvia.bat)
// Config: variabili d'ambiente PORT (default 8080) e HOST (default 127.0.0.1).

'use strict';

const http = require('http');
const https = require('https');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, execFile, execFileSync } = require('child_process');
// Dialogo con le altre app della suite (token di servizio, registro commesse):
// stesso modulo che usano Lettore DDT, Analista Dati e Ponte Trimble.
const suite = require(path.join(__dirname, '..', 'shared', 'suite', 'suite_link.js'));
// Programmi online (Vercel): biglietti d'ingresso firmati e copia degli utenti. Vedi online.js.
const online = require('./online');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '..');          // cartella "prototipo suite"
const PAGES_DIR = path.join(__dirname, 'pages');     // pagine HTML
const ASSETS_DIR = path.join(__dirname, 'assets');   // css / js / font
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const UTENTI_FILE = path.join(DATA_DIR, 'utenti.json');
const ACCESSI_FILE = path.join(DATA_DIR, 'accessi.log');   // NDJSON append-only
const SECRET_FILE = path.join(DATA_DIR, '.session-secret'); // chiave HMAC sessioni
const LOG_FILE = path.join(DATA_DIR, 'server.log');         // errori runtime
const IP_ADMIN_FILE = path.join(DATA_DIR, 'ip-admin.json'); // regole IP -> admin per-app
const WARM_FILE = path.join(DATA_DIR, 'warm.json');        // app da avviare "a caldo"
const APP_EXTRA_FILE = path.join(DATA_DIR, 'app-extra.json'); // programmi aggiunti dagli admin
const AVVISI_FILE = path.join(DATA_DIR, 'avvisi.json');    // avvisi dei programmi per gli admin
// Cartella di arrivo degli avvisi: le app ci lasciano un file JSON ciascuno
// (shared/avvisi). Passata alle app lanciate dal portale come SUITE_AVVISI_DIR.
const AVVISI_IN = process.env.SUITE_AVVISI_DIR ? path.resolve(process.env.SUITE_AVVISI_DIR) : path.join(DATA_DIR, 'avvisi-in');
const CONTATTI_FILE = path.join(DATA_DIR, 'contatti.json');  // { "emailAdmin": "..." }

// Casella dell'amministratore a cui l'assistente e la pagina di login mandano
// chi ha bisogno di una persona. Variabile ADMIN_EMAIL, altrimenti
// data/contatti.json; riletta a ogni richiesta, così si cambia senza riavvio.
// Un valore che non sembra un indirizzo vale come assente.
function emailAdmin() {
  let v = process.env.ADMIN_EMAIL || '';
  if (!v) {
    try { v = String(JSON.parse(fs.readFileSync(CONTATTI_FILE, 'utf8')).emailAdmin || ''); } catch { v = ''; }
  }
  v = v.trim();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) ? v : '';
}

// Eventi massimi conservati. Alzato quando le app hanno iniziato a scrivere nel
// registro le loro azioni (es. ogni DDT convertito), non solo aperture e login.
const ACCESSI_CAP = 20000;
const SESSION_MS = 8 * 60 * 60 * 1000;
const MIN_PW_LEN = 8;
// Username dell'admin creato al primo avvio (la password è casuale, vedi ensureData).
const ADMIN_INIZIALE = process.env.ADMIN_USER || 'admin';
const LOG_MAX_BYTES = 5 * 1024 * 1024;   // server.log: oltre questa taglia si ruota

// HTTPS opzionale. Su HTTP le password viaggiano in chiaro sulla LAN: chi vuole
// cifrare mette un certificato (anche interno) e avvia con
//   set TLS_CERT=C:\certs\portale.crt & set TLS_KEY=C:\certs\portale.key
// Il cookie di sessione prende il flag Secure solo qui: metterlo su HTTP
// significherebbe che il browser non lo rimanda più e nessuno resta loggato.
const TLS_CERT = process.env.TLS_CERT || '';
const TLS_KEY = process.env.TLS_KEY || '';
// "><(((º> sabusabu <º)))><"
const TLS_ON = !!(TLS_CERT && TLS_KEY);
// Indirizzi a sottodominio, per il server con reverse proxy (deploy/Caddyfile).
// Con SUITE_DOMINIO=esempio.lan ogni app vive su https://<cartella>.esempio.lan
// (https://scadenzario.esempio.lan, https://lettore-ddt.esempio.lan...) e il
// portale su https://portale.esempio.lan. Senza, tutto resta host:porta.
// SUITE_SCHEMA=http solo se il proxy non fa TLS (sconsigliato: password in chiaro).
const SUITE_DOMINIO = String(process.env.SUITE_DOMINIO || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
if (SUITE_DOMINIO && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(SUITE_DOMINIO)) {
  console.error(`SUITE_DOMINIO non valido: "${SUITE_DOMINIO}" (atteso un nome come "esempio.lan").`);
  process.exit(1);
}
const SUITE_SCHEMA = process.env.SUITE_SCHEMA === 'http' ? 'http' : 'https';
const PORTALE_PUBBLICO = SUITE_DOMINIO ? `${SUITE_SCHEMA}://portale.${SUITE_DOMINIO}` : '';

// Anche dietro reverse proxy che termina TLS il cookie va marcato Secure.
const COOKIE_SECURE = TLS_ON || process.env.COOKIE_SECURE === '1'
  || (!!SUITE_DOMINIO && SUITE_SCHEMA === 'https');

// Tentativi di login falliti: soglia e finestra di blocco.
// Due contatori: per utente+IP (15) e per solo IP (50). Il primo protegge il
// singolo account; il secondo ferma chi dallo stesso PC prova qualche tentativo
// su OGNI username — senza, il limite per-account non limitava niente.
// 15 e non 5: con 5 si bloccava chi aveva solo il blocco maiuscole inserito.
// Quello per IP resta ben sopra, così non scatta prima di quello per account.
const LOGIN_MAX_FAIL = 15;
const LOGIN_MAX_FAIL_IP = 50;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

// Registro delle app della suite.
// Campi extra usati SOLO dall'assistente (vedi "Assistente della suite"):
//   kw        — parole e frasi con cui la gente nomina l'app (anche a sproposito).
//   dettaglio — risposta lunga a "cosa fa X?"; il campo desc resta quello della card.
// fai   — l'attività come la direbbe chi lavora ("Trasformare una bolla in Excel"):
//         è il titolo della scheda nella home degli utenti.
// guida — due righe su cosa serve e cosa succede dentro l'app: il suggerimento
//         che compare passando sopra la scheda.
// principale — true per le app di punta (InCampo, SkyTower): nella home degli
//         utenti stanno in alto, in grande, sopra tutte le altre.
//
// comprende / dentro (09/11/2026, "DDT e Magazzino"): un programma per chi lo usa può contenerne un
// altro. 'ddt' comprende 'magazzino': una tessera sola, che vede chi è abilitato all'uno O all'altro
// (accessoApp); 'magazzino' sta dentro 'ddt': niente tessera in home né voce nell'assistente, ma l'id
// resta nel registro per abilitazioni, "da fare", importazione commesse e avvio interno. Il Lettore
// DDT avvia da sé il Magazzino e lo mostra sotto /magazzino/ del suo indirizzo.
const APPS = [
  {
    id: 'ddt',
    nome: 'DDT e Magazzino',
    sottotitolo: 'Bolle in Excel, giacenze e mezzi',
    fai: 'Leggere le bolle e gestire il magazzino',
    guida: 'All’ingresso scegli la commessa. Carichi il PDF della bolla e scarichi l’Excel: PDF ed Excel vanno in SkyTower e i materiali entrano subito in magazzino. Dalla barra in alto passi al Magazzino: giacenze, mezzi e scansioni anche dal telefono.',
    desc: 'Converte i documenti di trasporto (DDT) da PDF a Excel e tiene il magazzino: i materiali delle bolle diventano carichi del cantiere, giacenze e mezzi si cercano con il codice a barre. Tutto nella commessa scelta all’ingresso, con archivio in SkyTower.',
    porta: 5050,
    dir: 'lettore-ddt',
    launch: 'avvia.vbs',
    tipo: 'Node.js + Python',
    comprende: ['magazzino'],
    kw: ['ddt e magazzino', 'lettore ddt', 'lettore', 'ddt suite', 'ddt', 'documento di trasporto', 'documenti di trasporto', 'bolla', 'bolle',
      'excel', 'xlsx', 'foglio di calcolo', 'template', 'fornitore', 'fornitori', 'trasporto',
      'magazzino', 'magazzino operativo', 'giacenza', 'giacenze', 'scorta', 'scorte', 'codice a barre', 'barcode',
      'qr', 'etichetta', 'etichette', 'scanner', 'materiale', 'materiali', 'mezzi', 'mezzo', 'nolo',
      'deposito', 'inventario', 'carico', 'scarico', 'ubicazione'],
    dettaglio: 'È un programma solo con due sezioni. Nel Lettore DDT carichi i documenti di trasporto in PDF e li trasformi in fogli Excel, con i template di estrazione per ogni fornitore. Nel Magazzino vedi dove sta il materiale e quanto ce n\'è, e dove stanno i mezzi, scansionando il codice a barre anche con la fotocamera del telefono. La commessa la scegli una volta all\'ingresso: il PDF e l\'Excel di ogni bolla finiscono in SkyTower e i materiali diventano subito carichi del cantiere in magazzino.',
  },
  {
    id: 'agente',
    nome: 'Analista Dati',
    sottotitolo: 'Domande sui dati, risposte con AI',
    fai: 'Fare una domanda sui dati aziendali',
    guida: 'Scrivi la domanda come la faresti a un collega, per esempio «fatturato per cantiere nel 2025». Ricevi tabelle e grafici, senza conoscere SQL.',
    desc: 'Agente AI che interroga i database aziendali in linguaggio naturale e produce report e grafici.',
    // 5170 dal 10/12/2026 (prima 5173): la 5173 è la porta predefinita di Vite e la usano i progetti in sviluppo
    // sullo stesso PC; un altro server su [::1]:5173 si prendeva «localhost:5173» al posto di Analista Dati.
    porta: 5170,
    dir: 'analista-dati',
    launch: 'avvia.vbs',
    tipo: 'Node.js + AI',
    kw: ['analista dati', 'analista', 'agente', 'database', 'db', 'sql', 'query', 'interrogare', 'interroga', 'dati',
      'report', 'grafico', 'grafici', 'analisi', 'statistiche', 'ai',
      'intelligenza artificiale', 'linguaggio naturale', 'domanda sui dati'],
    dettaglio: 'Gli fai una domanda in italiano e lui la traduce in query sui database aziendali, poi ti risponde con tabelle, report e grafici. Non serve sapere SQL.',
  },
  {
    id: 'confronta',
    nome: 'Confronto Documenti',
    sottotitolo: 'Raffronto documenti',
    fai: 'Trovare le differenze tra due PDF',
    guida: 'Servono due versioni dello stesso documento: le carichi una accanto all’altra e scarichi il report delle differenze in Word o PDF.',
    desc: 'Confronta due documenti PDF evidenziando le differenze, con OCR e report scaricabile in Word o PDF.',
    porta: 5001,
    dir: 'confronto-documenti',
    launch: 'avvia.vbs',
    tipo: 'Python',
    kw: ['confronto documenti', 'confronta pdf', 'confronta', 'confronto', 'confrontare', 'raffronto', 'differenza', 'differenze',
      'due pdf', 'due documenti', 'versione', 'versioni', 'revisione', 'revisioni',
      'cambiato', 'modifiche', 'word', 'diff'],
    dettaglio: 'Mette due PDF uno contro l\'altro ed evidenzia le differenze. Legge anche i documenti scansionati (usa l\'OCR) e produce un report scaricabile in Word o PDF.',
  },
  {
    id: 'ocr',
    nome: 'OCR Documenti',
    sottotitolo: 'OCR ed estrazione',
    fai: 'Leggere un documento scansionato',
    guida: 'Usala quando il PDF è una foto e il testo non si seleziona: carichi la scansione e copi o esporti il testo riconosciuto.',
    desc: 'Riconoscimento testo da immagini e scansioni (PaddleOCR) con estrazione di articoli e prestazioni.',
    porta: 5179,
    dir: 'ocr-documenti',
    launch: 'avvia.vbs',
    tipo: 'Node.js + OCR',
    kw: ['ocr documenti', 'ocr', 'paddle', 'paddleocr', 'scansione', 'scansioni', 'scansionato', 'scansionata', 'scansionati', 'scansionate',
      'pdf scansionato', 'pdf scansionati', 'scannerizzato',
      'immagine', 'immagini', 'foto', 'riconoscimento testo', 'riconoscere', 'estrazione',
      'estrarre', 'articoli', 'prestazioni', 'testo da immagine'],
    dettaglio: 'Riconosce il testo dentro immagini e scansioni, anche storte o di bassa qualità, e ne estrae articoli e prestazioni. È l\'app da usare quando un PDF è una fotografia e non testo selezionabile.',
  },
  {
    id: 'scadenzario',
    nome: 'Scadenzario',
    sottotitolo: 'Scadenze e adempimenti',
    fai: 'Controllare scadenze e adempimenti',
    guida: 'Trovi l’elenco delle scadenze con quelle vicine in evidenza. Puoi aggiungerne di nuove o importarle da un file Excel.',
    desc: 'Tiene sotto controllo scadenze e adempimenti aziendali, con preavvisi automatici e importazione da Excel.',
    porta: 5180,
    dir: 'scadenzario',
    launch: 'avvia.vbs',
    tipo: 'Python',
    kw: ['scadenzario', 'scadenza', 'scadenze', 'scaduto', 'scadute', 'adempimento',
      'adempimenti', 'compliance', 'preavviso', 'promemoria', 'rinnovo', 'rinnovi',
      'certificazione', 'certificazioni', 'visita medica', 'formazione', 'durc',
      'termine', 'termini'],
    dettaglio: 'Tiene l\'elenco delle scadenze e degli adempimenti aziendali e avvisa in anticipo, con giorni di preavviso configurabili per ogni tipo. Le scadenze si possono importare da Excel.',
  },
  {
    id: 'requisiti',
    nome: 'Verifica Requisiti',
    sottotitolo: 'Ricerca e checklist sui documenti',
    fai: 'Verificare i requisiti di un documento',
    guida: 'Carichi DURC, visure o certificati e fai passare la checklist: per ogni requisito vedi l’esito e il punto del testo che lo dimostra.',
    desc: 'Cerca parole e frasi dentro i documenti scansionati (con OCR) e applica una checklist di requisiti, con report Excel.',
    porta: 5185,
    dir: 'verifica-requisiti',
    launch: 'avvia.vbs',
    tipo: 'Node.js + OCR',
    // Riservata: i documenti caricati sono contrattuali (DURC, visure, certificati)
    // e non riguardano tutta l'azienda. Vedono la card gli admin del portale e gli
    // utenti con 'requisiti' nel campo apps di utenti.json (Amministrazione > Utenti).
    riservata: true,
    kw: ['requisiti', 'requisito', 'verifica', 'verificare', 'verifiche', 'checklist',
      'controllo', 'controlli', 'conformita', 'idoneita', 'documentazione',
      'durc', 'partita iva', 'dicitura', 'cerca', 'cercare', 'ricerca', 'parola',
      'parole', 'frase', 'full-text', 'testo nei documenti', 'documenti scansionati',
      'fornitore in regola', 'esito', 'esiti', 'scaduto'],
    dettaglio: 'Carichi i documenti (anche scansionati: il testo lo tira fuori l\'OCR) e poi ci cerchi dentro parole e frasi, oppure gli fai passare una checklist di requisiti — "il DURC è scaduto?", "c\'è la partita IVA?", "compare la dicitura X?". Per ogni requisito dà un esito (ok, ko, dubbio, non applicabile) con il punto del testo che lo dimostra, e produce il report Excel.',
  },
  {
    id: 'incampo',
    nome: 'InCampo',
    sottotitolo: 'Gestione cantiere',
    principale: true,
    fai: 'Seguire il lavoro in cantiere',
    guida: 'Planimetrie con i pin, moduli di controllo, task e non conformità. Dentro si entra con il proprio account InCampo; c’è anche l’app per telefono, che funziona senza rete.',
    desc: 'Planimetrie con pin, moduli di controllo, task e non conformità dei cantieri, da web e da app mobile anche offline.',
    porta: 5190,
    dir: 'incampo',
    launch: 'avvia.vbs',
    tipo: 'Python',
    // Le pagine passano dal login del portale (gate SSO); le API restano al login
    // di InCampo (JWT), perché l'app mobile il cookie del portale non ce l'ha.
    kw: ['incampo', 'in campo', 'field view', 'cantiere', 'cantieri', 'planimetria', 'planimetrie',
      'pin', 'modulo', 'moduli', 'modulo di controllo', 'ispezione', 'sopralluogo', 'task',
      'non conformita', 'non conforme', 'commessa', 'commesse', 'wbs', 'piano controllo qualita',
      'app mobile', 'telefono', 'tablet', 'offline', 'firma', 'direzione lavori'],
    dettaglio: 'Gestisce il lavoro in cantiere: carichi le planimetrie, ci metti i pin, compili moduli di controllo (anche i PCQ) e apri task e non conformità assegnandoli alle persone. Ha un\'app per telefono e tablet che funziona anche senza rete e si sincronizza quando torna la connessione. Dentro InCampo si entra con il proprio account InCampo.',
  },
  {
    id: 'skytower',
    nome: 'SkyTower',
    sottotitolo: 'Documenti di commessa (CDE ISO 19650)',
    principale: true,
    fai: 'Condividere i documenti di progetto',
    guida: 'Carichi elaborati e revisioni con il nome ISO 19650, li porti da WIP a condiviso a pubblicato e segui approvazioni e RFI. Dentro si entra con il proprio account SkyTower.',
    desc: 'Ambiente di condivisione dati (CDE) secondo ISO 19650: documenti e revisioni, stati WIP/Shared/Published, approvazioni e RFI tra le aziende del cantiere.',
    porta: 5195,
    dir: 'skytower',
    launch: 'avvia.vbs',
    tipo: 'Python + React',
    // In sviluppo (Sprint 4) e con dati demo: la vedono gli admin del portale e
    // chi ha 'skytower' spuntato in Amministrazione > Utenti.
    riservata: true,
    kw: ['skytower', 'sky tower', 'torre di controllo', 'cde', 'common data environment', 'iso 19650', '19650',
      'documenti di progetto', 'elaborati', 'elaborato', 'tavole', 'revisione', 'revisioni', 'bim',
      'wip', 'shared', 'published', 'pubblicato', 'approvazione', 'approvazioni', 'rfi',
      'progettista', 'committente', 'subappaltatore', 'container', 'naming'],
    dettaglio: 'È l\'ambiente comune dei dati di commessa secondo la ISO 19650: committente, progettisti e subappaltatori caricano elaborati e revisioni con il nome a norma, li fanno passare da WIP a condiviso a pubblicato e gestiscono approvazioni, scadenze e RFI. Ogni azienda vede solo quello che le è condiviso. Dentro SkyTower si entra con il proprio account SkyTower.',
  },
  {
    id: 'magazzino',
    nome: 'Magazzino Operativo',
    sottotitolo: 'Giacenze e mezzi con codice a barre',
    fai: 'Trovare dove sta il materiale e i mezzi',
    guida: 'Scansiona il codice a barre di un materiale o di un mezzo e vedi dove sta e quanto ce n\'è. I DDT del Lettore DDT entrano da soli come carichi.',
    desc: 'Giacenze di materiale per cantiere e deposito, posizione e stato dei mezzi, scansione con lettore o fotocamera, etichette da stampare. Si alimenta dai DDT estratti e dalle pratiche dei mezzi a nolo.',
    porta: 5200,
    dir: 'magazzino-operativo',
    launch: 'avvia.vbs',
    tipo: 'Python',
    // Dal 09/11/2026 sta dentro "DDT e Magazzino" (vedi il commento sopra APPS): niente tessera propria.
    dentro: 'ddt',
    kw: ['magazzino', 'magazzino operativo', 'giacenza', 'giacenze', 'scorta', 'scorte', 'codice a barre', 'barcode',
      'qr', 'etichetta', 'etichette', 'scansione', 'scanner', 'materiale', 'materiali', 'mezzi', 'mezzo', 'nolo',
      'deposito', 'inventario', 'carico', 'scarico', 'ubicazione'],
    dettaglio: 'Dice dove sta il materiale e quanto ce n\'è, e dove stanno i mezzi, scansionando il codice a barre con un lettore o con la fotocamera del telefono. Il materiale entra da solo dai DDT estratti dal Lettore DDT; i mezzi a nolo dalle pratiche di VFP Transfer. Stampa le etichette con Code 128 e QR.',
  },
  {
    id: 'timbri',
    nome: 'Timbri per VFP',
    sottotitolo: 'Da PNG a timbro .stamp',
    fai: 'Creare un timbro per VFP',
    guida: 'Carichi il PNG della firma o del timbro, scegli posizione e formato pagina e scarichi il file .stamp da importare in VFP. Le immagini restano sul tuo PC.',
    desc: 'Converte immagini PNG (firme, loghi, timbri scansionati) in file .stamp OpenText per le annotazioni di VFP, con sfondo trasparente.',
    porta: 5205,
    dir: 'timbri-vfp',
    launch: 'avvia.vbs',
    tipo: 'HTML + Node.js',
    // Riservata per scelta (06/11/2026): decide l'admin chi la usa, con le
    // spunte in Gestione > Abilitazioni. La pagina lavora solo nel browser;
    // server.js della cartella c'è per il login del portale (gate SSO, id 'timbri').
    riservata: true,
    kw: ['timbri', 'timbro', 'timbrificio', 'stamp', 'file stamp', 'firma', 'firme', 'logo', 'png', 'opentext',
      'brava', 'annotazione', 'annotazioni', 'markup', 'vfp', 'vpf', 'viewpoint', 'sfondo trasparente'],
    dettaglio: 'Trasforma un\'immagine PNG — una firma, un logo, un timbro scansionato — in un file .stamp (OpenText) da importare tra i timbri delle annotazioni di VFP. Scegli posizione, risoluzione e formato pagina, e se serve rende trasparente lo sfondo bianco della scansione. Le immagini vengono elaborate nel browser e non lasciano il PC.',
  },
  {
    id: 'trimble',
    nome: 'Ponte Trimble',
    sottotitolo: 'Da PDF a file su Trimble',
    fai: 'Caricare un PDF su Trimble',
    guida: 'Per PCQ, computi e SAL: estrae le voci riga per riga, segnala gli scostamenti e carica il file su Trimble Connect.',
    desc: 'Converte PCQ, computi economici e SAL da PDF a file strutturati e li carica su Trimble via API. Riservato al proprietario della suite.',
    porta: 3011,
    dir: 'ponte-trimble',
    launch: 'avvia.vbs',
    tipo: 'Node.js',
    adminOnly: true,   // parla col tenant Trimble aziendale: mai assegnabile con le spunte
    // Dal 18/12/2026 solo il proprietario della suite (scelta dell'utente: "il ponte lo uso io e
    // soltanto io"): neanche gli altri amministratori lo vedono, lo avviano o passano /api/verify.
    soloProprietario: true,
    kw: ['ponte trimble', 'ponte', 'traduttore', 'trimble', 'pcq', 'piano controllo qualita', 'piano di controllo qualità', 'economico',
      'economici', 'computo', 'sal', 'stato avanzamento', 'stato avanzamento lavori',
      'caricare su trimble', 'upload', 'connect', 'xlsx', 'csv', 'api'],
    dettaglio: 'Prende un PDF (piani di controllo qualità, computi economici, SAL), ne estrae le voci riga per riga e produce un file xlsx, csv o json che carica su Trimble via API. Segnala gli scostamenti di quadratura prima del caricamento. Riservata al proprietario della suite.',
  },
  {
    id: 'auguri',
    nome: 'Auguri',
    sottotitolo: 'Compleanni su WhatsApp',
    fai: 'Gestire gli auguri di compleanno',
    guida: 'Controlli l’elenco dei compleanni e i messaggi WhatsApp che partono in automatico.',
    desc: 'Invia in automatico gli auguri di compleanno su WhatsApp. Riservato agli amministratori.',
    porta: 3000,
    dir: 'auguri',
    launch: 'avvia-silenzioso.vbs',
    tipo: 'Node.js',
    adminOnly: true,   // visibile e avviabile solo agli admin del portale
    kw: ['auguri', 'compleanno', 'compleanni', 'whatsapp', 'messaggio automatico', 'nascita'],
    dettaglio: 'Manda da sola gli auguri di compleanno su WhatsApp ai contatti in elenco. Riservata agli amministratori del portale.',
  },
  // Logbook (23/11/2026): gestionale ore e presenze. Ha un login suo (scelta dell'utente:
  // utenti e password propri, NON il gate SSO del portale), quindi dal portale si apre e
  // poi si entra con l'account Copilota (il nome dell'app dal 26/11/2026; prima Logbook). La cartella nel repo è "Logbook": `dir` è in
  // minuscolo perché qui fa anche da sottodominio (sottodominio() vuole dir già minuscola);
  // su Windows il percorso non distingue maiuscole, quindi path.join(ROOT, dir) la trova.
  {
    id: 'logbook',
    nome: 'Copilota',
    sottotitolo: 'Ore e presenze dei dipendenti',
    fai: 'Registrare ore, ferie e permessi',
    guida: 'Registri le ore per fascia e progetto, chiedi ferie e permessi; HR approva, importa da Excel ed estrae i report. Si entra con l’account Copilota.',
    desc: 'Ore lavorate per fasce e progetti, ferie, permessi, malattia e festività, con import ed export Excel. Login proprio.',
    porta: 5210,
    dir: 'logbook',
    launch: 'avvia.vbs',
    tipo: 'Node.js + React',
    kw: ['logbook', 'ore', 'ore lavorate', 'presenze', 'cartellino', 'timesheet', 'fasce orarie', 'ferie', 'permesso', 'permessi',
      'malattia', 'festivita', 'festività', 'dipendenti', 'hr', 'personale', 'calendario', 'costo orario'],
    dettaglio: 'Gestionale delle ore: ogni dipendente registra le proprie fasce orarie per progetto e chiede ferie, permessi o malattia; HR approva, gestisce anagrafiche, progetti e festività, importa le ore da Excel ed estrae il calendario lavorato e le ore per progetto. Ha utenti e password propri, separati dal portale.',
  },
  // VFP Transfer (11/11/2026, "il profilo del portale vale in ogni programma"): entra nel registro solo
  // per avere la sua spunta in Amministrazione > Utenti e Abilitazioni, così /api/verify?app=vfp-transfer,
  // /api/verifica-password e /api/suite/profilo dicono chi può usarlo. Prima stava in APP_FUORI_PORTALE
  // e chiunque avesse un account del portale passava il controllo.
  // senzaTessera: niente porta, cartella né launcher. VFP Transfer gira sul PC dell'ufficio che lo
  // usa (vfp-transfer-DMS/vfp-transfer, avvia_interfaccia.bat o l'avvio automatico di Windows) e si
  // apre da lì: il portale non lo avvia, non ne guarda lo stato e non gli dà una tessera in home;
  // compare solo nelle pagine di gestione e nel registro accessi.
  {
    id: 'vfp-transfer',
    nome: 'VFP Transfer',
    sottotitolo: 'Documenti dal DMS a Viewpoint For Projects',
    fai: 'Trasferire i documenti in Viewpoint For Projects',
    guida: 'Porta i documenti dal DMS a Viewpoint For Projects e archivia pratiche dei mezzi e posta. Si apre dal PC dell’ufficio dove è installato, non dal portale.',
    desc:'Trasferisce i documenti dal DMS a Viewpoint For Projects, archivia le pratiche dei mezzi e gli allegati di posta. Si apre dal PC dell’ufficio dove è installato.',
    tipo: 'Python',
    riservata: true,     // spenta per default: la vedono gli admin e chi ha la spunta
    senzaTessera: true,  // vedi sopra: niente tessera, avvio, stato o assistente
  },
];

// ---------------------------------------------------------------------------
// Assistente della suite. Motore locale a regole: nessuna AI, nessuna chiamata
// in rete, nessun costo. Sa SOLO quello che c'è nel registro APPS qui sopra, e
// fuori da lì non risponde — non per prudenza, ma perché non sa altro.
//
// Vive sul server (e non nel JS del browser) per un motivo preciso: così le
// risposte passano dallo stesso filtro canSeeApp delle altre API, e un utente
// non-admin non può leggere nel sorgente della pagina l'esistenza delle app
// adminOnly.
// ---------------------------------------------------------------------------

// Via accenti e punteggiatura: "Cos'è l'OCR?" -> "cos e l ocr"
function normalizza(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Punteggio di pertinenza di ogni app rispetto alla domanda. Una frase di più
// parole ("documento di trasporto") pesa più di una parola sola ("excel"), che
// può comparire in tante app; il nome esatto dell'app batte tutto.
function appPertinenti(qn, apps) {
  return apps
    .map((a) => {
      let punti = 0;
      for (const k of a.kw || []) {
        const kn = normalizza(k);
        if (!kn) continue;
        const re = new RegExp('(^|\\s)' + kn.replace(/\s+/g, '\\s+') + '($|\\s)');
        if (re.test(qn)) punti += kn.split(' ').length;
      }
      if (qn.includes(normalizza(a.nome))) punti += 5;
      return { app: a, punti };
    })
    .filter((x) => x.punti > 0)
    .sort((x, y) => y.punti - x.punti);
}

function schedaApp(a) {
  return `${a.nome} — ${a.sottotitolo}.\n${a.dettaglio || a.desc}`;
}

const CHAT_ESEMPI = 'Prova con: "cosa fa l\'OCR?", "quale app per i PDF scansionati?", "come si avvia il DDT?", "quali app ci sono?".';

// Ritorna { risposta, apps: [id] }: gli id servono al widget per mostrare i
// pulsanti Avvia/Apri della card corrispondente.
// Insulti all'assistente: non si risponde nel merito, si chiede di riformulare
// con calma. Elenco volutamente corto e su parole intere (testo già normalizzato:
// minuscolo, senza accenti): "scemo" non deve scattare su "scemato".
const INSULTI = /(^|\s)(stupid[oaie]|idiot[aie]|cretin[oaie]|scem[oaie]|imbecill[ei]|deficient[ei]|coglion[ei]|stronz[oaie]|vaffanculo|fanculo|merda|schifo|inutile|incapace|ritardat[oaie])($|\s)/;
function eInsulto(qn) { return INSULTI.test(qn); }
const RISPOSTA_INSULTO = 'Sono un assistente automatico e ti aiuto volentieri, ma ti chiedo di scrivere con rispetto. '
  + 'Riprova a farmi la domanda con calma, per esempio «quale app per le bolle?».';

// Dove mandare chi ha bisogno di una persona: credenziali, password dimenticata,
// domande che l'assistente non sa o che sono troppo articolate. Senza indirizzo
// configurato si dice di rivolgersi a un amministratore, senza inventarne uno.
function rimandoAdmin(email) {
  return email ? `scrivi all'amministratore del portale: ${email}` : 'rivolgiti a un amministratore del portale';
}
const DOMANDA_ACCOUNT = /(^|\s)(password|passwd|credenzial\w*|account|username|nome utente|login|bloccat\w*|dimenticat\w*|accedere|accesso negato|non (riesco|posso) (a )?(entrare|accedere)|nuovo utente|abilitazion\w*|permess\w*)($|\s)/;
// Oltre questa lunghezza la domanda è un ragionamento, non una richiesta su
// un'app: meglio una persona che una risposta a parole chiave.
const PAROLE_DOMANDA_COMPLESSA = 25;

// opts.emailAdmin: indirizzo dell'amministratore (vedi emailAdmin()).
// La risposta porta `contatto: { email }` quando rimanda a una persona: la
// pagina ci aggancia il pulsante "Scrivi all'amministratore".
function rispondiAssistente(domanda, apps, opts = {}) {
  const qn = normalizza(domanda);
  const email = opts.emailAdmin || '';
  if (!qn) return { risposta: 'Scrivi una domanda sulle app della suite. ' + CHAT_ESEMPI, apps: [] };
  if (eInsulto(qn)) return { risposta: RISPOSTA_INSULTO, apps: [], insulto: true };

  const parole = qn.split(' ');

  // Credenziali e password: il cambio lo fa l'utente da sé, il resto un admin.
  if (DOMANDA_ACCOUNT.test(qn)) {
    return {
      risposta: 'Per cambiare la tua password usa «Cambia password». '
        + `Se l'hai dimenticata, se l'account è bloccato o ti servono credenziali o permessi nuovi, ${rimandoAdmin(email)}.`,
      apps: [],
      contatto: { email },
    };
  }

  // Domanda lunga e articolata: la si gira a una persona, citando le app che
  // c'entrano se ce ne sono.
  if (parole.length > PAROLE_DOMANDA_COMPLESSA) {
    const app = appPertinenti(qn, apps).slice(0, 2).map((t) => t.app);
    return {
      risposta: 'È una domanda articolata e rischierei di risponderti male: '
        + `${rimandoAdmin(email)}, spiegando cosa ti serve.`
        + (app.length ? `\nIntanto, le app che potrebbero servirti: ${app.map((a) => a.nome).join(', ')}.` : ''),
      apps: app.map((a) => a.id),
      contatto: { email },
    };
  }

  // Saluto secco (non "ciao, cosa fa il ddt?": quello prosegue).
  if (parole.length <= 3 && /(^|\s)(ciao|salve|buongiorno|buonasera|hey|ehi)($|\s)/.test(qn)) {
    return {
      risposta: `Ciao. Rispondo alle domande sulle ${apps.length} app della suite: cosa fanno, quale usare e come si avviano.\n${CHAT_ESEMPI}`,
      apps: [],
    };
  }

  // Elenco delle app.
  if (/(quali|quante|elenco|lista|che)\s+(app|applicazioni|programmi|strumenti)/.test(qn)
      || /(cosa|che cosa)\s+(posso|si puo|puoi)\s+fare/.test(qn)
      || /(^|\s)(app|applicazioni|programmi)\s+(disponibili|ci sono|presenti)($|\s)/.test(qn)) {
    const elenco = apps.map((a) => `• ${a.nome} — ${a.sottotitolo}`).join('\n');
    return {
      risposta: `Nella suite ci sono ${apps.length} app:\n${elenco}\nChiedimi "cosa fa <nome>" per i dettagli.`,
      apps: apps.map((a) => a.id),
    };
  }

  const trovate = appPertinenti(qn, apps);

  // Porta / indirizzo di un'app: dettaglio tecnico che l'assistente non espone.
  // L'utente non ne ha bisogno: le app si aprono dai pulsanti delle card.
  if (/(^|\s)(porta|porte|indirizzo|url|link|localhost)($|\s)/.test(qn)) {
    const a = trovate.length ? trovate[0].app : null;
    const dove = a ? `di ${a.nome}` : 'dell\'app';
    return {
      risposta: `Gli indirizzi delle app non servono: clicca sulla scheda ${dove} e il portale la apre da sé (se è spenta prima la avvia).`,
      apps: a ? [a.id] : [],
    };
  }

  // Come si avvia / si apre.
  if (/(^|\s)(avvi|avvio|avviare|aprire|apro|accendere|accendo|lanciare|start)/.test(qn)) {
    const a = trovate.length ? trovate[0].app : null;
    const dove = a ? `sulla scheda di ${a.nome}` : 'sulla scheda dell\'app';
    return {
      risposta: `Clicca ${dove}: se il programma è spento il portale lo accende e lo apre da solo appena è pronto. Le app più pesanti, come OCR Documenti, ci mettono qualche secondo la prima volta.`,
      apps: a ? [a.id] : [],
    };
  }

  // Cosa fa X / quale app per <compito>.
  if (trovate.length) {
    const prima = trovate[0];
    let risposta = schedaApp(prima.app);
    // Secondo posto a ridosso del primo: la domanda è ambigua, le cito entrambe
    // invece di indovinare (es. "pdf" pesca sia Confronta sia OCR).
    const seconda = trovate[1];
    if (seconda && seconda.punti >= prima.punti) {
      risposta += `\n\nAnche ${seconda.app.nome} può fare al caso tuo: ${seconda.app.sottotitolo.toLowerCase()}.`;
      return { risposta, apps: [prima.app.id, seconda.app.id] };
    }
    return { risposta, apps: [prima.app.id] };
  }

  // Fuori tema: non lo so, lo dico, e indico una persona a cui chiedere.
  return {
    risposta: `Su questo non so rispondere: conosco solo le app della suite e cosa fanno.\n${CHAT_ESEMPI}\n`
      + `Per domande più complesse ${rimandoAdmin(email)}.`,
    apps: [],
    contatto: { email },
  };
}

// ---------------------------------------------------------------------------
// Log errori runtime (su file + console).
// ---------------------------------------------------------------------------
function logError(ctx, err) {
  const line = `[${new Date().toISOString()}] ${ctx}: ${(err && err.stack) || err}\n`;
  try {
    rotateLogIfBig();
    fs.appendFileSync(LOG_FILE, line);
  } catch { /* disco pieno? ignora */ }
  console.error(line.trim());
}

// server.log cresce a ogni errore e nessuno lo guarda finché il disco non è
// pieno: oltre LOG_MAX_BYTES diventa server.log.1 (il .1 precedente si perde).
function rotateLogIfBig() {
  let size;
  try { size = fs.statSync(LOG_FILE).size; } catch { return; }   // non esiste ancora
  if (size < LOG_MAX_BYTES) return;
  try {
    fs.rmSync(LOG_FILE + '.1', { force: true });
    fs.renameSync(LOG_FILE, LOG_FILE + '.1');
  } catch { /* file in uso: riproveremo al prossimo errore */ }
}

// ---------------------------------------------------------------------------
// Persistenza. Scritture atomiche (tmp + rename) per non corrompere i file.
// ---------------------------------------------------------------------------
function writeFileAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

let SECRET = null;   // chiave HMAC, caricata da ensureData()

function ensureData() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(ACCESSI_FILE)) writeFileAtomic(ACCESSI_FILE, '');
  if (!fs.existsSync(IP_ADMIN_FILE)) {
    // Solo "rules" è attivo. Gli "_esempi" servono da modello: copiali in "rules"
    // e sostituisci gli IP con quelli reali della tua rete. Vuoto = nessuna regola.
    const esempio = {
      _leggimi: 'Regole IP -> admin per-app. app validi: ddt, agente, confronta, ocr, scadenzario, requisiti, incampo, skytower, magazzino, timbri, trimble, auguri, portale. "*" = tutte. ip: esatto ("192.168.1.10"), CIDR ("192.168.1.0/24") o "*". Le modifiche valgono ai NUOVI accessi: chi è già loggato deve rifare login.',
      _esempi: [
        { ip: '192.168.1.50', apps: ['portale'], nota: 'PC direzione: admin del portale' },
        { ip: '192.168.1.0/24', apps: ['ddt', 'ocr'], nota: 'rete uffici: admin in DDT e OCR' },
        { ip: '10.0.0.7', apps: ['*'], nota: 'PC amministratore: admin ovunque' },
      ],
      rules: [],
    };
    writeFileAtomic(IP_ADMIN_FILE, JSON.stringify(esempio, null, 2));
  }
  if (!fs.existsSync(WARM_FILE)) {
    writeFileAtomic(WARM_FILE, JSON.stringify({
      _leggimi: 'App da avviare "a caldo" all\'avvio del portale e tenere accese, così sono già pronte quando qualcuno le apre (id: ddt, agente, confronta, ocr, scadenzario, requisiti, incampo, skytower, magazzino, timbri; "all" = tutte). Utile sul server centrale. Sovrascrivibile con la variabile d\'ambiente WARM_APPS (es. WARM_APPS=ocr,agente). Vuoto = nessun pre-avvio.',
      apps: [],
    }, null, 2));
  }
  if (!fs.existsSync(UTENTI_FILE)) {
    // Username salvato in minuscolo: il login normalizza sempre a lowercase.
    // mustChange: forza il cambio password al primo accesso.
    //
    // La password è generata a caso e stampata QUI, una volta sola: era scritta
    // nel sorgente, e una password nel sorgente è pubblica quanto il repo. Chi
    // installa il portale la legge da questa console e la cambia al primo
    // accesso. Se la perde: ferma il portale, cancella data/utenti.json e
    // riavvia — il setup rifà l'admin con una password nuova.
    const password = crypto.randomBytes(9).toString('base64url');   // 12 caratteri
    const admin = makeUser(ADMIN_INIZIALE, 'Amministratore', password, 'admin', true);
    // Chi installa il portale ne è il proprietario: solo lui nominerà gli altri amministratori (11/11/2026).
    admin.proprietario = true;
    writeFileAtomic(UTENTI_FILE, JSON.stringify([admin], null, 2));
    console.log('  ============================================');
    console.log('  [SETUP] Creato l\'utente amministratore. Segna la password: viene');
    console.log('          mostrata solo adesso.');
    console.log(`            username: ${ADMIN_INIZIALE}`);
    console.log(`            password: ${password}`);
    console.log('          Al primo accesso ti verra chiesto di cambiarla.');
    console.log('  ============================================');
  }
  assicuraProprietario();
  SECRET = loadSecret();
}

// All'avvio: il proprietario della suite (vedi nomeProprietario) c'è? Se utenti.json è di prima
// dell'11/11/2026 lo sceglie migraProprietario e lo scrive nel file e nel registro accessi;
// altrimenti dice nel log perché nessuno può gestire gli amministratori.
function assicuraProprietario() {
  const lista = loadUtenti();
  const scelto = migraProprietario(lista);
  if (scelto) {
    saveUtenti(lista);
    console.log(`  [PROPRIETARIO] ${scelto} è il proprietario della suite: solo lui crea, cambia ed elimina gli amministratori.`);
    logAccesso({
      ts: new Date().toISOString(), username: scelto, nome: (lista.find((u) => u.username === scelto) || {}).nome || scelto,
      appId: null, appNome: null, azione: 'proprietario', per: scelto,
      dettaglio: `${scelto} proprietario della suite (unico amministratore attivo, migrazione dell'11/11/2026)`,
    });
    return;
  }
  const nome = nomeProprietario(lista);
  if (!nome) {
    console.log('  [PROPRIETARIO] Nessun proprietario della suite: con più amministratori non lo sceglie il portale.');
    console.log('                 Impostalo con PORTALE_PROPRIETARIO=<username> o "proprietario": true in data/utenti.json.');
  } else if (!eProprietario(lista, nome)) {
    console.log(`  [PROPRIETARIO] "${nome}" non è un amministratore attivo: nessuno può gestire gli amministratori.`);
  }
}

function loadSecret() {
  // Un file vuoto o troncato (disco pieno, copia a metà) darebbe una chiave HMAC
  // vuota e i cookie di sessione sarebbero falsificabili da chiunque: sotto i
  // 32 byte il segreto viene rigenerato (le sessioni aperte decadono, meglio così).
  try {
    const s = fs.readFileSync(SECRET_FILE);
    if (s.length >= 32) return s;
    logError('secret', new Error(`${SECRET_FILE} ha ${s.length} byte: rigenerato`));
  } catch { /* manca: si crea qui sotto */ }
  const s = crypto.randomBytes(32);
  try { writeFileAtomic(SECRET_FILE, s); } catch (e) { logError('scrittura secret', e); }
  return s;
}

function loadUtenti() {
  try { return JSON.parse(fs.readFileSync(UTENTI_FILE, 'utf8')); }
  catch { return []; }
}
// Chi tiene allineati i programmi online (online.js): creato all'avvio del server, null nei test e
// quando il file è importato come modulo, così una prova non spedisce niente su internet.
let sincronizzatoreOnline = null;
function saveUtenti(list) {
  writeFileAtomic(UTENTI_FILE, JSON.stringify(list, null, 2));
  // Ogni modifica agli utenti (password, abilitazioni, disattivazione, eliminazione) deve arrivare anche
  // ai programmi online: fra pochi secondi parte la copia aggiornata. Passano tutte da qui.
  if (sincronizzatoreOnline) sincronizzatoreOnline.programma();
}

// Log accessi in formato NDJSON (una riga JSON per evento).
// Append O(1) per evento; trim occasionale (ogni 500) per limitare la crescita.
function loadAccessi() {
  let raw;
  try { raw = fs.readFileSync(ACCESSI_FILE, 'utf8'); } catch { return []; }
  const t = raw.trim();
  if (!t) return [];
  if (t[0] === '[') {                       // vecchio formato JSON-array: migra al volo
    try { return JSON.parse(t); } catch { return []; }
  }
  const out = [];
  for (const line of t.split('\n')) {
    const s = line.trim();
    if (!s) continue;
    try { out.push(JSON.parse(s)); } catch { /* riga rotta: salta */ }
  }
  return out;
}
let accessiSinceTrim = 0;
function logAccesso(entry) {
  try { fs.appendFileSync(ACCESSI_FILE, JSON.stringify(entry) + '\n'); }
  catch (e) { logError('append accesso', e); return; }
  if (++accessiSinceTrim >= 500) { accessiSinceTrim = 0; trimAccessi(); }
}
// Attività di UN utente, per la plancia della home. Funzione pura (testata):
// riceve il registro già letto e decide cosa mostrare.
//
// Il registro intero resta riservato agli admin (/api/accessi): qui ognuno vede
// solo le proprie righe, e solo per le app che può ancora vedere — un'app tolta
// a un utente sparisce anche dal suo storico, come sparisce dalla home.
const GIORNO_MS = 24 * 60 * 60 * 1000;
// `giorno` (YYYY-MM-DD locale, facoltativo) restringe SOLO l'elenco attività
// a quel giorno — il clic sul calendario — mentre numeri e "riprendi" restano
// quelli dell'utente.
function riepilogoAttivita(accessi, username, puoVedere, ora = Date.now(), giorno = null) {
  const mie = accessi
    .filter((e) => e && e.username === username && e.ts)
    .filter((e) => !e.appId || puoVedere(e.appId))
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));   // più recenti prima

  const dopo = (giorni) => (e) => ora - Date.parse(e.ts) <= giorni * GIORNO_MS;
  const usoApp = (e) => e.appId && (e.azione === 'apri' || e.azione === 'avvia');

  // App più usata negli ultimi 30 giorni: aperture + avvii.
  const conteggio = {};
  for (const e of mie.filter(dopo(30)).filter(usoApp)) conteggio[e.appId] = (conteggio[e.appId] || 0) + 1;
  const [piuUsataId, piuUsataVolte] = Object.entries(conteggio).sort((a, b) => b[1] - a[1])[0] || [null, 0];

  // "Riprendi da qui": le ultime app distinte che l'utente ha aperto o avviato.
  const riprendi = [];
  for (const e of mie.filter(usoApp)) {
    if (riprendi.some((r) => r.appId === e.appId)) continue;
    riprendi.push({ appId: e.appId, ts: e.ts });
    if (riprendi.length === 3) break;
  }

  // Ultimo accesso PRIMA di quello in corso: il login appena fatto è il primo
  // della lista e direbbe sempre "adesso".
  const login = mie.filter((e) => e.azione === 'login');
  const meseCorrente = new Date(ora).toISOString().slice(0, 7);

  return {
    // Campi extra solo dove ci sono: "chiudi" porta inizio e durata, "evento"
    // il nome dell'azione fatta nell'app e il suo dettaglio.
    attivita: (giorno ? mie.filter((e) => giornoLocale(e.ts) === giorno) : mie).slice(0, giorno ? 300 : 80).map((e) => {
      const r = { ts: e.ts, azione: e.azione, appId: e.appId || null };
      if (e.azione === 'chiudi') { r.inizio = e.inizio || null; r.durataMin = Number(e.durataMin) || 0; }
      if (e.azione === 'evento') { r.evento = e.evento || ''; r.dettaglio = e.dettaglio || ''; }
      return r;
    }),
    riprendi,
    numeri: {
      aperture7: mie.filter(dopo(7)).filter(usoApp).length,
      piuUsata: piuUsataId ? { appId: piuUsataId, volte: piuUsataVolte } : null,
      accessiMese: login.filter((e) => e.ts.slice(0, 7) === meseCorrente).length,
    },
    ultimoAccesso: login[1] ? login[1].ts : null,
  };
}

// Elenco utenti per la plancia degli admin. Funzione pura (testata).
// Una riga per utente registrato — anche chi non è mai entrato, così l'admin
// vede gli account inutilizzati — ordinata dall'attività più recente.
// Attività giorno per giorno, per il calendario della plancia. Funzione pura
// (testata). Chiave = data LOCALE (YYYY-MM-DD), non UTC: un accesso alle 00:30
// italiane appartiene a quel giorno, non al precedente.
function giornoLocale(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function calendarioAttivita(accessi) {
  const giorni = {};
  const utenti = {};
  for (const e of accessi) {
    if (!e || !e.ts || !e.username) continue;
    const g = giornoLocale(e.ts);
    if (!g) continue;
    const c = giorni[g] || (giorni[g] = { accessi: 0, aperture: 0, azioni: 0, utenti: 0 });
    if (e.azione === 'login') c.accessi++;
    else if (e.appId && (e.azione === 'apri' || e.azione === 'avvia')) c.aperture++;
    else if (e.azione === 'evento') c.azioni++;
    (utenti[g] || (utenti[g] = new Set())).add(e.username);
  }
  for (const g of Object.keys(giorni)) giorni[g].utenti = utenti[g].size;
  return giorni;
}

function riepilogoUtenti(accessi, utenti, ora = Date.now()) {
  const oggi = new Date(ora).toISOString().slice(0, 10);
  const dopo30 = (e) => ora - Date.parse(e.ts) <= 30 * GIORNO_MS;
  const usoApp = (e) => e.appId && (e.azione === 'apri' || e.azione === 'avvia');
  const validi = accessi.filter((e) => e && e.ts && e.username);

  const righe = utenti.map((u) => {
    const mie = validi.filter((e) => e.username === u.username).sort((a, b) => (a.ts < b.ts ? 1 : -1));
    const login = mie.filter((e) => e.azione === 'login');
    const ultimaApp = mie.find(usoApp);
    return {
      username: u.username, nome: u.nome, ruolo: u.ruolo, disattivato: !!u.disattivato,
      ultimaAttivita: mie[0] ? mie[0].ts : null,
      ultimoAccesso: login[0] ? login[0].ts : null,
      accessi30: login.filter(dopo30).length,
      aperture30: mie.filter(dopo30).filter(usoApp).length,
      ultimaApp: ultimaApp ? { appId: ultimaApp.appId, ts: ultimaApp.ts } : null,
      attivoOggi: !!(mie[0] && mie[0].ts.slice(0, 10) === oggi),
    };
  }).sort((a, b) => (b.ultimaAttivita || '').localeCompare(a.ultimaAttivita || ''));

  const conteggio = {};
  for (const e of validi.filter(dopo30).filter(usoApp)) conteggio[e.appId] = (conteggio[e.appId] || 0) + 1;
  const [piuUsataId, piuUsataVolte] = Object.entries(conteggio).sort((a, b) => b[1] - a[1])[0] || [null, 0];

  return {
    utenti: righe,
    numeri: {
      utentiOggi: righe.filter((r) => r.attivoOggi).length,
      utentiTotali: righe.length,
      accessiOggi: validi.filter((e) => e.azione === 'login' && e.ts.slice(0, 10) === oggi).length,
      piuUsata: piuUsataId ? { appId: piuUsataId, volte: piuUsataVolte } : null,
    },
  };
}

// ---- Presenza nelle app: quando un utente le chiude ----
// Il portale non vede le schede delle app (stanno su altre porte). Le app però
// gli segnalano, dal loro backend, che l'utente le sta usando (vedi
// shared/sso, segnalaPresenza): al massimo una volta al minuto per utente e app.
// Una sessione d'uso resta "aperta" finché arrivano segnali; dopo
// PRESENZA_TIMEOUT_MS di silenzio è chiusa, e nel registro finisce una riga
// "chiudi" con l'ora dell'ultimo segnale e la durata. La chiusura è quindi
// precisa al minuto, non al secondo: il browser non avvisa in modo affidabile
// quando una scheda viene chiusa.
//
// Lo stato vive in data/presenze.json e non in memoria: il portale degli utenti
// e la plancia admin possono girare insieme sulla stessa cartella dati, e
// qualunque dei due riceva i segnali, l'altro deve vedere chi è dentro adesso.
const PRESENZE_FILE = path.join(DATA_DIR, 'presenze.json');
const PRESENZA_TIMEOUT_MS = 3 * 60 * 1000;

function loadPresenze() {
  try {
    const j = JSON.parse(fs.readFileSync(PRESENZE_FILE, 'utf8'));
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch { return {}; }
}
function savePresenze(presenze) {
  try { fs.writeFileSync(PRESENZE_FILE, JSON.stringify(presenze, null, 2)); }
  catch (e) { logError('salva presenze', e); }
}

// Riga di registro per una sessione d'uso conclusa. Funzione pura (testata).
function rigaChiusura(p) {
  const durataMin = Math.max(0, Math.round((Date.parse(p.ultimo) - Date.parse(p.inizio)) / 60000));
  return {
    ts: p.ultimo, username: p.username, nome: p.nome,
    appId: p.appId, appNome: p.appNome, azione: 'chiudi', inizio: p.inizio, durataMin,
  };
}

// Toglie le sessioni scadute. Funzione pura (testata): ritorna le presenze
// rimaste e le righe "chiudi" da scrivere.
function chiudiPresenzeScadute(presenze, ora = Date.now()) {
  const restano = {};
  const chiuse = [];
  for (const [k, p] of Object.entries(presenze)) {
    if (!p || !p.ultimo || ora - Date.parse(p.ultimo) > PRESENZA_TIMEOUT_MS) {
      if (p && p.ultimo && p.inizio) chiuse.push(rigaChiusura(p));
    } else restano[k] = p;
  }
  return { presenze: restano, chiuse };
}

// Un segnale "sto usando l'app". Funzione pura (testata). Se la sessione
// precedente era già scaduta (segnali ripresi dopo una pausa lunga) la chiude e
// ne apre una nuova: due usi separati restano due righe nel registro.
function segnaPresenza(presenze, chi, ora = Date.now()) {
  const k = chi.username + '|' + chi.appId;
  const adesso = new Date(ora).toISOString();
  const prima = presenze[k];
  const chiuse = [];
  const out = { ...presenze };
  if (prima && prima.ultimo && ora - Date.parse(prima.ultimo) <= PRESENZA_TIMEOUT_MS) {
    out[k] = { ...prima, ultimo: adesso };
  } else {
    if (prima && prima.ultimo && prima.inizio) chiuse.push(rigaChiusura(prima));
    out[k] = { username: chi.username, nome: chi.nome, appId: chi.appId, appNome: chi.appNome, inizio: adesso, ultimo: adesso };
  }
  return { presenze: out, chiuse };
}

// App in uso adesso per un utente (o per tutti, senza username). Pura (testata).
function inUso(presenze, username, ora = Date.now()) {
  return Object.values(presenze)
    .filter((p) => p && (!username || p.username === username) && ora - Date.parse(p.ultimo) <= PRESENZA_TIMEOUT_MS)
    .map((p) => ({ username: p.username, appId: p.appId, dal: p.inizio, ultimo: p.ultimo }))
    .sort((a, b) => (a.dal < b.dal ? -1 : 1));
}

// Rilegge il file subito prima di scrivere: con due portali sulla stessa
// cartella la finestra in cui uno può pestare l'altro resta minima.
function registraPresenza(chi) {
  const { presenze, chiuse } = segnaPresenza(loadPresenze(), chi);
  savePresenze(presenze);
  chiuse.forEach(logAccesso);
}
function sweepPresenze() {
  const prima = loadPresenze();
  const { presenze, chiuse } = chiudiPresenzeScadute(prima);
  if (!chiuse.length) return;
  savePresenze(presenze);
  chiuse.forEach(logAccesso);
}

// Azione fatta DENTRO un'app (es. "DDT convertito in Excel"), segnalata dal suo
// backend. Nome e dettaglio arrivano da un'altra app: si tagliano e si tolgono
// i caratteri di controllo, il registro resta una riga per evento.
function pulisciTestoEvento(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

function trimAccessi() {
  const list = loadAccessi();
  if (list.length <= ACCESSI_CAP) return;
  const kept = list.slice(-ACCESSI_CAP);
  try { writeFileAtomic(ACCESSI_FILE, kept.map((e) => JSON.stringify(e)).join('\n') + '\n'); }
  catch (e) { logError('trim accessi', e); }
}

// ---------------------------------------------------------------------------
// Avvisi dei programmi per gli admin.
// Le app lasciano un file in AVVISI_IN (shared/avvisi); il portale li raccoglie
// in avvisi.json, unico scrittore, e li mostra in /avvisi e sulla plancia.
// Un avviso resta "aperto" finché un admin non lo segna come visto.
// ---------------------------------------------------------------------------
const LIVELLI_AVVISO = ['info', 'attenzione', 'errore'];
const AVVISI_VISTI_CAP = 300;   // storico dei già visti conservato

// Dal file grezzo di un'app a un avviso pulito, o null se inutilizzabile.
function normalizzaAvviso(raw, ora = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const app = String(raw.app || '').trim().slice(0, 40);
  const titolo = String(raw.titolo || '').trim().slice(0, 200);
  if (!app || !titolo) return null;
  const t = Date.parse(raw.data);
  return {
    app, titolo,
    testo: String(raw.testo || '').slice(0, 4000),
    livello: LIVELLI_AVVISO.includes(raw.livello) ? raw.livello : 'attenzione',
    chiave: String(raw.chiave || '').slice(0, 200),
    data: new Date(Number.isFinite(t) ? t : ora).toISOString(),
  };
}

// Aggiunge un avviso all'elenco. Funzione pura (testata): con una chiave, un
// avviso ancora aperto della stessa app e chiave si aggiorna e conta le
// ripetizioni invece di duplicarsi.
function unisciAvviso(lista, a, id) {
  if (a.chiave) {
    const aperto = lista.find((x) => !x.visto_il && x.app === a.app && x.chiave === a.chiave);
    if (aperto) {
      aperto.n = (aperto.n || 1) + 1;
      aperto.ultimo = a.data;
      aperto.titolo = a.titolo;
      aperto.testo = a.testo;
      if (LIVELLI_AVVISO.indexOf(a.livello) > LIVELLI_AVVISO.indexOf(aperto.livello)) aperto.livello = a.livello;
      return aperto;
    }
  }
  const nuovo = { id, ...a, ultimo: a.data, n: 1, visto_da: '', visto_il: '' };
  lista.push(nuovo);
  return nuovo;
}

// Tiene tutti gli aperti e solo gli ultimi AVVISI_VISTI_CAP già visti.
function potaAvvisi(lista) {
  const visti = lista.filter((a) => a.visto_il);
  if (visti.length <= AVVISI_VISTI_CAP) return lista;
  const via = new Set(visti.slice(0, visti.length - AVVISI_VISTI_CAP));
  return lista.filter((a) => !via.has(a));
}

function loadAvvisi() {
  try { const l = JSON.parse(fs.readFileSync(AVVISI_FILE, 'utf8')); return Array.isArray(l) ? l : []; }
  catch { return []; }
}
function saveAvvisi(lista) {
  writeFileAtomic(AVVISI_FILE, JSON.stringify(potaAvvisi(lista), null, 1));
}
const idAvviso = () => Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');

// Avviso generato dal portale stesso (app caduta, login bloccati...).
function segnalaPortale(avviso) {
  const a = normalizzaAvviso({ app: 'portale', ...avviso });
  if (!a) return;
  try { const l = loadAvvisi(); unisciAvviso(l, a, idAvviso()); saveAvvisi(l); }
  catch (e) { logError('avviso portale', e); }
}

// Sposta in avvisi.json i file arrivati dalle app. I .tmp sono scritture in
// corso: si lasciano al giro dopo. Un file illeggibile si scarta comunque, o
// verrebbe riletto per sempre.
function raccogliAvvisi() {
  let nomi;
  try { nomi = fs.readdirSync(AVVISI_IN).filter((n) => n.endsWith('.json')).sort(); }
  catch { return 0; }
  if (!nomi.length) return 0;
  const lista = loadAvvisi();
  let presi = 0;
  for (const nome of nomi) {
    const file = path.join(AVVISI_IN, nome);
    try {
      const a = normalizzaAvviso(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (a) { unisciAvviso(lista, a, idAvviso()); presi++; }
    } catch (e) { logError('avviso illeggibile ' + nome, e); }
    try { fs.unlinkSync(file); } catch { /* già sparito */ }
  }
  if (presi) saveAvvisi(lista);
  return presi;
}

// Programmi che segnalano avvisi senza stare nel registro APPS.
const NOMI_AVVISO = { portale: 'Portale', vfp: 'VFP Transfer' };
const nomeAppAvviso = (id) => (APPS.find((a) => a.id === id) || {}).nome || NOMI_AVVISO[id] || id;

// Per la pagina: aperti (più recenti prima) + storico dei visti, con il nome
// leggibile dell'app.
function vistaAvvisi(lista, nomeApp) {
  const conNome = (a) => ({ ...a, appNome: nomeApp(a.app) });
  const recenti = (x, y) => ((x.ultimo || x.data) < (y.ultimo || y.data) ? 1 : -1);
  // Errori in cima, poi attenzione, poi informazioni; a parità, i più recenti.
  const gravita = (a) => LIVELLI_AVVISO.indexOf(a.livello);
  const perGravita = (x, y) => gravita(y) - gravita(x) || recenti(x, y);
  return {
    aperti: lista.filter((a) => !a.visto_il).sort(perGravita).map(conNome),
    visti: lista.filter((a) => a.visto_il).sort((x, y) => (x.visto_il < y.visto_il ? 1 : -1)).slice(0, 100).map(conNome),
  };
}

// ---------------------------------------------------------------------------
// Password (scrypt) e utenti.
// ---------------------------------------------------------------------------
function hashPw(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
// Email dell'utente per le app con utenti propri (InCampo, SkyTower): quella
// impostata dall'admin, altrimenti <username>@<SUITE_EMAIL_DOMINIO>. Vale per
// cercare/creare l'utente di là, non per mandare posta.
const SUITE_EMAIL_DOMINIO = String(process.env.SUITE_EMAIL_DOMINIO || 'cosedilspa.com').trim().toLowerCase();
function emailUtente(u) {
  if (!u || !u.username) return '';
  const e = String(u.email || '').trim().toLowerCase();
  return e || `${u.username}@${SUITE_EMAIL_DOMINIO}`;
}
const emailValida = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));
/**
 * True se `mail` è già l'email EFFETTIVA di un altro utente (`tranne` = lo username di chi la sta prendendo).
 * Effettiva vuol dire quella impostata dall'admin oppure quella dedotta <username>@dominio (emailUtente):
 * prima si confrontavano solo le email impostate, e un admin qualunque poteva creare «spia» con l'email
 * dedotta del proprietario. L'email è l'identità che /api/verify dà alle app con utenti propri (InCampo,
 * SkyTower): due utenti con la stessa email sarebbero la stessa persona di là, e chi entra con l'email
 * non entrerebbe più (trovaUtentePerLogin la scarta se è doppia). Revisione di sicurezza del 30/12/2026.
 */
function emailOccupata(lista, mail, tranne) {
  const m = String(mail || '').trim().toLowerCase();
  if (!m) return false;
  return (lista || []).some((x) => x && x.username && x.username !== tranne && emailUtente(x) === m);
}

// ---------------------------------------------------------------------------
// Registro unico delle commesse (shared/suite/commesse.json): lo scrive solo il
// portale, le app lo leggono per i menu a tendina del codice commessa.
// ---------------------------------------------------------------------------
// PORTALE_REGISTRO_COMMESSE serve SOLO alle istanze di prova del portale (test, immagini della guida): il portale
// legge e scrive il registro in quel file invece che in shared/suite/commesse.json. Le altre app leggono sempre il
// registro vero (suite_link non conosce questa variabile), quindi in produzione NON va impostata. Letta a ogni
// chiamata, così un test la può cambiare senza ricaricare il modulo; senza variabile si chiama suite_link come prima.
function opzioniRegistro() {
  const v = String(process.env.PORTALE_REGISTRO_COMMESSE || '').trim();
  return v ? { file: path.resolve(v) } : {};
}
function registroCommesse() {
  const opz = opzioniRegistro();
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(opz.file || suite.FILE_COMMESSE, 'utf8')) || {}; } catch { meta = {}; }
  return { commesse: suite.commesse(opz), aggiornato: meta.aggiornato || '', fonte: meta.fonte || '' };
}
// Una commessa come la descrive un'altra app -> riga del registro. Ogni app ha
// i suoi nomi di campo: InCampo {code,name,cantieri[{address}]}, SkyTower
// {commessa|code, name|title}, Magazzino {commessa, ubicazioni[{nome,indirizzo}]}.
function commessaDaApp(appId, x) {
  if (!x || typeof x !== 'object') return null;
  const code = String(x.commessa || x.code || x.codice || '').trim();
  if (!code) return null;
  const figli = Array.isArray(x.cantieri) ? x.cantieri : Array.isArray(x.ubicazioni) ? x.ubicazioni : Array.isArray(x.projects) ? x.projects : [];
  const primo = figli.find((f) => f && typeof f === 'object') || null;
  const nome = String(x.name || x.nome || x.title || x.descrizione || (primo && (primo.name || primo.nome)) || '').trim();
  let indirizzo = String(x.address || x.indirizzo || '').trim();
  if (!indirizzo) {
    const c = figli.find((f) => f && (f.address || f.indirizzo));
    if (c) indirizzo = String(c.address || c.indirizzo).trim();
  }
  return { code, nome, indirizzo, cliente: String(x.client || x.cliente || '').trim(), note: `da ${appId}` };
}
// Unione: quello che c'è nel registro resta (nome, stato, cliente scritti a mano
// vincono), i codici nuovi si aggiungono, i campi vuoti si riempiono.
// soloEsistenti: i codici nuovi NON si aggiungono, si completano solo le commesse già nel
// registro (usato per Alyante, che ha tutte le commesse dell'azienda: vedi importaCommesse).
function unisciRegistro(attuali, nuove, { soloEsistenti = false } = {}) {
  const per = new Map();
  for (const c of attuali || []) per.set(suite.normalizzaCommessa(c.code), Object.assign({}, c));
  let aggiunte = 0, completate = 0;
  for (const n of nuove || []) {
    if (!n) continue;
    const k = suite.normalizzaCommessa(n.code);
    if (!k) continue;
    const v = per.get(k);
    if (!v) {
      if (soloEsistenti) continue;
      per.set(k, Object.assign({ stato: 'attiva' }, n)); aggiunte++; continue;
    }
    let toccata = false;
    for (const campo of ['nome', 'cliente', 'indirizzo']) {
      if (!v[campo] && n[campo]) { v[campo] = n[campo]; toccata = true; }
    }
    if (toccata) completate++;
  }
  return { commesse: [...per.values()].sort((a, b) => a.code.localeCompare(b.code)), aggiunte, completate };
}
// App che sanno elencare le proprie commesse (rotta /suite/commesse col token).
const FONTI_COMMESSE = ['incampo', 'skytower', 'magazzino'];
/**
 * Commesse di Alyante lette dal Ponte Trimble (GET /suite/gestionali/commesse, CONTRATTI § 16, 23/12/2026):
 * il Portale non si collega al database, il Ponte e' l'unica app della suite su SQL Server, in sola lettura.
 * Righe del registro {code (forma della suite, 195-137-4), nome (descrizione), cliente}. Il Ponte non viene
 * acceso da qui: spento = fonte "spenta", come le altre app.
 */
async function commesseDaAlyante(session, chiama) {
  const r = await chiama('trimble', 'GET', '/suite/gestionali/commesse', { parametri: { max: 5000 }, utente: session.username, nome: session.nome, timeout: 15000 });
  return ((r && r.commesse) || []).map((x) => ({
    code: String((x && (x.codice_suite || x.codice)) || '').trim(),
    nome: String((x && x.descrizione) || '').trim(),
    cliente: String((x && x.cliente) || '').trim(),
  })).filter((x) => x.code);
}
async function importaCommesse(session, chiama = suite.chiama) {
  const fonti = [];
  const trovate = [];
  let daAlyante = [];
  await Promise.all([...FONTI_COMMESSE.map(async (id) => {
    try {
      const r = await chiama(id, 'GET', '/suite/commesse', { utente: session.username, nome: session.nome, timeout: 5000 });
      const lista = Array.isArray(r) ? r : (r && (r.items || r.commesse)) || [];
      const righe = lista.map((x) => commessaDaApp(id, x)).filter(Boolean);
      trovate.push(...righe);
      fonti.push({ app: id, stato: 'ok', n: righe.length });
    } catch (e) {
      fonti.push({ app: id, stato: e && e.stato === 503 ? 'spenta' : 'errore', n: 0, errore: String((e && (e.messaggio || e.message)) || e) });
    }
  }), (async () => {
    try {
      daAlyante = await commesseDaAlyante(session, chiama);
      fonti.push({ app: 'alyante', stato: 'ok', n: daAlyante.length });
    } catch (e) {
      fonti.push({ app: 'alyante', stato: e && e.stato === 503 ? 'spenta' : 'errore', n: 0, errore: String((e && (e.messaggio || e.message)) || e) });
    }
  })()]);
  const prima = registroCommesse().commesse;
  const dalleApp = unisciRegistro(prima, trovate);
  // Alyante ha tutte le commesse dell'azienda, anche quelle che nessuno segue nella suite: aggiungerle
  // creerebbe per ognuna indirizzo email e cartella dei documenti. Quindi completa soltanto (nome e cliente
  // vuoti) le commesse gia' nel registro, dopo le app; le nuove si aggiungono a mano o dalle app.
  const daGestionale = unisciRegistro(dalleApp.commesse, daAlyante, { soloEsistenti: true });
  const unione = { commesse: daGestionale.commesse, aggiunte: dalleApp.aggiunte, completate: dalleApp.completate + daGestionale.completate };
  // le commesse nuove arrivate dalle app ricevono subito il loro indirizzo, come quelle create a mano (CONTRATTI §14)
  const avvisi = assegnaEmailNuove(unione.commesse, new Set(prima.map((c) => suite.normalizzaCommessa(c.code))));
  const commesse = suite.salvaCommesse(unione.commesse, { fonte: 'app', ...opzioniRegistro() });
  avvisi.push(...await creaCartelleCommesse(commesse));
  return { ok: true, commesse, aggiunte: unione.aggiunte, completate: unione.completate, fonti, avvisi };
}

// ---------------------------------------------------------------------------
// Documenti delle commesse (CONTRATTI §14, 07/12/2026). Ogni commessa ha un indirizzo email che riceve i suoi
// documenti (101-003@documenti.cosedilspa.com) e una cartella sul server dove il ricevitore di posta di VFP Transfer
// mette gli allegati. Il portale è l'unico che li scrive nel registro: li controlla prima di salvare (suite_link li
// ripulisce soltanto, non li rifiuta) e crea la cartella dopo. Scelte dell'utente: indirizzo proposto dal codice alla
// creazione ma modificabile (solo la parte prima della @), cartella scelta dall'admin dal selettore delle cartelle
// del server, vuota = <cartella base>\<codice>.
// ---------------------------------------------------------------------------
const CARTELLA_MAX = 400;               // stesso tetto di suite_link (pulisciCommessa taglia a 400)
const NOME_CARTELLA_MAX = 120;          // nome di una cartella nuova creata dal selettore
const ATTESA_DISCO_MS = 10000;          // una condivisione di rete che non risponde fa aspettare Windows a lungo
const CARTELLE_MAX = 500;               // sottocartelle mostrate dal selettore
const CARATTERI_VIETATI = /[<>:"/\\|?*\x00-\x1f]/;   // non ammessi da Windows nel nome di un file o di una cartella
const NOMI_RISERVATI = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
// Cartelle di sistema che il selettore non mostra. Node non legge l'attributo «nascosto» di Windows senza lanciare un
// processo per ogni elenco: si escludono per nome quelle nascoste di serie (più i nomi con «.» o «$» davanti).
const CARTELLE_DI_SISTEMA = new Set(['system volume information', 'recovery', 'documents and settings', 'config.msi',
  'msocache', 'programdata', 'boot']);

/** Motivo per cui `nome` non va bene come nome di una cartella nuova su Windows ('' se va bene). */
function motivoNomeCartella(nome) {
  const n = String(nome == null ? '' : nome);
  if (!n.trim()) return 'il nome è vuoto';
  if (n === '.' || n === '..') return `«${n}» non è un nome di cartella`;
  if (CARATTERI_VIETATI.test(n)) return 'contiene caratteri non ammessi (\\ / : * ? " < > |)';
  if (/^ |[ .]$/.test(n)) return 'non può iniziare con uno spazio né finire con uno spazio o un punto';
  if (NOMI_RISERVATI.test(n)) return `«${n}» è un nome riservato di Windows`;
  if (n.length > NOME_CARTELLA_MAX) return `è troppo lungo (massimo ${NOME_CARTELLA_MAX} caratteri)`;
  return '';
}

/**
 * Percorso assoluto Windows scomposto e ripulito: unità (`D:\…`) o condivisione di rete (`\\server\condivisa\…`).
 * Le barre "/" diventano "\", le barre doppie una sola, l'unità maiuscola. Lancia Error con un motivo leggibile se
 * il percorso è relativo, ha segmenti "." o ".." (si uscirebbe dalla cartella scelta), caratteri non ammessi o
 * supera CARTELLA_MAX. Rende { percorso, radice, segmenti }; `percorso` di una radice d'unità è "C:\".
 */
function analizzaPercorso(valore) {
  const v = String(valore == null ? '' : valore).trim().replace(/\//g, '\\');
  if (!v) throw new Error('il percorso è vuoto');
  if (v.length > CARTELLA_MAX) throw new Error(`il percorso è troppo lungo (massimo ${CARTELLA_MAX} caratteri)`);
  let radice, resto;
  const unita = /^([a-zA-Z]):\\(.*)$/.exec(v);
  const rete = /^\\\\([^\\]+)\\([^\\]+)(?:\\(.*))?$/.exec(v);
  if (unita) {
    radice = `${unita[1].toUpperCase()}:\\`;
    resto = unita[2];
  } else if (rete) {
    for (const parte of [rete[1], rete[2]]) {
      if (parte === '.' || parte === '..' || CARATTERI_VIETATI.test(parte)) throw new Error(`nome di server o di condivisione non valido: «${parte}»`);
    }
    radice = `\\\\${rete[1]}\\${rete[2]}`;
    resto = rete[3] || '';
  } else {
    throw new Error('serve un percorso completo, per esempio D:\\Documenti commesse oppure \\\\server\\condivisa\\cartella');
  }
  const segmenti = resto.split('\\').filter(Boolean);
  for (const s of segmenti) {
    if (s === '.' || s === '..') throw new Error('il percorso non può contenere «.» o «..»');
    if (CARATTERI_VIETATI.test(s)) throw new Error(`«${s}» contiene caratteri non ammessi (: * ? " < > |)`);
  }
  const percorso = unita ? radice + segmenti.join('\\') : [radice, ...segmenti].join('\\');
  return { percorso, radice, segmenti };
}

/** Cartella scelta per una commessa: '' (= predefinita) oppure percorso assoluto ripulito. Lancia Error con il motivo. */
function validaCartellaDocumenti(valore) {
  if (!String(valore == null ? '' : valore).trim()) return '';
  const a = analizzaPercorso(valore);
  if (!a.segmenti.length && a.radice.endsWith(':\\')) throw new Error(`scegli una cartella, non un'unità intera (${a.radice})`);
  return a.percorso;
}

/** Codice commessa come lo ripulisce suite_link (pulisciCommessa): per i messaggi e i confronti prima del salvataggio. */
const codiceCommessa = (c) => String((c && (c.code || c.codice)) || '').replace(/\s+/g, ' ').trim().slice(0, 40);

/**
 * Prepara le righe di PUT /api/commesse: indirizzo (normalizzato; vuoto = quello proposto dal codice, così ogni
 * commessa ha il suo indirizzo deciso alla creazione) e cartella (vuota o percorso assoluto valido). Indirizzi
 * effettivi uguali fra due commesse diverse sono un errore: la posta finirebbe in una sola delle due.
 * Rende { commesse } oppure { errore } con il codice della commessa nel messaggio.
 */
function preparaDocumentiCommesse(lista) {
  const righe = [];
  const perEmail = new Map();   // indirizzo -> { k: codice normalizzato, code }
  for (const c of lista || []) {
    if (!c || typeof c !== 'object') continue;
    const code = codiceCommessa(c);
    if (!code) { righe.push(c); continue; }   // senza codice: la scarta salvaCommesse
    let email, cartella;
    try {
      email = suite.normalizzaEmailDocumenti(c.email) || suite.emailProposta(code);
    } catch (e) {
      return { errore: `Commessa ${code}: ${e.message}` };
    }
    try {
      cartella = validaCartellaDocumenti(c.cartella);
    } catch (e) {
      return { errore: `Commessa ${code}, cartella dei documenti: ${e.message}` };
    }
    const k = suite.normalizzaCommessa(code);
    const altra = perEmail.get(email);
    // stesso codice scritto due volte = la stessa commessa (salvaCommesse le unisce): non è un doppione
    if (altra && altra.k !== k) {
      return { errore: `L'indirizzo ${email} è sia della commessa ${altra.code} sia della ${code}: ogni commessa deve avere il suo. Cambia la parte prima della @ in una delle due.` };
    }
    perEmail.set(email, { k, code });
    righe.push(Object.assign({}, c, { email, cartella }));
  }
  return { commesse: righe };
}

/**
 * Importazione dalle app: le commesse nuove (codice che non era nel registro) prendono l'indirizzo proposto dal
 * codice. Se è già di un'altra commessa (101/003 e 101-003 danno lo stesso) si aggiunge -2, -3…: l'importazione non
 * può fermarsi per questo, ma l'admin lo deve sapere. Modifica `lista` sul posto, rende gli avvisi.
 */
function assegnaEmailNuove(lista, codiciDiPrima) {
  const avvisi = [];
  const nuova = (c) => !codiciDiPrima.has(suite.normalizzaCommessa(c.code));
  const usate = new Map(lista.filter((c) => !nuova(c)).map((c) => [suite.emailCommessa(c), c.code]));
  for (const c of lista.filter(nuova)) {
    if (c.email) { usate.set(String(c.email).toLowerCase(), c.code); continue; }
    const proposta = suite.emailProposta(c.code);
    let email = proposta;
    const [locale, dominio] = [proposta.slice(0, proposta.lastIndexOf('@')), suite.dominioDocumenti()];
    for (let n = 2; usate.has(email) && n < 1000; n++) email = `${locale.slice(0, 58)}-${n}@${dominio}`;
    if (email !== proposta) avvisi.push(`Commessa ${c.code}: l'indirizzo ${proposta} è già della commessa ${usate.get(proposta)}, le è stato dato ${email} (si può cambiare nella pagina Commesse).`);
    c.email = email;
    usate.set(email, c.code);
  }
  return avvisi;
}

/** Promessa con un tempo massimo: oltre `ms` si rinuncia con un errore TEMPO (l'operazione su disco intanto finisce da sola). */
function conAttesa(promessa, ms = ATTESA_DISCO_MS) {
  let timer;
  const scadenza = new Promise((_, ko) => { timer = setTimeout(() => ko(Object.assign(new Error('tempo scaduto'), { code: 'TEMPO' })), ms); });
  return Promise.race([promessa, scadenza]).finally(() => clearTimeout(timer));
}

/** Errore del disco in parole: finisce negli avvisi e nei messaggi del selettore. */
function spiegaErroreDisco(e) {
  const code = e && e.code;
  if (code === 'ENOENT') return 'il percorso non esiste';
  if (code === 'EACCES' || code === 'EPERM') return 'permesso negato';
  if (code === 'ENOTDIR' || code === 'EEXIST') return 'nel percorso c\'è un file con quel nome';
  if (code === 'TEMPO') return 'il disco o la condivisione di rete non risponde';
  if (code === 'EINVAL' || code === 'ENAMETOOLONG') return 'percorso non valido';
  return (e && (e.code || e.message)) || 'errore sconosciuto';
}

/**
 * Crea (se manca) la cartella effettiva dei documenti di ogni commessa non chiusa: il ricevitore di posta ci scrive
 * dentro, e i colleghi la trovano già pronta nella condivisione. Un errore non fa fallire il salvataggio: diventa un
 * avviso per la pagina. fs.promises e un tempo massimo: una condivisione di rete spenta non ferma il portale.
 */
async function creaCartelleCommesse(lista) {
  const avvisi = [];
  const aperte = (lista || []).filter((c) => c && c.code && c.stato !== 'chiusa');
  // due commesse nella stessa cartella (scelta uguale, oppure 101/003 e 101-003 che danno lo stesso nome predefinito):
  // si salva lo stesso, ma la posta delle due finirebbe mescolata
  const perCartella = new Map();
  for (const c of aperte) {
    const dir = suite.cartellaCommessa(c);
    const k = dir.toLowerCase().replace(/\\+$/, '');
    if (perCartella.has(k)) avvisi.push(`Le commesse ${perCartella.get(k)} e ${c.code} hanno la stessa cartella dei documenti (${dir}): i loro documenti finirebbero mescolati. Scegline una diversa per una delle due.`);
    else perCartella.set(k, c.code);
  }
  await Promise.all(aperte.map(async (c) => {
    const dir = suite.cartellaCommessa(c);
    try {
      await conAttesa(fs.promises.mkdir(dir, { recursive: true }));
    } catch (e) {
      avvisi.push(`Commessa ${c.code}: la cartella dei documenti ${dir} non è stata creata (${spiegaErroreDisco(e)}). Il registro è salvato: controlla il percorso o i permessi e salva di nuovo.`);
    }
  }));
  return avvisi.sort();
}

/** Registro per GET /api/commesse: i campi di sempre più indirizzo e cartella effettivi, dominio e cartella base. */
function vistaRegistro(reg = registroCommesse(), { admin = true } = {}) {
  // GET /api/commesse e' aperto a tutti gli utenti (tendine delle commesse): i percorsi del server (cartella scelta,
  // cartella effettiva, cartella base) li vede solo l'admin, l'unico che li sceglie; agli altri basta l'indirizzo
  if (!admin) {
    return Object.assign({}, reg, {
      commesse: reg.commesse.map(({ cartella, ...c }) => Object.assign(c, { email_effettiva: suite.emailCommessa(c) })),
      documenti: { dominio: suite.dominioDocumenti() },
    });
  }
  return Object.assign({}, reg, {
    commesse: reg.commesse.map((c) => Object.assign({}, c, {
      email_effettiva: suite.emailCommessa(c),
      cartella_effettiva: suite.cartellaCommessa(c),
    })),
    documenti: { dominio: suite.dominioDocumenti(), cartellaBase: suite.cartellaDocumenti() },
  });
}

// ---- Selettore delle cartelle del server (pagina Commesse) ----
// Elenca solo cartelle, mai file: all'admin serve scegliere dove vanno i documenti, non vedere cosa c'è sul server.

/** Unità disco presenti (C:\, D:\…): una prova per lettera, in parallelo e con un tempo massimo (unità di rete spente). */
async function unitaDisco() {
  if (process.platform !== 'win32') return [];   // il registro vuole percorsi Windows: altrove niente unità da proporre
  const lettere = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const prove = await Promise.all(lettere.map((l) => conAttesa(fs.promises.stat(`${l}:\\`), 2000).then((s) => s.isDirectory(), () => false)));
  return lettere.filter((_, i) => prove[i]).map((l) => `${l}:\\`);
}

/**
 * Difesa di GET /api/cartelle (motivoCsrf vale solo per POST/PUT/DELETE). Leggere un percorso \\server\… fa collegare
 * il server della suite a quel computer, e Windows gli presenta le credenziali dell'account del portale. Il cookie
 * SameSite=Lax viaggia anche quando un altro sito apre questo indirizzo come pagina (navigazione GET): si accetta solo
 * la richiesta della pagina Commesse, cioè fetch con Accept JSON (una navigazione chiede HTML e non può cambiarlo) e,
 * se il browser lo dice, dalla stessa origine. Rende '' se va bene, altrimenti il motivo.
 */
function motivoLetturaCartelle(req) {
  const h = req.headers || {};
  const sfs = h['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') return 'richiesta da un altro sito';
  // indirizzo scritto a mano o aperto da un link (Sec-Fetch-Site "none" o assente): è una pagina, chiede HTML
  if (!String(h.accept || '').toLowerCase().includes('application/json')) return 'serve Accept: application/json';
  return '';
}

/** Codice HTTP e messaggio per un percorso che non si riesce a leggere. */
function erroreCartella(e, percorso) {
  if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return { status: 404, body: { ok: false, error: `La cartella ${percorso} non esiste.` } };
  return { status: 400, body: { ok: false, error: `La cartella ${percorso} non si può leggere: ${spiegaErroreDisco(e)}.` } };
}

/**
 * GET /api/cartelle?percorso=…: sottocartelle di `percorso` (niente file, niente cartelle nascoste o di sistema),
 * in ordine alfabetico, al massimo CARTELLE_MAX. Senza percorso: la cartella base dei documenti in cima, poi le unità.
 * Rende { status, body: { percorso, padre, cartelle: [{ nome, percorso }], troncato, cartellaBase } }.
 */
async function elencoCartelle(percorsoChiesto) {
  const cartellaBase = suite.cartellaDocumenti();
  if (!String(percorsoChiesto == null ? '' : percorsoChiesto).trim()) {
    let baseEsiste = false;
    try { baseEsiste = (await conAttesa(fs.promises.stat(cartellaBase), 2000)).isDirectory(); } catch { /* non ancora creata */ }
    const cartelle = [{ nome: path.basename(cartellaBase) || cartellaBase, percorso: cartellaBase, base: true, esiste: baseEsiste }];
    for (const u of await unitaDisco()) cartelle.push({ nome: u.replace(/\\$/, ''), percorso: u, unita: true });
    return { status: 200, body: { ok: true, percorso: '', padre: null, cartelle, troncato: false, cartellaBase } };
  }
  let a;
  try { a = analizzaPercorso(percorsoChiesto); } catch (e) {
    return { status: 400, body: { ok: false, error: `Percorso non valido: ${e.message}.` } };
  }
  let voci;
  try {
    voci = await conAttesa(fs.promises.readdir(a.percorso, { withFileTypes: true }));
  } catch (e) { return erroreCartella(e, a.percorso); }
  const visibile = (nome) => !/^[.$]/.test(nome) && !CARTELLE_DI_SISTEMA.has(nome.toLowerCase());
  const cartelle = [];
  for (const d of voci) {
    if (!visibile(d.name)) continue;
    let dir = d.isDirectory();
    // collegamenti (junction, symlink): si seguono, e valgono se portano a una cartella
    if (!dir && d.isSymbolicLink()) {
      try { dir = (await conAttesa(fs.promises.stat(path.win32.join(a.percorso, d.name)), 2000)).isDirectory(); } catch { dir = false; }
    }
    if (dir) cartelle.push({ nome: d.name, percorso: path.win32.join(a.percorso, d.name) });
  }
  cartelle.sort((x, y) => x.nome.localeCompare(y.nome, 'it', { sensitivity: 'base', numeric: true }));
  const padre = a.segmenti.length ? analizzaPercorso([a.radice, ...a.segmenti.slice(0, -1)].join('\\')).percorso : '';
  return { status: 200, body: { ok: true, percorso: a.percorso, padre, cartelle: cartelle.slice(0, CARTELLE_MAX), troncato: cartelle.length > CARTELLE_MAX, cartellaBase } };
}

/** POST /api/cartelle {percorso, nome}: crea la sottocartella `nome` dentro `percorso` (che deve esistere). */
async function creaSottocartella(percorso, nome) {
  let a;
  try { a = analizzaPercorso(percorso); } catch (e) {
    return { status: 400, body: { ok: false, error: `Percorso non valido: ${e.message}.` } };
  }
  const n = String(nome == null ? '' : nome).trim();
  const motivo = motivoNomeCartella(n);
  if (motivo) return { status: 400, body: { ok: false, error: `Nome della cartella non valido: ${motivo}.` } };
  const nuova = path.win32.join(a.percorso, n);
  if (nuova.length > CARTELLA_MAX) return { status: 400, body: { ok: false, error: `Il percorso supererebbe ${CARTELLA_MAX} caratteri: scegli un nome più corto.` } };
  try {
    if (!(await conAttesa(fs.promises.stat(a.percorso))).isDirectory()) return erroreCartella({ code: 'ENOTDIR' }, a.percorso);
  } catch (e) { return erroreCartella(e, a.percorso); }
  try {
    await conAttesa(fs.promises.mkdir(nuova));   // non ricorsiva: si crea un livello solo, dentro una cartella che c'è
  } catch (e) {
    if (e && e.code === 'EEXIST') return { status: 409, body: { ok: false, error: `In ${a.percorso} c'è già «${n}».` } };
    return { status: 400, body: { ok: false, error: `La cartella non è stata creata: ${spiegaErroreDisco(e)}.` } };
  }
  return { status: 200, body: { ok: true, percorso: nuova } };
}

// ---------------------------------------------------------------------------
// "Da fare oggi": il portale chiede a ogni app cosa aspetta l'utente
// (contratto in shared/suite/CONTRATTI.md § 4) e lo mostra in home.
// ---------------------------------------------------------------------------
const DA_FARE_APP = ['incampo', 'skytower', 'magazzino', 'scadenzario'];
const DA_FARE_TIPI = ['task', 'nc', 'documento', 'scadenza', 'magazzino', 'avviso'];
const DA_FARE_CACHE_MS = 60_000;
const daFareCache = new Map();   // username -> { t, dati }
function normalizzaVoci(voci) {
  const out = [];
  for (const v of Array.isArray(voci) ? voci : []) {
    if (!v || typeof v !== 'object' || !v.titolo) continue;
    const pr = Number(v.priorita);
    out.push({
      id: String(v.id || '').slice(0, 120),
      titolo: String(v.titolo).slice(0, 160),
      testo: String(v.testo || '').slice(0, 300),
      url: /^https?:\/\//.test(String(v.url || '')) ? String(v.url).slice(0, 500) : '',
      tipo: DA_FARE_TIPI.includes(v.tipo) ? v.tipo : 'avviso',
      priorita: pr >= 1 && pr <= 3 ? Math.round(pr) : 2,
      data: /^\d{4}-\d{2}-\d{2}/.test(String(v.data || '')) ? String(v.data).slice(0, 10) : '',
    });
  }
  out.sort((a, b) => a.priorita - b.priorita || (a.data || '9999').localeCompare(b.data || '9999'));
  return out.slice(0, 50);
}
// I link delle voci arrivano dalle app con "http://localhost:<porta>" (suite_link.urlPubblico, chiamata da server
// a server: l'app non sa da dove guarda il browser). Il cookie del portale vale per l'host, non per la porta:
// con il portale aperto come http://127.0.0.1:8080 (o da un altro PC) quel link non porterebbe la sessione e il
// programma chiederebbe di nuovo il login. Si riscrive l'host di loopback con quello della richiesta, al momento
// della risposta (la cache per utente resta indipendente dall'host). Copia: la cache non viene toccata.
function daFarePerHost(dati, hostHeader) {
  if (!dati || !Array.isArray(dati.gruppi)) return dati;
  return {
    ...dati,
    gruppi: dati.gruppi.map((g) => ({ ...g, voci: (g.voci || []).map((v) => ({ ...v, url: suite.conHostRichiesta(v.url, hostHeader) })) })),
  };
}
async function daFare(session, admin, puoVedere, chiama = suite.chiama) {
  const inCache = daFareCache.get(session.username);
  if (inCache && Date.now() - inCache.t < DA_FARE_CACHE_MS) return inCache.dati;
  const email = emailUtente(loadUtenti().find((x) => x.username === session.username) || { username: session.username });
  const gruppi = [];
  await Promise.all(DA_FARE_APP.map(async (id) => {
    const app = APPS.find((a) => a.id === id);
    if (!app || !puoVedere(app)) return;
    const g = { app: id, nome: app.nome, stato: 'ok', voci: [] };
    try {
      const r = await chiama(id, 'GET', '/suite/da-fare', {
        utente: session.username, nome: session.nome, email, parametri: admin ? { admin: 1 } : undefined, timeout: 3000,
      });
      g.voci = normalizzaVoci(r && r.voci);
    } catch (e) {
      g.stato = e && e.stato === 503 ? 'spenta' : 'errore';
    }
    gruppi.push(g);
  }));
  gruppi.sort((a, b) => DA_FARE_APP.indexOf(a.app) - DA_FARE_APP.indexOf(b.app));
  const dati = { gruppi, totale: gruppi.reduce((n, g) => n + g.voci.length, 0), aggiornato: new Date().toISOString() };
  daFareCache.set(session.username, { t: Date.now(), dati });
  return dati;
}

function makeUser(username, nome, password, ruolo, mustChange) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    username, nome, ruolo: ruolo || 'utente',
    salt, hash: hashPw(password, salt),
    mustChange: !!mustChange, creato: new Date().toISOString(),
    // Versione di sessione: entra nel cookie e viene confrontata a ogni
    // richiesta. Incrementarla (es. al cambio password) rende carta straccia
    // tutti i cookie emessi prima, che altrimenti — sessioni stateless —
    // resterebbero validi fino alla scadenza (8 ore).
    sv: 1,
  };
}
// Perché un admin NON può disattivare quell'utente ('' = può). Funzione pura
// (testata). Non se stesso, e mai l'ultimo admin attivo: resterebbe un
// portale che nessuno può più amministrare.
function motivoNoDisattiva(utenti, username, me) {
  const u = utenti.find((x) => x.username === username);
  if (!u) return 'Utente non trovato';
  if (username === me) return 'Non puoi disattivare te stesso';
  const adminAttivi = utenti.filter((x) => x.ruolo === 'admin' && !x.disattivato);
  if (u.ruolo === 'admin' && !u.disattivato && adminAttivi.length <= 1) return "È l'ultimo amministratore attivo";
  return '';
}

// ---------------------------------------------------------------------------
// Proprietario della suite (11/11/2026). Decisione dell'utente: "Gli admin devono essere creati
// solo da me, io posso creare e cancellare gli admin". Il proprietario è UN utente del portale
// (oggi a.mangiagi): `proprietario: true` in utenti.json, oppure PORTALE_PROPRIETARIO=<username>,
// che vince sul file (serve se il file si rovina, o per passare la mano senza aprirlo).
//   - Solo lui crea un amministratore, cambia il ruolo di chiunque (utente <-> admin) e, sugli
//     amministratori, disattiva, riattiva, elimina, cambia password, email, nome e programmi.
//     Gli altri admin gestiscono solo gli utenti normali: altrimenti un admin potrebbe reimpostare
//     la password di un altro admin ed entrare al suo posto.
//   - Nessuno, nemmeno lui, lo disattiva, lo elimina o gli toglie il ruolo admin: il portale
//     resterebbe senza chi può nominare gli amministratori.
//   - Ha poteri solo se è un admin attivo: un nome in PORTALE_PROPRIETARIO che non è admin non
//     dà niente (il portale lo scrive nel log all'avvio).
// Le app della suite lo sanno da /api/verify e /api/suite/profilo (campo `proprietario`): dentro
// le app solo lui dà o toglie l'admin (shared/suite/CONTRATTI.md § 12).
// ---------------------------------------------------------------------------
const SOLO_PROPRIETARIO = 'Solo il proprietario della suite gestisce gli amministratori';
const PROPRIETARIO_INTOCCABILE = 'Il proprietario della suite non si disattiva, non si elimina e resta amministratore';

// Username del proprietario come scritto (variabile o file), senza guardare se è admin: serve alle
// guardie, che lo proteggono anche se il file è in uno stato strano.
function nomeProprietario(lista) {
  const daEnv = String(process.env.PORTALE_PROPRIETARIO || '').toLowerCase().trim();
  if (daEnv) return daEnv;
  const u = (lista || []).find((x) => x && x.proprietario === true);
  return u ? String(u.username) : '';
}
// true se `username` è il proprietario e può esercitarne i poteri (admin attivo).
function eProprietario(lista, username) {
  const nome = nomeProprietario(lista);
  if (!nome || nome !== username) return false;
  const u = (lista || []).find((x) => x.username === nome);
  return !!(u && u.ruolo === 'admin' && !u.disattivato);
}

// Migrazione una tantum, all'avvio: utenti.json di prima dell'11/11/2026 non ha un proprietario.
// Se c'è esattamente un admin attivo è lui (sulla suite di oggi: a.mangiagi); con più admin non si
// indovina: nessuno gestisce gli admin finché non si imposta PORTALE_PROPRIETARIO o il campo nel file
// (lo dice il log). Pura: cambia la lista in memoria e ritorna lo username scelto, '' se niente.
function migraProprietario(lista) {
  if (String(process.env.PORTALE_PROPRIETARIO || '').trim()) return '';
  if ((lista || []).some((u) => u && u.proprietario === true)) return '';
  const admin = (lista || []).filter((u) => u && u.ruolo === 'admin' && !u.disattivato);
  if (admin.length !== 1) return '';
  admin[0].proprietario = true;
  return admin[0].username;
}

/**
 * Chi può fare cosa sugli utenti del portale, dal punto di vista "amministratori". Pura (testata).
 * lista = utenti.json; attore = username di chi agisce; bersaglio = utente su cui agisce (null per
 * 'crea-admin'); azione: 'crea-admin' | 'promuovi' | 'declassa' | 'nome' | 'email' | 'apps' |
 * 'password' | 'disattiva' | 'riattiva' | 'elimina'.
 * Ritorna null se si può, altrimenti { status, error }: 403 per chi non è il proprietario,
 * 400 per le azioni che nessuno può fare sul proprietario.
 */
function controlloAmministratori(lista, attore, bersaglio, azione) {
  const sulProprietario = !!bersaglio && bersaglio.username === nomeProprietario(lista);
  if (sulProprietario && ['declassa', 'disattiva', 'elimina'].includes(azione)) {
    return { status: 400, error: PROPRIETARIO_INTOCCABILE };
  }
  const tocca = azione === 'crea-admin' || azione === 'promuovi' || azione === 'declassa'
    || (!!bersaglio && bersaglio.ruolo === 'admin');
  if (tocca && !eProprietario(lista, attore)) return { status: 403, error: SOLO_PROPRIETARIO };
  return null;
}

function verifyPw(user, password) {
  const h = Buffer.from(hashPw(password, user.salt), 'hex');
  const stored = Buffer.from(user.hash, 'hex');
  return h.length === stored.length && crypto.timingSafeEqual(h, stored);
}

// ---------------------------------------------------------------------------
// Sessioni stateless: cookie firmato HMAC-SHA256 (base64url(payload).mac).
// Nessuno stato in RAM: niente memory leak, sopravvive ai riavvii.
// ---------------------------------------------------------------------------
// La chiave arriva da ensureData() all'avvio; importato come modulo (test) la si
// carica alla prima firma, così makeSessionCookie/getSession si provano da soli.
function chiaveSessioni() {
  if (!SECRET) SECRET = loadSecret();
  return SECRET;
}
function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', chiaveSessioni()).update(body).digest('base64url');
  return `${body}.${mac}`;
}
// Con i sottodomini il cookie va emesso per tutto il dominio: e' il browser a
// mandarlo a https://scadenzario.<dominio>, e il gate SSO dell'app lo gira al
// portale per la verifica. Senza Domain resterebbe confinato a portale.<dominio>.
const COOKIE_FLAGS = `HttpOnly; Path=/; SameSite=Lax${SUITE_DOMINIO ? `; Domain=${SUITE_DOMINIO}` : ''}${COOKIE_SECURE ? '; Secure' : ''}`;
function makeSessionCookie(user, adm) {
  const payload = {
    u: user.username, n: user.nome, r: user.ruolo,
    v: user.sv || 1,                          // versione di sessione (vedi makeUser)
    iat: Date.now(),                          // emissione: il logout invalida i cookie emessi prima (sessioniDa)
    exp: Date.now() + SESSION_MS,
  };
  if (adm && adm.length) payload.a = adm;   // app in cui l'IP eleva l'utente ad admin
  return `sid=${signSession(payload)}; ${COOKIE_FLAGS}; Max-Age=${SESSION_MS / 1000}`;
}
const CLEAR_COOKIE = `sid=; ${COOKIE_FLAGS}; Max-Age=0`;
function getSession(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith('sid='));
  if (!m) return null;
  const token = m.slice(4);
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const body = token.slice(0, i);
  const mac = token.slice(i + 1);
  const expected = crypto.createHmac('sha256', chiaveSessioni()).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!p || !p.exp || p.exp < Date.now()) return null;
  const s = { username: p.u, nome: p.n, ruolo: p.r, adm: Array.isArray(p.a) ? p.a : [] };
  // Il cookie da solo non basta: l'utente deve esistere ancora e la sua
  // versione di sessione deve coincidere. Così eliminare un utente o cambiare
  // password scollega subito, invece che alla scadenza del cookie. utenti.json
  // è un file piccolo letto dal filesystem (in cache dell'OS): il costo per
  // richiesta è trascurabile rispetto alla verifica HMAC appena fatta.
  const lista = loadUtenti();
  const u = lista.find((x) => x.username === s.username);
  if (!u || u.disattivato || (u.sv || 1) !== (p.v || 1)) return null;
  // Logout: l'utente ha chiuso le sessioni in un certo istante (sessioniDa) e i
  // cookie emessi prima — anche uno copiato da un PC condiviso o da un'app che
  // lo ha visto passare — non valgono più. Senza iat (cookie vecchio) idem.
  if (u.sessioniDa && (!p.iat || p.iat < u.sessioniDa)) return null;
  // Ruolo e nome dal disco, non dalla foto nel cookie (11/11/2026, profilo del portale valido
  // ovunque): un admin declassato perde subito l'area amministrazione e /api/verify dice alle app
  // il ruolo e il nome di adesso. Il cambio di ruolo fa anche sv++ (sessione da rifare); questo
  // copre le modifiche fatte a mano in utenti.json, che prima valevano solo dopo 8 ore.
  s.ruolo = u.ruolo;
  s.nome = u.nome || s.nome;
  s.proprietario = eProprietario(lista, u.username);
  return s;
}

// ---------------------------------------------------------------------------
// Freno ai tentativi di login. Senza, chiunque sulla LAN può provare password a
// raffica: scrypt rallenta il singolo tentativo, non le migliaia. Chiave =
// utente+IP, così un PC che sbaglia non blocca l'account agli altri.
// Stato in RAM e su data/login-fails.json (vedi sotto): sopravvive al riavvio.
// ---------------------------------------------------------------------------
const loginFails = new Map();   // "user|ip" -> { n, until, ts }
// Lo stato sta anche su file, condiviso fra il portale utenti (8080) e la
// plancia admin (8090): due processi con gli stessi utenti darebbero altrimenti
// un doppio budget di tentativi. Il file si rilegge solo se è cambiato
// (mtime), quindi il costo per login è una stat().
const LOGIN_FAILS_FILE = path.join(DATA_DIR, 'login-fails.json');
let loginFailsMtime = 0;
function ricaricaLoginFails() {
  let st;
  try { st = fs.statSync(LOGIN_FAILS_FILE); } catch { return; }
  if (st.mtimeMs === loginFailsMtime) return;
  try {
    const j = JSON.parse(fs.readFileSync(LOGIN_FAILS_FILE, 'utf8'));
    loginFails.clear();
    for (const [k, e] of Object.entries(j || {})) if (e && typeof e === 'object') loginFails.set(k, e);
    loginFailsMtime = st.mtimeMs;
  } catch (e) { logError('lettura login-fails', e); }
}
function salvaLoginFails() {
  try {
    writeFileAtomic(LOGIN_FAILS_FILE, JSON.stringify(Object.fromEntries(loginFails)));
    loginFailsMtime = fs.statSync(LOGIN_FAILS_FILE).mtimeMs;
  } catch (e) { logError('scrittura login-fails', e); }
}
// Logout: da questo istante i cookie emessi prima non valgono più (vedi getSession).
function chiudiSessioni(username) {
  const list = loadUtenti();
  const u = list.find((x) => x.username === username);
  if (!u) return;
  u.sessioniDa = Date.now();
  saveUtenti(list);
}
// Salt fisso per lo scrypt "a vuoto" quando lo username non esiste: il tempo di
// risposta del login non deve dire quali account ci sono.
const SALT_FINTO = 'a3f1c9e2b7d4085e6f2a1c0b9d8e7f61';

// Quello che la persona ha scritto come username, ridotto a una stringa corta: minuscolo, senza spazi ai
// lati, al massimo LOGIN_NOME_MAX caratteri, vuoto se non è testo. Uno username vero ne ha al più 40
// (USERNAME_RE) e un'email sta comodamente in 100. Prima il testo intero (fino a 1 MB di corpo) finiva
// nelle chiavi dei contatori, in login-fails.json e in accessi.log: due richieste da 300 KB a un IP
// bloccato facevano crescere il registro di 600 KB (revisione di sicurezza del 30/12/2026).
const LOGIN_NOME_MAX = 100;
function nomeLogin(v) {
  return typeof v === 'string' ? v.toLowerCase().trim().slice(0, LOGIN_NOME_MAX) : '';
}
function loginKey(username, ip) {
  return `${nomeLogin(String(username || ''))}|${ip}`;
}
// Millisecondi di blocco residui (0 = può provare).
function loginBlockedMs(key, now = Date.now()) {
  ricaricaLoginFails();
  const e = loginFails.get(key);
  if (!e || !e.until) return 0;
  return e.until > now ? e.until - now : 0;
}
function noteLoginFail(key, now = Date.now(), maxFail = LOGIN_MAX_FAIL) {
  ricaricaLoginFails();
  const e = loginFails.get(key) || { n: 0, until: 0, ts: now };
  if (e.until && e.until <= now) e.n = 0;    // blocco scaduto: riparte da zero
  // Errori più vecchi di LOGIN_LOCK_MS non si sommano a quelli di adesso. Serve da quando il contatore
  // per IP non si azzera più al login riuscito (vedi /api/login): senza questa finestra un PC usato da
  // più persone arriverebbe a 50 errori sommando quelli di settimane.
  if (now - e.ts > LOGIN_LOCK_MS) e.n = 0;
  e.n++;
  e.ts = now;
  if (e.n >= maxFail) { e.until = now + LOGIN_LOCK_MS; e.n = 0; }
  loginFails.set(key, e);
  pruneLoginFails(now);
  salvaLoginFails();
}
function clearLoginFails(key) {
  ricaricaLoginFails();
  if (loginFails.delete(key)) salvaLoginFails();
}
// Un admin ha reimpostato la password DOPO l'ultimo errore: i blocchi di quell'utente
// non valgono più. I blocchi stanno nella RAM di ogni processo (portale utenti e
// plancia admin), mentre utenti.json lo leggono tutti: per questo lo sblocco si
// riconosce dalla data scritta lì (sbloccatoIl) e non da una chiamata fra processi.
function applicaSblocco(user, chiavi) {
  if (!user || !user.sbloccatoIl) return;
  const t = Date.parse(user.sbloccatoIl);
  for (const k of chiavi) { const e = loginFails.get(k); if (e && e.ts < t) clearLoginFails(k); }
}

// ---------------------------------------------------------------------------
// Password del portale valida negli altri programmi (POST /api/verifica-password).
// SkyTower, InCampo (anche l'app per telefono) e VFP Transfer hanno un loro login
// con email/nome e password: quando la loro password non coincide chiedono qui se
// è quella del portale, così a ogni persona basta una password sola. Le password
// proprie dei programmi restano valide come riserva (scelta del 06/11/2026).
// La chiamata la fa il BACKEND del programma con il token della suite: il browser
// non arriva mai qui, e l'IP che conta per i blocchi è quello della persona, che il
// programma passa nel corpo (lo ha visto lui; noi vedremmo solo il suo server).
// ---------------------------------------------------------------------------
// Programmi fuori dal registro APPS che possono comunque chiedere la verifica.
// Vuoto dall'11/11/2026: VFP Transfer, l'unico che c'era, è entrato nel registro APPS (senza tessera)
// per avere la sua spunta in Amministrazione > Utenti. Resta per un eventuale programma futuro che
// verifica la password senza essere un programma del portale: qui non si controlla l'abilitazione.
const APP_FUORI_PORTALE = {};

// Tetto agli errori per programma chiamante (26/11/2026, revisione di sicurezza del 13/11).
// I blocchi per tentativi contano sull'IP della persona, ma quell'IP lo dichiara il programma che
// chiama: chi avesse il token della suite potrebbe provare password all'infinito cambiando `ip` a
// ogni chiamata. Qui si contano le password sbagliate PER PROGRAMMA, qualunque IP dichiari: oltre
// VERIFICA_MAX_ERRORI_APP in VERIFICA_FINESTRA_MS quel programma riceve 429 fino alla fine della
// finestra (gli altri programmi e il login del portale continuano a funzionare). 500 in 15 minuti
// è molto sopra l'uso vero di un'azienda e molto sotto quello che serve a indovinare una password.
// Il conto sta in memoria: un riavvio del portale lo azzera. Si regola con PORTALE_VERIFICA_MAX_ERRORI.
const VERIFICA_MAX_ERRORI_APP = Math.max(1, Number(process.env.PORTALE_VERIFICA_MAX_ERRORI) || 500);
const VERIFICA_FINESTRA_MS = 15 * 60 * 1000;
const erroriVerificaApp = new Map();   // appId -> { inizio, n, segnalato }

/** Millisecondi che mancano alla fine del blocco del programma, 0 se non è bloccato. */
function verificaAppBloccataMs(appId, now = Date.now()) {
  const e = erroriVerificaApp.get(appId);
  if (!e) return 0;
  if (now - e.inizio >= VERIFICA_FINESTRA_MS) { erroriVerificaApp.delete(appId); return 0; }
  return e.n >= VERIFICA_MAX_ERRORI_APP ? e.inizio + VERIFICA_FINESTRA_MS - now : 0;
}

/** Una password sbagliata in più per il programma; la finestra parte dal primo errore. */
function notaErroreVerificaApp(appId, now = Date.now()) {
  const e = erroriVerificaApp.get(appId);
  if (!e || now - e.inizio >= VERIFICA_FINESTRA_MS) erroriVerificaApp.set(appId, { inizio: now, n: 1, segnalato: false });
  else e.n += 1;
}

// L'utente del portale per quello che la persona ha scritto nel login dell'altro
// programma: lo username, oppure l'email (quella impostata dall'admin o quella
// dedotta username@dominio, la stessa che /api/verify manda a SkyTower e InCampo).
// Un'email condivisa da due utenti non identifica nessuno: null.
function trovaUtentePerLogin(lista, login) {
  const l = String(login || '').toLowerCase().trim();
  if (!l) return null;
  const perNome = lista.find((u) => u.username === l);
  if (perNome) return perNome;
  if (!l.includes('@')) return null;
  const perEmail = lista.filter((u) => emailUtente(u) === l);
  return perEmail.length === 1 ? perEmail[0] : null;
}

// Un IP scritto dal programma chiamante: solo cifre, punti, due punti (IPv4/IPv6),
// niente altro, così non finisce testo arbitrario nel registro o nelle chiavi.
function ipValido(ip) {
  const s = String(ip || '').trim();
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(s)) return '';
  return s.startsWith('::ffff:') ? s.slice(7) : (s === '::1' ? '127.0.0.1' : s);
}

/**
 * Verifica username/email + password del portale per conto di un altro programma.
 * Stesse regole del login del portale: stessi contatori di tentativi falliti (per
 * utente+IP della persona e per solo IP), stesso sblocco dell'admin, account
 * disattivato respinto. In più: chi deve ancora scegliere la sua password (password
 * temporanea) la sceglie prima nel portale, e se il programma è nel registro APPS
 * la persona deve averlo fra i suoi programmi (gli admin del portale entrano ovunque).
 * corpo = { login, password, app, ip }; ipChiamante = IP del server che chiama,
 * usato solo se il corpo non porta l'IP della persona.
 * Ritorna { status, body, headers }: 200 con chi è, 400/401/403/429 con error.
 */
function verificaPasswordApp(corpo, ipChiamante, now = Date.now()) {
  const c = corpo && typeof corpo === 'object' ? corpo : {};
  const login = String(c.login || '').toLowerCase().trim().slice(0, 200);
  const password = String(c.password || '');
  const appId = String(c.app || '');
  const app = APPS.find((a) => a.id === appId);
  const nomeApp = app ? app.nome : APP_FUORI_PORTALE[appId];
  if (!nomeApp) return { status: 400, body: { ok: false, error: 'Programma sconosciuto' } };
  if (!login || !password) return { status: 400, body: { ok: false, error: 'Login e password obbligatori' } };
  const ip = ipValido(c.ip) || ipChiamante || '';

  // Tetto per programma: si controlla prima di guardare la password, così durante il blocco non si
  // può più provare nulla da quel programma (nemmeno la password giusta: tornerà a fine finestra).
  const tettoMs = verificaAppBloccataMs(appId, now);
  if (tettoMs > 0) {
    const e = erroriVerificaApp.get(appId);
    // nel registro una riga sola per finestra, non una per chiamata respinta
    if (!e.segnalato) {
      e.segnalato = true;
      logAccesso({ ts: new Date(now).toISOString(), username: null, nome: null, appId, appNome: nomeApp, azione: 'verifica-tetto', ip });
      console.warn(`[portale] verifica-password: ${nomeApp} ha superato ${VERIFICA_MAX_ERRORI_APP} password sbagliate in 15 minuti, bloccato fino a fine finestra`);
    }
    const min = Math.ceil(tettoMs / 60000);
    return {
      status: 429,
      body: { ok: false, motivo: 'tetto-programma', error: `Troppi accessi falliti da ${nomeApp}. Riprova tra ${min} ${min === 1 ? 'minuto' : 'minuti'} o entra dal Portale.` },
      headers: { 'Retry-After': String(Math.ceil(tettoMs / 1000)) },
    };
  }

  const lista = loadUtenti();
  const user = trovaUtentePerLogin(lista, login);
  // Contatore sullo username vero quando la persona è riconosciuta (email o nome
  // fanno lo stesso budget di tentativi), altrimenti su quello che ha scritto.
  const key = loginKey(user ? user.username : login, ip);
  const keyIp = loginKey('*', ip);
  applicaSblocco(user, [key, keyIp]);
  const bloccoMs = Math.max(loginBlockedMs(key, now), loginBlockedMs(keyIp, now));
  if (bloccoMs > 0) {
    const min = Math.ceil(bloccoMs / 60000);
    logAccesso({ ts: new Date(now).toISOString(), username: user ? user.username : login.slice(0, 60), nome: user ? user.nome : null, appId, appNome: nomeApp, azione: 'login-bloccato', ip });
    return {
      status: 429,
      body: { ok: false, error: `Troppi tentativi falliti. Riprova tra ${min} ${min === 1 ? 'minuto' : 'minuti'}.` },
      headers: { 'Retry-After': String(Math.ceil(bloccoMs / 1000)) },
    };
  }
  // Utente sconosciuto: scrypt a vuoto, stesso tempo di una password sbagliata.
  const pwOk = user && user.salt && user.hash ? verifyPw(user, password) : (hashPw(password, SALT_FINTO), false);
  if (!pwOk) {
    noteLoginFail(key, now);
    noteLoginFail(keyIp, now, LOGIN_MAX_FAIL_IP);
    notaErroreVerificaApp(appId, now);
    return { status: 401, body: { ok: false, error: 'Credenziali non valide' } };
  }
  clearLoginFails(key);   // solo il contatore di questa persona: quello del PC resta (vedi /api/login)
  if (user.disattivato) {
    logAccesso({ ts: new Date(now).toISOString(), username: user.username, nome: user.nome, appId, appNome: nomeApp, azione: 'login-disattivato', ip });
    return { status: 403, body: { ok: false, motivo: 'disattivato', error: 'Account del Portale disattivato: rivolgiti a un amministratore' } };
  }
  // Password temporanea data dall'admin: non deve aprire i programmi prima che la
  // persona ne abbia scelta una sua (il portale la obbliga al primo accesso).
  if (user.mustChange) {
    return { status: 403, body: { ok: false, motivo: 'cambia-password', error: 'Prima scegli la tua password nel Portale, poi usala qui' } };
  }
  // Solo il ruolo di utenti.json: l'elevazione per IP del portale vale per chi è
  // davanti al portale, non per un IP riferito da un altro programma.
  const sessione = { username: user.username, ruolo: user.ruolo, adm: [] };
  if (app && !accessoApp(app, sessione)) {
    return { status: 403, body: { ok: false, motivo: 'non-abilitato', error: `${nomeApp} non è fra i tuoi programmi del Portale: chiedi l'abilitazione a un amministratore` } };
  }
  logAccesso({ ts: new Date(now).toISOString(), username: user.username, nome: user.nome, appId, appNome: nomeApp, azione: 'login-app', ip });
  return {
    status: 200,
    body: {
      ok: true, username: user.username, nome: user.nome, ruolo: user.ruolo,
      email: emailUtente(user), admin: user.ruolo === 'admin',
      proprietario: eProprietario(lista, user.username),   // 11/11/2026, CONTRATTI § 12
    },
  };
}

/**
 * Profilo del portale di una persona, per un altro programma (POST /api/suite/profilo, 11/11/2026).
 * Decisione dell'utente "il profilo del portale vale in ogni programma" (scelte 2b e 3b): SkyTower,
 * InCampo, VFP Transfer e Analista Dati, che hanno account propri, lo chiedono a OGNI login o ingresso
 * — anche quando la persona entra con la password del programma — e allineano l'account: admin dato e
 * tolto come nel portale, nome ed email aggiornati, ingresso rifiutato a chi è disattivato o non ha più
 * quel programma fra i suoi. Lo chiedono anche prima di dare o togliere l'admin dentro l'app, per sapere
 * se chi agisce è il proprietario della suite.
 * Server a server col token della suite (la rotta controlla X-Suite-Token): niente contatore di
 * tentativi, che è dei login con password. corpo = { login: username o email, app: id del registro }.
 * Ritorna { status, body }:
 *   200 { ok, trovato: true, username, nome, email, ruolo, admin, proprietario, disattivato, mustChange, abilitato }
 *   200 { ok, trovato: false }   (nessun utente, o email di due utenti: non identifica nessuno)
 *   400 login mancante o programma sconosciuto.
 * admin = ruolo admin e account attivo, MAI l'elevazione per IP (vale solo davanti a quel PC);
 * abilitato = account attivo e programma fra i suoi (gli admin del portale li hanno tutti).
 */
function profiloPerApp(corpo) {
  const c = corpo && typeof corpo === 'object' ? corpo : {};
  const login = String(c.login || '').toLowerCase().trim().slice(0, 200);
  const appId = String(c.app || '');
  const app = APPS.find((a) => a.id === appId);
  if (!app && !APP_FUORI_PORTALE[appId]) return { status: 400, body: { ok: false, error: 'Programma sconosciuto' } };
  if (!login) return { status: 400, body: { ok: false, error: 'Login mancante' } };
  const lista = loadUtenti();
  const u = trovaUtentePerLogin(lista, login);
  if (!u) return { status: 200, body: { ok: true, trovato: false } };
  const attivo = !u.disattivato;
  const abilitato = attivo && (app ? accessoApp(app, { username: u.username, ruolo: u.ruolo, adm: [] }) : true);
  return {
    status: 200,
    body: {
      ok: true, trovato: true, username: u.username, nome: u.nome || u.username, email: emailUtente(u),
      ruolo: u.ruolo, admin: u.ruolo === 'admin' && attivo, proprietario: eProprietario(lista, u.username),
      disattivato: !attivo, mustChange: !!u.mustChange, abilitato,
    },
  };
}

/**
 * Utenti da copiare nel programma online `appId` (online.js, decisione del 18/12/2026: le credenziali
 * del portale valgono anche nei programmi su Vercel). Stesse regole di verificaPasswordApp, applicate
 * prima invece che al momento del login, perché online il portale non è raggiungibile:
 *   - account attivo;
 *   - password già scelta (chi ha ancora quella temporanea la cambia prima nel portale);
 *   - programma fra i suoi (gli admin del portale li hanno tutti). L'elevazione per IP non conta:
 *     vale solo per chi è davanti a quel PC.
 * Chi esce da queste regole sparisce dall'elenco alla copia successiva, e il programma online lo chiude fuori.
 * Ritorna [{ username, nome, email, admin, proprietario, salt, hash }]; [] se il programma non esiste.
 */
function utentiPerOnline(appId) {
  const app = APPS.find((a) => a.id === appId);
  if (!app) return [];
  const lista = loadUtenti();
  return lista
    .filter((u) => u && u.username && u.salt && u.hash && !u.disattivato && !u.mustChange
      && accessoApp(app, { username: u.username, ruolo: u.ruolo, adm: [] }))
    .map((u) => ({
      username: u.username, nome: u.nome || u.username, email: emailUtente(u),
      admin: u.ruolo === 'admin', proprietario: eProprietario(lista, u.username),
      salt: u.salt, hash: u.hash,
    }));
}

// Sblocco di un account da parte di un admin: via i blocchi di quell'utente da
// QUALUNQUE PC (le chiavi sono "utente|ip").
function sbloccaUtente(username) {
  const pre = String(username || '').toLowerCase().trim() + '|';
  ricaricaLoginFails();
  for (const k of [...loginFails.keys()]) if (k.startsWith(pre)) loginFails.delete(k);
  salvaLoginFails();
}

// ---------------------------------------------------------------------------
// Richieste di aiuto dal login: password dimenticata o account bloccato.
// Chi non riesce a entrare lascia nome, cognome, email e (se lo ricorda)
// username; nella plancia degli admin compare un avviso con l'IP di provenienza,
// marcato interno/esterno, e da lì l'admin reimposta la password.
// ---------------------------------------------------------------------------
const RICHIESTE_FILE = path.join(DATA_DIR, 'richieste.json');
const RICHIESTE_MAX_IP_ORA = 5;          // per IP: oltre, 429 (niente spam di avvisi)
const RICHIESTE_CAP = 500;               // richieste conservate
const richiesteIp = new Map();           // ip -> [ms, ...] dell'ultima ora

// IP della rete aziendale o esterno? Pura (testata). Privati IPv4 (10/8,
// 172.16/12, 192.168/16), loopback, link-local e IPv6 locali (fc00::/7, fe80::/10).
function ipInterno(ip) {
  const s = String(ip || '').toLowerCase();
  if (!s) return false;
  if (s === '::1' || s === 'localhost') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(s) || /^fe[89ab][0-9a-f]:/.test(s)) return true;
  const n = ipv4ToInt(s);
  if (n == null) return false;
  const in4 = (base, bits) => ipMatches(s, base + '/' + bits);
  return in4('10.0.0.0', 8) || in4('172.16.0.0', 12) || in4('192.168.0.0', 16)
    || in4('127.0.0.0', 8) || in4('169.254.0.0', 16);
}

// Controlla e ripulisce i campi del modulo. Pura (testata).
function validaRichiesta(b) {
  const t = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  const d = {
    nome: t(b && b.nome, 60), cognome: t(b && b.cognome, 60),
    email: t(b && b.email, 120), username: t(b && b.username, 60).toLowerCase(),
    messaggio: t(b && b.messaggio, 500),
  };
  if (b && b.sito) return { ok: false, errore: 'Richiesta non valida' };   // campo esca per i bot
  if (!d.nome || !d.cognome) return { ok: false, errore: 'Scrivi nome e cognome' };
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(d.email)) return { ok: false, errore: 'Scrivi un indirizzo email valido: serve per ricontattarti' };
  return { ok: true, dati: d };
}

// A quale indirizzo si può mandare la password temporanea di una richiesta. Pura (testata).
// L'email della richiesta la scrive chi compila il modulo, senza login: chiunque può chiedere la
// password di "mario" indicando una casella propria. Finché la plancia proponeva "Mandala per
// email" verso quell'indirizzo, bastava che un admin evadesse la richiesta per consegnare
// l'account a un estraneo (falla trovata nelle prove di sicurezza del 30/12/2026).
// Vale solo l'email REGISTRATA dall'admin nell'account (campo `email`, pagina Utenti): non
// quella derivata <username>@dominio di emailUtente(), che serve alle app e può non essere una
// casella vera. `emailVerificata` dice se la richiesta indica proprio quell'indirizzo.
function emailPerRichiesta(r, utenti) {
  const u = r && r.username ? (utenti || []).find((x) => x.username === r.username) : null;
  const emailAccount = u ? String(u.email || '').trim().toLowerCase() : '';
  const chiesta = String((r && r.email) || '').trim().toLowerCase();
  return { emailAccount, emailVerificata: !!emailAccount && emailAccount === chiesta };
}

function loadRichieste() {
  try { const j = JSON.parse(fs.readFileSync(RICHIESTE_FILE, 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
}
function saveRichieste(list) {
  writeFileAtomic(RICHIESTE_FILE, JSON.stringify(list.slice(-RICHIESTE_CAP), null, 2));
}
function richiestaTroppoFrequente(ip, now = Date.now()) {
  const recenti = (richiesteIp.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (recenti.length >= RICHIESTE_MAX_IP_ORA) { richiesteIp.set(ip, recenti); return true; }
  recenti.push(now);
  richiesteIp.set(ip, recenti);
  if (richiesteIp.size > 2000) richiesteIp.clear();
  return false;
}

// Password temporanea leggibile al telefono: niente 0/O, 1/l/I.
function passwordTemporanea() {
  const alfabeto = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += alfabeto[b[i] % alfabeto.length];
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
}
// La mappa non deve crescere all'infinito: via le voci ferme da un pezzo e non
// più in blocco.
function pruneLoginFails(now = Date.now()) {
  for (const [k, e] of loginFails) {
    const scaduto = !e.until || e.until <= now;
    if (scaduto && (now - e.ts) > LOGIN_LOCK_MS) loginFails.delete(k);
  }
}

// ---------------------------------------------------------------------------
// Admin per-IP e per-app.
// Su un server centrale in LAN ogni PC ha un IP diverso: certe postazioni
// possono elevare l'utente (già loggato) ad admin solo in alcune app. Le regole
// stanno in data/ip-admin.json e vengono lette al login; l'insieme delle app
// abilitate finisce nel cookie di sessione, così /api/verify e /api/me lo sanno
// senza dover ricostruire l'IP reale del client (che le app, chiamando il
// portale da localhost, non vedrebbero).
// ---------------------------------------------------------------------------
function loadIpAdmin() {
  try {
    const j = JSON.parse(fs.readFileSync(IP_ADMIN_FILE, 'utf8'));
    return Array.isArray(j.rules) ? j.rules : [];
  } catch { return []; }
}

// IP reale del client. Dietro reverse proxy (nginx/IIS/Caddy) impostare
// TRUST_PROXY=1 per leggere X-Forwarded-For; senza proxy si usa l'IP del socket
// (l'header sarebbe falsificabile). Normalizza IPv4-mapped IPv6 e ::1.
// Dell'header si prende l'ULTIMO elemento: è quello aggiunto dal proxy che ha
// davvero visto il client; i precedenti li scrive il client stesso e con il
// primo chiunque sceglierebbe il proprio IP (regole IP -> admin, blocchi login).
function clientIp(req) {
  let ip = '';
  // Con SUITE_DOMINIO davanti c'e' il reverse proxy sulla stessa macchina: tutto
  // arriva da 127.0.0.1, e senza l'header ogni utente sembrerebbe "locale".
  // Ci si fida dell'header solo se il portale ascolta SOLO sul loopback e la
  // connessione viene da lì: altrimenti ogni processo locale (o, con HOST in
  // LAN, un PC della rete) potrebbe scriverlo.
  const remoto = String((req.socket && req.socket.remoteAddress) || '');
  const daLoopback = /^(127\.|::1$|::ffff:127\.)/.test(remoto);
  if (process.env.TRUST_PROXY === '1' || (SUITE_DOMINIO && HOST === '127.0.0.1' && daLoopback)) {
    ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  }
  if (!ip) ip = (req.socket && req.socket.remoteAddress) || '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);   // IPv4 mappato in IPv6
  if (ip === '::1') ip = '127.0.0.1';               // localhost IPv6
  return ip;
}

// Host su cui il browser ha aperto il portale (dall'header Host, senza porta).
// Serve a costruire gli URL delle app: se un PC in LAN apre il portale su
// http://192.168.1.5:8080, le sue app stanno su 192.168.1.5, non su "localhost"
// (che per quel browser sarebbe il PC dell'utente, dove non gira niente).
function portalHostname(req) {
  const host = String((req.headers && req.headers.host) || '').trim();
  if (!host) return 'localhost';
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);   // IPv6: [::1]:8080
  return host.split(':')[0] || 'localhost';
}

// URL pubblico di un'app, visto dal browser che ha chiesto la pagina. Sempre
// http: le app della suite servono HTTP in chiaro sulla loro porta, anche se il
// portale sta dietro TLS (il link è una navigazione, non un sotto-risorsa: il
// browser non lo blocca).
// Con SUITE_DOMINIO: https://<sottodominio>.<dominio>, servito dal reverse proxy.
function appUrl(req, app) {
  const sub = sottodominio(app);
  if (SUITE_DOMINIO && sub) return `${SUITE_SCHEMA}://${sub}.${SUITE_DOMINIO}`;
  return `http://${portalHostname(req)}:${app.porta}`;
}

// Sottodominio di un'app = nome della sua cartella (lettore-ddt, scadenzario...):
// un solo nome da ricordare, sul disco e nella barra degli indirizzi. null se la
// cartella non e' un'etichetta DNS valida.
function sottodominio(app) {
  const s = String(app.dir || '').toLowerCase();
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s) ? s : null;
}

// Origin ammessi in CORS su /api/verify: SOLO le app della suite. Le app girano
// sullo stesso host del portale (altre porte), quindi un origin legittimo ha
// sempre (a) una porta del registro APPS — o quella del portale — e (b) l'host
// con cui il browser sta parlando col portale, oppure il loopback.
// La versione precedente ammetteva qualunque IP privato: una pagina ostile
// ospitata su un altro PC della LAN poteva leggere username e ruolo di chi la
// apriva da loggato.
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i;
const SUITE_PORTS = new Set([PORT, ...APPS.map((a) => a.porta).filter(Boolean)]);   // VFP Transfer non ha porta qui
function isSuiteOrigin(origin, req) {
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  // Sottodomini: solo portale.<dominio> e <app>.<dominio> del registro, sullo
  // schema configurato. Non "qualunque *.<dominio>": un altro servizio sotto lo
  // stesso dominio non deve poter leggere chi e' loggato.
  if (SUITE_DOMINIO && u.protocol === `${SUITE_SCHEMA}:` && !u.port) {
    const h = u.hostname.toLowerCase();
    if (h === `portale.${SUITE_DOMINIO}`) return true;
    if (APPS.some((a) => sottodominio(a) && h === `${sottodominio(a)}.${SUITE_DOMINIO}`)) return true;
  }
  const porta = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
  if (!SUITE_PORTS.has(porta)) return false;
  if (LOOPBACK_HOST.test(u.hostname)) return true;
  // Stesso host (IP o nome di rete) su cui il browser ha aperto il portale.
  return u.hostname.toLowerCase() === portalHostname(req).toLowerCase();
}

function ipv4ToInt(ip) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(String(ip));
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    const o = Number(m[i]);
    if (o > 255) return null;
    n = (n * 256) + o;
  }
  return n >>> 0;
}

// Confronto IP contro un pattern: "*" (qualsiasi), CIDR IPv4 (192.168.1.0/24)
// oppure match esatto (IPv4 o IPv6).
function ipMatches(ip, pattern) {
  pattern = String(pattern || '').trim();
  if (!pattern) return false;
  if (pattern === '*') return true;
  if (pattern.includes('/')) {
    const [base, bitsStr] = pattern.split('/');
    const bits = Number(bitsStr);
    const a = ipv4ToInt(ip), b = ipv4ToInt(base);
    if (a == null || b == null || !(bits >= 0 && bits <= 32)) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (a & mask) === (b & mask);
  }
  return ip === pattern;
}

// App per cui questo IP concede l'admin. '*' = tutte (portale incluso).
function admForIp(ip) {
  const out = new Set();
  for (const rule of loadIpAdmin()) {
    if (!rule || !ipMatches(ip, rule.ip)) continue;
    const apps = Array.isArray(rule.apps) ? rule.apps : (rule.apps ? [rule.apps] : []);
    for (const a of apps) out.add(String(a));
  }
  return [...out];
}

// admin effettivo su una specifica app = admin "vero" (utenti.json) OPPURE
// abilitato dall'IP (dal cookie di sessione) per quell'app o per tutte ('*').
function isAdminForApp(session, appId) {
  if (!session) return false;
  if (session.ruolo === 'admin') return true;
  const adm = session.adm || [];
  return adm.includes('*') || adm.includes(appId);
}

// Programmi visibili a un utente. Elenco esplicito nel campo apps di
// utenti.json; se il campo non c'è vale il default — tutte le app tranne le
// adminOnly e le riservate. Letto da disco a ogni richiesta e non dal cookie,
// così una modifica vale subito e non alla scadenza della sessione (8 ore).
function appsUtente(username) {
  const u = loadUtenti().find((x) => x.username === username);
  if (!u) return [];
  return Array.isArray(u.apps) ? u.apps.map(String) : appsPredefinite();
}

// Default per chi non ha un elenco suo: le app di tutti. Le riservate no —
// vanno spuntate una per una in Amministrazione > Utenti.
function appsPredefinite() {
  return APPS.filter((a) => !a.adminOnly && !a.riservata).map((a) => a.id);
}

// Chi può usare un'app. Gli admin del portale entrano ovunque; le adminOnly si
// fermano lì; per tutte le altre decide l'elenco dei programmi dell'utente.
// Unico punto di verità: lo usano sia le card (canSeeApp) sia /api/verify, il
// gate SSO delle app. Nascondere solo la card lascerebbe l'app aperta a chi ne
// conosce l'indirizzo — che in LAN è una porta su un host noto.
function accessoApp(app, session) {
  if (accessoDiretto(app, session)) return true;
  // Un programma che ne comprende altri ("DDT e Magazzino" comprende il Magazzino): basta essere
  // abilitati a uno di quelli dentro. Vale per la tessera e per /api/verify, cioè per il gate SSO.
  return !!(app && Array.isArray(app.comprende) && app.comprende.some((id) => accessoDiretto(APPS.find((a) => a.id === id), session)));
}
function accessoDiretto(app, session) {
  if (!app || !session) return false;
  // soloProprietario (Ponte Trimble, 18/12/2026): solo il proprietario della suite, prima di ogni altra
  // regola — l'amministratore del portale o di quell'app non basta. Letto da utenti.json a ogni
  // richiesta, non dal cookie: togliere il proprietario vale subito.
  if (app.soloProprietario) return eProprietario(loadUtenti(), session.username);
  if (isAdminForApp(session, 'portale')) return true;
  if (app.adminOnly) return false;
  // Admin di quella specifica app (regola per-IP): entra anche senza spunta.
  if (isAdminForApp(session, app.id)) return true;
  return appsUtente(session.username).includes(app.id);
}

// Programmi con una tessera propria (home, plancia, assistente): non quelli che stanno dentro un altro.
// senzaTessera (VFP Transfer, 11/11/2026): nel registro solo per spunte e verifiche, si apre altrove.
const conTessera = (app) => !app.dentro && !app.senzaTessera;
// Programmi che il portale sa avviare e controllare (porta + launcher): non VFP Transfer.
const avviabile = (app) => !!(app && app.porta && app.launch && app.dir);

// Le app che si possono assegnare a un utente dall'area Amministrazione: tutte
// tranne le adminOnly, che seguono il ruolo e non le spunte.
function appAssegnabili() {
  return APPS.filter((a) => !a.adminOnly).map((a) => ({ id: a.id, nome: a.nome, riservata: !!a.riservata }));
}

// Ripulisce l'elenco che arriva dal client: solo id di app assegnabili, senza
// duplicati. Un id sconosciuto non è un errore da mostrare, è rumore da
// buttare — l'unica cosa che conta è non salvare un permesso per qualcosa che
// non esiste o che segue il ruolo (adminOnly).
function filtraApps(apps) {
  const validi = new Set(appAssegnabili().map((a) => a.id));
  const richiesti = Array.isArray(apps) ? apps : [];
  return [...new Set(richiesti.map(String).filter((id) => validi.has(id)))];
}

// Cosa è cambiato nei programmi di un utente, per il registro accessi (azione "abilita"):
// id aggiunti e tolti rispetto a prima (per chi non aveva un elenco suo, "prima" è il default
// appsPredefinite) e una frase con i nomi dei programmi, mostrata nella colonna Dettaglio.
// Prima del 06/11/2026 il registro scriveva solo l'elenco finale, senza dire cosa era cambiato.
function descriviAbilitazioni(utente, prima, dopo) {
  const nomeDi = (id) => (APPS.find((a) => a.id === id) || {}).nome || id;
  const p = new Set(prima || []);
  const d = new Set(dopo || []);
  const aggiunte = [...d].filter((id) => !p.has(id));
  const tolte = [...p].filter((id) => !d.has(id));
  const parti = [];
  if (aggiunte.length) parti.push('aggiunti ' + aggiunte.map(nomeDi).join(', '));
  if (tolte.length) parti.push('tolti ' + tolte.map(nomeDi).join(', '));
  return { aggiunte, tolte, dettaglio: `${utente}: ${parti.join('; ') || 'nessun cambiamento'}` };
}

// Chi è un utente in una riga, per il registro accessi (azioni "crea-utente" ed "elimina-utente"):
// username, nome, ruolo, email scritta a mano e — se ha un elenco suo — i programmi.
// Mai password né hash. Prima del 06/11/2026 creazione ed eliminazione non lasciavano traccia.
function descriviUtente(u) {
  const nomeDi = (id) => (APPS.find((a) => a.id === id) || {}).nome || id;
  const parti = [`${u.username} (${u.nome || 'senza nome'})`, u.ruolo === 'admin' ? 'amministratore' : 'utente'];
  if (u.email) parti.push(`email ${u.email}`);
  if (Array.isArray(u.apps)) parti.push('programmi: ' + (u.apps.map(nomeDi).join(', ') || 'nessuno'));
  return parti.join(', ');
}

// Riga del registro per l'import massivo (azione "importa-utenti"): quanti, i primi nomi, le righe scartate.
// I nomi si fermano a IMPORT_NOMI_MAX per non scrivere righe enormi con fogli da centinaia di utenti.
const IMPORT_NOMI_MAX = 10;
function descriviImport(aggiunti, scartati) {
  const nomi = aggiunti.slice(0, IMPORT_NOMI_MAX).join(', ') + (aggiunti.length > IMPORT_NOMI_MAX ? ', …' : '');
  const testa = aggiunti.length ? `${aggiunti.length} ${aggiunti.length === 1 ? 'utente creato' : 'utenti creati'}: ${nomi}` : 'nessun utente creato';
  const n = (scartati || []).length;
  return testa + (n ? ` · ${n} ${n === 1 ? 'riga scartata' : 'righe scartate'}` : '');
}

// ---------------------------------------------------------------------------
// Utility HTTP.
// ---------------------------------------------------------------------------
// Header di difesa. Le pagine del portale non hanno script inline (tutto in
// assets/js) né risorse esterne: la CSP può essere stretta a costo zero; resta
// 'unsafe-inline' solo per gli stili perché due pagine usano style="display:none".
// frame-ancestors 'none' + X-Frame-Options: la plancia non si incornicia da un
// altro sito (clickjacking); nosniff su tutto; HSTS lo mette Caddy (deploy/Caddyfile).
const HEADER_COMUNI = { 'X-Content-Type-Options': 'nosniff' };
const HEADER_PAGINA = Object.assign({
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
}, HEADER_COMUNI);
function sendJson(res, code, obj, headers) {
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, HEADER_COMUNI, headers || {}));
  res.end(JSON.stringify(obj));
}
function sendFile(res, file, type) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(500); return res.end('Errore lettura ' + path.basename(file)); }
    // il charset ha senso solo per i testi: le immagini della guida passano di qui così come sono
    const ct = /^image\//.test(type) ? type : type + '; charset=utf-8';
    res.writeHead(200, Object.assign({ 'Content-Type': ct }, type === 'text/html' ? HEADER_PAGINA : HEADER_COMUNI));
    res.end(data);
  });
}

// Documentazione per il visualizzatore /doc (pages/doc.html + assets/js/doc.js), dietro il login.
// "guida" è la guida utente con le immagini in docs/guida/ (indice README.md, capitoli NN-nome.md,
// immagini in img/); "readme" il README tecnico. Il vecchio guida.md della radice è solo un rimando.
// Nomi ammessi solo da questi schemi: niente percorsi liberi, quindi niente path traversal.
const GUIDA_DIR = path.join(__dirname, 'docs', 'guida');
const IMG_DOC = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
function fileDocumentazione(nome) {
  const n = String(nome || '');
  const fisso = { guida: path.join(GUIDA_DIR, 'README.md'), 'guida.md': path.join(GUIDA_DIR, 'README.md'),
    readme: path.join(__dirname, 'README.md'), 'readme.md': path.join(__dirname, 'README.md') }[n.toLowerCase()];
  let file = fisso || null;
  let tipo = 'text/markdown';
  const cap = /^guida\/(README|\d{2}-[a-z0-9-]+)\.md$/i.exec(n);
  const img = /^guida\/img\/([A-Za-z0-9_-][A-Za-z0-9._-]*)$/.exec(n);
  if (cap) file = path.join(GUIDA_DIR, cap[1] + '.md');
  else if (img && IMG_DOC[path.extname(img[1]).toLowerCase()]) {
    file = path.join(GUIDA_DIR, 'img', img[1]);
    tipo = IMG_DOC[path.extname(img[1]).toLowerCase()];
  }
  if (!file || !fs.existsSync(file)) return null;
  return { file, tipo };
}

// Serve i file statici da /assets (css, js, font). Pubblico: nessun dato
// sensibile, e la pagina di login ne ha bisogno prima dell'autenticazione.
const MIME = {
  '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',   // installazione come app sul telefono (PWA)
};
const TEXT_EXT = new Set(['.css', '.js', '.svg', '.webmanifest']);
function sendAsset(res, urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, '');
  const full = path.normalize(path.join(__dirname, rel));
  // Blocca il path traversal: deve restare dentro assets/.
  if (full !== ASSETS_DIR && !full.startsWith(ASSETS_DIR + path.sep)) {
    res.writeHead(403); return res.end('Vietato');
  }
  const ext = path.extname(full).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    // I font hanno hash immutabile: cache lunga. CSS/JS: sempre rivalidati.
    const cache = ext === '.woff2' || ext === '.woff'
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
    res.writeHead(200, Object.assign({
      'Content-Type': TEXT_EXT.has(ext) ? type + '; charset=utf-8' : type,
      'Cache-Control': cache,
    }, HEADER_COMUNI));
    res.end(data);
  });
}
// Origine del portale come la vede il browser: il nome pubblico dietro il
// proxy, altrimenti l'host con cui è stata fatta la richiesta.
function originePortale(req) {
  if (PORTALE_PUBBLICO) return PORTALE_PUBBLICO;
  const host = String((req.headers && req.headers.host) || '').trim();
  return host ? `${TLS_ON ? 'https' : 'http'}://${host}` : '';
}
// Difesa CSRF per le rotte che modificano qualcosa (POST/PUT/DELETE dopo il login).
// SameSite=Lax sul cookie non basta: le app della suite sullo stesso host (altra
// porta) o sotto *.<dominio> sono "same-site", e un <form enctype=text/plain> da
// una pagina ostile servita da una di loro manderebbe il cookie dell'admin con un
// corpo che JSON.parse accetta. Tre controlli, tutti puri (testati):
//  - Content-Type application/json: un form non può impostarlo, e un fetch
//    cross-origin con quel tipo richiede un preflight CORS che il portale non concede;
//  - Origin, se presente, deve essere quella del portale;
//  - Sec-Fetch-Site, se il browser lo manda, deve essere same-origin (o none).
// /api/presenza e /api/evento restano esenti: li chiama il backend delle app con
// l'header X-Cosedil-App, già controllato lì.
const CSRF_ESENTI = new Set(['/api/presenza', '/api/evento']);
function motivoCsrf(req, pathname) {
  const m = req.method;
  if (m !== 'POST' && m !== 'PUT' && m !== 'DELETE') return '';
  if (CSRF_ESENTI.has(pathname)) return '';
  const h = req.headers || {};
  const ct = String(h['content-type'] || '').toLowerCase();
  if (!ct.startsWith('application/json')) return 'Content-Type non JSON';
  const origin = h.origin;
  if (origin) {
    const mia = originePortale(req);
    if (!mia || String(origin).toLowerCase() !== mia.toLowerCase()) return 'Origin estranea';
  }
  const sfs = h['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') return 'richiesta da un altro sito';
  return '';
}
// Cosa fare quando un utente preme "Avvia" (pura, testata). Un'app già accesa
// non si rilancia: avvia.bat chiama libera-porta.bat, che UCCIDE il processo in
// ascolto, e i colleghi perderebbero il lavoro in corso. Il riavvio forzato
// (?forza=1) è riservato agli admin e finisce nel registro come 'riavvia'.
function decisioneAvvio({ accesa, forza, admin }) {
  if (!accesa) return 'avvia';
  if (!forza) return 'gia-accesa';
  return admin ? 'riavvia' : 'vietato';
}
// Username ammessi: minuscole, numeri, punto, trattino, underscore, max 40.
// Niente spazi, '/', caratteri di controllo o '*' (che collide con la chiave
// del contatore per IP del login). Nome visualizzato: max 80 (finisce nel cookie).
const USERNAME_RE = /^[a-z0-9._-]{1,40}$/;
function usernameValido(u) { return USERNAME_RE.test(String(u || '')); }
const NOME_MAX = 80;
function readJsonBody(req, maxBytes = 1e6) {
  return new Promise((resolve) => {
    let body = '';
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    req.on('data', (c) => {
      body += c;
      if (body.length > maxBytes) { req.destroy(); done({}); }   // body troppo grande
    });
    req.on('end', () => { try { done(JSON.parse(body || '{}')); } catch { done({}); } });
    req.on('error', () => done({}));
    req.on('close', () => done({}));                          // connessione chiusa: non restare appesi
  });
}

// ---------------------------------------------------------------------------
// Import utenti da foglio: legge .xlsx (ZIP+XML) o .csv senza dipendenze esterne.
// L'xlsx è uno ZIP: leggo la central directory, decomprimo con zlib (deflate raw)
// e faccio un parsing XML minimale di sharedStrings + primo foglio.
// ---------------------------------------------------------------------------
function xmlDecode(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');   // per ultimo: evita di ri-decodificare entità annidate
}

// --- ZIP: elenco voci dalla central directory + estrazione singola voce. ---
function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP non valido (EOCD assente)');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count && off + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    entries.push({ name, method, compSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
function zipRead(buf, entry) {
  const lo = entry.localOff;
  if (buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('ZIP: intestazione locale non valida');
  const nameLen = buf.readUInt16LE(lo + 26);
  const extraLen = buf.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + entry.compSize);
  if (entry.method === 0) return data;                 // stored
  if (entry.method === 8) return zlib.inflateRawSync(data); // deflate
  throw new Error('ZIP: compressione non supportata (' + entry.method + ')');
}

function parseSharedStrings(xml) {
  const out = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = re.exec(xml))) {
    let text = '';
    const tre = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tre.exec(m[1]))) text += xmlDecode(tm[1]);
    out.push(text);
  }
  return out;
}
function colToIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref || '');
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function parseSheet(xml, shared) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const inner = rm[1] || '';
    const cells = [];
    const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    while ((cm = cRe.exec(inner))) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const ref = (/r="([^"]+)"/.exec(attrs) || [])[1] || '';
      const t = (/t="([^"]+)"/.exec(attrs) || [])[1] || '';
      let val = '';
      if (t === 'inlineStr') {
        const tre = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tre.exec(body))) val += xmlDecode(tm[1]);
      } else {
        const raw = (/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body) || [])[1] || '';
        if (t === 's') { const i = parseInt(raw, 10); val = shared[i] != null ? shared[i] : ''; }
        else val = xmlDecode(raw);
      }
      const ci = colToIndex(ref);
      if (ci >= 0) cells[ci] = val; else cells.push(val);
    }
    rows.push(cells);
  }
  return rows;
}
function xlsxToRows(buf) {
  const entries = zipEntries(buf);
  const byName = {};
  entries.forEach((e) => { byName[e.name] = e; });
  const shared = byName['xl/sharedStrings.xml']
    ? parseSharedStrings(zipRead(buf, byName['xl/sharedStrings.xml']).toString('utf8'))
    : [];
  const sheetNames = entries.map((e) => e.name)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/(\d+)/)[1], 10) - parseInt(b.match(/(\d+)/)[1], 10));
  if (!sheetNames.length) throw new Error('Nessun foglio nel file xlsx');
  return parseSheet(zipRead(buf, byName[sheetNames[0]]).toString('utf8'), shared);
}

// --- CSV: delimitatore auto (';' Excel-IT o ','), gestione virgolette e BOM. ---
function csvToRows(buf) {
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delim = firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// --- Da tabella grezza a righe utente, mappando le intestazioni note. ---
const HEAD_ALIASES = {
  username: ['username', 'user', 'utente', 'userid', 'login', 'nomeutente'],
  nome: ['nome', 'nomecognome', 'nomeecognome', 'nominativo', 'name', 'cognomeenome', 'cognomenome'],
  password: ['password', 'pwd', 'pw', 'passwd', 'parolachiave'],
  ruolo: ['ruolo', 'role', 'tipo', 'tipologia'],
};
function normHead(s) {
  return String(s || '').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
}
function rowsToUsers(table) {
  let hi = -1;
  for (let i = 0; i < table.length; i++) {
    if ((table[i] || []).some((c) => String(c || '').trim() !== '')) { hi = i; break; }
  }
  if (hi < 0) throw new Error('Foglio vuoto');
  const colmap = {};
  (table[hi] || []).forEach((h, idx) => {
    const nh = normHead(h);
    for (const field in HEAD_ALIASES) {
      if (colmap[field] == null && HEAD_ALIASES[field].includes(nh)) colmap[field] = idx;
    }
  });
  if (colmap.username == null || colmap.nome == null) {
    throw new Error('Intestazioni non riconosciute: servono almeno le colonne "username" e "nome"');
  }
  const users = [];
  for (let i = hi + 1; i < table.length; i++) {
    const row = table[i] || [];
    if (!row.some((c) => String(c || '').trim() !== '')) continue;   // riga vuota: salta
    const cell = (idx) => (idx != null && row[idx] != null ? row[idx] : '');
    users.push({
      riga: i + 1,   // numero riga foglio (1-based) per la segnalazione
      username: cell(colmap.username),
      nome: cell(colmap.nome),
      password: cell(colmap.password),
      ruolo: cell(colmap.ruolo),
    });
  }
  return users;
}
function parseUsersSheet(buf) {
  const isXlsx = buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4B;  // 'PK' → zip/xlsx
  return rowsToUsers(isXlsx ? xlsxToRows(buf) : csvToRows(buf));
}

// ---------------------------------------------------------------------------
// Logica app.
// ---------------------------------------------------------------------------
function checkPort(porta) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (up) => { if (done) return; done = true; socket.destroy(); resolve(up); };
    socket.setTimeout(800);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(porta, '127.0.0.1');
  });
}
// PATH "fresco" per le app che lanciamo. Un processo Windows eredita l'ambiente
// di chi lo ha creato, e il portale spesso resta acceso per giorni: installare
// Tesseract o poppler mentre gira non basta, le app nate da qui continuerebbero
// a non trovarli fino al riavvio della macchina. Qui il PATH si rilegge dal
// registro (macchina + utente) a ogni avvio di app, così un programma appena
// installato è utilizzabile subito.
function pathDalRegistro() {
  if (process.platform !== 'win32') return process.env.PATH || '';
  const chiavi = [
    ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'Path'],
    ['HKCU\\Environment', 'Path'],
  ];
  const pezzi = [];
  for (const [chiave, valore] of chiavi) {
    try {
      const out = execFileSync('reg', ['query', chiave, '/v', valore], { encoding: 'utf8', timeout: 5000 });
      // riga tipo:  "    Path    REG_EXPAND_SZ    C:\\Windows;C:\\Windows\\system32"
      const m = out.match(/\s+Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i);
      if (m) pezzi.push(m[1].trim());
    } catch (e) { /* chiave illeggibile: si prosegue con quello che c'è */ }
  }
  if (!pezzi.length) return process.env.PATH || '';
  // %SystemRoot% e simili: nel registro restano non espansi (REG_EXPAND_SZ).
  const espandi = (s) => s.replace(/%([^%]+)%/g, (tutto, nome) => process.env[nome] || tutto);
  const voci = espandi(pezzi.join(';')).split(';').map((v) => v.trim()).filter(Boolean);
  // Il PATH del processo resta in coda: se il portale è stato avviato con
  // aggiunte proprie (una console, uno script), non le perde.
  for (const v of String(process.env.PATH || '').split(';')) {
    const t = v.trim();
    if (t) voci.push(t);
  }
  return [...new Set(voci)].join(';');
}

function launchApp(app) {
  if (!avviabile(app)) return { ok: false, error: `${app && app.nome} non si avvia dal portale` };
  const appDir = path.join(ROOT, app.dir);
  const launcher = path.join(appDir, app.launch);
  if (!fs.existsSync(launcher)) return { ok: false, error: 'Launcher non trovato: ' + launcher };
  // I launcher sono .vbs: wscript.exe li esegue SENZA alcuna finestra di terminale
  // (il .vbs a sua volta lancia il .bat nascosto). Per un eventuale .bat diretto
  // si ricade sul vecchio "start" (compatibilità).
  const isVbs = /\.vbs$/i.test(app.launch);
  // Il portale apre da sé la scheda dell'app (vedi launch() in assets/js/index.js):
  // i launcher che aprirebbero il browser a loro volta devono astenersi, altrimenti
  // l'utente si ritrova due schede. Avviati a mano (senza questa variabile) la
  // aprono normalmente. L'ambiente si eredita lungo wscript -> bat.
  //
  // HOST: le app ascoltano in locale di default. Se il portale è in ascolto in
  // LAN, però, manda i browser degli altri PC su http://<ip-portale>:<porta-app>
  // (vedi appUrl): un'app legata a 127.0.0.1 lì risponderebbe "connessione
  // rifiutata". Ereditando l'HOST del portale le app si legano dove serve, senza
  // che nessuno debba ricordarsi di configurarle una per una. A proteggerle
  // resta il gate SSO (shared/sso), non l'indirizzo di ascolto.
  // PATH riletto dal registro: vedi pathDalRegistro(). Windows distingue Path e
  // PATH solo nella forma, non nella sostanza: Node normalizza su PATH.
  //
  // Con SUITE_DOMINIO le app stanno dietro il reverse proxy: ascoltano solo in
  // locale (le espone il proxy, non la LAN) e il gate SSO, quando serve il
  // login, rimanda al portale pubblico invece che a localhost:8080. La verifica
  // della sessione resta in locale (COSEDIL_PORTAL), veloce e senza TLS.
  //
  // COSEDIL_EVENTI: dove l'app manda presenza e azioni (shared/sso). Il portale
  // che la avvia si propone lui, se nessuno l'ha già fissato a mano: così anche
  // un portale su un'altra porta (es. la plancia admin) riceve i segnali.
  const env = {
    ...process.env, PORTALE_APRE_BROWSER: '1', HOST, PATH: pathDalRegistro(),
    COSEDIL_EVENTI: process.env.COSEDIL_EVENTI || ('http://127.0.0.1:' + PORT),
    // SUITE_AVVISI_DIR: gli avvisi dell'app finiscono dove il portale li legge,
    // anche se DATA_DIR è stata spostata.
    SUITE_AVVISI_DIR: AVVISI_IN,
  };
  if (SUITE_DOMINIO) {
    env.HOST = '127.0.0.1';
    env.COSEDIL_PORTAL_PUBBLICO = PORTALE_PUBBLICO;
  }
  const child = isVbs
    ? spawn('wscript.exe', [launcher], { cwd: appDir, detached: true, stdio: 'ignore', windowsHide: true, env })
    : spawn('cmd.exe', ['/c', 'start', '', '/D', appDir, app.launch], { detached: true, stdio: 'ignore', windowsHide: true, env });
  child.unref();
  return { ok: true };
}

// --- Spegnimento di un'app --------------------------------------------------
// Le app sono processi staccati, lanciati da un .vbs: non ne conserviamo il PID
// (e comunque il PID del .vbs non è quello del server). L'unica cosa certa è la
// porta, quindi si risale al processo che è in ascolto lì e si chiude l'albero.

// PID in LISTENING sulla porta, secondo netstat. Righe tipo:
//   TCP    0.0.0.0:5050    0.0.0.0:0    LISTENING    1234
function parseNetstatPid(out, porta) {
  const pids = new Set();
  for (const line of String(out).split('\n')) {
    if (!/LISTENING/i.test(line)) continue;
    const col = line.trim().split(/\s+/);
    const local = col[1] || '';
    const pid = Number(col[col.length - 1]);
    if (!pid) continue;
    // La porta è l'ultimo ":" dell'indirizzo locale (IPv6: [::]:5050).
    const i = local.lastIndexOf(':');
    if (i < 0) continue;
    if (Number(local.slice(i + 1)) === Number(porta)) pids.add(pid);
  }
  return [...pids];
}

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout) => resolve({ err, stdout: stdout || '' }));
  });
}

async function pidsOnPort(porta) {
  // Niente '-p TCP': e' SOLO IPv4, e un'app legata a "localhost" (vite) ascolta su
  // [::1] = IPv6 ('-p TCPv6'): risultava "non accesa" e non si spegneva mai.
  // Le righe UDP non hanno LISTENING: le scarta parseNetstatPid.
  const { err, stdout } = await run('netstat', ['-ano']);
  if (err) { logError('netstat', err); return []; }
  return parseNetstatPid(stdout, porta);
}

async function stopApp(app) {
  const pids = await pidsOnPort(app.porta);
  if (!pids.length) return { ok: false, error: `${app.nome} non risulta acceso.` };
  const falliti = [];
  for (const pid of pids) {
    // /T chiude anche i figli (il .vbs lancia il .bat che lancia node/python),
    // /F non lascia scelta: queste app non hanno uno shutdown pulito da chiamare.
    const { err } = await run('taskkill', ['/PID', String(pid), '/T', '/F']);
    if (err) falliti.push(pid);
  }
  if (falliti.length === pids.length) {
    return { ok: false, error: 'Chiusura non riuscita: il processo potrebbe appartenere a un altro utente.' };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Avvio a caldo (pre-warm). Sul server centrale conviene tenere già accese le
// app più lente (OCR, Agente): così l'utente non aspetta il boot. La lista sta
// in data/warm.json ("apps": [...]) o nella variabile WARM_APPS; "all" = tutte.
// ---------------------------------------------------------------------------
function getWarmList() {
  const env = String(process.env.WARM_APPS || '').trim();
  let ids;
  if (env) {
    ids = env.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  } else {
    try {
      const j = JSON.parse(fs.readFileSync(WARM_FILE, 'utf8'));
      ids = Array.isArray(j.apps) ? j.apps.map((s) => String(s).trim().toLowerCase()) : [];
    } catch { ids = []; }
  }
  // solo i programmi che il portale sa avviare (non VFP Transfer, che non ha launcher qui)
  if (ids.includes('all') || ids.includes('*')) return APPS.filter(avviabile).map((a) => a.id);
  return ids.filter((id) => APPS.some((a) => a.id === id && avviabile(a)));
}

const WARM_BOOT_MS = 120_000;             // finestra di boot: non ri-lanciare mentre sta ancora partendo
const warmLaunchedAt = new Map();         // appId -> ultimo (ri)avvio a caldo
// App spente a mano da un admin: il keep-alive le lascia stare, altrimenti le
// riaccenderebbe entro 30 secondi e il pulsante "Ferma" sembrerebbe rotto.
// Il consenso torna quando qualcuno preme "Avvia" (o al riavvio del portale).
const spenteAMano = new Set();
// App viste accese da questo keep-alive: se una di queste sparisce senza che
// nessuno l'abbia fermata è caduta, e l'admin lo deve sapere.
const warmVisteSu = new Set();
async function warmApps() {
  for (const id of getWarmList()) {
    const app = APPS.find((a) => a.id === id);
    if (!app || !avviabile(app) || spenteAMano.has(id)) { warmVisteSu.delete(id); continue; }
    try {
      if (await checkPort(app.porta)) { warmVisteSu.add(id); continue; }    // già su: niente da fare
      if (Date.now() - (warmLaunchedAt.get(id) || 0) < WARM_BOOT_MS) continue; // sta ancora partendo
      if (warmVisteSu.delete(id)) {
        segnalaPortale({
          titolo: `${app.nome} si è fermata da sola`, livello: 'errore', chiave: 'caduta:' + id,
          testo: `Non risponde più sulla porta ${app.porta}: il portale la riavvia in automatico. Se si ripete, guardare i log dell'app.`,
        });
      }
      const r = launchApp(app);
      if (r.ok) {
        warmLaunchedAt.set(id, Date.now());
        console.log(`  [WARM] Avvio a caldo: ${app.nome} (porta ${app.porta})`);
      } else {
        logError('warm ' + id, r.error);
        segnalaPortale({ titolo: `${app.nome}: avvio a caldo non riuscito`, testo: String(r.error), livello: 'errore', chiave: 'avvio:' + id });
      }
    } catch (e) { logError('warm ' + id, e); }
  }
}

// ---------------------------------------------------------------------------
// Server.
// ---------------------------------------------------------------------------
const onRequest = async (req, res) => {
  try {
    await handle(req, res);
  } catch (e) {
    logError('richiesta ' + req.method + ' ' + req.url, e);
    if (!res.headersSent) { res.writeHead(500); res.end('Errore interno'); }
  }
};

// Con TLS_CERT/TLS_KEY il portale parla HTTPS da solo; senza, resta HTTP come
// prima. Se i certificati sono indicati ma illeggibili si ferma subito: partire
// in chiaro quando l'admin ha chiesto TLS sarebbe peggio di non partire.
function creaServer() {
  if (!TLS_ON) return http.createServer(onRequest);
  let cert, key;
  try {
    cert = fs.readFileSync(TLS_CERT);
    key = fs.readFileSync(TLS_KEY);
  } catch (e) {
    console.error('  [TLS] Certificati illeggibili: ' + e.message);
    console.error('  [TLS] Controlla TLS_CERT e TLS_KEY. Portale non avviato.');
    process.exit(1);
  }
  return https.createServer({ cert, key }, onRequest);
}
const server = creaServer();

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  // ---- Asset statici css/js/font (pubblici) ----
  if (p.startsWith('/assets/')) {
    return sendAsset(res, p);
  }

  // ---- Pagina di login (pubblica) ----
  // Contatto dell'amministratore, PRIMA del login: serve proprio a chi non
  // riesce a entrare ("Password dimenticata?"). Espone solo l'indirizzo.
  if (p === '/api/contatti') {
    return sendJson(res, 200, { emailAdmin: emailAdmin() });
  }

  // Richiesta di aiuto dal login (password dimenticata / account bloccato).
  // Senza sessione di proposito: chi è bloccato non può entrare. Non dice mai
  // se l'username esiste (lo vede solo l'admin), così il modulo non serve a
  // scoprire gli account.
  if (p === '/api/richiesta-password' && req.method === 'POST') {
    const ip = clientIp(req);
    if (richiestaTroppoFrequente(ip)) {
      return sendJson(res, 429, { ok: false, error: 'Hai già mandato diverse richieste: l’amministratore le ha ricevute. Riprova più tardi.' });
    }
    const v = validaRichiesta(await readJsonBody(req));
    if (!v.ok) return sendJson(res, 400, { ok: false, error: v.errore });
    const utente = v.dati.username ? loadUtenti().find((u) => u.username === v.dati.username) : null;
    const r = {
      id: crypto.randomBytes(6).toString('hex'), ts: new Date().toISOString(),
      ...v.dati, account: !!utente, ip, interno: ipInterno(ip), stato: 'aperta',
    };
    const list = loadRichieste();
    list.push(r);
    saveRichieste(list);
    if (utente) {
      logAccesso({ ts: r.ts, username: utente.username, nome: utente.nome, appId: null, appNome: null, azione: 'richiesta-aiuto', ip });
    }
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/login' || p === '/login.html') {
    return sendFile(res, path.join(PAGES_DIR, 'login.html'), 'text/html');
  }

  // ---- Login ----
  if (p === '/api/login' && req.method === 'POST') {
    // Stessa difesa delle rotte con sessione (motivoCsrf): JSON e stessa origine. Senza, una pagina di un
    // altro sito poteva far fare il login al browser della vittima con l'account di chi attacca (login CSRF).
    const csrfLogin = motivoCsrf(req, p);
    if (csrfLogin) return sendJson(res, 403, { ok: false, error: 'Richiesta rifiutata: ' + csrfLogin });
    const corpoLogin = await readJsonBody(req, 16 * 1024);   // username e password stanno in poche centinaia di byte
    // username accorciato e solo testo (nomeLogin): è la chiave dei contatori e finisce nel registro
    const username = nomeLogin(corpoLogin.username);
    const password = typeof corpoLogin.password === 'string' ? corpoLogin.password : '';
    const ip = clientIp(req);
    const key = loginKey(username, ip);
    // Chiave del contatore per solo IP: '*' non può collidere con uno username
    // vero (il login li normalizza e '*' non è un nome valido).
    const keyIp = loginKey('*', ip);

    // Sblocco fatto da un admin (reset password) DOPO l'ultimo errore: il blocco
    // non vale più (vedi applicaSblocco).
    applicaSblocco(loadUtenti().find((u) => u.username === String(username || '').toLowerCase().trim()), [key, keyIp]);

    const bloccoMs = Math.max(loginBlockedMs(key), loginBlockedMs(keyIp));
    if (bloccoMs > 0) {
      const min = Math.ceil(bloccoMs / 60000);
      logAccesso({
        ts: new Date().toISOString(), username: String(username || '').toLowerCase().trim(),
        nome: null, appId: null, appNome: null, azione: 'login-bloccato', ip,
      });
      segnalaPortale({
        titolo: `Accessi bloccati dal PC ${ip}`, livello: 'attenzione', chiave: 'login-bloccato:' + ip,
        testo: `Troppi tentativi di login falliti (ultimo utente provato: "${String(username || '').slice(0, 60)}"). Il blocco dura ${LOGIN_LOCK_MS / 60000} minuti.`,
      });
      return sendJson(res, 429, {
        ok: false,
        error: `Troppi tentativi falliti. Riprova tra ${min} ${min === 1 ? 'minuto' : 'minuti'}.`,
      }, { 'Retry-After': String(Math.ceil(bloccoMs / 1000)) });
    }

    const user = loadUtenti().find((u) => u.username === String(username || '').toLowerCase().trim());
    // Utente inesistente: scrypt a vuoto con salt fisso, così la risposta ha lo
    // stesso tempo di una password sbagliata e lo username non si indovina dal cronometro.
    const pwOk = user ? verifyPw(user, String(password || '')) : (hashPw(String(password || ''), SALT_FINTO), false);
    if (!pwOk) {
      noteLoginFail(key);
      noteLoginFail(keyIp, Date.now(), LOGIN_MAX_FAIL_IP);
      return sendJson(res, 401, { ok: false, error: 'Credenziali non valide' });
    }
    // Si azzera solo il contatore di questa persona da questo PC. Quello per IP NO: prima un login
    // riuscito lo azzerava, e chi aveva un account suo provava una password comune su tutti gli
    // username intercalando ogni tanto il proprio login valido, senza mai arrivare a LOGIN_MAX_FAIL_IP
    // (prova del 30/12/2026: 98 errori, 0 blocchi). Il contatore del PC si svuota da solo: gli errori
    // più vecchi di LOGIN_LOCK_MS non contano (noteLoginFail).
    clearLoginFails(key);
    // Disattivato da un admin: lo si dice solo a chi ha la password giusta,
    // così il messaggio non rivela quali account esistono.
    if (user.disattivato) {
      logAccesso({
        ts: new Date().toISOString(), username: user.username, nome: user.nome,
        appId: null, appNome: null, azione: 'login-disattivato', ip,
      });
      return sendJson(res, 403, { ok: false, error: 'Account disattivato: rivolgiti a un amministratore' });
    }
    const adm = admForIp(ip);   // app in cui questo IP eleva l'utente ad admin
    logAccesso({
      ts: new Date().toISOString(), username: user.username, nome: user.nome,
      appId: null, appNome: null, azione: 'login', ip, admApps: adm,
    });
    return sendJson(res, 200, { ok: true, ruolo: user.ruolo, nome: user.nome, mustChange: !!user.mustChange }, {
      'Set-Cookie': makeSessionCookie(user, adm),
    });
  }

  // ---- Logout ----
  if (p === '/api/logout' && req.method === 'POST') {
    // Uscita volontaria nel registro, così la plancia sa quando ha smesso.
    const chiEsce = getSession(req);
    if (chiEsce) {
      logAccesso({
        ts: new Date().toISOString(), username: chiEsce.username, nome: chiEsce.nome,
        appId: null, appNome: null, azione: 'logout', ip: clientIp(req),
      });
      // Chiusura di TUTTE le sessioni dell'utente solo se la richiesta viene davvero dal portale:
      // altrimenti una pagina ostile same-site potrebbe scollegarlo ovunque con un form.
      if (!motivoCsrf(req, p)) chiudiSessioni(chiEsce.username);
    }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': CLEAR_COOKIE });
  }

  // ---- Verifica sessione condivisa (SSO tra le app della suite) ----
  // I cookie su localhost sono condivisi tra le porte: il browser manda il
  // cookie "sid" anche a localhost:5050, :5170, ecc. Un'app della suite può
  // inoltrare qui quel cookie (dal proprio backend o via fetch con credenziali)
  // per sapere se l'utente è già loggato nel portale, e da chi.
  if (p === '/api/verify') {
    const origin = req.headers.origin || '';
    const cors = {};
    // Consenti le chiamate cross-origin solo dalle app della suite (stesso host
    // del portale, altra porta), mai da internet.
    if (isSuiteOrigin(origin, req)) {
      cors['Access-Control-Allow-Origin'] = origin;
      cors['Access-Control-Allow-Credentials'] = 'true';
      cors['Vary'] = 'Origin';
    }
    if (req.method === 'OPTIONS') {   // preflight CORS
      return sendJson(res, 204, {}, Object.assign({
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      }, cors));
    }
    const s = getSession(req);
    if (!s) return sendJson(res, 401, { ok: false }, cors);
    // Un'app può passare ?app=<id> per sapere se questa sessione è admin PER QUELL'APP.
    const appId = url.searchParams.get('app') || '';
    // Gate SSO vero e proprio: se l'app è riservata e questa sessione non vi ha
    // accesso, 403 — l'app la rifiuterà anche a chi ne digita l'indirizzo.
    const appChiesta = appId ? APPS.find((a) => a.id === appId) : null;
    // Password provvisoria (data da un admin, da cambiare al primo accesso): non apre nessun programma
    // finché la persona non ne sceglie una sua, come già fa /api/verifica-password. Prima una password
    // passata a voce o per email, se intercettata, apriva subito tutte le app (30/12/2026). Il gate
    // riconosce il motivo e rimanda la pagina al portale.
    const uVerifica = loadUtenti().find((x) => x.username === s.username);
    if (uVerifica && uVerifica.mustChange) {
      return sendJson(res, 403, { ok: false, motivo: 'cambia-password', error: 'Prima scegli la tua password nel Portale' }, cors);
    }
    // Id presente ma non nel registro: prima passava senza controllo d'accesso (appChiesta null), quindi
    // un programma riservato montato con l'id sbagliato o con maiuscole diverse ("Requisiti") si apriva
    // a ogni utente loggato. Ora è un rifiuto, con una riga a console per chi deve capire perché.
    if (appId && !appChiesta) {
      console.log(`  [verify] id programma sconosciuto "${appId.slice(0, 60)}" chiesto per ${s.username}: accesso rifiutato`);
      return sendJson(res, 403, { ok: false, motivo: 'programma-sconosciuto', error: 'Programma sconosciuto', app: appId.slice(0, 60) }, cors);
    }
    if (appChiesta && !accessoApp(appChiesta, s)) {
      return sendJson(res, 403, { ok: false, error: 'Accesso riservato', app: appId }, cors);
    }
    return sendJson(res, 200, {
      // nome e ruolo freschi da utenti.json (getSession), non quelli del cookie (11/11/2026)
      ok: true, username: s.username, nome: s.nome, ruolo: s.ruolo,
      email: emailUtente(loadUtenti().find((x) => x.username === s.username) || { username: s.username }),
      admin: appId ? isAdminForApp(s, appId) : (s.ruolo === 'admin'),
      // proprietario della suite: nelle app solo lui dà o toglie l'admin (CONTRATTI § 12)
      proprietario: !!s.proprietario,
      appsAdmin: s.adm || [],
      // diretto: abilitato proprio a QUELL'app, non solo a una di quelle che comprende ("DDT e Magazzino"
      // comprende il Magazzino: chi ha solo la spunta Magazzino entra dalla tessera ma non è un utente del
      // Lettore DDT). Il Lettore DDT lo usa per creare l'account solo a chi è abilitato al DDT (09/11/2026).
      diretto: appChiesta ? accessoDiretto(appChiesta, s) : true,
    }, cors);
  }

  // ---- Password del portale per gli altri programmi (vedi verificaPasswordApp) ----
  // Fuori dalla sessione: chi chiama è il server di SkyTower, InCampo o VFP
  // Transfer, che non ha il cookie della persona ma il token della suite. Senza
  // token 403: dal browser questa rotta non serve a nessuno e non deve diventare
  // un secondo modulo di login senza i controlli di /api/login.
  if (p === '/api/verifica-password' && req.method === 'POST') {
    if (!suite.verifica(req.headers['x-suite-token'])) return sendJson(res, 403, { ok: false, error: 'Token della suite mancante o errato' });
    const esito = verificaPasswordApp(await readJsonBody(req), clientIp(req));
    return sendJson(res, esito.status, esito.body, esito.headers);
  }

  // ---- Profilo del portale per gli altri programmi (vedi profiloPerApp, 11/11/2026) ----
  // Come /api/verifica-password: la chiama il backend di SkyTower, InCampo, VFP Transfer o Analista
  // con il token della suite, a ogni login, per allineare l'account al profilo del portale. Senza
  // token 403: dal browser direbbe a chiunque chi esiste e chi è admin.
  if (p === '/api/suite/profilo' && req.method === 'POST') {
    if (!suite.verifica(req.headers['x-suite-token'])) return sendJson(res, 403, { ok: false, error: 'Token della suite mancante o errato' });
    const esito = profiloPerApp(await readJsonBody(req));
    return sendJson(res, esito.status, esito.body);
  }

  // ================= da qui in poi serve la sessione =================
  const session = getSession(req);
  const wantsHtml = req.method === 'GET' && (req.headers.accept || '').includes('text/html');

  if (!session) {
    if (wantsHtml) { res.writeHead(302, { Location: '/login' }); return res.end(); }
    return sendJson(res, 401, { ok: false, error: 'Non autenticato' });
  }
  const csrf = motivoCsrf(req, p);
  if (csrf) {
    console.log(`  [CSRF] ${req.method} ${p} rifiutata (${csrf}) per ${session.username} da ${clientIp(req)}`);
    return sendJson(res, 403, { ok: false, error: 'Richiesta rifiutata: ' + csrf });
  }

  // Password provvisoria: finché non è cambiata la sessione serve solo a cambiarla. Le pagine già
  // rimandano a /password (me.mustChange); qui lo impone il server, perché chi chiama le API a mano
  // la pagina non la guarda. Restano /api/me (lo legge la pagina del cambio) e /api/password; il logout
  // è più su, fuori da questo controllo.
  if (p.startsWith('/api/') && p !== '/api/me' && p !== '/api/password') {
    const uSessione = loadUtenti().find((x) => x.username === session.username);
    if (uSessione && uSessione.mustChange) {
      // una navigazione (es. /api/online/apri/<id>) va alla pagina del cambio, una chiamata riceve il motivo
      if (wantsHtml) { res.writeHead(302, { Location: '/password' }); return res.end(); }
      return sendJson(res, 403, { ok: false, motivo: 'cambia-password', error: 'Prima scegli la tua password: quella che hai è provvisoria' });
    }
  }

  // admin "vero" (utenti.json) OPPURE elevato dall'IP per l'app "portale".
  // Governa sia l'area amministrazione sia la visibilità delle app adminOnly.
  const adminPortale = isAdminForApp(session, 'portale');
  // Un'app adminOnly o riservata è invisibile a chi non vi ha accesso: sparisce
  // dall'elenco e dallo stato, e non è né avviabile né apribile (le rotte
  // rispondono come se non esistesse).
  const canSeeApp = (app) => accessoApp(app, session);

  // ---- Chi sono (dati freschi da disco: ruolo/nome/mustChange aggiornati) ----
  if (p === '/api/me') {
    const u = loadUtenti().find((x) => x.username === session.username);
    if (!u) return sendJson(res, 401, { ok: false, error: 'Utente non più valido' }, { 'Set-Cookie': CLEAR_COOKIE });
    const appsAdmin = session.adm || [];
    const adminPortale = u.ruolo === 'admin' || appsAdmin.includes('*') || appsAdmin.includes('portale');
    return sendJson(res, 200, {
      username: u.username, nome: u.nome, ruolo: u.ruolo, mustChange: !!u.mustChange,
      email: emailUtente(u), appsAdmin, adminPortale, apps: appsUtente(u.username),
      proprietario: !!session.proprietario,   // la pagina Utenti mostra i comandi sugli admin solo a lui
    });
  }

  // ---- Registro unico delle commesse (lettura: tutti; scrittura: admin) ----
  // GET: i campi di sempre (altri programmi li leggono) più email_effettiva e cartella_effettiva per commessa e
  // documenti {dominio, cartellaBase}. PUT: indirizzo e cartella controllati prima di salvare (preparaDocumentiCommesse),
  // poi si creano le cartelle delle commesse non chiuse; quelle che non si creano finiscono in `avvisi`, non in errore.
  if (p === '/api/commesse') {
    if (req.method === 'GET') return sendJson(res, 200, vistaRegistro(undefined, { admin: adminPortale }));
    if (req.method === 'PUT') {
      if (!adminPortale) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
      const { commesse } = await readJsonBody(req, 4e6);
      if (!Array.isArray(commesse)) return sendJson(res, 400, { ok: false, error: 'Serve un elenco di commesse' });
      const pronte = preparaDocumentiCommesse(commesse);
      if (pronte.errore) return sendJson(res, 400, { ok: false, error: pronte.errore });
      const out = suite.salvaCommesse(pronte.commesse, { fonte: 'manuale', ...opzioniRegistro() });
      const avvisi = await creaCartelleCommesse(out);
      daFareCache.clear();
      logAccesso({ ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: 'portale', appNome: 'Portale (commesse)', azione: 'commesse', dettaglio: `${out.length} commesse nel registro` + (avvisi.length ? ` (${avvisi.length} cartelle non create)` : '') });
      const vista = vistaRegistro();
      return sendJson(res, 200, { ok: true, commesse: vista.commesse, documenti: vista.documenti, avvisi });
    }
  }
  if (p === '/api/commesse/importa' && req.method === 'POST') {
    if (!adminPortale) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const esito = await importaCommesse(session);
    logAccesso({ ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: 'portale', appNome: 'Portale (commesse)', azione: 'commesse', dettaglio: `importate dalle app: +${esito.aggiunte}, completate ${esito.completate}` });
    return sendJson(res, 200, esito);
  }
  // ---- Selettore delle cartelle del server (pagina Commesse, solo admin) ----
  // L'admin sceglie dove finiscono i documenti di una commessa. Mostra le cartelle del server, quindi stesso controllo
  // di PUT /api/commesse (adminPortale); il POST, che crea una cartella, è già passato dalla difesa CSRF qui sopra
  // (motivoCsrf: JSON, stessa origine). Solo cartelle, mai file. GET ?percorso=… (vuoto = cartella base + unità);
  // POST {percorso, nome} crea una sottocartella e rende il suo percorso.
  if (p === '/api/cartelle') {
    if (!adminPortale) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    if (req.method === 'GET') {
      // solo dalla pagina, mai come navigazione da un altro sito (vedi motivoLetturaCartelle)
      const motivo = motivoLetturaCartelle(req);
      if (motivo) {
        console.log(`  [CSRF] GET ${p} rifiutata (${motivo}) per ${session.username} da ${clientIp(req)}`);
        return sendJson(res, 403, { ok: false, error: 'Richiesta rifiutata: ' + motivo });
      }
      const r = await elencoCartelle(url.searchParams.get('percorso'));
      return sendJson(res, r.status, r.body);
    }
    if (req.method === 'POST') {
      const { percorso, nome } = await readJsonBody(req);
      const r = await creaSottocartella(percorso, nome);
      if (r.status === 200) logAccesso({ ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: 'portale', appNome: 'Portale (commesse)', azione: 'commesse', dettaglio: `cartella creata: ${r.body.percorso}` });
      return sendJson(res, r.status, r.body);
    }
    return sendJson(res, 405, { ok: false, error: 'Metodo non ammesso' }, { Allow: 'GET, POST' });
  }
  if (p === '/commesse' || p === '/commesse.html') {
    if (!adminPortale) { res.writeHead(302, { Location: '/' }); return res.end(); }
    return sendFile(res, path.join(PAGES_DIR, 'commesse.html'), 'text/html');
  }

  // ---- "Da fare oggi": cosa aspetta l'utente nelle app (home) ----
  if (p === '/api/da-fare') {
    if (url.searchParams.get('aggiorna') === '1') daFareCache.delete(session.username);
    const dati = await daFare(session, adminPortale, (app) => accessoApp(app, session));
    return sendJson(res, 200, daFarePerHost(dati, req.headers.host));
  }

  // ---- Pagina cambio password (richiede sessione) ----
  if (p === '/password' || p === '/password.html') {
    return sendFile(res, path.join(PAGES_DIR, 'password.html'), 'text/html');
  }

  // ---- Documentazione: pagina visualizzatore + sorgenti Markdown ----
  if (p === '/doc' || p === '/doc.html') {
    return sendFile(res, path.join(PAGES_DIR, 'doc.html'), 'text/html');
  }
  if (p.startsWith('/docs/')) {
    let nome = '';
    try { nome = decodeURIComponent(p.slice('/docs/'.length)); } catch { /* % malformato: 404 */ }
    const doc = fileDocumentazione(nome);
    if (!doc) { res.writeHead(404); return res.end('Not found'); }
    return sendFile(res, doc.file, doc.tipo);
  }

  // ---- Cambio password (qualsiasi utente autenticato) ----
  if (p === '/api/password' && req.method === 'POST') {
    const { attuale, nuova } = await readJsonBody(req);
    const list = loadUtenti();
    const u = list.find((x) => x.username === session.username);
    if (!u) return sendJson(res, 401, { ok: false, error: 'Sessione non valida' }, { 'Set-Cookie': CLEAR_COOKIE });
    // Stesso freno del login: con una sessione rubata non si deve poter provare
    // la password attuale a raffica per scoprirla e cambiarla.
    const keyPw = loginKey(session.username, clientIp(req));
    const bloccoPw = loginBlockedMs(keyPw);
    if (bloccoPw > 0) {
      return sendJson(res, 429, { ok: false, error: `Troppi tentativi falliti. Riprova tra ${Math.ceil(bloccoPw / 60000)} minuti.` },
        { 'Retry-After': String(Math.ceil(bloccoPw / 1000)) });
    }
    if (!verifyPw(u, String(attuale || ''))) {
      noteLoginFail(keyPw);
      return sendJson(res, 403, { ok: false, error: 'Password attuale errata' });
    }
    clearLoginFails(keyPw);
    const nuovaPw = String(nuova || '');
    if (nuovaPw.length < MIN_PW_LEN) return sendJson(res, 400, { ok: false, error: `La nuova password deve avere almeno ${MIN_PW_LEN} caratteri` });
    if (verifyPw(u, nuovaPw)) return sendJson(res, 400, { ok: false, error: 'La nuova password deve essere diversa da quella attuale' });
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = hashPw(nuovaPw, u.salt);
    u.mustChange = false;
    // Nuova password = nuova versione di sessione: ogni cookie emesso prima
    // (incluso quello di un eventuale ladro) smette di valere. Il cookie
    // rilasciato qui sotto porta già la versione nuova: chi ha cambiato la
    // password resta collegato.
    u.sv = (u.sv || 1) + 1;
    saveUtenti(list);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': makeSessionCookie(u, admForIp(clientIp(req))) });
  }

  // ---- Elenco app ----
  if (p === '/api/apps') {
    return sendJson(res, 200, {
      apps: APPS.filter((a) => conTessera(a) && canSeeApp(a)).map((a) => ({
        id: a.id, nome: a.nome, sottotitolo: a.sottotitolo, desc: a.desc,
        fai: a.fai, guida: a.guida,   // home utenti: l'attività e il suggerimento al passaggio del mouse
        porta: a.porta, tipo: a.tipo, url: appUrl(req, a),
        adminOnly: !!a.adminOnly,   // la home le raggruppa in "Area riservata"
        principale: !!a.principale,   // home utenti: in alto e in grande
        // Ha anche una versione online (online.js): la home mostra «versione online», che passa da
        // /api/online/apri/<id> e fa entrare senza un secondo login. Assente = solo in ufficio.
        online: !!online.programmi(DATA_DIR)[a.id],
      })),
      // Nomi di TUTTI i programmi che l'utente può vedere, anche quelli senza tessera propria (il Magazzino
      // dentro "DDT e Magazzino"): la plancia li usa per le righe di attività e "ultima app", che
      // altrimenti mostrerebbero l'id ("magazzino") al posto del nome.
      nomi: Object.fromEntries(APPS.filter((a) => canSeeApp(a)).map((a) => [a.id, a.nome])),
    });
  }

  // ---- Programmi online: ingresso con il biglietto firmato (online.js, 18/12/2026) ----
  // GET perché è una navigazione: la home apre questo indirizzo in una scheda nuova e il portale
  // rimanda il browser al programma online con un biglietto che vale 60 secondi, per quel programma
  // soltanto. Non cambia niente nel portale (a parte la riga nel registro), quindi niente CSRF.
  if (p.startsWith('/api/online/apri/') && req.method === 'GET') {
    const app = APPS.find((a) => a.id === p.split('/').pop());
    const dove = app && online.programmi(DATA_DIR)[app.id];
    if (!app || !dove || !canSeeApp(app)) return sendJson(res, 404, { ok: false, error: 'Programma online sconosciuto' });
    const lista = loadUtenti();
    const u = lista.find((x) => x.username === session.username);
    if (!u) return sendJson(res, 401, { ok: false, error: 'Utente non più valido' }, { 'Set-Cookie': CLEAR_COOKIE });
    // Password temporanea: prima se ne sceglie una propria, come per ogni altro programma.
    if (u.mustChange) { res.writeHead(302, { Location: '/password' }); return res.end(); }
    const busta = online.biglietto(app.id, {
      username: u.username, nome: u.nome, email: emailUtente(u),
      // solo il ruolo di utenti.json: l'elevazione per IP vale davanti a questo PC, non su internet
      admin: u.ruolo === 'admin', proprietario: eProprietario(lista, u.username),
    }, online.chiave(DATA_DIR).privata);
    logAccesso({ ts: new Date().toISOString(), username: u.username, nome: u.nome, appId: app.id, appNome: app.nome, azione: 'apri-online', ip: clientIp(req) });
    // no-store e no-referrer: il biglietto sta nell'indirizzo e non deve restare in una cache né
    // arrivare ad altri siti nell'intestazione Referer.
    res.writeHead(302, { Location: online.indirizzoIngresso(dove.url, busta), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    return res.end();
  }

  // ---- Programmi online: stato della copia degli utenti e chiave pubblica (solo admin) ----
  // chiavePubblica è il valore da mettere in PORTALE_CHIAVE_PUBBLICA nei programmi su Vercel: pubblica
  // davvero, serve solo a verificare le firme.
  if (p === '/api/online' && req.method === 'GET') {
    if (!adminPortale) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    return sendJson(res, 200, {
      ok: true, chiavePubblica: online.chiave(DATA_DIR).pubblica,
      programmi: sincronizzatoreOnline ? sincronizzatoreOnline.stato() : [],
    });
  }
  // «Sincronizza ora»: copia subito gli utenti a tutti i programmi online e dice com'è andata.
  if (p === '/api/online/sincronizza' && req.method === 'POST') {
    if (!adminPortale) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    if (!sincronizzatoreOnline) return sendJson(res, 503, { ok: false, error: 'Sincronizzazione non attiva' });
    await sincronizzatoreOnline.adesso();
    return sendJson(res, 200, { ok: true, programmi: sincronizzatoreOnline.stato() });
  }

  // ---- Assistente della suite ----
  // Risponde solo sulle app che questo utente può vedere: per un non-admin le
  // app adminOnly non esistono nemmeno come risposta.
  if (p === '/api/chat' && req.method === 'POST') {
    const { domanda } = await readJsonBody(req);
    const q = String(domanda || '').slice(0, 500);   // domande lunghe: tagliate
    return sendJson(res, 200, rispondiAssistente(q, APPS.filter((a) => conTessera(a) && canSeeApp(a)), { emailAdmin: emailAdmin() }));
  }

  // ---- Stato app ----
  if (p === '/api/status') {
    const stati = await Promise.all(APPS.filter((a) => avviabile(a) && canSeeApp(a)).map(async (a) => ({ id: a.id, online: await checkPort(a.porta) })));
    return sendJson(res, 200, { apps: stati });
  }

  // ---- Stato di una singola app (poll rapido dopo l'avvio) ----
  if (p.startsWith('/api/status/')) {
    const app = APPS.find((a) => a.id === p.split('/').pop());
    if (!app || !avviabile(app) || !canSeeApp(app)) return sendJson(res, 404, { ok: false, error: 'App sconosciuta' });
    return sendJson(res, 200, { id: app.id, online: await checkPort(app.porta) });
  }

  // ---- Avvia app (registra 'avvia') ----
  if (p.startsWith('/api/launch/') && req.method === 'POST') {
    const app = APPS.find((a) => a.id === p.split('/').pop());
    if (!app || !avviabile(app) || !canSeeApp(app)) return sendJson(res, 404, { ok: false, error: 'App sconosciuta' });
    const decisione = decisioneAvvio({ accesa: await checkPort(app.porta), forza: url.searchParams.get('forza') === '1', admin: adminPortale });
    if (decisione === 'gia-accesa') return sendJson(res, 200, { ok: true, giaAccesa: true });
    if (decisione === 'vietato') return sendJson(res, 403, { ok: false, error: 'È già accesa: il riavvio è riservato agli amministratori' });
    const r = launchApp(app);
    if (r.ok) {
      spenteAMano.delete(app.id);   // riavviata di proposito: il keep-alive può riprenderla
      logAccesso({
        ts: new Date().toISOString(), username: session.username, nome: session.nome,
        appId: app.id, appNome: app.nome, azione: decisione,   // 'avvia' o 'riavvia'
      });
    }
    return sendJson(res, r.ok ? 200 : 500, r);
  }

  // ---- Ferma app (solo admin del portale; registra 'ferma') ----
  // Un'app accesa tiene RAM anche quando non la usa nessuno: sul server centrale
  // con sei app calde la differenza si sente.
  if (p.startsWith('/api/stop/') && req.method === 'POST') {
    if (!adminPortale) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const app = APPS.find((a) => a.id === p.split('/').pop());
    if (!app || !avviabile(app) || !canSeeApp(app)) return sendJson(res, 404, { ok: false, error: 'App sconosciuta' });
    const r = await stopApp(app);
    if (r.ok) {
      spenteAMano.add(app.id);
      logAccesso({
        ts: new Date().toISOString(), username: session.username, nome: session.nome,
        appId: app.id, appNome: app.nome, azione: 'ferma',
      });
    }
    return sendJson(res, r.ok ? 200 : 409, r);
  }

  // ---- Registra apertura di un'app ('apri') ----
  if (p === '/api/log-access' && req.method === 'POST') {
    const { appId } = await readJsonBody(req);
    const app = APPS.find((a) => a.id === appId);
    if (!app || !canSeeApp(app)) return sendJson(res, 404, { ok: false });
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome,
      appId: app.id, appNome: app.nome, azione: 'apri',
    });
    return sendJson(res, 200, { ok: true });
  }

  // ---- Segnali dalle app: presenza ("la sto usando") e azioni fatte dentro ----
  // Li manda il BACKEND dell'app (shared/sso), inoltrando il cookie del browser:
  // è la sessione del portale a dire chi è l'utente, non il corpo della richiesta.
  // L'header X-Cosedil-App obbliga a un preflight CORS che il portale qui non
  // concede: una pagina di un altro sito non può scrivere nel registro a nome
  // di chi la apre.
  if ((p === '/api/presenza' || p === '/api/evento') && req.method === 'POST') {
    if (!req.headers['x-cosedil-app']) return sendJson(res, 400, { ok: false, error: 'Header X-Cosedil-App mancante' });
    // Solo il backend di un'app ha il token di servizio della suite: senza, un
    // utente potrebbe chiamare questa rotta dal browser col proprio cookie e
    // scrivere nel registro azioni mai fatte o presenze in app mai aperte
    // (revisione di sicurezza del 03/11/2026, punto 15).
    if (!suite.verifica(req.headers['x-suite-token'])) return sendJson(res, 403, { ok: false, error: 'Token della suite mancante o errato' });
    const body = await readJsonBody(req);
    const app = APPS.find((a) => a.id === (body && body.appId));
    if (!app || !canSeeApp(app)) return sendJson(res, 404, { ok: false });
    const chi = { username: session.username, nome: session.nome, appId: app.id, appNome: app.nome };
    if (p === '/api/presenza') {
      registraPresenza(chi);
      return sendJson(res, 200, { ok: true });
    }
    const evento = pulisciTestoEvento(body.azione, 80);
    if (!evento) return sendJson(res, 400, { ok: false, error: 'Azione mancante' });
    // Un'azione dimostra anche che l'app è in uso: allunga la presenza.
    registraPresenza(chi);
    logAccesso({
      ts: new Date().toISOString(), ...chi, azione: 'evento',
      evento, dettaglio: pulisciTestoEvento(body.dettaglio, 200),
    });
    return sendJson(res, 200, { ok: true });
  }

  // ================= area amministrazione =================
  const isAdmin = adminPortale;

  if (p === '/admin' || p === '/admin.html') {
    if (!isAdmin) { res.writeHead(302, { Location: '/' }); return res.end(); }
    return sendFile(res, path.join(PAGES_DIR, 'admin.html'), 'text/html');
  }

  // ---- Gestione utenti (solo admin): pagina; le API sono /api/utenti* ----
  if (p === '/utenti' || p === '/utenti.html') {
    if (!isAdmin) { res.writeHead(302, { Location: '/' }); return res.end(); }
    return sendFile(res, path.join(PAGES_DIR, 'utenti.html'), 'text/html');
  }

  // ---- Abilitazioni (solo admin): tabella utenti × programmi con le spunte.
  // Stessi dati e stesse API della finestra "Programmi" della pagina Utenti
  // (GET /api/utenti, PUT /api/utenti/<u>/apps), ma tutti gli utenti insieme:
  // si vede chi usa cosa e si abilita un programma a molti con un clic.
  if (p === '/abilitazioni' || p === '/abilitazioni.html') {
    if (!isAdmin) { res.writeHead(302, { Location: '/' }); return res.end(); }
    return sendFile(res, path.join(PAGES_DIR, 'abilitazioni.html'), 'text/html');
  }

  // ---- Avvisi dei programmi (solo admin) ----
  if (p === '/avvisi' || p === '/avvisi.html') {
    if (!isAdmin) { res.writeHead(302, { Location: '/' }); return res.end(); }
    return sendFile(res, path.join(PAGES_DIR, 'avvisi.html'), 'text/html');
  }
  if (p === '/api/avvisi' || p === '/api/avvisi/conteggio') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    raccogliAvvisi();
    const lista = loadAvvisi();
    if (p === '/api/avvisi/conteggio') {
      const aperti = lista.filter((a) => !a.visto_il);
      return sendJson(res, 200, { aperti: aperti.length, errori: aperti.filter((a) => a.livello === 'errore').length });
    }
    return sendJson(res, 200, vistaAvvisi(lista, nomeAppAvviso));
  }
  // Segna come visto un avviso ({ id }) o tutti gli aperti ({ tutti: true }).
  if (p === '/api/avvisi/visto' && req.method === 'POST') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const { id, tutti } = await readJsonBody(req);
    const lista = loadAvvisi();
    const ora = new Date().toISOString();
    const presi = lista.filter((a) => !a.visto_il && (tutti === true || a.id === id));
    if (!presi.length) return sendJson(res, 404, { ok: false, error: 'Avviso non trovato o già visto' });
    for (const a of presi) { a.visto_il = ora; a.visto_da = session.nome || session.username; }
    saveAvvisi(lista);
    return sendJson(res, 200, { ok: true, visti: presi.length });
  }

  // ---- Plancia degli admin: elenco utenti + attività di un utente ----
  if (p === '/api/plancia') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    // Chiude prima le sessioni d'uso scadute: la plancia non deve dare per
    // "dentro" chi ha chiuso l'app da un pezzo solo perché lo sweep non è passato.
    sweepPresenze();
    const registro = loadAccessi();
    const r = riepilogoUtenti(registro, loadUtenti());
    r.giorni = calendarioAttivita(registro);
    const ora = inUso(loadPresenze());
    for (const u of r.utenti) u.inUso = ora.filter((x) => x.username === u.username);
    r.numeri.inUsoOra = new Set(ora.map((x) => x.username)).size;
    return sendJson(res, 200, r);
  }
  // ---- Richieste di aiuto dal login: elenco, gestita, reimposta password ----
  if (p === '/api/richieste') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    // emailAccount / emailVerificata si calcolano adesso (non si salvano): l'email dell'account può
    // cambiare fra la richiesta e il momento in cui l'admin la guarda. Vedi emailPerRichiesta.
    const utenti = loadUtenti();
    const aperte = loadRichieste().filter((r) => r.stato === 'aperta').reverse()   // più recenti prima
      .map((r) => ({ ...r, ...emailPerRichiesta(r, utenti) }));
    return sendJson(res, 200, { richieste: aperte });
  }
  const mRich = /^\/api\/richieste\/([0-9a-f]{12})\/(gestita|reimposta)$/.exec(p);
  if (mRich && req.method === 'POST') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const list = loadRichieste();
    const r = list.find((x) => x.id === mRich[1]);
    if (!r) return sendJson(res, 404, { ok: false, error: 'Richiesta non trovata' });
    let password = null;
    let email = '';   // dove la plancia può proporre di mandarla: solo l'email registrata dell'account
    if (mRich[2] === 'reimposta') {
      const utenti = loadUtenti();
      const u = utenti.find((x) => x.username === r.username);
      if (!u) return sendJson(res, 404, { ok: false, error: 'Nessun account con questo username: crealo dalla pagina Utenti' });
      // Come /api/utenti/<u>/password: la password di un amministratore la reimposta solo il proprietario.
      const noRich = controlloAmministratori(utenti, session.username, u, 'password');
      if (noRich) return sendJson(res, noRich.status, { ok: false, error: noRich.error });
      // Password temporanea mostrata UNA volta all'admin, che la comunica a voce
      // o per mail; al primo accesso l'utente deve cambiarla. sv++ chiude le
      // sessioni ancora aperte, sbloccaUtente toglie il blocco per tentativi.
      // Per mail solo all'indirizzo registrato nell'account, mai a quello scritto
      // nella richiesta da chi l'ha compilata (emailPerRichiesta).
      email = emailPerRichiesta(r, utenti).emailAccount;
      password = passwordTemporanea();
      u.salt = crypto.randomBytes(16).toString('hex');
      u.hash = hashPw(password, u.salt);
      u.mustChange = true;
      u.sv = (u.sv || 1) + 1;
      u.sbloccatoIl = new Date().toISOString();   // vale anche per l'altro portale (vedi /api/login)
      saveUtenti(utenti);
      sbloccaUtente(u.username);
    }
    r.stato = 'gestita';
    r.gestitaDa = session.username;
    r.gestitaIl = new Date().toISOString();
    r.esito = mRich[2] === 'reimposta' ? 'password reimpostata' : 'gestita';
    saveRichieste(list);
    logAccesso({
      ts: r.gestitaIl, username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: mRich[2] === 'reimposta' ? 'reset-password' : 'richiesta-gestita', per: r.username || null,
    });
    return sendJson(res, 200, { ok: true, password, email });
  }

  if (p === '/api/attivita') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const chi = String(new URL(req.url, 'http://x').searchParams.get('utente') || session.username).toLowerCase();
    if (!loadUtenti().some((u) => u.username === chi)) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    // L'admin vede già l'intero registro (/api/accessi): qui nessun filtro per app.
    sweepPresenze();
    const g = String(new URL(req.url, 'http://x').searchParams.get('giorno') || '');
    const giorno = /^\d{4}-\d{2}-\d{2}$/.test(g) ? g : null;
    const r = riepilogoAttivita(loadAccessi(), chi, () => true, Date.now(), giorno);
    r.giorno = giorno;
    r.inUso = inUso(loadPresenze(), chi);
    return sendJson(res, 200, r);
  }

  if (p === '/api/accessi') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const list = loadAccessi().slice().reverse(); // più recenti prima
    return sendJson(res, 200, { accessi: list });
  }

  if (p === '/api/utenti') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    if (req.method === 'GET') {
      // Chi non ha un elenco suo vede il default: le caselle lo mostrano già
      // spuntato, così l'admin vede la situazione vera e non una riga vuota.
      const predefinite = appsPredefinite();
      const tutti = loadUtenti();
      const nomeProp = nomeProprietario(tutti);
      const list = tutti.map((u) => ({
        username: u.username, nome: u.nome, ruolo: u.ruolo, creato: u.creato,
        email: u.email || '', emailEffettiva: emailUtente(u),
        apps: Array.isArray(u.apps) ? u.apps : predefinite,
        attivo: !u.disattivato, mustChange: !!u.mustChange,
        proprietario: !!nomeProp && u.username === nomeProp,   // etichetta "Proprietario" nella pagina Utenti
      }));
      // assegnabili: le app da proporre come caselle nella tabella utenti.
      // soloAdmin: le adminOnly, senza casella perché seguono il ruolo; la
      // pagina Abilitazioni le nomina per spiegare perché non compaiono.
      // sonoProprietario: chi guarda la pagina può gestire gli amministratori (11/11/2026); per gli
      // altri admin la pagina blocca i comandi sulle righe admin (il server li rifiuta comunque).
      return sendJson(res, 200, {
        utenti: list, assegnabili: appAssegnabili(),
        soloAdmin: APPS.filter((a) => a.adminOnly).map((a) => ({ id: a.id, nome: a.nome })),
        sonoProprietario: !!session.proprietario,
      });
    }
    if (req.method === 'POST') {
      const { username, nome, password, ruolo, apps, email } = await readJsonBody(req);
      const uname = String(username || '').toLowerCase().trim();
      if (!uname || !nome || !password) return sendJson(res, 400, { ok: false, error: 'Dati mancanti' });
      if (!usernameValido(uname)) return sendJson(res, 400, { ok: false, error: 'Username non valido: lettere minuscole, numeri, punto, trattino e underscore (max 40)' });
      const mail = String(email || '').trim().toLowerCase();
      if (mail && !emailValida(mail)) return sendJson(res, 400, { ok: false, error: 'Email non valida' });
      if (String(password).length < MIN_PW_LEN) return sendJson(res, 400, { ok: false, error: `La password deve avere almeno ${MIN_PW_LEN} caratteri` });
      const list = loadUtenti();
      // Un amministratore nuovo lo crea solo il proprietario della suite (11/11/2026).
      if (ruolo === 'admin') {
        const no = controlloAmministratori(list, session.username, null, 'crea-admin');
        if (no) return sendJson(res, no.status, { ok: false, error: no.error });
      }
      if (list.some((u) => u.username === uname)) return sendJson(res, 409, { ok: false, error: 'Username già esistente' });
      // L'email che il nuovo utente avrà (scritta, o dedotta dallo username) non deve essere già di un altro
      if (emailOccupata(list, mail || `${uname}@${SUITE_EMAIL_DOMINIO}`, uname)) {
        return sendJson(res, 409, { ok: false, error: 'Email già usata da un altro utente' });
      }
      // mustChange: il nuovo utente dovrà impostare una propria password al primo accesso.
      const nuovo = makeUser(uname, String(nome).trim().slice(0, NOME_MAX), String(password), ruolo === 'admin' ? 'admin' : 'utente', true);
      // apps assente = niente campo: quell'utente segue il default, e se un
      // domani il default cambia lo segue anche lui.
      if (Array.isArray(apps)) nuovo.apps = filtraApps(apps);
      if (mail) nuovo.email = mail;
      list.push(nuovo);
      saveUtenti(list);
      // nel registro: chi l'ha creato (username) e chi è il nuovo utente (per + Dettaglio)
      logAccesso({
        ts: nuovo.creato, username: session.username, nome: session.nome, appId: null, appNome: null,
        azione: 'crea-utente', per: uname, ruolo: nuovo.ruolo, ip: clientIp(req), dettaglio: descriviUtente(nuovo),
      });
      return sendJson(res, 200, { ok: true });
    }
  }

  // ---- Import massivo utenti da foglio .xlsx / .csv ----
  // Il file arriva come base64 in JSON (niente parsing multipart). Ogni riga
  // valida diventa un utente con mustChange=true; le righe scartate sono
  // riportate con motivo. Password mancante → si usa quella predefinita.
  if (p === '/api/utenti/import' && req.method === 'POST') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const { dataBase64, defaultPassword } = await readJsonBody(req, 12e6);
    let buf;
    try { buf = Buffer.from(String(dataBase64 || ''), 'base64'); } catch { buf = null; }
    if (!buf || !buf.length) return sendJson(res, 400, { ok: false, error: 'File mancante o vuoto' });
    let righe;
    try { righe = parseUsersSheet(buf); }
    catch (e) { return sendJson(res, 400, { ok: false, error: 'File non leggibile: ' + e.message }); }

    const defPw = String(defaultPassword || '').trim();
    const list = loadUtenti();
    // Righe con ruolo admin: solo il proprietario della suite crea amministratori (11/11/2026); per gli
    // altri admin quelle righe si scartano col motivo, le altre entrano.
    const creaAdmin = !controlloAmministratori(list, session.username, null, 'crea-admin');
    const noti = new Set(list.map((u) => u.username));   // username già esistenti + già visti nel file
    const aggiunti = [];
    const scartati = [];
    for (const r of righe) {
      const uname = String(r.username || '').toLowerCase().trim();
      const nome = String(r.nome || '').trim();
      let pw = String(r.password || '').trim();
      if (!pw) pw = defPw;
      const ruolo = /^admin/i.test(String(r.ruolo || '').trim()) ? 'admin' : 'utente';
      if (!uname || !nome) { scartati.push({ riga: r.riga, username: uname, motivo: 'username o nome mancante' }); continue; }
      if (!usernameValido(uname)) { scartati.push({ riga: r.riga, username: uname, motivo: 'username non valido (minuscole, numeri, . _ -, max 40)' }); continue; }
      if (pw.length < MIN_PW_LEN) { scartati.push({ riga: r.riga, username: uname, motivo: `password assente o < ${MIN_PW_LEN} caratteri` }); continue; }
      if (noti.has(uname)) { scartati.push({ riga: r.riga, username: uname, motivo: 'username già esistente' }); continue; }
      if (ruolo === 'admin' && !creaAdmin) { scartati.push({ riga: r.riga, username: uname, motivo: 'ruolo admin: gli amministratori li crea solo il proprietario della suite' }); continue; }
      // l'email dedotta dallo username (dal foglio non arriva un'email) non deve essere quella impostata per un altro
      if (emailOccupata(list, `${uname}@${SUITE_EMAIL_DOMINIO}`, uname)) { scartati.push({ riga: r.riga, username: uname, motivo: `la sua email (${uname}@${SUITE_EMAIL_DOMINIO}) è già di un altro utente` }); continue; }
      list.push(makeUser(uname, nome, pw, ruolo, true));
      noti.add(uname);
      aggiunti.push(uname);
    }
    if (aggiunti.length) saveUtenti(list);
    // una riga sola per tutto il foglio, anche se non è entrato nessuno (resta la traccia del tentativo)
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: 'importa-utenti', aggiunti: aggiunti.slice(0, 200), scartati: scartati.length, ip: clientIp(req),
      dettaglio: descriviImport(aggiunti, scartati),
    });
    return sendJson(res, 200, { ok: true, aggiunti: aggiunti.length, scartati });
  }

  // ---- Email di un utente (solo admin): serve a InCampo e SkyTower per
  // riconoscerlo o crearlo; vuota = torna <username>@dominio ----
  if (p.startsWith('/api/utenti/') && p.endsWith('/email') && req.method === 'PUT') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(p.slice('/api/utenti/'.length, -'/email'.length));
    const { email } = await readJsonBody(req);
    const mail = String(email || '').trim().toLowerCase();
    if (mail && !emailValida(mail)) return sendJson(res, 400, { ok: false, error: 'Email non valida' });
    const list = loadUtenti();
    const u = list.find((x) => x.username === uname);
    if (!u) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    const noEmail = controlloAmministratori(list, session.username, u, 'email');
    if (noEmail) return sendJson(res, noEmail.status, { ok: false, error: noEmail.error });
    // L'email è la chiave con cui InCampo e SkyTower aprono la sessione senza
    // password: due utenti del portale con la stessa email sarebbero la stessa
    // persona di là. E ogni cambio resta nel registro accessi, con chi l'ha fatto.
    // Si confronta l'email EFFETTIVA di tutti (emailOccupata): anche quella dedotta <username>@dominio di chi
    // non ne ha una impostata, e anche quando qui la si svuota (torna quella dedotta di questo utente).
    if (emailOccupata(list, mail || `${uname}@${SUITE_EMAIL_DOMINIO}`, uname)) {
      return sendJson(res, 409, { ok: false, error: 'Email già usata da un altro utente' });
    }
    const prima = u.email || '';
    if (mail) u.email = mail; else delete u.email;
    saveUtenti(list);
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: 'email-utente', ip: clientIp(req), utente: uname, da: prima, a: mail,
    });
    daFareCache.delete(uname);
    return sendJson(res, 200, { ok: true, email: u.email || '', emailEffettiva: emailUtente(u) });
  }

  // ---- Programmi visibili a un utente (solo admin) ----
  // L'elenco sostituisce il precedente: le caselle spuntate sono l'elenco.
  // Non tocca la sessione dell'utente: appsUtente() rilegge da disco, quindi
  // una revoca vale dalla richiesta successiva senza obbligarlo a rifare login.
  if (p.startsWith('/api/utenti/') && p.endsWith('/apps') && req.method === 'PUT') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(p.slice('/api/utenti/'.length, -'/apps'.length));
    const { apps } = await readJsonBody(req);
    const list = loadUtenti();
    const u = list.find((x) => x.username === uname);
    if (!u) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    const noApps = controlloAmministratori(list, session.username, u, 'apps');
    if (noApps) return sendJson(res, noApps.status, { ok: false, error: noApps.error });
    const prima = Array.isArray(u.apps) ? u.apps : appsPredefinite();
    u.apps = filtraApps(apps);
    saveUtenti(list);
    // nel registro: a chi, cosa è stato aggiunto e tolto (colonna Dettaglio di /admin)
    const cambi = descriviAbilitazioni(uname, prima, u.apps);
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome,
      appId: 'portale', appNome: 'Portale (programmi utente)', azione: 'abilita',
      per: uname, aggiunte: cambi.aggiunte, tolte: cambi.tolte, dettaglio: cambi.dettaglio,
    });
    return sendJson(res, 200, { ok: true, apps: u.apps });
  }

  // ---- Password di un utente impostata dall'admin ----
  // Con "password" nel corpo si usa quella; senza, se ne genera una temporanea,
  // restituita UNA volta (il server tiene solo l'hash). In entrambi i casi
  // l'utente la cambia al primo accesso, le sue sessioni aperte si chiudono
  // (sv++) e cade l'eventuale blocco per tentativi falliti.
  const mPw = /^\/api\/utenti\/([^/]+)\/password$/.exec(p);
  if (mPw && req.method === 'POST') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(mPw[1]);
    const { password } = await readJsonBody(req);
    const scelta = String(password || '');
    if (scelta && scelta.length < MIN_PW_LEN) return sendJson(res, 400, { ok: false, error: `La password deve avere almeno ${MIN_PW_LEN} caratteri` });
    const list = loadUtenti();
    const u = list.find((x) => x.username === uname);
    if (!u) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    if (uname === session.username) return sendJson(res, 400, { ok: false, error: 'La tua password la cambi da «Password»' });
    // La password di un amministratore la reimposta solo il proprietario: chi la reimposta la conosce,
    // e potrebbe entrare al posto di quell'admin (11/11/2026).
    const noPw = controlloAmministratori(list, session.username, u, 'password');
    if (noPw) return sendJson(res, noPw.status, { ok: false, error: noPw.error });
    const nuova = scelta || passwordTemporanea();
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = hashPw(nuova, u.salt);
    u.mustChange = true;
    u.sv = (u.sv || 1) + 1;
    u.sbloccatoIl = new Date().toISOString();   // vale anche per l'altro portale (vedi /api/login)
    saveUtenti(list);
    sbloccaUtente(u.username);
    logAccesso({
      ts: u.sbloccatoIl, username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: 'reset-password', per: uname,
    });
    return sendJson(res, 200, { ok: true, password: scelta ? null : nuova });
  }

  // ---- Ruolo di un utente: utente <-> amministratore (11/11/2026) ----
  // PUT /api/utenti/<u>/ruolo { ruolo: 'admin' | 'utente' }. Solo il proprietario della suite
  // (controlloAmministratori), mai sul proprietario stesso, mai sull'ultimo admin attivo.
  // sv++: la persona rientra e il nuovo ruolo vale subito anche nelle app, che lo leggono da
  // /api/verify (fresco da utenti.json) e da /api/suite/profilo al prossimo login.
  const mRuolo = /^\/api\/utenti\/([^/]+)\/ruolo$/.exec(p);
  if (mRuolo && req.method === 'PUT') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(mRuolo[1]);
    const { ruolo } = await readJsonBody(req);
    if (ruolo !== 'admin' && ruolo !== 'utente') return sendJson(res, 400, { ok: false, error: 'Ruolo non valido: admin o utente' });
    const list = loadUtenti();
    const u = list.find((x) => x.username === uname);
    if (!u) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    const no = controlloAmministratori(list, session.username, u, ruolo === 'admin' ? 'promuovi' : 'declassa');
    if (no) return sendJson(res, no.status, { ok: false, error: no.error });
    if (u.ruolo === ruolo) return sendJson(res, 200, { ok: true, ruolo, invariato: true });
    if (ruolo === 'utente' && !u.disattivato && list.filter((x) => x.ruolo === 'admin' && !x.disattivato).length <= 1) {
      return sendJson(res, 400, { ok: false, error: "È l'ultimo amministratore attivo" });
    }
    const prima = u.ruolo || 'utente';
    u.ruolo = ruolo;
    u.sv = (u.sv || 1) + 1;   // sessioni aperte chiuse: si rientra col ruolo nuovo
    saveUtenti(list);
    const parola = (r) => (r === 'admin' ? 'amministratore' : 'utente');
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: 'ruolo-utente', per: uname, da: prima, a: ruolo, ip: clientIp(req),
      dettaglio: `${uname}: ${parola(prima)} → ${parola(ruolo)}`,
    });
    daFareCache.delete(uname);
    return sendJson(res, 200, { ok: true, ruolo });
  }

  // ---- Nome visualizzato di un utente (11/11/2026) ----
  // PUT /api/utenti/<u>/nome { nome }. Gli admin per gli utenti normali, il proprietario anche per gli
  // admin. Nessuna sessione da rifare: il nome lo leggono dal disco getSession e /api/verify, quindi
  // le app lo vedono cambiato alla prossima verifica (30 s di cache del gate) o al prossimo login.
  const mNome = /^\/api\/utenti\/([^/]+)\/nome$/.exec(p);
  if (mNome && req.method === 'PUT') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(mNome[1]);
    const { nome } = await readJsonBody(req);
    // spazi multipli e caratteri di controllo via: il nome finisce in pagine, registro e app
    const nuovo = String(nome || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOME_MAX);
    if (!nuovo) return sendJson(res, 400, { ok: false, error: 'Il nome non può essere vuoto' });
    const list = loadUtenti();
    const u = list.find((x) => x.username === uname);
    if (!u) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    const no = controlloAmministratori(list, session.username, u, 'nome');
    if (no) return sendJson(res, no.status, { ok: false, error: no.error });
    const prima = u.nome || '';
    if (prima === nuovo) return sendJson(res, 200, { ok: true, nome: nuovo, invariato: true });
    u.nome = nuovo;
    saveUtenti(list);
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: 'nome-utente', per: uname, da: prima, a: nuovo, ip: clientIp(req), dettaglio: `${uname}: ${prima} → ${nuovo}`,
    });
    daFareCache.delete(uname);
    return sendJson(res, 200, { ok: true, nome: nuovo });
  }

  // ---- Disattiva / riattiva un utente ----
  // Disattivato = resta in elenco con storico e programmi, ma non entra: il
  // login lo rifiuta e getSession scarta i cookie che ha già (sv++ per
  // sicurezza anche sul gate SSO delle app). Riattivarlo lo rimette com'era.
  const mAtt = /^\/api\/utenti\/([^/]+)\/attivo$/.exec(p);
  if (mAtt && req.method === 'PUT') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(mAtt[1]);
    const { attivo } = await readJsonBody(req);
    const list = loadUtenti();
    const u = list.find((x) => x.username === uname);
    if (!u) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    const noAtt = controlloAmministratori(list, session.username, u, attivo ? 'riattiva' : 'disattiva');
    if (noAtt) return sendJson(res, noAtt.status, { ok: false, error: noAtt.error });
    if (!attivo) {
      const no = motivoNoDisattiva(list, uname, session.username);
      if (no) return sendJson(res, 400, { ok: false, error: no });
      u.disattivato = true;
      u.disattivatoIl = new Date().toISOString();
      u.sv = (u.sv || 1) + 1;
    } else {
      delete u.disattivato;
      delete u.disattivatoIl;
    }
    saveUtenti(list);
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: attivo ? 'riattiva' : 'disattiva', per: uname,
    });
    return sendJson(res, 200, { ok: true, attivo: !u.disattivato });
  }

  if (p.startsWith('/api/utenti/') && req.method === 'DELETE') {
    if (!isAdmin) return sendJson(res, 403, { ok: false, error: 'Riservato agli amministratori' });
    const uname = decodeURIComponent(p.split('/').pop());
    if (uname === session.username) return sendJson(res, 400, { ok: false, error: 'Non puoi eliminare te stesso' });
    let list = loadUtenti();
    const eliminato = list.find((u) => u.username === uname);
    if (!eliminato) return sendJson(res, 404, { ok: false, error: 'Utente non trovato' });
    const noDel = controlloAmministratori(list, session.username, eliminato, 'elimina');
    if (noDel) return sendJson(res, noDel.status, { ok: false, error: noDel.error });
    list = list.filter((u) => u.username !== uname);
    saveUtenti(list);
    // l'utente non esiste più: il registro tiene chi era (nome, ruolo, programmi) e chi l'ha eliminato
    logAccesso({
      ts: new Date().toISOString(), username: session.username, nome: session.nome, appId: null, appNome: null,
      azione: 'elimina-utente', per: uname, ruolo: eliminato.ruolo, ip: clientIp(req), dettaglio: descriviUtente(eliminato),
    });
    return sendJson(res, 200, { ok: true });
  }

  // ---- Portale (home) ----
  // Gli admin vedono la plancia (utenti e attività), gli altri la home delle app.
  // ?vista=utente: l'admin vede la home come la vedono gli utenti (link
  // "Vista utente" nella plancia), per controllarla senza un secondo account.
  if (p === '/' || p === '/index.html') {
    const vistaUtente = url.searchParams.get('vista') === 'utente';
    return sendFile(res, path.join(PAGES_DIR, isAdmin && !vistaUtente ? 'plancia.html' : 'index.html'), 'text/html');
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

// Non far cadere il processo per un errore non gestito: logga e prosegui.
server.on('error', (e) => logError('server', e));
process.on('uncaughtException', (e) => logError('uncaughtException', e));
process.on('unhandledRejection', (e) => logError('unhandledRejection', e));

// Avvio solo se eseguito direttamente (node server.js). Se importato come
// modulo (es. test), esporta i parser senza aprire porta né toccare i dati.
if (require.main === module) {
  ensureData();
  trimAccessi();   // limita la crescita del log a ogni avvio
  // Avvisi arrivati a portale spento, poi un giro al minuto: la cartella di
  // arrivo resta piccola anche se nessun admin apre la pagina per giorni.
  raccogliAvvisi();
  setInterval(() => { try { raccogliAvvisi(); } catch (e) { logError('raccolta avvisi', e); } }, 60_000).unref();
  // Sessioni d'uso delle app rimaste senza segnali: chiuse e registrate.
  setInterval(sweepPresenze, 60_000).unref();
  server.listen(PORT, HOST, () => {
    const addr = (TLS_ON ? 'https' : 'http') + '://localhost:' + PORT;
    console.log('============================================');
    console.log('  Portale Suite Cosedil attivo');
    console.log('  ' + addr + (HOST !== '127.0.0.1' ? '  (host ' + HOST + ')' : ''));
    if (TLS_ON) console.log('  [TLS] HTTPS attivo, cookie di sessione marcato Secure.');
    if (SUITE_DOMINIO) {
      // Il cookie e' emesso per il dominio: da http://localhost il browser lo
      // scarta e il login non regge. Si entra solo dall'indirizzo pubblico.
      console.log('  [DOMINIO] ' + PORTALE_PUBBLICO + '  (app su https://<cartella>.' + SUITE_DOMINIO + ')');
      console.log('            Accesso solo da questo indirizzo, dietro il reverse proxy.');
    }
    // In ascolto oltre il loopback e senza TLS: le password degli utenti
    // attraversano la rete in chiaro, e con loro il cookie di sessione. Chi ha
    // scelto questa configurazione deve almeno saperlo.
    if (!TLS_ON && !COOKIE_SECURE && HOST !== '127.0.0.1' && HOST !== 'localhost') {
      console.log('  --------------------------------------------');
      console.log('  [ATTENZIONE] Portale esposto in rete SENZA HTTPS: le password');
      console.log('               e i cookie di sessione viaggiano in chiaro sulla LAN.');
      console.log('               Metti un certificato (anche interno) e riavvia con:');
      console.log('                 set TLS_CERT=C:\\certs\\portale.crt');
      console.log('                 set TLS_KEY=C:\\certs\\portale.key');
      console.log('               Dietro un reverse proxy che termina TLS: COOKIE_SECURE=1.');
      console.log('  --------------------------------------------');
    }
    // Programmi online (online.js): copia degli utenti all'avvio, a ogni modifica e ogni 15 minuti.
    const programmiOnline = online.programmi(DATA_DIR);
    if (Object.keys(programmiOnline).length) {
      sincronizzatoreOnline = online.creaSincronizzatore({
        dataDir: DATA_DIR, utentiPer: utentiPerOnline, log: (riga) => console.log(riga),
        nomeDi: (id) => (APPS.find((a) => a.id === id) || {}).nome || id,
      });
      sincronizzatoreOnline.avvia();
      console.log('  [ONLINE] Programmi online: ' + Object.keys(programmiOnline).join(', '));
      console.log('           Chiave pubblica (PORTALE_CHIAVE_PUBBLICA su Vercel): ' + online.chiave(DATA_DIR).pubblica);
      // Revisione di sicurezza del 18/12/2026: la chiave privata (online-chiave.pem) e utenti.json non devono
      // stare in una cartella che un servizio copia altrove: chi legge la chiave entra in ogni programma
      // online come chiunque. Il portale non sposta niente da solo: lo dice, e si sposta con DATA_DIR.
      if (/onedrive|dropbox|google ?drive|icloud/i.test(DATA_DIR)) {
        console.log('  [ATTENZIONE] La cartella dei dati è dentro una cartella sincronizzata nel cloud:');
        console.log('               ' + DATA_DIR);
        console.log('               La chiave dei programmi online (online-chiave.pem) e utenti.json vengono copiati fuori dal PC.');
        console.log('               Spostare la cartella "data" su un disco locale e avviare con DATA_DIR=<nuovo percorso>.');
      }
    }
    console.log('  Chiudi questa finestra per fermare il portale.');
    console.log('============================================');
    // Apre il browser solo se in ascolto in locale.
    if (HOST === '127.0.0.1' || HOST === 'localhost') {
      spawn('cmd.exe', ['/c', 'start', '', PORTALE_PUBBLICO || addr], { detached: true, stdio: 'ignore' }).unref();
    }
    // Avvio a caldo delle app configurate + keep-alive (le rimette su se cadono).
    if (getWarmList().length) {
      const warm = getWarmList().join(', ');
      console.log('  [WARM] Pre-avvio app: ' + warm);
      setTimeout(warmApps, 1500);
      setInterval(warmApps, 30_000).unref();
    }
  });
}

module.exports = {
  parseUsersSheet, xlsxToRows, csvToRows, rowsToUsers,
  ipMatches, admForIp, isAdminForApp, clientIp,   // admin per-IP / per-app (testabili)
  getWarmList,                                     // pre-warm (testabile)
  portalHostname, appUrl, isSuiteOrigin, daFarePerHost,   // URL/CORS in LAN, link del "da fare" con l'host giusto
  loginKey, loginBlockedMs, noteLoginFail, clearLoginFails, LOGIN_MAX_FAIL, LOGIN_MAX_FAIL_IP,   // freno al brute force
  verificaPasswordApp, trovaUtentePerLogin, ipValido, erroriVerificaApp, VERIFICA_MAX_ERRORI_APP, VERIFICA_FINESTRA_MS,   // password del portale negli altri programmi
  utentiPerOnline,                                      // utenti copiati nei programmi online (online.js)
  fileDocumentazione,                              // guida e README per /doc
  descriviAbilitazioni, descriviUtente, descriviImport,   // dettaglio di abilitazioni e utenti nel registro
  parseNetstatPid,                                 // spegnimento app
  pathDalRegistro,                                 // PATH fresco per le app lanciate
  rispondiAssistente,                              // assistente
  accessoApp, accessoDiretto, appsUtente, appsPredefinite, appAssegnabili, filtraApps,   // programmi per utente
  riepilogoAttivita, riepilogoUtenti, calendarioAttivita,   // plancia degli admin
  normalizzaAvviso, unisciAvviso, potaAvvisi, vistaAvvisi, raccogliAvvisi, loadAvvisi,   // avvisi dei programmi
  ipInterno, validaRichiesta, passwordTemporanea, emailPerRichiesta,  // richieste di aiuto dal login
  motivoNoDisattiva,                               // utenti disattivati dagli admin
  segnaPresenza, chiudiPresenzeScadute, inUso, pulisciTestoEvento, PRESENZA_TIMEOUT_MS,   // presenza/azioni nelle app
  APPS, COOKIE_FLAGS, sottodominio,                 // indirizzi a sottodominio
  emailUtente, emailValida, emailOccupata, SUITE_EMAIL_DOMINIO, nomeLogin,   // identità per le app con utenti propri
  registroCommesse, commessaDaApp, unisciRegistro, importaCommesse,   // registro commesse
  // documenti delle commesse (CONTRATTI §14): indirizzo, cartella, selettore delle cartelle del server
  preparaDocumentiCommesse, validaCartellaDocumenti, analizzaPercorso, motivoNomeCartella, assegnaEmailNuove,
  creaCartelleCommesse, vistaRegistro, elencoCartelle, creaSottocartella,
  normalizzaVoci, daFare, daFareCache,              // "da fare oggi"
  motivoCsrf, originePortale, decisioneAvvio, usernameValido, NOME_MAX,   // difese (revisione 03/11/2026)
  HEADER_PAGINA, HEADER_COMUNI, makeSessionCookie, getSession, chiudiSessioni, loadSecret, SECRET_FILE,
  // profilo del portale valido ovunque (11/11/2026): proprietario della suite, guardie sugli admin, profilo per le app
  nomeProprietario, eProprietario, migraProprietario, assicuraProprietario, controlloAmministratori, profiloPerApp,
  SOLO_PROPRIETARIO, PROPRIETARIO_INTOCCABILE, conTessera, avviabile,
  server,                                          // i test delle rotte lo mettono in ascolto su una porta a caso
};
