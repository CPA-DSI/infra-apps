// Example: routes/mouvementsRoute.js
import express from 'express';
import multer from 'multer';
import prisma from '../prismaClient.js';
import { importMouvementsFromBuffer } from '../services/importMouvements.js';
import { authenticateToken, ensureActiveUser, requirePermission } from '../middleware/authMiddleware.js';
import { PERMISSIONS } from '../constants/roles.js';
import { importLimiter } from '../middleware/rateLimiters.js';
import { ProduitDejaExistantError } from '../services/produitsService.js';
import {
    StockError, TYPES_MOUVEMENT, creerMouvement, creerProduitAvecStock,
    annulerEffetMouvement, modifierEffetMouvement, verrouillerMouvement, sensMouvement
} from '../services/stockService.js';
import { toDateOnly, todayDateOnly } from '../services/dateOnly.js';
import { parseAnnee, statsProduitsAnnee, historiqueProduit, estAjustement, estCorrectionStock, MOTIFS_AJUSTEMENT } from '../services/mouvementsStatsService.js';
import { validateIdParam } from '../middleware/validateIdParam.js';
import { sendError } from '../middleware/errorHandler.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { nomTechnicien } from '../services/interventionService.js';

const router = express.Router();
router.param('id', validateIdParam);

router.use(authenticateToken, ensureActiveUser);

// Le mouvement référence le bénéficiaire (users.id_n) ; la réponse garde le
// champ « materiels » (sa fiche actuelle) attendu par le frontend.
const avecFicheBeneficiaire = ({ beneficiaire, ...mouvement }) => ({
    ...mouvement,
    materiels: beneficiaire?.materiel ?? null,
});

// Configuration de multer pour l'upload de fichiers
// Taille maximale d'un fichier d'import des mouvements (même plafond que les documents)
export const MAX_IMPORT_MOUVEMENTS_MO = 20;
const storage = multer.memoryStorage();
const upload = multer({ 
    storage: storage,
    limits: { fileSize: MAX_IMPORT_MOUVEMENTS_MO * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const validExtensions = ['.xlsx', '.xls', '.csv'];
        const ext = file.originalname.split('.').pop().toLowerCase();
        if (validExtensions.includes(`.${ext}`)) {
            cb(null, true);
        } else {
            const error = new Error('Format de fichier non supporté. Utilisez .xlsx, .xls ou .csv');
            error.isUploadValidation = true;
            cb(error);
        }
    }
});

// Réception du fichier d'import : un refus (format, taille) donne une 400
// lisible au lieu de remonter comme erreur interne (500).
const recevoirFichierImport = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err instanceof multer.MulterError) {
            const message = err.code === 'LIMIT_FILE_SIZE'
                ? `Fichier trop volumineux (maximum ${MAX_IMPORT_MOUVEMENTS_MO} Mo).`
                : `Envoi du fichier refusé : ${err.message}`;
            return res.status(400).json({ error: message });
        }
        if (err.isUploadValidation) {
            return res.status(400).json({ error: err.message });
        }
        return next(err);
    });
};

// ====================================================
// ROUTE D'IMPORTATION DES MOUVEMENTS
// ====================================================
// routes/mouvementsRoute.js - Ajoutez cette route d'import

// Route d'importation avec meilleure gestion des erreurs
router.post('/import', requirePermission(PERMISSIONS.STOCKS_WRITE), importLimiter, recevoirFichierImport, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Aucun fichier fourni'
            });
        }

        console.log(`📥 Fichier reçu: ${req.file.originalname} (${req.file.size} bytes)`);
        
        // Vérifier l'extension du fichier
        const validExtensions = ['.xlsx', '.xls', '.csv'];
        const ext = req.file.originalname.split('.').pop().toLowerCase();
        if (!validExtensions.includes(`.${ext}`)) {
            return res.status(400).json({
                success: false,
                message: `Format de fichier non supporté. Utilisez: ${validExtensions.join(', ')}`
            });
        }
        
        // Les mouvements importés sont « saisis par » la personne qui lance l'import
        const result = await importMouvementsFromBuffer(req.file.buffer, req.file.originalname, await auteurSaisie(prisma, req.user?.id_n));
        
        res.status(200).json({
            success: true,
            ...result
        });
        
    } catch (error) {
        sendError(res, error, 'POST /api/mouvements/import', "Erreur lors de l'importation.");
    }
});


