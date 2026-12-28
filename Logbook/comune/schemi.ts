// "><(((º> sabusabu <º)))><"
/**
 * Regole di validazione dei moduli, condivise da server e interfaccia (Zod).
 *
 * Il server le applica sempre (è l'unico controllo che conta); l'interfaccia le usa
 * per mostrare gli errori accanto ai campi prima ancora di inviare. I messaggi sono in
 * italiano e pensati per chi compila il modulo.
 *
 * Convenzioni: testi vuoti ("") diventano null; date "AAAA-MM-GG"; importi in centesimi.
 */
import { z } from 'zod';
import { validaCodiceFiscale } from './codiceFiscale';
import { DATA_MINIMA, isDataValida, MESSAGGIO_DATA_MINIMA } from './date';
import { normalizzaMatricola } from './matricola';
import { erroreRipartizione, leggiRipartizione, ORE_MASSIME_GIORNO, ORE_MASSIME_SETTIMANA, ripartizioneDaSalvare } from './orario-contratto';
import { schemaPaghe } from './paghe';

/** Testo facoltativo: spazi tolti, "" o assente → null. */
export const testoFacoltativo = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v) || null,
    z.string().max(max, `Massimo ${max} caratteri`).nullable(),
  );

/** Testo obbligatorio, spazi tolti. */
export const testoObbligatorio = (etichetta: string, max: number) =>
  z
    .string({ error: `${etichetta}: campo obbligatorio` })
    .trim()
    .min(1, `${etichetta}: campo obbligatorio`)
    .max(max, `Massimo ${max} caratteri`);

/**
 * Data "AAAA-MM-GG" obbligatoria, non precedente al 01/01/2020 (DATA_MINIMA).
 * Usata da tutti i moduli di inserimento: anagrafiche, ore, assenze, festività.
 */
export const dataObbligatoria = (etichetta: string) =>
  z
    .string({ error: `${etichetta}: campo obbligatorio` })
    .refine(isDataValida, `${etichetta}: data non valida`)
    .refine((d) => d >= DATA_MINIMA, `${etichetta}: ${MESSAGGIO_DATA_MINIMA.toLowerCase()}`);

/**
 * Data di assunzione (04/12/2026, richiesta dell'utente «togli il limite sulla data di assunzione»): chi è in
 * azienda da prima del 2020 si registra con la sua data vera. Limite solo di buon senso: dal 01/01/1950.
 * Ore, assenze e festività restano dal 01/01/2020 (DATA_MINIMA).
 */
export const DATA_MINIMA_ASSUNZIONE = '1950-01-01';
const dataAssunzioneValida = (etichetta: string) =>
  z
    .string({ error: `${etichetta}: campo obbligatorio` })
    .refine(isDataValida, `${etichetta}: data non valida`)
    .refine((d) => d >= DATA_MINIMA_ASSUNZIONE, `${etichetta}: non prima del 01/01/1950`);

/** Data "AAAA-MM-GG" facoltativa ("" → null), con lo stesso limite minimo. */
const dataFacoltativa = (etichetta: string) =>
  z.preprocess(
    (v) => v || null,
    z
      .string()
      .refine(isDataValida, `${etichetta}: data non valida`)
      .refine((d) => d >= DATA_MINIMA, `${etichetta}: ${MESSAGGIO_DATA_MINIMA.toLowerCase()}`)
      .nullable(),
  );

export const TIPI_CONTRATTO = ['INDETERMINATO', 'DETERMINATO', 'APPRENDISTATO', 'SOMMINISTRAZIONE', 'COLLABORAZIONE', 'TIROCINIO'] as const;
export const ETICHETTE_CONTRATTO: Record<(typeof TIPI_CONTRATTO)[number], string> = {
  INDETERMINATO: 'Tempo indeterminato',
  DETERMINATO: 'Tempo determinato',
  APPRENDISTATO: 'Apprendistato',
  SOMMINISTRAZIONE: 'Somministrazione',
  COLLABORAZIONE: 'Collaborazione',
  TIROCINIO: 'Tirocinio',
};

