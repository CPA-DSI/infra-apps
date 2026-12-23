import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';
import {
    cleEtat, ageEnAnnees, trancheAge, actionConseillee, indiceSante, construireEtatPhysique,
} from '../services/etatPhysiqueService.js';

const MAINTENANT = new Date('2026-12-01T00:00:00Z');
const ilYa = (ans) => new Date(MAINTENANT.getTime() - ans * 365.25 * 24 * 3600 * 1000);

describe('cleEtat', () => {
    it.each([
        ['Très Bon', 'tres_bon'], ['très bon', 'tres_bon'], ['Bon', 'bon'], [' Moyen ', 'moyen'],
        ['Mauvais', 'mauvais'], ['HS', 'hs'], [null, 'non_renseigne'], ['', 'non_renseigne'], ['Stock', 'non_renseigne'],
    ])('« %s » -> %s', (valeur, cle) => {
        expect(cleEtat(valeur)).toBe(cle);
    });
});

describe('âge et tranche', () => {
    it('calcule l\'âge depuis date_pc, null si absente ou future', () => {
        expect(ageEnAnnees(ilYa(4.26), MAINTENANT)).toBe(4.2);
        expect(ageEnAnnees(null, MAINTENANT)).toBeNull();
        expect(ageEnAnnees(ilYa(-1), MAINTENANT)).toBeNull();
    });

    it.each([[0, 'moins_3'], [2.9, 'moins_3'], [3, '3_5'], [5, '5_7'], [6.9, '5_7'], [7, 'plus_7'], [12, 'plus_7'], [null, 'inconnue']])(
        '%s an(s) -> %s', (age, tranche) => {
            expect(trancheAge(age)).toBe(tranche);
        },
    );
});

describe('actionConseillee', () => {
    it('propose une action selon l\'état, l\'âge et la batterie', () => {
        expect(actionConseillee({ etat: 'hs', age: 2, batterie: null })).toBe('Sortir du parc et remplacer');
        expect(actionConseillee({ etat: 'mauvais', age: 8, batterie: null })).toBe('Planifier le remplacement');
        expect(actionConseillee({ etat: 'mauvais', age: 3, batterie: 'hs' })).toBe('Changer la batterie, puis réévaluer');
        expect(actionConseillee({ etat: 'mauvais', age: null, batterie: null })).toBe('Faire diagnostiquer (réparation possible)');
        expect(actionConseillee({ etat: 'non_renseigne', age: 1, batterie: null })).toBe('Renseigner l\'état sur la fiche');
        expect(actionConseillee({ etat: 'bon', age: 4, batterie: 'hs' })).toBe('Changer la batterie');
        expect(actionConseillee({ etat: 'moyen', age: 4, batterie: 'faible' })).toBe('Surveiller la batterie');
        expect(actionConseillee({ etat: 'tres_bon', age: 1, batterie: null })).toBeNull();
        expect(actionConseillee({ etat: 'mauvais', age: 8, batterie: null, en_stock: true })).toBe('Sortir du parc');
        expect(actionConseillee({ etat: 'hs', age: 2, batterie: null, en_stock: true })).toBe('Sortir du parc');
    });
});

describe('indiceSante', () => {
    it('moyenne pondérée des PC renseignés, null sans PC renseigné', () => {
        expect(indiceSante({ tres_bon: 1, bon: 1, moyen: 0, mauvais: 0, hs: 0, non_renseigne: 5 })).toBe(88);
        expect(indiceSante({ tres_bon: 0, bon: 0, moyen: 0, mauvais: 1, hs: 1, non_renseigne: 0 })).toBe(13);
        expect(indiceSante({ tres_bon: 0, bon: 0, moyen: 0, mauvais: 0, hs: 0, non_renseigne: 2 })).toBeNull();
    });
});

