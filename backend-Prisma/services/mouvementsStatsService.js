// backend-Prisma/services/mouvementsStatsService.js
//
// Statistiques des mouvements de stock par produit, en distinguant : ENTREE
// (création / stock initial), ENTREE_QUANTITE (entrée ajustement), SORTIE, et
// les corrections de stock en sortie (SORTIE « Correction de stock… »), comptées
// à part comme dans le bilan des arrivées : ce ne sont pas des distributions.

import { sensMouvement } from './stockService.js';

// Motif des ajustements créés par l'ancien outil quand les sorties d'un produit
// dépassaient ses entrées (« Ajustement automatique », arrivés par l'import Excel).
// Ils corrigent un stock devenu négatif : ce ne sont pas des réceptions.
export const MOTIF_AJUSTEMENT_AUTO = 'Ajustement automatique';
// Motif des corrections d'inventaire arrivées par l'import Excel (« Correction de
// stock 22/12/2026 », remarque « Écart après import… ») : elles ramènent le stock
// au comptage. Ni réceptions (en entrée) ni distributions (en sortie).
export const MOTIF_CORRECTION_STOCK = 'Correction de stock';

const commencePar = (motif, prefixe) => typeof motif === 'string'
    && motif.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .startsWith(prefixe.toLowerCase());
export const estAjustementAuto = (motif) => commencePar(motif, MOTIF_AJUSTEMENT_AUTO);
export const estCorrectionStock = (motif) => commencePar(motif, MOTIF_CORRECTION_STOCK);
/** Mouvement hors bilan : ajustement automatique ou correction de stock. */
export const estAjustement = (motif) => estAjustementAuto(motif) || estCorrectionStock(motif);
// Préfixes de ces motifs, pour les filtres Prisma (startsWith, insensible à la casse)
export const MOTIFS_AJUSTEMENT = [MOTIF_AJUSTEMENT_AUTO, MOTIF_CORRECTION_STOCK];

// Type de mouvement (et motif) → clé des totaux. Un type inconnu n'est pas compté.
export function categorieMouvement(typeMouvement, motif) {
    const type = typeMouvement ? String(typeMouvement).trim().toUpperCase() : '';
    if (type === 'ENTREE') return 'entrees';
    if (type === 'ENTREE_QUANTITE') return 'ajustements';
    if (type === 'SORTIE') return estCorrectionStock(motif) ? 'corrections' : 'sorties';
    return null;
}

const totauxVides = () => ({ entrees: 0, ajustements: 0, sorties: 0, corrections: 0 });
const moisVides = () => Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, ...totauxVides() }));

/** Année "AAAA" entre 1900 et 2100, sinon null. */
export function parseAnnee(valeur) {
    const annee = /^\d{4}$/.test(String(valeur ?? '')) ? Number(valeur) : NaN;
    return annee >= 1900 && annee <= 2100 ? annee : null;
}

const bornesAnnee = (annee) => ({
    gte: new Date(Date.UTC(annee, 0, 1)),
    // borne haute exclusive : le 1er janvier N+1 n'appartient pas à l'année N
    lt: new Date(Date.UTC(annee + 1, 0, 1)),
});

const versDateIso = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * Ajoute un mouvement aux totaux et au mois correspondant.
 */
function cumuler(cible, mouvement) {
    const categorie = categorieMouvement(mouvement.type_mouvement, mouvement.motif);
    if (!categorie) return;
    const quantite = Number(mouvement.quantite) || 0;
    cible.totaux[categorie] += quantite;
    cible.mois[new Date(mouvement.date_mouvement).getUTCMonth()][categorie] += quantite;
}

/**
 * Regroupe les mouvements d'une année par produit. Résultat trié du produit le
 * plus mouvementé au moins mouvementé (puis par nom).
 */
export function agregerMouvementsParProduit(mouvements) {
    const parProduit = new Map();
    for (const m of mouvements) {
        if (!categorieMouvement(m.type_mouvement)) continue;
        let ligne = parProduit.get(m.id_produit);
        if (!ligne) {
            ligne = {
                id_produit: m.id_produit,
                nom_produit: m.produits?.nom_produit || `Produit #${m.id_produit}`,
                quantite_en_stock: m.produits?.quantite_en_stock ?? 0,
                seuil_alerte: m.produits?.seuil_alerte ?? null,
                totaux: totauxVides(),
                mois: moisVides(),
            };
            parProduit.set(m.id_produit, ligne);
        }
        cumuler(ligne, m);
    }
    const volume = ({ totaux: t }) => t.entrees + t.ajustements + t.sorties + t.corrections;
    return [...parProduit.values()]
        .sort((a, b) => (volume(b) - volume(a)) || a.nom_produit.localeCompare(b.nom_produit));
}

