import dayjs from 'dayjs';
import {
    normaliserLignes, normaliserProduits, filtrerParPeriode, agregerParProduit, topProduits,
    calculerKpis, courbeStock, produitsSousSeuil, estSousSeuil,
    uniteIntervalle, debutIntervalle, activiteParIntervalle, calculerCouverture,
} from './historiqueCalculs';

const MAINTENANT = dayjs('2026-11-30T12:00:00');

// Forme renvoyée par GET /api/historique_arrive (ordre : date décroissante)
const ligne = (id_arrivage, id_produit, quantite_arrivee, date, extra = {}) => ({
    id_arrivage,
    id_produit,
    quantite_arrivee,
    date_arrivee: date,
    nom_produit: `Produit ${id_produit}`,
    quantite_en_stock: 0,
    ancienne_quantite_stock: null,
    seuil_alerte: null,
    ...extra,
});

describe('normaliserLignes', () => {
    test('garde un stock à 0 et nomme les produits inconnus par leur id', () => {
        const [l] = normaliserLignes([
            ligne(1, 7, 5, '2026-11-01', { nom_produit: 'Produit inconnu', quantite_en_stock: 0, ancienne_quantite_stock: 0 }),
        ]);
        expect(l.nom_produit).toBe('Produit #7');
        expect(l.ancienne_quantite_stock).toBe(0);
        expect(l.quantite_en_stock).toBe(0);
    });

    test('ignore les lignes sans produit et accepte une réponse non tableau', () => {
        expect(normaliserLignes([{ id_arrivage: 1, quantite_arrivee: 3 }])).toEqual([]);
        expect(normaliserLignes(null)).toEqual([]);
    });
});

describe('normaliserProduits', () => {
    test('état actuel des produits, stock et seuil absents gérés', () => {
        expect(normaliserProduits([
            { id_produit: 2, nom_produit: 'Toner', quantite_en_stock: 0, seuil_alerte: 2 },
            { id_produit: 3, nom_produit: '', quantite_en_stock: null, seuil_alerte: null },
            { nom_produit: 'Sans id' },
        ])).toEqual([
            { id_produit: 2, nom_produit: 'Toner', stock_actuel: 0, seuil_alerte: 2 },
            { id_produit: 3, nom_produit: 'Produit #3', stock_actuel: 0, seuil_alerte: null },
        ]);
        expect(normaliserProduits(undefined)).toEqual([]);
    });

    test('un produit sans historique à 0 sous son seuil est compté', () => {
        const produits = normaliserProduits([{ id_produit: 2, nom_produit: 'Toner', quantite_en_stock: 0, seuil_alerte: 2 }]);
        expect(produitsSousSeuil(produits).map(p => p.nom_produit)).toEqual(['Toner']);
        expect(calculerKpis([], produits).sousSeuil).toBe(1);
    });
});

describe('filtrerParPeriode', () => {
    const lignes = normaliserLignes([
        ligne(1, 1, 1, '2026-11-29T08:00:00'),
        ligne(2, 1, 1, '2026-11-23T00:00:00'),
        ligne(3, 1, 1, '2026-11-22T23:59:00'),
    ]);

    test('7 jours : depuis le début du jour J-7', () => {
        expect(filtrerParPeriode(lignes, 7, MAINTENANT).map(l => l.id_arrivage)).toEqual([1, 2]);
    });

    test('0 : tout l\'historique', () => {
        expect(filtrerParPeriode(lignes, 0, MAINTENANT)).toHaveLength(3);
    });
});

describe('agregerParProduit', () => {
    test('sépare entrées et sorties (quantités signées)', () => {
        const [p] = agregerParProduit(normaliserLignes([
            ligne(3, 1, -4, '2026-11-20'),
            ligne(2, 1, 10, '2026-11-10'),
            ligne(1, 1, -1, '2026-11-01'),
        ]));
        expect(p.entrees).toBe(10);
        expect(p.sorties).toBe(5);
        expect(p.nombre_mouvements).toBe(3);
    });

    test('dernier mouvement = date la plus récente, quel que soit l\'ordre reçu', () => {
        const lignes = normaliserLignes([
            ligne(2, 1, 1, '2026-11-20'),
            ligne(1, 1, 1, '2026-11-01'),
        ]);
        expect(agregerParProduit(lignes)[0].dernier_mouvement).toBe('2026-11-20');
        expect(agregerParProduit([...lignes].reverse())[0].dernier_mouvement).toBe('2026-11-20');
    });

    test('regroupe par id_produit : deux produits homonymes restent séparés', () => {
        const agregats = agregerParProduit(normaliserLignes([
            ligne(1, 1, 2, '2026-11-01', { nom_produit: 'Câble' }),
            ligne(2, 2, 3, '2026-11-01', { nom_produit: 'Câble' }),
        ]));
        expect(agregats).toHaveLength(2);
    });
});

