-- Type et sous-type des tickets (mêmes listes que les interventions, limitées à
-- Dépannage / Installation / Assistance / Autre par l'API). Les tickets existants
-- restent sans type et gardent leur titre.
ALTER TABLE "tickets" ADD COLUMN "type" "InterventionType",
ADD COLUMN "sous_type" VARCHAR(40);
