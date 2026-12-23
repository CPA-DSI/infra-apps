//ticketRoutes.js
import express from 'express';
import prisma from '../prismaClient.js';
import { authenticateToken, ensureActiveUser, requirePermission } from '../middleware/authMiddleware.js';
import { requireTicketOwnership, isTicketAdmin } from '../middleware/ownershipMiddleware.js';
import { PERMISSIONS } from '../constants/roles.js';
import { validateIdParam } from '../middleware/validateIdParam.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { avecFiltre, filtreTickets } from '../services/societeService.js';
import { formatTicket } from '../services/ticketService.js';
import { creerInterventionDepuisFermeture, creerCommentaireFermeture, nomTechnicien, STATUTS_FERMES, InterventionError } from '../services/interventionService.js';
import { lireTypeTicket } from '../services/ticketTypes.js';
import { notifierPriseEnCharge, notifierTicketCree, notifierTicketResolu } from '../services/notificationService.js';

const router = express.Router();
router.param('id', validateIdParam);

router.use(authenticateToken, ensureActiveUser);

// Relations nécessaires à formatTicket (libellés demandeur / assigné)
const TICKET_INCLUDE = {
  materiels: { include: { local: true } },
  demandeur: { include: { materiel: true } },
  assigneA: { include: { materiel: true } },
};

const PRIORITES = ['BASSE', 'MOYENNE', 'HAUTE', 'URGENTE'];

// Statuts qu'un IT_ADMIN/DIRECTION peut choisir directement. RESOLU passe
// toujours par une clôture avec solution (PUT /:id/close ou intervention).
const STATUTS_OUVERTS = ['NOUVEAU', 'EN_COURS'];
const ERREUR_STATUT = "Le statut doit être NOUVEAU ou EN_COURS. Pour résoudre un ticket, clôturez-le avec sa solution.";

const ticketIntrouvable = (res, id) => res.status(404).json({ error: `Ticket avec ID ${id} non trouvé` });

// Type, sous-type et titre calculé (services/ticketTypes.js), ou réponse 400.
// Le titre n'est jamais pris dans la requête : il découle du type.
const lireTypeOu400 = (res, body) => {
  try {
    return lireTypeTicket(body.type, body.sous_type);
  } catch (error) {
    if (!(error instanceof InterventionError)) throw error;
    res.status(error.status).json({ error: error.message });
    return null;
  }
};

// GET /api/tickets : tous les tickets pour IT_ADMIN/DIRECTION, sinon ceux
// dont l'utilisateur est demandeur ou assigné.
router.get('/', requirePermission(PERMISSIONS.TICKETS_READ), asyncHandler(async (req, res) => {
  const userId = req.user?.id_n;

  const where = isTicketAdmin(req.user?.role)
    ? {}
    : { OR: [{ idDemandeur: userId }, { idAssigne: userId }] };

  const tickets = await prisma.ticket.findMany({
    where: avecFiltre(where, filtreTickets(req.societe)),
    // Date de fermeture seule : suffit aux statistiques (délai de résolution),
    // la solution complète reste réservée au détail du ticket.
    include: { ...TICKET_INCLUDE, fermeture: { select: { dateFermeture: true } } },
    orderBy: { dateCreation: 'desc' },
  });

  res.json(tickets.map(formatTicket));
}));

// GET /api/tickets/:id : Récupère un ticket par son ID
router.get('/:id', requirePermission(PERMISSIONS.TICKETS_READ), requireTicketOwnership, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const ticket = await prisma.ticket.findUnique({
    where: { idTicket: parseInt(id, 10) },
    include: { ...TICKET_INCLUDE, commentaires: true, fermeture: true },
  });

  if (!ticket) return ticketIntrouvable(res, id);
  res.json(formatTicket(ticket));
}));

// Numéro de ticket suivant pour l'année en cours, incrémenté atomiquement en base
// (table ticket_counter) pour éviter les doublons lors de créations simultanées.
const nextNumeroTicket = async () => {
  const currentYear = new Date().getFullYear();
  const [{ dernier_numero }] = await prisma.$queryRaw`
    INSERT INTO "ticket_counter" ("annee", "dernier_numero")
    VALUES (${currentYear}, 1)
    ON CONFLICT ("annee") DO UPDATE SET "dernier_numero" = "ticket_counter"."dernier_numero" + 1
    RETURNING "dernier_numero"`;
  return `TICK-${currentYear}-${String(dernier_numero).padStart(6, '0')}`;
};

