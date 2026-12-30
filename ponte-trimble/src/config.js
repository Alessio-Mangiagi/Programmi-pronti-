// Configurazione unica dell'app. Legge il profilo di questo PC (.env.<NOMEPC>, se c'e'), poi .env
// (parser minimale: niente dipendenza dotenv, i file hanno solo CHIAVE=valore) e sopra a tutti
// l'ambiente reale, che vince sempre: avvia.bat e i servizi passano le variabili dall'esterno.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// "><(((º> sabusabu <º)))><"
import { fileURLToPath } from 'node:url';

export const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Legge un file CHIAVE=valore dentro `ambiente` senza sovrascrivere quello che c'e' gia': chi viene
 * letto prima vince. Un file che manca non e' un errore.
 * @param {string} file
 * @param {Record<string,string|undefined>} [ambiente]  di solito process.env (modificato sul posto)
 * @returns {boolean} true se il file c'era
 */
export function caricaEnv(file, ambiente = process.env) {
  if (!fs.existsSync(file)) return false;
  for (const riga of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(riga);
    if (!m || riga.trim().startsWith('#')) continue;
    const chiave = m[1];
    // "CHIAVE=     # spiegazione" (come in .env.example) = valore vuoto: il commento
    // va tolto anche quando non c'è niente prima. "CHIAVE=#abc" invece resta "#abc"
    // (una password può cominciare con #): conta lo spazio fra = e #.
    let valore = /^\s+#/.test(m[2]) ? '' : m[2].trim().replace(/\s+#.*$/, '');
    if (/^".*"$|^'.*'$/.test(valore)) valore = valore.slice(1, -1);
    if (ambiente[chiave] === undefined) ambiente[chiave] = valore;
  }
  return true;
}

/**
 * Nome di questo PC come lo scrive Windows in %COMPUTERNAME% (maiuscolo). E' il suffisso di tutto cio'
 * che vale per una macchina sola: il profilo .env.<NOMEPC> qui, la cartella dati che il profilo indica,
 * l'ambiente Python della firma (.venv-<NOMEPC> in shared/firma). guardiano.vbs e tools/cripta-segreto.ps1
 * usano lo stesso nome.
 */
export function nomePc(ambiente = process.env) {
  return String(ambiente.COMPUTERNAME || os.hostname() || '').trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
}

/**
 * Profilo del PC (30/12/2026). La cartella del Ponte puo' stare su due PC insieme (OneDrive): quello che
 * tiene acceso il Ponte e uno di prova. Tre cose pero' non possono essere in comune:
 *   - le password cifrate con DPAPI (cripta-segreto.bat), che si decifrano solo sul PC che le ha cifrate;
 *   - la cartella dati (DATA_DIR): registri del protocollo, login Trimble e log non vanno scritti da due
 *     Ponti insieme, e il PC di prova non deve sporcare i registri di quello vero;
 *   - cio' che si vuole acceso su un PC solo (PROTOCOLLO_AUTOMATICO).
 * Quelle righe, e solo quelle, stanno in .env.<NOMEPC> accanto a .env: si legge prima, quindi vince; tutto
 * il resto arriva dal .env comune. Senza quel file non cambia niente. Mai in git (.gitignore: .env.*).
 * @returns {string} il percorso del file del profilo (che puo' non esistere), '' se il PC non ha un nome utile
 */
export function fileProfiloPc(radice = RADICE, ambiente = process.env) {
  const pc = nomePc(ambiente);
  // EXAMPLE: un PC con quel nome leggerebbe .env.example, che e' il modello e non una configurazione
  return pc && pc !== 'EXAMPLE' ? path.join(radice, '.env.' + pc) : '';
}

const FILE_PROFILO = fileProfiloPc();
const PROFILO_LETTO = Boolean(FILE_PROFILO) && caricaEnv(FILE_PROFILO);
caricaEnv(path.join(RADICE, '.env'));

