// Import Excel des matériels (POST /api/import) : personne sans PC (matricule,
// mais ni code PC ni caractéristiques) => fiche « Sans poste ».
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';

const ligneVide = (champs = {}) => ({
    id_local: 'BNI', utilisateur: 'Hasinirina', id_n: 301, equipe: 'Informatique DSI',
    caracteristiques: null, code_pc: null, etat_pc: 'Bon', ...champs,
});
const lireFiche = () => prisma.materiels.findUnique({ where: { id_n: 301 }, include: { local: true, affectations: true } });

describe('POST /api/import — personne sans PC', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
        await createUser({ idN: 301 });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    const importer = (items) => as(admin).post('/api/import').send({ items });

    it('crée une fiche « Sans poste », sans PC ni affectation', async () => {
        const res = await importer([ligneVide()]);

        expect(res.body.stats).toMatchObject({ success: 1, created: 1, sansPoste: 1, stock: 0, failed: 0, skipped: 0, warnings: 0 });
        expect(res.body.createdUsers).toEqual([]);
        const fiche = await lireFiche();
        expect(fiche).toMatchObject({
            utilisateur: 'Hasinirina', equipe: 'Informatique DSI', est_vide: true, est_actif: false,
            caracteristiques: '', code_pc: null, etat_pc: null, systeme: null, id_marque: null,
        });
        expect(fiche.local.nom_local).toBe('BNI');
        expect(fiche.affectations).toHaveLength(0);
    });

    it('réimporter la ligne garde une seule fiche « Sans poste », mise à jour', async () => {
        await importer([ligneVide()]);
        const res = await importer([ligneVide({ equipe: 'Informatique Dev' })]);

        expect(res.body.stats).toMatchObject({ created: 0, updated: 1, sansPoste: 1 });
        expect(await prisma.materiels.count()).toBe(1);
        expect(await lireFiche()).toMatchObject({ est_vide: true, est_actif: false, etat_pc: null, equipe: 'Informatique Dev' });
    });

    it('n\'efface pas le PC que la personne a déjà', async () => {
        await importer([ligneVide({ code_pc: 'PC-1', caracteristiques: 'HP / i5 8em Gen' })]);
        const res = await importer([ligneVide()]);

        expect(res.body.stats).toMatchObject({ success: 0, skipped: 1, sansPoste: 0 });
        expect(res.body.skipped[0].raison).toContain('PC-1');
        expect(await lireFiche()).toMatchObject({ code_pc: 'PC-1', caracteristiques: 'HP / i5 8em Gen', est_vide: false, est_actif: true });
    });

    it('la fiche devient un poste normal quand un PC est renseigné', async () => {
        await importer([ligneVide()]);
        const res = await importer([ligneVide({ code_pc: 'PC-1', caracteristiques: 'HP / i5 8em Gen', etat_pc: null })]);

        expect(res.body.stats).toMatchObject({ updated: 1, sansPoste: 0 });
        const fiche = await lireFiche();
        expect(fiche).toMatchObject({ code_pc: 'PC-1', est_vide: false, est_actif: true, etat_pc: 'Bon', systeme: 'Windows 10' });
        expect(fiche.affectations).toHaveLength(1);
    });

    it.each([
        ['code PC seul', { code_pc: 'PC-1' }],
        ['caractéristiques seules', { caracteristiques: 'HP / i5 8em Gen' }],
    ])('%s : reste un PC normal', async (_cas, champs) => {
        const res = await importer([ligneVide(champs)]);

        expect(res.body.stats).toMatchObject({ success: 1, sansPoste: 0 });
        expect(await lireFiche()).toMatchObject({ est_vide: false, est_actif: true, etat_pc: 'Bon' });
    });

    it('l\'écran de la personne est posé sur sa fiche', async () => {
        await importer([ligneVide({ code_ecran: 'ECR-1', ecran: 'HKC' })]);

        const fiche = await lireFiche();
        expect(fiche).toMatchObject({ est_vide: true, code_ecran: 'ECR-1' });
        expect(await prisma.ecran.findUnique({ where: { code_ecran: 'ECR-1' } })).toMatchObject({ statut: 'AFFECTE', id_materiels: fiche.id_materiels });
    });
});