// ----------------------------------------------------
// READ all movements (GET /)
// ----------------------------------------------------
router.get('/', requirePermission(PERMISSIONS.STOCKS_READ), async (req, res) => {
  try {
    const mouvements = await prisma.Mouvement.findMany({
      include: {
        beneficiaire: {
          select: {
            materiel: {
              select: {
                id_n: true, utilisateur: true, equipe: true,
                marque: { select: { id_marque: true, nom_marque: true, url: true } }
              }
            }
          }
        },
        produits: { select: { nom_produit: true, quantite_en_stock: true } },
        localSource: { select: { nom_local: true } },
        localDestination: { select: { nom_local: true } }
      },
      orderBy: { updated_at: 'desc' },
    });

    return res.status(200).json({ mouvements: mouvements.map(avecFicheBeneficiaire) });
  } catch (error) {
    sendError(res, error, 'GET /api/mouvements', 'Une erreur interne est survenue lors de la récupération des mouvements.');
  }
});

// ----------------------------------------------------
// STATS par année (GET /stats/:year)
// ----------------------------------------------------
router.get('/stats/:year', requirePermission(PERMISSIONS.STOCKS_READ), async (req, res) => {
  const { year } = req.params;
  const targetYear = /^\d{4}$/.test(year) ? Number(year) : NaN;
  if (!(targetYear >= 1900 && targetYear <= 2100)) {
    return res.status(400).json({ error: 'Année invalide.' });
  }

  try {
    const mouvements = await prisma.Mouvement.findMany({
      where: {
        date_mouvement: {
          gte: new Date(Date.UTC(targetYear, 0, 1)),
          // borne haute exclusive : le 1er janvier N+1 n'appartient pas à l'année N
          lt: new Date(Date.UTC(targetYear + 1, 0, 1)),
        },
      },
      select: { date_mouvement: true, type_mouvement: true, quantite: true, motif: true },
    });

    // Comptés à part, hors entrées et sorties : les ajustements automatiques de
    // l'ancien outil et les corrections de stock en entrée (total_ajustements, pas
    // des réceptions) ; les corrections de stock en sortie (total_corrections, pas
    // des distributions : elles ramènent le stock au comptage).
    const statsMensuelles = mouvements.reduce((acc, m) => {
      const date = new Date(m.date_mouvement);
      const moisIndex = date.getUTCMonth();
      const qte = Number(m.quantite) || 0;
      const type = m.type_mouvement ? m.type_mouvement.trim().toUpperCase() : "";

      if (type.includes('ENTREE')) {
        if (estAjustement(m.motif)) acc[moisIndex].total_ajustements += qte;
        else acc[moisIndex].total_entrees += qte;
      } else if (type.includes('SORTIE')) {
        if (estCorrectionStock(m.motif)) acc[moisIndex].total_corrections += qte;
        else acc[moisIndex].total_sorties += qte;
      }
      return acc;
    }, Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, total_entrees: 0, total_sorties: 0, total_ajustements: 0, total_corrections: 0 })));

    res.json(statsMensuelles);
  } catch (error) {
    sendError(res, error, 'GET /api/mouvements/stats/:year', 'Erreur serveur lors du calcul des stats');
  }
});

// ----------------------------------------------------
// STATS PAR PRODUIT (GET /produits/stats/:year)
// Entrées, entrées ajustement et sorties, par produit et par mois.
// ----------------------------------------------------
router.get('/produits/stats/:year', requirePermission(PERMISSIONS.STOCKS_READ), async (req, res) => {
  const annee = parseAnnee(req.params.year);
  if (annee === null) return res.status(400).json({ error: 'Année invalide.' });
  try {
    res.json(await statsProduitsAnnee(prisma, annee));
  } catch (error) {
    sendError(res, error, 'GET /api/mouvements/produits/stats/:year', 'Erreur serveur lors du calcul des stats par produit');
  }
});

