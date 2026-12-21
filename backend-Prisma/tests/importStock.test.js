// Import Excel des matériels (POST /api/import) : lignes « Stock » et PC
// rapprochés par code PC.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel } from './helpers/db.js';
import { as } from './helpers/http.js';
import { estLibelleStock } from '../services/importService.js';

const CODE = 'PCP-HP-0897-RFC';
const ligneStock = (champs = {}) => ({
    Site: 'ANTSIRABE', Utilisateur: 'STOCK', 'N° Matricule': 9008, 'Équipe': 'Stock',
    'Caractéristiques': 'HP ProBook 450 G2 / i5 4ème Gen / 8Go RAM', 'Code PC': CODE, ...champs,
});
const fiches = (code = CODE) => prisma.materiels.findMany({ where: { code_pc: code }, include: { local: true, affectations: true } });
const creerPC = async ({ code = CODE, ...options }) => {
    const pc = await createMateriel(options);
    return prisma.materiels.update({ where: { id_materiels: pc.id_materiels }, data: { code_pc: code } });
};

describe('POST /api/import — PC en stock', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    const importer = (items) => as(admin).post('/api/import').send({ items });

    it('crée les PC en stock sans matricule ni compte utilisateur', async () => {
        const res = await importer([
            ligneStock(),
            // Clés envoyées par la page Matériels
            { id_local: 'ANTSIRABE', utilisateur: 'STOCK', id_n: 9009, equipe: ' STOCK ', code_pc: 'PC-2', caracteristiques: 'DELL / i5' },
        ]);

        expect(res.status).toBe(200);
        expect(res.body.stats).toMatchObject({ success: 2, created: 2, stock: 2, failed: 0, skipped: 0, warnings: 0 });
        expect(res.body.createdUsers).toEqual([]);
        expect(await prisma.users.count()).toBe(1);

        for (const code of [CODE, 'PC-2']) {
            const [pc, ...autres] = await fiches(code);
            expect(autres).toHaveLength(0);
            expect(pc).toMatchObject({ id_n: null, utilisateur: 'Stock', equipe: 'Stock', est_actif: false, est_vide: false, etat_pc: 'Bon' });
            expect(pc.local.nom_local).toBe('ANTSIRABE');
            expect(pc.affectations).toHaveLength(1);
            expect(pc.affectations[0]).toMatchObject({ id_n: null, nom_utilisateur: 'Stock', date_fin: null });
        }
    });

    it.each([
        ['utilisateur STOCK, autre équipe', { 'Équipe': 'TIIME' }, 0],
        ['équipe Stock, sans utilisateur', { Utilisateur: '' }, 0],
        ['équipe Stock, nom de personne : signalé', { Utilisateur: 'Rado' }, 1],
        ['matricule vide', { 'N° Matricule': '' }, 0],
    ])('%s : en stock, sans compte', async (_cas, champs, nbAvertissements) => {
        const res = await importer([ligneStock(champs)]);

        expect(res.body.stats).toMatchObject({ stock: 1, warnings: nbAvertissements });
        expect(await prisma.users.count()).toBe(1);
        expect((await fiches())[0]).toMatchObject({ id_n: null, utilisateur: 'Stock', equipe: 'Stock' });
    });

    it('reconnaît le stock sous toutes ses formes, ni compte ni adresse e-mail', async () => {
        for (const v of ['Stock', ' STOCK ', 'En stock', 'en  STOCK', 'Stock RFC', 'stock madafit']) expect(estLibelleStock(v)).toBe(true);
        for (const v of ['Stockage', 'Restock', 'Audit', '', null, 9000]) expect(estLibelleStock(v)).toBe(false);

        const res = await importer([
            ligneStock({ Utilisateur: 'En stock', 'Équipe': 'RFC', 'N° Matricule': 9010, 'Code PC': 'PC-A' }),
            ligneStock({ Utilisateur: 'Jean Rakoto', 'Équipe': 'STOCK RFC', 'N° Matricule': 300, 'Code PC': 'PC-B' }),
            // Seule la colonne État PC indique le stock : le nom et le matricule sont ignorés
            ligneStock({ Utilisateur: 'Paul Andry', 'Équipe': 'Audit', 'N° Matricule': 301, 'État PC': 'Stock', 'Code PC': 'PC-C' }),
        ]);

        expect(res.status).toBe(200);
        expect(res.body.stats).toMatchObject({ success: 3, stock: 3, failed: 0 });
        expect(await prisma.users.count()).toBe(1);
        expect(await prisma.userEmail.count()).toBe(1);
        const pcs = await prisma.materiels.findMany({ where: { code_pc: { in: ['PC-A', 'PC-B', 'PC-C'] } } });
        expect(pcs.map((p) => [p.id_n, p.utilisateur, p.etat_pc])).toEqual(Array(3).fill([null, 'Stock', expect.anything()]));
        expect(res.body.warnings.map((w) => w.error)).toEqual(expect.arrayContaining([
            expect.stringContaining('PC-C enregistré en stock (état « Stock ») : Paul Andry'),
        ]));
    });

    it('réimporter le même fichier met à jour sans doublon', async () => {
        const fichier = [ligneStock({ 'Code Écran': 'ECR-1', 'Marque Écran': 'HKC' })];
        await importer(fichier);
        const res = await importer(fichier);

        expect(res.body.stats).toMatchObject({ created: 0, updated: 1, stock: 1, warnings: 0, skipped: 0 });
        const trouvees = await fiches();
        expect(trouvees).toHaveLength(1);
        expect(trouvees[0].affectations).toHaveLength(1);
        expect(await prisma.ecran.count()).toBe(1);
        expect(await prisma.users.count()).toBe(1);
    });

    it('range l\'écran en stock, sans le poser sur le PC', async () => {
        await importer([ligneStock({ 'Code Écran': 'ECR-1', 'Marque Écran': 'HKC' })]);

        expect(await prisma.ecran.findUnique({ where: { code_ecran: 'ECR-1' } }))
            .toMatchObject({ statut: 'EN_STOCK', id_materiels: null, modele: 'HKC' });
        expect((await fiches())[0].code_ecran).toBeNull();
    });

    it('ne retire pas un écran posé sur un autre poste', async () => {
        const { materiel } = await createUser({ idN: 2, withMateriel: true });
        await prisma.ecran.create({ data: { code_ecran: 'ECR-1', statut: 'AFFECTE', id_materiels: materiel.id_materiels } });

        const res = await importer([ligneStock({ 'Code Écran': 'ECR-1' })]);

        expect(res.body.stats).toMatchObject({ stock: 1, warnings: 1 });
        expect((await prisma.ecran.findUnique({ where: { code_ecran: 'ECR-1' } })).id_materiels).toBe(materiel.id_materiels);
    });

    it('ne retire pas un PC affecté à quelqu\'un', async () => {
        await createUser({ idN: 2 });
        await creerPC({ idN: 2, utilisateur: 'Rado' });

        const res = await importer([ligneStock({ 'Code PC': CODE.toLowerCase() })]);

        expect(res.body.stats).toMatchObject({ success: 0, skipped: 1 });
        expect(res.body.skipped[0].raison).toContain('affecté à 2 - Rado');
        expect(await prisma.materiels.count()).toBe(1);
        expect((await fiches())[0]).toMatchObject({ id_n: 2, utilisateur: 'Rado' });
    });

    it('ignore une ligne sans code PC ou en double', async () => {
        const res = await importer([ligneStock({ 'Code PC': '' }), ligneStock(), ligneStock({ 'N° Matricule': 9009 })]);

        expect(res.body.stats).toMatchObject({ success: 1, skipped: 2 });
        expect(await fiches()).toHaveLength(1);
    });
});

