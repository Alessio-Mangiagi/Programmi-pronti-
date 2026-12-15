# Ponte Trimble — stato dei lavori al 15/12/2026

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

`npm test`: **98 test, 97 passano, 0 falliscono, 1 saltato** (firma digitale: richiede il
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
3. Scrivere risposte e allegati dentro un form di Field View: servono le operazioni del
   WSDL, che l'SDK non ha.
4. OCR per i PCQ scansionati (già segnalato nel README: 10 file su 11 del corpus reale).
5. Allineare l'upload su Trimble Connect a host e login dell'SDK (`app21.connect…`, login
   utente con refresh): oggi usa valori generici mai collaudati.

## Ambiente di questo PC

- **Node 26.15.0** installato in versione portabile in `%LOCALAPPDATA%\Programs\nodejs`
  (l'installer normale chiede i permessi di amministratore). La cartella è nel PATH
  dell'utente: i terminali aperti prima vanno riaperti.
- `git` non è nel PATH: niente commit fatti in questa sessione, tutte le modifiche sono
  file non committati.
- Non esiste un `.env`: `avvia.bat` lo crea da `.env.example` al primo avvio.
- Per provare senza il portale acceso: `COSEDIL_SSO=off` solo per quel processo
  (in PowerShell: `$env:COSEDIL_SSO='off'; node server.js`), poi `http://localhost:3011`.
  L'app ascolta solo su `127.0.0.1`. In questa sessione è stata avviata così; se la
  sessione è stata chiusa, va riavviata.
- `FieldView_Viewpoint_Connect_POC/` (l'SDK Python di riferimento) è in `.gitignore`.

## Per ripartire in una nuova chat

Indicare questo file (`docs/PASSAGGIO.md`) e dire da quale punto di «Da verificare» o
«Cosa manca» si vuole continuare. Se nel frattempo si è provata l'estensione su Viewpoint,
portare l'indirizzo della pagina e l'HTML di una riga dell'elenco documenti.
