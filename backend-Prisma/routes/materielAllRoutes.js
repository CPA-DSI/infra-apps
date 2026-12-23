// src/routes/materielAllRoutes.js 
import express from 'express'; // Utilisez 'import' au lieu de 'require'
//const { prisma } = require('../server.js'); // Le chemin relatif vers server.js
import prisma from '../prismaClient.js';

import { authenticateToken, ensureActiveUser, requireRole, requirePermission } from '../middleware/authMiddleware.js';
import { UserRole, PERMISSIONS, canViewAllMateriels, hasPermission, omitMotsDePassePC } from '../constants/roles.js';
import { encryptSecret } from '../services/passMailCrypto.js';
import { genererMotDePasse, hacherMotDePasse } from '../services/motDePasseService.js';
import { consulterMotDePasse, TYPE_SECRET } from '../services/secretsService.js';
import {
    affecterPC,
    ETATS_STATUT_RETIRES,
    LIBELLE_STOCK,
    ouvrirAffectationInitiale,
    rattacherEcranParCode,
    restaurerPC,
    retirerPoste,
    repondreErreurAffectation,
    tracerCorrectionNom,
} from '../services/affectationService.js';
import { validateIdParam } from '../middleware/validateIdParam.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { avecFiltre, filtreMateriels } from '../services/societeService.js';
import { sendError } from '../middleware/errorHandler.js';
import { SYSTEMES } from '../services/etatParcService.js';
import { formatTicket } from '../services/ticketService.js';
import { attribuerCodesPc, codePcDejaPris, proposerCodesPc, resoudrePoste } from '../services/codeEquipementService.js';
import { raisonCompteProtege, SuppressionCompteError, supprimerCompte } from '../services/suppressionCompteService.js';


const router = express.Router();

// Champs date d'une fiche matériel : chaîne vide / null => null ; une valeur
// non reconnue est signalée (400) au lieu d'aboutir à une erreur Prisma (500).
const CHAMPS_DATE = ['date_pc', 'date_ecran', 'date_modification'];
const lireDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
};
const champsDateInvalides = (rawData) =>
    CHAMPS_DATE.filter((champ) => rawData[champ] !== undefined && lireDate(rawData[champ]) === undefined);
const erreurDatesInvalides = (champs) => ({ error: `Date invalide (${champs.join(', ')}).` });
// Système installé : une des valeurs de SYSTEMES, ou vide (non renseigné).
const systemeInvalide = (rawData) =>
    ![undefined, null, ''].includes(rawData.systeme) && !SYSTEMES.includes(rawData.systeme);
const erreurSysteme = () => ({ error: `Système invalide. Valeurs possibles : ${SYSTEMES.join(', ')}.` });

// Mots de passe du PC : chiffrés en base et absents des réponses, qui indiquent
// seulement s'ils existent. Ils se lisent un par un (POST /:id/mot-de-passe).
const TYPE_PAR_CHAMP_MDP = { mdp_pc: TYPE_SECRET.PC_LOCAL, mdp_admin: TYPE_SECRET.PC_ADMIN };
const CHAMPS_MDP = Object.keys(TYPE_PAR_CHAMP_MDP);
const signalerMotsDePassePC = ({ mdp_pc, mdp_admin, ...materiel }, role) => (canViewAllMateriels(role)
    ? { ...materiel, a_mdp_pc: Boolean(mdp_pc), a_mdp_admin: Boolean(mdp_admin) }
    : materiel);
// Saisie : absent ou vide = inchangé (le formulaire ne connaît pas l'actuel), null = supprimé.
const lireMotDePassePC = (value) => {
    if (value === '' || value === undefined) return undefined;
    return value === null ? null : encryptSecret(String(value));
};
router.param('id', validateIdParam);

router.use(authenticateToken, ensureActiveUser);

// Restreint une requête aux matériels de l'utilisateur connecté s'il n'a pas
// la vue sur tout le parc. Retourne null si l'utilisateur est introuvable.
const scopeMaterielsUtilisateur = async (req, where) => {
    if (canViewAllMateriels(req.user?.role)) return where;

    const currentUser = await prisma.users.findUnique({
        where: { id_user: req.user?.userId },
        select: { id_n: true },
    });
    return currentUser ? { ...where, id_n: currentUser.id_n } : null;
};

// ===============================================
// ROUTES CRUD POUR LE MODÈLE MATERIEL
// (Ces routes sont relatives et fonctionneront sous /api/materiels_all)
// ===============================================

