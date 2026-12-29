<!-- "><(((º> sabusabu <º)))><" -->
# Cosa si può fare con le API di Trimble

Questo documento spiega, senza entrare nel codice, che cosa permettono di fare le API dei
tre prodotti Trimble che usiamo — **Field View**, **Viewpoint For Projects** e **Trimble
Connect** — e che cosa il Ponte Trimble ne fa già oggi.

Le informazioni vengono da due fonti: l'SDK di riferimento ricevuto
(`FieldView_Viewpoint_Connect_POC/`) e il codice del Ponte. **Dal Ponte non è ancora partita
nessuna chiamata verso i servizi veri di Trimble**: mancano token e credenziali. Dove una
funzione è «pronta» significa quindi «scritta e provata contro un servizio finto».

Aggiornamento del 15/12/2026 (sera): letta la documentazione pubblica dei tre prodotti, il
Ponte ora sa **caricare file su tutti e tre**. I dettagli sono nella sezione «Caricare file».

## In breve

| Prodotto | A cosa serve | Cosa si può leggere | Cosa si può scrivere | Cosa serve per accedere |
|---|---|---|---|---|
| Field View | form e controlli di cantiere | progetti, form, contenuto di un form, PDF del form, albero delle posizioni (WBS) | creare un form da un modello esistente, allegare file a un form | un token (`FIELDVIEW_TOKEN`) |
| Viewpoint For Projects | archivio documentale di commessa | aziende, sedi, progetti, cartelle, documenti, file di un documento | caricare file in una cartella come documenti, con nuove revisioni se esistono già | utente e password |
| Trimble Connect | modelli BIM e file di progetto | progetti, modelli, versioni, oggetti del modello e loro proprietà | caricare un file in una cartella, con nuove versioni se esiste già | applicazione registrata (client id e secret) e login di un utente, una volta |

## Caricare file

È la funzione che serve per far confluire in Trimble i documenti di un altro archivio, per
esempio il DMS di TeamSystem CPM.

| Prodotto | Dove si può mettere un file | Come si sceglie la destinazione | Se il file c'è già |
|---|---|---|---|
| Viewpoint For Projects | in qualunque cartella dove l'utente può scrivere | scendendo nell'archivio: azienda, sede, progetto, cartella | nasce una nuova revisione del documento |
| Trimble Connect | in qualunque cartella di un progetto | scendendo dal progetto alle cartelle | nasce una nuova versione del file |
| Field View | solo dentro un form che esiste già, come allegato | con il codice del form | si aggiunge un altro allegato |

Da sapere:

- **Field View non ha cartelle.** Un documento ci entra solo attaccato a un form. Per un
  archivio di documenti le destinazioni giuste sono Viewpoint o Connect.
- **I file caricati via API su Viewpoint oggi arrivano vuoti.** Lo Swagger parla di qualche minuto
  di attesa, ma il file resta a 0 byte e non si riempie: vedi
  [VERIFICA-FILE-VUOTI-VIEWPOINT.md](VERIFICA-FILE-VUOTI-VIEWPOINT.md).
- **Connect chiede il login di una persona**, da fare una volta dal browser; poi il Ponte
  rinnova il permesso da solo. Se resta fermo più di nove giorni circa, il login va rifatto.
- **Manca ancora la parte di partenza.** Il Ponte sa dove mettere i file; non sa ancora come
  prenderli dal DMS di CPM. Serve sapere da TeamSystem come si esportano i documenti.
- **Manca una pagina per gli utenti.** Oggi il caricamento si usa dalle API, cioè da un'altra
  app o da uno strumento tecnico.

## Field View

Field View è dove i tecnici compilano i form in cantiere. Un form di tipo «Controllo
Qualità» è una **non conformità**; la «posizione» del form è il percorso nella WBS
(per esempio `VI01 > VI01-Z01 > VI01-Z01-BAG`).

### Cosa permettono le API

