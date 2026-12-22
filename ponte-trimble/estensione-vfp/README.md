# Estensione «Ponte Trimble per Viewpoint For Projects»

Estensione per Edge e Chrome: nelle pagine di Viewpoint For Projects aggiunge un
pulsante **↗ Ponte Trimble** accanto a ogni documento dell'elenco. Il clic apre, in una
nuova scheda, l'app scelta nelle opzioni, passandole codice, nome e link del documento.

Viewpoint For Projects è un sito di Trimble: non si può modificare dal server, e le API
non permettono di aggiungere comandi all'interfaccia. Per questo serve un'estensione
installata nel browser di chi la usa.

## Installazione (un PC)

1. Aprire `edge://extensions` (in Chrome `chrome://extensions`).
2. Attivare **Modalità sviluppatore**.
3. **Carica estensione non pacchettizzata** → scegliere questa cartella (`estensione-vfp`).
4. Aprire o ricaricare Viewpoint For Projects.

Per tutti i PC dell'azienda l'estensione va pacchettizzata e distribuita dall'IT con una
policy (`ExtensionInstallForcelist`): la modalità sviluppatore serve solo per provarla.

## Opzioni

Dalla scheda dell'estensione → **Opzioni dell'estensione**.

| Voce | Valore iniziale | A cosa serve |
|---|---|---|
| Nome sul pulsante | `Ponte Trimble` | il testo del pulsante |
| Indirizzo dell'app | `http://localhost:3011/?vfp_id={id}&vfp_nome={nome}&vfp_url={url}` | dove porta il clic. Segnaposto: `{id}`, `{nome}`, `{url}`, `{pagina}` |
| Pulsante fisso in basso a destra | attivo | porta all'app anche dove l'elenco non è riconosciuto |
| Selettore CSS dei link ai documenti | `a[href*="/Document/" i]` | come trovare i documenti nella pagina |

Se l'app gira su un altro PC, al posto di `localhost` va il nome o l'indirizzo di quel PC.
Per aprire un'altra app basta cambiare nome e indirizzo: l'estensione non è legata al Ponte.

## Come riconosce i documenti

Cerca i link il cui indirizzo contiene l'id del documento — `…/Document/<Qualcosa>/<id>`,
come `https://uk.4projects.com/Document/Detail/<id>`, oppure il parametro `documentId` —
e mette un pulsante dopo il primo di ogni riga. L'elenco di Viewpoint si ridisegna senza
cambiare pagina: l'estensione ripassa a ogni modifica.

**Non è stata provata su una pagina vera di Viewpoint For Projects**: il modello
dell'indirizzo viene dalla configurazione di `vfp-transfer`, non da una pagina osservata.
Se i pulsanti non compaiono:

1. passare il mouse sul pulsante fisso in basso a destra: dice quanti documenti ha riconosciuto;
2. se sono zero, guardare con il tasto destro → *Ispeziona* com'è fatto il link di un
   documento dell'elenco e adattare il selettore nelle opzioni (sezione *Avanzate*);
3. se l'indirizzo del sito non è fra quelli in `manifest.json` (`matches`), aggiungerlo lì
   e ricaricare l'estensione.

## Cosa fa e cosa non fa

- Non legge né invia dati per conto suo: agisce solo al clic, aprendo una scheda.
- Unico permesso: `storage`, per ricordare le opzioni.
- Non scarica il documento: passa all'app solo codice, nome e link. Lo scarico lo fa il
  Ponte, dal suo server: se è collegato a Viewpoint (`VFP_USERNAME`/`VFP_PASSWORD` nel suo
  `.env`) mostra **Scarica ed elabora**, altrimenti l'avviso «scaricalo e trascinalo qui».
  Serve che il codice nel link del documento sia l'UUID usato dalle API di Viewpoint.

## File

```
manifest.json    siti su cui agisce, permessi (Manifest V3)
contenuto.js     gira nelle pagine di Viewpoint: trova i documenti, aggiunge i pulsanti
contenuto.css    aspetto dei pulsanti
opzioni.html/.js/.css   pagina delle opzioni
```
