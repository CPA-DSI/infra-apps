import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createLocal } from './helpers/db.js';
import { creerStockDemo } from '../scripts/demoStock.js';

// Hasard reproductible (même principe que peupler-demo.js)
const hasardFixe = (graineInitiale) => {
    let graine = graineInitiale;
    const aleatoire = () => {
        graine = (graine * 1103515245 + 12345) % 2147483648;
        return graine / 2147483648;
    };
    const entre = (min, max) => min + Math.floor(aleatoire() * (max - min + 1));
    const choisir = (liste) => liste[Math.floor(aleatoire() * liste.length)];
    return { aleatoire, entre, choisir };
};
const ilYA = (jours) => {
    const d = new Date(Date.UTC(2026, 11, 14, 9, 0));
    d.setUTCDate(d.getUTCDate() - jours);
    return d;
};

beforeEach(async () => {
    await resetDatabase();
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe('creerStockDemo (script de démonstration)', () => {
    const peupler = async (produits, graine = 42) => {
        const stock = await createLocal('Salle serveur');
        const bureau = await createLocal('Bureau 1');
        const user = await createUser({ idN: 101 });
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
        const nb = await prisma.$transaction((tx) => creerStockDemo(tx, {
            produits,
            idLocalStock: stock.id_local,
            postes: [{ id_local: bureau.id_local, personne: { id_n: user.id_n, nom: 'Utilisateur 101' } }],
            saisie: { idN: admin.id_n, nom: '1 - Administrateur DSI' },
            hasard: hasardFixe(graine),
            ilYA,
        }));
        return nb;
    };

    it('historise chaque mouvement, sorties comprises, et garde le stock cohérent', async () => {
        const nb = await peupler([['Souris USB', 15, 5], ['Clavier USB', 10, 3], ['Toner', 2, 2]]);

        const mouvements = await prisma.mouvement.findMany();
        const historique = await prisma.historiqueArrive.findMany();
        expect(mouvements).toHaveLength(nb);
        // Une ligne d'historique par mouvement : rien d'invisible pour le tableau de bord
        expect(historique).toHaveLength(nb);
        expect(mouvements.some(m => m.type_mouvement === 'SORTIE')).toBe(true);

        for (const produit of await prisma.produits.findMany()) {
            const lignes = historique.filter(h => h.id_produit === produit.id_produit);
            const sommeHistorique = lignes.reduce((s, h) => s + h.quantite_arrivee, 0);
            const sens = { ENTREE: 1, ENTREE_QUANTITE: 1, SORTIE: -1 };
            const sommeMouvements = mouvements
                .filter(m => m.id_produit === produit.id_produit)
                .reduce((s, m) => s + sens[m.type_mouvement] * m.quantite, 0);

            expect(produit.quantite_en_stock).toBeGreaterThanOrEqual(0);
            expect(sommeHistorique).toBe(produit.quantite_en_stock);
            expect(sommeMouvements).toBe(produit.quantite_en_stock);
            // Les sorties sont des lignes négatives, comme dans l'application
            expect(lignes.filter(h => h.quantite_arrivee < 0).length)
                .toBe(mouvements.filter(m => m.id_produit === produit.id_produit && m.type_mouvement === 'SORTIE').length);
        }
    });

    it('stock initial historisé depuis 0, seuil et last_date du dernier mouvement', async () => {
        await peupler([['Souris USB', 15, 5]]);

        const [produit] = await prisma.produits.findMany();
        expect(produit.seuil_alerte).toBe(5);

        const historique = await prisma.historiqueArrive.findMany({ orderBy: [{ date_arrivee: 'asc' }, { id_arrivage: 'asc' }] });
        expect(historique[0]).toMatchObject({ quantite_arrivee: 15, ancienne_quantite_stock: 0, remarque: 'Stock initial' });
        // last_date est une colonne date (sans heure) : comparaison au jour près
        const jour = (d) => d.toISOString().slice(0, 10);
        expect(jour(produit.last_date)).toBe(jour(historique.at(-1).date_arrivee));

        const sorties = await prisma.mouvement.findMany({ where: { type_mouvement: 'SORTIE' } });
        for (const s of sorties) {
            expect(s).toMatchObject({ motif: 'Remise à un utilisateur', nom_utilisateur: 'Utilisateur 101', id_materiels: 101, saisi_par: 1 });
        }
    });
});
