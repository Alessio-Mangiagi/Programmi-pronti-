// "><(((º> sabusabu <º)))><"
/**
 * promptGemini.ts — il prompt da copiare quando la finestra si apre su Gemini (prova del 18/12/2026).
 *
 * Perché esiste. I prompt del server (server/servizi/prompts.ts) sono scritti in forma abbreviata e
 * messi a punto su Claude: sigle nelle colonne ("ClRes", "SetTeo"), regole in una riga sola. Gemini
 * con lo stesso testo riassume, salta dei DDT, cambia le colonne o aggiunge frasi attorno al JSON.
 * Qui il prompt di sempre viene avvolto da istruzioni esplicite: come lavorare, come deve essere fatto
 * il JSON, che cosa vuol dire ogni colonna abbreviata.
 *
 * Come si inserisce: app.tsx chiama promptPerGemini() al momento della copia negli appunti (dal
 * 18/12/2026 la finestra si apre solo su Gemini). Il testo del server non cambia: la lettura diretta
 * con Claude continua a ricevere il prompt originale. Vale anche per i prompt personalizzati (senza glossario).
 */

/** Che cosa vuol dire ogni colonna abbreviata, per tipo di documento (id del prompt del server). */
const GLOSSARIO: Record<string, string> = {
  ddt: `SIGNIFICATO DELLE COLONNE (DDT calcestruzzo)
Foglio F1, una riga per ogni DDT:
- Fornitore = ragione sociale dell'impianto che consegna; P.IVA Fornitore = 11 cifre, nell'intestazione.
- N°DDT = numero del documento di trasporto; Data = data del DDT (GG/MM/AAAA).
- OraCarico = ora di carico o di partenza dall'impianto; OraArrivo = arrivo in cantiere; IniScarico / FinScarico = inizio e fine scarico (HH:MM).
- Targa = targa dell'autobetoniera.
- WBS = codice WBS o commessa, se indicato; ParteOpera = parte d'opera o destinazione del getto (es. "fondazione pila 3").
- ClRes = classe di resistenza (es. C25/30, Rck 30); ClCons = classe di consistenza (es. S4); ClCem = tipo di cemento (es. CEM II/A-LL 42,5R); Cloruri = classe di contenuto di cloruri (es. Cl 0,20); A/C = rapporto acqua/cemento.
- m³ = metri cubi consegnati con QUESTO DDT (non il progressivo della giornata).
- Note = annotazioni a penna, timbri, aggiunte d'acqua, riserve.
Foglio F2: una riga per ogni coppia DDT + tipo di calcestruzzo, con il totale dei m³.
Foglio F3: una riga per ogni componente della dosatura stampata sul DDT (sabbia, ghiaia, cemento, acqua, additivi): SetTeo = quantità teorica di ricetta, SetCorr = quantità corretta, SetDos = quantità dosata, Diff = differenza, Err% = errore percentuale. Se il DDT non riporta la dosatura, lascia "rows" vuoto in F3.
Foglio F4: una riga per ogni anomalia (DDT doppio, m³ fuori dal normale per un'autobetoniera, orari incoerenti, campi illeggibili).`,
  'ddt-scan': `SIGNIFICATO DELLE COLONNE (DDT inerti)
Foglio "DDT Inerti", una riga per ogni DDT:
- Fornitore = ditta che cede il materiale; P.IVA Fornitore = 11 cifre, nell'intestazione.
- Data = data del DDT (GG/MM/AAAA); N°DDT = numero del documento.
- Descrizione = materiale trasportato (es. misto granulometrico, sabbia, pietrisco).
- OraCarico / OraScarico = orari (HH:MM); Vettore = chi trasporta; Targa = targa del mezzo.
- u.m. = unità di misura (ton, m³, kg); Quantità = solo il numero.
- Destinazione/WBS = luogo di destinazione o codice WBS.
Foglio F2: totali della quantità per materiale, unità di misura e destinazione.
Foglio F3: una riga per ogni anomalia (stessa targa alla stessa ora, quantità fuori dal normale, numeri di DDT mancanti nella sequenza, orari incoerenti).`,
  'ddt-inerti': `SIGNIFICATO DELLE COLONNE (DDT materiali di cava)
Foglio F1, una riga per ogni DDT e per ogni tipo di materiale spuntato:
- Cedente = chi spedisce (in alto a sinistra); P.IVA Cedente = 11 cifre; Cessionario = chi riceve.
- N°DDT e Data = in alto a destra (data GG/MM/AAAA); Luogo Destinazione = dove va il materiale.
- Causale = causale del trasporto (es. vendita); A Mezzo = chi trasporta: "Vettore", "Cedente" o "Cessionario", secondo la casella segnata a penna.
- Targa = spesso scritta a mano nelle annotazioni; Tipo Materiale = la voce spuntata nella tabella.
- Quantità Mc = metri cubi; Peso Kg e N. Colli = solo se presenti; Ora Ritiro = HH:MM.
Foglio F2: totale dei Mc per tipo di materiale.
Foglio F3: anomalie, più una riga per ogni pagina scartata con il motivo.`,
  'registro-fir': `SIGNIFICATO DELLE COLONNE (Registro FIR)
Una riga per ogni formulario:
- DUD = numero del formulario; Produttore, Destinatario, Trasportatore = denominazione e P.IVA (11 cifre) di ciascuno.
- N. Autorizzazione = autorizzazione o iscrizione all'Albo del trasportatore; Conducente = nome di chi guida; Targa Mezzo = targa del veicolo.
- Data Trasporto = GG/MM/AAAA; Ora Inizio / Ora Fine Trasporto = HH:MM; Mese = mese del trasporto in lettere; Durata Trasporto = differenza fra le due ore.
- Rifiuto - Denominazione = descrizione del rifiuto; CER = codice a 6 cifre (es. 17 05 04).
- Volume [mc] e Q.TA' [kg] = solo il numero.`,
};

