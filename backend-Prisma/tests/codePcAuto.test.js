// Code PC attribué automatiquement (PCP-<marque>-<numéro>-<société>) à l'ajout
// et à l'import d'un PC sans code, dans la plage de numéros de son site.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';
import { plageDuLocal, prefixeMarque, prochainNumero, PLAGES_CODE_PC } from '../services/codeEquipementService.js';

describe('règles du code PC', () => {
    it('plage du site, majuscules, espaces et accents ignorés', () => {
        expect(plageDuLocal(' madafit ')).toEqual({ debut: 1, fin: 299, suffixe: 'CPA' });
        expect(plageDuLocal('BNI').suffixe).toBe('RFC');
        expect(plageDuLocal('RESERVE ET HS')).toBeNull();
        expect(plageDuLocal(null)).toBeNull();
    });

    it('préfixe : deux premières lettres de la marque', () => {
        expect(prefixeMarque('HP')).toBe('HP');
        expect(prefixeMarque('Dell')).toBe('DE');
        expect(prefixeMarque('LENOVO')).toBe('LE');
        expect(prefixeMarque('É-Tech')).toBe('ET');
        expect(prefixeMarque('X')).toBeNull();
        expect(prefixeMarque(null)).toBeNull();
    });

    it('numéro suivant le plus grand de la plage, codes PC et écran, sans réutiliser les trous', () => {
        const plage = PLAGES_CODE_PC.MADAFIT;
        expect(prochainNumero([], plage)).toBe(1);
        expect(prochainNumero(['PCP-HP-0001-CPA', 'PCP-DE-0140-CPA', 'pcp-le-0050-cpa'], plage)).toBe(141);
        // Écran du même site, autre site, autre société : seul l'écran compte
        expect(prochainNumero(['ECR-IOD-0150-CPA', 'PCP-HP-0420-RFC', 'PCP-HP-0600-CPA', 'PCP-HP-7010-BIR2'], plage)).toBe(151);
    });

    it('plage pleine : pas de numéro', () => {
        expect(prochainNumero(['PCP-HP-0299-CPA'], PLAGES_CODE_PC.MADAFIT)).toBeNull();
    });
});

describe('attribution à l\'ajout et à l\'import', () => {
    let admin;
    let madafit;
    let reserve;
    let hp;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
        madafit = await prisma.locaux.create({ data: { nom_local: 'MADAFIT', societe: 'CPA' } });
        reserve = await prisma.locaux.create({ data: { nom_local: 'RESERVE ET HS', societe: 'RFC' } });
        hp = await prisma.marques.create({ data: { nom_marque: 'HP' } });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    const ajouter = (champs) => as(admin).post('/api/materiels_all').send({
        utilisateur: 'Stock', en_stock: true, caracteristiques: 'i5', id_marque: hp.id_marque, id_local: madafit.id_local, ...champs,
    });

    it('ajout sans code : code suivant du site', async () => {
        await prisma.materiels.create({ data: { utilisateur: 'Ancien', equipe: 'Stock', caracteristiques: 'i5', code_pc: 'PCP-DE-0140-CPA', id_local: madafit.id_local, date_suppression: new Date() } });

        const res = await ajouter({}).expect(201);
        expect(res.body.materiel.code_pc).toBe('PCP-HP-0141-CPA');

        const suivant = await ajouter({ code_pc: '' }).expect(201);
        expect(suivant.body.materiel.code_pc).toBe('PCP-HP-0142-CPA');
    });

    it('ajout avec un code saisi : gardé tel quel', async () => {
        const res = await ajouter({ code_pc: 'PCP-HP-0007-CPA' }).expect(201);
        expect(res.body.materiel.code_pc).toBe('PCP-HP-0007-CPA');
    });

    it.each([
        ['local sans plage (réserve)', () => ({ id_local: reserve.id_local })],
        ['sans local', () => ({ id_local: null })],
        ['sans marque', () => ({ id_marque: null })],
    ])('%s : pas de code automatique', async (_cas, champs) => {
        const res = await ajouter(champs()).expect(201);
        expect(res.body.materiel.code_pc).toBeNull();
    });

    it('import : code pour les PC sans code, signalé dans le rapport', async () => {
        await prisma.materiels.create({ data: { utilisateur: 'Existant', equipe: 'Stock', caracteristiques: 'i5', code_pc: 'PCP-HP-0012-CPA', id_local: madafit.id_local } });

        const res = await as(admin).post('/api/import').send({
            items: [
                { Site: 'MADAFIT', Utilisateur: 'Rakoto', 'N° Matricule': 101, 'Équipe': 'TIIME', 'Caractéristiques': 'HP ProBook 450 / i5', 'Code PC': '' },
                { Site: 'MADAFIT', Utilisateur: 'Rasoa', 'N° Matricule': 102, 'Équipe': 'TIIME', 'Caractéristiques': 'HP EliteBook / i7', 'Code PC': 'PCP-HP-0099-CPA' },
                { Site: 'RESERVE ET HS', Utilisateur: 'Rabe', 'N° Matricule': 103, 'Équipe': 'TIIME', 'Caractéristiques': 'HP ProBook / i3', 'Code PC': '' },
            ],
        }).expect(200);

        // 0099 saisi dans le même import compte : le code créé vient après
        expect(res.body.codesAttribues).toEqual([expect.objectContaining({ code_pc: 'PCP-HP-0100-CPA', utilisateur: 'Rakoto' })]);
        expect(res.body.message).toMatch(/1 code\(s\) PC attribué\(s\)/);
        const reserveSansCode = await prisma.materiels.findUnique({ where: { id_n: 103 } });
        expect(reserveSansCode.code_pc).toBeNull();
    });

    it('import : un PC en stock sans code reste refusé (il ne serait pas retrouvé au prochain import)', async () => {
        const res = await as(admin).post('/api/import').send({
            items: [{ Site: 'MADAFIT', Utilisateur: 'STOCK', 'Équipe': 'Stock', 'Caractéristiques': 'HP ProBook / i5', 'Code PC': '' }],
        }).expect(200);

        expect(res.body.stats.skipped).toBe(1);
        expect(res.body.codesAttribues).toEqual([]);
    });
});

