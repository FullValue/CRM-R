-- CreateTable
CREATE TABLE "Lot" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "dateLot" TEXT NOT NULL,
    "fournisseur" TEXT,
    "fraisCents" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ACTIF',
    "auteurNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LigneLot" (
    "id" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "formatId" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL,
    "restant" INTEGER NOT NULL,
    "coutUnitaireCents" INTEGER NOT NULL,
    "coutAchatCents" INTEGER,
    "coutJusCents" INTEGER,
    "coutFlaconnageCents" INTEGER,
    "coutAutresCents" INTEGER,

    CONSTRAINT "LigneLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsommationLot" (
    "id" TEXT NOT NULL,
    "ligneLotId" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL,
    "coutUnitaireCents" INTEGER NOT NULL,
    "ligneVenteId" TEXT,
    "testeurId" TEXT,
    "ligneLotCibleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsommationLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Testeur" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "formatId" TEXT NOT NULL,
    "coutCents" INTEGER NOT NULL,
    "dateMiseEnPlace" TEXT NOT NULL,
    "dateRetrait" TEXT,
    "emplacement" TEXT,
    "note" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ACTIF',
    "auteurNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Testeur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Amortissement" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "montantCents" INTEGER NOT NULL,
    "dateDebut" TEXT NOT NULL,
    "posteId" TEXT,
    "note" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ACTIF',
    "auteurNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Amortissement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Lot_numero_key" ON "Lot"("numero");

-- CreateIndex
CREATE INDEX "Lot_activiteId_dateLot_idx" ON "Lot"("activiteId", "dateLot");

-- CreateIndex
CREATE INDEX "LigneLot_formatId_restant_idx" ON "LigneLot"("formatId", "restant");

-- CreateIndex
CREATE INDEX "ConsommationLot_ligneLotId_idx" ON "ConsommationLot"("ligneLotId");

-- CreateIndex
CREATE INDEX "ConsommationLot_ligneVenteId_idx" ON "ConsommationLot"("ligneVenteId");

-- CreateIndex
CREATE INDEX "Testeur_activiteId_referenceId_idx" ON "Testeur"("activiteId", "referenceId");

-- CreateIndex
CREATE INDEX "Amortissement_activiteId_dateDebut_idx" ON "Amortissement"("activiteId", "dateDebut");

-- AddForeignKey
ALTER TABLE "Lot" ADD CONSTRAINT "Lot_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneLot" ADD CONSTRAINT "LigneLot_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneLot" ADD CONSTRAINT "LigneLot_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "Format"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsommationLot" ADD CONSTRAINT "ConsommationLot_ligneLotId_fkey" FOREIGN KEY ("ligneLotId") REFERENCES "LigneLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsommationLot" ADD CONSTRAINT "ConsommationLot_ligneVenteId_fkey" FOREIGN KEY ("ligneVenteId") REFERENCES "LigneVente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsommationLot" ADD CONSTRAINT "ConsommationLot_testeurId_fkey" FOREIGN KEY ("testeurId") REFERENCES "Testeur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsommationLot" ADD CONSTRAINT "ConsommationLot_ligneLotCibleId_fkey" FOREIGN KEY ("ligneLotCibleId") REFERENCES "LigneLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Testeur" ADD CONSTRAINT "Testeur_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Testeur" ADD CONSTRAINT "Testeur_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "Reference"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Testeur" ADD CONSTRAINT "Testeur_formatId_fkey" FOREIGN KEY ("formatId") REFERENCES "Format"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Amortissement" ADD CONSTRAINT "Amortissement_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Amortissement" ADD CONSTRAINT "Amortissement_posteId_fkey" FOREIGN KEY ("posteId") REFERENCES "Poste"("id") ON DELETE SET NULL ON UPDATE CASCADE;

