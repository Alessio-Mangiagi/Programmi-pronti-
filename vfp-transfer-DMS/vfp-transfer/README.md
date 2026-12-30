<!-- "><(((º> sabusabu <º)))><" -->
# Trasferimento documenti verso Viewpoint For Projects (Trimble)

Programma Python che carica documenti in Viewpoint For Projects (VFP) in due modi:

- **trasferimento manuale** dei file esportati da un altro DMS: ricrea le cartelle, crea i documenti con la
  loro revisione e carica i file;
- **posta automatica**: controlla di continuo una o più caselle email (Microsoft 365, IMAP, PEC) e carica
  in VFP gli allegati che arrivano. Resta sempre attivo.

## Prerequisiti

1. **Python 3.11+** e le librerie di `requirements.txt` (`requests`, `pypdf` e quelle del ricevitore di posta):
   ```
   pip install -r requirements.txt
   ```
   Su un PC già installato le librerie non si aggiornano da sole: dopo un cambio delle versioni minime
   (30/12/2026: `requests>=2.33`, `pypdf>=7.2`, `dnspython>=2.9.2`, per falle note nelle precedenti) va lanciato
   `python -m pip install -U -r requirements.txt` e riavviato il programma.
2. **Accesso alle API VFP**: chiedere a Trimble/Viewpoint (support@4projects.com o il proprio referente)
   la registrazione di un'applicazione OAuth2 con:
   - `client_id` (ed eventualmente `client_secret`);
   - redirect URI `http://localhost:8765/callback` (o quello indicato in `VFP_REDIRECT_URI`);
   - scope `vfp.fullaccess offline_access` (`offline_access` è indispensabile per la posta automatica:
     senza, l'accesso scade dopo un'ora e va rifatto a mano).
3. L'utente con cui si fa il login deve avere i permessi di scrittura sul progetto o cartella di destinazione.
4. Per la posta, a seconda della casella:
   - **Microsoft 365 / Outlook**: un'app registrata in Azure (Entra ID) con permesso *applicativo*
     `Mail.ReadWrite` e consenso dell'amministratore (servono tenant ID, client ID, client secret).
     IMAP con password non funziona su Microsoft 365 perché Microsoft lo ha disattivato;
   - **IMAP** (Aruba, Gmail con password per app, ...): server, utente, password;
   - **PEC**: server IMAP della PEC, utente, password.

## Impostazioni e credenziali: `.env` e cassaforte cifrata

Le impostazioni stanno nel file **`.env`** accanto al programma; si compilano dall'interfaccia (scheda
*Impostazioni*) oppure copiando `.env.example` in `.env`, dove ogni voce è spiegata.

**Utenti, password, chiavi e ID delle API** non stanno mai in chiaro: sono nella **cassaforte cifrata**
`cassaforte.dat` (Windows DPAPI, legata all'utente Windows che esegue il programma: copiata su un altro PC o
aperta da un altro utente non si legge). Anche il token di accesso a Viewpoint (`.vfp_token.json`) è cifrato.
Se una credenziale viene scritta nel `.env` (anche a mano), alla prima lettura il programma la sposta nella
cassaforte e la cancella dal file. Entrambi i file sono esclusi da git.

**Codice di autorizzazione via email.** Ogni modifica a utenti, password, credenziali e impostazioni di sicurezza
(indirizzi dei server, mittenti autorizzati, antivirus, invio email...) richiede un codice monouso che il programma
invia **solo all'email dell'amministratore** (`ADMIN_EMAIL`): vale 10 minuti, solo per quella modifica, con 5
tentativi. Finché l'invio email non è configurato la protezione non è attiva (serve per la prima configurazione) e
le Impostazioni lo segnalano in rosso.

- Da terminale: `python cassaforte.py elenco` (voci salvate, mai i valori), `python cassaforte.py imposta CHIAVE`.
  Se l'invio email non funziona, i comandi accettano `--emergenza`: la modifica avviene senza codice e resta
  registrata in `logs/vfp_servizio.log`.