// 1. GET all materiels (URL complète: /api/materiels_all/)
router.get('/', requirePermission(PERMISSIONS.MATERIELS_READ), asyncHandler(async (req, res) => {
    // Les postes supprimés (suppression logique) ne sont plus listés.
    const where = await scopeMaterielsUtilisateur(req, { date_suppression: null });
    if (!where) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
    }

    // 1. On récupère les données avec les relations incluses
    const materielsAvecRelations = await prisma.Materiels.findMany({
        where: avecFiltre(where, filtreMateriels(req.societe)),
        // Lus pour indiquer s'ils existent (signalerMotsDePassePC), jamais renvoyés
        omit: omitMotsDePassePC(req.user?.role),
        include: {
            local: true,  
            marque: true, 
            ecran_actuel: { select: { id_ecran: true, statut: true } },
            _count: {
                select: {
                    documents_lies: true,
                },
            },
        },
        orderBy: {
            // Les postes en stock (id_n null) en tête, sinon PostgreSQL les relègue en dernière page
            id_n: { sort: 'asc', nulls: 'first' }
        }
    });

    // 2. On reformate le tableau de résultats pour "aplatir" les données
    const materielsReformates = materielsAvecRelations.map(materiel => {
        return {
            ...signalerMotsDePassePC(materiel, req.user?.role),
            // Utilisation d'un fallback 'Non assigné' si la relation est nulle
            nom_local: materiel.local ? materiel.local.nom_local : 'Non assigné',
            nom_marque: materiel.marque ? materiel.marque.nom_marque : 'Non assigné',
            url: materiel.marque ? materiel.marque.url : 'Non assigné',
            documents_count: materiel._count?.documents_lies || 0,
            id_ecran: materiel.ecran_actuel?.id_ecran || null,
            // On supprime les objets internes pour nettoyer la réponse finale
            local: undefined, 
            marque: undefined,
            _count: undefined,
            documents_lies: undefined,
            ecran_actuel: undefined,
        };
    });
    
    // 3. On renvoie le nouveau tableau reformaté
    res.json(materielsReformates);
}));


// 1bis. GET technicians (équipe Informatique DSI) pour l'assignation de tickets
// Accessible à tout utilisateur actif authentifié (liste minimale, sans données d'équipement sensibles)
router.get('/technicians', asyncHandler(async (req, res) => {
    const technicians = await prisma.Materiels.findMany({
        where: { equipe: 'Informatique DSI', date_suppression: null },
        select: { id_n: true, utilisateur: true, equipe: true, local: { select: { nom_local: true } } },
        orderBy: { id_n: 'asc' },
    });

    const uniqueTechnicians = Array.from(
        new Map(technicians.map(t => [t.id_n, {
            id_n: t.id_n,
            utilisateur: t.utilisateur,
            equipe: t.equipe,
            nom_local: t.local?.nom_local || null,
        }])).values()
    );

    res.json(uniqueTechnicians);
}));

// 1ter. GET liste simple (sans relations), utilisée par les sélecteurs de
// matériel (documents, historique). Remplace l'ancien /api/materiels_s.
router.get('/simple', requirePermission(PERMISSIONS.MATERIELS_READ), asyncHandler(async (req, res) => {
    const where = canViewAllMateriels(req.user?.role)
        ? { date_suppression: null }
        : { date_suppression: null, id_n: req.user?.id_n };

    res.json(await prisma.Materiels.findMany({ where }));
}));

// PC sans code (donc sans étiquette QR), avec le code que chacun recevrait
// (règle du site : PCP-<marque>-<numéro>-<société>) ou la raison de le saisir.
// Suit le sélecteur de société. Rien n'est enregistré.
router.get('/codes-manquants', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    res.json(await proposerCodesPc(prisma, filtreMateriels(req.societe) ?? {}));
}));

// Attribue les codes proposés. body : { ids: [id_materiels…] }, les PC vus dans
// l'aperçu ; un PC complété entre-temps ou sans code possible est laissé tel quel.
router.post('/codes-manquants', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];
    if (!ids.length) return res.status(400).json({ error: 'Aucun PC à compléter.' });
    const attribues = await prisma.$transaction((tx) => attribuerCodesPc(tx, ids));
    res.json({ attribues });
}));

// 1quater. GET corbeille : fiches supprimées (suppression logique), avec la
// date, l'auteur et le motif tirés de la dernière ligne d'historique. Seuls
// les PC (pas les fiches « Sans poste ») sont restaurables.
router.get('/corbeille', requirePermission(PERMISSIONS.MATERIELS_DELETE), asyncHandler(async (req, res) => {
    const supprimes = await prisma.materiels.findMany({
        where: { date_suppression: { not: null } },
        select: {
            id_materiels: true, code_pc: true, utilisateur: true, equipe: true,
            caracteristiques: true, est_vide: true, date_suppression: true,
            historique: {
                orderBy: { id_historique: 'desc' },
                take: 1,
                select: { nom_utilisateur: true, ancienne_valeur: true, nouvelle_valeur: true },
            },
        },
        orderBy: { date_suppression: 'desc' },
        take: 200,
    });

    res.json(supprimes.map(({ historique, ...m }) => ({
        ...m,
        supprime_par: historique[0]?.nom_utilisateur ?? null,
        detail: historique[0]?.ancienne_valeur ?? null,
        motif: historique[0]?.nouvelle_valeur ?? null,
        restaurable: !m.est_vide,
    })));
}));

