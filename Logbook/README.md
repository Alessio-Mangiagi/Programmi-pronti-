<!-- "><(((º> sabusabu <º)))><" -->

# Copilota — ore e presenze dipendenti

Gestionale web per registrare e consultare le ore lavorate dai dipendenti, divise per
fasce orarie e progetti, e per gestire ferie, permessi, malattia e festività. Import delle
ore da Excel ed estrazioni in Excel.

- **Guida d'uso** (per chi usa l'app, con immagini): [docs/guida/README.md](docs/guida/README.md)
- **Problemi e messaggi d'errore**: dentro l'app, menu **Aiuto** (`/aiuto`, `src/pagine/Aiuto.tsx`);
  riassunto in [Risoluzione dei problemi](#risoluzione-dei-problemi) qui sotto
- **Avvio e installazione per chi non sviluppa**: [AVVIO.md](AVVIO.md)
- **Test di carico** (utenti contemporanei, import ed export in blocco): [docs/test-di-carico.md](docs/test-di-carico.md)
- **Storia dello sviluppo e decisioni**: [PROGRESS.md](PROGRESS.md)

## Requisiti

- **Node.js 20.19 o successivo** (sviluppato con Node 24) e npm.
- Nient'altro: il database è un file SQLite dentro la cartella dell'app, non c'è un server
  di database da installare. Serve internet solo per `npm install`.

## Installazione e avvio

```bash
npm install     # dipendenze + client del database (Prisma)
npm start       # prepara il database, compila l'interfaccia e avvia Copilota
```

Poi aprire **http://127.0.0.1:5210**.

Su Windows basta il doppio clic su **`avvia.bat`**: la prima volta installa le dipendenze,
poi avvia tutto e apre il browser. **`avvia.vbs`** fa lo stesso senza finestra (è il
launcher usato dal Portale della suite).

### Dentro e fuori dalla suite (dal 25/11/2026)

Copilota non usa niente della suite (né `shared/` né il gate del Portale): la stessa
cartella parte nei due modi, con lo stesso database e lo stesso `.env`. Unico punto di
contatto (17/12/2026): dentro la suite il login accetta anche la password del Portale (vedi
"Accesso e sicurezza"); fuori dalla suite manca il token e il login resta quello di sempre.

- **Fuori dalla suite**, su un PC qualsiasi con Node.js 20.19 o successivo:
  1. copiare la cartella `Logbook` (senza `node_modules` e `data`);
  2. fare doppio clic su **`InstallaLogbook.exe`**. Controlla Node.js, installa le
     dipendenze e crea il `.env` (proprietario `admin`; chiede l'email del proprietario e
     se Copilota va raggiunto dagli altri PC). Poi prepara database e interfaccia e mette
     l'icona **Copilota** sul desktop. L'icona lancia `apri-copilota.vbs` (dal 27/11/2026):
     se Copilota è spento lo avvia senza finestra del terminale, poi lo apre in una
     finestra propria, senza barra degli indirizzi (Edge o Chrome in modalità "app";
     senza nessuno dei due, nel browser predefinito). Chi lo usa non scrive indirizzi né
     porte. `avvia.bat` resta per vedere gli errori di avvio.
  3. **Rete dell'ufficio (dal 27/11/2026)**, solo se alla domanda si risponde sì (o con
     `--rete`): scrive `LOGBOOK_API_HOST=0.0.0.0` nel `.env`, crea la regola del firewall
     di Windows **"Copilota 5210 (rete locale)"** (porta di Copilota in entrata, solo dalla
     stessa sottorete; Windows chiede il consenso da amministratore) e alla fine mostra
     l'indirizzo da dare ai colleghi, `http://<indirizzo del PC>:5210`. A richiesta (o con
     `--tunnel`) installa anche `cloudflared`, che serve a **`tunnel-prova.bat`**: doppio
     clic con Copilota avviato e si ottiene un indirizzo `https://….trycloudflare.com`
     temporaneo per provarlo dal telefono fuori ufficio; cambia a ogni avvio e si spegne
     chiudendo la finestra. Rilanciato su un'installazione già fatta, l'installatore non
     tocca il `.env` (con `--rete` aggiunge solo quella riga) e non ricrea la regola.
  4. **Per nome, senza numero di porta (dal 27/11/2026)**: alla domanda "Vuoi che si apra per
     nome?" (o con `--rete --nome`) scrive `LOGBOOK_PERCORSO=/copilota` e
     `LOGBOOK_PORTA_WEB=80` e apre nel firewall anche la porta 80 (regola **"Copilota 80
     (rete locale)"**). L'indirizzo per i colleghi diventa **`http://<nome del PC>/copilota`**.
     Il nome del PC lo riconoscono i PC Windows della stessa rete; sui telefoni può non
     funzionare, e lì resta valido l'indirizzo con i numeri (`http://<indirizzo>:5210`).

  Da sapere sulla rete: senza HTTPS la password viaggia in chiaro sulla rete interna e il
  telefono non propone l'installazione sulla schermata; l'indirizzo del PC lo dà il router
  e può cambiare; Copilota non parte da solo all'accensione. Per tornare al solo PC:
  togliere `LOGBOOK_API_HOST` dal `.env`, riavviare, cancellare la regola dal firewall.
  Per un indirizzo https fisso vedi `accesso-da-internet.md` nella radice del repository.

  Node.js non lo installa: se manca dice dove scaricarlo. `InstallaLogbook.exe` si
  ricompila da `installa-logbook.py` (comando in testa al file) e non sta nel repository,
  come `InstallaSuite.exe`.
- **Dentro la suite**: lo installa `InstallaSuite.exe` dalla radice della suite (voce
  Copilota) e lo apre la card **Copilota** del Portale (`avvia.vbs`, senza finestra). Vedi
  "Nella suite Cosedil" più sotto.

Al primo avvio viene creato `data/logbook.db`:

- con **`npm start` / `avvia.bat`** (produzione) il database parte **vuoto**, con il solo
  amministratore `admin` (password di `LOGBOOK_ADMIN_PASSWORD`, oppure `Admin2026!`) e le
  festività nazionali dell'anno in corso e del successivo (dal 25/11/2026): al primo
  accesso Copilota obbliga a scegliere una password nuova, poi HR inserisce dipendenti e
  progetti veri;
- con **`npm run dev`** (sviluppo) arrivano i **dati di esempio** (5 dipendenti, 3 progetti,
  ore dal primo giorno del mese scorso a ieri, qualche assenza, festività nazionali).

`LOGBOOK_DATI_DEMO=1` carica i dati di esempio anche in produzione (copia dimostrativa),
`LOGBOOK_DATI_DEMO=0` li esclude anche in sviluppo. Agli avvii successivi i dati non
vengono mai toccati: le nuove versioni applicano solo le migrazioni mancanti.

### Credenziali di prova (dati di esempio)

| Ruolo | Nome utente | Password |
|---|---|---|
| Amministratore / HR (solo con i dati di esempio di `npm run dev`) | `admin` | `Admin2026!` |
| Dipendente | `mario.rossi`, `giulia.bianchi`, `luca.esposito`, `chiara.ferrari`, `giuseppe.russo` | `Logbook2026!` |

Sono **provvisorie** (Giorno 24): con `npm start` / `avvia.bat`, a ogni avvio Copilota
controlla se l'amministratore o gli account di esempio hanno ancora queste password e,
se sì, al prossimo accesso chiede di sceglierne una nuova prima di mostrare qualsiasi
dato. Lo stesso vale per le password che HR assegna o reimposta ai dipendenti. Se nel
database non c'è nessun amministratore attivo, all'avvio ne viene creato uno (`admin`, con
la password di `LOGBOOK_ADMIN_PASSWORD` o `Admin2026!`), anche lui da cambiare al primo
accesso.

### Partire senza dati di esempio

È il comportamento di `npm start` / `avvia.bat` su un database nuovo (dal 24/11/2026). Un
database che contiene già i dati di esempio non viene svuotato da solo: per ripartire
puliti, fermare Copilota, spostare altrove `data/logbook.db` e riavviare.
`npm run db:reset` invece riporta il database ai **soli** dati di esempio (**cancella tutto**).

### Dati di esempio e "Cancella tutti i dati" (solo il proprietario)

Dal 25/11/2026 il **proprietario** di Copilota trova in **Impostazioni → Dati del programma**
due comandi, senza bisogno del terminale:

- **Carica dati di esempio**: gli stessi dati di `npm run dev`, solo con Copilota vuoto.
  Usano l'amministratore che c'è già e gli account dei dipendenti di esempio chiedono di
  cambiare la password al primo accesso.
- **Cancella tutti i dati**: prima Copilota manda un **codice di 6 cifre per email**
  all'indirizzo del proprietario (valido 10 minuti, una volta sola, 5 tentativi, al massimo
  5 codici all'ora). Poi servono il codice e la parola `CANCELLA`. A cose fatte arriva
  un'email di avviso.
  - Restano l'account del proprietario con la sua password, il collegamento a SkyTower e
    le festività nazionali.
  - Va via tutto il resto: dipendenti, progetti, ore, assenze, documenti e file
    caricati, mansioni, festività locali e aziendali, gli altri account.

Il proprietario è l'account scritto in `LOGBOOK_PROPRIETARIO` nel `.env` del server (deve
essere un amministratore). Non si cambia dall'interfaccia, quindi nessun altro
amministratore può diventarlo, e il codice arriva solo a `LOGBOOK_PROPRIETARIO_EMAIL`.
Copilota non lo chiede al Portale, così funziona allo stesso modo dentro e fuori dalla suite.
I proprietari possono essere più d'uno (dal 30/11/2026): nomi separati da virgole in
`LOGBOOK_PROPRIETARIO` e, nello stesso ordine, le loro email in `LOGBOOK_PROPRIETARIO_EMAIL`
(es. `alessio_mangiagi,gaetano.petracca`). Hanno gli stessi poteri; ognuno riceve i suoi codici,
l'avviso di cancellazione arriva a tutti, e nessuno toglie il ruolo di amministratore a un altro.
Senza server di posta (`LOGBOOK_SMTP_*`) la cancellazione resta spenta: il codice non
finisce mai nel log.

