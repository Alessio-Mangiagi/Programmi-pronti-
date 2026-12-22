<!-- "><(((º> sabusabu <º)))><" -->

# Copilota su Vercel

Dal 25/11/2026 Copilota si può pubblicare su Vercel, oltre che installare su un PC o nella
suite. Il programma è lo stesso; cambia dove tiene i dati, perché su Vercel non c'è un disco
che dura né un server sempre acceso.

| | Su un PC / nella suite | Su Vercel |
|---|---|---|
| Database | file `data/logbook.db` (SQLite) | PostgreSQL esterno (es. Neon) |
| File caricati | cartella `data/documenti`, fino a 20 MB | archivio privato Vercel Blob, fino a 20 MB (senza archivio: nel database, fino a 4 MB) |
| Codici via email, blocco dei tentativi | memoria del server e database | database |
| Copie di sicurezza | una al giorno in `data/backup` | le fa il servizio del database |
| Indirizzo | `http://127.0.0.1:5210` | `https://<progetto>.vercel.app`, sempre HTTPS |

## Pubblicare: i passi

1. **Progetto.** Su vercel.com: *Add New → Project*, scegliere il repository GitHub
   `Programmi-pronti-`. In **Root Directory** indicare `Logbook`. Come *Framework Preset*
   lasciare **Other**: i comandi li dà già `Logbook/vercel.json`.
   **La prima pubblicazione fallisce, ed è normale**: Vercel la fa partire subito, quando il
   database non è ancora collegato, e la build si ferma con "manca DATABASE_URL". Si collega
   il database (passo 3), si mettono le variabili (passo 4) e si ripubblica (passo 5).
2. **Ramo.** Dal 25/11/2026 il codice è su `main`, che è già il ramo di produzione di Vercel:
   non serve cambiare nulla.
3. **Database.** Nella scheda *Storage* del progetto: *Create Database → Neon (Postgres)*,
   regione **Frankfurt (eu-central-1)**, e collegarlo al progetto. Vercel aggiunge da solo
   `DATABASE_URL` (e `DATABASE_URL_UNPOOLED`) alle variabili d'ambiente.
4. **Variabili d'ambiente** (*Settings → Environment Variables*), per l'ambiente Production:

   | Variabile | Valore |
   |---|---|
   | `LOGBOOK_ADMIN_USERNAME` | nome utente del primo amministratore, es. `alessio` |
   | `LOGBOOK_ADMIN_PASSWORD` | la sua password: almeno 12 caratteri, lettere e numeri |
   | `LOGBOOK_PROPRIETARIO` | lo stesso nome utente: è il proprietario (più proprietari: nomi separati da virgole) |
   | `LOGBOOK_PROPRIETARIO_EMAIL` | indirizzo che riceve i codici (uno per proprietario, stesso ordine) |
   | `LOGBOOK_SMTP_HOST` | `smtps.aruba.it` |
   | `LOGBOOK_SMTP_PORT` | `465` |
   | `LOGBOOK_SMTP_SICUREZZA` | `ssl` |
   | `LOGBOOK_SMTP_UTENTE` | la casella che spedisce |
   | `LOGBOOK_SMTP_PASSWORD` | la sua password (segnare la variabile come *Sensitive*) |
   | `CRON_SECRET` | una stringa casuale lunga: la usa Vercel Cron per far partire ogni mattina gli avvisi via email |

   La password dell'amministratore scritta qui è **provvisoria**: al primo accesso Copilota
   chiede di sceglierne una nuova. Dopo il primo accesso si può togliere
   `LOGBOOK_ADMIN_PASSWORD` dalle variabili.
5. **Deploy.** Scheda *Deployments* → i tre puntini sull'ultima riga → *Redeploy*. La build (`scripts/vercel-build.mjs`) crea le tabelle nel
   database, il primo amministratore e le festività nazionali, compila l'interfaccia e
   impacchetta il server. Dura due o tre minuti.
6. **Primo accesso.** Aprire l'indirizzo dato da Vercel, entrare con l'amministratore,
   scegliere la password nuova. Con la posta configurata, al primo accesso da ogni PC arriva
   anche il codice di 6 cifre per email.

A ogni `git push` sul ramo di produzione Vercel ripubblica da solo. I dati restano: stanno
nel database, non nel progetto.

## Entrare con le credenziali del Portale della suite

Dal 18/12/2026 Copilota online accetta le credenziali del Portale, che da internet non si raggiunge.
È il Portale che consegna a Copilota, firmati, chi può entrare e con quale impronta della password
(`server/auth/portale-online.ts`; contratto in `shared/suite/CONTRATTI.md` § 15).

