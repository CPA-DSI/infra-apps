// Comptes : un changement de mot de passe vaut pour toutes les adresses, aucun mot
// de passe par défaut commun, changement imposé appliqué par l'API, et un
// administrateur ne peut pas supprimer son propre compte.
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, DEFAULT_PASSWORD } from './helpers/db.js';
import { as, anonymous } from './helpers/http.js';

const NOUVEAU = 'Nouveau-Mdp-1';
const SECONDAIRE = 'secondaire@test.local';
// Anciennes valeurs par défaut, écrites dans le code
const ANCIENS_DEFAUTS = ['123456', '123456789', 'User123456'];

let admin;
let alice;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    alice = await createUser({ idN: 10 });
});

afterAll(async () => {
    await prisma.$disconnect();
});

const connexion = async (email, password) =>
    (await anonymous.post('/api/auth/login').send({ email, password })).status;
// Comparaison directe en base : la connexion est limitée à 10 essais par adresse
const accepte = async (email, password) =>
    bcrypt.compare(password, (await prisma.userEmail.findUnique({ where: { email } })).password);
const adressesDe = (idN) => prisma.userEmail.findMany({
    where: { user: { id_n: idN } }, orderBy: { id_uEmail: 'asc' },
});
const doitChanger = async (idN) =>
    (await prisma.users.findUnique({ where: { id_n: idN } })).must_change_password;

// Mot de passe attribué par le serveur : aléatoire, renvoyé une fois, cohérent avec le hash
const attendreMotDePasseGenere = async (adresse, clair) => {
    expect(clair).toMatch(/^[A-Za-z2-9]{14}$/);
    expect(await bcrypt.compare(clair, adresse.password)).toBe(true);
    for (const ancien of ANCIENS_DEFAUTS) {
        expect(await bcrypt.compare(ancien, adresse.password)).toBe(false);
    }
};