// ----------------------------------------------------
// HISTORIQUE D'UN PRODUIT (GET /produit/:id/historique?annee=AAAA)
// Totaux, mois et liste des mouvements de l'année, avec le stock après chacun.
// ----------------------------------------------------
router.get('/produit/:id/historique', requirePermission(PERMISSIONS.STOCKS_READ), async (req, res) => {
  const annee = req.query.annee === undefined ? new Date().getFullYear() : parseAnnee(req.query.annee);
  if (annee === null) return res.status(400).json({ error: 'Année invalide.' });
  try {
    const historique = await historiqueProduit(prisma, Number(req.params.id), annee);
    if (!historique) return res.status(404).json({ error: 'Produit introuvable.' });
    res.json(historique);
  } catch (error) {
    sendError(res, error, 'GET /api/mouvements/produit/:id/historique', "Erreur serveur lors du chargement de l'historique du produit");
  }
});

// ----------------------------------------------------
// DERNIÈRE RÉCEPTION (GET /derniere-entree)
// Date de la dernière entrée de stock, ajustements et corrections de stock exclus :
// { date: 'AAAA-MM-JJ' | null }. Le Bilan signale ainsi un oubli de saisie.
// ----------------------------------------------------
router.get('/derniere-entree', requirePermission(PERMISSIONS.STOCKS_READ), asyncHandler(async (req, res) => {
  const derniere = await prisma.mouvement.findFirst({
    where: {
      type_mouvement: { in: ['ENTREE', 'ENTREE_QUANTITE'] },
      // Un motif vide n'est pas un ajustement (NOT seul écarterait les NULL)
      OR: [{ motif: null }, {
        NOT: { OR: MOTIFS_AJUSTEMENT.map(prefixe => ({ motif: { startsWith: prefixe, mode: 'insensitive' } })) },
      }],
    },
    orderBy: [{ date_mouvement: 'desc' }, { id_mouvement: 'desc' }],
    select: { date_mouvement: true },
  });
  res.json({ date: derniere ? derniere.date_mouvement.toISOString().slice(0, 10) : null });
}));

// ----------------------------------------------------
// STOCK AU 1ER JANVIER (GET /stock-debut/:year)
// { stock_debut, stock_actuel } : stock total au 1er janvier de l'année, remonté
// depuis le stock réel des fiches produits (ajustements manuels compris, qui ne
// créent pas de mouvement) en retirant les mouvements datés de ce jour ou après.
// Le Bilan en déduit le stock en début et en fin de période.
// ----------------------------------------------------
router.get('/stock-debut/:year', requirePermission(PERMISSIONS.STOCKS_READ), asyncHandler(async (req, res) => {
  const annee = parseAnnee(req.params.year);
  if (!annee) return res.status(400).json({ error: 'Année invalide.' });

  const [stock, parType] = await Promise.all([
    prisma.produits.aggregate({ _sum: { quantite_en_stock: true } }),
    prisma.mouvement.groupBy({
      by: ['type_mouvement'],
      where: { date_mouvement: { gte: new Date(Date.UTC(annee, 0, 1)) } },
      _sum: { quantite: true },
    }),
  ]);
  const stockActuel = stock._sum.quantite_en_stock ?? 0;
  const variationDepuis = parType.reduce((acc, t) => acc + sensMouvement(t.type_mouvement) * (t._sum.quantite ?? 0), 0);
  res.json({ stock_debut: stockActuel - variationDepuis, stock_actuel: stockActuel });
}));

