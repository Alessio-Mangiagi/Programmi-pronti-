# Controllo di sicurezza — 16/11/2026

Versione cloud di DDT e Magazzino, prima della messa online su Vercel + Neon.

## Dati

- **Online solo dati reali.** Il database online parte vuoto; i dati di esempio si caricano solo nel
  database locale del PC. Doppio blocco: `npm run demo` si rifiuta con `DATABASE_URL` impostata, e la
  funzione (`server/magazzino/demo.ts`, `soloLocale`) rifiuta ogni database che non sia PGlite o
  qualunque esecuzione su Vercel. Coperto da un test.
- Cancellati i dati di prova locali (`.dati-locali/`: database con la demo e di prova, cookie dei
  test, log). Non erano nel repository (`.gitignore`) e non sarebbero andati online.
- Nel codice pubblicato non ci sono dati di prova né credenziali; la password `Password-Admin-1` esiste
  solo nella configurazione dei test, su un database in memoria.
- Storia di git controllata: nessuna password, chiave o stringa di connessione in nessun commit.

## Falle trovate e chiuse

| # | Gravità | Cosa | Correzione |
|---|---|---|---|
| 1 | Alta | Un utente poteva **riscrivere il prompt personalizzato di un altro** (bastava mandarne l'id). I prompt li copiano tutti in Claude.ai: si poteva alterare cosa estraggono gli altri dai DDT. | Modifica solo per chi l'ha creato o un admin, come già per l'eliminazione (`server/rotte/ddt.ts`). Test. |
| 2 | Media | **SheetJS 0.18.5** nel Lettore DDT: prototype pollution leggendo un Excel preparato (CVE-2023-30533) e ReDoS (CVE-2024-22363). La pagina legge i file WBS caricati dagli utenti. | Aggiornato a 0.20.3 dal sito ufficiale SheetJS (`web/ddt/lib/xlsx.full.min.js`). |
| 3 | Media | **Password deboli accettate** (bastavano 8 caratteri: `10101010` passava) su un login esposto a internet. | Almeno 10 caratteri, non solo cifre, almeno 4 caratteri diversi, senza nome utente, non tra le più usate. Vale anche per `ADMIN_PASSWORD`. Test. |
| 4 | Bassa | La **CSP permetteva script da tutto** cdnjs e jsdelivr: con un XSS si sarebbe potuto caricare un pacchetto qualsiasi. | Solo le cartelle delle librerie usate (html5-qrcode 2.3.8, tesseract.js 5.1.1 e il suo motore), percorsi di tesseract fissati. Provato nel browser: lettore codici e OCR targhe funzionano, un altro pacchetto è bloccato. |
| 5 | Bassa | `uuid` 8 dentro exceljs (avviso moderato; il difetto riguarda v3/v5/v6 con buffer, exceljs usa solo v4: non sfruttabile). | Forzato uuid 11.1.1 (`overrides` in package.json). |
| 6 | Solo sviluppo | vitest 3 / tinypool con avvisi critici: strumenti dei test, non vanno online. | vitest 4.1.12. `npm test` passa da `scripts/test.mjs` (Vitest 4 su Windows non parte da `c:\` minuscolo). |

`npm audit`: 0 vulnerabilità, dipendenze di produzione e di sviluppo.

## Controllato e in ordine

- **Accesso**: account riletto dal database a ogni richiesta (disattivato o password cambiata = fuori
  subito); nuovo id di sessione al login; cookie HttpOnly, SameSite=Lax, Secure; `SESSION_SECRET`
  obbligatorio su Vercel; freno ai tentativi nel database; tempo di risposta uguale per account
  inesistenti.
- **Permessi**: ogni rotta ha il suo controllo (accesso, admin, commessa). Le rotte del DDT filtrano
  sempre per la commessa della sessione, verificata come abilitata all'account: archivio, paniere,
  progetti e convalide di un'altra commessa non sono raggiungibili.
- **CSRF**: scritture solo con JSON, Origin dello stesso sito, Sec-Fetch-Site same-origin.
- **SQL**: valori sempre come parametri; i nomi di colonna e tabella composti vengono da elenchi fissi.
- **XSS**: le pagine passano ogni dato da `h()` / escape prima di scriverlo; React nel Lettore DDT;
  nessun `dangerouslySetInnerHTML`; CSP senza script inline.
- **Errori**: gli errori interni rispondono con un messaggio generico (il dettaglio va solo nel log).
- **Upload**: foto dei mezzi verificate come JPEG e limitate (1,8 MB / 200 kB); corpo massimo 4 MB.
- **Build pubblicato** (`public/`): nessuna source map, nessun segreto.
- **Intestazioni**: CSP, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy anche sui file statici
  serviti da Vercel (`vercel.json`).

## Da sapere (scelte, non falle)

- **Il Magazzino è unico per l'impresa**, come nella suite: chi ha un account vede tutte le ubicazioni
  e i movimenti, non solo quelli delle sue commesse (eliminare e amministrare resta agli admin). Se
  servisse limitarlo per commessa, è una modifica da decidere.
- Dopo il primo accesso conviene togliere `ADMIN_PASSWORD` dalle variabili di Vercel.
- I pannelli InCampo e SkyTower e la pagina "Conversione automatica" del DDT, ereditati dalla suite e
  non raggiungibili, sono stati tolti dal codice il 20/11/2026.

## Richieste di account (aggiunte il 16/11/2026)

Pagina pubblica, quindi: password scelta cifrata subito e mai nelle email; commesse non mostrate a chi
non ha un account; 3 richieste per PC ogni 15 minuti e 30 in attesa in tutto; campo trappola per i bot;
dati di chi compila passati da escape nell'HTML delle email e oggetto su una riga; link nelle email da
`APP_URL` / indirizzo di produzione di Vercel e mai dall'intestazione Host (niente link verso siti
falsi); approvazione solo da amministratore entrato, in transazione (due admin insieme: vince il primo);
dopo il login si torna solo a pagine `/admin` (il parametro `dopo` non porta su altri siti). Coperto da
7 test (`test/richieste.test.ts`).

## Password dimenticata (aggiunta il 16/11/2026)

Rischio: chiunque può chiedere una nuova password per il nome utente di un altro, scegliendola lui; se
l'amministratore approva senza verificare, consegna l'account. Difese: dati registrati sull'account
mostrati accanto a quelli della richiesta, differenze e account amministratore in rosso (anche
nell'oggetto dell'email), spunta obbligatoria "ho verificato che è il titolare", vecchia password
valida fino alla decisione, sessioni chiuse all'approvazione, esito all'email registrata e mai a quella
scritta. La pagina risponde allo stesso modo per nomi esistenti e inesistenti (la password si cifra in
entrambi i casi); resta una differenza di tempo quando parte l'email all'amministratore, accettata: i
nomi utente (nome.cognome) non sono un segreto. Coperto da 6 test.

## Secondo controllo, 16/11/2026 pomeriggio

Sul codice entrato oggi (richieste di account, password dimenticata, email, archivio condiviso).

| # | Gravità | Cosa | Correzione |
|---|---|---|---|
| 7 | Media | La richiesta di account rispondeva "nome utente non disponibile" per i nomi già esistenti: da internet si scopriva quali account ci sono (la password dimenticata invece lo nascondeva). | Risposta sempre uguale. Un nome già di un account si salva lo stesso e viene segnalato all'amministratore (badge e avviso nell'email); un nome con già una richiesta in attesa non si salva. Test aggiornato. |
| 8 | Bassa | Il controllo d'origine accettava anche `multipart/form-data`, che il cloud non usa (le foto arrivano in JSON). Un tipo di contenuto che un form di un altro sito può impostare. | Solo JSON. (Restavano comunque Origin, Sec-Fetch-Site e SameSite=Lax.) |
| 9 | Igiene | La tabella dei tentativi teneva per sempre una riga per ogni IP che aveva fatto una richiesta o sbagliato una password. | Pulizia delle righe scadute da più di un giorno, ogni tanto. |

Controllato e in ordine: escape nell'SVG dei codici a barre (testo dall'URL, rotta autenticata);
`Content-Disposition` degli Excel senza caratteri di controllo né virgolette; parametro `dopo` del login
limitato a `/admin`; email di esito sempre all'indirizzo registrato; `npm audit` 0 vulnerabilità.

Restano fuori dal codice, e vanno fatti dall'amministratore: cambiare la password iniziale
dell'amministratore (generata e comunicata in chat), rigenerare la chiave Resend se è passata da una
chat, togliere `ADMIN_PASSWORD` dalle variabili di Vercel dopo il primo accesso.

## Account "solo i suoi cantieri" (20/11/2026)

Un account limitato vede e usa nel Magazzino solo le ubicazioni delle sue commesse. Applicato con una
**lista di permesso** (`server/magazzino/limitati.ts`): ogni rotta del Magazzino non elencata risponde
403, così una rotta aggiunta in futuro nasce chiusa e va aperta di proposito, con il suo filtro. Le rotte
aperte filtrano per le ubicazioni visibili (elenchi, plancia, quantità e "dove" degli articoli, scansioni,
foto, scadenze, rapporti) e rifiutano partenze e arrivi fuori dai suoi cantieri (movimenti, prelievi,
spostamenti dei mezzi). L'account si rilegge a ogni richiesta: togliere o mettere il limite vale subito.
Gli amministratori non sono mai limitati. 8 test (`test/limitati.test.ts`), fra cui uno che prova dieci
rotte non previste.

Trovato durante i test: il caricamento dell'account a ogni richiesta (`caricaUtente`) aveva un suo elenco
di campi e non leggeva il nuovo flag, quindi il limite non scattava. Corretto prima della pubblicazione.
