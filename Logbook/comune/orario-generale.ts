// "><(((º> sabusabu <º)))><"
/**
 * Orario generale (11/12/2026): il giorno tipo di un dipendente su un progetto, proposto ogni giorno
 * lavorativo e convalidato da HR giorno per giorno. Qui le parti usate sia dal server sia
 * dall'interfaccia:
 * - il formato delle fasce salvato nel database ("08:00-12:00,13:00-17:00", colonna
 *   OrarioGenerale.fasce) e la sua lettura;
 * - lo schema del modulo "Orario generale" (PUT /api/orari-generali) e delle convalide;
 * - `adattaFasce`: come una proposta si riduce per stare nella giornata reale del dipendente
 *   (toglie i tratti già occupati da altre ore e taglia dalla fine quello che supera il tetto).
 *
 * Le proposte non si salvano mai: le calcola server/servizi/orari-generali.ts a ogni richiesta.
 */
import { z } from 'zod';
import { isDataAmmessa, isDataValida, MESSAGGIO_DATA_MINIMA } from './date';
import { durataMinuti, isOrarioValido, minutiDaOrario, orarioDaMinuti } from './orari';
import { coppieSovrapposte } from './registrazioni';

export type FasciaOraria = { oraInizio: string; oraFine: string };

/** Fasce in testo per il database: "08:00-12:00,13:00-17:00" (ordinate per inizio). */
export function fasceInTesto(fasce: FasciaOraria[]): string {
  return [...fasce]
    .sort((a, b) => a.oraInizio.localeCompare(b.oraInizio))
    .map((f) => `${f.oraInizio}-${f.oraFine}`)
    .join(',');
}

/** Lettura del testo del database; i pezzi non validi si saltano (non dovrebbero esserci). */
export function fasceDaTesto(testo: string): FasciaOraria[] {
  return testo
    .split(',')
    .map((pezzo) => {
      const [oraInizio, oraFine] = pezzo.trim().split('-');
      return { oraInizio, oraFine };
    })
    .filter((f) => isOrarioValido(f.oraInizio) && isOrarioValido(f.oraFine) && f.oraFine > f.oraInizio);
}

/** Minuti totali di un elenco di fasce valide. */
export const minutiFasce = (fasce: FasciaOraria[]) => fasce.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);

/** "08–12 · 13–17": le fasce in forma corta per le etichette (i minuti a zero non si scrivono). */
export function fasceBrevi(fasce: FasciaOraria[]): string {
  const corta = (o: string) => (o.endsWith(':00') ? String(Number(o.slice(0, 2))) : o);
  return fasce.map((f) => `${corta(f.oraInizio)}–${corta(f.oraFine)}`).join(' · ');
}

const orario = (etichetta: string) =>
  z.string({ error: `${etichetta}: campo obbligatorio` }).refine(isOrarioValido, `${etichetta}: usa il formato HH:MM (24 ore)`);

/** Fasce di un giorno (1-6), senza sovrapposizioni fra loro: le stesse regole del pannello del calendario. */
export const schemaFasceGiorno = z
  .array(
    z.object({ oraInizio: orario('Ora inizio'), oraFine: orario('Ora fine') }).superRefine((f, ctx) => {
      if (isOrarioValido(f.oraInizio) && isOrarioValido(f.oraFine) && f.oraFine <= f.oraInizio) {
        ctx.addIssue({ code: 'custom', path: ['oraFine'], message: "L'ora di fine deve essere dopo l'ora di inizio" });
      }
    }),
  )
  .min(1, 'Indica almeno una fascia oraria')
  .max(6, 'Al massimo 6 fasce')
  .superRefine((fasce, ctx) => {
    for (const [i, j] of coppieSovrapposte(fasce)) {
      ctx.addIssue({ code: 'custom', path: [j, 'oraInizio'], message: `Si sovrappone alla fascia ${fasce[i].oraInizio}-${fasce[i].oraFine}` });
    }
  });

/**
 * PUT /api/orari-generali: salva (o sostituisce) l'orario generale di un dipendente su un progetto.
 * Il tetto da contratto e le ore massime del progetto le controlla il server, che conosce i numeri.
 */
export const schemaOrarioGenerale = z.object({
  dipendenteId: z.coerce.number().int().positive('Scegli il dipendente'),
  progettoId: z.coerce.number().int().positive('Scegli il progetto'),
  dataInizio: z.string().refine(isDataValida, 'Data non valida').refine(isDataAmmessa, MESSAGGIO_DATA_MINIMA),
  fasce: schemaFasceGiorno,
  note: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v) || null, z.string().max(500, 'Note: massimo 500 caratteri').nullable()),
});

