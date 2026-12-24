-- La cire se porte sur la peau : « Une cire parfumée », sans « pour parfumer la maison ».
-- Seul le texte d'origine est remplacé ; un texte déjà modifié dans le CRM reste tel quel.
UPDATE "PalierFidelite" SET "libelle" = 'Une cire parfumée' WHERE "icone" = 'CIRE' AND "libelle" = 'Une cire parfumée offerte';
UPDATE "PalierFidelite" SET "description" = NULL WHERE "icone" = 'CIRE' AND "description" = 'Pour parfumer la maison.';
