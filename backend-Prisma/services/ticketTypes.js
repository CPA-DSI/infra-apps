// services/ticketTypes.js
// Type d'un ticket : Dépannage, Installation ou Assistance (avec sous-type
// obligatoire), ou Autre. Mêmes codes que les interventions, pour que
// l'intervention de clôture reprenne le type du ticket. Le titre du ticket est
// calculé ici à partir des libellés.
import { SOUS_TYPES, InterventionError } from './interventionService.js';

export const TICKET_TYPES = ['DEPANNAGE', 'INSTALLATION', 'ASSISTANCE', 'AUTRE'];

// Libellés identiques à TYPE_CONFIG / SOUS_TYPE_CONFIG côté frontend
// (pages/Interventions/interventionConfig.js).
const LIBELLES_TYPES = {
    DEPANNAGE: 'Dépannage',
    INSTALLATION: 'Installation',
    ASSISTANCE: 'Assistance',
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
    NOUVEAU_POSTE: 'Nouveau poste',
    LOGICIEL: 'Installation logiciel',
    MISE_A_JOUR: 'Mise à jour / Upgrade',
    PERIPHERIQUE: 'Périphérique',
    RESEAU: 'Réseau',
    SERVEUR_INFRA: 'Serveur / Infrastructure',
    SECURITE: 'Sécurité',
    SALLE_REUNION: 'Salle de réunion',
    // Assistance
    AIDE_BUREAUTIQUE: 'Bureautique',
    AIDE_MESSAGERIE_AGENDA: 'Messagerie / Agenda',
    COLLABORATION_VISIO: 'Travail collaboratif / Visio',
    FICHIERS_PARTAGES: 'Fichiers et dossiers',
    LOGICIEL_METIER: 'Logiciel métier',
    PARAMETRAGE_POSTE: 'Paramétrage du poste',
    IMPRESSION_NUMERISATION: 'Impression / Numérisation',
    NAVIGATEUR_INTERNET: 'Navigateur / Internet',
    MOBILE_TABLETTE: 'Smartphone / Tablette',
    SENSIBILISATION_SECURITE: 'Sécurité / Bonnes pratiques',
    ACCUEIL_FORMATION: 'Accueil / Formation',
    QUESTION_CONSEIL: 'Question / Conseil',
};

// Titre affiché d'un ticket typé : « Dépannage – Imprimante / Scanner », « Autre ».
export const titreTicket = (type, sousType) =>
    sousType ? `${LIBELLES_TYPES[type]} – ${LIBELLES_SOUS_TYPES[sousType]}` : LIBELLES_TYPES[type];

/**
 * Valide le type et le sous-type d'un ticket et calcule son titre.
 * @returns {{ type: string, sous_type: string|null, titre: string }}
 * @throws {InterventionError} type absent ou invalide, sous-type manquant ou d'un autre type
 */
export const lireTypeTicket = (type, sousType) => {
    if (!TICKET_TYPES.includes(type)) {
        throw new InterventionError(`Le type du ticket est obligatoire (attendu : ${TICKET_TYPES.join(', ')}).`);
    }
    const autorises = SOUS_TYPES[type];
    if (!autorises) return { type, sous_type: null, titre: titreTicket(type, null) };
    if (!autorises.includes(sousType)) {
        throw new InterventionError(`Sous-type obligatoire pour ${type} (attendu : ${autorises.join(', ')}).`);
    }
    return { type, sous_type: sousType, titre: titreTicket(type, sousType) };
};