describe('topProduits', () => {
    test('trie par entrées décroissantes sans modifier le tableau reçu', () => {
        const agregats = [
            { nom_produit: 'A', entrees: 1, sorties: 0 },
            { nom_produit: 'B', entrees: 5, sorties: 0 },
            { nom_produit: 'C', entrees: 3, sorties: 0 },
        ];
        expect(topProduits(agregats, 2).map(p => p.nom_produit)).toEqual(['B', 'C']);
        expect(agregats.map(p => p.nom_produit)).toEqual(['A', 'B', 'C']);
    });
});

describe('calculerKpis', () => {
    test('totaux entrées / sorties, produits actifs et produits sous le seuil', () => {
        const lignes = normaliserLignes([
            ligne(3, 2, -2, '2026-11-25', { quantite_en_stock: 5, seuil_alerte: 3 }),
            ligne(2, 1, 8, '2026-11-20', { quantite_en_stock: 2, seuil_alerte: 3 }),
            ligne(1, 1, -1, '2026-11-01', { quantite_en_stock: 2, seuil_alerte: 3 }),
        ]);
        const kpis = calculerKpis(lignes, agregerParProduit(lignes));
        expect(kpis).toEqual({
            entrees: 8,
            sorties: 3,
            produitsActifs: 2,
            sousSeuil: 1,
            dernierMouvement: '2026-11-25',
        });
    });
});

describe('courbeStock', () => {
    test('stock après chaque mouvement, ordre chronologique, prolongé jusqu\'à aujourd\'hui', () => {
        const lignes = normaliserLignes([
            ligne(3, 1, -3, '2026-11-20', { ancienne_quantite_stock: 12, quantite_en_stock: 9 }),
            ligne(2, 1, 10, '2026-11-10', { ancienne_quantite_stock: 2, quantite_en_stock: 9 }),
            ligne(9, 2, 50, '2026-11-15', { ancienne_quantite_stock: 0 }),
        ]);
        expect(courbeStock(lignes, 1, MAINTENANT)).toEqual([
            { x: dayjs('2026-11-10').valueOf(), y: 12 },
            { x: dayjs('2026-11-20').valueOf(), y: 9 },
            { x: MAINTENANT.valueOf(), y: 9 },
        ]);
    });

    test('sans ancien stock connu, enchaîne depuis le point précédent', () => {
        const lignes = normaliserLignes([
            ligne(2, 1, 4, '2026-11-20'),
            ligne(1, 1, 5, '2026-11-10'),
        ]);
        expect(courbeStock(lignes, 1, MAINTENANT).slice(0, 2).map(p => p.y)).toEqual([5, 9]);
    });

    test('produit sans mouvement : courbe vide', () => {
        expect(courbeStock([], 1, MAINTENANT)).toEqual([]);
    });
});

describe('seuils', () => {
    test('estSousSeuil suit la règle du backend', () => {
        expect(estSousSeuil(3, 3)).toBe(true);
        expect(estSousSeuil(4, 3)).toBe(false);
        expect(estSousSeuil(0, 0)).toBe(true);
        expect(estSousSeuil(0, null)).toBe(false);
    });

    test('produitsSousSeuil : les plus critiques d\'abord', () => {
        const agregats = [
            { nom_produit: 'A', stock_actuel: 2, seuil_alerte: 3 },
            { nom_produit: 'B', stock_actuel: 10, seuil_alerte: 100 },
            { nom_produit: 'C', stock_actuel: 9, seuil_alerte: 3 },
            { nom_produit: 'D', stock_actuel: 0, seuil_alerte: null },
        ];
        expect(produitsSousSeuil(agregats).map(p => p.nom_produit)).toEqual(['B', 'A']);
    });
});


