<!-- "><(((º> sabusabu <º)))>< -->
# DDT e Magazzino — versione cloud (Vercel)

Copia separata di **DDT e Magazzino** della Suite Cosedil, fatta per girare su **Vercel** con un
database **Postgres** (Neon). È un progetto a sé: non dipende dal Portale né dagli altri programmi
della suite e ha un proprio **accesso singolo**: un login per DDT e Magazzino, con gli account
concessi dall'amministratore.

## Cosa fa

- **Lettore DDT**: si sceglie il tipo di documento, il prompt si copia e si apre Claude.ai; lì si
  allega il PDF; la risposta JSON si incolla nella pagina, si controlla e diventa un **Excel**. Il DDT
  resta archiviato nella commessa e **carica subito il magazzino**, a nome di chi l'ha salvato.
  Ci sono anche archivio, controllo dei doppioni, paniere (più estrazioni in un Excel), fornitori,
  WBS / SAL / KPI e il costruttore di prompt.
- **Magazzino**: ricerca con **archivio condiviso** (per ogni articolo in quali magazzini e cantieri si
  trova e quanto; per ogni mezzo dove sta e se è libero), **scadenze e manutenzioni dei mezzi** (data o
  ore motore, ricorrenti, in plancia con i noli in scadenza), **archivio dei mezzi** (registro degli interventi
  anche da Excel, documenti in PDF o foto), **rapporti** in Excel o da stampare (giacenze,
  movimenti, inventari, scadenze), **prelievi anche senza segnale** (salvati sul telefono, inviati da soli
  quando torna la rete, mai doppi), giacenze per ubicazione, movimenti (carico, scarico, trasferimento, rettifica,
  inventario), **prelievo del materiale usato** da un selettore, mezzi propri e a nolo con foto e
  storico, scansione di codici a barre e QR, etichette da stampare, grafici dei flussi, registro di
  chi ha fatto cosa.
- **Accesso singolo**: un login per DDT e Magazzino. Gli account li crea l'amministratore (password
  temporanea, al primo accesso la persona ne sceglie una sua) oppure le persone li **chiedono** dalla
  pagina di accesso: all'amministratore arriva un'email, lui approva scegliendo le commesse o rifiuta.
  Nessuno entra senza la sua approvazione. Chi ha dimenticato la password ne chiede una nuova allo
  stesso modo (**Password dimenticata?**). Ogni movimento, ogni DDT e ogni modifica portano l'account
  che li ha fatti.

Rispetto alla suite installata in ufficio **non ci sono**: elaborazione automatica da cartelle del
server, sorveglianza delle cartelle, Ollama, verifica dei PDF firmati `.p7m`, invii a SkyTower e
InCampo, importazione dei mezzi da VFP Transfer (scelta del 13/11/2026: VFP per ora non si
sincronizza). Il PDF del DDT non passa mai dal server: si allega direttamente in Claude.ai.

## Come è fatto

| Parte | Dove | Note |
|---|---|---|
| Server | `server/` (Express 5, TypeScript) | una sola funzione Vercel: `api/index.ts` |
| Database | `server/db/` | Postgres con `pg`; in locale e nei test **PGlite** (Postgres in WebAssembly) |
| Accesso | `server/sicurezza/` | password scrypt, sessioni nel database, freno ai tentativi, controllo d'origine |
| DDT | `server/rotte/ddt.ts`, `server/servizi/` | registro consegne, Excel, prompt: copiati dal Lettore DDT |
| Magazzino | `server/magazzino/` | le rotte di `app.py` portate su Postgres |
| Pagine | `web/ddt` (React, Vite), `web/magazzino`, `web/admin` | `npm run build` le mette in `public/` |

Su Vercel ogni richiesta può arrivare a un'istanza diversa e il disco non resta: per questo sessioni,
blocchi dei tentativi, presenze e foto dei mezzi stanno tutti nel database. Le foto si rimpiccioliscono
nel browser (1600 px) prima dell'invio, perché una richiesta su Vercel non può superare 4,5 MB.

## Metterlo online su Vercel

1. **Repository**: questa cartella è un repository git a sé. Caricalo su GitHub (un repository nuovo,
   privato) oppure usa direttamente la riga di comando `vercel` dalla cartella.
2. **Progetto Vercel**: *Add New → Project*, importa il repository. Vercel legge `vercel.json`:
   build `npm run build`, cartella `public`, funzione `api/index.ts`. Non serve scegliere un framework.
3. **Database**: nel progetto, *Storage* (o *Marketplace*) → **Neon** → crea il database e collegalo al
   progetto. Vercel aggiunge da solo `DATABASE_URL` / `POSTGRES_URL`. Le tabelle si creano al primo avvio.