### File grandi e archivio su Vercel (dal 26/11/2026)

Tre archivi per i file caricati, scelti da `cartellaDocumentiPredefinita()`
(`server/servizi/archivio-file.ts`): la cartella `data/documenti` sul PC; su Vercel uno store
**Vercel Blob privato** se c'è `BLOB_READ_WRITE_TOKEN` (`server/servizi/archivio-blob.ts`,
fino a 20 MB), altrimenti il database (fino a 4 MB). I file oltre 3 MB arrivano a parti
(`POST /api/file/parti`, `PUT /api/file/parti/:id/:n`, `POST …/fine`) e sono ricomposti e
controllati dal server come un caricamento normale; lo scaricamento esce a pezzi.

### Note spese (dal 26/11/2026)

Il dipendente inserisce le spese anticipate con lo scontrino (`/api/note-spese`,
`server/rotte/note-spese.ts`, pagina `src/pagine/NoteSpese.tsx`); HR approva o rifiuta con
il motivo e poi segna "rimborsata". Stati: RICHIESTA, APPROVATA, RIFIUTATA, RIMBORSATA.
Lo scontrino è un `FileCaricato` (PDF o immagine) caricato prima con `/api/file`: lo aprono
solo il dipendente interessato e HR. Importo in centesimi, massimo 10.000 euro.

