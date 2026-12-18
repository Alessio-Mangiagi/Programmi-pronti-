<!-- "><(((º> sabusabu <º)))><" -->
# Confronto Documenti online (Vercel)

Questa cartella contiene una copia di [Confronto Documenti](../confronto-documenti/) pubblicata su Vercel come
programma a sé stante: **https://confronto-documenti.vercel.app**. Non usa il Portale né il resto della suite,
e fa le stesse cose dell'originale:

- OCR delle scansioni;
- PDF firmati (`.p7m`, `.tsd`, `.m7m`, PAdES) con la verifica della firma;
- file grandi;
- confronti in lotto;
- report Word, PDF ed Excel;
- revisione delle differenze;
- Storico di 30 giorni.

La guida per chi usa il programma è il capitolo
[Versione online](../confronto-documenti/docs/guida/08-versione-online.md) della guida di Confronto Documenti.

## Differenze rispetto all'originale, e perché

Vercel mette dei limiti che il programma in rete aziendale non ha. Ecco come li gestisce questa copia.

| Limite di Vercel (piano Hobby) | Come lo gestisce questa copia |
|---|---|
| Una richiesta può portare al massimo 4,5 MB | Il browser carica i file **direttamente nello store Vercel Blob** (`confronto-documenti-file`, Francoforte), con un token valido per un solo file (`/api/blob/token`, `blob_store.token_cliente`). Al server arriva solo il nome del file nello store. Limite per file: 200 MB. |
| Una funzione dura al massimo 300 s | Il confronto lavora **a giri** (`run_compare` in `server.py`). Ogni giro si ferma prima di 270 s e restituisce `status: "continua"` insieme a uno `stato`: testi OCR già letti, pagine e anteprime fatte. Il browser (`ui/js/carica.js`) richiama `/api/compare` con quello stato e il lavoro riparte da dove era rimasto. Il risultato finale è identico a quello di un giro solo (verificato pagina per pagina, comprese le anteprime). |
| Il disco della funzione è temporaneo e ogni istanza ha il suo | Lo Storico (`storico.py`) e le anteprime stanno nello store, in `storico/<id>/`: `job.json`, `riassunto.json` e `anteprime-<n>.zip` (uno zip per giro). I file caricati stanno in `caricati/<32 hex>/` e si cancellano a fine confronto. |
| Non c'è Tesseract installato | Si usa `tesserocr`: la sua wheel contiene già Tesseract 5.5. I modelli `ita`, `eng` e `osd` sono in `tessdata/`. Con gli stessi parametri dell'originale (`--oem 1 --psm 3`) la lettura è uguale o leggermente migliore (Tesseract 5.5 invece di 5.4). |
| Un solo cron al giorno | `/api/pulizia` gira alle 03:15 UTC e chiede l'header `Authorization: Bearer CRON_SECRET`. Cancella i confronti più vecchi di 30 giorni, quelli rimasti a metà da più di 24 ore e i caricamenti rimasti nello store da più di 24 ore. |
| Nessun Portale né SSO | Si entra dalla pagina `/accesso` (`ui/accesso/`), copia della pagina di accesso del Portale, che dà un cookie di sessione di 8 ore (vedi «Accesso» più sotto). Vale la password del Portale, controllata con la sua impronta (`CONFRONTO_PASSWORD_SCRYPT`); in alternativa vale `CONFRONTO_PASSWORD`. Online, senza nessuna delle due il programma risponde 503: non resta mai aperto a tutti. |

Lo Storico che compare nella lista è quello del browser: i riassunti stanno nel `localStorage` per 30 giorni. Il
server non tiene un elenco per utente, perché l'utente è uno solo.

## Entrare con le credenziali del Portale (dal 18/12/2026)

Il Portale gira in ufficio e da Vercel non si raggiunge. È il Portale che consegna qui, firmati, chi può
entrare e con quale impronta della password. Contratto: `shared/suite/CONTRATTI.md` § 13 (ramo `main`).

