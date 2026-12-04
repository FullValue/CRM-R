-- Toutes les ventes et livraisons de la Parfumerie Mobile se font en
-- Île-de-France : un seul secteur, les autres zones sont désactivées (elles
-- restent sur les ventes passées et peuvent être réactivées depuis « Zones »).
INSERT INTO "Zone" ("id", "activiteId", "libelle", "ville", "lat", "lng", "rayonKm", "livraison", "active")
SELECT 'zone-pm-ile-de-france', 'pm', 'Île-de-France', 'Paris', 48.8566, 2.3522, 80, true, true
WHERE EXISTS (SELECT 1 FROM "Activite" WHERE "id" = 'pm')
  AND NOT EXISTS (SELECT 1 FROM "Zone" WHERE "activiteId" = 'pm' AND "libelle" = 'Île-de-France');

UPDATE "Zone" SET "active" = true, "livraison" = true
WHERE "activiteId" = 'pm' AND "libelle" = 'Île-de-France';

UPDATE "Zone" SET "active" = false, "livraison" = false
WHERE "activiteId" = 'pm' AND "libelle" <> 'Île-de-France';
