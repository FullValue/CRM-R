-- CreateTable
CREATE TABLE "CleAgent" (
    "id" TEXT NOT NULL,
    "titulaireId" TEXT NOT NULL,
    "compteId" TEXT NOT NULL,
    "jetonHash" TEXT NOT NULL,
    "apercu" TEXT NOT NULL,
    "campagnes" BOOLEAN NOT NULL DEFAULT false,
    "creePar" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "utiliseeLe" TIMESTAMP(3),
    "revoqueeLe" TIMESTAMP(3),
    "revoqueePar" TEXT,

    CONSTRAINT "CleAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionAgent" (
    "id" TEXT NOT NULL,
    "cleId" TEXT NOT NULL,
    "outil" TEXT NOT NULL,
    "args" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "recap" TEXT NOT NULL,
    "alertes" TEXT,
    "demande" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "statut" TEXT NOT NULL,
    "resultat" TEXT,
    "erreur" TEXT,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "traiteeLe" TIMESTAMP(3),

    CONSTRAINT "ActionAgent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CleAgent_jetonHash_key" ON "CleAgent"("jetonHash");

-- CreateIndex
CREATE INDEX "CleAgent_titulaireId_idx" ON "CleAgent"("titulaireId");

-- CreateIndex
CREATE INDEX "ActionAgent_cleId_createdAt_idx" ON "ActionAgent"("cleId", "createdAt");

-- CreateIndex
CREATE INDEX "ActionAgent_createdAt_idx" ON "ActionAgent"("createdAt");

-- AddForeignKey
ALTER TABLE "CleAgent" ADD CONSTRAINT "CleAgent_titulaireId_fkey" FOREIGN KEY ("titulaireId") REFERENCES "Utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleAgent" ADD CONSTRAINT "CleAgent_compteId_fkey" FOREIGN KEY ("compteId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionAgent" ADD CONSTRAINT "ActionAgent_cleId_fkey" FOREIGN KEY ("cleId") REFERENCES "CleAgent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

