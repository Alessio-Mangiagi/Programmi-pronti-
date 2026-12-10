-- "><(((º> sabusabu <º)))><"
-- 03/12/2026: modelli salvati della pagina Riepiloghi (viste, colonne, raggruppa e ordina).
-- Su PostgreSQL (Vercel) la tabella la crea `prisma db push` all'avvio (scripts/prepara-db.ts).
-- CreateTable
CREATE TABLE "ModelloRiepilogo" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nome" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "salvatoDa" TEXT NOT NULL,
    "creatoIl" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aggiornatoIl" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ModelloRiepilogo_nome_key" ON "ModelloRiepilogo"("nome");
