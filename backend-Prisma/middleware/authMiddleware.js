import jwt from 'jsonwebtoken';
import prisma from '../prismaClient.js';
import { hasPermission } from '../constants/roles.js';
import { TOKEN_EXPIRES_IN, TOKEN_MAX_AGE_MS } from '../config/authToken.js';

const ensureJwtSecret = () => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    console.error('JWT_SECRET is not configured or too weak.');
    return false;
  }
  return true;
};

// Options communes du cookie de session (connexion, session glissante, déconnexion).
// Front et API étant sur des domaines différents, SameSite=None est nécessaire en
// production ; la protection CSRF est assurée par middleware/csrfMiddleware.js.
export const getAuthCookieOptions = ({ withMaxAge = true } = {}) => {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    ...(withMaxAge ? { maxAge: TOKEN_MAX_AGE_MS } : {}),
  };
};

// Réémet le cookie de session de la requête avec une nouvelle version, après un
// changement de mot de passe par l'utilisateur lui-même : sa session continue,
// toutes les autres sont révoquées. Remplace le cookie posé par ensureActiveUser.
export const renouvelerSession = (req, res, { token_version, ...modifications }) => {
  const token = jwt.sign(
    { ...req.tokenPayload, role: req.user.role, ...modifications, token_version },
    process.env.JWT_SECRET,
    { expiresIn: TOKEN_EXPIRES_IN },
  );
  res.removeHeader('Set-Cookie');
  res.cookie('token', token, getAuthCookieOptions());
};

export const authenticateToken = (req, res, next) => {
  const token = req.cookies?.token;

  if (!token) {
    return res.status(401).json({ error: 'Accès refusé. Token manquant.' });
  }

  if (!ensureJwtSecret()) {
    return res.status(500).json({ error: 'Erreur de configuration serveur.' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(403).json({ error: 'Token expiré.' });
      }
      return res.status(403).json({ error: 'Token invalide.' });
    }

    req.user = {
      userId: decoded.userId,
      id_n: decoded.id_n,
      email_1: decoded.email_1,
      email_2: decoded.email_2,
      role: decoded.role,
      must_change_password: decoded.must_change_password,
    };

    // Payload conservé pour la session glissante : le cookie est réémis par
    // ensureActiveUser, après relecture du rôle en base (un changement de rôle
    // ou une rétrogradation s'applique ainsi dès la requête suivante).
    const { iat, exp, ...payload } = decoded;
    req.tokenPayload = payload;

    next();
  });
};

// Vérifie le compte en base et prolonge la session. Tant qu'un changement de mot
// de passe est imposé (première connexion), seules les routes qui l'autorisent
// explicitement répondent.
const verifierCompte = ({ autoriserChangementImpose }) => async (req, res, next) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({ error: 'Utilisateur non authentifié.' });
    }

    const user = await prisma.users.findUnique({
      where: { id_user: userId },
      select: { is_active: true, role: true, token_version: true, must_change_password: true },
    });

    if (!user || !user.is_active) {
      res.clearCookie('token', getAuthCookieOptions({ withMaxAge: false }));
      return res.status(403).json({ error: 'Demandez à l\'administrateur d\'activer votre compte' });
    }

    // Session révoquée par un changement de mot de passe. Le message est celui
    // d'un jeton invalide : le frontend renvoie alors vers la connexion.
    if ((req.tokenPayload?.token_version ?? 0) !== user.token_version) {
      return res.status(403).json({ error: 'Token invalide.' });
    }

    // Lu en base, pas dans le jeton. Le message ne doit pas ressembler à une fin
    // de session (services/api/client.js côté frontend).
    if (user.must_change_password && !autoriserChangementImpose) {
      return res.status(403).json({
        error: 'Vous devez changer votre mot de passe avant de continuer.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
    }

    // Le rôle fait foi en base, pas dans le token
    req.user.role = user.role;

    // Session glissante : chaque requête authentifiée prolonge la session
    // de TOKEN_EXPIRES_IN, pour ne déconnecter que les utilisateurs
    // réellement inactifs. Le cookie réémis porte le rôle lu en base.
    if (req.tokenPayload) {
      const refreshedToken = jwt.sign(
        { ...req.tokenPayload, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: TOKEN_EXPIRES_IN },
      );
      res.cookie('token', refreshedToken, getAuthCookieOptions());
    }

    next();
  } catch (error) {
    console.error('Erreur ensureActiveUser:', error);
    return res.status(500).json({ error: 'Une erreur est survenue côté serveur.' });
  }
};

export const ensureActiveUser = verifierCompte({ autoriserChangementImpose: false });

// Réservé aux routes nécessaires au changement imposé : profil et mot de passe.
export const ensureActiveUserMemeSansChangement = verifierCompte({ autoriserChangementImpose: true });

export const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.user?.role) {
      return res.status(401).json({ error: 'Utilisateur non authentifié.' });
    }

    if (!hasPermission(req.user.role, permission)) {
      return res.status(403).json({ error: 'Accès interdit : permission insuffisante.' });
    }

    next();
  };
};

export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user?.role || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès interdit : rôle insuffisant.' });
    }
    next();
  };
};