- **Variabile.** `PORTALE_CHIAVE_PUBBLICA` nel progetto Vercel: la chiave pubblica del Portale, che la scrive
  all'avvio e in `GET /api/online`. Senza, tutto questo è spento.
- **Dal Portale.** «Confronto Documenti online» nella home apre `/accesso/portale?b=<biglietto>`: 60 secondi,
  una volta sola per istanza (`server._chi_dal_biglietto`).
- **Dalla pagina di accesso.** Valgono username (o email) e password del Portale. Il Portale manda la copia
  degli utenti a `POST /api/portale/utenti`; la applica `utenti.applica_elenco_portale`.
- **Utenti.** Chi arriva dal Portale diventa un utente `"portale": true` di `utenti.json`: amministratore se lo è nel Portale (vede tutti i confronti), altrimenti utente normale
  (vede solo i suoi confronti), con lo storico, senza una password di questo programma. Tolto dall'elenco del
  Portale, sparisce e la sua sessione si chiude.
- **Utenti creati qui** (`strumenti/utenti_online.py`): restano. Se il Portale ha lo stesso username, in più
  vale la password del Portale (`impronta_portale`).
- **Utente principale.** Resta quello delle variabili. La sua password del Portale arriva con la copia: non
  serve più `strumenti/sincronizza_password.py` a ogni cambio. `CONFRONTO_PASSWORD_SCRYPT` resta valida.
- **Cambio password.** Un utente nato dal Portale la cambia nel Portale: `/api/password` risponde 400.

Prove: `tests/test_portale.py`.

## Confronto sul solo testo (dal 17/12/2026, solo in questa copia)

