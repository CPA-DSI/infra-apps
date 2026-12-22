import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel, createTicket } from './helpers/db.js';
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

describe('DELETE /api/users/:id : fiches de fermeture conservées', () => {
    it("la fermeture d'un ticket enregistre le nom de qui l'a fermé", async () => {
        const tech = await createUser({ idN: 2, role: 'IT_ADMIN', email: 'tech@test.local', withMateriel: true });
        const poste = await createMateriel();
        const ticket = await createTicket({ materielId: poste.id_materiels });

        const res = await as(tech).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Câble changé' });

        expect(res.status).toBe(200);
        expect(res.body.fermeture).toMatchObject({ fermePar: 2, nomFermePar: '2 - Utilisateur 2' });
    });

    it("supprimer l'utilisateur qui a fermé un ticket garde la fiche, sa solution et son nom", async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const tech = await createUser({ idN: 2, role: 'IT_ADMIN', email: 'tech@test.local', withMateriel: true });
        const poste = await createMateriel();
        const ticket = await createTicket({ materielId: poste.id_materiels });
        expect((await as(tech).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Câble changé', dureeResolution: 30 })).status).toBe(200);
        // Un utilisateur qui a encore un PC ne peut pas être supprimé : on libère d'abord son poste
        await prisma.materiels.update({ where: { id_materiels: tech.materiel.id_materiels }, data: { id_n: null } });

        const res = await as(admin).delete(`/api/users/${tech.id_user}`);

        expect(res.status).toBe(200);
        expect(await prisma.users.findUnique({ where: { id_user: tech.id_user } })).toBeNull();
        const fiche = await prisma.ticketFermeture.findUnique({ where: { ticketId: ticket.idTicket } });
        expect(fiche).toMatchObject({
            solution: 'Câble changé',
            dureeResolution: 30,
            fermePar: null,
            nomFermePar: '2 - Utilisateur 2',
        });
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticket.idTicket } });
        expect(enBase.statut).toBe('RESOLU');
    });

    it("supprimer l'auteur d'un commentaire garde le commentaire et son nom", async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const tech = await createUser({ idN: 2, role: 'IT_ADMIN', email: 'tech@test.local', withMateriel: true });
        const poste = await createMateriel();
        const ticket = await createTicket({ materielId: poste.id_materiels });
        const cree = await as(tech).post('/api/commentaires').send({ idTicket: ticket.idTicket, contenu: '🔒 Ticket fermé\nSolution : Câble changé' });
        expect(cree.status).toBe(201);
        expect(cree.body).toMatchObject({ idAuteur: 2, nomAuteur: 'Utilisateur 2' });

        await prisma.materiels.update({ where: { id_materiels: tech.materiel.id_materiels }, data: { id_n: null } });
        expect((await as(admin).delete(`/api/users/${tech.id_user}`)).status).toBe(200);

        const res = await as(admin).get(`/api/commentaires/ticket/${ticket.idTicket}`);
        expect(res.status).toBe(200);
        expect(res.body).toHaveLength(1);
        expect(res.body[0]).toMatchObject({
            contenu: '🔒 Ticket fermé\nSolution : Câble changé',
            idAuteur: null,
            nomAuteur: 'Utilisateur 2',
            auteur: null,
        });
    });
});

describe('DELETE /api/users/:id : documents et poste', () => {
    it('rattache ses documents à celui qui supprime au lieu d\'échouer', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'bob@test.local' });
        const doc = await prisma.document.create({ data: { nom_fichier: 'contrat.pdf', chemin_stockage: 'uploads/c.pdf', upload_par: 2 } });
        await prisma.documentAcces.create({ data: { id_document: doc.id, id_utilisateur: 2, action: 'VIEW' } });

        const res = await as(admin).delete(`/api/users/${user.id_user}`);

        expect(res.status).toBe(200);
        expect(res.body.documentsRattaches).toBe(1);
        expect(await prisma.users.findUnique({ where: { id_user: user.id_user } })).toBeNull();
        expect(await prisma.userEmail.count({ where: { email: 'bob@test.local' } })).toBe(0);
        expect(await prisma.document.findUnique({ where: { id: doc.id } })).toMatchObject({ upload_par: 1 });
    });

    it('refuse (409) un utilisateur qui a encore un PC, sans rien supprimer', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const user = await createUser({ idN: 2, email: 'bob@test.local', withMateriel: true });

        const res = await as(admin).delete(`/api/users/${user.id_user}`);

        expect(res.status).toBe(409);
        expect(res.body.error).toMatch(/mettez-le d'abord en stock/);
        expect(await prisma.userEmail.count({ where: { email: 'bob@test.local' } })).toBe(1);
    });
});
