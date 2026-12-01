// Interventions collectives : portée Localisation (materiels.salle : BNI1, BNI2...),
// Équipe ou Globale (une seule intervention, PC concernés relevés dans
// intervention_materiels).
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel } from './helpers/db.js';
import { as } from './helpers/http.js';
import { statistiques, resumeBlocages } from '../services/interventionService.js';

let admin;
let alice;
let bob;

const intervention = (overrides = {}) => ({
    date_intervention: '2026-11-26T09:30:00',
    type: 'INSTALLATION',
    description: 'Mise à jour Windows',
    duree_minutes: 60,
    ...overrides,
});

const postesDe = async id => (await prisma.interventionMateriel.findMany({ where: { id_intervention: id }, orderBy: { id_materiels: 'asc' } }))
    .map(p => p.id_materiels);

const placer = (materiel, salle, equipe) =>
    prisma.materiels.update({ where: { id_materiels: materiel.id_materiels }, data: { salle, equipe } });

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    alice = await createUser({ idN: 10, role: 'USER', withMateriel: true });
    bob = await createUser({ idN: 11, role: 'USER', withMateriel: true });
    await placer(alice.materiel, 'BNI1', 'JURIDIQUE');
    await placer(bob.materiel, 'BNI1', 'OPTIQUE / Sata');
    await placer(admin.materiel, 'BNI2', 'JURIDIQUE');
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe('Saisie d\'une intervention collective', () => {
    it('sans portée : POSTE, comme avant (aucun PC relevé)', async () => {
        const res = await as(admin).post('/api/interventions').send(intervention({ id_materiels: alice.materiel.id_materiels }));
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ portee: 'POSTE', localisation: null, equipe: null, id_n_beneficiaire: 10, nb_postes: 0 });
        expect(await prisma.interventionMateriel.count()).toBe(0);
    });

    it('LOCALISATION : une seule intervention, PC de la localisation relevés, sans matériel ni bénéficiaire', async () => {
        const res = await as(admin).post('/api/interventions').send(intervention({
            portee: 'LOCALISATION', localisation: 'bni1 ', equipe: 'JURIDIQUE',
            id_materiels: alice.materiel.id_materiels, id_n_beneficiaire: 10,
        }));
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
            portee: 'LOCALISATION', localisation: 'BNI1', equipe: null, id_local: null,
            id_materiels: null, id_n_beneficiaire: null, nb_postes: 2,
        });
        expect(await prisma.intervention.count()).toBe(1);
        expect(await postesDe(res.body.id_intervention)).toEqual([alice.materiel.id_materiels, bob.materiel.id_materiels]);
    });

    it('LOCALISATION absente ou inconnue : 400', async () => {
        expect((await as(admin).post('/api/interventions').send(intervention({ portee: 'LOCALISATION' }))).body.error)
            .toBe('Choisissez la localisation concernée.');
        expect((await as(admin).post('/api/interventions').send(intervention({ portee: 'LOCALISATION', localisation: 'BNI9' }))).body.error)
            .toBe('Localisation « BNI9 » introuvable dans le parc.');
    });

    it('EQUIPE : libellé du parc retrouvé (casse ignorée), PC de l\'équipe relevés', async () => {
        const res = await as(admin).post('/api/interventions').send(intervention({ portee: 'EQUIPE', equipe: '  juridique ', localisation: 'BNI1' }));
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ portee: 'EQUIPE', equipe: 'JURIDIQUE', localisation: null, nb_postes: 2 });
        expect(await postesDe(res.body.id_intervention)).toEqual([admin.materiel.id_materiels, alice.materiel.id_materiels]);
    });

    it('EQUIPE inconnue ou absente : 400', async () => {
        expect((await as(admin).post('/api/interventions').send(intervention({ portee: 'EQUIPE', equipe: 'Inconnue' }))).body.error)
            .toBe('Équipe « Inconnue » introuvable dans le parc.');
        expect((await as(admin).post('/api/interventions').send(intervention({ portee: 'EQUIPE' }))).body.error)
            .toBe("Choisissez l'équipe concernée.");
    });

    it('GLOBALE : tous les PC en service (hors supprimés et postes vides)', async () => {
        const supprime = await createMateriel({ utilisateur: 'Ancien' });
        await prisma.materiels.update({ where: { id_materiels: supprime.id_materiels }, data: { date_suppression: new Date() } });
        const vide = await createMateriel({ utilisateur: 'Vide' });
        await prisma.materiels.update({ where: { id_materiels: vide.id_materiels }, data: { est_vide: true } });

        const res = await as(admin).post('/api/interventions').send(intervention({ portee: 'GLOBALE', localisation: 'BNI1', equipe: 'JURIDIQUE' }));
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ portee: 'GLOBALE', localisation: null, equipe: null, nb_postes: 3 });
    });

    it('portée invalide (dont l\'ancienne SALLE) : 400', async () => {
        expect((await as(admin).post('/api/interventions').send(intervention({ portee: 'BATIMENT' }))).status).toBe(400);
        expect((await as(admin).post('/api/interventions').send(intervention({ portee: 'SALLE' }))).status).toBe(400);
    });

    it('modifier la description garde les PC d\'origine ; changer la cible les relève à nouveau', async () => {
        const { body: creee } = await as(admin).post('/api/interventions').send(intervention({ portee: 'LOCALISATION', localisation: 'BNI1' }));
        // Bob change de localisation après l'intervention
        await placer(bob.materiel, 'BNI2', 'OPTIQUE / Sata');

        const modif = await as(admin).put(`/api/interventions/${creee.id_intervention}`)
            .send(intervention({ portee: 'LOCALISATION', localisation: 'BNI1', description: 'Corrigée' }));
        expect(modif.status).toBe(200);
        expect(modif.body.nb_postes).toBe(2);

        const autre = await as(admin).put(`/api/interventions/${creee.id_intervention}`)
            .send(intervention({ portee: 'LOCALISATION', localisation: 'BNI2' }));
        expect(autre.body.nb_postes).toBe(2);
        expect(await postesDe(creee.id_intervention)).toEqual([admin.materiel.id_materiels, bob.materiel.id_materiels]);

        const poste = await as(admin).put(`/api/interventions/${creee.id_intervention}`)
            .send(intervention({ portee: 'POSTE', id_materiels: alice.materiel.id_materiels }));
        expect(poste.body).toMatchObject({ portee: 'POSTE', localisation: null, nb_postes: 0, id_n_beneficiaire: 10 });
        expect(await prisma.interventionMateriel.count()).toBe(0);
    });
});

