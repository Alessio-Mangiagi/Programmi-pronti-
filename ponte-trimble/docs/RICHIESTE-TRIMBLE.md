<!-- "><(((º> sabusabu <º)))><" -->

<!--
  Report per chi deve parlare con Trimble/Viewpoint: cosa non funziona oggi nel Ponte Trimble
  dal lato Trimble, cosa chiedere e a chi, cosa cambia nel Ponte quando arrivano le risposte.
  Il testo in inglese pronto da mandare sta in SEGNALAZIONE-TRIMBLE.md; qui c'è il quadro in
  italiano. La storia completa delle prove è in PASSAGGIO.md, «Sessione del 22/12/2026».
-->

# Ponte Trimble: cosa non funziona e cosa chiedere a Trimble

Stato al **28/12/2026**, con una prova nuova il **29/12/2026**: uno zip di 147.460 byte caricato via API è
arrivato anche lui a 0 byte. Cosa dicono documentazione e link su questo problema:
[VERIFICA-FILE-VUOTI-VIEWPOINT.md](VERIFICA-FILE-VUOTI-VIEWPOINT.md).

## In breve

| # | Cosa | Stato | Di chi è il problema | Cosa chiedere |
|---|---|---|---|---|
| 1 | **Caricare file su Viewpoint con l'API** | ❌ i file arrivano a **0 byte** | Trimble/Viewpoint (API o tenant) | Perché, e se manca un passo |
| 2 | **Client OAuth per il Ponte** | ❌ non c'è | Trimble/Viewpoint deve crearlo | Registrazione del client |
| 3 | **Trimble Connect** | ⚪ mai provato, mancano le credenziali | Trimble Developer deve dare l'app | Credenziali e permessi dell'app |
| 4 | Scaricare da Viewpoint, sfogliare cartelle, creare documenti | ✅ funziona | — | — |
| 5 | Elenco commesse di **SkyTower** dal Ponte | ✅ corretto il 28/12 (era errore 502) | Interno (Ponte), **non Trimble** | — |

Il problema bloccante è il n. 1. Finché non è risolto, il **protocollo automatico resta spento**
(`PROTOCOLLO_AUTOMATICO=0`): caricherebbe solo file vuoti.

---

## 1. I file caricati con l'API arrivano vuoti

**Cosa succede.** Il Ponte carica un file con i passi indicati dallo Swagger di Viewpoint:
crea il documento → chiede l'indirizzo di caricamento → manda i byte (lo storage risponde «OK»).
Il documento compare su Viewpoint, ma il file pesa **0 byte**. Se lo apri, Excel lo dice
«danneggiato».

**Perché è colpa di Viewpoint e non del Ponte.**

- Lo **stesso file** (`Protocollo DMS 195-137-4.xlsx`, 988.725 byte) caricato **dal sito** di
  Viewpoint arriva intero. Il Ponte lo riscarica con l'API **identico all'originale**. Quindi lo
  scarico via API funziona e il tenant accetta il file: si rompe solo il caricamento via API.
- Il file caricato via API diventa «attivo» **nello stesso istante** in cui viene creato e non
  passa mai da «in elaborazione», come invece dice lo Swagger. Viewpoint non elabora i byte
  ricevuti.
