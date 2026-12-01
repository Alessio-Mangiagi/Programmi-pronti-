<!-- "><(((º> sabusabu <º)))><" -->
# 10. Moduli: compilare una maschera da un documento

La pagina **Moduli** (area Documenti, menu a sinistra) legge un documento che non è una lettera (DDT, verbale,
certificato, fattura) e compila la **maschera del modulo** con i dati che trova. Tu ricontrolli, correggi e confermi:
nasce il **PDF del modulo** e i dati del fornitore restano in **anagrafica** per i documenti successivi.

Le maschere sono quelle preparate per l'azienda. Finché non arrivano le maschere vere ci sono i moduli di esempio,
con «(esempio)» nel nome.

![Pagina Moduli: nuovo modulo da un documento, allegati della posta, moduli compilati](img/43-moduli.png)

## Nuovo modulo da un documento

1. Scegli il **Modulo** da compilare.
2. Scegli il **Documento**: PDF, Word (.docx), testo o foto, fino a 25 MB.
3. Premi **Leggi e compila**.

In alternativa premi **Scegli un allegato della posta**: compaiono gli allegati salvati dalla posta automatica,
dal più recente. Premi **Compila** sulla riga giusta.

**Prima legge il PC**: il testo del documento e le etichette del modulo («DDT n.», «Data documento», «Partita
IVA»…). Se il documento è una scansione o una foto, il PC non ne legge il testo e i campi restano da scrivere.

**Claude solo se lo chiedi**: con la spunta **Completa con Claude i campi che il PC non trova**, i soli campi
mancanti li legge Claude. Il documento viene inviato ad Anthropic. Se l'amministratore ha impostato «auto», Claude
interviene da solo e la spunta è già messa; con «no» la spunta non c'è.

## Ricontrollare e confermare

![Modulo compilato in bozza, con la fonte di ogni dato](img/44-modulo-compilato.png)

Accanto a ogni campo c'è da dove viene il dato:

| Etichetta | Significato |
|---|---|
| **dal documento** | letto dal PC nel documento |
| **letto da Claude** | letto da Claude: ricontrollalo |
| **anagrafica fornitore** | dato già registrato del fornitore (riconosciuto dalla partita IVA) |
| **scritto a mano** | corretto o scritto da te |

I campi obbligatori sono segnati con l'asterisco. Se sono ancora vuoti, il riquadro è giallo.

- **Salva bozza** tiene le correzioni: il modulo resta nell'elenco **Moduli compilati** e si riapre con **Apri**.
- **Conferma** chiede tutti i campi obbligatori, crea il PDF (**Scarica PDF**) e registra i dati del fornitore. Un
  modulo confermato non si modifica più: per cambiarlo se ne crea uno nuovo.
- **Documento letto** scarica la copia del documento da cui è stato compilato.

**Dati del fornitore.** Un dato già registrato per un fornitore (per esempio l'IBAN del conto dedicato) non viene mai
sostituito da quello letto nel documento. Se nel documento c'è un valore diverso, sotto il campo compare
«ATTENZIONE: nel documento c'è un valore diverso…»: un IBAN cambiato è il segnale tipico delle truffe. Per cambiare
davvero il dato registrato, dopo una verifica diretta con il fornitore, metti la spunta **Aggiorna i dati registrati
del fornitore** prima di **Conferma**.

**Testo del modulo.** Se il modulo ha parti di testo fisso (per esempio l'articolo sulla tracciabilità dei
pagamenti), sotto i campi le vedi con i dati di adesso, come finiranno nel PDF.

## Chi la vede

Gli amministratori e gli utenti dell'area Documenti. L'uso di Claude (no / conferma / auto) lo decide
l'amministratore nelle Impostazioni, con il codice di conferma via email.