describe('Lecture et statistiques', () => {
    it('GET /api/interventions/cibles : localisations et équipes avec leur nombre de PC', async () => {
        const sansSalle = await createMateriel({ utilisateur: 'Sans salle', equipe: 'STC' });
        const res = await as(admin).get('/api/interventions/cibles');
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(4);
        expect(res.body.localisations).toEqual([
            { libelle: 'BNI1', postes: 2 },
            { libelle: 'BNI2', postes: 1 },
        ]);
        expect(res.body.equipes).toEqual([
            { libelle: 'JURIDIQUE', postes: 2 },
            { libelle: 'OPTIQUE / Sata', postes: 1 },
            { libelle: 'STC', postes: 1 },
        ]);
        expect(sansSalle.salle).toBeNull();
        expect((await as(alice).get('/api/interventions/cibles')).status).toBe(403);
    });

    it('une intervention collective compte une fois ; ses PC et ses utilisateurs bloqués une fois chacun', async () => {
        await as(admin).post('/api/interventions').send(intervention({ portee: 'LOCALISATION', localisation: 'BNI1', utilisateur_bloque: true }));
        await as(admin).post('/api/interventions').send(intervention({ type: 'DEPANNAGE', id_materiels: alice.materiel.id_materiels, utilisateur_bloque: true }));

        const res = await as(admin).get('/api/interventions?periode=mois&date=2026-11');
        expect(res.status).toBe(200);
        expect(res.body.stats).toMatchObject({
            total: 2,
            duree_totale: 120,
            materiels_concernes: 2,
            utilisateurs_bloques: 2,
            interventions_bloquantes: 2,
            par_portee: { POSTE: 1, LOCALISATION: 1, EQUIPE: 0, GLOBALE: 0 },
        });
        expect(res.body.interventions.every(it => it.postes === undefined)).toBe(true);

        const filtre = await as(admin).get('/api/interventions?periode=mois&date=2026-11&portee=LOCALISATION');
        expect(filtre.body.interventions).toHaveLength(1);
        expect((await as(admin).get('/api/interventions?periode=mois&date=2026-11&portee=X')).status).toBe(400);

        const stats = await as(admin).get('/api/interventions/stats?periode=mois&date=2026-11');
        expect(stats.body.stats).toMatchObject({ total: 2, materiels_concernes: 2, utilisateurs_bloques: 2 });
    });

    it('resumeBlocages : collective sans PC relevé = une personne à part', () => {
        expect(resumeBlocages([{ utilisateur_bloque: true, id_n_beneficiaire: null, postes: [] }]).utilisateurs_bloques).toBe(1);
        expect(resumeBlocages([{
            utilisateur_bloque: true, id_n_beneficiaire: null,
            postes: [{ id_materiels: 1, materiel: { id_n: 5 } }, { id_materiels: 2, materiel: { id_n: null } }],
        }]).utilisateurs_bloques).toBe(1);
    });

    it('statistiques : interventions sans portée (anciennes) comptées en POSTE', () => {
        const s = statistiques([{ date_intervention: new Date(2026, 10, 2, 10), type: 'AUTRE', id_materiels: 4 }], 'mois', new Date(2026, 10, 1));
        expect(s.par_portee.POSTE).toBe(1);
        expect(s.materiels_concernes).toBe(1);
    });
});

