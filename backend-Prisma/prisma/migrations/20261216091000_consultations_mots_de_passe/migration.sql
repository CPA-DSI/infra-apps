-- Journal des consultations de mots de passe (boîtes mail, PC) : qui, quand, lequel.
-- La cible est enregistrée en texte : la ligne reste lisible si la fiche est supprimée.
CREATE TABLE "consultations_mots_de_passe" (
    "id" SERIAL NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "cible" VARCHAR(500) NOT NULL,
    "id_cible" INTEGER NOT NULL,
    "id_n_auteur" INTEGER,
    "nom_auteur" VARCHAR(300) NOT NULL,
    "date_consultation" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consultations_mots_de_passe_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "consultations_mots_de_passe_date_consultation_idx" ON "consultations_mots_de_passe"("date_consultation");

ALTER TABLE "consultations_mots_de_passe" ADD CONSTRAINT "consultations_mots_de_passe_id_n_auteur_fkey"
    FOREIGN KEY ("id_n_auteur") REFERENCES "users"("id_n") ON DELETE SET NULL ON UPDATE CASCADE;