/**
 * POST /api/orari-generali/convalida: i giorni da convalidare. `fasce` facoltative: se HR le ha
 * corrette nella finestra della proposta valgono quelle, altrimenti quelle proposte dal server.
 */
export const schemaConvalida = z.object({
  voci: z
    .array(
      z.object({
        orarioId: z.coerce.number().int().positive(),
        data: z.string().refine(isDataValida, 'Data non valida'),
        fasce: schemaFasceGiorno.optional(),
      }),
    )
    .min(1, 'Nessun giorno da convalidare')
    .max(1000, 'Al massimo 1000 giorni alla volta'),
});

/** POST /api/orari-generali/scarta: giorni in cui l'orario non vale (nessuna ora). */
export const schemaScarto = z.object({
  voci: z
    .array(z.object({ orarioId: z.coerce.number().int().positive(), data: z.string().refine(isDataValida, 'Data non valida') }))
    .min(1, 'Nessun giorno da scartare')
    .max(1000, 'Al massimo 1000 giorni alla volta'),
});

/**
 * Adatta le fasce di una proposta alla giornata vera del dipendente:
 * 1. toglie i tratti che si sovrappongono a fasce già occupate (ore su altri progetti o altre
 *    proposte dello stesso giorno), così la convalida non scontra mai il controllo delle sovrapposizioni;
 * 2. se resta più tempo di `minutiDisponibili` (tetto da contratto meno le ore già fatte, o il
 *    massimo del progetto), taglia dalla fine: si tengono le prime ore del giorno.
 * Esempio: 08–12 e 13–17, già 08–11 su un altro progetto, tetto 8 ore → 11–12 e 13–17 (5 ore).
 * `minutiDisponibili` null = nessun limite.
 */
export function adattaFasce(
  fasce: FasciaOraria[],
  occupate: FasciaOraria[],
  minutiDisponibili: number | null,
): { fasce: FasciaOraria[]; minuti: number; tagliateSovrapposizioni: boolean; ridottaAlTetto: boolean } {
  // Tratti in minuti dall'inizio del giorno, così le sottrazioni sono semplici.
  const occupati = occupate
    .filter((f) => isOrarioValido(f.oraInizio) && isOrarioValido(f.oraFine) && f.oraFine > f.oraInizio)
    .map((f) => [minutiDaOrario(f.oraInizio), minutiDaOrario(f.oraFine)] as const);
  let liberi: [number, number][] = [];
  for (const f of [...fasce].sort((a, b) => a.oraInizio.localeCompare(b.oraInizio))) {
    let pezzi: [number, number][] = [[minutiDaOrario(f.oraInizio), minutiDaOrario(f.oraFine)]];
    for (const [oi, of] of occupati) {
      pezzi = pezzi.flatMap(([i, fi]): [number, number][] => {
        if (of <= i || oi >= fi) return [[i, fi]];
        const resto: [number, number][] = [];
        if (oi > i) resto.push([i, oi]);
        if (of < fi) resto.push([of, fi]);
        return resto;
      });
    }
    liberi.push(...pezzi.filter(([i, fi]) => fi > i));
  }
  const primaDelTaglio = liberi.reduce((s, [i, fi]) => s + fi - i, 0);
  const tagliateSovrapposizioni = primaDelTaglio < minutiFasce(fasce);
  let ridottaAlTetto = false;
  if (minutiDisponibili != null && primaDelTaglio > minutiDisponibili) {
    ridottaAlTetto = true;
    let resto = Math.max(0, minutiDisponibili);
    liberi = liberi.flatMap(([i, fi]): [number, number][] => {
      if (resto <= 0) return [];
      const durata = Math.min(fi - i, resto);
      resto -= durata;
      return [[i, i + durata]];
    });
  }
  const adattate = liberi.map(([i, fi]) => ({ oraInizio: orarioDaMinuti(i), oraFine: orarioDaMinuti(fi) }));
  return { fasce: adattate, minuti: minutiFasce(adattate), tagliateSovrapposizioni, ridottaAlTetto };
}

/** Una proposta del giorno come la restituiscono le rotte (GET /griglia e /proposte). */
export type PropostaOrario = {
  orarioId: number;
  dipendenteId: number;
  progettoId: number;
  data: string;
  /** Fasce da convalidare, già adattate alla giornata (possono essere vuote: giornata già piena). */
  fasce: FasciaOraria[];
  minuti: number;
  /** Minuti dell'orario generale prima dell'adattamento. */
  minutiPrevisti: number;
  /** Perché la proposta è più corta dell'orario (ore su altri progetti, tetto, massimo del progetto). */
  nota: string | null;
  /** Giorno dopo oggi: si vede come anteprima, si convalida solo a giornata fatta. */
  futura: boolean;
};
