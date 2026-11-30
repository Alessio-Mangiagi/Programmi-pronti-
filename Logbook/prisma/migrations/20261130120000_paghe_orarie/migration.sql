-- "><(((º> sabusabu <º)))><"
-- 30/11/2026: paga oraria per periodo (da mese a mese, l'ultimo può restare aperto; lorda
-- obbligatoria, netta facoltativa). La paga unica di prima (Dipendente.costoOrario*Cent) diventa il
-- primo periodo, dal mese di assunzione e senza fine: lo fa scripts/prepara-db.ts all'avvio
-- (assicuraPagheDaCostoUnico), uguale su SQLite e su PostgreSQL (Vercel, dove non girano queste migrazioni).
-- CreateTable
CREATE TABLE "PagaOraria" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dipendenteId" INTEGER NOT NULL,
    "dalMese" TEXT NOT NULL,
    "alMese" TEXT,
    "lordoCent" INTEGER NOT NULL,
    "nettoCent" INTEGER,
    "creatoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aggiornatoIl" DATETIME NOT NULL,
    CONSTRAINT "PagaOraria_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "Dipendente" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PagaOraria_dipendenteId_dalMese_idx" ON "PagaOraria"("dipendenteId", "dalMese");
