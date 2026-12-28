-- "><(((º> sabusabu <º)))><"
-- 28/12/2026: il codice fiscale del dipendente diventa facoltativo (NULL ammesso, resta unico quando c'è).
-- SQLite non sa togliere NOT NULL da una colonna: la tabella si ricrea e si copiano tutte le schede. Le chiavi
-- esterne sono spente durante la copia, altrimenti DROP TABLE cancellerebbe a cascata paghe, attestati, ecc.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Dipendente" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "matricola" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cognome" TEXT NOT NULL,
    "codiceFiscale" TEXT,
    "email" TEXT,
    "telefono" TEXT,
    "mansione" TEXT,
    "reparto" TEXT,
    "dataAssunzione" TEXT NOT NULL,
    "dataCessazione" TEXT,
    "tipoContratto" TEXT NOT NULL,
    "oreSettimanali" REAL NOT NULL,
    "oreGiorni" TEXT,
    "costoOrarioNettoCent" INTEGER,
    "costoOrarioLordoCent" INTEGER,
    "stato" TEXT NOT NULL DEFAULT 'ATTIVO',
    "creatoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aggiornatoIl" DATETIME NOT NULL
);
INSERT INTO "new_Dipendente" ("aggiornatoIl", "codiceFiscale", "cognome", "costoOrarioLordoCent", "costoOrarioNettoCent", "creatoIl", "dataAssunzione", "dataCessazione", "email", "id", "mansione", "matricola", "nome", "oreGiorni", "oreSettimanali", "reparto", "stato", "telefono", "tipoContratto") SELECT "aggiornatoIl", "codiceFiscale", "cognome", "costoOrarioLordoCent", "costoOrarioNettoCent", "creatoIl", "dataAssunzione", "dataCessazione", "email", "id", "mansione", "matricola", "nome", "oreGiorni", "oreSettimanali", "reparto", "stato", "telefono", "tipoContratto" FROM "Dipendente";
DROP TABLE "Dipendente";
ALTER TABLE "new_Dipendente" RENAME TO "Dipendente";
CREATE UNIQUE INDEX "Dipendente_matricola_key" ON "Dipendente"("matricola");
CREATE UNIQUE INDEX "Dipendente_codiceFiscale_key" ON "Dipendente"("codiceFiscale");
CREATE INDEX "Dipendente_cognome_nome_idx" ON "Dipendente"("cognome", "nome");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