// 2. GET materiel by ID (URL complète: /api/materiels_all/:id)
router.get('/:id', requirePermission(PERMISSIONS.MATERIELS_READ), asyncHandler(async (req, res) => {
    const { id } = req.params;

    // --- CORRECTION APPLIQUÉE ICI ---
    
    // 1. Convertir l'ID de l'URL (string) en nombre entier (integer)
    const materielId = parseInt(id, 10); 

    // 2. Valider si la conversion a réussi (pour éviter les erreurs si l'URL est /api/materiels_all/abc)
    if (isNaN(materielId)) {
        res.status(400).json({ error: "L'identifiant fourni n'est pas valide." });
        return; // Arrête l'exécution de la fonction
    }

    const where = await scopeMaterielsUtilisateur(req, { id_materiels: materielId, date_suppression: null });
    if (!where) {
        return res.status(404).json({ error: 'Utilisateur introuvable.' });
    }

    // 3. Effectuer la requête Prisma dans un bloc try/catch (asyncHandler peut aussi gérer ça)
    const materiel = await prisma.Materiels.findUnique({
        where: {
            // Utilisation de la variable materielId correctement déclarée et typée
            ...where,
        },
        omit: omitMotsDePassePC(req.user?.role),
    });

    // 4. Gérer le cas où aucun matériel n'est trouvé
    if (!materiel) {
        res.status(404).json({ error: `Matériel avec l'ID ${materielId} non trouvé.` });
        return; // Arrête l'exécution de la fonction
    }
    
    // 5. Renvoyer le résultat si tout va bien
    res.json(signalerMotsDePassePC(materiel, req.user?.role));
    
    // --- FIN DE LA CORRECTION ---
}));

// 2ter. GET fiche d'un poste ouverte depuis son étiquette QR (page /m/:reference).
// reference : code PC, ou identifiant de la fiche pour un poste sans code.
// La DSI voit en plus le détail du poste (connectiques, commentaire, présence des
// mots de passe), les derniers tickets, interventions et affectations, et les
// documents liés (schémas réseau, licences…). Un utilisateur ne voit que son
// propre poste et ses propres tickets (403 sur le poste d'un autre).
const FICHE_DERNIERS = 10;
// Détail réservé à la DSI : les mots de passe sont lus pour signaler leur
// présence (signalerMotsDePassePC), jamais renvoyés.
const FICHE_DETAIL_DSI = {
    hdmi: true, lan: true, usb: true, clavier: true, commentaire: true, date_ecran: true,
    mdp_pc: true, mdp_admin: true,
};
router.get('/fiche/:reference', requirePermission(PERMISSIONS.MATERIELS_READ), asyncHandler(async (req, res) => {
    const gereLeParc = canViewAllMateriels(req.user?.role);
    const { id: idMateriels, doublon } = await resoudrePoste(prisma, req.params.reference);
    if (doublon) {
        return res.status(409).json({ error: `Plusieurs PC portent le code ${req.params.reference} : la DSI doit corriger le doublon.` });
    }

    const materiel = idMateriels && await prisma.materiels.findFirst({
        where: { id_materiels: idMateriels, date_suppression: null },
        select: {
            id_materiels: true, code_pc: true, utilisateur: true, id_n: true, equipe: true, salle: true,
            caracteristiques: true, systeme: true, etat_pc: true, etat_batterie: true, date_pc: true,
            code_ecran: true, ecran: true, est_actif: true, est_vide: true,
            ...(gereLeParc && FICHE_DETAIL_DSI),
            local: { select: { nom_local: true } },
            marque: { select: { nom_marque: true } },
        },
    });
    if (!materiel) return res.status(404).json({ error: "Ce poste n'existe pas ou a été supprimé du parc." });
    if (!gereLeParc && materiel.id_n !== req.user?.id_n) {
        return res.status(403).json({ error: "Ce poste n'est pas le vôtre : sa fiche est réservée à la DSI." });
    }

    const voitDocuments = hasPermission(req.user?.role, PERMISSIONS.DOCUMENTS_READ);
    const [tickets, interventions, affectations, documents] = await Promise.all([
        prisma.ticket.findMany({
            where: { idMateriels, ...(!gereLeParc && { idDemandeur: req.user.id_n }) },
            include: { fermeture: { select: { dateFermeture: true } } },
            orderBy: { dateCreation: 'desc' },
            take: FICHE_DERNIERS,
        }),
        gereLeParc
            ? prisma.intervention.findMany({
                where: {
                    date_suppression: null,
                    OR: [{ id_materiels: idMateriels }, { postes: { some: { id_materiels: idMateriels } } }],
                },
                select: {
                    id_intervention: true, date_intervention: true, type: true, sous_type: true,
                    description: true, solution: true, nom_technicien: true, duree_minutes: true,
                },
                orderBy: { date_intervention: 'desc' },
                take: FICHE_DERNIERS,
            })
            : [],
        gereLeParc
            ? prisma.affectationMateriel.findMany({
                where: { id_materiels: idMateriels },
                select: {
                    id_affectation: true, type_affectation: true, nom_utilisateur: true, date_debut: true, date_fin: true,
                    motif: true, etat_remise: true, nom_affecte_par: true,
                    ecran: { select: { id_ecran: true, code_ecran: true } },
                },
                orderBy: [{ date_debut: 'desc' }, { id_affectation: 'desc' }],
                take: FICHE_DERNIERS,
            })
            : [],
        voitDocuments
            ? prisma.materielDocument.findMany({
                where: { id_materiels: idMateriels },
                select: { document: { select: { id: true, nom_fichier: true, categorie: true, date_echeance: true } } },
                orderBy: { document: { nom_fichier: 'asc' } },
            })
            : [],
    ]);

    const { local, marque, ...poste } = gereLeParc ? signalerMotsDePassePC(materiel, req.user?.role) : materiel;
    res.json({
        ...poste,
        nom_local: local?.nom_local ?? null,
        nom_marque: marque?.nom_marque ?? null,
        tickets: tickets.map(formatTicket),
        interventions,
        affectations,
        documents: documents.map((lien) => lien.document),
    });
}));

