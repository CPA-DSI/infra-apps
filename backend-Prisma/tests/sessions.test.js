// Révocation des sessions : un changement de mot de passe rend inutilisables les
// jetons déjà émis (users.token_version).
import crypto from 'crypto';
import request from 'supertest';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, DEFAULT_PASSWORD } from './helpers/db.js';
import { app, as, anonymous, cookieFor } from './helpers/http.js';

const NOUVEAU = 'Nouveau-Mdp-1';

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

// Cookies « token » posés par une réponse, sous la forme envoyée par le navigateur
const cookiesSession = (res) => (res.headers['set-cookie'] || [])
    .filter((c) => c.startsWith('token=')).map((c) => c.split(';')[0]);
const moi = (cookie) => request(app).get('/api/auth/me').set('Cookie', cookie);
const connecter = async (email, password = DEFAULT_PASSWORD) => {
    const res = await anonymous.post('/api/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return cookiesSession(res)[0];
};
const attendreRevoquee = async (cookie) => {
    const res = await moi(cookie);
    expect(res.status).toBe(403);
    // Message reconnu par le frontend comme une fin de session (services/api/client.js)
    expect(res.body.error).toBe('Token invalide.');
    expect(cookiesSession(res)).toEqual([]);
};

describe('Changement de mot de passe par l\'utilisateur', () => {
    it.each([
        ['update-passwords', false, { oldPassword: DEFAULT_PASSWORD, p1: NOUVEAU }],
        ['force-change-password', true, { password: NOUVEAU }],
    ])('%s : la session en cours continue, les autres sont révoquées', async (route, impose, corps) => {
        await prisma.users.update({ where: { id_user: alice.id_user }, data: { must_change_password: impose } });
        const autreSession = await connecter(alice.email);

        const res = await as(alice).post(`/api/auth/${route}`).send(corps);

        expect(res.status).toBe(200);
        const cookies = cookiesSession(res);
        expect(cookies).toHaveLength(1);
        expect((await moi(cookies[0])).status).toBe(200);
        await attendreRevoquee(autreSession);
        expect((await moi(await connecter(alice.email, NOUVEAU))).status).toBe(200);
    });

    it('un ancien mot de passe erroné ne révoque rien', async () => {
        const session = await connecter(alice.email);
        const res = await as(alice).post('/api/auth/update-passwords').send({ oldPassword: 'faux', p1: NOUVEAU });
        expect(res.status).toBe(401);
        expect((await moi(session)).status).toBe(200);
    });
});

it('la réinitialisation par e-mail révoque toutes les sessions du compte, et seulement celles-là', async () => {
    const sessionAlice = await connecter(alice.email);
    const sessionAdmin = await connecter(admin.email);
    const token = 'jeton-de-test';
    await prisma.passwordResetToken.create({
        data: {
            email: alice.email,
            token: crypto.createHash('sha256').update(token).digest('hex'),
            expiresAt: new Date(Date.now() + 60_000),
        },
    });

    expect((await anonymous.post('/api/auth/reset-password').send({ token, password: NOUVEAU })).status).toBe(200);

    await attendreRevoquee(sessionAlice);
    expect((await moi(sessionAdmin)).status).toBe(200);
});

describe('Modification du compte par un administrateur', () => {
    const modifier = {
        'PUT /api/users/:id': (cible, password) => as(admin).put(`/api/users/${cible.id_user}`)
            .send({ emails: [{ email: cible.email, password, is_primary: true }] }),
        'PUT /api/user-emails/:id': (cible, password) => as(admin).put(`/api/user-emails/${cible.emails[0].id_uEmail}`)
            .send({ email: cible.email, password }),
    };

    it.each(Object.keys(modifier))('%s : un nouveau mot de passe révoque les sessions', async (route) => {
        const session = cookieFor(alice);
        expect((await modifier[route](alice, NOUVEAU)).status).toBe(200);
        await attendreRevoquee(session);
    });

    it.each(Object.keys(modifier))('%s : renvoyer le mot de passe actuel ne déconnecte personne', async (route) => {
        const session = cookieFor(alice);
        expect((await modifier[route](alice, DEFAULT_PASSWORD)).status).toBe(200);
        expect((await moi(session)).status).toBe(200);
    });

    it.each(Object.keys(modifier))('%s : sur son propre compte, l\'administrateur reste connecté', async (route) => {
        const autreSession = cookieFor(admin);
        const res = await modifier[route](admin, NOUVEAU);
        expect(res.status).toBe(200);
        expect((await moi(cookiesSession(res)[0])).status).toBe(200);
        await attendreRevoquee(autreSession);
    });

    it('remplacer l\'adresse du compte révoque les sessions', async () => {
        const session = cookieFor(alice);
        const res = await as(admin).put(`/api/users/${alice.id_user}`).send({ email_1: 'nouvelle@test.local' });
        expect(res.status).toBe(200);
        await attendreRevoquee(session);
    });
});
