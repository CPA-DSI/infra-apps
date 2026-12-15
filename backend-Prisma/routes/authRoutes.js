// routes/authRoutes.js (vérifiez ce fichier)

import express from 'express';
const router = express.Router();

// Importation nommée car le contrôleur utilise "export const login"
import { login, logout, getMe, updatePasswords, forgotPassword, resetPassword, forceChangePassword } from '../controllers/authController.js';
import { authenticateToken, ensureActiveUserMemeSansChangement } from '../middleware/authMiddleware.js'; // <-- Importez votre middleware de sécurité
import { authIpLimiter, credentialLimiter, passwordChangeLimiter } from '../middleware/rateLimiters.js';

// Limites de débit : voir middleware/rateLimiters.js
const anonymousAuthLimiters = [authIpLimiter, credentialLimiter];

router.post('/login', anonymousAuthLimiters, login);

router.get('/me', authenticateToken, ensureActiveUserMemeSansChangement, getMe);

router.post('/logout', logout);

// Routes pour la réinitialisation du mot de passe (pas besoin d'être connecté)
router.post('/forgot-password', anonymousAuthLimiters, forgotPassword);
router.post('/reset-password', anonymousAuthLimiters, resetPassword);

// Nouvelle route : nécessite d'être connecté (token valide)
router.post('/update-passwords', authenticateToken, ensureActiveUserMemeSansChangement, passwordChangeLimiter, updatePasswords);
router.post('/force-change-password', authenticateToken, ensureActiveUserMemeSansChangement, passwordChangeLimiter, forceChangePassword);

export default router;
