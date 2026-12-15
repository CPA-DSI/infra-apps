import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { prisma, resetDatabase, createUser, createTicket } from './helpers/db.js';
import { as } from './helpers/http.js';

let admin;
let alice;
let bob;
let ticketAlice;
let ticketBob;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    alice = await createUser({ idN: 10, role: 'USER', withMateriel: true });
    bob = await createUser({ idN: 20, role: 'USER', withMateriel: true });
    ticketAlice = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10, titre: 'Ticket Alice' });
    ticketBob = await createTicket({ materielId: bob.materiel.id_materiels, demandeurIdN: 20, titre: 'Ticket Bob' });
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe('POST /api/tickets', () => {
    it('un USER crée un ticket sur son matériel ; demandeur, statut, priorité et assigné sont imposés', async () => {
        const res = await as(alice).post('/api/tickets').send({
            type: 'DEPANNAGE',
            sous_type: 'MATERIEL_POSTE',
            titre: 'Ignoré',      // ignoré : calculé à partir du type
            description: 'Plus d\'affichage',
            idMateriels: alice.materiel.id_materiels,
            idDemandeur: 20,      // ignoré : forcé à l'utilisateur connecté
            statut: 'RESOLU',     // ignoré : un USER crée toujours NOUVEAU
            idAssigne: 1,         // ignoré : assignation réservée à la DSI
            priorite: 'HAUTE',    // ignoré : priorité fixée par la DSI
        });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
            type: 'DEPANNAGE',
            sous_type: 'MATERIEL_POSTE',
            titre: 'Dépannage – Matériel – Poste de travail',
            idDemandeur: 10,
            idAssigne: null,
            statut: 'NOUVEAU',
            priorite: 'MOYENNE',
            idMateriels: alice.materiel.id_materiels,
        });
        expect(res.body.numeroTicket).toMatch(/^TICK-\d{4}-\d{6}$/);
    });

    it('attribue des numéros de ticket successifs', async () => {
        const body = { type: 'AUTRE', description: 'D', idMateriels: alice.materiel.id_materiels };
        const r1 = await as(alice).post('/api/tickets').send(body);
        const r2 = await as(alice).post('/api/tickets').send(body);
        expect(r1.status).toBe(201);
        expect(r2.status).toBe(201);
        const n1 = Number(r1.body.numeroTicket.slice(-6));
        const n2 = Number(r2.body.numeroTicket.slice(-6));
        expect(n2).toBe(n1 + 1);
    });

    it('un USER ne peut pas créer de ticket sur le matériel d\'un autre (403)', async () => {
        const res = await as(alice).post('/api/tickets').send({
            type: 'AUTRE', description: 'D', idMateriels: bob.materiel.id_materiels,
        });
        expect(res.status).toBe(403);
        expect(res.body).toHaveProperty('error');
    });

    it('refuse un matériel inexistant (400)', async () => {
        const res = await as(alice).post('/api/tickets').send({ type: 'AUTRE', description: 'D', idMateriels: 999999 });
        expect(res.status).toBe(400);
        expect(res.body).toHaveProperty('error');
    });

    it('un admin peut créer un ticket au nom d\'un utilisateur', async () => {
        const res = await as(admin).post('/api/tickets').send({
            type: 'AUTRE', description: 'D', idMateriels: bob.materiel.id_materiels, idDemandeur: 20, idAssigne: 1, statut: 'EN_COURS',
        });
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ idDemandeur: 20, idAssigne: 1, statut: 'EN_COURS', titre: 'Autre', sous_type: null });
    });

    it('un ticket Installation logiciel a pour titre « Installation – Installation logiciel »', async () => {
        const res = await as(alice).post('/api/tickets').send({
            type: 'INSTALLATION', sous_type: 'LOGICIEL', description: 'Installer Adobe Acrobat',
            idMateriels: alice.materiel.id_materiels,
        });
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ type: 'INSTALLATION', sous_type: 'LOGICIEL', titre: 'Installation – Installation logiciel' });
    });

    it.each([
        ['sans type', {}],
        ['de type réservé aux interventions', { type: 'PREVENTIF' }],
        ['Assistance (réservé aux interventions)', { type: 'ASSISTANCE', sous_type: 'COLLABORATION_VISIO' }],
        ['Installation autre que logiciel', { type: 'INSTALLATION', sous_type: 'NOUVEAU_POSTE' }],
        ['Installation sans sous-type', { type: 'INSTALLATION' }],
        ['Dépannage sans sous-type', { type: 'DEPANNAGE' }],
        ['avec le sous-type d\'un autre type', { type: 'DEPANNAGE', sous_type: 'NOUVEAU_POSTE' }],
    ])('refuse un ticket %s (400)', async (_cas, champs) => {
        const res = await as(alice).post('/api/tickets').send({
            ...champs, description: 'D', idMateriels: alice.materiel.id_materiels,
        });
        expect(res.status).toBe(400);
        expect(res.body).toHaveProperty('error');
        expect(await prisma.ticket.count()).toBe(2);
    });
});

