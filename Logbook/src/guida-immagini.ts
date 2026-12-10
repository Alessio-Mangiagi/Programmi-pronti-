// "><(((º> sabusabu <º)))><"
/**
 * Immagini della guida per gli amministratori che l'app impacchetta (10/12/2026), per la sezione
 * apposita di Impostazioni (componenti/GuidaAmministratori.tsx).
 *
 * Le immagini restano una sola copia in docs/guida/img (le usa anche la guida del repository):
 * Vite le copia in dist/assets con l'impronta nel nome e qui dà il loro indirizzo. Si prendono
 * solo quelle citate da docs/guida/amministratori.md (1,5 MB invece dei 6,4 MB di tutta la
 * cartella): aggiungendo un'immagine alla guida va aggiunto il suo numero nell'elenco qui sotto,
 * e src/guida-markdown.test.ts fallisce finché non lo si fa.
 */
const trovate = import.meta.glob<string>('../docs/guida/img/{02,06,26,27,36,44,46,47,48,50}-*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** Nome del file (es. "02-dashboard-hr.png") → indirizzo dell'immagine nell'app. */
export const IMMAGINI_GUIDA: Record<string, string> = Object.fromEntries(
  Object.entries(trovate).map(([percorso, indirizzo]) => [percorso.slice(percorso.lastIndexOf('/') + 1), indirizzo]),
);

/** Nomi dei file impacchettati (per i controlli dei test). */
export const FILE_IMMAGINI_GUIDA = Object.keys(IMMAGINI_GUIDA);
