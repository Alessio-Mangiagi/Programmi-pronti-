// prompts.ts — Prompt preimpostati per l'analisi dei PDF: FONTE UNICA.
// Li usano la conversione batch (engine), la CLI e la pagina Importa, che li
// riceve via GET /prompts (la vecchia copia in static/js/prompts.ts è stata
// eliminata proprio perché divergeva in silenzio da questa).
//
// Accanto ai preset di questo file ci sono i prompt scritti dagli utenti con la
// finestra "Costruttore prompt" (batch/promptCustom.ts, data/prompt-custom.json):
// `getPrompt` e `tuttiIPrompt` li includono, così motore, CLI e pagine li vedono
// senza sapere da dove arrivano.
//
// Dal 21/12/2026 i preset sono scritti per esteso (prima erano in forma abbreviata,
// tarata su Claude) e valgono allo stesso modo per Gemini (flusso «copia e incolla»)
// e per Claude (lettura diretta con l'API). Ogni preset è: metodo comune + istruzioni
// del tipo di documento qui sotto + formato comune (vedi promptComuni.ts).
// I nomi dei fogli e le colonne ("headers") NON vanno cambiati: il magazzino, i
// riepiloghi dei fornitori e il Registro FIR li leggono per nome.

import type { Db } from '../db/index';
import { componiPrompt } from './promptComuni';
import { listaPromptCustom } from './promptCustom';

// "><(((º> sabusabu <º)))><"
export interface BatchPrompt {
  id: string;
  label: string;
  description: string;
  text: string;
}

