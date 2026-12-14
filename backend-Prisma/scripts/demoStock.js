// Stock de démonstration (utilisé par peupler-demo.js) : produits, stock
// initial, arrivages fournisseurs et sorties vers les utilisateurs.
//
// Chaque variation passe par stockService.creerMouvement, comme dans
// l'application : stock, last_date, ligne mouvements ET ligne historique_arrive
// restent cohérents. Le tableau de bord du stock lit historique_arrive : une
// sortie écrite seulement dans mouvements y serait invisible.
import { creerMouvement } from '../services/stockService.js';

/**
 * @param {object} tx        client de transaction Prisma
 * @param {object} options
 * @param {Array}  options.produits     [nom, quantité initiale, seuil d'alerte]
 * @param {number} options.idLocalStock local où le stock est rangé
 * @param {Array}  options.postes       postes des utilisateurs : { id_local, personne: { id_n, nom } }
 * @param {object} options.saisie       { idN, nom } de l'auteur des saisies
 * @param {object} options.hasard       { entre(min, max), aleatoire(), choisir(liste) }
 * @param {Function} options.ilYA       (jours) => Date
 * @returns {Promise<number>} nombre de mouvements créés
 */
export async function creerStockDemo(tx, { produits, idLocalStock, postes, saisie, hasard, ilYA }) {
    const { entre, aleatoire, choisir } = hasard;
    const auteur = { nom_utilisateur: saisie.nom, saisi_par: saisie.idN, nom_saisi_par: saisie.nom };
    let nbMouvements = 0;

    for (const [nom, quantiteInitiale, seuil] of produits) {
        const dateCreation = ilYA(entre(300, 360));
        // Stock à 0 : le stock initial est appliqué (et historisé) par le mouvement ENTREE
        const produit = await tx.produits.create({
            data: { nom_produit: nom, quantite_en_stock: 0, seuil_alerte: seuil, last_date: dateCreation },
        });
        const mouvement = (typeMouvement, quantite, dateMouvement, motif, donnees = {}) => creerMouvement(tx, {
            idProduit: produit.id_produit, typeMouvement, quantite, dateMouvement,
            remarqueHistorique: motif,
            donnees: { motif, ...auteur, ...donnees },
        });

        await mouvement('ENTREE', quantiteInitiale, dateCreation, 'Stock initial', { id_local_destination: idLocalStock });
        nbMouvements++;
        let stock = quantiteInitiale;

        // Événements datés : arrivages et sorties, dans l'ordre chronologique
        const evenements = Array.from({ length: entre(4, 9) }, () => ({ date: ilYA(entre(0, 290)), sortie: aleatoire() < 0.7 }))
            .sort((a, b) => a.date - b.date);
        for (const ev of evenements) {
            if (ev.sortie) {
                if (stock === 0) continue;
                const quantite = Math.min(stock, entre(1, 2));
                const poste = choisir(postes);
                await mouvement('SORTIE', quantite, ev.date, 'Remise à un utilisateur', {
                    id_local_source: idLocalStock, id_local_destination: poste.id_local,
                    id_materiels: poste.personne.id_n, nom_utilisateur: poste.personne.nom,
                });
                stock -= quantite;
            } else {
                const quantite = entre(3, 8);
                await mouvement('ENTREE_QUANTITE', quantite, ev.date, 'Commande fournisseur', { id_local_destination: idLocalStock });
                stock += quantite;
            }
            nbMouvements++;
        }
    }
    return nbMouvements;
}