describe('Lecture des tickets', () => {
    it('un USER ne liste que ses tickets (demandeur ou assigné)', async () => {
        const assigneAAlice = await createTicket({ materielId: bob.materiel.id_materiels, demandeurIdN: 20, assigneIdN: 10 });

        const res = await as(alice).get('/api/tickets');

        expect(res.status).toBe(200);
        const ids = res.body.map((t) => t.idTicket).sort();
        expect(ids).toEqual([ticketAlice.idTicket, assigneAAlice.idTicket].sort());
    });

    it('un admin liste tous les tickets', async () => {
        const res = await as(admin).get('/api/tickets');
        expect(res.status).toBe(200);
        expect(res.body.map((t) => t.idTicket).sort()).toEqual([ticketAlice.idTicket, ticketBob.idTicket].sort());
    });

    it('la liste fournit la date de fermeture seule (statistiques), null si ouvert', async () => {
        await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'Câble changé' });

        const res = await as(admin).get('/api/tickets');
        const ferme = res.body.find((t) => t.idTicket === ticketAlice.idTicket);
        const ouvert = res.body.find((t) => t.idTicket === ticketBob.idTicket);

        expect(Object.keys(ferme.fermeture)).toEqual(['dateFermeture']);
        expect(Number.isNaN(Date.parse(ferme.fermeture.dateFermeture))).toBe(false);
        expect(ouvert.fermeture).toBeNull();
    });

    it('un USER lit son propre ticket', async () => {
        const res = await as(alice).get(`/api/tickets/${ticketAlice.idTicket}`);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ idTicket: ticketAlice.idTicket, titre: 'Ticket Alice' });
    });

    it('un USER ne peut pas lire le ticket d\'un autre (403)', async () => {
        const res = await as(alice).get(`/api/tickets/${ticketBob.idTicket}`);
        expect(res.status).toBe(403);
        expect(res.body).toHaveProperty('error');
        expect(res.body).not.toHaveProperty('titre');
    });

    it('renvoie 404 pour un ticket inexistant, 400 pour un id non numérique', async () => {
        expect((await as(alice).get('/api/tickets/999999')).status).toBe(404);
        expect((await as(admin).get('/api/tickets/999999')).status).toBe(404);
        expect((await as(alice).get('/api/tickets/abc')).status).toBe(400);
    });

    it('un admin lit n\'importe quel ticket', async () => {
        const res = await as(admin).get(`/api/tickets/${ticketBob.idTicket}`);
        expect(res.status).toBe(200);
        expect(res.body.idTicket).toBe(ticketBob.idTicket);
    });
});

