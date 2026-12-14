<!-- "><(((º> sabusabu <º)))><" -->
# Confronto Documenti online — revisione di sicurezza del 14/12/2026

Programma controllato: **Confronto Documenti online** (`confronto-documenti.vercel.app`, cartella
`confronto-documenti-web`). Una delle falle riguardava anche la versione da PC ed è stata chiusa anche lì.
Gli altri programmi della suite non sono stati controllati in questo giro.

## Esito in breve

- Trovate **11 falle**, tutte chiuse, provate e pubblicate. Due erano serie.
- La più seria: i confronti degli utenti «senza storico» **non venivano cancellati** all'uscita, al contrario
  di quanto promesso. Nessun dato è rimasto in giro: lo store di produzione era vuoto e Antonino Vecchio non
  era ancora entrato.
- C'erano poi **7 punti aperti**, non errori del codice ma scelte o limiti. In un secondo giro, lo stesso giorno,
  **sei sono stati chiusi** senza cambiare come si usa il programma. Ne resta uno, che è una scelta tua (B).
- Per chi usa il programma cambiano due cose: «Esci» chiude tutte le sessioni di quell'account, anche su altri
  dispositivi, e le password troppo comuni vengono rifiutate. Alla pubblicazione le sessioni aperte sono
  decadute: si rientra.

## Cosa ho controllato

| Area | Come |
|---|---|
| Accesso, sessione, cambio password, blocco dei tentativi | lettura del codice e prove mirate |
| Chi può vedere, continuare, annotare ed eliminare un confronto | lettura del codice e prove con due utenti |
| Confronti «senza storico» | prova dalla pagina vera, in locale e in produzione |
| Caricamento dei documenti e store dei file | lettura del codice, controllo dei percorsi ammessi |
| Report scaricabili (Word, PDF, Excel) | prova con testo costruito apposta |
| Pagina nel browser (testo dei documenti mostrato a schermo) | lettura di tutti i punti in cui la pagina scrive HTML |
| Sito in produzione visto da fuori, senza login | 30 richieste: file sorgente, `.env`, percorsi truccati, intestazioni |
| Dipendenze Python e JavaScript | `pip-audit` e `npm audit` |
| Segreti finiti in git | ricerca nei file e nella storia della cartella |
| Variabili del progetto su Vercel | solo i nomi, non i valori |

## Falle trovate e chiuse

| N. | Gravità | Falla |
|---|---|---|
| 1 | Alta | I confronti «senza storico» restavano nello store dopo «Esci» |
| 2 | Alta | Un utente poteva falsare il testo letto dall'OCR per gli altri utenti |
| 3 | Media | Il testo dei documenti poteva diventare una formula nell'Excel scaricato |
| 4 | Media | Il nome di un documento poteva diventare HTML nella pagina di chi apriva il confronto |
| 5 | Media | Si poteva continuare un confronto non proprio conoscendone l'id |
| 6 | Bassa | Un confronto salvato un attimo dopo «Esci» restava nello storico |
| 7 | Bassa | Con `/accesso/../` si leggevano i file della pagina senza login (non in produzione) |
| 8 | Bassa | Un altro sito poteva far scattare a una persona il blocco dei tentativi |
| 9 | Bassa | La chiave dei cookie era ricavata dalle password con un calcolo troppo veloce |
| 10 | Bassa | Un utente creato con lo stesso nome dell'amministratore ne avrebbe visto i confronti |
| 11 | Bassa | Copie dei risultati nel browser e nomi dei documenti nei log |

### 1. Confronti «senza storico» non cancellati

La pagina sceglie lei l'id del confronto e lo manda fin dal primo invio. Il server prendeva ogni invio con un id
per la continuazione di un confronto già avviato, e il segnalino «da cancellare a fine sessione» si scriveva
solo sui confronti nuovi. Risultato: dalla pagina vera il segnalino non veniva mai scritto. «Esci» rispondeva
«storico cancellato», ma il confronto restava nello store per 30 giorni, visibile a te e all'utente.