/**
 * Ambiente per lanciare Windows PowerShell 5.1 (powershell.exe): quello di partenza senza PSModulePath.
 * Se il Ponte parte da una finestra di PowerShell 7, la variabile ereditata indica i moduli della 7 e la 5.1
 * non riesce piu' a caricare i propri (ConvertTo-SecureString, ConvertFrom-Json): senza, se la ricostruisce.
 */
export function ambientePowerShell(base = process.env) {
  return Object.fromEntries(Object.entries(base).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
}

/**
 * Segreti cifrati nel .env (18/12/2026, per non tenere le password in chiaro): un valore
 * "dpapi:utente:<base64>" o "dpapi:macchina:<base64>" scritto da cripta-segreto.bat
 * (tools/cripta-segreto.ps1) si decifra qui, all'avvio, con DPAPI di Windows, e da li' in poi il
 * resto del programma vede il valore normale in process.env. Una sola chiamata a PowerShell per
 * tutti i segreti; senza valori "dpapi:" non parte niente.
 * Il testo decifrato torna da PowerShell in base64 (niente problemi di codifica della console) e
 * non viene mai scritto nel log. Un valore che non si decifra (altro utente Windows, altro PC,
 * testo rovinato) diventa vuoto: il Ponte parte e dice che manca quella chiave.
 * @param {Record<string,string|undefined>} ambiente  di solito process.env (modificato sul posto)
 * @returns {{decifrate: string[], fallite: {chiave: string, motivo: string}[]}}
 */
export function decifraSegreti(ambiente = process.env) {
  const voci = Object.fromEntries(Object.entries(ambiente).filter(([, v]) => typeof v === 'string' && v.startsWith('dpapi:')));
  const esito = { decifrate: [], fallite: [] };
  if (!Object.keys(voci).length) return esito;
  const fallisci = (chiave, motivo) => { ambiente[chiave] = ''; esito.fallite.push({ chiave, motivo }); };
  if (process.platform !== 'win32') {
    for (const k of Object.keys(voci)) fallisci(k, 'i valori dpapi: si decifrano solo su Windows');
    return esito;
  }
  // Stessa entropia di tools/cripta-segreto.ps1. Lo script legge le voci (JSON) da stdin.
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$voci = [Console]::In.ReadToEnd() | ConvertFrom-Json',
    "$entropia = [Text.Encoding]::UTF8.GetBytes('PonteTrimble/Cosedil')",
    '$fuori = @{}',
    'foreach ($p in $voci.PSObject.Properties) {',
    "  $parti = $p.Value -split ':', 3",
    "  $ambito = if ($parti[1] -eq 'macchina') { 'LocalMachine' } else { 'CurrentUser' }",
    '  try { $b = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($parti[2]), $entropia, $ambito); $fuori[$p.Name] = @{ ok = $true; b64 = [Convert]::ToBase64String($b) } }',
    '  catch { $fuori[$p.Name] = @{ ok = $false; errore = $_.Exception.InnerException.Message + $_.Exception.Message } }',
    '}',
    '[Console]::Out.Write(($fuori | ConvertTo-Json -Compress))',
  ].join('\n');
  let risposta;
  try {
    const uscita = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      env: ambientePowerShell(), input: JSON.stringify(voci), encoding: 'utf8', timeout: 30000, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    risposta = JSON.parse(uscita || '{}');
  } catch (e) {
    for (const k of Object.keys(voci)) fallisci(k, 'PowerShell non ha decifrato: ' + String(e.message).split('\n')[0]);
    return esito;
  }
  for (const k of Object.keys(voci)) {
    const r = risposta[k];
    if (r?.ok) { ambiente[k] = Buffer.from(r.b64, 'base64').toString('utf8'); esito.decifrate.push(k); }
    else fallisci(k, 'non si decifra con questo utente Windows su questo PC (' + String(r?.errore || 'risposta mancante').trim() + ')');
  }
  return esito;
}
{
  const { fallite } = decifraSegreti();
  // config.js non usa il log del Ponte (lo importa lui): l'avviso va sulla console, senza valori
  // Con il profilo del PC, cripta-segreto.bat scrive li' il valore nuovo: quello del .env comune resta
  // buono per l'altro PC.
  for (const f of fallite) console.error(`[AVVISO] ${f.chiave} cifrata nel .env: ${f.motivo}. Rilanciare cripta-segreto.bat ${f.chiave}.`);
}