describe('Modification des tickets', () => {
    it('un USER modifie le type de son ticket : le titre suit', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}`)
            .send({ type: 'INSTALLATION', sous_type: 'LOGICIEL', titre: 'Ignoré' });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ type: 'INSTALLATION', sous_type: 'LOGICIEL', titre: 'Installation – Installation logiciel' });
    });

    it('sans type dans la requête, un ancien ticket garde son titre libre', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}`).send({ titre: 'Autre titre', description: 'Nouvelle description' });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ titre: 'Ticket Alice', type: null, description: 'Nouvelle description' });
    });

    it('refuse un type invalide en modification (400)', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}`).send({ type: 'INSTALLATION', sous_type: 'PERIPHERIQUE' });
        expect(res.status).toBe(400);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase.titre).toBe('Ticket Alice');
    });

    it('un USER ne peut pas modifier le ticket d\'un autre (403)', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketBob.idTicket}`).send({ type: 'AUTRE' });
        expect(res.status).toBe(403);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketBob.idTicket } });
        expect(enBase.titre).toBe('Ticket Bob');
    });

    it('un USER ne peut pas changer le statut ni l\'assignation de son ticket (403)', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}`).send({ statut: 'RESOLU', idAssigne: 10 });
        expect(res.status).toBe(403);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase.statut).toBe('NOUVEAU');
    });

    it('un USER ne peut pas changer la priorité de son ticket (403)', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}`).send({ priorite: 'URGENTE' });
        expect(res.status).toBe(403);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase.priorite).toBe('MOYENNE');
    });

    it('un USER ne peut ni assigner ni supprimer un ticket (403)', async () => {
        const assign = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}/assign`).send({ idAssigne: 10 });
        const suppression = await as(alice).delete(`/api/tickets/${ticketAlice.idTicket}`);
        expect(assign.status).toBe(403);
        expect(suppression.status).toBe(403);
        expect(await prisma.ticket.count()).toBe(2);
    });
});

describe('Prise en charge des tickets (PUT /:id/assign)', () => {
    const assigner = (ticket, body) => as(admin).put(`/api/tickets/${ticket.idTicket}/assign`).send(body);

    it('fixe le technicien et la priorité, et passe un ticket NOUVEAU en EN_COURS', async () => {
        const res = await assigner(ticketAlice, { idAssigne: 1, nomAssigne: 'N° 1', priorite: 'URGENTE' });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ idAssigne: 1, priorite: 'URGENTE', statut: 'EN_COURS' });
    });

    it('réassigne un ticket en cours ; sans priorité envoyée, elle est conservée', async () => {
        await assigner(ticketAlice, { idAssigne: 1, priorite: 'HAUTE' });
        const res = await assigner(ticketAlice, { idAssigne: 20 });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ idAssigne: 20, priorite: 'HAUTE', statut: 'EN_COURS' });
    });

    it('refuse une priorité ou un technicien invalide (400) et un ticket inexistant (404)', async () => {
        expect((await assigner(ticketAlice, { idAssigne: 1, priorite: 'CRITIQUE' })).status).toBe(400);
        expect((await assigner(ticketAlice, { idAssigne: 'abc' })).status).toBe(400);
        expect((await assigner({ idTicket: 999999 }, { idAssigne: 1 })).status).toBe(404);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase).toMatchObject({ idAssigne: null, statut: 'NOUVEAU' });
    });

    it('refuse d\'assigner un ticket fermé (409)', async () => {
        await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'Réglé' });
        const res = await assigner(ticketAlice, { idAssigne: 1 });
        expect(res.status).toBe(409);
    });
});

describe('Fermeture des tickets', () => {
    it('un USER ne peut pas fermer son propre ticket (403, permission tickets:close)', async () => {
        const res = await as(alice).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'Réglé' });
        expect(res.status).toBe(403);
        expect(res.body).toHaveProperty('error');
        expect(await prisma.ticketFermeture.count()).toBe(0);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase.statut).toBe('NOUVEAU');
    });

    it('un admin ferme un ticket : statut RESOLU et fiche de fermeture', async () => {
        const res = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: ' Câble changé ', dureeResolution: '30' });

        expect(res.status).toBe(200);
        expect(res.body.statut).toBe('RESOLU');
        expect(res.body.fermeture).toMatchObject({ solution: 'Câble changé', fermePar: 1, dureeResolution: 30 });
    });

    it('la fermeture ajoute le commentaire « 🔒 Ticket fermé » avec la solution et le motif', async () => {
        await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: ' Câble changé ', motif: ' Usure ' });
        await as(admin).put(`/api/tickets/${ticketBob.idTicket}/close`).send({ solution: 'Redémarrage' });

        const commentaires = await prisma.historiqueCommentaire.findMany({ orderBy: { idCommentaire: 'asc' } });
        expect(commentaires).toHaveLength(2);
        expect(commentaires[0]).toMatchObject({
            idTicket: ticketAlice.idTicket,
            contenu: '🔒 Ticket fermé\nSolution : Câble changé\nMotif : Usure',
            idAuteur: 1,
            nomAuteur: 'Utilisateur 1',
        });
        // Sans motif : même texte qu'une clôture depuis une intervention
        expect(commentaires[1].contenu).toBe('🔒 Ticket fermé\nSolution : Redémarrage');
    });

    it('si le commentaire ne peut pas être créé, le ticket n\'est pas fermé', async () => {
        const transactionOrigine = prisma.$transaction.bind(prisma);
        const echecCommentaire = { create: () => Promise.reject(new Error('Écriture du commentaire impossible (simulée)')) };
        const spy = vi.spyOn(prisma, '$transaction').mockImplementationOnce((fn, options) => transactionOrigine(
            tx => fn(new Proxy(tx, { get: (cible, cle) => (cle === 'historiqueCommentaire' ? echecCommentaire : cible[cle]) })),
            options,
        ));
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const res = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'OK' });
            expect(res.status).toBe(500);
        } finally {
            spy.mockRestore();
            consoleSpy.mockRestore();
        }

        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase.statut).toBe('NOUVEAU');
        expect(await prisma.ticketFermeture.count()).toBe(0);
        expect(await prisma.intervention.count()).toBe(0);
        expect(await prisma.historiqueCommentaire.count()).toBe(0);
    });

    it('fermer deux fois renvoie 409 ; une solution vide renvoie 400 ; un ticket inexistant 404', async () => {
        const premiere = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'OK' });
        expect(premiere.status).toBe(200);

        const seconde = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'Encore' });
        expect(seconde.status).toBe(409);
        // La fermeture refusée n'ajoute pas de second commentaire
        expect(await prisma.historiqueCommentaire.count({ where: { idTicket: ticketAlice.idTicket } })).toBe(1);

        const sansSolution = await as(admin).put(`/api/tickets/${ticketBob.idTicket}/close`).send({ solution: '  ' });
        expect(sansSolution.status).toBe(400);

        const inexistant = await as(admin).put('/api/tickets/999999/close').send({ solution: 'OK' });
        expect(inexistant.status).toBe(404);
    });

    it('le détail d\'un ticket fermé inclut sa fiche de fermeture', async () => {
        await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'Câble changé', motif: 'Usure', dureeResolution: '45' });

        const res = await as(alice).get(`/api/tickets/${ticketAlice.idTicket}`);

        expect(res.status).toBe(200);
        expect(res.body.fermeture).toMatchObject({ solution: 'Câble changé', motif: 'Usure', dureeResolution: 45 });
        expect((await as(alice).get(`/api/tickets/${ticketBob.idTicket}`)).status).toBe(403);
        expect((await as(bob).get(`/api/tickets/${ticketBob.idTicket}`)).body.fermeture).toBeNull();
    });

    it('rouvrir un ticket supprime sa fiche de fermeture et permet de le refermer', async () => {
        await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'OK' });

        const reouverture = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}`).send({ statut: 'EN_COURS' });
        expect(reouverture.status).toBe(200);
        expect(await prisma.ticketFermeture.count()).toBe(0);

        const refermeture = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'OK 2' });
        expect(refermeture.status).toBe(200);
    });
});