- **Attenzione:** se la password di Windows dell'utente che esegue il programma viene *reimpostata* da un
  amministratore (non cambiata dall'utente stesso), Windows perde le chiavi e la cassaforte non si apre più:
  vanno reinseriti utenti e credenziali.
- Una variabile d'ambiente di Windows con lo stesso nome (es. `VFP_CLIENT_SECRET`) ha la precedenza.
- Il vecchio `config.json`, se presente, viene convertito automaticamente al primo avvio.

## Accesso e utenti

L'interfaccia chiede **nome utente e password**. Vale anche la **password del Portale Suite Cosedil**
(una password per tutti i programmi): scrivendo il nome utente di qui, oppure lo username o l'email del
portale, con la password del portale si entra nell'utente di VFP Transfer che ha **lo stesso nome dello
username del portale o la stessa email**. Gli utenti sono quelli di qui (creati con il codice inviato
all'amministratore, o dal portale: vedi sotto). La password di VFP Transfer resta valida; col portale spento vale solo quella. Codice
in `auth._utente_dal_portale`.

**Un solo login (09/11/2026).** Aprendo la pagina (`/`, o `/login.html` dopo una sessione scaduta) con la
sessione del portale nel browser (cookie `sid`, stesso host) si entra senza scrivere nulla:
`auth.ingresso_dal_portale` chiede al portale chi è (solo `sid` va al portale, `/api/verify?app=vfp-transfer`) e
apre la sessione dell'utente collegato (stesso nome o stessa email). Un **amministratore del portale** (ruolo
admin in utenti.json; non basta l'admin da regola IP) è amministratore anche qui: l'utente "utente" viene
promosso, e se manca viene creato admin con una password casuale (unica eccezione alla creazione col codice
all'amministratore, decisa dall'utente: "le mie credenziali valgono come admin ovunque"). Creazione e promozione
finiscono nel registro attività (Sicurezza). Dopo **Esci** (`/login.html?uscito=1`) non si rientra da soli.

**Profilo del portale valido anche qui (11/11/2026, decisione dell'utente "2b 3b 4a" e "gli admin li creo e li
cancello solo io").** VFP Transfer è un programma con spunta nel portale (`vfp-transfer`, riservato: spento di
serie). A ogni login e a ogni ingresso dal portale `auth.profilo_portale` chiede il profilo con
`POST <portale>/api/suite/profilo` (token della suite, corpo `{login, app: "vfp-transfer"}`; contratto in
`shared/suite/CONTRATTI.md`):

- **ingresso dal portale** (`auth.ingresso_dal_portale`): chi è abilitato e non ha un utente qui lo riceve
  (ruolo utente, area predefinita, `origine: "portale"`, `portale: <username>`); per gli utenti collegati
  (campo `portale`, poi stesso nome, poi stessa email) l'amministratore lo decide il portale, **dato e tolto**,
  e nome ed email si aggiornano (`auth._allinea_account`). Non abilitato o disattivato: niente ingresso;
- **login con la password di qui** (scelta 3b: restano valide): se il portale conosce l'utente, disattivato o non
  abilitato → rifiutato con il motivo (non conta come password sbagliata); l'amministratore si può solo
  **togliere**, mai dare (la password di qui non prova chi è la persona nel portale); un utente collegato a un
  account del portale eliminato resta fuori. Portale spento → si entra, con "Accesso senza verifica del Portale"
  nel registro e in `logs/vfp_servizio.log`. Le sessioni già aperte non si ricontrollano (scelta 2b);
- quando il portale **promuove** un utente nato qui, la sua password di qui viene sostituita con una casuale (chi
  l'aveva creato la conosceva); si entra dal portale o con la password del portale;
- **amministratori solo dal proprietario della suite** (`auth.controlla_modifica_utente`, chiamata da
  `vfp_gui.api_users_save` prima del codice via email): creare un amministratore, dare o togliere il ruolo,
  eliminare un amministratore o cambiargli password/email/area richiede che chi agisce sia il proprietario
  (`"proprietario": true` nel portale, chiesto in quel momento) con una sessione aperta dal portale o con la
  password del portale (campo `portale` della sessione). Portale spento → rifiutato. Il ruolo degli utenti
  collegati non si cambia qui. La pagina Utenti mostra «dal Portale» e spegne i comandi non permessi
  (`/api/users` → `proprietario`, `dal_portale`). I comandi da terminale (`python auth.py aggiungi … --ruolo
  admin`) restano legati al codice inviato all'email dell'amministratore.
- Portale di una versione senza `/api/suite/profilo` (404): ingresso come prima dell'11/11 (utente nuovo solo
  all'amministratore del portale), login con la password di qui permesso con traccia.

Test: `tests/test_ingresso_portale.py`, `tests/test_auth_portale.py`, `tests/test_amministratori.py` (portale
finto; `tests/__init__.py` punta `COSEDIL_PORTAL` a una porta dove non risponde nessuno, così i test non toccano
mai il portale vero).

Due ruoli:

| Ruolo | Cosa vede e fa |
|---|---|
| **Amministratore** | Tutto, nelle tre aree (Documenti, Posta e Mezzi): impostazioni, trasferimenti, posta, mezzi, storico, download dei report, gestione utenti |
| **Utente** | La Panoramica **della sua area** (per l'area Mezzi la pagina Mezzi), la richiesta del report (indica l'indirizzo email e il report Excel arriva lì e, in copia, all'amministratore: non viene scaricato) e **Confronta documenti** |

**Aree.** Il programma ha tre aree: **Documenti** (trasferimento, smistamento, storico, moduli), **Posta** (flusso
posta, caselle email) e **Mezzi** (mezzi a nolo: scheda, contratto, documentazione). L'amministratore passa dall'una all'altra con il selettore in alto a sinistra. Ogni utente
normale ha **una sola area**, scelta dall'amministratore (*Impostazioni > Utenti*, colonna *Area*): vede solo quella,
senza selettore, e il programma gli rifiuta i dati delle altre aree anche se li chiede direttamente. Anche il report
che riceve via email contiene solo la sua area: per l'area Mezzi le pratiche dei mezzi (il riquadro *Invia il report
via email* sta in fondo alla pagina Mezzi). Gli utenti creati prima delle aree hanno l'area Documenti. Nel modulo
*Nuovo utente* si sceglie fra le tre aree.

- Gli utenti stanno nella cassaforte cifrata, con la password ridotta a impronta irreversibile (PBKDF2).
  Creare, eliminare un utente o cambiarne password o ruolo richiede il codice inviato all'amministratore.
- Primo amministratore, da terminale nella cartella del programma (la password viene chiesta senza mostrarla):
  ```
  python auth.py aggiungi nome.cognome --ruolo admin
  ```
  Un utente normale con la sua area: `python auth.py aggiungi nome.cognome --area posta` (oppure `documenti`, `mezzi`).
  Altri comandi: `python auth.py password NOME`, `python auth.py elimina NOME`, `python auth.py elenco`.
  Gli altri utenti si creano anche dall'interfaccia (*Impostazioni > Utenti*).
- Dopo 5 password sbagliate l'accesso a quell'utente è bloccato per 15 minuti **dal PC che ha sbagliato**
  (blocco per nome utente e indirizzo: chi sbaglia la password di un collega non lo chiude fuori); dopo 20
  password sbagliate sullo stesso utente da qualunque PC il blocco vale per tutti
  (`MAX_FAILURES` e `MAX_FAILURES_TOTAL` in `auth.py`). La sessione scade dopo un'ora di inattività
  e comunque dopo 12 ore; cambiando password o ruolo l'utente deve rientrare.
- Accessi, modifiche alle impostazioni (solo i nomi dei campi, mai i valori), utenti e invii dei report
  vengono scritti in `logs/vfp_servizio.log`.
- Per inviare i report compilare *Impostazioni > Invio del report via email* (email dell'amministratore,
  server SMTP oppure Microsoft 365) e provare con *Invia email di prova*. Destinatari (`REPORT_EMAIL_DOMAINS`):
  un elenco di domini vale per tutti; vuoto = un utente invia solo al dominio di `ADMIN_EMAIL`, l'amministratore
  a qualsiasi indirizzo; `*` = qualsiasi indirizzo per tutti (sconsigliato: il report contiene dati interni).

## Interfaccia grafica (per il personale)

Doppio clic su **`avvia_interfaccia.bat`**: si apre il browser su `http://127.0.0.1:8770`
(in alternativa `python vfp_gui.py`). Di serie l'interfaccia funziona solo sul PC locale (vedi
*Accesso dagli altri PC* per aprirla dalla rete, solo in HTTPS).

1. **Impostazioni** (una volta sola): credenziali, destinazione (progetto o cartella e relativo ID),
   revisione predefinita, comportamento se il documento esiste, posta e caselle email (con *Prova connessione*).
   Da qui si fa anche l'**accesso a Viewpoint**.
2. **Trasferimento**: si sceglie la cartella esportata (pulsante *Sfoglia*) ed eventualmente il CSV,
   si preme *Analizza file* e si controlla l'anteprima. *Esegui prova* simula tutto senza scrivere in VFP;
   *Avvia trasferimento* carica davvero, con avanzamento ed esito per file.
3. **Panoramica** e **Flusso posta**: situazione del giorno e bacheca delle email (in attesa, in caricamento,
   trasferite, da verificare). **Caselle email**: stato del controllo automatico.
4. **Storico**: il contenuto di `report_trasferimento.csv`, filtrabile e scaricabile in CSV o Excel.
5. In cima alle **Impostazioni**, *Caselle collegate e posta ricevuta*: per ogni casella i conteggi e l'elenco
   delle email arrivate (da chi, oggetto, allegati, esito, tentativi), con filtri per casella, periodo e ricerca,
   e il pulsante **Scarica report Excel**. Un clic su una riga apre il dettaglio dell'email.
6. **Annulla / ripeti** (frecce in alto a destra, oppure `Ctrl+Z` / `Ctrl+Y`): tornano indietro o avanti tra le
   modifiche fatte ai campi delle Impostazioni e della sorgente del Trasferimento, portando al campo e
   evidenziandolo. Le modifiche annullate vanno poi salvate come sempre. Dentro un campo di testo `Ctrl+Z` resta
   l'annulla del browser, lettera per lettera.
   Il pulsante **?** accanto alle frecce (o il tasto `?`) mostra tutte le scorciatoie da tastiera.
   Nelle Impostazioni un indice in alto porta ai settori, i campi modificati e non ancora salvati sono segnati in
   giallo, i campi sbagliati (email, server, porte, indirizzi) vengono segnalati mentre si scrive e le parole
   tecniche hanno una spiegazione al passaggio del mouse sulla "i".
7. **Ricerca unica** (in alto nella barra laterale, oppure `Ctrl+K`): cerca in tutte le email ricevute (mittente,
   oggetto, protocollo, allegati, identificativo PEC) e in tutti i documenti trasferiti (nome, cartella, ID).
8. **Dettaglio di un'email** (clic su una scheda del Flusso posta o su una riga): dati della busta PEC e della
   firma, **anteprima e download degli allegati** salvati, link ai **documenti creati in Viewpoint**
   (con `VFP_DOC_URL`), correzione a mano del protocollo e, per le email in errore, **Riprova adesso**: l'email
   viene rimessa dalla cartella degli errori in quella controllata e ricaricata subito.

## Confronta documenti (tutti gli utenti)

Voce **Confronta documenti** nel menu di sinistra, sotto *Strumenti*: la vedono tutti gli utenti, di qualsiasi
area. Mette a confronto due versioni di un documento (PDF, scansioni con OCR, immagini, Word `.docx`, testo) e
mostra pagina per pagina le righe tolte, aggiunte e cambiate, con le parole modificate evidenziate e in cima il
riepilogo dei **numeri e date cambiati**.

- **Scelta dei file**: trascinandoli nei riquadri A (originale) e B (da controllare), oppure aprendo una cartella
  del PC e usando i pulsanti A/B accanto a ogni file. Dalla cartella si possono avviare **più confronti insieme**:
  *Abbina le versioni* (computo_rev1 / computo_rev2…) o *Confronta con un'altra cartella* (file con nome uguale o
  simile).
- **Impostazioni**: confronto tollerante per le scansioni, intestazioni ripetute ignorate, motore OCR,
  risoluzione, lingua, righe da ignorare; si salvano come **profili** con un nome (nel browser).
- **Risultato**: navigazione tra le differenze (pulsanti o tasti `N` / `P`), filtro *Solo numeri e date*,
  **anteprima** delle pagine affiancate o sovrapposte con le zone diverse riquadrate, vista OCR, zoom.
  Ogni differenza si segna come *vista*, *accettata* o *da chiarire*, con una nota.
- **Report** in PDF e Word, **elenco Excel** delle differenze con la revisione.
- **I miei confronti**: restano 30 giorni. Ogni utente vede solo i suoi, l'amministratore tutti (con il nome
  di chi li ha fatti). Avvio, eliminazione e report scaricati finiscono nel registro attività (categoria Confronti).