4. **Variabili** (*Settings → Environment Variables*), vedi `.env.example`:
   - `SESSION_SECRET`: 64 caratteri a caso;
   - `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_NOME`: il primo amministratore. La password deve
     rispettare le regole del programma (vedi Sicurezza): se è debole l'account non si crea e il log
     della funzione dice perché.
   - `RESEND_API_KEY`, `ADMIN_EMAIL` (facoltative): le email delle richieste di account, vedi sotto.
   - `ANTHROPIC_API_KEY` (facoltativa): la lettura diretta dei DDT con Claude, vedi sotto.
5. **Deploy**. Apri l'indirizzo, entra con l'amministratore, poi in **Admin**:
   crea le **commesse** e gli **account** delle persone. Il database online parte vuoto e contiene solo
   i dati reali: la demo non ci si può caricare.
6. Dopo il primo accesso puoi togliere `ADMIN_PASSWORD` dalle variabili (l'account resta).

La funzione ha `maxDuration` 60 s e 1 GB di memoria (`vercel.json`): bastano, perché la lettura del
PDF la fa Claude.ai e il server trasforma solo il JSON.
Funzione e database stanno entrambi a Francoforte (`regions: ["fra1"]` in `vercel.json`, Neon in
`fra1`): vicini fra loro e agli utenti in Italia.

## Entrare con le credenziali del Portale della suite

Dal 18/12/2026 il programma accetta le credenziali del Portale della suite Cosedil, che da internet non
si raggiunge. È il Portale che consegna qui, firmati, chi può entrare e con quale impronta della
password (`server/sicurezza/portale.ts`; contratto in `shared/suite/CONTRATTI.md` § 13 della suite).

1. Nel Portale, come amministratore, apri `/api/online` e copia `chiavePubblica` (la scrive anche la
   finestra del Portale all'avvio).
2. Su Vercel metti `PORTALE_CHIAVE_PUBBLICA` = quel valore, per Production, e ripubblica.

Da quel momento:

- dalla home del Portale, **DDT e Magazzino online** apre il programma già entrati
  (`GET /accesso/portale?b=...`, biglietto che vale 60 secondi e una volta sola);
- dalla pagina di accesso valgono username (o email) e password del Portale. Il Portale manda la copia
  degli utenti a `POST /api/portale/utenti` a ogni modifica e ogni 15 minuti.

Cosa succede agli account:

- Chi arriva dal Portale e non ha un account lo riceve al primo ingresso (nel pannello Admin compare
  con «creato da: portale»). Un amministratore del Portale nasce amministratore.
- Un utente normale nasce senza commesse: le abilita l'amministratore dal pannello Admin.
- Chi il Portale toglie dall'elenco (disattivato, o programma non più fra i suoi) viene disattivato
  alla copia successiva e la sua sessione si chiude.
- Gli account creati qui restano come sono, con la loro password: in più vale quella del Portale.

Senza la variabile tutto questo è spento e l'accesso è quello di prima.

## Controlli prima di pubblicare

Ogni push su `main` passa da due controlli: GitHub Actions (`.github/workflows/verifica.yml`: tipi, test,
build) e la build di Vercel, che esegue `npm run verifica` prima di `npm run build`. Se un test fallisce
il deploy non parte e il sito resta alla versione precedente. I test girano sempre su un database in
memoria: la configurazione spegne le variabili di produzione e il database rifiuta un Postgres vero
sotto i test.

## In locale

```bash
npm install
npm run build          # pagine in public/
cp .env.example .env   # e metti ADMIN_PASSWORD
npm start              # http://127.0.0.1:3000, database PGlite in .dati-locali/ (si ferma con Ctrl+C)
npm test               # 80 test: accesso singolo, DDT → Excel → magazzino, prelievi, permessi, demo
```

Con `DATABASE_URL` nel `.env` si lavora sul Postgres vero (anche quello di Neon). In locale non lanciare
due programmi insieme sulla stessa cartella `.dati-locali/` (ad esempio `npm run demo` col server acceso):
PGlite regge un processo alla volta.

## Dati di esempio per il cliente (solo sul PC)

Online esistono solo i dati reali. La demo si carica **solo nel database locale** del PC (PGlite in
`.dati-locali/`), per mostrare il programma in ufficio con `npm start`:

```bash
npm run demo                # riempie un magazzino locale vuoto (si rifiuta se ci sono già dati)
npm run demo -- --conta     # quante righe ci sono, senza toccare niente
npm run demo -- --azzera    # svuota il magazzino locale e ricarica la demo
npm run demo -- --svuota    # toglie la demo dal database locale
```

Con `DATABASE_URL` / `POSTGRES_URL` impostata il comando si rifiuta, e la funzione stessa rifiuta ogni
database che non sia quello locale (anche su Vercel): la demo non può finire online.

Mette le tre commesse della demo della suite (101-003, C-2024-015, 102-011), cinque ubicazioni, 26
articoli, 12 mezzi, 16 DDT nell'archivio (si vedono anche in Archivio e Fornitori) e sei settimane di
trasferimenti, prelievi, rettifiche e un inventario, con quattro persone inventate nella colonna **Chi**.
Per vedere la demo un account deve avere le tre commesse abilitate.

## Lettura diretta dei DDT con Claude

Con `ANTHROPIC_API_KEY` su Vercel, nella scheda Importa compare **Leggi il DDT con Claude**: si sceglie
il tipo di documento, si trascina il PDF (massimo 3 MB), il server lo legge con l'API di Claude
(`claude-opus-5-5`, stesso prompt dei bottoni) e si apre l'anteprima di sempre, da controllare prima di
scaricare l'Excel. La chiave resta sul server. Tetti al giorno per persona (`LETTURE_GIORNO_UTENTE`,
60) e per tutti (`LETTURE_GIORNO_TOTALE`, 400); ogni lettura va nel registro con i token e il costo
stimato. Senza chiave il riquadro non compare e resta il flusso manuale con Claude.ai.

## Richieste di account

Nella pagina di accesso, **Richiedilo** apre un modulo: nome, email, nome utente, password scelta, una
nota. La richiesta finisce in **Admin → Richieste** e, con le email configurate, all'amministratore arriva
un'email con il link al pannello. Approvando si scelgono le commesse e la persona entra subito con la
password che ha scelto; rifiutando, la password scelta si cancella.

Email con [Resend](https://resend.com) (piano gratuito: 3.000 email al mese):

1. account Resend con la tua email → *API Keys* → *Create API Key* (permesso *Sending access*);
2. su Vercel `RESEND_API_KEY` = la chiave, `ADMIN_EMAIL` = l'email dell'account Resend; nuovo deploy.

Con il mittente di prova di Resend le email arrivano solo a te. Per avvisare anche la persona quando la
approvi o la rifiuti serve un dominio verificato su Resend e `MAIL_FROM` su quel dominio; senza, il
pannello ti dice di avvisarla tu.

Difese della pagina pubblica: massimo 3 richieste per PC ogni 15 minuti e 30 in attesa in tutto, un campo
trappola contro i programmi automatici, l'elenco delle commesse mai mostrato a chi non ha un account,
il link nelle email preso dall'indirizzo ufficiale e non dalla richiesta, approvazione solo da
amministratore entrato.

## Password dimenticata

Nella pagina di accesso, **Password dimenticata?**: nome utente, nome, email, nuova password scelta.
All'amministratore arriva un'email con i dati registrati sull'account accanto a quelli scritti da chi
chiede (in evidenza se non coincidono o se l'account è di un amministratore). Approvando, la password
diventa quella scelta, le sessioni aperte si chiudono e il blocco dei tentativi si toglie; fino alla
decisione vale la vecchia. Il pannello chiede di spuntare "ho verificato che è il titolare".

- La risposta è la stessa che il nome utente esista o no: la pagina non dice quali account ci sono. I
  nomi inesistenti non generano email ma restano nel registro attività.
- L'esito va all'email **registrata** sull'account (Admin → Account → Email), mai a quella scritta nella
  richiesta: così il vero titolare si accorge di una richiesta che non ha fatto (serve il dominio
  verificato su Resend, come per le richieste di account).

## Amministratore bloccato fuori

```bash
npm run crea-admin -- a.mangiagi
```

Rimette l'account attivo e amministratore (o lo crea) con la password di `ADMIN_PASSWORD`, oppure con
una temporanea stampata a schermo; chiude le sue sessioni e toglie il blocco dei tentativi. Con
`DATABASE_URL` di Neon nel `.env` agisce sul programma online.

## Sicurezza

Controllo del 16/11/2026: vedi [docs/SICUREZZA.md](docs/SICUREZZA.md).

- Password con scrypt e sale; tempo di risposta uguale per account esistenti e no.
- Password di almeno 10 caratteri, non solo cifre, almeno 4 caratteri diversi, senza il nome utente,
  non tra le più usate. Vale per tutti, amministratore compreso.
- 5 errori dallo stesso PC bloccano quel nome utente per 15 minuti, 30 errori bloccano il PC.
- Cookie di sessione `HttpOnly`, `SameSite=Lax`, `Secure` su Vercel; nuovo id a ogni login.
- Password cambiata, account disattivato o ruolo cambiato: le sessioni aperte si chiudono subito.
- Scritture solo dalle pagine del programma (Content-Type JSON, Origin, Sec-Fetch-Site).
- CSP senza JavaScript inline; dai CDN solo le cartelle delle librerie usate; dati mai in cache.
- **DDT**: un utente vede e usa solo le commesse che l'amministratore gli ha abilitato.
- **Magazzino**: è unico per l'impresa, come nella suite: chi ha un account vede tutte le ubicazioni
  (deposito e cantieri) e registra movimenti a proprio nome; eliminare e amministrare resta agli admin.
  Gli account **"solo i suoi cantieri"** vedono e usano solo le ubicazioni delle loro commesse: lista di
  permesso in `server/magazzino/limitati.ts`, ogni rotta non elencata risponde 403.
- I prompt personalizzati li modifica o cancella solo chi li ha creati (o un amministratore).
- Nessuno può togliersi da solo i privilegi né lasciare il programma senza amministratori.
