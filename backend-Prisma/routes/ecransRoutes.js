// routes/ecransRoutes.js
// Gestion des écrans et de leurs affectations (URL de base : /api/ecrans).
import express from 'express';
import prisma from '../prismaClient.js';
import { authenticateToken, ensureActiveUser, requireRole, requirePermission } from '../middleware/authMiddleware.js';
import { UserRole, PERMISSIONS, canViewAllMateriels } from '../constants/roles.js';
import { STATUTS_ECRAN, affecterEcran, modifierEcran, repondreErreurAffectation } from '../services/affectationService.js';
import { resoudreEcran } from '../services/codeEquipementService.js';
import { validateIdParam } from '../middleware/validateIdParam.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { avecFiltre, filtreEcrans } from '../services/societeService.js';

const router = express.Router();
router.param('id', validateIdParam);

router.use(authenticateToken, ensureActiveUser);

// GET /api/ecrans/fiche/:reference - Fiche ouverte depuis l'étiquette QR (page
// /e/:reference). reference : code écran, ou identifiant de l'écran.
// Placée avant la restriction de rôle : un utilisateur y lit l'écran de son propre
// poste (403 sinon), sans l'historique réservé à la DSI.
const FICHE_DERNIERS = 10;
router.get('/fiche/:reference', requirePermission(PERMISSIONS.MATERIELS_READ), asyncHandler(async (req, res) => {
    const id_ecran = await resoudreEcran(prisma, req.params.reference);
    const gereLeParc = canViewAllMateriels(req.user?.role);

    const ecran = id_ecran && await prisma.ecran.findUnique({
        where: { id_ecran },
        select: {
            id_ecran: true, code_ecran: true, modele: true, date_ecran: true, statut: true, commentaire: gereLeParc,
            materiel: {
                select: {
                    id_materiels: true, code_pc: true, id_n: true, utilisateur: true, equipe: true, salle: true,
                    local: { select: { nom_local: true } },
                },
            },
        },
    });
    if (!ecran) return res.status(404).json({ error: "Cet écran n'existe pas." });
    if (!gereLeParc && (!ecran.materiel || ecran.materiel.id_n !== req.user?.id_n)) {
        return res.status(403).json({ error: "Cet écran n'est pas le vôtre : sa fiche est réservée à la DSI." });
    }

    const affectations = gereLeParc
        ? await prisma.affectationMateriel.findMany({
            where: { id_ecran, type_affectation: 'ECRAN' },
            select: {
                id_affectation: true, nom_utilisateur: true, date_debut: true, date_fin: true, motif: true,
                etat_remise: true, nom_affecte_par: true,
                materiel: { select: { id_materiels: true, code_pc: true, date_suppression: true } },
            },
            orderBy: [{ date_debut: 'desc' }, { id_affectation: 'desc' }],
            take: FICHE_DERNIERS,
        })
        : [];
    res.json({ ...ecran, affectations });
}));

router.use(requireRole(UserRole.IT_ADMIN, UserRole.DIRECTION));

// GET /api/ecrans?statut=EN_STOCK
router.get('/', asyncHandler(async (req, res) => {
    const { statut } = req.query;
    if (statut && !STATUTS_ECRAN.includes(statut)) {
        return res.status(400).json({ error: `Statut invalide : ${statut}.` });
    }

    const ecrans = await prisma.ecran.findMany({
        where: avecFiltre(statut ? { statut } : {}, filtreEcrans(req.societe)),
        include: {
            materiel: { select: { id_materiels: true, id_n: true, utilisateur: true, equipe: true, code_pc: true } },
        },
        orderBy: { code_ecran: 'asc' },
    });
    res.json(ecrans);
}));

