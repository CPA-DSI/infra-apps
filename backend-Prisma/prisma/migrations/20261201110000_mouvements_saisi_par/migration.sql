-- Auteur de la saisie des mouvements de stock (utilisateur connecté ou auteur
-- de l'import). Les mouvements existants restent sans auteur : il n'est pas
-- possible de le reconstituer.

-- AlterTable
ALTER TABLE "mouvements" ADD COLUMN "saisi_par" INTEGER,
ADD COLUMN "nom_saisi_par" VARCHAR(255);

-- AddForeignKey
ALTER TABLE "mouvements" ADD CONSTRAINT "mouvements_saisi_par_fkey" FOREIGN KEY ("saisi_par") REFERENCES "users"("id_n") ON DELETE SET NULL ON UPDATE CASCADE;
