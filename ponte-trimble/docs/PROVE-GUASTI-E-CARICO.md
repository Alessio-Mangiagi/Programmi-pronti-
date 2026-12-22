<!-- "><(((º> sabusabu <º)))><" -->
# Trasferimento verso Viewpoint: prove di guasto e di carico

Prove del 16/12/2026 sul trasferimento di cartelle verso Viewpoint For Projects (pagina
«Trasferimento» e `npm run travasa`). Servono a decidere **come organizzare il trasferimento
massivo** e a sapere **cosa succede quando qualcosa va storto**.

## In breve

- Le prove hanno trovato **16 problemi**, tutti corretti. I più gravi:
  - file sopra i 100 MB rifiutati;
  - un file da 250 MB occupava 650 MB di memoria;
  - nessun nuovo tentativo dopo un errore passeggero;
  - note troppo lunghe che Viewpoint vero avrebbe rifiutato.
- Dopo le correzioni:
  - **20.000 file** passano senza errori e con il server sempre reattivo;
  - un **file da 1 GB** usa la stessa memoria di uno da 250 MB (125 MB);
  - sotto **guasti continui**, 2.999 file su 3.000 passano al primo giro e l'ultimo al secondo, senza doppioni.
- **A Trimble non è arrivato niente**: tutte le prove girano contro un Viewpoint finto su questo PC. I tempi
  veri dipendono dalla rete e da come risponde Viewpoint: vanno misurati alla prima prova reale
  (lista in fondo).

## Come è stato provato

Il **Viewpoint finto** (`strumenti-prova/viewpoint-finto.mjs`) risponde come le API pubbliche di
Viewpoint. Per queste prove è diventato più severo:

- **guasti a comando**: errori del servizio (500), «troppe richieste» (429), token scaduto,
  documento modificato da altri nello stesso momento (412), caricamenti rifiutati, connessione che
  cade a metà, risposte lentissime. Sono a contatore, non a caso: una prova che fallisce si ripete
  identica;
- **limiti dei campi** dello Swagger (nome 100 caratteri, note 50, descrizione 200): un campo troppo
  lungo fa rifiutare la richiesta, come farebbe Viewpoint vero;
- **latenza di rete** simulata, per misurare l'effetto della distanza da Trimble.

I file di prova stanno nella cartella temporanea di Windows, non nel progetto, perché il progetto
è dentro OneDrive.

## Guasti: cosa succede ora

| Cosa va storto | Cosa fa il Ponte | Provato |
|---|---|---|
| Viewpoint risponde «errore interno» (500, 502, 503, 504) | riprova da solo fino a 4 volte, aspettando 0,5 s poi 1, 2, 4 s | sì |
| Viewpoint risponde «troppe richieste» (429) | aspetta quanto dice Viewpoint, poi riprova | sì |
| La connessione cade a metà caricamento | riprova il file con un indirizzo nuovo | sì |
| Viewpoint non risponde per molto tempo | chiude la richiesta dopo 30 s e riprova | sì |
| Viewpoint resta giù più a lungo | il file risulta «non riuscito» con il motivo; il giro dopo lo completa | sì |
| Il token scade durante il trasferimento | rifà l'accesso **una volta**, anche con più file in corso | sì |
| Qualcuno modifica lo stesso documento nello stesso momento | rilegge il documento e riprova | sì |
| File grande (oltre 100 MB) | lo carica a pezzi da 32 MB; un pezzo perso si riprova da solo | sì, 12 MB a pezzi da 5 MB e 1 GB |
| File oltre il peso massimo (5 GB) | rifiutato prima di cominciare, gli altri passano | sì |
| File vuoto (0 byte) | saltato e segnalato già nell'anteprima | sì |
| File aperto da un altro programma, o spostato durante il trasferimento | «non riuscito» con il motivo in parole, gli altri passano | sì |
| File modificato mentre lo si carica | non viene segnato come fatto: il giro dopo lo ricontrolla | sì |
| Due file che differiscono solo per l'estensione (`Tavola.pdf`, `Tavola.dwg`) | due documenti distinti, non uno revisione dell'altro | sì |
| Nomi oltre 100 caratteri | accorciati; se due coincidono, distinti con una sigla | sì |
| Note, descrizioni, sigle di revisione troppo lunghe | accorciate ai limiti di Viewpoint | sì |
| Trasferimento fermato a metà | ripartendo riprende da dov'era, senza doppioni | sì |
| Registro rovinato (PC spento mentre lo scriveva) o cancellato | messo da parte; i file già in Viewpoint vengono riconosciuti e non ricaricati | sì |
| Molte sottocartelle nuove con più file insieme | ogni cartella creata una volta sola | sì |
| Rifare il trasferimento senza modifiche | niente riparte: «già tutto trasferito» | sì |

