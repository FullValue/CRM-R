-- Amari est une marque de parfum au même titre que Maison Maya : chaque marque
-- a désormais son propre registre de coûts de revient (taux de perte,
-- composants, façonnage). Les valeurs existantes restent celles de Maison Maya.
ALTER TABLE "ParametreMaya" ADD COLUMN "activiteId" TEXT NOT NULL DEFAULT 'maya';
ALTER TABLE "ComposantMaya" ADD COLUMN "activiteId" TEXT NOT NULL DEFAULT 'maya';
ALTER TABLE "FaconnageMaya" ADD COLUMN "activiteId" TEXT NOT NULL DEFAULT 'maya';

DROP INDEX "ParametreMaya_cle_dateEffet_key";
CREATE UNIQUE INDEX "ParametreMaya_activiteId_cle_dateEffet_key" ON "ParametreMaya"("activiteId", "cle", "dateEffet");
CREATE INDEX "ComposantMaya_activiteId_contenanceMl_idx" ON "ComposantMaya"("activiteId", "contenanceMl");
CREATE INDEX "FaconnageMaya_activiteId_contenanceMl_idx" ON "FaconnageMaya"("activiteId", "contenanceMl");
