-- "><(((º> sabusabu <º)))><"
-- 15/12/2026: documentazione di progetto scritta da HR (daHr). Serve quando un amministratore torna dipendente:
-- la documentazione che aveva scritto da HR resta riservata a HR, mentre un dipendente continua a vedere quella
-- che aveva caricato lui prima del Giorno 20 (da allora carica solo HR). Di serie vero (riservato); qui sotto si
-- segnano come «del dipendente» i documenti già presenti il cui autore oggi è un dipendente.
-- AlterTable
ALTER TABLE "DocumentoProgetto" ADD COLUMN "daHr" BOOLEAN NOT NULL DEFAULT true;
UPDATE "DocumentoProgetto" SET "daHr" = false WHERE "autoreId" IN (SELECT "id" FROM "Utente" WHERE "ruolo" = 'DIPENDENTE');
