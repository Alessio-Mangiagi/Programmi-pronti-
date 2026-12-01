<!-- "><(((º> sabusabu <º)))>< -->
# 5. Se qualcosa non va

[← Indice](README.md)

| Cosa succede | Cosa fare |
|---|---|
| **PaddleOCR non trovato** / **PaddleOCR bloccato** in alto | Le scansioni non si possono leggere (PDF con testo, Word ed Excel sì). Il motivo è nel suggerimento dell'indicatore: avvisa l'amministratore. |
| **Server non raggiungibile — riprovo** in alto (vedi [1.1](01-schermata.md#11-la-barra-in-alto)) | Il server sta partendo o è spento. Aspetta qualche secondo: la pagina se ne accorge da sola. Se dopo un minuto è ancora così, riavvia OCR Documenti. Intanto *Scansiona la cartella ora* risponde «non risponde ancora» e non sposta nessun file. |
| **Assist AI spento** | Normale: è facoltativo. |
| *Componente firma digitale non installato* quando aggiungi un `.p7m`, `.tsd` o `.m7m` | Il motore che apre i file firmati non è installato sul server: avvisa l'amministratore (capitolo 6). Gli altri documenti si leggono. |
| *… firma nel PDF non verificata, il documento si legge lo stesso* | Il PDF ha la firma dentro ma il motore della firma non ha risposto: il contratto è in coda e si elabora, solo senza l'etichetta della firma. Se si ripete, avvisa l'amministratore (capitolo 6). |
| *… busta firmata illeggibile* su un `.p7m`, `.tsd` o `.m7m` | Il file firmato è rovinato o incompleto: chiedi di nuovo il documento firmato. |
| *Firma staccata .p7s: serve anche il documento firmato…* | Il `.p7s` contiene solo la firma, il documento è un file a parte: carica il PDF oppure chiedi il contratto in busta `.p7m` (vedi [2.5](02-contratto-excel.md#25-contratti-firmati-digitalmente)). |
| **! Firma da verificare** o **✗ Firma NON valida** sotto un contratto | Il contratto si legge lo stesso; **Dettagli firma** sopra l'anteprima dice il motivo (vedi [2.5](02-contratto-excel.md#25-contratti-firmati-digitalmente)). |
| Il primo documento ci mette molto | Normale la prima volta dopo l'avvio: il motore si carica. |
| Excel con poche righe o righe mancanti | Elabora in formato **.MD** e guarda in fondo alle pagine la sezione *TABELLA ARTICOLI*: *(dalle celle della tabella)* se la tabella ha i bordi, *(ricostruita dalla scansione)* se non li ha. Se è incompleta, quel modello di contratto non è ancora "tarato" — segnalalo con il PDF. Nel frattempo correggi in **Modifica**, o usa la pagina CLAUDE (vedi [4.3](04-formati-e-claude.md#43-modalità-claude)). |
| Una pagina scansionata **capovolta** o **di traverso** esce illeggibile | Il programma la rilegge ruotata da solo quando la lettura è troppo incerta o le righe escono in verticale. Se era già stata letta prima di questo aiuto, è rimasta in memoria così: chiedi all'amministratore di svuotare la cache (capitolo 6) e rifai il documento. |
| Voci con il **codice ma senza quantità o prezzo** (elenchi prezzi scansionati male) | Le cifre di quella voce non si leggevano o i conti quantità × prezzo = importo non tornavano: il programma non le inventa. Completale in **Modifica** guardando l'originale. |
| Due **voci uguali** nell'Excel | Sono nel documento (stessa pagina, o due quadri dello stesso computo): restano tutte. Se una è davvero una copia, cancellala in **Modifica**. |
| **COND.PAG** rossa con un testo («30 GG», «Bonifico Bancario vista fattura», «BB 30 + 10 GG DFFM») | La condizione letta non ha un codice nell'elenco ufficiale, o il contratto non dice lo strumento (bonifico, ricevuta, tratta): il programma non sceglie un codice a caso. Scegli il codice in **Modifica** guardando l'articolo dei pagamenti. |
| Celle rosse su PROGETTO/EPU | Commessa non nell'elenco ufficiale: correggi il codice o chiedi di aggiornare l'elenco. |
| Riquadro giallo con *somma righe ≠ importo lavori* | Mancano righe o l'importo di testata è diverso: controlla l'originale e correggi in **Modifica**. |
| In **⚙ Impostazioni** i pulsanti *Scegli…* sono spenti | Stai usando Firefox (o Safari): le cartelle del PC si usano solo in **Chrome** o **Edge**. |
| In alto **Cartella · in pausa** | Il browser vuole di nuovo il permesso sulle cartelle: **⚙ Impostazioni → Riattiva**. |
| La scansione automatica non è partita | Parte solo con OCR Documenti aperto in Chrome/Edge. All'arrivo di un file: un file appena copiato aspetta un minuto. Se stavi elaborando altro, parte al giro dopo. |
| Un contratto è finito in **da controllare** | Il programma l'ha respinto: il motivo è in `registro_scansioni.csv` (cartella di destinazione) e nella colonna *Esito*. Correggi e rimetti il file nella cartella dei contratti. |
| *Modulo contratto non valido (N errori)* | Il modulo compilato a mano ha valori fuori formato: ogni errore dice la **riga** del file. Correggi, salva e premi **Scansiona** (vedi [4.4](04-formati-e-claude.md#44-modulo-contratto-i-dati-scritti-a-mano-letti-alla-lettera)). |
| *Il modulo compilato da Claude non è valido (N punti)* nella pagina CLAUDE | Il riquadro rosso dice la riga e il motivo e non è stato salvato niente. Correggi la riga nel riquadro, o chiedi a Claude di correggerla e incolla di nuovo il modulo, poi **Controlla → Excel** (vedi [4.3](04-formati-e-claude.md#43-modalità-claude)). |
| *Nella risposta incollata non c'è il modulo* | Hai incollato solo una parte della risposta: in Claude copia tutto il riquadro di codice che comincia con `MODULO CONTRATTO OCR v1`. Se la risposta si era interrotta, scrivi «continua» e copia anche il seguito. |
| Dopo *Converti in modulo contratto + Excel* il riquadro rosso dice che il modulo va completato, e l'Excel non c'è | Il documento non riportava un dato obbligatorio, o un valore letto era fuori formato: l'Excel non si fa finché il modulo non è valido. Apri `<nome>_modulo.txt`, cerca le righe `# DA VERIFICARE`, compila i campi indicati e rimetti il file in coda: l'Excel esce dal modulo corretto. |
| Un modulo **scansionato** viene respinto con *la riga ha N celle, l'intestazione 6* | L'OCR ha perso un `\|` in una voce che non ha l'importo, quindi il programma non può verificarla. Correggi quella voce nel modulo (o scrivi l'importo) e ristampa, oppure usa il file di testo. |
| Un modulo `.txt` viene mostrato come testo invece di essere elaborato | La prima riga del file deve essere esattamente `MODULO CONTRATTO OCR v1`: parti dal modulo vuoto scaricato. |
| *«Manca l'altro file»* | Hai una bozza Word senza PDF o viceversa: **Aggiungi l'altro file** o **Procedi senza**. |
| La scheda **Originale** è vuota | Il browser non riesce a mostrare il PDF dentro la pagina: usa **⋮ → Apri in un'altra finestra**. |
| Un contratto della coda è in rosso | Leggi il motivo sulla riga; gli altri vanno avanti. Rifallo con **Scansiona**. |
| Risultato vecchio senza tabella articoli | Rileggi il documento (**Rifai da capo**): **Riprocessa** non basta. |
| Nella scheda **Sul server** di ⚙: «… non esiste sul PC dove gira OCR Documenti» | Il percorso va scritto com'è sul PC del server (es. `D:\Contratti\Da leggere` o `\server\Contratti`), non come lo vedi dal tuo PC se è diverso. Chiedi all'amministratore. |
| Nella scheda **Sul server**, in giallo: «Restano nella cartella, da caricare dalla pagina» | Sono file che il server non legge da solo (immagini, Word senza PDF, .doc): trascinali nella pagina come sempre. |
| Gli Excel finiscono nei Download invece che nella cartella scelta | Il browser non permette di scegliere la cartella (solo Chrome/Edge lo fanno). |
| La pagina non risponde | Ricarica; se non basta, riavvia OCR Documenti dal Portale. |

[← Formati e Claude](04-formati-e-claude.md) · [Avanti: Per l'amministratore →](06-amministratore.md)
