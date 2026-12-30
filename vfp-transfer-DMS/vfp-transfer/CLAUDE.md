<!-- "><(((º> sabusabu <º)))><" -->
# Contesto del progetto

Programma Python che trasferisce documenti da un altro DMS (esportato su disco) a
**Viewpoint For Projects** (VFP, Trimble), tramite le API pubbliche VFP.

- Codice: `vfp_transfer.py` (logica + CLI). Istruzioni utente: `README.md`.
- Impostazioni e credenziali: `.env` (modello `.env.example`), letto da `env_config.py` (parser stdlib,
  variabili Windows con precedenza, migrazione automatica dal vecchio `config.json`). Il token VFP resta
  in `.vfp_token.json` perche' viene riscritto a ogni rinnovo.
- GUI per il personale: `vfp_gui.py` (server stdlib su 127.0.0.1:8770, API JSON; dalla rete solo HTTPS con
  `GUI_BIND`/`GUI_HOSTNAME`/`GUI_TLS_*`, vedi `_network_setup`) + `ui/` (HTML/CSS senza build, design system
  Cosedil; JS in `ui/js/*.js`, script classici caricati in ordine da `index.html` che condividono le variabili
  globali: una funzione chiamata al caricamento deve stare in un file precedente, es. `bindChips` in `base.js`).
  Due aree nello stesso programma: Documenti e Posta (`setArea` in `base.js`, `body[data-area]`). Voci di menu e
  schede della panoramica hanno `data-area` documenti/posta/comune e il CSS nasconde quelle dell'altra area;
  `showView` verso una pagina dell'altra area cambia area da solo. Nuove pagine: mettere sempre `data-area`.
  Area per utente: `auth.AREE`, campo `area` dell'utente (`area_di`, predefinita documenti), riletta in `session()`.
  L'admin vede tutto; l'utente solo la sua area (`setArea` forzata, selettore `data-admin`). Sul server i ruoli di
  rotta `area:documenti` / `area:posta` in `_allowed` (`/api/report`, `/api/mail`); `report_excel.build_report(area=)`
  toglie l'altra area dal report inviato da un utente. In UI `canSeeArea()` evita chiamate che darebbero 403.
  API di posta, protocolli e ricerca in `api_posta.py` (`WATCHER` e `PATHS` impostati da `vfp_gui`).
  `/api/salute` senza sessione solo da 127.0.0.1; `_watchdog` esce con codice 3 se il ciclo posta si blocca.
- Posta automatica: `vfp_mail.py` (Microsoft Graph con client credentials, IMAP, PEC con postacert.eml).
  Il `MailWatcher` gira come thread dentro `vfp_gui.py` e non termina mai; condivide con la GUI il
  `TokenManager` (non interattivo per la posta) e un lock, cosi' trasferimenti manuali e da email non
  scrivono mai insieme su `stato_trasferimento.json`.
- Cassaforte: `cassaforte.py` (DPAPI via ctypes, file `cassaforte.dat`) con utenti e `env_config.VAULT_KEYS`;
  `load_settings` sposta le credenziali dal `.env` alla cassaforte, `save_settings` scrive le due parti.
  Le modifiche a `OTP_KEYS` e agli utenti passano da `auth.require_approval` (codice via email all'admin,
  HTTP 428 gestito da `api()` in `ui/js/base.js`); attivo solo quando `mail_send.send_problems` e' vuoto.
- Attività utenti: `attivita.py` (JSONL con catena di impronte SHA-256, `record()` non solleva mai). Eventi
  scritti in `vfp_gui.py` (login, rifiuti in `_allowed`, `_post_event` per le chiamate semplici) e in `auth.py`
  (codici). Pagina `/api/activity`, export `/api/activity.xlsx`, chiusura sessioni `auth.close_session`.
