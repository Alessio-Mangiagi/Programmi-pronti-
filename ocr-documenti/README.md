<!-- "><(((º> sabusabu <º)))><" -->
# OCR Documenti — PaddleOCR + assist Ollama

Web app COSEDIL per estrarre contratti edili scansionati (PDF/immagini) e compilare
**`Import_Contratti.xlsx`** per l'ERP TeamSystem Alyante. Tutto in locale, nessun dato in cloud.

Variante **PaddleOCR** della webapp Tesseract: stessa interfaccia, stessi parser e stessa
ricostruzione geometrica delle tabelle — cambia solo il motore OCR.

Pipeline ibrida:

- **PaddleOCR** (modelli PP-OCR più recenti, v5/v6) fa l'OCR vero e proprio via worker Python persistente
  (`ocr_worker.py`): il modello si carica una volta sola, ogni pagina restituisce testo
  **e coordinate** dei blocchi, convertite nello stesso TSV usato dalla ricostruzione tabelle.
- **Ollama** (`qwen2.5:3b`) è un **assist opzionale**: interviene solo per riempire i campi che i
  parser non hanno trovato. Spento, l'app funziona lo stesso.

## Prerequisiti

- [Node.js](https://nodejs.org/) ≥ 18
- [Python](https://www.python.org/) ≥ 3.10 con venv locale `.venv` e PaddleOCR:
  ```
  python -m venv .venv
  .venv\Scripts\pip install paddlepaddle paddleocr --trusted-host pypi.org --trusted-host files.pythonhosted.org
  ```
  Al **primo avvio** PaddleOCR scarica i modelli (~30 MB) nella home utente (`.paddlex`):
  serve la connessione solo quella volta.
- [Ollama](https://ollama.com/) — **opzionale**, solo per l'assist:
  ```
  ollama pull qwen2.5:3b
  ```

### Variabili d'ambiente (opzionali)

| Var | Default | Uso |
|-----|---------|-----|
| `PYTHON_BIN` | il primo che parte fra `.venv-cu129`, `.venv-gpu`, `.venv` | interprete Python col PaddleOCR (vedi «Stessa cartella su due PC») |
| `PADDLE_DET_MODEL` | `PP-OCRv5_mobile_det` | modello detection (più preciso ma ~3× più lento: `PP-OCRv6_medium_det`) |
| `PADDLE_REC_MODEL` | `latin_PP-OCRv5_mobile_rec` | modello recognition (alternativa: `PP-OCRv6_medium_rec`) |
| `PADDLE_WORKERS` | `3` | processi OCR in parallelo (~1 GB RAM ciascuno); partono solo se la coda li richiede |
| `PADDLE_SOGLIA_ROTAZIONE` | `60` | pagina letta sotto questa confidenza media (%), o con le righe in verticale (di traverso) → riletta a 180°/90°/270°, vince la lettura con più testo letto bene in righe orizzontali (pagine scansionate capovolte o di traverso). `0` spegne la prova |
| `PADDLE_GRIGLIA` | acceso | linee della tabella trovate con OpenCV: le voci si leggono dalle celle (`server/tabella-griglia.ts`). `0` spegne il passo |
| `PADDLE_RILEGGI_CELLE` | acceso | per le voci i cui conti non tornano il worker rilegge le sole celle dei valori, ritagliate e ripulite dal retino (`rileggi_celle` in `ocr_worker.py`, scelta in `tabella-griglia.ts`); letture in cache con la pagina. `0` spegne il passo |
| `PADDLE_REC_CELLE` | `PP-OCRv5_server_rec` | modelli con cui si rileggono le celle dei numeri (separati da virgola). Il riconoscitore grande legge meglio le cifre sul fondo retinato: banco dei 31 contratti 809 → 823 voci esatte (docs/RICERCA_OCR_SOLUZIONE.md §28). Si scarica da solo al primo uso (82 MB). Le celle in cache lette con altri modelli si rileggono una volta |
| `PADDLE_DET_SECONDA` | `PP-OCRv5_server_det` | seconda passata: le sole pagine con voci i cui conti non tornano si rileggono intere col rilevamento grande, che sul fondo retinato trova le celle saltate dal mobile (`secondaPassata` in `server/ocr.ts`). Sulla GPU ~1 s in più a pagina (sulla CPU di più, non misurato), e le pagine pulite non lo pagano. Una volta per pagina, poi dalla cache (`rilevamento` nel file). Si scarica da solo al primo uso (85 MB). `0` la spegne (docs/RICERCA_OCR_SOLUZIONE.md §29) |
| `PORT` | `3007` | porta backend Express |
| `OLLAMA_BASE` | `http://localhost:11434` | endpoint Ollama |
| `ASSIST_MODEL` | `qwen2.5:3b` | modello assist |
| `OCR_CACHE` | `1` | `0` spegne la cache dei blocchi OCR (`.ocr-cache/`, per hash di pagina) |
| `OCR_CARTELLA_DIR` | `./_cartella` | impostazioni della scansione della cartella **sul server** (`impostazioni.json`, `server/cartella.ts`) |
| `OCR_CARTELLE_PERMESSE` | non impostata | cartelle in cui la scansione **sul server** può entrare, separate da `;` (es. `\\server\contratti;D:\Contratti`). Non impostata: le cartelle locali sono ammesse (tranne quelle sempre vietate) e quelle di rete **rifiutate**. Impostata: elenco chiuso, vale anche per le locali. Vedi «Quali cartelle» più sotto (`server/recinto-cartella.ts`) |
| `OCR_DIR_BANCO` | `./contratti` | cartella del banco di prova: lì «★ Salva come riferimento» (Modifica, solo admin, `POST /api/riferimenti`) copia il PDF e scrive il modulo di riferimento in `moduli-da-md/` (`server/riferimenti.ts`) |
| `OCR_BIND_HOST` | `127.0.0.1` | interfaccia del backend; se non locale (o `NODE_ENV=production`, o `HOST=0.0.0.0` in sviluppo) il gate SSO del portale si attiva anche qui e l'identità diventa obbligatoria (vedi «Accesso senza identità») |

**Accesso senza identità** (prove di sicurezza del 30/12/2026, `server/identita.ts`). Una richiesta
che arriva senza l'identità del Portale (`req.cosedil`) può tutto **solo nello sviluppo locale**:
`npm run dev` sul proprio PC, backend su `127.0.0.1`, niente `NODE_ENV=production`, niente
`HOST=0.0.0.0`. In ogni altro avvio (produzione con `avvia.bat`, `OCR_BIND_HOST` non locale, dev
server aperto alla rete) l'identità è obbligatoria: chi non ce l'ha riceve **401** su tutte le
`/api` e non è amministratore né vede lavori. Succede nei due casi in cui il gate lascia passare
senza identità: `COSEDIL_SSO=off` e `COSEDIL_SSO_FAIL=open` col portale irraggiungibile. Prima in
quei casi chiunque era amministratore (`GET /api/utente` → `admin: true`, `PUT /api/cartella`
accettato). Restano libere `POST /api/suite/ocr` (token di servizio della suite), `/api/health`,
`/api/ping` e i file statici. Su un server esposto, quindi, il Portale deve essere acceso: con
`COSEDIL_SSO_FAIL=open` e portale spento la pagina si apre ma non legge né salva niente.
| `PADDLE_INSECURE_SSL` | auto | `1`/`0` forza/vieta il download dei modelli senza verifica dei certificati (reti con ispezione SSL). Auto = solo finché `~/.paddlex` non esiste |

## Avvio

Doppio clic su **`avvia.bat`** — apre il browser su `http://localhost:5179`.
Parte in **produzione** (`npm run start:prod`, [tools/avvio-prod.mjs](tools/avvio-prod.mjs)):
il backend serve il frontend compilato da `dist/` sulla 5179, senza dev server. `dist/` viene
ricompilata da sola quando è più vecchia dei sorgenti; se la build fallisce si ripiega su `npm run dev`.

Sviluppo:

```bash
npm install
npm run dev     # concurrently: tsx watch server.ts (backend :3007) + vite (frontend :5179, HMR)
```

`avvia_backend.bat` avvia il solo backend con `tsx watch` (ricarica automatica).

**Non parte?** `avvia.vbs` (usato dal Portale) gira nascosto e scrive tutto in `avvio.log`:
leggere quello. Se la pagina mostra **"PaddleOCR bloccato"**, il motivo è nel tooltip: tipico
è Windows App Control (WDAC) che rifiuta le DLL non firmate del venv (`WinError 4551`) — non si
risolve reinstallando, serve l'IT. Il resto del programma (PDF con testo, .docx, elenchi) funziona.

## Formati di input

| Tipo | Estensioni |
|------|-----------|
| PDF (scansionato o nativo) | `.pdf` |
| Immagine | `.jpg`, `.png`, `.webp`, `.gif` |
| Word | `.docx`, `.doc` |
| Excel | `.xlsx`, `.xls` |
| Testo | `.md`, `.txt` |
| PDF firmato digitalmente in busta (CAdES) | `.p7m` (`.pdf.p7m`, anche annidate o in base64) |
| Busta firmata con marca temporale | `.tsd` (es. `.pdf.p7m.tsd`), `.m7m` (Dike, ArubaSign) |
| PDF con la firma dentro (PAdES) | `.pdf` (riconosciuto dal contenuto) |
| Firma staccata | `.p7s`: **non accettata da sola** (manca il documento firmato: si carica la busta o il PDF) |

**Documenti firmati** — 06/11/2026 i `.p7m`, 01/12/2026 (voce 122) anche `.tsd`, `.m7m` e PDF
firmati dentro. Il browser manda la busta a `POST /api/firma/apri` (`server/firma.ts`, corpo
grezzo + header `X-Nome-File`), che la apre col motore comune `shared/firma` (verifica completa:
integrità, catena fino agli enti qualificati degli elenchi eIDAS, revoca, marca temporale anche
esterna della `.tsd`/`.m7m`; README e CONTRATTI §10 lì). In coda va il **PDF estratto**
(`src/lib/firma.ts`: `preparaFile`, rapporto in `firmaDi(file)`, originale in `originaleDi(file)`),
quindi anteprima, testo nativo, OCR, modulo ed Excel non cambiano. Un **PDF firmato dentro**
(c'è un `/ByteRange` nei suoi byte) entra subito in coda; la verifica arriva in sottofondo
(`verificaPdfFirmati`, stessa rotta: risponde `formato: 'pades'` col PDF invariato) e il badge
compare dopo. Se la verifica non riesce il PDF si legge lo stesso, con un avviso
(`avvisoFirmaDi`). Un `.p7s` da solo si ferma col motivo («Firma staccata .p7s: serve anche il
documento firmato…», `src/lib/formati-firma.ts`, comune a browser e server). Badge e dettagli
(firmatari, note, marche della busta o del documento) in `src/FirmaDigitale.tsx`; il rapporto
entra nella sessione salvata e nel registro della scansione di cartella («Firmato .p7m — …»,
«Firmato .tsd — …», «Firmato — …» per il PDF firmato dentro), che sposta la busta originale.
L'Excel Import_Contratti non cambia (formato fisso di Alyante). Risposte: 503 motore non
installato (`shared\firma\installa.bat`, lo lancia `avvia.bat`), 422 busta illeggibile o `.p7s`
da solo (`FIRMA_STACCATA`), 502 motore fermo; firma non valida = 200 col rapporto.
Anche `npm run harness` legge le buste `.p7m`, `.tsd` e `.m7m` di `contratti/` (estratte in
`.harness-cache/firmati/`); i PDF firmati dentro li legge come gli altri, senza verifica.

Multi-file: si possono trascinare più file insieme, ognuno tiene il proprio risultato in coda.

## Formati di output

- **MD** — trascrizione fedele (titoli, tabelle GFM). Per i contratti include in fondo la sezione
  `### TABELLA ARTICOLI (ricostruita dalla scansione)` generata dalle coordinate dei blocchi.
- **JSON** — DDT calcestruzzo strutturato.
- **CONTRATTO** — campi compatibili Primavera P6, export `.xlsx`/`.docx`/`.csv`.
- **ALYANTE** — 4 sezioni (Testata, Righe, Anagrafiche, Importi) → **`Import_Contratti.xlsx`**
  allineato al gold `Import_Contratti (2).xls`. **Elabora → Excel** in barra (o **Scansiona**
  sulla riga della coda) = scan completo + compilazione + salvataggio in un colpo.

## Pipeline OCR (dettaglio)

1. **Render PDF** (frontend, pdf.js): scala max 4.0, lato lungo ≤ 3300 px ≈ 300 DPI reali su A4,
   PNG lossless con grayscale + contrasto ([src/App.tsx](src/App.tsx) `renderPdfPage`/`canvasToPng`).
2. **PaddleOCR** ([server.ts](server.ts) `ocrPaddle` + [ocr_worker.py](ocr_worker.py)): worker
   Python persistente, una sola inferenza per pagina; i blocchi rilevati (testo + rettangolo)
   diventano righe visuali → testo scorrevole + TSV formato Tesseract.
3. **Ricostruzione geometrica** (`tabellaColonne`): righe visuali per Y, colonna descrizione per X,
   filtri header/piè di pagina/clausole/sotto-prezzi, riga-totali che corregge i numeri spuri.
4. **Parser righe in gara** (vince chi trova più voci): riga-singola, pipe (`estraiRighePipe`,
   con fusione righe spezzate), blocchi (`estraiRigheTabellari`). Log backend:
   `[Righe] singola:N pipe:N blocchi:N` e `[Tabella TSV] ricostruiti N articoli`.
   La gara è sul **documento intero**; poi ogni pagina si rilegge da sola e, dove trova più
   voci con qta × prezzo = importo, aggiunge quelle mancanti e completa i valori vuoti
   delle altre (`completaDallePagine`, log `[Righe] dalle pagine: …`, dettaglio con
   `DBG_PAGINE=1`). Le voci si timbrano con la pagina d'origine (`server/pagine-righe.ts`).
5. **Imbuto finale**: `normalizzaCodice` (storpiature OCR tipo SIC24, Ø, segmenti puntati),
   `recuperaCodiciRighe`, `pulisciDescrArticolo`, riparazione qta/prezzo/importo slittati
   (solo se importo = qta × prezzo esatto), dedup.
6. **Assist Ollama** (opzionale): riempie solo i campi vuoti; sostituisce le righe solo se ne
   trova di più.

## Modulo contratto (struttura fissa, senza OCR né AI)

Quando il contratto non si lascia leggere, i dati si scrivono a mano nel **modulo
contratto** (`MODULO CONTRATTO OCR v1`, sezioni `[TESTATA]` `[IMPORTI]` `[RIGHE]` `[FINE]`)
e il programma lo legge **alla lettera**: niente parser euristici, niente assist, niente
riparazioni dei valori. Lo valida (formati, obbligatori, `qta × prezzo = importo`) e lo
rifiuta con l'elenco degli errori per riga. Specifica e lettore in
[src/lib/modulo-contratto.ts](src/lib/modulo-contratto.ts), dettagli in
[docs/PIPELINE_MODULO_CONTRATTO.md](docs/PIPELINE_MODULO_CONTRATTO.md). Modulo vuoto dal
pulsante **Modulo contratto vuoto** o in [docs/modulo/](docs/modulo/) (`.txt` e `.docx`,
rigenerati con `npx tsx tools/genera_modulo.ts`).

Il giro inverso: **Converti in modulo contratto** (menu ⋮ della riga in coda) legge un
documento qualsiasi con la filiera normale e lo riscrive come modulo compilato
(`moduloDaRisultato`, stesso file). I valori fuori formato non vengono aggiustati:
campo vuoto e valore letto in una riga `# DA VERIFICARE`. Il modulo prodotto ripassa da
`leggiModulo`; se si rilegge senza errori l'app lo rimanda al server (`risultatoDaModulo`,
niente AI) e salva `<nome>_modulo_Import_Contratti.xlsx` compilato dai valori del modulo.
Stesso giro in blocco col pulsante **⇄ Modulo + Excel**. Anche `npm run harness`
scrive `modulo.txt` accanto ad `alyante.json`.

`npm run moduli` ([tools/verifica_moduli.ts](tools/verifica_moduli.ts)) rilegge i moduli
compilati in `contratti/moduli/` con la stessa filiera della route (`risultatoDaModulo`),
senza OCR né AI, e scrive per ognuno `<nome>_Import_Contratti.xlsx`.
`npm run confronta-moduli` ([tools/confronta_moduli.ts](tools/confronta_moduli.ts)) mette
quei moduli, scritti a mano, accanto a quello che il programma estrae da solo dagli stessi
PDF (`npm run harness`): testata colonna per colonna, voci una per una.
Il modulo si legge anche **impaginato in PDF o scansionato** (`leggiModulo(…, { aCapo: true })`,
route con `impaginato`, lavori lato server): righe a capo ricucite, voci con `|` persi
ricostruite solo se `qta × prezzo = importo`. `npm run modulo-in-pdf`
([tools/modulo_in_pdf.ts](tools/modulo_in_pdf.ts)) ne fa il PDF e la scansione simulata,
`npm run confronta-moduli -- --variante formattato` misura la lettura.
`npm run confronta-moduli -- --da-moduli <cartella>` mette al posto della scansione un altro
modulo dello stesso documento, abbinato dal commento `leggendo "<pdf>"`. Serve a misurare
un altro modo di compilarlo, per esempio dal solo testo OCR .MD (`contratti/moduli-da-md`).
`npm run confronta-claude` ([tools/confronta_claude.ts](tools/confronta_claude.ts)) mette
l'estrazione del programma accanto agli Excel preparati da Claude (`contratti/scansioni/`).
Misure e risultati in [docs/PIPELINE_MODULO_CONTRATTO.md](docs/PIPELINE_MODULO_CONTRATTO.md).
`npm run confronta-moduli -- contratti/moduli-da-md` misura il programma da solo contro i 31
moduli di riferimento compilati dal testo OCR: è il banco di prova per migliorarlo senza AI.
Ricerca sugli OCR, chi ha già risolto il problema e piano dei miglioramenti in
[docs/RICERCA_OCR_SOLUZIONE.md](docs/RICERCA_OCR_SOLUZIONE.md).

**Pagina CLAUDE** (formati IMPORT P6 e CONTRATTO): Claude non crea l'Excel, compila il
modulo contratto (`promptClaudeModulo` in [src/lib/claude.ts](src/lib/claude.ts)) e lo
scrive in chat. Il modulo incollato nell'app passa da `moduloDaRisposta` → `leggiModulo`
(errori con la riga, niente salvato) → `risultatoDaModulo` sul server, poi si salvano
`<nome>_modulo.txt` e `<nome>_Import_Contratti.xlsx`. Una risposta vecchia in JSON
«Estratto» si legge ancora.

## Scansione automatica di una cartella (⚙ Impostazioni)

Due schede nella finestra ⚙: **Sul server** (dal 23/11/2026) e **In questo browser**.

**Sul server** ([server/cartella.ts](server/cartella.ts), scheda [src/ScansioneServer.tsx](src/ScansioneServer.tsx)):
il server legge una cartella del PC dove gira, con un orologio suo (ogni 30 s): funziona in
ogni browser, anche Firefox, e anche a pagina chiusa. Percorsi completi (di rete solo se
autorizzati, vedi «Quali cartelle» qui sotto),
impostati solo dall'admin dell'app (`GET/PUT /api/cartella`, `POST /api/cartella/avvia`;
chi non è admin vede solo se è attiva) e salvati in `_cartella/impostazioni.json`. Ogni PDF
diventa un lavoro lato server (`creaLavoro` + `ricevutoFile`, stessa filiera e cache di
«Elabora → Excel»), le buste `.p7m`/`.tsd`/`.m7m` si aprono col motore comune e i PDF
firmati dentro si verificano (se il motore non risponde il PDF si legge lo stesso, col motivo
nel registro), un `.p7s` da solo va in «da controllare», i moduli `.txt` si leggono
alla lettera; Excel e bozza Word col nome simile vanno col PDF (`nomiSimili`). L'Excel è lo
stesso del browser (`byteImportContrattiXlsx`), come il modulo e il registro. Immagini, Word
senza PDF e `.doc` restano nella cartella e la scheda li elenca. Regole comuni (quando partire,
nomi liberi, registro) in [src/lib/regole-cartella.ts](src/lib/regole-cartella.ts); test in
`server/__tests__/cartella.test.ts`. Provato dal vivo su due contratti del banco (Eureka 4 voci,
Consulenza 1 voce) con la cache OCR del banco.

**Quali cartelle** (prove di sicurezza del 30/12/2026, [server/recinto-cartella.ts](server/recinto-cartella.ts),
test in `server/__tests__/recinto-cartella.test.ts`). Prima bastava che la cartella esistesse: il
server poi ne legge i file, li sposta e ci scrive, quindi l'admin dell'app poteva puntarlo su
qualunque cartella del PC o su `\\host\condivisione` di un host a scelta (il PC ci si autentica
in SMB). Ora le due cartelle, contratti **e** destinazione, passano da `cartellaPermessa` quando si
salvano e di nuovo a ogni scansione (vale anche per le impostazioni salvate prima):
- **sempre rifiutate**, sottocartelle comprese: la radice di un disco (`C:\`); le cartelle di
  sistema (`%SystemRoot%`, `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%ProgramData%`); la cartella
  del profilo di un utente e, lì dentro, `AppData` e quelle che iniziano con un punto (`.ssh`…);
  la cartella della suite che contiene `ocr-documenti` (codice, `.env`, token) e le cartelle dei
  dati dell'app spostate altrove (`LAVORI_DIR`, `OCR_CARTELLA_DIR`, `OCR_CACHE_DIR`, `OCR_DIR_BANCO`);
- **cartelle di rete** (`\\server\…`, anche raggiunte da una lettera di unità collegata come
  `Z:\`): solo sotto una radice elencata in `OCR_CARTELLE_PERMESSE`. Una cartella di rete non
  autorizzata si rifiuta **senza aprirla**;
- **`OCR_CARTELLE_PERMESSE` impostata** = elenco chiuso anche per le cartelle locali; **non
  impostata** = le cartelle locali non vietate restano ammesse come prima.

Si confronta il percorso vero (`fs.realpathSync.native`: giunzioni e collegamenti, nomi corti
`PROGRA~1`, maiuscole, `..`), ed è su quello che la scansione poi lavora. Esempio, nelle variabili
d'ambiente di Windows del PC del server (poi riavviare OCR Documenti):
`OCR_CARTELLE_PERMESSE=\\server\contratti;D:\Contratti`. All'avvio il log dice che cosa vale
(`[Cartella] OCR_CARTELLE_PERMESSE…`); una cartella rifiutata compare in rosso nella scheda, col
motivo e con il nome della variabile.

**In questo browser**: con la File System Access API (**solo Chrome/Edge**): l'utente sceglie la
cartella dei contratti e quella di destinazione sul suo PC e il modo di avvio (a mano, a
un orario nei giorni scelti, all'arrivo di un file con controllo ogni N minuti). Regole,
accesso alle cartelle e memoria in [src/lib/scansione-cartella.ts](src/lib/scansione-cartella.ts)
(test in `src/lib/__tests__/scansione-cartella.test.ts`), finestra in
[src/ImpostazioniScansione.tsx](src/ImpostazioniScansione.tsx), esecuzione in `App.tsx`
(`avviaScansioneCartella` → coda → `eseguiScansioneCartella` con `elaboraDocumento`).
- Impostazioni **per utente** in IndexedDB (`ocr-impostazioni`, chiave = utente da
  `GET /api/utente`, «locale» senza SSO); le cartelle si salvano come handle e il
  permesso si richiede con **Riattiva** quando il browser lo dimentica.
- Uscita in destinazione: `<nome>_Import_Contratti.xlsx`, `<nome>_modulo.txt`,
  `registro_scansioni.csv` (`;`, BOM). Originali spostati (copia + `removeEntry`) in
  `elaborati` / `da controllare`, senza sovrascrivere (`nomeLibero`).
- Timer ogni 30 s (`deveAvviare`); solo a scheda aperta. All'orario, se la pagina era
  chiusa, parte alla riapertura lo stesso giorno; «all'arrivo» salta i file più giovani di
  un minuto (copia in corso). Provato dal vivo in Edge con cartelle OPFS al posto del
  selettore: a mano, all'arrivo (preso dopo 120 s), all'orario (dopo 33 s).

**GPU RTX serie 50**: paddlepaddle-gpu cu126 non le supporta e legge le pagine vuote senza
errori (il worker se ne accorge all'avvio, `prova_lettura` in `ocr_worker.py`, e passa alla
CPU, ~35 s/pagina). Dal 23/11/2026 c'è `.venv-cu129` con paddlepaddle-gpu 3.3.1 per CUDA 12.9:
`avvia.bat` la crea sui PC con una RTX serie 50 e il server la preferisce alle altre
(`server/config.ts`). Misura su RTX 5060 Ti 16 GB: **0,7 s/pagina** (prima ~35). Banco
intero riletto davvero dalla GPU (25/11/2026, `OCR_CACHE=0 npm run harness -- --no-cache`,
811 pagine in 845 s): testata 417/426, voci esatte **784/948**, Q+P 812/948, contro 417/425 ·
799 · 825 della lettura CPU. La GPU legge in modo leggermente diverso (stessa confidenza,
~4% delle cifre diverse sulle pagine col retino di Progetto Costruzioni) e la messa a punto
dei parser era stata fatta sulle letture CPU: −15 voci, quasi tutte su Progetto (−6), Eureka,
Gecob e PF Future (−2 ciascuno). Il 26/11 i parser sono stati rimessi a punto sulle letture
GPU (sei correzioni, `docs/RICERCA_OCR_SOLUZIONE.md` §27): voci esatte **800/948**, Q+P
827/948, più della CPU. La misura del 23/11 (281 s, 798 voci) era sbagliata: 718
pagine su 811 venivano dalla cache del server (`.ocr-cache`, letture CPU). Il riconoscimento
va a lotti di 8 anche sulla GPU (`PADDLE_REC_BATCH`): con 16 la testata scendeva a 414.
Processi in parallelo (`PADDLE_WORKERS`) su 52 pagine, avvio dei modelli compreso: 1 → 24 s,
2 → 19 s, 3 → 20 s; resta 3.

**Stessa cartella su due PC** (OneDrive, 30/12/2026): un venv creato su un PC arriva sull'altro
ma lì non parte (`No Python at ...`: dentro ha il percorso del Python del PC che l'ha creato).
Per questo ognuno dei tre ambienti vale in due forme: quello comune (`.venv-cu129`,
`.venv-gpu`, `.venv`) e quello del singolo PC, con il nome del PC in coda
(`.venv-cu129-NOMEPC`, dove NOMEPC è `%COMPUTERNAME%`). `avvia.bat` chiede a
`shared\avvia\ambiente-python.bat` quale vale: se l'ambiente comune c'è ma è di un altro PC
crea accanto quello di questo PC e lascia intatto l'altro. Il server fa la stessa scelta senza
lanciare niente (`pythonOcr` in `server/config.ts`: guarda `home = ...` in `pyvenv.cfg` e
scarta l'ambiente se quel Python qui non c'è), e così `npm run harness` e
`npm run modulo-in-pdf`. Ogni PC prende l'ambiente giusto per la sua scheda: una RTX serie 50
ha `.venv-cu129-NOMEPC` anche se l'altro PC usa `.venv-gpu`. Su un PC solo non cambia niente.
Prove: `server/__tests__/config.test.ts`. Gli ambienti `.venv-*` non vanno nel repository.

## Export Import_Contratti (regole)

- Gold di riferimento: **`Import_Contratti (2).xls`** nella root → colonne, tipi (date serial,
  numeri veri), valori.
- Liste ufficiali in **`Elenchi/`**: DITTA, DIVISIONE, `cond_pagamento.json`, RIPARTIZIONE
  COMMESSE (→ PROGETTO), famiglie/sottofamiglie, Piano dei conti. Un file aggiornato viene
  riletto da solo (`fs.watch`); in alternativa `POST /api/elenchi/ricarica`. Le regole di
  aggancio sono in `src/lib/elenchi.ts`, condivise fra server e browser.
- **Commesse da Alyante via Ponte Trimble** (23/12/2026): all'avvio e ogni `OCR_COMMESSE_PONTE_MIN`
  minuti (default 30) `aggiornaCommesseDalPonte` in `server/alyante.ts` chiede al **Ponte Trimble**
  le commesse **aperte** di Alyante (`suite_link.gestionali('commesse')`, `shared/suite/CONTRATTI.md`
  § 16): l'OCR non si collega al database, il Ponte è l'unica app della suite su SQL Server, in sola
  lettura. Elenco in uso = commesse del Ponte + righe dell'Excel RIPARTIZIONE COMMESSE che il Ponte non
  ha. Ponte spento = solo Excel, senza errori (l'OCR non lo accende). `OCR_COMMESSE_PONTE=0` lo esclude.
  `POST /api/elenchi/ricarica` riprova anche il Ponte e risponde con `commesse_fonte`
  (`ponte+excel` o `excel`). Una commessa nuova aperta in Alyante viene riconosciuta senza toccare l'Excel.
- **PROGETTO/EPU**: match a prefisso sull'elenco commesse; nessuna corrispondenza → valore
  estratto + **cella rossa** nell'xlsx (da verificare a mano).
- Regole fisse: **EPU = PROGETTO**; COLL=1, FIRMATO=1, NODO=0; FORNITORE = P.IVA;
  DITTA 2 = COSEDIL S.p.A.; RG/RI da % ritenuta garanzia (5% → RG05 + R005).

## Architettura

```
Browser (Vite :5179)
  └─ React + TypeScript (App.tsx: UI e coda; src/lib/: file-input, export-*, import-contratti, salvataggio)
       └─ fetch /api/*
            └─ Express (:3007) [server.ts]
                 ├─ ocr_worker.py  (PaddleOCR, worker persistente, blocchi+coordinate)
                 └─ Ollama :11434 (qwen2.5:3b — assist opzionale)
```

### Percorso nativo: l'OCR è il ripiego, non la regola

Un PDF generato al computer e un `.docx` portano già il testo esatto — e il Word porta
anche le tabelle come tabelle. Rasterizzarli per darli all'OCR butta via entrambe le cose
e le rilegge peggio. `src/lib/testo-nativo.ts` li riduce allo stesso testo a righe che il
server riceve dall'OCR, spedito a `/api/ocr` nel campo `text`: **i parser non cambiano**,
cambia solo da dove arrivano le righe.

| Input | Percorso |
|---|---|
| PDF, pagina con layer di testo | `page.getTextContent()` → righe → `text` |
| PDF, pagina scansionata | rendering 3300px → PaddleOCR (come prima) |
| `.docx` | `mammoth.convertToHtml` → righe, tabelle comprese |
| `.doc` (Word 97-2003) | **non supportato** — mammoth legge solo OOXML: da salvare come `.docx` |

La scelta è **per pagina**, non per file: un contratto firmato con l'elenco prezzi
esportato in digitale porta le due nature nello stesso PDF (misurato sul dataset: Beton
Strade è nativo su 25 pagine e scansione sulle 3 delle firme).

Guardia: un layer di testo può essere l'OCR di qualcun altro (scansione passata per
Acrobat), non migliore del nostro e senza confidenza per riga. `layerUtile` applica la
stessa metrica di `testoGarbled` più una soglia di densità; se non passa, la pagina torna
all'OCR. "Scansiona con AI" resta una richiesta esplicita e scavalca la scorciatoia.

## Test (`npm test`, `npm run check`)

`npm test` (vitest) copre le librerie condivise (`src/lib/__tests__/`), l'aggancio agli
elenchi Alyante e le righe Import_Contratti (`server/__tests__/`, `src/lib/__tests__/`).
`npm run check` = typecheck (frontend + server) + ESLint + test: è quello che gira in CI.
Documenti firmati: `server/__tests__/firma.test.ts` (rotta e passo della firma della scansione
di cartella, con client finto + motore vero sulle fixture di `shared/firma/test_firma.py`:
`.p7m`, `.tsd`, `.m7m`, `pades.pdf`, `.p7s`; saltato se il motore non è installato) e
`src/lib/__tests__/firma.test.ts` (client del browser: buste, PDF firmati dentro, `.p7s`).

**Regressione sui contratti reali**: `server/__tests__/baseline.test.ts` rigioca la parte
deterministica della pipeline (testo → `estrai` → struttura → elenchi) su ogni cartella di
`tests/baseline/<contratto>/` (`ocr.txt` + `alyante.json` + `contratto.json`, prodotti dal
banco di prova qui sotto e **fuori da git**: sono documenti aziendali) e pretende lo stesso
JSON. Senza baseline la suite si salta. Dopo una modifica voluta ai parser:
`npm run baseline:aggiorna` riscrive i JSON — guardare prima il diff di vitest.

## Banco di prova offline (`npm run harness`)

Passa tutti i `.pdf` e `.docx` di `contratti/` per la pipeline REALE (stesse funzioni
della route `/api/ocr`, e lo stesso `src/lib/testo-nativo.ts` del frontend) senza browser, e **mette in cache su disco i blocchi OCR**: la prima volta
costa come una scansione normale, dopo ogni prova di parser costa secondi.

```bash
npm run harness                 # tutti i contratti
npm run harness -- Warm MADA    # solo i file col nome che contiene Warm o MADA
npm run harness -- --no-cache   # rifà anche l'OCR
npm run harness -- --no-nativo  # ignora il layer di testo: tutto all'OCR (misura di controllo)
npm run harness -- --assist     # abilita l'assist LLM (default OFF: non deterministico)
```

Come `server/lavori.ts`, l'estrazione riceve anche il testo pagina per pagina
(`estraiAssistito(testo, pagine)`): banco e app misurano la stessa cosa.

I riferimenti con cui si confronta (`npm run confronta-moduli -- contratti/moduli-da-md`)
sono moduli contratto per documento; oltre a scriverli a mano, un admin li crea dall'app
con **★ Salva come riferimento** in Modifica (vecchia versione in `moduli-da-md/_storico/`).

Output in `tests/out/<contratto>/`: `ocr.txt` (input esatto dei parser), `alyante.json`,
`contratto.json`; più `tests/out/_report.json` con pagine, righe, campi vuoti per file.
Per confrontare un prima/dopo basta copiare `tests/out` prima di modificare i parser.

In cache vanno i **blocchi** dell'inferenza, non il testo: il testo contiene già la
tabella ricostruita, quindi cachearlo congelerebbe proprio ciò che si sta modificando.

Strumenti di supporto:

| Comando | A cosa serve |
|---|---|
| `npx tsx tools/dbg_pagina.ts <nome> <pagina>` | Geometria OCR di una pagina: ogni riga con Y, X inizio/fine, testo, poi il testo ricomposto. Serve quando una tabella esce sbagliata |
| `node tools/dump_xlsx.mjs <file.xlsx>` | Legge un Import_Contratti compilato per confrontarlo con l'output |
| `DBG_TABELLA=1` / `DBG_FORN=1` / `DBG_PAGINE=1` | Diagnostica su stderr: confini di cella calcolati e, per le celle rilette, candidati e combinazione scelta (`[celle]`) / candidati ragione sociale / voci aggiunte o completate dalla pagina letta da sola |

## Risoluzione problemi

| Problema | Soluzione |
|----------|-----------|
| PaddleOCR non trovato | Ricreare il venv (vedi Prerequisiti) o impostare `PYTHON_BIN` |
| *Componente firma digitale non installato* su un `.p7m`/`.tsd`/`.m7m` (o *firma nel PDF non verificata* su un PDF firmato) | Lanciare `shared\firma\installa.bat` (serve la rete); `FIRMA_PYTHON` per un altro interprete |
| Server non raggiungibile — riprovo | Pagina aperta prima del backend (`npm run dev`: Vite è su prima) o backend spento. `App.tsx` ripete `/api/health` e `/api/elenchi` ogni 3 s finché rispondono; intanto la scansione della cartella non parte (l'automatica riprova al giro dopo) |
| Primo scan lentissimo | Normale una volta sola: download modelli (~30 MB) + caricamento |
| 0 articoli sempre (`[Tabella TSV] ricostruiti 0`) | Layout non ancora tarato: guardare la sezione `### TABELLA ARTICOLI` in MD |
| Assist AI spento | Normale: è opzionale. Per attivarlo: `ollama serve` + `ollama pull qwen2.5:3b` |
| Porta 3007 occupata | Il server riprova da solo fino a 10 volte |
| PROGETTO/EPU in rosso nell'xlsx | Commessa non in elenco → Ponte Trimble acceso? (`POST /api/elenchi/ricarica`, `commesse_fonte`); altrimenti aggiornare `Elenchi/2025.04.02 - RIPARTIZIONE COMMESSE.xlsx` |
| Tabella articoli sbagliata | Copiare la sezione `### TABELLA ARTICOLI` dal risultato MD e tarare i parser sul layout |