// ----------------------------------------------------
// ANNÉES DISPONIBLES (GET /annees/disponibles)
// ----------------------------------------------------
router.get('/annees/disponibles', requirePermission(PERMISSIONS.STOCKS_READ), async (req, res) => {
  try {
    const result = await prisma.Mouvement.aggregate({
      _min: { date_mouvement: true },
      _max: { date_mouvement: true },
    });

    const currentYear = new Date().getFullYear();
    const minYear = result._min.date_mouvement ? result._min.date_mouvement.getUTCFullYear() : currentYear;
    const maxYear = result._max.date_mouvement
      ? Math.max(result._max.date_mouvement.getUTCFullYear(), currentYear)
      : currentYear;

    res.json({ minYear, maxYear });
  } catch (error) {
    sendError(res, error, 'GET /api/mouvements/annees/disponibles', 'Erreur serveur lors de la récupération des années disponibles');
  }
});

// ----------------------------------------------------
// READ one movement by ID (GET /:id)
// ----------------------------------------------------
router.get('/:id', requirePermission(PERMISSIONS.STOCKS_READ), async (req, res) => {
  const { id } = req.params;

  try {
    const mouvement = await prisma.Mouvement.findUnique({
      where: { id_mouvement: parseInt(id, 10) },
      include: {
        produits: { select: { nom_produit: true, quantite_en_stock: true, seuil_alerte: true } },
        localSource: { select: { nom_local: true } },
        localDestination: { select: { nom_local: true } },
        beneficiaire: {
          select: {
            materiel: {
              select: {
                utilisateur: true,
                equipe: true,
                code_pc: true,
                caracteristiques: true,
                etat_pc: true,
                etat_batterie: true,
                ecran: true,
                code_ecran: true,
                hdmi: true,
                clavier: true,
                lan: true,
                usb: true,
                salle: true,
                date_pc: true,
                date_ecran: true,
                commentaire: true,
                marque: { select: { nom_marque: true, url: true } }
              }
            }
          }
        }
      }
    });

    if (mouvement) {
      const responseWithUrl = { ...avecFicheBeneficiaire(mouvement), url_detail_api: `${req.baseUrl}/${id}` };
      res.json(responseWithUrl);
    } else {
      res.status(404).json({ error: `Mouvement avec l'id ${id} introuvable.` });
    }
  } catch (error) {
    sendError(res, error, 'GET /api/mouvements/:id', 'Une erreur est survenue lors de la récupération du mouvement.');
  }
});