## Carico: le misure

Viewpoint finto sullo stesso PC, quindi senza rete. Quattro file per volta. La **memoria** è il
picco usato dal server del Ponte. Il **blocco** è il tempo più lungo in cui il server non avrebbe
potuto rispondere a nessuno: sotto i 100 ms la pagina resta fluida.

| Prova | File | Peso | Prima: tempo | Prima: memoria | Prima: blocco | Ora: tempo | Ora: memoria | Ora: blocco |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| file piccoli | 3.000 | 59 MB | 70 s | 227 MB | 77 ms | **29 s** | **105 MB** | 35 ms |
| file medi (5 MB) | 100 | 500 MB | 3,6 s | 224 MB | 18 ms | 2,7 s | 203 MB | 12 ms |
| file grande (250 MB) | 6 | 250 MB | **non caricato** | 650 MB | 547 ms | 1,4 s | **124 MB** | 15 ms |
| file enorme (1 GB) | 1 | 1 GB | non caricato | — | — | 5,1 s | **125 MB** | 18 ms |
| cartelle annidate | 400 | 3 MB | 7,0 s | 393 MB | 44 ms | **1,7 s** | 305 MB | 13 ms |
| tanti file (8 per volta) | 20.000 | 20 MB | — | — | — | 202 s | 166 MB | 145 ms |

**Secondo giro** (tutto già portato): 20.000 file in 1,2 s, 500 MB in meno di un decimo di secondo.
Prima rileggeva tutti i file per intero.

### Il fattore che conterà davvero: la distanza da Trimble

In locale una chiamata dura un millisecondo; verso Trimble ne durerà decine o centinaia. Ogni
documento nuovo richiede 5 chiamate più il caricamento. Con **100 ms** per chiamata, 300 file:

