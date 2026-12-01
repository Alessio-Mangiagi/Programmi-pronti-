// "><(((º> sabusabu <º)))><"
/**
 * permessi.ts — chi può modificare le checklist (voce 23, 01/12/2026).
 *
 * Scelta dell'utente: modificano le checklist solo le persone abilitate, anche se non sono amministratori, e il
 * permesso lo danno e lo tolgono SOLO gli amministratori della suite. Gli amministratori possono sempre.
 * L'elenco (username del portale, in minuscolo) sta in data/permessi.json, con chi l'ha cambiato e quando: è un
 * permesso di questa app, non del portale, che abilita all'app intera ma non distingue chi legge da chi modifica.
 */
import { Identita } from '../middleware/auth';
import { leggiJson, scriviJson } from './store';

const FILE = 'permessi.json';
/** Username del portale: lettere, cifre, punto, trattino, trattino basso, chiocciola (es. gaetano.petracca). */
const RE_USERNAME = /^[a-z0-9._@-]{1,64}$/;

interface Permessi {
  editorChecklist: string[];
  aggiornatoDa?: string;
  aggiornatoIl?: string;
}

function leggi(): Permessi {
  const p = leggiJson<Permessi>(FILE, { editorChecklist: [] });
  return { ...p, editorChecklist: Array.isArray(p.editorChecklist) ? p.editorChecklist : [] };
}

export function editoriChecklist(): Permessi {
  return leggi();
}

/** Vero per gli amministratori, per gli username abilitati e, a gate spento (sviluppo locale), per tutti. */
export function puoModificareChecklist(id: Identita | undefined): boolean {
  if (!id) return process.env.COSEDIL_SSO === 'off';
  if (id.ruolo === 'suite') return false;            // token di servizio: solo lettura delle checklist
  if (id.admin) return true;
  const nome = (id.username || '').trim().toLowerCase();
  return !!nome && leggi().editorChecklist.includes(nome);
}

/**
 * Sostituisce l'elenco degli abilitati. Username normalizzati in minuscolo, doppioni tolti; un nome non valido
 * fa rifiutare tutto (meglio un errore chiaro di un permesso dato a metà). Ritorna l'elenco salvato.
 */
export function impostaEditoriChecklist(nomi: unknown, chi: string): Permessi {
  if (!Array.isArray(nomi)) throw new Error('Elenco degli utenti non valido.');
  const puliti = [...new Set(nomi.map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean))];
  const errati = puliti.filter((n) => !RE_USERNAME.test(n));
  if (errati.length) throw new Error(`Username non validi: ${errati.join(', ')} (si usa lo username del portale, es. mario.rossi).`);
  if (puliti.length > 200) throw new Error('Troppi utenti nell\'elenco (massimo 200).');
  const p: Permessi = { editorChecklist: puliti.sort(), aggiornatoDa: chi, aggiornatoIl: new Date().toISOString() };
  scriviJson(FILE, p);
  return p;
}
