import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createProduit, createLocal } from './helpers/db.js';
import { as } from './helpers/http.js';
import { categorieMouvement, parseAnnee, calculerStockApres, estAjustementAuto } from '../services/mouvementsStatsService.js';

const mouvement = (produit, type, quantite, date, extra = {}) => prisma.mouvement.create({
    data: {
        id_produit: produit.id_produit, type_mouvement: type, quantite,
        date_mouvement: new Date(`${date}T00:00:00Z`), nom_utilisateur: 'Test', ...extra,
    },
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe('mouvementsStatsService (unitaire)', () => {
    it('classe les trois types de mouvements', () => {
        expect(categorieMouvement('ENTREE')).toBe('entrees');
        expect(categorieMouvement('ENTREE_QUANTITE')).toBe('ajustements');
        expect(categorieMouvement(' sortie ')).toBe('sorties');
        expect(categorieMouvement('AUTRE')).toBeNull();
        expect(categorieMouvement(null)).toBeNull();
    });

    it('reconnaît les ajustements automatiques de l\'ancien outil', () => {
        expect(estAjustementAuto('Ajustement automatique')).toBe(true);
        expect(estAjustementAuto('  AJUSTEMENT AUTOMATIQUE (sorties > entrées)')).toBe(true);
        expect(estAjustementAuto('Réception fournisseur')).toBe(false);
        expect(estAjustementAuto('Entrée automatique')).toBe(false);
        expect(estAjustementAuto(null)).toBe(false);
    });

    it('valide une année', () => {
        expect(parseAnnee('2026')).toBe(2026);
        expect(parseAnnee(2026)).toBe(2026);
        expect(parseAnnee('26')).toBeNull();
        expect(parseAnnee('3000')).toBeNull();
        expect(parseAnnee(undefined)).toBeNull();
    });

    it('calcule le stock après chaque mouvement en remontant depuis le stock actuel', () => {
        const stock = calculerStockApres([
            { id_mouvement: 1, type_mouvement: 'ENTREE', quantite: 10 },
            { id_mouvement: 2, type_mouvement: 'SORTIE', quantite: 3 },
            { id_mouvement: 3, type_mouvement: 'ENTREE_QUANTITE', quantite: 5 },
        ], 12);
        expect([...stock.entries()]).toEqual(expect.arrayContaining([[3, 12], [2, 7], [1, 10]]));
    });
});

describe('Routes stats des mouvements par produit', () => {
    let admin;
    let simpleUser;
    let magasin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
        simpleUser = await createUser({ idN: 2, role: 'USER' });
        magasin = await createLocal('Magasin');
    });

    it('GET /api/mouvements/produits/stats/:year sépare entrées, ajustements et sorties par produit et par mois', async () => {
        const souris = await createProduit({ nom: 'Souris', quantite: 12, seuil: 3 });
        const clavier = await createProduit({ nom: 'Clavier', quantite: 1 });
        await mouvement(souris, 'ENTREE', 10, '2026-01-15');
        await mouvement(souris, 'SORTIE', 3, '2026-02-03');
        await mouvement(souris, 'ENTREE_QUANTITE', 5, '2026-02-20');
        await mouvement(souris, 'SORTIE', 4, '2025-12-31'); // autre année : ignorée
        await mouvement(clavier, 'SORTIE', 1, '2026-03-01');

        const res = await as(admin).get('/api/mouvements/produits/stats/2026');

        expect(res.status).toBe(200);
        expect(res.body.annee).toBe(2026);
        expect(res.body.produits.map(p => p.nom_produit)).toEqual(['Souris', 'Clavier']);
        const [ligne] = res.body.produits;
        expect(ligne).toMatchObject({
            id_produit: souris.id_produit, quantite_en_stock: 12, seuil_alerte: 3,
            totaux: { entrees: 10, ajustements: 5, sorties: 3 },
        });
        expect(ligne.mois).toHaveLength(12);
        expect(ligne.mois[0]).toEqual({ mois: 1, entrees: 10, ajustements: 0, sorties: 0 });
        expect(ligne.mois[1]).toEqual({ mois: 2, entrees: 0, ajustements: 5, sorties: 3 });
    });

    it('GET /api/mouvements/produits/stats/:year refuse une année invalide et un rôle sans accès au stock', async () => {
        expect((await as(admin).get('/api/mouvements/produits/stats/20x6')).status).toBe(400);
        expect((await as(simpleUser).get('/api/mouvements/produits/stats/2026')).status).toBe(403);
    });

    it('GET /api/mouvements/produit/:id/historique renvoie les mouvements de l\'année avec le stock après chacun', async () => {
        const souris = await createProduit({ nom: 'Souris', quantite: 9 });
        await mouvement(souris, 'ENTREE', 10, '2025-11-02', { id_local_destination: magasin.id_local });
        await mouvement(souris, 'SORTIE', 3, '2026-02-03', { id_local_source: magasin.id_local, motif: 'Panne', nom_saisi_par: 'DSI' });
        await mouvement(souris, 'ENTREE_QUANTITE', 4, '2026-03-10', { id_local_destination: magasin.id_local });
        await mouvement(souris, 'SORTIE', 2, '2027-01-05');

        const res = await as(admin).get(`/api/mouvements/produit/${souris.id_produit}/historique?annee=2026`);

        expect(res.status).toBe(200);
        expect(res.body.produit).toMatchObject({ nom_produit: 'Souris', quantite_en_stock: 9 });
        expect(res.body.totaux).toEqual({ entrees: 0, ajustements: 4, sorties: 3, solde: 1 });
        expect(res.body.mois[1]).toMatchObject({ sorties: 3 });
        expect(res.body.mouvements).toEqual([
            expect.objectContaining({ date_mouvement: '2026-03-10', categorie: 'ajustements', quantite: 4, stock_apres: 11, local: 'Magasin' }),
            expect.objectContaining({ date_mouvement: '2026-02-03', categorie: 'sorties', quantite: 3, stock_apres: 7, local: 'Magasin', motif: 'Panne', nom_saisi_par: 'DSI' }),
        ]);
    });

    it('GET /api/mouvements/produit/:id/historique : 404 produit inconnu, 400 année invalide', async () => {
        const souris = await createProduit({ nom: 'Souris' });
        expect((await as(admin).get('/api/mouvements/produit/999999/historique?annee=2026')).status).toBe(404);
        expect((await as(admin).get(`/api/mouvements/produit/${souris.id_produit}/historique?annee=abc`)).status).toBe(400);
    });

    it('GET /api/mouvements/stats/:year compte les ajustements automatiques à part', async () => {
        const souris = await createProduit({ nom: 'Souris' });
        await mouvement(souris, 'ENTREE', 10, '2026-01-15', { motif: 'Entrée automatique' });
        await mouvement(souris, 'ENTREE_QUANTITE', 4, '2026-01-20');
        await mouvement(souris, 'ENTREE_QUANTITE', 23, '2026-01-22', { motif: 'Ajustement automatique' });
        await mouvement(souris, 'SORTIE', 5, '2026-02-03');
        const { status, body } = await as(admin).get('/api/mouvements/stats/2026');
        expect(status).toBe(200);
        expect(body[0]).toEqual({ mois: 1, total_entrees: 14, total_sorties: 0, total_ajustements: 23 });
        expect(body[1]).toEqual({ mois: 2, total_entrees: 0, total_sorties: 5, total_ajustements: 0 });
    });

    it('GET /api/mouvements/derniere-entree ignore les ajustements automatiques et les sorties', async () => {
        expect((await as(admin).get('/api/mouvements/derniere-entree')).body).toEqual({ date: null });
        const souris = await createProduit({ nom: 'Souris' });
        await mouvement(souris, 'ENTREE', 10, '2025-07-24');
        await mouvement(souris, 'ENTREE_QUANTITE', 6, '2026-04-22', { motif: 'AJUSTEMENT AUTOMATIQUE' });
        await mouvement(souris, 'SORTIE', 1, '2026-12-15');
        expect((await as(admin).get('/api/mouvements/derniere-entree')).body).toEqual({ date: '2025-07-24' });
        await mouvement(souris, 'ENTREE_QUANTITE', 2, '2025-09-01', { motif: 'Réception' });
        expect((await as(admin).get('/api/mouvements/derniere-entree')).body).toEqual({ date: '2025-09-01' });
        expect((await as(simpleUser).get('/api/mouvements/derniere-entree')).status).toBe(403);
    });
});