// ----------------------------------------------------
// CREATE a new movement (POST /)
// ----------------------------------------------------
// asyncHandler : une erreur hors du try (base injoignable…) aboutit à une
// réponse 500 au lieu d'arrêter le processus Node.
router.post('/', requirePermission(PERMISSIONS.STOCKS_WRITE), asyncHandler(async (req, res) => {
    // nom_utilisateur n'est pas lu : le libellé du collaborateur est calculé
    // ci-dessous à partir de son matricule (id_materiels).
    const {
        id_produit, id_local_source, id_local_destination, quantite, id_materiels,
        nom_produit, date_mouvement, type_mouvement, motif
    } = req.body;

    // Conversions
    const id_produit_int = id_produit ? parseInt(id_produit, 10) : null;
    const id_local_source_int = id_local_source ? parseInt(id_local_source, 10) : null;
    const id_local_destination_int = id_local_destination ? parseInt(id_local_destination, 10) : null;
    const id_materiels_int = parseOptionalId(id_materiels);
    const quantite_int = parseInt(quantite, 10);

    // Validation type
    if (!type_mouvement || !TYPES_MOUVEMENT.includes(type_mouvement)) {
        return res.status(400).json({ error: "Type de mouvement invalide.", message: `Le type fourni '${type_mouvement}' n'est pas autorisé.` });
    }

    // Validation quantité
    if (isNaN(quantite_int) || quantite_int <= 0) {
        return res.status(400).json({ error: "La quantité doit être un nombre positif." });
    }

    // Validation date (colonne @db.Date : date calendaire à minuit UTC pour éviter le J-1)
    let mouvementDate;
    if (date_mouvement) {
        mouvementDate = toDateOnly(date_mouvement);
        if (!mouvementDate) {
            return res.status(400).json({ error: "La date fournie est invalide." });
        }
    } else {
        mouvementDate = todayDateOnly(); // date par défaut = aujourd'hui
    }

    // Validation spécifique selon le type
    if (type_mouvement === 'ENTREE') {
        if (typeof nom_produit !== 'string' || !nom_produit.trim()) {
            return res.status(400).json({ error: "Le nom du produit est requis pour le type ENTREE." });
        }
        if (!id_local_destination_int) {
            return res.status(400).json({ error: "La destination (local) est requise pour une entrée." });
        }
    }

    if ((type_mouvement === 'ENTREE_QUANTITE' || type_mouvement === 'SORTIE') && !id_produit_int) {
        return res.status(400).json({ error: "L'ID du produit est requis pour ce type de mouvement." });
    }

    if (type_mouvement === 'SORTIE' && !id_local_source_int) {
        return res.status(400).json({ error: "La source (local) est requise pour une sortie." });
    }

    // Collaborateur obligatoire (comme dans le formulaire) ; son libellé est
    // calculé ici, le texte éventuellement envoyé par le client est ignoré.
    if (id_materiels_int === null) {
        return res.status(400).json({ error: "Le collaborateur est obligatoire." });
    }
    if (Number.isNaN(id_materiels_int)) {
        return res.status(400).json({ error: "Le champ id_materiels est invalide." });
    }
    const libelle = await libelleCollaborateur(prisma, id_materiels_int);
    if (!libelle) {
        return res.status(400).json({ error: "Collaborateur introuvable." });
    }
    // Qui saisit le mouvement : l'utilisateur connecté
    const saisie = await auteurSaisie(prisma, req.user?.id_n);

    // Vérification existence produit (pour ENTREE)
    if (type_mouvement === 'ENTREE' && nom_produit) {
        const existingProduct = await prisma.produits.findFirst({
            where: { nom_produit: { equals: nom_produit.trim(), mode: 'insensitive' } }
        });
        if (existingProduct) {
            return res.status(400).json({
                error: `Le produit "${nom_produit}" existe déjà. Utilisez le type "Entrée Quantité Produit" pour ajouter du stock.`,
                existingProductId: existingProduct.id_produit
            });
        }
    }

    // Transaction : stock + historique + mouvement passent par stockService
    try {
        const mouvementCree = await prisma.$transaction(async (tx) => {
            const donnees = {
                id_local_source: id_local_source_int,
                id_local_destination: id_local_destination_int,
                id_materiels: id_materiels_int,
                nom_utilisateur: libelle,
                motif: motif || null,
                ...saisie
            };
            const include = {
                produits: { select: { nom_produit: true, quantite_en_stock: true, seuil_alerte: true } }
            };

            if (type_mouvement === 'ENTREE') {
                // Nouveau produit : stock initial = quantité du mouvement (historisé)
                const produitCree = await creerProduitAvecStock(tx, {
                    nomProduit: nom_produit,
                    quantite: quantite_int,
                    date: mouvementDate
                });
                return tx.mouvement.create({
                    data: {
                        ...donnees,
                        id_produit: produitCree.id_produit,
                        type_mouvement,
                        quantite: quantite_int,
                        date_mouvement: mouvementDate
                    },
                    include
                });
            }

            // ENTREE_QUANTITE / SORTIE sur un produit existant
            return creerMouvement(tx, {
                idProduit: id_produit_int,
                typeMouvement: type_mouvement,
                quantite: quantite_int,
                dateMouvement: mouvementDate,
                donnees,
                include
            });
        });

        let successMessage = "Mouvement enregistré avec succès.";
        if (type_mouvement === 'ENTREE') {
            successMessage = `Produit "${nom_produit}" créé avec un stock de ${quantite_int} unités et un seuil d'alerte de ${mouvementCree.produits?.seuil_alerte}.`;
        }
        res.status(201).json({ success: true, message: successMessage, mouvement: mouvementCree });
    } catch (err) {
        if (err instanceof ProduitDejaExistantError) {
            return res.status(400).json({
                error: `Le produit "${err.nomProduit}" existe déjà. Utilisez le type "Entrée Quantité Produit" pour ajouter du stock.`,
                existingProductId: err.existingProductId
            });
        }
        // StockError (ex. "Stock insuffisant...") : son statut 4xx et son message
        sendError(res, err, 'POST /api/mouvements', "Erreur lors de l'enregistrement du mouvement.");
    }
}));

