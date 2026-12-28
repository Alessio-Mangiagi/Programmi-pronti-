<!-- "><(((º> sabusabu <º)))><" -->

# Copilota — guida d'uso

Copilota raccoglie le **ore lavorate** di ogni dipendente, divise per fasce orarie e
progetti, e gestisce **ferie, permessi, malattia, infortunio e festività**. HR può anche importare le ore
da Excel ed estrarre i report.

Si apre dal browser all'indirizzo che vi ha dato l'ufficio: la versione online è
**https://copilota-cosedil.vercel.app**, quella installata su un PC **http://127.0.0.1:5210**;
nella suite c'è anche la card **Copilota** del Portale.

**Amministratori**: per partire c'è la [guida passo passo per gli amministratori](amministratori.md),
dal primo accesso alla chiusura del mese, con il giro di prova per il collaudo. La stessa guida si
legge dentro Copilota, nel menu alla voce **Guida amministratori**. Funziona anche **senza la suite**: su
un PC con Node.js si installa con un doppio clic su `InstallaLogbook.exe`, nella cartella di
Copilota, e si apre dall'icona **Copilota** sul desktop: un doppio clic e compare in una
finestra sua, come un programma qualsiasi, senza indirizzi da scrivere (se era spento lo
avvia da sola: la prima volta può volerci un minuto). Funziona anche dal **cellulare** e
sfrutta tutta la larghezza degli schermi **ultra wide** (vedi il capitolo 4).

---

## 1. Entrare

![Pagina di accesso](img/01-login.png)

Nome utente e password sono **quelli di Copilota**, non quelli del Portale: li assegna HR
dalla scheda del dipendente.

**Al primo accesso Copilota chiede di scegliere una password nuova**: quella data da HR è
provvisoria e finché non la si cambia non si vede nient'altro. La nuova deve avere almeno
8 caratteri (12 per gli amministratori), con lettere e numeri, non essere una password comune
ed essere diversa da quella provvisoria. Lo stesso vale
per l'amministratore creato all'installazione e per gli account di prova. Dopo, la si
cambia quando si vuole da **Cambia password**, in alto a destra.

![Scelta della password al primo accesso](img/36-password-provvisoria.png)

Dopo **10 password sbagliate** bisogna aspettare 5 minuti; se si sbaglia ancora l'attesa
raddoppia ogni volta (10, 20, 40 minuti…). Dal 10/12/2026 lo stesso vale dopo **30 errori sullo
stesso nome utente da PC diversi**: chi prova password da fuori non può aggirare il blocco
cambiando indirizzo. Dal 12/12/2026 sera questo blocco non chiude fuori l'amministratore che entra
da un **PC già riconosciuto** con il codice via email: gli errori fatti da altri non lo fermano.

**Sessione**: se per 15 minuti non si tocca mouse o tastiera, Copilota si chiude da solo e
chiede di rientrare. Un modulo lasciato a metà va salvato prima di allontanarsi.

**Amministratori, codice via email**: la prima volta che un amministratore entra da un PC,
dopo la password Copilota manda un codice di 6 cifre alla sua email. Su quel PC non lo
chiede più per 30 giorni.

![Codice di accesso via email](img/44-codice-accesso.png)

---

### Password dimenticata

Dal 26/11/2026 chi ha dimenticato la password la cambia da solo, senza chiamare HR:

1. nella pagina di accesso, **Password dimenticata?**;
2. scrivere il proprio nome utente e premere **Mandami il codice**: arriva un'email con un
   codice di 6 cifre, all'indirizzo che HR ha scritto nella scheda del dipendente;
3. scrivere il codice e la password nuova (due volte), poi **Cambia password**;
4. entrare con la password nuova.

![Password dimenticata](img/53-password-dimenticata.png)

Da sapere:
- il codice vale 10 minuti e una volta sola; dopo 5 codici sbagliati ne serve uno nuovo;
- Copilota risponde allo stesso modo anche se il nome utente non esiste: se l'email non
  arriva, il nome è sbagliato oppure in anagrafica manca l'indirizzo. In quel caso serve HR,
  che dalla scheda del dipendente dà una password provvisoria;
- dopo il cambio, chi era collegato con la vecchia password viene scollegato.

### Ricerca veloce (Ctrl+K)

Dall'11/12/2026 il pulsante **Cerca** in alto, oppure **Ctrl+K** (⌘K sul
Mac), apre una casella che trova pagine, progetti e, per HR, dipendenti mentre si scrive (nome,
matricola, codice, cliente). Frecce per scegliere, **Invio** per aprire, **Esc** per chiudere.

![Ricerca veloce](img/75-ricerca-veloce.png)

### Stampare una schermata

Dal 12/12/2026 in alto, accanto a **Cerca**, c'è il pulsante **Stampa** (sul telefono solo l'icona della
stampante): stampa la pagina aperta, qualunque sia. Sul foglio spariscono menu e intestazione, in cima
compare la riga «Copilota · nome della pagina · stampata il … alle … da …» e le tabelle larghe (per esempio
il timesheet di un mese intero) si stringono per stare nel foglio orizzontale. Per un PDF scegliete
«Salva come PDF» nella finestra di stampa.