### File per il consulente paghe (dal 26/11/2026)

`POST /api/esporta/consulente` (Excel) e `/api/esporta/consulente-csv` (CSV con `;`, virgola
decimale, BOM UTF-8): una riga per dipendente e giorno, generata da
`server/servizi/report-consulente.ts` sugli stessi dati degli altri report. Formato neutro,
in attesa di sapere quale programma usa il consulente: per adattarlo si cambia `COLONNE`.

### Excel con le formule (dal 30/11/2026)

Tutti gli Excel (calendario lavorato, ore per progetto, consulente, estratti mensili) escono con le
formule e il risultato già scritto (`server/servizi/excel-formule.ts`, `fullCalcOnLoad`): date e orari
veri, ore = Alle − Dalle, totali con SUM/SUMIF/SUMIFS, costi = ore × paga presa dal foglio `Paghe`
(SUMPRODUCT su matricola e periodo: `pagheDelLibro`). Cambiando una paga nel foglio i costi del file si
ricalcolano. Le ore di sabato e domenica, che le estrazioni non elencano, entrano nei totali con una riga
apposta. Verifica del 30/11: i cinque file ricalcolati da LibreOffice senza i risultati scritti danno gli
stessi numeri di Copilota in tutte le 1.386 formule. Nei test `server/__tests__/excel-prova.ts`
(`normalizza`, `formulaDi`).

### Riepiloghi personalizzabili ed Excel da ricaricare (dal 03/12/2026)

Pagina **Riepiloghi** (solo HR, `src/pagine/Riepiloghi.tsx`, API `/api/riepiloghi`): calendario
(dipendenti, o dipendenti e progetti, × giorni lun–ven, con assenze e festivi), riepilogo per
dipendente, per progetto e incrocio. Scelte in `comune/riepiloghi-output.ts` (`schemaConfigOutput`:
viste, righe del calendario, colonne di tempo, dettaglio, raggruppa, ordina, colonne); i modelli
salvati stanno nella tabella `ModelloRiepilogo` (migrazione `20261203120000_modelli_riepilogo`; su
PostgreSQL la crea `db push`). Numeri calcolati una volta in `server/servizi/riepiloghi.ts` e usati da
schermo, stampa ed Excel; gruppi e ordine dalle stesse funzioni (`gruppiDipendenti`, `gruppiProgetti`).

