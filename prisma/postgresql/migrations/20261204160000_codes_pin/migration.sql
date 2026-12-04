-- Codes PIN : espace déverrouillé par navigateur (les codes eux-mêmes sont des réglages pin.*, hachés).
-- CreateTable
CREATE TABLE "Deverrouillage" (
    "id" TEXT NOT NULL,
    "jetonHash" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Deverrouillage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Deverrouillage_jetonHash_key" ON "Deverrouillage"("jetonHash");

-- CreateIndex
CREATE INDEX "Deverrouillage_utilisateurId_idx" ON "Deverrouillage"("utilisateurId");

