-- Les mots de passe des PC sont désormais chiffrés (AES-256-GCM) : la valeur
-- chiffrée est plus longue que le mot de passe et dépasserait VARCHAR(200).
-- Les valeurs en clair déjà enregistrées sont chiffrées au démarrage du serveur.
ALTER TABLE "materiels" ALTER COLUMN "mdp_pc" TYPE TEXT;
ALTER TABLE "materiels" ALTER COLUMN "mdp_admin" TYPE TEXT;
