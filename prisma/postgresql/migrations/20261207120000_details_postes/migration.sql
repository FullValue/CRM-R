-- Détails des postes de dépense d'Amari (ex. Logiciels → Shopify), avec leur
-- clé de répartition par participant, et rattachement facultatif d'une dépense.
-- AlterTable
ALTER TABLE "Depense" ADD COLUMN     "detailId" TEXT;

-- CreateTable
CREATE TABLE "DetailPoste" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "posteId" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "note" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DetailPoste_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartDetailPoste" (
    "id" TEXT NOT NULL,
    "detailId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "pourcentageBp" INTEGER NOT NULL,

    CONSTRAINT "PartDetailPoste_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DetailPoste_posteId_libelle_key" ON "DetailPoste"("posteId", "libelle");

-- CreateIndex
CREATE UNIQUE INDEX "PartDetailPoste_detailId_participantId_key" ON "PartDetailPoste"("detailId", "participantId");

-- AddForeignKey
ALTER TABLE "DetailPoste" ADD CONSTRAINT "DetailPoste_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetailPoste" ADD CONSTRAINT "DetailPoste_posteId_fkey" FOREIGN KEY ("posteId") REFERENCES "Poste"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartDetailPoste" ADD CONSTRAINT "PartDetailPoste_detailId_fkey" FOREIGN KEY ("detailId") REFERENCES "DetailPoste"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartDetailPoste" ADD CONSTRAINT "PartDetailPoste_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Depense" ADD CONSTRAINT "Depense_detailId_fkey" FOREIGN KEY ("detailId") REFERENCES "DetailPoste"("id") ON DELETE SET NULL ON UPDATE CASCADE;

