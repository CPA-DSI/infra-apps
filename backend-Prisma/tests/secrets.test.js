// Mots de passe des boîtes mail et des PC : chiffrés en base, absents des réponses,
// lus un par un avec une trace de chaque consultation.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';
import { decryptSecret, encryptSecret, estChiffre } from '../services/passMailCrypto.js';
import { chiffrerMotsDePasseEnClair } from '../services/secretsService.js';

const MAIL = 'Boite-Alice-1';
const LOCAL = 'Local-Alice-1';
const AVEC_PC = { select: { mdp_pc: true, mdp_admin: true } };

let admin;
let alice;
let adresse;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    alice = await createUser({ idN: 10, withMateriel: true });
    adresse = await prisma.userEmail.update({
        where: { email: alice.email }, data: { pass_mail: encryptSecret(MAIL) },
    });
    await prisma.materiels.update({ where: { id_n: 10 }, data: { mdp_pc: encryptSecret(LOCAL), code_pc: 'PC-010' } });
});

afterAll(async () => {
    await prisma.$disconnect();
});

const passMailDe = async (email) => (await prisma.userEmail.findUnique({ where: { email } })).pass_mail;
const pcDe = (idN) => prisma.materiels.findUnique({ where: { id_n: idN }, ...AVEC_PC });
const urlMail = () => `/api/user-emails/${adresse.id_uEmail}/mot-de-passe-mail`;
const urlPC = () => `/api/materiels_all/${alice.materiel.id_materiels}/mot-de-passe`;

describe('chiffrerMotsDePasseEnClair (démarrage du serveur)', () => {
    it('chiffre les valeurs en clair, laisse les autres, et ne fait rien la seconde fois', async () => {
        // 200 caractères : longueur maximale de l'ancienne colonne
        const long = 'é'.repeat(200);
        const avant = await passMailDe(alice.email);
        await prisma.userEmail.update({ where: { email: admin.email }, data: { pass_mail: 'clair' } });
        await prisma.materiels.update({ where: { id_n: 10 }, data: { mdp_admin: long } });
        await prisma.materiels.update({ where: { id_n: 1 }, data: { mdp_pc: '', mdp_admin: null } });

        expect(await chiffrerMotsDePasseEnClair()).toBe(2);

        expect(await passMailDe(alice.email)).toBe(avant);
        expect(estChiffre(await passMailDe(admin.email))).toBe(true);
        expect(decryptSecret(await passMailDe(admin.email))).toBe('clair');
        expect(decryptSecret((await pcDe(10)).mdp_admin)).toBe(long);
        expect(await pcDe(1)).toEqual({ mdp_pc: '', mdp_admin: null });
        expect(await chiffrerMotsDePasseEnClair()).toBe(0);
    });
});

describe('Enregistrement chiffré', () => {
    it('création et import d\'un matériel', async () => {
        expect((await as(admin).post('/api/materiels_all')
            .send({ utilisateur: 'Stock', en_stock: true, code_pc: 'PC-NEUF', caracteristiques: 'i5', mdp_pc: 123456, mdp_admin: '' })).status).toBe(201);
        const cree = await prisma.materiels.findFirst({ where: { code_pc: 'PC-NEUF' }, ...AVEC_PC });
        expect(estChiffre(cree.mdp_pc)).toBe(true);
        expect(decryptSecret(cree.mdp_pc)).toBe('123456');
        expect(cree.mdp_admin).toBeNull();

        const res = await as(admin).post('/api/import').send({
            items: [{ 'N° Matricule': 50, Utilisateur: 'Jean Test', 'Caractéristiques': 'i5', Password_Local: 'Importe-1' }],
        });
        expect(res.status).toBe(200);
        expect(estChiffre((await pcDe(50)).mdp_pc)).toBe(true);
        expect(decryptSecret((await pcDe(50)).mdp_pc)).toBe('Importe-1');
    });

    it('réimporter un fichier sans mots de passe conserve ceux du PC', async () => {
        const avant = await pcDe(10);
        const res = await as(admin).post('/api/import').send({
            items: [{ 'N° Matricule': 10, Utilisateur: 'Utilisateur 10', 'Caractéristiques': 'i7', Password_Local: '' }],
        });
        expect(res.status).toBe(200);
        expect((await prisma.materiels.findUnique({ where: { id_n: 10 } })).caracteristiques).toBe('i7');
        expect(await pcDe(10)).toEqual(avant);
    });
});

describe('Absents des réponses', () => {
    it('utilisateurs et adresses : seulement s\'il existe', async () => {
        const reponses = [
            await as(admin).get('/api/users'),
            await as(admin).put(`/api/users/${alice.id_user}`).send({ emails: [{ email: alice.email }] }),
            await as(admin).get(`/api/user-emails/${adresse.id_uEmail}`),
            await as(admin).put(`/api/user-emails/${adresse.id_uEmail}`).send({ email: alice.email }),
        ];
        for (const res of reponses) {
            expect(res.status).toBe(200);
            const corps = JSON.stringify(res.body);
            expect(corps).not.toContain(MAIL);
            expect(corps).not.toMatch(/"(password|password_enc|pass_mail|pass_mail_1)"/);
            expect(corps).toContain('"a_pass_mail":true');
        }
    });
});