describe('Un changement de mot de passe vaut pour toutes les adresses du compte', () => {
    beforeEach(async () => {
        await prisma.userEmail.create({
            data: { user_id: alice.id_user, email: SECONDAIRE, password: await bcrypt.hash(DEFAULT_PASSWORD, 4) },
        });
    });

    const attendreNouveauPartout = async () => {
        for (const email of [alice.email, SECONDAIRE]) {
            expect(await connexion(email, DEFAULT_PASSWORD)).toBe(401);
            expect(await connexion(email, NOUVEAU)).toBe(200);
        }
        // Les autres comptes ne sont pas touchés
        expect(await connexion(admin.email, DEFAULT_PASSWORD)).toBe(200);
    };

    it('update-passwords', async () => {
        const res = await as(alice).post('/api/auth/update-passwords').send({ oldPassword: DEFAULT_PASSWORD, p1: NOUVEAU });
        expect(res.status).toBe(200);
        await attendreNouveauPartout();
    });

    it.each([['principale', () => alice.email], ['secondaire', () => SECONDAIRE]])(
        'reset-password demandé avec l\'adresse %s', async (_libelle, email) => {
            const token = 'jeton-de-test';
            await prisma.passwordResetToken.create({
                data: {
                    email: email(),
                    token: crypto.createHash('sha256').update(token).digest('hex'),
                    expiresAt: new Date(Date.now() + 60_000),
                },
            });
            expect((await anonymous.post('/api/auth/reset-password').send({ token, password: NOUVEAU })).status).toBe(200);
            await attendreNouveauPartout();
        });

    // Mot de passe changé par un administrateur sur une seule des adresses
    const parAdmin = {
        'PUT /api/users/:id (principale)': () => as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ email: alice.email, password: NOUVEAU }, { email: SECONDAIRE }] }),
        'PUT /api/users/:id (secondaire)': () => as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ email: alice.email }, { email: SECONDAIRE, password: NOUVEAU }] }),
        'PUT /api/user-emails/:id': async () => {
            const [, secondaire] = await adressesDe(10);
            return as(admin).put(`/api/user-emails/${secondaire.id_uEmail}`).send({ email: SECONDAIRE, password: NOUVEAU });
        },
    };

    it.each(Object.keys(parAdmin))('%s', async (route) => {
        expect((await parAdmin[route]()).status).toBe(200);
        for (const email of [alice.email, SECONDAIRE]) {
            expect(await accepte(email, NOUVEAU)).toBe(true);
            expect(await accepte(email, DEFAULT_PASSWORD)).toBe(false);
        }
        expect(await accepte(admin.email, DEFAULT_PASSWORD)).toBe(true);
    });

    it('PUT /api/users/:id : refuse (400) deux mots de passe différents, sans rien changer', async () => {
        const res = await as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ email: alice.email, password: NOUVEAU }, { email: SECONDAIRE, password: 'Autre-Mdp-2' }] });
        expect(res.status).toBe(400);
        expect(await accepte(alice.email, DEFAULT_PASSWORD)).toBe(true);
        expect(await accepte(SECONDAIRE, DEFAULT_PASSWORD)).toBe(true);
    });

    describe('et annule les liens « mot de passe oublié » déjà envoyés', () => {
        const creerLien = (token, email) => prisma.passwordResetToken.create({
            data: {
                email,
                token: crypto.createHash('sha256').update(token).digest('hex'),
                expiresAt: new Date(Date.now() + 60_000),
            },
        });
        const utiliser = async (token, password) =>
            (await anonymous.post('/api/auth/reset-password').send({ token, password })).status;

        const changements = {
            ...parAdmin,
            'reset-password avec un autre lien': async () => {
                await creerLien('lien-utilise', alice.email);
                return anonymous.post('/api/auth/reset-password').send({ token: 'lien-utilise', password: NOUVEAU });
            },
            'update-passwords': () => as(alice).post('/api/auth/update-passwords')
                .send({ oldPassword: DEFAULT_PASSWORD, p1: NOUVEAU }),
            'force-change-password': async () => {
                await prisma.users.update({ where: { id_user: alice.id_user }, data: { must_change_password: true } });
                return as(alice).post('/api/auth/force-change-password').send({ password: NOUVEAU });
            },
            'reinitialiser-mot-de-passe': () => as(admin).post(`/api/users/${alice.id_user}/reinitialiser-mot-de-passe`),
        };

        it.each(Object.keys(changements))('%s', async (route) => {
            await creerLien('lien-principal', alice.email);
            await creerLien('lien-secondaire', SECONDAIRE);
            await creerLien('lien-autre-compte', admin.email);

            expect((await changements[route]()).status).toBe(200);

            expect(await utiliser('lien-principal', 'Pirate-Mdp-3')).toBe(400);
            expect(await utiliser('lien-secondaire', 'Pirate-Mdp-3')).toBe(400);
            expect(await accepte(alice.email, 'Pirate-Mdp-3')).toBe(false);
            expect(await utiliser('lien-autre-compte', NOUVEAU)).toBe(200);
        });
    });
});

