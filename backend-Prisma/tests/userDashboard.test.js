import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createTicket } from './helpers/db.js';
import { as } from './helpers/http.js';

let alice;

beforeEach(async () => {
    await resetDatabase();
    alice = await createUser({ idN: 10, role: 'USER', withMateriel: true });
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe('GET /api/users/me/dashboard', () => {
    it('compte les tickets RESOLU et FERME comme fermés, les autres comme ouverts', async () => {
        const materielId = alice.materiel.id_materiels;
        for (const statut of ['NOUVEAU', 'EN_COURS', 'RESOLU', 'RESOLU', 'FERME']) {
            await createTicket({ materielId, demandeurIdN: 10, statut });
        }

        const res = await as(alice).get('/api/users/me/dashboard');

        expect(res.status).toBe(200);
        expect(res.body.tickets).toMatchObject({
            total: 5,
            ouverts: 2,
            fermes: 3,
            parStatut: { NOUVEAU: 1, EN_COURS: 1, RESOLU: 2, FERME: 1 },
        });
    });

    it('un ticket fermé depuis la page Tickets (statut RESOLU) n\'est plus compté ouvert', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
        const ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });

        const close = await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Redémarrage' });
        expect(close.status).toBe(200);
        expect(close.body.statut).toBe('RESOLU');

        const res = await as(alice).get('/api/users/me/dashboard');
        expect(res.body.tickets).toMatchObject({ total: 1, ouverts: 0, fermes: 1 });
    });
});
