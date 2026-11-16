# Guida dell'amministratore

Il pannello si apre con il pulsante **Admin** (in alto a destra nel Lettore DDT) o all'indirizzo `/admin`.

## Commesse

Prima crea le commesse: **Admin → Commesse → Nuova commessa**. Il codice è quello aziendale
(es. `101-003`): con questo i DDT si archiviano e il materiale finisce nel cantiere giusto.
Una commessa **chiusa** resta nell'archivio ma gli utenti non la scelgono più. Si può eliminare solo
una commessa senza DDT né cantieri.

Nel Magazzino, **Ubicazioni → Crea cantieri dalle commesse** crea un cantiere per ogni commessa che
non ne ha ancora uno (lo crea comunque il primo DDT salvato).

## Account: concedere le credenziali

**Admin → Account → Nuovo account**: nome, nome utente, ruolo, commesse abilitate.

- Lascia vuota la password: il programma ne genera una temporanea e te la mostra **una volta sola**.
  Comunicala a voce. Al primo accesso la persona ne sceglie una sua.
- **Utente**: lavora solo nelle commesse abilitate. **Amministratore**: vede tutte le commesse,
  l'archivio, i fornitori, questo pannello e l'area Amministrazione del magazzino.

Sulla riga di ogni account:

- **Commesse**: aggiunge o toglie commesse.
- **Password**: ne dà una nuova (temporanea). Le sessioni aperte si chiudono e il blocco per
  tentativi sbagliati si toglie.
- **Rendi admin / Rendi utente**.
- **Disattiva**: la persona esce subito e non rientra; i suoi dati restano. **Riattiva** la rimette.
- **Elimina**: toglie l'account; DDT e movimenti restano a suo nome.

Non puoi togliere i privilegi a te stesso, e deve restare sempre almeno un amministratore attivo.

## Registri

- **Registro attività**: accessi, account, DDT salvati, movimenti di magazzino; esportabile in CSV.
- **DDT convalidati**: gli Excel scaricati e quelli segnati come controllati.
- **Ultimi accessi**: chi è entrato negli ultimi 30 giorni.

Nel Magazzino, **Amministrazione** mostra chi ha fatto cosa nel periodo, chi è collegato adesso e
chi sta usando i mezzi.

## Dati di esempio

Per mostrare il programma prima di usarlo davvero: `npm run demo` dal PC (con `DATABASE_URL` di Neon
nel `.env` per caricarla online) riempie il magazzino vuoto con tre commesse, articoli, mezzi, DDT e sei
settimane di movimenti. Poi abilita le commesse `101-003`, `C-2024-015` e `102-011` agli account che
devono vederla. Prima di partire sul serio, `npm run demo -- --svuota --si` toglie la demo: il magazzino
torna al solo deposito, i DDT della demo spariscono dall'archivio; account, commesse e accessi restano.

## Password dimenticata dell'amministratore

`npm run crea-admin -- nome.utente` dal PC, con `DATABASE_URL` di Neon nel `.env`: l'account torna
attivo e amministratore con una password temporanea mostrata a schermo.

## Backup

Il database è Postgres su Neon: i backup e il ripristino a un istante passato si fanno dal pannello di Neon.
