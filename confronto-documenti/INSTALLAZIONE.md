<!-- "><(((º> sabusabu <º)))><" -->
# Installazione — Confronto Documenti

Quattro modi di averla, dal più semplice al più esteso. Per l'uso quotidiano
vedi [GUIDA_UTILIZZO.md](GUIDA_UTILIZZO.md).

| Modo | Per chi | Login | Documenti |
|------|---------|-------|-----------|
| [0. Versione autonoma](#0-versione-autonoma-da-inviare) | un collega senza suite né Python | nessuno | restano sul suo PC |
| [1. PC singolo](#1-pc-singolo) | una persona | nessuno o portale | restano sul PC |
| [2. Server in ufficio](#2-server-in-ufficio-rete-interna) | più colleghi in rete | nessuno o portale | restano in azienda |
| [3. Docker / cloud](#3-docker-e-cloud) | accesso da fuori ufficio | password | passano dal server cloud |

---

## 0. Versione autonoma (da inviare)

Una cartella zip che si manda a un collega: estrae, doppio clic su
`Confronto Documenti.exe`, si apre la pagina nel browser. Sul suo PC **non
serve niente**: né la suite, né il portale, né Python, né Tesseract, né la rete.

**Costruirla** (su un PC con il repository, `Installa.bat` già lanciato e
Tesseract installato con l'italiano):

```bat
build-autonomo.bat
```

Risultato: `dist\Confronto-Documenti-autonomo.zip` (circa 160 MB), da inviare
così com'è. Dentro: `Confronto Documenti.exe`, `_internal\` (il programma),
`Tesseract-OCR\` (OCR in italiano e inglese) e `LEGGIMI.txt` con le istruzioni
per chi lo riceve (testo in `LEGGIMI-autonomo.txt`). Variabili della build:
`BUILD_PYTHON`, `TESSERACT_DIR` (vedi l'intestazione di `build-autonomo.bat`).

**Come si comporta** (lo decide `autonomo.py`, punto d'ingresso dell'exe):

| Cosa | Nella versione autonoma |
|------|-------------------------|
| Login | Spento (`COSEDIL_SSO=off`); una `CONFRONTO_PASSWORD` nell'ambiente viene ignorata. |
| Rete | Ascolta solo su `127.0.0.1`: non è raggiungibile dagli altri PC. |
| Porta | `5001`; se è di un altro programma, la prima libera fino a `5020`. |
| Già aperto | Un secondo doppio clic non avvia un altro programma: riapre la pagina. |
| Dati | Storico e cache OCR in `%LOCALAPPDATA%\Confronto Documenti` (o `CONFRONTO_DATI`). |
| PDF firmati `.p7m`, `.tsd`, `.m7m` | Estrae il documento e legge firmatari e data della marca temporale, **senza verificare né firma né marca** (`busta_autonoma.py`): in pagina e nei report compare «Firma non verificata». I PDF con la firma dentro si confrontano come PDF qualunque (nessuna scheda della firma); la firma staccata `.p7s` si rifiuta come nella versione della suite. |
| Chiusura | Si chiude la finestra nera del programma. |

Per avere anche la verifica completa delle firme si può copiare accanto all'exe
la cartella `shared\firma` (`shared\firma\copia-motore.bat`): se c'è, il
programma usa quella, ma sul PC servono Python 3.12 e la rete la prima volta.

L'exe non ha una firma commerciale: al primo avvio Windows SmartScreen può
mostrare «PC protetto da Windows» (*Ulteriori informazioni* → *Esegui
comunque*); è scritto anche nel `LEGGIMI.txt`.

**Prova prima di inviare:** estrarre lo zip in una cartella nuova, avviare
l'exe, confrontare due PDF e due scansioni. Si può provare anche senza
costruire: `.venv\Scripts\python.exe autonomo.py`. Test: `tests/test_autonomo.py`.

`build-exe.bat` (più sotto) resta per l'exe dei PC **dentro** la suite: lì il
login del portale è attivo e le firme si verificano col motore comune.

---

## 1. PC singolo

1. Installa **Python 3.10+** (spunta *Add Python to PATH*) e **Tesseract OCR**
   con la lingua italiana (`C:\Program Files\Tesseract-OCR`).
2. Doppio clic su **`Installa.bat`**: crea `.venv`, installa le dipendenze e il
   collegamento *Confronto Documenti* sul Desktop.
3. Avvio: collegamento sul Desktop (`avvia.vbs`) oppure
   `Avvia con console.bat` (con il log a video). Si apre `http://localhost:5001`.

Senza il portale Suite Cosedil serve `COSEDIL_SSO=off`: vedi
[USO_SENZA_PORTALE.md](USO_SENZA_PORTALE.md).

**Tesseract portabile** (PC senza Tesseract installato, anche con l'exe):
copia la cartella `Tesseract-OCR` di un'installazione esistente accanto a
`server.py` o all'exe; viene usata per prima.

---

## 2. Server in ufficio (rete interna)

Un PC o server Windows sempre acceso; i colleghi aprono l'indirizzo dal browser.

1. Sul server: passo 1 e 2 del PC singolo (Python, Tesseract, `Installa.bat`).
2. PowerShell **come amministratore**, nella cartella `confronto-documenti`:

   ```powershell
   .\installa-server-rete.ps1                # porta 5001, senza login
   .\installa-server-rete.ps1 -ConLogin      # con il login del portale
   .\installa-server-rete.ps1 -Porta 8085    # altra porta
   ```

   Crea l'attività pianificata *Confronto Documenti (rete)* (parte all'avvio
   di Windows, anche senza nessuno collegato, e si riavvia da sola), apre la
   porta nel firewall solo per le reti di dominio/private, avvia il server e
   stampa gli indirizzi da dare ai colleghi, es. `http://NOMEPC:5001`.
3. Log: `logs\server-rete.log`. Rimozione: `.\installa-server-rete.ps1 -Rimuovi`.

Senza `-ConLogin` chiunque sia nella rete interna può usare l'app. Ognuno vede
nello **Storico** solo i confronti fatti dal proprio browser.

---

## 3. Docker e cloud

Il `Dockerfile` contiene Python, Tesseract (italiano e inglese) e l'app; il
login del portale è spento e l'accesso si protegge con una **password**.

### Con Docker (server Linux o PC con Docker Desktop)

```bash
cd confronto-documenti
CONFRONTO_PASSWORD=una-password-lunga docker compose up -d --build
```

Poi `http://<server>:8080` (utente `cosedil`, la password scelta). I dati
(cache OCR e storico) stanno nel volume `confronto-dati`. Se il server è
raggiungibile da internet, mettilo dietro un proxy HTTPS (Caddy, nginx,
Traefik): con HTTP la password viaggia in chiaro.

### Su un servizio cloud (Render, Railway, Fly.io…)

1. Nuovo servizio *da Dockerfile* collegato al repository, cartella
   **`confronto-documenti`**.
2. Porta **8080** (o la variabile `PORT` che il servizio imposta da solo).
3. Variabili: `CONFRONTO_PASSWORD` (obbligatoria), eventualmente le altre
   della tabella sotto.
4. Un **disco persistente** montato su `/data`, altrimenti storico e cache si
   perdono a ogni riavvio.
5. HTTPS lo danno i servizi stessi. Controllo di salute: `/healthz`.

Risorse consigliate: 2 CPU e 2 GB di RAM per `CONFRONTO_MAX_PARALLELI=2`.
L'OCR delle scansioni usa molta CPU: con piani piccoli i confronti sono lenti.

> **Riservatezza.** Online i contratti e i computi passano da un server
> esterno. Vanno usati solo servizi e regioni approvati dall'azienda (es. data
> center UE) e una password lunga e non riutilizzata.

**Perché non Vercel:** l'app ha bisogno di un processo sempre acceso
(confronti in background, coda, storico su disco) e di Tesseract installato;
le funzioni di Vercel durano il tempo di una richiesta e hanno limiti stretti
su file caricati e durata.

---

## Variabili d'ambiente

| Variabile | Default | A cosa serve |
|-----------|---------|--------------|
| `HOST` | `127.0.0.1` (`0.0.0.0` in rete e Docker) | Indirizzo di ascolto. |
| `PORT` | `5001` (`8080` in Docker) | Porta. |
| `COSEDIL_SSO` | `on` (`off` in Docker e in rete senza login) | Login del portale Suite Cosedil. Con `off` la cartella `shared/` non serve. |
| `CONFRONTO_PASSWORD` | vuota | Se impostata, utente e password su tutte le pagine (HTTP Basic). Chi arriva dal portale con la sua sessione non la deve scrivere: un solo login nella suite (09/11/2026). |
| `CONFRONTO_UTENTE` | `cosedil` | Utente per la password. |
| `CONFRONTO_DATI` | cartella dell'app (`/data` in Docker) | Dove stanno cache OCR (`.ocr_cache`) e storico (`storico`). |
| `CONFRONTO_STORICO_GIORNI` | `30` | Dopo quanti giorni lo storico viene cancellato. |
| `CONFRONTO_MAX_PARALLELI` | `2` | Confronti eseguiti insieme; gli altri aspettano in coda. |

## PDF firmati digitalmente (.p7m, .tsd, .m7m, PDF firmati dentro)

I documenti firmati si aprono col motore comune della suite `shared/firma`
(client `busta.py`, nessuna libreria nuova in questo programma): `apri_busta` in
`server.py` estrae il documento, lo confronta come gli altri e mette nel job
`firma_a` / `firma_b` (esito `valida` | `non valida` | `da verificare`, riepilogo,
formato, firmatari, marche temporali) e `firma_nota` (confronto fra le due firme),
anche nello storico e nei report. Formati (voce 122 del 01/12/2026):

| File | Cosa fa il programma |
|------|----------------------|
| `.p7m` (busta CAdES, anche annidata o in base64) | estrae il documento e verifica le firme |
| `.tsd`, `.m7m` (busta con la marca temporale accanto, Dike/ArubaSign) | come il `.p7m`; la marca vale come data certa anche per le firme dentro |
| PDF con la firma dentro (PAdES) | confronta il PDF così com'è e verifica le firme; se il motore non è pronto o dà errore il confronto si fa lo stesso e la scheda della firma dice perché non è stata letta |
| `.p7s` (firma staccata) | rifiutato con «Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m oppure il PDF» (il confronto prende un file per lato) |
 La verifica è completa (catena fino agli elenchi eIDAS europei e AgID,
revoca OCSP/CRL, marca temporale): vedi `shared/firma/README.md` e
`shared/suite/CONTRATTI.md` §10. Installazione: `shared\firma\installa.bat`, che
`avvia.vbs` e `Avvia con console.bat` lanciano da soli se `shared/firma/.venv`
manca. Variabili del motore: `FIRMA_ELENCHI`, `FIRMA_ELENCHI_ORE`,
`FIRMA_CACHE_DIR`, `FIRMA_ANCORE_EXTRA`, `FIRMA_PYTHON`, `FIRMA_DIR`. Se il programma
parte senza i suoi script (servizio, exe) e `.venv` del motore manca, la prima busta
avvia da sola `installa.bat` in disparte e risponde "riprovare fra qualche minuto".

**Exe (PyInstaller).** `build-exe.bat` costruisce `dist\ConfrontaPDF.exe` e gli copia
accanto il motore in `dist\shared\firma` (`shared\firma\copia-motore.bat`): si
distribuisce la cartella `dist` intera. L'exe importa `busta.py` da quella cartella (o da
`FIRMA_DIR`); sul PC di destinazione per le buste firmate serve Python 3.12 e la rete la
prima volta (`shared\firma\installa.bat`, o lo fa l'exe da solo alla prima busta). Senza la
cartella `shared\firma` accanto le buste `.p7m`, `.tsd` e `.m7m` danno un messaggio che dice
di copiarla e i PDF firmati dentro si confrontano senza la scheda della firma; il resto del
confronto funziona. Docker: la cartella `shared/` non c'è, le buste rispondono con lo stesso
messaggio.

## Dati salvati

- **File caricati:** cancellati a fine confronto.
- **Storico:** testo estratto, differenze, anteprime e revisione di ogni
  confronto, per 30 giorni, in `<CONFRONTO_DATI>/storico`. Si elimina un
  confronto dallo Storico dell'app; per svuotare tutto basta cancellare la
  cartella `storico`.
- **Cache OCR:** testo letto dalle scansioni, per rifare subito i confronti
  già fatti; si pulisce da sola dopo 30 giorni.

Backup: basta copiare la cartella dati (volume `/data` in Docker).

## Chiamate dalle altre app della suite

`POST /api/compare` e `GET/PUT/DELETE /api/jobs/...` accettano, al posto della
sessione del portale, il **token di servizio** di `shared/suite` (header
`X-Suite-Token`, con `X-Suite-Utente`/`X-Suite-Nome` per attribuire il confronto):
così SkyTower confronta una revisione con la precedente senza cookie. Anche da
qui si possono mandare buste `.p7m`, `.tsd`, `.m7m` e PDF firmati dentro: il job risponde
con `firma_a`/`firma_b` (un `.p7s` riceve 400 col messaggio della firma staccata). Vale solo per
quelle rotte (`PERCORSI_SUITE` in `server.py`); senza token resta il gate SSO di
sempre (401 se non loggati, 503 portale spento) e, se impostata, la
`CONFRONTO_PASSWORD`. Con `COSEDIL_SSO=off` non cambia niente. Il confronto fatto
si apre nell'interfaccia con `/?job=<job_id>#results`.
