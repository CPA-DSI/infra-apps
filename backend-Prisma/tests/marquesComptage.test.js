import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel } from './helpers/db.js';
import { as } from './helpers/http.js';
import { SOCIETE_HEADER } from '../services/societeService.js';

// GET /api/marques/with-count : marques ayant au moins un PC actif, avec leur
// nombre de PC, de la plus à la moins utilisée (Dashboard Marques).
describe('comptage des PC par marque', () => {
    let admin;

    const get = (societe) => {
        const req = as(admin).get('/api/marques/with-count');
        return societe ? req.set(SOCIETE_HEADER, societe) : req;
    };

    const poste = async (marque, local, data = {}) => {
        const m = await createMateriel();
        return prisma.materiels.update({
            where: { id_materiels: m.id_materiels },
            data: { id_marque: marque?.id_marque ?? null, id_local: local?.id_local ?? null, ...data },
        });
    };

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });

        const [dell, hp, apple] = await Promise.all(
            ['Dell', 'HP', 'Apple'].map(nom => prisma.marques.create({ data: { nom_marque: nom } })),
        );
        await prisma.marques.create({ data: { nom_marque: 'Sans PC' } });
        const bni = await prisma.locaux.create({ data: { nom_local: 'BNI', societe: 'RFC' } });
        const madafit = await prisma.locaux.create({ data: { nom_local: 'MADAFIT', societe: 'CPA' } });

        await poste(dell, bni);
        await poste(dell, bni);
        await poste(dell, madafit);
        await poste(hp, madafit);
        await poste(apple, bni);
        await poste(null, bni); // sans marque
        await poste(hp, bni, { date_suppression: new Date() }); // supprimé
        await poste(apple, bni, { est_vide: true }); // fiche « Sans poste »
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    it('ne compte que les PC actifs et ignore les marques sans PC', async () => {
        const res = await get().expect(200);
        expect(res.body.map(m => [m.nom_marque, m.nombre_equipements])).toEqual([
            ['Dell', 3], ['Apple', 1], ['HP', 1],
        ]);
        expect(res.body[0]).toHaveProperty('id_marque');
    });

    it('limite le comptage à la société choisie', async () => {
        const rfc = await get('RFC').expect(200);
        expect(rfc.body.map(m => [m.nom_marque, m.nombre_equipements])).toEqual([['Dell', 2], ['Apple', 1]]);

        const cpa = await get('CPA').expect(200);
        expect(cpa.body.map(m => [m.nom_marque, m.nombre_equipements])).toEqual([['Dell', 1], ['HP', 1]]);
    });

    it('aucun PC : liste vide', async () => {
        await prisma.materiels.deleteMany();
        const res = await get().expect(200);
        expect(res.body).toEqual([]);
    });
});

// GET /api/marques/comparatif : âge et PC en mauvais état ou HS, par marque
// (cartes du Dashboard Marques).
describe('comparatif par marque', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    });

    it('calcule les chiffres de chaque marque et du parc', async () => {
        const [dell, hp] = await Promise.all(
            ['Dell', 'HP'].map(nom => prisma.marques.create({ data: { nom_marque: nom } })),
        );
        const poste = async (marque, data) => {
            const m = await createMateriel();
            return prisma.materiels.update({ where: { id_materiels: m.id_materiels }, data: { id_marque: marque?.id_marque ?? null, ...data } });
        };
        const ilYa = (ans) => new Date(Date.now() - ans * 365.25 * 24 * 3600 * 1000);

        await poste(dell, { date_pc: ilYa(1.05), etat_pc: 'Bon' });
        await poste(dell, { date_pc: ilYa(3.05), etat_pc: 'Très Bon' });
        await poste(hp, { date_pc: ilYa(6.05), etat_pc: 'HS' });
        await poste(hp, { date_pc: null, etat_pc: 'Mauvais' });
        await poste(null, { etat_pc: 'Bon' }); // sans marque : parc seulement
        await poste(dell, { date_suppression: new Date() }); // supprimé : ignoré

        const res = await as(admin).get('/api/marques/comparatif').expect(200);
        expect(res.body.marques).toEqual([
            { id_marque: dell.id_marque, nom_marque: 'Dell', nombre: 2, age_moyen: 2, avec_date: 2, en_panne: 0, en_panne_pct: 0 },
            { id_marque: hp.id_marque, nom_marque: 'HP', nombre: 2, age_moyen: 6, avec_date: 1, en_panne: 2, en_panne_pct: 100 },
        ]);
        expect(res.body.parc).toMatchObject({ nombre: 5, en_panne: 2, en_panne_pct: 40 });
    });

    it('aucun PC : listes vides', async () => {
        const res = await as(admin).get('/api/marques/comparatif').expect(200);
        expect(res.body.marques).toEqual([]);
        expect(res.body.parc.nombre).toBe(0);
    });
});
