// "><(((º> sabusabu <º)))><"
/**
 * Festività nazionali nel database. Le usano due punti:
 * - il pulsante di HR "Carica festività nazionali" (POST /api/festivita/carica-nazionali,
 *   server/rotte/festivita.ts), per un anno alla volta;
 * - scripts/prepara-db.ts, che dal 25/11/2026 le carica per l'anno in corso e il successivo
 *   quando il database parte vuoto (senza dati di esempio): senza festività il
 *   calendario, gli estratti e il conteggio delle ferie le tratterebbero come giorni lavorativi.
 *
 * Le date sono calcolate da comune/festivita.ts. Si aggiungono solo quelle che mancano: le
 * festività già presenti (anche quelle inserite o sistemate da HR) non si toccano.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { festivitaNazionali } from '../../comune/festivita';

/**
 * Aggiunge le festività nazionali dell'anno che mancano nel database e restituisce quante ne ha aggiunte.
 * I mesi chiusi (tabella MeseChiuso) si saltano: una festività in più cambia i giorni lavorativi e le ore attese di
 * un mese già chiuso con la password, e le altre rotte delle festività lo vietano (controllo di sicurezza del
 * 12/12/2026: questa era l'unica che non guardava i mesi chiusi). `saltate` dice quante sono rimaste fuori.
 */
export async function aggiungiFestivitaNazionaliAperte(prisma: PrismaClient, anno: number): Promise<{ aggiunte: number; saltate: number }> {
  const [presenti, chiusi] = await Promise.all([
    prisma.festivita.findMany({ where: { data: { gte: `${anno}-01-01`, lte: `${anno}-12-31` } }, select: { data: true } }),
    prisma.meseChiuso.findMany({ where: { mese: { gte: `${anno}-01`, lte: `${anno}-12` } }, select: { mese: true } }),
  ]);
  const giaPresenti = new Set(presenti.map((f) => f.data));
  const mesiChiusi = new Set(chiusi.map((c) => c.mese));
  const mancanti = festivitaNazionali(anno).filter((f) => !giaPresenti.has(f.data));
  const nuove = mancanti.filter((f) => !mesiChiusi.has(f.data.slice(0, 7)));
  if (nuove.length) await prisma.festivita.createMany({ data: nuove.map((f) => ({ ...f, tipo: 'NAZIONALE' as const })) });
  return { aggiunte: nuove.length, saltate: mancanti.length - nuove.length };
}

/** Come sopra, solo il numero delle aggiunte (scripts/prepara-db.ts su un database appena creato). */
export async function aggiungiFestivitaNazionali(prisma: PrismaClient, anno: number): Promise<number> {
  return (await aggiungiFestivitaNazionaliAperte(prisma, anno)).aggiunte;
}
