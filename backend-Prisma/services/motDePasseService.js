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
