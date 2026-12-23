-- Société (RFC ou CPA) de chaque local : base du sélecteur RFC / CPA.
CREATE TYPE "Societe" AS ENUM ('RFC', 'CPA');

ALTER TABLE "locaux" ADD COLUMN "societe" "Societe";

-- Même règle que l'import des utilisateurs (services/importService.js) :
-- MATURA, MADAFIT et ANTSIRABE sont des sites CPA, les autres locaux sont RFC.
-- Modifiable ensuite depuis la page Produits & Locaux.
UPDATE "locaux"
SET "societe" = CASE
    WHEN upper(trim("nom_local")) IN ('MATURA', 'MADAFIT', 'ANTSIRABE') THEN 'CPA'::"Societe"
    ELSE 'RFC'::"Societe"
END
WHERE "nom_local" IS NOT NULL AND trim("nom_local") <> '';
