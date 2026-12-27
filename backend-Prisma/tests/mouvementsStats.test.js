import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createProduit, createLocal } from './helpers/db.js';
import { as } from './helpers/http.js';
import { categorieMouvement, parseAnnee, calculerStockApres, estAjustementAuto, estCorrectionStock, estAjustement } from '../services/mouvementsStatsService.js';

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

    it('met les corrections de stock en sortie dans leur propre catégorie', () => {
        expect(categorieMouvement('SORTIE', 'Correction de stock 22/12/2026')).toBe('corrections');
        expect(categorieMouvement('SORTIE', 'Régularisation 22/12/2026')).toBe('sorties');
        // en entrée, une correction reste une entrée ajustement
        expect(categorieMouvement('ENTREE_QUANTITE', 'Correction de stock 22/12/2026')).toBe('ajustements');
    });

    it('reconnaît les ajustements automatiques de l\'ancien outil', () => {
        expect(estAjustementAuto('Ajustement automatique')).toBe(true);
        expect(estAjustementAuto('  AJUSTEMENT AUTOMATIQUE (sorties > entrées)')).toBe(true);
        expect(estAjustementAuto('Réception fournisseur')).toBe(false);
        expect(estAjustementAuto('Entrée automatique')).toBe(false);
        expect(estAjustementAuto(null)).toBe(false);
    });

    it('reconnaît les corrections de stock de l\'import', () => {
        expect(estCorrectionStock('Correction de stock 22/12/2026')).toBe(true);
        expect(estCorrectionStock(' correction DE STOCK')).toBe(true);
        expect(estCorrectionStock('Régularisation 22/12/2026')).toBe(false);
        expect(estCorrectionStock(null)).toBe(false);
        expect(estAjustement('Correction de stock')).toBe(true);
        expect(estAjustement('Ajustement automatique')).toBe(true);
        expect(estAjustement('Fabien 1000')).toBe(false);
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
            totaux: { entrees: 10, ajustements: 5, sorties: 3, corrections: 0 },
        });
        expect(ligne.mois).toHaveLength(12);
        expect(ligne.mois[0]).toEqual({ mois: 1, entrees: 10, ajustements: 0, sorties: 0, corrections: 0 });
        expect(ligne.mois[1]).toEqual({ mois: 2, entrees: 0, ajustements: 5, sorties: 3, corrections: 0 });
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
        expect(res.body.totaux).toEqual({ entrees: 0, ajustements: 4, sorties: 3, corrections: 0, solde: 1 });
        // 9 aujourd'hui, +2 (sortie 2027), −4 (ajustement), +3 (sortie) : 10 au 1er janvier 2026
        expect(res.body.stock_debut).toBe(10);
        expect(res.body.mois[1]).toMatchObject({ sorties: 3 });
        expect(res.body.mouvements).toEqual([
            expect.objectContaining({ date_mouvement: '2026-03-10', categorie: 'ajustements', quantite: 4, stock_apres: 11, local: 'Magasin' }),
            expect.objectContaining({ date_mouvement: '2026-02-03', categorie: 'sorties', quantite: 3, stock_apres: 7, local: 'Magasin', motif: 'Panne', nom_saisi_par: 'DSI' }),
        ]);
    });

    it('stats et historique par produit : les corrections de stock ne sont pas des sorties', async () => {
        // Cas du câble réseau : 900 au 1er janvier, arrivées distribuées le jour même,
        // puis l'inventaire en compte 0 → correction de −900
        const cable = await createProduit({ nom: 'Câble réseau', quantite: 0 });
        await mouvement(cable, 'ENTREE', 900, '2025-06-01');
        await mouvement(cable, 'ENTREE', 600, '2026-03-04');
        await mouvement(cable, 'SORTIE', 600, '2026-03-04', { id_local_source: magasin.id_local });
        await mouvement(cable, 'SORTIE', 900, '2026-12-22', { motif: 'Correction de stock 22/12/2026', id_local_source: magasin.id_local });

        const stats = await as(admin).get('/api/mouvements/produits/stats/2026');
        expect(stats.body.produits[0].totaux).toEqual({ entrees: 600, ajustements: 0, sorties: 600, corrections: 900 });
        expect(stats.body.produits[0].mois[11]).toMatchObject({ sorties: 0, corrections: 900 });

        const res = await as(admin).get(`/api/mouvements/produit/${cable.id_produit}/historique?annee=2026`);
        expect(res.body.totaux).toEqual({ entrees: 600, ajustements: 0, sorties: 600, corrections: 900, solde: -900 });
        expect(res.body.stock_debut).toBe(900);
        expect(res.body.mouvements[0]).toMatchObject({ categorie: 'corrections', quantite: 900, stock_apres: 0, local: 'Magasin' });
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
        expect(body[0]).toEqual({ mois: 1, total_entrees: 14, total_sorties: 0, total_ajustements: 23, total_corrections: 0 });
        expect(body[1]).toEqual({ mois: 2, total_entrees: 0, total_sorties: 5, total_ajustements: 0, total_corrections: 0 });
    });

    it('GET /api/mouvements/stats/:year met les corrections de stock hors entrées et hors sorties', async () => {
        const cable = await createProduit({ nom: 'Câble réseau' });
        await mouvement(cable, 'ENTREE', 600, '2026-12-04');
        await mouvement(cable, 'SORTIE', 40, '2026-12-10', { motif: 'Fabien 1000' });
        await mouvement(cable, 'SORTIE', 900, '2026-12-22', { motif: 'Correction de stock 22/12/2026' });
        await mouvement(cable, 'ENTREE_QUANTITE', 3, '2026-12-22', { motif: 'Correction de stock 22/12/2026' });
        const { body } = await as(admin).get('/api/mouvements/stats/2026');
        expect(body[11]).toEqual({ mois: 12, total_entrees: 600, total_sorties: 40, total_ajustements: 3, total_corrections: 900 });
    });

    it('GET /api/mouvements/stock-debut/:year remonte le stock réel au 1er janvier', async () => {
        const souris = await createProduit({ nom: 'Souris' });
        // Stock réel : 9 (peut différer de la somme des mouvements : ajustement manuel)
        await prisma.produits.update({ where: { id_produit: souris.id_produit }, data: { quantite_en_stock: 9 } });
        await mouvement(souris, 'ENTREE', 10, '2025-12-31');
        await mouvement(souris, 'ENTREE_QUANTITE', 5, '2026-01-01');
        await mouvement(souris, 'SORTIE', 7, '2026-03-10', { motif: 'Correction de stock 22/12/2026' });
        await mouvement(souris, 'SORTIE', 2, '2026-06-01');
        // 9 − (5 − 7 − 2) = 13
        expect((await as(admin).get('/api/mouvements/stock-debut/2026')).body).toEqual({ stock_debut: 13, stock_actuel: 9 });
        expect((await as(admin).get('/api/mouvements/stock-debut/2027')).body).toEqual({ stock_debut: 9, stock_actuel: 9 });
        expect((await as(admin).get('/api/mouvements/stock-debut/abc')).status).toBe(400);
        expect((await as(simpleUser).get('/api/mouvements/stock-debut/2026')).status).toBe(403);
    });

    it('GET /api/mouvements/derniere-entree ignore les ajustements automatiques et les sorties', async () => {
        expect((await as(admin).get('/api/mouvements/derniere-entree')).body).toEqual({ date: null });
        const souris = await createProduit({ nom: 'Souris' });
        await mouvement(souris, 'ENTREE', 10, '2025-07-24');
        await mouvement(souris, 'ENTREE_QUANTITE', 6, '2026-04-22', { motif: 'AJUSTEMENT AUTOMATIQUE' });
        await mouvement(souris, 'SORTIE', 1, '2026-12-15');
        await mouvement(souris, 'ENTREE_QUANTITE', 3, '2026-12-22', { motif: 'Correction de stock 22/12/2026' });
        expect((await as(admin).get('/api/mouvements/derniere-entree')).body).toEqual({ date: '2025-07-24' });
        await mouvement(souris, 'ENTREE_QUANTITE', 2, '2025-09-01', { motif: 'Réception' });
        expect((await as(admin).get('/api/mouvements/derniere-entree')).body).toEqual({ date: '2025-09-01' });
        expect((await as(simpleUser).get('/api/mouvements/derniere-entree')).status).toBe(403);
    });
});
