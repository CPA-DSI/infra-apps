// Configuration statique du DataTable (react-data-table-component) de la page Matériels.

import { tableStyles, stickyHeadRow, compactColumns } from '../../styles/dataTableTheme';

// Le tableau défile avec la page (pas de fixedHeader) : l'en-tête colle
// juste sous la navbar fixe (cf. stickyHeadRow et --navbar-height).
export const materielsTableStyles = tableStyles({ ...stickyHeadRow, ...compactColumns });

// États physiques d'un PC (materiels.etat_pc), dans l'ordre d'affichage.
// Même liste que ETATS_PHYSIQUES côté backend (affectationService).
export const ETATS_PHYSIQUES = ['Très Bon', 'Bon', 'Moyen', 'Mauvais', 'HS'];

// Badges d'état physique (aussi utilisés par Home/UserMaterielCard) : la
// couleur est portée par la tonalité (styles/tones.css).
export const statusConfig = {
    'Très Bon':   { emoji: '✅', tone: 'success' },
    'Bon':        { emoji: '👍', tone: 'info' },
    'Moyen':      { emoji: '⚠️', tone: 'warning' },
    'Mauvais':    { emoji: '❗', tone: 'rose' },
    'HS':         { emoji: '❌', tone: 'danger' },
};

// Options des formulaires (ajout / modification).
export const etatPhysiqueOptions = ETATS_PHYSIQUES.map(etat => ({
    value: etat,
    label: `${statusConfig[etat].emoji} ${etat}`,
}));

// Système installé (materiels.systeme) ; vide = non renseigné.
// Même liste que SYSTEMES côté backend (etatParcService).
export const SYSTEMES = ['Windows 10', 'Windows 11', 'Autre'];
export const systemeOptions = SYSTEMES.map(systeme => ({ value: systeme, label: systeme }));

// Autonomie de la batterie (materiels.etat_batterie) ; vide = non renseigné ou PC
// fixe. Le serveur en lit les heures (lireBatterie, etatParcService) : 0H = à
// remplacer, moins de 30 mn = faible.
export const ETATS_BATTERIE = ['0H', 'Moins de 30 mn', 'Plus de 1H', 'Plus de 2H', 'Plus de 3H'];
export const batterieOptions = ETATS_BATTERIE.map(etat => ({ value: etat, label: etat }));

// Badges de système dans le tableau : Windows 10 n'est plus mis à jour
// (octobre 2025), d'où la tonalité d'alerte.
export const systemeConfig = {
    'Windows 11': { tone: 'success', windows: true, aide: 'Windows 11' },
    'Windows 10': { tone: 'warning', windows: true, aide: 'Windows 10 : plus mis à jour depuis octobre 2025' },
    'Autre':      { tone: 'neutral', windows: false, aide: 'Autre système' },
};

// Statut d'un poste, déduit de l'affectation (cf. getStatut dans Materiels.js).
export const statutConfig = {
    'Affecté':    { emoji: '👤' },
    'Stock':      { emoji: '📥' },
    'Sans poste': { emoji: '🚫' },
};