const num = (v, def) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : def);

export const CONFIG = {
  porta: num(process.env.PORT, 3011),
  host: process.env.HOST || '127.0.0.1',
  maxPdfByte: num(process.env.MAX_PDF_MB, 40) * 1024 * 1024,
  // Quanti PDF si possono mandare in una sola richiesta: la UI ne trascina anche
  // decine per volta, ma un tetto serve a non riempire la coda per sbaglio.
  maxFile: num(process.env.MAX_FILE, 25),
  // Nome del file del profilo di questo PC se e' stato letto (es. ".env.WS-SVILUPPOIA"), altrimenti '':
  // server.js lo scrive nel log all'avvio, cosi' si vede con quale configurazione gira questo Ponte.
  profiloPc: PROFILO_LETTO ? path.basename(FILE_PROFILO) : '',
  // DATA_DIR relativa = dentro la cartella del Ponte, da qualunque cartella lo si lanci (nel profilo di un
  // PC basta scrivere DATA_DIR=data-<NOMEPC>); assoluta resta com'e'.
  cartellaDati: process.env.DATA_DIR ? path.resolve(RADICE, process.env.DATA_DIR) : path.join(RADICE, 'data'),
  formatoDefault: process.env.FORMATO_DEFAULT || 'fieldview',
  traduttoreDefault: process.env.TRADUTTORE_DEFAULT || 'pcq-controlli',
  // Cartella extra di traduttori, fuori dal repo: e' li' che si lascia cadere il
  // file consegnato da chi scrive il parser, senza toccare il codice dell'app.
  traduttoriDir: process.env.TRADUTTORI_DIR || '',
  concorrenza: num(process.env.CONCORRENZA, 2),
  // Pagine scansionate lette da OCR Documenti (passo "ocr", src/pipeline/ocr.js, CONTRATTI §13): acceso di
  // predefinito perche' nel corpus reale 10 PCQ su 11 sono scansioni. PONTE_OCR=0 lo spegne: le scansioni
  // restano con l'avviso "serve OCR" come prima (utile se OCR Documenti non e' installato su quel PC).
  ocr: {
    attivo: !['0', 'off', 'no', 'false'].includes(String(process.env.PONTE_OCR ?? '1').trim().toLowerCase()),
  },
  // Bottoni "Vai a" della barra in alto: app della suite per id, e app esterne "Nome|indirizzo; ...".
  // APP_COLLEGATE vuota = nessun bottone della suite (?? e non ||: il vuoto e' una scelta).
  appCollegate: process.env.APP_COLLEGATE ?? 'skytower,portale',
  appCollegateExtra: process.env.APP_COLLEGATE_EXTRA || '',
  // Destinazione del file prodotto: fieldview (SOAP), connect (REST) o nessuna.
  destinazione: process.env.DESTINAZIONE || 'fieldview',
  fieldview: {
    url: process.env.FIELDVIEW_URL || 'https://eu.fieldview.trimble.com/FieldViewWebServices/WebServices/XML/API_FormsServices.asmx',
    // Namespace preso dalla documentazione del servizio: e' cosi' anche se sembra
    // un residuo di sviluppo (localhost.priority1.uk.net). Non va "corretto".
    namespace: process.env.FIELDVIEW_NS || 'https://localhost.priority1.uk.net/Priority1WebServices/XML',
    // Letture (elenco form, PDF del form): stessi servizi ASMX ma nella variante JSON,
    // quella collaudata dall'SDK di riferimento. E' la base, senza il nome del servizio.
    baseJson: (process.env.FIELDVIEW_JSON_URL || 'https://eu.fieldview.trimble.com/FieldViewWebServices/WebServices/JSON').replace(/\/+$/, ''),
    namespaceJson: process.env.FIELDVIEW_JSON_NS || 'https://localhost.priority1.uk.net/Priority1WebServices/JSON',
    token: process.env.FIELDVIEW_TOKEN || '',
    soap: process.env.FIELDVIEW_SOAP || '1.1',
    formTemplateId: process.env.FIELDVIEW_FORM_TEMPLATE_ID || '',
    organisationId: process.env.FIELDVIEW_ORGANISATION_ID || '',
    personId: process.env.FIELDVIEW_PERSON_ID || '',
    projectId: process.env.FIELDVIEW_PROJECT_ID || '',
    elementId: process.env.FIELDVIEW_ELEMENT_ID || '',
    timeoutMs: num(process.env.FIELDVIEW_TIMEOUT_MS, 30000),
    // Tetto per un file allegato a un form (AddFormDocument): viaggia in base64 dentro la busta SOAP.
    // 15 MB è il massimo dichiarato da Trimble per documentBytes in AddFormDocument e
    // AddFormAnswerDocument (guida Field View API, pagine delle due operazioni): oltre, il servizio
    // rifiuterebbe il file dopo averlo ricevuto tutto, quindi lo fermiamo prima.
    maxDocByte: num(process.env.FIELDVIEW_MAX_DOC_MB, 15) * 1024 * 1024,
  },
  // Viewpoint For Projects: scarico diretto di un documento (pulsante dell'estensione).
  // Accesso con utente e password via STS, come nell'SDK di riferimento; percorsi dallo Swagger pubblico.
  vfp: {
    stsUrl: (process.env.VFP_STS_URL || 'https://eu-api.vfp.trimble.com/STS').replace(/\/+$/, ''),
    apiBase: (process.env.VFP_API_BASE || 'https://eu-apiv2.vfp.trimble.com').replace(/\/+$/, ''),
    username: process.env.VFP_USERNAME || '',
    password: process.env.VFP_PASSWORD || '',
    applicationId: process.env.VFP_APPLICATION_ID || 'CB4D600B-7363-496F-9DB7-2D0EE3FFDAF8',
    // Come si entra in Viewpoint:
    //   sts      utente e password di Viewpoint (VFP_USERNAME/VFP_PASSWORD), come nell'SDK di riferimento;
    //   trimble  login di una persona con Trimble ID / Trimble Construction One, fatto nel browser
    //            (OAuth2 authorization code + PKCE, dallo Swagger di Viewpoint): serve quando
    //            l'account entra solo dalla pagina di Trimble e l'STS rifiuta la password.
    // Vuota: trimble se c'e' VFP_CLIENT_ID, altrimenti sts.
    accesso: ['sts', 'trimble'].includes(String(process.env.VFP_ACCESSO || '').trim().toLowerCase())
      ? String(process.env.VFP_ACCESSO).trim().toLowerCase()
      : (process.env.VFP_CLIENT_ID ? 'trimble' : 'sts'),
    // Mail con cui la persona entra in Trimble Construction One: la pagina di login la trova
    // gia' scritta (login_hint) e lo stato del Ponte dice con quale account si e' collegati.
    // Non e' un segreto; la password di Trimble NON va nel .env: si scrive solo nella pagina di Trimble.
    email: String(process.env.VFP_EMAIL || '').trim(),
    // Credenziali dell'applicazione rilasciate da Viewpoint (support@4projects.com), con
    // registrato l'indirizzo di ritorno qui sotto. Il secret e' facoltativo (con PKCE puo' mancare).
    clientId: process.env.VFP_CLIENT_ID || '',
    clientSecret: process.env.VFP_CLIENT_SECRET || '',
    authUrl: process.env.VFP_AUTH_URL || 'https://identity-eu.team.viewpoint.com/connect/authorize',
    tokenUrl: process.env.VFP_TOKEN_URL || 'https://api-eu.vfp.viewpoint.com/token',
    // offline_access: senza, Viewpoint non da' il refresh token e il login andrebbe rifatto ogni ora
    scope: process.env.VFP_SCOPE || 'vfp.fullaccess offline_access',
    redirectUri: process.env.VFP_REDIRECT_URI || 'http://localhost:' + num(process.env.PORT, 3011) + '/api/vfp/ritorno',
    timeoutMs: num(process.env.VFP_TIMEOUT_MS, 30000),
    // Caricamento verso Viewpoint (POST /api/vfp/documenti e DESTINAZIONE=vfp).
    // VFP_FOLDER_ID: cartella usata quando la richiesta non ne indica una.
    // VFP_MAX_UPLOAD_MB: tetto per file; separato da MAX_PDF_MB perche' qui passano anche
    // file che non sono PDF (tavole, fogli di calcolo) e non entrano nella pipeline.
    // Guasti passeggeri (rete, 429, 5xx): quante volte si prova in tutto e da quanto parte
    // l'attesa fra un tentativo e l'altro (raddoppia ogni volta, fino al massimo).
    tentativi: Math.max(1, num(process.env.VFP_TENTATIVI, 4)),
    attesaMs: num(process.env.VFP_ATTESA_MS, 500),
    attesaMaxMs: num(process.env.VFP_ATTESA_MAX_MS, 30000),
    // Travaso dal disco: peso massimo di un file, soglia oltre la quale si carica a pezzi
    // (Viewpoint lo chiede per i file grandi) e peso di un pezzo (minimo 5 MB, e' un limite di S3).
    maxFileByte: num(process.env.VFP_MAX_FILE_MB, 5000) * 1024 * 1024,
    multipartByte: num(process.env.VFP_MULTIPART_MB, 100) * 1024 * 1024,
    parteByte: Math.max(5, num(process.env.VFP_PARTE_MB, 32)) * 1024 * 1024,
    cartellaId: process.env.VFP_FOLDER_ID || '',
    maxUploadByte: num(process.env.VFP_MAX_UPLOAD_MB, 100) * 1024 * 1024,
  },
  // Pagina Trasferimento: la cartella del server dove l'archivio di partenza esporta i
  // documenti. La pagina puo' sfogliare e travasare solo cio' che sta li' dentro.
  travaso: {
    radice: process.env.TRAVASO_RADICE || '',
    // Quanti file si portano insieme. Piu' sono, prima si finisce, ma Viewpoint puo' rispondere
    // 429 (troppe richieste): 4 e' un valore prudente, da tarare alla prima prova vera.
    paralleli: Math.max(1, num(process.env.TRAVASO_PARALLELI, 4)),
  },
  // Protocollo automatico (src/protocollo.js): a uno o piu' orari del giorno i documenti del protocollo in entrata e
  // in uscita del DMS finiscono nei progetti Viewpoint della loro commessa. Spento finche'
  // PROTOCOLLO_AUTOMATICO non vale 1: prima si guarda la prova (POST /api/protocollo/prova).
  protocollo: {
    automatico: ['1', 'true', 'si', 'sì', 'on'].includes(String(process.env.PROTOCOLLO_AUTOMATICO || '').trim().toLowerCase()),
    // testo grezzo: uno o piu' orari («09:30» o «09:30,13:00,17:30»); lo legge orariDelGiro() in src/protocollo.js
    ora: (process.env.PROTOCOLLO_ORA || '09:30').trim(),
    // cartella del progetto Viewpoint sotto cui vanno «Protocollo Entrata» e «Protocollo Uscita»
    cartella: (process.env.PROTOCOLLO_CARTELLA || '04_Segreteria').trim(),
    // database del DMS; vuoto = il primo di TRAVASO_SQL_DATABASE con "DMS" nel nome
    database: (process.env.PROTOCOLLO_DATABASE || '').trim(),
    // Viewpoint: la sede in cui creare le commesse che mancano, se non c'e' una commessa sorella accanto a cui metterle
    vfpSede: process.env.PROTOCOLLO_VFP_SEDE || '1 Cosedil Spa',
    // sedi Viewpoint da non considerare (inizio del nome): template e formazione
    sediEscluse: (process.env.PROTOCOLLO_SEDI_ESCLUSE ?? 'Zz').trim(),
    // dove va il protocollo: 'vfp' (Viewpoint, come all'inizio) o 'skytower' (28/12/2026). E' solo il
    // valore di partenza: la scelta fatta dalla pagina Protocollo (<DATA_DIR>/protocollo/destinazione.json)
    // vale di piu', vedi destinazioneProtocollo() in src/protocollo.js
    destinazione: (process.env.PROTOCOLLO_DESTINAZIONE || 'vfp').trim().toLowerCase(),
    // quanto si aspetta che Viewpoint elabori il primo file di un giro prima di dirlo vuoto (0 byte)
    verificaMs: num(process.env.PROTOCOLLO_VERIFICA_MS, 5 * 60_000),
  },
  // SkyTower come destinazione dei trasferimenti (src/destinazioni/skytower.js). Indirizzo e
  // token sono quelli della suite (SUITE_URL_SKYTOWER, SUITE_TOKEN o shared/suite/.token).
  skytower: {
    // Stesso tetto di CDE_SUITE_UPLOAD_MAX_BYTES di SkyTower (4 GB in skytower/avvia.bat, 200 MB di suo): alzarlo
    // qui serve solo se lo si alza anche la'. Gli allegati piu' grandi del DMS sono 1,9 GB (misurato il 29/12/2026).
    maxFileByte: num(process.env.SKYTOWER_MAX_FILE_MB, 4096) * 1024 * 1024,
    // 1 = si sta parlando con lo SkyTower finto di strumenti-prova/: la pagina lo dice.
    prova: ['1', 'true', 'si', 'on'].includes(String(process.env.SKYTOWER_PROVA || '').toLowerCase()),
  },
  trimble: {
    // Trimble Connect vuole il login di una persona (authorization code + refresh token),
    // non accetta client_credentials: vedi l'intestazione di src/trimble/client.js.
    authUrl: process.env.TRIMBLE_AUTH_URL || 'https://id.trimble.com/oauth/authorize',
    tokenUrl: process.env.TRIMBLE_TOKEN_URL || 'https://id.trimble.com/oauth/token',
    // Regione Europa (app21), la stessa dell'SDK di riferimento. Altre regioni: /regions sul master.
    apiBase: (process.env.TRIMBLE_API_BASE || 'https://app21.connect.trimble.com/tc/api/2.0').replace(/\/+$/, ''),
    clientId: process.env.TRIMBLE_CLIENT_ID || '',
    clientSecret: process.env.TRIMBLE_CLIENT_SECRET || '',
    scope: process.env.TRIMBLE_SCOPE || 'openid connect',
    // Dove Trimble rimanda il browser dopo il login: deve essere registrato, identico,
    // fra gli indirizzi di ritorno dell'applicazione nella console di Trimble.
    redirectUri: process.env.TRIMBLE_REDIRECT_URI || 'http://localhost:' + num(process.env.PORT, 3011) + '/api/trimble/ritorno',
    // Facoltativo: refresh token ottenuto altrove. Di norma lo scrive il login in <DATA_DIR>/trimble-oauth.json.
    refreshToken: process.env.TRIMBLE_REFRESH_TOKEN || '',
    projectId: process.env.TRIMBLE_PROJECT_ID || '',
    folderId: process.env.TRIMBLE_FOLDER_ID || '',
    // Tetto per file di POST /api/trimble/file (il file passa dalla memoria del Ponte).
    maxUploadByte: num(process.env.TRIMBLE_MAX_UPLOAD_MB, 100) * 1024 * 1024,
    timeoutMs: num(process.env.TRIMBLE_TIMEOUT_MS, 30000),
  },
};

export const cartellaLavori = () => path.join(CONFIG.cartellaDati, 'lavori');

/** Credenziali dell'applicazione presenti. Per usare Connect serve anche il login: connectAutorizzato() in src/trimble/client.js. */
export function trimbleConfigurato() {
  const t = CONFIG.trimble;
  return Boolean(t.clientId && t.clientSecret && t.tokenUrl && t.apiBase);
}
