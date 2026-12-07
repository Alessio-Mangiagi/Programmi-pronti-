<!-- "><(((º> sabusabu <º)))><" -->
# Ponte Trimble — Guida utente

Ponte Trimble legge i **Piani di Controllo Qualità (PCQ)** in PDF e li trasforma
in un file strutturato — una riga per controllo, con posizione, tipologia,
documenti di riferimento e schede — pronto per **Trimble Field View** (o da
aprire in Excel). Serve a non ricopiare a mano i PCQ quando si prepara la
modulistica di cantiere in Field View.

![La schermata di Ponte Trimble](img/01-schermata-iniziale.png)

## Indice

1. [Come si entra](#1-come-si-entra)
2. [Mandare i PDF](#2-mandare-i-pdf)
3. [Prendere un documento da SkyTower](#3-prendere-un-documento-da-skytower)
4. [I lavori: stato, avvisi, anteprima](#4-i-lavori-stato-avvisi-anteprima)
5. [Scaricare e consegnare a Trimble](#5-scaricare-e-consegnare-a-trimble)
6. [Se qualcosa non va](#6-se-qualcosa-non-va)
7. [Per l'amministratore di sistema](#7-per-lamministratore-di-sistema)

---

## 1. Come si entra

Si apre dal **Portale** della suite Cosedil, scheda *Ponte Trimble* (vedi la
[guida del Portale](../../../portale/docs/guida/README.md)). È **riservato agli
amministratori del Portale**: gli altri utenti non vedono la scheda e, se aprono
l'indirizzo a mano, ricevono un rifiuto.

In alto a destra c'è l'etichetta **Destinazione**: dice dove andrà il file
prodotto. Se riporta *«— manca … in .env»* la consegna automatica a Trimble non
è configurata: si può comunque convertire e **scaricare** il file (vedi il
[capitolo 5](#5-scaricare-e-consegnare-a-trimble)).

## 2. Mandare i PDF

1. In alto, nel riquadro **Nuovi documenti**, controlla i due menu:
   - **Traduttore** — chi "legge" il PDF:
     | Traduttore | Per quali documenti |
     |---|---|
     | **pcq-controlli** (predefinito) | Piani di Controllo Qualità ANAS/Cosedil (form CLS, PALI…): una riga per controllo |
     | **pcq-econ** | computi ed economici (ancora in taratura sui documenti veri) |
     | **grezzo** | qualsiasi PDF: una riga per ogni riga di testo; serve a vedere cosa legge il programma |
   - **Formato** — che file produrre:
     | Formato | Cosa esce |
     |---|---|
     | **fieldview** (predefinito) | la specifica del modulo per il Form Designer di Field View (`.fieldview.json`) |
     | **xlsx** | foglio Excel, una riga per controllo |
     | **csv** | come l'Excel, in testo separato da virgole |
     | **json** | i dati grezzi, per altri programmi |
   Le scelte restano memorizzate per la volta dopo.
2. **Trascina i PDF** nel riquadro tratteggiato **Trascina qui i PDF** — anche
   più file o un'intera cartella — oppure clicca **scegli dal computer**.
   Solo i PDF vengono accettati, anche quelli **firmati digitalmente** (file
   `.p7m`, `.tsd`, `.m7m` o PDF con la firma dentro, vedi sotto); gli altri file
   sono ignorati con il messaggio
   *«N file ignorati: solo PDF (anche firmati .p7m, .tsd, .m7m)»*.
3. Sotto compare l'elenco **In invio / Inviati** con una barra per file:
   **accodato** (verde) vuol dire che il file è arrivato ed è in lavorazione.
   **Pulisci** toglie dall'elenco le righe finite.

![I file inviati e accodati](img/03-coda-invio.png)

Se un file non passa, al posto di *accodato* compare il motivo in rosso (es.
PDF troppo grande: il limite è 40 MB; al massimo 25 file per volta).

### PDF firmati digitalmente (.p7m, .tsd, .m7m, PDF firmati dentro)

Un PCQ o un SAL firmato dal direttore lavori arriva in uno di questi modi:

| File | Cos'è |
|---|---|
| `.p7m` | una "busta" con dentro il PDF e la firma |
| `.tsd` o `.m7m` | la busta `.p7m` con accanto la **marca temporale** (la data certa della firma); il `.m7m` è quello di Dike e ArubaSign |
| `.pdf` firmato | la firma sta **dentro il PDF** (quella che Acrobat mostra nel pannello delle firme) |

Mandalo come un PDF qualunque: il programma apre la busta (o legge la firma
dentro il PDF), **verifica la firma** (documento non modificato, certificato di
un ente riconosciuto negli elenchi ufficiali europei e di AgID, non revocato né
scaduto, marca temporale, anche quella della `.tsd`/`.m7m`) e poi legge il PDF
come sempre. Nella riga del lavoro c'è un passo in più (quattro trattini invece
di tre) e, sotto il nome, un bollino:

| Bollino | Significato |
|---|---|
| **firma valida** (verde) | tutto in regola |
| **firma NON valida** (rosso) | documento modificato dopo la firma, certificato revocato o scaduto…: il lavoro va avanti, ma **controlla prima di consegnare** |
| **firma da verificare** (giallo) | controllo non completato (per esempio manca la rete per la revoca): **Rielabora** lo ripete |

Accanto al bollino si legge chi ha firmato, con quale ente e quando, e tra
parentesi il tipo di file (*.p7m*, *.tsd*, *.m7m* o *firma nel PDF*). Il file
prodotto prende il nome del PDF contenuto (`sal.pdf.p7m` → `sal__pcq-econ.xlsx`,
anche da `sal.pdf.p7m.tsd`).

Per un **PDF firmato dentro**, se la verifica non riesce (per esempio il motore
della firma non è ancora installato) il lavoro **va avanti lo stesso**: il
bollino giallo dice *firma non verificata* con il motivo, il primo trattino è
giallo e l'avviso compare anche nella colonna **Avvisi**. **Rielabora** ripete
la verifica.

Un file **`.p7s`** da solo non basta: contiene solo le firme, il documento è un
file a parte. Il programma lo rifiuta con il messaggio *«Firma staccata .p7s:
serve anche il documento firmato. Caricare la busta .p7m oppure il PDF»*.

![Due SAL firmati: uno valido, uno modificato dopo la firma](img/10-pdf-firmati.png)

## 3. Prendere un documento da SkyTower

I PCQ di solito sono già in **SkyTower**: non serve scaricarli e ricaricarli.

1. Apri **Oppure prendi un documento da SkyTower**.
2. Scegli la **Commessa** (l'elenco viene dal registro commesse della suite;
   *«(non in SkyTower)»* indica una commessa che in SkyTower non ha ancora un progetto).
3. Se vuoi, scrivi una parola in **Cerca nel titolo o nel codice** e premi **Cerca**.
4. Compaiono i **PDF pubblicati** della commessa, con codice, titolo, revisione e
   peso; i file non PDF (disegni, firme staccate `.p7s`, ecc.) sono esclusi e
   contati a parte. I PDF firmati in busta sono segnati *«firmato .p7m»* (o
   *.tsd*, *.m7m*) e si elaborano come gli altri, con la verifica della firma;
   quelli con la firma dentro il PDF li riconosce il programma quando li legge.
5. Premi **Elabora** sul documento: il pulsante diventa **accodato** e il lavoro
   compare nella tabella **Lavori**, con il traduttore e il formato scelti in alto.

![Documenti pubblicati della commessa C-2024-015](img/05-da-skytower-elenco.png)

![Il documento accodato](img/05-da-skytower-accodato.png)

Si possono prendere solo i documenti **della commessa scelta**: è una regola di
sicurezza.

## 4. I lavori: stato, avvisi, anteprima

La tabella **Lavori** elenca tutti i documenti convertiti, i più recenti in alto;
sopra c'è il riepilogo (*«4 lavori · 4 pronti · 0 in errore · 0 in lavorazione»*).

![La tabella dei lavori con gli avvisi](img/04-lavori.png)

| Colonna | Cosa dice |
|---|---|
| **Documento** | nome del file (clic = anteprima); sotto, traduttore → formato, data, utente |
| **Stato** | *in coda*, *in corso*, **pronto** o **errore**; i tre trattini sono i passi (lettura, traduzione, creazione del file): verdi = fatti. Per un PDF firmato (`.p7m`, `.tsd`, `.m7m` o con la firma dentro) i trattini sono quattro: il primo è la verifica della firma (giallo = firma nel PDF non verificata, il lavoro è andato avanti). Con pagine scansionate c'è un trattino in più dopo la lettura: l'**OCR** (giallo = le scansioni non si sono potute leggere, il lavoro è andato avanti) |
| **Righe** | quanti controlli sono stati estratti |
| **Pagine** | pagine del PDF; l'etichetta **N scan** indica pagine scansionate, senza testo dentro; accanto, **letto con OCR** (verde) dice che quelle pagine le ha lette OCR Documenti (passa il mouse per pagine e confidenza). Senza il verde, il mouse su **N scan** dice perché non sono state lette |
| **Avvisi** | cosa una persona deve controllare prima di portare il risultato in Field View |
| **Consegna** | se e quando il file è stato consegnato a Trimble |

### Gli avvisi più comuni

| Avviso | Significato e cosa fare |
|---|---|
| *pagina 1 letta con l'OCR (confidenza media 97%): ricontrollare i valori prima della consegna* | La pagina era una scansione e l'ha letta **OCR Documenti** da solo (si accende da sé se è spento, ci vogliono una ventina di secondi in più). Il risultato va guardato prima della consegna: l'OCR può scambiare lettere simili. Se l'avviso aggiunge *poco leggibile: pag. N*, quella pagina è venuta male (timbri, firme, fotocopia sbiadita). |
| *pagina 1: nessun livello di testo — probabile scansione, serve OCR* | La pagina è un'immagine e **non** è stata letta: subito dopo trovi il perché (vedi le due righe sotto). Normale per una copertina con sola firma; se riguarda tutto il PCQ, **Rielabora** quando OCR Documenti è disponibile oppure procurati il PDF originale. |
| *OCR Documenti non si è acceso …: pagina 1 scansionata non letta — Rielabora quando è acceso* | OCR Documenti non è installato su questo PC o non è partito. Avvisa l'amministratore, poi **Rielabora**. |
| *OCR non riuscito (…)* | OCR Documenti ha risposto con un errore (per esempio la scheda video o PaddleOCR non pronti): **Rielabora** per riprovare. |
| *pagina N: scansione senza testo leggibile, nemmeno con l'OCR* | La pagina è bianca o solo grafica (firma, timbro): di solito non serve fare niente. |
| *nessun controllo estratto: se il PDF è una scansione serve prima l'OCR* | Non è stata trovata nessuna riga: PDF scansionato non letto (guarda l'avviso sopra) o modulo diverso dal PCQ. Prova il traduttore **grezzo** per vedere cosa legge. |
| *nessun controllo estratto dalle pagine lette con l'OCR* | L'OCR ha letto le pagine ma la tabella dei controlli non si riconosce: scansione troppo rovinata o modulo diverso dal PCQ. Prova il traduttore **grezzo** per vedere cosa ha letto. |
| *controllo 2 (pag. 1): tipologia mancante* | Nel PDF la colonna *Tipologia* di quel controllo è vuota: completala a mano dopo. |
| *controllo N: descrizione vuota* | Manca il testo del controllo. |
| *numerazione POS. non consecutiva: …* | Manca un numero di posizione: controlla di non aver perso una riga. |
| *tabella dei controlli non riconosciuta* | La pagina non contiene la tabella POS./CONTROLLO: di solito è una pagina di legenda o di firme. |

### Cercare e filtrare

- **Cerca nel nome file** filtra mentre scrivi;
- il menu **Tutti gli stati** mostra solo *Pronti*, *In errore* o *In lavorazione*;
- **solo con avvisi** mostra solo i lavori da controllare.

![Filtro "solo con avvisi"](img/07-filtro-avvisi.png)

### Anteprima

Clic sul nome del documento (o **Vedi**): si apre a destra il pannello con i dati
di testata (form, revisione, pagine, numero di controlli) e la tabella dei
controlli estratti (primi 200). **✕** o **Esc** chiude.

![Anteprima dei controlli estratti](img/06-anteprima.png)

### Rielaborare ed eliminare

- **Rielabora** rifà il lavoro con il **traduttore e il formato scelti in alto**
  (es. per avere anche l'Excel dello stesso PCQ): *«Rielaborazione accodata con …»*;
- **Elimina** chiede conferma: sparisce il lavoro **e il PDF archiviato**.

## 5. Scaricare e consegnare a Trimble

- **Scarica** (solo sui lavori *pronti*) scarica il file nel formato scelto.
  Con il formato **fieldview** è la specifica da usare nel **Form Designer** di
  Field View per costruire il modello del modulo; con **xlsx** lo apri in Excel.
- **Consegna** invia il risultato alla destinazione indicata in alto a destra.
  È **grigio** finché la destinazione non è configurata dall'amministratore.
  Quando c'è più di un lavoro pronto compare anche **Consegna i pronti (N)**.

Cosa fa la consegna, secondo la destinazione:

| Destinazione | Effetto |
|---|---|
| **fieldview** | crea in Field View un **modulo** a partire da un modello già esistente. Attenzione: il file prodotto e i dati **non** vengono trasferiti, solo il modulo vuoto. Il file resta da scaricare. |
| **connect** | carica il file in una cartella di Trimble Connect. |
| **nessuna** | nessun invio: il file si scarica e basta. |

Esito: nella colonna **Consegna** compare **consegnato** (con il riferimento del
modulo o del file) oppure **errore** (passa il mouse per il motivo, scritto anche
sotto lo stato).

## 6. Se qualcosa non va

| Cosa succede | Cosa fare |
|---|---|
| Non trovo Ponte Trimble nel Portale | È riservato agli amministratori del Portale. |
| *«N file ignorati: solo PDF (anche firmati .p7m, .tsd, .m7m)»* | Hai trascinato file non PDF: vengono saltati, i PDF partono comunque. |
| *«Firma staccata .p7s: serve anche il documento firmato…»* | Il `.p7s` contiene solo le firme: carica la busta `.p7m` (o `.tsd`, `.m7m`) oppure il PDF. |
| Bollino giallo *«firma non verificata»* su un PDF | La firma dentro il PDF non si è potuta controllare (il motivo è accanto): il file è stato convertito lo stesso; **Rielabora** quando il problema è risolto. |
| Errore *«componente firma digitale non installato»* | Il motore della firma della suite non è ancora pronto: l'amministratore lancia `shared\firma\installa.bat` (lo fa da solo `avvia.bat` al primo avvio), poi **Rielabora**. |
| Errore *«la busta firmata contiene …: serve un PDF»* | Dentro il `.p7m` (o `.tsd`, `.m7m`) c'è un altro tipo di file (Word, Excel): serve il PDF. |
| Il lavoro va in **errore** | Leggi il motivo sotto lo stato; prova **Rielabora** o un altro traduttore. |
| **0 righe** e avviso di scansione | Il PDF è una scansione che OCR Documenti non ha potuto leggere: il motivo è negli avvisi. **Rielabora** quando OCR Documenti è disponibile, oppure usa il PDF originale con il testo. |
| Il lavoro resta qualche secondo in più su *in corso* con un PDF scansionato | È OCR Documenti che si accende e legge le pagine (circa 20 secondi la prima volta, poi meno di un secondo a pagina). |
| **Consegna** è grigio | La destinazione non è configurata (etichetta in alto a destra): scarica il file con **Scarica**. |
| Nel riquadro SkyTower: *«SkyTower non raggiungibile …: è spenta? Aprila dal portale.»* | SkyTower è spenta o non risponde: aprila dal Portale e riprova. Nel frattempo l'elenco commesse mostra solo il registro. |
| *«Nessun PDF pubblicato per questa commessa.»* | In SkyTower la commessa non ha PDF pubblicati (i documenti in lavorazione non compaiono). |
| *«il documento non appartiene alla commessa …»* | Il documento non è tra quelli della commessa scelta: scegli la commessa giusta. |
| In alto compare *«Traduttori scartati — …»* in rosso | Un traduttore aggiunto dall'amministratore ha un problema: gli altri funzionano; avvisa l'amministratore. |

![SkyTower spenta: il messaggio nel riquadro](img/09-skytower-spenta.png)

## 7. Per l'amministratore di sistema

- **Avvio**: dal Portale (`avvia.vbs`), o `avvia.bat` / `npm start` (Node.js).
  Ascolta solo in locale; in rete ci si arriva dal Portale. Dettagli nel
  [README](../../README.md).
- **Configurazione**: file `.env` (modello in `.env.example`). `DESTINAZIONE`
  (`fieldview` | `connect` | `nessuna`), credenziali `FIELDVIEW_*` o `TRIMBLE_*`,
  `FORMATO_DEFAULT`, `TRADUTTORE_DEFAULT`, `MAX_PDF_MB`, `CONCORRENZA`.
  Le credenziali non vanno mai condivise né messe in documenti.
- **Nuovi traduttori**: un file `.js` in `src/pipeline/traduttori/` o nella
  cartella `TRADUTTORI_DIR`; si collauda con `npm run verifica-traduttore -- <file.js> [pdf]`
  e compare nel menu dopo il riavvio.
- **Dati**: cartella `data/` (o `DATA_DIR`): `lavori/` con, per ogni lavoro, il
  PDF (per i firmati in busta anche la busta così com'è arrivata: `origine.p7m`,
  `origine.tsd` o `origine.m7m`), lo stato e il file prodotto;
  log in `data/app.log`. Al riavvio i lavori rimasti a metà ripartono da soli.
- **Firma digitale**: il motore comune `shared\firma` (ambiente Python proprio,
  elenchi ufficiali scaricati e aggiornati da soli). `avvia.bat` lo installa in
  sottofondo se manca.
- **Backup**: copiare `data/` a programma fermo.
