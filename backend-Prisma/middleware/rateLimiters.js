// Limiteurs de débit de l'API (express-rate-limit, compteurs en mémoire).
//
// Les utilisateurs d'un même site partagent souvent une seule adresse IP
// publique : un compteur par IP seul bloquerait tout le bureau après quelques
// erreurs de saisie. On compte donc :
//   - avant connexion : par IP + adresse e-mail visée (freine le brute-force
//     d'un compte), plus un plafond large par IP (freine le test en masse
//     de comptes) ;
//   - après connexion : par utilisateur.
// Pour que l'IP soit la vraie adresse du client derrière un proxy, voir
// TRUST_PROXY (config/trustProxy.js).
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const tooMany = (message) => ({ error: message });

const commonOptions = {
    windowMs: FIFTEEN_MINUTES,
    standardHeaders: true,
    legacyHeaders: false,
};

const clientIp = (req) => ipKeyGenerator(req.ip ?? '');

// Identifiant visé par une tentative anonyme : e-mail (connexion, mot de passe
// oublié) ou jeton de réinitialisation.
const credentialOf = (req) => {
    const { email, token } = req.body ?? {};
    if (typeof email === 'string' && email.trim()) return `email:${email.trim().toLowerCase()}`;
    if (typeof token === 'string' && token.trim()) return `token:${token.trim()}`;
    return 'none';
};

// Utilisateur connecté (à placer après authenticateToken), IP à défaut.
const userKey = (req) => (req.user?.userId ? `user:${req.user.userId}` : `ip:${clientIp(req)}`);

/** Tentatives sur un même compte depuis une même IP : connexion, mot de passe oublié, réinitialisation. */
export const credentialLimiter = rateLimit({
    ...commonOptions,
    limit: 10,
    keyGenerator: (req) => `${clientIp(req)}|${credentialOf(req)}`,
    message: tooMany('Trop de tentatives. Veuillez réessayer dans quelques minutes.'),
});

/** Plafond global par IP sur les routes d'authentification anonymes. */
export const authIpLimiter = rateLimit({
    ...commonOptions,
    limit: 100,
    keyGenerator: (req) => clientIp(req),
    message: tooMany('Trop de tentatives depuis cette adresse. Veuillez réessayer dans quelques minutes.'),
});

/** Changement de mot de passe d'un utilisateur connecté (l'ancien mot de passe est vérifié). */
export const passwordChangeLimiter = rateLimit({
    ...commonOptions,
    limit: 10,
    keyGenerator: userKey,
    message: tooMany('Trop de tentatives de changement de mot de passe. Veuillez réessayer dans quelques minutes.'),
});

/** Imports de fichiers (matériels, mouvements, utilisateurs, interventions). */
export const importLimiter = rateLimit({
    ...commonOptions,
    limit: 30,
    keyGenerator: userKey,
    message: tooMany('Trop d\'imports en peu de temps. Veuillez réessayer dans quelques minutes.'),
});

/** Envois d'e-mails déclenchés à la main (rapports, e-mails de test). */
export const emailSendLimiter = rateLimit({
    ...commonOptions,
    limit: 10,
    keyGenerator: userKey,
    message: tooMany('Trop d\'envois d\'e-mails en peu de temps. Veuillez réessayer dans quelques minutes.'),
});