// 2bis. POST mot de passe d'un PC en clair (body : { champ: 'mdp_pc' | 'mdp_admin' }).
// POST et non GET : chaque consultation est enregistrée dans le journal.
router.post('/:id/mot-de-passe', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    const { champ } = req.body;
    if (!CHAMPS_MDP.includes(champ)) {
        return res.status(400).json({ error: `Champ invalide. Valeurs possibles : ${CHAMPS_MDP.join(', ')}.` });
    }
    const materiel = await prisma.materiels.findUnique({
        where: { id_materiels: parseInt(req.params.id, 10), date_suppression: null },
        select: { id_materiels: true, code_pc: true, utilisateur: true, [champ]: true },
    });
    if (!materiel) {
        return res.status(404).json({ error: 'Matériel non trouvé.' });
    }
    if (!materiel[champ]) {
        return res.status(404).json({ error: 'Aucun mot de passe enregistré.' });
    }
    const motDePasse = await consulterMotDePasse({
        valeur: materiel[champ],
        type: TYPE_PAR_CHAMP_MDP[champ],
        cible: [materiel.code_pc, materiel.utilisateur].filter(Boolean).join(' - ') || `Fiche ${materiel.id_materiels}`,
        idCible: materiel.id_materiels,
        idNAuteur: req.user?.id_n,
    });
    res.json({ motDePasse });
}));

// Code proposé pour un PC sans code (aperçu, rien n'est enregistré) :
// { code_pc } ou { code_pc: null, raison }.
router.get('/:id/code-propose', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const [proposition] = await proposerCodesPc(prisma, { id_materiels: id });
    if (!proposition) return res.status(409).json({ error: 'Ce PC a déjà un code, ou n\'est pas un PC (fiche « Sans poste » ou supprimée).' });
    res.json({ code_pc: proposition.code_pc, raison: proposition.raison });
}));

// Attribue au PC le code de son site. 400 avec la raison si c'est impossible.
router.post('/:id/code-auto', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const [attribue] = await prisma.$transaction((tx) => attribuerCodesPc(tx, [id]));
    if (attribue) return res.json({ code_pc: attribue.code_pc });
    const [proposition] = await proposerCodesPc(prisma, { id_materiels: id });
    if (!proposition) return res.status(409).json({ error: 'Ce PC a déjà un code, ou n\'est pas un PC (fiche « Sans poste » ou supprimée).' });
    res.status(400).json({ error: proposition.raison });
}));

