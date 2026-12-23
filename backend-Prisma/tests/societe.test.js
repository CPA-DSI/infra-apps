import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel, createTicket } from './helpers/db.js';
import { as } from './helpers/http.js';
import { lireSociete, societeDuSite, SOCIETE_HEADER } from '../services/societeService.js';

// Sélecteur RFC / CPA : l'en-tête X-Societe filtre les données par la société
// du local (locaux.societe) ; sans en-tête, tout est renvoyé.

describe('lireSociete / societeDuSite', () => {
    it('accepte RFC et CPA, sans tenir compte de la casse ni des espaces', () => {
        expect(lireSociete('RFC')).toBe('RFC');
        expect(lireSociete(' cpa ')).toBe('CPA');
    });

    it('ignore une valeur absente ou inconnue (toutes les sociétés)', () => {
        expect(lireSociete(undefined)).toBeNull();
        expect(lireSociete('')).toBeNull();
        expect(lireSociete('ABC')).toBeNull();
    });

    it('classe MATURA, MADAFIT et ANTSIRABE en CPA, les autres locaux en RFC', () => {
        expect(societeDuSite('Madafit ')).toBe('CPA');
        expect(societeDuSite('ANTSIRABE')).toBe('CPA');
        expect(societeDuSite('BNI')).toBe('RFC');
    });
});

describe('filtre par société (en-tête X-Societe)', () => {
    let admin;
    let posteRfc;
    let posteCpa;
    let userRfc;
    let userCpa;

    const get = (url, societe) => {
        const req = as(admin).get(url);
        return societe ? req.set(SOCIETE_HEADER, societe) : req;
    };

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
        userRfc = await createUser({ idN: 10 });
        userCpa = await createUser({ idN: 20 });

        const bni = await prisma.locaux.create({ data: { nom_local: 'BNI', societe: 'RFC' } });
        const madafit = await prisma.locaux.create({ data: { nom_local: 'MADAFIT', societe: 'CPA' } });

        posteRfc = await createMateriel({ idN: 10, utilisateur: 'Poste RFC', equipe: 'Audit' });
        posteCpa = await createMateriel({ idN: 20, utilisateur: 'Poste CPA', equipe: 'Paie' });
        await prisma.materiels.update({ where: { id_materiels: posteRfc.id_materiels }, data: { id_local: bni.id_local } });
        await prisma.materiels.update({ where: { id_materiels: posteCpa.id_materiels }, data: { id_local: madafit.id_local } });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    it('liste des matériels : seulement ceux de la société, tous sans en-tête', async () => {
        const rfc = await get('/api/materiels_all', 'RFC').expect(200);
        expect(rfc.body.map(m => m.utilisateur)).toEqual(['Poste RFC']);

        const cpa = await get('/api/materiels_all', 'cpa').expect(200);
        expect(cpa.body.map(m => m.utilisateur)).toEqual(['Poste CPA']);

        const tous = await get('/api/materiels_all').expect(200);
        expect(tous.body).toHaveLength(2);

        const inconnu = await get('/api/materiels_all', 'XYZ').expect(200);
        expect(inconnu.body).toHaveLength(2);
    });

    it('statistiques en SQL brut (comptage par local et par équipe)', async () => {
        const parLocal = await get('/api/materiels/count-by-local', 'CPA').expect(200);
        expect(parLocal.body).toEqual([{ nom_local: 'MADAFIT', nombre_materiels: 1 }]);

        const parEquipe = await get('/api/materiels/count-equipe', 'RFC').expect(200);
        expect(parEquipe.body.map(e => e.equipe)).toEqual(['Audit']);
    });

    it('tableau de bord des marques : équipes et états de la société', async () => {
        const res = await get('/api/marques/stats-equipes-etats', 'RFC').expect(200);
        expect(res.body.totalEquipements).toBe(1);
        expect(res.body.equipeCount).toEqual({ Audit: 1 });
    });

    it('tickets : par le local du poste concerné', async () => {
        await createTicket({ materielId: posteRfc.id_materiels, demandeurIdN: 10, titre: 'Ticket RFC' });
        await createTicket({ materielId: posteCpa.id_materiels, demandeurIdN: 20, titre: 'Ticket CPA' });

        const res = await get('/api/tickets', 'CPA').expect(200);
        expect(res.body.map(t => t.titre)).toEqual(['Ticket CPA']);
    });

    it('utilisateurs : par le local de leur poste ; sans poste, sous « Tous » seulement', async () => {
        await createUser({ idN: 30 });

        const rfc = await get('/api/users', 'RFC').expect(200);
        expect(rfc.body.map(u => u.id_n)).toEqual([userRfc.id_n]);

        const tous = await get('/api/users').expect(200);
        expect(tous.body.map(u => u.id_n)).toEqual([1, 10, 20, 30]);
    });

    it('interventions : par le poste, ou par le poste du bénéficiaire', async () => {
        const maintenant = new Date('2026-11-15T10:00:00Z');
        await prisma.intervention.create({
            data: { date_intervention: maintenant, type: 'DEPANNAGE', description: 'Sur le poste RFC', id_materiels: posteRfc.id_materiels },
        });
        await prisma.intervention.create({
            data: { date_intervention: maintenant, type: 'ASSISTANCE', description: 'Assistance CPA', id_n_beneficiaire: userCpa.id_n },
        });

        const cpa = await get('/api/interventions?periode=mois&date=2026-11', 'CPA').expect(200);
        expect(cpa.body.interventions.map(i => i.description)).toEqual(['Assistance CPA']);

        const tous = await get('/api/interventions?periode=mois&date=2026-11').expect(200);
        expect(tous.body.interventions).toHaveLength(2);
    });

    it('écrans : ceux en stock (sans poste) restent visibles pour les deux sociétés', async () => {
        await prisma.ecran.create({ data: { code_ecran: 'ECR-RFC', statut: 'AFFECTE', id_materiels: posteRfc.id_materiels } });
        await prisma.ecran.create({ data: { code_ecran: 'ECR-CPA', statut: 'AFFECTE', id_materiels: posteCpa.id_materiels } });
        await prisma.ecran.create({ data: { code_ecran: 'ECR-STOCK', statut: 'EN_STOCK' } });

        const res = await get('/api/ecrans', 'RFC').expect(200);
        expect(res.body.map(e => e.code_ecran)).toEqual(['ECR-RFC', 'ECR-STOCK']);
    });
});

