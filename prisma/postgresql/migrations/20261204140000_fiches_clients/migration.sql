-- Fiches clients : une fiche par client et par espace, rattachée à ses ventes.
-- AlterTable
ALTER TABLE "Vente" ADD COLUMN     "clientId" TEXT;

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "nomNormalise" TEXT NOT NULL,
    "telephone" TEXT,
    "email" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Client_activiteId_nomNormalise_key" ON "Client"("activiteId", "nomNormalise");

-- CreateIndex
CREATE INDEX "Vente_clientId_idx" ON "Vente"("clientId");

-- AddForeignKey
ALTER TABLE "Vente" ADD CONSTRAINT "Vente_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Reprise de l'existant : une fiche par nom de client distinct (même
-- normalisation que lib/calcul/clients.ts : casse, accents, espaces), hors
-- libellés génériques (« client de passage »…). Le nom retenu est celui de la
-- vente la plus récente.
INSERT INTO "Client" ("id", "activiteId", "nom", "nomNormalise", "createdAt", "updatedAt")
SELECT DISTINCT ON (v."activiteId", n."norm")
  'cli_' || md5(v."activiteId" || '|' || n."norm"), v."activiteId", btrim(regexp_replace(v."client", '\s+', ' ', 'g')), n."norm", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Vente" AS v
CROSS JOIN LATERAL (
  SELECT translate(lower(regexp_replace(btrim(v."client"), '\s+', ' ', 'g')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy') AS "norm"
) AS n
WHERE length(n."norm") >= 2
  AND n."norm" NOT IN ('client de passage', 'client passage', 'passage', 'de passage', 'anonyme', 'inconnu', 'client', 'particulier')
ORDER BY v."activiteId", n."norm", v."saisieLe" DESC
ON CONFLICT ("activiteId", "nomNormalise") DO NOTHING;

UPDATE "Vente" AS v
SET "clientId" = c."id"
FROM "Client" AS c
WHERE v."clientId" IS NULL
  AND c."activiteId" = v."activiteId"
  AND c."nomNormalise" = translate(lower(regexp_replace(btrim(v."client"), '\s+', ' ', 'g')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy');