- Provate anche le varianti: tipo di file dichiarato (xlsx) e caricamento a pezzi
  (l'ultimo passo, `completemultipartupload`, dà **524**: tempo scaduto lato Trimble).

**Controllo di oggi (28/12/2026).**

| Documento | Caricato da | Data | Peso su Viewpoint |
|---|---|---|---|
| `3a77de36-…-400700560062` Protocollo DMS 195-137-4 | **sito** | 23/12 | **988.725 byte** ✅ |
| `cce11fe4-…-400694811031` Protocollo DMS 195-137-4 | **API (Ponte)** | 22/12 | **0 byte** ❌ |
| `14c43210-…-400694754306` Commesse Alyante | **API (Ponte)** | 22/12 | **0 byte** ❌ |
| `1848d3a1-…-400700614983` (100.128 byte inviati) | **API (Ponte)** | 23/12 | non c'è più (404), probabilmente cancellato a mano durante la pulizia |

Dopo **5 giorni** i file sono ancora a 0 byte: non è un'elaborazione lenta.

**Cosa chiedere.**

1. Dopo il `PUT` dei byte manca un passo di «conferma» che lo Swagger non mostra?
   Oppure l'elaborazione dei caricamenti è spenta o guasta per il nostro tenant (regione EU)?
2. Il login STS (utente e password) è ammesso per i caricamenti, o i caricamenti funzionano
   solo con un token OAuth?
3. Perché `completemultipartupload` risponde 524?

**Codici da dare al supporto** (richieste `bloburl` finite in errore 500):
`9850e6f5-58ea-4a6e-ac99-3ecbed1c5fd4`, `45ba6e41-226f-4ddd-936c-30fb45c8f6fd`,
`7d37a061-4193-4a65-ae4f-046328906055`, `08471f30-8a1b-4383-bdad-ca5159be9d0e`.

## 2. Un client OAuth tutto nostro

**Perché serve.** Forse con un token OAuth il caricamento funziona (domanda 2 del punto 1). Per
provarlo serve un client OAuth registrato per il Ponte. Quello del sito (`vfpweb-eu`) rifiuta
giustamente qualsiasi indirizzo di ritorno che non sia il suo: provati 4 indirizzi, sempre
`Invalid redirect_uri`.

**Cosa chiedere** (stessa mail del punto 1, a Viewpoint):

- un client OAuth **Authorization Code + PKCE**, scope `openid offline_access vfp.fullaccess`;
- indirizzo di ritorno `http://localhost:3011/api/vfp/ritorno`. Se il Ponte dovrà girare su un
  server, chiedere anche quello: il nome della macchina va deciso prima;
- conferma dell'indirizzo per il token (pensiamo `https://identity-eu.team.viewpoint.com/connect/token`);
- se il client ha un segreto (`client_secret`) o è «pubblico».

## 3. Trimble Connect (seconda priorità)

Il Ponte sa già caricare su Trimble Connect, ma **non è mai stato provato**: nel `.env` mancano
`TRIMBLE_CLIENT_ID` e `TRIMBLE_CLIENT_SECRET`. Va chiesto a **Trimble Developer / Trimble Identity**
(non al supporto di Viewpoint):

- registrazione di un'applicazione con indirizzo di ritorno `http://localhost:3011/api/trimble/ritorno`
  (quello del `.env`) e conferma dello **scope**: oggi il `.env` usa `openid connect`;
- se le credenziali valgono per la **Core API 2.0** (`app21.connect.trimble.com`) o solo per la
  versione nuova (`eu.api.trimble.com/connect/v2`);
- se caricare un file con lo stesso nome crea una **nuova versione** o un doppione.

Non è urgente: oggi la destinazione dei caricamenti è Viewpoint.

## 4. Cosa funziona già (da dire a Trimble, così non lo ricontrollano)

- Login STS su `https://eu-api.vfp.trimble.com/STS`, con rinnovo del token.
- Sfogliare progetti e cartelle, creare cartelle e documenti.
- Scaricare documenti: identici all'originale, stessa impronta SHA-256.

## 5. Non è un problema di Trimble: SkyTower

Dal 23/12 nei log del Ponte compare:
`GET /api/estrazione/cartelle?sistema=skytower -> 502: Nessun utente SkyTower dell'organizzazione
della suite a cui attribuire l'azione`. **Risolto il 28/12/2026** dentro il Ponte: la pagina
Estrazione SQL mandava a SkyTower solo lo username, senza l'email del Portale, e SkyTower non
trovava l'utente. Ora la manda, come fa già la pagina Trasferimento. Non riguarda Trimble.

---

## Come mandare la richiesta

1. Aprire [SEGNALAZIONE-TRIMBLE.md](SEGNALAZIONE-TRIMBLE.md): c'è il testo in inglese pronto,
   con i punti 1 e 2.
2. Completare mittente e azienda tra parentesi quadre.
3. Mandarlo a **support@4projects.com**, oppure aprire un ticket dal portale di assistenza Trimble.
4. **Non allegare file HAR**: contengono cookie e token della propria sessione di Viewpoint. Se
   chiedono un file di prova, va bene `Protocollo DMS 195-137-4.xlsx`.
5. Il punto 3 (Connect) va in una richiesta separata a Trimble Developer, quando servirà.

## Quando arriva la risposta

| Risposta di Trimble | Cosa fare nel Ponte |
|---|---|
| «Manca un passo dopo il PUT» | Aggiungerlo in `mandaFile` / `putDiretto` di `src/trimble/vfp.js`, poi caricamento di prova nella commessa «Per testare processi solo ADMIN» |
| «Guasto loro, risolto» | Rifare un caricamento di prova e ricontrollare il peso del file con l'API |
| Arriva il client OAuth | Nel `.env`: `VFP_ACCESSO=trimble`, `VFP_CLIENT_ID`, eventuale `VFP_CLIENT_SECRET`, `VFP_TOKEN_URL`; riavviare il Ponte, «Accedi a Viewpoint», caricamento di prova |
| Dopo un caricamento di prova **pieno** | Accendere `PROTOCOLLO_AUTOMATICO=1` e riavviare il Ponte |
