// "><(((º> sabusabu <º)))><"
/**
 * Import massivo (04/12/2026). Richiesta dell'utente: «crea una maschera per import massive dove gli id si
 * possono compilare». Risposte: gli id si scrivono come codici leggibili (matricola del dipendente, codice
 * del progetto: gli id interni li trova Copilota); si caricano ore, dipendenti, progetti e assegnazioni,
 * assenze; maschera = pagina con griglia (si incolla da Excel o si scrive) più il modello .xlsx.
 *
 * Qui le colonne di ogni tipo di dato, condivise da server (lettura dell'Excel, controlli) e interfaccia
 * (intestazioni della griglia, suggerimenti). Le righe viaggiano come testo: date gg/mm/aaaa, orari HH:MM,
 * numeri con la virgola o il punto.
 */
export const TIPI_MASSIVO = ['dipendenti', 'progetti', 'assegnazioni', 'assenze', 'ore'] as const;
export type TipoMassivo = (typeof TIPI_MASSIVO)[number];

export const ETICHETTE_MASSIVO: Record<TipoMassivo, string> = {
  dipendenti: 'Dipendenti',
  progetti: 'Progetti',
  assegnazioni: 'Assegnazioni',
  assenze: 'Assenze',
  ore: 'Ore',
};

/** Suggerimenti di una colonna nella griglia: elenco fisso o dati di Copilota. */
export type Suggerimenti = 'matricole' | 'progetti' | 'contratti' | 'statiProgetto' | 'tipiAssenza' | 'siNo' | 'mansioni';

export type ColonnaMassiva = {
  chiave: string;
  titolo: string;
  /** Nomi riconosciuti nell'intestazione di un Excel (minuscole, senza accenti né parentesi). */
  alias: string[];
  obbligatoria?: boolean;
  larghezza: number;
  esempio: string;
  aiuto: string;
  suggerimenti?: Suggerimenti;
};

const c = (chiave: string, titolo: string, alias: string[], larghezza: number, esempio: string, aiuto: string, altro: Partial<ColonnaMassiva> = {}): ColonnaMassiva => ({
  chiave, titolo, alias: [titolo.toLowerCase(), ...alias], larghezza, esempio, aiuto, ...altro,
});