Il motore è l'app **confronto-documenti** (cartella accanto a `vfp-transfer-DMS`), con il suo `.venv`: il programma
la avvia da solo, nascosta, solo su `127.0.0.1` e con una password casuale, e la chiude quando si chiude. I file
caricati restano solo il tempo del confronto; risultati e anteprime stanno in `confronti\` (esclusa da git).
Se il motore manca o non parte la pagina lo dice (dettagli in `logs\confronto_motore.log`). Percorsi diversi:
`CONFRONTO_DIR` e `CONFRONTO_PYTHON` nel `.env` (solo sviluppatori, non dall'interfaccia). Per leggere le
scansioni serve Tesseract installato, come per l'app da sola.

## Attività utenti (solo amministratori)

Pagina **Attività utenti**:

- **Sessioni attive**: chi è collegato in questo momento, da quando e ultima richiesta; pulsante *Disconnetti*
  per chiudere subito la sessione di un altro utente.
- **Utenti**: ruolo, ultimo accesso e ultima attività di ciascuno.
- **Contatori**: collegati ora, accessi di oggi, tentativi respinti nelle ultime 24 ore (password sbagliate e
  funzioni riservate tentate da chi non è amministratore), modifiche di oggi.
- **Registro**: accessi, uscite, modifiche a impostazioni e utenti (solo i nomi dei campi, mai i valori),
  codici di autorizzazione, trasferimenti, smistamento AI, report inviati o scaricati, tentativi negati.
  Filtri per categoria, periodo, utente, esito e testo; **Scarica Excel**.

Il registro è in `registro_attivita.jsonl` (escluso da git). Ogni riga contiene l'impronta della precedente:
se qualcuno modifica o toglie righe in mezzo al file, la pagina mostra un avviso rosso. Le ultime righe tolte in
fondo al file non sono rilevabili. Il personale va informato che l'uso del programma viene registrato.

## Smistamento automatico con Claude (solo amministratori)

Pagina **Smistamento AI**: si sceglie la cartella del DMS (export o cartella condivisa), si preme *Proponi le
cartelle* e Claude, leggendo il nome di ogni file e il suo percorso di origine, propone la cartella di Viewpoint
in cui archiviarlo, con un grado di sicurezza e il motivo.

- Claude sceglie solo tra le cartelle **già esistenti** sotto la destinazione VFP (lette all'avvio dell'analisi),
  oppure "Da smistare". Qualsiasi altra risposta viene scartata: un nome di file scritto apposta non può far
  creare cartelle o spostare documenti altrove.
- Le proposte si rivedono in tabella (filtri *Da controllare* e *Da smistare*), si corregge la cartella dove serve,
  si tolgono i file da escludere, poi *Esegui prova* o *Trasferisci selezionati* (stesso avanzamento e ripresa del
  trasferimento normale).
- Ad Anthropic vengono inviati **solo nomi di file, percorsi e nomi delle cartelle VFP**, mai il contenuto.
- Serve la chiave API di Anthropic (*Impostazioni > Smistamento con Claude*, `ANTHROPIC_API_KEY`); modello in
  `CLAUDE_MODEL`. Fino a 2.000 file per analisi, 80 per richiesta.

## Mezzi a nolo (solo amministratori)

Pagina **Mezzi**: una maschera sola per il mezzo, la ditta proprietaria e il contratto di nolo (a freddo o a caldo).
I dati si scrivono una volta e servono a due cose:

1. **Contratto**: i format stanno nella cartella dei modelli (`MODELLI_SORGENTE`, una sottocartella per commessa).
   Scritti commessa (es. `101-003 SEDE ACIREALE`) e tipo di nolo, il format giusto si sceglie da solo. *Prepara* mostra
   ogni area gialla con i dati al posto dei `____` (importi anche in lettere, es. "millecinquanta/00"); si corregge dove
   serve, si toglie la spunta alle aree da lasciare com'erano e *Compila contratto*. Si scrive solo nelle aree gialle:
   fuori il testo resta identico (controllo automatico). L'originale non si tocca: si scarica la copia compilata.
2. **Documentazione nel DMS aziendale**: libretto, polizza RCT (con scadenza), dichiarazione CE, manuale, verifiche
   periodiche... si scelgono dal proprio computer con *Scegli il file* (l'amministratore anche *Dal server*) e vengono
   copiati nella pratica. *Archivia nel DMS* li mette, insieme al contratto compilato e a una scheda PDF del mezzo, nel
   DMS (`DMS_URL`, `DMS_USER`, `DMS_PASSWORD`) nella cartella `Mezzi / <commessa> / <mezzo - matricola>` sotto la
   cartella `DMS_MEZZI_CARTELLA`, con nome e descrizione presi dai dati e la scadenza (es. polizza) segnata nel DMS.
   Un documento gia' presente diventa una nuova versione; se il file e' uguale non si carica di nuovo. E' l'unica
   scrittura nel DMS: permessa solo per creare cartelle e caricare documenti, solo sotto quella cartella (l'utente del
   DMS dovrebbe poter scrivere solo li'). L'amministratore puo' anche caricare in Viewpoint (*Prova Viewpoint*).

Chi usa la pagina: l'amministratore e gli utenti con area **Mezzi** (vedono solo questa pagina). Un utente non
amministratore non puo' prendere file dal disco del PC del programma ne' confermare il cambio di dati gia' registrati
di una ditta (es. IBAN): lo fa l'amministratore.

I dati della ditta si ritrovano dalla partita IVA (stessa anagrafica fornitori dei moduli). Se si scrive un dato
diverso da quello registrato, ad esempio un altro IBAN, il programma si ferma e chiede una conferma esplicita:
va data solo dopo una verifica diretta con la ditta. Il cambio viene salvato nello storico.

**Format .doc (Word 97-2003).** Senza Word sul PC li converte LibreOffice, che pero' perde le aree gialle: il
programma (`modelli_doc.py`) le legge dal `.doc`, le rimette nel `.docx` con la protezione in sola lettura e controlla
che testo del contratto e testo di ogni area siano identici all'originale. Se qualcosa non torna il format viene
rifiutato con il motivo. La conversione si fa la prima volta che un format si usa (qualche secondo) e si rifa' solo se
il `.doc` cambia. Serve LibreOffice installato. Per provarli tutti: `python modelli_doc.py prova`.

Campi, documenti previsti e regole del contratto sono in `moduli/mezzi_nolo.json` (`contratto.sostituzioni`: testo
o espressione regolare da cercare nelle aree gialle e testo con i dati). Una sostituzione scatta solo se i dati che
usa sono compilati; altrimenti il buco resta. Per vedere cosa propone su un format:

```
python mezzi.py aree --modello "Mezzi\FORMAT CONTRATTUALIA-003 SEDE ACIREALE\Format Contratto nolo a freddo 2025 SEDE ACIREALE.doc"
```

## Modelli Word protetti (solo amministratori)

Pagina **Modelli Word** (menu *Strumenti*): compila i modelli Word protetti della cartella condivisa (contratti di
trasporto, ordini, format) **solo nelle aree gialle**, le eccezioni di "Limita modifica". Guida: capitolo 9
(`../docs/guida/09-modelli-word.md`).

- **Elenco dei modelli** di `MODELLI_SORGENTE` (anche nelle sottocartelle). I `.doc` si usano se c'e' LibreOffice
  (conversione con `modelli_doc.py`, sopra), altrimenti vanno salvati in `.docx`.
- **Nuova pratica** da un modello, con una nota per ritrovarla: copia intatta dell'originale (SHA-256 nel record) e
  copia compilata in `MODELLI_LAVORO/<id>/`. La cartella condivisa non si scrive mai.
- **Compilazione**: per ogni area con la spunta, una riga per paragrafo oppure sostituzioni "da → a" (per cambiare
  solo un pezzo di un'area lunga). La copia si rifa' sempre dall'originale; fuori dalle aree il testo deve restare
  identico, altrimenti la compilazione si ferma con il motivo. *Ripristina il testo del modello* riporta un'area
  com'era.
- **Scarica Word** (`GET /api/modelli/pratica.docx?id=`), **Pratiche** (anche i contratti fatti dalla pagina Mezzi,
  fonte `mezzi`), **Controlla i modelli** (il controllo mensile delle impronte, subito).

Rotte (tutte solo amministratore, come gli avvisi sui modelli): `GET /api/modelli`, `GET /api/modelli/aree?rel=`,
`GET /api/modelli/pratica?id=`, `GET /api/modelli/pratica.docx?id=`, `POST /api/modelli/pratica` (`rel`,
`descrizione`), `POST /api/modelli/compila` (`id`, `valori` = `{id area: testo}` oppure `{id area: [[da, a], ...]}`,
`descrizione`), `POST /api/modelli/controlla`. Il modello si sceglie solo per percorso relativo alla cartella
condivisa (niente percorsi assoluti né `..`); le risposte non contengono percorsi del server. Le due cartelle si
impostano solo nel `.env`. Ogni pratica creata, compilata o scaricata va nel registro attivita'.
Riga di comando: `python modelli_protetti.py elenco | aree --file ... | compila --file ... --valori valori.json | controlla`.

## Posta automatica

Con `MAIL_ENABLED=true` il programma controlla le caselle attive (`MAIL_SOURCES`) ogni `MAIL_POLL_SECONDS` secondi.
Per ogni email con allegati:

1. salva gli allegati in `posta_in_arrivo/` (copia locale);
2. li carica in VFP nella cartella `MAIL_VFP_FOLDER` (sotto la destinazione), con nome
   `AAAA-MM-GG HHMM nomefile` (data di arrivo, disattivabile con `MAIL_DATE_PREFIX=false`) e descrizione
   "Email da mittente: oggetto";
3. sposta l'email nella cartella `MAIL_DONE_FOLDER` ("Trasferite a VFP"), creata se non esiste.

Se un caricamento fallisce l'email resta dov'è e viene ritentata al giro successivo, ricaricando solo i file
mancanti; dopo `MAIL_MAX_ATTEMPTS` tentativi viene spostata in `MAIL_ERROR_FOLDER` ("Errori VFP").
Con `MAIL_SKYTOWER=true` (Impostazioni › Posta, "Archivia gli allegati anche su SkyTower") gli allegati delle
email il cui **oggetto contiene un codice commessa** del registro della suite (`shared/suite/commesse.json`, anche
dentro "101-003 SEDE ACIREALE") diventano anche documenti WIP della commessa su **SkyTower**, cartella «Suite
Cosedil», con mittente, oggetto e Message-ID negli attributi. L'esito compare nel dettaglio dell'email e nel
registro ("SkyTower 101-003: 2 documenti"); un errore di SkyTower non ferma il caricamento in VFP e lascia un
avviso nel portale.
Per la PEC i documenti vengono presi dalla busta `postacert.eml` (vedi *PEC: busta, firma, ricevute e
protocollo*). Le email senza allegati utili (o con sole immagini della firma) restano nella casella e non
vengono più riesaminate. Consigliata una casella dedicata (es. documenti@...): vengono elaborate tutte le
email con allegati presenti nella cartella letta.

### Controlli di sicurezza sulla posta

Prima di caricare qualunque cosa ogni email viene controllata. Se non supera i controlli **nessun file entra in
VFP**: l'email viene spostata nella cartella `MAIL_QUARANTINE_FOLDER` ("Bloccate VFP") della casella, compare come
*Bloccata* con il motivo, e va controllata a mano. Motivi di blocco:

- mittente non presente in `MAIL_ALLOWED_SENDERS` (indirizzi o domini). Con la posta attiva l'elenco è **obbligatorio**
  (revisione di sicurezza del 03/11/2026): vuoto, il controllo posta non parte e l'interfaccia non salva;
- mittente segnato come falsificato dal server di posta (SPF/DKIM/DMARC, `MAIL_REQUIRE_AUTH`); per la PEC
  l'identità è garantita dal gestore e il mittente considerato è quello dentro la busta;
- allegato pericoloso: eseguibili, script, pagine web, documenti con macro (sempre, qualunque cosa dica
  `MAIL_ALLOWED_EXT`); gli allegati con estensioni non in elenco vengono invece solo scartati;
- email più grande di `MAIL_MAX_MB` (non viene nemmeno scaricata);
- minaccia trovata da **Windows Defender** (`MAIL_ANTIVIRUS`); la copia locale viene cancellata. Se Defender non
  è disponibile l'email resta in casella e la casella segnala l'errore: con un altro antivirus disattivare
  `MAIL_ANTIVIRUS` solo se quell'antivirus controlla la cartella `posta_in_arrivo`.

Le connessioni IMAP, SMTP e HTTPS verificano sempre il certificato del server.

Se l'accesso a Viewpoint scade (refresh token revocato), le email restano in attesa e l'interfaccia lo segnala:
basta premere *Accedi a Viewpoint* e la posta riparte da sola.

### PEC: busta, firma, ricevute e protocollo

Per ogni PEC il programma legge `daticert.xml` (tipo, gestore, data certificata, identificativo, destinatari) e
verifica la **firma del gestore** (`smime.p7s`) con le funzioni crittografiche di Windows: *valida* = la busta è
integra; *NON valida* = la busta è stata modificata, e l'email finisce in quarantena senza caricare nulla. La
verifica non controlla che il gestore sia nell'elenco AgID. Tipo, firma e identificativo finiscono nel registro e
nel report Excel.

Le **ricevute** (accettazione, avvenuta consegna, mancata consegna...) non contengono documenti: restano nella
casella e vengono registrate come *Ricevuta PEC* con destinatario e data, per il tracciamento.

Il **numero di protocollo** si legge dall'oggetto (`protocollo.py`): "Prot. n. 0012345/2026", la numerazione
annuale da 001 in testa all'oggetto ("001 - ...", anche oltre 999), "PG/2026/123", "REGISTRO UFFICIALE(U).123" e
altri formati comuni. Se il numero non contiene l'anno si aggiunge quello di arrivo (001/2026). Il protocollo:

- compare in tutte le pagine, è cercabile ed è nella descrizione del documento in Viewpoint ("Prot. 001/2026 - Email da ...");
- si può **correggere a mano** dal dettaglio dell'email (salvato in `protocolli_manuali.json`, registrato nelle attività);
- si può adattare con una **regola personalizzata** (`PEC_PROTOCOL_REGEX`), da provare in Impostazioni ›
  *Protocollo PEC* prima di salvarla: la prova mostra come cambierebbero le ultime PEC;
- è **controllato**: in Panoramica, per ogni anno, numeri mancanti e doppi. Se i numeri non formano una
  sequenza (protocolli di enti diversi) il controllo dei mancanti non si applica;
- è esportabile nel **registro dei protocolli** in Excel (`/api/protocolli.xlsx?anno=2026`), con il foglio del controllo.

## Sempre attivo: avvio automatico con Windows

Eseguire **`installa_avvio_automatico.ps1`** (tasto destro > *Esegui con PowerShell*). Crea l'operazione
pianificata "Cosedil - Trasferimento VFP" che:

- avvia il programma all'accesso a Windows, senza finestre (`pythonw vfp_gui.py --service`);
- ogni 5 minuti controlla che sia in esecuzione e, se si è chiuso, lo riavvia;
- se termina per un errore lo riavvia dopo un minuto.

Dentro il programma ogni errore (rete, casella, VFP) viene registrato e si riprova al giro successivo: il
controllo della posta non si ferma. Registro: `logs/vfp_servizio.log` (5 file da 5 MB a rotazione).
Il PC non deve andare in sospensione. Per togliere l'avvio automatico: `rimuovi_avvio_automatico.ps1`.

**Controllo dello stato**: `http://127.0.0.1:8770/api/salute` (solo da questo PC, senza accesso) risponde 200 se
tutto gira e 503 con l'elenco dei problemi (controllo posta fermo o bloccato, accesso a Viewpoint da rifare,
impostazioni incomplete): utile per un monitoraggio esterno. Lo stesso stato è in Impostazioni › *Stato del
programma*. Una **sorveglianza interna** chiude il programma se il controllo della posta si blocca per più di
30 minuti (mai durante un caricamento): l'operazione pianificata lo riavvia dopo un minuto.

