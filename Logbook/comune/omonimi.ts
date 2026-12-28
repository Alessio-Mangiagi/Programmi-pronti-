// "><(((º> sabusabu <º)))><"
/**
 * Nomi dei dipendenti senza ambiguità (richiesta del 24/11/2026: "se ci sono omonimie il
 * sistema distingue partendo dal codice fiscale").
 *
 * Il codice fiscale, quando c'è, è unico per persona (vincolo nel database): quando nello stesso elenco
 * due dipendenti hanno lo stesso cognome e nome, al nome si aggiungono i primi caratteri del
 * codice fiscale che bastano a distinguerli (almeno 6, cioè la parte da cognome e nome,
 * poi quanti servono: data di nascita, comune…). Senza omonimi resta solo "Cognome Nome".
 * Dal 28/12/2026 il codice fiscale è facoltativo: chi non ce l'ha si distingue con la matricola, sempre presente e unica.
 *
 * Sta in comune/ perché lo usano sia l'interfaccia (menu e elenchi) sia il server (nomi
 * già composti nella dashboard, server/rotte/dashboard.ts).
 */
type ConNome = { id: number; nome: string; cognome: string; matricola: string; codiceFiscale: string | null };

const chiave = (d: { nome: string; cognome: string }) => `${d.cognome} ${d.nome}`.trim().toLowerCase();

/**
 * Mappa id → nome da mostrare per tutto l'elenco, es.
 * "Rossi Mario" oppure "Rossi Mario (CF RSSMRA85C)" / "Rossi Mario (CF RSSMRA90A)" / "Rossi Mario (matr. IND-0007)".
 */
export function nomiSenzaOmonimie(elenco: ConNome[]): Map<number, string> {
  const gruppi = new Map<string, ConNome[]>();
  for (const d of elenco) gruppi.set(chiave(d), [...(gruppi.get(chiave(d)) ?? []), d]);
  const nomi = new Map<number, string>();
  for (const gruppo of gruppi.values()) {
    if (gruppo.length === 1) {
      nomi.set(gruppo[0].id, `${gruppo[0].cognome} ${gruppo[0].nome}`);
      continue;
    }
    // Lunghezza minima del prefisso che rende diversi tutti i codici fiscali presenti nel gruppo.
    const codici = gruppo.flatMap((d) => (d.codiceFiscale ? [d.codiceFiscale] : []));
    let lunghezza = 6;
    while (lunghezza < 16 && new Set(codici.map((c) => c.slice(0, lunghezza))).size < codici.length) lunghezza++;
    for (const d of gruppo) nomi.set(d.id, `${d.cognome} ${d.nome} (${d.codiceFiscale ? `CF ${d.codiceFiscale.slice(0, lunghezza)}` : `matr. ${d.matricola}`})`);
  }
  return nomi;
}

/** Dettaglio standard sotto il nome nei campi di scelta: matricola e codice fiscale completo (se c'è). */
export const dettaglioDipendente = (d: { matricola: string; codiceFiscale: string | null; mansione?: string | null }) =>
  `matr. ${d.matricola}${d.codiceFiscale ? ` · CF ${d.codiceFiscale}` : ''}${d.mansione ? ` · ${d.mansione}` : ''}`;