/**
 * Stock après chaque mouvement, en remontant depuis le stock actuel.
 * `mouvements` : tous les mouvements du produit, du plus ancien au plus récent.
 * Renvoie une Map id_mouvement → stock juste après ce mouvement.
 *
 * Une correction manuelle du stock (fiche produit) n'est pas un mouvement :
 * les valeurs antérieures à une telle correction sont alors approximatives.
 */
export function calculerStockApres(mouvements, stockActuel) {
    const resultat = new Map();
    let stock = Number(stockActuel) || 0;
    for (let i = mouvements.length - 1; i >= 0; i--) {
        const m = mouvements[i];
        resultat.set(m.id_mouvement, stock);
        stock -= sensMouvement(m.type_mouvement) * (Number(m.quantite) || 0);
    }
    return resultat;
}

/** GET /mouvements/produits/stats/:year */
export async function statsProduitsAnnee(prisma, annee) {
    const mouvements = await prisma.mouvement.findMany({
        where: { date_mouvement: bornesAnnee(annee) },
        select: {
            id_produit: true, date_mouvement: true, type_mouvement: true, quantite: true, motif: true,
            produits: { select: { nom_produit: true, quantite_en_stock: true, seuil_alerte: true } },
        },
    });
    return { annee, produits: agregerMouvementsParProduit(mouvements) };
}

/**
 * GET /mouvements/produit/:id/historique?annee=AAAA
 * Renvoie null si le produit n'existe pas.
 */
export async function historiqueProduit(prisma, idProduit, annee) {
    const produit = await prisma.produits.findUnique({
        where: { id_produit: idProduit },
        select: { id_produit: true, nom_produit: true, quantite_en_stock: true, seuil_alerte: true },
    });
    if (!produit) return null;

    // Tous les mouvements du produit : le stock après un mouvement dépend aussi
    // de ceux des années suivantes.
    const tous = await prisma.mouvement.findMany({
        where: { id_produit: idProduit },
        orderBy: [{ date_mouvement: 'asc' }, { id_mouvement: 'asc' }],
        select: {
            id_mouvement: true, date_mouvement: true, type_mouvement: true, quantite: true,
            nom_utilisateur: true, nom_saisi_par: true, motif: true, remarque: true,
            localSource: { select: { nom_local: true } },
            localDestination: { select: { nom_local: true } },
        },
    });
    const stockApres = calculerStockApres(tous, produit.quantite_en_stock);
    const stockActuel = Number(produit.quantite_en_stock) || 0;
    // Stock au 1er janvier : le stock actuel moins tout ce qui a bougé depuis
    // (approximatif si le stock a été corrigé à la main sur la fiche produit)
    const debutAnnee = bornesAnnee(annee).gte;
    const stockDebut = tous
        .filter(m => new Date(m.date_mouvement) >= debutAnnee)
        .reduce((stock, m) => stock - sensMouvement(m.type_mouvement) * (Number(m.quantite) || 0), stockActuel);

    const cible = { totaux: totauxVides(), mois: moisVides() };
    const mouvements = [];
    for (const m of tous) {
        if (new Date(m.date_mouvement).getUTCFullYear() !== annee) continue;
        const categorie = categorieMouvement(m.type_mouvement, m.motif);
        if (!categorie) continue;
        cumuler(cible, m);
        mouvements.push({
            id_mouvement: m.id_mouvement,
            date_mouvement: versDateIso(m.date_mouvement),
            type_mouvement: m.type_mouvement,
            categorie,
            quantite: Number(m.quantite) || 0,
            stock_apres: stockApres.get(m.id_mouvement),
            nom_utilisateur: m.nom_utilisateur || null,
            local: (sensMouvement(m.type_mouvement) < 0 ? m.localSource : m.localDestination)?.nom_local ?? null,
            motif: m.motif || m.remarque || null,
            nom_saisi_par: m.nom_saisi_par || null,
        });
    }
    mouvements.reverse(); // du plus récent au plus ancien

    const { entrees, ajustements, sorties, corrections } = cible.totaux;
    return {
        produit: { ...produit, quantite_en_stock: produit.quantite_en_stock ?? 0 },
        annee,
        stock_debut: stockDebut,
        totaux: { ...cible.totaux, solde: entrees + ajustements - sorties - corrections },
        mois: cible.mois,
        mouvements,
    };
}