I test non se n'erano accorti perché lasciavano scegliere l'id al server. Ora fanno come la pagina.

**Chiusa così:** primo invio o continuazione lo decide la presenza dello stato del giro precedente, non l'id.
Il segnalino si scrive a ogni primo invio.

### 2. Testo dell'OCR falsabile per gli altri utenti

Nei confronti lunghi il server manda al browser le pagine già lette con l'OCR, e il browser le rimanda al giro
dopo. Il server le rimetteva nella sua cache senza controllare che fossero quelle che aveva mandato. La cache è
comune a tutti gli utenti. Chi era entrato poteva quindi scrivere un testo inventato per le pagine di un
documento che aveva in mano. Chi dopo confrontava lo stesso documento, sulla stessa macchina di Vercel, riceveva
quel testo al posto dell'OCR vero: una clausola cambiata poteva non risultare.

Servivano un account, il documento e pagine scansionate. Con più utenti era un rischio reale.

**Chiusa così:** lo stato che va al browser porta un sigillo calcolato dal server. Al ritorno si accetta solo
se il sigillo corrisponde: stesso confronto, stessa persona, niente ritocchi. Quello che arriva senza sigillo
si ignora.

### 3. Formule nell'Excel scaricato

Una riga di un documento che comincia con `=` finiva nell'Excel delle differenze come formula viva. Il testo
viene anche da documenti di terzi: un'offerta, un contratto ricevuto. Una riga come
`=HYPERLINK("http://...";"clicca")` sarebbe diventata un collegamento attivo nel file aperto da chi fa il
confronto. Lo stesso valeva per i nomi dei file e le note di revisione.

**Chiusa così:** quelle celle restano testo. In Excel si legge la riga com'è, col suo `=` davanti. Corretto
anche nella **versione da PC**, che aveva lo stesso codice: vale dal suo prossimo avvio.

### 4. Nome del documento come HTML nella pagina

Nella pagina dei risultati l'etichetta «solo in <nome del file>» scriveva il nome com'era. Il nome arriva dal
browser e può contenere qualunque carattere. Un utente normale poteva fare un confronto con un nome pieno di
codice HTML e mandarti il link: tu vedi tutti i confronti, e nella tua pagina sarebbero comparsi elementi scelti
da lui, per esempio un finto modulo che chiede la password. Gli script erano già bloccati, il resto no.

**Chiusa così:** il nome passa dallo stesso filtro di tutto il resto del testo. In più la pagina ora vieta ai
moduli di spedire dati ad altri siti. Corretto anche nella **versione da PC**.

### 5. Continuare un confronto non proprio

Un utente normale che conosceva l'id di un confronto altrui ancora in corso poteva mandare un «giro» a suo
nome e riscriverlo. L'id è di 12 caratteri casuali e non si vede da fuori, quindi era improbabile.

**Chiusa così:** lo stesso sigillo della falla 2, legato alla persona e, per chi è senza storico, alla sessione.
Al primo invio un utente normale non può usare l'id di un confronto che non è suo.

### 6–11. Le altre

- **6.** Se l'utente senza storico usciva mentre un confronto stava finendo, il salvataggio arrivato dopo
  restava nello storico. Ora, a confronto finito, il server controlla che la sessione sia ancora aperta e
  altrimenti cancella quello che ha appena salvato.
- **7.** `/accesso/../js/app.js` passava il controllo del login perché comincia con `/accesso/`. Si leggevano
  solo i file della pagina, che non contengono dati. In produzione la rete di Vercel lo bloccava già; ora lo
  blocca anche il programma.
- **8.** Una pagina di un altro sito poteva far partire dal browser di una persona quindici accessi sbagliati e
  bloccarle l'accesso per 15 minuti. Ora le richieste che arrivano da altri siti ricevono un rifiuto prima di
  essere contate.
