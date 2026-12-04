-- Frais annexes facultatifs par poste de coût d'une ligne de lot (montant
-- total pour la ligne) : achat, jus, flaconnage, étiquette/boîte.
ALTER TABLE "LigneLot" ADD COLUMN "fraisAchatCents" INTEGER;
ALTER TABLE "LigneLot" ADD COLUMN "fraisJusCents" INTEGER;
ALTER TABLE "LigneLot" ADD COLUMN "fraisFlaconnageCents" INTEGER;
ALTER TABLE "LigneLot" ADD COLUMN "fraisAutresCents" INTEGER;