- Confronto documenti (pagina per tutti, `ui/js/confronto.js`): `confronto.py` avvia come processo figlio l'app
  sorella `confronto-documenti` (suo `.venv`, o `.venv-<NOMEPC>` su una cartella condivisa fra due PC: `python_motore`; `COSEDIL_SSO=off`, 127.0.0.1, porta libera, `CONFRONTO_PASSWORD` casuale,
  Job Object KILL_ON_JOB_CLOSE) e `vfp_gui` fa da proxy su `/api/confronto/...` (`_confronto_get/_post`, multipart
  inoltrato a blocchi prima del limite JSON). Proprietario di ogni confronto in `confronti/registro.json`
  (`puo_vedere`: proprietario o admin, altrimenti 404). Nessuna copia della logica del motore: le sue rotte sono in
  `confronto-documenti/server.py`. Voci di menu per tutti = `data-tutti` (`showView` le lascia aprire all'utente).
- Accesso: `auth.py` (utenti nella cassaforte, PBKDF2, sessioni in memoria con cookie HttpOnly SameSite=Strict,
  blocco dopo 5 errori dallo stesso indirizzo, 20 per nome da qualunque indirizzo: `MAX_FAILURES`, `MAX_FAILURES_TOTAL`). Ruoli `admin` (tutto) e `utente` (Panoramica, Confronta documenti, `/api/report/send`); i permessi
  per rotta sono in `Handler.do_GET`/`do_POST` di `vfp_gui.py`, l'interfaccia nasconde le voci `[data-admin]`.
- Invio email (report Excel all'admin + indirizzo scelto): `mail_send.py`, SMTP con TLS verificato o Graph sendMail.
  `check_recipient(address, s, admin)`: con `REPORT_EMAIL_DOMAINS` vuoto un utente invia solo al dominio di `ADMIN_EMAIL`,
  l'admin ovunque; `*` = qualsiasi indirizzo per tutti (dal 30/12/2026).
- PEC: `pec.py` legge `daticert.xml` (ElementTree, niente DOCTYPE/ENTITY) e verifica `smime.p7s` con crypt32
  (`CryptVerifyDetachedMessageSignature`) sui byte originali della prima parte del multipart/signed
  (`signed_content`). Firma "non valida" = quarantena; ricevute (`RECEIPT_TYPES`) = esito `ricevuta`, restano in casella.
- Protocollo PEC: `protocollo.py` (regole predefinite + `PEC_PROTOCOL_REGEX`, anno aggiunto se manca, correzioni in
  `protocolli_manuali.json`, `check()` mancanti/doppi per anno). Calcolato in lettura (`read_mail_log`, `snapshot`),
  mai salvato nel registro. Il registro `registro_posta.csv` ha colonne nuove in coda (`MAIL_LOG_FIELDS`):
  `_upgrade_log` riscrive i file vecchi. "Riprova adesso": `request_retry` mette in coda, `_do_retries` gira nel
  thread della posta (unico che scrive `stato_posta.json`) e usa `restore()` delle caselle via Message-ID.
- Test: `python -m unittest discover -s tests -t .` (stdlib; `tests/test_api.py` avvia `vfp_gui.Handler` su una porta libera).
- Sicurezza posta in `vfp_mail.py`: `screen()` (dimensione, allegati pericolosi `BLOCKED_EXT`, mittenti autorizzati,
  SPF/DKIM/DMARC) e `scan_folder()` (Windows Defender); esito `bloccata` = spostata in quarantena, nulla caricato.
- Impostazioni da interfaccia validate da `env_config.validate_settings` (niente a capo, URL VFP solo https su
  domini Viewpoint/Trimble); una password mascherata non resta valida se cambia il suo server (`SECRET_BINDINGS`).
  I CSV passano da `vt.csv_cell`/`vt.csv_plain` (anti formule Excel).
- Smistamento AI (solo admin): `ai_smistamento.py` chiede a Claude (via `claude_json.chiedi_json`) i soli nomi dei file
  e l'albero delle cartelle VFP (`VfpClient.list_child_folders`); le risposte fuori dall'albero diventano "Da smistare".
  Endpoint `/api/ai/analyze|status|start` in `vfp_gui.py`.
- Claude: `claude_json.py` (URL fisso, uscita JSON con `output_config.format`, `fallbacks: "default"` sui modelli che
  lo accettano, errori su refusal/max_tokens). MAI `tool_choice` forzato: su claude-opus-5-5 da' 400.
- Moduli autocompilati: `moduli.py` (logica + CLI) + pagina Moduli (`ui/js/moduli.js`, rotte `/api/moduli/...` con
  ruolo `area:documenti` in `vfp_gui`, 01/12/2026): `/api/moduli/carica` legge il file a blocchi prima del limite JSON
  (`_moduli_carica`, temporanea in `MODULI_ARCHIVIO/.caricamenti` sempre cancellata), `/api/moduli/da-posta` accetta solo
  un riferimento `email/nome` ritrovato in `allegati_posta` (mai un percorso), `/api/moduli/file` dà PDF o documento.
  Origini cartella e DMS nella pagina dal 07/12/2026: `MODULI_CARTELLE` (in `SOLO_SVILUPPATORI`, `cartelle_documenti`
  'Nome=percorso;...'), `/api/moduli/cartella` (`documenti_cartella`: piu' recenti prima, `cerca`, `SCANSIONE_MAX`) e
  `/api/moduli/da-cartella` {n, rel} (`file_da_cartella`: niente assoluti/`..`/`:`/nascosti, resolve dentro la radice;
  `file_in_cartella` non entra in symlink/junction); `/api/moduli/dms?cartella=` e `/api/moduli/da-dms` {doc}
  (`dms_figli`/`dms_scarica` con `utente=sess["user"]` ed `email=_email_di(sess)` -> X-Suite-Utente/X-Suite-Email per
  SkyTower, formato e MB controllati prima dello scarico, temporanea in `.caricamenti` cancellata). SkyTower non accetta
  platform admin ne' utenti di altre organizzazioni: sul PC di sviluppo prova con `com.admin@com.example`. In UI `moApriScelta` (un riquadro alla volta), `moCompilaDa`, briciole `mo.dmsPercorso`.
  Test `tests/test_moduli_pagina.py` (anche junction verso fuori e SkyTower finto di `test_estrai_dms`). Definizioni in `moduli/*.json`
  (`valida_modulo`, tipi in `TIPI`), lettura locale (`testo_documento`: pypdf, DOCX via zipfile, TXT) + regole
  (`compila_locale`: regex del campo, etichette `cerca`), poi Claude solo sui campi mancanti secondo `MODULI_AI`
  (no/conferma/auto, in `OTP_KEYS` perche' decide se il contenuto esce verso Anthropic). Ogni valore passa da
  `normalizza` (date ISO, importi Decimal, P.IVA con cifra di controllo). Archivio `moduli_compilati/<id>/`
  (record.json, copia del documento, modulo.pdf); PDF = PDF compilabile del modulo (`pdf` + `pdf_campo`, pypdf)
  oppure `scheda_pdf` generata senza librerie. Origini: `SORGENTI` (caricamento, posta, cartella, dms; cpm e
  alyante `da_collegare`). DMS via `DMS_URL/USER/PASSWORD` e `estrai_dms` (sola lettura).
  Campi con `ambito` documento/fornitore/fisso; `chiave_fornitore` (P.IVA) -> `Anagrafica` in
  `moduli_compilati/fornitori/<chiave>.json`: `_applica_anagrafica` compila i campi del fornitore e NON sovrascrive mai
  il registrato con il letto (avviso "ATTENZIONE", difesa dalle truffe sul cambio IBAN); `Archivio.salva(conferma=True)`
  registra, e cambiare un dato registrato richiede `aggiorna_anagrafica=True` (storico). `sezioni` con testo fisso e
  segnaposto `{id_campo}` (`testo_sezione`, `blocchi_scheda`), es. Art. 1 tracciabilita' (L. 136/2010).
- Posta delle commesse (07/12/2026, CONTRATTI §14 della suite): `ricevitore_posta.py`. `avvia(s)` da `vfp_gui.main`
  solo con `POSTA_DOCUMENTI_ATTIVA` (tutte le `POSTA_DOCUMENTI_*` in `SOLO_SVILUPPATORI`): aiosmtpd `Controller` (bind
  "0.0.0.0" -> hostname "" per aiosmtpd), `Gestore.handle_RCPT` accetta solo `suite_link.commessa_per_email` (dominio
  `dominio_documenti()`), `consenti()` freno per IP, `accoda()` scrive `arrivo/<id>.eml` + `.json` (json per ultimo)
  con `Authentication-Results` calcolata da `autentica()` (pyspf, dkimpy, DMARC con `politica_dmarc` e
  `dominio_organizzativo`; busta e dominio del From ci entrano solo ripuliti da `_per_intestazione`) e gli esiti
  in `meta["autenticazione"]`. `Smistatore.giro()` (thread ogni 15 s):
  `vfp_mail.extract_attachments`/`_filters`, `_controlla` (come `screen` senza mittenti autorizzati, scelta 4a;
  il mittente falsificato si decide con `autenticazione_fallita(meta["autenticazione"])`, non rileggendo il testo
  dell'intestazione, dove c'e' anche la busta scelta dal mittente; `vfp_mail.auth_failed`, usata per le caselle
  IMAP/Graph, legge l'intestazione per campi: `smtp.mailfrom=dmarc=pass@...` non e' un esito),
  `scan_folder` in `lavoro/` (AntivirusUnavailable = resta in coda), consegna in
  `cartella_commessa(c)/Posta/<AAAA-MM-GG HH.MM> - <mittente>/` + `messaggio.eml`, altrimenti `quarantena/<id>/` +
  `motivo.txt` + avviso al portale; `registro.csv` (`csv_cell`). Coda fuori dalla cartella condivisa. Pagina:
  scheda admin «Posta delle commesse» in Moduli (`/api/posta-commesse`); la pagina Moduli propone anche le cartelle
  delle commesse (`moduli.origini_cartella`, chiavi "0".. e "c:<codice>"). Test `tests/test_ricevitore_posta.py`.
- Modelli .doc: `modelli_doc.py` legge il .doc (OLE/FIB/piece table, aree da PlcfBkfProt/PlcfBklProt in
  FibRgFcLcb2003, aree accavallate unite), LibreOffice converte, `trova_aree` ritrova ogni area per contesto+testo
  (solo se univoca), `metti_aree` rimette permStart/permEnd dividendo i run, `proteggi`; rifiuto se testo del corpo
  o aree non identici. Cache `MODELLI_LAVORO/_convertiti/<sha>/`; `modelli_protetti.modello_docx` la usa.
- Mezzi a nolo: `mezzi.py` (logica + CLI) + pagina Mezzi (`ui/js/mezzi.js`, rotte `/api/mezzi/...` admin in
  `vfp_gui`). Maschera = modulo `moduli/mezzi_nolo.json` con in piu' `calcoli`, `contratto.aree` (regole `dopo` =
  fine del testo che precede l'area, confrontato con `prima` di `leggi_aree`; oppure `{{campo}}` nel modello) e `dms`
  (cartella/nome/descrizione + tipi di documento, `automatico` contratto/scheda); `contratto.sostituzioni`
  [da, a] su tutte le aree (`sostituisci`: ___ = buco di qualsiasi lunghezza o `re:`; salta se manca un dato o se
  cambierebbe i paragrafi). Campo `predefinito` usato solo dalla pagina. Testi: `{campo}`, `{campo:lettere}`
  (`in_lettere`, stile contratti Cosedil: cento senza elisione), `[[...]]` facoltativo. Pratiche in
  `MODULI_ARCHIVIO/mezzi/<id>/` (copie dei documenti con SHA-256); ditta nell'`Anagrafica` dei moduli: dato diverso
  dal registrato = errore che inizia con "ANAGRAFICA" finche' non arriva `aggiorna_anagrafica`. Contratto via
  `modelli_protetti.Pratiche` (testi adattati ai paragrafi con `_adatta`). Viewpoint: `prepara_caricamento` scrive
  `manifest.csv` e `api_mezzi_carica` usa `api_start` (stesso lavoro e avanzamento del Trasferimento). Selettore file
  `openBrowser('doc', {onPick})` in `dialoghi.js` (`/api/browse?files=doc`).
  Area utente `mezzi` (`auth.AREE`): rotte mezzi con ruolo `area:mezzi` (Viewpoint `/api/mezzi/carica` solo admin);
  in UI le voci `data-utente` (Mezzi, Flusso posta) si aprono agli utenti della loro area (`showView`). File dal browser:
  `POST /api/mezzi/allega` (corpo = file, letto a blocchi prima del limite JSON, `Pratiche.allega`); `percorso` sul disco
  del server e `aggiorna_anagrafica` solo admin (`api_mezzi_salva`). DMS: `mezzi.ScritturaDms` (client separato, rotte
  ammesse in `AMMESSE`, cartelle solo sotto `DMS_MEZZI_CARTELLA`), `archivia_nel_dms` usa le stesse righe di
  `righe_dms`; esito in `record["dms"]`. Con `DMS_TIPO=skytower` al suo posto `mezzi.ScritturaSkyTower`
  (stessa interfaccia: `POST /suite/commesse/<codice>/documenti` via `suite_cosedil.suite_link.chiama`, commessa da
  `suite_cosedil.codice_commessa(valori.commessa)`, `precedenti` = esiti con sha256 -> "gia' presente");
  `record["dms"]` ha anche `dms: "skytower"`, `commessa`, `url` per voce. `report_excel.build_report`: un'area diversa da documenti/posta non riceve nulla.
  Gestionali (`ponte.py`, 23/12/2026): niente connessione propria, i dati di Alyante arrivano dal Ponte Trimble con
  `suite_cosedil.suite_link.gestionali` (CONTRATTI § 16): `anagrafiche?piva=` -> ragione_sociale/piva/sede/pec...,
  `commesse/<codice>` -> oggetto_appalto (descrizione) e committente (cliente), `commesse` -> suggerimenti. Interruttore
  `GESTIONALI_PONTE` (`collegati` senza chiamate). Errori del Ponte in `errori`, 404 commessa = non trovata. API
  `/api/mezzi/fornitore` (campo `gestionale`), `/api/mezzi/commessa`, `/api/mezzi/commesse`; in `mezzi.js` `mzRiempi`
  compila i vuoti e segnala i diversi. Nei test si sostituisce `ponte.chiedi` (`tests.test_ponte.FintoPonte`);
  `tests/test_api.py` parte con `GESTIONALI_PONTE=false` per non accendere il Ponte vero.
- Modelli Word protetti (trasporti, contratti): `modelli_protetti.py` (logica + CLI) + pagina Modelli Word (`ui/js/modelli.js`, rotte `/api/modelli/...` solo admin in `vfp_gui`; `_modello_dalla_pagina` rifiuta percorsi assoluti e `..`, `_valori_dalla_pagina` controlla testi/sostituzioni, `_pratica_modello` non manda percorsi del server). Record con `modello`, `fonte` (pagina/mezzi), `descrizione`, `stato` bozza/compilata; `pratiche(s)` restituisce un'istanza condivisa per cartella (lock fra richieste e fra pagina Mezzi e Modelli Word). Documento in
  "Limita modifica" sola lettura; le aree gialle sono le eccezioni `<w:permStart w:id>`...`<w:permEnd>`: si cambiano
  solo i `<w:t>` li' dentro (minima differenza, una riga per paragrafo o sostituzioni `[[da, a]]`), poi
  `_testo_fuori` deve risultare identico e le altre parti dello zip restano byte per byte. Originali in
  `MODELLI_SORGENTE` (condivisa, mai scritta), pratiche in `MODELLI_LAVORO/<id>/` (`originale_*` intatto con SHA-256,
  copia compilata rifatta sempre dall'originale, `record.json`). `.doc` rifiutati: LibreOffice perde le aree, Word
  COM non c'e' sul PC: per i .doc c'e' `modelli_doc.py` (sotto). Le due cartelle sono in `env_config.SOLO_SVILUPPATORI`: `api_get_config` non le manda,
  `api_save_config` rifiuta modifiche (si cambiano solo nel `.env`). Controllo mensile: thread `_controllo_modelli`
  in `vfp_gui` (ogni ora guarda `controllo_dovuto`, primo giro del mese), `controlla_modelli` confronta SHA-256 con
  `stato_modelli.json` (prima volta o cartella cambiata = solo fotografia; cartella irraggiungibile = un solo avviso
  "errore" aperto). Avvisi in Panoramica admin (`#ovModelliBanner`, `/api/modelli/avvisi` e `/avvisi/visto`).
- Estrazione dal DMS di origine: `estrai_dms.py` (CLI separata). `LetturaSicura` ammette solo GET e `POST /login`
  (`ScritturaBloccata`), niente redirect, freno richieste/s (raddoppiato su 429), retry su 429/5xx/rete, `DmsSovraccarico`
  dopo N errori di fila, finestra `--orario`. Adattatore `SorgenteSeedDms` (login/logout/cartella/figli/versioni/scarica):
  un altro DMS = un'altra classe con gli stessi metodi. `SorgenteSkyTower` (`--tipo skytower`, `DMS_TIPO=skytower`,
  `moduli._dms` lo sceglie da solo): radice 1 = commesse con codice da `GET /suite/commesse`, cartella = commessa
  (`_id_stabile("commessa:"+code)`, nome `_nome`: codice + progetto senza ripetere il codice), documenti pubblicati = voci (`_id_stabile("documento:"+id)`, una versione),
  byte da `/suite/revisioni/<id>/file` incartati in `_RispostaByte`; errori `SkyTowerErrore(DmsErrore)`.
  `suite_cosedil.py` aggancia `shared/suite/suite_link.py` (token, registro commesse, `codice_commessa()`). Output: `file/<doc>/v<n>/<nome>`, `stato_estrazione.json`
  (SHA-256, ripresa), `report_estrazione.csv`, `manifest.csv` (valori con `csv_cell`; `items_from_manifest` applica `csv_plain`; colonna `sha256`: `Transfer.run`
  scarta i file cambiati dopo l'estrazione). `--verifica --dest` ricalcola gli SHA-256 e toglie dallo stato i file guasti.
  DMS di prova: SeedDMS 6 portabile fuori dal repo (`..\..\seeddms-prova`, porta 8780), dati finti con
  `strumenti_prova/popola_seeddms.py` (solo localhost).
  Dati di esempio in tutte le aree (Storico, registro/cronologia posta con allegati, 5 pratiche Mezzi con contratti
  compilati dai format veri e segni invio/DMS, eventi attivita'):
  `python strumenti_prova/crea_esempi.py` (`--rimuovi` li toglie; marchio `[ESEMPIO]`, utente `esempio`, chiavi stabili).
- Archivio SQL (sola lettura): `sorgente_sql.py` legge una vista SQL Server (colonne canoniche nel docstring) con ODBC
  via ctypes (`OdbcConnection`, niente pyodbc: Python 3.15 non ha la wheel), solo SELECT costruite da `build_query`,
  connessione read-only. File in `specchio_sql/<id>/<rev>/`, data dell'ultimo giro in `stato_sql.json`. Per ora solo
  CLI (`prova`, `trasferisci`): da agganciare alla GUI/servizio con `TRANSFER_LOCK`. Impostazioni `SQL_*` in `env_config`.
- Sempre attivo: `installa_avvio_automatico.ps1` crea un'operazione pianificata (pythonw `--service`,
  all'accesso + controllo ogni 5 minuti con IgnoreNew, riavvio su errore). Log in `logs/vfp_servizio.log`.
- Documentazione API: Swagger https://api-uk.vfp.viewpoint.com/swagger/ui/index
  (spec JSON: https://api-uk.vfp.viewpoint.com/swagger/docs/latest).
- Autenticazione: OAuth2 Authorization Code, authorize su identity-uk.team.viewpoint.com,
  token su api-uk.vfp.viewpoint.com/token, scope `vfp.fullaccess`.
- Flusso: cartelle (`/v5/documentfolders`) -> documento (`/v3/documents`, richiede Name e ParentId
  di una Document Folder) o nuova revisione (`/v4/documents/{id}/revisions`) -> upload
  (`/v1/documents/{id}/files` restituisce un URL S3 temporaneo per una PUT; sopra 100 MB
  `/files/multipart` + `/files/completemultipartupload`).
- Le modifiche a un documento esistente richiedono l'header `If-Match` con l'ETag letto da
  `GET /v2/documents/{id}`.

## Stato

- Logica, GUI e posta provate solo con client VFP e caselle finti (mai contro VFP/Microsoft 365 reali).
- 15/12/2026: `vfp_transfer.py` da riga di comando provato via HTTP contro il Viewpoint finto del Ponte Trimble
  (`ponte-trimble/strumenti-prova/`, `npm run prova-vfp-transfer` da quella cartella: .env di prova con `--env`,
  refresh token finto, niente browser). Cartelle, documenti, secondo giro e revisione da manifest: ok. Trovato e
  corretto `_items` (mancava il contenitore `Documents` della ricerca in cartella). Non provati lì: login dal
  browser, caricamento a pezzi sopra i 100 MB, GUI e posta.
- Da verificare alla prima prova reale: formato delle risposte delle liste (gestito in `_items`),
  dettagli dello scambio token, disponibilita' dello scope `offline_access`.
- Moduli: pagina e API fatte (01/12/2026) sui moduli di esempio; in attesa delle maschere vere dall'utente (basta
  aggiungere i file JSON in `moduli/`). Origini cartella e DMS nella pagina dal 07/12/2026, provate con cartelle
  temporanee e SkyTower finto: da provare con la cartella vera delle scansioni e con SkyTower acceso.
- Mezzi: format veri in `Programmi-pronti-\Contratti\Modelli Word\Mezzi\FORMAT CONTRATTUALI\<commessa>\` (fuori da
  git, = `MODELLI_SORGENTE` nel `.env` di sviluppo), 293 .doc + 8 .docx. Sostituzioni verificate sul nolo a freddo
  101-003 (16 aree su 21 dai dati); nolo a caldo e righe INPS/INAIL a puntini da provare/compilare a mano.
  Alyante via Ponte Trimble (`ponte.py`, 23/12/2026): rotte del Ponte provate dal vivo sui database veri, `ponte.py`
  solo con il Ponte finto; banca/IBAN non ancora fra i dati del Ponte. Come sorgente di documenti per i moduli CPM e
  Alyante restano `da_collegare`.
- Credenziali API (client_id) da richiedere a Trimble/Viewpoint (support@4projects.com).
- DMS di origine: SeedDMS di prova (hash identici all'archivio) oppure **SkyTower** (`DMS_TIPO=skytower`,
  `SorgenteSkyTower`/`ScritturaSkyTower`, 03/11/2026) provato solo con rotte /suite finte nei test: da provare contro
  SkyTower acceso (serve il codice commessa nei progetti, scheda Suite Cosedil).
- Posta -> SkyTower (`MAIL_SKYTOWER`, `vfp_mail.invia_a_skytower`): allegati nella commessa citata nell'oggetto
  (registro `shared/suite/commesse.json`, `suite_cosedil.codice_commessa(..., solo_registro=True)`); esito in
  `history[].skytower` e nel dettaglio del registro; errori -> log + avviso portale, mai eccezione.
- `sorgente_sql.py` provato solo con dati finti e con il driver testo di Windows: in attesa dall'IT di driver ODBC 18,
  server/database, utente di sola lettura e vista. Il driver ODBC 18 richiede l'amministratore (winget annullato, 1602).
  Sul PC c'e' anche TeamSystem Knos (KnosClient + KnosAPI COM 32 bit) come possibile sorgente alternativa.

Commenti e messaggi del programma sono in italiano.