- **9.** Chi ha un cookie valido poteva provare a casa sua, a miliardi di tentativi al secondo, quale password
  dava quella firma. In produzione non era sfruttabile, perché la chiave comprende anche l'impronta della
  password del Portale. Lo sarebbe stato con la sola `CONFRONTO_PASSWORD`. Ora il calcolo è lento apposta.
- **10.** Riguarda solo un errore di chi crea gli utenti: ora un utente con quel nome non entra.
- **11.** Le risposte con i risultati dicono al browser di non tenerne copia. Dei confronti senza storico nei
  log di Vercel va solo lo stato, non i messaggi con i nomi dei documenti.

## Cosa è risultato a posto

- **Sito visto da fuori:** nessun file sorgente, `.env` o file dello store raggiungibile. Senza login si aprono
  solo la pagina di accesso e il controllo di salute.
- **Intestazioni di sicurezza:** HTTPS obbligato, niente script da altri siti, niente inclusione in altre pagine.
- **Cookie di sessione:** non leggibile dagli script, solo su HTTPS, non falsificabile, scadenza dentro la firma.
- **Password:** salvate solo come impronta scrypt. Il tempo di risposta non rivela quali utenti esistono.
- **Pagina:** il testo letto dai documenti è reso innocuo prima di essere mostrato. L'unico punto scoperto era
  il nome del file (falla 4).
- **Store dei file:** il browser può scrivere solo il file che sta caricando, e il server legge solo i caricamenti.
- **Filtri «ignora»:** niente espressioni scritte dall'utente che possano bloccare il server.
- **Dipendenze:** nessuna vulnerabilità nota, né in Python né in JavaScript.
- **Git:** nessun segreto nei file o nella storia della cartella.

## Punti aperti: come sono stati chiusi

La richiesta era chiuderli senza stravolgere il programma. Stesse pagine, stessi messaggi, stessa soglia di 15
errori: per ogni punto è stata scelta la variante che toglie il rischio lasciando l'uso com'è.

| N. | Com'era | Com'è ora | Stato |
|---|---|---|---|
| A | Il blocco dei tentativi contava solo per indirizzo IP. Cambiando indirizzo si provavano password senza fine sulla stessa persona. | Conta anche per account: 15 errori sulla stessa persona, da qualunque indirizzo, la bloccano per 15 minuti. | Chiuso |
| B | Per l'amministratore valgono due password: quella del Portale e `CONFRONTO_PASSWORD`. | Invariato: non tolgo credenziali senza il tuo sì. Vedi sotto. | **Tua scelta** |
| C | «Esci» toglieva il cookie dal browser ma non lo annullava sul server. Una copia valeva fino a 8 ore, e per chi ha lo storico si rinnovava a ogni uso. | «Esci» vale anche sul server: una copia del cookie smette di funzionare entro mezzo minuto. | Chiuso |
| D | Nessun tetto ai caricamenti di un utente. | Un utente normale può caricare 40 documenti l'ora, cioè 20 confronti. Poi un messaggio chiaro e si aspetta. | Chiuso |
| E | Alle password si chiedevano solo 8 caratteri. | Sempre 8, come nel Portale, ma si rifiutano le più comuni e quelle con il proprio nome. | Chiuso |
| F | La verifica delle firme contattava qualunque indirizzo scritto nei certificati del file, anche interno. | Online il motore si collega solo a indirizzi pubblici di internet. | Chiuso |
| G | Lo store poteva dare la copia vecchia dell'elenco degli utenti, e una modifica poteva annullare la precedente. | L'elenco si legge sempre nella versione di adesso, su ogni macchina. | Chiuso |

### A. Blocco per account, senza poter chiudere fuori nessuno

Il rischio di un blocco per account è noto: chiunque potrebbe tenere fuori una persona sbagliando apposta la
sua password. Qui non succede. Quando qualcuno entra con la password giusta, il suo browser riceve un
contrassegno di «dispositivo noto», valido 180 giorni. Da quel browser il blocco dell'account non vale: resta
solo quello per indirizzo. Il contrassegno da solo non fa entrare e vale per un solo account.

