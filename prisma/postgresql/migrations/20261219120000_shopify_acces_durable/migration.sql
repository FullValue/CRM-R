-- Boutique : identifiants client (flux client_credentials) et échéance du jeton.
-- AlterTable
ALTER TABLE "Boutique" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "jetonExpireLe" TIMESTAMP(3),
ADD COLUMN     "secretChiffre" TEXT;
