-- "><(((º> sabusabu <º)))><"
-- 11/12/2026: orario generale di un dipendente su un progetto e decisioni di HR giorno per giorno
-- (convalidato o scartato). Il valore ORARIO_GENERALE di OrigineRegistrazione non richiede SQL:
-- in SQLite gli enum sono testo.
-- CreateTable
CREATE TABLE "OrarioGenerale" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dipendenteId" INTEGER NOT NULL,
    "progettoId" INTEGER NOT NULL,
    "fasce" TEXT NOT NULL,
    "dataInizio" TEXT NOT NULL,
    "note" TEXT,
    "salvatoDa" TEXT NOT NULL,
    "creatoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aggiornatoIl" DATETIME NOT NULL,
    CONSTRAINT "OrarioGenerale_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "Dipendente" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OrarioGenerale_progettoId_fkey" FOREIGN KEY ("progettoId") REFERENCES "Progetto" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConvalidaOrario" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "orarioId" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "esito" TEXT NOT NULL,
    "minuti" INTEGER NOT NULL DEFAULT 0,
    "decisoDa" TEXT NOT NULL,
    "decisoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConvalidaOrario_orarioId_fkey" FOREIGN KEY ("orarioId") REFERENCES "OrarioGenerale" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "OrarioGenerale_progettoId_idx" ON "OrarioGenerale"("progettoId");

-- CreateIndex
CREATE UNIQUE INDEX "OrarioGenerale_dipendenteId_progettoId_key" ON "OrarioGenerale"("dipendenteId", "progettoId");

-- CreateIndex
CREATE UNIQUE INDEX "ConvalidaOrario_orarioId_data_key" ON "ConvalidaOrario"("orarioId", "data");

