// "><(((º> sabusabu <º)))><"
// Chi può vedere un lavoro OCR (revisione di sicurezza del 03/11/2026).
//
// Prima ogni utente loggato elencava tutti i lavori, scaricava il PDF altrui (contratti
// con importi), leggeva il risultato e poteva cancellarlo. Ora un lavoro è di chi l'ha
// creato: lo vedono lui e gli admin dell'app (admin per-app del portale).
//
// L'identità arriva dal gate SSO del portale (`req.cosedil`), montato sul backend quando
// serve lui le pagine (produzione) o è esposto in rete. Chi è il chiamante e quando una
// richiesta senza identità è ancora ammessa lo decide server/identita.ts: solo nello sviluppo
// locale (una persona sola sul suo PC) tutto resta visibile. Dalle prove di sicurezza del
// 30/12/2026 NON vale più con COSEDIL_SSO=off o COSEDIL_SSO_FAIL=open su un server esposto:
// lì chi non ha identità non vede i lavori di nessuno.
// Logica separata da lavori.ts perché sia testabile senza avviare la pipeline OCR.
import { comeAdmin, type Chi } from './identita.ts'

/** True se `chi` può vedere, scaricare o cancellare il lavoro di `utente`. */
export const puoVedere = (lavoro: { utente?: string }, chi: Chi): boolean =>
  comeAdmin(chi) || (chi.identificato && !!lavoro.utente && lavoro.utente === chi.utente)
