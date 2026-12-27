// D:\infra-apps\backend-Prisma\routes\materielRoutes.js

// Remplacez 'const express = require(...)' par 'import express from ...'
import express from 'express'; // Utilisez 'import' au lieu de 'require'
import prisma from '../prismaClient.js';
import { authenticateToken, ensureActiveUser, requireRole } from '../middleware/authMiddleware.js';
import { UserRole } from '../constants/roles.js';
import { sendError } from '../middleware/errorHandler.js';
import { construireEtatParc } from '../services/etatParcService.js';
import { construireDisques } from '../services/disquesService.js';
import { construireEtatPhysique } from '../services/etatPhysiqueService.js';
import { avecFiltre, filtreMateriels, filtreEcrans, filtreUsers, sqlSociete } from '../services/societeService.js';

const router = express.Router();

router.use(authenticateToken, ensureActiveUser, requireRole(UserRole.IT_ADMIN, UserRole.DIRECTION));

// Postes réels (ni supprimés, ni « Sans poste ») de la société choisie dans le sélecteur RFC / CPA
const postesReels = (req) => avecFiltre({ date_suppression: null, est_vide: false }, filtreMateriels(req.societe));

router.get('/', async (req, res) => {
  try {
    
    // --- CORRECTION 1: Utilisation de prisma.materiels au pluriel ---
    // Les postes vides (utilisateur sans PC) ne sont pas des matériels.
    const totalMaterielsCount = await prisma.materiels.count({ where: postesReels(req) });

    // --- CORRECTION 2 & 3: Utilisation de prisma.materiels au pluriel & include correct ---
    const materielsDetails = await prisma.materiels.findMany({ 
      where: postesReels(req),
      orderBy: {
        // Le champ id_n existe dans le schéma, on le garde.
        id_n: 'asc', 
      },
      include: {
        // Le nom de la relation est 'marque' dans le modèle Materiels, c'est correct
        marque: { 
          select: {
            nom_marque: true,
            url: true,
          }
        },
        // Le nom de la relation est 'local' dans le modèle Materiels, c'est correct
        local: true 
      },
    });

    // 3. Formater les données (inchangé)
    const formattedResults = materielsDetails.map(item => ({
      ...item, 
      marque_nom: item.marque?.nom_marque || null,
      marque_url: item.marque?.url || null,
      nombre_total_lignes: totalMaterielsCount, 
      // Mettre les objets de relation à undefined pour qu'ils ne soient pas inclus dans la réponse finale
      marque: undefined,
      local: undefined,
    }));
        
    res.status(200).json(formattedResults);
  } catch (error) {
    sendError(res, error, 'GET /api/materiels', 'Erreur serveur interne lors de la récupération des matériels.');
  }
});

// Nouvelle route : GET /api/materiels/stats-ecrans
// Lit la table ecrans (écrans affectés, en stock ou en réparation ; les écrans
// réformés sont exclus). Une ligne par écran : son modèle dans `ecran`, son
// statut, et pour la liste du Dashboard Écrans son code et le PC qui l'accueille.
router.get('/stats-ecrans', async (req, res) => {
    try {
        const ecrans = await prisma.ecran.findMany({
            where: avecFiltre({
                modele: { not: null },
                statut: { not: 'REFORME' },
            }, filtreEcrans(req.societe)),
            select: {
                id_ecran: true,
                code_ecran: true,
                modele: true,
                statut: true,
                materiel: {
                    select: { code_pc: true, utilisateur: true, equipe: true, local: { select: { nom_local: true } } },
                },
            },
            orderBy: { code_ecran: 'asc' },
        });

        const formattedData = ecrans.map(item => ({
            id_ecran: item.id_ecran,
            code_ecran: item.code_ecran,
            ecran: item.modele,
            statut: item.statut,
            code_pc: item.materiel?.code_pc || null,
            utilisateur: item.materiel?.utilisateur || null,
            equipe: item.materiel?.equipe || null,
            nom_local: item.materiel?.local?.nom_local || null,
            nombre_total_lignes: ecrans.length
        }));

        res.json(formattedData);

    } catch (error) {
        sendError(res, error, 'GET /api/materiels/stats-ecrans', "Erreur serveur interne lors de la récupération des statistiques d'écrans.");
    }
});