| Operazione | Cosa restituisce | Nel Ponte |
|---|---|---|
| Elenco dei form di un progetto | codice, tipo, stato, data dello stato, posizione di ogni form in un periodo | pronta: pagina «Scarica da Field View» |
| PDF di un form | il rapporto completo: risposte, azioni, commenti, allegati, immagini, storia degli stati | pronta: bottone «Scarica PDF» |
| Dati di un progetto | nome e dati del progetto | pronta per riempire il menu dei progetti, ma l'elenco di *tutti* i progetti è un tentativo: l'SDK chiede sempre un progetto preciso |
| Contenuto di un form | sezioni, domande e risposte del singolo form | non ancora usata |
| Albero delle posizioni | la gerarchia WBS del progetto, nodo per nodo | non ancora usata |
| Creazione di un form | un form nuovo, vuoto, a partire da un modello già esistente | scritta, mai provata sul tenant |
| Allegato a un form o a una risposta | il file compare fra gli allegati del form | pronta |
| Scrittura delle risposte, cambio di stato | le risposte di un form compilate da fuori | esistono nel servizio, non ancora collegate |

### Limiti da conoscere

- **Tre mesi per ricerca.** L'elenco dei form vuole sempre un periodo, lungo al massimo tre
  mesi. Per un anno intero servono quattro ricerche.
- **Il periodo si può riferire a tre date diverse**: creazione del form, cambio di stato,
  ultima modifica.
- **Non si può creare un modello di form.** I modelli si disegnano a mano nel Form Designer
  di Field View. Per questo il Ponte produce un file che descrive il modello da costruire.
- **Le risposte si possono scrivere, ma il Ponte non lo fa ancora.** L'elenco completo delle
  operazioni del servizio è pubblico e comprende la scrittura delle risposte, una per tipo
  di domanda (testo, data, numero, scelta…). Vanno collegate una per una.
- **Il PDF è lento.** Field View lo genera al momento della richiesta; può volerci più di
  un minuto.

### Cosa se ne può ricavare

- Elenco delle non conformità aperte per progetto, per periodo e per zona del cantiere.
- Archivio dei PDF dei controlli fuori da Field View (per esempio in SkyTower).
- Conteggi e andamenti: quante non conformità aperte e chiuse, in quali parti dell'opera,
  quanto restano aperte.
- Lettura delle risposte dei form per riportarle in altri strumenti (serve l'operazione
  «contenuto di un form», oggi non collegata).

## Viewpoint For Projects

Viewpoint For Projects è l'archivio dei documenti di commessa. L'accesso avviene con utente
e password; il server riceve un permesso temporaneo che tiene solo in memoria.

### Cosa permettono le API

| Operazione | Cosa restituisce | Nel Ponte |
|---|---|---|
| Navigazione dell'archivio | aziende → sedi → progetti → cartelle → sottocartelle | pronta, per scegliere la cartella di destinazione |
| Caricamento di un file | un documento nuovo nella cartella, o una nuova revisione | pronta |
| Scarico del file di un documento | il file della revisione corrente | pronta: «Scarica ed elabora», ma il percorso è ricavato dalla documentazione pubblica, non da una prova |

### Limiti da conoscere

- **Si vede solo ciò che vede l'utente configurato.** Il server scarica con i permessi del
  proprio utente, non con quelli di chi clicca: conviene un utente tecnico in sola lettura.
- **Per caricare serve un utente che possa scrivere.** Per il solo scarico bastava un utente
  in sola lettura; per il caricamento l'utente configurato deve avere il permesso di
  scrittura sulle cartelle scelte.
- **Non ancora collegati**: creare cartelle, impostare campi personalizzati, parole chiave
  e flussi di approvazione. Le API li prevedono
  (`https://eu-apiv2.vfp.trimble.com/swagger/docs/latest`, letta il 15/12/2026).
- **I documenti si identificano con un codice lungo** (un UUID). Se la pagina di Viewpoint
  ne mostra uno diverso, lo scarico diretto non parte: è una delle verifiche da fare.
- **Il Ponte accetta solo PDF** (anche firmati `.p7m`), entro il limite di dimensione
  impostato (`MAX_PDF_MB`, 40 MB se non indicato).

### Cosa se ne può ricavare

- Dal pulsante dell'estensione del browser, mandare un documento di Viewpoint direttamente
  nella conversione del Ponte, senza scaricarlo e ricaricarlo a mano.
