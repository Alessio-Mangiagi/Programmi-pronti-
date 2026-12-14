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
- Restano **7 punti aperti** che non sono errori del codice ma scelte o limiti: li trovi in fondo, con cosa ti propongo.
- Per chi usa il programma non cambia niente. Alla pubblicazione le sessioni aperte sono decadute: si rientra.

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

## Punti aperti: decisioni tue

| N. | Punto | Cosa propongo |
|---|---|---|
| A | Il blocco dei tentativi conta per indirizzo IP e sta nella memoria di ogni macchina di Vercel. Chi prova password da molti indirizzi su un account noto non viene frenato. Le email aziendali si indovinano. | Aggiungere un blocco anche per account. Contro: un estraneo potrebbe tenere fuori una persona sbagliando apposta. Decidi tu. |
| B | Per l'amministratore valgono due password: quella del Portale e `CONFRONTO_PASSWORD`. | Se la seconda non ti serve più, toglierla dalle variabili di Vercel. |
| C | «Esci» toglie il cookie dal browser ma non lo annulla sul server. Un cookie copiato prima varrebbe fino alla scadenza, al massimo 8 ore. | Accettabile: il cookie non è leggibile dagli script e viaggia solo su HTTPS. Si può annullare all'uscita per gli utenti in più, al costo di una scrittura nello store. |
| D | Chi è entrato può caricare molti file grandi (200 MB l'uno) e consumare le quote del piano Hobby. Non c'è un tetto per utente. | Accettabile con pochi utenti fidati. Da rivedere se gli utenti crescono. |
| E | Le regole delle password chiedono solo 8 caratteri. | Alzare a 10–12 e rifiutare le password più comuni. Vale anche per il Portale, da cui la regola è copiata. |
| F | La verifica delle firme digitali contatta gli indirizzi scritti nei certificati del file. Un file preparato apposta fa partire richieste verso indirizzi scelti da chi l'ha fatto. | Online il danno possibile è minimo. Il motore è quello comune a tutta la suite (`shared/firma`): va valutato lì, pensando ai programmi in rete aziendale. |
| G | Lo store può dare per un minuto la copia vecchia dell'elenco degli utenti. Se due modifiche arrivano entro quel minuto, la seconda può annullare la prima: per esempio un utente appena eliminato che ricompare perché un altro ha cambiato password subito dopo. | Dopo aver creato o eliminato un utente, rilanciare `utenti_online.py elenco` un minuto dopo e controllare. Una correzione vera richiede di cambiare dove sta l'elenco. |

Due cose che da qui non posso vedere e che ti consiglio di controllare: l'**autenticazione a due fattori** sul
tuo account Vercel e su GitHub. Chi entra lì ha in mano store, variabili e codice.

Resta com'era, ed è già scritto nella guida: chi chiude il browser senza «Esci» lascia i suoi confronti nello
store fino a circa un giorno dopo la scadenza della sessione.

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

## Dove sono le correzioni

| Commit | Contenuto |
|---|---|
| `d520a2f` | correzioni nella versione online (`server.py`, `storico.py`) |
| `87ed0a2` | test della versione online |
| `f2de193` | Excel senza formule nella versione da PC, con il suo test |
| `4e4d80f` | nome del documento nella pagina, versione online, con il suo test |
| `103421b` | nome del documento nella pagina, versione da PC |

Le regole da non rompere in futuro sono riassunte nel [README](../README.md), sezione «Revisione di sicurezza
del 14/12/2026».
