-- Amari est une marque, comme Maison Maya : on retire « Atelier » de son nom.
UPDATE "Activite" SET "nom" = 'Amari' WHERE "id" = 'amari' AND "nom" = 'Atelier Amari';
UPDATE "Boutique" SET "nom" = 'Boutique Amari' WHERE "activiteId" = 'amari' AND "nom" = 'Boutique Atelier Amari';
UPDATE "Reference" SET "marque" = 'Amari' WHERE "marque" = 'Atelier Amari';
UPDATE "Lot" SET "fournisseur" = 'Amari (fabrication maison)' WHERE "fournisseur" = 'Atelier Amari (fabrication maison)';