describe('activiteParIntervalle', () => {
    test('découpage selon la période', () => {
        expect(uniteIntervalle(7)).toBe('day');
        expect(uniteIntervalle(30)).toBe('day');
        expect(uniteIntervalle(90)).toBe('week');
        expect(uniteIntervalle(0)).toBe('month');
    });

    test('semaine : commence le lundi', () => {
        // 30/11/2026 est un lundi, 06/12/2026 un dimanche
        expect(debutIntervalle('2026-12-06T15:00:00', 'week').format('YYYY-MM-DD')).toBe('2026-11-30');
        expect(debutIntervalle('2026-11-30T08:00:00', 'week').format('YYYY-MM-DD')).toBe('2026-11-30');
    });

    test('7 jours : un point par jour, jours sans mouvement à 0, entrées et sorties séparées', () => {
        const lignes = normaliserLignes([
            ligne(3, 1, -2, '2026-11-29T10:00:00'),
            ligne(2, 2, 5, '2026-11-29T09:00:00'),
            ligne(1, 1, 3, '2026-11-24T09:00:00'),
        ]);
        const { unite, points } = activiteParIntervalle(lignes, 7, MAINTENANT);
        expect(unite).toBe('day');
        expect(points).toHaveLength(8); // du 23/11 au 30/11 inclus
        expect(points[0].x).toBe(dayjs('2026-11-23').valueOf());
        expect(points.find(p => p.x === dayjs('2026-11-24').valueOf())).toMatchObject({ entrees: 3, sorties: 0 });
        expect(points.find(p => p.x === dayjs('2026-11-29').valueOf())).toMatchObject({ entrees: 5, sorties: 2 });
        expect(points.reduce((s, p) => s + p.entrees + p.sorties, 0)).toBe(10);
    });

    test('tout l\'historique : par mois, depuis le premier mouvement', () => {
        const lignes = normaliserLignes([
            ligne(2, 1, -4, '2026-11-05'),
            ligne(1, 1, 10, '2026-09-15'),
        ]);
        const { unite, points } = activiteParIntervalle(lignes, 0, MAINTENANT);
        expect(unite).toBe('month');
        expect(points.map(p => dayjs(p.x).format('YYYY-MM'))).toEqual(['2026-09', '2026-10', '2026-11']);
        expect(points.map(p => [p.entrees, p.sorties])).toEqual([[10, 0], [0, 0], [0, 4]]);
    });

    test('sans mouvement : aucun point', () => {
        expect(activiteParIntervalle([], 30, MAINTENANT)).toEqual({ unite: 'day', points: [] });
    });
});

describe('calculerCouverture', () => {
    test('jours restants = stock actuel / sorties moyennes par jour, les plus urgents d\'abord', () => {
        const lignes = normaliserLignes([
            ligne(4, 1, -20, '2026-11-25', { quantite_en_stock: 10 }), // 20 sorties / 10 j = 2 par jour → 5 j
            ligne(3, 2, -5, '2026-11-25', { quantite_en_stock: 50 }),  // 0,5 par jour → 100 j
            ligne(2, 2, 30, '2026-11-24', { quantite_en_stock: 50 }),
            ligne(1, 3, 8, '2026-11-24', { quantite_en_stock: 8 }),    // aucune sortie
        ]);
        const { produits, sansSortie } = calculerCouverture(lignes, 10, MAINTENANT);
        expect(produits.map(p => [p.id_produit, p.jours_restants])).toEqual([[1, 5], [2, 100]]);
        expect(produits[0].sorties_par_jour).toBe(2);
        expect(sansSortie).toBe(1);
    });

    test('stock épuisé ou négatif : 0 jour restant', () => {
        const lignes = normaliserLignes([ligne(1, 1, -3, '2026-11-25', { quantite_en_stock: -2 })]);
        expect(calculerCouverture(lignes, 30, MAINTENANT).produits[0]).toMatchObject({ stock_actuel: 0, jours_restants: 0 });
    });

    test('tout l\'historique : durée depuis le premier mouvement', () => {
        const lignes = normaliserLignes([
            ligne(2, 1, -10, '2026-11-20T12:00:00', { quantite_en_stock: 30 }),
            ligne(1, 1, 40, '2026-11-10T12:00:00', { quantite_en_stock: 30 }),
        ]);
        // 10 sorties sur 20 jours = 0,5 par jour → 60 jours
        expect(calculerCouverture(lignes, 0, MAINTENANT).produits[0].jours_restants).toBe(60);
    });

    test('sans mouvement : liste vide', () => {
        expect(calculerCouverture([], 30, MAINTENANT)).toEqual({ produits: [], sansSortie: 0 });
    });
});