// 3. POST create new materiel (URL complète: /api/materiels_all/)
router.post('/', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {

    const { 
        id_materiels, // Ignoré (auto-incrément)
        nom_marque,   // Jointure ignorée
        nom_local,    // Jointure ignorée
        user,         // Objet relationnel ignoré
        marque,
        local,
        ...rawData 
    } = req.body;

    const datesInvalides = champsDateInvalides(rawData);
    if (datesInvalides.length) {
        return res.status(400).json(erreurDatesInvalides(datesInvalides));
    }
    if (systemeInvalide(rawData)) {
        return res.status(400).json(erreurSysteme());
    }
    const idsInvalides = ['id_n', 'id_marque', 'id_local'].filter((champ) => {
        const value = rawData[champ];
        return value !== undefined && value !== null && value !== '' && !/^\d+$/.test(String(value).trim());
    });
    if (idsInvalides.length) {
        return res.status(400).json({ error: `Identifiant invalide (${idsInvalides.join(', ')}).` });
    }

    // 1. Nettoyage et formatage des données (identique à l'update)
    const dataToCreate = {};
    const fields = [
        'utilisateur', 'id_n', 'equipe', 'date_pc', 'date_ecran', 'caracteristiques', 
        'code_pc', 'ecran', 'code_ecran', 'hdmi', 'clavier', 'lan', 
        'usb', 'etat_pc', 'salle', 'mdp_pc', 'mdp_admin', 
        'etat_batterie', 'systeme', 'commentaire', 'est_actif', 'id_marque', 'id_local', 'date_modification'
    ];

    fields.forEach(field => {
        if (rawData[field] !== undefined) {
            let value = rawData[field];
            if (CHAMPS_MDP.includes(field)) {
                dataToCreate[field] = lireMotDePassePC(value);
            } else if (['id_n', 'id_marque', 'id_local'].includes(field)) {
                dataToCreate[field] = (value !== null && value !== "") ? parseInt(value, 10) : null;
            } else if (CHAMPS_DATE.includes(field)) {
                dataToCreate[field] = lireDate(value);
            } else if (['hdmi', 'clavier', 'lan', 'usb'].includes(field)) {
                dataToCreate[field] = value === true || value === 'true';
            } else {
                dataToCreate[field] = value === "" ? null : value;
            }
        }
    });
    if (dataToCreate.code_pc) {
        dataToCreate.code_pc = String(dataToCreate.code_pc).trim() || null;
        const dejaPris = await codePcDejaPris(prisma, dataToCreate.code_pc);
        if (dejaPris) return res.status(409).json({ error: dejaPris });
    }

    // etat_pc est l'état physique ; « Stock » se demande avec en_stock.
    if (ETATS_STATUT_RETIRES.includes(dataToCreate.etat_pc)) {
        return res.status(400).json({
            error: `« ${dataToCreate.etat_pc} » n'est pas un état physique : choisissez l'état du PC, et cochez « En stock » pour un PC sans utilisateur.`,
        });
    }

    // Valeur par défaut pour utilisateur obligatoire
    if (!dataToCreate.utilisateur || dataToCreate.utilisateur === null) {
        dataToCreate.utilisateur = 'Non défini';
    }

    // Un PC créé en stock n'a ni bénéficiaire ni écran, et est inactif : mêmes
    // valeurs que la mise en stock par affecterPC. L'état physique est gardé.
    if (rawData.en_stock === true || rawData.en_stock === 'true') {
        Object.assign(dataToCreate, {
            id_n: null,
            utilisateur: LIBELLE_STOCK,
            equipe: LIBELLE_STOCK,
            est_actif: false,
            ecran: null,
            code_ecran: null,
            date_ecran: null,
        });
    }

    console.log("--- Début synchronisation POST ---");

    // 2. CRÉATION DU MATÉRIEL, de son affectation initiale et de son écran.
    // L'écran est géré par la table ecrans : on retire ses champs de la fiche,
    // rattacherEcranParCode remplit ensuite les colonnes de transition.
    const { ecran, code_ecran, date_ecran, ...dataMateriel } = dataToCreate;

    // Compte créé avec le matériel : son mot de passe n'est lisible que dans cette réponse
    let compteCree = null;

    try {
        const createdMateriel = await prisma.$transaction(async (tx) => {
            // SYNCHRONISATION : création de l'utilisateur si id_n est fourni,
            // dans la même transaction pour ne pas laisser d'utilisateur
            // orphelin si la création du matériel échoue.
            if (dataToCreate.id_n) {
                const userExists = await tx.users.findUnique({ 
                    where: { id_n: dataToCreate.id_n } 
                });
                
                if (!userExists) {
                    console.log(`🛠️ Création du parent Users ${dataToCreate.id_n} pour l'ajout du matériel.`);
                    
                    // Mot de passe aléatoire, à changer à la première connexion
                    const motDePasse = genererMotDePasse();
                    const password = await hacherMotDePasse(motDePasse);
                    const email = `rfc_${dataToCreate.id_n}@rfc-production.com`;
                    
                    await tx.users.create({
                        data: {
                            id_n: dataToCreate.id_n,
                            emails: {
                                create: [
                                    { email, password, is_primary: true },
                                    { email: `cpa_${dataToCreate.id_n}@experts-cpa.com`, password, is_primary: false }
                                ]
                            },
                            role: 'USER'
                        }
                    });
                    compteCree = { id_n: dataToCreate.id_n, email, motDePasse };
                    console.log("✅ Parent Users créé.");
                }
            }

            const materiel = await tx.materiels.create({ data: dataMateriel });
            // Sans code saisi : code du site (PCP-<marque>-<numéro>-<société>)
            await attribuerCodesPc(tx, [materiel.id_materiels]);
            await ouvrirAffectationInitiale(tx, materiel, req.user?.id_n);
            await rattacherEcranParCode(tx, materiel.id_materiels, { code_ecran, modele: ecran, date_ecran }, req.user?.id_n, 'Création du poste');
            return tx.materiels.findUnique({ where: { id_materiels: materiel.id_materiels } });
        });

        res.status(201).json({ message: 'Matériel ajouté avec succès', materiel: createdMateriel, compteCree });
    } catch (error) {
        // Un conflit sur l'écran (pris entre-temps par un autre poste) est
        // traité par repondreErreurAffectation (409).
        if (error.code === 'P2002' && !JSON.stringify(error.meta || {}).toLowerCase().includes('ecran')) {
            console.error("Erreur lors de la création du matériel:", error);
            return res.status(400).json({ error: "Cet utilisateur a déjà un poste (N° Matricule déjà utilisé)." });
        }
        repondreErreurAffectation(res, error);
    }
}));

