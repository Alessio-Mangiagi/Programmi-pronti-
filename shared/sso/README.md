# Gate SSO condiviso

Unica fonte del controllo d'accesso delle app della suite. Prima ne esistevano quattro
copie (una per app), già divergenti tra loro: la versione Python non sapeva fare l'admin
per-app che le altre facevano. Ora ci sono due file, uno per linguaggio, con lo stesso
comportamento e le stesse variabili d'ambiente.

| File | Chi lo usa |
|---|---|
| `cosedil-sso.js` | il codice vero (CommonJS): Auguri (`require`), Lettore DDT (import TS) |
| `cosedil-sso.mjs` | facciata ESM per Agente e OCR (`vite.config.ts`) |
| `cosedil-sso.d.ts` | tipi per le app TypeScript |
| `cosedil_sso.py` | Confronto Documenti, Scadenzario (Flask, `init`); InCampo (FastAPI, `asgi`) |

**Non aggiungere un `package.json` in `shared/`**: senza campo `type` Node legge `.js`
come CommonJS, ed è quello che serve perché lo stesso file valga per le app CJS e per
quelle ESM.

<!-- "><(((º> sabusabu <º)))><" -->

## Come funziona

Il gate intercetta navigazioni (`Accept: text/html`) e chiamate `/api`, e inoltra il
cookie `sid` del browser a `<portale>/api/verify`. Gli asset statici passano sempre, ma solo in
GET/HEAD e mai sotto un segmento `/api/`: un `POST /x.png` o un `/api/foto/12.jpg` sono rotte con
dati, non file (13/11/2026).

Cosa conta come file statico (revisione di sicurezza del 30/12/2026):

- codice, stili e font (`.css .js .mjs .map .ico .woff .woff2 .ttf .otf .eot .webmanifest`), ovunque;
- immagini (`.png .jpg .gif .svg .webp`) solo al primo livello (`/logo.png`) o sotto `/static/` e `/assets/`:
  `/documenti/7/anteprima.png` è un dato e vuole il login;
- sotto `/static/` e `/assets/` solo i file con un'estensione da sito (quelle sopra più `.json` e `.wasm`):
  `/static/rapporto/42` è una rotta, un PDF messo lì non esce senza login;
- `.txt` non è più libero; un percorso con `#`, `..`, `\` o una codifica `%` rotta non è mai un file statico.

Chi è loggato non nota differenze: il browser manda il cookie anche per immagini e file statici. **Non mettere
dati degli utenti sotto `/static/` o `/assets/`**: quelle cartelle si leggono senza login.

«Loggato» vale solo se il portale risponde 200 con JSON `ok: true` e uno `username`: un 200 con un'altra forma
(un altro programma in ascolto sulla porta del portale) conta come portale non raggiungibile. I websocket
dell'app ASGI passano dallo stesso controllo (chiusura 1008), tranne con `solo_pagine=True`.

| Situazione | Esito |
|---|---|
| Loggato nel portale | passa; identità in `req.cosedil` (JS) o `g.cosedil` (Python) |
| Non loggato, portale raggiungibile | pagina → 302 al portale; API → 401 |
| Portale irraggiungibile | 503 (**fail-closed**, default) oppure passa se `COSEDIL_SSO_FAIL=open` |
| Rotta admin e utente non admin | 403 (`adminPaths` si confronta senza badare a maiuscole, codifica `%` e barre doppie) |
| Password provvisoria ancora da cambiare | pagina → 302 al portale; API → 403 «Prima scegli la tua password…» |

Il fail-closed è il default perché in LAN il fail-open significava: spegni il portale,
usi le app senza login. Su un PC singolo, dove l'app deve restare autonoma, si torna
indietro con `COSEDIL_SSO_FAIL=open`.

Gli esiti sono in cache 30 secondi, ma un portale irraggiungibile solo 3: col gate chiuso
un blip di rete bloccherebbe l'app per l'intera TTL.

## Programmi riservati

Se il portale risponde `403` a `GET /api/verify?app=<id>` — sessione valida, ma app riservata a cui quell'utente non è abilitato — il gate **non** rimanda al login (l'utente il login lo ha già fatto): risponde `403` con *"Accesso riservato: questa app è abilitata solo ad alcuni utenti"*, sia sulle pagine sia sulle API, e lo stesso vale per l'handshake Socket.IO. Le abilitazioni si danno dal portale, in Amministrazione > Utenti.

L'esito è in cache 30 secondi come gli altri: una revoca può metterci fino a mezzo minuto ad arrivare all'app.

## Variabili d'ambiente

| Variabile | Default | Effetto |
|---|---|---|
| `COSEDIL_SSO` | `on` | `off` disattiva il gate (sviluppo) |
| `COSEDIL_PORTAL` | `http://localhost:8080` | URL del portale. Se il nome è `localhost`, le chiamate del gate (verifica della sessione, profilo, eventi) vanno a `127.0.0.1`: su Windows `localhost` è prima `::1`, dove il portale non ascolta e un altro programma del PC potrebbe rispondere al posto suo. Il browser resta su `localhost` |
| `COSEDIL_SSO_FAIL` | `closed` | `open`: portale giù → l'app resta usabile |

