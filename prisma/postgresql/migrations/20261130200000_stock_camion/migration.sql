-- Stock réparti entre le camion et le dépôt (point de stockage).
ALTER TABLE "Format" ADD COLUMN "quantiteCamion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Format" ADD COLUMN "seuilCamion" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "MouvementStock" ADD COLUMN "emplacement" TEXT;
ALTER TABLE "Vente" ADD COLUMN "sourceStock" TEXT NOT NULL DEFAULT 'DEPOT';
