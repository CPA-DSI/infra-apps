// Import Excel des matériels (POST /api/import) : colonne « Système ».
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel } from './helpers/db.js';
import { as } from './helpers/http.js';

const lireSysteme = async (idN) => (await prisma.materiels.findUnique({ where: { id_n: idN } })).systeme;

describe('POST /api/import — colonne « Système »', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    const importer = (items) => as(admin).post('/api/import').send({ items });

    it('lit la colonne et ramène la valeur libre à Windows 10 / 11 / Autre', async () => {
        await Promise.all([2, 3, 4].map(idN => createUser({ idN })));

        const res = await importer([
            { 'N° Matricule': 2, Utilisateur: 'U2', 'Caractéristiques': 'HP / i5 8em Gen / 8Go RAM', 'Système': 'Win 11' },
            { 'N° Matricule': 3, Utilisateur: 'U3', 'Caractéristiques': 'HP / i5 13em Gen / 8Go RAM', 'Système': 'Windows 10 Pro' },
            { 'N° Matricule': 4, Utilisateur: 'U4', 'Caractéristiques': 'HP / i5 8em Gen / 8Go RAM', 'Système': 'Linux' },
        ]);

        expect(res.status).toBe(200);
        expect(await lireSysteme(2)).toBe('Windows 11');
        expect(await lireSysteme(3)).toBe('Windows 10');
        expect(await lireSysteme(4)).toBe('Autre');
    });

    it('accepte aussi la clé « systeme » envoyée par la page Matériels', async () => {
        await createUser({ idN: 2 });
        await importer([{ id_n: 2, utilisateur: 'U2', caracteristiques: 'HP / i5 8em Gen', systeme: 'W11' }]);
        expect(await lireSysteme(2)).toBe('Windows 11');
    });

    it('PC créé sans système : déduit du processeur', async () => {
        await Promise.all([2, 3].map(idN => createUser({ idN })));

        await importer([
            { 'N° Matricule': 2, Utilisateur: 'U2', 'Caractéristiques': 'HP / i5 8em Gen / 8Go RAM' },
            { 'N° Matricule': 3, Utilisateur: 'U3', 'Caractéristiques': 'HP / i7-12700H / 16Go RAM', 'Système': '' },
        ]);

        expect(await lireSysteme(2)).toBe('Windows 10');
        expect(await lireSysteme(3)).toBe('Windows 11');
    });

    it('mise à jour sans colonne Système : garde la valeur saisie, complète une fiche vide', async () => {
        await createUser({ idN: 2 });
        await createUser({ idN: 3 });
        await prisma.materiels.update({
            where: { id_materiels: (await createMateriel({ idN: 2 })).id_materiels },
            data: { systeme: 'Windows 11' },
        });
        await createMateriel({ idN: 3 });

        const res = await importer([
            { 'N° Matricule': 2, Utilisateur: 'U2', 'Caractéristiques': 'DELL / i5 7em Gen / 8Go RAM' },
            { 'N° Matricule': 3, Utilisateur: 'U3', 'Caractéristiques': 'HP / i7-12700H / 16Go RAM' },
        ]);

        expect(res.body.stats).toMatchObject({ updated: 2, failed: 0 });
        expect(await lireSysteme(2)).toBe('Windows 11');
        expect(await lireSysteme(3)).toBe('Windows 11');
    });

    it('mise à jour avec colonne Système : la valeur du fichier remplace celle en base', async () => {
        await createUser({ idN: 2 });
        await prisma.materiels.update({
            where: { id_materiels: (await createMateriel({ idN: 2 })).id_materiels },
            data: { systeme: 'Windows 10' },
        });

        await importer([{ 'N° Matricule': 2, Utilisateur: 'U2', 'Caractéristiques': 'HP / i5 8em Gen', 'Système': 'Windows 11' }]);

        expect(await lireSysteme(2)).toBe('Windows 11');
    });

    it('ligne rapprochée par code PC (sans matricule) : système complété si vide', async () => {
        const poste = await createMateriel({ idN: null, utilisateur: 'Stock' });
        await prisma.materiels.update({ where: { id_materiels: poste.id_materiels }, data: { code_pc: 'PC-042' } });

        await importer([{ 'Code PC': 'PC-042', 'Caractéristiques': 'ASUS / i5 4em Gen / 8Go RAM' }]);

        const apres = await prisma.materiels.findUnique({ where: { id_materiels: poste.id_materiels } });
        expect(apres.systeme).toBe('Windows 10');
    });
});