// POST /api/ecrans - Nouvel écran, créé en stock.
router.post('/', asyncHandler(async (req, res) => {
    const code_ecran = req.body.code_ecran?.trim();
    if (!code_ecran) {
        return res.status(400).json({ error: 'Le code écran est requis.' });
    }

    try {
        const ecran = await prisma.ecran.create({
            data: {
                code_ecran,
                modele: req.body.modele?.trim() || null,
                date_ecran: req.body.date_ecran ? new Date(req.body.date_ecran) : null,
                commentaire: req.body.commentaire || null,
                statut: 'EN_STOCK',
            },
        });
        res.status(201).json(ecran);
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(400).json({ error: `Le code écran ${code_ecran} existe déjà.` });
        }
        throw error;
    }
}));

// PUT /api/ecrans/:id - Corrige la fiche : { code_ecran?, modele?, date_ecran?, commentaire? }.
// Le statut et le poste ne se changent que par POST /:id/affecter, qui trace l'affectation.
const LONGUEUR_MAX = 200;
router.put('/:id', asyncHandler(async (req, res) => {
    const data = {};
    for (const champ of ['code_ecran', 'modele', 'commentaire']) {
        if (req.body[champ] !== undefined) data[champ] = String(req.body[champ] ?? '').trim() || null;
    }
    if (data.code_ecran === null) {
        return res.status(400).json({ error: 'Le code écran est requis.' });
    }
    if (data.code_ecran?.length > LONGUEUR_MAX || data.modele?.length > LONGUEUR_MAX) {
        return res.status(400).json({ error: `Le code et le modèle ne doivent pas dépasser ${LONGUEUR_MAX} caractères.` });
    }
    if (req.body.date_ecran !== undefined) {
        data.date_ecran = req.body.date_ecran ? new Date(req.body.date_ecran) : null;
        if (data.date_ecran && Number.isNaN(data.date_ecran.getTime())) {
            return res.status(400).json({ error: 'Date invalide (date_ecran).' });
        }
    }

    try {
        const ecran = await prisma.$transaction((tx) => modifierEcran(tx, parseInt(req.params.id, 10), data, req.user?.id_n));
        res.json(ecran);
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(409).json({ error: `Le code écran ${data.code_ecran} est déjà utilisé.` });
        }
        repondreErreurAffectation(res, error);
    }
}));

// POST /api/ecrans/:id/affecter
// Body : { id_materiels (null = hors poste), statut? (si hors poste),
//          mode_conflit? ('refuser' | 'echanger' | 'stock'),
//          statut_ancien_ecran? (mode 'stock' : EN_STOCK | EN_REPARATION | REFORME), motif?, etat_remise?, commentaire? }
router.post('/:id/affecter', asyncHandler(async (req, res) => {
    const id_ecran = parseInt(req.params.id, 10);
    if (isNaN(id_ecran)) {
        return res.status(400).json({ error: "L'identifiant fourni n'est pas valide." });
    }

    const { id_materiels, statut, mode_conflit, statut_ancien_ecran, motif, etat_remise, commentaire } = req.body;
    const cibleId = id_materiels === null || id_materiels === undefined || id_materiels === '' ? null : parseInt(id_materiels, 10);
    if (Number.isNaN(cibleId)) {
        return res.status(400).json({ error: 'Poste cible invalide.' });
    }

    try {
        const ecran = await prisma.$transaction((tx) => affecterEcran(tx, {
            id_ecran, id_materiels: cibleId, statut, mode_conflit, statut_ancien_ecran: statut_ancien_ecran || undefined, motif, etat_remise, commentaire,
        }, req.user?.id_n));
        res.json({ message: 'Écran déplacé avec succès.', ecran });
    } catch (error) {
        repondreErreurAffectation(res, error);
    }
}));

// GET /api/ecrans/:id/affectations - Historique complet de l'écran.
router.get('/:id/affectations', asyncHandler(async (req, res) => {
    const id_ecran = parseInt(req.params.id, 10);
    if (isNaN(id_ecran)) {
        return res.status(400).json({ error: "L'identifiant fourni n'est pas valide." });
    }

    const affectations = await prisma.affectationMateriel.findMany({
        where: { id_ecran },
        include: { materiel: { select: { code_pc: true } } },
        orderBy: [{ date_debut: 'desc' }, { id_affectation: 'desc' }],
    });
    res.json(affectations);
}));

export default router;