![Il pulsante Stampa nell'intestazione](img/98-pulsante-stampa.png)

Per stampare in un colpo solo tutti i progetti e i dipendenti di un periodo c'è invece la
[stampa riassuntiva](#stampa-riassuntiva-pdf-ed-excel-dal-12122026) nella pagina Esporta.

## 2. Per i dipendenti

Il menu ha quattro voci (cinque per i capisquadra, con **La mia squadra**): **Dashboard**, **Calendario**, **I miei progetti**, **Le mie
assenze**. Ognuno vede solo i propri dati.

**Le ore le inserisce HR.** Il dipendente le vede nel calendario ma non le scrive né le
corregge: così nessuno può dichiarare ore non lavorate che finirebbero nei pagamenti. Se
qualcosa non torna, si manda una **segnalazione** a HR (vedi sotto).

### Dashboard

![Dashboard del dipendente](img/12-dashboard-dipendente.png)

In alto le **ore del mese**: lavorate su quelle attese in base al contratto, con una barra e lo
stato a parole (**In linea**, **Indietro**, **Molto indietro**) e, se manca qualcosa, quante ore.
Le ore attese contano i giorni lavorativi fino a ieri; oggi conta solo quando ha già delle ore.
Sotto: i **giorni passati senza ore** (il clic apre il giorno, da cui si può segnalare), le ore
per progetto; a destra le richieste in attesa, i **prossimi giorni** (assenze e festività
raggruppate per data) e **Le mie segnalazioni**, con lo stato e la risposta di HR.

Dall'11/12/2026 la dashboard **si aggiorna da sola** ogni 5 minuti e quando
si torna su Copilota (es. riaprendo il telefono); il sottotitolo dice a che ora è stata aggiornata.

### Timbrare entrata e uscita

Dal 26/11/2026 in cima alla dashboard c'è il riquadro **Timbratura**, pensato per il telefono.

1. All'arrivo: scegliere il progetto (se ne hai uno solo è già scelto) e premere **Timbra entrata**.
   Dall'11/12/2026 è già proposto il progetto dell'ultima timbratura e,
   con 2-4 progetti, la scelta è fatta di pulsanti grandi, comodi col pollice.

![Timbra entrata](img/55-timbratura-entrata.png)

2. A fine lavoro: **Timbra uscita**.

![Timbra uscita](img/56-timbratura-uscita.png)

3. La timbratura passa a HR con la scritta **In attesa di HR**. Diventa ore lavorate solo
   quando HR la conferma: allora compare **Confermata** e le ore si vedono nel calendario.
   Se HR la rifiuta, sotto c'è il motivo.

Da sapere:
- l'ora è quella del server, non quella del telefono;
- si può timbrare solo su un progetto attivo a cui si è assegnati, e non nei giorni festivi
  o mentre si è in ferie o malattia;
- se dimentichi l'uscita, il giorno dopo puoi timbrare di nuovo: la timbratura vecchia va a
  HR senza orario di uscita, e l'orario lo completa HR;
- le pause si fanno con due timbrature: uscita prima della pausa, entrata dopo.

### Le tue ore e le segnalazioni

Dal **Calendario** si fa clic su un giorno: si apre il dettaglio della giornata in **sola
lettura**, con le fasce (progetto, dalle, alle, note) e il totale. In fondo c'è il riquadro
**Qualcosa non torna? Segnalalo a HR**: scrivete cosa non va (es. «ho lavorato fino alle
17:30, non alle 16:30») e premete **Invia segnalazione**.

![Giorno in sola lettura con la segnalazione](img/32-giorno-passato.png)

- HR vede la segnalazione appena entra in Copilota, corregge le ore se serve e la chiude con
  una risposta, che compare sotto la segnalazione e in dashboard.
- Finché è **aperta** la potete ritirare; una volta **risolta** resta come promemoria.
- Si segnala sui giorni fino a oggi, non su quelli futuri.

«Oggi» è la data di Copilota, non quella del computer. Se il PC ha una data diversa, in cima
alla pagina compare un avviso giallo.

![Avviso: data del PC diversa da quella di Copilota](img/33-avviso-data-pc.png)

### La mia squadra (per i capisquadra)

Dal 26/11/2026 chi è stato nominato **caposquadra** di un progetto trova nel menu la voce
**La mia squadra**. Da lì scrive le ore dei colleghi assegnati a quel progetto:

1. scegliere il **progetto** e il **giorno** (oggi o uno dei sette giorni precedenti);
2. per ogni persona: **+ Fascia**, orario di inizio e di fine, poi **Salva** sulla sua riga;
3. per correggere, cambiare gli orari e salvare di nuovo; togliendo tutte le fasce e
   salvando, le ore di quella persona su quel progetto vengono tolte.

![La mia squadra](img/59-la-mia-squadra.png)

Da sapere:
- nell'elenco ci sono i colleghi, **non il caposquadra**: le sue ore le inserisce HR, oppure le
  timbra come tutti;
- le ore già inserite da HR o nate da una timbratura confermata compaiono come *Già su questo
  progetto, non modificabili da qui*: il caposquadra le vede, non le cambia e non può
  sovrapporsi;
- si scrivono solo le ore **su quel progetto**. Se una persona ha già ore su un altro progetto
  compare *Già occupato su altri progetti* con gli orari, per non sovrapporsi;
- valgono le regole di sempre (niente festivi, ferie o malattia, massimo di ore del progetto,
  mesi chiusi);
- per date più vecchie di sette giorni, o per qualsiasi dubbio, serve HR, che vede tutto e
  può correggere.

### I miei progetti

**I miei progetti** elenca i progetti a cui siete assegnati: sono quelli su cui HR registra le
vostre ore. Aprendone uno si vedono, in fondo alla pagina nel riquadro **Dati del progetto**,
codice, nome, cliente, ore massime al giorno e descrizione. Avanzamento e documentazione del
progetto li gestisce HR.

![Pagina del progetto per il dipendente](img/28-progetto-dipendente.png)

### Chiedere ferie, permessi o malattia

Da **Le mie assenze** → **+ Nuova richiesta** si apre la pagina della richiesta (a destra
le vostre altre assenze):

- **Ferie**: dal giorno… al giorno… (sabati, domeniche e festivi non si contano).
- **Permesso**: un giorno e la durata in ore (es. 2 oppure 1,5).
- **Malattia**: le date e solo il **numero di protocollo del certificato**. Non scrivete
  diagnosi né altre informazioni sanitarie: Copilota non ha campi per questo, di proposito.
- **Infortunio** (dal 12/12/2026 sera, prima si segnava come malattia): come la malattia, le date e
  solo il **protocollo del certificato di infortunio**. Nei report, negli estratti e per il consulente
  paghe ha la sua colonna, separata dalla malattia.

![Richiesta di infortunio: le date e solo il protocollo del certificato](img/107-assenze-infortunio.png)
- **Allegato** (facoltativo): con **Allega file…** si aggiunge un file, es. il giustificativo
  di un permesso: **solo PDF o immagini** (niente Word o Excel, che possono contenere
  macro). Per la malattia solo l'attestato per il datore di lavoro, **mai referti o
  certificati con la diagnosi**. Finché la richiesta è in attesa si può togliere o sostituire.

![Richiesta di permesso con allegato](img/35-assenza-allegato.png)

La richiesta resta **In attesa** finché HR non la approva o la rifiuta (con il motivo).
Finché è in attesa si può modificare o ritirare. Nel calendario le richieste in attesa
compaiono tratteggiate, quelle approvate piene, quelle rifiutate non compaiono.

Dal 12/12/2026 sera Copilota ferma **subito** la richiesta che non torna con le ore già
registrate, con il motivo in rosso sopra il modulo e sul campo da cambiare:
- **ferie** in giorni che hanno ore lavorate: un giorno di ferie non prende ore lavorate
  (Copilota dice quali giorni); si cambiano le date o si chiede a HR di togliere le ore;
- **permesso** in un giorno con ore lavorate: va bene finché ore e permesso insieme non passano
  le ore da contratto del giorno (con 6 ore lavorate su 8 il permesso arriva al massimo a 2 ore,
  e Copilota lo scrive sotto la durata).

![Permesso fermato: il giorno ha già le 8 ore da contratto lavorate](img/101-assenze-permesso-bloccato.png)

---

## 3. Per HR (amministrazione)

HR vede tutte le voci del menu e i dati di tutti i dipendenti. **Solo HR inserisce e
corregge le ore** (dal calendario o con l'import Excel) e la documentazione dei progetti; i
dipendenti vedono le loro ore e mandano segnalazioni.

### Note spese

Dal 26/11/2026 chi anticipa una spesa di lavoro (un pranzo in trasferta, il carburante, del
materiale) la inserisce da **Le mie note spese**, anche dal telefono:

1. **+ Nuova nota spese**;
2. giorno, importo, categoria, descrizione e, se serve, il progetto;
3. **Foto o file dello scontrino**: dal telefono si può scattare la foto al momento. Senza
   scontrino la nota non si può salvare;
4. **Salva**. La nota resta *In attesa* finché HR non decide.

![Nuova nota spese](img/61-nuova-nota-spese.png)

Finché è in attesa si può **modificare** o **ritirare**. Poi diventa *Approvata, da
rimborsare*, *Rifiutata* (con il motivo scritto da HR) o *Rimborsata*.

Dall'11/12/2026 un elenco vuoto spiega cosa ci andrà e ha il pulsante per
cominciare; in tutti gli elenchi una ricerca senza risultati offre **Cancella la ricerca**.

![Elenco vuoto che spiega cosa fare](img/77-stato-vuoto.png)

### Segnalazioni dei dipendenti

Nell'intestazione, la **campanella** mostra quante segnalazioni sono aperte. **Appena si
entra in Copilota**, se ce ne sono, si apre da sola la finestra con l'elenco: chi, che giorno,
cosa non torna. **Apri il giorno →** porta al dettaglio di quella giornata: si correggono le
fasce, si scrive la risposta e si preme **Segna risolta**. La finestra si riapre con la
campanella; in dashboard c'è anche il riquadro **Segnalazioni aperte**.

![Finestra delle segnalazioni all'accesso](img/34-segnalazioni-hr.png)

### Registrare le ore

**Più giorni e più dipendenti insieme: il pannello a destra.** Nel **Calendario** un clic su un
giorno lo sceglie e apre il pannello a destra (sotto il calendario sugli schermi più stretti):

- **Ctrl + clic** aggiunge o toglie un giorno; **Maiusc + clic** sceglie tutti i giorni fra
  quello cliccato prima e questo (solo quelli che ricevono ore).
- Sul **telefono o tablet**, con un giorno già scelto, ogni tocco su un altro giorno lo aggiunge
  o lo toglie.
- Nel pannello si sceglie il **progetto** (scrivendo alcune lettere), si spuntano i
  **dipendenti assegnati** a quel progetto (**Tutti** / **Nessuno**, filtro se sono tanti),
  si indicano le **fasce orarie** (di partenza 08:00-12:00 e 13:00-17:00) e una nota.
- Sotto c'è il conto (es. 3 dipendenti × 4 giorni × 8:00 = 96:00 ore) e **Inserisci**: le
  fasce **si aggiungono** a quelle già presenti, per ogni dipendente in ogni giorno.
- **Tutto o niente**: se anche una sola giornata non va bene (fascia sovrapposta a ore già
  registrate, ferie, dipendente non assegnato, massimo del progetto…) non si inserisce
  nulla e il pannello elenca chi, quale giorno e perché.
- Giorni futuri, sabati, domeniche e festivi restano nell'elenco in grigio ma non ricevono ore.
- Con un solo giorno scelto, **Ore del giorno** mostra chi ha lavorato; **Apri** porta al
  dettaglio della giornata di quella persona, per correggere o eliminare una fascia.

![Pannello a destra del calendario](img/39-pannello-calendario.png)

**Una giornata alla volta.** Dal pannello (**Apri**) o dai collegamenti della dashboard si apre
il dettaglio della giornata di un dipendente. Le ore si scrivono anche nei giorni passati; mai
in quelli futuri.

![Dettaglio della giornata](img/14-editor-giornata.png)

- **+ Aggiungi fascia** crea una riga: progetto, ora di inizio, ora di fine (24 ore), note.
- Le **ore si calcolano da sole**, riga per riga, insieme al totale del giorno.
- Più fasce nello stesso giorno vanno bene (mattina e pomeriggio, progetti diversi),
  purché **non si sovrappongano**. Se si sovrappongono le righe diventano rosse e non si
  può salvare:

![Fasce sovrapposte](img/13-editor-sovrapposizione.png)

- Nel menu dei progetti ci sono **solo i progetti a cui il dipendente è assegnato**. Se non
  ne ha nessuno compare un avviso: assegnatelo dalla pagina del progetto o dalla sua scheda.
- Una fascia non può passare la mezzanotte: un turno di notte va diviso in due giorni.
- Non si registrano ore nei giorni futuri né nei giorni di ferie o malattia approvate.
- **Sabato, domenica e festivi non accettano ore**: nel calendario quei giorni non si aprono
  (passandoci sopra compare il motivo, es. «Sabato: non si registrano ore»). Se in uno di
  quei giorni sono rimaste ore inserite prima di questa regola, il dettaglio si apre solo
  per toglierle.
- Non si inserisce **nulla prima del 01/01/2020** (ore, assenze, festività, date di
  assunzione e dei progetti, righe dell'import).
- Se il progetto ha **ore massime al giorno**, sotto le righe compare per ogni progetto
  "ore del giorno / max": oltre il limite il riquadro diventa rosso e **Salva giornata** si
  disattiva (il limite vale per ciascun dipendente).
- Dall'11/12/2026 c'è anche il **massimo da contratto**: ogni dipendente lavora al massimo le sue
  **ore da contratto di quel giorno**, **sommando tutti i progetti**. Con 40 ore settimanali sono 8
  ogni giorno; dal 14/12/2026 un part-time ha le ore della sua **ripartizione da lunedì a venerdì**
  (scheda del dipendente, vedi *Contratto*): con 30 ore scritte 5+5+6+7+7 il mercoledì sono 6, il
  venerdì 7. Accanto al totale del giorno compare "/ max 8:00 da contratto"; oltre, il totale
  diventa rosso e **Salva giornata** si spegne. Vale ovunque si scrivono ore: pannello del
  calendario, caposquadra, timbrature confermate, import Excel, convalida dell'orario generale.
- **Salva giornata** salva tutte le righe insieme.
- La **✕** di una fascia già salvata la **elimina subito** (dopo la conferma), senza
  toccare le altre righe; il calendario si aggiorna e la finestra resta aperta. La ✕ di una
  riga nuova, non ancora salvata, la toglie soltanto.

![Fascia eliminata dalla giornata](img/37-elimina-fascia.png)

**Documentazione del giorno.** Sotto le fasce, **+ Aggiungi documentazione** allega a quella
giornata un file (verbale, foto, rapportino) con una nota e, se serve, la percentuale di
avanzamento. Il titolo è già proposto («Giornata del 20/11/2026 – Rossi Mario»). Va sul
progetto di una fascia **già salvata**: con più progetti nel giorno si sceglie quale.
Si salva subito con **Salva documentazione**, senza «Salva giornata», e compare anche nella
pagina del progetto con l'etichetta «dalla giornata». **Elimina** la toglie con il suo file.

![Documentazione del giorno](img/40-documentazione-giorno.png)

### Dashboard HR

![Dashboard HR](img/02-dashboard-hr.png)

Dal 04/12/2026 la pagina si legge dall'alto in basso, dalla cosa più urgente.

**Da fare.** Compaiono solo le voci con qualcosa da fare, con il numero grande e il bordo giallo;
il clic porta all'elenco giusto. Le voci a zero sono riassunte in una riga («In ordine: attestati ·
documentazione»); se non c'è nulla, una riga verde dice **Tutto in ordine**. Le voci possibili:

- **Richieste da approvare**: ferie, permessi e malattie da decidere.
- **Giorni senza ore**: giorni lavorativi fino a ieri senza ore (clic: la tabella mostra solo chi
  è da sistemare).
- **Segnalazioni aperte**: cosa i dipendenti segnalano sulle loro ore.
- **Attestati da rinnovare**: scaduti o in scadenza entro 30 giorni.
- **Documentazione da vedere**: documenti di progetto rimessi «da vedere».
- **Orari da convalidare** (dall'11/12/2026): giorni degli ultimi due mesi proposti
  dall'orario generale e non ancora convalidati né scartati. Il clic apre Presenze sul progetto e
  sul mese del giorno più vecchio. La voce c'è solo se qualcuno usa l'orario generale.

![Orari da convalidare in Da fare](img/81-dashboard-orari.png)

**Riepilogo del mese**, in una fascia: ore lavorate su quelle attese, dipendenti **in linea**,
**indietro** (clic: si vedono solo loro) e **assenti oggi**. Le ore attese contano i giorni
lavorativi fino a ieri; oggi conta solo per chi ha già delle ore, così al mattino nessuno
risulta indietro per la giornata appena cominciata.

**Ore per dipendente.** In cima chi ha giorni senza ore e chi è più indietro; lo stato è scritto
(**In linea** dal 95%, **Indietro** dal 75%, **Molto indietro** sotto). Si cerca per nome, si
filtra su **Da sistemare** e si cambia l'ordine (per nome, per ore lavorate). Si vedono le prime
10 righe: **Mostra tutti** apre l'elenco intero. Il nome apre il calendario del dipendente, il
riquadro «giorni senza ore» il primo giorno mancante.

**A destra**, solo se c'è qualcosa: richieste da approvare, giorni senza ore giorno per giorno,
segnalazioni, attestati e documentazione; poi i **prossimi giorni** (assenze e festività
raggruppate per data) e le **ore per progetto** con le barre dal più al meno impegnato. Più sotto,
l'avanzamento dei progetti che l'hanno dichiarato.

Ogni voce dei pannelli sotto porta al suo elemento:

- una **richiesta** o un'**assenza in arrivo** apre quella richiesta nella pagina Assenze;
- il **nome** di chi ha giorni senza ore apre il suo calendario; il singolo **giorno** apre
  subito il dettaglio di quel giorno per registrare le ore;
- un dipendente nelle **ore del mese** apre il suo calendario;
- un **progetto** apre la sua pagina;
- una **festività** apre la scheda Festività.

Il dipendente, dalla sua dashboard, va al calendario filtrato sul progetto o sul giorno
della festività.

**Avanzamento dei progetti** (solo HR): una riga per ogni progetto attivo o sospeso con
l'andamento delle percentuali di avanzamento dichiarate nella documentazione (piccolo
grafico, sempre da 0 a 100% per confrontare le righe), l'ultima percentuale con la sua barra
e il giorno in cui è stata dichiarata. Passando sui punti del grafico compare data e
percentuale; il clic sulla riga apre il progetto. I progetti senza percentuali lo dicono.

![Avanzamento dei progetti in dashboard](img/41-avanzamento-progetti.png)

**Novità dell'11/12/2026:**

- nel pannello **Richieste da approvare** ogni richiesta ha **Approva** e **Rifiuta**: si decide
  senza aprirla (Rifiuta chiede il motivo, che arriva al dipendente);
- la pagina **si aggiorna da sola** ogni 5 minuti e quando si torna su Copilota; il sottotitolo
  dice a che ora;
- due **grafici** sotto l'avanzamento dei progetti: **Ore lavorate e ore attese, ultimi 12 mesi**
  (una barra per mese, la tacca scura sono le ore attese: contratto meno ferie, malattia e
  permessi approvati) e **Ore per progetto, ultimi 12 mesi** (i primi 8 progetti, gli altri in
  «Altri», con ore e costo lordo). Passando su una barra compare il dettaglio; **Mostra la
  tabella** dà gli stessi numeri in tabella.

![Grafici della dashboard](img/74-grafici-dashboard.png)

#### Timbrature da confermare

Quando un dipendente ha timbrato entrata e uscita, in cima alla **Dashboard HR** compare
*Timbrature da confermare*. Per ogni riga si possono correggere gli orari, poi:

- **Conferma**: la timbratura diventa una fascia oraria del dipendente, come se fosse stata
  inserita a mano (stessi controlli: sovrapposizioni, festivi, ferie, massimo del progetto,
  mese chiuso). Se l'orario è stato corretto, resta scritto quello timbrato;
- **Rifiuta**: chiede il motivo, che il dipendente leggerà. Non nasce nessuna ora.

![Timbrature da confermare](img/57-timbrature-hr.png)

Una timbratura senza uscita ha il campo dell'uscita evidenziato: va scritto l'orario prima di
confermare. Finché HR non conferma, le timbrature non contano nelle ore né negli estratti.
Se nel frattempo il progetto è stato **chiuso**, la timbratura si conferma lo stesso: non
serve riaprirlo.

### Calendario

![Calendario del mese](img/03-calendario-mese.png)

- Vista **Mese** o **Settimana**, frecce per spostarsi, **Oggi** per tornare al presente.
- **Lun–Ven** mostra solo i giorni da lunedì a venerdì (in mese e settimana); la scelta
  resta finché non la si toglie.
- Filtri per **dipendente**, **progetto** e **tipo di assenza**. Col filtro progetto i
  totali dei giorni sono le ore di quel progetto. Dipendente e progetto si scelgono
  **scrivendo alcune lettere** (nome, matricola, codice fiscale; codice, nome o cliente del
  progetto): l'elenco si restringe mentre si scrive, frecce e Invio per scegliere.

![Filtro del dipendente con la ricerca](img/31-calendario-ricerca.png)
- Ogni progetto ha il suo colore; ferie in azzurro, permessi in giallo, malattia in rosso,
  infortunio in viola, festività in verde.
- Per HR il clic su un giorno apre il **pannello a destra** (vedi «Registrare le ore»): più
  giorni con Ctrl o Maiusc, ore per più dipendenti insieme, e **Apri** verso la giornata di
  ciascuno. Il dipendente invece apre il suo giorno in sola lettura.

![Vista settimana](img/04-calendario-settimana.png)

### Presenze (solo HR)

Dall'11/12/2026, voce di menu **Presenze**: tutti i dipendenti sulle
righe e i giorni del mese (lunedì-venerdì) sulle colonne. Ogni casella dice com'è andata la
giornata:

- **ore** in verde se arrivano alle ore attese del giorno, in giallo se meno;
- **FE**, **MA**, **IN**, **PE** per ferie, malattia, infortunio e permesso approvati;
- sigla minuscola **tratteggiata** per una richiesta ancora da approvare;
- **!** rosso per un giorno passato senza ore né assenza (giorno vuoto); grigio per i festivi.

Frecce per cambiare mese, ricerca, spunta **Solo chi ha giorni vuoti**; in alto il totale dei
giorni vuoti e il collegamento alle richieste in attesa. Il clic su una casella apre il
calendario di quel dipendente su quel giorno, il clic sul nome la sua scheda.

![Presenze del mese](img/72-presenze.png)

#### Presenze partendo dal progetto: orario generale e convalida

Dall'11/12/2026, in alto in **Presenze** si sceglie un **progetto** (oppure, nella pagina del
progetto, il pulsante **Presenze** porta alla stessa griglia in fondo alla pagina). Sulle righe
ci sono **solo le persone assegnate a quel progetto**, sulle colonne i giorni del mese.

![Presenze del progetto](img/78-presenze-progetto.png)

**Orario generale di una persona.** **+ Orario** (oppure **Orario**, se c'è già) apre il giorno
tipo: fasce orarie, **Dal giorno** e una nota facoltativa. Da quel giorno in poi, ogni giorno
lavorativo l'orario compare nella griglia **da convalidare** (bordo tratteggiato): **non conta
nelle ore né nei costi** finché non lo convalidi. Sabati, domeniche, festivi, ferie e malattia si
saltano da soli; i giorni futuri si vedono in grigio chiaro (previsti).

![Orario generale](img/79-orario-generale.png)

**Il massimo non si supera mai.** Una persona lavora al massimo le sue ore da contratto di quel
giorno (40 ore → 8; part-time: quelle della sua ripartizione, es. 6 il mercoledì con 5+5+6+7+7),
sommando tutti i progetti. L'orario generale vale per tutti i giorni, quindi non può essere più
lungo del giorno più lungo della settimana:
- l'orario generale non si salva se le sue ore, più quelle degli orari della stessa persona sugli
  altri progetti, superano il massimo; non può nemmeno sovrapporsi a quegli orari;
- il giorno da convalidare **si riduce da solo** se la persona ha già ore su altri progetti o un
  permesso (pallino giallo nella casella): per esempio 08–12 e 13–17 con già 08–11 su un altro
  progetto diventa 11–12 e 13–17, 5 ore;
- alla convalida il server ricontrolla tutto, come per ogni ora inserita.

**Convalidare.** Tre modi:
- clic su una casella tratteggiata: si vedono le fasce proposte, si possono **correggere**, poi
  **Convalida** (nascono le ore vere) oppure **Scarta il giorno** (quel giorno l'orario non vale:
  nessuna ora, e non viene più proposto). **Apri nel calendario** porta alla giornata;
- **✓** sopra una colonna: convalida tutte le persone di quel giorno;
- **Convalida tutti**, in alto: tutti i giorni da convalidare del mese.

![Convalida di un giorno](img/80-convalida-giorno.png)

I giorni con problemi (per esempio ore inserite a mano nel frattempo) restano da convalidare e il
messaggio sopra la griglia dice chi, quale giorno e perché. Un giorno con ore già registrate su
quel progetto non viene proposto. Le ore convalidate sono normali fasce orarie: si correggono dal
calendario e restano anche se l'orario generale viene tolto.

**Aggiungi una persona** sceglie un dipendente attivo non ancora sul progetto, lo assegna e apre
subito il suo orario generale.

### Dipendenti

![Elenco dipendenti](img/05-dipendenti.png)

Ricerca per nome, matricola, codice fiscale, mansione o reparto; clic sulle intestazioni
per ordinare; filtro attivi/cessati. Clic su una riga per aprire la scheda.

Dall'11/12/2026 l'elenco ha anche:
- **Ore del mese**: lavorate su attese con la percentuale, in verde, giallo o rosso come nella
  dashboard, e «N gg vuoti» se mancano giorni fino a ieri;
- **Ferie residue**, dal saldo ferie e permessi («—» se la quota non è scritta);
- accanto al nome un segno con il numero di **attestati** scaduti (rosso) o in scadenza nei
  prossimi 30 giorni (giallo).

![Dipendenti con ore del mese e ferie](img/71-dipendenti-ore-ferie.png)

![Scheda dipendente](img/06-scheda-dipendente.png)

Dal 12/12/2026 la scheda ha **due viste, mai insieme**:

- **la scheda**, che si apre con il clic sul dipendente: sotto il nome ci sono matricola, codice
  fiscale, mansione, contratto e ore settimanali. Poi, **tutte nella stessa pagina** e senza schede
  da cambiare, ci sono:
  - per primo **Timesheet e pagamenti** (solo HR, vedi sotto);
  - sotto, account, stato del rapporto e progetti assegnati;
  - in fondo, attestati e documenti.

  La riga di collegamenti in cima porta alle sezioni.
- **Modifica anagrafica**, il pulsante in alto a destra: apre **da solo** il modulo con anagrafica,
  contratto e paga oraria. **Salva modifiche** salva e torna alla scheda («Anagrafica salvata»).
  **Annulla** o **← Torna alla scheda** tornano indietro senza salvare. Il tasto Indietro del browser
  non ripropone il modulo dopo il salvataggio.

![Modifica anagrafica, da sola](img/89-modifica-anagrafica.png)

Per un dipendente nuovo c'è solo il modulo: dopo **Crea dipendente** si apre la scheda, dove creare
l'account, assegnare i progetti e caricare attestati e documenti.

**Omonimi**: se esiste già un dipendente con lo stesso nome, sotto l'anagrafica compare chi
è, con matricola e codice fiscale. È il codice fiscale a distinguere le persone: in tutti gli
elenchi e i menu di Copilota, due omonimi si riconoscono dall'inizio del codice fiscale
accanto al nome (es. «Rossi Mario (CF RSSMRA8)»).

![Omonimo segnalato nella scheda nuova](img/29-omonimo.png)

- **Anagrafica**: il **codice fiscale** è facoltativo; se scritto viene controllato (un codice
  sbagliato non si salva). La matricola e il codice fiscale, quando c'è, devono essere unici.
  Due omonimi senza codice fiscale si riconoscono dalla matricola.
- **Matricola**: è la **sigla del contratto + un numero**, così si riconosce subito il tipo
  di rapporto: IND (indeterminato), DET (determinato), APP (apprendistato), SOM
  (somministrazione), COL (collaborazione), TIR (tirocinio). Esempi: IND-0001, DET-0004.
  Per un dipendente nuovo Copilota propone il **prossimo numero libero**, che si può
  correggere (basta scrivere il numero, la sigla la mette Copilota). Se cambia il contratto
  **cambia solo la sigla** e il numero resta (DET-0004 diventa IND-0004). Il numero è unico:
  IND-0004 e DET-0004 non possono esistere insieme.
- **Mansione**: si sceglie dall'**elenco**, scrivendo alcune lettere. Se se ne scrive una
  nuova compare l'avviso «Nuova mansione» e al salvataggio entra nell'elenco per tutti. Una
  mansione già presente scritta con altre maiuscole prende la grafia dell'elenco.

![Matricola proposta e mansione nuova](img/38-matricola-mansione.png)

- **Contratto**: contratto, assunzione e ore settimanali.
  - **Ore settimanali** (dal 14/12/2026): **ore intere**, al massimo **40**, cioè 8 al giorno da
    lunedì a venerdì. 37,5 o 41 non si salvano.
  - **Ore da contratto di ogni giorno**: con 40 ore sono 8 ogni giorno e c'è solo la frase. Con meno
    di 40 compaiono **cinque caselle, da lunedì a venerdì**, con le ore intere di ogni giorno (da 0 a
    8). Sono già compilate con la **ripartizione automatica**: le ore divise in parti uguali e quelle
    in più sui primi giorni (30 → 6+6+6+6+6, 36 → 8+7+7+7+7). Cambiando una casella la ripartizione
    diventa **scritta a mano**, per esempio **30 ore = 5+5+6+7+7**; **Torna automatica** riporta quella
    di Copilota. Accanto alle caselle la **somma**: deve fare le ore settimanali («= 30 ore, come le
    30 settimanali»), altrimenti dice quante ne mancano o quante sono in più e **non si salva**.
  - La ripartizione vale per **timesheet** (riga PRES), **ferie e malattia** (un giorno vale le ore
    di quel giorno), **massimo di ore al giorno** e ore attese di riepiloghi ed estratti, **anche nei
    mesi passati**. Le ore già salvate prima restano come sono: se il mercoledì aveva 8 ore e ora ne
    vale 6, la quadratura di quel giorno segna -2:00. Nel sottotitolo della scheda si legge «30
    h/sett. (5+5+6+7+7)». L'import massivo dei dipendenti non ha la colonna: dà la ripartizione
    automatica, che si cambia poi dalla scheda.

![Ore settimanali e ripartizione da lunedì a venerdì: 30 ore scritte 5+5+6+7+7](img/112-ripartizione-ore.png)

- **Paga oraria per periodo** (dal 30/11/2026, la vede solo HR e serve a costi e report): una
  riga per ogni periodo in cui la paga è stata la stessa. Per ogni riga:
  - **Dal mese** e **Al mese** (mese e anno, compresi). *Al mese* vuoto vuol dire **in corso**:
    vale anche per i mesi che verranno. Solo l'ultimo periodo può restare in corso;
  - **Costo lordo** in euro all'ora (es. 27,80), cioè il costo aziendale: **obbligatorio**;
  - **Paga netta** in euro all'ora: facoltativa, e non più alta del costo lordo.

  Esempio: da gennaio a settembre 2026 una paga, da ottobre 2026 a febbraio 2027 un'altra, da
  marzo 2027 una terza in corso. **+ Aggiungi periodo** mette una riga nuova che comincia questo
  mese (o il mese dopo la fine dell'ultimo periodo) e chiude al mese prima il periodo che era in
  corso; mesi e importi si correggono a mano. **Togli** cancella una riga. I periodi non si
  possono sovrapporre: se succede, la riga sbagliata si colora di rosso e dice con quale periodo
  si sovrappone. Si salvano con **Salva modifiche** insieme ad anagrafica e contratto, nella vista
  **Modifica anagrafica**.

  Il costo di ogni giornata usa la paga **del suo mese**: un aumento da ottobre non cambia il
  costo di settembre. Le ore di un mese senza paga contano nelle ore ma non negli euro. In
  elenco Dipendenti, la colonna **Costo lordo in corso** mostra quello del mese di oggi. Chi
  aveva la paga unica di prima la ritrova come primo periodo, dal mese di assunzione e in corso.

![Paga oraria per periodo nella scheda dipendente](img/63-paga-per-periodo.png)

- **Account**: crea il nome utente e la password del dipendente, o ne reimposta la
  password (comunicateli al dipendente). La password è **provvisoria**: al primo accesso il
  dipendente ne sceglie una sua, e finché non lo fa la scheda lo indica. Dal 10/12/2026
  l'account di un **altro amministratore**, l'email della sua scheda (dove arriva il suo codice di
  accesso) e la sua cessazione li cambia solo un proprietario; un account dei dati di esempio
  spento si riattiva solo con una password nuova. **Disattiva dipendente** quando il rapporto finisce:
  le ore restano nei report e l'account viene bloccato. **Riattiva** lo rimette attivo, ma
  l'account va riattivato a mano.
- **Progetti assegnati**: gli stessi della pagina del progetto, visti dal dipendente. Si
  aggiunge un progetto alla volta cercandolo per codice, nome o cliente; **Togli** lascia le
  ore già fatte.
- **Attestati**: formazione sicurezza, primo soccorso, antincendio, patentini, visite
  mediche e altro, con data di rilascio, **scadenza** e file. **+ Nuovo attestato** (o il
  clic su un attestato) apre il modulo dentro la sezione, sopra l'elenco: il resto della
  scheda resta visibile. Lo stato si aggiorna da solo:
  *Valido*, *In scadenza* (nei 30 giorni prima), *Scaduto*, *Non scade*. Gli attestati in
  scadenza o scaduti compaiono anche nella dashboard di HR. Per la visita medica si scrive
  solo l'esito (es. «idoneo»), mai diagnosi.

![Nuovo attestato con il file](img/22-attestato.png)

- **Documenti**: contratto, documenti d'identità e altri file del dipendente (titolo, note,
  file obbligatorio).

![Documenti del dipendente](img/24-documenti-dipendente.png)

I file si caricano con **Scegli file…**: PDF, immagini, Word, Excel, OpenDocument, testo e
PDF firmati (.p7m), fino a 20 MB. Clic sul nome per aprirlo. Un file caricato e mai salvato
in una scheda si cancella da solo dopo un giorno; ognuno può averne al massimo 20 in sospeso. Attestati e documenti del
dipendente li vede solo HR.

#### Timesheet e pagamenti (dal 12/12/2026, solo HR)

In cima alla scheda di ogni dipendente c'è il **timesheet del mese con quadratura e pagamenti**,
come il foglio Excel che HR usava a mano. Si collega da solo ai dati del dipendente: ore registrate
(calendario, timbrature, caposquadra, orario generale, import), assenze approvate, contratto, paga
oraria per periodo, progetti assegnati, festività. Non toglie niente al resto della scheda.

![Timesheet del mese nella scheda dipendente](img/82-timesheet-mese.png)

- **Mese**: frecce ‹ › e **Mese di oggi**. **Cliccando sul nome del mese** (es. *Dicembre 2026*) si
  apre un **calendario dei mesi**: frecce per l'anno e un clic sul mese per andarci; Esc o un clic
  fuori lo chiude. Si torna indietro **fino a gennaio 2020**, non oltre (prima non si inseriscono
  dati): da gennaio 2020 anche la freccia ‹ si ferma. L'etichetta dice da dove vengono i numeri:
  **Dati di Copilota** oppure **Inserito a mano** (mese passato scritto da HR, vedi sotto).

![Il calendario dei mesi: si apre cliccando sul mese, arriva fino a gennaio 2020](img/100-scelta-mese.png)
- **Indicatori** del mese: ore da contratto, ore su progetti, **quadratura**, assenze, compenso sui
  progetti, assenze retribuite, totale del mese (lordo).
- **Ore del mese**, una colonna per giorno da lunedì a venerdì (festivi in arancio):
  - **PRES – Ore giornaliere da contratto (meno assenze)** (dal 12/12/2026 sera, al posto delle
    presenze da cartellino): la calcola Copilota e **non si scrive**. Sono le ore da contratto del
    giorno (40 ore → 8:00 ogni giorno, accanto c'è «8:00/g»; dal 14/12/2026 un part-time ha le ore della
    sua ripartizione e accanto c'è, per esempio, «5+5+6+7+7»), meno ferie, permessi, malattia e
    infortunio approvati: con un permesso di 2 ore su 8 resta 6:00, con un giorno di ferie la cella è vuota. Sabati,
    domeniche, festivi e giorni fuori dal rapporto di lavoro sono vuoti. È **il massimo di ore da
    mettere sui progetti quel giorno**;
  - una riga per **progetto** con la sua **tariffa** (€/h) e le ore registrate; ci sono anche i
    progetti assegnati nella scheda senza ore nel mese, come le righe vuote del foglio. Le **ore dei
    progetti si scrivono qui** (vedi «Ore sui progetti dalla griglia» sotto);
  - **TOT-PRJ**: totale ore sui progetti;
  - **Quadratura** (PRES − ore sui progetti): **0:00 grigio = giornata in ordine**; in giallo ore da
    contratto non ancora messe su un progetto, in rosso più ore sui progetti che ore da contratto (si
    vede solo con ore salvate prima del massimo giornaliero o arrivate da un'assenza approvata dopo);
  - **Ferie e permessi** (ASS-01), **Malattia** (ASS-02) e **Infortunio** (ASS-03): ferie, malattia e
    infortunio valgono le ore del contratto del giorno, un permesso la sua durata (come negli estratti
    mensili). Dal 12/12/2026 sera **si scrivono qui** (vedi «Ferie e permessi dalla griglia» e
    «Malattia e infortunio dalla griglia» sotto), oppure nella pagina Assenze;
  - **Totale giornata** (progetti + assenze) e, a destra, totale ore e importo di ogni riga.
- **Pagamento del mese, giorno per giorno**: la stessa griglia in euro (ore × tariffa), il totale, la
  riga **% sul totale del mese** (dal 14/12/2026: quanto pesa ogni giorno sul pagamento del mese, con un
  decimale; vuota nei giorni senza importo, 100% in fondo) e il **progressivo cumulato**. Mentre si
  scrivono le ore **si aggiorna da solo**, percentuali comprese, insieme agli indicatori, prima ancora
  di salvare. Le percentuali sono arrotondate: la loro somma può fare 99,9% o 100,1%.
  In fondo a destra, dopo **Ore** e **Pagamento** (il totale del mese della riga in euro), dal 14/12/2026
  c'è la colonna **% sul mese**: quanto pesa ogni progetto, ogni assenza e il subtotale dei progetti sul
  totale pagamento del mese, con un decimale (es. PRG-001 1.640,20 € = 90,1%). Il totale fa 100,0%, e
  il 100,0% della riga % dei giorni sta in questa colonna; una riga senza importo resta vuota. La
  tabella scorre in orizzontale: le ultime colonne si vedono scorrendo verso destra.

![Pagamento del mese scorso fino in fondo: Ore, Pagamento in euro e % sul mese di ogni riga](img/115-pagamento-percentuale-righe.png)

- **Progetti del mese**: tariffa, ore, importo e **% sul pagamento** (assenze comprese, come nel
  foglio).
- **Andamento dell'anno, mese per mese**: importi per voce, totale, progressivo, ore (ore da contratto,
  progetti, quadratura, assenze) e **costo medio orario** dei progetti, con il totale dell'anno e la
  **media** sui mesi con un importo. Le ore da contratto contano solo nei mesi con dati. Clic su un
  mese per aprirlo.
- **Riepilogo per anno**: le stesse voci, un anno per colonna, con la tariffa di oggi accanto. Dal
  14/12/2026 ci sono **tutti gli anni dal 2020** (la prima data che si può inserire in Copilota) a
  oggi, e quelli senza dati segnano 0. Sopra la tabella c'è il **selettore degli anni**:
  - **un pulsante per anno**: blu = anno visibile, bianco = nascosto; un clic lo mostra o lo nasconde.
    Gli anni **senza dati** hanno il numero in corsivo;
  - all'apertura si vedono **gli anni con dati**; **Tutti** mostra tutti gli anni dal 2020, **Solo
    anni con dati** torna alla vista di partenza;
  - **Totale** e **Progressivo cumulato** si calcolano sugli anni visibili (l'ultimo progressivo è
    uguale al totale); un progetto senza ore negli anni visibili non compare;
  - la scelta **resta su quel computer**, per ogni dipendente: riaprendo la scheda si ritrova. Un anno
    che riceve dati dopo (per esempio l'anno nuovo) compare da solo;
  - il selettore vale **solo a schermo**: il foglio **Riepilogo Annuale** dell'Excel ha sempre tutti gli
    anni dal 2020.
- Dal 14/12/2026 i **mesi (e gli anni) senza dati in Copilota segnano 0** (0,00 € e 0:00) invece di
  restare vuoti, in queste due tabelle, nelle stesse tabelle del timesheet del progetto e nei fogli
  **Andamento Mensile** e **Riepilogo Annuale** dell'Excel.

![Andamento dell'anno mese per mese](img/84-timesheet-andamento.png)

![Riepilogo per anno con il selettore: 2021 e 2022 nascosti, il 2020 senza dati (in corsivo) segna 0, totale e progressivo sugli anni visibili](img/114-riepilogo-anni-selettore.png)

**Ore sui progetti dalla griglia** (dal 12/12/2026 sera). Nei mesi gestiti da Copilota (con l'etichetta
**Dati di Copilota**, aperti e già cominciati) le righe dei progetti hanno le celle da scrivere. Le
righe sono i progetti **assegnati al dipendente nella sua scheda**, più quelli su cui ha già ore.
- Si scrive in ogni cella quante ore il progetto ha quel giorno (8, 7,5 o 7:30), o si incolla una riga
  da Excel. **0** o la cella svuotata tolgono le ore di quel progetto quel giorno.
- Mentre si scrive, le ore **si scalano dalla riga PRES**: la **quadratura** del giorno scende e a 0:00
  la giornata è in ordine. Totale e importo della riga, indicatori e **pagamento del mese giorno per
  giorno** si aggiornano subito (sotto il titolo del pagamento c'è scritto «Con le ore scritte e non
  ancora salvate»).
- **Non si va oltre il massimo**: i progetti del giorno insieme arrivano al massimo alla riga PRES. Se
  si scrive di più, Copilota mette **solo le ore che restano** e un avviso giallo lo dice (es. «al
  massimo 6:00 ore… scritto 6:00 al posto di 8:00»); a giornata piena la cella resta vuota. Vale anche
  incollando una riga da Excel. Con la ripartizione part-time il massimo cambia da un giorno all'altro:
  con 5+5+6+7+7 un 7 scritto il mercoledì diventa 6.

![Part-time 30 ore ripartite 5+5+6+7+7: la riga PRES cambia giorno per giorno; le ore salvate prima della ripartizione danno quadratura in rosso](img/113-timesheet-ripartizione.png)
- **Sabati, domeniche e festivi sono bloccati** (celle grigie, passandoci sopra col mouse si legge il
  motivo), come i giorni futuri e quelli fuori dal rapporto di lavoro.
- **Salva le ore**: le ore entrano nel **calendario del dipendente** come se le avesse registrate HR:
  fasce dalle 08:00 (pausa 12–13 saltata), intorno alle ore degli altri progetti del giorno. Valgono
  **le stesse regole del calendario** e dell'import: progetto assegnato e aperto, niente ferie,
  malattia o infortunio quel giorno, massimo del giorno, ore massime del progetto. Il server ricontrolla tutto.
- Se una cella non va bene **non si salva nulla**: il messaggio dice quale cella e perché, e le celle
  sbagliate si colorano di rosso. **Annulla** torna ai valori salvati.

![Ore scritte nei progetti: la quadratura scende mentre si scrive](img/90-timesheet-ore-progetti.png)

![Oltre il massimo del giorno: Copilota scrive solo le ore che restano e lo dice](img/91-timesheet-ore-massimo.png)

![Pagamento del mese aggiornato mentre si scrivono le ore, con la % di ogni giorno sul totale](img/92-timesheet-pagamento-dal-vivo.png)

**Ferie e permessi dalla griglia** (dal 12/12/2026 sera). Negli stessi mesi anche la riga **ASS-01 Ferie e
permessi** ha le celle da scrivere, in ogni giorno lavorativo del mese, **anche nei giorni futuri** (le
ferie si programmano).
- **Le ore da contratto del giorno** (8 con 40 ore settimanali; part-time quelle del giorno, es. 7 il
  venerdì con 5+5+6+7+7) = **un giorno di ferie**; **meno ore** =
  **un permesso** di quella durata (almeno 15 minuti); **0** o la cella svuotata = niente ferie né
  permessi quel giorno. Si può incollare una riga da Excel.
- **Un giorno di ferie non prende ore lavorate; un permesso sì**, ma insieme non oltre le ore da
  contratto (dal 12/12/2026 sera). In un giorno di **ferie** le celle dei progetti sono **grigie
  tratteggiate** e non si scrivono; in un giorno già **pieno** di ore sui progetti (8 su 8) lo è la
  cella delle ferie. In un giorno con un **permesso** le ore sui progetti arrivano al massimo alle ore da
  contratto meno il permesso (permesso di 2 ore → al massimo 6:00): un valore oltre si ferma lì, con
  un avviso giallo; allo stesso modo un permesso si ferma alle ore che il giorno lascia libere.
  Passando il mouse su una cella grigia si legge il motivo. Incollando una riga da Excel quei giorni
  restano com'erano e un avviso giallo lo dice. Per cambiare un giorno lavorato in ferie si tolgono
  prima le ore, anche nello stesso salvataggio, e viceversa.
- Un giorno che è **già** fuori regola (per esempio ferie approvate nella pagina Assenze prima della
  regola in un giorno con ore) ha le celle **in rosso**: si sistema togliendo le ore o le ferie.
- Un permesso abbassa la riga PRES (ore da contratto meno il permesso): con 2 ore di permesso e 6 ore
  sui progetti la quadratura del giorno fa 0.
- Pagamento delle assenze, indicatori e quadratura si aggiornano mentre si scrive.
- **Salva le ore** salva insieme ore dei progetti e assenze. Ferie e permessi diventano **assenze
  approvate** della pagina Assenze (decise da chi salva, con la nota «Scritta da HR nella griglia del
  timesheet»): contano per saldi, estratti e report del consulente come tutte le altre. Più giorni di
  ferie di fila diventano un periodo solo; cambiare un giorno dentro un periodo di ferie lo divide in due.
- Non si scrivono: sabati, domeniche, festivi, giorni di **malattia o infortunio**, giorni con una
  **richiesta in attesa** (va prima approvata o rifiutata nella pagina Assenze).

![Ferie e permessi nella griglia: grigie tratteggiate le celle che non si scrivono, l'11 con 2 ore di permesso e 6 sul progetto, in rosso il 4 (ferie e 8 ore)](img/94-timesheet-ferie-permessi.png)

**Malattia e infortunio dalla griglia** (dal 12/12/2026 sera). Negli stessi mesi anche le righe **ASS-02
Malattia** e **ASS-03 Infortunio** hanno le celle da scrivere, in ogni giorno lavorativo del mese.
- **Valgono la giornata intera**: si scrivono le ore da contratto del giorno (8 con 40 ore settimanali;
  part-time quelle del giorno nella ripartizione).
  Un valore più di zero diventa comunque le ore da contratto, con un avviso giallo («vale la giornata
  intera, scritto 8:00»); **0** o la cella svuotata la tolgono.
- **Un giorno di malattia o infortunio non prende altro**: niente ore sui progetti, ferie o permessi.
  In quel giorno le altre celle sono **grigie tratteggiate**; in un giorno che ha già ore o altre
  assenze sono grigie le celle di malattia e infortunio (passando col mouse si legge il motivo). Per
  cambiare un giorno lavorato in malattia si tolgono prima le ore, anche nello stesso salvataggio.
- Più giorni di fila diventano **un periodo solo**; togliere un giorno dentro un periodo lo divide in due.
- **Salva le ore** con malattia o infortunio nuovi o cambiati apre la finestra **Convalida di HR**:
  elenca i periodi nuovi e i giorni tolti e chiede **la password di chi sta lavorando**, quella con cui
  è entrato in Copilota. Per ogni periodo nuovo si può scrivere il **protocollo del certificato**
  (facoltativo: solo lettere, numeri, / e -, niente diagnosi; si aggiunge anche dopo nella pagina
  Assenze). **Convalida e salva** salva tutto insieme: malattia e infortunio diventano **assenze
  approvate** e il **Registro attività** scrive chi li ha convalidati (la password non viene mai
  scritta). Con la password sbagliata non si salva nulla e la finestra resta aperta; **Annulla**
  lascia tutto com'era, con le celle ancora scritte. Dopo 10 password sbagliate bisogna aspettare
  qualche minuto, come all'accesso.

![Malattia il 3 e il 4, infortunio il 7: le altre celle di quei giorni sono ferme](img/105-timesheet-malattia-infortunio.png)

![Convalida di HR: i periodi nuovi col protocollo facoltativo e la password di chi salva](img/104-convalida-hr-timesheet.png)

Nei mesi inseriti a mano le ore dei progetti si cambiano con **Modifica il mese a mano**. Nei mesi di
prima di Copilota si usa **Inserisci questo mese a mano**, che dal 12/12/2026 sera compare solo lì.

**Tariffe per progetto** (in fondo alla sezione): una riga per periodo, come la paga oraria
(progetto, dal mese, al mese vuoto = in corso, tariffa €/h). Lo stesso progetto può avere più
periodi che non si sovrappongono: un aumento da gennaio non cambia i mesi prima. **Salva tariffe** e
il timesheet si ricalcola. Dove un progetto non ha tariffa nel mese vale il **costo orario lordo del
mese** (in corsivo nella colonna €/h); senza neanche quella l'importo resta vuoto e un avviso lo dice.
Le assenze retribuite valgono il costo lordo del mese.

![Tariffe per progetto](img/85-tariffe-progetto.png)

**Mesi passati inseriti a mano, per costruire lo storico.** In un mese di prima di Copilota (prima della
prima ora mai registrata) in cui il dipendente non ha ore compare **Inserisci questo mese a mano**: la
griglia diventa un modulo.
- Si scrivono (o si incollano da Excel, anche più righe di fila) ore per progetto, ferie e permessi,
  malattia e infortunio (qui senza password: il mese a mano serve solo al timesheet). La riga PRES la calcola Copilota (ore da contratto meno le assenze scritte); progetti e
  assenze del giorno insieme **non superano le ore giornaliere da contratto** (oltre, Copilota scrive
  solo le ore che restano e lo dice) e **sabati, domeniche e festivi sono bloccati**. Un giorno ha **o
  ore sui progetti o ferie e permessi**, non tutte e due, come nella griglia (celle in rosso se capita).
  Pagamento e indicatori si aggiornano mentre si scrive;
- **+ Aggiungi un progetto…**: un progetto di Copilota oppure **un progetto che non è in Copilota**
  (si scrivono codice e nome);
- la **tariffa** sulla riga è facoltativa: vuota = tariffa del progetto in quel mese, o costo lordo;
- una nota (es. «dal foglio di marzo») e **Salva il mese**.

Il mese entra nell'andamento dell'anno e nel riepilogo per anno. **Modifica il mese a mano** lo
corregge, **Togli il mese a mano** lo cancella. Le ore scritte così servono solo al timesheet: non
entrano nel calendario, nei costi dei progetti o nei riepiloghi. Un mese che ha già ore in Copilota
non si inserisce a mano (il timesheet le prende da lì), un mese chiuso non si modifica.

![Mese passato inserito a mano](img/83-timesheet-mese-a-mano.png)

**Scarica Excel**: un file con i **sette fogli** del foglio originale, con le formule vive:
- *Timesheet Mensile* e *Riepilogo Pagamento*: la griglia delle ore e quella degli importi; nel
  *Riepilogo Pagamento* l'ultima colonna (dal 14/12/2026) è **% sul totale del mese**, una formula:
  importo della riga ÷ totale pagamento maturato;
- *Riepilogo Sintetico*: gli indicatori del mese;
- *Andamento Mensile* e *Riepilogo Annuale*;
- *Archivio Mesi* e *Archivio Anni*: li riempie Copilota, non si compilano più a mano.

Cambiando nel file un'ora o una tariffa si ricalcolano totali, quadratura, pagamenti, sintesi e
archivi. Le ore sono in decimali come nel foglio originale (7,50 = sette ore e mezza). Il foglio
*Timesheet Mensile* si può anche **reimportare** (vedi sotto).

**Maschera e import da Excel** (dal 12/12/2026). Per scrivere in Excel i dati di più mesi e
riportarli in Copilota tutti insieme.

![Scarica maschera: da che mese a che mese](img/86-timesheet-maschera.png)

![La maschera: in giallo le celle da compilare (anche ferie e permessi), in grigio i giorni bloccati, in rosso i giorni dove ore e ferie/permessi insieme passano le ore da contratto (qui l'1, il 4, il 7 e il 10; l'11, permesso di 2 ore e 6 lavorate, va bene)](img/93-maschera-celle.png)

1. **Scarica maschera**: si sceglie **dal mese** e **al mese** (al massimo 36 mesi, fino al mese in
   corso) e **Scarica la maschera**. Il file ha:
   - un foglio per mese (nome *AAAA-MM*), con le righe del *Timesheet Mensile*: **PRES**, un
     progetto per riga, **ASS-01** ferie e permessi, **ASS-02** malattia, **ASS-03** infortunio, più tre righe vuote per
     aggiungere un progetto. È **già compilato** con i dati di oggi. La riga 2 dice come verrà
     importato il mese. Come nella griglia di Copilota:
     - **C6** = ore giornaliere da contratto; la riga **PRES** è una formula (C6 meno le assenze del
       giorno) e non si importa. Con una **ripartizione part-time** (dal 14/12/2026) i giorni non
       sono tutti uguali: C6 la scrive (es. «5+5+6+7+7») e la **riga 3**, sopra ogni giorno, ha le ore
       da contratto di quel giorno; PRES, convalida e celle rosse usano la riga 3 al posto di C6.
       All'import la riga 3 non si legge;
     - **in giallo** le sole celle da compilare; **in grigio, bloccate**, sabati, domeniche,
       festivi, giorni fuori dal rapporto di lavoro, giorni futuri dei mesi di Copilota e quello che
       in quel mese non si importa. Nei mesi di Copilota anche la riga **ASS-01 ferie e permessi** è
       gialla, pure nei giorni futuri del mese (le ferie si programmano); dal 12/12/2026 sera lo sono
       anche **ASS-02 malattia** e **ASS-03 infortunio**, che accettano solo **0 o C6** (la giornata
       intera; con la ripartizione part-time 0 o la riga 3 del giorno; le celle in rosso segnalano malattia o infortunio insieme ad altro nello stesso giorno). Il
       foglio è **protetto senza password** (*Revisione → Rimuovi protezione* se serve);
     - una **convalida** di Excel («Valore non accettato») ferma chi scrive in un giorno più ore di
       C6 (o della riga 3) sommando progetti e assenze, oppure ore sui progetti e ferie/permessi nello stesso giorno.
       Incollando, Excel non la applica: all'import Copilota ricontrolla comunque, e le celle di un
       giorno con ore e ferie insieme diventano **rosse** anche incollate (formattazione condizionale);
   - **Tariffe**: i periodi di tariffa del dipendente, uno per riga (codice progetto, dal mese, al
     mese, €/h);
   - **Progetti**: i codici validi, con l'indicazione di quelli assegnati;
   - **Istruzioni**.
2. In Excel si scrivono le ore (8, 7,5 oppure 7:30). **Cella vuota = il dato resta com'è; 0 = lo
   toglie.** Si importa solo quello che è scritto.
3. **Importa da Excel** e si sceglie il file (la maschera, oppure l'Excel di *Scarica Excel*).
   Copilota mostra l'**anteprima** mese per mese, senza salvare nulla: ore dei progetti con le fasce
   che creerà, ferie e permessi che diventano assenze approvate, righe dei mesi a mano, tariffe. Una riga PRES diversa da quella di Copilota dà solo un
   avviso: le ore da contratto non si importano. **Conferma import** salva
   tutto insieme; con anche un solo errore non si salva nulla.

![Anteprima dell'import](img/87-timesheet-import-anteprima.png)

Come si importa ogni mese:
- **Mesi gestiti da Copilota** (il dipendente ha ore registrate, o il mese viene dopo la prima ora
  mai registrata in Copilota), etichetta **Ore in calendario**: le ore dei progetti **diventano ore
  in calendario**. Copilota crea le fasce **dalle 08:00** (08:00–12:00, poi dalle 13:00) attorno
  alle ore degli altri progetti, che restano dove sono; cambiare le ore di un progetto in un giorno
  sostituisce le fasce di quel progetto in quel giorno. Valgono **tutte le regole** del calendario:
  progetto assegnato e aperto, niente sabato, domenica, festivi, ferie, malattia o infortunio, niente giorni
  futuri, ore massime del progetto, **massimo del giorno** (i progetti insieme non superano la riga
  PRES: ore da contratto meno le assenze approvate). Dal 12/12/2026 sera la riga **ASS-01 ferie e
  permessi** si importa come nella griglia (ore da contratto = ferie, meno = permesso, 0 = niente) e
  diventa **assenze approvate**, con la nota «Scritta da HR con l'import Excel del timesheet». Un giorno
  di **ferie** non prende ore lavorate e un **permesso** più le ore non passa le ore da contratto: nel
  file è un errore sulla cella scritta (ferie in un giorno lavorato, ore in un giorno di ferie, permesso
  troppo lungo). Dal 12/12/2026 sera si importano anche **ASS-02 malattia** e **ASS-03 infortunio**:
  ore da contratto = giornata di malattia o infortunio, 0 = niente; un valore a metà o un giorno con
  altro scritto sono un errore sulla cella. Se nel file ci sono malattia o infortunio nuovi o cambiati,
  **Conferma import** apre la stessa finestra **Convalida di HR** della griglia (periodi, protocollo
  facoltativo, password di chi importa). La tariffa si cambia nel foglio *Tariffe*.

![Anteprima con un infortunio da convalidare: alla conferma Copilota chiede la password](img/106-timesheet-import-infortunio.png)
- **Mesi di prima di Copilota**: diventano **inseriti a mano** (etichetta *Diventa «inserito a
  mano»*), come con *Inserisci questo mese a mano*; un mese già inserito a mano si corregge cella per
  cella. Un progetto che in Copilota non c'è si scrive in una riga vuota con **codice e nome**. La
  tariffa scritta sulla riga si importa per questi progetti e per le assenze; per i progetti di
  Copilota si cambia nel foglio *Tariffe*.
- **Foglio Tariffe**: per i progetti scritti nel foglio i periodi diventano quelli del foglio; i
  progetti che non compaiono restano come sono.
- **Mesi chiusi**: non si toccano; l'anteprima dice quante differenze sono rimaste fuori.

Gli errori indicano **foglio e cella** (es. *Foglio 2026-12, cella D8*), da correggere in Excel prima
di scegliere di nuovo il file. Sotto gli errori l'anteprima ridisegna il **foglio come è stato letto**,
con le lettere delle colonne e i numeri di riga di Excel: **in rosso** le celle da correggere, **in
giallo** quelle di un giorno che in Copilota è già fuori regola, per esempio ferie e ore insieme (solo
un avviso: l'import non le cambia e non si ferma). Passando il mouse su una cella si legge il motivo.

![Anteprima con errori: in rosso ore in un giorno di ferie, ferie in un giorno lavorato e un permesso in un giorno già pieno; non si salva nulla](img/88-timesheet-import-errori.png)

![Ferie e permessi dal file: diventano assenze approvate; in giallo un giorno già così in Copilota](img/99-timesheet-import-ferie.png)

Conviene **scaricare una maschera nuova prima di ogni giro di modifiche**: un file vecchio riporta i
valori di quando è stato scaricato e, reimportato, li rimetterebbe (l'anteprima mostra sempre prima
e dopo).

### Progetti

![Progetti](img/07-progetti.png)

L'elenco ha la ricerca a caratteri, il filtro di stato e la colonna **Dipendenti** (quanti
sono assegnati; "nessuno" in rosso = nessuno può registrare ore). **+ Nuovo progetto** e il
clic su una riga aprono la **pagina del progetto**, con tutto nella stessa pagina: a
sinistra dati, dipendenti assegnati e note interne, a destra avanzamento e documentazione.
Un progetto nuovo mostra solo i dati: il resto compare dopo **Crea progetto**.

Dall'11/12/2026:
- nell'elenco, **Ore del mese** e **Andamento**: la barra è l'avanzamento dichiarato, la tacca il
  tempo passato fra inizio e fine. Rossa quando il tempo supera il lavoro di oltre 10 punti
  (progetto indietro); ordinando per Andamento vengono prima i più indietro;

![Progetti con l'andamento](img/70-progetti-andamento.png)

- il pulsante **Cronoprogramma** mostra i progetti nel tempo: una barra dall'inizio alla fine,
  la parte scura fino al punto raggiunto dall'avanzamento, la linea rossa di oggi, il bordo rosso
  per i progetti indietro. Si vedono 12 mesi (frecce per spostarsi di 3) o **Tutto il periodo**;

![Cronoprogramma](img/73-cronoprogramma.png)

- la **pagina del progetto** si apre con una fascia di indicatori: ore registrate (e quota del
  preventivo), manodopera lorda, costo totale con le note spese, dipendenti, avanzamento con il
  tempo passato, giorni alla fine. Dal 12/12/2026 sera funziona come la scheda del dipendente: in
  alto **Modifica dati** apre il modulo dei dati **da solo** (senza il resto della pagina), con anche
  il **preventivo**; **Salva modifiche** o **Annulla** riportano alla pagina, e anche il tasto
  Indietro del browser. Accanto c'è **Chiudi progetto**. I dati salvati sono un **riepilogo in
  fondo alla pagina** (in testa resta la riga con cliente e date).

![Indicatori del progetto](img/69-indicatori-progetto.png)

- dal 14/12/2026, subito sotto gli indicatori, **Totale per anno** (solo HR): una riga per ogni
  dipendente con ore sul progetto e una colonna per anno, **sempre tutti in fila dal 2020 a oggi**
  (gli anni senza ore segnano 0, nessun selettore). In ogni cella il **costo** sopra e le **ore**
  sotto; in fondo il totale del progetto, il costo medio orario e i dipendenti con ore. Accanto, i
  pulsanti **PDF metriche dei dipendenti** ed **Excel con formule** (vedi «Metriche dei dipendenti»);
  il menu **Mese per mese del PDF** sceglie l'anno della pagina mese per mese. Dopo un **Salva le ore**
  o un cambio di tariffe nel timesheet del progetto i numeri si aggiornano da soli;

![Totale per anno in cima alla pagina del progetto](img/116-progetto-totale-per-anno.png)

- in fondo alla pagina del progetto, a tutta larghezza, **Presenze del progetto**: la griglia delle
  persone assegnate con l'orario generale e i giorni da convalidare (vedi «Presenze partendo dal
  progetto»). Il pulsante **Presenze** in alto ci porta.
- dal 12/12/2026, sotto le presenze, **Timesheet e costi del progetto**: ore e costi di ogni
  dipendente sul progetto giorno per giorno, da scrivere anche qui (vedi «Timesheet e costi del
  progetto»). Il pulsante **Timesheet** in alto ci porta.

![Pagina del progetto per HR: in alto «Modifica dati» e «Chiudi progetto»](img/26-progetto-hr.png)

**Dati del progetto** (alla creazione e con **Modifica dati**): codice (unico), nome, cliente, date,
colore nel calendario e **ore massime al giorno** per dipendente (vuoto = nessun limite), e il
**preventivo**: euro lordi della manodopera (es. 12.500,00) e ore preventivate (es. 400 o 120,5);
vuoti = non impostati. Il limite di ore compare nella tabella dei progetti, nel
calendario (con un dipendente filtrato le caselle mostrano "ore/massimo", la legenda
"max …/giorno") e nell'editor della giornata; oltre il limite le ore non si salvano, né da
interfaccia né da import. **Chiudi progetto** (in alto, chiede conferma) lo toglie dai progetti
selezionabili per nuove ore; quelle già registrate restano. Per riaprirlo: **Modifica dati** e
stato *Attivo*.

![Modifica dati: il modulo da solo, con il preventivo](img/102-progetto-modifica-dati.png)

![Riepilogo dei dati in fondo alla pagina del progetto](img/103-progetto-riepilogo.png)

Il **colore nel calendario** si sceglie da un menu con i colori del marchio, ognuno col suo
nome. **Automatico** lascia scegliere a Copilota (sempre lo stesso colore per quel
progetto); **Altro colore…** serve solo per un codice colore particolare.

![Menu dei colori del progetto](img/21-menu-colori.png)

Nei dati ci sono anche la **descrizione** e la **commessa SkyTower** (es. 101-003): serve
per inviare la documentazione all'archivio della suite; con il collegamento attivo il campo
suggerisce le commesse di SkyTower.

**Dipendenti assegnati**: **solo chi è assegnato può registrare ore sul progetto**, dal
calendario, dall'import Excel e anche quando le inserisce HR. I dipendenti si aggiungono
**uno alla volta**: si scrivono alcune lettere del nome, della matricola o del codice
fiscale, si sceglie dall'elenco e si preme **Assegna**. Sotto ogni nome compaiono matricola
e codice fiscale: con due omonimi è il codice fiscale che li distingue.

![Assegnare un dipendente con la ricerca](img/27-assegna-dipendente.png)

Accanto a ogni assegnato ci sono le ore che ha già registrato sul progetto. **Togli** lo
toglie: le ore fatte restano (e restano correggibili nella loro giornata), ma non se ne
possono aggiungere altre. Con l'aggiornamento del 24/11/2026 chi aveva già ore su un
progetto ne è diventato assegnato automaticamente.

**Avanzamento e documentazione** (solo HR): titolo, giorno, percentuale di avanzamento, nota
e file (foto, verbale, rapportino…). Ogni percentuale diventa un punto del grafico
**Avanzamento**. L'elenco ha il filtro a caratteri; ogni documento si può **commentare**,
segnare **da vedere** (per ricordarsi di riguardarlo), **eliminare** e, se in Impostazioni
c'è il collegamento e il progetto ha la commessa, **inviare a SkyTower** (solo i documenti
con un file, una volta sola; poi compare il link al documento in SkyTower).

**Note interne**: appunti di HR sul progetto, che i dipendenti non vedono.

#### Nominare un caposquadra

Nella scheda del progetto, riquadro **Dipendenti assegnati**, ogni riga ha la spunta
**Caposquadra**. Chi ce l'ha può inserire le ore di tutti i dipendenti assegnati a quel
progetto, solo su quel progetto, per oggi e i sette giorni precedenti (pagina *La mia
squadra*). Le ore inserite così si riconoscono dall'origine "caposquadra" e HR può sempre
correggerle. Togliendo la spunta, torna un dipendente come gli altri.

![Nomina del caposquadra](img/58-nomina-caposquadra.png)

#### Costo della manodopera di un progetto

Dal 26/11/2026 la scheda di ogni progetto ha il riquadro **Costo della manodopera**, visibile
solo agli amministratori:

- **costo lordo e netto** delle ore registrate sul progetto (ore di ogni dipendente per la sua
  paga oraria di quel mese, scritta nella scheda del dipendente);
- **preventivo**: euro lordi e ore preventivate si scrivono nei **dati del progetto** (alla creazione
  o con **Modifica dati** in alto; fino al 12/12/2026 si scrivevano qui). Il riquadro li mostra e
  due barre dicono quanto è stato consumato: verdi fino all'80%, gialle fino al 100%, rosse
  quando si sfora;
- il dettaglio **per dipendente** e **per mese**.

![Costo della manodopera](img/54-costo-manodopera.png)

Da sapere:
- chi ha ore sul progetto in mesi **senza paga** in anagrafica conta nelle ore e non negli
  euro: il riquadro avvisa che il totale è parziale;
- dal 30/11/2026 ogni ora costa la paga del **suo mese** (paga per periodo): prima si usava la
  paga di oggi anche per i mesi passati. Nel dettaglio per dipendente, la colonna del costo
  orario dice **varia nel periodo** quando le sue ore cadono in periodi con paghe diverse;
- i dipendenti non vedono né questo riquadro né il preventivo.

#### Timesheet e costi del progetto (dal 12/12/2026, solo HR)

In fondo alla pagina del progetto, sotto le presenze, c'è il **timesheet del progetto**: è il
timesheet dei dipendenti (scheda del dipendente → *Timesheet e pagamenti*) letto per progetto, con
le stesse operazioni. Il pulsante **Timesheet** in alto ci porta.

- **una riga per dipendente**: gli assegnati e chi ha ore sul progetto nel mese. I numeri sono
  proprio quelli del timesheet di ognuno (ore, tariffa, importo), mesi inseriti a mano compresi:
  costo del progetto e pagamenti dei dipendenti tornano sempre;
- **indicatori**: ore e costo del mese, dipendenti con ore, costo medio orario, costo e ore fino a
  oggi e quanta parte del **preventivo** è già usata;
- **le ore si scrivono nella griglia** (nei mesi gestiti da Copilota, aperti e già cominciati):
  8, 7,5 o 7:30, anche incollando un blocco copiato da Excel. Ogni dipendente arriva al massimo
  alle sue ore da contratto del giorno meno ferie, permessi, malattia e ore sugli altri progetti, e
  non oltre le **ore massime al giorno** del progetto: un valore oltre si ferma al massimo, con un
  avviso giallo. Festivi, sabati, domeniche, giorni futuri e giorni fuori dal rapporto o dal periodo
  del progetto sono grigi (passando il mouse si legge il motivo), come i giorni di **ferie** del
  dipendente (un giorno di ferie non prende ore lavorate); con un **permesso** si scrive fino alle ore
  da contratto meno il permesso. Un giorno già fuori regola ha la cella in rosso. Mentre si scrive si
  aggiornano ore
  del giorno, **costo del giorno**, progressivo e indicatori;
- **Salva le ore** mette le ore nel calendario di ogni dipendente dalle 08:00, con le regole di
  Copilota (come la griglia del dipendente): se una cella non va **non si salva nulla** e le celle
  sbagliate diventano rosse. Un dipendente con il mese inserito a mano si corregge dal suo timesheet;
- sotto: **costi del mese giorno per giorno** (dal 14/12/2026 con la colonna **% sul mese**: quanto
  pesa ogni dipendente sul costo del mese, il totale fa 100,0%; nell'Excel è la colonna **% sul costo
  del mese**, con la formula), il **peso di ogni dipendente** sul costo del mese e
  l'**andamento** dei 12 mesi (clic su un mese per aprirlo). Il **riepilogo per anno** del progetto dal
  14/12/2026 è la sezione **Totale per anno** in cima alla pagina, con gli anni sempre tutti in fila
  (qui sotto resta il collegamento «vai al totale per anno»); il selettore degli anni resta solo nel
  timesheet del dipendente;
- **Tariffe dei dipendenti su questo progetto**: una riga per periodo (dipendente, dal mese, al
  mese, €/ora). Sono le stesse tariffe della scheda del dipendente: cambiate qui si vedono lì, e
  viceversa. Senza tariffa vale il costo orario lordo del mese del dipendente (in corsivo);
- **Scarica Excel**: quattro fogli con le **formule vive** (timesheet del progetto con costo del
  giorno e progressivo, riepilogo sintetico col preventivo, andamento mensile, riepilogo annuale).
  Cambiando ore o tariffe nel file si ricalcola tutto.

![Timesheet del progetto: ore dei dipendenti, costo del giorno e progressivo](img/95-timesheet-progetto.png)

![Andamento del progetto e tariffe dei dipendenti](img/96-timesheet-progetto-andamento.png)

#### Metriche dei dipendenti: PDF ed Excel (dal 14/12/2026, solo HR)

Un PDF da stampare con le metriche di ogni dipendente, **una tabella per pagina**, e lo stesso in
Excel con le formule. Si scarica da due posti:

- dalla **pagina del progetto**, sezione **Totale per anno** in alto: i dipendenti con ore su quel
  progetto, con le righe del progetto in evidenza (ore, costo, quota del costo del progetto). Prima dei
  dipendenti c'è la pagina del totale per anno del progetto; la pagina mese per mese è dell'anno scelto
  nel menu accanto ai pulsanti;
- dalla pagina **Esporta**, riquadro **Metriche dei dipendenti**: gli stessi dipendenti della stampa
  riassuntiva con gli stessi filtri (dipendenti scelti, chi ha lavorato sui progetti scelti, oppure
  tutti quelli con ore o assenze nel periodo), con **tutti i loro progetti**; la pagina mese per mese
  è del periodo scelto, al massimo 12 mesi.

Nel PDF, dopo l'indice (ogni dipendente con ore, importo e pagina), **quattro pagine per dipendente**,
ognuna con una sola tabella:

1. **Totale per anno**, anni in fila dal 2020 (quelli senza dati a 0): compenso su progetti, assenze
   retribuite, totale pagamento, progressivo, ore su progetti, costo medio orario;
2. **Ore e costo per progetto, anno per anno**: per ogni progetto costo e ore di ogni anno (dalla pagina
   del progetto, quel progetto è in grassetto);
3. **Mese per mese**: costo per progetto, assenze, totale pagamento, progressivo, ore da contratto, ore
   su progetti e quadratura (in rosso se negativa);
4. **Presenze e assenze, anno per anno**: ore da contratto, ore su progetti, quadratura, **copertura del
   contratto** (ore su progetti ÷ ore da contratto), ferie e permessi, malattia, infortunio.

In testa a ogni pagina ci sono gli indicatori principali; in fondo «Pagina X di N».

![Una pagina del PDF delle metriche: il totale per anno di un dipendente sul progetto](img/118-pdf-metriche-totale-per-anno.png)

L'**Excel** ha l'indice con il collegamento a ogni foglio, dalla pagina del progetto il foglio
**Totale per anno** e **un foglio per dipendente** con le quattro tabelle una sotto l'altra (in stampa
una per pagina, A4 orizzontale). Le formule le tengono insieme: cambiando costo o ore di un progetto
nella seconda tabella si rifanno il totale per anno, presenze e assenze, il foglio del progetto e
l'indice.

#### Stampa del progetto

Dal 11/12/2026 la scheda del progetto ha il pulsante **Stampa progetto** (solo amministratori).
Apre la **scheda da stampare**, in verticale su fogli A4, con tutto quello che Copilota sa del
progetto:

- **dati del progetto**: codice, cliente, stato, commessa SkyTower, date di inizio e fine, ore
  massime al giorno, avanzamento dichiarato, periodo delle ore registrate e descrizione;
- **riepilogo dei costi**: ore lavorate, manodopera lorda e netta (con la percentuale del
  preventivo), note spese e **costo totale** (manodopera lorda + note spese approvate o
  rimborsate; quelle in attesa sono indicate a parte e non contate);
- i **dipendenti assegnati**, la manodopera **per dipendente** e **per mese**, l'elenco delle
  **note spese** (le rifiutate barrate);
- in fondo la **documentazione** e le **note** del progetto: due spunte in alto le tolgono dalla
  stampa quando non servono.

**Stampa / PDF** apre la finestra di stampa: per il PDF scegliete «Salva come PDF». In testa al
foglio ci sono il logo, la data e chi l'ha stampata.

![Stampa del progetto](img/68-stampa-progetto.png)

### Assenze

Il clic su una richiesta (o **+ Nuova assenza**) apre la **pagina dell'assenza**: a sinistra
i dati con i pulsanti, a destra le altre assenze dello stesso dipendente, per decidere
vedendo il resto dell'anno. La ricerca dell'elenco trova anche matricola e codice fiscale.

![Pagina dell'assenza](img/30-assenza-pagina.png)

- Scheda **Da approvare**: clic sulla richiesta → **Approva** o **Rifiuta** (il motivo va
  scritto nelle note HR). Si possono anche cambiare le date prima di approvare. Dall'11/12/2026
  **Approva** e **Rifiuta** sono anche sulla riga, senza aprirla; le
  colonne vuote (note, allegato, note HR) non si vedono.
- Non si approvano ferie, malattia o infortunio su giorni che hanno già ore registrate: prima vanno
  tolte o spostate (Copilota indica quali giorni). Un **permesso** invece si approva anche in un
  giorno con ore, se ore e permesso insieme non passano le ore da contratto del giorno. Dal
  12/12/2026 sera questi controlli valgono già quando la richiesta viene **inserita** (per ferie e
  permessi; malattia e infortunio, che non si scelgono, solo all'approvazione), come nella griglia del timesheet.
- **+ Nuova assenza** registra un'assenza per un dipendente, anche già approvata (es.
  malattia o infortunio comunicati per telefono). Il dipendente si sceglie scrivendo nome, matricola o
  codice fiscale.
- **Malattia e infortunio chiedono la tua password** (dal 14/12/2026, come già nella griglia del
  timesheet e alla chiusura del mese). Si apre la finestra **Convalida di HR** quando:
  - registri una malattia o un infortunio con **Registra come già approvata**;
  - **approvi** la richiesta di un dipendente, dalla sua pagina o con **Approva** nell'elenco
    «Da approvare» e nella Dashboard;
  - **modifichi**, **rifiuti** o **elimini** una malattia o un infortunio già approvati.

  Scrivi la password con cui sei entrato in Copilota e premi **Convalida e salva**: nel **Registro
  attività** resta chi ha convalidato e cosa (la password non viene mai scritta). Con la password
  sbagliata non si salva niente e la finestra resta aperta; **Annulla** lascia tutto com'era. Gli altri
  controlli (mese chiuso, sovrapposizioni, ore nel periodo) arrivano prima della finestra. **Non** chiedono
  la password: ferie e permessi, le richieste ancora in attesa (anche se le corregge HR) e il rifiuto di
  una richiesta in attesa.

![Malattia registrata già approvata: Copilota chiede la password di chi la registra](img/109-assenze-convalida-password.png)

![Approva un infortunio dall'elenco «Da approvare»: serve la password di chi approva](img/110-approva-infortunio-password.png)

- Gli **allegati** si vedono con la graffetta nell'elenco e si aprono dalla pagina
  dell'assenza. HR può allegarne o sostituirne uno anche a una richiesta già decisa; il
  dipendente lo apre dalla sua richiesta.

#### Saldo ferie e permessi

Dal 26/11/2026 la pagina **Assenze** mostra quante ferie e quanti permessi restano.

**Per HR.** In cima alla pagina c'è il riquadro *Saldi ferie e permessi* (si apre con un clic).
Per ogni dipendente il pulsante **Quota** apre il modulo con i numeri del suo contratto:

- giorni di ferie e ore di permesso che maturano in un anno;
- **Conta dal**: la data da cui Copilota comincia a contare (di solito il 1° gennaio);
- ferie e permessi **residui a quella data**, riportati da come si contava prima.

![Quota di ferie e permessi](img/50-quota-ferie.png)

Finché la quota non è scritta, per quel dipendente c'è *quota non impostata* e nessun saldo:
Copilota non inventa i numeri del contratto.

![Saldi visti da HR](img/51-saldi-hr.png)

**Per il dipendente.** Due tessere con ferie (giorni) e permessi (ore) residui e il conto che
porta a quel numero. Se ha ferie già approvate per il futuro o richieste in attesa, compare
anche *Ancora da chiedere*.

![Il mio saldo](img/52-mio-saldo.png)

Come si calcola:
- ogni mese matura **un dodicesimo** della quota annua; un mese conta se il dipendente è in
  forza per **almeno 15 giorni** di quel mese (il mese in corso matura dal giorno 15);
- **goduto**: le assenze *approvate* fino a oggi. Le ferie si contano in giorni lavorativi
  (sabati, domeniche e festività non contano), i permessi in ore;
- **residuo** = residuo di partenza + maturato − goduto. Può andare sotto zero (in rosso).

Il saldo non si scrive a mano: si aggiorna da solo quando una richiesta viene approvata,
rifiutata o corretta.

### Note spese (HR)

La voce **Note spese** del menu mostra le spese anticipate dai dipendenti. In alto tre
riquadri con i totali: *Da decidere*, *Da rimborsare*, *Rimborsate*; un clic su un riquadro
filtra l'elenco.

![Note spese viste da HR](img/62-note-spese-hr.png)

Per ogni nota: lo scontrino si apre con un clic sul nome del file, poi
- **Approva** oppure **Rifiuta** (chiede il motivo, che il dipendente leggerà);
- quando la spesa è stata pagata, **Segna rimborsata**: da lì la nota non si modifica più e
  resta agli atti.

HR può anche inserire una nota a nome di un dipendente con **+ Nuova nota spese**, anche
senza scontrino.

### Festività

![Festività](img/09-festivita.png)

Su un Copilota appena installato le festività nazionali dell'anno in corso e del successivo
ci sono già. Per gli anni dopo si caricano con un clic (**Carica festività nazionali**).
Quelle **del paese** (il santo patrono) e le **chiusure aziendali** si aggiungono a mano,
scegliendo il tipo. Un giorno festivo non conta come giorno lavorativo.

### Guida amministratori (solo amministratori)

Dal 10/12/2026 la voce **Guida amministratori** del menu apre la guida passo passo, con le immagini:
primo accesso, preparazione di Copilota, lavoro di ogni giorno, fine mese, regole di sicurezza e giro
di prova per il collaudo. A sinistra c'è l'indice dei capitoli, che resta fermo mentre si scorre (sul
telefono sta sopra il testo): un clic su un capitolo porta lì, un clic su un'immagine la apre a
grandezza piena. Ci si arriva anche da **Aiuto** («Da dove comincio?»). La voce e la pagina le vedono
solo gli amministratori; un dipendente che scrive l'indirizzo a mano torna alla Dashboard. È la stessa
guida del file [amministratori.md](amministratori.md).

![Guida per gli amministratori](img/67-guida-amministratori.png)

### Impostazioni (solo amministratori)

Qui si registra il **collegamento a SkyTower**, l'archivio documentale della suite:
indirizzo dell'API (sul server di solito `http://127.0.0.1:8100`), token di servizio della
suite (file `shared\suite\.token` sul server) ed eventualmente l'email dell'utente SkyTower
che risulterà autore dei documenti. **Prova collegamento** controlla che SkyTower risponda.

I documenti restano comunque in Copilota. Con il collegamento attivo, nella documentazione
dei progetti che hanno una commessa SkyTower compare il pulsante **Invia a SkyTower**; senza
collegamento il pulsante non c'è. Il token, una volta salvato, non si rilegge più.

Sulla **versione online** (Vercel) il collegamento funziona solo se SkyTower è raggiungibile da
internet: `http://127.0.0.1:8100` lì non esiste. Finché SkyTower resta sul server dell'ufficio, il
riquadro si lascia vuoto.

![Impostazioni: collegamento a SkyTower](img/23-impostazioni.png)

#### Dati del programma (solo il proprietario)

Il proprietario di Copilota vede in Impostazioni anche il riquadro **Dati del programma**.
Gli altri amministratori non lo vedono. I proprietari possono essere più d'uno (dal 30/11/2026): hanno gli stessi poteri e ognuno riceve i
codici alla sua email. Chi è proprietario lo decide il file di configurazione del server, non
l'interfaccia.

- **Carica dati di esempio** riempie Copilota con 5 dipendenti, 3 progetti, le ore dal
  primo giorno del mese scorso a ieri e qualche assenza, per vedere come si visualizzano
  i dati. Funziona solo con Copilota vuoto.
- **Cancella tutti i dati** riporta Copilota come appena installato. Si fa in due passi:
  1. **Invia il codice per email**: arrivano 6 cifre all'indirizzo del proprietario,
     valide 10 minuti;
  2. si scrivono il codice e la parola **CANCELLA**, poi **Cancella tutti i dati**.

  Restano il tuo account con la sua password, il collegamento a SkyTower e le festività
  nazionali. Va via tutto il resto, compresi gli altri account e i file caricati. Non si
  può annullare. A cose fatte arriva un'email di avviso.

![Dati del programma: codice inviato per email](img/42-dati-programma-codice.png)

![Dati del programma: dati di esempio caricati](img/43-dati-programma-esempio.png)

Sul sito pubblico (Vercel) gli account dei dipendenti di esempio nascono **spenti**: la loro
password provvisoria è scritta nella documentazione, quindi chiunque avrebbe potuto usarla. Per
provarne uno, aprire la scheda del dipendente e dargli una password nuova. Sul PC e nella
suite restano accesi come prima.

Nello stesso riquadro:

- **Amministratori**: solo il proprietario rende amministratore un account o gli toglie il
  ruolo. Chi cambia ruolo viene scollegato e rientra con i nuovi poteri.
- **Copia di sicurezza**: Copilota ne fa una da solo ogni giorno e le tiene 30 giorni; con
  **Fai una copia adesso** se ne fa una subito. Prima di "Cancella tutti i dati" ne parte
  sempre una.
- **Sulla versione online** (Vercel) queste copie non ci sono e il pulsante non compare: le fa il
  servizio che ospita il database, che permette di tornare a un momento precedente solo per
  poche ore. Quindi lì **"Cancella tutti i dati" non ha una copia di riserva**: va usato solo
  prima di inserire i dati veri (per esempio a fine collaudo).

![Amministratori e copia di sicurezza](img/46-amministratori-copia.png)

#### Avvisi via email

Dal 26/11/2026 Copilota scrive da solo quando c'è qualcosa da fare. In **Impostazioni → Avvisi
via email** si sceglie a chi arrivano gli avvisi per l'ufficio personale (più indirizzi
separati da virgola; se il campo è vuoto arrivano al proprietario) e quali avvisi mandare:

| Avviso | A chi | Quando |
|---|---|---|
| Nuova richiesta di assenza | ufficio personale | appena un dipendente chiede ferie o permessi o comunica una malattia |
| Esito della richiesta | dipendente | quando la richiesta viene approvata o rifiutata, con la nota di HR |
| Giorni senza ore | dipendente, più riepilogo a HR | una volta alla settimana, sui giorni lavorativi scoperti delle ultime due settimane |
| Attestati in scadenza | dipendente e HR | 30 giorni prima, 7 giorni prima e il giorno della scadenza |
| Progetto chiuso | ufficio personale e dipendenti assegnati | subito, quando HR mette un progetto su **Chiuso** |

![Avvisi via email](img/47-avvisi-email.png)

**Progetto chiuso** (dal 26/11/2026). Quando nella scheda di un progetto si sceglie lo stato
*Chiuso* e si salva, partono due email diverse:

- all'**ufficio personale** il riepilogo: ore registrate e costo lordo della manodopera, con
  la percentuale sul preventivo se è stato inserito, periodo lavorato, numero di assegnati e
  quello che è rimasto in attesa su quel progetto (timbrature da confermare, note spese da
  approvare). Se qualcuno ha ore ma non il costo orario in anagrafica, l'email lo dice;
- ai **dipendenti assegnati** solo l'avviso che il progetto è chiuso e che non si possono più
  timbrare né registrare ore. Ore e costi a loro non arrivano.

Se un progetto viene riaperto e poi richiuso, le email partono di nuovo. Salvare altre
modifiche su un progetto già chiuso non manda niente.

Da sapere:
- le email ai dipendenti partono solo per chi ha un **indirizzo in anagrafica** (scheda del dipendente);
- **Invia email di prova** controlla subito che la posta funzioni;
- se in alto c'è scritto *Posta non configurata*, le scelte si salvano ma nessuna email parte:
  la posta si imposta sul server (variabili `LOGBOOK_SMTP_*`);
- gli indirizzi dei dati di esempio (`@esempio.it`) non ricevono mai nulla.

### Registro attività (solo amministratori)

Nel menu a sinistra, **Registro attività** elenca dal più recente chi ha fatto cosa: accessi
riusciti e falliti, blocchi per troppi tentativi, ore salvate, dipendenti modificati, dati
esportati, ruoli dati o tolti. Per ogni riga ci sono data e ora, utente, esito e indirizzo
del PC. Si può cercare per utente o azione e filtrare per esito e periodo. Le righe non si
possono modificare e restano 400 giorni.

![Registro attività](img/45-registro-attivita.png)

### Riepiloghi: calendario, per dipendente, per progetto (solo HR)

Dal menu **Riepiloghi**. Si sceglie il periodo (da una data a un'altra, oppure una scorciatoia),
i dipendenti e i progetti (nessuna spunta = tutti), e Copilota mostra quattro viste:

- **Calendario**: una riga per dipendente (o per dipendente e i suoi progetti), una colonna per
  ogni giorno da lunedì a venerdì, con le ore del giorno. Le assenze approvate hanno la sigla e il
  colore: **FE** ferie, **MA** malattia, giallo per il permesso (con le ore lavorate); i festivi
  sono in grigio. In fondo il totale di ogni giorno.
- **Per dipendente**: ore del periodo, ore contrattuali attese, giorni di ferie e malattia, ore di
  permesso, costi.
- **Per progetto**: ore e costi di ogni progetto, con preventivo e percentuale di ore usate.
- **Dipendenti × progetti**: l'incrocio, con i totali di riga e di colonna.

![Riepiloghi a schermo](img/64-riepiloghi.png)

**Mostra le scelte** apre il pannello per adattare i riepiloghi:

- **Viste**: quali delle quattro vedere (e mettere nell'Excel e in stampa).
- **Colonne**: assenze e ore attese, reparto/mansione/cliente, costo lordo e preventivo, costo
  netto, note delle fasce, **dati del progetto** (nella vista per progetto: cliente, inizio,
  fine, stato e commessa SkyTower; accesa di partenza, anche nell'Excel e in stampa);
  **Colonne di tempo**: solo il totale, oppure una colonna per
  settimana o per mese.
- **Raggruppa e ordina**: dipendenti per reparto o mansione, progetti per cliente o stato, con i
  subtotali di ogni gruppo; ordine per nome o per ore. **Dettaglio** mette sotto ogni dipendente
  i suoi progetti e sotto ogni progetto i suoi dipendenti.
- **Modelli salvati**: scrivete un nome e **Salva modello** per ritrovare le stesse scelte la
  volta dopo (con la spunta, anche i dipendenti e i progetti scelti). Un modello con lo stesso
  nome viene sovrascritto. I modelli sono comuni a tutti gli amministratori.

![Le scelte dei riepiloghi](img/65-riepiloghi-scelte.png)

**Stampa / PDF** stampa le viste scelte, una per pagina, in orizzontale (per il PDF scegliete
«Salva come PDF» come stampante). **Scarica Excel** dà un file con le stesse viste.

#### Modificare l'Excel e ricaricarlo

L'Excel dei Riepiloghi si **modifica e si ricarica in Copilota**. Tutto passa dal foglio **Dati**:
una riga per ogni fascia oraria del periodo, con la colonna **ID Copilota** (il numero della
fascia in Copilota) e la colonna **Elimina**. Le altre viste del file (Calendario, Per
dipendente…) sono formule su Dati: cambiando un orario in Dati si aggiornano da sole.

- **Correggere**: cambiate data, orari, matricola, codice progetto o note sulla riga. Non
  toccate l'ID.
- **Aggiungere**: scrivete una riga nuova in fondo **senza ID** (le formule sono già pronte;
  matricola e codice progetto hanno il menu a tendina).
- **Cancellare**: scrivete **X** nella colonna Elimina. Togliere la riga dal foglio non basta: viene
  solo ignorata.
- Potete aggiungere fogli, colonne e formule vostre: Copilota rilegge solo le sue colonne di Dati.

Poi **Importa → scegliete il file**. L'anteprima dice cosa succede a ogni riga: **nuova**,
**modificata** (con com'era prima), **da cancellare**, **invariata** (nascoste di serie). Le
regole sono quelle di sempre e con anche un solo errore non si salva nulla. Se nel frattempo
qualcuno ha cambiato in Copilota una fascia che anche voi avete modificato nel file, quella riga
è segnalata e non viene sovrascritta: riscaricate il file e rifate la modifica. **Conferma** salva
tutto insieme.

![Anteprima di un Excel dei Riepiloghi ricaricato](img/66-ricarica-excel.png)

Le assenze compaiono nell'Excel (foglio Assenze e sigle del calendario) ma si gestiscono solo in
Copilota: le modifiche fatte lì non vengono ricaricate.

### Import massivo (solo account autorizzati)

In **Importa** chi è autorizzato (i proprietari e l'amministratore dell'installazione, o chi è scritto in
`LOGBOOK_IMPORT_MASSIVO`) vede anche la scheda **Import massivo**: carica in blocco dipendenti, progetti,
assegnazioni, assenze e ore.

1. Le schede vanno caricate **nell'ordine**: Dipendenti → Progetti → Assegnazioni → Assenze → Ore. Ogni
   scheda usa le matricole e i codici delle precedenti, che devono essere già salvati.
2. Le righe si **incollano da Excel** (copiate le celle e incollate con Ctrl+V nella prima cella: la
   griglia si riempie da lì in giù), si scrivono a mano (matricole, codici progetto, contratti e tipi di
   assenza hanno i suggerimenti) oppure arrivano dal **modello .xlsx** (Scarica il modello, compilate i
   fogli, Carica Excel: ogni foglio riempie la sua scheda). Passando sul titolo di una colonna si legge
   cosa scrivere.
3. **Controlla**: ogni riga viene verificata con le regole delle schede di Copilota (codice fiscale,
   matricola, date, sovrapposizioni, giorni festivi…). Gli errori compaiono in rosso sopra la griglia,
   riga per riga. Dipendenti, progetti, assegnazioni e assenze **già presenti si saltano** (non si
   modificano: per cambiarli c'è la loro scheda). Qui si possono assegnare ai progetti anche i dipendenti
   **cessati**, per caricare le ore del loro periodo di lavoro: le ore dopo la cessazione restano rifiutate.
4. **Salva**: con anche un solo errore non si salva nulla. Le assenze entrano già approvate.
   Se tra le righe ci sono **malattie o infortuni** (dal 14/12/2026) «Salva» e «Salva tutto il documento»
   aprono la finestra **Convalida di HR**: dice quante sono e chiede **la tua password**. Senza la
   password giusta non si salva nessuna riga, nemmeno le altre; ferie e permessi da soli non la chiedono.

   ![Import massivo con malattia e infortunio: la password di chi salva](img/111-import-massivo-password.png)

**Un file con tutto dentro: «Controlla tutto il documento».** Se il file contiene dipendenti e progetti
nuovi e anche le loro ore, usa i due pulsanti in alto a destra. **Controlla tutto il documento** controlla
le cinque schede insieme: ogni scheda viene verificata con i dati delle precedenti anche se non sono ancora
salvati, quindi le ore trovano i dipendenti e i progetti nuovi del file. Il riquadro verde o rosso dice,
scheda per scheda, quante righe si salverebbero e dove sono gli errori (la scheda con errori si apre da
sola). **Salva tutto il documento** salva tutte le schede insieme: o tutto o niente.

Ricaricando un file già salvato, tutto risulta «già presente» (anche le ore identiche) e non si salva nulla
due volte. Le date di assunzione valgono dal 1950 e i dipendenti cessati si possono assegnare ai progetti
per caricare le loro ore passate.

Limiti: 5.000 righe per dipendenti e progetti, 10.000 per le assenze, 20.000 per assegnazioni e ore.

### Importare le ore da Excel

1. **Importa → Scarica il modello .xlsx**. Il foglio "Ore" ha le colonne Matricola, Data
   (gg/mm/aaaa), Ora inizio e Ora fine (HH:MM), Codice progetto, Note. Gli altri fogli
   spiegano le regole ed elencano matricole e codici validi (anche nei menu a tendina).
   Il dipendente si riconosce dal **numero** della matricola: valgono anche i file vecchi
   con «0004» o con la sigla del contratto di prima.
2. Compilate una riga per ogni fascia oraria. La riga di esempio viene ignorata.
3. Scegliete il file: Copilota mostra l'**anteprima** e controlla ogni riga.
   Va bene anche l'Excel dei **Riepiloghi** modificato a mano (vedi sopra): con quello si
   correggono e si cancellano anche le ore già registrate.

![Anteprima dell'import con errori](img/10-importa-anteprima.png)

Se anche **una sola riga** ha un errore (dipendente o progetto inesistente, orario non
valido, sovrapposizione con altre righe o con ore già registrate, giorno futuro o di
ferie…) il file viene **rifiutato** e non si importa nulla: correggete le righe indicate e
ricaricatelo. Se è tutto corretto, **Conferma e importa** salva tutte le righe insieme.

### Esportare i report

![Esporta](img/11-esporta.png)

Scegliete il periodo (o una scorciatoia: mese corrente, mese scorso…), i dipendenti e i
progetti (nessuna spunta = tutti). Il riepilogo mostra subito le ore totali, le stesse del
calendario. Poi:

- **Calendario lavorato**: un foglio per dipendente con anagrafica, ogni giorno del
  periodo da lunedì a venerdì (fasce, progetto, ore, assenze, festività), totali, ore contrattuali attese,
  giorni di ferie e malattia, ore di permesso.
- **Ore per progetto**: per ogni dipendente i progetti lavorati con ore e **costo lordo**,
  il totale complessivo e un foglio riassuntivo dipendenti × progetti (con il costo lordo di
  ognuno). In più il foglio **Ore per mese** (una riga per dipendente, progetto e mese, con la
  paga di quel mese e il costo) e il foglio **Paghe**.

Le ore nei file Excel sono in formato ore:minuti (es. 7:30) e si possono sommare.

#### Stampa riassuntiva: PDF ed Excel (dal 12/12/2026)

Nella pagina **Esporta**, sotto le caselle di dipendenti e progetti, il riquadro **Stampa riassuntiva**
prepara in un colpo solo tutto il periodo, **diviso per progetto e per dipendente**, con gli stessi numeri
delle pagine dei timesheet:

1. scegliete il periodo con **Dal** e **Al**: la stampa prende i **mesi interi** toccati (al massimo
   **12**; con un periodo più lungo i pulsanti si spengono e compare l'avviso);
2. se serve spuntate dipendenti o progetti. Senza spunte entrano **tutti i progetti con ore** nel periodo e
   **tutti i dipendenti con ore o assenze**; spuntando un dipendente entrano solo lui e i suoi progetti,
   spuntando un progetto solo il progetto e chi ci ha lavorato;
3. **Scarica PDF da stampare** oppure **Scarica Excel con formule**.

![Stampa riassuntiva in Esporta](img/97-stampa-riassuntiva.png)

Cosa c'è dentro, nell'ordine:

- **Indice**: progetti e dipendenti con ore e importo del periodo e la pagina (nel PDF) o il foglio
  (nell'Excel, con il collegamento) dove cominciano;
- **ogni progetto**: il riepilogo del periodo (ore del periodo, costo, dipendenti, costo medio orario,
  costo fino a oggi e preventivo usato; costo e ore di ogni dipendente mese per mese, con progressivo), poi
  per ogni mese il **timesheet del progetto** (una riga per dipendente, ore giorno per giorno, costo del
  giorno e progressivo), come nella sezione [Timesheet e costi del progetto](#timesheet-e-costi-del-progetto-dal-12122026-solo-hr);
- **ogni dipendente**: ore e costo per progetto del periodo (mese per mese, con assenze retribuite, totale
  pagamento e quadratura), poi per ogni mese il **timesheet e pagamenti** (PRES, progetti, quadratura,
  assenze, pagamento del giorno e progressivo) e l'**estratto giorno per giorno** con le fasce orarie, le
  ore per progetto, le assenze, le ore retribuite e il costo lordo.

Il **PDF** è già impaginato per la stampa (A4 orizzontale, pagine numerate «Pagina X di N», in testa a
ogni pagina il periodo, la data di stampa e chi l'ha fatta). L'**Excel** ha un foglio **Indice**, un foglio
per progetto e uno per dipendente; i riepiloghi in alto sono **formule** che leggono i mesi più sotto e
l'indice legge i riepiloghi: cambiando un'ora o una tariffa in un mese si aggiornano il mese, il riepilogo
del foglio e l'indice. Con molti dipendenti il PDF può arrivare a centinaia di pagine: oltre 600 Copilota
chiede di scegliere meno mesi, progetti o dipendenti. Ogni stampa riassuntiva scaricata finisce nel
registro attività.

#### Metriche dei dipendenti in Esporta (dal 14/12/2026)

Sotto la stampa riassuntiva, il riquadro **Metriche dei dipendenti** usa lo stesso periodo (al massimo
12 mesi) e le stesse spunte di dipendenti e progetti, e scarica per ogni dipendente **quattro pagine con
una tabella ciascuna** (totale per anno, ore e costo per progetto anno per anno, mese per mese del
periodo, presenze e assenze): **Scarica PDF delle metriche** oppure **Scarica Excel con formule**.
Cosa c'è in ogni pagina è spiegato in
[Metriche dei dipendenti: PDF ed Excel](#metriche-dei-dipendenti-pdf-ed-excel-dal-14122026-solo-hr).

![Metriche dei dipendenti in Esporta](img/117-esporta-metriche-dipendenti.png)

#### Lavorare sugli Excel: le formule

Dal 30/11/2026 tutti gli Excel di Copilota (calendario lavorato, ore per progetto, presenze
per il consulente, estratti mensili) hanno **le formule dentro**: si possono correggere e i
totali si aggiornano da soli.

- Le **date** sono date vere e gli orari orari veri: si ordinano e si filtrano.
- Nel **calendario lavorato** le ore di ogni fascia sono *Alle − Dalle*: correggendo un orario
  cambiano le ore del giorno, il totale e il «di cui» del progetto (somme della colonna Ore).
  Anche le ore contrattuali attese sono una formula (giorni lavorativi × ore settimanali / 5); con
  una ripartizione part-time i giorni non valgono tutti uguale e la cella ha il valore, sommato giorno
  per giorno (la riga *Contratto* scrive la ripartizione, es. «5+5+6+7+7 ore (lun-ven)»).
- I **costi** sono *ore × paga oraria*, e la paga viene dal foglio **Paghe** in fondo al file:
  una riga per dipendente e periodo, con Matricola, Dipendente, **Dal** (primo giorno del
  mese), **Al** (ultimo giorno del mese, vuoto se il periodo è in corso), costo lordo e paga netta.
  **Cambiando una paga nel foglio Paghe, o aggiungendo una riga con un periodo nuovo, tutti i
  costi del file si ricalcolano.** Utile per provare «e se da gennaio la paga fosse…» senza
  toccare Copilota.
- Un mese senza paga dà la cella del costo vuota (vale zero nei totali).
- Le formule sono quelle normali di Excel: un Excel in italiano le mostra come SOMMA,
  SOMMA.SE, SOMMA.PIÙ.SE e MATR.SOMMA.PRODOTTO. Funzionano anche con LibreOffice.
- Le modifiche fatte in questi file **restano nel file**: Copilota non le legge. Per cambiare una
  paga davvero si usa la scheda del dipendente. L'unico Excel che si ricarica è quello dei
  **Riepiloghi** (foglio Dati, vedi sopra): così si correggono, aggiungono e cancellano le ore.

**Sabato e domenica non compaiono mai** nelle estrazioni (report, estratti mensili, Excel,
stampa e PDF): nel fine settimana non si registrano ore.

### Presenze per il consulente paghe

Dal 26/11/2026 nella pagina **Esporta**, scelti periodo e dipendenti, il riquadro *Presenze
per il consulente paghe* scarica un file con **una riga per dipendente e per giorno**:

| Colonna | Cosa contiene |
|---|---|
| Matricola, Cognome, Nome, Codice fiscale | il dipendente |
| Data, Giorno, Tipo giorno | la data; lavorativo, sabato, domenica o festivo |
| Ore lavorate | le ore registrate, come numero (7,5) e come ore e minuti (7:30) |
| Ferie, Malattia | 1 se quel giorno lavorativo è di ferie o di malattia |
| Permesso (ore) | le ore di permesso del giorno |
| Festività | il nome della festa |
| Ore contrattuali | le ore previste dal contratto in un giorno lavorativo |
| Note | le note scritte sulle ore |

![Presenze per il consulente](img/60-presenze-consulente.png)

- **Scarica Excel**: il foglio **Presenze** con i filtri sulle colonne (la data è una data vera
  e le ore h:mm sono una formula, = ore / 24) e il foglio **Totali per dipendente**, che somma
  con le formule ore lavorate, ferie, malattia, permessi e ore contrattuali di ogni matricola:
  correggendo una riga di Presenze i totali si aggiornano. Il foglio Presenze resta una tabella
  semplice, senza righe di totale, perché è quello che si importa.
- **Scarica CSV**: lo stesso contenuto in formato testo (punto e virgola, virgola decimale),
  che i programmi paghe importano di solito.

Contano solo le ore registrate e le assenze **approvate**. Conviene scaricarlo dopo aver
**chiuso il mese**, così i numeri non cambiano più. Se il consulente chiede un formato
diverso (altre colonne, altro ordine) si adatta: va detto a chi segue il programma.

### Estratti mensili (Excel, stampa e PDF)

In fondo alla pagina **Esporta**: scegliete il **mese** (da gennaio 2020) e, se serve, i
dipendenti e i progetti nelle caselle in alto. Sotto compare l'anteprima, un dipendente per
pagina, in due versioni:

**Mese a calendario**: a sinistra il calendario del mese, **da lunedì a venerdì**, con le ore di ogni giorno e i
progetti (ferie in azzurro, malattia in rosso, permessi in giallo, festivi in grigio, festività in verde),
a destra l'anagrafica e il riepilogo del mese (ore lavorate e attese, ferie, malattia,
permessi, costo netto e lordo), in basso la descrizione dei progetti lavorati con le ore
massime al giorno e le ore del mese.

![Estratto: mese a calendario](img/15-estratto-mese-calendario.png)

**Giorni e costi**: in testa tutti i dati del dipendente, poi una riga per ogni giorno da
lunedì a venerdì con
ore, progetti, fasce, assenze (ferie, malattia, permessi), festività, ore retribuite e
**paga e costo netto e lordo del giorno** (paga presa dal foglio **Paghe**, costo = ore
retribuite × paga, totali come somme: vedi *Lavorare sugli Excel*). Ferie e malattia nei
giorni lavorativi valgono le ore del contratto di quel giorno (ore settimanali / 5, o la
ripartizione da lunedì a venerdì della scheda per un part-time), i
permessi la loro durata; le festività sono indicate senza costo. Nel **mese a calendario** le
ore lavorate del riepilogo sono la somma della griglia, e paghe e costi del mese sono formule
dallo stesso foglio Paghe.

![Estratto: giorni e costi](img/16-estratto-giorni-costi.png)

- **Excel** scarica la versione scelta (un foglio per dipendente).
- **Stampa / PDF** apre la stampa del browser: scegliete "Salva come PDF" (orientamento
  orizzontale). In stampa spariscono menu e comandi e ogni dipendente va su una pagina.

---

### Chiusura del mese (solo amministratori)

Dal 26/11/2026 HR può **chiudere** un mese dopo averlo controllato. Da quel momento ore,
assenze e festività di quel mese non si modificano più: l'estratto mandato al consulente
paghe resta uguale a quello che c'è in Copilota.

1. **Esporta → Estratti mensili**, scegliere il mese. Sotto i pulsanti c'è la riga
   *Chiusura di …* con lo stato: **Aperto** o **Chiuso** (con chi l'ha chiuso e quando).
2. **Chiudi mese** apre una finestra con i controlli:
   - le **richieste di assenza ancora in attesa** bloccano la chiusura: vanno prima approvate o rifiutate;
   - i **giorni lavorativi senza ore né assenza** sono solo un avviso: si può chiudere lo stesso;
   - dal 12/12/2026 sera la finestra elenca le **malattie e gli infortuni del mese** (con il protocollo,
     se c'è) e chiede **la password di chi chiude**: si convalidano chiudendo il mese. Con la password
     sbagliata il mese resta aperto; chiusura e convalida restano nel registro attività.

![Chiusura del mese](img/48-chiusura-mese.png)

![Chiudi mese: malattie e infortuni da convalidare e password di chi chiude](img/108-chiudi-mese-password.png)

3. Un mese si può chiudere solo quando è **finito** (dal primo giorno del mese dopo).
4. Per correggere qualcosa in un mese chiuso: **Riapri mese**, correzione, di nuovo **Chiudi mese**.
   Dal 12/12/2026 sera anche **Riapri mese** chiede **la password di chi riapre**.
   Chiusure e riaperture restano nel registro attività.

![Mese chiuso](img/49-mese-chiuso.png)

Nel **Calendario** accanto al nome di un mese chiuso compare un lucchetto con *Mese chiuso*; chi
prova a modificarne le ore riceve il messaggio "Il mese di … è chiuso".

## Quando qualcosa non va: la pagina Aiuto

Nel menu, **Aiuto** raccoglie i problemi più comuni con causa e soluzione: accesso e password, ore e
calendario, assenze, import (anche ogni messaggio d'errore dell'import e dell'import massivo), esporta e
riepiloghi, file ed email. In alto c'è la ricerca: si può scrivere anche il testo del messaggio che si vede
(es. «mese chiuso», «non è assegnato»). Le sezioni per HR le vedono solo gli amministratori. Dalle pagine
di import il collegamento «cosa significano gli errori» porta direttamente alla sezione giusta.

## 4. Dal cellulare e sugli schermi grandi

### Copilota come un'app sul telefono

Dal 26/11/2026 Copilota si può mettere sulla schermata del telefono, con la sua icona, e
aprire senza passare dal browser. Non c'è niente da scaricare da uno store.

- **Android (Chrome):** aprire Copilota, menu con i tre puntini → **Aggiungi a schermata Home**
  (o **Installa app**).
- **iPhone (Safari):** aprire Copilota, pulsante **Condividi** → **Aggiungi alla schermata Home**.
- **PC (Chrome o Edge):** icona **Installa** nella barra dell'indirizzo.

Serve che Copilota sia aperto a un indirizzo sicuro (`https://`, come quello su Vercel) oppure
sullo stesso PC. È sempre lo stesso Copilota: accesso, dati e regole non cambiano, e serve la
connessione.


Copilota si adatta da solo alla larghezza dello schermo: non serve scaricare nulla da uno store, basta
aprire lo stesso indirizzo dal browser del telefono.

Su computer e tablet (da 768px) il **menu a sinistra resta fermo** mentre la pagina scorre,
con tutte le voci sempre visibili; su uno schermo molto basso scorrono solo le voci del menu.

**Sul cellulare**

- Il menu si apre col pulsante **☰ Copilota** in alto a sinistra.
- Dall'11/12/2026 in basso c'è una **barra fissa** con le pagine di tutti
  i giorni (Home, Calendario, Assenze, Note spese o La mia squadra; per HR Dipendenti al posto di
  Note spese) e **Menu** per tutte le altre.

![Barra in basso sul telefono](img/76-telefono-barra.png)

- Nel **calendario del mese** ogni giorno mostra il numero, le ore totali e un **pallino
  colorato** per ogni progetto, ferie, permesso, malattia o festività. Toccate il giorno per
  vedere e modificare il dettaglio.
- La **settimana** diventa un elenco di giorni, uno sotto l'altro.

![Calendario dal cellulare](img/17-telefono-calendario.png)

- Nel **dettaglio della giornata** ogni fascia è un riquadro con progetto, orari e note uno
  sotto l'altro; le regole sono le stesse del computer (sovrapposizioni e ore massime
  bloccano il salvataggio).

![Ore del giorno dal cellulare](img/18-telefono-giornata.png)

- Gli **elenchi** (dipendenti, progetti, assenze, festività) diventano schede: il nome in
  alto e gli altri dati sotto. Per l'ordine si usa il menu accanto alla ricerca.

![Elenco dipendenti dal cellulare](img/19-telefono-dipendenti.png)

- Le tabelle molto larghe (anteprima dell'import, estratto "giorni e costi") scorrono in
  orizzontale dentro il loro riquadro: si sposta il dito sulla tabella.

**Sugli schermi grandi e ultra wide**

La pagina usa tutta la larghezza e affianca i riquadri finché c'è spazio: la dashboard mette
i pannelli uno accanto all'altro, la scheda del dipendente affianca le sezioni e «Modifica
anagrafica» affianca anagrafica e contratto, gli estratti mensili mostrano due o tre dipendenti per riga. La stampa non cambia:
sempre un dipendente per pagina A4.

![Dashboard su uno schermo ultra wide (3440 px)](img/20-ultra-wide-dashboard.png)
