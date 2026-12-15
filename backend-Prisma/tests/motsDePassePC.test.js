// Mots de passe des PC (mdp_pc, mdp_admin) : jamais joints à une réponse (listes,
// tickets, tableaux de bord…). La gestion du parc les lit un par un : voir secrets.test.js.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createTicket } from './helpers/db.js';
import { as } from './helpers/http.js';
import { decryptSecret, estChiffre } from '../services/passMailCrypto.js';

const CHAMPS = ['mdp_pc', 'mdp_admin'];
const SECRETS = ['LOCAL-DSI', 'ADMIN-DSI', 'LOCAL-ALICE', 'ADMIN-ALICE'];

let admin;
let alice;
let ticket;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    alice = await createUser({ idN: 10, role: 'USER', withMateriel: true });
    await prisma.materiels.update({ where: { id_n: 1 }, data: { mdp_pc: 'LOCAL-DSI', mdp_admin: 'ADMIN-DSI' } });
    await prisma.materiels.update({ where: { id_n: 10 }, data: { mdp_pc: 'LOCAL-ALICE', mdp_admin: 'ADMIN-ALICE' } });
    ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10, assigneIdN: 1 });
    await prisma.historiqueCommentaire.create({ data: { contenu: 'Vu', idTicket: ticket.idTicket, idAuteur: 1 } });
});

afterAll(async () => {
    await prisma.$disconnect();
});

const attendreSansSecret = (res, statut = 200) => {
    expect(res.status).toBe(statut);
    const corps = JSON.stringify(res.body);
    [...CHAMPS, ...SECRETS].forEach((texte) => expect(corps).not.toContain(texte));
};

describe('Un USER ne reçoit jamais les mots de passe des PC', () => {
    it.each([
        ['la liste des tickets', () => '/api/tickets'],
        ['le détail d\'un ticket', () => `/api/tickets/${ticket.idTicket}`],
        ['les commentaires d\'un ticket', () => `/api/commentaires/ticket/${ticket.idTicket}`],
        ['son tableau de bord', () => '/api/users/me/dashboard'],
        ['sa fiche dans la liste des matériels', () => '/api/materiels_all'],
        ['la liste simple des matériels', () => '/api/materiels_all/simple'],
        ['le détail de son matériel', () => `/api/materiels_all/${alice.materiel.id_materiels}`],
    ])('%s', async (_nom, url) => {
        const res = await as(alice).get(url());
        attendreSansSecret(res);
        // La réponse contient bien des données : l'absence de secret n'est pas due à une liste vide
        expect(Array.isArray(res.body) ? res.body.length : Object.keys(res.body).length).toBeGreaterThan(0);
    });

    it('en créant un ticket ou un commentaire', async () => {
        attendreSansSecret(await as(alice).post('/api/tickets')
            .send({ type: 'AUTRE', description: 'D', idMateriels: alice.materiel.id_materiels }), 201);
        attendreSansSecret(await as(alice).post('/api/commentaires')
            .send({ contenu: 'Merci', idTicket: ticket.idTicket }), 201);
    });
});

describe('Gestion du parc (IT_ADMIN, DIRECTION)', () => {
    it.each(['IT_ADMIN', 'DIRECTION'])('%s voit s\'ils existent dans la liste et le détail, sans leur valeur', async (role) => {
        const gestionnaire = await createUser({ idN: 2, role });
        await prisma.materiels.update({ where: { id_n: 10 }, data: { mdp_admin: null } });
        const attendu = { a_mdp_pc: true, a_mdp_admin: false };

        const liste = await as(gestionnaire).get('/api/materiels_all');
        expect(liste.body.find((m) => m.id_n === 10)).toMatchObject(attendu);
        const detail = await as(gestionnaire).get(`/api/materiels_all/${alice.materiel.id_materiels}`);
        expect(detail.body).toMatchObject(attendu);
        for (const res of [liste, detail]) {
            SECRETS.forEach((secret) => expect(JSON.stringify(res.body)).not.toContain(secret));
            CHAMPS.forEach((champ) => expect([res.body].flat()[0]).not.toHaveProperty(champ));
        }
    });

    it('ne les reçoit pas ailleurs (tickets, utilisateurs)', async () => {
        attendreSansSecret(await as(admin).get('/api/tickets'));
        attendreSansSecret(await as(admin).get('/api/users'));
    });

    it('peut les modifier (chiffrés) ; absent ou vide les conserve, null les supprime', async () => {
        const url = `/api/materiels_all/${alice.materiel.id_materiels}`;
        expect((await as(admin).put(url).send({ mdp_admin: 'CHANGE' })).status).toBe(200);
        expect((await as(admin).put(url).send({ salle: 'B12', mdp_admin: '' })).status).toBe(200);

        const fiche = await prisma.materiels.findUnique({ where: { id_n: 10 }, select: { mdp_pc: true, mdp_admin: true, salle: true } });
        expect(estChiffre(fiche.mdp_admin)).toBe(true);
        expect({ ...fiche, mdp_admin: decryptSecret(fiche.mdp_admin) })
            .toEqual({ mdp_pc: 'LOCAL-ALICE', mdp_admin: 'CHANGE', salle: 'B12' });

        expect((await as(admin).put(url).send({ mdp_admin: null })).status).toBe(200);
        expect((await prisma.materiels.findUnique({ where: { id_n: 10 }, select: { mdp_admin: true } })).mdp_admin).toBeNull();
    });
});
