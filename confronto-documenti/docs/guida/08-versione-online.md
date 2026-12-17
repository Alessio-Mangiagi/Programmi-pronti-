<!-- "><(((º> sabusabu <º)))><" -->
# 8. Versione online

[← Indice](README.md)

La versione online è Confronto documenti su internet:

**https://confronto-documenti.vercel.app**

Funziona da qualunque computer, anche fuori dall'ufficio o dal cantiere. Non
serve la suite, non serve il Portale e non c'è niente da installare: basta il
browser. Il programma è lo stesso descritto negli altri capitoli:

- scansioni lette con l'OCR;
- PDF firmati con la verifica della firma;
- più confronti insieme;
- report Word, PDF ed Excel;
- revisione delle differenze;
- Storico.

![La versione online](img/15-online-schermata.png)

## Entrare

Apri l'indirizzo qui sopra. Compare la pagina **Accedi**, uguale a quella del
Portale. Scrivi **username (o email) e password** e premi **Entra**:

- chi gestisce i programmi entra con username e password del Portale;
- chi ha ricevuto un account solo per la versione online entra con l'email e la
  password che gli sono state date.

Le maiuscole nello username e nell'email non contano, nella password sì. Il
pulsante con l'occhio, nel campo della password, mostra quello che hai scritto.
Se il blocco maiuscole è inserito, sotto il campo compare un avviso.

![La pagina di accesso](img/19-online-accesso.png)

Una volta dentro resti collegato per 8 ore. Se continui a lavorare, il tempo
riparte da solo e non vieni interrotto a metà di un confronto. Se apri il link
di un confronto dello Storico senza essere entrato, dopo l'accesso torni su
quel confronto.

Per uscire premi **Esci**, in alto a destra. Fallo sempre su un computer che
non è tuo. **Esci** chiude l'accesso dappertutto: se eri dentro anche da un
altro computer o dal telefono, lì dovrai entrare di nuovo.

Dopo 15 password sbagliate di fila l'accesso si blocca per 15 minuti, come nel
Portale. Il blocco scatta anche se qualcun altro sbaglia 15 volte la tua
password: in quel caso dal computer con cui sei già entrato continui a entrare,
da un computer nuovo devi aspettare. Se hai cambiato la password nel Portale e
la nuova qui non funziona, avvisa chi gestisce i programmi: la deve copiare
anche nella versione online.

## Primo accesso con un account della versione online

Se il tuo account è solo per la versione online, al primo accesso compare
**Cambia password**: scrivi la password che ti è stata data, poi una password
tua (almeno 8 caratteri, diversa da quella di prima) e ripetila. Finché non lo
fai, il programma non si apre. Da quel momento entri con la password nuova.

![Il cambio password al primo accesso](img/20-online-cambio-password.png)

Il programma non accetta le password più facili da indovinare: quelle comuni
(«Password2026», «Qwerty123», il nome della ditta), quelle fatte di cifre in
fila o di un solo carattere ripetuto, e quelle che contengono il tuo nome, il
tuo username o la tua email. Se ne scrivi una così, una riga rossa ti dice
perché: scegline un'altra. Tre parole a caso unite da un trattino vanno bene.

![Una password rifiutata, con il motivo](img/22-online-password-rifiutata.png)

Con questo account:

- vedi **solo i tuoi confronti**: quelli degli altri non compaiono e non si
  aprono neanche con il link;
- **non resta storico**: i confronti si cancellano quando premi **Esci**, con i
  loro report e le anteprime. Se chiudi il browser senza uscire, si cancellano
  lo stesso alla fine della sessione, 8 ore dopo l'accesso. La sessione non si
  allunga mentre lavori. **Scarica i report che ti servono prima di uscire.**

In cima alla pagina un riquadro azzurro te lo ricorda.

![L'avviso per chi non ha lo storico](img/21-online-senza-storico.png)

Hai dimenticato la password? Chiedi a chi gestisce i programmi: te ne dà una
nuova, da cambiare al primo accesso.

## Fare un confronto

Si fa come sempre: vedi [Il primo confronto](01-primo-confronto.md). Rispetto
al programma della suite c'è un passaggio in più, all'inizio. Dopo **Avvia
confronto** compare **Caricamento file** con la percentuale: in quel momento i
documenti vengono spediti al server.

![Il caricamento dei file](img/16-online-avanzamento.png)

Poi l'avanzamento continua come al solito (lettura delle pagine, OCR,
anteprime), fino al report.

![Il report nella versione online](img/17-online-report.png)

Tieni aperta la pagina finché il confronto non è finito. Se provi a chiuderla,
il browser ti avvisa. I confronti lunghi, con decine di pagine scansionate,
vengono lavorati in più tratti uno dopo l'altro. Non devi fare niente:
l'avanzamento va avanti da solo.

## Documenti che arrivano da fonti diverse: «Solo il testo»

Nella versione online, fra le impostazioni, c'è la casella **Solo il testo**.
È accesa di suo e di solito va lasciata così.

Serve quando i due documenti hanno lo stesso contenuto ma non la stessa forma.
Per esempio:

- un file Word e il PDF che ne è stato ricavato;
- lo stesso contratto esportato da due programmi diversi;
- una scansione e il suo originale;
- la bozza e la versione definitiva, impaginata con altri margini.

Con la casella accesa il programma confronta **solo le parole**. Non sono
differenze:

- le righe che vanno a capo in un altro punto;
- le pagine che finiscono in un altro punto;
- una parola spezzata a fine riga con il trattino;
- virgolette, apostrofi e trattini scritti in modo diverso (“ ” e " ");
- i puntini degli elenchi;
- i numeri di pagina;
- le intestazioni e i piè di pagina ripetuti, se è accesa anche **Ignora
  intestazioni ripetute**;