In pratica: chi attacca viene fermato dopo 15 tentativi anche cambiando indirizzo; la persona vera, dal suo
computer, continua a entrare. Resta fuori per 15 minuti solo chi prova da un dispositivo mai usato mentre
l'account è sotto attacco. Un nome che non esiste si blocca allo stesso modo, così non si capisce quali
account esistono.

### B. Le due password dell'amministratore: la scelta che resta

`CONFRONTO_PASSWORD` ha 11 caratteri di tre tipi. Con il blocco per account non è più indovinabile a tentativi,
quindi non è urgente. Ti propongo comunque di sostituirla con una casuale lunga: serve solo ai controlli
automatici, tu entri con la password del Portale. Lo faccio io se mi dici di sì. Cambiandola, le sessioni
aperte decadono una volta e si rientra.

### C. «Esci» che vale sul server

Ogni account ha un numero di versione delle sessioni. «Esci» lo aumenta, e i cookie con il numero di prima non
valgono più. Provato in produzione: la copia di un cookie è stata accettata l'ultima volta 21 secondi dopo
«Esci», poi sempre rifiutata.

Due cose da sapere. Uscendo si chiudono **tutte** le sessioni di quell'account: chi è dentro da due dispositivi
esce da entrambi. E per te, utente principale, le altre macchine di Vercel se ne accorgono entro 5 minuti invece
di mezzo minuto: è voluto, per non consumare le letture del piano. Se lo store non risponde, entri lo stesso.

### D. Tetto ai caricamenti

Quaranta documenti l'ora per utente normale; nessun tetto per te. Si cambia con la variabile
`CONFRONTO_CARICAMENTI_ORA`. Conta i documenti, non il loro peso.

### E. Password

La lunghezza minima resta 8, uguale al Portale, per non avere due regole diverse nella suite. In più si
rifiutano circa 120 password tra le più provate («Password2026!», «Qwerty123», il nome della ditta, le
squadre, i mesi), quelle fatte quasi di un solo carattere o di cifre in fila, e quelle che contengono nome,
username o email della persona. Vale anche quando crei o reimposti un utente dal PC. Le password già in uso
non vengono ricontrollate. Il Portale non è stato toccato.

### F. Firme digitali

Il limite è nel motore comune (`shared/firma`) ma si accende solo qui, con `FIRMA_SOLO_INTERNET=1`. Nei
programmi in rete aziendale resta spento e non cambia niente.

Una scoperta fatta provando: il primo filtro non bastava. La libreria che verifica le firme, quando può, usa un
suo canale di rete che con un indirizzo numerico scritto nel certificato saltava il controllo. Ora, con il
limite acceso, tutto passa da un canale solo. La prova è una busta vera con la revoca su un indirizzo interno:
acceso, quell'indirizzo non riceve nessuna chiamata.

### G. Elenco degli utenti

Qui la prima correzione è fallita in produzione, ed è servito misurare. Lo store non dà la copia vecchia per
un minuto, come credevo, ma per **oltre due minuti e mezzo**, e i trucchi soliti per scavalcarla non
funzionano. Un utente appena creato non riusciva a entrare.

La soluzione: a ogni modifica si salva anche una copia con l'impronta del contenuto nel nome. Un nome nuovo
non ha copie vecchie, e lo store dice sempre qual è l'impronta di adesso. Risultato: ogni macchina legge
l'elenco vero. Un utente creato entra subito; uno eliminato o uscito smette di valere entro mezzo minuto.

Costo: una scrittura in più a ogni modifica dell'elenco, compreso ogni «Esci». Sono 2 operazioni sulle 2.000
al mese del piano; un confronto ne usa circa 6.

## Cosa resta a te

