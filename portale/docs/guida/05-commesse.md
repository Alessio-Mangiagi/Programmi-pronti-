<!-- "><(((º> sabusabu <º)))>< -->
# 5. Le commesse della suite (amministratori)

[← Utenti e abilitazioni](04-utenti.md) · [Indice](README.md) · [Registro accessi e avvisi →](06-registro-e-avvisi.md)

La pagina **Commesse** (dalla plancia: **Gestione → Commesse**) tiene **un elenco solo per
tutta la suite**. InCampo, SkyTower, Magazzino, Lettore DDT e Scadenzario propongono questi
codici nei loro menu a tendina invece di farli scrivere a mano: così la commessa `101-003`
è la stessa ovunque, e i programmi si scambiano documenti e informazioni senza confondersi.

![La pagina Commesse](img/40-commesse.png)

In alto tre numeri: **Commesse** (con data e origine dell'ultimo aggiornamento),
**Attive** (proposte nei menu) e **Sospese o chiuse** (non vengono più proposte, ma restano
valide dove sono già usate).

Ogni riga ha **Codice**, **Nome**, **Stato** (*Attiva*, *Sospesa*, *Chiusa*), **Cliente**,
**Indirizzo** e **Note**. Il codice è quello aziendale (per esempio `101-003` o
`C-2024-015`): spazi e maiuscole non contano. Le ultime due colonne, **Email documenti** e
**Cartella**, dicono dove arrivano i documenti della commessa (vedi
[5.4](#54-email-e-cartella-dei-documenti)).

## 5.1 Aggiungere o correggere a mano

1. Premi **+ Aggiungi riga** e compila i campi, oppure correggi direttamente una riga
   esistente. In una riga nuova l'**email documenti** si scrive da sola mentre scrivi il
   codice (codice `C-2025/002` → `c-2025-002@documenti.cosedilspa.com`): puoi lasciarla così o
   cambiarla.
2. Per togliere una commessa dall'elenco premi **Togli** (i programmi che usano già quel
   codice non cambiano).
3. Premi **Salva** (si accende solo se hai cambiato qualcosa).

Compare *«Registro salvato: N commesse. Le app lo leggono subito.»* Se una riga ha il codice
vuoto o uguale a un'altra, il Portale lo segnala (*«… codice vuoto o doppio: correggi prima
di salvare.»*) e non salva.

## 5.2 Importare le commesse dai programmi

**Importa dalle app** chiede a InCampo, SkyTower e Magazzino le commesse che conoscono già
e aggiunge quelle che mancano. Quello che hai scritto a mano **vince**: l'importazione
completa solo i campi vuoti.

![Il risultato dell'importazione](img/41-commesse-importate.png)

Il messaggio dice quante commesse sono state aggiunte o completate e quante ne ha lette ogni
programma. Se un programma è spento lo dice, e le sue commesse arriveranno alla prossima
importazione. Se hai modifiche non salvate, il Portale ti avvisa che l'importazione le
scarta: salva prima.

Dopo l'importazione controlla le righe nuove (nella colonna *Note* c'è scritto da quale
programma arrivano), completa nome e cliente e premi **Salva**. Anche le commesse importate
ricevono subito il loro indirizzo email e la loro cartella; se l'indirizzo proposto è già di
un'altra commessa ne ricevono uno con `-2` in fondo, e il Portale lo segnala nel riquadro
*Da controllare*.

## 5.3 Dove si usa il codice

Perché tutto funzioni il codice deve essere **lo stesso** in:

- le commesse di **InCampo**;
- la scheda *Suite Cosedil* dei progetti **SkyTower**;
- le ubicazioni del **Magazzino**;
- la commessa scelta all'ingresso in **DDT e Magazzino** (il DDT finito va nella commessa giusta
  di SkyTower e i suoi materiali nel cantiere giusto del Magazzino): l'elenco è questo registro;
- le scadenze dello **Scadenzario** legate a una commessa.

## 5.4 Email e cartella dei documenti

Ogni commessa ha un **indirizzo email** suo e una **cartella** sul server della suite. Chi
scrive all'indirizzo, da fuori (un fornitore, la direzione lavori) o dall'azienda, fa finire
gli allegati nella cartella della commessa: per esempio una mail a
`101-003@documenti.cosedilspa.com` porta i suoi allegati nella cartella della `101-003`.

**Email documenti.** Il Portale propone l'indirizzo quando crei la commessa, ricavandolo dal
codice (minuscolo, gli altri caratteri diventano `-`). Si cambia solo la parte **prima della
@**: la parte dopo (`@documenti.cosedilspa.com`) è fissa ed è scritta sotto il campo. Sono
ammesse lettere minuscole, cifre, punto, trattino e `_`. Due commesse non possono avere lo
stesso indirizzo: il campo diventa rosso e il Portale non salva finché non lo cambi.

**Cartella.** La colonna mostra la cartella dove finiscono i documenti (passa con il mouse per
vederla per intero) e un'etichetta:

- *predefinita*: nessuna scelta, vale la cartella con il codice della commessa dentro la
  **cartella base** dei documenti (il percorso completo è scritto nella nota sotto la tabella);
- *scelta*: una cartella scelta da te dentro la cartella base;
- *non condivisa*: una cartella scelta **fuori** dalla cartella base.

La cartella base è condivisa in rete: i colleghi la aprono dal loro PC. Una cartella scelta
fuori da lì i colleghi **non la vedono dalla rete**, se non la fai condividere a parte.

Per scegliere la cartella premi **Scegli…** nella riga della commessa:

![Il selettore delle cartelle](img/42-commesse-cartella.png)

- clicca una cartella per entrarci; **Su** torna a quella che la contiene, fino all'elenco
  delle unità del server (in cima c'è sempre la cartella base);
- **Nuova cartella** crea una cartella dentro quella in cui sei, e ci entra;
- **Usa questa cartella** sceglie la cartella in cui sei (non un'unità intera come `C:\`);
- **Predefinita** toglie la scelta e torna alla cartella con il codice dentro la cartella base;
- **Annulla** chiude senza cambiare niente.

Il selettore mostra solo le cartelle del server, mai i file, e non mostra quelle di sistema.
La scelta vale quando premi **Salva**, come gli altri campi.

**Dopo il salvataggio** il Portale crea la cartella di ogni commessa attiva o sospesa che
non c'è ancora (le commesse chiuse no). Se una cartella non si riesce a creare (percorso che
non esiste più, permessi, server di rete spento) il registro è salvato lo stesso e compare il
riquadro giallo **Da controllare** con la commessa e il motivo: correggi la cartella e salva di
nuovo. Lo stesso riquadro avvisa se due commesse hanno la stessa cartella, perché i loro
documenti finirebbero mescolati.
