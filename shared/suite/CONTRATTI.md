<!-- "><(((º> sabusabu <º)))><" -->
# Contratti fra le app della suite (versione 11/11/2026)

Regole comuni che ogni app rispetta per far lavorare l'operatore su una suite sola.
Le funzioni citate stanno in `suite_link.py` (Python) e `suite_link.js` (Node,
CommonJS: `require('../shared/suite/suite_link.js')`, in ESM con `createRequire`).

## 1. Identità dell'utente

* L'utente è quello del portale. Il portale, in `/api/verify` e `/api/me`, dà
  `username`, `nome`, `ruolo` (`admin` | `utente`), `admin` e ora anche **`email`**:
  il campo `email` dell'utente se l'admin l'ha impostato, altrimenti
  `<username>@<SUITE_EMAIL_DOMINIO>` (default `cosedilspa.com`). Dall'11/11/2026 anche
  **`proprietario`** (§ 12); `nome` e `ruolo` sono letti da `utenti.json` a ogni verifica, non dal
  cookie della sessione: un cambio fatto nel portale si vede subito.
* Nelle chiamate fra app chi chiama manda `X-Suite-Utente` (username),
  `X-Suite-Nome`, **`X-Suite-Email`** (`chiama(..., utente=, nome=, email=)`).
* Le app con utenti propri (InCampo, SkyTower) cercano l'utente **prima per email**,
  poi per parte prima della `@` uguale allo username. Se manca, lo creano (punto 2).

## 2. Login automatico dal portale (InCampo, SkyTower)

Rotta `POST /auth/portale` (InCampo sotto `/api`, SkyTower sull'API), senza corpo.
Legge l'header `Cookie` della richiesta (il cookie `sid` del portale arriva perché
stesso host o stesso `SUITE_DOMINIO`) e lo verifica con
`cosedil_sso.verifica_sessione(cookie, app_id)`.

* portale irraggiungibile o sessione non valida → `401 {"errore": "..."}`;
  con `COSEDIL_SSO=off` risponde 401 senza chiamare nessuno;
* utente trovato (punto 1) → emette la sessione dell'app come dopo un login normale;
* utente assente → lo **crea** attivo, senza password usabile, con nome ed email
  del portale e ruolo dal ruolo del portale:
  * InCampo: `admin` → `admin`, altrimenti `INCAMPO_RUOLO_PORTALE` (default `field` dal 17/12/2026);
  * SkyTower: organizzazione della suite `CDE_SUITE_ORG_ID` (altrimenti quella
    dell'utente tecnico `CDE_SUITE_USER_EMAIL`, altrimenti quella del primo platform
    admin), `admin` del portale → `is_org_admin`; membro dei **progetti di proprietà
    di quell'organizzazione con codice commessa** (`settings.commessa`) col ruolo
    `CDE_SUITE_RUOLO_PORTALE` (default `DESIGNER`: legge, scrive, scarica). Un utente già
    esistente che non è membro di un progetto con commessa viene aggiunto allo stesso modo.
    **Admin del portale** (ADR-57, 09/11/2026): `is_org_admin` e `PROJECT_ADMIN` su tutti i
    progetti attivi dell'organizzazione della suite, a ogni ingresso; dall'11/11/2026 anche
    tolti quando il portale non lo dice più admin (§ 12).
* **Regole di sicurezza di SkyTower** (ADR-47, revisione del 03/11/2026):
  * l'utente si cerca **solo per email esatta** e solo nell'organizzazione della suite:
    niente ripiego sulla parte prima della `@` per agganciare un account esistente;
  * non entrano da qui (403, entrano con la password): utenti di **altre organizzazioni**,
    **platform admin**, utenti con **SSO obbligatorio**, account **bloccati o disattivati**;
  * se l'utente ha un fattore MFA, o l'organizzazione lo pretende, la risposta è quella del
    login con password (`mfa_required` / `mfa_enrollment_required` con `mfa_token`): il web
    passa al login di sempre; il portale non sostituisce il secondo fattore;
  * al portale va solo `sid=<valore>`, non l'intero header Cookie (che porta il refresh
    token di SkyTower); limite 30 richieste/minuto per IP, esito in cache 30 s per `sid`;
  * `settings.commessa` deve stare nel registro (§3) quando il registro c'è, ed è univoco
    fra i progetti attivi della stessa organizzazione (migrazione 0038: altrimenti 409).
* Il web dell'app, se non ha un token, chiama questa rotta **una volta** all'apertura:
  se risponde 200 entra senza chiedere niente, altrimenti mostra il login di sempre.

## 2b. Una password per tutti i programmi (06/11/2026)

La password del portale vale in ogni programma; le password proprie dei programmi
restano valide come riserva.

* **Lettore DDT e Analista Dati**: chi arriva dal portale è già dentro, senza seconda
  password. Il gate SSO mette in `req.cosedil` l'utente del portale e un middleware apre
  la sessione dell'account **con lo stesso username**:
  * Analista Dati (`sessioneDalPortale`, `server/auth.ts`): se l'account manca lo crea,
    `admin` solo se il portale lo dice admin dell'agente, password casuale non usata;
  * Lettore DDT (`ingressoDalPortale`, `src/middleware/auth.ts`): lo aggancia e, dal
    09/11/2026, **lo crea** se `/api/verify?app=ddt` dice `diretto: true` (abilitato proprio al
    DDT, non solo al Magazzino che la tessera comprende): non admin, senza commesse, che sceglie
    l'admin DDT (§ 11); l'admin lo decide il portale a ogni richiesta;
  * la sessione ricorda chi l'ha aperta nel portale: se nel portale entra un'altra persona
    sullo stesso browser, la sessione dell'app si chiude. Un login a mano su un altro
    account dell'app, col portale aperto, resta valido finché c'è la stessa persona.
* **Copilota (Logbook)**, dal 17/12/2026: stesso meccanismo, ma senza `shared/` (Copilota gira
  anche fuori dalla suite): `server/auth/password-portale.ts` chiama la rotta qui sotto con
  `app: "logbook"` e accetta solo se il portale riconosce lo stesso username dell'account di
  Copilota. Ruoli e permessi restano quelli di Copilota. Senza token della suite è spenta.
