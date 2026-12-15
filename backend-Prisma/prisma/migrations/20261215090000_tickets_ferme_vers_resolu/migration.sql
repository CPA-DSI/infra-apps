-- Un seul statut final pour les tickets : RESOLU. Les tickets FERME y passent et
-- gardent leur fiche de fermeture. La valeur FERME reste dans l'enum (anciennes
-- données) mais l'API ne l'accepte plus.
UPDATE "tickets" SET "statut" = 'RESOLU' WHERE "statut" = 'FERME';
