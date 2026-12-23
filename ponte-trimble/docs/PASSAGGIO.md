<!-- "><(((º> sabusabu <º)))><" -->
# Ponte Trimble — stato dei lavori al 22/12/2026

Documento di passaggio: riassume cosa è stato aggiunto in questa sessione, cosa è stato
provato e cosa no, e da dove ripartire. I dettagli d'uso sono nel [README](../README.md).

## In una riga

Il Ponte ora lavora nei due sensi (PDF → Field View, e Field View / Viewpoint For Projects →
suite), ha una pagina semplice per gli utenti e un'estensione del browser che mette un
pulsante dentro Viewpoint For Projects. **Niente di tutto questo è stato provato contro i
servizi veri di Trimble**: mancano token e credenziali.

## Cosa è stato aggiunto

| Cosa | Dove | Stato |
|---|---|---|
| Lettura da Field View: elenco form, PDF del form, elenco progetti | `src/trimble/fieldview-lettura.js`, `src/rotte/fieldview.js` | test verdi su servizio finto |
| Pagina utenti «Scarica da Field View» (progetto, periodo, spunte, Scarica PDF) | `public/fieldview.html`, `public/fieldview.js` | server la serve; aspetto mai controllato a schermo |
| Barra a schede fra le due pagine | `public/index.html`, `public/fieldview.html`, `public/stile.css` | come sopra |
| Bottoni «Vai a» verso le altre app, da `.env` | `src/rotte/collegamenti.js`, `public/collegamenti.js` | test verdi |
| Estensione Edge/Chrome: pulsante accanto ai documenti di Viewpoint For Projects | `estensione-vfp/` | solo controllo di sintassi, mai caricata in un browser |
| Avviso «Arrivi da Viewpoint…» nella pagina iniziale | fondo di `public/app.js` | non provato a schermo |
| Scarico diretto del documento da Viewpoint For Projects | `src/trimble/vfp.js`, `src/rotte/vfp.js` | test verdi su Viewpoint finto |

Rotte nuove: `/api/fieldview/stato`, `/api/fieldview/progetti`, `/api/fieldview/form`,
`/api/fieldview/form/:id/pdf`, `/api/collegamenti`, `/api/vfp/stato`, `POST /api/lavori/da-vfp`.

Variabili nuove in `.env.example`: `FIELDVIEW_JSON_URL`, `FIELDVIEW_JSON_NS`, `APP_COLLEGATE`,
`APP_COLLEGATE_EXTRA`, `VFP_USERNAME`, `VFP_PASSWORD`, `VFP_STS_URL`, `VFP_API_BASE`,
`VFP_APPLICATION_ID`, `VFP_TIMEOUT_MS`.

## Test

`npm test`: **146 test, 145 passano, 0 falliscono, 1 saltato** (firma digitale: richiede il
motore `shared/firma`, non installato su questo PC; era così anche prima).

File di test nuovi: `test/fieldview-lettura.test.js`, `test/collegamenti.test.js`,
`test/vfp.test.js`. Tutti usano servizi finti in locale: nessuna chiamata esce verso Trimble.

## Correzioni della seconda sessione (15/12/2026)

Difetti trovati rileggendo il codice, senza credenziali:

- **«Ultimi 3 mesi» a fine mese dava errore 400** (`public/fieldview.js`): il 30/11, il 28/02
  e in altri giorni simili (20 in cinque anni) il periodo proposto dal bottone superava di un
  giorno i tre mesi ammessi dal server. Ora il bottone usa la stessa regola del server.
  Verificato a calcolo su tutti i giorni 2026–2030; non c'è un test automatico (è codice
  della pagina).
- **L'estensione lavorava a vuoto ogni 300 ms** (`estensione-vfp/contenuto.js`): il pulsante
  fisso riscriveva il proprio testo a ogni passata, e la riscrittura risvegliava l'osservatore
  della pagina. Corretto a lettura del codice: l'estensione non è ancora mai stata caricata
  in un browser.
- **Scarico da Viewpoint: limite di dimensione applicato mentre si scarica**
  (`src/trimble/vfp.js`): prima, se Viewpoint non dichiarava la dimensione, il file veniva
  letto tutto in memoria e scartato solo dopo. Test nuovo in `test/vfp.test.js`.
- I test di Viewpoint aspettano la fine dei lavori prima di cancellare la cartella
  temporanea: spariti gli `ENOENT` dal log dei test.
- README: conteggio dei test aggiornato.

## Terza sessione (15/12/2026): caricare file su Trimble