// Convertit un identifiant optionnel ("" / null => null). Retourne NaN si invalide.
function parseOptionalId(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : NaN;
}

// Champs « saisi par » d'un mouvement (matricule + nom figé, conservé si
// l'utilisateur est supprimé), à partir de l'utilisateur connecté.
async function auteurSaisie(client, idN) {
  if (!idN) return { saisi_par: null, nom_saisi_par: null };
  return { saisi_par: idN, nom_saisi_par: await nomTechnicien(client, idN) };
}

// Libellé « matricule - nom » du collaborateur d'un mouvement (même format que
// le formulaire), calculé à partir de son matricule. null si l'utilisateur
// n'existe pas ; « Inconnu » s'il n'a pas de fiche matériel.
async function libelleCollaborateur(client, idN) {
  const user = await client.users.findUnique({ where: { id_n: idN }, select: { id_n: true } });
  if (!user) return null;
  const fiche = await client.materiels.findUnique({ where: { id_n: idN }, select: { utilisateur: true } });
  return `${idN} - ${fiche?.utilisateur || 'Inconnu'}`;
}

// ----------------------------------------------------
// UPDATE an existing movement (PUT /:id)
// ----------------------------------------------------
router.put('/:id', requirePermission(PERMISSIONS.STOCKS_WRITE), async (req, res) => {
  const { id } = req.params;
  // Liste blanche des champs modifiables (pas de ...rest : évite l'affectation
  // de masse sur id_mouvement, created_at, etc.)
  const {
    date_mouvement, quantite, id_produit, id_local_source, id_local_destination,
    id_materiels, type_mouvement, motif, remarque
  } = req.body;
  // nom_utilisateur n'est pas lu : il suit le collaborateur (id_materiels), voir plus bas.

  try {
    const mouvementId = parseInt(id, 10);

    // Validation du corps (ne dépend pas de l'état en base)
    const dataToUpdate = {};

    if (date_mouvement) {
      const parsedDate = toDateOnly(date_mouvement);
      if (!parsedDate) {
        return res.status(400).json({ error: "La date fournie est invalide." });
      }
      dataToUpdate.date_mouvement = parsedDate;
    }

    if (quantite !== undefined && (!Number.isInteger(Number(quantite)) || Number(quantite) <= 0)) {
      return res.status(400).json({ error: "La quantité doit être un nombre positif." });
    }

    if (type_mouvement && !TYPES_MOUVEMENT.includes(type_mouvement)) {
      return res.status(400).json({ error: "Type de mouvement invalide." });
    }

    if (id_produit !== undefined && !Number.isInteger(parseOptionalId(id_produit))) {
      return res.status(400).json({ error: "L'ID du produit est requis et doit être valide." });
    }

    const idsOptionnels = {};
    for (const [champ, valeur] of Object.entries({ id_local_source, id_local_destination, id_materiels })) {
      if (valeur === undefined) continue;
      const parsed = parseOptionalId(valeur);
      if (Number.isNaN(parsed)) {
        return res.status(400).json({ error: `Le champ ${champ} est invalide.` });
      }
      idsOptionnels[champ] = parsed;
    }

    // Nouveau collaborateur : libellé recalculé à partir de son matricule.
    // Sans collaborateur (mouvement importé sans matricule), le nom existant est conservé.
    if (idsOptionnels.id_materiels) {
      const libelle = await libelleCollaborateur(prisma, idsOptionnels.id_materiels);
      if (!libelle) {
        return res.status(400).json({ error: "Collaborateur introuvable." });
      }
      dataToUpdate.nom_utilisateur = libelle;
    }

    // Transaction : l'ancien mouvement est relu sous verrou, sinon deux
    // modifications simultanées calculent leur delta sur le même état.
    let ancienneQuantite;
    let nouvelleQuantite;
    const updatedMouvement = await prisma.$transaction(async (tx) => {
      const ancienMouvement = await verrouillerMouvement(tx, mouvementId);

      ancienneQuantite = ancienMouvement.quantite;
      nouvelleQuantite = quantite !== undefined ? Number(quantite) : ancienneQuantite;
      const ancienType = ancienMouvement.type_mouvement;
      const nouveauType = type_mouvement || ancienType;
      const ancienProduitId = ancienMouvement.id_produit;
      const nouveauProduitId = id_produit !== undefined ? parseOptionalId(id_produit) : ancienProduitId;
      const nouvelleDate = dataToUpdate.date_mouvement || ancienMouvement.date_mouvement;
      const produitChange = ancienProduitId !== nouveauProduitId;

      if (produitChange || ancienType !== nouveauType || ancienneQuantite !== nouvelleQuantite) {
        await modifierEffetMouvement(tx, ancienMouvement, {
          idProduit: nouveauProduitId,
          typeMouvement: nouveauType,
          quantite: nouvelleQuantite,
          dateMouvement: nouvelleDate
        });
      }

      // Mettre à jour le mouvement (champs explicitement autorisés uniquement)
      if (quantite !== undefined) dataToUpdate.quantite = nouvelleQuantite;
      if (type_mouvement !== undefined) dataToUpdate.type_mouvement = nouveauType;
      if (id_produit !== undefined) dataToUpdate.id_produit = nouveauProduitId;
      Object.assign(dataToUpdate, idsOptionnels);
      if (motif !== undefined) dataToUpdate.motif = motif;
      if (remarque !== undefined) dataToUpdate.remarque = remarque || null;

      return tx.mouvement.update({
        where: { id_mouvement: mouvementId },
        data: dataToUpdate,
        include: { produits: true }
      });
    });

    let successMessage = "Mouvement mis à jour avec succès";
    if (ancienneQuantite !== nouvelleQuantite) {
      successMessage = `Mouvement mis à jour: Quantité modifiée de ${ancienneQuantite} à ${nouvelleQuantite}. Stock ajusté en conséquence.`;
    }

    res.json({
      success: true,
      message: successMessage,
      mouvement: updatedMouvement
    });

  } catch (error) {
    if (error.code === 'P2025') {
      res.status(404).json({ error: `Mouvement avec l'id ${id} introuvable.` });
    } else {
      sendError(res, error, 'PUT /api/mouvements/:id', 'Erreur lors de la mise à jour du mouvement.');
    }
  }
});

// DELETE a movement (DELETE /:id)
router.delete('/:id', requirePermission(PERMISSIONS.STOCKS_WRITE), async (req, res) => {
  const { id } = req.params;

  try {
    const mouvementId = parseInt(id, 10);

    // Transaction : annulation de l'effet sur le stock (historisée) puis suppression.
    // Une ENTREE ne peut plus être supprimée si son retrait rendrait le stock négatif.
    // Le mouvement est relu sous verrou (cf. PUT).
    const deletedMouvement = await prisma.$transaction(async (tx) => {
      const mouvement = await verrouillerMouvement(tx, mouvementId);
      await annulerEffetMouvement(tx, mouvement, `Suppression du mouvement #${mouvementId}`);
      return tx.mouvement.delete({
        where: { id_mouvement: mouvementId },
      });
    });

    res.status(200).json({
      message: `Mouvement supprimé avec succès. Stock ajusté.`,
      deletedItem: deletedMouvement
    });
  } catch (error) {
    sendError(res, error, 'DELETE /api/mouvements/:id', 'Erreur lors de la suppression.');
  }
});

export default router;