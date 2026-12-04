// "><(((º> sabusabu <º)))><"
/**
 * Client del database dentro o fuori da una transazione (04/12/2026, controllo dell'intero documento
 * dell'import massivo): le funzioni di controllo e salvataggio degli import accettano tutti e due, così si
 * possono eseguire una dopo l'altra dentro un'unica transazione (servizi/import-massivo.ts#documentoMassivo).
 */
import type { Prisma, PrismaClient } from '../../generated/prisma/client';

export type ClientDb = PrismaClient | Prisma.TransactionClient;

/** Esegue `lavoro` in una transazione: nuova sul client normale, quella già aperta su un client di transazione. */
export function inTransazione<T>(db: ClientDb, lavoro: (tx: Prisma.TransactionClient) => Promise<T>, timeout = 120_000): Promise<T> {
  return '$transaction' in db ? (db as PrismaClient).$transaction(lavoro, { timeout, maxWait: 20_000 }) : lavoro(db);
}
