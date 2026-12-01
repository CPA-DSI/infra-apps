-- Fiche de fermeture conservée quand l'utilisateur qui l'a signée est supprimé :
-- ferme_par devient facultatif (remis à NULL), le nom est recopié dans nom_ferme_par.

-- AlterTable
ALTER TABLE "tickets_fermeture" ADD COLUMN "nom_ferme_par" VARCHAR(255);
ALTER TABLE "tickets_fermeture" ALTER COLUMN "ferme_par" DROP NOT NULL;

-- Reprise des fiches existantes (même format que nomTechnicien :
-- « matricule - nom » si la fiche matériel est connue, sinon « N°matricule »)
UPDATE "tickets_fermeture" f
SET "nom_ferme_par" = COALESCE(
    (SELECT f."ferme_par" || ' - ' || m."utilisateur" FROM "materiels" m WHERE m."id_n" = f."ferme_par" AND m."utilisateur" IS NOT NULL AND m."utilisateur" <> '' LIMIT 1),
    'N°' || f."ferme_par"
)
WHERE f."ferme_par" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "tickets_fermeture" DROP CONSTRAINT "tickets_fermeture_ferme_par_fkey";

-- AddForeignKey
ALTER TABLE "tickets_fermeture" ADD CONSTRAINT "tickets_fermeture_ferme_par_fkey" FOREIGN KEY ("ferme_par") REFERENCES "users"("id_n") ON DELETE SET NULL ON UPDATE CASCADE;