describe('Nouveau compte : mot de passe aléatoire, à changer à la première connexion', () => {
    it('POST /api/users : différent pour chaque compte, commun à ses adresses', async () => {
        const generes = [];
        for (const idN of [50, 51]) {
            const res = await as(admin).post('/api/users')
                .send({ id_n: idN, emails: [{ email: `a${idN}@test.local` }, { email: `b${idN}@test.local` }] });
            expect(res.status).toBe(201);
            generes.push(res.body.motDePasseGenere);
        }
        const [a50, b50] = await adressesDe(50);
        const [a51] = await adressesDe(51);
        await attendreMotDePasseGenere(a50, generes[0]);
        await attendreMotDePasseGenere(b50, generes[0]);
        await attendreMotDePasseGenere(a51, generes[1]);
        expect(generes[0]).not.toBe(generes[1]);
        expect(await doitChanger(50)).toBe(true);
    });

    it('POST /api/users : le mot de passe saisi est conservé et sert aussi à l\'adresse secondaire', async () => {
        const res = await as(admin).post('/api/users')
            .send({ id_n: 50, email_1: 'a@test.local', password_1: NOUVEAU, email_2: 'b@test.local' });
        expect(res.status).toBe(201);
        expect(res.body.motDePasseGenere).toBeNull();
        expect(await connexion('a@test.local', NOUVEAU)).toBe(200);
        expect(await connexion('b@test.local', NOUVEAU)).toBe(200);
    });

    it('POST /api/users/import', async () => {
        const res = await as(admin).post('/api/users/import')
            .send({ items: [{ id_n: 50, email_1: 'a@test.local' }, { id_n: 51, email_1: 'b@test.local' }] });
        expect(res.body.stats.success).toBe(2);
        const [a] = await adressesDe(50);
        const [b] = await adressesDe(51);
        const { comptes } = res.body;
        expect(comptes).toMatchObject([{ id_n: 50, email: 'a@test.local' }, { id_n: 51, email: 'b@test.local' }]);
        await attendreMotDePasseGenere(a, comptes[0].motDePasse);
        await attendreMotDePasseGenere(b, comptes[1].motDePasse);
        expect(comptes[0].motDePasse).not.toBe(comptes[1].motDePasse);
        expect(await doitChanger(50)).toBe(true);
    });

    it('POST /api/materiels_all : compte créé avec le matériel', async () => {
        const res = await as(admin).post('/api/materiels_all')
            .send({ id_n: 50, utilisateur: 'Jean Test', equipe: 'Compta', caracteristiques: 'i5' });
        expect(res.status).toBe(201);
        const adresses = await adressesDe(50);
        expect(adresses).toHaveLength(2);
        expect(res.body.compteCree).toMatchObject({ id_n: 50, email: adresses[0].email });
        for (const adresse of adresses) await attendreMotDePasseGenere(adresse, res.body.compteCree.motDePasse);
        expect(await doitChanger(50)).toBe(true);
    });

    it('POST /api/import : compte créé avec l\'import des matériels', async () => {
        const res = await as(admin).post('/api/import')
            .send({ items: [{ 'N° Matricule': 50, Utilisateur: 'Jean Test', 'Caractéristiques': 'i5' }] });
        expect(res.status).toBe(200);
        const [adresse] = await adressesDe(50);
        await attendreMotDePasseGenere(adresse, res.body.createdUsers[0].password);
        // Mot de passe de la boîte mail : jamais inventé
        expect(adresse.pass_mail).toBeNull();
        expect(await doitChanger(50)).toBe(true);
    });
});

describe('Adresse ajoutée sans mot de passe à un compte existant', () => {
    const ajouter = {
        'POST /api/user-emails': () => as(admin).post('/api/user-emails')
            .send({ user_id: alice.id_user, email: SECONDAIRE }),
        'PUT /api/users/:id': () => as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ email: alice.email }, { email: SECONDAIRE }] }),
        'POST /api/users/import': () => as(admin).post('/api/users/import')
            .send({ items: [{ id_n: 10, email_2: SECONDAIRE }] }),
    };

    it.each(Object.keys(ajouter))('%s : reprend le mot de passe du compte', async (route) => {
        expect((await ajouter[route]()).status).toBeLessThan(300);
        expect(await accepte(SECONDAIRE, '123456')).toBe(false);
        expect(await accepte(SECONDAIRE, DEFAULT_PASSWORD)).toBe(true);
        expect(await doitChanger(10)).toBe(false);
    });

    it.each(Object.keys(ajouter).filter((r) => !r.startsWith('PUT')))(
        '%s : compte sans aucune adresse, mot de passe aléatoire à changer', async (route) => {
            await prisma.userEmail.deleteMany({ where: { user_id: alice.id_user } });
            const res = await ajouter[route]();
            expect(res.status).toBeLessThan(300);
            const [adresse] = await adressesDe(10);
            await attendreMotDePasseGenere(adresse, res.body.motDePasseGenere ?? res.body.comptes[0].motDePasse);
            expect(await doitChanger(10)).toBe(true);
        });

    it('PUT /api/users/:id : reprend le nouveau mot de passe principal s\'il change en même temps', async () => {
        const res = await as(admin).put(`/api/users/${alice.id_user}`)
            .send({ emails: [{ email: alice.email, password: NOUVEAU }, { email: SECONDAIRE }] });
        expect(res.status).toBe(200);
        expect(await accepte(SECONDAIRE, NOUVEAU)).toBe(true);
        expect(await accepte(SECONDAIRE, DEFAULT_PASSWORD)).toBe(false);
    });
});

