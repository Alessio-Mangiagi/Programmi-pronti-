// "><(((º> sabusabu <º)))><"
/**
 * Paga oraria per periodo (30/11/2026). Richiesta dell'utente: «si deve poter aggiungere una diversa
 * paga oraria per dipendente che possa essere diversa per periodo, es. da gennaio a settembre paga X,
 * da ottobre a febbraio dell'anno successivo paga Y». Risposte del 30/11: periodi da mese a mese,
 * l'ultimo può restare aperto (2a); costo lordo obbligatorio, paga netta facoltativa (3).
 *
 * Un periodo vale per mesi interi, da `dalMese` ad `alMese` compresi ("AAAA-MM"; alMese null = in
 * corso). Il costo di una giornata usa la paga del mese di quella giornata (pagaDelGiorno): così un
 * aumento da ottobre non cambia più il costo dei mesi prima, come succedeva con la paga unica.
 * Due periodi dello stesso dipendente non si sovrappongono e solo l'ultimo può restare aperto.
 * Importi in centesimi di euro all'ora, come il resto di Copilota. Usato da interfaccia e server.
 */
import { z } from 'zod';

export type PagaPeriodo = { dalMese: string; alMese: string | null; lordoCent: number; nettoCent: number | null };

/** Mese di un periodo: anche prima del 2020 (assunzioni vecchie), a differenza dei mesi degli estratti. */
export const RE_MESE_PAGA = /^(19\d\d|20\d\d)-(0[1-9]|1[0-2])$/;

const NOMI_MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/** "2026-10" → "ottobre 2026". */
export function meseLeggibile(mese: string): string {
  const [anno, m] = mese.split('-');
  return `${NOMI_MESI[Number(m) - 1] ?? m} ${anno}`;
}

/** "da gennaio 2026 a settembre 2026" / "da ottobre 2026, in corso". */
export function periodoLeggibile(p: Pick<PagaPeriodo, 'dalMese' | 'alMese'>): string {
  return p.alMese ? `da ${meseLeggibile(p.dalMese)} a ${meseLeggibile(p.alMese)}` : `da ${meseLeggibile(p.dalMese)}, in corso`;
}

/** "2026-12" + 1 → "2027-01"; "2026-01" − 1 → "2025-12". */
export function spostaMese(mese: string, n: number): string {
  const [anno, m] = mese.split('-').map(Number);
  const totale = anno * 12 + (m - 1) + n;
  return `${Math.floor(totale / 12)}-${String((totale % 12) + 1).padStart(2, '0')}`;
}

/**
 * Periodo nuovo da aggiungere in fondo (pulsante «Aggiungi periodo» della scheda): comincia questo mese,
 * o il mese dopo la fine dell'ultimo periodo; un ultimo periodo ancora «in corso» si chiude il mese prima.
 * Restituisce i periodi aggiornati con quello nuovo (lorda e netta vuote, da scrivere).
 */
export function aggiungiPeriodo<T extends { dalMese: string; alMese: string }>(righe: T[], meseCorrente: string, nuova: (dalMese: string) => T): T[] {
  const ordinate = [...righe].sort((a, b) => a.dalMese.localeCompare(b.dalMese));
  const ultima = ordinate.at(-1);
  if (!ultima || !RE_MESE_PAGA.test(ultima.dalMese)) return [...righe, nuova(meseCorrente)];
  if (ultima.alMese) return [...righe, nuova(RE_MESE_PAGA.test(ultima.alMese) ? spostaMese(ultima.alMese, 1) : meseCorrente)];
  const dal = ultima.dalMese < meseCorrente ? meseCorrente : spostaMese(ultima.dalMese, 1);
  return [...righe.map((r) => (r === ultima ? { ...r, alMese: spostaMese(dal, -1) } : r)), nuova(dal)];
}

/** La paga valida nel mese "AAAA-MM", se c'è un periodo che lo comprende. */
export function pagaDelMese<T extends PagaPeriodo>(paghe: readonly T[] | null | undefined, mese: string): T | null {
  if (!paghe) return null;
  return paghe.find((p) => p.dalMese <= mese && (p.alMese == null || mese <= p.alMese)) ?? null;
}

/** La paga valida nel giorno "AAAA-MM-GG" (quella del suo mese). */
export function pagaDelGiorno<T extends PagaPeriodo>(paghe: readonly T[] | null | undefined, data: string): T | null {
  return pagaDelMese(paghe, data.slice(0, 7));
}

/** Periodi in ordine di inizio. */
export function ordinaPaghe<T extends PagaPeriodo>(paghe: readonly T[]): T[] {
  return [...paghe].sort((a, b) => a.dalMese.localeCompare(b.dalMese));
}

const mese = (etichetta: string) =>
  z.string({ error: `${etichetta}: campo obbligatorio` }).trim().regex(RE_MESE_PAGA, `${etichetta}: mese non valido`);

const centesimiOra = z.number({ error: 'Importo non valido' }).int('Importo non valido').max(100_000, 'Importo troppo alto');

/** Un periodo: costo lordo obbligatorio (maggiore di zero), paga netta facoltativa e non più alta del costo lordo. */
export const schemaPaga = z
  .object({
    dalMese: mese('Dal mese'),
    alMese: z.preprocess((v) => (v === '' || v === undefined ? null : v), mese('Al mese').nullable()),
    // null o mancante (campo vuoto) → "campo obbligatorio"
    lordoCent: z.number({ error: 'Costo lordo: campo obbligatorio' }).int('Importo non valido').min(1, 'Costo lordo: campo obbligatorio').max(100_000, 'Importo troppo alto'),
    nettoCent: z.preprocess((v) => (v === '' || v === undefined ? null : v), centesimiOra.min(0, "L'importo non può essere negativo").nullable()),
  })
  .superRefine((p, ctx) => {
    if (p.alMese && p.alMese < p.dalMese) ctx.addIssue({ code: 'custom', path: ['alMese'], message: 'Il periodo finisce prima di cominciare' });
    if (p.nettoCent != null && p.lordoCent < p.nettoCent) {
      ctx.addIssue({ code: 'custom', path: ['lordoCent'], message: 'Il costo lordo non può essere inferiore alla paga netta' });
    }
  });

/** Tutti i periodi di un dipendente: niente sovrapposizioni, solo l'ultimo aperto. Errori sul periodo giusto. */
export const schemaPaghe = z
  .array(schemaPaga)
  .max(200, 'Troppi periodi')
  .superRefine((paghe, ctx) => {
    const ordine = paghe.map((p, i) => ({ p, i })).sort((a, b) => a.p.dalMese.localeCompare(b.p.dalMese));
    for (let k = 0; k < ordine.length; k++) {
      const { p, i } = ordine[k];
      const dopo = ordine[k + 1];
      if (!dopo) break;
      if (p.alMese == null) {
        ctx.addIssue({ code: 'custom', path: [i, 'alMese'], message: `Solo l'ultimo periodo può restare aperto: indica fino a che mese vale (dopo c'è ${meseLeggibile(dopo.p.dalMese)})` });
      } else if (p.alMese >= dopo.p.dalMese) {
        ctx.addIssue({ code: 'custom', path: [dopo.i, 'dalMese'], message: `Si sovrappone al periodo ${periodoLeggibile(p)}` });
      }
    }
  })
  .transform((paghe) => ordinaPaghe(paghe));
