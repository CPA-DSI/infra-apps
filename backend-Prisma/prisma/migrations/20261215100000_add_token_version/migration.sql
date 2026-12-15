-- Version des sessions d'un utilisateur, recopiée dans le jeton de connexion.
-- Augmentée à chaque changement de mot de passe : les jetons déjà émis sont refusés.
-- Un jeton émis avant cette colonne compte pour la version 0 : personne n'est
-- déconnecté par la mise à jour.
ALTER TABLE "users" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 0;
