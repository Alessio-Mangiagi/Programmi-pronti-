<!-- "><(((º> sabusabu <º)))><" -->
# Cose da implementare per finire i programmi

Elenco delle attività **di sviluppo** ancora aperte, dalla più semplice alla più impegnativa.
Viene dal foglio «Attività» di `Stato avanzamento programmi.xlsx` (aggiornamento del 26/11/2026 sera):
89 attività aperte, di cui 36 da sviluppare. Le altre 53 (decisioni, lavori dell'IT, prove sul campo)
non sono qui: restano nel foglio.

- I giorni sono le stime del foglio.
- «Aspetta» dice che cosa serve prima di poter cominciare; «—» vuol dire che si può fare subito.
- Il numero fra parentesi è l'ID dell'attività nel foglio.
- **Auguri è escluso dal giro di lavoro** (indicazione del 26/11/2026): le sue due voci restano in elenco
  ma non si toccano.
- **Copilota è finito** (dichiarato dall'utente il 27/11/2026): la voce degli straordinari esce dal giro di
  lavoro e resta nel foglio come «dopo la consegna, solo se richiesto». Il sito su Vercel si aggiorna solo
  su richiesta dell'utente (l'ultima il 30/11/2026: più proprietari, paga per periodo, Excel con le formule,
  pubblicata solo la cartella Logbook su `main`).
- Il 27/11/2026 le chiusure del registro qui sotto sono state riportate nel foglio: 75 attività aperte.
- Il 30/11/2026 riportate anche quelle del 27 e del 30/11 (166, 24, 22, 32, 167, 33, la 10 rimandata
  come «Bloccato») più il riavvio di InCampo (145): 69 attività aperte, suite al 93,3%, fine stimata
  29/03/2027.
- Il 07/12/2026 riportato nel foglio il giro del 01/12 (122, 23, 63, 19, 21, 54 fatte, 55 saltata, OCR comune
  nuovo e fatto): 66 attività aperte, suite al 94,4%, fine stimata 03/03/2027.
- Il 07/12/2026 sera, fuori elenco (resto della 63): pagina Moduli di VFP Transfer anche da una cartella configurata e
  dal DMS di origine. Foglio: 66 attività aperte (la prova con la cartella vera entra nella voce delle maschere vere),
  suite al 94,5%, fine stimata 03/03/2027.
- Il 07/12/2026 notte, risposte «1 … 2abc 3a» e «1a 2b 3a 4a»: posta e cartelle delle commesse, zip di Confronto,
  strumenti del Lettore DDT, pre-collaudo SkyTower U49-U60, utente tecnico di SkyTower. Foglio: 72 attività aperte
  (6 nuove: passi dell'IT per la posta, prova dall'esterno, DMARC, account tecnico di SkyTower sul server, due scelte
  su SkyTower), suite al 94,6%, fine stimata 04/03/2027.
- Il 09/12/2026 riportate le osservazioni del pre-collaudo SkyTower corrette (U50, U58, U23) e le scelte «1a 2a»
  sulle due voci aperte di SkyTower (201 account personali di `cde dev`, 202 proprietario platform admin), passate a
  «In corso». Foglio: 72 attività aperte (2 in corso), suite al 94,6%, fine stimata 05/03/2027 (un giorno in più
  solo per la data d'inizio spostata al 10/12).
- Il 09/12/2026 sera fatte 201 e 202 (ADR-60: proprietario con l'account platform admin riconosciuto per email, account
  del portale fuori dagli account personali di `cde dev`; 9ade059, 7e1afdb, 1326894) e reso stabile il test del ri-OCR
  di SkyTower (91e0a3c). Foglio: 70 attività aperte, suite al 94,6%, fine stimata 04/03/2027.

Stato: `[ ]` da fare, `[x]` fatto, `[-]` escluso o rimandato.

## 1. Veloci (fino a mezza giornata)

| Stato | Programma | Cosa | Giorni | Aspetta |
|---|---|---|---|---|
| [x] | Installer e firewall | Sostituire `InstallaSuite.exe` in radice con quello ricostruito (131) | 0,1 | già fatto: vedi registro |
| [-] | Auguri | Ricontrollare `npm audit` a ogni release di whatsapp-web.js (149) | 0,2 | escluso |
| [-] | Lettore DDT | Togliere `static/js/enhancements.js`, caricato ma non usato (6) | 0,5 | non va tolto: è usato, vedi registro |
| [x] | Lettore DDT | Unire gli aggiornamenti Dependabot: anthropic sdk, helmet, sviluppo (7) | 0,5 | — |
| [x] | Analista Dati | Unire gli aggiornamenti Dependabot: dotenv, mysql2, sviluppo (11) | 0,5 | — |
| [x] | Confronto Documenti | Unire gli aggiornamenti Dependabot: requests, waitress, e aggiornare `requirements.lock` (12) | 0,5 | — |
| [x] | OCR Documenti | Unire gli aggiornamenti Dependabot: multi, sviluppo (15) | 0,5 | — |
| [x] | Scadenzario | Unire gli aggiornamenti Dependabot: openpyxl, pytest (20) | 0,5 | — |
| [x] | Verifica Requisiti | Unire gli aggiornamenti Dependabot: express-rate-limit, pdfjs-dist, sviluppo (25) | 0,5 | — |
| [x] | InCampo | Unire gli aggiornamenti Dependabot: react-router-dom, plugin-react, boto3, pypdfium2 (34) | 0,5 | — |
| [x] | Ponte Trimble | Unire gli aggiornamenti Dependabot: express, pdfjs-dist (57) | 0,5 | — |
| [-] | Auguri | Aggiornare express 5.3.0 (58) | 0,5 | escluso |
| [x] | Codice condiviso | Tetto agli errori per programma chiamante su `/api/verifica-password` (147) | 0,5 | — |
| [x] | OCR Documenti | Ultime 2 voci che la scheda video perde rispetto alla CPU: AQ3 nolo «L50.00 €» e codice G.01.064.3 (166) | 0,5 | — |

## 2. Una giornata

| Stato | Programma | Cosa | Aspetta |
|---|---|---|---|
| [-] | Analista Dati | Tuning del filtro di pertinenza (`scope.ts`) e `LLM_CONCURRENCY` più alto (10) | rimandata il 27/11: manca un obiettivo |
| [x] | Analista Dati, OCR Documenti, form-core | Salto a vitest 5 e strumenti di sviluppo con avvisi (148) | — |
| [x] | Verifica Requisiti | Confidenza per pagina da Tesseract (tsv) per la soglia `CONFIDENZA_MINIMA` (22) | — |
| [x] | Verifica Requisiti | Test di integrazione delle rotte HTTP (24) | — |
| [x] | OCR Documenti | Provare i modelli PP-OCRv5 server, misurati sul banco (167) | — |
| [-] | Copilota | Straordinari nel calcolo delle ore e negli estratti (174) | fuori dal progetto, finito il 27/11: solo se il committente li chiede |
| [ ] | VFP Transfer | Nolo a caldo e righe INPS/INAIL a puntini nei format contrattuali (62) | format veri |
| [ ] | VFP Transfer | Agganciare `sorgente_sql.py` a GUI e servizio con `TRANSFER_LOCK` (69) | driver ODBC 18 |
| [ ] | InCampo | Deploy staging e produzione: `.env`, SMTP, storage, compose, primo admin (27) | server Linux |
| [ ] | SkyTower | Rilascio in produzione: `deploy-skytower.yml`, smoke test, runbook DR (47) | pentest e collaudo |

## 3. Due giorni

| Stato | Programma | Cosa | Aspetta |
|---|---|---|---|
| [x] | InCampo | Export PDF del modulo inviato (report firmato) e CSV dei task (32) | già fatto: vedi registro |
| [x] | InCampo | Notifiche in-app (badge, lista) e riepilogo giornaliero via email (33) | — |
| [ ] | Scadenzario | Notifiche WhatsApp reali (18) | scelta del provider |
| [ ] | SkyTower | Test di carico su staging: 500 utenti, upload 1 GB, 1M documenti (44) | server con Docker |
| [ ] | VFP Transfer | Prima prova reale contro VFP e Microsoft 365 (66) | credenziali VFP, app Azure |

## 4. Tre giorni

| Stato | Programma | Cosa | Aspetta |
|---|---|---|---|
| [x] | Scadenzario | OCR degli attestati per precompilare le scadenze (19) | — |
| [x] | Verifica Requisiti | Collegare PaddleOCR e/o Claude vision (21) | solo PaddleOCR (scelta 2a) |
| [x] | Verifica Requisiti | Editor a campi per le checklist, oggi JSON a mano (23) | — |
| [x] | Ponte Trimble | Ponte verso OCR Documenti per i PDF scansionati (54) | prova sui PCQ veri: voce nuova |
| [-] | Ponte Trimble | Operazioni del WSDL Field View oltre `AddForm` (55) | saltata (5c): manca il WSDL |
| [x] | Codice condiviso | Firma digitale: firme staccate `.p7s`, buste `.tsd`/`.m7m`, verifica PAdES (122) | — |
| [x] | VFP Transfer | Pagina «Moduli» con le sue API in `vfp_gui.py` (63) | sui moduli di esempio (6a) |

## In sintesi

- Fattibili subito, senza aspettare nessuno: 26 attività, circa 26 giorni di lavoro (al 26/11 sera ne sono chiuse 12, il 27/11 la 166, la 24, la 22, la 32 e la 167, rimandata la 10, il 30/11 la 33, il
  01/12 la 122, la 23, la 63, la 19, la 21 e la 54, saltata la 55: non ne restano).
- Ferme in attesa di server, credenziali esterne o decisioni: 10.
- Escluse: le 2 di Auguri.

## Registro del lavoro

| Data | Attività | Esito |
|---|---|---|
| 26/11/2026 | Installer (131) | Già a posto: `InstallaSuite.exe` in radice è del 26/11 10:17, successivo all'ultima modifica di `installa-suite.py` (10:07). Nessun lavoro da fare |
| 26/11/2026 | Lettore DDT, `enhancements.js` (6) | Non tolto: `app.tsx` lo usa per annulla/ripeti, avviso di salvataggio e tema scuro. Corretta la nota in `lettore-ddt/UNUSED_FILES_REPORT.md` |
| 26/11/2026 | Confronto Documenti (12) | requests 2.34.2, waitress 3.0.2. 57 test passati |
| 26/11/2026 | Scadenzario (20) | openpyxl 3.1.5, pytest 9.2.0. 69 test passati |
| 26/11/2026 | InCampo (34) | boto3, pypdfium2, react-router-dom 7.18.5, plugin-react 6.2.1. 388 test, e2e 14/14 |
| 26/11/2026 | Ponte Trimble (57) | express 5.3.0, multer 2.5.0, pdfjs-dist 6 (adattata l'estrazione PDF). 73 test passati |
| 26/11/2026 | Verifica Requisiti (25) | express-rate-limit 8, pdfjs-dist 6, jest 30 (codice adattato). 55 test passati. TypeScript 7 non applicato: ts-jest non lo accetta |
| 26/11/2026 | Analista Dati (11, 148) | dotenv 18, mysql2 3.24.6, vitest 5, vite 8, TypeScript 7. 233 test passati |
| 26/11/2026 | OCR Documenti (15, 148) | React 19.3, vite 8, eslint 10.15. 292 test passati. TypeScript 7 non applicato: typescript-eslint non lo accetta |
| 26/11/2026 | form-core di InCampo (148) | vitest 5. 187 test passati |
| 26/11/2026 | Lettore DDT (7) | helmet 8.3.0, SDK Anthropic 1.6.0, jest 30, supertest 7, React 19.3. 341 test passati. Non applicati eslint 10 (serve la configurazione nel formato nuovo), vite 8 e plugin-react 6 (conflitto con Babel 7 di jest), TypeScript 7. Da provare una conversione vera con Claude |
| 26/11/2026 | Portale, tetto su `/api/verifica-password` (147) | 500 password sbagliate in 15 minuti per programma, poi 429. 126 test passati. Vale dal prossimo riavvio del Portale |
| 27/11/2026 | OCR Documenti, ultime 2 voci della scheda video (166) | Recuperate tutte e due, più cinque voci con lo stesso difetto: voci esatte 800 → 809/948, Q+P 827 → 828; cambiano solo AQ3 nolo, Contratto.pdf e Contratto_fornitura, tutti in meglio. 295 test passati |
| 27/11/2026 | Verifica Requisiti, test di integrazione delle rotte (24) | 8 casi su HTTP vero: checklist, documenti, verifiche, report, ricerca, gate acceso col token della suite. Cartella temporanea, `data/` mai toccata. 63 test passati, nessun difetto trovato nelle rotte |
| 27/11/2026 | Verifica Requisiti, confidenza per pagina da Tesseract (22) | Una lettura, due uscite (txt e tsv); confidenza = media delle parole pesata sulla lunghezza. Provata su pagine vere: contratto pulito 0,85, pagina di traverso 0,24 (sotto la soglia 0,6 → «dubbio»). 66 test passati |
| 27/11/2026 | InCampo, PDF del modulo e CSV dei task (32) | Già fatti prima dell'arrivo nella suite («Scarica PDF» con la firma, «Esporta CSV» nella pagina Task): il foglio era indietro. Controllandoli: nei CSV un testo che inizia con «=» Excel lo eseguiva, ora esce con l'apostrofo davanti (anche il CSV del registro operazioni); testata del PDF «INCAMPO» al posto di «FIELD VIEW»; test della firma nel PDF ed e2e dell'esportazione. 389 test, e2e 15/15 |
| 27/11/2026 | OCR Documenti, modelli PP-OCRv5 server (167) | Per la pagina intera no: il riconoscitore grande legge peggio l'italiano, il rilevamento grande costa 31 s a pagina. Entrato il riconoscitore grande per le sole celle dei numeri che non tornano, più la somma P.U. lavori + P.U. oneri: voci esatte 809 → 823/948, Q+P 828 → 842, senza tempo in più. Misurato e non collegato: rilevamento grande sulle 11 pagine retinate di Progetto, banco 844/948 ma ~6 minuti in più su quel contratto (da decidere). 300 test |
| 30/11/2026 | OCR Documenti, seconda passata col rilevamento grande (seguito della 167) | Scelta 1a dell'utente: le pagine con voci i cui conti non tornano si rileggono intere con PP-OCRv5_server_det (`PADDLE_DET_SECONDA=0` la spegne). I 31 s a pagina del 27/11 erano la scheda video piena (Ollama appesi, chiusi col permesso dell'utente): ~1 s a pagina. Banco 823 → 846/948 voci esatte, Q+P 842 → 867, nessun contratto peggiora. Commit 23437b8, 318ca7b |
| 30/11/2026 | InCampo, notifiche in-app e riepilogo via email (33) | Scelte 1a 2a 3a 4a: campanella nel sito (non lette, ultime 30, clic che apre, «Segna tutte come lette»); email a scelta di ognuno nelle «Preferenze email»: subito, riepilogo alle 7 lun-ven solo se c'è qualcosa (default: non lette + task aperti e scaduti), niente; SMTP cifrato sulla 465 per Aruba; stati del task in italiano nelle email («Task risolto»). 399 test, e2e 16/16. I test non accendono più il worker vero sul database del .env |
| 01/12/2026 | Codice condiviso, firma digitale (122) | Scelte dichiarate: .p7s col documento, .tsd/.m7m come i .p7m, PAdES; fatto SENZA pyHanko (il .venv della firma si crea solo se manca: una libreria nuova avrebbe rotto i PC installati). Motore 8d6e48d, c42255b; SkyTower 7d87296 (migrazione 0048, .p7s abbinato nello stesso contenitore); agganciato in VR, OCR, DDT, Confronto, Ponte. Tre contratti veri «valida» in 1-2 s |
| 01/12/2026 | Verifica Requisiti, editor delle checklist (23) | Risposta 3: modifica solo agli abilitati, li decidono gli admin (data/permessi.json). Editor a campi, «Prova sul documento», scheda JSON. 808e9af, c055253; jest 84 |
| 01/12/2026 | VFP Transfer, pagina «Moduli» (63) | Risposta 6a: sui moduli di esempio; allegati della posta solo per riferimento. 46bc96a, 784926a; 240 test |
| 01/12/2026 | OCR comune (scelta 1a) | Rotta /api/suite/ocr in OCR Documenti e suite_link.accendi() (8938e39, 94749ed, 6238079, 5c2dd81): un solo PaddleOCR per tutta la suite, acceso da solo quando serve |
| 01/12/2026 | Scadenzario, attestati (19) | pdftotext → OCR Documenti → Tesseract, niente AI; 085081f; pytest 76; provato con PDF e foto |
| 07/12/2026 | Verifica Requisiti, PaddleOCR (21) | Risposta 2a: solo PaddleOCR, ripiego Tesseract. b6f8e27; jest 100; 16 pagine in 15 s (Tesseract 111 s) |
| 07/12/2026 | Ponte Trimble, PCQ scansionati (54) | 17d8ecb; 90 test; PCQ reso scansione 6/6 controlli e 78/78 campi anche girato o storto di 1°. Risposta 4a: i PCQ veri li dà l'utente (voce nuova nel foglio) |
| 01/12/2026 | Ponte Trimble, WSDL Field View (55) | Saltata dall'utente (5c): nel repository non c'è il WSDL |
| 07/12/2026 | Posta e cartelle delle commesse (risposte 1a 2b 3a 4a) | Ogni commessa ha un indirizzo dell'azienda (`<codice>@documenti.cosedilspa.com`, proposto dal portale, modificabile) e una cartella condivisa in rete; il ricevitore di VFP Transfer porta gli allegati nella cartella con controlli SPF/DKIM/DMARC, antivirus e quarantena; la pagina Moduli propone le cartelle; l'installatore crea e condivide la cartella. 462ef82, 40bacd9, c7f16e4, a53f58f, 3a446f2, ee51bc9. Da attivare quando l'IT mette MX e porta 25 |
| 07/12/2026 | Confronto, Lettore DDT, SkyTower (risposte 2abc, 3a) | Zip autonomo rifatto (2e7f41d); ESLint 10 e Vite 8, TypeScript 7 non ancora (8306a93, cf496c4); pre-collaudo U49-U60 con 5 difetti corretti e 2 scelte aperte (ef6c3c2, 5b5219e, d9c569f); utente tecnico di SkyTower in sviluppo (25b8fd8) |
| 07/12/2026 | VFP Transfer, pagina Moduli: origini cartella e DMS (resto della 63) | «Scegli da una cartella» (MODULI_CARTELLE, solo nel .env; la pagina non manda mai un percorso del disco) e «Scegli da SkyTower» (permessi di chi usa la pagina, email inclusa). 1faf66a, b66c4da, 4767307; 244 test; provata dal vivo su SkyTower acceso in sola lettura. Da provare con la cartella vera delle scansioni (voce 193) |
| 10/12/2026 | Librerie di tutti i programmi (fuori elenco, «vai avanti su tutti gli altri») | Aggiornate solo nella stessa serie, un commit per programma: Lettore DDT 15583ba (SDK Anthropic 1.19, express 5.3; jest 356), Analista Dati 51360c7 (233), OCR Documenti c9ce844 (check 328), Verifica Requisiti 2ed9dc3 (100), InCampo 3f5a519 + 21bbf35 (oxlint 1.97 ha trovato una risposta vecchia che poteva sovrascrivere il riquadro Magazzino di un altro cantiere: corretto; e2e 16/16), SkyTower bda40e8 (react-router-dom 7.18.7, mammoth, read-excel-file; e2e office/rinomina/admin 7/7). Portale e Ponte Trimble già aggiornati. Prova «PC nuovo» dei programmi Python con le ultime versioni ammesse dai requirements: VFP 256 (pypdf 7.3), InCampo 399 (fastapi 0.166, pillow 13), Confronto 97, Scadenzario 76; corretto in InCampo un avviso di SQLAlchemy 2.1.10 (e7189ba). Restano fuori i salti maggiori (TypeScript 7 non accettato da ts-jest e typescript-eslint; MUI 9, React 19, vite 8 di SkyTower; helmet 9, zustand 5, recharts 3, SDK Anthropic 1.x di Analista Dati, pdfjs-dist 6) |

Gli aggiornamenti delle librerie sono stati applicati sul ramo di lavoro `feat/estrazione-dms`, non unendo le
PR di Dependabot su `main`: le PR si chiuderanno da sole quando il ramo arriverà su `main`. Restano fuori le
PR che non erano in elenco (azioni di GitHub, `@mui/icons-material` 9 e react-router-dom di SkyTower, Auguri).
