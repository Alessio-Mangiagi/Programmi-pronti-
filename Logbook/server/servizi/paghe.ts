// "><(((º> sabusabu <º)))><"
/**
 * Paghe orarie per periodo lato server (30/11/2026, comune/paghe.ts per le regole).
 *
 * - assicuraPagheDaCostoUnico: la paga unica di prima (Dipendente.costoOrario*Cent) diventa il primo
 *   periodo, dal mese di assunzione e senza fine, per chi non ha ancora periodi. Gira all'avvio
 *   (scripts/prepara-db.ts) su SQLite e su PostgreSQL; la seconda volta non trova niente da fare.
 *   Chi aveva solo la netta resta senza periodo (la lorda è obbligatoria): HR la completa in scheda.
 * - pagheDiTutti: periodi di tutti i dipendenti (o di alcuni), per i calcoli dei costi.
 * - copiaPagaInCorso: i campi costoOrario*Cent del dipendente restano la copia della paga del mese in
 *   corso, così elenchi e schermate che mostrano "il costo orario" vedono quello di oggi.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { pagaDelMese, type PagaPeriodo } from '../../comune/paghe';

export async function assicuraPagheDaCostoUnico(prisma: PrismaClient): Promise<number> {
  const daFare = await prisma.dipendente.findMany({
    where: { costoOrarioLordoCent: { not: null }, paghe: { none: {} } },
    select: { id: true, dataAssunzione: true, costoOrarioLordoCent: true, costoOrarioNettoCent: true },
  });
  for (const d of daFare) {
    await prisma.pagaOraria.create({
      data: { dipendenteId: d.id, dalMese: d.dataAssunzione.slice(0, 7), alMese: null, lordoCent: d.costoOrarioLordoCent!, nettoCent: d.costoOrarioNettoCent },
    });
  }
  return daFare.length;
}

/** dipendenteId → periodi in ordine di inizio. */
export async function pagheDiTutti(prisma: PrismaClient, dipendenteIds?: number[]): Promise<Map<number, PagaPeriodo[]>> {
  const righe = await prisma.pagaOraria.findMany({
    where: dipendenteIds ? { dipendenteId: { in: dipendenteIds } } : {},
    orderBy: [{ dipendenteId: 'asc' }, { dalMese: 'asc' }],
    select: { dipendenteId: true, dalMese: true, alMese: true, lordoCent: true, nettoCent: true },
  });
  const mappa = new Map<number, PagaPeriodo[]>();
  for (const { dipendenteId, ...p } of righe) {
    if (!mappa.has(dipendenteId)) mappa.set(dipendenteId, []);
    mappa.get(dipendenteId)!.push(p);
  }
  return mappa;
}

/** Valori da scrivere in costoOrarioLordoCent/NettoCent: la paga del mese di `oggi` ("AAAA-MM-GG"). */
export function copiaPagaInCorso(paghe: readonly PagaPeriodo[], oggi: string) {
  const p = pagaDelMese(paghe, oggi.slice(0, 7));
  return { costoOrarioLordoCent: p?.lordoCent ?? null, costoOrarioNettoCent: p?.nettoCent ?? null };
}
