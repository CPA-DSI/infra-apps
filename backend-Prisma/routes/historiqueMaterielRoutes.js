// routes/historiqueMaterielRoutes.js
import express from 'express';
import prisma from '../prismaClient.js';
import { authenticateToken, ensureActiveUser, requirePermission } from '../middleware/authMiddleware.js';
import { validateIdParam } from '../middleware/validateIdParam.js';
import { canViewAllMateriels, PERMISSIONS } from '../constants/roles.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { nomTechnicien } from '../services/interventionService.js';

const router = express.Router();
router.param('id', validateIdParam);

router.use(authenticateToken, ensureActiveUser, requirePermission(PERMISSIONS.MATERIELS_READ));

// GET /api/historique_materiels - Récupérer tout l'historique des matériels
router.get('/', asyncHandler(async (req, res) => {
    // Sans vue sur tout le parc : uniquement l'historique de ses propres matériels
    const where = canViewAllMateriels(req.user?.role) ? {} : { materiel: { id_n: req.user?.id_n } };

    const historique = await prisma.historiqueMateriel.findMany({
        where,
        include: {
            materiel: {
                select: {
                    id_materiels: true,
                    id_n: true,
                    utilisateur: true,
                    code_pc: true,
                    equipe: true,
                    etat_pc: true,
                    caracteristiques: true,
                    local: {
                        select: {
                            nom_local: true
                        }
                    }
                }
            },
        },
        orderBy: {
            date_modification: 'desc'
        }
    });

    const formattedData = historique.map(item => ({
        id_historique: item.id_historique,
        id_materiels: item.id_materiels,
        champ_modifie: item.champ_modifie,
        ancienne_valeur: item.ancienne_valeur,
        nouvelle_valeur: item.nouvelle_valeur,
        date_modification: item.date_modification,
        nom_utilisateur: item.nom_utilisateur || null,
        materiel: item.materiel,
        utilisateur: item.materiel?.utilisateur || null,
    }));

    res.status(200).json(formattedData);
}));

// GET /api/historique_materiels/materiel/:id_materiels - Récupérer l'historique d'un matériel spécifique
router.get('/materiel/:id_materiels', asyncHandler(async (req, res) => {
    const idMateriels = parseInt(req.params.id_materiels, 10);
    if (isNaN(idMateriels)) {
        return res.status(400).json({ error: 'Identifiant invalide.' });
    }

    const where = { id_materiels: idMateriels };
    if (!canViewAllMateriels(req.user?.role)) {
        where.materiel = { id_n: req.user?.id_n };
    }

    const historique = await prisma.historiqueMateriel.findMany({
        where,
        include: {
            materiel: {
                select: {
                    id_materiels: true,
                    id_n: true,
                    utilisateur: true,
                    code_pc: true,
                    equipe: true,
                    etat_pc: true,
                    caracteristiques: true,
                }
            }
        },
        orderBy: {
            date_modification: 'desc'
        }
    });

    const formattedData = historique.map(item => ({
        id_historique: item.id_historique,
        id_materiels: item.id_materiels,
        champ_modifie: item.champ_modifie,
        ancienne_valeur: item.ancienne_valeur,
        nouvelle_valeur: item.nouvelle_valeur,
        date_modification: item.date_modification,
        nom_utilisateur: item.nom_utilisateur || null,
        utilisateur: item.materiel?.utilisateur || null,
    }));

    res.status(200).json(formattedData);
}));

// GET /api/historique_materiels/:id - Récupérer un historique par ID
router.get('/:id', asyncHandler(async (req, res) => {
    const { id } = req.params;

    const where = { id_historique: parseInt(id, 10) };
    if (!canViewAllMateriels(req.user?.role)) {
        where.materiel = { id_n: req.user?.id_n };
    }

    const historique = await prisma.historiqueMateriel.findFirst({
        where,
        include: {
            materiel: {
                select: {
                    id_materiels: true,
                    id_n: true,
                    utilisateur: true,
                    code_pc: true,
                    equipe: true,
                    etat_pc: true,
                    caracteristiques: true,
                }
            },
        }
    });

    if (!historique) {
        return res.status(404).json({ error: 'Enregistrement non trouvé' });
    }

    res.status(200).json({
        id_historique: historique.id_historique,
        id_materiels: historique.id_materiels,
        champ_modifie: historique.champ_modifie,
        ancienne_valeur: historique.ancienne_valeur,
        nouvelle_valeur: historique.nouvelle_valeur,
        date_modification: historique.date_modification,
        nom_utilisateur: historique.nom_utilisateur || null,
        utilisateur: historique.materiel?.utilisateur || null,
    });
}));

// Membres de l'équipe DSI proposés comme auteur d'une modification (même règle
// que la liste de pages/Materiels/HistoriqueModal.js côté frontend).
const estMembreDSI = (fiche) => fiche.equipe === 'Informatique DSI' || Boolean(fiche.utilisateur?.includes('DSI'));

// POST /api/historique_materiels - Créer un nouvel historique
router.post('/', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    // « Modifié par » (nom_utilisateur) est calculé par le serveur, jamais repris
    // du corps de la requête : le technicien DSI choisi (id_n_auteur), sinon
    // l'utilisateur connecté.
    const { id_materiels, ancienne_valeur, nouvelle_valeur, id_n_auteur } = req.body;

    if (id_materiels === undefined || id_materiels === null || id_materiels === '') {
        return res.status(400).json({ error: 'Veuillez fournir id_materiels' });
    }
    const idMateriels = Number(id_materiels);
    if (!Number.isInteger(idMateriels) || idMateriels <= 0) {
        return res.status(400).json({ error: 'Le champ id_materiels est invalide.' });
    }
    const materiel = await prisma.materiels.findUnique({ where: { id_materiels: idMateriels }, select: { id_materiels: true } });
    if (!materiel) {
        return res.status(404).json({ error: `Matériel avec l'ID ${idMateriels} non trouvé.` });
    }

    let auteurIdN = req.user?.id_n;
    if (id_n_auteur !== undefined && id_n_auteur !== null && id_n_auteur !== '') {
        auteurIdN = Number(id_n_auteur);
        const fiche = Number.isInteger(auteurIdN) && auteurIdN > 0
            ? await prisma.materiels.findUnique({ where: { id_n: auteurIdN }, select: { utilisateur: true, equipe: true } })
            : null;
        if (!fiche || !estMembreDSI(fiche)) {
            return res.status(400).json({ error: "L'auteur choisi n'est pas un membre de l'équipe Informatique DSI." });
        }
    }

    const nouvelHistorique = await prisma.historiqueMateriel.create({
        data: {
            id_materiels: idMateriels,
            ancienne_valeur,
            nouvelle_valeur,
            nom_utilisateur: await nomTechnicien(prisma, auteurIdN),
        }
    });

    res.status(201).json(nouvelHistorique);
}));

export default router;
