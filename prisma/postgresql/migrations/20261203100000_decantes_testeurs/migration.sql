-- Type d'article vendu (complet, blister, décante) et décantes prélevées sur un testeur.
ALTER TABLE "LigneVente" ADD COLUMN "typeVente" TEXT NOT NULL DEFAULT 'COMPLET';
ALTER TABLE "LigneVente" ADD COLUMN "decanteMl" INTEGER;
ALTER TABLE "LigneVente" ADD COLUMN "testeurId" TEXT;
CREATE INDEX "LigneVente_testeurId_idx" ON "LigneVente"("testeurId");
ALTER TABLE "LigneVente" ADD CONSTRAINT "LigneVente_testeurId_fkey" FOREIGN KEY ("testeurId") REFERENCES "Testeur"("id") ON DELETE SET NULL ON UPDATE CASCADE;