Richiesta: far confluire in Trimble, nelle cartelle scelte, i documenti del DMS di
TeamSystem CPM. Fatta la metà di arrivo, su tutti e tre i prodotti; dettagli nel README,
sezione «Caricare file su Trimble», e per i non tecnici in
[API-COSA-SI-PUO-FARE.md](API-COSA-SI-PUO-FARE.md).

| Cosa | Dove | Stato |
|---|---|---|
| Viewpoint: scelta della cartella e caricamento (documento, revisione) | `src/trimble/vfp.js`, `src/rotte/vfp.js`, `test/vfp-carica.test.js` | test verdi su Viewpoint finto |
| Field View: allegato a un form o a una risposta | `src/trimble/fieldview.js`, `src/rotte/fieldview.js` | test verdi su servizio finto |
| Connect: login dal browser, rinnovo del permesso, cartelle, caricamento | `src/trimble/client.js` (riscritto), `src/rotte/trimble.js`, `test/connect.test.js` | test verdi su Trimble finto |
| `DESTINAZIONE=vfp` per il file prodotto da un lavoro | `src/destinazione.js` | test verdi |

Rotte nuove: `GET /api/vfp/cartelle`, `POST /api/vfp/documenti`,
`POST /api/fieldview/form/:id/documenti`, `POST /api/fieldview/risposte/:id/documenti`,
`GET /api/trimble/accesso`, `GET /api/trimble/ritorno`, `POST /api/trimble/file`.

Variabili nuove: `VFP_FOLDER_ID`, `VFP_MAX_UPLOAD_MB`, `FIELDVIEW_MAX_DOC_MB`,
`TRIMBLE_AUTH_URL`, `TRIMBLE_REDIRECT_URI`, `TRIMBLE_REFRESH_TOKEN`, `TRIMBLE_MAX_UPLOAD_MB`.
Cambiati i predefiniti di `TRIMBLE_API_BASE` (ora regione Europa, `app21`) e
`TRIMBLE_SCOPE` (`openid connect`).

Scoperte utili, tutte da documentazione pubblica letta senza credenziali:

- **Il WSDL di Field View è pubblico** (`<FIELDVIEW_URL>?WSDL`): 59 operazioni, fra cui la
  scrittura delle risposte (`Edit...QuestionAnswer`) e `SetFormStatus`. Il punto 3 di
  «Cosa manca» non dipende più da Trimble.
- **Viewpoint scrive**: lo Swagger prevede documenti, revisioni, file, cartelle. Le
  modifiche vogliono in `If-Match` l'`ETag` dell'ultima lettura del documento.
- **Connect non accetta `client_credentials`**: il client di prima non avrebbe mai
  funzionato. Ora c'è il login di una persona con refresh token salvato in
  `data/trimble-oauth.json` (in `.gitignore`).

Cosa manca per chiudere la richiesta:

1. **La partenza**: come escono i documenti dal DMS di CPM (API, esportazione su cartella,
   altro). Da chiedere a TeamSystem. Nel repo c'è già `vfp-transfer-DMS`, che ha un
   concetto di sorgente DMS (`DMS_TIPO`): da guardare prima di scrivere un lettore nuovo.
2. **Le regole**: quale documento va in quale cartella, e la memoria di ciò che è già
   stato travasato.
3. **Una pagina per gli utenti**: oggi il caricamento si usa solo dalle API.

## Quarta sessione (15/12/2026): server di prova per il trasferimento

Come provarlo: README, sezione «Provare il trasferimento senza credenziali».

- **Viewpoint finto** (`strumenti-prova/viewpoint-finto.mjs`): server locale che imita le API
  di Viewpoint e mostra in una pagina cosa riceve. Vale per il Ponte (accesso STS) e per
  VFP Transfer (accesso OAuth).
- **Travaso di una cartella** (`tools/travasa-cartella.mjs`, `npm run travasa`): riproduce in
  Viewpoint l'albero di una cartella del disco, con registro delle impronte per non
  ricaricare e per fare le revisioni. `cartellaPerPercorso()` in `src/trimble/vfp.js` crea le
  cartelle che mancano; `POST /api/vfp/documenti` accetta `sottocartella`.
