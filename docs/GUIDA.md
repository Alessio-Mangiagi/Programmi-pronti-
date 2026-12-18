# Guida — DDT e Magazzino

## Entrare

Le credenziali te le dà l'amministratore, oppure le chiedi tu: nella pagina di accesso **Richiedilo**,
scegli nome utente e password e scrivi per cosa ti serve. Quando l'amministratore approva, entri con quelle. La prima volta il programma chiede di scegliere una password
tua (almeno 10 caratteri, non solo cifre): quella ricevuta vale solo per il primo accesso. Se sbagli la password 5 volte
di fila, da quel PC aspetti 15 minuti.

In alto c'è la **commessa** in cui lavori. Se ne hai più di una, sceglila con **Cambia commessa**.
Vedi solo le commesse che l'amministratore ti ha abilitato.

Password dimenticata? Nella pagina di accesso **Password dimenticata?**: scrivi il tuo nome utente e
una password nuova. L'amministratore verifica che sia davvero tu (può chiamarti) e la approva; fino ad
allora vale quella vecchia.

## Leggere un DDT

**Con la lettura diretta** (riquadro verde *Leggi il DDT con Claude*, se l'amministratore l'ha attivata):
scegli il tipo di documento e trascina il PDF. Dopo 20-60 secondi si apre l'anteprima: controlla e
scarica l'Excel come sempre. Se il PDF è troppo grande o la lettura non riesce, usa il flusso qui sotto.

**Con Gemini** (copia e incolla; serve un account Google):

1. Nella scheda **Importa** clicca il tipo di documento (DDT calcestruzzo, inerti, fattura...):
   il prompt si copia e si apre Gemini.
2. In Gemini allega il PDF e incolla il prompt (Ctrl+V).
3. Copia la risposta JSON di Gemini e incollala nel campo della pagina.
4. Controlla l'anteprima: le celle da rivedere sono evidenziate. Correggi se serve.
5. **Scarica Excel**: il DDT si salva nella commessa e il materiale entra subito nel magazzino,
   nel cantiere della commessa, a tuo nome. Il messaggio dice quante righe sono entrate.

Se lo stesso DDT è già stato salvato, il programma lo segnala. Risalvare lo stesso export sostituisce
i carichi, non li raddoppia.

**Il nome dell'Excel.** Non supera mai i 10 caratteri (più `.xlsx`). Un nome corto resta com'è
(`DDT 001.pdf` → `DDT 001.xlsx`). Uno più lungo diventa **sigla + codice**: le prime 4 lettere della
prima parola del nome, di solito il fornitore, e 6 caratteri che lo rendono unico. Per esempio
`2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf` → `VINCkdjoed.xlsx`. Vale anche se a Gemini alleghi molti
PDF insieme: l'Excel è uno solo, con un nome di 10 caratteri. Lo stesso documento prende sempre lo stesso
nome (è così che il programma lo riconosce quando lo risalvi), e il nome intero dei PDF resta scritto
nell'export: l'amministratore lo vede nella scheda **Archivio**.

Il **paniere** raccoglie più estrazioni e le unisce in un solo Excel.

## Magazzino

Apri **Magazzino** dalla barra in alto.

- **Prelievo**: togli dal cantiere il materiale usato. Scegli l'ubicazione, tocca gli articoli (o
  scansiona il codice), correggi le quantità, scrivi la causale e **Registra prelievo**. Ogni riga
  diventa uno scarico a tuo nome.
- **Cerca**: scrivi un materiale, un mezzo o una targa. Per ogni articolo vedi **dove si trova e quanto**,
  in tutti i magazzini e cantieri (anche di altre commesse; il tuo cantiere è in verde con «qui»); per
  ogni mezzo dove sta e se è **libero**. Cercando un tipo di mezzo (es. «escavatore») vedi subito quanti
  ce ne sono e quali sono liberi.
- **Scansione**: inquadra codice a barre o QR di articoli, mezzi e ubicazioni.
- **Giacenze** e **Movimenti**: cosa c'è e dove, e chi ha mosso cosa (colonna **Chi**).
- **Mezzi**: in alto il riquadro **Dove sono**: per ogni tipo di mezzo quanti ce ne sono, quali sono liberi
  e dove. Sotto l'elenco con chi li usa, foto e storico degli spostamenti.
- **Scadenze dei mezzi**: nella scheda di un mezzo, *Nuova scadenza* (revisione, tagliando, assicurazione,
  bollo, verifica periodica) con una data, un limite di ore motore o tutti e due, e se si ripete (ogni N
  mesi / N ore). Quando il lavoro è fatto, **Fatta**: si registra chi e quando, e la successiva si crea da
  sola. *Aggiorna ore* tiene il contaore. La plancia (**Riepilogo**) mostra le scadenze passate o entro
  30 giorni / 50 ore e i noli che finiscono entro 7 giorni; nell'elenco Mezzi un'etichetta rossa o gialla.
- **Archivio del mezzo** (pulsante **Scheda** nell'elenco Mezzi; un mezzo nuovo apre subito la sua):
  - *Registro interventi*: **Nuovo intervento** per ogni lavoro fatto (data, tipo, lavori, ore, km,
    officina, costo), con fattura o rapporto allegati. Anche le scadenze segnate «Fatta» finiscono qui.
  - *Carica da Excel*: lo storico passato. Scarica il **Modello Excel** (dalla scheda ha già il codice
    del mezzo; dalla pagina Mezzi vale per tutta la flotta, con la colonna Mezzo = codice, targa o
    matricola), compilalo e caricalo: prima vedi l'anteprima (cosa entra, cosa c'è già, cosa ha errori),
    poi **Salva**. Lo stesso file caricato due volte non crea doppioni. Vanno bene anche i CSV.
  - *Documenti*: **Carica documento** per libretto, assicurazione, revisione, certificati CE, manuale,
    fatture: PDF fino a 2,9 MB o foto (dal telefono si fotografa il documento). Con *Scade il* il
    documento si colora quando sta per scadere.
- **Rapporti**: giacenze per ubicazione, movimenti del periodo, inventari e rettifiche con le differenze,
  scadenze dei mezzi, registro manutenzioni del periodo con i costi. Ognuno in **Excel** o **Stampa / PDF** (nella finestra di stampa «Salva come PDF»).
- **Etichette**: fogli A4 con codice a barre e QR da stampare.

Sul telefono la pagina si adatta e si può aggiungere alla schermata Home.

**Senza segnale** (in cantiere succede): aperto almeno una volta con la rete, il Magazzino si apre anche
senza, con le quantità dell'ultima volta (lo dice in alto). Un prelievo registrato senza rete resta sul
telefono: la barra in basso dice quanti ne aspettano, e partono da soli appena torna il segnale, con
l'ora in cui li hai fatti. Se uno non passa (per esempio la giacenza nel frattempo non basta) resta
**da rivedere**: *Invia comunque* oppure *Scarta*. Lo stesso prelievo non viene mai registrato due volte.

## Problemi

- *"Scegli la commessa"*: non hai una commessa abilitata o non l'hai ancora scelta.
- *"Giacenza insufficiente"*: stai togliendo più di quanto risulta; puoi confermare lo stesso.
- Per tutto il resto rivolgiti all'amministratore.