- i numeri degli elenchi automatici di Word, quando uno dei due è un `.docx`.

Resta una differenza ogni parola, numero, data o segno di punteggiatura
aggiunto, tolto o cambiato, comprese maiuscole e minuscole.

Cosa cambia nel report:

- C'è una scheda per ogni pagina del **documento A**. Se B è impaginato in un
  altro modo, il messaggio in cima lo dice: «I due documenti sono impaginati
  in modo diverso: confrontato solo il testo».
- Facendo clic su una differenza, l'anteprima di B si apre sulla pagina dove
  sta quel punto, anche se ha un altro numero.
- Un paragrafo spostato compare come **spostata** e non conta come differenza.
- Stesse lettere con spazi diversi («T otale» e «Totale») compaiono in grigio
  come **incerta**.

Spegni la casella solo se i due documenti hanno la stessa impaginazione e ti
interessa anche quella: il confronto torna riga per riga e pagina per pagina.

Limiti da sapere:

- Le note a piè di pagina di un file Word non vengono lette. Nel PDF invece ci
  sono, quindi compaiono come testo aggiunto.
- In una pagina a più colonne il testo viene letto nell'ordine in cui il PDF
  lo contiene. Se due programmi lo scrivono in ordine diverso, i pezzi
  risultano spostati.

## Dove finiscono i documenti

- Il server è in Europa, a **Francoforte**.
- I documenti caricati vengono **cancellati appena il confronto finisce**,
  anche se finisce con un errore o lo annulli.
- Resta solo il **risultato**, cioè il report e le anteprime delle pagine, per
  30 giorni. Poi si cancella da solo.
- **Elimina** nello Storico lo cancella subito.

Non usarla per documenti che per contratto o riservatezza non possono uscire
dall'azienda: per quelli c'è il programma della suite.

## Storico

**Storico**, in alto a destra, mostra i confronti fatti **da questo browser**
negli ultimi 30 giorni. Un altro computer, o un altro browser sullo stesso
computer, ha il suo Storico. Anche cancellare i dati di navigazione svuota
l'elenco.

![Lo Storico nella versione online](img/18-online-storico.png)

## Cosa cambia rispetto al programma nella suite

| | Nella suite | Versione online |
|---|---|---|
| Dove si usa | in ufficio, nella rete aziendale | ovunque, da internet |
| Accesso | dal Portale, con il tuo utente | pagina Accedi, con le credenziali del Portale o con un account solo online |
| Dove stanno i documenti | sui server dell'azienda | caricati sul server di Francoforte, cancellati a fine confronto |
| Storico | per utente, da qualunque PC | per browser |
| Confronto da SkyTower | sì | no |
| Documenti con impaginazione diversa | confronto riga per riga | casella **Solo il testo**: conta solo il testo |
| Velocità | dipende dal server aziendale | circa 5 secondi per pagina scansionata; i PDF normali sono molto più veloci |
| Documento più grande | senza limite pratico | 200 MB per file |

## Se qualcosa non va

| Succede | Cosa fare |
|---|---|
| «Credenziali non valide» | Username o password sbagliati. Controlla il blocco maiuscole. Se hai appena cambiato la password nel Portale, prova quella di prima e avvisa chi gestisce i programmi. |
| «Troppi tentativi falliti. Riprova tra … minuti» | Dopo 15 errori l'accesso resta bloccato per 15 minuti. Aspetta e riprova con calma. Se non hai sbagliato tu, qualcuno ha provato la tua password: avvisa chi gestisce i programmi. |
| «La sessione è scaduta: accedi di nuovo per continuare» | Sono passate 8 ore senza usare il programma, è cambiata la password, oppure hai premuto **Esci** da un altro computer. Rientra: torni dov'eri. Con un account senza storico i confronti di prima non ci sono più. |
| «Questa password è tra le più facili da indovinare» o «La password non deve contenere il tuo nome…» | La password nuova è troppo semplice. Scegline una meno comune e senza il tuo nome. |
| «Il server è occupato: riprova tra un minuto» nel cambio password | Non è stato cambiato niente. Aspetta un minuto e premi di nuovo **Aggiorna password**. |
| «Hai caricato 40 documenti nell'ultima ora: è il massimo» | C'è un tetto di 40 documenti l'ora, cioè 20 confronti. Riprova più tardi. |
| «Password attuale errata» nel cambio password | Scrivi la password che ti è stata data (o quella che usi adesso), non quella nuova. |
| Un confronto di oggi non c'è più | Con un account senza storico i confronti si cancellano all'uscita o dopo 8 ore. Rifallo. |
| Compare «manca CONFRONTO_PASSWORD nelle variabili del progetto» | Il programma online non ha la password impostata e resta chiuso apposta. Avvisa chi gestisce i programmi. |
| Il caricamento resta fermo | La connessione è lenta o è caduta. Annulla e riprova; con file di decine di MB serve una connessione buona. |
| «Connessione interrotta durante il confronto» | Il programma riprova da solo due volte. Se compare lo stesso, riavvia il confronto: le pagine già lette nella prova di prima, se è passato poco tempo, vengono rilette più in fretta. |
| Un confronto di ieri non c'è nello Storico | Lo Storico è legato al browser: controlla di usare lo stesso computer e lo stesso browser. |

Per gli altri casi vedi [Se qualcosa non va](05-problemi.md).

[← Versione autonoma](07-versione-autonoma.md)