// GET /api/materiels_all/affectation/beneficiaires
// Liste légère des utilisateurs pour le choix du bénéficiaire d'une
// affectation (évite /api/users qui renvoie les mots de passe mail).
router.get('/affectation/beneficiaires', requireRole(UserRole.IT_ADMIN, UserRole.DIRECTION), asyncHandler(async (req, res) => {
    const users = await prisma.users.findMany({
        select: {
            id_n: true,
            is_active: true,
            materiel: { select: { id_materiels: true, utilisateur: true, equipe: true, code_pc: true, est_vide: true } },
            emails: { select: { email: true, is_primary: true } },
        },
        orderBy: { id_n: 'asc' },
    });

    res.json(users.map(u => ({
        id_n: u.id_n,
        is_active: u.is_active,
        nom: u.materiel?.utilisateur || null,
        equipe: u.materiel?.equipe || null,
        email: (u.emails.find(e => e.is_primary) || u.emails[0])?.email || null,
        // Un poste vide n'est pas un poste : l'utilisateur peut recevoir un PC.
        poste: u.materiel && !u.materiel.est_vide ? { id_materiels: u.materiel.id_materiels, code_pc: u.materiel.code_pc } : null,
        poste_vide: Boolean(u.materiel?.est_vide),
    })));
}));

// POST /api/materiels_all/:id/affecter
// Body : { id_n (null = stock), utilisateur, equipe, id_local?, motif?, etat_remise?, commentaire?,
//          mode_conflit? ('refuser' | 'stock' | 'echanger'), etat_ancien_pc? }
// mode_conflit : que faire si le bénéficiaire a déjà un PC (cf. affecterPC).
router.post('/:id/affecter', requireRole(UserRole.IT_ADMIN, UserRole.DIRECTION), asyncHandler(async (req, res) => {
    const id_materiels = parseInt(req.params.id, 10);
    if (isNaN(id_materiels)) {
        return res.status(400).json({ error: "L'identifiant fourni n'est pas valide." });
    }

    const { id_n, utilisateur, equipe, id_local, motif, etat_remise, commentaire, mode_conflit, etat_ancien_pc } = req.body;
    const cibleIdN = id_n === null || id_n === undefined || id_n === '' ? null : parseInt(id_n, 10);
    if (Number.isNaN(cibleIdN)) {
        return res.status(400).json({ error: 'N° Matricule invalide.' });
    }
    const localId = id_local === undefined ? undefined : (id_local === null || id_local === '' ? null : parseInt(id_local, 10));

    try {
        const materiel = await prisma.$transaction((tx) => affecterPC(tx, {
            id_materiels, id_n: cibleIdN, utilisateur, equipe, id_local: localId, motif, etat_remise, commentaire,
            mode_conflit: mode_conflit || undefined, etat_ancien_pc: etat_ancien_pc || undefined,
        }, req.user?.id_n));
        const message = !cibleIdN
            ? 'PC mis en stock.'
            : mode_conflit === 'echanger'
                ? 'PC échangés avec succès.'
                : 'PC réaffecté avec succès.';
        res.json({ message, materiel });
    } catch (error) {
        repondreErreurAffectation(res, error);
    }
}));

// GET /api/materiels_all/:id/affectations
// Historique des affectations du poste : PC et écrans passés par ce poste.
router.get('/:id/affectations', requireRole(UserRole.IT_ADMIN, UserRole.DIRECTION), asyncHandler(async (req, res) => {
    const id_materiels = parseInt(req.params.id, 10);
    if (isNaN(id_materiels)) {
        return res.status(400).json({ error: "L'identifiant fourni n'est pas valide." });
    }

    const affectations = await prisma.affectationMateriel.findMany({
        where: { id_materiels },
        include: { ecran: { select: { code_ecran: true, modele: true } } },
        orderBy: [{ date_debut: 'desc' }, { id_affectation: 'desc' }],
    });
    res.json(affectations);
}));