L'originale confronta riga per riga dentro coppie di pagine. Va bene per due versioni dello stesso file, ma se
i documenti arrivano da fonti diverse (Word e il suo PDF, due programmi, una scansione e l'originale) le righe
vanno a capo in altri punti e tutto risulta diverso.

Qui c'è l'opzione **Solo il testo** (`solo_testo`, accesa se non detto): `solo_testo.confronta` mette in fila
le parole di tutto il documento, senza righe né pagine, e confronta quelle. Poi riporta il risultato sulle
pagine di A con le stesse `ops` di sempre, così pagina, report, revisione e Storico non cambiano.

| Cosa | Come |
|---|---|
| A capo e salti di pagina | Non esistono nella sequenza di parole. |
| Parola spezzata a fine riga | Ricucita con la riga dopo. Tiene due chiavi (con e senza trattino) e vale quella che c'è nell'altro documento. |
| Virgolette, trattini, legature, apici | `norma_tipografica`: NFKC più una tabella di varianti. Maiuscole, accenti e punteggiatura restano testo. |
| Puntini degli elenchi | Tolti a inizio riga (anche i caratteri ad uso privato dei font Symbol). |
| Numeri di pagina | Tolti solo se crescono con le pagine: un importo da solo in fondo al foglio resta. |
| Intestazioni ripetute | Regola dell'originale (devono esserci in tutti e due). Se l'altro è un foglio solo (`.docx`, testo) bastano le ripetizioni di uno. |
| Numeri degli elenchi di Word | Ignorati solo se uno dei due è un `.docx` e il numero sta da una parte sola a inizio riga. |
| Paragrafo spostato | `moved`, almeno 5 parole identiche. |
| Stesse lettere, altri spazi | `change` con `incerta`, mai sui numeri. |

Cose da sapere per chi ci mette mano:

- **Coppie di pagine.** Con l'opzione accesa `run_compare` non chiama `align_pages`: accoppia le pagine per
  numero solo per fare le anteprime di tutte. Ogni op porta `pb`, la pagina di B a cui si riferisce `yb`;
  `ui/js/viewer.js` apre l'anteprima lì. Non ci sono pagine `missing`.
- **Riquadri delle immagini.** Valgono solo dove le due pagine hanno la stessa forma (`stessa_forma`: stesso
  numero di righe, quasi tutte con la stessa prima parola) e lo stesso numero. Altrove `boxes` è vuoto.
- **Regola da non rompere.** Togliere una riga da un documento solo non deve poter nascondere una differenza:
  se l'altro quella riga ce l'ha, resta e si vede. Le regole che tolgono da tutti e due sono quelle
  dell'originale, più strette.
- **Tempi.** Fino a 6.000 parole il confronto è completo; oltre usa l'euristica di `difflib` sulle parole rare
  (`PAROLE_CONFRONTO_PIENO`). 90.000 parole, circa 300 pagine: 3 secondi.
- **Word.** `_docx_text` ora legge paragrafi e tabelle nell'ordine del documento e rende maiuscolo il testo
  che Word mostra maiuscolo per formato. Le note a piè di pagina non si leggono.
- **Originale.** `confronto-documenti/` non ha questa opzione. Se serve anche lì vanno portati `solo_testo.py`,
  il ramo in `run_compare`, la casella e `pb` in `viewer.js`.

Prove: `tests/test_solo_testo.py`.

## File principali

Questi file sono stati scritti apposta per la versione online, oppure cambiati rispetto all'originale:

| File | Cosa fa |
|---|---|
| `ambiente.py` | Prepara le variabili prima di tutto il resto: niente SSO, dati in `/tmp`, motore della firma in `firma/`, `ONLINE` quando c'è `VERCEL`. |
| `blob_store.py` | Accesso allo store Vercel Blob (lettura, scrittura, elenco, cancellazione) e generazione del token per il caricamento dal browser. |
| `server.py` | Il server dell'originale con in più il login (`/accesso`, `/accesso/password`, `/api/accesso`, `/api/password`, `/api/esci`, `/api/sessione`), il confronto a giri in NDJSON (`/api/compare`), `/api/blob/token`, `/api/blob/elimina` e `/api/pulizia`. |
| `portale_online.py` | Apre le buste firmate dal Portale della suite: biglietto d'ingresso e copia degli utenti. |
| `solo_testo.py` | Il confronto sul solo testo, per documenti impaginati in modo diverso (vedi sopra). |
| `storico.py` | Lo Storico sullo store quando è configurato, sul disco quando non lo è (prove in locale). |
| `utenti.py` | Gli utenti in più, oltre al principale (store Blob `utenti/utenti.json`): impronte scrypt, cambio password, ricerca per username o email. |
| `strumenti/utenti_online.py` | Crea, elenca, reimposta ed elimina gli utenti in più dal PC (non va online: `.vercelignore`). |
| `ui/accesso/` | Pagine di accesso e di cambio password, copie di quelle del Portale. |
| `confronta_pdf.py` | Il motore dell'originale con in più `tesserocr` e le funzioni per riprendere il lavoro tra un giro e l'altro (`letture_in_cache`, `semina_cache`). |
| `ui/js/carica.js` | Caricamento nello store e ciclo dei giri, usato sia dal confronto singolo sia dai lotti. |
| `firma/` | Copia del motore della firma di `shared/firma`, eseguito con lo stesso Python della funzione. |

Il resto di `ui/` è l'interfaccia dell'originale, con piccole modifiche alle scritte e allo Storico.

## Pubblicare una versione nuova

Fai doppio clic su **`pubblica.bat`**. Lo script fa quattro cose:

1. Crea `.venv`, la prima volta.
2. Lancia `strumenti/prepara.py`, che:
   - copia i modelli OCR da `C:\Program Files\Tesseract-OCR\tessdata`;
   - copia il motore della firma e gli elenchi eIDAS da `shared/firma`;
   - impacchetta con esbuild il client di Vercel Blob in `ui/js/vendor/`.
3. Lancia i test.
4. Esegue `npx vercel deploy --prod`.

Se un passo fallisce, lo script non pubblica niente.

Per pubblicare serve il login della CLI di Vercel, già fatto su questo PC. La cartella è collegata al progetto
`confronto-documenti` tramite `.vercel/project.json`.

Se correggi qualcosa nell'originale (`confronto-documenti/`), riporta la stessa modifica anche qui. Le due copie
sono separate apposta: l'originale resta com'è per la rete aziendale.

## Credenziali

Le credenziali non vanno mai in git né in chat. Sono tutte escluse dal `.gitignore`.

- **`.env.accesso`** (solo su questo PC): utente e password per entrare nel sito, e `CRON_SECRET`.
- **Variabili del progetto Vercel** (production, sensibili): `CONFRONTO_UTENTE`, `CONFRONTO_PASSWORD`,
  `CRON_SECRET`, `BLOB_READ_WRITE_TOKEN`. L'ultima l'ha creata il collegamento con lo store.
- **`.env.local`**: generato da `npx vercel link`. Serve solo alla CLI.

Dall'11/12/2026 si entra con l'utente `alessio_mangiagi` e **la sua password del Portale**. Maiuscole e minuscole
nel nome utente non contano.

Il controllo funziona così. Su Vercel c'è soltanto l'impronta scrypt della password, presa da `utenti.json` del
Portale (variabile `CONFRONTO_PASSWORD_SCRYPT`, `salt:hash`). `server.py` (`_password_giusta`) la confronta con
quello che si scrive nella pagina di accesso, con lo stesso calcolo di `hashPw` in `portale/server.js`. La password
in chiaro non sta da nessuna parte.

### Accesso

Dal 14/12/2026 il browser non mostra più la sua finestra di HTTP Basic: chi non è entrato va su `/accesso`, una
copia della pagina di accesso del Portale (stessi colori, marchio, caratteri e testi; file in `ui/accesso/`, CSS
preso da `portale/assets/css/login.css`). Se la pagina del Portale cambia, va riportata qui a mano.

- `POST /api/accesso` controlla utente e password e mette il cookie `confronto_sessione` (HttpOnly, SameSite=Lax,
  Secure online). Il cookie vale `<scadenza>.<HMAC>`: si controlla su qualunque istanza di Vercel senza sessioni
  salvate. Dura 8 ore come nel Portale e si rinnova da solo quando ne resta meno della metà.
- La chiave dell'HMAC si ricava dalle password configurate (con scrypt, una volta per istanza), quindi non c'è
  una variabile in più. Quando cambia la password, tutte le sessioni aperte decadono. Con
  `CONFRONTO_SESSIONE_CHIAVE` si può dare una chiave a parte.
- Dopo 15 errori dallo stesso IP, o sullo stesso account da qualunque IP, l'accesso si blocca per 15 minuti
  (429), come nel Portale. Il blocco dell'account non vale dal browser da cui quella persona è già entrata
  (cookie `confronto_dispositivo`, 180 giorni, `Path=/api`): così non si può chiudere fuori qualcuno sbagliando
  apposta la sua password. I contatori stanno nella RAM dell'istanza: sono un freno, non un muro.
- **Esci** vale anche sul server: la versione di sessione dell'account sale (`utenti.chiudi_sessioni`) e i
  cookie di prima non valgono più, su nessun dispositivo. Le altre istanze se ne accorgono entro mezzo minuto,
  5 minuti per l'utente principale.
- Senza sessione le pagine rimandano a `/accesso?torna=...`, e `torna` accetta solo percorsi di questo sito. Le
  API rispondono 401 in JSON. `ui/js/sessione.js` porta la pagina all'accesso e mostra **Esci** (`POST /api/esci`).
- HTTP Basic vale ancora per gli script (`curl -u utente:password`), con lo stesso blocco dei tentativi, ma solo
  per l'utente principale.

### Utenti in più (solo online)

Dal 14/12/2026 oltre all'utente principale (admin, variabili del progetto) ci possono essere utenti che hanno accesso
solo a questo programma, senza account nel Portale (`utenti.py`). L'elenco sta nello store Blob,
`utenti/utenti.json`, con le password solo come impronta scrypt, calcolata come nel Portale. Si gestisce dal PC con
`strumenti/utenti_online.py`, che usa il token di `.env.local`; non serve ripubblicare.

```bat
set NUOVA_PASSWORD=...          (oppure la chiede a schermo)
.venv\Scripts\python.exe strumenti\utenti_online.py crea nome.cognome --nome "Nome Cognome" --email nome.cognome@cosedilspa.com
.venv\Scripts\python.exe strumenti\utenti_online.py elenco
.venv\Scripts\python.exe strumenti\utenti_online.py reimposta nome.cognome
.venv\Scripts\python.exe strumenti\utenti_online.py elimina nome.cognome
```

- Si entra con username o email. Al primo accesso e dopo `reimposta` (`mustChange`) il programma resta chiuso
  (403 sulle API, rinvio alle pagine) finché non si sceglie una password propria su `/accesso/password`
  (`POST /api/password`). Regole in `utenti.controlla_nuova_password`: almeno 8 caratteri come nel Portale,
  diversa dall'attuale, non tra le più comuni (`PASSWORD_COMUNI`) e senza il proprio nome, username o email.
  Valgono anche per `crea` e `reimposta`. Il cambio fa salire la versione di sessione `sv`.
- Il cookie porta `username:scadenza:sv:id:firma`. Un'istanza che ha ancora in memoria l'elenco di prima (lo
  rilegge ogni 30 secondi) accetta un cookie con `sv` più alta. A credenziali giuste l'elenco si rilegge dallo
  store e si ricontrolla (`_conferma_accesso`).
- **L'elenco si legge sempre nella versione di adesso.** Dopo una riscrittura lo store serve la copia di prima
  per oltre due minuti e mezzo (misurato il 14/12/2026). Per questo `utenti.json` si scrive con
  `blob_store.metti_con_copia`, che salva anche `utenti/versioni/<md5>.json`, e si legge con
  `blob_store.leggi_di_adesso`: `head_blob` dice l'impronta di adesso e si scarica la copia con quel nome. Costa
  una scrittura in più a ogni modifica, «Esci» compreso. Se il contenuto di adesso non si riesce ad avere
  (`CopiaVecchia`) non si scrive niente: `/api/password` risponde 503 e lo strumento dice di riprovare.
- Un utente normale può caricare 40 documenti l'ora (`CONFRONTO_CARICAMENTI_ORA`), poi riceve 429. L'admin non
  ha tetto.
- Un utente normale vede solo i propri confronti (`_puo_vedere`: risultato, report, anteprime, revisione,
  elenco Storico); agli altri risponde 404. L'admin vede tutto. `/api/pulizia` a mano è solo dell'admin.
- **Senza storico** (`senza_storico`, predefinito): a ogni confronto `storico.segna_effimero` scrive il segnalino
  `effimeri/<utente>/<scadenza>-<id sessione>/<id confronto>`. «Esci» (`/api/esci`) cancella i confronti della
  sessione. Quelli di sessioni scadute li cancellano ogni accesso, ogni uscita e il cron giornaliero
  (`storico.togli_effimeri`). La sessione non si rinnova: finisce 8 ore dopo l'accesso. A ogni fine giro si
  toglie anche il testo OCR dalla cache dell'istanza (`_ricorda_letture`), e il browser svuota l'elenco Storico.
  Chi chiude il browser senza Esci lascia i confronti nello store fino al primo di questi eventi, al massimo
  circa un giorno dopo la scadenza.

### Revisione di sicurezza del 14/12/2026

Il resoconto completo (cosa è stato controllato, le falle chiuse, i rischi che restano) è in
[docs/sicurezza-2026-12-14.md](docs/sicurezza-2026-12-14.md). Le regole che ne escono, da non rompere:

- **Stato dei giri sigillato.** Lo stato che un giro di `/api/compare` manda al browser porta un `sigillo`
  (`_sigillo_stato`: HMAC su id del confronto, utente, sessione per chi è senza storico, contatori e impronta
  delle letture OCR). Il giro dopo lo accetta solo così (400 altrimenti). Un primo giro non ha stato: quello
  che arriva senza sigillo si ignora, e niente dal browser finisce nella cache OCR comune.
- **Primo giro o continuazione lo dice lo stato, non l'id.** La pagina manda l'id fin dal primo giro; il
  segnalino dei confronti senza storico si scrive a ogni primo giro. Un utente normale non può usare l'id di un
  confronto altrui.
- **Confronto salvato dopo «Esci».** A fine confronto `_lavora` controlla che il segnalino ci sia ancora
  (`storico.effimero_segnato`); se la sessione è già stata chiusa, cancella quello che ha appena salvato.
- **Excel.** `build_report_xlsx` scrive come testo anche le stringhe che cominciano con `=` (niente formule dal
  contenuto dei documenti). Stessa regola nella versione da PC.
- **Percorsi pubblici.** Senza login si aprono solo `/accesso`, i file di `/accesso/` con un percorso già pulito
  (`_percorso_pubblico`: niente `..`), le rotte per entrare e uscire, `/healthz`.
- **Richieste da altri siti.** POST, PUT e DELETE con `Sec-Fetch-Site` diverso da `same-origin` (o con `Origin`
  di un altro sito) ricevono 403 prima di ogni altro controllo (`_da_un_altro_sito`). Gli script, che non
  mandano quelle intestazioni, passano.
- **Nomi dei documenti nella pagina.** Ogni testo che viene da chi carica passa da `esc()` prima di finire in
  `innerHTML` (anche il nome del file: `render.js`, `BADGE.missing`). La CSP ha `form-action 'self'`.
- **Niente copie.** Tutte le risposte di `/api/` hanno `Cache-Control: no-store`. Dei confronti senza storico
  nei log va solo lo stato, non i messaggi con i nomi dei documenti.
- **Blocco dei tentativi per IP e per account.** Chi controlla una password passa da `_freno` e, se sbaglia,
  conta sia l'IP sia l'account (`/api/accesso`, HTTP Basic, password attuale in `/api/password`). Il cookie del
  dispositivo noto esenta solo dal blocco dell'account e non fa entrare.
- **Versione di sessione.** Cambio password ed «Esci» la fanno salire; un cookie con la versione più bassa non
  vale. Per l'utente principale sta in `utenti.json` (`principale_sv`) e, se lo store non risponde, vale l'ultima
  letta: non deve mai restare chiuso fuori.
- **Elenco degli utenti.** Mai leggerlo con `blob_store.leggi` per poi riscriverlo: sempre
  `elenco(fresco=True)` prima di `salva`.
- **Firme digitali.** `ambiente.py` accende `FIRMA_SOLO_INTERNET=1`: il motore si collega solo a indirizzi
  pubblici (`firma/firma.py` `_solo_internet`, `firma/firma_digitale.py` `_canale_di_rete`). Chi aggiunge al
  motore un altro modo di andare in rete lo fa passare da lì; lo sorveglia `shared/firma/test_firma.py`.

Se la password cambia nel Portale, lancia
`.venv\Scripts\python.exe strumenti\sincronizza_password.py`. Lo script copia la nuova impronta e ripubblica;
finché non lo lanci, online resta valida quella vecchia. Vale anche la password di `CONFRONTO_PASSWORD`, se c'è:
basta che una delle due corrisponda.

Per cambiare `CONFRONTO_PASSWORD` o l'utente a mano:

1. Scrivi i valori nuovi in `.env.accesso`.
2. Aggiorna la variabile del progetto senza cancellarla. In Git Bash, dalla cartella:
   `grep '^CONFRONTO_PASSWORD=' .env.accesso | cut -d= -f2- | tr -d '\r\n' | npx vercel env update CONFRONTO_PASSWORD -e production --sensitive --yes`.
   Per l'utente il comando è lo stesso, con `CONFRONTO_UTENTE` al posto di `CONFRONTO_PASSWORD`.
3. Ripubblica con `npx vercel redeploy confronto-documenti.vercel.app --target production`: basta questo, il
   codice non cambia. In alternativa usa `pubblica.bat`.

## Prove in locale

```bat
.venv\Scripts\python.exe strumenti\prepara.py
.venv\Scripts\python.exe -m pytest tests -q
```

I test di `tests/test_online.py` coprono:

- il token del browser;
- i giri, con un confronto spezzato a forza confrontato con quello fatto in un giro solo;
- l'OCR a giri;
- report, revisione e Storico;
- errori, password, pagina di accesso, sessione, blocco dei tentativi, utenti in più (cambio password, solo i
  propri confronti, cancellazione a fine sessione), cron, pulizia, CSP;
- la revisione di sicurezza del 14/12/2026: un test per ogni falla chiusa (in fondo al file).

Non usano lo store: senza `BLOB_READ_WRITE_TOKEN` tutto finisce su disco.

## Limiti da sapere

- Il piano Hobby di Vercel è per uso **non commerciale**. Per un uso aziendale stabile conviene passare a Pro
  (stessa configurazione, limiti più larghi).
- Il piano Hobby comprende ogni mese:
  - 1 GB di spazio nello store Blob;
  - 10 GB di traffico;
  - 2.000 operazioni avanzate.
  
  Ogni confronto usa qualche operazione: caricamenti, salvataggi, anteprime.
- Velocità: circa 5 s per pagina scansionata. Un confronto da 10 + 10 pagine scansionate impiega circa 2 minuti e
  mezzo, caricamento compreso. Sopra i 4 minuti di lavoro il confronto passa a giri, e l'utente vede soltanto
  l'avanzamento continuare.

## Excel e anteprima dei documenti senza pagine (18/12/2026)

- **Excel (.xlsx, .xlsm)** si confronta come gli altri documenti: un foglio = una pagina, una riga del foglio = una riga, celle in fila (`confronta_pdf._xlsx_text`). Delle formule si legge il risultato salvato nel file, non la formula; i fogli vuoti si saltano, quelli nascosti si leggono; il nome del foglio non fa parte del testo. I vecchi `.xls`, `.xlsb` e `.ods` non si leggono: il confronto risponde di salvarli come `.xlsx`.
- **Anteprima («Confronto visuale») di Word, Excel, testo e CSV**: questi documenti non hanno un'immagine delle pagine, e prima il riquadro restava con l'immagine rotta. Ora mostra il testo della pagina con le differenze colorate come nel report, e si porta sulla differenza cliccata (`ui/js/viewer.js`, `job.testo_a` / `job.testo_b`). Per i confronti già nello storico vale lo stesso: se l'immagine non c'è si ripiega sul testo. «Sovrapponi» c'è solo quando tutti e due i lati hanno l'immagine.
- **Intestazioni ripetute**: una riga è «ripetuta» solo se sta su almeno due pagine di ciascun documento (prima, con documenti di due pagine, bastava una: sparivano righe vere dei bordi e una quantità cambiata lì dentro non si vedeva). Fra due documenti senza pagine vere (Excel con Excel, testo con testo) non si toglie niente.
- **Excel a griglia nell'anteprima**: i fogli si vedono come una tabella, celle incolonnate, con la riga colorata e le parole cambiate evidenziate dentro la loro cella. Il server aggiunge a ogni riga del risultato quante parole ha ogni cella (`op.ca` per A, `op.cb` per B: `server._metti_celle`), senza toccare il confronto; `ui/js/viewer.js` (`rigaGriglia`) le incolonna. Una riga che non corrisponde a una riga intera del foglio occupa tutta la larghezza. Nel report le righe restano in fila; i confronti fatti prima di questa versione vanno rifatti per vederli a griglia.
