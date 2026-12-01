<!-- "><(((º> sabusabu <º)))><" -->
# 3. Le checklist

[← Indice](README.md)

Una **checklist** è l'elenco dei requisiti da controllare su un tipo di
documento (es. "Idoneità fornitore", "Documenti di cantiere"). Si scrive una
volta e si riusa su tutti i documenti.

Apri la scheda **📋 Checklist**: a sinistra l'elenco con il numero di requisiti,
a destra la checklist scelta, requisito per requisito.

![L'editor a campi della checklist, con la prova di una regola sul DURC](img/13-checklist-editor.png)

Al primo avvio c'è la checklist **"Esempio — idoneità fornitore"**: mostra
come si scrivono le regole. Si può copiare, modificare o eliminare.

## 3.1 Come è fatta una checklist

Ogni requisito è un riquadro con questi campi:

| Campo | Cosa contiene |
|---|---|
| **Codice** | codice breve stampato nei report, es. `DURC-02` |
| **Titolo** | la domanda in chiaro, es. "DURC non scaduto" |
| **Obbligatorio** | spuntato = se manca è **Non conforme**; senza spunta = se manca è solo **Da controllare** |
| **Regola** | come controllarlo: compaiono solo i campi che servono a quella regola (vedi sotto) |
| **Descrizione** | facoltativa, una nota per chi legge |

Le sette regole:

| Regola | Controlla che… | Campi | Esempio |
|---|---|---|---|
| **Deve contenere** | compaia almeno una delle parole indicate | Termini, uno per riga | "documento unico di regolarità contributiva" oppure "durc" |
| **Non deve contenere** | **non** compaia nessuna delle parole indicate | Termini | "non risulta regolare", "irregolare" |
| **Valore trovato con un pattern** | ci sia un dato con una certa forma, e lo riporta | Pattern, Gruppo | una partita IVA di 11 cifre |
| **Data non scaduta** | una data trovata sia nel futuro; con il *preavviso* (es. 30 giorni) una data vicina dà **Da controllare** | Pattern, Gruppo, Preavviso | "Scadenza validità 30/01/2027" |
| **Numero in un intervallo** | un numero trovato stia fra un minimo e un massimo | Pattern, Gruppo, Minimo, Massimo | un importo, una percentuale |
| **Controllo a mano** | nessun controllo automatico: l'esito è sempre **Da controllare**, decide una persona | — | firma autografa leggibile, timbro |
| **Firma digitale valida** | il documento sia **firmato digitalmente** (busta `.p7m`, `.tsd`, `.m7m` o PDF con la firma dentro) con firma valida | Firmatari attesi, facoltativi: nome o codice fiscale (ne basta uno) | `RSSMRA80A01H501U` |

La regola `firma` non guarda il testo ma l'esito della verifica della firma
([paragrafo 1.4](01-documenti.md)), e vale allo stesso modo per le buste e per i
PDF con la firma dentro: firma valida = **OK**; da verificare, o PDF firmato
che il programma non ha potuto verificare (bollino **Firma non verificata**) =
**Da controllare**; non valida, documento non firmato o firmato da un altro =
**Non conforme** (o **Da controllare** se il requisito non è obbligatorio).

Le regole con il **Pattern** usano un modello di ricerca tecnico (espressione
regolare): per scriverne una nuova conviene partire da quelle dell'esempio o farsi
aiutare (vedi anche il pulsante **Estrai requisiti** in
[Analisi con Claude](05-analisi-claude.md), che ricava una checklist da un capitolato).

**Prova sul documento.** In fondo scegli un documento già letto in **Documento per
le prove**; poi **Prova sul documento** su un requisito dice subito cosa succede
(**OK**, **Non conforme**, **Da controllare**), perché e dove l'ha trovato. Non salva
niente e non crea una verifica: serve a sistemare una regola prima di usarla.

**JSON.** Il pulsante **JSON** in alto mostra la checklist intera come testo
strutturato, per copiarla o incollarne una: tornando su **Campi** le modifiche
restano.

## 3.2 Creare, modificare, eliminare

- **+ Nuova**: chiede il nome e crea una checklist vuota;
- clic sul nome a sinistra: la mostra;
- **Aggiungi requisito** ne mette uno nuovo in fondo; **Su** e **Giù** cambiano
  l'ordine, **Togli** lo toglie;
- premi **Salva** → *«Checklist salvata.»*. Se manca qualcosa (codice, titolo,
  termini, un pattern scritto male) compare un errore rosso che dice quale
  requisito sistemare, e niente viene salvato;
- **Elimina**: chiede conferma. Le verifiche già fatte con quella checklist restano.

Consiglio pratico: per creare una checklist simile a una esistente, premi **JSON**,
copia tutto il testo, premi **+ Nuova**, poi **JSON**, incolla, cambia il nome e salva.

## 3.3 Chi può modificare le checklist

Tutti quelli che entrano leggono le checklist, le usano nelle verifiche e provano le
regole. **Crearle, cambiarle ed eliminarle** può farlo solo chi è abilitato: chi non lo
è vede i campi in grigio e la nota *«per modificarle serve il permesso, che dà un
amministratore»*.

Gli **amministratori** possono sempre, e sono gli unici che decidono chi altro può:
sotto l'editor hanno il riquadro **Chi può modificare le checklist**, dove si scrive lo
username del portale delle persone da abilitare, uno per riga, e si preme **Salva l'elenco**.
Per togliere il permesso basta cancellare la riga e salvare.

![Il riquadro degli amministratori: chi può modificare le checklist](img/14-checklist-permessi.png)

[← Cercare nei documenti](02-ricerca.md) · [Avanti: Verificare i documenti →](04-verifiche.md)