* **SkyTower, InCampo (anche l'app per telefono), VFP Transfer**: il loro login accetta
  anche la password del portale. Quando la loro password non coincide, il **backend**
  chiama `cosedil_sso.verifica_password(login, password, app_id, ip)`, cioè:

  `POST <portale>/api/verifica-password` con header `X-Suite-Token` (§ regole) e corpo
  `{"login", "password", "app", "ip"}`:
  * `login` = username del portale o la sua email (impostata dall'admin, altrimenti
    `<username>@<SUITE_EMAIL_DOMINIO>`); `ip` = indirizzo della persona visto dall'app;
  * `app` = id del registro APPS del portale (dall'11/11/2026 anche `vfp-transfer`, nel registro
    senza tessera: passa solo chi ha la spunta o è admin del portale);
  * `200 {ok, username, nome, ruolo, email, admin, proprietario}` (`admin` = ruolo admin del
    portale, mai l'elevazione per IP; `proprietario` § 12); `401` credenziali; `403 {motivo}` con `disattivato`,
    `cambia-password` (password temporanea non ancora cambiata nel portale) o
    `non-abilitato` (programma non fra i suoi nel portale); `429` bloccato (per tentativi della
    persona, oppure `{motivo: "tetto-programma"}`: dal 26/11/2026 oltre 500 password sbagliate in
    15 minuti dallo stesso programma, qualunque `ip` dichiari, quel programma aspetta la fine della
    finestra; si regola con `PORTALE_VERIFICA_MAX_ERRORI` sul portale); `400` campi o
    programma sconosciuto; senza token `403`;
  * stessi contatori del login del portale (15 errori per utente da quel PC, 50 per PC,
    15 minuti) e stesso sblocco dell'admin; nel Registro accessi `login-app`.

  Poi ogni app apre la sessione come se fosse entrata con la sua password:
  * SkyTower (`auth._login_tx` → `portale.entra(via="password")`): la domanda al portale
    parte **prima** di contare il tentativo fallito; stesse regole di §2 (organizzazione
    della suite, niente platform admin, MFA, account bloccato resta fuori), contatore dei
    tentativi azzerato, `amr` = `pwd, portale`;
  * InCampo (`suite.login_con_password_portale`): stesso utente di §2 (creato se manca);
    i tentativi sbagliati ovunque contano come prima;
  * VFP Transfer (`auth._utente_dal_portale`): **solo utenti già creati lì** (con il codice
    dell'amministratore), con lo stesso nome dello username del portale o la stessa email;
    ruolo e area restano quelli di VFP Transfer.
* Portale spento o `COSEDIL_SSO=off`: vale solo la password dell'app, nessun errore in più.

## 3. Registro unico delle commesse

`shared/suite/commesse.json` (fuori da git), letto con `suite_link.commesse()` /
`commesse()`: lista di `{code, nome, stato: attiva|sospesa|chiusa, cliente, indirizzo, note, email, cartella}`
(`email` e `cartella` dal 07/12/2026: documenti della commessa, §14).
Lo scrive solo il portale (`salva_commesse`): pagina *Commesse* degli admin,
`PUT /api/commesse`, `POST /api/commesse/importa` (unione di quello che le app
sanno già: `/suite/commesse` di InCampo, SkyTower, Magazzino, più CPM/Alyante via
VFP Transfer quando c'è).

Ogni app, dove si scrive un codice commessa, offre un **menu a tendina** dal
registro (solo attive, ma il codice già salvato resta valido) e lascia il testo
libero solo se il registro è vuoto. Rotta per il proprio web:
InCampo `GET /commesse/registro`, SkyTower `GET /suite/registro` (JWT),
Magazzino `GET /api/commesse`.

## 4. "Da fare" per utente (home del portale)

Ogni app espone `GET /api/suite/da-fare` (SkyTower `/suite/da-fare`), protetta dal
token di servizio, con `X-Suite-Utente`, `X-Suite-Email`, `X-Suite-Nome` e, per sapere
se è admin, il parametro `?admin=1`. Chi chiama manda anche `X-Suite-App: <id app>`
(es. `portale`, `incampo`): SkyTower lo registra, con l'utente dichiarato, in un evento
di sicurezza `SUITE_CALL` per ogni chiamata `/suite/*`.

**SkyTower e il token di servizio** (ADR-47): l'utente dichiarato vale solo se è un
utente attivo dell'organizzazione della suite e non un platform admin (email esatta da
`X-Suite-Email`, oppure `X-Suite-Utente` come `<username>@CDE_SUITE_EMAIL_DOMINIO`);
altrimenti si usa l'utente tecnico `CDE_SUITE_USER_EMAIL` con le stesse regole;
altrimenti **403** `suite_user` (prima si ripiegava sul primo platform admin). Il token
resta uno solo per tutte le app: un token per app è il passo successivo proposto.

Risposta:

```json
{"voci": [{"id": "task:12", "titolo": "Gru ferma", "testo": "Cantiere Augusta · scade 05/11",
           "url": "http://localhost:5190/projects/p1/tasks/12", "tipo": "task",
           "priorita": 1, "data": "2026-11-05"}]}
```

`tipo`: `task` | `nc` | `documento` | `scadenza` | `magazzino` | `avviso`;
`priorita` 1 (alta) – 3; `data` = scadenza o data dell'evento (ISO, opzionale);
`url` = indirizzo pubblico (`url_pubblico`). Massimo 50 voci, le più urgenti prima.
Cosa mette ogni app:

| App | Voci |
|---|---|
| InCampo | task assegnati all'utente aperti/assegnati (scaduti prima); per manager/admin anche NC aperte dei cantieri |
| SkyTower | notifiche non lette dell'utente (`cde.notifications`), compiti aperti: revisioni da approvare, «Chiarimento: …» (domanda da un altro passo), «Modifiche richieste: …», compito in attesa di chiarimento a priorità 3; `url` apre il compito |
| Magazzino | mezzi fermi/guasti, importazioni fallite (admin), ubicazioni senza commessa (admin) |
| Scadenzario | scadenze aperte entro il preavviso (tutti); scadute prima |

Il portale le raccoglie in `GET /api/da-fare` (in parallelo, 3 s di attesa per app,
cache 60 s per utente; app spenta = sezione con "spenta", mai errore) e le mostra
nella home come **Da fare oggi**, raggruppate per app, clic → `url`.

## 5. SkyTower come archivio unico

* **Lettore DDT**: finito un DDT (registro consegne), se c'è il PDF lo manda a
  SkyTower con `POST /suite/commesse/{codice}/documenti` (`tipo` `DDT` se lo schema
  lo ammette, altrimenti `RP`; `attributes` `{"origine":"ddt","ddt":n,"data":...,
  "fornitore":...}`). Il codice commessa è quello del registro: l'utente del Lettore
  DDT ha un campo `codiceCommessa` (admin) e in mancanza vale il suo `commessaId`
  se esiste nel registro. Spento con `DDT_SKYTOWER=0`; mai un errore per l'utente.
* **VFP Transfer**: `DMS_TIPO=skytower` → `estrai_dms` legge da SkyTower
  (`SorgenteSkyTower`: commesse = cartelle, documenti pubblicati = voci, file da
  `/suite/revisioni/{id}/file`) e `archivia_nel_dms` scrive su SkyTower
  (`ScritturaSkyTower`, un documento per file, `attributes` con pratica e mezzo).
  Posta: `MAIL_SKYTOWER=1` → gli allegati delle email la cui oggetto contiene un codice
  del registro (`trova_commessa` su ogni pezzo dell'oggetto) vanno su SkyTower
  (`attributes` `{"origine":"posta","mittente":...,"oggetto":...}`).
* I documenti caricati così nascono WIP nella cartella «Suite Cosedil», nome a norma.
* **Ponte Trimble, pagina Trasferimento** (16/12/2026): porta in SkyTower intere cartelle di un
  archivio (es. esportazione del DMS), ricreandone l'albero. Usa, oltre a `POST
  /suite/commesse/{codice}/documenti`:
  * `GET /suite/commesse/{codice}/cartelle?parent_id=` — cartelle un livello alla volta,
    con `scrivibile`;
  * `POST /suite/commesse/{codice}/cartelle` `{nome, parent_id?}` — crea; **idempotente**
    (stesso nome sotto lo stesso padre, maiuscole a parte = 200 con quella che c'è);
  * `GET /suite/cartelle/{id}/documenti?titolo=` — documenti della cartella in ogni stato,
    con titolo esatto (maiuscole a parte), ultima revisione e `size_bytes`;
  * `POST /suite/commesse/{codice}/documenti?document_id=` — il file diventa la **nuova
    revisione** WIP di quel documento (stesso identificativo), non un documento nuovo;
    `container_id` diverso dalla cartella del documento = 409.
  Il documento si riconosce dal **titolo** (= nome del file senza estensione), perché il nome
  del file diventa il codice a norma. Il file passa tutto in una richiesta: tetto
  `CDE_SUITE_UPLOAD_MAX_BYTES` (200 MB; `skytower/avvia.bat` lo porta a 4 GB in locale), lato Ponte
  `SKYTOWER_MAX_FILE_MB` (4096). I due capi leggono e scrivono a flusso, senza tenere il file in memoria.
* **Ponte Trimble, protocollo automatico verso SkyTower** (28/12/2026): porta il protocollo del
  DMS nel progetto SkyTower di ogni commessa, con le rotte qui sopra, e crea i progetti che mancano:
  * `POST /suite/commesse` `{codice, nome, descrizione?}` — crea il progetto della commessa con
    il codice in `settings.commessa`, chi chiama come Project Admin; **idempotente** (progetto
    già visibile con quel codice = 200 con quello). Solo un **amministratore
    dell'organizzazione** della suite (altrimenti 403): l'utente tecnico non crea progetti.
    Codice ISO ricavato dalla commessa (ultime 6 fra lettere e cifre, `195-137-4` → `951374`;
    se preso, `C` + 5 caratteri dell'impronta). Registro della suite presente e codice assente =
    422; stesso codice su un progetto dell'organizzazione che l'utente non vede = 409.
* **Ponte Trimble, struttura delle commesse da Viewpoint** (28/12/2026): copia in SkyTower progetti,
  albero delle cartelle (con `POST .../cartelle`) e:
  * `POST /suite/commesse/{codice}/struttura` `{prova?, workflow:[{nome, descrizione?, attivo, tipo?}],
    gruppi:[{nome, tipo: sicurezza|distribuzione, persone?:[{email, nome?}]}], campi:[{nome, tipo, obbligatorio, max?, opzioni[]}]}`
    → `{commessa, prova, workflow[], gruppi[], campi[], persone[]}`, ogni voce con `esito` `creato` | `esistente` |
    `da creare` (in prova non scrive niente). Solo il **Project Admin** del progetto.
    Workflow → modelli `VFP_<NOME>`: Viewpoint non dà i passi, quindi un solo passo di approvazione del
    ruolo `PROJECT_ADMIN` (quorum ANY), da completare nell'editor; tipi con contenitori virtuali →
    `PROCESS`, gli altri `DOCUMENT`; disattivo in Viewpoint = disattivo. Gruppi → ruoli del progetto
    `SIC_<NOME>` / `DIST_<NOME>` senza permessi. **Persone dei gruppi** (dal 28/12/2026, i membri dei
    gruppi di distribuzione di Viewpoint, per email): chi ha già l'account entra nel ruolo (`creato`), chi
    no resta in `cde.role_pending_members` (`in attesa`) e ci entra da solo quando l'account nasce
    (primo accesso dal portale o invito; migrazione 0049); `esistente` = già nel ruolo. Nessuna email
    parte da questa rotta. Campi → proprietà dello schema dei
    metadati, **mai obbligatorie** (l'obbligo di Viewpoint resta in `x-viewpoint`), altrimenti ogni
    caricamento senza metadati verrebbe rifiutato. Idempotente: stesso codice o stessa proprietà
    = `esistente`, non si tocca.

## 6. Scadenze automatiche (Scadenzario)

Ogni `SCADENZARIO_IMPORT_SEC` (default 900 s) e all'avvio, legge le pratiche mezzi
(`MEZZI_VFP_DIR`, default `../vfp-transfer-DMS/vfp-transfer/moduli_compilati/mezzi`)
e crea/aggiorna le scadenze: fine nolo (`data_fine`), assicurazione e verifiche
(`documenti[].scadenza`), white list (`white_list_dal` + 12 mesi). Soggetto =
attrezzatura creata dalla pratica (tipo marca modello, matricola/targa);
`documento_rif` = id pratica + tipo, chiave di aggiornamento. Mai doppioni, mai
riaprire una scadenza chiusa a mano.

## 7. Confronto e Verifica Requisiti dentro SkyTower

* Confronto Documenti e Verifica Requisiti accettano il token di servizio
  (`X-Suite-Token`) al posto della sessione sulle rotte API usate da SkyTower
  (`/api/compare`, `/api/jobs/*`; `/api/documenti*`, `/api/verifiche*`, `/api/requisiti`).
* SkyTower: `POST /revisions/{id}/confronta` (JWT, permesso READ) prende i byte di
  quella revisione e della precedente dello stesso documento, li manda a Confronto,
  salva in `documents.attributes.confronti[]` `{revision_id, precedente, job_id,
  url, data, stato}` e risponde con `url` della pagina del confronto.
  `POST /revisions/{id}/verifica {set_id}` manda il file a Verifica Requisiti,
  aspetta `pronto`, lancia la verifica e salva in `attributes.verifiche[]`
  `{revision_id, set_id, nome_set, esito, verifica_id, url, data}`;
  `GET /suite/requisiti/set` elenca i set. Bottoni nel dettaglio documento.

## 8. Analista Dati

Strumenti dell'agente (lettura) sulla suite via token: `commesse_registro`,
`magazzino_giacenze(commessa)`, `incampo_riepilogo(commessa)`,
`skytower_documenti(commessa, q)`, `scadenzario_prossime(giorni)`; l'utente del
portale viaggia negli header. Le app spente danno un messaggio chiaro, non un errore.

## 9. Ponte Trimble

Oltre all'upload: scelta "Da SkyTower" (commessa dal registro → documenti pubblicati
→ uno o più) e `POST /api/lavori/da-skytower {revision_id, traduttore, formato,
opzioni}` che scarica i byte e crea il lavoro come con l'upload.

## 10. PDF firmati digitalmente (.p7m) (06/11/2026)

Ogni programma che apre PDF (Lettore DDT, OCR Documenti, SkyTower, Confronto Documenti,
Verifica Requisiti, Ponte Trimble) accetta anche le buste CAdES `.p7m` attraverso il motore
unico `shared/firma` (README lì): `firma.js` per Node, `busta.py` per Python.

* Riconoscimento: `eBustaFirmata(buffer, nome)` / `e_busta_firmata(dati, nome)` (estensione
  `.p7m` o contenuto, anche base64); nessun processo, si può chiamare su ogni file.
* Apertura: `apri(...)` dà il documento contenuto (si elabora come un PDF qualunque) e il
  rapporto JSON (`esito` `valida` | `non valida` | `da verificare`, `riepilogo`, `firme[]` con
  firmatario, codice fiscale, ente, tipo, marca temporale, motivi).
* L'interfaccia mostra `riepilogo` accanto al documento (verde valida, rosso non valida,
  giallo da verificare); una firma non valida non blocca la lettura, la segnala.
* Chi archivia con valore legale conserva il `.p7m` originale (SkyTower); gli altri tengono
  il rapporto insieme al risultato.
* SkyTower (ADR-55): la revisione è il `.p7m`; il worker ne estrae il documento (derivato
  P7M) e salva il rapporto. `GET /suite/revisioni/{id}/file` dà il **PDF contenuto** (header
  `X-Firma-Esito`), con `?originale=true` la busta; le altre app che archiviano in SkyTower
  (Lettore DDT, VFP Transfer) mandano la busta originale.
* Dal 01/12/2026 (voce 122) anche: buste `.tsd` e `.m7m` (marca temporale accanto al `.p7m`:
  `eBustaFirmata` vero, `apri` estrae il documento come per i `.p7m`; la marca della busta vale
  come data di riferimento delle firme dentro); **PDF firmati dentro** (PAdES:
  `ePdfFirmato(buffer)` / `e_pdf_firmato(dati)`, `apri` rende il PDF invariato col rapporto,
  `formato: "pades"`; un errore del motore su un PDF firmato dentro non blocca mai la lettura);
  **firme staccate** `.p7s` (`eFirmaStaccata(nome)`, `apri(firme, nome, {documento})`): solo
  SkyTower le abbina al documento (stesso nome senza `.p7s`, stesso contenitore, migrazione
  0048), gli altri programmi le rifiutano con un messaggio. Il rapporto ha in più `formato`
  (`p7m`/`p7s`/`tsd`/`m7m`/`pades`) e `marche[]`.
* Motore non installato (`shared/firma/.venv` assente) = messaggio «Componente firma digitale
  non installato», mai errore 500. Gli `avvia.bat` e `InstallaSuite.exe` lo installano; se
  manca lo stesso, la prima busta avvia `installa.bat` in disparte («in installazione,
  riprovare fra qualche minuto»).
* Dove sta il motore: `FIRMA_DIR` → `<cartella dell'eseguibile>\shared\firma` → cartella del
  client. Un programma impacchettato in `.exe` (ConfrontaPDF.exe, server.exe del Lettore DDT)
  si distribuisce con `shared\firma` accanto, copiata da `shared\firma\copia-motore.bat`.

## 11. Programma unico "DDT e Magazzino" (09/11/2026)

Lettore DDT e Magazzino Operativo sono **un solo programma per chi lo usa**: una tessera nel
portale, un indirizzo (quello del Lettore DDT), la commessa chiesta **una volta all'accesso**.
Dentro restano i due motori (Node e Python Flask), avviati insieme; nessuna riscrittura.

* **C1 — avvio.** Il Magazzino resta in ascolto su `127.0.0.1:5200`; le rotte `/api/suite/*`
  dirette restano per portale, InCampo e Analista. Lo avvia il Lettore DDT se `GET /health`
  sulla 5200 non risponde (`/health` è fuori dal gate: `{"ok": true, "app": "magazzino"}`):
  `python app.py` in `../magazzino-operativo` come il suo `avvia.bat` (prima `database.py` se il
  database manca), con le variabili che il portale passa al DDT (`COSEDIL_EVENTI`,
  `SUITE_AVVISI_DIR`, `COSEDIL_PORTAL`, `HOST` di ascolto loopback). Allo spegnimento del DDT si
  ferma anche il Magazzino, solo se l'ha avviato lui.
* **C2 — proxy.** Il server del Lettore DDT inoltra `/magazzino/*` → `http://127.0.0.1:5200/*`
  togliendo il prefisso (metodo, corpo anche multipart, cookie, intestazioni) e aggiunge
  `X-Forwarded-Prefix: /magazzino`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Forwarded-For` e
  `X-Suite-Commessa: <codice della commessa di sessione>` (si può codificare per URL). Riscrive
  sotto `/magazzino` i `Location` dei redirect. Le richieste al proxy contano come attività per lo
  spegnimento automatico (i telefoni in cantiere usano `/magazzino/`). Magazzino spento → pagina
  di cortesia "sto avviando il magazzino…" che riprova da sola.
  Il Magazzino (`prefisso.py`) crede a queste intestazioni **solo da loopback** e con valori
  sani: il prefisso va in `SCRIPT_NAME` (link della pagina, `url_for`, manifest e service worker
  con scope `/magazzino/`), la commessa diventa il filtro proposto (giacenze, movimenti,
  ubicazioni, arrivo dei movimenti a mano) e compare nella testata con le linguette
  **DDT | Magazzino** (DDT = la parte sopra il prefisso, `/`). Aperto direttamente sulla 5200 il
  Magazzino resta alla radice com'era.
* **C3 — carico immediato.** Dopo ogni export salvato (`registraExport`: `/claude-to-excel` e
  conversione automatica) il DDT chiama `POST http://127.0.0.1:5200/api/suite/ddt/consegne` con
  `X-Suite-Token` e il JSON `{cartella, export, codiceCommessa, salvatoIl, righe:[Consegna…]}`
  (righe = quelle appena scritte in `data/<cartella>/consegne.json`, stessi campi e ordine).
  Risposta `{righe, nuove, scartate, commessa, ubicazione, avvisi:[], gia_importato}`. Il
  Magazzino usa le chiavi dell'importazione periodica (`chiave_import` `<cartella>/<export>`,
  impronta = `salvatoIl`, `chiave_riga` per indice): il giro di sfondo da `consegne.json` salta
  l'export già arrivato e, se lo rilegge, sostituisce le righe — **nessun doppione** in nessun
  ordine; lo stesso invio ripetuto risponde `gia_importato: true`. Il DDT mostra "N carichi
  registrati in magazzino (cantiere X)"; Magazzino spento o errore → nessun errore per
  l'utente, solo "il magazzino li registrerà appena acceso". Tetto 5000 righe (413).
* **C4 — accesso.** Una sola tessera nel portale, "DDT e Magazzino" (id `ddt`); la tessera
  `magazzino` non si vede in home ma l'id resta nel registro (abilitazioni, `DA_FARE_APP`,
  `FONTI_COMMESSE`, avvio interno). La tessera si vede a chi è abilitato a `ddt` **o** a
  `magazzino`. Parte DDT solo a chi ha l'account DDT, come prima; parte Magazzino a chi è
  abilitato a `ddt` o `magazzino`: il gate Python accetta più id
  (`cosedil_sso.init(app, app_id=("magazzino", "ddt"))`, il primo che il portale accetta dà
  l'esito e il flag admin).
* **Link verso il Magazzino** (da fare del portale, InCampo, task, Analista): `<Lettore DDT>/magazzino`.
  La regola sta in `suite_link.url_pubblico("magazzino")` / `urlPubblico('magazzino')`, così vale per
  tutte le app; il Magazzino la chiama con la sua configurazione (`suite_rotte.url_magazzino`).
  `SUITE_URL_PUBBLICO_MAGAZZINO` o `MAGAZZINO_URL_PUBBLICO` li forzano, `MAGAZZINO_PROGRAMMA_UNICO=0`
  torna all'indirizzo proprio del Magazzino.
* **Lato Lettore DDT.** Commessa di sessione: rotte `GET /guscio/stato`, `GET /guscio/commesse`,
  `POST /guscio/commessa` (registro della suite + cartelle precedenti dell'account; l'admin le vede
  tutte); la commessa diventa cartella dati (`C/2024/15` → `C_2024_15`), destinazione dei carichi e
  `X-Suite-Commessa`. Esito del carico immediato al browser nell'intestazione `X-Magazzino` di
  `/claude-to-excel`. Barra comune `static/guscio/barra.js`: se la pagina ha già `.testata-programma`
  (la testata del Magazzino) non si duplica e rende cliccabile `.testata-commessa` per "Cambia commessa".
  Il proxy non inoltra WebSocket (il Magazzino non li usa).
* **Accesso e commesse (09/11/2026).** Un solo login: chi entra dalla tessera non vede mai un secondo
  accesso; il Lettore DDT crea da sé l'account a chi `/api/verify?app=ddt` dice `diretto: true` (abilitato
  proprio al DDT, non solo al Magazzino che la tessera comprende). Admin del portale = admin in tutte e due
  le parti. Commesse: gli admin tutte; gli altri account DDT solo quelle abilitate sull'account (pagina admin
  del Lettore DDT), controllate sul server su ogni rotta dei dati; chi entra solo per il Magazzino sceglie la
  commessa liberamente, come filtro del Magazzino.
* **Riepilogo in SkyTower.** In SkyTower va "tutto": PDF del DDT ed Excel della conversione
  (Lettore DDT, § 5) e, per ogni commessa con movimenti nel giorno, il **riepilogo di
  magazzino** — un PDF e un Excel (movimenti del giorno con DDT di provenienza, giacenze del
  cantiere) caricati con `POST /suite/commesse/{codice}/documenti` (tipo `RP`, attributi
  `{"origine": "magazzino", "tipo": "riepilogo_giornaliero", ...}`). Automatico una volta al
  giorno dopo `MAGAZZINO_RIEPILOGO_ORA` (default 19:00, `off` = spento; SkyTower spenta = riprova
  al giro dopo) e a richiesta (`POST /api/riepiloghi/invia`, amministratore o chi lavora nella
  commessa di sessione). La tabella `riepiloghi` tiene l'impronta di ogni invio: stessi
  movimenti = non si rimanda; movimenti nuovi = un documento in più "(aggiornamento hh:mm)"
  (la suite di SkyTower non ha una rotta "nuova revisione").

## 12. Profilo del portale valido in ogni programma (11/11/2026)

Decisione dell'utente: "Gli admin devono essere creati solo da me, io posso creare e cancellare gli
admin" e scelte **2b** (disattivato o programma tolto: si controlla **al login**), **3b** (le password
proprie dei programmi restano, ma ogni login chiede anche al portale), **4a** (i ruoli sotto l'admin
restano nei programmi; il portale decide admin e accesso).

* **Proprietario della suite.** Un utente del portale con `"proprietario": true` in `utenti.json`
  (oggi a.mangiagi), oppure `PORTALE_PROPRIETARIO=<username>` che vince sul file. Vale solo se è
  admin attivo. All'avvio, se `utenti.json` non ha un proprietario e c'è **un solo** admin attivo, lo
  diventa lui (riga `proprietario` nel registro accessi); con più admin lo dice il log e nessuno
  gestisce gli admin finché non lo si imposta. L'admin creato al primo avvio o da
  `installa-credenziali.js` (se non c'è già un proprietario) nasce proprietario.
* **Solo il proprietario** crea un admin (anche dall'import Excel: le righe `admin` degli altri si
  scartano), cambia il ruolo di chiunque e, sugli admin, cambia password, email, nome e programmi,
  disattiva, riattiva, elimina; anche "reimposta password" di una richiesta di aiuto. Gli altri admin
  gestiscono gli utenti normali (`403 "Solo il proprietario della suite gestisce gli amministratori"`).
  Nessuno disattiva, elimina o declassa il proprietario (`400`).
* **Rotte nuove del portale (sessione admin, JSON):**
  * `PUT /api/utenti/<u>/ruolo {"ruolo": "admin"|"utente"}` → `200 {ok, ruolo}` (`invariato: true` se
    era già così); solo il proprietario; `sv++`: le sessioni aperte di quella persona si chiudono;
  * `PUT /api/utenti/<u>/nome {"nome"}` → `200 {ok, nome}`; admin per gli utenti normali,
    proprietario per gli admin; nessuna sessione da rifare (il nome si legge dal disco);
  * registro accessi: azioni `ruolo-utente` (`per`, `da`, `a`), `nome-utente`, `proprietario`.
* **`/api/verify`**: `nome` e `ruolo` freschi da `utenti.json`; campo nuovo `proprietario` (bool).
  `admin` resta "admin per quell'app" (comprende la regola IP del portale): un admin che dura oltre la
  sessione (account delle app) si dà solo con `ruolo === "admin"`.
* **`POST /api/suite/profilo`** (server a server, header `X-Suite-Token`, senza token `403`), corpo
  `{"login": "<username o email>", "app": "<id del registro>"}`; ricerca come `/api/verifica-password`
  (username, email impostata o `<username>@<SUITE_EMAIL_DOMINIO>`; email di due utenti = nessuno):
  * `200 {ok: true, trovato: true, username, nome, email, ruolo, admin, proprietario, disattivato,
    mustChange, abilitato}` con `admin` = `ruolo === "admin"` e account attivo (mai la regola IP),
    `abilitato` = account attivo e programma fra i suoi (gli admin li hanno tutti);
  * `200 {ok: true, trovato: false}`: nessun utente del portale → account solo del programma;
  * `400` login vuoto o programma sconosciuto. Nessun contatore di tentativi (non c'è password).
  * Funzioni pronte: `cosedil_sso.profilo(login, app_id, timeout=4)` (Python) e
    `profiloPortale(login, app, {timeout})` (Node, `shared/sso/cosedil-sso.js`); non sollevano mai,
    `reachable: false` = portale giù o `COSEDIL_SSO=off`.
* **Cosa fanno i programmi con account propri** (SkyTower, InCampo anche dal telefono, VFP Transfer,
  Analista Dati), a **ogni login o ingresso** — dal portale, con la password del portale **e** con la
  password del programma (3b):
  * chiedono il profilo (`profilo` / `profiloPortale`) per la persona dell'account (email o username);
  * `trovato: false` → account solo del programma: niente da allineare, regole del programma;
  * `disattivato` o `!abilitato` → ingresso rifiutato col motivo ("account del portale disattivato",
    "programma non fra i tuoi nel portale");
  * admin del programma = `admin` del portale, **dato e tolto** (prima solo dato). Per SkyTower:
    `is_org_admin` e i `PROJECT_ADMIN` dati per la regola ADR-57; gli altri ruoli di progetto restano (4a);
  * nome ed email aggiornati dal profilo; il collegamento all'account del portale si tiene con lo
    username (un cambio di email nel portale non crea un secondo account);
  * portale irraggiungibile → login locale permesso, con una riga di log (3b); l'ingresso automatico
    dal portale invece non c'è (manca il portale);
  * **dare o togliere l'admin dentro il programma** (pagine utenti delle app): solo se chi agisce è il
    proprietario (`proprietario` dal suo ingresso, o dal profilo chiesto al momento); portale
    irraggiungibile → rifiutato. Per gli account collegati al portale l'admin lo decide comunque il
    portale al prossimo ingresso.
* **Programmi senza account propri** (Scadenzario, Magazzino, Confronto, OCR, Verifica Requisiti,
  Timbri, Ponte Trimble, Auguri): seguono già il portale a ogni richiesta tramite il gate (cache 30 s).
  `cosedil_sso.verifica_sessione` porta anche `proprietario` e `diretto`, `req.cosedil` (Node) anche
  `proprietario`.
* **VFP Transfer nel registro** (`id: vfp-transfer`, `riservata`, `senzaTessera`): spunta in
  Amministrazione > Utenti e Abilitazioni, spenta per default; niente tessera, avvio o stato dal
  portale (gira sul PC dell'ufficio). `APP_FUORI_PORTALE` resta vuoto.

## 13. OCR comune: OCR Documenti per le altre app (01/12/2026)

Scelta 1a dell'utente: PaddleOCR gira una volta sola, in OCR Documenti, sulla scheda video; Verifica
Requisiti, Ponte Trimble e Scadenzario gli mandano i documenti invece di avere ognuno il suo OCR.

* `POST /api/suite/ocr` su OCR Documenti (`ocr-documenti/server/suite-ocr.ts`), corpo = il file così com'è
  (PDF, PNG o JPEG), header `X-Suite-Token` e `X-Suite-Nome-File`; `?pagine=N` = al massimo le prime N pagine
  (default 30, massimo 200). Scavalca il gate SSO solo questo percorso: entra solo chi ha il token.
* Risposta `{motore, nome, pagine: [{numero, nativa, testo, conf, larghezza, altezza, rotazione, blocchi}]}`:
  pagine col testo dentro il PDF = `nativa: true`, testo dal PDF, nessun blocco; pagine scansionate = blocchi
  `{testo, conf (0-1), x, y, w, h}` in pixel dell'immagine resa a ~300 dpi (lato lungo max 3300 px), già
  raddrizzata della `rotazione`; `conf` della pagina = media dei blocchi pesata sulla lunghezza.
* Errori: 401 token, 400 corpo vuoto, 415 formato, 503 OCR non riuscito (worker assente: il chiamante può
  ripiegare su un altro OCR, es. Tesseract nello Scadenzario).
* Chiamata: `suite_link.chiama('ocr', 'POST', '/api/suite/ocr', {corpoFile: {dati, tipo, nome}, timeout})`
  (Python: `corpo_file=(dati, tipo, nome)`). App `ocr` = `http://127.0.0.1:5179` (avvio di produzione),
  `SUITE_URL_OCR` per lo sviluppo (backend sulla 3007). Salute: `/api/ping`.
* **Accensione su richiesta**: `suite_link.accendi('ocr')` (JS e Python) accende OCR Documenti se è spento,
  lanciando il suo `avvia.vbs` come il portale (senza browser, `PORTALE_APRE_BROWSER=1`, solo variabili di
  sistema e `SUITE_TOKEN`), e aspetta che risponda (default 120 s). Solo le app in `AVVIABILI`. OCR Documenti
  si rispegne da solo 2 minuti dopo l'ultima richiesta (watchdog), salvo `OCR_WATCHDOG=0`.

## 14. Documenti delle commesse: cartella e indirizzo email (07/12/2026)

Scelte dell'utente (07/12, «1a 2b 3a 4a» e «3a 4a»): ogni commessa ha una **cartella dei documenti** sul server della
suite, condivisa in rete per lo scambio interno, e un **indirizzo email** che la alimenta. Chi scrive all'indirizzo,
da fuori o dall'azienda, fa finire gli allegati nella cartella. Gli indirizzi sono dell'azienda: sottodominio
`documenti.cosedilspa.com` con il record MX verso il server della suite, nessuna casella presso un fornitore.

* **Registro** (§3): `email` = indirizzo che riceve (minuscolo, solo nel dominio dei documenti), `cartella` =
  percorso assoluto scelto dall'admin del portale; vuota = `<cartella base>\<codice>`. Il portale propone
  l'indirizzo alla creazione (`email_proposta`: codice in minuscolo, altri caratteri → `-`), l'admin lo può
  cambiare (`normalizza_email_documenti`); indirizzi doppi rifiutati.
* **Funzioni** (stesse regole in `suite_link.py` e `suite_link.js`): `cartella_documenti()` / `cartellaDocumenti()`
  = `SUITE_DOCUMENTI_DIR`, altrimenti `Documenti commesse` nella radice della suite; `dominio_documenti()` =
  `SUITE_DOMINIO_DOCUMENTI`, altrimenti `documenti.cosedilspa.com`; `nome_cartella_commessa(codice)`;
  `email_commessa(c)` e `cartella_commessa(c)` = valori effettivi (scelti o predefiniti);
  `commessa_per_email(indirizzo)` = la commessa **non chiusa** che riceve a quell'indirizzo.
* **Chi fa cosa**: il portale (pagina Commesse, solo admin) salva indirizzo e cartella e crea la cartella; il
  **ricevitore di posta** di VFP Transfer (`ricevitore_posta.py`, porta 25 sul server) accetta solo indirizzi del
  registro di commesse non chiuse, controlla mittente (SPF/DKIM/DMARC calcolati da lui), dimensione, allegati
  pericolosi e antivirus, e salva gli allegati in `<cartella della commessa>\Posta\<data> - <mittente>\` con il
  messaggio originale (`messaggio.eml`); quello che non passa va in quarantena. La pagina Moduli di VFP Transfer
  propone le cartelle delle commesse come origine «cartella» (voce 63). L'installatore crea la cartella base e la
  condivide in rete.
* Le librerie del ricevitore (aiosmtpd, dnspython, pyspf, dkimpy, tutte in puro Python) sono dipendenze di VFP
  Transfer, non della suite: la libreria standard non ha più un server SMTP (tolto in Python 3.12) né DNS e RSA per
  SPF/DKIM, e un protocollo esposto a Internet non si riscrive a mano.

## 15. Programmi online: biglietto d'ingresso e copia degli utenti (18/12/2026)

Decisione dell'utente: «tutto deve partire dal portale e le credenziali devono funzionare ovunque».
I programmi pubblicati su Vercel non raggiungono il portale, che gira in ufficio: il § 2b lì non
funziona. Il verso si capovolge: è il portale che va da loro, e loro accettano solo quello che il
portale ha **firmato**. Codice: `portale/online.js`.

| Id del registro | Programma online | Dove sta il codice |
|---|---|---|
| `confronta` | Confronto Documenti online | `confronto-documenti-web/`: `portale_online.py`, `utenti.applica_elenco_portale` |
| `logbook` | Copilota | `Logbook/server/auth/portale-online.ts` |
| `ddt` | DDT e Magazzino cloud | `ddt-magazzino-cloud/server/sicurezza/portale.ts` |

Gli indirizzi predefiniti stanno in `PREDEFINITI` di `online.js`. Si cambiano o si spengono con
`portale/data/online.json` (`{ "programmi": { "ddt": { "url": "https://..." }, "logbook": false } }`).
`PORTALE_ONLINE=off` spegne tutto.

**Chiave.** Il portale firma con una chiave Ed25519 creata al primo uso in
`portale/data/online-chiave.pem` (fuori da git). I programmi hanno solo la metà pubblica, nella
variabile `PORTALE_CHIAVE_PUBBLICA` (32 byte in base64url): verificano, non firmano. Il valore si legge
all'avvio del portale e da `GET /api/online` (admin). Senza la variabile il programma ignora il portale.
Se il file della chiave si perde o esce: cancellarlo, riavviare il portale, aggiornare la variabile nei
tre progetti Vercel.

**Busta.** `v1.<contenuto JSON in base64url>.<firma in base64url>`; la firma copre `v1.<contenuto>`.
Ogni contenuto ha `tipo`, `aud` (id del programma), `iat` ed `exp` in secondi. Il programma rifiuta la
busta se: firma non valida, `tipo` o `aud` diversi da quelli attesi, `exp` passato, `iat` oltre un
minuto nel futuro. Non dice mai perché.

**Biglietto d'ingresso** (`tipo: "biglietto"`, vale 60 secondi, una volta sola):

* il portale: `GET /api/online/apri/<id>` (serve la sessione, il programma fra i propri, la password
  già scelta) → `302 <programma>/accesso/portale?b=<busta>`;
* contenuto: `jti`, `sub` (username), `nome`, `email`, `admin`, `proprietario`. `admin` è il ruolo di
  `utenti.json`, mai l'elevazione per IP;
* il programma apre la sessione e rimanda a `/`. Il `jti` si accetta una volta sola.

**Copia degli utenti** (`tipo: "utenti"`):

* il portale: `POST <programma>/api/portale/utenti` con `{ "busta": "..." }`, all'avvio, dopo ogni
  `saveUtenti` (password, abilitazioni, disattivazioni) e ogni 15 minuti; a mano con
  `POST /api/online/sincronizza` (admin);
* contenuto: `serie` (millisecondi della firma) e `utenti: [{ username, nome, email, admin,
  proprietario, salt, hash }]`. Dentro solo chi è attivo, ha già scelto la password e ha il programma
  fra i suoi (`utentiPerOnline`, stesse regole di `verificaPasswordApp`). `salt` e `hash` sono quelli di
  `utenti.json`: mai la password;
* il programma risponde `200 { ok, utenti }`, `400` busta non valida, `409` se `serie` non è più alta
  dell'ultima applicata, `503` senza chiave. Chi non è più nell'elenco resta fuori;
* con la copia, la pagina di accesso del programma accetta username (o email) e password del portale,
  anche a portale spento. Un cambio password arriva alla copia successiva: pochi secondi a portale
  acceso.

Cosa fa ogni programma con la persona:

| Programma | Account | Note |
|---|---|---|
| DDT e Magazzino cloud | lo crea al primo ingresso (`creato_da = 'portale'`), admin se lo è nel portale | le commesse le abilita l'amministratore; tolto dall'elenco = account disattivato |
| Confronto Documenti online | utente `portale: true` in `utenti.json` dello store | admin se lo è nel portale (vede tutti i confronti), altrimenti utente normale; il principale delle variabili resta, e se ha lo stesso username del portale la sua password arriva con la copia |
| Copilota | **non ne crea**: serve un account con lo stesso nome utente. Eccezione: il proprietario della suite (`proprietario: true`) entra nell'account del proprietario di Copilota (`LOGBOOK_PROPRIETARIO`, se è uno solo), con qualunque nome | ruolo e permessi di Copilota; un amministratore da un PC non fidato passa comunque dal codice via email |

Le password proprie dei programmi restano valide. Il portale va riavviato perché parta la copia.

## 16. Dati dei gestionali (DMS e Alyante) dal Ponte Trimble (23/12/2026)

Richiesta dell'utente: «proprio come Ponte Trimble prende i dati dal DMS e da CPM, i programmi devono usare
quella connessione per ricevere dati da quei sistemi». Il **Ponte Trimble è l'unica app che si collega a SQL
Server** (database di `TRAVASO_SQL_DATABASE`: oggi `TS_DMS_COPIA`, il DMS di TeamSystem, e `ALYCQ_COPIA`,
Alyante). Credenziali solo nel `.env` del Ponte, cifrate con DPAPI; un utente SQL di sola lettura. Nessun'altra
app tiene un collegamento proprio a quei database: chiede al Ponte.

* **Rotte** `GET /api/suite/gestionali/...` sul Ponte (`ponte-trimble/src/rotte/suite-gestionali.js`, query in
  `src/gestionali.js`), header `X-Suite-Token` obbligatorio (401 senza); `X-Suite-Utente` facoltativo, finisce
  nel log del Ponte. Stanno prima del gate SSO: la regola «il Ponte è solo del proprietario» vale per le pagine,
  non per questo catalogo. Il token **non** apre nient'altro del Ponte.

| Percorso | Dati | Filtri |
|---|---|---|
| `/stato` | gestionali configurati e raggiungibili (senza server né credenziali) | — |
| `/commesse` | commesse di Alyante (`PD68_PROGETTI`), una riga per ditta | `cerca`, `aperte=1`, `max` (≤ 5000) |
| `/commesse/<codice>` | scheda della commessa: `{codice, codice_suite, ditte: [...]}`; 404 se non c'è | — |
| `/commesse/<codice>/documenti` | documenti Alyante della commessa (ordini, DDT, fatture, SAL, contratti) | `tipo` (es. `AEC-FOR-ORD`), `max` |
| `/commesse/<codice>/riepilogo` | gli stessi documenti per tipo: numero, periodo, imponibile, totale | — |
| `/commesse/<codice>/protocollo` | protocollo in entrata e in uscita dal DMS, un file per riga | `direzione=entrata\|uscita`, `max` |
| `/anagrafiche` | clienti e fornitori (`CG16` + `CG44`) con indirizzo, email, PEC, `cliente`/`fornitore` | `piva` oppure `cerca`; `ruolo`, `max` |

* **Codici**: si accettano tutte e due le forme, `131-042-2` (Viewpoint, registro della suite) e `131-042_2`
  (Alyante, DMS). Ogni riga di commessa ha `codice` (com'è in Alyante) e `codice_suite` (col trattino). In Alyante
  ci sono anche codici liberi (`101` = spese generali di sede, `UFFICI ROMA`); il protocollo del DMS si cerca solo
  per codici `nnn-nnn` / `nnn-nnn-n`.
* **Campi**: nomi in minuscolo con `_` (`ragione_sociale`, `partita_iva`, `inizio_lavori`...), date `AAAA-MM-GG`,
  importi come numeri. Liste con `troncato: true` se c'erano più righe di `max`.
* **Errori** `{ errore }`: 400 richiesta sbagliata (codice, partita IVA, filtro), 404 commessa sconosciuta, 502
  database che non risponde o rifiuta, 503 gestionale non configurato nel Ponte.
* **Chiamata**: `suite_link.gestionali('commesse/' + encodeURIComponent(codice) + '/documenti', { parametri,
  utente })` (Python: `suite_link.gestionali(percorso, parametri=..., utente=...)`). Accende il Ponte se è spento
  (`AVVIABILI`, `avvia.vbs` senza browser).
* **Sola lettura**: le app non mandano SQL. Le query sono scritte nel Ponte, i valori passano come parametri, e
  valgono le tre difese del Ponte (`controllaQuery`, transazione sempre annullata, utente `db_datareader`).
* **Chi vede cosa** lo decide l'app che chiede: il Ponte risponde a qualunque app col token, ma documenti e importi
  di Alyante vanno mostrati solo a chi l'app ritiene autorizzato.
* `CG44_TIPOCF`: 0 = cliente, 1 = fornitore, dedotto dai numeri (2.208 contro 13.170) e dai tipi di documento
  `AEC-CLI-*` / `AEC-FOR-*`; da confermare con chi usa Alyante.
* **Chi lo usa** (23/12/2026):
  * **VFP Transfer**, pagina Mezzi (`ponte.py`): ditta per partita IVA (`/anagrafiche?piva=`) e commessa
    (`/commesse/<codice>`, `/commesse`) per compilare la maschera; tolte le sue impostazioni `CPM_*`/`ALYANTE_*`.
    Interruttore `GESTIONALI_PONTE`.
  * **Analista Dati**: tool dell'agente `gestionali_*` (commesse, scheda e riepilogo, documenti, protocollo,
    anagrafiche), solo per gli admin dell'Analista.
  * **OCR Documenti**: commesse aperte (`/commesse?aperte=1`) unite all'Excel RIPARTIZIONE COMMESSE per
    riconoscere il PROGETTO; ogni 30 minuti, senza accendere il Ponte (`OCR_COMMESSE_PONTE`).
  * **Portale**, *Importa dalle app*: completa nome e cliente delle commesse già nel registro, non ne aggiunge;
    non accende il Ponte.

## Regole per tutti

* Niente dipendenze nuove; `suite_link` e basta.
* Nessuna funzione nuova può rompere l'uso dell'app da sola: app vicina spenta =
  messaggio, non errore 500.
* Test per ogni rotta nuova (app vicina finta con monkeypatch/mock).
* README dell'app aggiornato con la sezione «Suite» e le variabili nuove.
* **Link verso un'altra app mostrati nel browser** (09/11/2026): si costruiscono con l'host con cui il browser
  sta usando la suite, `urlPubblico(app, req.headers.host)` / `url_pubblico(app, host=...)`, oppure si passa il
  link già fatto in `conHostRichiesta` / `con_host_richiesta`. Il cookie del portale (`sid`) vale per l'host,
  non per la porta: con il portale aperto come `http://127.0.0.1:8080` un link `http://localhost:5190` non porta
  la sessione e il programma rimanda al login; da un altro PC "localhost" è il PC di chi clicca. Si cambia solo un
  host di loopback. Le voci di `/suite/da-fare` (chiamate da server a server) le riscrive il portale.