// 4. PUT update materiel (URL complète: /api/materiels_all/:id)
router.put('/:id', requirePermission(PERMISSIONS.MATERIELS_WRITE), asyncHandler(async (req, res) => {
    const { id } = req.params;

    const { 
        id_materiels, nom_marque, nom_local, user, marque, local, url, 
        ...rawData 
    } = req.body;

    const materielId = parseInt(id, 10);

    // Un poste supprimé (suppression logique) n'est plus modifiable.
    const actuel = await prisma.materiels.findUnique({
        where: { id_materiels: materielId },
        select: { est_vide: true, date_suppression: true, etat_pc: true, id_n: true, utilisateur: true, code_pc: true },
    });
    if (!actuel || actuel.date_suppression) {
        return res.status(404).json({ error: `Matériel avec l'ID ${materielId} non trouvé.` });
    }

    // « Stock » et « Sans poste » sont posés par l'affectation (mise en stock :
    // fiche vide, écran en stock, historique). Les saisir ici ne changeait que
    // le libellé. Une valeur inchangée reste acceptée (anciennes saisies).
    // etat_pc est l'état physique : le statut (stock, sans poste) se change
    // par l'affectation, qui trace la fiche vide, l'écran et l'historique.
    if (ETATS_STATUT_RETIRES.includes(req.body.etat_pc)) {
        return res.status(400).json({
            error: `« ${req.body.etat_pc} » n'est pas un état physique : pour libérer le PC, utilisez « Réaffecter le PC » → « Mettre en stock ».`,
        });
    }

    const datesInvalides = champsDateInvalides(rawData);
    if (datesInvalides.length) {
        return res.status(400).json(erreurDatesInvalides(datesInvalides));
    }
    if (systemeInvalide(rawData)) {
        return res.status(400).json(erreurSysteme());
    }

    // Correction du nom de la personne affectée (même matricule) : le nom n'est
    // stocké que sur la fiche matériel, la page Utilisateurs le lit ici.
    // Changer de personne passe par « Réaffecter le PC ».
    let correctionNom = null;
    if (rawData.utilisateur !== undefined) {
        const nouveauNom = typeof rawData.utilisateur === 'string' ? rawData.utilisateur.trim() : '';
        if (nouveauNom !== actuel.utilisateur) {
            if (!actuel.id_n) {
                return res.status(400).json({
                    error: "Un PC en stock n'a pas d'utilisateur : pour le donner à quelqu'un, utilisez « Réaffecter le PC ».",
                });
            }
            if (!nouveauNom) {
                return res.status(400).json({ error: "Le nom de l'utilisateur ne peut pas être vide." });
            }
            if (nouveauNom.length > 255) {
                return res.status(400).json({ error: "Le nom de l'utilisateur ne doit pas dépasser 255 caractères." });
            }
            correctionNom = nouveauNom;
        }
    }

    // Liste blanche des champs modifiables. id_n (bénéficiaire), est_actif,
    // est_vide et les champs écran ne sont pas modifiables ici :
    // ils passent par POST /:id/affecter, PATCH /:id/statut et
    // POST /api/ecrans/:id/affecter, qui tracent l'affectation. Le nom
    // (utilisateur) n'est accepté qu'en correction, tracée ci-dessus.
    const dataToUpdate = {};
    const fields = [
        'equipe', 'date_pc', 'caracteristiques',
        'code_pc', 'hdmi', 'clavier', 'lan',
        'usb', 'etat_pc', 'salle', 'mdp_pc', 'mdp_admin', 
        'etat_batterie', 'systeme', 'commentaire', 'id_marque', 'id_local', 
        'date_modification'
    ];

    fields.forEach(field => {
        if (rawData[field] !== undefined) {
            let value = rawData[field];
            if (CHAMPS_MDP.includes(field)) {
                dataToUpdate[field] = lireMotDePassePC(value);
            } else if (['id_n', 'id_marque', 'id_local'].includes(field)) {
                const parsed = (value !== null && value !== "") ? parseInt(value, 10) : null;
                dataToUpdate[field] = isNaN(parsed) ? null : parsed;
            } else if (CHAMPS_DATE.includes(field)) {
                dataToUpdate[field] = lireDate(value);
            } else if (['hdmi', 'clavier', 'lan', 'usb'].includes(field)) {
                dataToUpdate[field] = value === true || value === 'true';
            } else {
                dataToUpdate[field] = value === "" ? null : value;
            }
        }
    });
    // Code inchangé accepté : un ancien doublon ne bloque pas les autres champs
    if (dataToUpdate.code_pc) {
        dataToUpdate.code_pc = String(dataToUpdate.code_pc).trim() || null;
        if (dataToUpdate.code_pc?.toLowerCase() !== actuel.code_pc?.trim().toLowerCase()) {
            const dejaPris = await codePcDejaPris(prisma, dataToUpdate.code_pc, materielId);
            if (dejaPris) return res.status(409).json({ error: dejaPris });
        }
    }

    // Un poste vide dont on saisit le PC redevient un poste normal, actif
    // (transition décidée par le serveur, jamais reprise du body).
    if (dataToUpdate.code_pc || dataToUpdate.caracteristiques) {
        if (actuel.est_vide) {
            dataToUpdate.est_vide = false;
            dataToUpdate.est_actif = true;
        }
    }

    console.log("--- Début du diagnostic et synchronisation ---");

    if (dataToUpdate.id_marque) {
        const marqueExists = await prisma.Marques.findUnique({ where: { id_marque: dataToUpdate.id_marque } });
        if (!marqueExists) return res.status(400).json({ error: `Marque ID ${dataToUpdate.id_marque} inexistante.` });
    }

    if (dataToUpdate.id_local) {
        const localExists = await prisma.Locaux.findUnique({ where: { id_local: dataToUpdate.id_local } });
        if (!localExists) return res.status(400).json({ error: `Local ID ${dataToUpdate.id_local} inexistant.` });
    }

    try {
        // date_suppression: null dans le where : un poste supprimé entre-temps
        // n'est pas modifié (P2025 -> 404).
        const materiel = await prisma.$transaction(async (tx) => {
            const maj = await tx.materiels.update({
                where: { id_materiels: materielId, date_suppression: null },
                data: correctionNom ? { ...dataToUpdate, utilisateur: correctionNom } : dataToUpdate,
            });
            if (correctionNom) {
                await tracerCorrectionNom(tx, materielId, actuel.utilisateur, correctionNom, req.user?.id_n);
            }
            return maj;
        });

        res.json({ message: 'Matériel mis à jour', materiel });
    } catch (error) {
        if (error.code === 'P2025') {
            return res.status(404).json({ error: `Matériel avec l'ID ${materielId} non trouvé.` });
        }
        sendError(res, error, 'PUT /api/materiels_all/:id', 'Erreur interne lors de la mise à jour.');
    }
}));