// Route GET /api/materiels/etat-parc[?equipe=...]
// État du parc : priorité de renouvellement de chaque PC, déduite de ses
// caractéristiques (processeur, RAM, SSD), de son système, de son état
// physique et de sa batterie. Postes réels uniquement : ni supprimés, ni
// fiches « Sans poste » (est_vide). ?equipe= limite le calcul à une équipe ;
// « equipes » liste toujours toutes les équipes du parc (choix du filtre).
router.get('/etat-parc', async (req, res) => {
    try {
        const postes = await prisma.materiels.findMany({
            where: postesReels(req),
            select: {
                id_materiels: true, id_n: true, utilisateur: true, code_pc: true, equipe: true,
                caracteristiques: true, systeme: true, etat_pc: true, etat_batterie: true,
            },
        });
        const equipes = [...new Set(postes.map(p => p.equipe).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, 'fr'));
        const equipe = typeof req.query.equipe === 'string' ? req.query.equipe : '';
        const retenus = equipe ? postes.filter(p => p.equipe === equipe) : postes;
        res.json({ ...construireEtatParc(retenus), equipes });
    } catch (error) {
        sendError(res, error, 'GET /api/materiels/etat-parc', "Erreur serveur lors du calcul de l'état du parc.");
    }
});

// Route GET /api/materiels/etat-physique[?equipe=...]
// État physique des PC (etat_pc), croisé avec l'équipe, l'âge (date_pc) et la
// batterie. Mêmes postes et même filtre par équipe que /etat-parc.
router.get('/etat-physique', async (req, res) => {
    try {
        const postes = await prisma.materiels.findMany({
            where: postesReels(req),
            select: {
                id_materiels: true, id_n: true, utilisateur: true, code_pc: true, equipe: true,
                etat_pc: true, etat_batterie: true, date_pc: true,
            },
        });
        const equipes = [...new Set(postes.map(p => p.equipe).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, 'fr'));
        const equipe = typeof req.query.equipe === 'string' ? req.query.equipe : '';
        const retenus = equipe ? postes.filter(p => p.equipe === equipe) : postes;
        res.json({ ...construireEtatPhysique(retenus), equipes });
    } catch (error) {
        sendError(res, error, 'GET /api/materiels/etat-physique', "Erreur serveur lors du calcul de l'état physique des PC.");
    }
});

// Route GET /api/materiels/disques
// Disques SSD / HDD des postes réels, lus dans leurs caractéristiques.
router.get('/disques', async (req, res) => {
    try {
        const postes = await prisma.materiels.findMany({
            where: postesReels(req),
            select: { id_materiels: true, id_n: true, utilisateur: true, code_pc: true, equipe: true, caracteristiques: true },
        });
        res.json(construireDisques(postes));
    } catch (error) {
        sendError(res, error, 'GET /api/materiels/disques', 'Erreur serveur lors du calcul des disques SSD / HDD.');
    }
});

// Route GET /api/materiels/count-equipe
router.get('/count-equipe', async (req, res) => {
  try {
    // Utilisation d'une jointure SQL car nom_local est dans la table locaux
    // Les fiches « Sans poste » (est_vide) ne sont pas des postes : exclues.
    const result = await prisma.$queryRaw`
      SELECT m.equipe, l.nom_local, COUNT(*) as nombre_equipe 
      FROM materiels m
      LEFT JOIN locaux l ON m.id_local = l.id_local
      WHERE m.date_suppression IS NULL
        AND m.est_vide = false
        ${sqlSociete(req.societe)}
      GROUP BY m.equipe, l.nom_local
    `;
    
    // Conversion sécurisée des BigInt en String pour éviter l'erreur 500
    const serializedResult = result.map(item => ({
      equipe: item.equipe || 'Non assignée',
      nom_local: item.nom_local || 'Lieu inconnu',
      nombre_equipe: item.nombre_equipe.toString() 
    }));

    res.status(200).json(serializedResult);
  } catch (error) {
    sendError(res, error, 'GET /api/materiels/count-equipe', 'Erreur lors du comptage');
  }
});

