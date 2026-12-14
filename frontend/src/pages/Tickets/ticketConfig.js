import {
  FaInfoCircle, FaClock, FaCheckCircle, FaArchive,
  FaFlag, FaExclamationTriangle, FaStarHalfAlt, FaStar,
} from 'react-icons/fa';
import {
  TYPE_CONFIG, SOUS_TYPE_CONFIG, OPTIONS_TYPE_SOUS_TYPE, lireTypeSousType, libelleSousType,
} from '../Interventions/interventionConfig';

// Statuts et priorités des tickets : libellé, icône et tonalité
// (les couleurs sont portées par styles/tones.css).
export const STATUS_CONFIG = {
  NOUVEAU:    { label: 'Nouveau',    tone: 'info',    icon: FaInfoCircle },
  EN_COURS:   { label: 'En cours',   tone: 'warning', icon: FaClock },
  RESOLU:     { label: 'Résolu',     tone: 'success', icon: FaCheckCircle },
  FERME:      { label: 'Fermé',      tone: 'neutral', icon: FaArchive },
  // Anciens statuts, encore affichables dans le détail d'un ticket
  CLOS:       { label: 'Clos',       tone: 'success', icon: FaCheckCircle },
  EN_ATTENTE: { label: 'En attente', tone: 'neutral', icon: FaArchive },
};

/** Statuts actifs (filtres, statistiques). */
export const TICKET_STATUSES = ['NOUVEAU', 'EN_COURS', 'RESOLU', 'FERME'];

export const PRIORITY_CONFIG = {
  HAUTE:   { label: 'Haute',   tone: 'orange',  icon: FaFlag },
  URGENTE: { label: 'Urgente', tone: 'danger',  icon: FaExclamationTriangle },
  MOYENNE: { label: 'Moyenne', tone: 'warning', icon: FaStarHalfAlt },
  BASSE:   { label: 'Basse',   tone: 'neutral', icon: FaStar },
};

// Types d'un ticket : sous-ensemble des types d'intervention (mêmes codes, pour
// que l'intervention de clôture reprenne le type du ticket). Dépannage,
// Installation et Assistance exigent un sous-type. Liste identique à
// TICKET_TYPES du backend (services/ticketTypes.js), qui calcule le titre.
export const TICKET_TYPES = ['DEPANNAGE', 'INSTALLATION', 'ASSISTANCE', 'AUTRE'];

export const OPTIONS_TYPE_TICKET = OPTIONS_TYPE_SOUS_TYPE
  .filter(option => TICKET_TYPES.includes(lireTypeSousType(option.value).type));

/**
 * Type d'un ticket pour l'affichage : pastille du type (libellé, tonalité) et
 * libellé du sous-type. null pour un ancien ticket sans type (afficher son titre).
 */
export const typeTicket = (ticket) => {
  const cfg = TYPE_CONFIG[ticket?.type];
  if (!cfg) return null;
  return {
    label: cfg.label,
    tone: cfg.tone,
    sousType: libelleSousType(ticket.type, ticket.sous_type),
    exemples: SOUS_TYPE_CONFIG[ticket.type]?.[ticket.sous_type]?.exemples || null,
  };
};
