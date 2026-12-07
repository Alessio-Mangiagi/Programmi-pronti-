<!-- "><(((º> sabusabu <º)))><" -->
# 11. Posta delle commesse

Ogni commessa ha un **indirizzo email suo**, per esempio `101-003@documenti.cosedilspa.com`. Lo decide il portale
quando si crea la commessa (lo propone dal codice, l'amministratore lo può cambiare). Chi scrive a quell'indirizzo,
un fornitore, un ente o un collega, fa arrivare gli allegati nella **cartella dei documenti della commessa**, sul
server della suite.

L'indirizzo è dell'azienda: la posta arriva direttamente al server, non passa da una casella di un fornitore.

## Dove finiscono i documenti

Nella cartella della commessa, sotto `Posta`, c'è una cartella per ogni email: data, ora e mittente.

```
Documenti commesse\101-003\Posta\2026-12-07 16.48 - ufficio@edilforniture.it\
    DDT 458 Edil Forniture.pdf
    messaggio.eml          (l'email originale: si apre con Outlook)
```

La cartella `Documenti commesse` è condivisa in rete: la apri da Esplora file come
`\\<server della suite>\Documenti commesse`. Ci puoi anche salvare tu dei file per i colleghi: è la stessa cartella.

## Compilare un modulo da un documento arrivato per email

Nella pagina **Moduli** premi **Scegli da una cartella** e scegli la commessa in **Cartella**: compaiono i documenti,
dal più recente, compresi quelli arrivati per email (in `Posta/...`). Premi **Compila** (vedi il capitolo 10).

![Moduli: la cartella della commessa 101-003 con il DDT arrivato per email](img/48-moduli-cartella-commessa.png)

## Cosa viene fermato

Prima di arrivare nella cartella ogni email viene controllata. Finisce in **quarantena**, e nella cartella non arriva
niente, se:

- ha un allegato pericoloso (un programma, uno script: per esempio `fattura.pdf.exe`);
- il mittente risulta **falsificato**: il dominio dell'indirizzo dice che quel server non è suo, oppure chiede di
  rifiutare le email che non superano i controlli (SPF, DKIM, DMARC);
- l'antivirus trova una minaccia.

Gli allegati di tipi non ammessi (per esempio file di programmi di grafica sconosciuti) vengono scartati, il resto
dell'email arriva. Le email per un indirizzo che non è di nessuna commessa, o di una commessa chiusa, vengono
rifiutate subito: il mittente riceve un avviso dal suo programma di posta.

## Per l'amministratore: la scheda «Posta delle commesse»

Nella pagina **Moduli** gli amministratori vedono le ultime email ricevute: quando, da chi, per quali commesse, quanti
allegati e l'esito. Per quelle in quarantena c'è il motivo. Ogni quarantena manda anche un avviso al portale.

![Posta delle commesse: due email consegnate e una in quarantena per un allegato pericoloso](img/47-posta-commesse.png)

Le email in quarantena restano sul server, fuori dalla cartella condivisa (nella cartella del programma, sotto
`posta_documenti\quarantena`), con il motivo scritto in `motivo.txt`. Nessun collega le vede dalla rete.

## Per l'IT: attivazione

Il ricevitore è spento finché l'IT non prepara il server. I passi (record MX di `documenti.cosedilspa.com`, porta 25,
certificato, `POSTA_DOCUMENTI_ATTIVA=true`) sono nel README del programma, sezione «Posta delle commesse», e nel
capitolo 8 (appendice per l'amministratore di sistema).