// Route GET /api/materiels/equipe-details - Données détaillées par équipe
router.get('/equipe-details', async (req, res) => {
  try {
    // Les fiches « Sans poste » (est_vide) ne sont pas des postes : exclues.
    const result = await prisma.$queryRaw`
      SELECT 
        m.id_materiels,
        m.utilisateur,
        m.equipe,
        m.code_pc,
        m.caracteristiques,
        m.etat_pc,
        m.salle,
        m.etat_batterie,
        m.ecran,
        m.code_ecran,
        m.hdmi,
        m.clavier,
        m.lan,
        m.usb,
        m.date_pc,
        m.commentaire,
        m.est_actif,
        l.nom_local,
        mr.nom_marque
      FROM materiels m
      LEFT JOIN locaux l ON m.id_local = l.id_local
      LEFT JOIN marques mr ON m.id_marque = mr.id_marque
      WHERE m.date_suppression IS NULL
        AND m.est_vide = false
        ${sqlSociete(req.societe)}
      ORDER BY m.equipe, m.utilisateur
    `;
    
    // Conversion sécurisée des BigInt en Number et gestion des dates
    const serializedResult = result.map(item => ({
      id_materiels: Number(item.id_materiels),
      utilisateur: item.utilisateur || 'Non assigné',
      equipe: item.equipe || 'Non assignée',
      code_pc: item.code_pc || '-',
      caracteristiques: item.caracteristiques || '-',
      etat_pc: item.etat_pc || 'Non défini',
      salle: item.salle || '-',
      etat_batterie: item.etat_batterie || '-',
      ecran: item.ecran || '-',
      code_ecran: item.code_ecran || '-',
      hdmi: item.hdmi === true,
      clavier: item.clavier === true,
      lan: item.lan === true,
      usb: item.usb === true,
      date_pc: item.date_pc ? new Date(item.date_pc).toISOString().split('T')[0] : '-',
      commentaire: item.commentaire || '-',
      est_actif: item.est_actif,
      nom_local: item.nom_local || 'Non localisé',
      nom_marque: item.nom_marque || 'Non définie'
    }));

    res.status(200).json(serializedResult);
  } catch (error) {
    sendError(res, error, 'GET /api/materiels/equipe-details', 'Erreur lors de la récupération des détails');
  }
});

// Route GET /api/materiels/count-by-local
router.get('/count-by-local', async (req, res) => {
  try {
    // Requête SQL pour grouper les matériels par local
    // Les fiches « Sans poste » (est_vide) ne sont pas des postes : exclues.
    const result = await prisma.$queryRaw`
      SELECT l.nom_local, COUNT(m.id_materiels) as nombre_materiels
      FROM materiels m
      LEFT JOIN locaux l ON m.id_local = l.id_local
      WHERE m.date_suppression IS NULL
        AND m.est_vide = false
        ${sqlSociete(req.societe)}
      GROUP BY l.nom_local
      ORDER BY nombre_materiels DESC
    `;
    
    // Conversion sécurisée des BigInt en String
    const serializedResult = result.map(item => ({
      nom_local: item.nom_local || 'Non assigné',
      nombre_materiels: Number(item.nombre_materiels)
    }));

    res.status(200).json(serializedResult);
  } catch (error) {
    sendError(res, error, 'GET /api/materiels/count-by-local', 'Erreur lors du comptage par local');
  }
});

router.get('/mail-count', async (req, res) => {
  try {
    const allUsers = await prisma.Users.findMany({
      where: filtreUsers(req.societe) ?? {},
      include: { emails: true }
    });

    const rfcUserIds = new Set();
    const cpaUserIds = new Set();

    for (const user of allUsers) {
      for (const e of user.emails || []) {
        if (e.email.endsWith('@rfc-production.com')) rfcUserIds.add(user.id_user);
        if (e.email.endsWith('@experts-cpa.com')) cpaUserIds.add(user.id_user);
      }
    }

    const countRFC = rfcUserIds.size;
    const countCPA = cpaUserIds.size;

    const totalEmails = countRFC + countCPA;

    res.json({
      countRFC,
      countCPA,
      totalEmails,
      details: [
        { label: 'Mail RFC', count: countRFC },
        { label: 'Mail EXPERTS CPA', count: countCPA }
      ]
    });
  } catch (error) {
    sendError(res, error, 'GET /api/materiels/mail-count');
  }
});





export default router;
