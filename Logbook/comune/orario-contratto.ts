// "><(((º> sabusabu <º)))><"
/**
 * Ore da contratto giorno per giorno, da lunedì a venerdì (14/12/2026, richiesta dell'utente: «nel timesheet le ore
 * [giornaliere] vanno al massimo 8 e nel caso di meno di 40 ore settimanali devo poter configurare manualmente es: 35
 * 5+5+6+7+7, mantenendo sempre un numero intero alla fine del computo»; risposte 1a 2a 3a 4b). Nota: 5+5+6+7+7 fa
 * 30, non 35: la regola resta «la somma dei giorni = ore settimanali», quindi quell'esempio vale per 30 ore.
 *
 * Prima ogni giorno valeva ore settimanali ÷ 5 (36 h → 7:12 al giorno). Ora:
 * - ore settimanali intere da 1 a 40, ogni giorno ore intere da 0 a 8 (ORE_MASSIME_GIORNO);
 * - 40 ore → 8 ogni giorno; sotto le 40 HR può scrivere la ripartizione nella scheda (campo Dipendente.oreGiorni,
 *   testo «5+5+6+7+7» da lunedì a venerdì); se non la scrive vale quella automatica (risposta 1a), con le ore in
 *   più sui primi giorni: 36 → 8+7+7+7+7;
 * - una sola ripartizione per tutti i mesi, anche quelli passati, come le ore settimanali (risposta 2a);
 * - le ore del giorno sono anche il massimo che si può scrivere sui progetti quel giorno (risposta 3a), il «tetto»
 *   di comune/registrazioni.ts#minutiMassimiGiorno;
 * - l'import massivo dei dipendenti non ha una colonna per la ripartizione (risposta 4b): vale quella automatica.
 *
 * Tutti i punti che prima facevano «ore settimanali × 60 / 5» (timesheet, estratti, tetto, dashboard, presenze,
 * riepiloghi, report, Excel) passano da qui. Le schede salvate prima con ore non intere o oltre 40 (dati vecchi)
 * restano leggibili: la ripartizione automatica dà comunque la somma giusta, al minuto.
 */
import { giornoSettimana } from './date';

/** Massimo di ore da contratto in un giorno. */
export const ORE_MASSIME_GIORNO = 8;
/** Massimo di ore settimanali: 8 ore per 5 giorni. */
export const ORE_MASSIME_SETTIMANA = ORE_MASSIME_GIORNO * 5;
/** Nomi brevi dei giorni della ripartizione, nell'ordine in cui si scrive (lunedì → venerdì). */
export const GIORNI_RIPARTIZIONE = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven'] as const;

/** Quello che serve a sapere le ore da contratto di un dipendente (campi della tabella Dipendente). */
export type OrarioDipendente = { oreSettimanali: number | null | undefined; oreGiorni?: string | null };

/**
 * Ripartizione automatica in minuti, lunedì → venerdì: ore intere uguali, le ore in più una per giorno dal lunedì
 * (36 → 8+7+7+7+7, 33 → 7+7+7+6+6). Con ore settimanali non intere (schede vecchie, es. 37,5) i minuti avanzati
 * vanno sul primo giorno senza ora in più: 37,5 → 8+8+7:30+7+7. Sopra 40 (schede vecchie) i giorni passano le 8 ore.
 */
export function ripartizioneAutomatica(oreSettimanali: number): number[] {
  const totale = Math.max(0, Math.round(oreSettimanali * 60));
  const base = Math.floor(totale / 5 / 60) * 60;
  let resto = totale - base * 5;
  return Array.from({ length: 5 }, () => {
    const extra = Math.min(60, resto);
    resto -= extra;
    return base + extra;
  });
}

/**
 * Legge la ripartizione scritta («5+5+6+7+7», accetta anche virgole, punti e virgola o spazi fra i numeri): le ore
 * dei 5 giorni, o null se il testo è vuoto o non sono 5 numeri interi. Non controlla massimo e somma: lo fa
 * erroreRipartizione.
 */
export function leggiRipartizione(testo: string | null | undefined): number[] | null {
  const pezzi = (testo ?? '').trim().split(/[\s+,;]+/).filter(Boolean);
  if (pezzi.length !== 5 || !pezzi.every((p) => /^\d+$/.test(p))) return null;
  return pezzi.map(Number);
}

/** Ripartizione da salvare: «5+5+6+7+7». */
export const scriviRipartizione = (ore: readonly number[]) => ore.join('+');

