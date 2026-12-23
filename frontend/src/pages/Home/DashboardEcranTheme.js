/**
 * DashboardEcran Theme Configuration
 * Configuration du thème pour le composant DashboardEcran
 * Thème sombre moderne 2026
 */

import { getChartTheme } from '../../styles/chartTheme';

// Couleurs du dashboard, dérivées du thème partagé des graphiques
export const getEcranTheme = () => {
    const t = getChartTheme();
    return {
        ...t,
        textMain: t.text,
        border: t.grid,
        colors: [t.primary, t.palette[5], t.palette[9], t.warning, t.secondary, t.danger, t.success, t.info],
    };
};

// Configuration des graphiques
export const ecranChartConfig = {
    pie: {
        donut: {
            size: '70%'
        },
        stroke: {
            width: 2
        }
    },
    line: {
        height: 380,
        stroke: {
            curve: 'smooth',
            width: 3
        },
        markers: {
            size: 5,
            strokeWidth: 2,
            hover: {
                size: 7
            }
        },
        grid: {
            strokeDashArray: 4
        }
    }
};

// Labels internationalisés
export const ecranLabels = {
    fr: {
        title: 'Inventaire Écrans',
        subtitle: 'Volumes par marque',
        loading: 'Chargement des données...',
        error: 'Erreur de chargement',
        retry: 'Réessayer',
        total: 'Stock Total',
        units: 'UNITÉS',
        dominantBrand: 'Marque n°1',
        ahead: 'devant',
        tieWith: 'à égalité avec',
        nearTieWith: 'quasi à égalité avec',
        totalScreens: 'Total écrans',
        concentration: 'Standardisation du parc',
        levelHigh: 'Parc homogène',
        levelMid: 'Parc assez homogène',
        levelLow: 'Parc dispersé',
        advice: 'À éviter aux prochains achats :',
        screens: 'écrans',
        ofFleet: 'du parc',
        brands: 'marques',
        smallBrands: 'marques isolées (1 ou 2 écrans chacune)',
        oneSmallBrand: '1 marque isolée (1 ou 2 écrans)',
        barChart: 'Barres par statut',
        showAll: 'Voir toutes les marques',
        showTop: 'Voir moins de marques',
        statuts: { AFFECTE: 'Affecté', EN_STOCK: 'En stock', EN_REPARATION: 'En réparation' },
        statutsNote: { AFFECTE: 'affectés', EN_STOCK: 'en stock', EN_REPARATION: 'en réparation' },
        donutChart: 'Graphique en secteurs'
    }
};

export default getEcranTheme;
