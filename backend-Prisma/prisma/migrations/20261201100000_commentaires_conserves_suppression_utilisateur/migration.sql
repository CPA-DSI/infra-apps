-- Commentaires conservés quand leur auteur est supprimé : id_n_auteur devient
-- facultatif (remis à NULL), le nom est recopié dans nom_auteur.

-- AlterTable
ALTER TABLE "historique_commentaires" ADD COLUMN "nom_auteur" VARCHAR(255);
ALTER TABLE "historique_commentaires" ALTER COLUMN "id_n_auteur" DROP NOT NULL;

-- Reprise des commentaires existants (même règle que nomAuteurCommentaire :
-- nom de la fiche matériel de l'auteur, sinon « N°matricule »)
UPDATE "historique_commentaires" c
SET "nom_auteur" = COALESCE(
    (SELECT m."utilisateur" FROM "materiels" m WHERE m."id_n" = c."id_n_auteur" AND m."utilisateur" IS NOT NULL AND m."utilisateur" <> '' LIMIT 1),
    'N°' || c."id_n_auteur"
)
WHERE c."id_n_auteur" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "historique_commentaires" DROP CONSTRAINT "historique_commentaires_id_n_auteur_fkey";

-- AddForeignKey
ALTER TABLE "historique_commentaires" ADD CONSTRAINT "historique_commentaires_id_n_auteur_fkey" FOREIGN KEY ("id_n_auteur") REFERENCES "users"("id_n") ON DELETE SET NULL ON UPDATE CASCADE;
