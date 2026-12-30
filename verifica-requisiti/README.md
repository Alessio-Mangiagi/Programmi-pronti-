<!-- "><(((º> sabusabu <º)))><" -->
# Verifica Requisiti

App della Suite Cosedil che fa due cose sui documenti scansionati che si caricano:

1. **ricerca** — cerca parole e frasi dentro il testo dei documenti, anche quando il
   documento è una fotografia (il testo lo tira fuori l'OCR);
2. **controllo requisiti** — applica una checklist ("il DURC è scaduto?", "c'è la partita
   IVA?", "compare la dicitura X?") e produce un esito per requisito, con il riscontro
   nel testo e il report Excel.

Stessa impalcatura di **lettore-ddt** (Express + TypeScript, gate SSO condiviso, lock di
istanza singola, watchdog di inattività), così chi conosce quella app ritrova le stesse cose
negli stessi posti.

## Avvio

```
avvia.vbs            # avvio normale (finestra nascosta, apre il browser)
npm install && npm start
npm run dev          # sviluppo, senza build
```

Il server gira dal codice compilato in `dist/`, che non sta nel repo. `avvia.bat` e `npm start` (script
`prestart`) chiamano `scripts/build-se-serve.js`: confronta le impronte di `src/` e di `dist/` (salvate in
`dist/.impronta.json`) e ricompila quando non coincidono, cioè dopo ogni aggiornamento dei sorgenti. Così una
correzione arrivata con `git pull` è in uso al primo avvio; se la build fallisce il server non parte con il
codice vecchio. `npm run build` resta per compilare a mano.

Porta: **5185** (fallback fino a 5189). Accesso attraverso il Portale Suite: senza login

**Programma riservato**: nel Portale la vedono e la usano gli amministratori e i soli utenti abilitati (Amministrazione > Utenti, colonna *Accessi riservati*). Chi non è abilitato non trova la card e, se digita l'indirizzo a mano, riceve 403 dal gate SSO.
del portale l'app risponde con il gate SSO. In sviluppo: `set COSEDIL_SSO=off`.

## Come funziona

```
upload  ->  archivio (data/archivio)  ->  estrazione testo  ->  indice + verifiche
                                            |
                                  PDF con testo? lo legge
                                  scansione?     OCR
```

- **estrazione** (`src/services/estrazione.ts`): se il PDF ha meno di
  `sogliaTestoNativo` caratteri selezionabili è una scansione e passa dall'OCR. Coda
  seriale: l'OCR satura la CPU, farne tre insieme non fa finire prima.
  Il testo nativo si legge con `pdfjs-dist` e **non** con `pdf-parse`: quest'ultimo
  impacchetta un pdf.js del 2018 che, se express/multer/exceljs vengono caricati prima
  di lui, fallisce con "bad XRef entry" su PDF validi.
  All'avvio pdf.js stampa due avvisi (`Cannot polyfill DOMMatrix/Path2D: cannot find
  module 'canvas'`): sono innocui, riguardano il disegno delle pagine e qui si estrae
  solo testo.
- **OCR** (`src/services/ocr/`): motori intercambiabili, si sceglie con `motoreOcr` in
  `config.json` (o con la variabile `MOTORE_OCR`). Predefinito dal 01/12/2026: `paddle`.
  - `paddle` — **PaddleOCR via OCR Documenti** (voce 21, `src/services/ocr/paddle.ts`): il file va
    così com'è alla rotta di suite `POST /api/suite/ocr` di OCR Documenti (`shared/suite/CONTRATTI.md`
    §13) con `suite_link.chiama`, dopo `suite_link.accendi('ocr')`, che accende OCR Documenti se è
    spento (circa 10 s; si rispegne da solo 2 minuti dopo l'ultima richiesta). Qui non si installa
    niente: PaddleOCR gira una volta sola, sulla scheda video, in OCR Documenti. Le pagine scansionate
    portano la confidenza di OCR Documenti (media dei blocchi pesata sulla lunghezza); quelle con il
    testo dentro il PDF restano senza, perché il loro testo è esatto e non devono alzare la media che
    decide il «dubbio». Si chiede sempre il tetto di 200 pagine (senza, la rotta si ferma a 30).
    **Ripiego automatico su Tesseract** (`leggiConOcr` in `src/services/ocr/index.ts`), per quel
    documento soltanto, se: OCR Documenti non si accende, risponde con un errore (503 «OCR non
    riuscito», 401, …), il file è un TIFF, il PDF ha più di 200 pagine o tornano meno pagine di quelle
    contate da pdf.js. Una connessione che cade subito (visto appena acceso: ECONNRESET) si riprova una
    volta. Il record del documento salva il motore che ha letto davvero (`motoreOcr`) e il perché del
    ripiego (`notaOcr`): nell'archivio la colonna Origine dice «OCR Tesseract (ripiego)» con il motivo
    al passaggio del mouse. `/api/stato` e `/status` hanno `ocr`, la frase della riga di stato
    («PaddleOCR via OCR Documenti, ripiego Tesseract»; «(non installato)» se manca Tesseract).
    Prova dal vivo del 01/12/2026, contratto scansionato di 16 pagine: 15 s con OCR Documenti spento
    (10 s di accensione), 1,2-1,6 s per pagina nuova, confidenza 0,97-0,99 sulle pagine scritte;
    Tesseract sullo stesso file 111 s, confidenza 0,84-0,88.
    Limite: `fetch` di Node aspetta la risposta al massimo 300 s (undici, non configurabile senza
    dipendenze) e OCR Documenti risponde a lettura finita, quindi un documento che chiede più di 5
    minuti di OCR ripiega su Tesseract dopo quei 5 minuti persi. Con la scheda video vuol dire quasi
    200 pagine nuove; se OCR Documenti gira sulla CPU (35-60 s a pagina, `ocr-documenti/avvia.bat`) già
    oltre 5-8 pagine;
  - `tesseract` — funzionante e motore di riserva; per i PDF serve `pdftoppm` (poppler) nel PATH. Dal
    27/11/2026 ogni pagina porta anche la sua **confidenza** (0-1, dal TSV di Tesseract:
    media delle parole pesata sulla lunghezza, `confidenzaDaTsv`). Sotto `CONFIDENZA_MINIMA`
    (0,6, in `regole.ts`) un requisito che non si trova su una scansione è «dubbio» e non
    «ko». Provato su pagine vere: contratto pulito 0,85, pagina stampata di traverso 0,24;
  - `claude` — segnaposto, vision a pagamento: resta fuori per scelta dell'utente (01/12/2026: solo
    PaddleOCR locale); l'adattatore non legge nulla.
- **indice** (`src/services/indice.ts`): full-text in memoria, ricostruito all'avvio.
  Normalizzazione a lunghezza costante, così l'offset trovato punta al carattere giusto
  del testo originale e il riscontro si può mostrare com'era scritto.
- **regole** (`src/services/regole.ts`): il motore degli esiti. Sette tipi di regola —
  `presenza`, `assenza`, `regex`, `scadenza`, `numero`, `manuale`, `firma` (documento
  firmato digitalmente con firma valida, busta o PDF firmato dentro; `termini` facoltativi =
  firmatari attesi).
- **PDF firmati** (`src/services/firma.ts`, 06/11/2026 per i `.p7m`, 01/12/2026 per gli altri
  formati, voce 122). Tutta la verifica la fa il motore comune `shared/firma` (CONTRATTI §10:
  catena fino agli enti qualificati eIDAS, revoca, marca temporale); qui si sceglie solo cosa
  leggere e dove salvare l'esito.
  - **Buste `.p7m`, `.tsd`, `.m7m`** (CAdES; `.tsd` e `.m7m` = il `.p7m` con la marca
    temporale accanto, come le fanno Dike e ArubaSign): l'upload le accetta per estensione o
    per contenuto (`helpers.fileAmmesso`; per `.tsd`/`.m7m` anche i mime
    `application/timestamped-data` e `multipart/mixed`). L'originale resta in
    `data/archivio/<id>.p7m|.tsd|.m7m` (campo `busta`), l'estrazione la apre, scrive il PDF in
    `data/archivio/<id>.contenuto.pdf` e salva la sintesi in `firma` (esito, riepilogo,
    firmatari, `formato`). La marca della busta vale come data della firma. Motore assente o
    busta rotta = documento in errore («Componente firma digitale non installato», lo installa
    `avvia.bat` in sottofondo se manca `shared\firma\.venv`): senza busta aperta non c'è testo.
  - **PDF con la firma dentro** (PAdES): si caricano come PDF qualunque e il PDF si legge
    com'è. Se ha la firma (`ePdfFirmato`: un `/ByteRange` nei byte, nessun processo per i PDF
    normali), l'estrazione chiede al motore il rapporto e lo salva in `firma` con `formato`
    `pades`; niente `busta`, l'originale è il PDF stesso. Un errore del motore qui **non**
    mette il documento in errore: il testo si estrae lo stesso e `firma` resta senza esito,
    col perché in `note` (bollino giallo «Firma non verificata», regola `firma` = dubbio).
  - **Firme staccate `.p7s`**: rifiutate all'upload con «Firma staccata .p7s: serve anche il
    documento firmato. Caricare la busta .p7m oppure il PDF» (`helpers.rifiutoUpload`).

  «Rielabora» rifà anche la verifica. Firma non valida = bollino rosso, non blocco. La regola
  `firma` guarda solo `firma`, quindi vale allo stesso modo per buste e PDF firmati dentro.
- **confronto con Claude** (`src/prompts.ts` + `src/services/importaEsito.ts`): i prompt
  dei bottoni della scheda "Analisi Claude" stanno tutti in `src/prompts.ts` — per
  aggiungerne uno si tocca solo quel file. Il frontend li prende da `GET /api/prompts`,
  sostituisce `{{REQUISITI}}` con i requisiti della checklist scelta, copia il prompt e
  apre claude.ai; la risposta JSON incollata torna indietro da
  `POST /api/verifiche/importa` e diventa una verifica identica a quelle calcolate dalle
  regole (stesso storico, stesso report Excel). Il documento va allegato a mano in chat:
  il browser non può passarlo a claude.ai.
  Oltre ai confronti ci sono i sei prompt di estrazione presi da "lettore-ddt" (DDT
  calcestruzzo/scansione/inerti, WBS, fattura, registro FIR): quelli rispondono con
  tabelle e la risposta incollata diventa un .xlsx (`src/services/fogliExcel.ts`). Sono
  una copia del file dell'altra app: se lì cambiano, qui restano fermi.

Gli esiti sono `ok` / `ko` / `dubbio` / `non-applicabile`. Il `dubbio` non è pigrizia: su
una scansione con OCR incerto un `ko` automatico manderebbe indietro un fornitore in regola.

## API

| Metodo | Rotta | Cosa fa |
|---|---|---|
| POST | `/api/documenti` | carica file (multipart `files`, max 20) |
| GET | `/api/documenti` | elenco con stato di lavorazione |
| GET | `/api/documenti/:id/testo` | testo estratto, pagina per pagina |
| GET | `/api/documenti/:id/file` | il file da rileggere (per una busta `.p7m`/`.tsd`/`.m7m`: il PDF estratto) |
| GET | `/api/documenti/:id/originale` | solo per le buste `.p7m`/`.tsd`/`.m7m`: la busta firmata originale |
| POST | `/api/documenti/:id/rielabora` | rifà l'estrazione |
| DELETE | `/api/documenti/:id` | elimina documento e sue verifiche |
| GET | `/api/ricerca?q=` | ricerca full-text (AND fra i termini, `"frase"` esatta) |
| GET/POST/PUT/DELETE | `/api/requisiti[/:id]` | checklist di requisiti |
| POST | `/api/verifiche` | esegue `{ setId, documentoIds }` |
| POST | `/api/verifiche/importa` | importa `{ risposta, documentoId?, setId? }` incollata da Claude |
| GET | `/api/prompts` | i prompt dei bottoni (confronto ed estrazione) |
| POST | `/api/fogli/excel` | risposta "a fogli" (DDT, WBS, fattura, FIR) → file .xlsx |
| GET | `/api/verifiche[/:id]` | storico ed esiti |
| GET | `/api/verifiche/:id/report.xlsx` | report Excel |
| GET | `/status`, `/metrics` | health check e metriche Prometheus |

Le rotte `/api/documenti*`, `/api/verifiche*` e `/api/requisiti` accettano anche
il **token di servizio** della suite (`X-Suite-Token`, `shared/suite`) al posto
della sessione del portale: così SkyTower manda un file, aspetta `pronto` e
lancia una verifica. Chi entra col token è l'utente `suite` (o quello di
`X-Suite-Utente`), mai admin (`src/middleware/suiteToken.ts`).
SkyTower può mandare anche la busta `.p7m` (o `.tsd`, `.m7m`) o un PDF firmato dentro: la
scheda `GET /api/documenti/:id` riporta `busta` (solo per le buste) e `firma` (esito,
riepilogo, firmatari, `formato`; per un PDF firmato dentro non verificato esito `null` e il
perché in `note`) a lettura finita.

## Dati

Tutto sotto `data/` (mai versionato):

```
data/archivio/        file originali (per le buste .p7m/.tsd/.m7m anche <id>.contenuto.pdf estratto)
data/documenti.json   metadati + testo estratto
data/requisiti.json   checklist
data/permessi.json    chi può modificare le checklist (oltre agli amministratori)
data/verifiche.json   storico esiti
```

## OCR e sicurezza delle regole (17/12/2026)

- **Confidenza per pagina.** Tesseract scrive anche il TSV parola per parola: la media delle parole
  lette diventa la confidenza della pagina (0-1). Sotto `CONFIDENZA_MINIMA` (0,6, in `regole.ts`) un
  requisito obbligatorio non trovato in una scansione diventa "dubbio" invece di "ko".
- **Dove sta Tesseract.** `TESSERACT_EXE`, altrimenti Programmi, poi l'installazione per il solo
  utente (`%LOCALAPPDATA%\Programs\Tesseract-OCR`, quella di winget senza diritti di amministratore),
  poi il PATH. Servono le lingue `ita` e `eng` nella cartella `tessdata`, e `pdftoppm` (poppler) nel
  PATH o in `PDFTOPPM_EXE`.
- **Tempo massimo delle espressioni regolari.** Ogni regola regex, scadenza o numero gira con un limite
  (`REQUISITI_REGEX_TIMEOUT_MS`, default 2000): oltre, la regola risulta "non applicabile" con il motivo
  "troppo lenta" invece di bloccare il server per tutti. È la rete di sicurezza dietro il filtro dei
  pattern pericolosi del form (revisione di sicurezza del 03/11/2026).

## Da fare (lo scheletro si ferma qui)

- ~~collegare PaddleOCR~~ fatto il 01/12/2026 (voce 21): PaddleOCR via OCR Documenti, ripiego su
  Tesseract (vedi «Come funziona», OCR).
- Claude vision resta fuori per scelta dell'utente (solo OCR locale): `src/services/ocr/claude.ts` è uno
  scheletro e non va attivato.

## Checklist: editor e permessi (01/12/2026, voce 23)

Editor a campi in `static/js/checklist.js` (scheda JSON per incollare/copiare). Leggere è di tutti;
creare, cambiare ed eliminare (`POST/PUT/DELETE /api/requisiti`) solo agli amministratori e agli username
abilitati in `data/permessi.json`, che cambiano soltanto gli amministratori (`GET/PUT /api/permessi/checklist`,
`src/models/permessi.ts`). Il token di servizio della suite non è mai abilitato. `POST /api/requisiti/prova`
applica un requisito a un documento già letto senza salvare nulla. `/api/stato` ha `modificaChecklist` (e, dalla voce 21, `ocr`).

## Test

`npm test` (100 casi): motore delle regole, ricerca, import da Claude, fogli, firma, token della
suite, confidenza delle pagine di Tesseract, PaddleOCR via OCR Documenti e, dal 27/11/2026, i **test
di integrazione delle rotte**:

- `src/__tests__/rotte.test.ts`: l'app vera in ascolto su una porta libera, chiamata con
  `fetch` come fa la pagina. Checklist (crea, modifica, elimina, errori di compilazione),
  documenti (caricamento multipart, doppioni, file non ammessi, scheda, file in sandbox,
  eliminazione), verifiche (esito per requisito, documenti saltati, report Excel), ricerca,
  esito incollato da Claude, intestazioni di sicurezza. Gate spento.
- `src/__tests__/rotte-gate.test.ts`: gate acceso e portale irraggiungibile. Senza sessione
  nessuna API dà dati; il token della suite apre solo le rotte del suo elenco e vede solo i
  documenti caricati col token.

Tutti e due lavorano su una cartella temporanea (`config` sostituito nel test), quindi non
toccano `data/`. L'estrazione del testo non gira sotto Jest (pdfjs-dist è solo ESM): la coda è
finta e il testo «estratto» si scrive col modello.

- `src/__tests__/firma.test.ts`: filtro dell'upload (`.p7m`, `.tsd`, `.m7m`, `.p7s` rifiutato),
  buste e PDF firmati dentro con un client finto del motore, estrazione di un PDF firmato
  dentro (anche col motore in errore: documento pronto, firma non verificata; l'OCR è finto),
  regola `firma`; se c'è `shared\firma\.venv`, anche col motore vero sui file di prova di
  `test_firma.py fixture` (`.p7m`, `.tsd`, `.m7m`, `pades.pdf`, ente di prova, senza rete).
- `src/__tests__/paddle.test.ts` (voce 21): adattatore `paddle` con un `suite_link` finto
  (`impostaSuiteOcr`) e Tesseract finto: pagine native senza confidenza e scansionate con la loro, la
  richiesta mandata (file, tipo, tetto di 200 pagine), seconda prova sulla connessione caduta, ripiego
  su Tesseract quando OCR Documenti non si accende, risponde 503 o manca il modulo, errore che dice i due
  motivi se manca anche Tesseract, frase della riga di stato e motore effettivo (`motoreOcr`, `notaOcr`)
  salvato dall'estrazione, tolto alla rielaborazione riuscita.
- `src/__tests__/regole.test.ts`, «regex con tempo massimo» (17/12/2026): `eseguiRegex` interrompe un
  pattern catastrofico (`REQUISITI_REGEX_TIMEOUT_MS`, predefinito 2 s) e la regola risulta da riscrivere.
