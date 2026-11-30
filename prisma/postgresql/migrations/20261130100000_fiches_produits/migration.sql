-- Fiches produits : marque et pyramide olfactive structurées.
ALTER TABLE "Reference" ADD COLUMN "marque" TEXT;
ALTER TABLE "Reference" ADD COLUMN "notesTete" TEXT;
ALTER TABLE "Reference" ADD COLUMN "notesCoeur" TEXT;
ALTER TABLE "Reference" ADD COLUMN "notesFond" TEXT;
ALTER TABLE "Reference" ADD COLUMN "accords" TEXT;