describe('Statut choisi par la DSI', () => {
    it.each(['RESOLU', 'FERME', 'INCONNU'])('refuse %s à la création et en modification (400) : la clôture exige une solution', async (statut) => {
        const creation = await as(admin).post('/api/tickets').send({
            type: 'AUTRE', description: 'D', idMateriels: bob.materiel.id_materiels, idDemandeur: 20, statut,
        });
        const modification = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}`).send({ statut });
        expect(creation.status).toBe(400);
        expect(modification.status).toBe(400);
        const enBase = await prisma.ticket.findUnique({ where: { idTicket: ticketAlice.idTicket } });
        expect(enBase.statut).toBe('NOUVEAU');
    });

    it('modifier un ticket résolu en renvoyant son statut garde sa fiche de fermeture', async () => {
        await as(admin).put(`/api/tickets/${ticketAlice.idTicket}/close`).send({ solution: 'OK' });
        const res = await as(admin).put(`/api/tickets/${ticketAlice.idTicket}`).send({ statut: 'RESOLU', description: 'Précision' });
        expect(res.status).toBe(200);
        expect(await prisma.ticketFermeture.count()).toBe(1);
    });
});

describe('Commentaires', () => {
    it('un USER commente son ticket ; l\'auteur est forcé à l\'utilisateur connecté', async () => {
        const res = await as(alice).post('/api/commentaires').send({ contenu: 'Toujours en panne', idTicket: ticketAlice.idTicket, idAuteur: 20 });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ contenu: 'Toujours en panne', idTicket: ticketAlice.idTicket, idAuteur: 10 });
    });

    it('un USER ne peut ni commenter ni lire les commentaires du ticket d\'un autre (403)', async () => {
        await prisma.historiqueCommentaire.create({ data: { contenu: 'Secret', idTicket: ticketBob.idTicket, idAuteur: 20 } });

        const post = await as(alice).post('/api/commentaires').send({ contenu: 'Intrusion', idTicket: ticketBob.idTicket });
        const get = await as(alice).get(`/api/commentaires/ticket/${ticketBob.idTicket}`);

        expect(post.status).toBe(403);
        expect(get.status).toBe(403);
        expect(get.body).not.toBeInstanceOf(Array);
        expect(await prisma.historiqueCommentaire.count()).toBe(1);
    });

    it('commenter un ticket inexistant renvoie 404', async () => {
        const res = await as(alice).post('/api/commentaires').send({ contenu: 'X', idTicket: 999999 });
        expect(res.status).toBe(404);
    });

    it('un admin lit les commentaires de tous les tickets', async () => {
        await prisma.historiqueCommentaire.create({ data: { contenu: 'Note de Bob', idTicket: ticketBob.idTicket, idAuteur: 20 } });

        const res = await as(admin).get(`/api/commentaires/ticket/${ticketBob.idTicket}`);

        expect(res.status).toBe(200);
        expect(res.body.map((c) => c.contenu)).toEqual(['Note de Bob']);
    });

    it('seul l\'auteur (ou un admin) peut modifier / supprimer un commentaire', async () => {
        const commentaire = await prisma.historiqueCommentaire.create({
            data: { contenu: 'Message d\'Alice', idTicket: ticketAlice.idTicket, idAuteur: 10 },
        });

        const modifParBob = await as(bob).put(`/api/commentaires/${commentaire.idCommentaire}`).send({ contenu: 'Modifié par Bob' });
        const suppressionParBob = await as(bob).delete(`/api/commentaires/${commentaire.idCommentaire}`);
        expect(modifParBob.status).toBe(403);
        expect(suppressionParBob.status).toBe(403);

        const modifParAlice = await as(alice).put(`/api/commentaires/${commentaire.idCommentaire}`).send({ contenu: 'Corrigé' });
        expect(modifParAlice.status).toBe(200);
        expect(modifParAlice.body.contenu).toBe('Corrigé');

        const suppressionParAdmin = await as(admin).delete(`/api/commentaires/${commentaire.idCommentaire}`);
        expect(suppressionParAdmin.status).toBe(200);
        expect(await prisma.historiqueCommentaire.count()).toBe(0);
    });
});
