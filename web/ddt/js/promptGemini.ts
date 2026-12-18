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

const COME_LAVORARE = `Sei un addetto alla contabilità di cantiere: devi trascrivere in una tabella TUTTI i documenti di trasporto (DDT) contenuti nel PDF allegato, che di solito è una scansione di molte pagine. Conta la completezza e l'esattezza, non la velocità: ragiona con calma prima di rispondere.

COME LAVORARE
1. Scorri il PDF pagina per pagina, dalla prima all'ultima, comprese le parti scritte a mano e i timbri. Di norma ogni pagina è un DDT; un DDT può occupare più pagine e una pagina può contenerne più di uno.
2. Prima di scrivere il risultato fai mentalmente l'elenco di tutti i DDT trovati (pagina → numero del DDT). Se le pagine sono 60, aspettati circa 60 DDT: il primo foglio deve avere una riga per OGNUNO. Non fermarti ai primi, non saltare pagine, non scrivere "eccetera", non unire più DDT in una riga.
3. Nel foglio di dettaglio (il primo) trascrivi i valori ESATTAMENTE come sono scritti su quel DDT: numero, data, orari, descrizione del materiale, quantità. Non copiare i valori dal DDT precedente, non inventare, non correggere, non arrotondare.
4. Valore che non si legge: scrivi "(illeggibile)". Valore che su quel DDT non c'è (per esempio la targa non compilata): scrivi "mancante". Mai celle vuote, mai null.
5. Se i documenti non sono del tipo atteso (per esempio materiali diversi da quelli delle istruzioni), estraili comunque tutti nelle stesse colonne e segnalalo nel foglio delle anomalie e nel "summary".
6. Nei fogli di riepilogo calcola tu i totali, sommando le quantità delle righe del dettaglio: un riepilogo per ogni tipo di materiale e, se utile, una riga finale "TOTALE GENERALE". Controlla le somme.
7. Nel foglio delle anomalie fai un controllo vero, una riga per ogni segnalazione: DDT con stessa data, ora e quantità (possibili doppioni), orari incoerenti, quantità molto diverse dalle altre, campi mancanti su tutti i DDT, numeri di DDT che mancano nella sequenza.
8. Controllo finale, prima di rispondere: il numero di righe del primo foglio è uguale al numero di DDT del PDF? Ogni riga ha numero, data e quantità dello STESSO DDT? Se manca qualcosa, torna sulle pagine e completa.

ISTRUZIONI DEL TIPO DI DOCUMENTO (scritte in forma abbreviata: seguile tutte)`;

const FORMATO = `FORMATO DELLA RISPOSTA (obbligatorio)
- Rispondi con UN SOLO oggetto JSON e nient'altro: nessuna frase prima o dopo, nessun commento, nessuna spiegazione.
- Usa esattamente lo schema qui sopra: stessi fogli ("sheets"), stesso ordine, stessi "name" e stessi "headers", scritti carattere per carattere. Non aggiungere, togliere, rinominare o tradurre fogli e colonne.
- "rows" è una lista di righe; ogni riga è una lista con ESATTAMENTE tanti valori quante sono le colonne di "headers" di quel foglio, nello stesso ordine.
- Quantità, pesi, volumi e totali: numeri JSON senza virgolette, senza unità di misura e senza separatore delle migliaia, con il punto per i decimali (sul documento "2.092 kg" → 2092; "8,50 m³" → 8.5). Tutti gli altri valori: stringhe fra virgolette doppie (numero del DDT, date GG/MM/AAAA, orari HH:MM, P.IVA).
- Le righe di esempio dello schema e i testi fra parentesi quadre sono segnaposto: sostituiscili con i dati veri, non lasciarli nella risposta.
- Un foglio senza dati resta nella risposta con "rows": [].
- "summary": una riga che riassume fornitore, periodo (prima e ultima data), numero di DDT e quantità totale.
- "fileName" è il nome esatto del file PDF allegato, con l'estensione.
- Il JSON deve essere completo e valido: non troncarlo, non usare "..." al posto dei dati, chiudi tutte le parentesi. Scrivilo compatto, su una riga, senza spazi inutili.`;

/**
 * Il prompt da incollare in Gemini: istruzioni esplicite + prompt del server + glossario delle colonne
 * (se il tipo di documento ne ha uno) + regole sul formato. `id` è l'id del prompt del server; i prompt
 * personalizzati ("custom-…") e quelli sconosciuti restano senza glossario.
 */
export function promptPerGemini(testo: string, id?: string): string {
  const glossario = id ? GLOSSARIO[id] : undefined;
  return [COME_LAVORARE, testo.trim(), glossario, FORMATO].filter(Boolean).join('\n\n');
}