// Compte rattaché à une fiche « Sans poste », pour la confirmation de suppression :
// ses adresses e-mail, et la raison pour laquelle il ne serait pas supprimé.
const decrireCompteSansPoste = async (db, materiel, demandeur) => {
    if (!materiel?.est_vide || materiel.id_n == null) return null;
    const user = await db.users.findUnique({
        where: { id_n: materiel.id_n },
        select: {
            id_n: true,
            role: true,
            emails: { select: { email: true }, orderBy: [{ is_primary: 'desc' }, { email: 'asc' }] },
            _count: { select: { documentsUploades: true } },
        },
    });
    if (!user) return null;
    const raison = hasPermission(demandeur?.role, PERMISSIONS.USERS_DELETE)
        ? raisonCompteProtege(user, demandeur)
        : 'vous n\'avez pas le droit de supprimer des comptes';
    return {
        id_n: user.id_n,
        role: user.role,
        emails: user.emails.map((e) => e.email),
        documents: user._count.documentsUploades,
        supprimable: !raison,
        raison,
    };
};

// 5a. GET compte lié (URL complète: /api/materiels_all/:id/compte)
router.get('/:id/compte', requirePermission(PERMISSIONS.MATERIELS_DELETE), asyncHandler(async (req, res) => {
    const materiel = await prisma.materiels.findUnique({
        where: { id_materiels: parseInt(req.params.id, 10) },
        select: { id_n: true, est_vide: true, date_suppression: true },
    });
    if (!materiel || materiel.date_suppression) {
        return res.status(404).json({ error: 'Matériel introuvable.' });
    }
    res.json({ compte: await decrireCompteSansPoste(prisma, materiel, req.user) });
}));

// 5. DELETE materiel (URL complète: /api/materiels_all/:id[?compte=1])
router.delete('/:id', requirePermission(PERMISSIONS.MATERIELS_DELETE), asyncHandler(async (req, res) => {
    const id_materiels = parseInt(req.params.id, 10);
    const avecCompte = ['1', 'true'].includes(String(req.query.compte));

    // Suppression logique d'une fiche « Sans poste » ou d'un PC en stock : la
    // fiche, son historique et ses affectations sont conservés ; l'écran repart
    // en stock et le matricule est libéré. Un PC affecté est refusé (400).
    // Avec ?compte=1, une fiche « Sans poste » emporte aussi le compte de
    // l'utilisateur et ses adresses e-mail (définitif), sauf compte protégé.
    try {
        const resultat = await prisma.$transaction(async (tx) => {
            const avant = avecCompte
                ? await tx.materiels.findUnique({ where: { id_materiels }, select: { id_n: true, est_vide: true } })
                : null;
            const compte = avant ? await decrireCompteSansPoste(tx, avant, req.user) : null;

            const { sansPoste } = await retirerPoste(tx, id_materiels, req.user?.id_n);

            if (!compte?.supprimable) return { sansPoste, compte, supprime: null };
            const user = await tx.users.findUnique({ where: { id_n: compte.id_n }, select: { id_user: true, id_n: true } });
            return { sansPoste, compte, supprime: await supprimerCompte(tx, user, req.user?.id_n) };
        });

        res.status(200).json({ message: messageSuppression(resultat), compteSupprime: Boolean(resultat.supprime) });
    } catch (error) {
        if (error instanceof SuppressionCompteError) {
            return res.status(error.status).json({ error: error.message });
        }
        repondreErreurAffectation(res, error);
    }
}));

const messageSuppression = ({ sansPoste, compte, supprime }) => {
    if (!sansPoste) return 'PC sorti de l\'inventaire.';
    if (supprime) {
        const emails = supprime.emails.length ? ` (${supprime.emails.join(', ')})` : '';
        const documents = supprime.documentsRattaches > 0
            ? ` ${supprime.documentsRattaches} document(s) déposé(s) par cet utilisateur vous sont rattachés.`
            : '';
        return `Fiche « Sans poste » supprimée, ainsi que le compte et ses adresses e-mail${emails}.${documents}`;
    }
    if (compte && !compte.supprimable) {
        return `Fiche « Sans poste » supprimée. Le compte est conservé : ${compte.raison}.`;
    }
    return 'Fiche « Sans poste » supprimée.';
};

// 6. POST restaurer (URL complète: /api/materiels_all/:id/restaurer) : un PC
// sorti de l'inventaire revient en stock.
router.post('/:id/restaurer', requirePermission(PERMISSIONS.MATERIELS_DELETE), asyncHandler(async (req, res) => {
    try {
        const materiel = await prisma.$transaction((tx) => restaurerPC(tx, parseInt(req.params.id, 10), req.user?.id_n));
        res.json({ message: 'PC restauré en stock.', materiel });
    } catch (error) {
        repondreErreurAffectation(res, error);
    }
}));

export default router; // N'oubliez pas d'exporter votre routeur à la fin