- **Prova completa**: `npm run prova-trasferimento` — riuscita.
- **VFP Transfer contro il finto**: `npm run prova-vfp-transfer` — riuscita, dopo aver
  corretto in `vfp-transfer/vfp_transfer.py` un difetto vero: i documenti già presenti non
  venivano riconosciuti (l'elenco arriva sotto `Documents`), quindi ogni revisione dava 409.

Cose emerse:

- **Nel repo c'è già VFP Transfer** (`../vfp-transfer-DMS/vfp-transfer`), che fa DMS →
  Viewpoint in Python: caricamento a pezzi sopra i 100 MB, sorgenti SeedDMS / SkyTower /
  vista SQL, ponte CPM e Alyante in sola lettura, proposta di regole documento → cartella
  (`COLLEGAMENTO_CARTELLE_TRIMBLE.md`). Il caricamento in Viewpoint del Ponte ne è in parte
  un doppione: **va deciso quale dei due fa il travaso**.
- **I due programmi entrano in Viewpoint in modo diverso**: VFP Transfer con login OAuth sugli
  indirizzi UK (`api-uk.vfp.viewpoint.com`), il Ponte con utente e password sugli indirizzi EU
  dell'SDK (`eu-apiv2.vfp.trimble.com`). Solo una prova vera dice quale vale per il tenant.
- **Due modi di ricordare i file**: VFP Transfer per percorso (migrazione una volta sola, le
  revisioni passano dal manifest); il travaso del Ponte per contenuto (rilanciabile, un file
  cambiato diventa una revisione).
- **SkyTower riceve già documenti** con `POST /suite/commesse/{codice}/documenti`, ma in una
  cartella fissa («Suite Cosedil») e senza nuove revisioni. Non è stato avviato su questo PC:
  serve Python 3.12 con il suo ambiente e il database incorporato.

## Sesta sessione (16/12/2026): prove di guasto e di carico

Tutto in [PROVE-GUASTI-E-CARICO.md](PROVE-GUASTI-E-CARICO.md): misure prima e dopo, i 16
problemi trovati e corretti, come organizzare il trasferimento massivo, **lista per la prova
reale** (l'utente è amministratore di Viewpoint).

In sintesi:

- `src/trimble/vfp.js` ritenta da solo i guasti passeggeri, fa un solo accesso alla volta,
  carica a pezzi i file sopra i 100 MB leggendoli dal disco, accorcia i campi ai limiti dello
  Swagger e manda i byte con `node:http(s)` (con `fetch` la memoria cresceva).
- `src/travaso.js` porta 4 file insieme, non rilegge i file invariati, scrive il registro ogni
  2 secondi, riconosce i documenti già in Viewpoint se il registro manca, distingue gli omonimi.
- Il Viewpoint finto ha `--guasti`, `--latenza`, `--leggero` e i limiti dei campi; `npm run
  prova-carico` misura; `test/guasti.test.js` ha 15 test di guasto.
- La pagina dice «Viewpoint di prova» quando parla con il finto (prima diceva «collegato»).

## Settima sessione (16/12/2026): il trasferimento anche verso SkyTower

- **Ponte**: le destinazioni del trasferimento sono intercambiabili (`src/destinazioni/`):
  Viewpoint (`src/trimble/vfp.js`) e SkyTower (`src/destinazioni/skytower.js`). Pagina con
  interruttore al passo 2; rotte `/api/travaso/*` con `sistema`; registro separato per
  destinazione. SkyTower finto in `strumenti-prova/skytower-finto.mjs` (con guasti, compresa
  la risposta persa dopo un salvataggio riuscito); 8 test in `test/travaso-skytower.test.js`.
- **SkyTower** (`skytower/apps/api/cde_api/modules/suite.py`): rotte /suite nuove per cartelle
  (elenco, creazione idempotente), documenti di una cartella per titolo, e `document_id` sul
  caricamento per fare la nuova revisione. 2 test nuovi in `tests/test_api_suite.py`.
  Contratto in `shared/suite/CONTRATTI.md` §5.
- **Provati davvero i test di SkyTower** su questo PC per la prima volta: 69 test (suite,
  documenti, naming) passano. Servono Python portabile con le dipendenze di SkyTower e un
  Postgres 16 portabile (`%LOCALAPPDATA%\Programs\postgres-portabile`, avviato a mano sulla
  porta 55432, solo 127.0.0.1): `CDE_TEST_SUPERUSER_URI=postgresql://postgres@127.0.0.1:55432/postgres`
  e `PYTHONPATH=packages/iso19650/src;apps/api`. `pgserver` (il Postgres incorporato dei test)
  non esiste per Python 3.14.
- **Una prova di guasto di Viewpoint era instabile** (circa 1 volta su 4 nella suite completa):
  con guasti fittissimi e 4 file in parallelo un file a volte esauriva i tentativi. Il
  programma si comportava bene (file «non riuscito», completato al giro dopo); la prova ora
  gira un file alla volta. 0 fallimenti su 13 giri completi.
- Non provato: SkyTower vero acceso con il Ponte (solo il finto, e le rotte con i test di SkyTower).

## Ottava sessione (17/12/2026): prova reale verso SkyTower

Risultati in [PROVE-GUASTI-E-CARICO.md](PROVE-GUASTI-E-CARICO.md), «Prova reale verso SkyTower»:
riuscita su tutta la linea (creazione, controllo indipendente, secondo giro, revisione, file
da 150 MB, limite dei 200 MB, 98 file in 56 s).

Cosa c'è ora su questo PC, per rifarla:

- **Python 3.12.10** installato per l'utente in `%LOCALAPPDATA%\Programs\Python312` (installatore
  ufficiale, firma verificata, senza PATH né associazioni; si toglie da Impostazioni → App).
- **SkyTower installato** (`skytower\.venv`, interfaccia compilata). Avvio: `avvia.bat`, oppure
  `.venv\Scripts\cde dev` con `CDE_SUITE_USER_EMAIL=ponte.trimble@cosedilspa.com` e l'interfaccia
  con `apps\web\node_modules\.bin\vite preview`. I suoi dati stanno in `skytower\.devdata`,
  **dentro OneDrive** (è la scelta di SkyTower): da tenere d'occhio se OneDrive si lamenta.
- Progetto `PPT01` «Prova Ponte Trimble», commessa `PROVA-PONTE`; utente tecnico creato con
  `cde utente-tecnico --email ponte.trimble@cosedilspa.com --progetto PPT01 --commessa PROVA-PONTE`.
  Accesso al sito con l'amministratore dimostrativo `com.admin@com.example` (password dei dati
  demo nel README di SkyTower).