describe('société des locaux (API /api/locaux)', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    });

    it('enregistre la société à la création, vide = non attribuée', async () => {
        const cpa = await as(admin).post('/api/locaux').send({ nom_local: 'Antsirabe', societe: 'CPA' }).expect(201);
        expect(cpa.body.societe).toBe('CPA');

        const vide = await as(admin).post('/api/locaux').send({ nom_local: 'Réserve', societe: '' }).expect(201);
        expect(vide.body.societe).toBeNull();
    });

    it('refuse une société inconnue', async () => {
        const res = await as(admin).post('/api/locaux').send({ nom_local: 'BNI', societe: 'XYZ' }).expect(400);
        expect(res.body.error).toMatch(/RFC ou CPA/);
    });

    it('garde la société quand la modification ne la mentionne pas', async () => {
        const local = await prisma.locaux.create({ data: { nom_local: 'BNI', societe: 'RFC' } });

        const res = await as(admin).put(`/api/locaux/${local.id_local}`).send({ nom_local: 'BNI 1' }).expect(200);
        expect(res.body).toMatchObject({ nom_local: 'BNI 1', societe: 'RFC' });

        const change = await as(admin).put(`/api/locaux/${local.id_local}`).send({ nom_local: 'BNI 1', societe: 'CPA' }).expect(200);
        expect(change.body.societe).toBe('CPA');
    });
});
