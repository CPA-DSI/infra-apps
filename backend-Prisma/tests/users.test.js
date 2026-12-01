import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';

beforeEach(async () => {
    await resetDatabase();
});

afterAll(async () => {
    await prisma.$disconnect();
});

const emailsOf = async (idUser) =>
    (await prisma.userEmail.findMany({ where: { user: { id_user: idUser } }, orderBy: { email: 'asc' } }))
        .map((e) => e.email);

describe('PUT /api/users/:id : synchronisation des e-mails', () => {
    it('une mise à jour du rôle seul conserve les e-mails du compte', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'alice@test.local' });

        const res = await as(admin).put(`/api/users/${user.id_user}`).send({ role: 'DIRECTION' });

        expect(res.status).toBe(200);
        expect(res.body.role).toBe('DIRECTION');
        expect(await emailsOf(user.id_user)).toEqual(['alice@test.local']);
    });

    it('une mise à jour du statut seul conserve les e-mails du compte', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'alice@test.local' });

        const res = await as(admin).put(`/api/users/${user.id_user}`).send({ is_active: false });

        expect(res.status).toBe(200);
        expect(await emailsOf(user.id_user)).toEqual(['alice@test.local']);
    });

    it('refuse une liste d\'e-mails vide (400) sans rien supprimer', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'alice@test.local' });

        const res = await as(admin).put(`/api/users/${user.id_user}`).send({ role: 'USER', emails: [] });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/au moins une adresse e-mail/i);
        expect(await emailsOf(user.id_user)).toEqual(['alice@test.local']);
    });

    it('refuse email_1 vide (400) sans rien supprimer', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'alice@test.local' });

        const res = await as(admin).put(`/api/users/${user.id_user}`).send({ email_1: '  ' });

        expect(res.status).toBe(400);
        expect(await emailsOf(user.id_user)).toEqual(['alice@test.local']);
    });

    it('une liste d\'e-mails explicite remplace toujours celle du compte', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'alice@test.local' });

        const res = await as(admin).put(`/api/users/${user.id_user}`).send({
            emails: [
                { email: 'alice.new@test.local', is_primary: true },
                { email: 'alice.bis@test.local' },
            ],
        });

        expect(res.status).toBe(200);
        expect(await emailsOf(user.id_user)).toEqual(['alice.bis@test.local', 'alice.new@test.local']);
    });
});
