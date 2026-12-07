<!-- "><(((º> sabusabu <º)))>< -->
# 1. Caricare i documenti

[← Indice](README.md)

Apri la scheda **📥 Documenti**.

## 1.1 Caricare

![Il riquadro Carica scansioni](img/03-carica.png)

1. Premi il pulsante di scelta file e seleziona uno o più documenti (fino a 20
   per volta): **PDF** o immagini **PNG, JPG, TIFF**, al massimo **50 MB** per file.
   Vanno bene anche i **PDF firmati digitalmente**: buste `.p7m` (per esempio
   `contratto.pdf.p7m`), `.tsd` e `.m7m`, oppure PDF con la firma dentro. Vedi il
   paragrafo 1.4.
2. Nel campo **Etichette** scrivi, separate da virgola, le parole che ti
   serviranno per ritrovarli: codice commessa, fornitore, tipo di documento.
   Esempio: `C-2024-015, fornitori`.
3. Premi **Carica**.

In alto a destra compare un messaggio, ad esempio *«Caricati 4 file. Estrazione
in corso (4 in coda).»*. Se un file era già stato caricato, il messaggio dice
*«…, 1 già in archivio»*: lo stesso file non viene mai duplicato.

## 1.2 L'archivio e lo stato di lavorazione

![L'archivio con i documenti pronti e tre DURC selezionati](img/04-archivio.png)

Ogni documento passa per questi stati:

| Stato | Significato |
|---|---|
| **in-coda** | aspetta il suo turno |
| **in-lavorazione** | il programma sta leggendo il testo |
| **pronto** | si può cercare e verificare |
| **errore** | la lettura non è riuscita: il motivo è scritto sotto lo stato |

La tabella si aggiorna da sola ogni 5 secondi finché c'è qualcosa in lavorazione;
**Aggiorna** la ricarica subito.

La colonna **Origine** dice come è stato letto il testo:

- **testo nativo**: PDF "nato al computer", letto direttamente, in un attimo;
- **OCR PaddleOCR**: scansione o fotografia, letta dal programma **OCR Documenti**
  della suite (circa un secondo e mezzo per pagina). Se OCR Documenti è spento si
  accende da solo: la prima scansione aspetta una decina di secondi in più;
- **OCR Tesseract (ripiego)**: OCR Documenti non era utilizzabile (non si è acceso,
  ha dato errore, file TIFF o più di 200 pagine) e la scansione è stata letta con
  Tesseract, più lento (qualche secondo per pagina) e meno preciso. Il motivo si legge
  tenendo il mouse fermo sulla scritta. **Rielabora** la rilegge con PaddleOCR.

Un PDF con pochissimo testo (meno di circa 200 caratteri) viene trattato come
scansione e passa dall'OCR.

## 1.3 Azioni sulla riga

- **casella a sinistra**: seleziona il documento per la verifica (si attiva
  solo quando è *pronto*). La scelta vale anche nella scheda **Verifiche**;
- **Rielabora**: rilegge il documento da capo (utile dopo un errore);
- **Elimina**: chiede conferma (*«Eliminare "…" e le sue verifiche?»*) e
  cancella il documento **insieme alle sue verifiche**.

## 1.4 PDF firmati digitalmente (.p7m, .tsd, .m7m, firma dentro il PDF)

Un documento firmato con la firma digitale può arrivare in diversi modi. Tutti
si caricano come un PDF qualunque:

| File | Cos'è |
|---|---|
| `.p7m` (es. `contratto.pdf.p7m`) | una "busta" che contiene il PDF e la firma |
| `.tsd` o `.m7m` (es. `contratto.pdf.p7m.tsd`) | la stessa busta con accanto la **marca temporale**, che prova la data della firma (li producono Dike e ArubaSign) |
| PDF con la firma dentro (es. `contratto.pdf`) | il PDF stesso contiene la firma: si apre con qualunque lettore PDF e Acrobat mostra il pannello delle firme |

Durante la lettura il programma:

1. legge il PDF (testo nativo o OCR, come sempre): per le buste apre la busta e
   legge il PDF che c'è dentro, il PDF con la firma dentro lo legge così com'è;
2. **verifica la firma**: che il documento non sia stato modificato dopo la
   firma, che il certificato sia di un ente certificatore riconosciuto (elenchi
   ufficiali europei e di AgID), che non sia revocato o scaduto, e l'eventuale
   marca temporale (quella della busta `.tsd`/`.m7m` vale come data della
   firma: una firma con il certificato oggi scaduto resta valida se la marca è
   del periodo in cui il certificato valeva).

Un file `.p7s` da solo **non si carica**: contiene solo la firma, senza il
documento firmato. Il programma risponde *«Firma staccata .p7s: serve anche il
documento firmato. Caricare la busta .p7m oppure il PDF»*: carica il PDF (o
chiedi a chi lo ha mandato la busta `.p7m`).

Accanto al nome compare un bollino:

![Due DURC firmati: uno valido, uno modificato dopo la firma](img/12-pdf-firmati.png)


| Bollino | Significato |
|---|---|
| **Firma valida** (verde) | tutto in regola |
| **Firma NON valida** (rosso) | documento modificato dopo la firma, certificato revocato, scaduto senza marca temporale… il motivo è scritto sotto |
| **Firma da verificare** (giallo) | il programma non ha potuto completare il controllo (per esempio manca la rete per sapere se il certificato è revocato, o l'ente non è negli elenchi): **Rielabora** ripete la verifica |
| **Firma non verificata** (giallo) | solo per i PDF con la firma dentro: il componente della firma non c'è o non è riuscito a leggerla. Il testo è stato letto lo stesso; il motivo è scritto sotto |

Sotto il bollino una riga dice chi ha firmato, con quale ente e quando, e da
dove viene la firma (per esempio *«Firma valida: Mario Rossi (InfoCert S.p.A.),
12/03/2024 · busta .tsd con marca temporale»* oppure *«… · firma dentro il
PDF»*). Una firma non valida **non blocca** la lettura: il documento si cerca e
si verifica lo stesso. Per le buste il link **originale firmato** scarica il
`.p7m` (o `.tsd`, `.m7m`) così come è arrivato; un PDF con la firma dentro non
ha questo link, perché l'originale è il PDF stesso che hai caricato.

Se compare l'errore *«Componente firma digitale non installato»* (su una busta),
o la stessa frase sotto il bollino **Firma non verificata** (su un PDF con la
firma dentro), chiedi all'amministratore di lanciare `shared\firma\installa.bat`
(lo fa da solo `avvia.bat` al primo avvio), poi premi **Rielabora**.

Per controllare la firma dentro una checklist c'è la regola `firma`
([capitolo 3](03-checklist.md)): vale per tutti i formati, anche per i PDF con
la firma dentro.

[Avanti: Cercare nei documenti →](02-ricerca.md)