1. **Punto B:** dimmi se sostituisco `CONFRONTO_PASSWORD` con una casuale lunga.
2. **Autenticazione a due fattori** sul tuo account Vercel e su GitHub. Da qui non posso vederla. Chi entra lì
   ha in mano store, variabili e codice.

## Limiti che restano

- I contatori dei tentativi e dei caricamenti stanno nella memoria di ogni macchina di Vercel. Sono freni, non
  conti esatti: con più macchine accese i tentativi possibili si moltiplicano. Il muro vero restano le password.
- Due modifiche all'elenco degli utenti nello stesso istante possono ancora sovrapporsi. Con pochi utenti è
  un caso raro; lo store non offre una scrittura condizionata.
- Chi chiude il browser senza «Esci» lascia i suoi confronti nello store fino a circa un giorno dopo la
  scadenza della sessione. È già scritto nella guida.
- Le regole delle password del Portale sono rimaste quelle di prima.

## Verifiche fatte

- **Test:** 97 passati nella versione online, 98 nella versione da PC. Ogni falla ha il suo test; 15 dei 16
  test nuovi falliscono sul codice di prima (il sedicesimo copre un caso che era già rifiutato).
- **Browser, copia locale:** confronto a cinque giri dalla pagina vera, con lo stato sigillato che va e torna;
  segnalino scritto; tutto cancellato con «Esci». Con un nome di documento fatto apposta: prima l'elemento
  compariva nella pagina, ora il nome si legge come testo.
- **Produzione, dopo la pubblicazione:** utente di prova temporaneo senza storico, confronto vero dalla pagina.
  Nello store: 1 confronto e 1 segnalino dopo il confronto, 0 e 0 dopo «Esci». Stato inventato rifiutato,
  richiesta da un altro sito rifiutata. Utente di prova eliminato.
- **Store di produzione prima delle correzioni:** nessun confronto presente, nessuno rimasto per la falla 1.

Secondo giro, punti aperti:

- **Test:** 110 passati nella versione online, 22 nel motore della firma. Ogni punto chiuso ha il suo test.
- **Browser, copia locale:** primo accesso con password comune e con il proprio nome rifiutate; contrassegno
  del dispositivo presente; copia del cookie accettata prima di «Esci» e rifiutata dopo; confronto a cinque
  giri di un utente senza storico come prima.
- **Produzione, prima pubblicazione:** l'utente di prova non riusciva a entrare. Dai log del server e da una
  misura sullo store è venuta la correzione del punto G.
- **Produzione, seconda pubblicazione:** utente di prova creato ed entrato al primo tentativo; password comune
  rifiutata; confronto vero con una busta firmata `.p7m`; copia del cookie rifiutata dopo «Esci»; rientro
  riuscito; store vuoto alla fine; utente di prova eliminato. Tu entri come prima.
- **Non provato in produzione:** i 15 errori di fila. Avrebbero bloccato per 15 minuti l'indirizzo
  dell'ufficio. Li coprono i test.

## Dove sono le correzioni

| Commit | Contenuto |
|---|---|
| `d520a2f` | correzioni nella versione online (`server.py`, `storico.py`) |
| `87ed0a2` | test della versione online |
| `f2de193` | Excel senza formule nella versione da PC, con il suo test |
| `4e4d80f` | nome del documento nella pagina, versione online, con il suo test |
| `103421b` | nome del documento nella pagina, versione da PC |
| `54e1992` | motore della firma: solo indirizzi pubblici con `FIRMA_SOLO_INTERNET` (`shared/firma`) |
| `ed876e1` | punti A, C, D, E, F, G nella versione online |
| `2187e11` | test dei punti aperti |
| `eae6730` | elenco degli utenti sempre «di adesso» (correzione del punto G dopo la misura sullo store) |
| `7998787` | test con uno store finto che si comporta come quello vero |

Le regole da non rompere in futuro sono riassunte nel [README](../README.md), sezione «Revisione di sicurezza
del 14/12/2026».
