-- Portée des interventions : POSTE (un matériel, comportement historique),
-- SALLE (id_local), EQUIPE (libellé de materiels.equipe) ou GLOBALE (tout le
-- parc). Une intervention collective reste une seule ligne ; ses PC concernés
-- sont relevés à l'enregistrement dans intervention_materiels.
-- Reprise des données : les interventions existantes passent en POSTE (valeur
-- par défaut), ce qui garde leur sens actuel ; aucune autre donnée n'est modifiée.

-- CreateEnum
CREATE TYPE "InterventionPortee" AS ENUM ('POSTE', 'SALLE', 'EQUIPE', 'GLOBALE');

-- AlterTable
ALTER TABLE "interventions" ADD COLUMN     "equipe" VARCHAR(200),
ADD COLUMN     "portee" "InterventionPortee" NOT NULL DEFAULT 'POSTE';

-- CreateTable
CREATE TABLE "intervention_materiels" (
    "id_intervention" INTEGER NOT NULL,
    "id_materiels" INTEGER NOT NULL,

    CONSTRAINT "intervention_materiels_pkey" PRIMARY KEY ("id_intervention","id_materiels")
);

-- CreateIndex
CREATE INDEX "intervention_materiels_id_materiels_idx" ON "intervention_materiels"("id_materiels");

-- AddForeignKey
ALTER TABLE "intervention_materiels" ADD CONSTRAINT "intervention_materiels_id_intervention_fkey" FOREIGN KEY ("id_intervention") REFERENCES "interventions"("id_intervention") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intervention_materiels" ADD CONSTRAINT "intervention_materiels_id_materiels_fkey" FOREIGN KEY ("id_materiels") REFERENCES "materiels"("id_materiels") ON DELETE CASCADE ON UPDATE CASCADE;
