-- Les mots de passe de connexion ne sont plus consultables : seul leur hachage
-- (colonne password) est conservé. Suppression IRRÉVERSIBLE de la copie déchiffrable :
-- un mot de passe oublié se réinitialise depuis la page Utilisateurs.
ALTER TABLE "user_emails" DROP COLUMN "password_enc";