/** Scheda dipendente (creazione e modifica). */
export const schemaDipendente = z
  .object({
    // Giorno 26: sigla del contratto + numero (comune/matricola.ts). Qui il testo scritto da HR;
    // il controllo e la forma finale (es. "7" → "IND-0007") li fanno superRefine e transform sotto.
    matricola: testoObbligatorio('Matricola', 20),
    nome: testoObbligatorio('Nome', 80),
    cognome: testoObbligatorio('Cognome', 80),
    // Facoltativo dal 28/12/2026: vuoto o assente = null (mai testo vuoto: il vincolo unico del database ammette più
    // schede senza codice, non più schede con lo stesso ""). Se è scritto resta controllato per intero.
    codiceFiscale: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v) || null, z.string({ error: 'Codice fiscale non valido' }).nullable()).transform((v, ctx) => {
      if (v === null) return null;
      const esito = validaCodiceFiscale(v);
      if (!esito.valido) {
        ctx.addIssue({ code: 'custom', message: esito.errore });
        return z.NEVER;
      }
      return esito.codice;
    }),
    email: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v) || null, z.email('Indirizzo email non valido').max(120).nullable()),
    telefono: testoFacoltativo(30),
    mansione: testoFacoltativo(80),
    reparto: testoFacoltativo(80),
    dataAssunzione: dataAssunzioneValida('Data assunzione'),
    dataCessazione: dataFacoltativa('Data cessazione'),
    tipoContratto: z.enum(TIPI_CONTRATTO, { error: 'Scegli il tipo di contratto' }),
    // 14/12/2026 (comune/orario-contratto.ts): ore intere, massimo 8 al giorno → 40 alla settimana. Prima
    // 1-60 con le mezze ore; le schede vecchie fuori regola si correggono al primo salvataggio.
    oreSettimanali: z.coerce
      .number({ error: 'Ore settimanali: numero non valido' })
      .int('Ore settimanali: scrivi un numero intero di ore')
      .min(1, 'Ore settimanali: almeno 1')
      .max(ORE_MASSIME_SETTIMANA, `Ore settimanali: massimo ${ORE_MASSIME_SETTIMANA} (${ORE_MASSIME_GIORNO} ore al giorno)`),
    // Ripartizione lunedì → venerdì scritta da HR («5+5+6+7+7»), vuota = automatica. Assente = non toccare
    // quella salvata. Controllata nel superRefine (somma = ore settimanali) e salvata vuota se coincide con
    // quella automatica (transform sotto).
    oreGiorni: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v) || null, z.string().max(40).nullable()).optional(),
    // Paghe orarie per periodo (30/11/2026, comune/paghe.ts): sostituiscono il costo orario unico.
    // Assente = non toccare i periodi salvati (es. chi aggiorna solo l'anagrafica); [] = nessuna paga.
    // I campi costoOrario*Cent del database diventano la copia della paga in corso (li scrive il server).
    paghe: schemaPaghe.optional(),
    stato: z.enum(['ATTIVO', 'CESSATO']).default('ATTIVO'),
  })
  .superRefine((d, ctx) => {
    if (d.dataCessazione && d.dataCessazione < d.dataAssunzione) {
      ctx.addIssue({ code: 'custom', path: ['dataCessazione'], message: "La cessazione non può precedere l'assunzione" });
    }
    if (d.stato === 'CESSATO' && !d.dataCessazione) {
      ctx.addIssue({ code: 'custom', path: ['dataCessazione'], message: 'Indica la data di cessazione' });
    }
    const matricola = normalizzaMatricola(d.matricola, d.tipoContratto);
    if ('errore' in matricola) ctx.addIssue({ code: 'custom', path: ['matricola'], message: matricola.errore });
    if (d.oreGiorni) {
      const ore = leggiRipartizione(d.oreGiorni);
      const errore = ore ? erroreRipartizione(d.oreSettimanali, ore) : 'Ripartizione: scrivi 5 numeri interi, da lunedì a venerdì (es. 5+5+6+7+7)';
      if (errore) ctx.addIssue({ code: 'custom', path: ['oreGiorni'], message: errore });
    }
  })
  // Matricola nella forma canonica del contratto: la sigla segue sempre il contratto (risposta 3a).
  // Ripartizione nella forma «5+5+6+7+7», o null se è quella automatica (così segue le ore settimanali).
  .transform((d) => {
    const matricola = normalizzaMatricola(d.matricola, d.tipoContratto);
    const oreGiorni = d.oreGiorni === undefined ? undefined : ripartizioneDaSalvare(d.oreSettimanali, leggiRipartizione(d.oreGiorni));
    return { ...d, oreGiorni, ...('matricola' in matricola ? { matricola: matricola.matricola } : {}) };
  });

export type DatiDipendente = z.output<typeof schemaDipendente>;

