// "><(((º> sabusabu <º)))><"
/**
 * promptGemini.ts — il testo che la pagina copia negli appunti per Gemini.
 *
 * Dal 21/12/2026 i prompt preimpostati del server (server/servizi/prompts.ts) sono già completi e
 * scritti per esteso: metodo, istruzioni del tipo di documento, formato. Vanno copiati così come sono.
 * I prompt personalizzati del costruttore contengono invece solo le istruzioni del loro tipo di
 * documento: qui vengono avvolti dalle stesse due parti comuni (server/servizi/promptComuni.ts), così
 * Gemini riceve sempre un prompt completo.
 *
 * Come si inserisce: app.tsx chiama promptPerGemini() al momento della copia negli appunti.
 */
import { componiPrompt, promptCompleto } from '../../../server/servizi/promptComuni';

/** Il prompt da incollare in Gemini: quello del server se è già completo, altrimenti avvolto dal metodo e dal formato comuni. */
export function promptPerGemini(testo: string): string {
  return promptCompleto(testo) ? testo : componiPrompt(testo);
}
