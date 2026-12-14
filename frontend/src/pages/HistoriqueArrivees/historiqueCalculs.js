// historiqueCalculs.js - Calculs de l'analyse de l'historique de stock (historique_arrive)
//
// Chaque ligne d'historique porte une variation SIGNÉE (quantite_arrivee) :
// positive pour une entrée, négative pour une sortie ou une annulation
// (voir backend-Prisma/services/stockService.js). Les entrées et les sorties
// sont donc toujours séparées avant d'être additionnées.
//
// Fonctions pures, testées dans historiqueCalculs.test.js.

import dayjs from 'dayjs';

/** Règle « stock bas » identique au backend (constants/seuilsAlerte.js) : seuil null = pas d'alerte. */
export const estSousSeuil = (stock, seuil) =>
    seuil !== null && seuil !== undefined && (stock ?? 0) <= seuil;

/** Lignes de l'API → format interne. Les lignes sans produit sont ignorées. */
export const normaliserLignes = (lignes) =>
    (Array.isArray(lignes) ? lignes : [])
        .filter(item => item && item.id_produit !== null && item.id_produit !== undefined)
        .map(item => {
            const nom = item.nom_produit ?? item.produit?.nom_produit;
            return {
                id_arrivage: item.id_arrivage,
                id_produit: item.id_produit,
                nom_produit: nom && nom !== 'Produit inconnu' ? nom : `Produit #${item.id_produit}`,
                quantite_arrivee: Number(item.quantite_arrivee) || 0,
                quantite_en_stock: item.quantite_en_stock ?? item.produit?.quantite_en_stock ?? 0,
                ancienne_quantite_stock: item.ancienne_quantite_stock ?? null,
                seuil_alerte: item.seuil_alerte ?? item.produit?.seuil_alerte ?? null,
                date_arrivee: item.date_arrivee,
            };
        });

/**
 * Produits de GET /api/produits → état actuel { id_produit, nom_produit, stock_actuel, seuil_alerte }.
 * Sert au contrôle des seuils : un produit sans aucune ligne d'historique doit aussi être vu.
 */
export const normaliserProduits = (produits) =>
    (Array.isArray(produits) ? produits : [])
        .filter(p => p && p.id_produit !== null && p.id_produit !== undefined)
        .map(p => ({
            id_produit: p.id_produit,
            nom_produit: p.nom_produit || `Produit #${p.id_produit}`,
            stock_actuel: p.quantite_en_stock ?? 0,
            seuil_alerte: p.seuil_alerte ?? null,
        }));

/** Garde les lignes des `jours` derniers jours (0 = tout l'historique). */
export const filtrerParPeriode = (lignes, jours, maintenant = dayjs()) => {
    if (!jours) return lignes;
    const debut = dayjs(maintenant).subtract(jours, 'day').startOf('day').valueOf();
    return lignes.filter(item => dayjs(item.date_arrivee).valueOf() >= debut);
};

/**
 * Agrège les lignes par produit (clé : id_produit, pas le nom, qui peut changer
 * ou être partagé). Indépendant de l'ordre des lignes reçues.
 */
export const agregerParProduit = (lignes) => {
    const parProduit = new Map();
    lignes.forEach(item => {
        let produit = parProduit.get(item.id_produit);
        if (!produit) {
            produit = {
                id_produit: item.id_produit,
                nom_produit: item.nom_produit,
                entrees: 0,
                sorties: 0,          // valeur positive
                nombre_mouvements: 0,
                dernier_mouvement: null,
                stock_actuel: item.quantite_en_stock,
                seuil_alerte: item.seuil_alerte,
            };
            parProduit.set(item.id_produit, produit);
        }
        const q = item.quantite_arrivee;
        if (q > 0) produit.entrees += q;
        else produit.sorties += -q;
        produit.nombre_mouvements += 1;
        if (!produit.dernier_mouvement || dayjs(item.date_arrivee).isAfter(produit.dernier_mouvement)) {
            produit.dernier_mouvement = item.date_arrivee;
        }
    });
    return Array.from(parProduit.values());
};

/** Classement par entrées décroissantes (puis sorties), sans modifier le tableau reçu. */
export const topProduits = (agregats, n) =>
    [...agregats]
        .sort((a, b) => (b.entrees - a.entrees) || (b.sorties - a.sorties) || a.nom_produit.localeCompare(b.nom_produit))
        .slice(0, n);

/**
 * Indicateurs de la période. `tousLesProduits` (état actuel : stock_actuel, seuil_alerte)
 * sert au compteur « sous le seuil », indépendant de la période.
 */
export const calculerKpis = (lignes, tousLesProduits) => {
    let entrees = 0;
    let sorties = 0;
    let dernier = null;
    lignes.forEach(item => {
        if (item.quantite_arrivee > 0) entrees += item.quantite_arrivee;
        else sorties += -item.quantite_arrivee;
        if (!dernier || dayjs(item.date_arrivee).isAfter(dernier)) dernier = item.date_arrivee;
    });
    return {
        entrees,
        sorties,
        produitsActifs: new Set(lignes.map(item => item.id_produit)).size,
        sousSeuil: tousLesProduits.filter(p => estSousSeuil(p.stock_actuel, p.seuil_alerte)).length,
        dernierMouvement: dernier,
    };
};

/**
 * Courbe du stock d'un produit : stock après chaque mouvement
 * (ancienne_quantite_stock + variation), dans l'ordre chronologique.
 * Un dernier point « aujourd'hui » prolonge la courbe jusqu'au stock actuel.
 */
