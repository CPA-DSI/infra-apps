-- Système installé sur le PC (Windows 10, Windows 11, Autre). NULL = non
-- renseigné. Le remplissage des fiches existantes, déduit du processeur, se
-- fait avec : npm run systeme:remplir
ALTER TABLE "materiels" ADD COLUMN "systeme" VARCHAR(50);
