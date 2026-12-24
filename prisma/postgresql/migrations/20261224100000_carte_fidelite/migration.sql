-- CreateTable
CREATE TABLE "ProgrammeFidelite" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "nom" TEXT NOT NULL DEFAULT 'Carte RDM',
    "pointsParEuro" INTEGER NOT NULL DEFAULT 1,
    "bonusBienvenue" INTEGER NOT NULL DEFAULT 0,
    "lienWhatsapp" TEXT,
    "siteUrl" TEXT,
    "banniereTitre" TEXT NOT NULL DEFAULT 'Chope ta carte de fidélité',
    "banniereTexte" TEXT NOT NULL DEFAULT 'Chaque achat te rapproche d''un cadeau.',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgrammeFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PalierFidelite" (
    "id" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "libelle" TEXT NOT NULL,
    "description" TEXT,
    "icone" TEXT NOT NULL DEFAULT 'CADEAU',
    "actif" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PalierFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarteFidelite" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "jeton" TEXT NOT NULL,
    "prenom" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "telephone" TEXT NOT NULL,
    "telephoneNormalise" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "pointsTotal" INTEGER NOT NULL DEFAULT 0,
    "pointsBase" INTEGER NOT NULL DEFAULT 0,
    "tour" INTEGER NOT NULL DEFAULT 1,
    "statut" TEXT NOT NULL DEFAULT 'ACTIVE',
    "accordMessages" BOOLEAN NOT NULL DEFAULT false,
    "accordMessagesLe" TIMESTAMP(3),
    "source" TEXT NOT NULL DEFAULT 'SITE',
    "appleAjouteeLe" TIMESTAMP(3),
    "googleAjouteeLe" TIMESTAMP(3),
    "whatsappLe" TIMESTAMP(3),
    "dernierAchatLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "majLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CarteFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MouvementPoints" (
    "id" TEXT NOT NULL,
    "carteId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "libelle" TEXT NOT NULL,
    "venteId" TEXT,
    "cleUnique" TEXT NOT NULL,
    "auteurNom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MouvementPoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecompenseFidelite" (
    "id" TEXT NOT NULL,
    "carteId" TEXT NOT NULL,
    "palierId" TEXT NOT NULL,
    "tour" INTEGER NOT NULL,
    "libelle" TEXT NOT NULL,
    "icone" TEXT NOT NULL DEFAULT 'CADEAU',
    "points" INTEGER NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'DISPONIBLE',
    "debloqueeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "remiseLe" TIMESTAMP(3),
    "remisePar" TEXT,

    CONSTRAINT "RecompenseFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScenarioFidelite" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "declencheur" TEXT NOT NULL,
    "seuil" INTEGER,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScenarioFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtapeScenario" (
    "id" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "delaiMinutes" INTEGER NOT NULL DEFAULT 0,
    "titre" TEXT NOT NULL,
    "message" TEXT NOT NULL,

    CONSTRAINT "EtapeScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampagneFidelite" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "segment" TEXT NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "auteurNom" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampagneFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnvoiFidelite" (
    "id" TEXT NOT NULL,
    "carteId" TEXT NOT NULL,
    "scenarioId" TEXT,
    "campagneId" TEXT,
    "declencheur" TEXT,
    "titre" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "prevuLe" TIMESTAMP(3) NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'PREVU',
    "canaux" TEXT,
    "erreur" TEXT,
    "envoyeLe" TIMESTAMP(3),
    "cleUnique" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnvoiFidelite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppareilWallet" (
    "id" TEXT NOT NULL,
    "carteId" TEXT NOT NULL,
    "appareilId" TEXT NOT NULL,
    "jetonPush" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppareilWallet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProgrammeFidelite_activiteId_key" ON "ProgrammeFidelite"("activiteId");

-- CreateIndex
CREATE INDEX "PalierFidelite_programmeId_points_idx" ON "PalierFidelite"("programmeId", "points");

-- CreateIndex
CREATE UNIQUE INDEX "CarteFidelite_clientId_key" ON "CarteFidelite"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "CarteFidelite_numero_key" ON "CarteFidelite"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "CarteFidelite_jeton_key" ON "CarteFidelite"("jeton");

-- CreateIndex
CREATE INDEX "CarteFidelite_activiteId_createdAt_idx" ON "CarteFidelite"("activiteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CarteFidelite_activiteId_telephoneNormalise_key" ON "CarteFidelite"("activiteId", "telephoneNormalise");

-- CreateIndex
CREATE UNIQUE INDEX "CarteFidelite_activiteId_email_key" ON "CarteFidelite"("activiteId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "MouvementPoints_cleUnique_key" ON "MouvementPoints"("cleUnique");

-- CreateIndex
CREATE INDEX "MouvementPoints_carteId_createdAt_idx" ON "MouvementPoints"("carteId", "createdAt");

-- CreateIndex
CREATE INDEX "MouvementPoints_venteId_idx" ON "MouvementPoints"("venteId");

-- CreateIndex
CREATE INDEX "RecompenseFidelite_statut_idx" ON "RecompenseFidelite"("statut");

-- CreateIndex
CREATE UNIQUE INDEX "RecompenseFidelite_carteId_palierId_tour_key" ON "RecompenseFidelite"("carteId", "palierId", "tour");

-- CreateIndex
CREATE INDEX "ScenarioFidelite_activiteId_declencheur_idx" ON "ScenarioFidelite"("activiteId", "declencheur");

-- CreateIndex
CREATE INDEX "EtapeScenario_scenarioId_ordre_idx" ON "EtapeScenario"("scenarioId", "ordre");

-- CreateIndex
CREATE INDEX "CampagneFidelite_activiteId_createdAt_idx" ON "CampagneFidelite"("activiteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EnvoiFidelite_cleUnique_key" ON "EnvoiFidelite"("cleUnique");

-- CreateIndex
CREATE INDEX "EnvoiFidelite_statut_prevuLe_idx" ON "EnvoiFidelite"("statut", "prevuLe");

-- CreateIndex
CREATE INDEX "EnvoiFidelite_carteId_createdAt_idx" ON "EnvoiFidelite"("carteId", "createdAt");

-- CreateIndex
CREATE INDEX "EnvoiFidelite_campagneId_idx" ON "EnvoiFidelite"("campagneId");

-- CreateIndex
CREATE UNIQUE INDEX "AppareilWallet_appareilId_carteId_key" ON "AppareilWallet"("appareilId", "carteId");

-- AddForeignKey
ALTER TABLE "ProgrammeFidelite" ADD CONSTRAINT "ProgrammeFidelite_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PalierFidelite" ADD CONSTRAINT "PalierFidelite_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "ProgrammeFidelite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarteFidelite" ADD CONSTRAINT "CarteFidelite_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarteFidelite" ADD CONSTRAINT "CarteFidelite_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementPoints" ADD CONSTRAINT "MouvementPoints_carteId_fkey" FOREIGN KEY ("carteId") REFERENCES "CarteFidelite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementPoints" ADD CONSTRAINT "MouvementPoints_venteId_fkey" FOREIGN KEY ("venteId") REFERENCES "Vente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecompenseFidelite" ADD CONSTRAINT "RecompenseFidelite_carteId_fkey" FOREIGN KEY ("carteId") REFERENCES "CarteFidelite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EtapeScenario" ADD CONSTRAINT "EtapeScenario_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "ScenarioFidelite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvoiFidelite" ADD CONSTRAINT "EnvoiFidelite_carteId_fkey" FOREIGN KEY ("carteId") REFERENCES "CarteFidelite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppareilWallet" ADD CONSTRAINT "AppareilWallet_carteId_fkey" FOREIGN KEY ("carteId") REFERENCES "CarteFidelite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