// Vérifie le matériel rattaché à un ticket : il doit exister et ne pas être
// supprimé (suppression logique, date_suppression). Les PC en stock et les
// fiches « Sans poste » (est_actif = false) restent acceptés : c'est le seul
// matériel d'un utilisateur sans PC. Pour un USER, le matériel doit être le sien.
// Retourne { status, error }, ou null si le matériel est valide.
const validateMaterielTicket = async (materielId, user) => {
  const materiel = await prisma.materiels.findFirst({
    where: { id_materiels: materielId, date_suppression: null },
    select: { id_materiels: true, id_n: true },
  });

  if (!materiel) {
    return { status: 400, error: "Le matériel sélectionné n'existe pas ou a été supprimé." };
  }
  if (!isTicketAdmin(user?.role) && materiel.id_n !== user?.id_n) {
    return { status: 403, error: "Vous ne pouvez créer un ticket que sur votre propre matériel." };
  }
  return null;
};

// POST /api/tickets : Crée un nouveau ticket
router.post('/', requirePermission(PERMISSIONS.TICKETS_WRITE), asyncHandler(async (req, res) => {
  const {
    description,
    idMateriels,
    idDemandeur,
    statut,
    priorite,
    idAssigne,
    nomDemandeur,
    nomAssigne
  } = req.body;

  // Seuls IT_ADMIN/DIRECTION peuvent créer un ticket au nom d'un autre utilisateur ;
  // un USER voit son idDemandeur forcé à son propre id_n.
  const canImpersonate = isTicketAdmin(req.user?.role);

  // 1. Validation et conversion sécurisée des IDs
  const materielId = parseInt(idMateriels, 10);
  const demandeurId = canImpersonate ? parseInt(idDemandeur, 10) : req.user?.id_n;
  // L'assignation est gérée par la DSI : un USER ne peut pas choisir l'assigné.
  const assigneId = canImpersonate && idAssigne ? parseInt(idAssigne, 10) : null;

  // 2. Vérification de sécurité pour éviter le NaN dans Prisma
  if (isNaN(materielId) || isNaN(demandeurId)) {
    return res.status(400).json({
      error: "idMateriels et idDemandeur doivent être des nombres valides."
    });
  }

  if (canImpersonate && statut && !STATUTS_OUVERTS.includes(statut)) {
    return res.status(400).json({ error: ERREUR_STATUT });
  }

  const typeTicket = lireTypeOu400(res, req.body);
  if (!typeTicket) return;

  const materielInvalide = await validateMaterielTicket(materielId, req.user);
  if (materielInvalide) {
    return res.status(materielInvalide.status).json({ error: materielInvalide.error });
  }

  // 3. Génération automatique du numéro de ticket : TICK-{ANNEE}-{SEQUENCE:6}
  const numeroTicket = await nextNumeroTicket();

  const newTicket = await prisma.ticket.create({
    data: {
      numeroTicket,
      ...typeTicket,
      description: description,
      // Le statut est géré par la DSI : un USER crée toujours un ticket NOUVEAU
      statut: canImpersonate ? (statut || "NOUVEAU") : "NOUVEAU",
      // La priorité est fixée par la DSI à la prise en charge (PUT /:id/assign)
      priorite: canImpersonate ? (priorite || "MOYENNE") : "MOYENNE",
      // Sauvegarde des noms
      nomDemandeur: nomDemandeur || "",
      nomAssigne: canImpersonate ? (nomAssigne || "") : "",

      materiels: {
        connect: { id_materiels: materielId }
      },
      demandeur: {
        connect: { id_n: demandeurId }
      },
      // Connexion optionnelle à l'assigné
      ...(assigneId && {
        assigneA: {
          connect: { id_n: assigneId }
        }
      }),
    },
    include: TICKET_INCLUDE,
  });

  res.status(201).json(formatTicket(newTicket));
  notifierTicketCree(newTicket.idTicket, req.user?.id_n);
}));

