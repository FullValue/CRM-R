-- Codes PIN initiaux des quatre parties (direction, Parfumerie Mobile,
-- Maison Maya, Atelier Amari), demandés par la direction. Empreintes scrypt,
-- jamais le code en clair. Insérés seulement s il n y a pas déjà de code :
-- un code changé depuis Administration › Réglages n est jamais écrasé.
INSERT INTO "Reglage" ("cle", "valeur") VALUES
  ('pin.direction', 'scrypt$NOVzlJZaAfN1UPGt1xww7g==$ykhVmMXFRdrunRWT3qj+KwpB7K0V4ENvaTNuPe5ZrojOxzq5DsWe+ZIpvIMpOk3eIfVC/d1Cy7HJrCi5H7sXnA=='),
  ('pin.pm', 'scrypt$QAAAHWBsr/23gL3MXP6Fag==$0jnWkY18yv7lTSAUYxshRo1HGsWYYYhUO83gmbqtDx6CxJgxQSQHLt//F1eyRjWYKP2nyIuPB8xj3EMGEYADyA=='),
  ('pin.maya', 'scrypt$vw5SN1wBmWNhD7rgMgC52g==$eARaPBfSHzgx3wKQLw8MzL8dgf5I6JfB74srVtt7K7E0f5fmJN1m+MFNIbBBkF/4xTXAtKJc80e2q5ryiPgjlg=='),
  ('pin.amari', 'scrypt$F0Th9qDRulyvrA8CyjXUhg==$HXXWsSUQeqrOuMMVS9nGGS144jIRrTbHqEjR8LfU5Q00Hh4INTfqdgiIovgdFWa0vGGLlk0rS05d06/jm6b22g==')
ON CONFLICT ("cle") DO NOTHING;
