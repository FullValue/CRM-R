-- Les décantes portent désormais leur part du coût du testeur (au prorata des
-- ml prélevés). Recalcul des décantes enregistrées avec un coût nul.
UPDATE "LigneVente" AS l
SET "coutUnitaireCents" = ROUND(t."coutCents"::numeric * l."decanteMl" / f."contenanceMl")::integer
FROM "Testeur" AS t
JOIN "Format" AS f ON f."id" = t."formatId"
WHERE l."testeurId" = t."id"
  AND l."typeVente" = 'DECANTE'
  AND l."decanteMl" IS NOT NULL
  AND f."contenanceMl" > 0;

-- Coût des ventes concernées : somme des lignes, quand toutes ont un coût et
-- qu'aucun prix de touche de commande ne prime.
UPDATE "Vente" AS v
SET "coutCents" = s."total", "coutSource" = 'LIGNES'
FROM (
  SELECT "venteId", SUM("quantite" * "coutUnitaireCents")::integer AS "total"
  FROM "LigneVente"
  GROUP BY "venteId"
  HAVING COUNT(*) = COUNT("coutUnitaireCents")
) AS s
WHERE s."venteId" = v."id"
  AND v."coutCommandeCents" IS NULL
  AND EXISTS (SELECT 1 FROM "LigneVente" AS d WHERE d."venteId" = v."id" AND d."typeVente" = 'DECANTE');