/**
 * Errore di una ripartizione scritta a mano rispetto alle ore settimanali, o null se va bene: 5 giorni, ore intere da
 * 0 a 8, somma uguale alle ore settimanali. Il messaggio dice cosa correggere (lo mostra la scheda sotto le caselle).
 */
export function erroreRipartizione(oreSettimanali: number, ore: readonly number[]): string | null {
  if (ore.length !== 5 || !ore.every((h) => Number.isInteger(h))) return 'Ripartizione: scrivi le ore intere di ogni giorno, da lunedì a venerdì';
  const troppe = ore.findIndex((h) => h < 0 || h > ORE_MASSIME_GIORNO);
  if (troppe >= 0) return `Ripartizione: ${GIORNI_RIPARTIZIONE[troppe]} ${ore[troppe]} ore, al massimo ${ORE_MASSIME_GIORNO} al giorno`;
  const somma = ore.reduce((s, h) => s + h, 0);
  if (somma !== oreSettimanali) return `Ripartizione: la somma fa ${somma} ore, le ore settimanali sono ${oreSettimanali}`;
  return null;
}

/**
 * Minuti da contratto lunedì → venerdì di un dipendente, o null se il contratto non ha ore settimanali (nessuna ora da
 * contratto, nessun tetto). Vale la ripartizione scritta se è giusta per le ore settimanali di oggi, altrimenti quella
 * automatica: così una scheda con ore settimanali cambiate da un'altra strada non resta con una ripartizione che non
 * torna.
 */
export function orarioSettimana(dip: OrarioDipendente | null | undefined): number[] | null {
  const ore = dip?.oreSettimanali;
  if (!ore || !(ore > 0)) return null;
  const scritta = leggiRipartizione(dip.oreGiorni);
  if (scritta && Number.isInteger(ore) && !erroreRipartizione(ore, scritta)) return scritta.map((h) => h * 60);
  return ripartizioneAutomatica(ore);
}

/** Indice nella ripartizione (0 lunedì … 4 venerdì) di una data "AAAA-MM-GG", o null per sabato e domenica. */
function indiceGiorno(data: string): number | null {
  const g = giornoSettimana(data);
  return g >= 1 && g <= 5 ? g - 1 : null;
}

/**
 * Minuti da contratto di un giorno: quelli del suo giorno della settimana, 0 il sabato e la domenica; null se il
 * contratto non ha ore. Festivi e giorni fuori rapporto li escludono i chiamanti (sono giorni non lavorativi).
 */
export function minutiContrattoGiorno(orario: readonly number[] | null, data: string): number | null {
  if (!orario) return null;
  const i = indiceGiorno(data);
  return i == null ? 0 : orario[i];
}

/**
 * Tetto delle ore scrivibili in un giorno (risposta 3a): le ore da contratto di quel giorno. Sabato e domenica, dove
 * le ore non si scrivono (server/servizi/regole-ore.ts), il giorno più lungo della settimana, come prima della
 * ripartizione. null = contratto senza ore, nessun tetto.
 */
export function minutiTettoGiorno(orario: readonly number[] | null, data: string): number | null {
  if (!orario) return null;
  const i = indiceGiorno(data);
  return i == null ? Math.max(...orario) : orario[i];
}

/** Minuti da contratto di un elenco di giorni lavorativi (ore attese di un periodo). */
export function minutiContrattoGiorni(orario: readonly number[] | null, giorni: readonly string[]): number {
  return giorni.reduce((s, d) => s + (minutiContrattoGiorno(orario, d) ?? 0), 0);
}

/**
 * Ripartizione da salvare nella scheda: null se coincide con quella automatica o se le ore sono 40 (così segue da sola
 * le ore settimanali, risposta 1a), altrimenti il testo «5+5+6+7+7».
 */
export function ripartizioneDaSalvare(oreSettimanali: number, ore: readonly number[] | null): string | null {
  if (!ore) return null;
  const automatica = ripartizioneAutomatica(oreSettimanali).map((m) => m / 60);
  return ore.every((h, i) => h === automatica[i]) ? null : scriviRipartizione(ore);
}

/** Testo breve per schede, PDF e titoli: «8 ore al giorno» con 40, altrimenti «5+5+6+7+7» (ore e minuti se servono). */
export function descriviOrario(orario: readonly number[] | null): string {
  if (!orario) return '';
  const ore = (m: number) => (m % 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : String(m / 60));
  return orario.every((m) => m === orario[0]) ? `${ore(orario[0])} ore al giorno` : `${orario.map(ore).join('+')} ore (lun-ven)`;
}