export const COLONNE_MASSIVO: Record<TipoMassivo, ColonnaMassiva[]> = {
  dipendenti: [
    c('matricola', 'Matricola', ['matr'], 11, 'IND-0120', 'Sigla del contratto e numero, oppure solo il numero (la sigla la mette Copilota)', { obbligatoria: true }),
    c('cognome', 'Cognome', [], 12, 'Verdi', '', { obbligatoria: true }),
    c('nome', 'Nome', [], 11, 'Anna', '', { obbligatoria: true }),
    c('codiceFiscale', 'Codice fiscale', ['cf', 'codice fiscale'], 19, 'VRDNNA90A41H501X', 'Facoltativo; se scritto è controllato come nella scheda'),
    c('tipoContratto', 'Contratto', ['tipo contratto'], 19, 'Tempo indeterminato', 'Tempo indeterminato, Tempo determinato, Apprendistato, Somministrazione, Collaborazione, Tirocinio (o la sigla IND, DET…)', { obbligatoria: true, suggerimenti: 'contratti' }),
    c('oreSettimanali', 'Ore settimanali', ['ore sett', 'ore'], 8, '40', 'Da 1 a 60', { obbligatoria: true }),
    c('dataAssunzione', 'Assunzione', ['data assunzione', 'assunto il'], 12, '01/12/2026', 'gg/mm/aaaa', { obbligatoria: true }),
    c('dataCessazione', 'Cessazione', ['data cessazione'], 12, '', 'gg/mm/aaaa, vuota se in forza'),
    c('mansione', 'Mansione', [], 13, 'Operaio', 'Si aggiunge all\'elenco delle mansioni se non c\'è', { suggerimenti: 'mansioni' }),
    c('reparto', 'Reparto', [], 11, 'Produzione', ''),
    c('email', 'Email', ['e-mail'], 15, '', 'Per gli avvisi via email'),
    c('telefono', 'Telefono', ['cellulare'], 10, '', ''),
    // 14/12/2026: la colonna «Paga lorda €/h» si chiama «Costo lordo €/h» (è il costo aziendale all'ora). Le intestazioni
    // vecchie restano tra gli alias, così i modelli già scaricati e compilati si importano ancora.
    c('pagaLorda', 'Costo lordo €/h', ['Paga lorda €/h', 'paga lorda', 'costo orario lordo'], 9, '22,50', 'Diventa il costo dal mese di assunzione, in corso'),
    c('pagaNetta', 'Paga netta €/h', ['paga netta', 'costo orario netto'], 9, '', 'Facoltativa, solo con il costo lordo'),
  ],
  progetti: [
    c('codice', 'Codice', ['codice progetto', 'commessa'], 10, 'PRG-120', 'Lettere, numeri, punto, trattino, barra', { obbligatoria: true }),
    c('nome', 'Nome', ['nome progetto', 'progetto'], 18, 'Ristrutturazione palestra', '', { obbligatoria: true }),
    c('cliente', 'Cliente', [], 14, 'Comune di Esempio', ''),
    c('dataInizio', 'Inizio', ['data inizio'], 12, '01/12/2026', 'gg/mm/aaaa', { obbligatoria: true }),
    c('dataFine', 'Fine', ['data fine'], 12, '', 'gg/mm/aaaa, facoltativa'),
    c('stato', 'Stato', [], 9, 'Attivo', 'Attivo (se vuoto), Sospeso, Chiuso', { suggerimenti: 'statiProgetto' }),
    c('oreMassime', 'Ore max al giorno', ['ore massime', 'massimo giornaliero'], 9, '9', 'Per dipendente, in ore (es. 9 o 8:30); vuoto = nessun limite'),
    c('preventivoOre', 'Preventivo ore', [], 9, '1200', 'Ore di manodopera previste'),
    c('preventivoEuro', 'Preventivo €', ['preventivo euro', 'preventivo manodopera'], 10, '30000', 'Costo di manodopera previsto'),
    c('descrizione', 'Descrizione', [], 18, '', ''),
  ],
  assegnazioni: [
    c('codiceProgetto', 'Codice progetto', ['progetto', 'codice', 'commessa'], 12, 'PRG-120', 'Progetto già in Copilota', { obbligatoria: true, suggerimenti: 'progetti' }),
    c('matricola', 'Matricola', ['matr'], 11, 'IND-0120', 'Dipendente già in Copilota', { obbligatoria: true, suggerimenti: 'matricole' }),
    c('caposquadra', 'Caposquadra', [], 8, 'no', 'sì / no (vuoto = no)', { suggerimenti: 'siNo' }),
  ],
  assenze: [
    c('matricola', 'Matricola', ['matr'], 11, 'IND-0120', 'Dipendente già in Copilota', { obbligatoria: true, suggerimenti: 'matricole' }),
    c('tipo', 'Tipo', ['tipo assenza'], 9, 'Ferie', 'Ferie, Permesso, Malattia, Infortunio', { obbligatoria: true, suggerimenti: 'tipiAssenza' }),
    c('dataInizio', 'Dal', ['data inizio', 'inizio'], 12, '22/12/2026', 'gg/mm/aaaa', { obbligatoria: true }),
    c('dataFine', 'Al', ['data fine', 'fine'], 12, '24/12/2026', 'gg/mm/aaaa (il permesso vale un giorno: uguale a «Dal»)', { obbligatoria: true }),
    c('orePermesso', 'Ore permesso', ['durata'], 8, '', 'Solo per i permessi: 2 oppure 2:30'),
    c('protocollo', 'Protocollo', ['protocollo certificato'], 12, '', 'Solo per malattia e infortunio'),
    c('noteHr', 'Note HR', ['note'], 16, '', ''),
  ],
  ore: [
    c('matricola', 'Matricola', ['matr'], 11, 'IND-0120', 'Dipendente già in Copilota', { obbligatoria: true, suggerimenti: 'matricole' }),
    c('data', 'Data', ['giorno'], 12, '01/12/2026', 'gg/mm/aaaa', { obbligatoria: true }),
    c('oraInizio', 'Dalle', ['ora inizio', 'inizio'], 7, '08:00', 'HH:MM', { obbligatoria: true }),
    c('oraFine', 'Alle', ['ora fine', 'fine'], 7, '12:00', 'HH:MM', { obbligatoria: true }),
    c('codiceProgetto', 'Codice progetto', ['progetto', 'commessa'], 12, 'PRG-120', 'Progetto a cui il dipendente è assegnato', { obbligatoria: true, suggerimenti: 'progetti' }),
    c('note', 'Note', ['descrizione'], 18, '', ''),
  ],
};

/** Righe al massimo per invio: le ore come l'import classico, gli altri tipi meno. */
export const MAX_RIGHE_MASSIVO: Record<TipoMassivo, number> = { dipendenti: 5000, progetti: 5000, assegnazioni: 20000, assenze: 10000, ore: 20000 };

/** Esito di una riga dopo il controllo. `riga` = numero della riga nella griglia (da 1). */
export type EsitoRigaMassiva = {
  riga: number;
  errori: string[];
  /** nuova = si salva; presente = c'è già in Copilota e si salta; ignorata = vuota o di esempio. */
  azione: 'nuova' | 'presente' | 'ignorata';
  nota?: string;
};

export type EsitoMassivo = {
  tipo: TipoMassivo;
  righe: EsitoRigaMassiva[];
  riepilogo: { totali: number; nuove: number; presenti: number; ignorate: number; conErrori: number };
  importabile: boolean;
  erroreGenerale?: string;
  /**
   * Solo per le assenze: quante righe di malattia o infortunio verrebbero salvate come approvate. Se sono più di 0,
   * al salvataggio l'interfaccia chiede la password di HR (14/12/2026, convalida di HR anche nell'import massivo).
   */
  sanitarie?: number;
};

/** Nome normalizzato di una colonna (minuscole, senza accenti, parentesi e simboli). */
export const normalizzaIntestazione = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[€/*:.]/g, ' ').replace(/\s+/g, ' ').trim();

/** Una riga di testo è vuota se tutte le celle lo sono. */
export const rigaVuota = (riga: string[]) => riga.every((v) => !v || !v.trim());
