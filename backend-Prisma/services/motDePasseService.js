// services/motDePasseService.js
// Mots de passe de connexion attribués par le serveur. Aucune valeur par défaut
// commune : elle permettrait de se connecter au compte d'un autre avant lui.
// Seul le hachage est enregistré : un mot de passe généré n'est donc lisible
// qu'une fois, dans la réponse de la route qui l'a créé.
import crypto from 'crypto';
import bcrypt from 'bcryptjs';

// Sans caractères ambigus à la lecture (0/O, 1/l/I) : le mot de passe est
// communiqué à l'utilisateur par la DSI.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const LONGUEUR = 14;

/** Mot de passe provisoire aléatoire (à changer à la première connexion). */
export const genererMotDePasse = () =>
    Array.from({ length: LONGUEUR }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

export const hacherMotDePasse = (motDePasse) => bcrypt.hash(motDePasse, 10);

/**
 * Annule les liens « mot de passe oublié » encore valables d'un compte. À appeler
 * dans la transaction de tout changement de mot de passe : un lien déjà envoyé
 * permettrait sinon de le remplacer.
 * @param {object} tx Transaction Prisma
 * @param {number} idUser
 */
export const annulerLiensReinitialisation = async (tx, idUser) => {
    const adresses = await tx.userEmail.findMany({ where: { user_id: idUser }, select: { email: true } });
    await tx.passwordResetToken.updateMany({
        where: { email: { in: adresses.map((a) => a.email) }, usedAt: null },
        data: { usedAt: new Date() },
    });
};

/**
 * Mot de passe d'une adresse ajoutée sans mot de passe à un compte existant :
 * celui de l'adresse principale. Seul un compte sans aucune adresse reçoit un
 * mot de passe aléatoire, à changer à la première connexion.
 * @param {Array<{ password: string, is_primary: boolean }>} emails Adresses actuelles du compte
 * @returns {Promise<{ hash: string, motDePasseGenere: string|null }>}
 */
export const motDePasseNouvelleAdresse = async (emails = []) => {
    const reference = emails.find((e) => e.is_primary) ?? emails[0];
    if (reference) return { hash: reference.password, motDePasseGenere: null };
    const motDePasseGenere = genererMotDePasse();
    return { hash: await hacherMotDePasse(motDePasseGenere), motDePasseGenere };
};
