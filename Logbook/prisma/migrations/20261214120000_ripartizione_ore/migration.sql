-- "><(((º> sabusabu <º)))><"
-- 14/12/2026: ripartizione delle ore settimanali da lunedì a venerdì (es. 30 = «5+5+6+7+7»), ore intere e
-- al massimo 8 al giorno. Vuota = ripartizione automatica (comune/orario-contratto.ts): le schede esistenti
-- non cambiano finché HR non scrive una ripartizione diversa.
-- AlterTable
ALTER TABLE "Dipendente" ADD COLUMN "oreGiorni" TEXT;
