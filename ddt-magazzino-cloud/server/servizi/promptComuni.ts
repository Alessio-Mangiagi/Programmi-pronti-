// "><(((º> sabusabu <º)))><"
/**
 * promptComuni.ts — la parte uguale per tutti i prompt di lettura dei PDF: come lavorare e come deve
 * essere fatta la risposta JSON.
 *
 * Perché esiste. Fino al 18/12/2026 i prompt erano scritti in forma abbreviata ("ogni DDT→≥1 riga
 * F1+F2"), messa a punto su Claude. Dal 18/12 il flusso «copia e incolla» apre Gemini, che con quel
 * testo saltava dei DDT e sbagliava le colonne. Dal 21/12/2026 tutti i prompt sono scritti per esteso e
 * valgono allo stesso modo per Gemini (copia e incolla) e per Claude (lettura diretta con l'API):
 * metodo → istruzioni del tipo di documento → formato.
 *
 * Come si inserisce: servizi/prompts.ts compone i prompt preimpostati con componiPrompt(); la pagina
 * (web/ddt/js/promptGemini.ts) usa le stesse due parti per avvolgere i prompt personalizzati del
 * costruttore, che contengono solo le istruzioni del tipo di documento. File senza import: lo legge
 * anche la pagina, non deve tirarsi dietro codice del server.
 */

/** Riga che apre la parte sul formato: chi la trova nel testo sa che il prompt è già completo. */
export const TITOLO_FORMATO = 'FORMATO DELLA RISPOSTA (obbligatorio)';

export const COME_LAVORARE = `Sei un addetto alla contabilità di cantiere: devi trascrivere in una tabella TUTTI i dati richiesti dal PDF allegato, che spesso è una scansione di molte pagine. Conta la completezza e l'esattezza, non la velocità: ragiona con calma prima di rispondere.

COME LAVORARE
1. Scorri il PDF pagina per pagina, dalla prima all'ultima, comprese le parti scritte a mano e i timbri. Di norma ogni pagina è un documento; un documento può occupare più pagine e una pagina può contenerne più di uno.
2. Prima di scrivere il risultato fai mentalmente l'elenco di tutti i documenti trovati (pagina → numero del documento). Se le pagine sono 60, aspettati circa 60 documenti: il foglio di dettaglio (il primo) deve avere una riga per OGNUNO. Non fermarti ai primi, non saltare pagine, non scrivere "eccetera", non unire più documenti in una riga.
3. Nel foglio di dettaglio trascrivi i valori ESATTAMENTE come sono scritti su quel documento: numero, data, orari, descrizioni, quantità. Non copiare i valori dal documento precedente, non inventare, non correggere, non arrotondare.
4. Valore che non si legge: scrivi "(illeggibile)". Valore che su quel documento non c'è (per esempio la targa non compilata): scrivi "mancante". Mai celle vuote, mai null.
5. Se i documenti non sono del tipo descritto qui sotto (per esempio un materiale diverso), estraili comunque tutti nelle stesse colonne e segnalalo nel foglio delle anomalie, se c'è, e nel "summary".
6. Nei fogli di riepilogo calcola tu i totali, sommando le quantità delle righe del dettaglio, e controlla le somme.
7. Nel foglio delle anomalie fai un controllo vero, una riga per ogni segnalazione: documenti con stessa data, ora e quantità (possibili doppioni), orari incoerenti, quantità molto diverse dalle altre, campi mancanti su tutti i documenti, numeri che mancano nella sequenza.
8. Controllo finale, prima di rispondere: il numero di righe del foglio di dettaglio è uguale al numero di documenti del PDF? Ogni riga ha numero, data e quantità dello STESSO documento? Se manca qualcosa, torna sulle pagine e completa.`;

export const FORMATO = `${TITOLO_FORMATO}
- Rispondi con UN SOLO oggetto JSON e nient'altro: nessuna frase prima o dopo, nessun commento, nessuna spiegazione.
- Usa esattamente lo schema indicato: stessi fogli ("sheets"), stesso ordine, stessi "name" e stessi "headers", scritti carattere per carattere. Non aggiungere, togliere, rinominare o tradurre fogli e colonne.
- "rows" è una lista di righe; ogni riga è una lista con ESATTAMENTE tanti valori quante sono le colonne di "headers" di quel foglio, nello stesso ordine.
- Quantità, pesi, volumi, importi e totali: numeri JSON senza virgolette, senza unità di misura e senza separatore delle migliaia, con il punto per i decimali (sul documento "2.092 kg" → 2092; "8,50 m³" → 8.5). Tutti gli altri valori: stringhe fra virgolette doppie (numero del documento, date GG/MM/AAAA, orari HH:MM, P.IVA, targhe).
- Le righe di esempio dello schema e i testi fra parentesi quadre sono segnaposto: sostituiscili con i dati veri, non lasciarli nella risposta.
- Un foglio senza dati resta nella risposta con "rows": [].
- "summary": una riga che riassume il contenuto, nella forma indicata dallo schema.
- "fileName" è il nome esatto del file PDF allegato, con l'estensione; con più file allegati, i nomi uniti da " + ".
- Il JSON deve essere completo e valido: non troncarlo, non usare "..." al posto dei dati, chiudi tutte le parentesi. Scrivilo compatto, su una riga, senza spazi inutili.`;

/** Un prompt completo: metodo, poi le istruzioni del tipo di documento (con lo schema), poi il formato. */
export function componiPrompt(istruzioni: string): string {
  return [COME_LAVORARE, istruzioni.trim(), FORMATO].join('\n\n');
}

/** Vero se il testo è già un prompt completo (uno dei preimpostati): non va avvolto una seconda volta. */
export function promptCompleto(testo: string): boolean {
  return testo.includes(TITOLO_FORMATO);
}
