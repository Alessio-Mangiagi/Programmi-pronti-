<!-- "><(((º> sabusabu <º)))><" -->

<!--
  Risponde a una domanda precisa: la documentazione che abbiamo (cartella ponte-trimble e link
  forniti) segnala come problema noto che i file caricati via API su Viewpoint restano vuoti?
  Il testo da mandare a Trimble è in SEGNALAZIONE-TRIMBLE.md, l'elenco delle richieste in
  RICHIESTE-TRIMBLE.md, la storia delle prove in PASSAGGIO.md.
-->

# File vuoti su Viewpoint: il problema è segnalato da qualche parte?

Verifica del **29/12/2026**.

## Risposta

**Nei documenti di Trimble che abbiamo potuto leggere, no.** Lo Swagger descrive il caricamento come
funzionante e non cita guasti né limiti che spieghino i file vuoti.

**Nella nostra cartella, sì**: lo segnalano le note del Ponte e, in modo indipendente, il README del
progetto di prova in Python (POC). Il POC contiene anche la prova più chiara: chiedendo l'indirizzo di
caricamento **senza poi mandare il file**, su Viewpoint compare lo stesso identico risultato. Quindi i
byte che mandiamo non vengono mai presi in carico.

## La prova di oggi

| | |
|---|---|
| File | zip di 147.460 byte, protocollo 8275-26, commessa 177-125 |
| Documento su Viewpoint | `04a3325b-c63f-4969-a55f-400752620254` |
| Caricamento | 09:43 UTC (10:43 in Italia), accettato dallo storage |
| Controlli alle 09:52 e 10:08 UTC | 0 byte, stato `ACTV`, scarico in errore 500 |

## Cosa promette lo Swagger e cosa succede

| Passo | Swagger di Viewpoint | Realtà |
|---|---|---|
| Richiesta dell'indirizzo | basta il nome del file | funziona |
| Invio dei byte (`PUT`) | poi Viewpoint elabora il file | lo storage accetta i byte |
| Durante l'elaborazione | 0 byte, stato **«Pending»**, per qualche minuto | 0 byte, ma stato **`ACTV`** da subito |
| Alla fine | peso vero e file scaricabile | resta a 0 byte (controllato fino a 5 giorni), scarico in errore 500 |
| Passo di conferma | previsto solo per il caricamento a pezzi | provato anche quello: nessun file pieno |

Due indizi utili, che **non** dimostrano la causa:

- **Accesso.** Lo Swagger dichiara solo OAuth2 e non nomina STS (utente e password), che è quello che
  usiamo. Però con STS funzionano letture, creazione di cartelle e documenti e scarichi, e il POC ha
  notato che il token ha lo stesso formato di quello del sito.
- **Indirizzo del token.** Lo Swagger EU indica `https://api-eu.vfp.viewpoint.com/token`; oggi da questo
  PC quel server non risponde. Il Ponte prevede invece `identity-eu.team.viewpoint.com/connect/token`.

## Cosa è stato letto

### Cartella `ponte-trimble`

| Documento | Segnala il problema? |
|---|---|
| `docs/PASSAGGIO.md` | **Sì**, con le prove del 22 e 23/12 |
| `docs/RICHIESTE-TRIMBLE.md`, `docs/SEGNALAZIONE-TRIMBLE.md` | **Sì** |
| POC, `README.md` interno (versione del 23/12) | **Sì**: prove da Python, da Bruno e senza `PUT` |
| POC, `README.md` esterno (versione del 21/12) | No: a quella data non caricava file |
| POC, `api trimble.md` | No: è solo l'indice delle rotte dello Swagger UK |
| `README.md`, `docs/API-COSA-SI-PUO-FARE.md` | **Dicevano il contrario** («qualche minuto», «è normale»): corretti oggi |
| `docs/PROVE-GUASTI-E-CARICO.md`, `docs/guida/README.md`, `estensione-vfp/README.md` | No (cercate le parole chiave, non riletti per intero) |

### Link forniti

| Link | Letto | Segnala il problema? |
|---|---|---|
| [Swagger di Viewpoint EU](https://eu-apiv2.vfp.trimble.com/swagger/ui/index) | descrizioni di tutte le rotte sui file, ricerca per parole chiave sul resto (204 percorsi). La versione UK ha le stesse rotte e le stesse regole sui file | **No** |
| [API di Field View](https://help.trimble.com/doc/trimble-field-view/trimble-field-view/apis) | **solo in parte**: 137 pagine cercate per parole chiave, poi il sito ha rifiutato le altre 314 (errore 403), fra cui 181 di singole funzioni API | **No**, in quelle lette. È comunque un altro prodotto |
| [Trimble Connect](https://developer.trimble.com/docs/connect) | 33 pagine, per parole chiave; non le specifiche tecniche che si caricano nel browser | **No**. È un altro prodotto, con un'API sua |

### Ricerca pubblica

Tre ricerche sul web, compresa una sui siti Trimble e Viewpoint, non hanno trovato segnalazioni di
questo problema. Le [note della versione 2026 R6](https://help.trimble.com/doc/viewpoint-for-projects/viewpoint-for-projects/whats-new/whats-new-in-vfp-2026-r6)
parlano di «correzioni generali» senza elenco (visto dai risultati di ricerca, non dalla pagina). Non
averlo trovato non prova che Trimble non lo conosca: per questo la domanda è nella segnalazione.

## Cosa fare

1. **Mandare la segnalazione** a Trimble: il testo è in [SEGNALAZIONE-TRIMBLE.md](SEGNALAZIONE-TRIMBLE.md).
2. **Non cancellare il documento di oggi finché Trimble non l'ha visto**, se può restare: è la prova più
   recente. Se dà fastidio nella commessa si può eliminare, i codici sono già nella segnalazione.
3. Nel frattempo caricare **dal sito**, dove i file arrivano interi, oppure usare SkyTower.
4. Lasciare `PROTOCOLLO_AUTOMATICO=0`.
