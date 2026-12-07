-- Vente : paiement en plusieurs moyens (détail JSON) et ville de la vente.
-- AlterTable
ALTER TABLE "Vente" ADD COLUMN     "reglements" TEXT,
ADD COLUMN     "ville" TEXT;