L'Excel (`server/servizi/riepiloghi-excel.ts`) ha il foglio **Dati**, una riga per fascia, con
`ID Copilota`, `Elimina` e `Versione` (nascosta, `aggiornatoIl` della fascia), più 300 righe libere
con le formule pronte. Tutte le viste sono SUMIFS sulle colonne intere di Dati (righe con X in Elimina
escluse), quindi si aggiornano modificando Dati. **Importa** riconosce queste colonne
(`server/servizi/import-ore.ts`): riga senza ID = nuova, con ID e valori diversi = modificata (errore se
in Copilota è cambiata dopo l'esportazione), X = cancellata, uguale = invariata; regole e
sovrapposizioni controllate sullo stato finale, mesi chiusi riga per riga, tutto in una transazione.
Il modello classico (foglio Ore senza ID) funziona come prima. Verifica del 03/12: due file
(configurazione completa e semplice) ricalcolati da Microsoft Excel danno gli stessi numeri di Copilota
in tutte le 3.964 formule; un file salvato da Excel senza modifiche viene riletto come tutto invariato.

### Import massivo (dal 04/12/2026)

Scheda **Import massivo** della pagina Importa, solo per gli account di `LOGBOOK_IMPORT_MASSIVO`
(se manca: proprietari e `LOGBOOK_ADMIN_USERNAME`) con ruolo di amministratore; gli altri ricevono 403
e non vedono la scheda (`/api/auth/io` → `importMassivo`). Cinque griglie nell'ordine di carico:
dipendenti, progetti, assegnazioni, assenze (salvate approvate), ore. Si incolla da Excel, si scrive a
mano con i suggerimenti (matricole, codici) o si carica il modello `.xlsx` con un foglio per tipo.
Dipendenti e progetti si indicano con matricola e codice: gli id interni li trova Copilota. Regole delle
schede (`schemaDipendente`, `schemaProgetto`, `schemaAssenza`, assegnazioni, ore con `analizzaFoglio`
dell'import classico); ciò che c'è già si salta (anche le fasce identiche a quelle registrate); un errore
blocca tutto, salvataggio in transazione. I dipendenti cessati si possono assegnare (per le ore del loro
periodo di lavoro); la data di assunzione vale dal 01/01/1950.

**Controllo dell'intero documento** (`documentoMassivo`): le cinque schede si eseguono nell'ordine dentro
un'unica transazione del database, così ogni scheda vede i dati delle precedenti anche se non sono ancora
salvati (le ore trovano dipendenti, progetti e assegnazioni nuovi del file). «Controlla tutto il
documento» annulla la transazione alla fine; «Salva tutto il documento» la conferma solo se nessuna scheda
ha errori: tutto o niente. Le funzioni di controllo e salvataggio accettano un client normale o di
transazione (`server/servizi/transazioni.ts`).

Colonne in `comune/import-massivo.ts`, controlli in `server/servizi/import-massivo.ts`, rotte
`/api/import-massivo` (modello, leggi, anteprima, conferma, documento/anteprima, documento/conferma),
griglia in `src/componenti/ImportMassivo.tsx`. File `.xlsx` scritti da altri programmi (openpyxl, con
le note delle celle in un percorso diverso): `caricaLibro` riprova senza le note.

| Limite | Valore |
|---|---|
| Righe per invio | 5.000 dipendenti o progetti, 10.000 assenze, 20.000 assegnazioni o ore |
| Cella | 500 caratteri |
| Tempi (test di carico, PC) | 20.000 ore controllate in 0,4 s e salvate in 2,3 s; documento di 17.000 righe controllato in 2,5 s |

### Caposquadra (dal 26/11/2026)

HR nomina il caposquadra di un progetto con la spunta sulla assegnazione
(`AssegnazioneProgetto.caposquadra`, `PUT /api/progetti/:id/dipendenti/:dipendenteId/caposquadra`).
Il caposquadra scrive le ore dei dipendenti assegnati a quel progetto, solo su quel progetto,
per oggi e i 7 giorni precedenti: `/api/squadra` (`server/rotte/squadra.ts`), pagina
`src/pagine/Squadra.tsx`. Le ore nascono con origine `CAPOSQUADRA` e passano gli stessi
controlli delle altre. Degli altri progetti del dipendente vede solo gli orari occupati.
`/api/auth/io` dice se l'utente è caposquadra (voce di menu).

### Timbratura (dal 26/11/2026)

Il dipendente timbra entrata e uscita dalla dashboard (`/api/timbrature/entrata`, `/uscita`);
nasce una riga `Timbratura` "da confermare", non una fascia oraria. HR la conferma
(`POST /api/timbrature/:id/conferma`, anche correggendo gli orari) e solo allora viene creata
la `RegistrazioneOraria` con origine `TIMBRATURA`, dopo gli stessi controlli delle ore
inserite a mano; oppure la rifiuta con il motivo. Resta vera la regola del Giorno 20: nei
pagamenti entrano solo ore viste da HR. L'ora è quella del server nel fuso italiano.

### Costo della manodopera per commessa (dal 26/11/2026)

`/api/costi-progetti` (solo amministratori, `server/rotte/costi-progetti.ts`): per ogni
progetto ore, costo lordo e netto (minuti × paga oraria del dipendente nel mese di ogni giornata) e confronto con il
preventivo (`Progetto.preventivoManodoperaCent`, `preventivoOre`); dettaglio per dipendente e
per mese. Riquadro nella scheda del progetto (`src/componenti/CostoManodopera.tsx`). Dal 30/11/2026
la paga è per periodo (tabella `PagaOraria`, regole in `comune/paghe.ts`): da un mese a un mese compresi,
l'ultimo può restare aperto, costo lordo obbligatorio e paga netta facoltativa; ogni giornata costa la paga del suo
mese (prima valeva quella di oggi anche per i mesi passati). `Dipendente.costoOrario*Cent` restano come
copia della paga del mese in corso; all'avvio `scripts/prepara-db.ts` trasforma la paga unica di prima nel
primo periodo (`assicuraPagheDaCostoUnico`). I preventivi non escono mai verso i dipendenti.

### Password dimenticata (dal 26/11/2026)

Dalla pagina di accesso: `POST /api/auth/dimenticata` manda un codice di 6 cifre all'email
dell'account (risposta sempre uguale, per non rivelare quali nomi utente esistono) e
`POST /api/auth/reimposta` cambia la password con quel codice (`server/rotte/auth.ts`).
Freni: 5 tentativi per codice, 5 codici all'ora per account, blocco progressivo e limite per
indirizzo come al login. Serve la posta configurata; senza, la risposta rimanda a HR.

### Saldo ferie e permessi (dal 26/11/2026)

HR scrive per ogni dipendente la quota annua e il residuo di partenza (tabella `QuotaAssenze`,
API `/api/saldi`, riquadro in cima alla pagina Assenze). Il saldo non è salvato: lo calcola
`comune/saldi.ts` a ogni lettura (un dodicesimo della quota per ogni mese lavorato almeno 15
giorni; goduto = assenze approvate fino a oggi, ferie in giorni lavorativi e permessi in
ore). Senza quota non c'è saldo: Copilota non conosce il contratto.

### Chiusura del mese (dal 26/11/2026)

HR chiude un mese finito da *Esporta → Estratti mensili*: tabella `MeseChiuso`, API
`/api/mesi-chiusi` (`server/servizi/mesi-chiusi.ts`). In un mese chiuso il server rifiuta con
409 ore (giornata, blocco, cancellazione, import), assenze (richiesta, modifica, decisione,
cancellazione) e festività; la chiusura è rifiutata se nel mese ci sono richieste di assenza
ancora in attesa. Riaprire è sempre possibile e resta nel registro attività.

### Avvisi via email (dal 26/11/2026)

`server/servizi/avvisi.ts` manda cinque avvisi, ognuno si spegne da *Impostazioni → Avvisi
via email*: richiesta di assenza (a HR), esito (al dipendente), giorni senza ore (una volta
alla settimana), attestati in scadenza (a 30 e 7 giorni e alla scadenza) e progetto chiuso
(a HR il riepilogo di ore, costo e cose in attesa; ai dipendenti assegnati l'avviso: parte da
`PUT /api/progetti/:id` quando lo stato passa a `CHIUSO`, a ogni chiusura). Gli avvisi del
giorno partono dal primo controllo dopo le 7: ogni ora sul PC (`server/index.ts`), con Vercel
Cron su Vercel (`/api/cron/avvisi`, protetta da `CRON_SECRET`). Un segno nel database
(tabella `StatoTemporaneo`, chiavi `avviso:…`) evita di mandare due volte la stessa email.
Senza posta configurata non parte nulla.

### Su Vercel (dal 25/11/2026)

Copilota si pubblica anche su Vercel, con un database PostgreSQL esterno al posto del file
SQLite e i file caricati dentro il database: passi, variabili e limiti in
[docs/vercel.md](docs/vercel.md). In locale e nella suite non cambia nulla.

### Sicurezza (dal 25/11/2026)

- **Primo amministratore**: nome utente e password si scelgono all'installazione
  (`InstallaLogbook.exe`, `InstallaSuite.exe`). È il **proprietario**: solo lui dà o toglie
  il ruolo di amministratore (Impostazioni → Dati del programma → Amministratori). Senza
  installatore (`npm start` su un database nuovo) nasce `admin` con una password casuale
  scritta una volta nella finestra di avvio, da cambiare al primo accesso.
- **Password**: almeno 8 caratteri, 12 per gli amministratori, con lettere e numeri; rifiutate
  quelle più comuni.
- **Tentativi sbagliati**: dopo 10 password sbagliate si aspettano 5 minuti; dopo altre 10 il
  doppio (10, 20, 40 minuti… fino a 24 ore). Un accesso riuscito azzera il conto.
- **Codice via email per gli amministratori**: da un PC non ancora riconosciuto, dopo la
  password serve un codice di 6 cifre mandato per email; quel PC resta riconosciuto 30
  giorni. Vale per gli amministratori di cui si conosce l'indirizzo (il proprietario; gli
  altri con l'email della loro scheda dipendente) e solo con la posta configurata.
- **Sessioni**: si chiudono dopo 15 minuti senza toccare mouse o tastiera, e comunque dopo
  12 ore.
- **Registro attività** (menu, solo amministratori): accessi riusciti e falliti, blocchi,
  ruoli, e ogni operazione che modifica o esporta dati, per 400 giorni. Non contiene
  password né il contenuto dei moduli.
- **Copie di sicurezza**: il database si copia con il comando SQL `VACUUM INTO` (copia
  coerente anche a programma acceso) una volta al giorno in `data/backup`
  (`LOGBOOK_BACKUP_DIR`), con i file caricati; restano 30 giorni. Una copia in più parte
  prima di "Cancella tutti i dati" e il proprietario può farne una a mano.
  **Ripristino**: fermare Copilota, copiare il file scelto (es. `logbook-2026-11-25.db`) su
  `data/logbook.db`, riavviare.

## Il modello Excel per importare le ore

1. In Copilota (HR): **Importa → Scarica il modello .xlsx**.
2. Foglio **Ore**, una riga per fascia oraria:

   | Matricola | Data (gg/mm/aaaa) | Ora inizio (HH:MM) | Ora fine (HH:MM) | Codice progetto | Note |
   |---|---|---|---|---|---|
   | 0001 | 20/11/2026 | 08:00 | 12:30 | PRG-001 | facoltative |

   I fogli **Dipendenti** e **Progetti** elencano matricole e codici validi (anche come
   menu a tendina); **Istruzioni** riassume le regole. La riga con la nota
   "RIGA DI ESEMPIO" viene ignorata.
3. **Importa → scegli il file**: l'anteprima controlla ogni riga (campi mancanti, date e
   orari non validi, dipendente o progetto inesistente, sovrapposizioni con altre righe o
   con ore già registrate, giorni futuri, ferie/malattia, progetti chiusi).
4. Con anche un solo errore il file è **rifiutato** con l'elenco delle righe da correggere;
   altrimenti **Conferma e importa** salva tutte le righe insieme.

Le colonne si riconoscono dal nome (l'ordine può cambiare); date e orari vanno bene sia
come testo sia come valori data/ora di Excel.

## Funzioni

| Area | Cosa fa |
|---|---|
| Accesso | Login proprio, ruoli HR e Dipendente, sessioni di 12 ore (15 minuti senza attività), blocco progressivo dopo 10 password sbagliate, codice via email per gli amministratori |
| Dashboard | HR: richieste da approvare, giorni senza ore, ore del mese per dipendente e progetto. Dipendente: ore del mese e giorni da registrare |
| Calendario | Mese/settimana, filtri dipendente/progetto/tipo assenza, colori per progetto e assenze, totali, dettaglio del giorno modificabile |
| Ore | Più fasce al giorno, ore calcolate, sovrapposizioni bloccate con messaggio chiaro |
| Anagrafiche | Dipendenti (codice fiscale facoltativo e validato, matricola unica, costo orario lordo e paga netta per periodo, account) e progetti |
| Assenze | Ferie, permessi (ore), malattia (solo protocollo); richiesta → approvazione/modifica/rifiuto di HR |
| Festività | Nazionali calcolate per anno, locali (patrono) e aziendali inserite da HR |
| Import | Modello Excel delle ore, anteprima con errori riga per riga, import "tutto o niente"; ricarica dell'Excel dei Riepiloghi (ore nuove, corrette, cancellate) |
| Import massivo | Solo account autorizzati: dipendenti, progetti, assegnazioni, assenze e ore in blocco da griglia o Excel, controllo e salvataggio dell'intero documento |
| Aiuto | Per tutti: problemi comuni e messaggi d'errore spiegati, con ricerca; sezioni HR e import massivo solo a chi le usa |
| Export | Calendario lavorato (un foglio per dipendente) e ore per progetto (con costo lordo) |
| Riepiloghi | Calendario, per dipendente, per progetto e dipendenti × progetti su un periodo da data a data; viste, colonne (assenze, costi, anagrafica, settimane/mesi), raggruppa e ordina, dettaglio, modelli salvati; a schermo, stampa/PDF ed Excel con il foglio «Dati» da modificare e ricaricare (Importa) |
| Estratti mensili | Per mese e dipendente: "mese a calendario" (calendario + anagrafica + progetti) e "giorni e costi" (una riga per giorno con costo netto/lordo, ferie e malattia comprese); anteprima, Excel e stampa/PDF |
| Limiti | Ore, assenze, festività e progetti non prima del 01/01/2020 (le assunzioni sì, dal 1950); ore massime al giorno per progetto (per dipendente, salvataggio bloccato oltre il limite) |
| Attestati e documenti | Scheda dipendente divisa in schede; attestati con tipo, rilascio, scadenza e file (in dashboard 30 giorni prima della scadenza), documenti del dipendente; file fino a 20 MB in `data/documenti`, controllati anche nel contenuto |
| Impostazioni | Solo admin: collegamento facoltativo a SkyTower (indirizzo, token di servizio della suite, email), con prova |
| Schermi | Interfaccia in flexbox che si adatta da sola: dal cellulare (360px: tabelle a schede, calendario con pallini, editor a riquadri) agli schermi ultra wide (contenuto a tutta larghezza, riquadri affiancati). Regola spiegata in `src/index.css` |

## Accesso e sicurezza

- Utenti e password propri di Copilota. Dentro la suite vale **anche la password del Portale**
  (17/12/2026, `server/auth/password-portale.ts`): se la password scritta non è quella
  dell'account di Copilota, il server chiede al Portale (`POST /api/verifica-password` con il
  token della suite, letto da `SUITE_TOKEN` o da `../shared/suite/.token`). Si entra solo se il
  Portale riconosce lo **stesso username** dell'account di Copilota, attivo; ruoli e permessi
  restano quelli di Copilota, e il codice via email degli amministratori vale come sempre.
  Indirizzo del Portale: `COSEDIL_PORTAL` (default `http://127.0.0.1:8080`); spenta con
  `LOGBOOK_PASSWORD_PORTALE=0` o `COSEDIL_SSO=off`.
- Password salvate come impronta scrypt; sessione in un cookie HttpOnly; nel database
  solo l'impronta SHA-256 del token di sessione.
- Un **dipendente** vede e modifica solo i propri dati: il controllo è nelle API, quindi
  vale anche chiamandole direttamente. I costi orari sono visibili solo a HR.
- Ogni richiesta che modifica dati deve avere l'intestazione `X-Logbook: 1` (protezione CSRF).
- Malattia: si conserva solo il numero di protocollo del certificato, mai la diagnosi.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm start` | Produzione: prepara il DB, compila l'interfaccia, un solo server sulla 5210 |
| `npm run dev` | Sviluppo: API sulla 3012 e interfaccia Vite sulla 5210, si ricaricano a ogni modifica |
| `npm test` | Test automatici (Vitest) |
| `npm run typecheck` | Controllo dei tipi TypeScript di interfaccia e server |
| `npm run build` | Controllo tipi + build dell'interfaccia in `dist/` |
| `npm run db:reset` | **Cancella tutti i dati** e ricarica quelli di esempio (Prisma chiede conferma se lanciato da un assistente AI) |
| `npm run db:seed` | Carica i dati di esempio (solo su database senza dipendenti) |
| `npm run db:migra` | Crea una nuova migrazione dopo una modifica a `prisma/schema.prisma` |
| `npm run db:studio` | Apre Prisma Studio per guardare le tabelle |

`npm start` e `npm run dev` usano entrambi la porta 5210: uno alla volta.

## Configurazione

Tutto ha un default; per cambiarlo copiare `.env.example` in `.env`.

| Variabile | Default | Effetto |
|---|---|---|
| `DATABASE_URL` | `data/logbook.db` | Percorso del database (`file:C:/percorso/logbook.db`) |
| `LOGBOOK_PORT` | `5210` | Porta in produzione (`npm start`) |
| `LOGBOOK_API_PORT` | `3012` | Porta delle API in sviluppo (`npm run dev`) |
| `HOST` / `LOGBOOK_API_HOST` | `127.0.0.1` | Indirizzo di ascolto; `0.0.0.0` per la rete locale. Avviato dal Portale usare `LOGBOOK_API_HOST`: il Portale passa `HOST` e vince sul `.env`. Serve anche la porta 5210 aperta nel firewall di Windows. Per provarlo da fuori ufficio: `tunnel-prova.bat` (indirizzo temporaneo) |
| `LOGBOOK_PERCORSO` | — | Copilota sotto un nome: con `/copilota` l'indirizzo è `http://<nome del PC>/copilota`. Il server toglie il prefisso (`server/app.ts`), l'interfaccia viene compilata con quella base (`vite.config.ts`). Le pagine aperte senza prefisso vengono mandate a quelle col prefisso. Non su Vercel |
| `LOGBOOK_PORTA_WEB` | — | Seconda porta su cui risponde lo stesso Copilota, di solito `80`, per non scrivere il numero nell'indirizzo. Se è occupata Copilota avvisa e resta sulla principale. Va aperta nel firewall |
| `LOGBOOK_ADMIN_REIMPOSTA` | — | `1` = alla preparazione del database reimposta la password dell'amministratore indicato (provvisoria). Per il recupero, da togliere subito dopo: docs/vercel.md |
| `LOGBOOK_ADMIN_USERNAME` / `LOGBOOK_ADMIN_PASSWORD` | `admin` / casuale | Primo amministratore, creato solo se non ne esiste nessuno. Li chiede l'installatore; senza password ne nasce una casuale mostrata una volta all'avvio |
| `DATABASE_URL` (PostgreSQL) | — | Con un indirizzo `postgres://…` Copilota usa PostgreSQL: è la configurazione di Vercel (docs/vercel.md) |
| `LOGBOOK_INDIRIZZO_PUBBLICO` | — | Indirizzo a cui si apre Copilota, messo in fondo alle email di avviso (su Vercel lo trova da solo) |
| `CRON_SECRET` | — | Solo su Vercel: segreto con cui Vercel Cron chiama `/api/cron/avvisi`. Senza, la rotta non risponde e gli avvisi del giorno partono alla prima visita dopo le 7 |
| `BLOB_READ_WRITE_TOKEN` | — | Solo su Vercel: token dello store Vercel Blob privato dove stanno i file caricati (lo aggiunge Vercel collegando lo store). Senza, i file restano nel database fino a 4 MB |
| `LOGBOOK_BACKUP_DIR` | `data/backup` | Cartella delle copie di sicurezza (una al giorno, 30 giorni): meglio un altro disco |
| `LOGBOOK_CODICE_ACCESSO` | attivo | `0` spegne il codice via email all'accesso degli amministratori |
| `LOGBOOK_PASSWORD_PORTALE` | attiva nella suite | `0` spegne la password del Portale nel login di Copilota |
| `COSEDIL_PORTAL` | `http://127.0.0.1:8080` | Portale a cui chiedere la password (solo dentro la suite) |
| `LOGBOOK_DATI_DEMO` | sì in sviluppo, no in produzione | `1` / `0`: dati di esempio su un database vuoto (mai su uno già in uso) |
| `LOGBOOK_DOCUMENTI_DIR` | `data/documenti` | Cartella dei file caricati (attestati, documenti, documentazione dei progetti): va nel backup insieme al database |
| `LOGBOOK_COOKIE_SECURE` | — | `1` forza il cookie solo cifrato; dal 25/11/2026 lo diventa da solo quando la richiesta arriva in HTTPS |
| `LOGBOOK_PROPRIETARIO` | — | Username del proprietario (un amministratore): dati di esempio e "Cancella tutti i dati". Più proprietari: nomi separati da virgole |
| `LOGBOOK_PROPRIETARIO_EMAIL` | — | Indirizzo che riceve il codice di conferma (con più proprietari: un indirizzo per nome, nello stesso ordine) |
| `LOGBOOK_IMPORT_MASSIVO` | proprietari + `LOGBOOK_ADMIN_USERNAME` | Nomi utente (amministratori) che vedono la scheda «Import massivo» di Importa |
| `LOGBOOK_SMTP_HOST` / `_PORT` / `_SICUREZZA` | — / `587` / `starttls` | Server di posta che spedisce il codice (`ssl` sulla 465) |
| `LOGBOOK_SMTP_UTENTE` / `_PASSWORD` | — | Credenziali della casella che spedisce |
| `LOGBOOK_EMAIL_MITTENTE` | utente SMTP | Indirizzo "Da:" delle email |

## Nella suite Cosedil

Copilota ha la sua card nel **Portale** (id `logbook`, porta 5210, launcher `avvia.vbs`):
il Portale la avvia e la apre, poi si entra con l'account Copilota. Il Portale passa
`HOST` e, con `SUITE_DOMINIO`, Copilota risponde su `https://logbook.<dominio>` dietro Caddy
(`deploy/Caddyfile`) con cookie `Secure`. La cartella nel repository si chiama `Logbook/`;
nel registro del Portale `dir` è `logbook` perché fa anche da sottodominio (su Windows i
percorsi non distinguono maiuscole).

## Struttura

```
comune/      logica pura usata da server e interfaccia: date, orari, codice fiscale,
             festività, regole dei moduli, sovrapposizioni, totali
server/      API Express: app.ts (rotte), index.ts (avvio), rotte/, servizi/ (regole ore,
             Excel, import, report), auth/ (password, sessioni), middleware.ts (ruoli, CSRF)
src/         interfaccia React + Tailwind: pagine/, componenti/
prisma/      schema del database, migrazioni, dati di esempio (seed.ts)
scripts/     prepara-db.ts: migrazioni + dati di esempio prima dell'avvio
docs/guida/  guida d'uso con immagini
data/        database SQLite (fuori da git)
generated/   client Prisma generato (fuori da git, lo ricrea npm install)
```

## Risoluzione dei problemi

Il manuale completo è nell'app, menu **Aiuto**: ogni problema con causa e soluzione, cercabile anche col
testo del messaggio d'errore. Qui i casi più frequenti per chi gestisce l'installazione.

| Problema | Causa e soluzione |
|---|---|
| Un amministratore non riceve il codice di accesso | Server di posta non configurato (`LOGBOOK_SMTP_*`) o email mancante nella scheda; il codice vale 10 minuti. In emergenza: `LOGBOOK_ADMIN_REIMPOSTA` (vedi sopra) |
| «Troppi tentativi» all'accesso | 10 password sbagliate: attesa da 5 minuti fino a 24 ore. Più di 30 accessi in 15 minuti dallo stesso indirizzo vengono respinti (uffici dietro un solo router) |
| Import rifiutato | Tutto o niente: l'anteprima indica riga e motivo. Messaggi spiegati in Aiuto → Importare le ore / Import massivo |
| «Il file non è un Excel .xlsx valido» | È un .xls o un file protetto: salvarlo come .xlsx. I .xlsx di altri programmi si leggono (note delle celle ignorate) |
| Righe rifiutate per date vecchie | Ore, assenze, festività e progetti partono dal 01/01/2020 (`DATA_MINIMA`); le assunzioni dal 1950 (`DATA_MINIMA_ASSUNZIONE`) |
| «Il mese di … è chiuso» | Mese chiuso da HR: riaprirlo da Esporta → Estratti mensili, correggere, richiudere |
| Su Vercel una richiesta grande fallisce | Limite di 4,5 MB per richiesta e risposta: l'anteprima manda al massimo 2.000 righe; file oltre ~20.000 righe vanno divisi |
| La scheda «Import massivo» non compare | L'account non è in `LOGBOOK_IMPORT_MASSIVO` (o, se vuota, fra proprietari e `LOGBOOK_ADMIN_USERNAME`) oppure non ha il ruolo di amministratore |
| Test: «Vitest failed to find the runner» | Lanciare vitest da un percorso con la lettera del disco maiuscola (`C:/…`) |
| Test: un processo esce con 0xC0000409 | Crash nativo intermittente di Windows visto qualche volta, su file diversi: rilanciare; il file da solo passa |

## Convenzioni dei dati

- Date di calendario salvate come testo `AAAA-MM-GG`, mostrate come `gg/mm/aaaa`. Nulla prima del
  01/01/2020, tranne la data di assunzione (dal 01/01/1950).
- Orari `HH:MM` a 24 ore. Una fascia non attraversa la mezzanotte.
- Le ore lavorate non si salvano: si calcolano sempre da inizio e fine della fascia; tutti
  i totali (calendario, dashboard, report) passano da `comune/riepiloghi.ts`.
- Importi (paghe orarie netta e lorda) in centesimi di euro.

## Stack

React 19 + Vite 7 + TypeScript + Tailwind CSS 4 · Node.js + Express 5 · SQLite con
Prisma 7 (adapter better-sqlite3) · ExcelJS · Zod · Vitest.