// PUT /api/tickets/:id/assign : Prise en charge d'un ticket ouvert (réservé IT_ADMIN/DIRECTION) :
// technicien DSI et, si elle est envoyée, priorité. Un ticket NOUVEAU passe EN_COURS.
router.put('/:id/assign', requirePermission(PERMISSIONS.TICKETS_CLOSE), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { idAssigne, nomAssigne, priorite } = req.body;

  const assigneId = idAssigne ? parseInt(idAssigne, 10) : null;
  if (Number.isNaN(assigneId)) {
    return res.status(400).json({ error: "idAssigne doit être un nombre valide." });
  }
  if (priorite !== undefined && !PRIORITES.includes(priorite)) {
    return res.status(400).json({ error: `La priorité doit être l'une de : ${PRIORITES.join(', ')}.` });
  }

  const existingTicket = await prisma.ticket.findUnique({
    where: { idTicket: parseInt(id, 10) },
    select: { statut: true, idAssigne: true },
  });
  if (!existingTicket) return ticketIntrouvable(res, id);
  if (STATUTS_FERMES.includes(existingTicket.statut)) {
    return res.status(409).json({ error: "Ce ticket est fermé : il ne peut plus être assigné." });
  }

  const updateData = {
    idAssigne: assigneId,
    nomAssigne: nomAssigne !== undefined ? nomAssigne : '',
    ...(priorite && { priorite }),
    ...(assigneId && existingTicket.statut === 'NOUVEAU' && { statut: 'EN_COURS' }),
  };

  try {
    const updatedTicket = await prisma.ticket.update({
      where: { idTicket: parseInt(id, 10) },
      data: updateData,
      include: TICKET_INCLUDE,
    });
    res.json(formatTicket(updatedTicket));
    if (assigneId !== existingTicket.idAssigne) notifierPriseEnCharge(updatedTicket.idTicket, req.user?.id_n);
  } catch (error) {
    if (error.code === 'P2025') return ticketIntrouvable(res, id);
    throw error;
  }
}));

// PUT /api/tickets/:id/close : Ferme un ticket (fiche TicketFermeture, intervention de
// clôture et commentaire « 🔒 Ticket fermé », puis statut RESOLU)
// Réservé aux rôles ayant la permission tickets:close (IT_ADMIN/DIRECTION)
router.put('/:id/close', requirePermission(PERMISSIONS.TICKETS_CLOSE), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { solution, motif, dureeResolution, utilisateurBloque } = req.body;

  if (!solution || !solution.trim()) {
    return res.status(400).json({ error: "La solution est obligatoire pour fermer un ticket." });
  }
  if (utilisateurBloque !== undefined && utilisateurBloque !== null && typeof utilisateurBloque !== 'boolean') {
    return res.status(400).json({ error: "utilisateurBloque doit valoir true ou false." });
  }

  const ticketId = parseInt(id, 10);

  const existingTicket = await prisma.ticket.findUnique({
    where: { idTicket: ticketId }
  });

  if (!existingTicket) return ticketIntrouvable(res, id);

  // Résoudre l'id_n de l'utilisateur courant (fermé par)
  const user = await prisma.users.findUnique({
    where: { id_user: req.user?.userId }
  });
  if (!user) {
    return res.status(403).json({ error: "Utilisateur non autorisé à fermer ce ticket." });
  }

  const dureeMinutes = dureeResolution ? parseInt(dureeResolution, 10) : null;

  try {
    // Fermeture, intervention et changement de statut dans une même
    // transaction : pas de TicketFermeture orphelin si la suite échoue.
    const updatedTicket = await prisma.$transaction(async (tx) => {
      // Créer l'enregistrement de fermeture (contrainte unique sur ticketId)
      const fermeture = await tx.ticketFermeture.create({
        data: {
          ticketId: ticketId,
          solution: solution.trim(),
          motif: motif ? motif.trim() : null,
          dureeResolution: Number.isNaN(dureeMinutes) ? null : dureeMinutes,
          fermePar: user.id_n,
          // Conservé si l'utilisateur est supprimé un jour
          nomFermePar: await nomTechnicien(tx, user.id_n),
        }
      });

      // Trace la fermeture dans l'historique des interventions
      // (la case « l'utilisateur n'a pas pu travailler » n'est stockée que sur l'intervention)
      await creerInterventionDepuisFermeture(tx, { ticket: existingTicket, fermeture, utilisateurBloque: utilisateurBloque === true });

      // Commentaire de clôture (solution, motif) créé ici plutôt que par le
      // navigateur : jamais de ticket fermé sans son commentaire.
      await creerCommentaireFermeture(tx, {
        idTicket: ticketId, solution: fermeture.solution, motif: fermeture.motif, auteur: user.id_n,
      });

      return tx.ticket.update({
        where: { idTicket: ticketId },
        data: { statut: 'RESOLU' },
        include: { ...TICKET_INCLUDE, fermeture: true },
      });
    });

    res.json(formatTicket(updatedTicket));
    notifierTicketResolu(ticketId);
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: "Ce ticket est déjà fermé." });
    }
    if (error.code === 'P2025') return ticketIntrouvable(res, id);
    throw error;
  }
}));