describe('POST /api/import — code PC déjà connu, ligne avec matricule', () => {
    let admin;
    const importer = (items) => as(admin).post('/api/import').send({ items });
    const ligne = (idN, code = CODE) => ({ 'N° Matricule': idN, Utilisateur: `U${idN}`, 'Équipe': 'TIIME', 'Caractéristiques': 'HP / i5', 'Code PC': code });

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    });

    it('PC en stock : ligne signalée, ni doublon ni compte', async () => {
        await creerPC({ utilisateur: 'Stock', equipe: 'Stock' });

        const res = await importer([ligne(52)]);

        expect(res.body.skipped[0].raison).toContain('en stock');
        expect(await fiches()).toHaveLength(1);
        expect(await prisma.users.count()).toBe(1);
    });

    it('même code PC pour deux matricules du fichier : la seconde est signalée', async () => {
        const res = await importer([ligne(52), ligne(53)]);

        expect(res.body.stats).toMatchObject({ success: 1, skipped: 1 });
        expect(await fiches()).toHaveLength(1);
    });

    it('le titulaire du PC est mis à jour normalement', async () => {
        await createUser({ idN: 52 });
        await creerPC({ idN: 52, utilisateur: 'Ancien nom' });

        const res = await importer([ligne(52)]);

        expect(res.body.stats).toMatchObject({ updated: 1, skipped: 0 });
        expect((await fiches())[0].utilisateur).toBe('U52');
    });
});
