<!-- "><(((º> sabusabu <º)))><" -->
# Cosa si può fare con le API di Trimble

Questo documento spiega, senza entrare nel codice, che cosa permettono di fare le API dei
tre prodotti Trimble che usiamo — **Field View**, **Viewpoint For Projects** e **Trimble
Connect** — e che cosa il Ponte Trimble ne fa già oggi.

Le informazioni vengono da due fonti: l'SDK di riferimento ricevuto
(`FieldView_Viewpoint_Connect_POC/`) e il codice del Ponte. **Dal Ponte non è ancora partita
nessuna chiamata verso i servizi veri di Trimble**: mancano token e credenziali. Dove una
funzione è «pronta» significa quindi «scritta e provata contro un servizio finto».

## In breve

| Prodotto | A cosa serve | Cosa si può leggere | Cosa si può scrivere | Cosa serve per accedere |
|---|---|---|---|---|
| Field View | form e controlli di cantiere | progetti, form, contenuto di un form, PDF del form, albero delle posizioni (WBS) | creare un form da un modello esistente | un token (`FIELDVIEW_TOKEN`) |
| Viewpoint For Projects | archivio documentale di commessa | aziende, sedi, progetti, cartelle, documenti, file di un documento | creare cartelle e documenti, caricare file e nuove revisioni (previsto dalle API, non ancora scritto nel Ponte) | utente e password |
| Trimble Connect | modelli BIM e file di progetto | progetti, modelli, versioni, oggetti del modello e loro proprietà | caricare un file in una cartella | accesso OAuth (client id e secret, login utente) |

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

### Limiti da conoscere

- **Tre mesi per ricerca.** L'elenco dei form vuole sempre un periodo, lungo al massimo tre
  mesi. Per un anno intero servono quattro ricerche.
- **Il periodo si può riferire a tre date diverse**: creazione del form, cambio di stato,
  ultima modifica.
- **Non si può creare un modello di form.** I modelli si disegnano a mano nel Form Designer
  di Field View. Per questo il Ponte produce un file che descrive il modello da costruire.
- **Non si possono scrivere le risposte né allegare file a un form.** Le operazioni note
  oggi creano il form ma non lo compilano. Se nel servizio esistono operazioni per farlo,
  non le abbiamo: vanno chieste a Trimble.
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
| Navigazione dell'archivio | aziende → organizzazioni → sedi → progetti → cartelle → sottocartelle → documenti | non collegata (è nell'SDK, che la dichiara collaudata) |
| Scarico del file di un documento | il file della revisione corrente | pronta: «Scarica ed elabora», ma il percorso è ricavato dalla documentazione pubblica, non da una prova |

### Limiti da conoscere

- **Si vede solo ciò che vede l'utente configurato.** Il server scarica con i permessi del
  proprio utente, non con quelli di chi clicca: conviene un utente tecnico in sola lettura.
- **La scrittura esiste ma non è ancora usata.** La documentazione pubblica delle API
  (`https://eu-apiv2.vfp.trimble.com/swagger/docs/latest`, letta il 15/12/2026) prevede:
  creare una cartella, creare un documento, caricare un file in un documento, creare una
  nuova revisione, impostare campi personalizzati e parole chiave. L'SDK e il Ponte oggi
  leggono soltanto: il caricamento va scritto e provato con un utente che abbia i permessi
  di scrittura sulle cartelle scelte.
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
  (per esempio il DMS di TeamSystem CPM): serve la parte di caricamento, ancora da scrivere,
  e un modo per prendere i documenti dall'archivio di partenza.

## Trimble Connect

Trimble Connect ospita i modelli BIM e i file di progetto. L'accesso è il più laborioso dei
tre: serve registrare un'applicazione presso Trimble e fare una volta il login di un utente.

### Cosa permettono le API

| Operazione | Cosa restituisce | Nel Ponte |
|---|---|---|
| Elenco dei progetti | i progetti visibili all'utente | scritta, con indirizzi generici mai collaudati |
| Elenco delle cartelle | le cartelle di un progetto | come sopra |
| Caricamento di un file | il file depositato in una cartella | come sopra |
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

- **L'SDK legge soltanto.** L'unica scrittura è il caricamento di file del Ponte, mai
  provato.
- **Il Ponte e l'SDK usano indirizzi e accessi diversi.** Vanno allineati a quelli dell'SDK
  prima di qualunque prova.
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
- Compilare un form o allegargli un file.
- Scrivere in Viewpoint For Projects dal Ponte: le API lo permettono, il Ponte non lo fa ancora.
- Usare una qualunque di queste funzioni senza le credenziali del rispettivo prodotto.

## Cosa serve per passare dalla carta alla prova

| Prodotto | Da procurarsi |
|---|---|
| Field View | il token dell'API e il codice di un progetto di prova |
| Viewpoint For Projects | utente e password di un utente tecnico in sola lettura |
| Trimble Connect | client id e client secret dell'applicazione registrata, più il login di un utente |

L'elenco delle verifiche da fare con le credenziali è in [PASSAGGIO.md](PASSAGGIO.md),
sezione «Da verificare con credenziali vere».