export const courbeStock = (lignes, idProduit, maintenant = dayjs()) => {
    const mouvements = lignes
        .filter(item => item.id_produit === idProduit)
        .sort((a, b) => (dayjs(a.date_arrivee).valueOf() - dayjs(b.date_arrivee).valueOf())
            || ((a.id_arrivage ?? 0) - (b.id_arrivage ?? 0)));
    if (!mouvements.length) return [];

    let stock = null;
    const points = mouvements.map(item => {
        const avant = item.ancienne_quantite_stock ?? stock ?? 0;
        stock = avant + item.quantite_arrivee;
        return { x: dayjs(item.date_arrivee).valueOf(), y: stock };
    });

    const fin = dayjs(maintenant).valueOf();
    if (fin > points[points.length - 1].x) {
        points.push({ x: fin, y: mouvements[mouvements.length - 1].quantite_en_stock });
    }
    return points;
};

/** Produits actuellement sous leur seuil, les plus critiques (stock / seuil le plus bas) d'abord. */
export const produitsSousSeuil = (agregats) =>
    agregats
        .filter(p => estSousSeuil(p.stock_actuel, p.seuil_alerte))
        .sort((a, b) => {
            const ratio = (p) => (p.seuil_alerte > 0 ? p.stock_actuel / p.seuil_alerte : 0);
            return (ratio(a) - ratio(b)) || a.nom_produit.localeCompare(b.nom_produit);
        });

/** Découpage du graphique d'activité selon la période (0 = tout l'historique). */
export const uniteIntervalle = (jours) => {
    if (!jours) return 'month';
    return jours > 30 ? 'week' : 'day';
};

/** Début de l'intervalle contenant `date`. Semaines du lundi, sans dépendre de la langue de dayjs. */
export const debutIntervalle = (date, unite) => {
    const jour = dayjs(date).startOf('day');
    if (unite === 'week') return jour.subtract((jour.day() + 6) % 7, 'day');
    if (unite === 'month') return jour.startOf('month');
    return jour;
};

/**
 * Entrées et sorties (valeurs positives) par jour, semaine ou mois.
 * Les intervalles sans mouvement sont présents avec 0, pour un axe régulier.
 * Début : début de la période, ou premier mouvement quand `jours` vaut 0.
 * @returns {{ unite: string, points: Array<{ x: number, entrees: number, sorties: number }> }}
 */
export const activiteParIntervalle = (lignes, jours, maintenant = dayjs()) => {
    const unite = uniteIntervalle(jours);
    if (!lignes.length) return { unite, points: [] };

    // reduce plutôt que Math.min(...dates) : pas de limite de taille d'historique
    let premier = Infinity;
    let dernier = dayjs(maintenant).valueOf();
    lignes.forEach(item => {
        const t = dayjs(item.date_arrivee).valueOf();
        if (t < premier) premier = t;
        if (t > dernier) dernier = t;
    });
    const debut = jours ? dayjs(maintenant).subtract(jours, 'day').startOf('day') : dayjs(premier);
    const fin = dayjs(dernier);

    const parCle = new Map();
    for (let d = debutIntervalle(debut, unite); !d.isAfter(fin); d = d.add(1, unite)) {
        parCle.set(d.valueOf(), { x: d.valueOf(), entrees: 0, sorties: 0 });
    }
    lignes.forEach(item => {
        const intervalle = parCle.get(debutIntervalle(item.date_arrivee, unite).valueOf());
        if (!intervalle) return;
        if (item.quantite_arrivee > 0) intervalle.entrees += item.quantite_arrivee;
        else intervalle.sorties += -item.quantite_arrivee;
    });
    return { unite, points: Array.from(parCle.values()) };
};

/** En dessous de ce nombre de jours de stock restant, un produit est signalé comme urgent. */
export const SEUIL_COUVERTURE_JOURS = 7;

/**
 * Nombre de jours que le stock actuel peut tenir au rythme des sorties de la période.
 * Durée observée : `jours`, ou depuis le premier mouvement quand `jours` vaut 0 (au moins 1 jour).
 * Les produits sans sortie sur la période n'ont pas de durée calculable : ils sont comptés à part.
 * @returns {{ produits: Array, sansSortie: number }} produits triés du plus urgent au moins urgent.
 */
export const calculerCouverture = (lignes, jours, maintenant = dayjs()) => {
    const fin = dayjs(maintenant).valueOf();
    let premier = fin;
    lignes.forEach(item => {
        const t = dayjs(item.date_arrivee).valueOf();
        if (t < premier) premier = t;
    });
    const dureeJours = jours || Math.max(1, (fin - premier) / 86400000);

    const agregats = agregerParProduit(lignes);
    const produits = agregats
        .filter(p => p.sorties > 0)
        .map(p => {
            const sortiesParJour = p.sorties / dureeJours;
            const stock = Math.max(0, p.stock_actuel ?? 0);
            return {
                id_produit: p.id_produit,
                nom_produit: p.nom_produit,
                stock_actuel: stock,
                sorties_par_jour: sortiesParJour,
                jours_restants: Math.round((stock / sortiesParJour) * 10) / 10,
            };
        })
        .sort((a, b) => (a.jours_restants - b.jours_restants) || a.nom_produit.localeCompare(b.nom_produit));

    return { produits, sansSortie: agregats.length - produits.length };
};
