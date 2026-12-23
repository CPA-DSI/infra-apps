// services/societeService.js
// Sélecteur RFC / CPA de la barre du haut : le front envoie la société choisie
// dans l'en-tête X-Societe ; absente ou invalide, toutes les données sont
// renvoyées (« Tous »). La société d'une donnée est celle de son local
// (locaux.societe) : celui du poste pour un matériel, un ticket ou un
// utilisateur ; celui de l'intervention, de son poste, des PC qu'elle a
// touchés ou du poste de son bénéficiaire pour une intervention.
// Le stock (produits, mouvements) et les documents sont communs aux deux sociétés.
import { Prisma } from '@prisma/client';

export const SOCIETES = ['RFC', 'CPA'];
export const SOCIETE_HEADER = 'X-Societe';

// Sites CPA : règle de l'import (adresse principale @experts-cpa.com) et
// société donnée par défaut à un local créé par l'import ; les autres sont RFC.
export const SITES_CPA = ['MATURA', 'MADAFIT', 'ANTSIRABE'];

/** Société d'un local d'après son nom : CPA pour les sites CPA, RFC sinon. */
export const societeDuSite = (nomLocal) => (
    SITES_CPA.includes(String(nomLocal ?? '').trim().toUpperCase()) ? 'CPA' : 'RFC'
);

/** 'RFC' ou 'CPA', sinon null (toutes les sociétés). */
export const lireSociete = (valeur) => {
    const societe = String(valeur ?? '').trim().toUpperCase();
    return SOCIETES.includes(societe) ? societe : null;
};

/** Range dans req.societe la société demandée par l'en-tête X-Societe. */
export const societeMiddleware = (req, res, next) => {
    req.societe = lireSociete(req.get(SOCIETE_HEADER));
    next();
};

/** Ajoute un filtre à une clause where sans écraser ses propres OR / AND. */
export const avecFiltre = (where, filtre) => (filtre ? { AND: [where ?? {}, filtre] } : (where ?? {}));

const parLocal = (societe) => ({ local: { societe } });

/** Matériels (postes) : société de leur local. */
export const filtreMateriels = (societe) => (societe ? parLocal(societe) : null);

/** Tickets : société du local du poste concerné. */
export const filtreTickets = (societe) => (societe ? { materiels: parLocal(societe) } : null);

/** Utilisateurs : société du local de leur poste (sans poste : « Tous » seulement). */
export const filtreUsers = (societe) => (societe ? { materiel: parLocal(societe) } : null);

/** Adresses e-mail : celles des utilisateurs de la société. */
export const filtreUserEmails = (societe) => (societe ? { user: filtreUsers(societe) } : null);

/** Écrans : société du poste qui les porte ; ceux sans poste (stock) restent communs. */
export const filtreEcrans = (societe) => (societe
    ? { OR: [{ id_materiels: null }, { materiel: parLocal(societe) }] }
    : null);

/**
 * Interventions : local de l'intervention collective, poste concerné, PC relevés
 * (portée équipe ou globale) ou, à défaut, poste du bénéficiaire (assistance).
 */
export const filtreInterventions = (societe) => (societe
    ? {
        OR: [
            parLocal(societe),
            { materiel: parLocal(societe) },
            { postes: { some: { materiel: parLocal(societe) } } },
            { beneficiaire: { materiel: parLocal(societe) } },
        ],
    }
    : null);

/** Fragment SQL « AND <alias>.societe = … » pour les requêtes brutes joignant locaux. */
export const sqlSociete = (societe, alias = 'l') => (societe
    ? Prisma.sql`AND ${Prisma.raw(`${alias}.societe`)}::text = ${societe}`
    : Prisma.empty);
