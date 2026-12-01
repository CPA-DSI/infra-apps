-- La portée « Salle » devient « Localisation » : elle vise le libellé du champ
-- materiels.salle (BNI1, BNI2...), comme EQUIPE vise materiels.equipe, et non
-- plus un local (table locaux). Les interventions existantes ne sont pas
-- touchées (aucune n'avait la portée SALLE).
ALTER TYPE "InterventionPortee" RENAME VALUE 'SALLE' TO 'LOCALISATION';

ALTER TABLE "interventions" ADD COLUMN "localisation" VARCHAR(200);