// PUT /api/tickets/:id : Met à jour un ticket
router.put('/:id', requirePermission(PERMISSIONS.TICKETS_WRITE), requireTicketOwnership, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const {
      description,
      statut,
      priorite,
      idMateriels,
      idAssigne,
      nomDemandeur,
      nomAssigne
  } = req.body;

  const isAdmin = isTicketAdmin(req.user?.role);

  // Un USER ne peut modifier que le type et la description de son ticket :
  // statut, priorité, assignation, matériel et demandeur sont gérés par la DSI.
  // La solution passe par PUT /:id/close (TicketFermeture).
  if (!isAdmin) {
    const champsInterdits = ['statut', 'priorite', 'idAssigne', 'nomAssigne', 'idMateriels', 'idDemandeur', 'nomDemandeur']
      .filter(champ => req.body[champ] !== undefined);
    if (champsInterdits.length > 0) {
      return res.status(403).json({
        error: `Accès interdit : modification non autorisée des champs ${champsInterdits.join(', ')}.`
      });
    }
  }

  // Récupérer le ticket existant pour conserver les valeurs si non fournies
  const existingTicket = await prisma.ticket.findUnique({
    where: { idTicket: parseInt(id, 10) }
  });

  if (!existingTicket) return ticketIntrouvable(res, id);

  // Renvoyer le statut actuel (ticket déjà RESOLU) reste accepté
  if (isAdmin && statut && statut !== existingTicket.statut && !STATUTS_OUVERTS.includes(statut)) {
    return res.status(400).json({ error: ERREUR_STATUT });
  }

  // Type (et titre calculé) : inchangé s'il n'est pas envoyé, sinon validé comme
  // à la création. Un ancien ticket sans type garde son titre libre.
  let typeTicket = {};
  if (req.body.type !== undefined || req.body.sous_type !== undefined) {
    typeTicket = lireTypeOu400(res, req.body);
    if (!typeTicket) return;
  }

  // Préparer les données de mise à jour
  const updateData = {
    ...typeTicket,
    description: description || existingTicket.description,
    priorite: priorite || existingTicket.priorite,
  };

  if (isAdmin) {
    const materielId = idMateriels ? parseInt(idMateriels, 10) : existingTicket.idMateriels;
    if (isNaN(materielId)) {
      return res.status(400).json({ error: "idMateriels doit être un nombre valide." });
    }
    if (materielId !== existingTicket.idMateriels) {
      const materielInvalide = await validateMaterielTicket(materielId, req.user);
      if (materielInvalide) {
        return res.status(materielInvalide.status).json({ error: materielInvalide.error });
      }
    }

    Object.assign(updateData, {
      statut: statut || existingTicket.statut,
      idMateriels: materielId,
      idAssigne: idAssigne !== undefined ? (idAssigne ? parseInt(idAssigne, 10) : null) : existingTicket.idAssigne,
      // Mettre à jour les noms sauvegardés si fournis
      nomDemandeur: nomDemandeur !== undefined ? nomDemandeur : existingTicket.nomDemandeur,
      nomAssigne: nomAssigne !== undefined ? nomAssigne : existingTicket.nomAssigne,
    });
  }

  // Rouvrir un ticket (RESOLU -> NOUVEAU/EN_COURS) supprime sa fiche de
  // fermeture : sinon la contrainte unique sur ticketId fait échouer (409)
  // toute fermeture ultérieure.
  const rouverture = STATUTS_FERMES.includes(existingTicket.statut)
    && updateData.statut && !STATUTS_FERMES.includes(updateData.statut);

  try {
    const updatedTicket = await prisma.$transaction(async (tx) => {
      if (rouverture) {
        await tx.ticketFermeture.deleteMany({ where: { ticketId: existingTicket.idTicket } });
        // L'intervention de clôture est gardée (le travail et le temps passé
        // restent dans l'historique) mais ne clôture plus le ticket ; la
        // prochaine fermeture aura sa propre intervention de clôture.
        await tx.intervention.updateMany({
          where: { id_ticket: existingTicket.idTicket, cloture_ticket: true },
          data: { cloture_ticket: false },
        });
      }
      return tx.ticket.update({
        where: { idTicket: parseInt(id, 10) },
        data: updateData,
        include: TICKET_INCLUDE,
      });
    });

    res.json(formatTicket(updatedTicket));
    if (updatedTicket.idAssigne !== existingTicket.idAssigne) {
      notifierPriseEnCharge(updatedTicket.idTicket, req.user?.id_n);
    }
  } catch (error) {
    if (error.code === 'P2025') return ticketIntrouvable(res, id);
    throw error;
  }
}));

// DELETE /api/tickets/:id (réservé IT_ADMIN/DIRECTION)
router.delete('/:id', requirePermission(PERMISSIONS.TICKETS_CLOSE), asyncHandler(async (req, res) => {
  const { id } = req.params;
  try {
    await prisma.ticket.delete({
      where: { idTicket: parseInt(id, 10) },
    });
    res.status(204).send();
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({ error: `Le ticket #${id} est introuvable.` });
    }
    throw error;
  }
}));

export default router;