1. Nel Portale, come amministratore, aprire `/api/online` e copiare `chiavePubblica` (la scrive anche
   la finestra del Portale all'avvio).
2. In *Settings → Environment Variables* mettere `PORTALE_CHIAVE_PUBBLICA` = quel valore, per
   Production, e ripubblicare.

Da quel momento:

- dalla home del Portale, **Copilota online** apre Copilota già entrati;
- dalla pagina di accesso di Copilota valgono nome utente e password del Portale.

Regole che restano:

- Il Portale non crea account: serve un account di Copilota con lo **stesso nome utente**. Ruolo e
  permessi sono quelli di Copilota.
- Una sola eccezione: **il proprietario della suite è il proprietario di Copilota**. Chi nel Portale è
  il proprietario entra nell'account di `LOGBOOK_PROPRIETARIO` anche se lì ha un altro nome utente, e
  nella pagina di accesso può scrivere l'uno o l'altro nome, con la password del Portale. Se
  `LOGBOOK_PROPRIETARIO` ha più nomi bisogna dire quale: variabile `LOGBOOK_PROPRIETARIO_PORTALE` =
  il nome utente di Copilota del proprietario della suite (deve essere uno di quelli).
- La password propria di Copilota resta valida.
- Un amministratore, la prima volta da ogni PC, entra dalla pagina di accesso con il codice via email.
  Dopo, da quel PC, entra direttamente dal Portale per 30 giorni.
- Senza la variabile tutto questo è spento e l'accesso è quello di prima.

## Password dell'amministratore persa

1. In *Settings → Environment Variables* mettere `LOGBOOK_ADMIN_USERNAME`,
   `LOGBOOK_ADMIN_PASSWORD` (nuova, almeno 12 caratteri con lettere e numeri) e
   `LOGBOOK_ADMIN_REIMPOSTA` = `1`. `LOGBOOK_PROPRIETARIO` deve avere lo stesso nome utente.
2. *Deployments → Redeploy*. La build reimposta la password di quell'account (o lo crea) e
   chiude le sue sessioni.
3. Entrare: Copilota chiede subito una password nuova. Con `LOGBOOK_ADMIN_DEFINITIVA` = `1`
   la password scritta nella variabile vale invece come definitiva e non viene chiesto nulla.
4. **Togliere `LOGBOOK_ADMIN_REIMPOSTA`** (e `LOGBOOK_ADMIN_PASSWORD`) dalle variabili,
   altrimenti ogni build rimette quella password.

## Da sapere

- **Dati dei dipendenti.** La funzione gira a Francoforte (`regions: fra1`) e il database
  va creato nella stessa regione: i dati restano nell'Unione europea.
- **Dati di esempio.** Dopo il primo accesso, in *Impostazioni → Dati del programma* il
  proprietario li carica con un pulsante e li cancella con "Cancella tutti i dati".
- **File fino a 20 MB (dal 26/11/2026).** I file stanno in uno store **Vercel Blob privato**
  (`copilota-documenti`, regione Francoforte): non hanno un indirizzo pubblico, li legge solo
  il server con il token `BLOB_READ_WRITE_TOKEN`, che Vercel aggiunge quando lo store è
  collegato al progetto. Per crearne uno: `vercel blob create-store <nome> --access private
  --region fra1 --environment production`. Vercel rifiuta le richieste oltre 4,5 MB, quindi
  il browser manda i file grandi a parti da 3 MB e il server li ricompone e li controlla.
  Senza store collegato Copilota torna a tenere i file nel database, con il tetto di 4 MB.
  Piano gratuito: 1 GB di spazio; superati i limiti lo store si blocca fino al mese dopo.
- **Copie di sicurezza.** Neon permette di riportare il database a un momento precedente
  (*Restore*): nel piano gratuito per poche ore, nei piani a pagamento per giorni. Prima di
  "Cancella tutti i dati" su Vercel **non** parte la copia automatica che c'è sul PC.
- **Modifiche allo schema.** A ogni build la struttura del database si allinea allo schema
  con `prisma db push`. Se una modifica farebbe perdere dati la build si ferma senza toccare
  nulla, e va decisa a mano.
- **Limite per indirizzo.** Il blocco progressivo dei tentativi (10 errori, poi 5, 10, 20
  minuti…) sta nel database e vale ovunque. Il limite in più "30 tentativi per indirizzo"
  resta nella memoria di ogni processo: su Vercel è meno preciso.
- **Solo `main` pubblica.** `vercel.json` (`git.deploymentEnabled`) spegne le pubblicazioni
  di anteprima del ramo di lavoro `feat/estrazione-dms`: ogni anteprima rifaceva la build, e
  la build allinea la struttura del database. Con un solo database, una modifica allo schema
  ancora in lavorazione lo avrebbe toccato prima di arrivare su `main`.
  Dal 10/12/2026 vale per **tutti i rami**, non solo per quello di lavoro: il 04/12 e il 07/12 i
  rami di Dependabot e `feat/skytower-link-condivisi` avevano fatto partire build di anteprima
  sul database vero (perché `DATABASE_URL` vale anche per l'ambiente Preview). Due freni:
  `ignoreCommand` in `vercel.json` salta ogni build che non è di produzione, e
  `scripts/vercel-build.mjs` si ferma se `VERCEL_ENV` non è `production`.
- **SkyTower.** Il collegamento funziona solo se SkyTower è raggiungibile da internet: dal
  server di Vercel `http://127.0.0.1:8100` non esiste.

## Provare in locale il pacchetto

Serve un PostgreSQL raggiungibile (anche quello di Neon):

```bash
# PowerShell: $env:DATABASE_URL = "postgres://…"
DATABASE_URL=postgres://utente:password@host/db npm run vercel-build   # crea .vercel/output
DATABASE_URL=postgres://utente:password@host/db npm run vercel-prova   # http://127.0.0.1:5298
```

Attenzione: la build rigenera il client del database per PostgreSQL. Per tornare a lavorare
in locale su SQLite: `npm install` (senza `DATABASE_URL` impostata).
