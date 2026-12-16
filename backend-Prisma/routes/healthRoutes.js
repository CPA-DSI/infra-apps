// routes/healthRoutes.js
// GET /api/health : contrôle de santé, sans authentification, pour la mise à jour
// et pour une surveillance depuis une autre machine. Interroge réellement
// PostgreSQL : 200 si la base répond, 503 sinon. Ne renvoie aucun détail technique.
import express from 'express';
import prisma from '../prismaClient.js';

const router = express.Router();
const DELAI_MAX_MS = 3000;

router.get('/', async (req, res) => {
    let minuterie;
    const tropLong = new Promise((_, reject) => {
        minuterie = setTimeout(() => reject(new Error(`pas de réponse en ${DELAI_MAX_MS} ms`)), DELAI_MAX_MS);
    });
    res.set('Cache-Control', 'no-store');
    try {
        await Promise.race([prisma.$queryRaw`SELECT 1`, tropLong]);
        res.json({ status: 'ok', base: 'ok' });
    } catch (error) {
        console.error('❌ Contrôle de santé : base injoignable :', error.message);
        res.status(503).json({ status: 'erreur', base: 'injoignable' });
    } finally {
        clearTimeout(minuterie);
    }
});

export default router;