- Archivio di prova in `%LOCALAPPDATA%\ponte-trimble-prova\Archivio DMS`, dati del Ponte in
  `%LOCALAPPDATA%\ponte-trimble-prova\dati-ponte`: fuori da OneDrive.

Prossimo passo: la stessa prova verso Viewpoint vero (lista in PROVE-GUASTI-E-CARICO.md).

## Sessione del 22/12/2026 — DA QUI SI RIPARTE

### Fatto e funzionante (tutto su GitHub, `npm test` 181/181)

| Cosa | Dove | Commit |
|---|---|---|
| Pagina «Protocollo automatico» (impostazioni, Prova/Avvia, giro per progetto, rapporto CSV) | `public/protocollo.html/js`, `src/rotte/protocollo.js` | c97810e, 04a38a8 |
| Grafica adattata a qualsiasi monitor (rem, clamp, scala a 1800/2300/3000 px, telefono) | `public/stile.css`, `public/trasferimento.css` | b30c1d1 |
| Protocollo automatico «appena possibile dopo le 09:30», una volta al giorno (`data/protocollo/giorno.json`) | `src/protocollo.js` | 32abbae |
| Avvio automatico con Windows: attività pianificata «Ponte Trimble Cosedil» (all'accesso + ogni 5 min, `guardiano.vbs`) — **installata su questo PC** | `installa-avvio-automatico.ps1`, `guardiano.vbs` | 80deaa7 |
| Viste per progetto in Estrazione SQL: Anagrafica, Documenti Alyante, **Riepilogo documenti Alyante** (nuova), Protocollo DMS; progetti ricalcolati da Viewpoint | `src/viste.js` | 9db4664, dc65198 |
| Pagina «Schema database» (moduli e tabelle di Alyante e DMS spiegati, colonne, «Prova») | `public/schema.html/js`, `src/schema.js` | aef4361 |

Corretto anche il nome del database Alyante nel `.env`: è **ALYCQ_COPIA** (con la Q), non ALYCO.
Query salvata «Commesse Alyante» in `data/estrazioni-sql.json`.

### Problema aperto n. 1 — i file caricati su Viewpoint risultano vuoti («corrotti»)

- **Sintomo**: ogni file mandato dal Ponte a Viewpoint (xlsx, txt; in un colpo solo o a pezzi)
  resta a **0 byte**, stato `ACTV`, e lo scarico dà un file vuoto o errore 500. Excel apre un file
  da 0 byte come «danneggiato». I file Excel del Ponte invece sono giusti: aperti con Excel su
  questo PC senza errori.
- **Il Ponte segue alla lettera lo Swagger**: `POST /vfp/api/v1/documents/{id}/files` → indirizzo
  S3 firmato → `PUT` dei byte (S3 risponde 200). Provate anche le varianti: Content-Type xlsx,
  multipart da 1 pezzo + `completemultipartupload` (che ha dato 524, timeout lato Trimble).
  Non esistono altri passi nello Swagger.
- **Il sito usa un'altra strada** (dal file HAR registrato dall'utente): `POST
  /Common/FileUpload/UploadChunk` (flow.js, a pezzi, sessione del browser + token anti-falsificazione)
  → `GET /Common/MetaDetails/BulkRegister/{cartella}/true` → `POST
  /Common/MetaDetails/GetTargetDocumentsByContainer/` → `POST /Common/MetaDetails/UpdateMultipleFiles/`
  (nome, revisione, stato, campi personalizzati). Sono indirizzi interni del sito, non API pubbliche.
