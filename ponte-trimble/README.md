<!-- "><(((º> sabusabu <º)))><" -->

# Ponte Trimble — da PDF a Trimble Field View

Servizio HTTP della suite Cosedil: riceve un PDF via API, lo traduce in un file
strutturato e lo consegna per Trimble **Viewpoint Field View**.

```
PDF ──► estrazione ──► TRADUTTORE ──► rendering ──► file ──► Trimble
        (pdfjs)        (innestabile)  (fieldview,           (Connect: deposito file;
           │                           xlsx, csv, json)      Field View: spec template)
           └─ pagine scansionate ──► OCR Documenti (passo "ocr")
```

## Il telaio e il punto di innesto

Tutto quello che sta intorno al traduttore è fatto e coperto da test: API, coda,
archivio su disco, formati di uscita, UI, gate SSO, client Trimble. **Il traduttore è
un pezzo sostituibile**: quando arriva quello scritto dagli sviluppatori, si aggiunge
senza toccare il resto.

### Inserire un traduttore consegnato

1. copiare il file `.js` in `src/pipeline/traduttori/`, **oppure** metterlo in una
   cartella qualsiasi e indicarla con `TRADUTTORI_DIR` nel `.env` (utile se il codice
   arriva da fuori repo e non deve entrare nel repo);
2. verificarlo prima di usarlo:

```bash
npm run verifica-traduttore -- <file.js>                  # solo contratto
npm run verifica-traduttore -- <file.js> documento.pdf    # contratto + prova vera
```

3. riavviare l'app. Il traduttore compare da solo nel menu della UI e in `/api/traduttori`.

Non serve modificare `traduci.js`, le rotte, la UI o i formati: il registro legge la
cartella all'avvio. Un file che non rispetta il contratto **non blocca gli altri**:
finisce nell'elenco `errori` di `/api/traduttori`, viene scritto nel log all'avvio e
mostrato in rosso nella UI.

### Il contratto

Scheletro commentato da copiare: [`traduttori/_modello.js`](src/pipeline/traduttori/_modello.js)
(i file che iniziano con `_` non vengono caricati).

```js
export default {
  nome: 'mio-modulo',                      // id nelle API: minuscolo, cifre, trattini
  descrizione: 'a cosa serve',
  colonne: [{ chiave: 'pos', titolo: 'POS.', tipo: 'intero' }],   // colonne del file prodotto
  esegui(estratto, opzioni) {               // sincrona o async
    return { intestazione: {}, record: [], avvisi: [] };
  },
};
```

In ingresso arriva l'uscita di `estrai.js`: pagine → righe → elementi con **testo e
coordinate** (`x`, `y`, `larghezza`). Le coordinate servono per i moduli a tabella, dove
la colonna si riconosce dalla posizione: le utility pronte sono in
[`tabella.js`](src/pipeline/tabella.js).

In uscita: `intestazione` (dati di testata), `record` (una riga per elemento; le chiavi
dichiarate in `colonne` diventano colonne del file), `avvisi` (tutto ciò che un umano
deve controllare prima di portare il risultato in Field View).

### Traduttori già presenti

| Nome | Documento | Stato |
|---|---|---|
| `pcq-controlli` (predefinito) | PCQ ANAS (`177_125PCQ…`, form CLS/PALI/…) | funzionante: verificato su `177_125PCQ06PALI_sign.pdf` → 6 controlli, POS 1→6, tipologie espanse con la legenda, schede `SK-*` riconosciute |
| `pcq-econ` | computi ed economici | regex ancora da tarare sui documenti veri |
| `grezzo` | qualsiasi PDF | una riga per riga di testo: serve a vedere cosa legge l'estrattore |

Servono da esempio e da rete di sicurezza: quando arriva il traduttore ufficiale, basta
selezionarlo (o impostarlo in `TRADUTTORE_DEFAULT`).

<!-- "><(((º> sabusabu <º)))><" -->

## Destinazione: Trimble Field View (API SOAP)

Field View **non** e' REST e non usa OAuth2: e' un servizio SOAP
(`API_FormsServices.asmx`) con un `apiToken` dentro il corpo della richiesta.
Il client sta in [src/trimble/fieldview.js](src/trimble/fieldview.js) e non ha dipendenze:
la busta SOAP e' costruita a mano (1.1 con `SOAPAction`, oppure 1.2).

### Aggiungere un'operazione = una voce di dati

Le operazioni sono **dichiarate**, non scritte a mano una per una. Quando arriva il
resto del WSDL, si aggiunge una voce a `OPERAZIONI` — l'ordine dei campi deve essere
quello del WSDL, perche' SOAP e' posizionale:

```js
export const OPERAZIONI = {
  AddForm: {
    descrizione: 'Crea un form da un template esistente',
    involucro: 'formRequest',            // elemento che racchiude i campi (null = diretti)
    campi: ['FormTemplateID', 'OrganisationID', 'PersonID', 'ProjectID', 'ElementID'],
    risultato: 'AddFormResult',
  },
};
```

`GET /api/fieldview/operazioni` elenca quelle note. Gestiti: escape XML dei valori,
`SOAPAction`, fault SOAP anche con HTTP 200 (`<faultstring>` o `Reason/Text`),
risultato annidato ed escapato, timeout.

### Cosa copre AddForm e cosa manca

`AddForm` **crea un form da un template gia' esistente**. Con le sole operazioni note
oggi restano fuori due cose:

- **creare il template**: nessun endpoint. Il template si costruisce nel Form Designer,
  ed e' li' che serve il formato `fieldview` prodotto dall'app (la spec del template);
- **portare dentro le risposte**: `AddForm` passa solo gli id (template,
  organizzazione, persona, progetto, elemento). Il WSDL, che e' pubblico
  (`<FIELDVIEW_URL>?WSDL`), elenca le operazioni per scrivere le risposte
  (`Edit...QuestionAnswer`) e cambiare stato (`SetFormStatus`): non sono ancora
  dichiarate in `OPERAZIONI`.

**Allegare un file si puo'**: `AddFormDocument` (a un form) e `AddFormAnswerDocument`
(a una risposta) sono dichiarate e hanno una rotta — vedi «Caricare file su Trimble».

### Scegliere la destinazione

`DESTINAZIONE` nel `.env` decide dove va il risultato di `POST /api/lavori/:id/carica`
([src/destinazione.js](src/destinazione.js)):

