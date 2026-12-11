<!-- "><(((º> sabusabu <º)))>< -->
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

Apri l'indirizzo qui sopra. Il browser chiede **nome utente e password**:
chiedili a chi gestisce i programmi. Sono impostati a parte: anche quando
coincidono con quelli del Portale, se cambi la password nel Portale qui resta
quella di prima. Se spunti *Ricorda la password*, il browser non la chiede più.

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
| Accesso | dal Portale, con il tuo utente | utente e password chiesti dal browser |
| Dove stanno i documenti | sui server dell'azienda | caricati sul server di Francoforte, cancellati a fine confronto |
| Storico | per utente, da qualunque PC | per browser |
| Confronto da SkyTower | sì | no |
| Velocità | dipende dal server aziendale | circa 5 secondi per pagina scansionata; i PDF normali sono molto più veloci |
| Documento più grande | senza limite pratico | 200 MB per file |

## Se qualcosa non va

| Succede | Cosa fare |
|---|---|
| Il browser richiede la password ogni volta | Spunta *Ricorda la password* o salvala nel browser. Se la password è cambiata, chiedi quella nuova. |
| Compare «manca CONFRONTO_PASSWORD nelle variabili del progetto» | Il programma online non ha la password impostata e resta chiuso apposta. Avvisa chi gestisce i programmi. |
| Compare «Accesso riservato.» | Hai premuto *Annulla* sulla richiesta della password, o la password è sbagliata. Ricarica la pagina e riprova. |
| Il caricamento resta fermo | La connessione è lenta o è caduta. Annulla e riprova; con file di decine di MB serve una connessione buona. |
| «Connessione interrotta durante il confronto» | Il programma riprova da solo due volte. Se compare lo stesso, riavvia il confronto: le pagine già lette nella prova di prima, se è passato poco tempo, vengono rilette più in fretta. |
| Un confronto di ieri non c'è nello Storico | Lo Storico è legato al browser: controlla di usare lo stesso computer e lo stesso browser. |

Per gli altri casi vedi [Se qualcosa non va](05-problemi.md).

[← Versione autonoma](07-versione-autonoma.md)