- **Attenzione**: la prova dal sito di oggi NON vale. L'utente ha caricato «Commesse Alyante.xlsx»
  dai Download, che pesava **0 byte** (era quello riscaricato da Viewpoint): nel HAR si legge
  `flowTotalSize 0`. Quindi non sappiamo ancora se dal sito un file pieno viene elaborato.
- **Prossimo passo (domani)**: l'utente rifà il caricamento dal sito con un file **pieno**
  (es. `Downloads\Protocollo DMS 195-137-4.xlsx`, 988.725 byte), nella commessa «Per testare
  processi solo ADMIN», con F12 → Rete → «Mantieni log» → elenco svuotato; controlla se il file si
  apre dal sito; esporta di nuovo l'HAR (freccia ⤓ → «Esporta HAR (purificato)») come
  `ponte-trimble/eu.vfp.trimble.com.har`. Poi:
  - se il file dal sito è pieno → confrontare le due strade e decidere come rendere automatico
    il caricamento (la strada del sito richiede la sessione del browser: da discutere);
  - se è vuoto anche dal sito → guasto di Viewpoint, segnalazione a Trimble.
- **Proposta già fatta, in attesa di risposta**: dopo ogni caricamento il Ponte controlla da solo il
  peso del file su Viewpoint e, se resta a 0, lo segnala e lo ricarica più tardi (es. ogni ora).
- **Codici delle richieste** per un'eventuale segnalazione a Trimble (bloburl con errore 500):
  `9850e6f5-58ea-4a6e-ac99-3ecbed1c5fd4`, `45ba6e41-226f-4ddd-936c-30fb45c8f6fd`,
  `7d37a061-4193-4a65-ae4f-046328906055`, `08471f30-8a1b-4383-bdad-ca5159be9d0e`.