describe('PC existants sans code (détails du PC, fenêtre Étiquettes)', () => {
    let admin;
    let lecteur;
    let madafit;
    let reserve;
    let hp;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
        lecteur = await createUser({ idN: 2, role: 'USER' });
        madafit = await prisma.locaux.create({ data: { nom_local: 'MADAFIT', societe: 'CPA' } });
        reserve = await prisma.locaux.create({ data: { nom_local: 'RESERVE ET HS', societe: 'RFC' } });
        hp = await prisma.marques.create({ data: { nom_marque: 'HP' } });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    const pc = (champs = {}) => prisma.materiels.create({
        data: { utilisateur: 'Rakoto', equipe: 'TIIME', caracteristiques: 'i5', id_local: madafit.id_local, id_marque: hp.id_marque, ...champs },
    });

    it('aperçu : code proposé ou raison, sans rien enregistrer ; ignore les PC codés et « Sans poste »', async () => {
        await pc({ code_pc: 'PCP-HP-0140-CPA' });
        await pc({ est_vide: true });
        const a = await pc();
        const b = await pc();
        const c = await pc({ id_local: reserve.id_local });
        const d = await pc({ id_marque: null });

        const res = await as(admin).get('/api/materiels_all/codes-manquants').expect(200);
        expect(res.body.map((p) => [p.id_materiels, p.code_pc])).toEqual([
            [a.id_materiels, 'PCP-HP-0141-CPA'],
            [b.id_materiels, 'PCP-HP-0142-CPA'],
            [c.id_materiels, null],
            [d.id_materiels, null],
        ]);
        expect(res.body[2].raison).toMatch(/RESERVE ET HS n'a pas de plage/);
        expect(res.body[3].raison).toMatch(/Marque non renseignée/);
        expect(await prisma.materiels.count({ where: { code_pc: null, est_vide: false } })).toBe(4);
    });

    it('attribution groupée : seulement les PC demandés qui ont un code possible', async () => {
        const a = await pc();
        const c = await pc({ id_local: reserve.id_local });
        const autre = await pc();

        const res = await as(admin).post('/api/materiels_all/codes-manquants').send({ ids: [a.id_materiels, c.id_materiels] }).expect(200);
        expect(res.body.attribues.map((p) => p.code_pc)).toEqual(['PCP-HP-0001-CPA']);
        expect((await prisma.materiels.findUnique({ where: { id_materiels: c.id_materiels } })).code_pc).toBeNull();
        expect((await prisma.materiels.findUnique({ where: { id_materiels: autre.id_materiels } })).code_pc).toBeNull();

        await as(admin).post('/api/materiels_all/codes-manquants').send({ ids: [] }).expect(400);
    });

    it('un PC : proposition puis attribution', async () => {
        const a = await pc();

        const proposition = await as(admin).get(`/api/materiels_all/${a.id_materiels}/code-propose`).expect(200);
        expect(proposition.body).toEqual({ code_pc: 'PCP-HP-0001-CPA', raison: null });

        const res = await as(admin).post(`/api/materiels_all/${a.id_materiels}/code-auto`).expect(200);
        expect(res.body.code_pc).toBe('PCP-HP-0001-CPA');

        // Déjà codé : rien ne change
        await as(admin).post(`/api/materiels_all/${a.id_materiels}/code-auto`).expect(409);
        await as(admin).get(`/api/materiels_all/${a.id_materiels}/code-propose`).expect(409);
    });

    it('un PC sans code possible : 400 avec la raison', async () => {
        const c = await pc({ id_local: reserve.id_local });
        const res = await as(admin).post(`/api/materiels_all/${c.id_materiels}/code-auto`).expect(400);
        expect(res.body.error).toMatch(/saisissez le code/);
    });

    it('réservé à ceux qui gèrent le parc', async () => {
        const a = await pc();
        await as(lecteur).get('/api/materiels_all/codes-manquants').expect(403);
        await as(lecteur).post(`/api/materiels_all/${a.id_materiels}/code-auto`).expect(403);
    });
});
