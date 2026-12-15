// Import Excel des matériels (POST /api/import) : l'import ne doit ni écraser la
// fiche d'une autre personne, ni effacer des données, ni faire disparaître un PC.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createLocal } from './helpers/db.js';
import { as } from './helpers/http.js';

describe('POST /api/import — protection des données existantes', () => {
    let admin;
    const importer = (items) => as(admin).post('/api/import').send({ items });
    const lireFiche = (idN) => prisma.materiels.findUnique({ where: { id_n: idN } });
    const creerPoste = async (idN, champs) => {
        await createUser({ idN, withMateriel: true });
        return prisma.materiels.update({ where: { id_n: idN }, data: champs });
    };
    const prochainNumero = async () => {
        const [{ n }] = await prisma.$queryRaw`SELECT nextval('users_id_n_auto_seq') AS n`;
        return Number(n) + 1;
    };

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    describe('ligne sans matricule', () => {
        const sansMatricule = { Utilisateur: 'Nouvelle Personne', 'Équipe': 'X', 'Code PC': 'PC-NEUF', 'Caractéristiques': 'HP / i5' };

        it('ne prend pas un matricule déjà attribué', async () => {
            const pris = await prochainNumero();
            const avant = await creerPoste(pris, { code_pc: 'PC-TITULAIRE' });

            const res = await importer([sansMatricule]);

            expect(res.body.stats).toMatchObject({ created: 1, updated: 0 });
            expect(await lireFiche(pris)).toEqual(avant);
            const creee = await prisma.materiels.findFirst({ where: { code_pc: 'PC-NEUF' } });
            expect(creee.utilisateur).toBe('Nouvelle Personne');
            expect(creee.id_n).toBeGreaterThan(pris);
        });

        it('ne prend pas un matricule présent plus bas dans le fichier', async () => {
            const reserve = await prochainNumero();

            const res = await importer([sansMatricule, { ...sansMatricule, 'N° Matricule': reserve, Utilisateur: 'Titulaire', 'Code PC': 'PC-T' }]);

            expect(res.body.stats).toMatchObject({ created: 2, skipped: 0, failed: 0 });
            expect(await lireFiche(reserve)).toMatchObject({ utilisateur: 'Titulaire', code_pc: 'PC-T' });
        });
    });

    describe('colonnes absentes ou vides', () => {
        let avant;
        beforeEach(async () => {
            const local = await createLocal('MATURA');
            const marque = await prisma.marques.create({ data: { nom_marque: 'HP' } });
            avant = await creerPoste(50, {
                code_pc: 'PC-A', salle: 'BNI1', commentaire: 'note', hdmi: true, clavier: true, lan: true, usb: true,
                etat_batterie: 'Bonne', date_pc: new Date('2024-01-01'), id_local: local.id_local, id_marque: marque.id_marque,
            });
        });

        it.each([
            ['par matricule, colonnes absentes', { 'N° Matricule': 50, 'Code PC': 'PC-A' }],
            ['par matricule, valeurs null (page Matériels)', {
                id_n: 50, code_pc: 'PC-A', utilisateur: null, equipe: null, caracteristiques: null, salle: null,
                commentaire: null, hdmi: null, clavier: null, lan: null, usb: null, etat_batterie: null, date_pc: null, id_local: null,
            }],
            ['par code PC, sans matricule', { 'Code PC': 'PC-A' }],
        ])('%s : rien n\'est effacé', async (_cas, ligne) => {
            const res = await importer([ligne]);

            expect(res.body.stats).toMatchObject({ updated: 1, skipped: 0, failed: 0 });
            expect(await lireFiche(50)).toEqual(avant);
        });

        it('les valeurs renseignées sont mises à jour, « Non » compris', async () => {
            await importer([{ 'N° Matricule': 50, 'Code PC': 'PC-A', Salle: 'BNI2', HDMI: 'Non', 'Équipe': 'Audit' }]);

            expect(await lireFiche(50)).toEqual({ ...avant, salle: 'BNI2', hdmi: false, equipe: 'Audit' });
        });
    });

    describe('code PC différent de celui de la personne', () => {
        const ligne = (code) => ({ 'N° Matricule': 50, Utilisateur: 'Rado', 'Équipe': 'X', 'Caractéristiques': 'HP / i5', 'Code PC': code });

        it('la ligne est refusée et signalée, le PC actuel est gardé', async () => {
            const avant = await creerPoste(50, { code_pc: 'PC-A' });

            const res = await importer([ligne('PC-B')]);

            expect(res.body.stats).toMatchObject({ success: 0, skipped: 1 });
            expect(res.body.skipped[0].raison).toContain('a déjà le PC PC-A');
            expect(await lireFiche(50)).toEqual(avant);
            expect(await prisma.materiels.count()).toBe(1);
        });

        it('une fiche sans code PC reçoit celui du fichier', async () => {
            await creerPoste(50, { code_pc: null });

            const res = await importer([ligne('PC-B')]);

            expect(res.body.stats).toMatchObject({ updated: 1, skipped: 0 });
            expect((await lireFiche(50)).code_pc).toBe('PC-B');
        });
    });
});