- **Da ripulire a mano su Viewpoint** (l'utente, dal sito): i due documenti vuoti «Commesse Alyante»
  caricati dal Ponte alle 17:59 in «Test formazione IT» e in un altro progetto di test (cartella
  «Estrazioni SQL»), e quello caricato a mano alle 18:15 nella commessa di test.
- Il file HAR contiene dati della sessione Viewpoint dell'utente: resta solo su questo PC, `*.har`
  è in `.gitignore`; va cancellato dall'utente dopo l'analisi.

#### Aggiornamento 23/12/2026: analizzato l'HAR con il file pieno

- **Dal sito il caricamento funziona.** `Protocollo DMS 195-137-4.xlsx` (988.725 byte) caricato dal
  sito alle 10:06 nella commessa di test, cartella `06_Controllo di gestione` (documento
  `3a77de36-4165-49b9-be69-400700560062`). Riscaricato dal Ponte **con l'API pubblica**
  (`scaricaDocumento`, sola lettura): 988.725 byte, **identico** all'originale (stessa impronta SHA-256).
  Quindi scarico via API e tenant funzionano: il difetto è solo nel **caricamento via API**.
- **Passi del sito** (dall'HAR): `POST /Common/FileUpload/UploadChunk` (multipart flow.js:
  `containerId`, `__RequestVerificationToken`, `flowTotalSize`, `flowIdentifier`, il file; i byte vanno
  al server di Viewpoint, non a S3) → `GET /Common/MetaDetails/BulkRegister/{cartella}/true` →
  `POST /Common/MetaDetails/GetTargetDocumentsByContainer/` `{ID, Documents:[id]}` (il documento esiste
  già, creato dall'UploadChunk) → `POST /Common/MetaDetails/UpdateMultipleFiles/` con `FileList`
  (`FileId`, `FileLength: 988725`), nome, revisione, stato → `Success: true`.
- **Confronto dei metadati** (GET API, sola lettura): file del sito `Size "988725"`, `Status ACTV`;
  file del Ponte (`cce11fe4-…`, stesso xlsx, 22/12 17:08) `Size "0"`, `Status ACTV`, **già ACTV nello
  stesso istante del `POST /files`** e mai cambiato. Lo Swagger dice che dopo il PUT il file dovrebbe
  restare «Pending» a 0 byte qualche minuto e poi mostrare il peso vero: qui non passa mai da
  «Pending», cioè **Viewpoint non elabora i byte messi su S3**. Lo Swagger (`FileUpload`) ammette solo
  `FileName`: il Ponte non ha campi da aggiungere.
- **Conclusione**: guasto dell'API pubblica di Viewpoint (o del tenant), non del Ponte. Da segnalare a
  Trimble con i codici delle richieste qui sotto e con questo confronto (stesso file: sito pieno, API
  vuoto). La strada del sito richiede cookie di sessione e token anti-falsificazione del browser: non
  adatta a un servizio automatico, solo come ripiego da discutere.
- L'HAR nuovo (`eu.vfp.trimble.com.har`, 23/12 10:07) contiene la sessione dell'utente: va cancellato
  dopo l'analisi. Il documento caricato dal sito nella commessa di test si può tenere come campione
  pieno o cancellare.

#### 23/12/2026: login OAuth con il client del sito (`vfpweb-eu`) — non praticabile

- L'idea veniva dalle collezioni Bruno/Postman di `FieldView_Viewpoint_Connect_POC/`: login OAuth su
  `identity-eu.team.viewpoint.com`, client `vfpweb-eu`, PKCE, scope `vfp.fullaccess`. Il POC però non
  lo usa nel codice (il suo client Viewpoint entra con l'STS e fa solo letture, niente caricamenti).
- Provato l'indirizzo di login con quattro indirizzi di ritorno (`http://localhost:3011/api/vfp/ritorno`,
  `http://127.0.0.1:3011/…`, `https://oauth.usebruno.com/callback`, `https://eu.vfp.trimble.com/`):
  sempre `invalid_request — Invalid redirect_uri`. `vfpweb-eu` è il client dell'app web di Viewpoint e
  accetta solo i propri indirizzi di ritorno, dove il codice lo riceve il sito e non il Ponte.
- Per provare l'ipotesi «con OAuth il file arriva pieno» serve un client OAuth **nostro**, chiesto a
  Viewpoint (support@4projects.com) con indirizzo di ritorno `http://localhost:3011/api/vfp/ritorno`:
  il Ponte lo sa già usare (`VFP_ACCESSO=trimble`, `VFP_CLIENT_ID`, eventuale `VFP_CLIENT_SECRET`;
  `VFP_TOKEN_URL` probabilmente `https://identity-eu.team.viewpoint.com/connect/token`, dal
  `.well-known` del servizio). Conviene chiederlo nella stessa segnalazione dei file vuoti.
- **Segnalazione pronta** (23/12/2026): testo in inglese in `docs/SEGNALAZIONE-TRIMBLE.md`, con il
  confronto sito/API, i codici delle richieste e la richiesta del client OAuth. Ricontrollati in sola
  lettura: anche `1848d3a1-…` (caricato dal Ponte il 23/12) è a 0 byte. Da mandare a cura dell'utente.

### Avvii multipli del protocollo automatico (23/12/2026, commit fbb183d)

`PROTOCOLLO_ORA` accetta più orari (`09:30,13:00,17:30`): un giro per turno, turni saltati a PC spento
= un giro solo, almeno 30 minuti fra due giri. Dettagli nel README («Quando parte»). Nel `.env` di
questo PC resta `PROTOCOLLO_ORA=09:30` e `PROTOCOLLO_AUTOMATICO=0`; dopo una modifica va riavviato
il Ponte.

### Problema aperto n. 2 — metadati delle fatture da Alyante a Viewpoint

- **Richiesta dell'utente**: compilare in automatico i campi personalizzati delle fatture già
  presenti su Viewpoint, abbinandole **per numero**. **Prima prova solo nella commessa «Per testare
  processi solo ADMIN»** (`e36a5dc9-32d2-4748-b95b-400297226400`, sede «Zz Training Cosedil»), e
  solo dopo l'OK sull'anteprima.
- **Campi di Viewpoint** (obbligatori; scrittura con `POST /vfp/api/v1/documents/{id}/customfields/set`;
  elenco con `GET /vfp/api/v1/documentfolders/{cartella}/applicablecustomfields`):

  | Campo Viewpoint | Da Alyante |
  |---|---|
  | Fattura num. (**chiave**) | attive: `DO11_NUMDOC`; passive: `DO11_NUMDOCORIG` (numero del fornitore) |
  | Data emissione | `DO11_DATADOC` |
  | Cliente / Fornitore o sub-contractor | `CG16_ANAGGEN.CG16_RAGSOANAG` via `CG44_CLIFOR` (togliere a capo finali) |
  | Importo fattura | `DO13_DOCTOTALI.DO13_TOTDOCUMENTO` (o `DO13_TOTIMPONIBILE`) |
  | Valuta | `DO11_VALUTA_CG08` → `CG08_TABVALUTE.CG08_SIGLA` |
  | Tempi di pagamento | `DO11_CODPAG_CG62` → `CG62_CONDPAGDES.CG62_DESCPAG` |
  | Data pagamento | `EF01_SCADENZE.EF01_SCADE_S` (ultima rata) |
  | Fattura pagata / incassata | `EF01_SCADENZE.EF01_INDSTATO_S` = 1 su tutte le rate (1 = chiusa, **da confermare**: es. Morgan's 2315/26 risulta pagata con rate nel 2027) |

  Scadenze agganciate per ditta, tipo cli/for (0 = cliente, 1 = fornitore), cli/for, data documento
  e numero (attive `EF01_NUMDOC`, passive `EF01_NUMDOCORIG`). Tipi documento fattura:
  `AEC-CLI-FAT*`, `AEC-FOR-FAT*`, `AEC-FATRITDDT`. Su 195-137-4: 15 attive + 742 passive, tutte con
  numero e scadenze. La query dell'anteprima è da mettere nel Ponte (oggi solo provata).
- **Dove sono le fatture su Viewpoint**: cartelle `03_Amministrazione/Fatture Attive` e
  `Fatture Passive` in ogni progetto. Censimento: **vuote ovunque** tranne 212-152 Point Blanche,
  Fatture Passive (80 documenti, nomi tipo `212-152_2026_11_INV_<numero> <fornitore>`, campi già
  compilati a mano; in Alyante 212-152 ha solo ~20 fatture passive). Anche la commessa di test ha
  le cartelle vuote.
- **Decisione da prendere** (domanda fatta, nessuna risposta): per la prova nella commessa di test,
  l'utente carica a mano 2-3 PDF di fatture nominati col numero (es. attiva 636, passiva N/2693),
  oppure il Ponte crea 2-3 documenti senza file con solo nome e metadati.
- **Regola proposta**: il Ponte compila solo i campi vuoti e non sovrascrive quelli compilati a
  mano (caso Point Blanche); le differenze le segnala.

### Altri punti in sospeso

- **Archivio del DMS**: i file del protocollo non sono nel database (solo nomi). Serve dall'IT una
  condivisione in sola lettura di `\\192.168.100.5\…` (il DMS sta su `E:\TeamSystem Software\` del
  server) e come sono organizzate le sottocartelle; poi `TRAVASO_SQL_BASE` / `TRAVASO_SQL_RADICI` e
  di nuovo la prova del protocollo. `PROTOCOLLO_AUTOMATICO` resta `0` finché l'utente non verifica.
- Regole da rispettare: rispondere **sempre in italiano**; SQL solo in lettura; nessun caricamento
  su Viewpoint senza conferma; credenziali solo nel `.env`, mai in chat.

## Da verificare con credenziali vere

1. **Field View, letture** (`FIELDVIEW_TOKEN`, un id progetto): elenco form e PDF. Sono il
   porting dell'SDK, che le dichiara collaudate.
2. **Field View, menu dei progetti**: la forma della risposta di `GetProjectDetails` non è
   documentata nell'SDK; la lettura è tollerante. Se fallisce, la pagina ripiega sul campo
   dove scrivere il codice del progetto.
3. **Field View, `AddForm`** (già presente prima): usa la variante XML del servizio, mai
   provata sul tenant; le letture usano la variante JSON.
4. **Viewpoint, accesso**: login STS con utente e password preso dall'SDK. Va confermato
   che funzioni per l'account scelto (meglio un utente tecnico in sola lettura).
5. **Viewpoint, codice del documento**: le API vogliono un UUID. Se nell'indirizzo della
   pagina di Viewpoint il documento ha un altro codice, «Scarica ed elabora» non compare.
6. **Viewpoint, percorso di scarico**: ricavato dallo Swagger pubblico
   (`https://eu-apiv2.vfp.trimble.com/swagger/docs/latest`), non da una chiamata reale:
   documento → `CurrentRevisionId` → file → `bloburl` → byte.
8. **Viewpoint, caricamento**: che l'utente possa scrivere nella cartella; che la GET del
   documento restituisca davvero l'intestazione `ETag` (lo dice solo la descrizione
   dell'errore 412); come Viewpoint numera la revisione se non si indica la sigla; se il
   filtro `name` della ricerca in cartella trova il documento appena creato.
9. **Field View, allegati**: forma del risultato di `AddFormDocument` (nel WSDL è libera)
   e dimensione massima accettata.
10. **Connect**: se le credenziali valgono per la Core API 2.0 (`app21…`) o solo per la
    generazione nuova (`eu.api.trimble.com/connect/v2`); lo `scope` giusto; che
    `TRIMBLE_REDIRECT_URI` sia registrato; che lo stesso nome crei una nuova versione.
7. **Estensione**: non ho mai visto la pagina reale di Viewpoint. Cerca i link
   `…/Document/<Qualcosa>/<id>` (formato preso dalla configurazione di `vfp-transfer`).
   Se i pulsanti non compaiono serve l'HTML di una riga dell'elenco per adattare il
   selettore (opzioni dell'estensione → Avanzate) e, se serve, i siti in `manifest.json`.

## Decisioni aperte

- **Chi può entrare**: l'app è ancora riservata agli amministratori del portale
  (`adminOnly: true` in `server.js`). Gli utenti normali non arrivano né alla pagina
  «Scarica da Field View» né allo scarico da Viewpoint. Alla domanda se aprirla la risposta
  è stata «no»: resta così finché non si decide diversamente.
- **Quale app ad hoc collegare**: i bottoni «Vai a» mostrano SkyTower e Portale. Nome e
  indirizzo dell'app sviluppata ad hoc non sono ancora stati indicati
  (`APP_COLLEGATE_EXTRA=Nome|http://indirizzo`).
- **Indirizzo del Ponte nell'estensione**: il default è `http://localhost:3011`, valido solo
  sul PC dove gira il Ponte. Per gli altri PC va deciso il nome della macchina.
- **Distribuzione dell'estensione**: per ora si carica a mano in modalità sviluppatore; per
  tutti i PC va pacchettizzata e distribuita dall'IT.

## Cosa manca, in ordine di utilità

1. Prova sul vero dei punti qui sopra, appena ci sono token e credenziali.
2. Archiviare in SkyTower i PDF scaricati da Field View (oggi si scaricano solo sul PC).
3. Scrivere le risposte dentro un form di Field View: gli allegati sono fatti; per le
   risposte le operazioni sono nel WSDL pubblico e vanno dichiarate in `OPERAZIONI`.
4. OCR per i PCQ scansionati (già segnalato nel README: 10 file su 11 del corpus reale).
5. ~~Allineare l'upload su Trimble Connect a host e login dell'SDK~~ fatto nella terza sessione.

## Ambiente di questo PC

- **Python 3.14.11** in versione portabile (pacchetto «embeddable» di python.org, senza
  installazione) in `%LOCALAPPDATA%\Programs\python-portabile`, con `pip`, `requests` e
  `pypdf`. Non è nel PATH: lo trova da solo `npm run prova-vfp-transfer`. Il file
  `python314._pth` è stato rinominato in `.originale` per far funzionare `pip` e i test.
  Con questo girano i 239 test di VFP Transfer. Per toglierlo basta cancellare la cartella.
- **Node 26.15.0** installato in versione portabile in `%LOCALAPPDATA%\Programs\nodejs`
  (l'installer normale chiede i permessi di amministratore). La cartella è nel PATH
  dell'utente: i terminali aperti prima vanno riaperti.
- `git` non è nel PATH di PowerShell ma c'è in Git Bash (`/ucrt64/bin/git`): i commit
  si fanno da lì. Non ha un'identità configurata: va passata con `-c user.name= -c user.email=`.
- Non esiste un `.env`: `avvia.bat` lo crea da `.env.example` al primo avvio.
- Per provare senza il portale acceso: `COSEDIL_SSO=off` solo per quel processo
  (in PowerShell: `$env:COSEDIL_SSO='off'; node server.js`), poi `http://localhost:3011`.
  L'app ascolta solo su `127.0.0.1`. In questa sessione è stata avviata così; se la
  sessione è stata chiusa, va riavviata.
- `FieldView_Viewpoint_Connect_POC/` (l'SDK Python di riferimento) è in `.gitignore`.

## Per ripartire in una nuova chat

Indicare questo file (`docs/PASSAGGIO.md`). **Dal 22/12/2026 si riparte dalla sezione
«Sessione del 22/12/2026»**: prima il caricamento dal sito con un file pieno (problema n. 1), poi
la prova dei metadati delle fatture nella commessa di test (problema n. 2). Per i punti più vecchi
dire da quale voce di «Da verificare» o «Cosa manca» si vuole continuare. Se nel frattempo si è provata l'estensione su Viewpoint,
portare l'indirizzo della pagina e l'HTML di una riga dell'elenco documenti.