### Accesso dagli altri PC

Di serie il server ascolta solo su `127.0.0.1`. Per aprirlo alla rete dell'ufficio (Impostazioni › *Accesso dalla
rete*, protetto dal codice all'amministratore): `GUI_BIND=0.0.0.0`, `GUI_HOSTNAME` (nome con cui gli altri PC
raggiungono questo) e un **certificato HTTPS** per quel nome (`GUI_TLS_CERT`, `GUI_TLS_KEY`, file .pem forniti
dall'IT). Senza certificato valido il programma resta solo locale e lo scrive nel registro. Vale dal riavvio.
Sul firewall di Windows aprire solo la porta dell'interfaccia e solo verso la rete dell'ufficio.
Avviando `avvia_interfaccia.bat` mentre il servizio è già attivo si apre solo la pagina, senza un secondo programma.

## Uso da riga di comando

**Modalità cartella.** La struttura delle sottocartelle diventa la struttura delle Document Folders.
Ogni file diventa un documento con nome uguale al nome del file senza estensione.
```
python vfp_transfer.py --source "D:\export_dms"
```

**Modalità manifest.** Il CSV indica per ogni file la cartella di destinazione, il nome, la revisione e la descrizione
(vedi `manifest.example.csv`). Più righe con la stessa cartella e lo stesso nome, in ordine, diventano lo
**storico delle revisioni** dello stesso documento.
```
python vfp_transfer.py --source "D:\export_dms" --manifest manifest.csv
```

**Prova senza scrivere nulla in VFP:** aggiungere `--dry-run`. Le impostazioni vengono lette da `.env`
(un file diverso con `--env percorso\.env`). Solo posta, senza interfaccia: `python vfp_mail.py`.

## Estrazione dal DMS di origine via API (sola lettura)

`estrai_dms.py` scarica documenti e revisioni dal DMS di origine in una cartella locale con `manifest.csv`, da
caricare poi con la modalità manifest. Il DMS viene letto **una sola volta per file**: se il caricamento su VFP va
rifatto, si riparte dalla copia locale. Adattatori: **SeedDMS** (`SorgenteSeedDms`) e **SkyTower**, il CDE della
suite (`SorgenteSkyTower`).
```
python estrai_dms.py --url https://dms/restapi/index.php --user lettore --cartella 12 --dry-run
python estrai_dms.py --url https://dms/restapi/index.php --user lettore --cartella 12 --dest D:\estrazione
python estrai_dms.py --tipo skytower --dry-run
python estrai_dms.py --tipo skytower --cartella 1 --dest D:\estrazione
python vfp_transfer.py --source D:\estrazione --manifest D:\estrazione\manifest.csv --dry-run
```
La password si chiede a video (oppure variabile `SEEDDMS_PASSWORD`). `--cartella` è l'ID della cartella da estrarre
(per esempio una commessa); le sue sottocartelle diventano le cartelle in VFP.

**SkyTower come DMS** (`--tipo skytower`, oppure `DMS_TIPO=skytower` nel `.env` per le pagine Moduli e Mezzi):
niente indirizzo, utente o password, si usa il token di servizio di `shared/suite`. La radice (id 1) sono le
commesse di SkyTower che hanno il codice commessa (scheda *Suite Cosedil* del progetto); ogni commessa è una
cartella, i documenti **pubblicati** sono le voci (una versione: l'ultima revisione), il file arriva da
`/suite/revisioni/<id>/file`. Gli id delle cartelle e dei documenti sono numeri stabili ricavati dal codice e
dall'id SkyTower, così `stato_estrazione.json` e le cartelle su disco restano validi fra un'estrazione e l'altra.
Con `DMS_TIPO=skytower` la pagina **Mezzi** archivia su SkyTower: ogni file della pratica (documenti, contratto,
scheda) diventa un documento WIP della commessa della pratica (il codice si legge dal campo *Commessa*, con il
registro della suite se c'è), tipo `RP`, con pratica, mezzo, matricola, targa, ditta, scadenza e il percorso
`Mezzi/<commessa>/<mezzo>` negli attributi; un file già mandato (stesso nome e SHA-256) non si rimanda.

Protezioni per il DMS:
- **solo lettura**: il programma blocca da sé ogni chiamata che non sia una lettura (l'unica eccezione è il login);
  conviene comunque un utente tecnico con i soli permessi di lettura;
- **carico basso**: una richiesta alla volta, al massimo `--richieste-al-secondo` (predefinito 2), dimezzate da sole
  se il DMS chiede di rallentare (429); nuovi tentativi con attesa crescente su errori temporanei;
- **stop automatico** dopo `--max-errori` errori di fila (predefinito 10): rilanciando riprende da dove si era fermato;
- **finestra oraria**: `--orario 20:00-07:00` lavora solo di notte, fuori aspetta;
- **integrità**: download in `.part`, controllo della dimensione dichiarata dal DMS, SHA-256 in `stato_estrazione.json`.
  Rilanciando si scaricano solo le versioni mancanti o nuove. Esito di ogni file in `report_estrazione.csv`.

Le cartelle vuote non compaiono nel manifest (in VFP si creano solo le cartelle che contengono documenti).

### DMS di prova

Per provare senza toccare il DMS vero: SeedDMS portabile su questo PC (`avvia_seeddms.bat`, http://127.0.0.1:8780,
utente `admin`). `python strumenti_prova\popola_seeddms.py` lo riempie con due commesse finte (cartelle, revisioni,
nomi con caratteri speciali, un file da 12 MB); scrive nel DMS e per questo funziona solo verso 127.0.0.1.

## Moduli autocompilati

Da un documento che non è una lettera (DDT, verbale, certificato, fattura...) il programma compila una maschera, la
fa rivedere all'utente e salva il **PDF del modulo compilato**. Pagina **Moduli** (area Documenti, guida cap. 10):
documento caricato dal browser, allegato della posta automatica, file di una cartella configurata o documento del
DMS di origine, bozza, conferma con il PDF. Rotte `/api/moduli`, `/api/moduli/record`, `/api/moduli/posta`,
`/api/moduli/carica` (corpo = il file), `/api/moduli/da-posta` (allegato per riferimento, mai per percorso),
`/api/moduli/cartella` + `/api/moduli/da-cartella` (numero della cartella + percorso relativo), `/api/moduli/dms` +
`/api/moduli/da-dms` (id del DMS), `/api/moduli/salva`, `/api/moduli/file` (tutte con ruolo `area:documenti`).
Le maschere vere si aggiungono come file `moduli/<id>.json`: la pagina le elenca da sola. Prova anche da riga di
comando:
```
python moduli.py --modulo esempio_ddt --file D:\documenti\ddt.pdf          (solo lettura sul PC)
python moduli.py --modulo esempio_ddt --file D:\documenti\ddt.pdf --ai     (completa con Claude i campi mancanti)
```
- **Prima senza AI**: il testo del documento (PDF con testo, Word .docx, .txt) viene letto sul PC e i campi si trovano
  con le regole del modulo (etichette come "DDT n.", "Data documento", oppure un'espressione regolare).
- **Poi, solo se serve, Claude**: per i soli campi mancanti (o per scansioni e foto, che sul PC non si leggono).
  Il documento viene inviato ad Anthropic **solo** se `MODULI_AI` lo permette: `no` = mai, `conferma` (predefinito)
  = solo quando l'utente lo chiede, `auto` = subito. Cambiarlo richiede il codice inviato all'amministratore.
- **Controlli su ogni valore**, letto sul PC o da Claude: date vere, importi, partite IVA con cifra di controllo,
  scelte tra le opzioni del modulo. Un valore che non torna viene scartato e il campo resta da compilare.
- **Revisione e conferma**: l'utente corregge e conferma; servono tutti i campi obbligatori. Per ogni campo resta
  scritto da dove viene (documento, AI, manuale). Archivio in `moduli_compilati/` con la copia del documento.
- **Origini dei documenti**: file caricato, allegati della posta, una cartella (anche un'estrazione dal DMS), il DMS
  direttamente via API (`DMS_URL`, `DMS_USER`, `DMS_PASSWORD`, in sola lettura). CPM e Alyante sono previsti: per
  collegarli servono la documentazione e le credenziali delle loro API.
  - **Cartelle**: `MODULI_CARTELLE` nel `.env` (solo lì, non dalle Impostazioni), voci separate da `;`, ognuna
    `percorso` oppure `Nome da mostrare=percorso`, per esempio
    `MODULI_CARTELLE=Scansioni DDT=\\server\scansioni\ddt;Estrazione DMS=C:\estrazione\file`. La pagina mostra il
    nome e i file dentro (fino a 6 sottocartelle, i più recenti prima, con la ricerca per nome), mai il percorso sul
    disco; scarta file nascosti, temporanei di Office, formati non gestiti e collegamenti che portano fuori. I file
    non vengono mai modificati: il modulo ne tiene una copia con lo SHA-256.
  - **DMS**: con `DMS_TIPO=skytower` si sfogliano le commesse di SkyTower con i permessi di chi usa la pagina; con
    SeedDMS le cartelle dalla radice (id 1) con l'utente tecnico di `DMS_USER`. Si legge l'ultima versione;
    formato e dimensione si controllano prima di scaricare. Senza DMS configurato il pulsante non c'è.

**Dati del fornitore.** I campi con ambito `fornitore` (ragione sociale, IBAN del conto dedicato, persone delegate...)
valgono solo per quel fornitore, riconosciuto dalla partita IVA: alla prima conferma vanno nella sua **anagrafica**
(`moduli_compilati/fornitori/`) e dal documento successivo si compilano da soli. Un dato registrato non viene mai
sostituito da quello letto in un documento: se è diverso (per esempio un IBAN cambiato, tipico delle truffe) resta
quello registrato con un avviso, e per cambiarlo alla conferma serve una scelta esplicita; resta lo storico di chi
l'ha cambiato e quando. I campi `fisso` (per esempio il committente) sono uguali per tutti.

**Sezioni con testo fisso.** Una sezione (per esempio *Art. 1 - Obblighi di tracciabilità finanziaria*) ha lo stesso
testo per tutti i fornitori, con i dati del singolo fornitore al posto di `{iban_dedicato}`, `{delegati}`, `{cig}`...
Vedi `moduli/esempio_tracciabilita.json` (testo indicativo, da sostituire con quello dei vostri contratti).

Un modulo è un file `moduli/<id>.json` (vedi `moduli/esempio_ddt.json`): nome, campi (tipo, obbligatorio, etichette da
cercare, regex facoltativa) e, se c'è, il PDF compilabile da riempire (`pdf` + `pdf_campo` per ogni campo). Senza PDF
compilabile il programma genera una scheda PDF con tutti i campi.

## Posta delle commesse (ricevitore di posta)

Ogni commessa del registro della suite ha un indirizzo dell'azienda, proposto dal portale alla creazione della
commessa e modificabile: per esempio `101-003@documenti.cosedilspa.com`. Chi scrive a quell'indirizzo (fornitori,
enti, colleghi) fa finire gli allegati nella **cartella dei documenti della commessa** sul server della suite
(`Documenti commesse\101-003\Posta\<data ora> - <mittente>\`, con il messaggio originale `messaggio.eml`), che i
colleghi vedono anche dalla rete. La pagina **Moduli** propone quelle cartelle come origine «cartella». Regole comuni
della suite in `shared/suite/CONTRATTI.md` §14; codice in `ricevitore_posta.py`.

Nessuna casella presso un fornitore: la posta del sottodominio `documenti.cosedilspa.com` arriva direttamente al
server, dove VFP Transfer la riceve (solo ricezione: niente inoltro, niente login).

**Cosa fa il ricevitore**
- accetta solo gli indirizzi delle commesse non chiuse del registro (gli altri sono rifiutati subito);
- controlla il mittente come farebbe un provider: SPF, DKIM e DMARC, calcolati da lui. Un mittente falsificato (SPF
  che dice «non è un mio server», oppure DMARC che chiede di rifiutare) va in **quarantena**;
- scarta gli allegati con estensioni non ammesse (`MAIL_ALLOWED_EXT`); un allegato pericoloso (`.exe`, `.js`...)
  manda tutta l'email in quarantena; con `MAIL_ANTIVIRUS` passa gli allegati a Windows Defender (se Defender non
  risponde le email restano in coda, mai consegnate senza controllo);
- limita dimensione (`MAIL_MAX_MB`), destinatari (20) e messaggi all'ora per IP (`POSTA_DOCUMENTI_MAX_ORA`);
- coda, quarantena e `registro.csv` stanno in `POSTA_DOCUMENTI_CODA` (cartella del programma), **fuori** dalla
  cartella condivisa. Ogni quarantena manda un avviso al portale; l'admin vede le ultime email (consegnate o in
  quarantena, con il motivo) nella pagina Moduli, scheda «Posta delle commesse».

**Cosa deve fare l'IT (una volta sola)**
1. IP pubblico fisso per il server della suite e un nome, es. `suite.cosedilspa.com` (record A).
2. Nel pannello DNS del dominio `cosedilspa.com`: record **MX** di `documenti.cosedilspa.com` verso
   `suite.cosedilspa.com` (priorità 10). La posta di `@cosedilspa.com` non cambia.
3. Sul router: porta **25** TCP inoltrata al server; su Windows la apre `firewall-suite.ps1` (regola «Suite Cosedil -
   Posta delle commesse»).
4. Certificato per `documenti.cosedilspa.com` (o per il nome del server) in `POSTA_DOCUMENTI_TLS_CERT` /
   `_TLS_KEY`: senza, la posta arriva lo stesso ma in chiaro.
5. Consigliato: DMARC di `cosedilspa.com` almeno `p=quarantine` (oggi `p=none`): così anche un falso
   «@cosedilspa.com» mandato da un server qualunque finisce in quarantena.
6. Nel `.env`: `POSTA_DOCUMENTI_ATTIVA=true`, poi riavviare VFP Transfer. Prova: un'email a un indirizzo di commessa
   dall'esterno (es. da un cellulare) deve comparire nella cartella della commessa entro un minuto.

Il server deve restare acceso: se è spento, i server dei mittenti riprovano per qualche giorno (la posta non si perde
subito). Dipendenze in `requirements.txt` (aiosmtpd, dnspython, pyspf, dkimpy, tutte in puro Python): servono solo
con il ricevitore attivo. Test: `tests/test_ricevitore_posta.py` (ricevitore vero su una porta libera, smtplib).

## Archivio SQL in sola lettura (Alyante, data lake)

`sorgente_sql.py` legge i documenti direttamente da un database SQL Server (es. quello di Alyante o un data lake con
endpoint SQL) e li carica in VFP, senza export manuali. **Non scrive mai nel database**: esegue solo `SELECT`, apre
la connessione in sola lettura e va usato con un utente SQL che ha **solo** il ruolo `db_datareader`.

**Cosa chiedere all'IT**
1. il driver **ODBC Driver 18 for SQL Server** installato su questo PC (serve l'amministratore; senza, si usa il
   vecchio driver "SQL Server" di Windows, che non va bene per i database in cloud);
2. server, nome del database e un utente di sola lettura (oppure accesso con l'utente Windows o un'app Entra ID);
3. una **vista** dedicata con queste colonne (i nomi contano, le maiuscole no):

| colonna | contenuto | |
|---|---|---|
| `id` | identificativo del documento | obbligatoria |
| `nome_file` | nome del file con estensione | obbligatoria |
| `contenuto` | il file (varbinary) — con `SQL_FILE_MODE=contenuto` | una delle due |
| `percorso` | percorso del file in rete — con `SQL_FILE_MODE=percorso` | una delle due |
| `cartella` | cartella di destinazione in VFP, separata da `/` | facoltativa |
| `nome` | nome del documento in VFP (vuota = nome del file) | facoltativa |
| `revisione` | revisione (vuota = `VFP_DEFAULT_REVISION`) | facoltativa |
| `descrizione` | descrizione | facoltativa |
| `modificato` | data di modifica: a ogni giro si leggono solo le novità | facoltativa |

Così il programma non dipende dalle tabelle interne del gestionale: se cambiano, basta aggiornare la vista.

**Impostazioni** nel `.env`, sezione *archivio SQL* (`SQL_SERVER`, `SQL_DATABASE`, `SQL_VIEW`, `SQL_AUTH`...);
utente e password finiscono nella cassaforte cifrata. Con `SQL_FILE_MODE=percorso` i file devono stare sotto
`SQL_PATH_ROOT`: quelli fuori vengono saltati.

```
python sorgente_sql.py prova                    # collegamento, colonne della vista, numero di documenti
python sorgente_sql.py trasferisci --dry-run    # scarica e mostra cosa verrebbe caricato
python sorgente_sql.py trasferisci              # carica in VFP
```

I file presi dal database vengono scritti in `specchio_sql\<id>\<revisione>\` (`SQL_CACHE_DIR`). La data dell'ultima
modifica letta sta in `stato_sql.json` e avanza solo se il giro finisce senza errori; i documenti già caricati vengono
riconosciuti da `stato_trasferimento.json`, lo stesso dell'interfaccia. Non lanciarlo mentre dall'interfaccia è in
corso un trasferimento.

## Dati dei gestionali dal Ponte Trimble (sola lettura)

`ponte.py` prende da **Alyante** i dati delle **ditte** (per partita IVA) e delle **commesse** (per codice) e li usa
per compilare la maschera Mezzi. Dal 23/12/2026 il programma **non si collega più da solo** ai database dei gestionali:
li chiede al **Ponte Trimble**, l'unica app della suite collegata a SQL Server (DMS TeamSystem e Alyante), in sola
lettura, con `suite_link.gestionali` (`shared/suite/CONTRATTI.md` § 16). Un solo collegamento, un solo utente di sola
lettura, un solo posto dove cambiare server e credenziali.

Nella pagina Mezzi:
- scritta la **partita IVA**, i campi vuoti della ditta (ragione sociale, partita IVA, sede, PEC) si compilano da
  Alyante, con accanto da dove vengono (*Da Alyante*). Un dato diverso da quello già scritto o registrato in
  anagrafica non viene sostituito ma **segnalato**. Se Alyante ha più anagrafiche con la stessa partita IVA vale
  quella usata come fornitore. Banca e IBAN dedicato non arrivano ancora dal Ponte: si scrivono a mano;
- scritta o scelta la **commessa** (il campo suggerisce anche le commesse di Alyante), si compilano oggetto
  dell'appalto (descrizione in Alyante) e committente (cliente);
- se il Ponte non risponde compare un avviso e la maschera funziona lo stesso. Il Ponte spento viene acceso.

**Impostazioni**: solo `GESTIONALI_PONTE` (predefinito `true`; `false` = non chiedere niente ai gestionali). Il token
di servizio è quello della suite (`shared/suite/.token`). Le vecchie `CPM_*` e `ALYANTE_*` non servono più e
vengono ignorate.

```
python ponte.py prova                         # Ponte raggiungibile? database DMS e Alyante raggiungibili?
python ponte.py ditta --piva 01234567897      # cosa arriva per una ditta
python ponte.py commessa --codice 150-110
```

## Avvio in VS Code

1. Installare Python da https://www.python.org/downloads/ (spuntare "Add python.exe to PATH").
2. Aprire la cartella del progetto in VS Code e, nel terminale, creare l'ambiente virtuale:
   ```
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   ```
   L'avvio automatico e `avvia_interfaccia.bat` usano `.venv` se presente.

## Output e ripresa

- `report_trasferimento.csv`: esito di ogni file (caricato, saltato, errore) con l'ID del documento,
  sia dei trasferimenti manuali sia della posta.
- `stato_trasferimento.json`: file già caricati e file con documento creato ma upload non concluso.
  Se il programma si interrompe riparte da dove si era fermato e, per i file a metà, ricarica solo il file
  senza creare un'altra revisione. Se una revisione di un documento fallisce, le successive dello stesso
  documento non vengono caricate (altrimenti alla ripresa la revisione mancante finirebbe sopra di loro).
- `stato_posta.json`: tentativi in corso, email ignorate e cronologia recente delle email elaborate.
- `registro_posta.csv`: registro permanente di tutte le email viste, anche quelle senza allegati (data, casella,
  mittente, oggetto, allegati, esito, dettaglio, Message-ID, documenti creati in VFP, dati della busta PEC).
  È la base dell'elenco nelle Impostazioni, della ricerca e del report Excel. Un registro scritto da una versione
  precedente viene riscritto da solo con le colonne nuove.
- `protocolli_manuali.json`: protocolli corretti a mano.
- **Report Excel** (`/api/report.xlsx`, dai pulsanti dell'interfaccia): fogli *Riepilogo*, *Email* (una riga per
  email, con tentativi), *Trasferimenti* (una riga per file, con origine Email o Cartella) e *Mezzi* (una riga per
  pratica aggiornata nel periodo: mezzo, ditta, commessa, nolo, prossima scadenza, contratto, invio e archiviazione;
  assente se si filtra una casella), con filtri e date ordinabili. Generato senza librerie aggiuntive; rispetta
  periodo e casella scelti nell'elenco. Il report via email di un utente ha solo i fogli della sua area.

## Sicurezza: cosa configurare fuori dal programma

Il programma è protetto da login, accetta solo collegamenti dallo stesso PC, rifiuta le richieste di altri siti e
impedisce di dirottare le password cambiando l'indirizzo di un server (va reinserita). Restano da fare a cura
dell'IT:

1. **App Azure limitata alla sola casella** (Application Access Policy o RBAC for Applications di Exchange Online):
   senza, il permesso `Mail.ReadWrite`/`Mail.Send` vale per tutte le caselle dell'azienda.
2. **Account Viewpoint dedicato** al programma, con i soli permessi sui progetti di destinazione.
3. **Permessi della cartella del programma**: lettura e scrittura solo per l'utente Windows che lo esegue e per
   gli amministratori. Contiene `.env`, `cassaforte.dat` e `.vfp_token.json`. Disco cifrato con BitLocker.
4. **Python installato per tutti** (in `Program Files`) e libreria `requests` installata dall'IT, non al primo avvio.
5. **Conservazione dei dati**: decidere per quanto tenere `posta_in_arrivo/`, `registro_posta.csv` e i log.

## Test

Dalla cartella `vfp-transfer`: `python -m unittest discover -s tests -t .` (nessuna libreria aggiuntiva).
I test non toccano Viewpoint, le caselle o i file del programma. La PEC firmata di prova
(`tests/fixtures/pec_firmata.eml`) si rigenera con `python tests/fixtures/genera_pec_firmata.py`.

## Note

- I file sopra i 100 MB vengono caricati in multipart (parti da 64 MB) e VFP non li scansiona per virus.
- Dopo l'upload VFP elabora il file per qualche minuto: nel frattempo appare con dimensione 0 e stato "Pending".
- I nomi di documenti e cartelle sono troncati a 100 caratteri (limite di VFP).
- In modalità cartella vengono ignorati i file di sistema (`Thumbs.db`, `desktop.ini`, file nascosti, temporanei Office `~$...`).
- Con destinazione `project` i file nella radice dell'export vengono segnalati come errore: in VFP un documento
  deve stare in una cartella.
- Su alcuni server IMAP (es. Aruba) le cartelle create stanno sotto la Posta in arrivo: in quel caso indicare
  `MAIL_DONE_FOLDER="INBOX.Trasferite a VFP"`.