describe('construireEtatPhysique', () => {
    const postes = [
        { id_materiels: 1, id_n: 1, equipe: 'COMPTA', caracteristiques: 'x', etat_pc: 'Très Bon', date_pc: ilYa(1) },
        { id_materiels: 2, id_n: 2, equipe: 'COMPTA', caracteristiques: 'x', etat_pc: 'HS', date_pc: ilYa(8), etat_batterie: '0H' },
        { id_materiels: 3, id_n: 3, equipe: 'AUDIT', etat_pc: 'Mauvais', date_pc: ilYa(4), etat_batterie: 'Moins de 30 mn' },
        { id_materiels: 4, id_n: 4, equipe: 'AUDIT', etat_pc: 'Bon', date_pc: ilYa(6) },
        { id_materiels: 5, id_n: null, equipe: null, etat_pc: null, date_pc: null },
    ];

    it('compte par état, équipe et âge, avec indicateurs et indice', () => {
        const r = construireEtatPhysique(postes, MAINTENANT);

        expect(r.total).toBe(5);
        expect(r.par_etat).toEqual({ tres_bon: 1, bon: 1, moyen: 0, mauvais: 1, hs: 1, non_renseigne: 1 });
        expect(r.indicateurs).toEqual({
            a_intervenir: 2, hs: 1, hs_stock: 0, mauvais: 1, batterie_hs: 1, batterie_faible: 1, non_renseigne: 1,
        });
        expect(r.indice_sante).toBe(50);
        // De la moins bonne à la meilleure, indice inconnu en dernier.
        expect(r.par_equipe.map(e => [e.equipe, e.indice])).toEqual([['AUDIT', 50], ['COMPTA', 50], ['Sans équipe', null]]);
        expect(r.par_age.map(t => [t.tranche, t.total])).toEqual([
            ['moins_3', 1], ['3_5', 1], ['5_7', 1], ['plus_7', 1], ['inconnue', 1],
        ]);
        expect(r.par_age.find(t => t.tranche === 'plus_7').hs).toBe(1);
    });

    it('trie la liste par gravité et donne l\'action conseillée', () => {
        const r = construireEtatPhysique(postes, MAINTENANT);
        expect(r.postes.map(p => p.id_materiels)).toEqual([2, 3, 5, 4, 1]);
        expect(r.postes[0]).toMatchObject({ etat: 'hs', age: 8, tranche_age: 'plus_7', batterie: 'hs', action: 'Sortir du parc et remplacer' });
        expect(r.postes[1]).toMatchObject({ etat: 'mauvais', batterie: 'faible', action: 'Faire diagnostiquer (réparation possible)' });
    });

    it('un PC en stock en mauvais état compte hors service, son état saisi est gardé', () => {
        const r = construireEtatPhysique([
            { id_materiels: 1, id_n: 1, etat_pc: 'Mauvais', date_pc: ilYa(2) },
            { id_materiels: 2, id_n: null, etat_pc: 'Mauvais', date_pc: ilYa(2) },
            { id_materiels: 3, id_n: null, etat_pc: 'Bon', date_pc: ilYa(2) },
        ], MAINTENANT);
        expect(r.par_etat).toMatchObject({ mauvais: 2, bon: 1, hs: 0 });
        expect(r.indicateurs).toMatchObject({ a_intervenir: 2, hs: 1, hs_stock: 1, mauvais: 1 });
        expect(r.postes.find(p => p.id_materiels === 2)).toMatchObject({ en_stock: true, hors_service: true, action: 'Sortir du parc' });
        expect(r.postes.find(p => p.id_materiels === 1)).toMatchObject({ en_stock: false, hors_service: false });
    });
});

describe('GET /api/materiels/etat-physique', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    it('lit état, batterie et date des postes réels, sans supprimés ni « Sans poste »', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { etat_pc: 'HS', etat_batterie: '0H', date_pc: new Date('2015-01-01'), code_pc: 'PC-001' },
        });
        await prisma.materiels.create({ data: { utilisateur: 'Supprimé', equipe: 'E', caracteristiques: 'x', etat_pc: 'HS', date_suppression: new Date() } });
        await prisma.materiels.create({ data: { utilisateur: 'Vide', equipe: 'E', caracteristiques: 'x', etat_pc: 'HS', est_vide: true } });

        const res = await as(admin).get('/api/materiels/etat-physique');

        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        expect(res.body.par_etat.hs).toBe(1);
        expect(res.body.postes[0]).toMatchObject({
            id_n: 1, code_pc: 'PC-001', etat: 'hs', tranche_age: 'plus_7', batterie: 'hs', action: 'Sortir du parc et remplacer',
        });
    });

    it('?equipe= limite le calcul à une équipe ; equipes liste tout le parc', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { equipe: 'OPTIQUE', etat_pc: 'HS' },
        });
        await prisma.materiels.create({ data: { utilisateur: 'B', equipe: 'COMPTA', caracteristiques: 'x', etat_pc: 'Bon' } });
        await prisma.materiels.create({ data: { utilisateur: 'C', equipe: 'COMPTA', caracteristiques: 'x', etat_pc: 'Très Bon' } });

        const tout = await as(admin).get('/api/materiels/etat-physique');
        expect(tout.body).toMatchObject({ total: 3, equipes: ['COMPTA', 'OPTIQUE'] });

        const compta = await as(admin).get('/api/materiels/etat-physique').query({ equipe: 'COMPTA' });
        expect(compta.body).toMatchObject({ total: 2, equipes: ['COMPTA', 'OPTIQUE'], indice_sante: 88 });
        expect(compta.body.par_etat.hs).toBe(0);
    });

    it('réservé à la DSI et à la direction', async () => {
        const user = await createUser({ idN: 10, role: 'USER', withMateriel: true });
        const res = await as(user).get('/api/materiels/etat-physique');
        expect(res.status).toBe(403);
    });
});
