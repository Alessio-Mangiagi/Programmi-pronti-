<!-- "><(((º> sabusabu <º)))><" -->
# Estensione «Ponte Trimble: richiamo dal DMS»

L'archivio dei file del DMS non è raggiungibile come cartella, ma ogni documento si apre dal suo link in KnoS.
Questa estensione li scarica **con l'accesso KnoS già aperto nel browser** e li passa al Ponte, che li carica.

## Installazione (una volta)

1. Aprire `edge://extensions` (in Chrome `chrome://extensions`) e attivare **Modalità sviluppatore**.
2. **Carica estensione non pacchettizzata** → scegliere questa cartella (`estensione-dms`).
3. Ricaricare la pagina **Protocollo automatico** del Ponte.

## Uso

1. Entrare in KnoS nello stesso browser.
2. Pagina Protocollo del Ponte → **Richiama i file e carica**. Lasciare aperta la pagina fino alla fine.

## Regole

- Un file alla volta, al massimo 200 per volta; il pulsante si può ripremere per i successivi.
- Il Ponte accetta un file solo se peso e MD5 sono quelli scritti nel DMS: una pagina di accesso non passa.
- Il DMS si legge e basta. L'estensione non legge password né cookie e non salva niente.
- I permessi sono solo per `http://app-srv-doc:82` e per il Ponte su questo PC (porta 3011). Se KnoS cambia
  indirizzo vanno aggiornati `manifest.json` e `KNOS_URL` nel `.env` del Ponte.

| File | Cosa fa |
|---|---|
| `manifest.json` | siti e permessi |
| `pagina.js` | parla con la pagina Protocollo |
| `sfondo.js` | scarica da KnoS e manda al Ponte |
