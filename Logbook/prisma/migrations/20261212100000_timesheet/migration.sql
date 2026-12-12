-- "><(((º> sabusabu <º)))><"
-- 12/12/2026: timesheet e pagamenti per dipendente. Tariffa oraria per progetto a periodi, ore di
-- presenza da cartellino scritte da HR, mesi passati inseriti a mano per lo storico.
-- CreateTable
CREATE TABLE "TariffaProgetto" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dipendenteId" INTEGER NOT NULL,
    "progettoId" INTEGER NOT NULL,
    "dalMese" TEXT NOT NULL,
    "alMese" TEXT,
    "tariffaCent" INTEGER NOT NULL,
    "creatoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aggiornatoIl" DATETIME NOT NULL,
    CONSTRAINT "TariffaProgetto_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "Dipendente" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TariffaProgetto_progettoId_fkey" FOREIGN KEY ("progettoId") REFERENCES "Progetto" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PresenzaCartellino" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dipendenteId" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "minuti" INTEGER NOT NULL,
    "salvatoDa" TEXT NOT NULL,
    "aggiornatoIl" DATETIME NOT NULL,
    CONSTRAINT "PresenzaCartellino_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "Dipendente" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MeseStorico" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dipendenteId" INTEGER NOT NULL,
    "mese" TEXT NOT NULL,
    "righe" TEXT NOT NULL,
    "note" TEXT,
    "salvatoDa" TEXT NOT NULL,
    "creatoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aggiornatoIl" DATETIME NOT NULL,
    CONSTRAINT "MeseStorico_dipendenteId_fkey" FOREIGN KEY ("dipendenteId") REFERENCES "Dipendente" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "TariffaProgetto_dipendenteId_progettoId_dalMese_idx" ON "TariffaProgetto"("dipendenteId", "progettoId", "dalMese");

-- CreateIndex
CREATE INDEX "TariffaProgetto_progettoId_idx" ON "TariffaProgetto"("progettoId");

-- CreateIndex
CREATE UNIQUE INDEX "PresenzaCartellino_dipendenteId_data_key" ON "PresenzaCartellino"("dipendenteId", "data");

-- CreateIndex
CREATE UNIQUE INDEX "MeseStorico_dipendenteId_mese_key" ON "MeseStorico"("dipendenteId", "mese");