describe('Import Excel', () => {
    const ligne = (overrides = {}) => ({
        ligne: 2,
        date_intervention: '2026-11-25T08:44',
        type: 'PREVENTIF',
        description: 'Nettoyage',
        duree_minutes: 30,
        code_pc: '',
        local: '',
        ticket: '',
        utilisateur_bloque: false,
        ...overrides,
    });
    const importer = (lignes, confirmer = true) => as(admin).post('/api/interventions/import').send({ lignes, confirmer });

    it('importe des lignes Localisation / Équipe / Globale et relève leurs PC', async () => {
        const res = await importer([
            ligne({ portee: 'LOCALISATION', localisation: 'bni1' }),
            ligne({ ligne: 3, description: 'B', portee: 'EQUIPE', equipe: 'optique / sata', code_pc: 'X' }),
            ligne({ ligne: 4, description: 'C', portee: 'GLOBALE', local: 'Inconnu' }),
            ligne({ ligne: 5, description: 'D' }),
            ligne({ ligne: 6, description: 'E', portee: 'EQUIPE', equipe: 'Inconnue' }),
            ligne({ ligne: 7, description: 'F', portee: 'LOCALISATION', localisation: 'BNI9' }),
        ]);
        expect(res.body).toMatchObject({ importees: 4, erreurs: 2 });
        expect(res.body.lignes[1].avertissements).toEqual(['Matériel, utilisateur et local ignorés : intervention collective (Localisation, Équipe ou Globale).']);
        expect(res.body.lignes[4].message).toBe('Équipe « Inconnue » introuvable dans le parc.');
        expect(res.body.lignes[5].message).toBe('Localisation « BNI9 » introuvable dans le parc.');

        const rows = await prisma.intervention.findMany({ include: { _count: { select: { postes: true } } } });
        const par = Object.fromEntries(rows.map(r => [r.description, [r.portee, r.localisation, r.equipe, r._count.postes]]));
        expect(par).toEqual({
            Nettoyage: ['LOCALISATION', 'BNI1', null, 2],
            B: ['EQUIPE', null, 'OPTIQUE / Sata', 1],
            C: ['GLOBALE', null, null, 3],
            D: ['POSTE', null, null, 0],
        });
    });

    it('ligne Localisation sans libellé : erreur', async () => {
        const res = await importer([ligne({ portee: 'LOCALISATION' })], false);
        expect(res.body.lignes[0].message).toBe('Choisissez la localisation concernée.');
    });
});