## Uso

```js
// Express / Vite (JS, ESM: importa da cosedil-sso.mjs)
const cosedilSSO = require('../../shared/sso/cosedil-sso');
app.use(cosedilSSO({ app: 'ddt' }));                       // identità + admin per-app
app.use(cosedilSSO({ app: 'auguri', adminOnly: true }));   // intera app agli admin
app.use(cosedilSSO({ app: 'ocr', adminPaths: ['/api/admin'] }));
// Più programmi in uno ("DDT e Magazzino", 09/11/2026): entra chi è abilitato ad ALMENO uno degli id;
// req.cosedil.app = l'id che ha aperto la porta, req.cosedil.admin = admin del PRIMO id soltanto.
app.use(cosedilSSO({ app: ['ddt', 'magazzino'] }));

// Socket.IO: i websocket non passano dal middleware HTTP, vanno gattati a parte
const { cosedilSocketIO } = cosedilSSO;
io.use(cosedilSocketIO({ app: 'auguri', adminOnly: true }));
```

```python
# Flask — shared/sso non è un pacchetto installato: va aggiunto al sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "shared" / "sso"))
import cosedil_sso
cosedil_sso.init(app, app_id="scadenzario")

# ASGI (FastAPI, Starlette): avvolge l'app e ritorna quella da servire.
# Flask non serve: il modulo lo importa solo dentro init().
app = cosedil_sso.asgi(app, app_id="incampo",
                       solo_pagine=True,                 # API lasciate al JWT dell'app
                       percorsi_liberi=("/invito/",))    # pagine pubbliche
```

`solo_pagine=True` è per le app che hanno già un loro login sulle API e le fanno usare
anche a chi il cookie del portale non ce l'ha (l'app mobile di InCampo): il gate guarda
solo le navigazioni HTML. Senza, il comportamento è identico a quello Flask.

L'`app` passato è l'id nel registro `APPS` del portale (`ddt`, `agente`, `confronta`,
`ocr`, `scadenzario`, `auguri`): serve al portale per rispondere se quella sessione è
admin **per quell'app**, in base al ruolo utente o all'IP di provenienza
(`portale/data/ip-admin.json`).

## Attenzione a

- **Confronto Documenti** viene impacchettato con PyInstaller: `ConfrontaPDF.spec` ha
  `pathex=['../shared/sso']`, senza cui l'exe non risolve `import cosedil_sso`.
- **Lettore DDT** compila in `dist/`: `src/` e `dist/` stanno entrambi un livello sotto la
  radice dell'app, quindi `../../shared/sso/cosedil-sso` risolve identico prima e dopo il
  build.

## Attività per la plancia admin

`cosedilAttivita({ app, eventi })` manda al registro del portale:

- **presenza**: a ogni richiesta del browser che porta il cookie del portale, al massimo
  una volta al minuto. Dopo 3 minuti senza segnali il portale chiude la sessione d'uso e
  scrive una riga `chiudi` con ora e durata (la plancia mostra "usata 10:03–11:40").
  Serve che la pagina faccia almeno una richiesta ogni tanto (DDT: `keepalive.js`).
- **eventi**: le rotte elencate, se rispondono con status < 400, diventano azioni nel
  registro (`DDT convertito in Excel · bolla.pdf`).

```ts
import cosedilSSO, { cosedilAttivita } from '../../shared/sso/cosedil-sso';
app.use(cosedilAttivita({ app: 'ddt', eventi: [
  { percorso: '/claude-to-excel', azione: 'DDT convertito in Excel', dettaglio: (req) => req.body?.pdfFileName },
] }));
```

Destinazione: `COSEDIL_EVENTI` (default `COSEDIL_PORTAL`). Il portale che avvia l'app la
imposta su se stesso. Tutto fire-and-forget: un portale giù non rallenta l'app.
Per ora c'è solo la versione JS; le app Python non mandano ancora presenza ed eventi.

## Password del portale negli altri programmi (Python)

`cosedil_sso.verifica_password(login, password, app_id, ip=None)` chiede al portale se
`password` è la password del portale di chi ha scritto `login` (username o email del
portale). La usano i programmi con un login proprio (SkyTower, InCampo, VFP Transfer)
quando la loro password non coincide: così a ogni persona basta la password del portale.

```python
v = cosedil_sso.verifica_password(email, password, "incampo", ip=ip_della_persona)
if v["ok"]:          # username, nome, email, ruolo, admin
    ...apri la sessione dell'utente con quell'email...
elif v["status"] == 403:   # password giusta, accesso no: v["motivo"], v["errore"]
    ...
```

Parla con `POST <COSEDIL_PORTAL>/api/verifica-password` col token della suite
(`shared/suite/.token` o `SUITE_TOKEN`): dal browser la rotta non risponde. Non solleva
mai: portale spento o `COSEDIL_SSO=off` → `reachable=False` e il programma resta con la
sua password. Contratto completo in `shared/suite/CONTRATTI.md` §2b.
