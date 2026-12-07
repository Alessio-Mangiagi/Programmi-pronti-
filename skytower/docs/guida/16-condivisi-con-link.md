<!-- "><(((º> sabusabu <º)))>< -->
# 16. Condivisi con link

[← Indice](README.md)

Serve a mandare dei file a chi **non ha un account** in SkyTower (un'impresa, un fornitore, un tecnico esterno):
raccogli i documenti in una **cartella condivisa** e mandi il **link**. Chi lo apre vede l'elenco e scarica i file,
uno alla volta o tutti insieme, **senza entrare nel programma**.

Tre cose da sapere:

- nella cartella condivisa ci sono solo **collegamenti**: i documenti restano nelle loro cartelle, non si copiano.
  Toglierli dalla cartella condivisa non li cancella;
- il link dà sempre **l'ultima revisione condivisa o pubblicata** di ogni documento. Quando una revisione nuova viene
  condivisa, chi ha il link la trova da solo, senza che tu rifaccia nulla;
- i documenti **in lavorazione (WIP)** e quelli delle **aree riservate** dal link non escono mai.

## 16.1 Condividere dalla cartella

1. Apri la cartella nella scheda **Cartelle**.
2. Scegli un documento (il pallino a sinistra). Se non ne scegli nessuno, condividi **tutti i documenti della
   cartella**.
3. Premi **Condividi con un link**.
4. Lascia «In una cartella condivisa nuova», scrivi un nome (es. *Tavole per l'impresa*) e quando deve scadere il link
   (di solito fra 30 giorni). Se vuoi, metti una **password**. Oppure scegli una cartella condivisa che hai già.
5. Premi **Crea il link**, poi **Copia link** e incollalo in un'email o in un messaggio, oppure **Manda per email**
   per mandarlo direttamente dal programma.

Si condivide anche da altri due punti:

- **Aree CDE**: spunta più documenti (anche di cartelle diverse) e premi **Condividi con un link (n)**;
- **scheda del documento** (il pannello a destra con revisioni e cronologia): pulsante **Link**.

Se un documento è ancora in lavorazione il programma te lo dice: resta collegato e diventa scaricabile quando lo
condividi o lo pubblichi.

## 16.2 La scheda «Condivisi con link»

Nella commessa, la scheda **Condivisi con link** elenca le tue cartelle condivise: quanti file, se il link è attivo,
quando scade, quanti file sono stati scaricati. **Copia link** lo ricopia quando vuoi.

Aprendo una cartella puoi:

- **copiare il link** o **aprire la pagina** per vedere cosa vede chi lo riceve;
- **spegnere** il link con l'interruttore «Link attivo» (e riaccenderlo);
- cambiare la **scadenza**, il **nome** e il **messaggio** che compare in cima alla pagina;
- **aggiungere documenti** o toglierli con il cestino della riga (il documento non si tocca);
- vedere per ogni documento se **dal link si scarica** e, se no, perché (in lavorazione, archiviato, area riservata,
  antivirus in corso);
- **mandare il link per email** («Manda per email»): scrivi gli indirizzi di clienti e fornitori (Invio dopo ognuno,
  fino a 20; non serve che abbiano un account) e un messaggio. Sotto il link resta scritto a chi e quando l'hai
  mandato;
- mettere una **password** («Aggiungi una password», almeno 6 caratteri): chi apre il link deve scriverla. L'email
  mandata dal programma non la contiene: comunicala a parte, per telefono o messaggio. «Cambia» o «Togli» quando vuoi:
  chi aveva già aperto il link con la password vecchia deve scrivere quella nuova;
- **«Avvisami quando qualcuno apre o scarica un file»** (acceso di serie): ricevi un avviso nel programma (e per email,
  secondo le tue preferenze di notifica) con il file, l'ora e l'indirizzo IP. Arriva un solo avviso finché non lo
  leggi, anche se scaricano dieci file di fila;
- creare un **nuovo link**: quello vecchio smette subito di funzionare (utile se l'hai mandato alla persona sbagliata);
- **eliminare** la cartella condivisa: il link finisce, i documenti restano.

Il **Project Admin** vede le cartelle condivise di tutti nella commessa e può spegnere un link o eliminare una
cartella, ma non vede né ricopia il link degli altri.

## 16.3 Cosa vede chi riceve il link

Una pagina semplice, che va bene anche sul telefono. Se il link ha la password, prima la chiede (vale 12 ore su quel
browser):

- il nome della cartella, il tuo messaggio, chi condivide e per quale commessa, fino a quando vale il link;
- l'elenco dei file con revisione, data e dimensione;
- **Guarda** per i PDF e le immagini: il file si apre a tutto schermo nel browser (anche sul telefono), con lo zoom,
  senza scaricarlo;
- **Scarica** per ognuno;
- **Scarica tutto (ZIP)**, con dentro anche `elenco.csv` (codici, revisioni e impronte dei file).

Se il Project Admin ha attivato la **filigrana** per quello stato, i PDF scaricati dal link sono timbrati con il nome
della cartella, il tuo nome, la data e l'indirizzo IP di chi scarica.

Se il link è scaduto, spento o rigenerato, la pagina lo dice e invita a chiederne uno nuovo.

## 16.4 Sicurezza

- Chi ha il link scarica i file finché il link vale: mandalo solo a chi deve averlo e metti una scadenza.
- Il link usa **i tuoi permessi**: se esci dalla commessa o perdi il permesso di scaricare, il link smette di dare quei
  file.
- Ogni apertura e ogni download dal link finisce nel **registro attività** della commessa, con l'indirizzo IP.
- Se nella scheda compare «Questo link si apre solo dalla rete dell'ufficio», il link non è ancora pubblicato su
  Internet: va bene per un collega, non per un cliente o un fornitore. Vedi il punto 16.5.

## 16.5 Link per clienti e fornitori fuori dall'ufficio (amministratore di sistema)

Perché clienti e fornitori aprano il link da casa, dal cantiere o dal telefono, l'amministratore pubblica su Internet
**solo la pagina dei link**, con un indirizzo come `https://file.<dominio>`. Il resto di SkyTower (login, commesse,
documenti) resta nella rete dell'ufficio.

In breve (procedura completa in `skytower/infra/link-pubblico/README.md`):

1. Cloudflare Tunnel sul server, con la configurazione di esempio `cloudflared.yml.esempio`: lascia passare solo
   la pagina del link, e tutto il resto risponde «non trovato».
2. Due impostazioni di SkyTower: `CDE_SHARE_PUBLIC_URL=https://file.<dominio>` (l'indirizzo che «Copia link» mette
   nel link) e `CDE_SHARE_CLIENT_IP_HEADER=cf-connecting-ip` (l'IP vero di chi apre il link, per il registro).
3. Riavviare SkyTower. Da quel momento «Copia link» dà l'indirizzo pubblico e l'avviso «solo in ufficio» sparisce.

I clienti e i fornitori **non vanno inseriti a sistema**: niente account, niente invito, basta il link.

## 16.6 Ricevere file da clienti e fornitori

Il contrario: un link con cui clienti e fornitori ti **mandano** documenti (POS, DURC, computi, tavole) senza account.

1. Nella scheda **Condivisi con link** scegli **Ricevere file**, poi **Nuova richiesta di file**.
2. Scrivi un nome (es. *Documenti di sicurezza dell'impresa Rossi*), se vuoi delle istruzioni (*Mandate POS e DURC in
   PDF*), scegli la **cartella** dove finiranno i file accettati e la scadenza. **Crea il link** e mandalo.
3. Chi apre il link scrive nome e azienda, trascina i file e preme **Manda**. Vanno PDF, documenti Office, disegni,
   modelli, immagini e archivi ZIP, fino a 100 MB a file. I programmi e le pagine web vengono rifiutati, e ogni file
   passa dall'antivirus: se è infetto non arriva.
4. Ti arriva un avviso. Nella richiesta trovi i file **Da vedere**, con chi li ha mandati, l'email e la nota. Puoi
   **Scaricarli** per guardarli, poi:
   - **Accetta**: scegli titolo, cartella e tipo di documento, e il file entra nel CDE come documento **in lavorazione**,
     con il nome secondo la regola della commessa. Nella descrizione resta chi l'ha mandato;
   - **Scarta**: non entra nel CDE.

Finché non li accetti, i file ricevuti **non compaiono nelle cartelle**: li vedete solo tu e il Project Admin.
Anche qui ci sono **Link attivo**, scadenza, **Nuovo link**, l'avviso (acceso di serie) ed **Elimina richiesta**: i
documenti già accettati restano nel CDE.
