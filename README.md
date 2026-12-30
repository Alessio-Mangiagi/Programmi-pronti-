# Suite Cosedil

Monorepo della suite di strumenti interni Cosedil. Il **Portale** (`portale/`) è il server centrale in LAN che autentica gli utenti e avvia le altre app, che vivono come cartelle sorelle (il server usa `ROOT = ..`).

Ogni cartella ha il nome dell'app, e sul server lo stesso nome diventa il suo indirizzo
(vedi [Indirizzi sul server](#indirizzi-sul-server)).

| Cartella = sottodominio | App | Porta | Tipo |
|---|---|---|---|
| `portale/` | Portale Suite — login, avvio app, amministrazione | 8080 | Node.js zero-dip |
| `lettore-ddt/` | Lettore DDT — documenti di trasporto da PDF a Excel | 5050 | Node.js |
| `analista-dati/` | Analista Dati — domande sui dati, risposte con AI | 5170 | Node.js + AI |
| `confronto-documenti/` | Confronto Documenti — differenze fra due documenti | 5001 | Python |
| `ocr-documenti/` | OCR Documenti — testo da scansioni, estrazione contratti | 5179 | Node.js + OCR |
| `scadenzario/` | Scadenzario — scadenze e adempimenti | 5180 | Python |
| `verifica-requisiti/` | Verifica Requisiti — ricerca e checklist sui documenti (riservata) | 5185 | Node.js + OCR |
| `incampo/` | InCampo — gestione cantiere: planimetrie, moduli, task; web e app mobile | 5190 | Python + React |
| `skytower/` | SkyTower — CDE ISO 19650: documenti e revisioni di commessa, approvazioni, RFI (riservata) | 5195 | Python + React |
| `magazzino-operativo/` | Magazzino Operativo — giacenze materiali e posizione mezzi con codice a barre, alimentato dai DDT | 5200 | Python |
| `timbri-vfp/` | Timbri per VFP — da PNG a timbro `.stamp` per le annotazioni di VFP (riservata) | 5205 | HTML + Node.js zero-dip |
| `ponte-trimble/` | Ponte Trimble — PCQ, computi e SAL da PDF a Trimble (solo admin) | 3011 | Node.js |
| `auguri/` | Auguri — compleanni su WhatsApp (solo admin) | 3000 | Node.js |
| `Logbook/` (`logbook`) | Logbook — ore e presenze dei dipendenti, ferie/permessi, import/export Excel; login proprio | 5210 | Node.js + React |
| `ddt-magazzino-cloud/` | DDT e Magazzino cloud — versione online su Vercel di Lettore DDT e Magazzino, con database Postgres; non la avvia il Portale | — | Node.js + React (Vercel) |

Gli `id` interni del registro (`ddt`, `agente`, `confronta`, `ocr`, `trimble`...) non sono
cambiati col rinomino delle cartelle: sono chiavi salvate nei dati del portale (utenti,
regole IP, avvio a caldo) e nel gate SSO.

`shared/` non è un'app: contiene il codice comune.

| Cartella | Cosa c'è |
|---|---|
| `shared/sso/` | Il gate SSO montato da tutte le app (vedi `shared/sso/README.md`) |
| `shared/node/` | Utilità comuni alle app Node: lock di istanza unica, configurazione di winston |
| `shared/avvisi/` | Avvisi dei programmi per gli admin del Portale (vedi `shared/avvisi/README.md`) |
| `shared/suite/` | Dialogo fra le app: token di servizio, chiamate (Python e Node), registro delle commesse, contratti comuni (`shared/suite/CONTRATTI.md`, `README.md`) |
| `shared/avvia/` | Script di avvio condivisi |

`shared/` **non ha un `node_modules` proprio**: quello che sta lì dentro usa solo
moduli core di Node. È il motivo per cui `shared/node/logger.js` costruisce le
*opzioni* di winston invece del logger — il modulo winston glielo passa l'app.
I file sono CommonJS con un `.d.ts` accanto, così le app TypeScript li importano
tipizzati senza doverli compilare (`import ... from '../../shared/node/...'`).

## Avvio

Vedi `portale/README.md` e `portale/guida.md`. In breve: `portale/avvia.vbs` avvia il server centrale; le altre app vengono lanciate dal Portale on-demand o "a caldo" (`data/warm.json`).

## Indirizzi sul server

In locale e in LAN ogni app risponde su `http://<host>:<porta>`. Sul server, dietro il
reverse proxy, ogni app ha un indirizzo col proprio nome:

| Indirizzo | App |
|---|---|
| `https://portale.<dominio>` | Portale |
| `https://lettore-ddt.<dominio>` | Lettore DDT |
| `https://analista-dati.<dominio>` | Analista Dati |
| `https://confronto-documenti.<dominio>` | Confronto Documenti |
| `https://ocr-documenti.<dominio>` | OCR Documenti |
| `https://scadenzario.<dominio>` | Scadenzario |
| `https://verifica-requisiti.<dominio>` | Verifica Requisiti |
| `https://incampo.<dominio>` | InCampo |
| `https://skytower.<dominio>` | SkyTower |
| `https://magazzino-operativo.<dominio>` | Magazzino Operativo |
| `https://timbri-vfp.<dominio>` | Timbri per VFP |
| `https://ponte-trimble.<dominio>` | Ponte Trimble |
| `https://logbook.<dominio>` | Logbook |

Si attiva con una sola variabile, letta dal portale e dal Caddyfile:

```bat
setx /M SUITE_DOMINIO esempio.lan
caddy run --config deployCaddyfile
```

Cosa cambia con `SUITE_DOMINIO` impostata:

- i link del portale puntano a `https://<cartella>.<dominio>`;
- il cookie di sessione è emesso per tutto il dominio (`Domain=`, `Secure`), così arriva
  anche alle app;
- le app avviate dal portale ascoltano solo su `127.0.0.1` (le espone Caddy) e mandano
  al login su `https://portale.<dominio>` (`COSEDIL_PORTAL_PUBBLICO`); la verifica della
  sessione resta in locale su `localhost:8080`;
- il portale crede a `X-Forwarded-For` solo per le connessioni che arrivano dal proxy
  locale;
- si entra **solo** dall'indirizzo pubblico: da `http://localhost:8080` il browser
  scarta il cookie di dominio.

Serve un record DNS wildcard `*.<dominio>` verso il server e, con `tls internal`, il
certificato radice di Caddy installato sui PC (vedi `deploy/Caddyfile`). Un'app avviata
fuori dal portale (servizio, Attività pianificata) va lanciata con
`COSEDIL_PORTAL_PUBBLICO=https://portale.<dominio>` e `HOST=127.0.0.1`.

<!-- "><(((º> sabusabu <º)))><" -->

Il test `portale/dominio.test.js` controlla che il Caddyfile abbia un blocco, con la porta
giusta, per ogni app del registro.

## Accesso alle app

Nessuna app si apre senza il login del Portale: ognuna monta il gate `shared/sso`, che
verifica il cookie di sessione contro `<portale>/api/verify`. Conseguenze pratiche:

- **Portale spento = app chiuse** (503). È il default; su un PC singolo, dove l'app deve
  restare usabile da sola, si imposta `COSEDIL_SSO_FAIL=open`.
- **In sviluppo** si toglie di mezzo il gate con `COSEDIL_SSO=off`.
- **InCampo** ha anche un suo login: il gate controlla solo le pagine web, le API restano
  al JWT di InCampo perché l'app mobile il cookie del portale non ce l'ha. Dopo il
  portale si entra con l'account InCampo (`incampo/README-SUITE.md`).
- **SkyTower** non monta il gate SSO: è multi-azienda e ha un login suo (JWT, MFA,
  isolamento per riga nel database). Dal portale si apre, poi si entra con l'account
  SkyTower. In locale gira in modalità sviluppo (`cde dev`: Postgres embedded, S3
  emulato in memoria, dati demo; vedi `skytower/README.md`).
- **Auguri** è riservata agli admin del portale, e lo impone l'app stessa: il
  flag `adminOnly` nel registro del portale nasconde solo la card.

## Una suite sola: come le app lavorano insieme

Le app si parlano direttamente (chiamate HTTP sulle porte del registro, stesso
server) con il modulo condiviso `shared/suite/` (`suite_link.py` per Python,
`suite_link.js` per Node). Le rotte riservate alle altre app (`/api/suite/...`)
sono protette da un token di servizio: `SUITE_TOKEN` nell'ambiente, oppure il file
`shared/suite/.token` creato da solo alla prima chiamata (fuori da git). Le regole
comuni stanno in `shared/suite/CONTRATTI.md`; in breve:

- **Un utente solo.** Chi entra nel portale entra anche in InCampo e SkyTower:
  le due app riconoscono l'utente dall'email che il portale dà (impostata nella
  pagina Utenti o `<username>@SUITE_EMAIL_DOMINIO`) e, se manca, lo creano al volo
  (`POST /auth/portale`).
- **Una commessa sola.** Il registro delle commesse (`shared/suite/commesse.json`,
  curato dalla pagina *Commesse* del portale, importabile dalle app) dà il
  **codice commessa aziendale** (es. `101-003`) che InCampo, SkyTower, Magazzino,
  Lettore DDT, Scadenzario e VFP Transfer usano per riconoscere la stessa commessa:
  nei form c'è un menu a tendina, non testo libero.
- **Una lista di cose da fare.** La home del portale raccoglie da ogni app
  (`/suite/da-fare`) task InCampo, documenti SkyTower, scadenze, mezzi fermi:
  clic → la pagina giusta.
- **Un archivio solo: SkyTower.** Il Lettore DDT ci manda i PDF dei DDT; VFP
  Transfer lo usa come DMS (`DMS_TIPO=skytower`) per estrarre e per archiviare le
  pratiche mezzi, e ci manda gli allegati della posta (`MAIL_SKYTOWER=1`);
  InCampo ci manda i moduli e ne prende le planimetrie; il Magazzino i report.
  Dentro SkyTower una revisione si confronta con la precedente (Confronto
  Documenti) e si verifica con una checklist (Verifica Requisiti).
- **Scadenze da sole.** Lo Scadenzario legge le pratiche mezzi di VFP Transfer:
  fine nolo, assicurazione, verifiche, white list diventano scadenze.
- **Analista Dati** interroga Magazzino, InCampo, SkyTower e Scadenzario con dati
  vivi; **Ponte Trimble** prende i PDF da SkyTower invece dell'upload.

Dettagli per app nei rispettivi README; cosa si scambiano InCampo, SkyTower e
Magazzino: `shared/suite/README.md`.

## Indirizzi di ascolto

Le app ascoltano su `127.0.0.1` di default. Il Portale passa il proprio `HOST` a quelle
che avvia: se sta in LAN (`HOST=0.0.0.0`) le app si legano da sole dove i browser degli
altri PC le cercano. Non serve configurarle una per una, e a proteggerle c'è il gate SSO.

Fanno eccezione, e restano sempre in locale, i backend che parlano solo col proprio
frontend: OCR Documenti (3007, `OCR_BIND_HOST`) e Analista Dati (3001, `BIND_HOST`).

**Firewall del server.** `firewall-suite.ps1` apre le porte della suite solo verso la rete
interna (default la sottorete del server, profili Dominio e Privato) e si può rieseguire:
`-Rete 192.168.1.0/24` per una sottorete precisa, `-ReteAdmin <IP>` per la plancia admin
(8090) solo da certi PC, `-Rimuovi` per richiudere. Va lanciato una volta sul server.

**Ollama.** `avvia-ollama.bat` lo accende in background, `spegni-ollama.bat` lo spegne e libera
la GPU (server, modelli caricati e icona vicino all'orologio, che altrimenti lo riaccenderebbe).
Doppio clic, oppure `/q` da riga di comando per saltare la pausa finale. Analista Dati, se è
aperto, lo riaccende da solo alla prima domanda fatta con Ollama.

## Verifiche automatiche

Ogni app si controlla da sola, e la CI le controlla tutte.

| Workflow | Copre |
|---|---|
| `.github/workflows/ci.yml` | `lettore-ddt` (type-check, lint, coverage, build, smoke e2e) |
| `.github/workflows/ci-analista-dati.yml` | `analista-dati` (type-check, test, build, audit) |
| `.github/workflows/ci-suite.yml` | portale, ocr, verifica-requisiti, auto-scan, Auguri |
| `.github/workflows/ci-python.yml` | `confronta file`, `scadenzario` e `magazzino-operativo` |
| `.github/workflows/ci-incampo.yml` | `incampo` (pytest SQLite e Postgres, web e2e, mobile, Docker) |
| `.github/workflows/ci-skytower.yml` | `skytower` (ruff, test isolamento su Postgres, naming 100%, build web, Semgrep, Terraform) |

In locale, dentro la cartella dell'app: `npm test` (Node) o `python -m pytest tests/ -q`
(Python). Le app Node con TypeScript hanno anche `npm run type-check` (o `typecheck`):
vale la pena lanciarlo, perché in esecuzione i tipi li ignorano sia `tsx` sia il browser.

`.github/dependabot.yml` apre un PR a settimana per app quando esce un aggiornamento.
Serve: le due vulnerabilità che hanno motivato l'ultima ripulitura (pdf.js CVE-2024-4367
e `xlsx` 0.18.5) erano note da mesi, e `npm audit` lo lanciava a mano solo chi capitava
di lavorare su quell'app.

### Auguri: aggiornamenti a mano

Quell'app tiene aperta una sessione di WhatsApp Web e **resta sempre in esecuzione**.
Toccare il suo `node_modules` mentre gira significa perdere la sessione. I suoi
aggiornamenti — Dependabot li propone come per le altre — si applicano in una finestra
decisa, con l'app ferma. Per lo stesso motivo la CI, su quell'app, si limita a
controllare che il codice sia sintatticamente valido.

Nel repository le dipendenze si aggiornano con l'app ferma solo nella copia in uso: il
22/12/2026 express è passato a 5.3.0 qui (`auguri/package.json` e lock, 14 test passati).
Per installare in sviluppo senza scaricare Chrome: `PUPPETEER_SKIP_DOWNLOAD=1 npm ci`.
La copia che gira (in `Documents\suite cosedil`) prende l'aggiornamento solo quando la si
ricopia ad app ferma. Restano 9 vulnerabilità alte e 5 medie, tutte nella catena
`whatsapp-web.js` → puppeteer 24: si chiudono con una release di whatsapp-web.js che passi a
puppeteer 25.12.1 o successivo (`npm audit --omit=dev` a ogni release).

## Note

- Dipendenze (`node_modules/`, `.venv/`), build (`dist/`) e dati locali (utenti, sessioni,
  log, documenti) **non** sono versionati: ogni app ha il proprio `.gitignore`.
- Dopo il clone: `npm install` nelle app Node, ricreare i venv per le app Python.
- **Stessa cartella su due PC (OneDrive, copia).** Un `.venv` contiene il percorso assoluto del Python con
  cui è stato creato: quello fatto su un PC, sull'altro risponde `No Python at ...` e l'app non parte;
  rifarlo lì lo romperebbe sul primo. Per questo ogni PC può avere il suo ambiente accanto a quello comune,
  col nome della macchina: `.venv-<NOMEPC>` (`%COMPUTERNAME%`, es. `.venv-WS-SVILUPPOIA`). Lo sceglie
  `shared\avvia\ambiente-python.bat`, chiamato da `avvia.bat` e `installa.bat` di InCampo, SkyTower,
  Scadenzario, Magazzino Operativo e Confronto Documenti: `.venv-<NOMEPC>` se c'è; altrimenti `.venv` se
  manca o se parte; se `.venv` c'è ma non parte, `installa.bat` crea `.venv-<NOMEPC>` e lascia `.venv`
  com'è. Su un PC solo non cambia niente. OCR Documenti ha tre ambienti PaddleOCR (`.venv-cu129`,
  `.venv-gpu`, `.venv`): l'helper prende il nome di base come secondo argomento e la regola vale per
  ciascuno (`.venv-cu129-<NOMEPC>`; `ocr-documenti/README.md`, «Stessa cartella su due PC»).
  Seguono la stessa regola anche chi presta l'ambiente di un'altra app (Confronto Documenti e Lettore DDT
  con quello di OCR Documenti, Lettore DDT con quello del Magazzino, Trasferimento VFP con quello di Confronto
  Documenti), i launcher di Analista Dati (`report-service`), Trasferimento VFP, Confronto Documenti online
  (`pubblica.bat`) e `Avvia SkyTower.bat`, e `installa-suite.py` quando crea gli ambienti (`scegli_venv`).
  In VS Code l'interprete va scelto a mano per PC («Python: Select Interpreter» → `.venv-<NOMEPC>`): con il
  `.venv` dell'altro PC selezionato, `python` nel terminale integrato risponde `No Python at ...`.
  Stessa regola per il motore della firma (`shared/firma/README.md`)
  e, per configurazione e dati, per il Ponte Trimble (`ponte-trimble/README.md`, «Stessa cartella su due PC»).
  Gli ambienti `.venv-*` non vanno in git.
- Le app Python hanno **due** file di dipendenze: `requirements.txt` dice il minimo che
  serve, `requirements.lock` dice le versioni esatte in uso. Per riprodurre l'ambiente
  dell'ufficio: `pip install -r requirements.lock`. Per sviluppare, aggiungere
  `-r requirements-dev.txt` (pytest).
- Baseline delle versioni: **Node 20** (`analista-dati` richiede 24: usa `node:sqlite` senza
  flag sperimentali), TypeScript 5.9, Vite 7, React 19, Express 5.