describe('Changement de mot de passe imposé : appliqué par l\'API', () => {
    const imposer = (user) => prisma.users.update({ where: { id_user: user.id_user }, data: { must_change_password: true } });

    it('refuse les autres routes (403), même avec un jeton qui ne le mentionne pas', async () => {
        await imposer(admin);
        for (const url of ['/api/users', '/api/tickets', '/api/materiels_all', '/api/documents']) {
            const res = await as(admin).get(url);
            expect(res.status).toBe(403);
            expect(res.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
            // Ne doit pas être pris pour une fin de session par le frontend
            expect(res.body.error).not.toMatch(/token|activer votre compte/i);
        }
    });

    it('laisse le profil et la déconnexion, puis tout après le changement', async () => {
        await imposer(admin);
        expect((await as(admin).get('/api/auth/me')).body.must_change_password).toBe(true);
        expect((await as(admin).post('/api/auth/logout')).status).toBe(200);

        const res = await as(admin).post('/api/auth/force-change-password').send({ password: NOUVEAU });
        expect(res.status).toBe(200);
        const jeton = await prisma.users.findUnique({ where: { id_user: admin.id_user } });
        expect((await as(admin, { token_version: jeton.token_version }).get('/api/users')).status).toBe(200);
    });
});

describe('POST /api/users/:id/reinitialiser-mot-de-passe', () => {
    const url = (user) => `/api/users/${user.id_user}/reinitialiser-mot-de-passe`;

    it('remplace le mot de passe de toutes les adresses, ferme les sessions et impose un changement', async () => {
        await prisma.userEmail.create({
            data: { user_id: alice.id_user, email: SECONDAIRE, password: await bcrypt.hash(DEFAULT_PASSWORD, 4) },
        });
        const res = await as(admin).post(url(alice));
        expect(res.status).toBe(200);
        for (const adresse of await adressesDe(10)) await attendreMotDePasseGenere(adresse, res.body.motDePasse);
        expect(await doitChanger(10)).toBe(true);
        expect((await as(alice).get('/api/auth/me')).body.error).toBe('Token invalide.');
        // Les autres comptes ne sont pas touchés
        expect(await accepte(admin.email, DEFAULT_PASSWORD)).toBe(true);
    });

    it('refuse un USER, son propre compte et un compte inconnu, sans rien changer', async () => {
        expect((await as(alice).post(url(admin))).status).toBe(403);
        expect((await as(admin).post(url(admin))).status).toBe(403);
        expect((await as(admin).post(url({ id_user: 9999 }))).status).toBe(404);
        expect(await accepte(admin.email, DEFAULT_PASSWORD)).toBe(true);
    });
});

describe('DELETE /api/users/:id', () => {
    it('refuse (403) la suppression de son propre compte', async () => {
        const res = await as(admin).delete(`/api/users/${admin.id_user}`);
        expect(res.status).toBe(403);
        expect(await adressesDe(1)).toHaveLength(1);
    });

    it('permet toujours de supprimer un autre compte', async () => {
        expect((await as(admin).delete(`/api/users/${alice.id_user}`)).status).toBe(200);
        expect(await prisma.users.findUnique({ where: { id_n: 10 } })).toBeNull();
    });
});