export const PROMPTS: BatchPrompt[] = [
  {
    id: 'ddt',
    label: 'DDT Calcestruzzo',
    description: 'Estrae DDT calcestruzzo in 4 fogli (F1–F4)',
    text: componiPrompt(`TIPO DI DOCUMENTO: DDT di calcestruzzo preconfezionato (bolle di consegna dell'impianto di betonaggio, anche registri con più bolle).

DOVE TROVARE I DATI
- Fornitore e sua P.IVA (11 cifre): nell'intestazione del DDT.
- Numero e data del DDT, targa dell'autobetoniera, metri cubi consegnati, classe del calcestruzzo (per esempio C25/30), orari di carico, arrivo e scarico: nel corpo del DDT, in parte stampati e in parte scritti a mano.
- Dosatura (sabbia, ghiaia, cemento, acqua, additivi): nella tabella di stampa dell'impianto, quando c'è.

FOGLI E COLONNE
Foglio "F1-Dettaglio DDT": una riga per ogni DDT (almeno una riga per ogni DDT del PDF).
- Fornitore = ragione sociale dell'impianto che consegna; P.IVA Fornitore = 11 cifre.
- N°DDT = numero del documento di trasporto; Data = data del DDT (GG/MM/AAAA).
- OraCarico = ora di carico o di partenza dall'impianto; OraArrivo = arrivo in cantiere; IniScarico e FinScarico = inizio e fine dello scarico (HH:MM).
- Targa = targa dell'autobetoniera.
- WBS = codice WBS o commessa, se indicato; ParteOpera = parte d'opera o destinazione del getto (per esempio "fondazione pila 3").
- ClRes = classe di resistenza (per esempio C25/30, Rck 30); ClCons = classe di consistenza (per esempio S4); ClCem = tipo di cemento (per esempio CEM II/A-LL 42,5R); Cloruri = classe di contenuto di cloruri (per esempio Cl 0,20); A/C = rapporto acqua/cemento.
- m³ = metri cubi consegnati con QUESTO DDT (non il progressivo della giornata).
- Note = annotazioni a penna, timbri, aggiunte d'acqua, riserve.
Foglio "F2-Riepilogo Cls": almeno una riga per ogni DDT, una per ogni tipo di calcestruzzo del DDT, con il totale dei m³ di quel tipo.
Foglio "F3-Composizione": una riga per ogni componente della dosatura stampata sul DDT. SetTeo = quantità teorica di ricetta, SetCorr = quantità corretta, SetDos = quantità dosata, Diff = differenza, Err% = errore percentuale. Se il DDT non riporta la dosatura, non scrivere righe per quel DDT.
Foglio "F4-Anomalie": una riga per ogni anomalia (DDT doppio, m³ fuori dal normale per un'autobetoniera, orari incoerenti, campi illeggibili). Vuoto se non ce ne sono.

SCHEMA DELLA RISPOSTA
{"summary":"DDT calcestruzzo — [Fornitore] — [Data] — [N DDT] — Tot [m³] m³","fileName":"[nome esatto del PDF allegato]","sheets":[
{"name":"F1-Dettaglio DDT","description":"una riga per DDT","headers":["Fornitore","P.IVA Fornitore","N°DDT","Data","OraCarico","Targa","WBS","ParteOpera","ClRes","ClCons","ClCem","Cloruri","A/C","m³","Note","OraArrivo","IniScarico","FinScarico"],"rows":[]},
{"name":"F2-Riepilogo Cls","description":"aggregato per tipo cls","headers":["Fornitore","N°DDT","Data","TipoCls","Totale m³","WBS"],"rows":[]},
{"name":"F3-Composizione","description":"dosatura per DDT","headers":["N°DDT","Fornitore","Componente","UM","SetTeo","SetCorr","SetDos","Diff","Err%"],"rows":[]},
{"name":"F4-Anomalie","description":"anomalie (vuoto se nessuna)","headers":["N°","DDT","Campo","Segnalazione"],"rows":[]}
]}`),
  },
  {
    id: 'ddt-scan',
    label: 'DDT Scansione Pulita',
    description: 'Scarta le pagine non pertinenti e estrae i DDT nella stessa struttura (F1–F4)',
    text: componiPrompt(`TIPO DI DOCUMENTO: DDT di materiali sfusi o a peso consegnati in cantiere: inerti (misto granulometrico, inerti da cava) e, nelle stesse colonne, qualsiasi altro materiale che il PDF contenga (per esempio gabbie d'armatura a kg).

DOVE TROVARE I DATI
- Fornitore e sua P.IVA (11 cifre): nell'intestazione del DDT.
- Numero e data del DDT, descrizione del materiale, unità di misura (ton, m³, kg) e quantità: nel corpo del DDT.
- Vettore o trasportatore, targa, orari di carico e di scarico, destinazione o codice WBS: nei riquadri del trasporto, spesso scritti a mano.

FOGLI E COLONNE
Foglio "DDT Inerti": una riga per ogni DDT.
- Fornitore = ditta che cede il materiale; P.IVA Fornitore = 11 cifre.
- Data = data del DDT (GG/MM/AAAA); N°DDT = numero del documento.
- Descrizione = materiale trasportato, come scritto sul DDT (per esempio "misto granulometrico", "GABBIE PER PALI - TIPO: MU08c 12M").
- OraCarico = ora di carico o di inizio trasporto; OraScarico = ora di scarico o di arrivo, se scritta (HH:MM).
- Vettore = chi trasporta (nome del trasportatore, oppure "Mittente" o "Destinatario" secondo la casella segnata); Targa = targa del mezzo.
- u.m. = unità di misura (ton, m³, kg); Quantità = solo il numero.
- Destinazione/WBS = luogo di destinazione o codice WBS.
Foglio "F2-Riepilogo": una riga per ogni combinazione di materiale, unità di misura e destinazione, con il totale della quantità (nella colonna Data il periodo: prima e ultima data); in fondo una riga "TOTALE GENERALE" con il numero dei DDT.
Foglio "F3-Anomalie": una riga per ogni anomalia (stessa targa alla stessa ora, DDT con stessa data, ora e quantità, quantità fuori dal normale, numeri di DDT mancanti nella sequenza, orari incoerenti, campi assenti su tutti i DDT). Vuoto se non ce ne sono.

SCHEMA DELLA RISPOSTA
{"summary":"DDT inerti — [Fornitore] — [Data/periodo] — [N DDT] — Tot [Quantità] [u.m.]","fileName":"[nome esatto del PDF allegato]","sheets":[
{"name":"DDT Inerti","description":"una riga per DDT","headers":["Fornitore","P.IVA Fornitore","Data","N°DDT","Descrizione","OraCarico","OraScarico","Vettore","Targa","u.m.","Quantità","Destinazione/WBS"],"rows":[]},
{"name":"F2-Riepilogo","description":"aggregato per materiale/destinazione","headers":["Fornitore","Data","Descrizione","u.m.","Totale Quantità","Destinazione/WBS"],"rows":[]},
{"name":"F3-Anomalie","description":"anomalie (vuoto se nessuna)","headers":["N°","DDT","Campo","Segnalazione"],"rows":[]}
]}`),
  },
  {
    id: 'ddt-inerti',
    label: 'DDT Materiali Inerti',
    description:
      'DDT di cava (inerti, misto stabilizzato, pietrisco, breccia) — scarta le pagine non pertinenti e estrae in F1–F3',
    text: componiPrompt(`TIPO DI DOCUMENTO: DDT di materiali di cava e inerti. NON è calcestruzzo: niente classe del calcestruzzo, niente dosatura.

PRIMA FASE — SCARTA LE PAGINE INUTILI
Scarta copertine, pagine bianche, certificati, lettere, fatture, doppioni e pagine illeggibili senza dati di un DDT. Una pagina è valida se contiene almeno uno di questi dati: numero del DDT o del documento di trasporto, targa, quantità in Mc o peso in Kg, tipo di materiale (materiale di cava, tout venant, misto stabilizzato, pietra per gabbioni, breccia di cava, inerti, ghiaia, pietrisco, sabbia), cedente o cessionario. Ogni pagina scartata va elencata nel foglio delle anomalie con il motivo.

SECONDA FASE — ESTRAI I DDT DALLE PAGINE VALIDE
Il modulo è il DDT standard (D.P.R. 472/1996 e 696/1996):
- Cedente (chi spedisce): in alto a sinistra, con ditta, indirizzo e P.IVA. Cessionario (chi riceve): subito sotto.
- Luogo di destinazione, numero e data del DDT: in alto a destra.
- Casella "a mezzo" (Vettore / Cedente / Cessionario): dice chi trasporta; di solito è segnata a penna con una X o un cerchio.
- Causale del trasporto: nel suo riquadro.
- Tabella delle quantità e dei beni: caselle di spunta per tipo di materiale, con i Mc accanto. Scrivi una riga per ogni tipo spuntato.
- Targa: spesso scritta a mano in "Annotazioni - Variazioni", non sulla riga del Vettore.
- Ora e data del ritiro, numero dei colli e peso in Kg: quando sono presenti.

FOGLI E COLONNE
Foglio "F1-Dettaglio DDT": almeno una riga per ogni DDT, una per ogni tipo di materiale spuntato.
- Cedente e P.IVA Cedente (11 cifre); N°DDT; Data (GG/MM/AAAA); Cessionario; Luogo Destinazione; Causale.
- A Mezzo = "Vettore", "Cedente" o "Cessionario", secondo la casella segnata.
- Targa; Tipo Materiale = la voce spuntata; Quantità Mc = metri cubi; Peso Kg e N. Colli = solo se presenti; Ora Ritiro (HH:MM); Note = annotazioni a penna.
Foglio "F2-Riepilogo Materiali": almeno una riga per ogni DDT, con il totale dei Mc per tipo di materiale.
Foglio "F3-Anomalie": anomalie, doppioni e quantità fuori dal normale, più una riga per ogni pagina scartata con il motivo. Vuoto se non ce ne sono.

SCHEMA DELLA RISPOSTA
{"summary":"DDT materiali inerti — [Cedente] — [Data] — [N DDT] — Tot [Mc] Mc — [N pagine scartate] pagine scartate","fileName":"[nome esatto del PDF allegato]","sheets":[
{"name":"F1-Dettaglio DDT","description":"una riga per DDT","headers":["Cedente","P.IVA Cedente","N°DDT","Data","Cessionario","Luogo Destinazione","Causale","A Mezzo","Targa","Tipo Materiale","Quantità Mc","Peso Kg","N. Colli","Ora Ritiro","Note"],"rows":[]},
{"name":"F2-Riepilogo Materiali","description":"aggregato per tipo materiale","headers":["Cedente","N°DDT","Data","Tipo Materiale","Totale Mc"],"rows":[]},
{"name":"F3-Anomalie","description":"anomalie e pagine scartate (vuoto se nessuna)","headers":["N°","DDT","Campo","Segnalazione"],"rows":[]}
]}`),
  },
  {
    id: 'wbs',
    label: 'WBS / Piano di Progetto',
    description: 'Estrae struttura WBS, attività, responsabili e costi',
    text: componiPrompt(`TIPO DI DOCUMENTO: WBS (Work Breakdown Structure) o piano di progetto. Qui il "documento" di cui parla il metodo è ogni attività del piano: una riga per ogni attività, nessuna esclusa.

FOGLI E COLONNE
Foglio "WBS": una riga per ogni attività, nell'ordine del documento.
- ID = codice gerarchico dell'attività come scritto nel piano (per esempio 1, 1.1, 1.1.2).
- Attività = nome dell'attività; Responsabile = persona o impresa incaricata.
- Durata = come scritta nel piano (per esempio "5gg"); Inizio e Fine = date GG/MM/AAAA.
- Costo = importo dell'attività, solo il numero; Note = vincoli, dipendenze, annotazioni.

SCHEMA DELLA RISPOSTA (la riga in "rows" è un esempio da sostituire)
{"summary":"descrizione del progetto","fileName":"[nome esatto del PDF allegato]","sheets":[{"name":"WBS","description":"Work Breakdown Structure","headers":["ID","Attività","Responsabile","Durata","Inizio","Fine","Costo","Note"],"rows":[["1","Nome attività","Resp.","5gg","01/01/2025","05/01/2025",1000,""]]}]}`),
  },
  {
    id: 'fattura',
    label: 'Fattura / Documento commerciale',
    description: 'Estrae righe fattura, totali e dati fiscali',
    text: componiPrompt(`TIPO DI DOCUMENTO: fattura o altro documento commerciale. Qui il "documento" di cui parla il metodo è ogni riga della fattura: una riga per ogni voce, nessuna esclusa.

FOGLI E COLONNE
Foglio "Righe Fattura": una riga per ogni voce della fattura, nell'ordine del documento.
- Descrizione = testo della voce; Quantità = solo il numero; U.M. = unità di misura (pz, kg, m³, ore…).
- Prezzo Unit. = prezzo unitario; IVA % = aliquota (solo il numero, per esempio 22); Importo = importo della riga come scritto in fattura.
Foglio "Riepilogo": sempre queste nove righe, in quest'ordine, con il valore accanto alla voce: Fornitore, P.IVA Fornitore, Cliente, P.IVA Cliente, Numero Fattura, Data (GG/MM/AAAA), Imponibile, IVA, Totale. Le P.IVA hanno 11 cifre. Imponibile, IVA e Totale sono quelli stampati sulla fattura: non ricalcolarli.

SCHEMA DELLA RISPOSTA (le righe in "rows" sono esempi da sostituire)
{"summary":"Fattura n.X del GG/MM/AAAA — Fornitore → Cliente — Totale €X","fileName":"[nome esatto del PDF allegato]","sheets":[{"name":"Righe Fattura","description":"dettaglio voci","headers":["Descrizione","Quantità","U.M.","Prezzo Unit.","IVA %","Importo"],"rows":[["Prodotto/servizio",1,"pz",100.00,22,122.00]]},{"name":"Riepilogo","description":"totali e dati fiscali","headers":["Voce","Valore"],"rows":[["Fornitore",""],["P.IVA Fornitore",""],["Cliente",""],["P.IVA Cliente",""],["Numero Fattura",""],["Data",""],["Imponibile",""],["IVA",""],["Totale",""]]}]}`),
  },
  {
    id: 'registro-fir',
    label: 'Registro FIR',
    description:
      'Estrae i Formulari di Identificazione Rifiuti (FIR/DUD) nel formato del Registro FIR',
    text: componiPrompt(`TIPO DI DOCUMENTO: FIR, Formulari di Identificazione dei Rifiuti (chiamati anche DUD), anche più formulari nello stesso PDF.

DOVE TROVARE I DATI
- Numero del formulario (DUD): in alto, vicino al codice a barre o alla numerazione prestampata.
- Riquadri del produttore o detentore, del destinatario e del trasportatore: ciascuno con denominazione e P.IVA o codice fiscale.
- Riquadro del rifiuto: descrizione, codice CER (6 cifre), quantità in kg e, se indicato, volume in mc.
- Riquadro del trasporto: conducente, targa del mezzo, data e ora di inizio e di fine del trasporto.

FOGLI E COLONNE
Foglio "Registro FIR": una riga per ogni formulario.
- DUD = numero del formulario.
- Produttore, Destinatario, Trasportatore = denominazione e P.IVA (11 cifre) di ciascuno.
- N. Autorizzazione = autorizzazione o iscrizione all'Albo del trasportatore; Conducente = nome di chi guida; Targa Mezzo = targa del veicolo.
- Data Trasporto = GG/MM/AAAA; Ora Inizio Trasporto e Ora Fine Trasporto = HH:MM; Mese = mese del trasporto in lettere; Durata Trasporto = differenza fra le due ore (HH:MM).
- Rifiuto - Denominazione = descrizione del rifiuto; CER = codice a 6 cifre (per esempio 17 05 04).
- Volume [mc] e Q.TA' [kg] = solo il numero.

SCHEMA DELLA RISPOSTA
{"summary":"Registro FIR — [Produttore] — [N. FIR] formulari — [Mese]","fileName":"[nome esatto del PDF allegato]","sheets":[
{"name":"Registro FIR","description":"un rigo per FIR","headers":["DUD","Produttore - Denominazione","Produttore - P.IVA","Destinatario - Denominazione","Destinatario - P.IVA","Trasportatore - Denominazione","Trasportatore - P.IVA","N. Autorizzazione","Conducente","Targa Mezzo","Data Trasporto","Ora Inizio Trasporto","Ora Fine Trasporto","Mese","Durata Trasporto","Rifiuto - Denominazione","CER","Volume [mc]","Q.TA' [kg]"],"rows":[]}
]}`),
  },
];

/** Preset + prompt custom, nell'ordine in cui vanno mostrati nelle tendine. */
export async function tuttiIPrompt(d: Db): Promise<BatchPrompt[]> {
  return [...PROMPTS, ...(await listaPromptCustom(d))];
}