/** Account di accesso di un dipendente (creato o modificato da HR). */
export const schemaAccount = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Nome utente: almeno 3 caratteri')
    .max(40, 'Nome utente: massimo 40 caratteri')
    .regex(/^[a-z0-9._-]+$/, 'Nome utente: solo lettere minuscole, numeri, punto, trattino'),
  /** Obbligatoria alla creazione; in modifica, vuota = non cambiare. */
  // massimo 200 come al login (server/rotte/auth.ts): una password più lunga non si potrebbe mai usare per entrare
  password: z.string().max(200, 'Password troppo lunga: massimo 200 caratteri').optional(),
  attivo: z.boolean().default(true),
});

export const STATI_PROGETTO = ['ATTIVO', 'SOSPESO', 'CHIUSO'] as const;

/**
 * Numero facoltativo del preventivo di un progetto (12/12/2026 sera, risposta 1b: euro e ore preventivate si
 * scrivono nei dati del progetto, alla creazione e con «Modifica dati»). '' o null = preventivo tolto; chiave
 * assente = non cambiare, perché le altre vie che salvano il progetto (import massivo, rotte vecchie) non lo
 * mandano. Stessi limiti della rotta PUT /api/costi-progetti/:id/preventivo, che resta per compatibilità.
 */
const numeroPreventivo = (nome: string, massimo: number) =>
  z
    .preprocess(
      (v) => (v === '' ? null : v),
      z.coerce.number({ error: `${nome}: numero non valido` }).min(0, `${nome}: non può essere negativo`).max(massimo, `${nome}: valore troppo alto`).nullable(),
    )
    .optional();

/** Progetto (creazione e modifica). */
export const schemaProgetto = z
  .object({
    codice: testoObbligatorio('Codice', 20)
      .transform((v) => v.toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9._/-]+$/, 'Codice: solo lettere, numeri, punto, trattino, barra')),
    nome: testoObbligatorio('Nome', 120),
    cliente: testoFacoltativo(120),
    dataInizio: dataObbligatoria('Data inizio'),
    dataFine: dataFacoltativa('Data fine'),
    stato: z.enum(STATI_PROGETTO).default('ATTIVO'),
    colore: z.preprocess((v) => v || null, z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colore non valido (#RRGGBB)').nullable()),
    /** Ore massime per dipendente al giorno su questo progetto, in minuti (vuoto = nessun limite). */
    maxMinutiGiorno: z.preprocess(
      (v) => (v === '' || v === undefined ? null : v),
      z.coerce
        .number({ error: 'Ore massime: numero non valido' })
        .int('Ore massime: numero non valido')
        .min(15, 'Ore massime: almeno 15 minuti')
        .max(24 * 60, 'Ore massime: al massimo 24 ore')
        .nullable(),
    ),
    /** Descrizione libera (pagina del progetto, Giorno 17). */
    descrizione: testoFacoltativo(2000),
    /**
     * Codice della commessa di SkyTower in cui inviare la documentazione (es. "101-003").
     * Vuoto = il pulsante "Invia a SkyTower" non compare per questo progetto.
     */
    commessaSkytower: testoFacoltativo(60),
    /** Preventivo della manodopera in centesimi di euro lordi (Giorno 41; nei dati del progetto dal 12/12/2026 sera). */
    preventivoManodoperaCent: numeroPreventivo('Preventivo manodopera', 1_000_000_000_00).transform((v) => (v == null ? v : Math.round(v))),
    /** Ore preventivate, anche con decimali (es. 120,5). */
    preventivoOre: numeroPreventivo('Ore preventivate', 10_000_000),
  })
  .superRefine((p, ctx) => {
    if (p.dataFine && p.dataFine < p.dataInizio) {
      ctx.addIssue({ code: 'custom', path: ['dataFine'], message: "La data di fine non può precedere l'inizio" });
    }
  });

export type DatiProgetto = z.output<typeof schemaProgetto>;

/** Assegnazione di UN dipendente a un progetto (Giorno 17: si aggiungono uno alla volta). */
export const schemaAssegnazione = z.object({
  dipendenteId: z.number({ error: 'Scegli il dipendente' }).int().positive('Scegli il dipendente'),
});

/** Trasforma un errore Zod in { campo: messaggio } per i moduli dell'interfaccia. */
export function erroriPerCampo(errore: z.ZodError): Record<string, string> {
  const campi: Record<string, string> = {};
  for (const p of errore.issues) campi[p.path.join('.') || '_'] ??= p.message;
  return campi;
}