| File portati insieme | Tempo | File al secondo |
|---:|---:|---:|
| 1 (com'era prima) | 145 s | 2,1 |
| 4 (predefinito) | 39 s | 7,8 |
| 8 | 19 s | 15,4 |

Portarne di più insieme aiuta, ma Viewpoint potrebbe rispondere «troppe richieste» oltre una
certa soglia, che non conosciamo. Si regola con `TRAVASO_PARALLELI` (da 1 a 16).

### Sotto guasti continui

3.000 file con un errore 500 ogni 20 chiamate, un «troppe richieste» ogni 50, un caricamento
rifiutato ogni 15 e una connessione caduta ogni 40:

- **2.999 file passano al primo giro** (107 s invece di 29);
- 1 file non passa nemmeno al quarto tentativo e lo dice («ricerca del documento → HTTP 500»);
- il giro successivo lo completa;
- **nessun documento doppio**.

## I 16 problemi trovati e corretti

Difetti del codice che c'era già:

1. **File sopra i 100 MB rifiutati.** Ora si caricano a pezzi, fino a 5 GB (`VFP_MAX_FILE_MB`).
2. **Memoria pari al peso del file.** Un file da 250 MB occupava 650 MB e bloccava il server per mezzo
   secondo. Ora il file si legge a pezzi e la memoria non dipende dal peso.
3. **Nessun nuovo tentativo.** Un errore passeggero di Viewpoint faceva perdere il file. Ora 4
   tentativi con attesa crescente (`VFP_TENTATIVI`, `VFP_ATTESA_MS`).
4. **Note col percorso del file.** Viewpoint accetta 50 caratteri di note: con un percorso lungo, il
   documento sarebbe stato rifiutato da Viewpoint vero. Il vecchio finto non controllava, quindi non
   si vedeva. Ora la nota è fissa e tutti i campi sono accorciati ai limiti dello Swagger.
5. **Nomi oltre 100 caratteri** rifiutati per lo stesso motivo. Ora accorciati.
6. **Omonimi con estensione diversa.** `Tavola.pdf` e `Tavola.dwg` diventavano lo stesso documento,
   con il secondo come revisione del primo.
7. **Un file alla volta.** Con la rete di mezzo, 2 file al secondo. Ora 4 insieme (regolabile).
8. **Secondo giro lento.** Rileggeva e ricalcolava l'impronta di ogni file: su un archivio di
   centinaia di GB, ore solo per scoprire che non c'era niente da fare. Ora confronta peso e data,
   e rilegge solo i file cambiati.
9. **Registro riscritto a ogni file.** Il costo cresceva con l'archivio. Ora si scrive ogni 2 secondi
   e alla fine.
10. **Registro perso o rovinato.** Ogni file veniva ricaricato come nuova revisione, raddoppiando
    tutto. Ora i file già in Viewpoint (stesso nome e peso) vengono riconosciuti.
11. **File vuoti** davano errore. Ora vengono saltati e segnalati prima di partire.
12. **File modificato durante il caricamento.** Veniva segnato come fatto, con il contenuto preso a
    metà. Ora si ricontrolla al giro dopo.
13. **Risposta persa dopo una creazione riuscita.** Il nuovo tentativo trovava il documento già
    esistente e dava errore. Ora lo riconosce e prosegue.
14. **Lettura dei byte con `fetch`.** La memoria cresceva a ogni caricamento grande: 412 MB per 2 GB.
    Ora il caricamento usa una richiesta diretta: 167 MB per gli stessi 2 GB.

Difetti emersi aggiungendo i file in parallelo, trovati dalle prove prima di arrivare in uso:

15. **Token scaduto con più file in corso.** Ogni file rifaceva l'accesso per conto suo. Ora l'accesso
    è uno solo.
16. **Cartelle nuove create due volte** da file della stessa cartella partiti insieme. Inoltre la
    copia del registro rovinato veniva trasferita come se fosse un documento.

## Come organizzare il trasferimento massivo

1. **Una commessa alla volta**, cioè una cartella per volta. Ogni commessa ha il suo registro e il
   suo rapporto, si può fermare e riprendere da sola, e un problema resta confinato lì.
2. **Prima una commessa pilota piccola** (qualche centinaio di file), poi controllo a occhio in
   Viewpoint: cartelle, nomi, file che si aprono.
3. **Sempre l'anteprima** prima di avviare: dice quanti documenti sono nuovi, quanti cambiati,
   quanti vuoti o troppo grandi.
4. **Partire con 4 file per volta.** Se nel log (`data/app.log`) non compaiono «troppe richieste»,
   salire a 8.
5. **Le commesse grosse di notte**, o comunque fuori dall'orario di ufficio: occupano la banda in
   uscita.
6. **Alla fine di ogni commessa, il rapporto.** Se ci sono file non riusciti, «Riprova» rifà solo
   quelli.
7. **Esportazione del DMS sul disco del server** del Ponte (dentro `TRAVASO_RADICE`), e nessuno la
   tocca mentre il trasferimento gira.

**Stima dei tempi**, da rifare con le misure vere. Comanda il più lento dei due:

- **la banda in uscita**: 100 GB a 50 Mbit/s sono circa 4 ore e mezza;
- **il numero di file**: con 8 file per volta e 100 ms per chiamata, circa 15 al secondo, quindi
  50.000 file in circa un'ora.

## Anche verso SkyTower

Dal 16/12/2026 la stessa pagina porta le cartelle anche in **SkyTower**. Le stesse prove di
guasto girano contro uno SkyTower finto (`test/travaso-skytower.test.js`): errori passeggeri,
risposta persa dopo un salvataggio riuscito (né documenti né revisioni doppie), registro
perso, limite di peso, commessa inesistente. Differenza che conta per i volumi: verso SkyTower
un file passa tutto in una richiesta, quindi **al massimo 200 MB** per file; i file più grandi
vanno caricati da SkyTower.

## Prova reale verso SkyTower (17/12/2026)

SkyTower vero installato su questo PC (`cde dev`: database e archivio file locali), progetto
di prova `PPT01` «Prova Ponte Trimble» con commessa `PROVA-PONTE`, utente tecnico
`ponte.trimble@cosedilspa.com` (Progettista, solo su quel progetto, non può entrare dal sito).
Ponte acceso normalmente sulla porta 3011, archivio di prova fuori da OneDrive.

| Prova | Risultato |
|---|---|
| Il Ponte vede SkyTower come vero (non «di prova») e la sola commessa del progetto di prova | sì |
| Primo trasferimento di una commessa: 32 documenti, 10 MB | 32 creati in 10 s; 14 cartelle; tutti WIP con nome a norma |
| Controllo dall'altra parte (amministratore di SkyTower, non tramite il Ponte) | 32 documenti; 6 file scaricati identici agli originali |
| Secondo giro senza modifiche | 32 «già presenti», niente caricato |
| Un file modificato | 1 revisione (P01.01 → P01.02 dello stesso documento), 31 fermi |
| File da 150 MB | arrivato in circa 6 s, identico all'originale dopo l'antivirus |
| File da 210 MB (oltre i 200 di SkyTower) | segnalato già nell'anteprima, fermato con il motivo, gli altri passano |
| Archivio intero: 98 file, 390 MB, 4 per volta | 97 creati + 1 fermato (quello da 210 MB) in 56 s: 1,8 file/s, 7 MB/s |

Nel log di SkyTower compaiono errori del **suo** worker, non del trasferimento: non riesce a
fare le anteprime dei `.dwg` (manca il convertitore gratuito ODA File Converter,
`CDE_DWG_CONVERTER_CMD`) e dei finti `.ifc` (byte casuali, non modelli). Con file veri e il
convertitore installato spariscono.

Trovati e corretti in SkyTower durante l'installazione: `installa.bat` non installava le
dipendenze di sviluppo (`pgserver`, `moto`) che servono ad `avvia.bat`, quindi l'installazione
finiva «completata» ma SkyTower non partiva; il comando per gli account personali crea
amministratori della piattaforma, che la suite rifiuta: per l'utente tecnico c'è ora
`cde utente-tecnico`.

## Cosa non è provato

- **Viewpoint vero**: soglia delle «troppe richieste», tempi di risposta, elaborazione e antivirus
  dei file dopo il caricamento.
- **Una cartella di rete** (condivisione Windows) come partenza: è più lenta del disco locale.
- **Riavvio del server durante un trasferimento.** Il lavoro in corso si perde e va riavviato dalla
  pagina; del registro si perdono al massimo gli ultimi 2 secondi, e quei file vengono riconosciuti
  in Viewpoint.
- **Due server del Ponte sulla stessa cartella nello stesso momento**: non è protetto, e non va fatto.
- **La pagina su un trasferimento da 20.000 file**: mostra solo gli ultimi 300; il rapporto completo
  si scarica.

## Rifare le prove

```
npm test                                                   # 138 test, compresi i 15 dei guasti (test/guasti.test.js)
npm run prova-carico                                       # quattro scenari di base
npm run prova-carico -- --scenario rete --latenza 100 --paralleli 8
npm run prova-carico -- --scenario piccoli --guasti ogni500=20,putRotti=15
npm run prova-carico -- --scenario tanti --paralleli 8     # 20.000 file, circa 4 minuti
npm run prova-carico -- --scenario enorme                  # un file da 1 GB
```

## Lista per il test reale

Gli strumenti sono pronti: manca la prova con Viewpoint vero. Le credenziali vanno solo nel file
`.env` del PC del Ponte, **mai in chat né in un messaggio**.

**A. In Viewpoint, come amministratore**

1. Creare un **utente tecnico** solo per il Ponte, con accesso a utente e password. Da verificare: se
   l'organizzazione usa l'accesso unico Trimble (Trimble ID) o la verifica in due passaggi,
   l'accesso del Ponte con utente e password potrebbe non funzionare per quell'utente.
2. Creare un **progetto di prova** (es. «PROVA PONTE TRIMBLE»), oppure una cartella di prova dentro un
   progetto esistente.
3. Dare all'utente il permesso di **scrittura solo lì**.
4. Annotare la **regione**: l'indirizzo che si vede nel browser dice se è Europa, Regno Unito o altro.

**B. Sul PC del Ponte**

5. Creare il file `.env` (lo crea `avvia.bat` al primo avvio) e compilare `VFP_USERNAME` e
   `VFP_PASSWORD`.
6. Se la regione **non** è Europa: dirmelo prima. Gli indirizzi `VFP_STS_URL` e `VFP_API_BASE` sono
   impostati per l'Europa.
7. In `TRAVASO_RADICE` mettere una cartella con **5-10 documenti veri ma non riservati**. Per la prima
   prova impostare `TRAVASO_PARALLELI=2`.
8. Avviare il Ponte (`avvia.bat`) e aprire la pagina «Trasferimento».

**C. La prova, in ordine**

9. La pillola in alto deve dire **«Viewpoint collegato»** in verde, non «Viewpoint di prova».
10. Al passo 2 devono comparire la vostra azienda e i progetti: vuol dire che l'accesso funziona. Se
    compare un errore, mandarmelo così com'è.
11. Trasferire la cartella e controllare in Viewpoint: cartelle, nomi dei documenti, file che si
    aprono.
12. Modificare un file e ritrasferire: in Viewpoint deve comparire una **nuova revisione**.
13. Ritrasferire senza modifiche: la pagina deve dire «già tutto trasferito».
14. Un file **sopra i 100 MB**: deve arrivare e aprirsi (passa a pezzi).
15. **Prova di velocità** con 200-500 file: annotare il tempo che mostra la pagina.

**D. Cosa mandarmi**

- i messaggi di errore così come compaiono;
- il rapporto CSV («Scarica il rapporto»);
- dal file `data/app.log`, le righe con `AVVISO` o `ERRORE`, soprattutto quelle con «riprovo»;
- il tempo della prova di velocità.

Con questi dati si tarano `TRAVASO_PARALLELI` e le attese, e si stima la durata del trasferimento
completo.

**E. Dopo, non bloccante**

- token di Field View;
- applicazione registrata per Trimble Connect;
- da TeamSystem: come si esportano i documenti dal DMS di CPM.
