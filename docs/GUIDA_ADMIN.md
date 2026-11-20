# Guida dell'amministratore

Il pannello si apre con il pulsante **Admin** (in alto a destra nel Lettore DDT) o all'indirizzo `/admin`.

## Commesse

Prima crea le commesse: **Admin → Commesse → Nuova commessa**. Il codice è quello aziendale
(es. `101-003`): con questo i DDT si archiviano e il materiale finisce nel cantiere giusto.
Una commessa **chiusa** resta nell'archivio ma gli utenti non la scelgono più. Si può eliminare solo
una commessa senza DDT né cantieri.

Nel Magazzino, **Ubicazioni → Crea cantieri dalle commesse** crea un cantiere per ogni commessa che
non ne ha ancora uno (lo crea comunque il primo DDT salvato).

## Richieste di account

Chi non ha un account lo chiede dalla pagina di accesso (**Richiedilo**): sceglie nome utente e
password e scrive per cosa gli serve. Ti arriva un'email (se le email sono configurate) con il link
**Apri le richieste**; la scheda **Richieste** mostra anche il numero di quelle in attesa.

- **Approva**: scegli le commesse in cui può lavorare. Entra subito con la password che ha scelto, con
  ruolo Utente (amministratore lo rendi tu dalla scheda Account, se serve).
- **Rifiuta**: puoi scrivere il motivo. La password scelta si cancella.

Se non aspettavi una richiesta, rifiutala: approvare è l'unico modo per entrare.

### Password dimenticata

Nella stessa scheda arrivano le richieste di **nuova password** (badge giallo). Vedi affiancati i dati
registrati sull'account e quelli scritti da chi chiede: le differenze, e gli account amministratore, sono
in rosso. **Chi approvi entra in quell'account**: prima di approvare verifica che sia davvero il titolare,
per esempio con una telefonata. Approvando, la password diventa quella scelta e le sessioni aperte si
chiudono; rifiutando resta quella di prima.

Per questo conviene dare a ogni account la sua **email** (Admin → Account → Email, o nel modulo Nuovo
account): è il riferimento per il confronto e l'indirizzo a cui va l'esito.

## Account: concedere le credenziali

**Admin → Account → Nuovo account**: nome, nome utente, ruolo, commesse abilitate.

- Lascia vuota la password: il programma ne genera una temporanea e te la mostra **una volta sola**.
  Comunicala a voce. Al primo accesso la persona ne sceglie una sua.
- Le password valgono se hanno almeno 10 caratteri, non solo cifre, almeno 4 caratteri diversi, senza
  il nome utente e non tra le più usate (vale anche per la tua).
- **Utente**: lavora solo nelle commesse abilitate. **Amministratore**: vede tutte le commesse,
  l'archivio, i fornitori, questo pannello e l'area Amministrazione del magazzino.

Sulla riga di ogni account:

- **Commesse**: aggiunge o toglie commesse.
- **Password**: ne dà una nuova (temporanea). Le sessioni aperte si chiudono e il blocco per
  tentativi sbagliati si toglie.
- **Rendi admin / Rendi utente**.
- **Solo i suoi cantieri** (per capocantiere e personale esterno): nel Magazzino vede e usa solo le
  ubicazioni delle sue commesse (giacenze, movimenti, prelievi, mezzi, scadenze, rapporti); niente
  deposito, cantieri di altri, anagrafiche, importazioni e statistiche generali. **Magazzino: tutto**
  lo riporta come prima. Vale subito, senza che debba rientrare. Gli amministratori vedono sempre tutto.
- **Disattiva**: la persona esce subito e non rientra; i suoi dati restano. **Riattiva** la rimette.
- **Elimina**: toglie l'account; DDT e movimenti restano a suo nome.

Non puoi togliere i privilegi a te stesso, e deve restare sempre almeno un amministratore attivo.

## Registri

- **Registro attività**: accessi, account, DDT salvati, movimenti di magazzino; esportabile in CSV.
- **DDT convalidati**: gli Excel scaricati e quelli segnati come controllati.
- **Ultimi accessi**: chi è entrato negli ultimi 30 giorni.

Nel Magazzino, **Amministrazione** mostra chi ha fatto cosa nel periodo, chi è collegato adesso e
chi sta usando i mezzi.

## Solo dati reali

Il programma online contiene solo i dati reali: parte vuoto e la demo non ci si può caricare. I dati di
esempio per mostrarlo al cliente si caricano solo sul PC (`npm run demo`, vedi README).

## Password dimenticata dell'amministratore

`npm run crea-admin -- nome.utente` dal PC, con `DATABASE_URL` di Neon nel `.env`: l'account torna
attivo e amministratore con una password temporanea mostrata a schermo.

## Backup

Il database è Postgres su Neon: i backup e il ripristino a un istante passato si fanno dal pannello di Neon.