describe('Modification du mot de passe d\'une boîte mail', () => {
    const modifier = {
        'PUT /api/users/:id': (pass_mail) => as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ email: alice.email, pass_mail }] }),
        'PUT /api/user-emails/:id': (pass_mail) => as(admin).put(`/api/user-emails/${adresse.id_uEmail}`)
            .send({ email: alice.email, pass_mail }),
    };

    it.each(Object.keys(modifier))('%s : absent ou vide le conserve, null le supprime', async (route) => {
        for (const valeur of [undefined, '']) {
            expect((await modifier[route](valeur)).status).toBe(200);
            expect(decryptSecret(await passMailDe(alice.email))).toBe(MAIL);
        }
        expect((await modifier[route]('Nouvelle-1')).status).toBe(200);
        expect(estChiffre(await passMailDe(alice.email))).toBe(true);
        expect(decryptSecret(await passMailDe(alice.email))).toBe('Nouvelle-1');
        expect((await modifier[route](null)).status).toBe(200);
        expect(await passMailDe(alice.email)).toBeNull();
    });
});

describe('Adresse corrigée : le mot de passe de la boîte suit', () => {
    it.each([
        ['PUT /api/users/:id', () => as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ id_uEmail: adresse.id_uEmail, email: 'corrigee@test.local', pass_mail: '' }] })],
        ['POST /api/users/import', () => as(admin).post('/api/users/import')
            .send({ items: [{ id_n: 10, email_1: 'corrigee@test.local' }] })],
    ])('%s', async (_route, corriger) => {
        expect((await corriger()).status).toBe(200);
        const lignes = await prisma.userEmail.findMany({ where: { user_id: alice.id_user } });
        expect(lignes.map((l) => l.email)).toEqual(['corrigee@test.local']);
        expect(decryptSecret(lignes[0].pass_mail)).toBe(MAIL);
        expect(lignes[0].password).toBe(adresse.password);
    });
});

describe('Consultation, un mot de passe à la fois', () => {
    it('renvoie le mot de passe et enregistre qui l\'a lu', async () => {
        expect((await as(admin).post(urlMail())).body).toEqual({ motDePasse: MAIL });
        expect((await as(admin).post(urlPC()).send({ champ: 'mdp_pc' })).body).toEqual({ motDePasse: LOCAL });

        const journal = await as(admin).get('/api/users/consultations-mots-de-passe');
        expect(journal.status).toBe(200);
        expect(journal.body).toMatchObject([
            { type: 'PC_LOCAL', cible: 'PC-010 - Utilisateur 10', nom_auteur: '1 - Utilisateur 1', id_n_auteur: 1 },
            { type: 'BOITE_MAIL', cible: alice.email, nom_auteur: '1 - Utilisateur 1', id_n_auteur: 1 },
        ]);
        expect(JSON.stringify(journal.body)).not.toContain(MAIL);
    });

    it('lit aussi une ancienne valeur encore en clair', async () => {
        await prisma.materiels.update({ where: { id_n: 10 }, data: { mdp_admin: 'ancien' } });
        expect((await as(admin).post(urlPC()).send({ champ: 'mdp_admin' })).body).toEqual({ motDePasse: 'ancien' });
    });

    it('refuse un USER, même pour ses propres mots de passe, sans trace ni secret', async () => {
        for (const res of [
            await as(alice).post(urlMail()),
            await as(alice).post(urlPC()).send({ champ: 'mdp_pc' }),
            await as(alice).get('/api/users/consultations-mots-de-passe'),
        ]) {
            expect(res.status).toBe(403);
            expect(res.body).not.toHaveProperty('motDePasse');
        }
        expect(await prisma.consultationMotDePasse.count()).toBe(0);
    });

    it('champ invalide (400), mot de passe ou fiche inexistants (404) : aucune trace', async () => {
        expect((await as(admin).post(urlPC()).send({ champ: 'utilisateur' })).status).toBe(400);
        expect((await as(admin).post(urlPC()).send({ champ: 'mdp_admin' })).status).toBe(404);
        expect((await as(admin).post('/api/materiels_all/9999/mot-de-passe').send({ champ: 'mdp_pc' })).status).toBe(404);
        expect((await as(admin).post('/api/user-emails/9999/mot-de-passe-mail')).status).toBe(404);
        expect(await prisma.consultationMotDePasse.count()).toBe(0);
    });

    it('la trace reste après la suppression de son auteur', async () => {
        const tech = await createUser({ idN: 2, role: 'IT_ADMIN' });
        await as(tech).post(urlMail());
        expect((await as(admin).delete(`/api/users/${tech.id_user}`)).status).toBe(200);
        expect(await prisma.consultationMotDePasse.findFirst()).toMatchObject({ id_n_auteur: null, nom_auteur: 'N°2' });
    });
});