- Elenco dei documenti di una cartella o di un progetto dentro le nostre app (per esempio
  per scegliere un PCQ da un menu invece che da Viewpoint).
- Copia periodica di una cartella di Viewpoint verso SkyTower.
- Far confluire in Viewpoint, nelle cartelle scelte, i documenti di un altro archivio
  (per esempio il DMS di TeamSystem CPM): il caricamento è pronto, manca un modo per
  prendere i documenti dall'archivio di partenza.

## Trimble Connect

Trimble Connect ospita i modelli BIM e i file di progetto. L'accesso è il più laborioso dei
tre: serve registrare un'applicazione presso Trimble e fare una volta il login di un utente.

### Cosa permettono le API

| Operazione | Cosa restituisce | Nel Ponte |
|---|---|---|
| Elenco dei progetti | i progetti visibili all'utente | pronta |
| Contenuto di una cartella | cartelle e file, a partire dalla radice del progetto | pronta |
| Caricamento di un file | il file depositato in una cartella | pronta |
| Modelli di un progetto e loro versioni | i modelli BIM presenti e la loro storia | non collegata (nell'SDK) |
| Oggetti di un modello | gli elementi del modello, la loro gerarchia e le proprietà | non collegata (nell'SDK) |
| Ricerca per codice WBS | gli oggetti del modello che portano un certo codice | non collegata (nell'SDK) |

### Il collegamento fra non conformità e modello

È la possibilità più interessante dell'SDK. La posizione di una non conformità in Field
View finisce con un codice WBS (per esempio `VI01-Z01-BAG-P01`). Nel modello di Connect gli
oggetti portano lo stesso codice in una proprietà (`CWP_ID`). L'SDK sa quindi dire **quali
elementi del modello BIM corrispondono a una non conformità**.

Condizione: il modello deve avere quella proprietà compilata con gli stessi codici usati in
Field View. Dove i codici non coincidono, il collegamento non trova niente.

### Limiti da conoscere

- **L'SDK legge soltanto.** L'unica scrittura è il caricamento di file del Ponte.
- **Trimble ha due generazioni di queste API.** Il Ponte usa la stessa dell'SDK. Le
  credenziali rilasciate di recente potrebbero valere solo per la più nuova: si scopre
  alla prima prova.
- **Trovare i modelli è lento** se non si conosce già il loro codice: bisogna scorrere tutti
  i file del progetto.

### Cosa se ne può ricavare

- Vedere sul modello 3D dove sono le non conformità aperte.
- Depositare in Connect i file prodotti dal Ponte.
- Elenco di modelli e versioni di un progetto dentro le nostre app.

## Cosa fa già il Ponte, messo insieme

1. **Da PDF a Field View**: riceve un PDF (caricato a mano, preso da SkyTower o da
   Viewpoint), ne estrae i controlli e produce il file che descrive il modello di form.
2. **Da Field View alla suite**: elenca i form di un progetto e ne scarica il PDF.
3. **Da Viewpoint al Ponte**: un pulsante nel browser porta il documento dentro il Ponte.

Le rotte che il Ponte offre alle altre app della suite sono elencate nella sezione «API»
del [README](../README.md).

## Cosa non si può fare, ad oggi

- Creare o modificare un modello di form in Field View.
- Compilare le risposte di un form dal Ponte: il servizio lo permette, il Ponte non lo fa ancora.
- Mettere in Field View un documento che non sia allegato a un form.
- Prendere i documenti dal DMS di CPM: dipende da come TeamSystem li rende disponibili.
- Usare una qualunque di queste funzioni senza le credenziali del rispettivo prodotto.

## Cosa serve per passare dalla carta alla prova

| Prodotto | Da procurarsi |
|---|---|
| Field View | il token dell'API e il codice di un progetto di prova |
| Viewpoint For Projects | utente e password di un utente tecnico che possa scrivere nelle cartelle di destinazione |
| Trimble Connect | client id e client secret dell'applicazione registrata, con l'indirizzo di ritorno del Ponte fra quelli ammessi, più il login di un utente |

L'elenco delle verifiche da fare con le credenziali è in [PASSAGGIO.md](PASSAGGIO.md),
sezione «Da verificare con credenziali vere».