const COME_LAVORARE = `Sei un addetto alla contabilità di cantiere che trascrive documenti in una tabella. Lavora con precisione, senza interpretare e senza riassumere.

COME LAVORARE
1. Leggi TUTTE le pagine del PDF allegato, dalla prima all'ultima, comprese le parti scritte a mano e i timbri.
2. Conta quanti documenti ci sono. Ogni documento deve comparire nel risultato: non fermarti ai primi, non scrivere "eccetera", non raggruppare più documenti in una riga.
3. Trascrivi i valori come sono scritti sul documento. Non inventare, non calcolare valori che non ci sono, non correggere.
4. Valore che non si legge: scrivi "(illeggibile)". Valore che sul documento non c'è: scrivi "mancante". Mai celle vuote, mai null.
5. Prima di rispondere, ricontrolla ogni riga: numero del documento, data, targa e quantità devono essere quelli dello stesso documento.

ISTRUZIONI DEL TIPO DI DOCUMENTO (scritte in forma abbreviata: seguile tutte)`;

const FORMATO = `FORMATO DELLA RISPOSTA (obbligatorio)
- Rispondi con UN SOLO oggetto JSON e nient'altro: nessuna frase prima o dopo, nessun commento, nessuna spiegazione.
- Usa esattamente lo schema qui sopra: stessi fogli ("sheets"), stesso ordine, stessi "name" e stessi "headers", scritti carattere per carattere. Non aggiungere, togliere, rinominare o tradurre fogli e colonne.
- "rows" è una lista di righe; ogni riga è una lista con ESATTAMENTE tanti valori quante sono le colonne di "headers" di quel foglio, nello stesso ordine.
- Tutti i valori sono stringhe fra virgolette doppie, anche i numeri, scritti come sul documento. Nelle quantità scrivi solo il numero, senza unità di misura.
- Le righe di esempio dello schema e i testi fra parentesi quadre sono segnaposto: sostituiscili con i dati veri, non lasciarli nella risposta.
- Un foglio senza dati resta nella risposta con "rows": [].
- "fileName" è il nome esatto del file PDF allegato, con l'estensione.
- Il JSON deve essere completo e valido: non troncarlo, non usare "..." al posto dei dati, chiudi tutte le parentesi.`;

/**
 * Il prompt da incollare in Gemini: istruzioni esplicite + prompt del server + glossario delle colonne
 * (se il tipo di documento ne ha uno) + regole sul formato. `id` è l'id del prompt del server; i prompt
 * personalizzati ("custom-…") e quelli sconosciuti restano senza glossario.
 */
export function promptPerGemini(testo: string, id?: string): string {
  const glossario = id ? GLOSSARIO[id] : undefined;
  return [COME_LAVORARE, testo.trim(), glossario, FORMATO].filter(Boolean).join('\n\n');
}