| Valore | Cosa fa | Serve |
|---|---|---|
| `fieldview` (predefinito) | `AddForm`: crea il form dal template | `FIELDVIEW_TOKEN` (l'URL ha un default) + gli id |
| `connect` | carica il file in una cartella di Trimble Connect | credenziali `TRIMBLE_*`, login fatto una volta, `TRIMBLE_FOLDER_ID` o `folderId` |
| `vfp` | carica il file come documento in una cartella di Viewpoint For Projects | `VFP_USERNAME`/`VFP_PASSWORD`, `VFP_FOLDER_ID` o `folderId` |
| `nessuna` | solo conversione: il file si scarica dall'app | — |

Gli id di `AddForm` si mettono nel `.env` (`FIELDVIEW_FORM_TEMPLATE_ID`,
`FIELDVIEW_ORGANISATION_ID`, `FIELDVIEW_PERSON_ID`, `FIELDVIEW_PROJECT_ID`,
`FIELDVIEW_ELEMENT_ID`) e si possono sovrascrivere nel corpo della richiesta:
`{"formTemplateId": 12, "projectId": 99}`.

## Caricare file su Trimble

Tre rotte, una per prodotto, per far confluire in Trimble un file qualsiasi (non solo
quello prodotto dalla conversione). Sono la porta per le altre app e per gli archivi
esterni, per esempio il DMS di TeamSystem CPM. Tutte multipart con il campo `file`.

| Prodotto | Rotta | Dove finisce il file | Se c'è già |
|---|---|---|---|
| Viewpoint For Projects | `POST /api/vfp/documenti` | documento nella cartella `cartella_id` | nuova revisione (`se_esiste`: `revisione` · `salta` · `errore`) |
| Trimble Connect | `POST /api/trimble/file` | file nella cartella `cartella_id` | nuova versione |
| Field View | `POST /api/fieldview/form/:id/documenti` | allegato di un form esistente | si aggiunge un altro allegato |

**Scegliere la cartella.** Viewpoint: `GET /api/vfp/cartelle` senza parametri elenca le
aziende; poi `?tipo=azienda&id=…` le sedi, `?tipo=sede…` i progetti, `?tipo=progetto…` le
cartelle, `?tipo=cartella…` le sottocartelle. Connect: `GET /api/trimble/progetti` e
`GET /api/trimble/cartelle?projectId=…` (poi `?parentId=…` per scendere).

**Viewpoint** ([src/trimble/vfp.js](src/trimble/vfp.js)). Un file sta dentro un documento,
che ha revisioni: il Ponte cerca nella cartella un documento con lo stesso titolo (predefinito:
il nome del file senza estensione), lo crea o gli aggiunge una revisione, poi carica il file.
Secondo lo Swagger, dopo il caricamento Viewpoint elabora il file per qualche minuto («Pending»).
**Nella pratica oggi non succede**: i file caricati via API restano a 0 byte, stato `ACTV`, e non è
un'attesa ([docs/VERIFICA-FILE-VUOTI-VIEWPOINT.md](docs/VERIFICA-FILE-VUOTI-VIEWPOINT.md)). Se il
caricamento si interrompe dopo la creazione resta un documento senza file: ripetere la
richiesta lo completa. L'utente `VFP_USERNAME` deve poter **scrivere** nella cartella.

**Connect** ([src/trimble/client.js](src/trimble/client.js)). Non basta client id e secret:
Connect vuole il login di una persona. Si fa una volta, aprendo
`http://localhost:3011/api/trimble/accesso` dal browser; il permesso viene salvato in
`data/trimble-oauth.json` (fuori da git) e rinnovato da solo. `TRIMBLE_REDIRECT_URI` deve
essere registrato fra gli indirizzi di ritorno dell'applicazione nella console di Trimble.

**Field View** ([src/trimble/fieldview.js](src/trimble/fieldview.js)). Non ha cartelle: un file
entra solo come allegato di un form che esiste già (`/form/:id/documenti`) o di una sua
risposta (`/risposte/:id/documenti`). Il file viaggia in base64 dentro la richiesta: tetto
`FIELDVIEW_MAX_DOC_MB`.

**Nessuna delle tre è stata provata sui servizi veri.** I contratti vengono dalla
documentazione pubblica letta il 15/12/2026: Swagger di Viewpoint
(`<VFP_API_BASE>/swagger/docs/latest`), specifica della Core API di Connect
(developer.trimble.com), WSDL di Field View.

## Provare il trasferimento senza credenziali

In [strumenti-prova/](strumenti-prova/) c'è un **Viewpoint For Projects finto**: un server
locale che risponde come le API di Viewpoint (accesso, cartelle, documenti, revisioni,
caricamento, scarico), salva su disco i file che riceve e li mostra in una pagina.

| Comando | Cosa fa |
|---|---|
| `npm run prova-trasferimento` (o doppio clic su `strumenti-prova\prova-trasferimento.bat`) | prova completa: avvia il finto, crea documenti di esempio, li travasa tre volte (tutto nuovo · niente · una revisione e un documento nuovo), controlla il risultato e lascia la pagina aperta su `http://127.0.0.1:8790` |
| `npm run viewpoint-finto` | solo il server finto, per provarci a mano il Ponte o un altro programma. `--sola-lettura` imita un utente senza permesso di scrittura, `--pulisci` riparte da un archivio vuoto |
| `npm run prova-vfp-transfer` | fa girare contro il finto **VFP Transfer** (il programma Python della suite, `../vfp-transfer-DMS`). Serve Python con `requests` e `pypdf` |

Per puntare il Ponte al finto: `VFP_STS_URL=http://127.0.0.1:8790/STS`,
`VFP_API_BASE=http://127.0.0.1:8790`, `VFP_USERNAME=prova`, `VFP_PASSWORD=prova`.

**Travasare una cartella vera** ([tools/travasa-cartella.mjs](tools/travasa-cartella.mjs)):

```
npm run travasa -- --sorgente "D:\export_dms" --progetto <UUID> --sotto "Archivio DMS"
npm run travasa -- --sorgente "D:\export_dms" --cartella <UUID> --prova      # dice cosa farebbe
```

L'albero della cartella viene riprodotto in Viewpoint, un file per documento. Un registro
(`travaso-stato.json` nella cartella di partenza) ricorda l'impronta di ogni file: rilanciando,
i file uguali si saltano, quelli cambiati diventano una nuova revisione, e un giro interrotto
riparte da dove era arrivato. Alla fine scrive `travaso-rapporto.csv`.

**Pagina «Trasferimento»** ([public/trasferimento.html](public/trasferimento.html)): lo stesso
travaso, per gli utenti, verso **Viewpoint For Projects o SkyTower** (interruttore al passo 2;
`?sistema=skytower` nell'indirizzo la apre già su SkyTower). Tre passi — da dove (una cartella dentro `TRAVASO_RADICE`, sul
server), dove (progetto o cartella di Viewpoint), controlla e avvia — poi l'avanzamento con
barra, conteggi, «Ferma», «Riprendi» e rapporto da scaricare. Un trasferimento alla volta.
Segue il design system Cosedil ([public/trasferimento.css](public/trasferimento.css)); i
caratteri non si scaricano da Google perché la CSP del server lo vieta: valgono quelli del PC.
Per vederla subito con dati finti: `npm run demo-interfaccia`, poi
`http://127.0.0.1:3012/trasferimento.html`.

**Chi lo usa: solo il proprietario della suite** (18/12/2026). Il portale mostra, avvia e
lascia entrare nel Ponte solo il proprietario (`soloProprietario` in `portale/server.js`); il
Ponte lo ricontrolla da sé (`ammessoAlPonte` in `server.js`, 403 a tutti gli altri, anche agli
altri amministratori). Altri username si aprono con `PONTE_AMMESSI`. Con `COSEDIL_SSO=off`
(sviluppo, demo) non c'è login.

**Da un database SQL Server, solo in lettura** (18/12/2026, [src/sorgenti/sql.js](src/sorgenti/sql.js)).
Al passo 1, «Database SQL»: si sceglie una tabella o vista, oppure si scrive una query, e poi
le colonne — il **percorso del file** (obbligatoria), fino a **tre colonne per le cartelle** di
destinazione in ordine (es. commessa › categoria), il **nome del documento** e, per le tabelle,
un **filtro** colonna = valore. La pagina mostra come arriveranno le prime 20 righe. Il resto è
lo stesso motore delle cartelle: registro delle impronte (in `<DATA_DIR>/travaso-sql/`, uno
per scelta e destinazione), revisioni, ripresa, rapporto.
**Solo il proprietario della suite** (flag `proprietario` del portale, oggi `a.mangiagi`; scelta
dell'utente del 18/12/2026) vede e usa «Database SQL»: agli altri la pagina non la mostra e le rotte
`/api/travaso/sql/*`, l'anteprima e l'avvio con `origine: 'sql'` rispondono `403`. Altri username
si aggiungono con `TRAVASO_SQL_AMMESSI`. Con `COSEDIL_SSO=off` (sviluppo, demo) non c'è login e vale per tutti.
Il database **non si scrive mai**, con tre difese indipendenti:
1. `controllaQuery`: una sola istruzione, che comincia con `SELECT` o `WITH`, senza parole che
   scrivono o eseguono (`INSERT`, `UPDATE`, `DELETE`, `MERGE`, `DROP`, `ALTER`, `CREATE`,
   `TRUNCATE`, `EXEC`, `INTO`, `GRANT`, `OPENROWSET`, `sp_…`/`xp_…`, `SET`, `USE`…), fuori da
   testi fra apici, commenti e nomi fra `[ ]`. Dove SQL Server potrebbe leggere il testo in modo
   diverso dal controllo la query è **rifiutata**, non interpretata (30/12/2026): ritorno a capo
   isolato (CR senza LF) dentro un commento `--`, commento `/* */` dentro un altro commento, numero
   attaccato a una parola (`1DELETE`, `1e1DELETE`, `0x1GRANT`), caratteri di controllo, e caratteri
   non ASCII fuori da testi, commenti e nomi fra `[ ]` che non siano lettere accentate (spazi «strani»
   e apici tipografici incollati da Word o dalla posta: il messaggio dice quale carattere riscrivere);
2. ogni interrogazione, anche quelle del programma, gira in una **transazione sempre annullata**
   (`ROLLBACK`), con intento di sola lettura e `SET ROWCOUNT` come tetto alle righe;
3. la pagina **avvisa** se l'utente SQL può scrivere: va usato un utente con il solo `db_datareader`.
Tabelle e colonne arrivano dal browser ma valgono solo se sono in `INFORMATION_SCHEMA`; il
filtro passa come parametro. I file indicati dal database si aprono solo sotto
`TRAVASO_SQL_RADICI` (o `TRAVASO_RADICE`); righe con percorso vuoto, fuori da lì, o doppione
(stessa cartella e stesso nome) finiscono nel rapporto come «non riuscite». Variabili
`TRAVASO_SQL_*` in `.env.example`. `npm run demo-interfaccia` ha anche un database finto.
**Collegamento cifrato e server verificato** (30/12/2026). Il collegamento è cifrato
(`TRAVASO_SQL_CIFRATURA=1`) e il **certificato del SQL Server si verifica**: è il predefinito, vale
anche se nel `.env` la riga manca (prima il predefinito era «non verificare», e un PC in rete che si
fingeva il SQL Server avrebbe ricevuto il login SQL o l'handshake di dominio). Per un SQL Server interno:
- strada giusta: `TRAVASO_SQL_CA=<file .pem>` con la CA aziendale, o con il certificato del server
  esportato in Base64, e `TRAVASO_SQL_SERVER` scritto con il nome che sta nel certificato. La verifica
  resta accesa (`opzioniCollegamento` in `src/sorgenti/sql.js`). Il certificato che SQL Server si crea
  da solo a ogni avvio non va bene: sul server ne serve uno fisso;
- ripiego: `TRAVASO_SQL_CERTIFICATO_FIDATO=1` accetta qualunque certificato. La verifica è **spenta** e
  il Ponte lo scrive nel log (`[AVVISO] SQL: verifica del certificato del server SPENTA…`) a ogni avvio e
  al primo collegamento; lo stesso per `TRAVASO_SQL_CIFRATURA=0`. Solo verso un server della rete interna.

Se il certificato non è verificabile la pagina lo dice («il certificato del SQL Server non è
verificabile…») invece di «SQL Server non risponde».
**Password non in chiaro.** Qualunque valore del `.env` può essere scritto cifrato con DPAPI di
Windows: `cripta-segreto.bat` (password SQL) o `cripta-segreto.bat VFP_PASSWORD` chiede il valore
senza mostrarlo e lo scrive come `dpapi:utente:<base64>` (`tools/cripta-segreto.ps1`); il Ponte lo
decifra all'avvio (`decifraSegreti` in `src/config.js`). Si decifra solo con lo stesso utente Windows
sullo stesso PC; con `-Macchina` (`dpapi:macchina:`) con ogni account del PC, per un servizio con un
altro account. Copie del file, OneDrive e backup vedono solo il testo cifrato. Se non si decifra
(altro utente o altro PC) il valore resta vuoto e all'avvio c'è un avviso: si rilancia lo script.

**Più database sullo stesso server** (es. `TS_DMS_COPIA` del DMS e `ALYCO_COPIA` di Alyante):
`TRAVASO_SQL_DATABASE=TS_DMS_COPIA;ALYCO_COPIA`, il primo è il predefinito. Le pagine mostrano un
menu «Database»; ogni richiesta porta `database` (`?database=` o nel corpo, `scelta.database` per il
trasferimento) e vale solo un nome dell'elenco (altrimenti `400`). Un collegamento per database; il
registro del trasferimento è diverso per database. Una query può leggere anche dall'altro con
`ALTRO_DB.dbo.TABELLA`, se l'utente SQL ha il permesso di lettura lì.
Un database dove l'utente SQL non è abilitato non blocca gli altri: `/api/travaso/sql/stato` riporta
`accessi` (una lettura minima per database, ricordata 60 secondi; `?verifica=1` la rifà subito), il
menu lo mostra spento con il motivo («entra in X ma non in Y: va abilitato») e senza scelta si parte dal
primo database che si apre. La scelta resta ricordata nel browser.

**Pagina «Estrazione SQL»** (`/estrazione.html`, rotte in [src/rotte/estrazione.js](src/rotte/estrazione.js)).
Per le estrazioni specifiche: si scrive la query (stesse regole e stesse tre difese di sopra,
`eseguiQueryUtente` in `src/sorgenti/sql.js`), si guardano le prime 500 righe e il risultato
diventa **un file Excel, CSV o JSON caricato su Trimble Viewpoint For Projects o su SkyTower**
(interruttore come nel Trasferimento; in SkyTower si parte dalla commessa), nella cartella scelta
(sottocartella creata se manca; stesso nome = nuova revisione), oppure scaricato.
Per provarla con il database finto ma con lo SkyTower vero acceso su questo PC:
`node strumenti-prova/demo-interfaccia.mjs --skytower-vero` (SkyTower va avviato con
`CDE_SUITE_USER_EMAIL` = l'utente tecnico, vedi `cde utente-tecnico`).
Le query si possono salvare con un nome: stanno in `<DATA_DIR>/estrazioni-sql.json` (al massimo
200) e vengono ricontrollate a ogni salvataggio ed esecuzione. Riservata come «Database SQL»
(`puoUsareSql`): proprietario della suite o `TRAVASO_SQL_AMMESSI`.

**Viste pronte per commessa** ([src/viste.js](src/viste.js), `GET /api/estrazione/viste`). Nel menu
«Viste» si sceglie un progetto di Viewpoint e una vista: la query si compila col codice della
commessa (195-137-4 su Viewpoint = 195-137_4 in Alyante e nel DMS) e parte subito. Dodici viste in
quattro gruppi:

| Gruppo | Vista | Cosa dice |
|---|---|---|
| Commessa | Anagrafica commessa | ditte, cliente, date di inizio, fine e chiusura, stato |
| | **Quadro economico** | per area (contratti, SAL clienti e fornitori, ordini, DDT, fatture, note di credito, paghe e costi caricati a progetto): quanti documenti, periodo, imponibile e totale; in fondo il margine sul fatturato |
| | Andamento mensile | mese per mese fatturato attivo e passivo netti, margine del mese e progressivo, SAL, ordini |
| Documenti Alyante | Documenti Alyante | tutti i documenti della commessa, uno per riga |
| | Riepilogo documenti Alyante | gli stessi raggruppati per tipo |
| Clienti e fornitori | Fornitori della commessa | per fornitore: contratti, ordinato, SAL, fatturato netto |
| | Fatture attive e incassi | ogni fattura ai clienti con pagamento, rate, quanto resta, stato *Incassata* / *Da incassare* |
| | Fatture passive e pagamenti | ogni fattura dei fornitori (col loro numero), stato *Pagata* / *Da pagare* |
| | Scadenze aperte | rate non chiuse, incassi e pagamenti, prima le scadute (giorni negativi) |
| DMS | Protocollo in entrata DMS | solo il protocollo in entrata, un file per riga |
| | Protocollo in uscita DMS | solo il protocollo in uscita, un file per riga |
| | *Apri documento* (colonna delle due viste) | link al file nel sito del DMS (KnoS, `KNOS_URL`): si apre col proprio accesso, cliccabile anche nell'Excel |
| | Riepilogo protocollo DMS | per azienda e direzione: protocolli, file, MB, primo e ultimo |

Regole comuni: importi dai totali del documento (imponibile = senza IVA); le note di credito si
sottraggono sempre; il SAL negativo dei fornitori (FOR-SALN-*) entra col segno meno; le rate sono
aperte con `EF01_INDSTATO_S = 0`. Un tipo di documento nuovo finisce in «Altri documenti» del
quadro, non sparisce. Sono query, non VIEW di SQL Server: il Ponte non scrive nel database.

**Verso SkyTower** ([src/destinazioni/skytower.js](src/destinazioni/skytower.js)). Stessa pagina e
stesso motore: le destinazioni sono intercambiabili ([src/destinazioni/index.js](src/destinazioni/index.js)).
In SkyTower si parte dalla **commessa** (il progetto con quel codice nella scheda Suite), le
cartelle si creano dentro, il documento già portato si riconosce dal **titolo** e un file
cambiato diventa la revisione successiva. Usa il token della suite (`SUITE_TOKEN` o
`shared/suite/.token`, indirizzo `SUITE_URL_SKYTOWER`) e porta l'utente che ha avviato il
trasferimento: SkyTower lavora con i suoi permessi. Le rotte di SkyTower usate sono in
`shared/suite/CONTRATTI.md` §5. Limiti: un file passa tutto in una richiesta, fino a 4 GB
(`SKYTOWER_MAX_FILE_MB`; quelli oltre 200 MB vanno uno per volta); i documenti arrivano in WIP. Ogni destinazione ha il suo registro
nella cartella di partenza (`travaso-stato.json` per Viewpoint, `travaso-stato-skytower.json`).
Per provarlo c'è anche uno SkyTower finto: `npm run skytower-finto`; `npm run
demo-interfaccia` accende tutti e due.

**Guasti e carico.** Il finto sa far andare storte le cose a comando (`--guasti`: errori
del servizio, «troppe richieste», token scaduto, connessioni che cadono…) e simulare la
distanza dalla rete (`--latenza`); `npm run prova-carico` misura tempi, memoria e reattività
del server su migliaia di file e su file da 1 GB. Risultati, problemi trovati, come organizzare
il trasferimento massivo e lista per la prova reale: [docs/PROVE-GUASTI-E-CARICO.md](docs/PROVE-GUASTI-E-CARICO.md).

**Cosa prova e cosa no.** Il finto segue lo Swagger pubblico: prova la nostra logica (ordine
dei passi, revisioni, nomi, ripresa, errori). Non dimostra che Viewpoint vero risponda allo
stesso modo. Ha già trovato un difetto vero in VFP Transfer (documenti esistenti non
riconosciuti), corretto il 15/12/2026.

## Protocollo automatico: dal DMS ai progetti Viewpoint

[src/protocollo.js](src/protocollo.js) porta ogni giorno, appena possibile dopo ciascuno degli orari di `PROTOCOLLO_ORA` (predefinito 09:30),
i documenti del protocollo in entrata e in uscita del DMS nei progetti Viewpoint, uno per commessa:

```
<progetto Viewpoint>/04_Segreteria/Protocollo Entrata/8233-26 - Trasm contratto CASTALDO SPA/<lettera e allegati>
<progetto Viewpoint>/04_Segreteria/Protocollo Uscita/6267-26 - Com Fermo Produttivo…/<file>
```

- **Da dove** (sola lettura, database del DMS). Le classi «… COMUNICAZIONI IN ENTRATA/USCITA» di tutte
  le società. Numero di protocollo e oggetto si leggono da `Object_Index`, la commessa dall'attributo
  «Progetto» (`Object_Linkage`, IdAttr 53) e i file da `Object_Doc`, solo l'ultima versione. Restano
  fuori «Protocollo Riservato» e le classi CG.
- **Abbinamento commessa → progetto.** Il nome del progetto Viewpoint comincia col codice
  (`195-137-4 - Morello 3`, `177-125_ANAS - CT 13_22`). Nel DMS il sotto-lotto si scrive `195-137_4`
  e si confronta come `195-137-4`. Le sedi che cominciano con `Zz` (template, formazione) non contano.
  Si guardano anche i progetti dentro altri progetti: le commesse di «1 Cosedil Spa» stanno sotto la regione.
  Se due progetti hanno lo stesso codice vale quello direttamente nella sede; allo stesso livello nessuno dei
  due riceve documenti, e lo si dice. «DA CANCELLARE» nel nome = ignorato. I protocolli senza commessa
  restano fuori e vengono contati.
- **Commesse senza progetto.** Il Ponte crea il progetto, in SkyTower e in Viewpoint, quando c'è almeno un
  file da metterci. La struttura è quella comune ad almeno tre progetti su quattro; in SkyTower, se la commessa
  in Viewpoint c'è, è la sua. In Viewpoint nasce accanto a una commessa sorella (`195-137-3` dove sta
  `195-137-4`), altrimenti nella sede `PROTOCOLLO_VFP_SEDE`, con cartelle e gruppi di distribuzione vuoti:
  i workflow l'API li fa solo leggere e i gruppi di sicurezza danno permessi, quindi quelli non ereditati
  dalla sede si elencano nel giro e si aggiungono a mano. Finché c'è il freno dei file vuoti in Viewpoint
  non si crea nessun progetto.
- **Quali documenti** (dalla pagina, vale anche per i giri automatici). «Ultimo giorno» (predefinito)
  porta i documenti caricati nel DMS nell'ultimo giorno presente nel database, che è una copia ferma
  alla sera prima. Dopo un fine settimana, a PC spento o dopo un giro con errori riparte dall'ultimo giro
  riuscito (`<DATA_DIR>/protocollo/orizzonte.json`), quindi non salta niente. «Tutto» porta lo storico.
- **Ogni file è diverso.** Due file con lo stesso contenuto (MD5 del DMS) nella stessa commessa si
  portano una volta sola. L'altro è un «doppione» nel rapporto CSV, che dice di quale file.
- **Freno dei file vuoti.** Verso Viewpoint il primo file di ogni giro si ricontrolla: se dopo 5 minuti
  (`PROTOCOLLO_VERIFICA_MS`) pesa ancora 0 byte il giro si ferma, e i giri automatici fanno solo la prova
  finché un «Avvia adesso» non riesce o si sceglie SkyTower.
- **Registro.** Il registro di ogni progetto
  (`<DATA_DIR>/protocollo/<id progetto>.json`) ricorda cosa è arrivato, quindi un file
  già portato non si ricarica. Accanto al registro c'è il rapporto CSV di ogni giro.
- **I file.** Nel DMS `FileName` è relativo: il file si apre sotto `TRAVASO_SQL_BASE`, dentro
  `TRAVASO_SQL_RADICI`, cioè la cartella archivio del DMS. Senza quella cartella il giro si ferma e
  dice perché.
- **Quando parte.** Appena possibile dopo ciascun orario di `PROTOCOLLO_ORA`: un orario solo (`09:30`,
  un giro al giorno) o più orari separati da virgola (`09:30,13:00,17:30`, avvii multipli in
  giornata). PC acceso alle 8 → parte alle 9:30; PC acceso alle 11 → parte pochi secondi dopo l'avvio
  del Ponte. Più orari saltati a PC spento diventano un giro solo. L'ultimo turno fatto si salva in
  `<DATA_DIR>/protocollo/giorno.json` (`"turno": "AAAA-MM-GG HH:MM"`; un riavvio non lo ripete; il
  vecchio formato con solo `giorno` vale come primo orario di quel giorno). Un giro non riuscito
  riprova dopo 30 minuti, e fra due giri passano almeno 30 minuti: orari più vicini si sommano.
  Il Ponte controlla ogni minuto, quindi regge anche la sospensione del PC. Dopo aver cambiato
  `PROTOCOLLO_ORA` nel `.env` va riavviato il Ponte.
- **Avvio con Windows.** `installa-avvio-automatico.ps1` (una volta, senza privilegi di
  amministratore) crea l'attività pianificata «Ponte Trimble Cosedil»: all'accesso a Windows e poi
  ogni 5 minuti lancia `guardiano.vbs`, che avvia il Ponte nascosto se la porta 3011 non è in
  ascolto (uscita in `data/avvio-automatico.log`). `-Remove` la toglie.
- **Se l'archivio non si raggiunge come cartella: «Richiama i file e carica».** I documenti si aprono dal loro link
  in KnoS con l'accesso dell'utente, quindi li scarica il browser: l'estensione [estensione-dms](estensione-dms/README.md)
  prende i file che mancano (al massimo 200 per volta, uno per contenuto) e li passa al Ponte, che li tiene solo se
  peso e MD5 sono quelli del DMS ([src/richiamo.js](src/richiamo.js)), li scrive in `TRAVASO_SQL_BASE` e avvia il
  giro. I giri a orario non possono richiamare da soli: caricano i file che trovano già in quella cartella.
- **Acceso solo con `PROTOCOLLO_AUTOMATICO=1`.** Prima si fa la prova, che non carica niente:

```
POST /api/protocollo/prova     giro di prova (202, continua in sottofondo)
POST /api/protocollo/avvia     giro vero, subito
GET  /api/protocollo/richiamo  file che mancano nell'archivio, col link KnoS
POST /api/protocollo/richiamo/<chiave>  un file richiamato (422 se non è quello del DMS)
GET  /api/protocollo/stato     impostazioni, prossimo giro, giro in corso, ultimo giro con i conteggi
POST /api/protocollo/quali     {"quali":"giorno"|"tutto"}  quali documenti portano i giri
POST /api/protocollo/destinazione  {"sistema":"vfp"|"skytower"}  dove vanno i giri (si sceglie dalla pagina)
```

### Destinazione SkyTower

Dalla pagina Protocollo si sceglie se i giri vanno su Viewpoint o su SkyTower. La scelta, con chi l'ha
fatta, sta in `<DATA_DIR>/protocollo/destinazione.json`; senza scelta vale `PROTOCOLLO_DESTINAZIONE`
(predefinito `vfp`). L'elenco delle commesse resta quello dei progetti Viewpoint con un codice.

- **Progetti creati dal Ponte.** Se in SkyTower manca il progetto della commessa, il Ponte lo crea con
  `POST /suite/commesse` (contratto in `shared/suite/CONTRATTI.md` § 5) e il nome del progetto
  Viewpoint. In prova il progetto è solo segnato «da creare». SkyTower lascia creare progetti solo a un
  amministratore dell'organizzazione: se chi ha scelto non lo è, quella commessa si ferma con l'errore e
  le altre vanno avanti.
- **Stessa struttura di cartelle** (`04_Segreteria/Protocollo Entrata|Uscita/«numero - oggetto»/`) e un
  registro per commessa separato da quello di Viewpoint: `<DATA_DIR>/protocollo/skytower-<codice>.json`.
- **A nome di chi.** Le chiamate a SkyTower portano l'utente del Portale che ha avviato il giro o scelto
  la destinazione; i giri automatici usano quello salvato con la scelta.

Prova del 22/12/2026 su DMS e Viewpoint veri: 12 progetti abbinati e 26.522 file da portare. Tutti
sono rimasti fermi perché la cartella dei file del DMS non è ancora raggiungibile da questo PC.

## Struttura delle commesse da Viewpoint a SkyTower

[src/struttura.js](src/struttura.js) copia in SkyTower, per ogni progetto Viewpoint con un codice
commessa: il progetto (se manca), l'albero completo delle cartelle (vuote, sottocartelle comprese),
i workflow, i gruppi di sicurezza e di distribuzione e i campi personalizzati. Si comanda dalla pagina
Protocollo, sezione «Struttura delle commesse in SkyTower»:

```
POST /api/struttura/prova    legge e basta: cosa creerebbe (202, continua in sottofondo)
POST /api/struttura/avvia    crea quello che manca
GET  /api/struttura/stato    giro in corso e ultimo giro, commessa per commessa
```

- **Workflow incompleti.** Le API di Viewpoint danno solo nome, descrizione, stato e tipo. In SkyTower
  ogni workflow arriva con un solo passo di approvazione del Project Admin, da completare nell'editor.
- **Gruppi → ruoli** senza permessi; **campi → metadati** non obbligatori (contratto in
  `shared/suite/CONTRATTI.md` § 5).
- **Persone dei gruppi di distribuzione → persone dei ruoli `DIST_…`.** Il Ponte legge i membri di ogni
  gruppo (`GET /v1/distributiongroups/{id}`, solo attivi o invitati) e le loro email dagli utenti del
  progetto (`GET /v2/projects/{id}/users`, per codice del profilo o per nome). Chi ha l'account SkyTower
  entra nel ruolo; chi no resta «in attesa dell'account» e ci entra da solo al primo accesso dal portale.
  Chi in Viewpoint non ha email si conta come «senza email» e non si porta. Nessun invito parte da qui.
- **Viewpoint si legge e basta.** Un secondo giro non tocca quello che c'è già e porta solo le novità.
- Le chiamate a SkyTower partono a nome di chi preme il pulsante: per creare i progetti serve un
  amministratore dell'organizzazione SkyTower. L'ultimo giro sta in `<DATA_DIR>/struttura/ultimo[-prova].json`.

## Dati del DMS e di Alyante per le altre app

Dal 23/12/2026 il Ponte è l'unico programma della suite che si collega a SQL Server: le altre app chiedono a lui
commesse, documenti, protocollo e anagrafiche invece di avere un collegamento proprio (contratto in
`shared/suite/CONTRATTI.md` § 16).

- Rotte `GET /api/suite/gestionali/...` (`src/rotte/suite-gestionali.js`): `stato`, `commesse`,
  `commesse/<codice>`, `commesse/<codice>/documenti`, `commesse/<codice>/riepilogo`,
  `commesse/<codice>/protocollo`, `anagrafiche`. Entra solo chi manda il token di servizio della suite
  (`X-Suite-Token`); stanno prima del gate SSO, ma il token non apre nient'altro del Ponte.
- Le query sono in `src/gestionali.js`: scritte qui, con i valori come parametri (`@codice`, `@cerca`, `@piva`),
  e passano da `leggiConParametri` di `src/sorgenti/sql.js`, quindi dalle stesse difese della sola lettura.
- Si usano gli stessi database e le stesse variabili della pagina Estrazione SQL (`TRAVASO_SQL_*`,
  `VISTE_DATABASE_ALYANTE`, `PROTOCOLLO_DATABASE`): niente da configurare in più.
- Dalle altre app: `suite_link.gestionali('commesse', { parametri: { cerca: '195' } })` (JS) o
  `suite_link.gestionali("commesse", parametri={"cerca": "195"})` (Python). Se il Ponte è spento lo accendono
  loro (`avvia.vbs`; con `PORTALE_APRE_BROWSER=1` il browser non si apre).
- Ogni richiesta va nel log del Ponte con l'utente per cui l'app chiede.
- Test: `test/suite-gestionali.test.js` (gate SSO acceso, database finto).

## Da Field View alla suite: pagina «Scarica da Field View»

Il percorso inverso: [public/fieldview.html](public/fieldview.html) è la pagina per gli
utenti. Tre scelte — progetto, periodo, quali form (solo controlli qualità, solo aperti) —
un bottone, e l'elenco dei form con **Scarica PDF** su ogni riga.

Dietro c'è [src/trimble/fieldview-lettura.js](src/trimble/fieldview-lettura.js), porting in
Node del client dell'SDK di riferimento (`FieldView_Viewpoint_Connect_POC/sdk`): stessi
servizi ASMX ma nella **variante JSON** (`FIELDVIEW_JSON_URL`), con lo stesso
`FIELDVIEW_TOKEN`. Operazioni: `GetProjectFormsList`, `GetFormPdf`, `GetProjectDetails`.

- Field View vuole un intervallo di date completo e di **tre mesi al massimo**: il controllo
  è fatto prima di chiamare (400 con un messaggio leggibile).
- Un errore dell'API non diventa mai «nessun form»: `Success: false`, fault e risposte in
  una forma non riconosciuta sono 502.
- Il progetto è un menu se `GetProjectDetails` elenca i progetti del token; se la chiamata
  non riesce resta il campo dove scrivere il codice (predefinito: `FIELDVIEW_PROJECT_ID`).
  La forma di quella risposta non è documentata nell'SDK: va verificata sul tenant.

Le stesse rotte servono alle altre app della suite (vedi tabella API).

### Bottoni «Vai a» verso le altre app

A destra nella barra delle pagine compaiono i collegamenti alle altre app, aperti in una
nuova scheda. Si decidono nel `.env`, senza toccare il codice
([src/rotte/collegamenti.js](src/rotte/collegamenti.js)):

- `APP_COLLEGATE=skytower,portale` — app della suite, per id: nome e indirizzo arrivano da
  `shared/suite` (`urlPubblico`, quindi sottodomini, porte e host della richiesta sono già giusti);
- `APP_COLLEGATE_EXTRA=Nome|http://indirizzo; Altro|https://…` — app fuori dal registro,
  come quelle sviluppate ad hoc. Solo indirizzi `http`/`https`.

Le voci scritte male non bloccano le altre: finiscono in `scartati` di `GET /api/collegamenti`.

### Pulsante dentro Viewpoint For Projects

[estensione-vfp/](estensione-vfp/) è un'estensione per Edge/Chrome che aggiunge un pulsante
accanto a ogni documento dell'elenco di Viewpoint For Projects e apre il Ponte (o un'altra
app, dalle opzioni) con `?vfp_id=&vfp_nome=&vfp_url=`. La pagina iniziale del Ponte mostra
il documento con cui si arriva. Installazione e limiti: [estensione-vfp/README.md](estensione-vfp/README.md).

### Scarico diretto da Viewpoint For Projects

Con `VFP_USERNAME` e `VFP_PASSWORD` nel `.env`, chi arriva dal pulsante trova **Scarica ed
elabora**: il server prende il file da Viewpoint e lo mette nella pipeline, come un PDF
caricato a mano ([src/trimble/vfp.js](src/trimble/vfp.js), [src/rotte/vfp.js](src/rotte/vfp.js)).
Senza credenziali resta l'avviso «scaricalo e trascinalo qui».

- **Accesso**, a scelta con `VFP_ACCESSO`:
  - `sts`: utente e password di Viewpoint (`VFP_USERNAME`/`VFP_PASSWORD`), come nell'SDK di
    riferimento; token solo in memoria. Conviene un utente tecnico: il server lavora con i *suoi*
    permessi, non con quelli di chi clicca. Prova del 21/12/2026: l'STS vero risponde **400**
    (non 401) anche a credenziali sbagliate, e il Ponte lo traduce in «credenziali rifiutate».
  - `trimble`: per gli account che entrano da **Trimble Construction One / Trimble ID**, che
    l'STS non accetta. Nel `.env` vanno `VFP_EMAIL` (la mail dell'account) e `VFP_CLIENT_ID`
    (+ `VFP_CLIENT_SECRET` se rilasciato) dell'applicazione registrata presso Viewpoint
    (support@4projects.com) con indirizzo di ritorno `VFP_REDIRECT_URI`
    (predefinito `http://localhost:3011/api/vfp/ritorno`). Il login si fa una volta dal
    pulsante «Accedi a Viewpoint» nelle pagine Trasferimento ed Estrazione (`/api/vfp/accesso`,
    OAuth2 authorization code + PKCE, dallo Swagger di Viewpoint): la password di Trimble si
    scrive solo nella pagina di Trimble. Il refresh token resta in `<DATA_DIR>/vfp-oauth.json`;
    se scade, la pagina ripropone il pulsante.
- **Percorso** (dallo Swagger pubblico, `<VFP_API_BASE>/swagger/docs/latest`): documento →
  revisione corrente → file principale (o il primo PDF) → indirizzo temporaneo → byte.
  Il token non viene mandato all'indirizzo temporaneo, che deve essere `https`.
- **Limiti**: solo PDF e `.p7m`, entro `MAX_PDF_MB`; il codice del documento deve essere
  quello delle API (un UUID). Lo scarico parte solo dal clic, mai dal solo indirizzo.
- **Non provato su Viewpoint vero**: i test girano contro un servizio finto. Da verificare
  alla prima prova: che l'STS accetti l'utente scelto e che il codice nell'indirizzo della
  pagina di Viewpoint sia lo stesso UUID delle API.

## Da fare prima della produzione

1. **PDF scansionati: ponte verso OCR Documenti fatto, da provare sui PCQ veri.** Sul corpus
   reale (`Desktop/Cosedil/trimble/pcq/`) **10 file su 11 non hanno livello di testo**: sono
   scansioni firmate. Dal 01/12/2026 (voce 54) le pagine scansionate le legge OCR Documenti
   (passo `ocr`, vedi [PDF scansionati](#pdf-scansionati-ocr-documenti)). Provato su PCQ di
   prova nativi trasformati in scansione: 6/6 controlli e 78/78 campi uguali al PDF nativo,
   dritti, di traverso e storti fino a 1 grado; con una scansione a 200 dpi e rumore da
   fotocopia 5/6 (PaddleOCR non vede il numero POS. «1»). **Manca la prova sui PCQ scansionati
   veri** (il corpus non è su questo PC: il percorso lo dà l'utente): copertine con firme e
   timbri, celle spuntate a mano, fotocopie sbiadite sono i casi da guardare.
2. **Le risposte dei controlli in Field View**: oggi sono dichiarate `AddForm` e i due
   allegati. Le operazioni per scrivere le risposte esistono nel WSDL
   (`Edit...QuestionAnswer`): vanno aggiunte a `OPERAZIONI` con i loro campi.
3. **Token e id reali** (`FIELDVIEW_*`), da provare sul tenant: finora nessuna chiamata
   e' uscita verso Trimble — i test girano contro un finto servizio locale.

## Avvio

```
avvia.bat        # o doppio click su avvia.vbs (senza finestra)
```

Manuale: `npm install` poi `npm start`. Interfaccia e API su `http://localhost:3011`.

Configurazione: copiare `.env.example` in `.env` (lo fa anche `avvia.bat`) e compilare le
credenziali Trimble. Senza credenziali l'app converte comunque, e il caricamento risponde 503.

| Variabile | Default | Effetto |
|---|---|---|
| `PORT` / `HOST` | `3011` / `127.0.0.1` | ascolto; `0.0.0.0` solo se serve in LAN |
| `MAX_PDF_MB` | `40` | limite per singolo PDF |
| `MAX_FILE` | `25` | quanti PDF per richiesta (la UI ne trascina anche molti) |
| `TRADUTTORE_DEFAULT` | `pcq-controlli` | traduttore usato se la richiesta non lo dice |
| `TRADUTTORI_DIR` | — | cartella extra di traduttori, fuori dal repo |
| `FORMATO_DEFAULT` | `fieldview` | formato usato se la richiesta non lo dice |
| `CONCORRENZA` | `2` | lavori elaborati insieme |
| `PONTE_OCR` | `1` | `0` = OCR automatico delle pagine scansionate spento (restano con l'avviso «serve OCR») |
| `DESTINAZIONE` | `fieldview` | `fieldview` (SOAP) · `connect` (REST) · `vfp` · `nessuna` |
| `FIELDVIEW_URL` | `eu.fieldview.trimble.com/…/API_FormsServices.asmx` | endpoint SOAP |
| `FIELDVIEW_TOKEN` | — | apiToken del servizio |
| `FIELDVIEW_JSON_URL` | `eu.fieldview.trimble.com/…/WebServices/JSON` | base dei servizi per le letture (elenco form, PDF) |
| `FIELDVIEW_SOAP` | `1.1` | `1.1` (SOAPAction) o `1.2` |
| `FIELDVIEW_*_ID` | — | valori predefiniti di AddForm |
| `FIELDVIEW_MAX_DOC_MB` | `15` | tetto per un file allegato a un form (15 MB è il massimo dichiarato da Trimble) |
| `VFP_USERNAME` / `VFP_PASSWORD` | — | utente di Viewpoint For Projects (per caricare deve poter scrivere) |
| `VFP_FOLDER_ID` | — | cartella di Viewpoint usata se la richiesta non ne indica una |
| `VFP_MAX_UPLOAD_MB` | `100` | tetto per un file caricato in Viewpoint |
| `SKYTOWER_MAX_FILE_MB` | `4096` | peso massimo di un file trasferito in SkyTower (uguale a `CDE_SUITE_UPLOAD_MAX_BYTES`, 4 GB in `skytower/avvia.bat`; una SkyTower online ne accetta 200 MB se non lo si alza) |
| `TRAVASO_PARALLELI` | `4` | quanti file il trasferimento porta insieme (1-16) |
| `VFP_MAX_FILE_MB` / `VFP_MULTIPART_MB` / `VFP_PARTE_MB` | `5000` / `100` / `32` | trasferimento: peso massimo di un file, soglia del caricamento a pezzi, peso di un pezzo |
| `VFP_TENTATIVI` / `VFP_ATTESA_MS` | `4` / `500` | guasti passeggeri di Viewpoint: tentativi in tutto e prima attesa (raddoppia) |
| `TRAVASO_RADICE` | — | cartella del server che la pagina Trasferimento può sfogliare e travasare; vuota = pagina spenta |
| `TRIMBLE_CLIENT_ID` / `TRIMBLE_CLIENT_SECRET` | — | applicazione registrata per Connect |
| `TRIMBLE_REDIRECT_URI` | `http://localhost:3011/api/trimble/ritorno` | indirizzo di ritorno del login, da registrare da Trimble |
| `TRIMBLE_API_BASE` | `app21.connect.trimble.com/tc/api/2.0` | regione dei progetti (Europa) |
| `TRIMBLE_FOLDER_ID` | — | cartella di Connect usata se la richiesta non ne indica una |
| `TRIMBLE_MAX_UPLOAD_MB` | `100` | tetto per un file caricato in Connect |
| `COSEDIL_SSO*` | vedi `shared/sso/README.md` | gate di accesso della suite |
| `DATA_DIR` | `data` | cartella dati (registri, login Trimble, log); relativa = dentro la cartella del Ponte |

### Stessa cartella su due PC

La cartella della suite può stare su due PC insieme (OneDrive): quello che tiene acceso il Ponte e uno di prova.
Il codice e quasi tutta la configurazione sono in comune; tre cose valgono per **una macchina sola** e hanno il
nome del PC (`%COMPUTERNAME%`, es. `WS-SVILUPPOIA`):

| Cosa | Comune | Di un PC | Perché non si condivide |
|---|---|---|---|
| Configurazione | `.env` | `.env.<NOMEPC>` | le password cifrate con DPAPI (`cripta-segreto.bat`) si decifrano solo sul PC che le ha cifrate |
| Dati | `data\` | `data-<NOMEPC>\` | due Ponti non devono scrivere negli stessi registri del protocollo, login e log |
| Python della firma | `shared\firma\.venv` | `shared\firma\.venv-<NOMEPC>` | un `.venv` contiene percorsi assoluti: su un altro PC risponde `No Python at ...` |

`.env.<NOMEPC>` si legge **prima** del `.env` (`fileProfiloPc` in `src/config.js`), quindi le sue righe vincono e
tutto il resto arriva dal `.env` comune. Ci vanno solo le righe che cambiano, per esempio:

```
DATA_DIR=data-WS-SVILUPPOIA
TRAVASO_SQL_PASSWORD=
PROTOCOLLO_AUTOMATICO=0
```

- `TRAVASO_SQL_PASSWORD=` vuota spegne l'avviso «non si decifra con questo utente Windows su questo PC»; poi
  `cripta-segreto.bat` su quel PC: quando il profilo esiste scrive lì, e il `.env` comune resta buono per l'altro.
- `PROTOCOLLO_AUTOMATICO=0` sul PC di prova: il giro automatico deve partire da un PC solo, altrimenti gli
  stessi documenti partono due volte.
- L'ambiente Python della firma lo crea da solo `shared\firma\installa.bat` (lo lancia `avvia.bat`) quando
  `.venv` c'è ma non parte: vedi `shared/firma/README.md`.
- All'avvio il log dice con cosa gira: `configurazione: .env.WS-SVILUPPOIA sopra .env — dati in …`.

Un PC senza `.env.<NOMEPC>` lavora come sempre con `.env`, `data\` e `.venv`. I file di un PC non vanno in git
(`.gitignore`: `.env.*`, `/data-*/`, `.venv-*/`). Test: `test/profilo-pc.test.js`.

## API

| Metodo | Rotta | Cosa fa |
|---|---|---|
| `GET` | `/api/salute` | stato del servizio, coda, Trimble configurato |
| `GET` | `/api/traduttori` | traduttori caricati, colonne, ed `errori` dei file scartati |
| `GET` | `/api/formati` | formati di uscita disponibili |
| `POST` | `/api/lavori` | multipart: uno o piu' campi `pdf` (PDF, anche firmato dentro, o busta firmata `.p7m` / `.tsd` / `.m7m`; `.p7s` da solo → `400`), + `traduttore?`, `formato?`, `opzioni?` (JSON) → `202` con `{lavoro, lavori[]}` — un lavoro per file |
| `GET` | `/api/lavori` | ultimi lavori + stato della coda |
| `GET` | `/api/lavori/:id` | record del lavoro (stato, passi, avvisi, esito) |
| `GET` | `/api/lavori/:id/estratto` | uscita grezza dell'estrazione (diagnostica) |
| `GET` | `/api/lavori/:id/artefatto` | scarica il file prodotto |
| `POST` | `/api/lavori/:id/carica` | consegna alla destinazione attiva; body `{formTemplateId?, projectId?, folderId?, forza?}` |
| `GET` | `/api/destinazione` | destinazione attiva e se e' configurata |
| `GET` | `/api/fieldview/operazioni` | operazioni SOAP note di Field View |
| `GET` | `/api/fieldview/stato` | letture da Field View configurate o no, progetto predefinito |
| `GET` | `/api/fieldview/progetti` | progetti visibili al token (`id`, `nome`) |
| `GET` | `/api/fieldview/form?progetto=&dal=&al=&criterio=&soloNc=&soloAperti=` | form del progetto nel periodo (date `AAAA-MM-GG`, max 3 mesi; `criterio`: `creato` · `stato` · `modificato`) → `{totale, form[]}` con `id`, `tipo`, `stato`, `dataStato`, `posizione`, `wbs[]`, `nonConformita`, `aperto` |
| `GET` | `/api/fieldview/form/:id/pdf` | PDF completo del form (azioni, commenti, allegati, storia degli stati) |
| `GET` | `/api/vfp/stato` | scarico da Viewpoint For Projects configurato o no |
| `POST` | `/api/lavori/da-vfp` | JSON `{document_id, traduttore?, formato?, opzioni?}`: scarica il file del documento da Viewpoint e crea il lavoro → `202`; `415` non PDF, `413` troppo grande, `503` senza credenziali |
| `GET` | `/api/vfp/cartelle?tipo=&id=` | un livello dell'archivio di Viewpoint: `{tipo, voci[{id, nome, tipo, destinazione}]}` |
| `POST` | `/api/vfp/documenti` | multipart `file` + `cartella_id?`, `sottocartella?` (percorso sotto la cartella, creato se manca), `titolo?`, `descrizione?`, `revisione?`, `note?`, `se_esiste?` → `201` `{esito, documento, file}` (`esito`: `creato` · `revisionato` · `completato`), `200` se `saltato`, `409` se c'è già e `se_esiste=errore` |
| `GET` | `/api/travaso/stato` · `/api/travaso/sorgente?percorso=&sistema=` | pagina Trasferimento: pronta o no, destinazioni (`sistemi[]`: pronta, motivo, finta) e lavoro in corso; sottocartelle di `TRAVASO_RADICE` con quanti documenti contengono |
| `GET` | `/api/travaso/cartelle?sistema=&tipo=&id=` | un livello della destinazione, per sceglierla (Viewpoint: aziende > sedi > progetti > cartelle; SkyTower: commesse > cartelle) |
| `POST` | `/api/travaso/anteprima` · `/api/travaso/avvia` · `/api/travaso/ferma` | JSON `{sistema?: vfp|skytower, sorgente, tipo: progetto|cartella, id, sotto?}`: cosa partirebbe (nuovi, cambiati, già trasferiti) · avvia (`202`, `409` se ce n'è già uno) · ferma dopo il file in corso |
| `GET` | `/api/travaso/rapporto.csv` | rapporto dell'ultimo trasferimento |
| `GET` | `/api/travaso/sql/stato` · `/api/travaso/sql/tabelle` · `/api/travaso/sql/colonne?tabella=` | origine «Database SQL» (solo lettura): server, database, permessi dell'utente SQL (`soloLettura`) · tabelle e viste · colonne |
| `POST` | `/api/travaso/sql/query` · `/api/travaso/sql/anteprima` | `{query}`: colonne e prime 20 righe di una query `SELECT`/`WITH` (il resto → `400`) · `{scelta}`: come arrivano le prime righe e quante hanno problemi. Anteprima e avvio del trasferimento accettano `{origine: 'sql', scelta: {tabella | query, colonnaFile, colonneCartelle[], colonnaTitolo?, filtro?}}` al posto di `sorgente` |
| `GET` · `POST` · `DELETE` | `/api/estrazione/query` · `/api/estrazione/query/:id` | query salvate della pagina «Estrazione SQL»: elenco · `{id?, nome, query, formato}` salva (solo `SELECT`/`WITH`, il resto → `400`) · elimina |
| `POST` | `/api/estrazione/esegui` · `/api/estrazione/file` | `{query}`: colonne e prime 500 righe · `{query, formato: xlsx|csv|json, nome}`: il file da scaricare |
| `POST` | `/api/estrazione/carica` | `{sistema?: vfp|skytower, query, formato, nome, tipo: progetto|cartella, id, sotto?}`: il risultato come file su Viewpoint For Projects (predefinito) o SkyTower → `201 {sistema, esito, documento, file, righe, troncato}` |
| `GET` | `/api/estrazione/cartelle?sistema=&tipo=&id=` | un livello della destinazione per scegliere dove caricare (Viewpoint: aziende > sedi > progetti > cartelle; SkyTower: commesse > cartelle) |
| `POST` | `/api/fieldview/form/:id/documenti` · `/api/fieldview/risposte/:id/documenti` | multipart `file`: allega il file al form o alla risposta → `201` |
| `GET` | `/api/trimble/accesso` · `/api/trimble/ritorno` | login a Trimble Connect dal browser (una volta) |
| `POST` | `/api/trimble/file` | multipart `file` + `cartella_id?` → `201` `{fileId, versionId, uploadId, stato}` |
| `GET` | `/api/collegamenti` | bottoni «Vai a»: `{collegamenti[{id, nome, url}], scartati[]}` da `APP_COLLEGATE` e `APP_COLLEGATE_EXTRA` |
| `GET` | `/api/trimble/stato` | credenziali Connect valide o no, senza caricare niente |
| `GET` | `/api/trimble/progetti` · `/api/trimble/cartelle?projectId=&parentId=` | progetti (`id`, `name`, `rootId`) e contenuto di una cartella (`type`: `FOLDER` · `FILE`) |
| `GET` | `/api/skytower/commesse` | commesse del registro della suite unite a quelle di SkyTower (`skytower: true/false`, `avviso` se SkyTower non risponde) |
| `GET` | `/api/skytower/documenti?commessa=&q=&area=` | documenti pubblicati della commessa in SkyTower, con `pdf: true/false` e `firmato` (busta `.p7m` / `.tsd` / `.m7m`, conta come PDF; `.p7s` escluso) |
| `POST` | `/api/lavori/da-skytower` | JSON `{revision_id, traduttore?, formato?, opzioni?, filename?, revision_code?, identifier?}`: scarica il file della revisione da SkyTower e crea il lavoro come con l'upload → `202` |

Esempio:

```bash
curl -F pdf=@pcq1.pdf -F pdf=@pcq2.pdf -F formato=fieldview http://localhost:3011/api/lavori
curl http://localhost:3011/api/lavori/<id>
curl -OJ http://localhost:3011/api/lavori/<id>/artefatto
curl -X POST -H "content-type: application/json" -d "{}" \
     http://localhost:3011/api/lavori/<id>/carica
```

Errori: sempre `{ "errore": "...", "dettaglio"?: "..." }`. `400` richiesta sbagliata,
`404` lavoro inesistente, `409` stato incompatibile (file non pronto, già caricato),
`413` PDF troppo grande, `502` errore restituito da Trimble, `503` destinazione non configurata.

## Documenti da SkyTower

I PCQ e i computi stanno già nel CDE della suite: nella pagina, sotto la zona di
trascinamento, *«Oppure prendi un documento da SkyTower»* elenca le commesse
(registro `shared/suite/commesse.json` + progetti SkyTower con codice commessa),
i PDF pubblicati di quella scelta, e *Elabora* li manda nella stessa pipeline
dell'upload. Le chiamate usano il token di servizio di `shared/suite`
(`suite_link.js`, `SUITE_TOKEN` / `shared/suite/.token`, `SUITE_URL_SKYTOWER`);
il lavoro ricorda `skytower.revision_id`. SkyTower spenta = elenco dal solo
registro e un avviso, mai un errore 500 (`src/rotte/skytower.js`).

## PDF firmati digitalmente (.p7m, .tsd, .m7m, PDF firmati dentro)

Dal 06/11/2026 l'upload e "Da SkyTower" accettano le buste CAdES `.p7m` (per estensione o
per contenuto); dal 01/12/2026 (voce 122) anche le buste con la marca temporale `.tsd`
(RFC 5544) e `.m7m` (Dike/ArubaSign) e i PDF con la firma dentro (PAdES).

**Buste (`.p7m`, `.tsd`, `.m7m`).** Il lavoro nasce con `busta: {nome, byte, file}`: la busta
si salva così com'è in `origine.<estensione vera>` (`origine.p7m`, `origine.tsd`,
`origine.m7m`; una busta riconosciuta solo dal contenuto resta `origine.p7m`), il nome
interno sta in `busta.file` (i lavori di prima, senza, hanno `origine.p7m`). La pipeline ha
un passo `firma` prima dell'estrazione (`src/firma.js` → motore comune `shared/firma`,
CONTRATTI §10): passa al motore il nome vero del file, apre la busta, verifica la firma
(catena fino agli enti qualificati eIDAS, revoca, marca temporale, anche quella esterna
della `.tsd`/`.m7m`), scrive `origine.pdf` e salva la sintesi in `firma` (`esito` valida /
non valida / da verificare, `riepilogo`, `formato`, `firme[]` con `note` e `marcaEsterna`,
`marche[]`). Il resto della pipeline non cambia; l'artefatto prende il nome del PDF
contenuto. Firma non valida = segnalazione nella riga, non errore. Motore assente o busta
rotta = lavoro in errore con un messaggio leggibile. «Rielabora» riparte dalla busta e rifà
la verifica.

**PDF firmati dentro (PAdES).** Sono `.pdf` qualunque all'ingresso: la pipeline li riconosce
dal contenuto (`/ByteRange`, `ePdfFirmato`) e fa il passo `firma` sul PDF stesso, senza
cambiarlo: `pdfFirmato: true` e la stessa sintesi in `firma` (`formato: 'pades'`). Qui un
errore del motore **non ferma** il lavoro: il passo resta `avviso`, il motivo va in
`avvisoFirma` e in testa a `risultato.avvisi`, e la traduzione va avanti. Un PDF senza
firma non chiama il motore.

**Firme staccate (`.p7s`).** Da sole non si traducono (il documento è un file a parte):
upload e "Da SkyTower" le rifiutano con *«Firma staccata .p7s: serve anche il documento
firmato. Caricare la busta .p7m oppure il PDF»*; l'elenco di SkyTower le esclude.

`avvia.bat` installa `shared\firma` in sottofondo se manca `shared\firma\.venv`, o se c'è ma è di un altro PC e
non parte (in quel caso nasce `.venv-<NOMEPC>`, vedi «Stessa cartella su due PC»).

## PDF scansionati: OCR Documenti

Dal 01/12/2026 (voce 54) le pagine senza livello di testo non restano vuote: le legge **OCR
Documenti**, che fa girare PaddleOCR una volta sola per tutta la suite (rotta di suite
`POST /api/suite/ocr`, `shared/suite/CONTRATTI.md` §13). Codice in `src/pipeline/ocr.js`.

* **Quali pagine.** `estrai()` segna `scansione: true` le pagine con meno di 40 caratteri (le
  stesse dell'avviso «probabile scansione, serve OCR»); `origine.senzaTesto` le conta. Se ce
  n'è almeno una la pipeline fa il passo **`ocr`** fra estrazione e traduzione: manda il PDF
  intero con il token di servizio e `?pagine=` = ultima pagina scansionata (le pagine native
  tornano `nativa: true` senza OCR) e rimpiazza solo le pagine scansionate.
* **Accensione.** `suite_link.accendi('ocr')` accende OCR Documenti se è spento (~15-20 s, senza
  browser) e lui si rispegne da solo 2 minuti dopo l'ultima richiesta. Se la connessione cade
  (succede alla prima richiesta subito dopo l'accensione) si riprova una volta dopo 5 s.
* **Coordinate.** I blocchi `{testo, conf, x, y, w, h}` arrivano in pixel dell'immagine resa a
  ~300 dpi, già raddrizzata della `rotazione`. Diventano elementi come quelli di pdfjs: punti
  PDF, y = linea di base dal basso (al 83% dell'altezza del riquadro, misurato), scala = lato
  lungo dell'immagine / lato lungo della pagina. La pagina che vede il traduttore è quella
  **raddrizzata**: dopo una rotazione di 90/270 gradi larghezza e altezza sono scambiate
  rispetto al PDF. Il foglio storto nello scanner (fino a ±3 gradi) si raddrizza qui: l'angolo
  si stima dai centri dei blocchi (quello che mette più testi alla stessa altezza) e le
  coordinate ruotano attorno al centro della pagina; resta in `pagina.ocr.inclinazione`.
  Il traduttore non sa niente dell'OCR: riceve righe ed elementi come da un PDF col testo.
* **Cosa resta nel lavoro.** `origine.ocr = {stato, pagine, richieste, conf, avviso}` (stato
  `letto`, `vuoto`, `spento`, `non acceso`, `errore`); in `estratto.json` ogni pagina letta ha
  `ocr: {conf, rotazione, inclinazione, blocchi}`. Negli avvisi l'avviso «serve OCR» della
  pagina letta sparisce e al suo posto c'è *«pagina N letta con l'OCR (confidenza media X%):
  ricontrollare i valori prima della consegna»*, con le pagine sotto l'80% elencate. La pagina
  mostra il bollino verde **letto con OCR** accanto a **N scan** e un trattino in più fra i passi.
* **Mai bloccante.** OCR Documenti spento e non accendibile, worker PaddleOCR assente, risposta
  strana: passo `ocr` giallo (`avviso`), le pagine restano senza righe con l'avviso di prima più
  il perché (*«OCR Documenti non si è acceso …: pagina 1 scansionata non letta — Rielabora
  quando è acceso»*), il lavoro arriva a **pronto**. `PONTE_OCR=0` spegne tutto: nessun passo,
  solo l'avviso *«OCR automatico spento (PONTE_OCR=0)»*.
* **Traduttore PCQ.** La sigla della tipologia letta `|`, `l`, `1` o `!` da sola diventa `I`
  (`sistemaSigle`); se nessun controllo esce dalle pagine lette con l'OCR l'avviso lo dice
  invece di chiedere l'OCR.

Prova dal vivo del 01/12/2026 (OCR Documenti vero, GPU; PCQ di prova nativo da 6 controlli reso
in immagine e rifatto PDF di sole immagini): 300 dpi dritto, di traverso (90 gradi), storto di
0,4 e di 1 grado → 6/6 controlli, 78/78 campi e testata uguali al nativo, confidenza 99%, ~0,8 s
a pagina con OCR Documenti acceso. Prima del raddrizzamento lo storto di 1 grado dava 0 controlli
e quello di 0,4 metteva i riferimenti nella colonna accanto. 200 dpi con rumore: 5/6 (il «1» del
POS. non viene letto). Mini PCQ dei test: 2/2, 26/26.

## Dove si mette mano

| Serve | File |
|---|---|
| nuovo tipo di documento | un file in `src/pipeline/traduttori/` (o in `TRADUTTORI_DIR`): nient'altro |
| nuovo formato di uscita | `src/pipeline/rendi.js` → una voce in `FORMATI` |
| nuova operazione Field View | una voce in `OPERAZIONI` in `src/trimble/fieldview.js` |
| altra destinazione | `src/destinazione.js` (dispatcher) |
| regole di validazione | `esegui()` del traduttore: tutto ciò che finisce in `avvisi` |

Aggiungere un traduttore non tocca API, coda, archivio e UI: il registro le alimenta da solo.

## Struttura

```
server.js              express + gate SSO + gestore errori
src/config.js          .env -> CONFIG (l'ambiente vince sul file)
src/archivio.js        un lavoro = una cartella in data/lavori/<id>
src/coda.js            coda in processo, concorrenza da CONFIG
src/pipeline/estrai.js PDF -> righe con coordinate
src/pipeline/traduci.js registro dei traduttori: contratto, scoperta, validazione
src/pipeline/tabella.js  bande delle colonne e blocchi delle righe (moduli a tabella)
src/pipeline/traduttori/ PUNTO DI INNESTO: un file = un traduttore (_modello.js = scheletro)
src/pipeline/formati/    uscite dedicate (fieldview = spec template Field View)
tools/verifica-traduttore.mjs  collaudo di un traduttore consegnato
src/pipeline/rendi.js  record -> file (xlsx, csv, json)
src/pipeline/index.js  i tre passi (più "firma" per i PDF firmati e "ocr" per le scansioni), con lo stato aggiornato dopo ciascuno
src/pipeline/ocr.js    pagine scansionate: ponte verso OCR Documenti (accensione, blocchi -> elementi in punti, raddrizzamento)
src/firma.js           PDF firmati (.p7m, .tsd, .m7m, PAdES): ponte verso shared/firma (apre la busta, verifica la firma)
src/destinazione.js    dove va il file: fieldview | connect | nessuna
src/trimble/fieldview.js  client SOAP di Field View (operazioni dichiarate)
src/trimble/client.js  Trimble Connect: login, rinnovo del permesso, cartelle, caricamento file
src/trimble/vfp.js     Viewpoint For Projects: scarico, navigazione, caricamento in cartella
src/rotte/             API HTTP
public/                UI: trascinamento multiplo, barra per file, stato dei lavori
```

Lo stato dei lavori sta su disco, la coda in RAM: al riavvio i lavori rimasti `in_corso`
tornano `in_coda` e ripartono da soli.

Le scritture di `stato.json` sono **in fila per lavoro** e la `rename` viene ritentata:
con piu' PDF in lavorazione insieme e la UI che interroga lo stato, su Windows la
rinomina fallisce se qualcuno tiene il file aperto anche solo in lettura (EPERM).

## Test

```
npm test                             # node --test: 208 test (12 sui PDF firmati, test/firma.test.js; 11 sull'OCR, test/ocr.test.js)
npm run verifica-traduttore -- <file.js> [pdf]   # collaudo di un traduttore consegnato
```

Le API girano con `COSEDIL_SSO=off` e senza credenziali Trimble: nessun tenant viene toccato.
I test dell'OCR usano un OCR Documenti finto (`dipendenzeOcr`): nessun programma viene acceso.

## Integrazione con il portale — solo amministratori

L'app è registrata nel portale con id `trimble` (`APPS` in `portale/server.js`, porta 3011,
`launch: 'avvia.vbs'`) ed è **riservata agli amministratori**. Il blocco è doppio, di proposito:

| Livello | Dove | Effetto per un non-admin |
|---|---|---|
| card della home | `adminOnly: true` nel registro `APPS` | l'app non compare in `/api/apps`, `/api/stato`, assistente e non è avviabile: risposte come se non esistesse |
| gate dell'app | `cosedilSSO({ app: 'trimble', adminOnly: true })` in [server.js](server.js) | URL diretto `http://host:3011` → 403, anche a portale acceso |

Admin = ruolo `admin` in `portale/data/utenti.json`, oppure elevato per IP con una regola
`portale` (o `*`) in `portale/data/ip-admin.json`. Le regole per IP valgono ai nuovi accessi:
chi è già collegato deve rifare login.

Icona della card: voce `trimble` in `portale/assets/js/index.js`.
