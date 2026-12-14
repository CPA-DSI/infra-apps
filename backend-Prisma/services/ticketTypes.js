// services/ticketTypes.js
// Type d'un ticket : Dépannage (tous ses sous-types), Installation (sous-type
// « Installation logiciel » seulement) ou Autre (sans sous-type). Mêmes codes que
// les interventions, pour que l'intervention de clôture reprenne le type du
// ticket ; les autres types et sous-types restent réservés aux interventions.
// Le titre du ticket est calculé ici à partir des libellés.
import { SOUS_TYPES, InterventionError } from './interventionService.js';

// Sous-types autorisés par type (null : type sans sous-type). Liste identique à
// TICKET_SOUS_TYPES côté frontend (pages/Tickets/ticketConfig.js).
export const TICKET_SOUS_TYPES = {
    DEPANNAGE: SOUS_TYPES.DEPANNAGE,
    INSTALLATION: ['LOGICIEL'],
    AUTRE: null,
};
export const TICKET_TYPES = Object.keys(TICKET_SOUS_TYPES);

// Libellés identiques à TYPE_CONFIG / SOUS_TYPE_CONFIG côté frontend
// (pages/Interventions/interventionConfig.js).
const LIBELLES_TYPES = {
    DEPANNAGE: 'Dépannage',
    INSTALLATION: 'Installation',
    AUTRE: 'Autre',
};

const LIBELLES_SOUS_TYPES = {
    // Dépannage
    MATERIEL_POSTE: 'Matériel – Poste de travail',
    IMPRIMANTE_SCANNER: 'Imprimante / Scanner',
    RESEAU_CONNEXION: 'Réseau / Connexion',
    SYSTEME: "Système d'exploitation",
    BUREAUTIQUE: 'Bureautique',
    MESSAGERIE: 'Messagerie',
    COMPTE_ACCES: 'Compte / Accès',
    SERVEUR_PARTAGE: 'Serveur / Partage',
    // Installation
    LOGICIEL: 'Installation logiciel',
};

// Titre affiché d'un ticket typé : « Dépannage – Imprimante / Scanner », « Autre ».
export const titreTicket = (type, sousType) =>
    sousType ? `${LIBELLES_TYPES[type]} – ${LIBELLES_SOUS_TYPES[sousType]}` : LIBELLES_TYPES[type];

/**
 * Valide le type et le sous-type d'un ticket et calcule son titre.
 * @returns {{ type: string, sous_type: string|null, titre: string }}
 * @throws {InterventionError} type absent ou non proposé dans un ticket,
 *   sous-type manquant ou non autorisé pour ce type
 */
export const lireTypeTicket = (type, sousType) => {
    if (!TICKET_TYPES.includes(type)) {
        throw new InterventionError(`Le type du ticket est obligatoire (attendu : ${TICKET_TYPES.join(', ')}).`);
    }
    const autorises = TICKET_SOUS_TYPES[type];
    if (!autorises) return { type, sous_type: null, titre: titreTicket(type, null) };
    if (!autorises.includes(sousType)) {
        throw new InterventionError(`Sous-type obligatoire pour ${type} dans un ticket (attendu : ${autorises.join(', ')}).`);
    }
    return { type, sous_type: sousType, titre: titreTicket(type, sousType) };
};
