-- Index des lectures les plus fréquentes (PostgreSQL n'indexe pas les clés
-- étrangères) : lignes d'une vente, ventes d'une référence, derniers
-- mouvements et dernières entrées du journal, lignes d'un lot.
CREATE INDEX IF NOT EXISTS "LigneVente_venteId_idx" ON "LigneVente"("venteId");
CREATE INDEX IF NOT EXISTS "LigneVente_referenceId_idx" ON "LigneVente"("referenceId");
CREATE INDEX IF NOT EXISTS "JournalAudit_createdAt_idx" ON "JournalAudit"("createdAt");
CREATE INDEX IF NOT EXISTS "MouvementStock_createdAt_idx" ON "MouvementStock"("createdAt");
CREATE INDEX IF NOT EXISTS "CorrectionVente_venteId_idx" ON "CorrectionVente"("venteId");
CREATE INDEX IF NOT EXISTS "LigneLot_lotId_idx" ON "LigneLot"("lotId");
