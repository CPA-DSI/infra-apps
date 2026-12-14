import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createTicket, createLocal } from './helpers/db.js';
import { as } from './helpers/http.js';
import { periodePrecedente, bornesPeriode, statistiques } from '../services/interventionService.js';

let admin;
let admin2;
let alice;

const intervention = (overrides = {}) => ({
    date_intervention: '2026-11-26T09:30:00',
    type: 'INSTALLATION',
    description: 'Installation du poste',
    duree_minutes: 45,
    ...overrides,
});

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    admin2 = await createUser({ idN: 2, role: 'DIRECTION', withMateriel: true });
    alice = await createUser({ idN: 10, role: 'USER', withMateriel: true });
});

afterAll(async () => {
    await prisma.$disconnect();
});

describe('Interventions créées depuis les tickets', () => {
    it('fermer un ancien ticket sans type crée une intervention DEPANNAGE au nom du technicien', async () => {
        const local = await createLocal('Bureau 3');
        await prisma.materiels.update({ where: { id_materiels: alice.materiel.id_materiels }, data: { id_local: local.id_local } });
        const ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10, titre: 'Écran noir' });

        const res = await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Câble remplacé', dureeResolution: 30 });
        expect(res.status).toBe(200);

        const rows = await prisma.intervention.findMany();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            source: 'TICKET',
            type: 'DEPANNAGE',
            duree_minutes: 30,
            id_technicien: 1,
            nom_technicien: '1 - Utilisateur 1',
            id_ticket: ticket.idTicket,
            id_materiels: alice.materiel.id_materiels,
            id_n_beneficiaire: 10,
            id_local: local.id_local,
            description: 'Écran noir',
            solution: 'Câble remplacé',
            cloture_ticket: true,
        });
    });

    it('fermer un ticket typé reprend son type, son sous-type et sa description', async () => {
        const ticket = await createTicket({
            materielId: alice.materiel.id_materiels, demandeurIdN: 10,
            titre: 'Assistance – Travail collaboratif / Visio', type: 'ASSISTANCE', sousType: 'COLLABORATION_VISIO',
            description: 'Partager son écran dans Teams',
        });

        const res = await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Démonstration faite' });
        expect(res.status).toBe(200);

        const [itv] = await prisma.intervention.findMany();
        expect(itv).toMatchObject({
            type: 'ASSISTANCE',
            sous_type: 'COLLABORATION_VISIO',
            description: 'Partager son écran dans Teams',
            id_ticket: ticket.idTicket,
        });
    });

    it('la case « l\'utilisateur n\'a pas pu travailler » passe de la fermeture à l\'intervention', async () => {
        const t1 = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });
        const t2 = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });
        expect((await as(admin).put(`/api/tickets/${t1.idTicket}/close`).send({ solution: 'OK', utilisateurBloque: true })).status).toBe(200);
        expect((await as(admin).put(`/api/tickets/${t2.idTicket}/close`).send({ solution: 'OK' })).status).toBe(200);

        expect((await prisma.intervention.findFirst({ where: { id_ticket: t1.idTicket } })).utilisateur_bloque).toBe(true);
        expect((await prisma.intervention.findFirst({ where: { id_ticket: t2.idTicket } })).utilisateur_bloque).toBe(false);
    });

    it('fermeture refusée si utilisateurBloque n\'est pas un booléen (400)', async () => {
        const ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });
        const res = await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'OK', utilisateurBloque: 'oui' });
        expect(res.status).toBe(400);
        expect(await prisma.ticketFermeture.count()).toBe(0);
    });

    it('rouvrir le ticket garde son intervention, qui ne le clôture plus', async () => {
        const ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });
        await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'OK', dureeResolution: 30 });

        const res = await as(admin).put(`/api/tickets/${ticket.idTicket}`).send({ statut: 'EN_COURS' });
        expect(res.status).toBe(200);

        const it1 = await prisma.intervention.findFirst({ where: { id_ticket: ticket.idTicket } });
        expect(it1).toMatchObject({ date_suppression: null, cloture_ticket: false, duree_minutes: 30 });

        // Nouvelle fermeture : nouvelle intervention de clôture, l'ancienne reste
        expect((await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Définitif' })).status).toBe(200);
        const actives = await prisma.intervention.findMany({ where: { id_ticket: ticket.idTicket, date_suppression: null }, orderBy: { id_intervention: 'asc' } });
        expect(actives.map(i => [i.solution, i.cloture_ticket])).toEqual([['OK', false], ['Définitif', true]]);
    });

    it('la reprise de la migration copie les tickets déjà fermés', async () => {
        const ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10, statut: 'RESOLU', titre: 'VPN' });
        await prisma.ticketFermeture.create({
            data: { ticketId: ticket.idTicket, solution: 'Profil recréé', fermePar: 2, dureeResolution: 20, dateFermeture: new Date('2025-03-04T10:00:00Z') },
        });

        const sql = fs.readFileSync(path.join(import.meta.dirname, '../prisma/migrations/20261127120000_add_interventions/migration.sql'), 'utf8');
        const insert = sql.slice(sql.indexOf('INSERT INTO "interventions"'));
        await prisma.$executeRawUnsafe(insert);
        // Reprise de la migration intervention_solution_cloture (solution séparée, clôture)
        const sql2 = fs.readFileSync(path.join(import.meta.dirname, '../prisma/migrations/20261127140000_intervention_solution_cloture/migration.sql'), 'utf8');
        const reprise = sql2.slice(sql2.indexOf('UPDATE "interventions"'), sql2.indexOf('CREATE UNIQUE INDEX'));
        for (const requete of reprise.split(/;\s*\n/).map(r => r.replace(/^--.*$/gm, '').trim()).filter(Boolean)) {
            await prisma.$executeRawUnsafe(requete);
        }

        const [row] = await prisma.intervention.findMany();
        expect(row).toMatchObject({
            source: 'TICKET', type: 'DEPANNAGE', duree_minutes: 20, id_technicien: 2,
            nom_technicien: '2 - Utilisateur 2', id_ticket: ticket.idTicket, id_n_beneficiaire: 10,
            description: 'VPN', solution: 'Profil recréé', cloture_ticket: true,
        });
        expect(row.date_intervention.toISOString()).toBe('2025-03-04T10:00:00.000Z');
    });
});

describe('Solution partagée entre ticket et intervention', () => {
    let ticket;
    beforeEach(async () => {
        ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10, titre: 'Imprimante' });
    });

    const cloture = (overrides = {}) => intervention({
        type: 'DEPANNAGE', description: 'Passage au poste', solution: 'Pilote réinstallé', duree_minutes: 40,
        id_ticket: ticket.idTicket, cloturer_ticket: true, ...overrides,
    });

    it('clôturer depuis une intervention ferme le ticket en RESOLU sans seconde intervention', async () => {
        const res = await as(admin).post('/api/interventions').send(cloture());
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ cloture_ticket: true, solution: 'Pilote réinstallé', source: 'MANUELLE' });

        const t = await prisma.ticket.findUnique({ where: { idTicket: ticket.idTicket }, include: { fermeture: true, commentaires: true } });
        expect(t.statut).toBe('RESOLU');
        expect(t.fermeture).toMatchObject({ solution: 'Pilote réinstallé', dureeResolution: 40, fermePar: 1, nomFermePar: '1 - Utilisateur 1' });
        expect(t.fermeture.dateFermeture.getTime()).toBe(new Date('2026-11-26T09:30:00').getTime());
        expect(t.commentaires.map(c => c.contenu)).toEqual(['🔒 Ticket fermé\nSolution : Pilote réinstallé']);
        // Noms enregistrés : conservés si l'utilisateur est supprimé un jour
        expect(t.commentaires[0].nomAuteur).toBe('Utilisateur 1');
        expect(await prisma.intervention.count()).toBe(1);
    });

    it('refuse une clôture sans solution ou sans ticket (400), rien n\'est enregistré', async () => {
        expect((await as(admin).post('/api/interventions').send(cloture({ solution: '  ' }))).status).toBe(400);
        expect((await as(admin).post('/api/interventions').send(cloture({ id_ticket: null }))).status).toBe(400);
        expect(await prisma.intervention.count()).toBe(0);
        expect((await prisma.ticket.findUnique({ where: { idTicket: ticket.idTicket } })).statut).toBe('NOUVEAU');
    });

    it('refuse de clôturer un ticket déjà clôturé (409) et annule l\'intervention', async () => {
        await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Déjà fait' });
        const res = await as(admin).post('/api/interventions').send(cloture());
        expect(res.status).toBe(409);
        expect(await prisma.intervention.count()).toBe(1);
    });

    it('une intervention liée sans la case ne clôture pas le ticket', async () => {
        const res = await as(admin).post('/api/interventions').send(cloture({ cloturer_ticket: false }));
        expect(res.body).toMatchObject({ cloture_ticket: false, solution: 'Pilote réinstallé' });
        expect((await prisma.ticket.findUnique({ where: { idTicket: ticket.idTicket } })).statut).toBe('NOUVEAU');
    });

    it('clôturer en modifiant une intervention existante', async () => {
        const { body: creee } = await as(admin).post('/api/interventions').send(cloture({ cloturer_ticket: false }));
        const res = await as(admin).put(`/api/interventions/${creee.id_intervention}`).send(cloture());
        expect(res.status).toBe(200);
        expect(res.body.cloture_ticket).toBe(true);
        expect((await prisma.ticketFermeture.findUnique({ where: { ticketId: ticket.idTicket } })).solution).toBe('Pilote réinstallé');
    });

    it('modifier l\'intervention de clôture met à jour la fermeture du ticket', async () => {
        // Fermeture depuis la page Tickets, puis correction dans l'historique
        await as(admin).put(`/api/tickets/${ticket.idTicket}/close`).send({ solution: 'Pilote', dureeResolution: 10 });
        const it1 = await prisma.intervention.findFirst({ where: { id_ticket: ticket.idTicket } });

        const maj = await as(admin).put(`/api/interventions/${it1.id_intervention}`).send(intervention({
            type: 'DEPANNAGE', description: 'Imprimante', solution: 'Pilote 2.1 installé', duree_minutes: 25, id_ticket: ticket.idTicket,
        }));
        expect(maj.status).toBe(200);
        expect(maj.body.cloture_ticket).toBe(true);
        expect(await prisma.ticketFermeture.findUnique({ where: { ticketId: ticket.idTicket } }))
            .toMatchObject({ solution: 'Pilote 2.1 installé', dureeResolution: 25 });
    });

    it('l\'intervention de clôture garde son ticket et sa solution', async () => {
        const { body: creee } = await as(admin).post('/api/interventions').send(cloture());
        const autre = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });
        expect((await as(admin).put(`/api/interventions/${creee.id_intervention}`).send(cloture({ id_ticket: autre.idTicket }))).status).toBe(400);
        expect((await as(admin).put(`/api/interventions/${creee.id_intervention}`).send(cloture({ solution: '' }))).status).toBe(400);
    });

    it('suppression refusée tant que le ticket est clôturé, permise après réouverture', async () => {
        const { body: creee } = await as(admin).post('/api/interventions').send(cloture());
        expect((await as(admin).delete(`/api/interventions/${creee.id_intervention}`)).status).toBe(409);
        await as(admin).put(`/api/tickets/${ticket.idTicket}`).send({ statut: 'EN_COURS' });
        expect(await prisma.ticketFermeture.count()).toBe(0);
        expect((await as(admin).delete(`/api/interventions/${creee.id_intervention}`)).status).toBe(204);
    });
});

describe('Saisie manuelle', () => {
    it('le technicien est l\'utilisateur connecté ; bénéficiaire et local viennent du poste', async () => {
        const local = await createLocal('Salle 1');
        await prisma.materiels.update({ where: { id_materiels: alice.materiel.id_materiels }, data: { id_local: local.id_local } });

        const res = await as(admin).post('/api/interventions').send(intervention({
            id_materiels: alice.materiel.id_materiels,
            id_technicien: 2, // ignoré
            source: 'TICKET', // ignoré
        }));

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
            source: 'MANUELLE', id_technicien: 1, nom_technicien: '1 - Utilisateur 1',
            id_n_beneficiaire: 10, id_local: local.id_local, modifiable: true,
        });
    });

    it('refuse un type, une description ou un matériel invalide (400)', async () => {
        expect((await as(admin).post('/api/interventions').send(intervention({ type: 'AUTRE_CHOSE' }))).status).toBe(400);
        expect((await as(admin).post('/api/interventions').send(intervention({ description: '  ' }))).status).toBe(400);
        expect((await as(admin).post('/api/interventions').send(intervention({ id_materiels: 99999 }))).status).toBe(400);
        expect((await as(admin).post('/api/interventions').send(intervention({ date_intervention: 'hier' }))).status).toBe(400);
    });

    it('un technicien ne modifie ni ne supprime que ses propres interventions', async () => {
        const { body: creee } = await as(admin).post('/api/interventions').send(intervention());

        expect((await as(admin2).put(`/api/interventions/${creee.id_intervention}`).send(intervention({ description: 'Piraté' }))).status).toBe(403);
        expect((await as(admin2).delete(`/api/interventions/${creee.id_intervention}`)).status).toBe(403);

        const maj = await as(admin).put(`/api/interventions/${creee.id_intervention}`).send(intervention({ description: 'Corrigé', type: 'PREVENTIF' }));
        expect(maj.status).toBe(200);
        expect(maj.body).toMatchObject({ description: 'Corrigé', type: 'PREVENTIF', id_technicien: 1 });

        expect((await as(admin).delete(`/api/interventions/${creee.id_intervention}`)).status).toBe(204);
        expect((await as(admin).put(`/api/interventions/${creee.id_intervention}`).send(intervention())).status).toBe(404);
    });

    it('enregistre et modifie la case « l\'utilisateur n\'a pas pu travailler »', async () => {
        const sans = await as(admin).post('/api/interventions').send(intervention());
        expect(sans.body.utilisateur_bloque).toBe(false);

        const avec = await as(admin).post('/api/interventions').send(intervention({ utilisateur_bloque: true }));
        expect(avec.status).toBe(201);
        expect(avec.body.utilisateur_bloque).toBe(true);

        const maj = await as(admin).put(`/api/interventions/${avec.body.id_intervention}`).send(intervention({ utilisateur_bloque: false }));
        expect(maj.body.utilisateur_bloque).toBe(false);

        expect((await as(admin).post('/api/interventions').send(intervention({ utilisateur_bloque: 'oui' }))).status).toBe(400);
    });

    it('enregistre le sous-type de Dépannage / Installation, contrôlé selon le type', async () => {
        const dep = await as(admin).post('/api/interventions').send(intervention({ type: 'DEPANNAGE', sous_type: 'RESEAU_CONNEXION' }));
        expect(dep.status).toBe(201);
        expect(dep.body.sous_type).toBe('RESEAU_CONNEXION');

        const maj = await as(admin).put(`/api/interventions/${dep.body.id_intervention}`)
            .send(intervention({ type: 'INSTALLATION', sous_type: 'SALLE_REUNION' }));
        expect(maj.body).toMatchObject({ type: 'INSTALLATION', sous_type: 'SALLE_REUNION' });

        // Facultatif : sans sous-type = non précisé
        expect((await as(admin).post('/api/interventions').send(intervention({ sous_type: '' }))).body.sous_type).toBeNull();
        // Ignoré pour un type sans sous-types
        expect((await as(admin).post('/api/interventions').send(intervention({ type: 'PREVENTIF', sous_type: 'RESEAU' }))).body.sous_type).toBeNull();

        // Sous-type d'un autre type ou inconnu : refusé
        expect((await as(admin).post('/api/interventions').send(intervention({ type: 'DEPANNAGE', sous_type: 'NOUVEAU_POSTE' }))).status).toBe(400);
        expect((await as(admin).post('/api/interventions').send(intervention({ sous_type: 'INCONNU' }))).status).toBe(400);
        expect(await prisma.intervention.count()).toBe(3);
    });

    it('Assistance : sous-types propres, et hors récurrences', async () => {
        const posteAlice = alice.materiel.id_materiels;
        const assistance = (o) => intervention({ type: 'ASSISTANCE', id_materiels: posteAlice, ...o });
        const cree = await as(admin).post('/api/interventions')
            .send(assistance({ date_intervention: '2024-03-04T10:00:00', sous_type: 'AIDE_MESSAGERIE_AGENDA' }));
        expect(cree.status).toBe(201);
        expect(cree.body).toMatchObject({ type: 'ASSISTANCE', sous_type: 'AIDE_MESSAGERIE_AGENDA' });
        await as(admin).post('/api/interventions')
            .send(assistance({ date_intervention: '2024-03-05T10:00:00', sous_type: 'ACCUEIL_FORMATION' }));

        // Sous-type d'un autre type : refusé
        expect((await as(admin).post('/api/interventions').send(assistance({ sous_type: 'MESSAGERIE' }))).status).toBe(400);

        const { stats } = (await as(admin).get('/api/interventions/stats?periode=mois&date=2024-03')).body;
        expect(stats.par_type.ASSISTANCE).toBe(2);
        expect(stats.par_sous_type.ASSISTANCE).toMatchObject({ AIDE_MESSAGERIE_AGENDA: 1, ACCUEIL_FORMATION: 1, NON_PRECISE: 0 });
        // Deux assistances sur le même poste : pas un « matériel à problème »
        expect(stats.recurrences.materiels).toEqual([]);
        expect(stats.recurrences.utilisateurs).toEqual([]);

        // Filtre de l'historique par sous-type (lien du tableau de bord)
        const filtre = await as(admin).get('/api/interventions?periode=mois&date=2024-03&types=ASSISTANCE&sous_type=ACCUEIL_FORMATION');
        expect(filtre.body.stats.total).toBe(1);
    });

    it('un USER n\'a pas accès aux interventions (403)', async () => {
        expect((await as(alice).get('/api/interventions?periode=mois&date=2026-11')).status).toBe(403);
        expect((await as(alice).post('/api/interventions').send(intervention())).status).toBe(403);
    });
});

describe('GET /api/interventions : filtre Jour / Mois / Année', () => {
    beforeEach(async () => {
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2026-11-26T09:30:00', duree_minutes: 45 }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2026-11-26T14:00:00', duree_minutes: 15, type: 'DEPANNAGE' }));
        await as(admin2).post('/api/interventions').send(intervention({ date_intervention: '2026-11-03T10:00:00', duree_minutes: 60 }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2026-02-10T10:00:00', duree_minutes: null }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-12-31T23:30:00' }));
    });

    it('jour : séries par heure', async () => {
        const res = await as(admin).get('/api/interventions?periode=jour&date=2026-11-26');
        expect(res.status).toBe(200);
        expect(res.body.interventions).toHaveLength(2);
        expect(res.body.stats).toMatchObject({ total: 2, duree_totale: 60 });
        expect(res.body.stats.serie).toHaveLength(24);
        expect(res.body.stats.serie[9].total).toBe(1);
        expect(res.body.stats.serie[14].total).toBe(1);
    });

    it('mois : séries par jour, temps par technicien', async () => {
        const res = await as(admin).get('/api/interventions?periode=mois&date=2026-11');
        expect(res.body.stats.total).toBe(3);
        expect(res.body.stats.serie).toHaveLength(30);
        expect(res.body.stats.serie[25].total).toBe(2);
        expect(res.body.stats.par_technicien.map(t => [t.id_technicien, t.duree])).toEqual([[1, 60], [2, 60]]);
        // modifiable seulement pour les siennes
        expect(res.body.interventions.filter(i => i.modifiable)).toHaveLength(2);
    });

    it('année : séries par mois, bornes exclusives', async () => {
        const res = await as(admin).get('/api/interventions?periode=annee&date=2026');
        expect(res.body.stats.total).toBe(4);
        expect(res.body.stats.serie).toHaveLength(12);
        expect(res.body.stats.serie[1].total).toBe(1);
        expect(res.body.stats.serie[10].total).toBe(3);
    });

    it('filtres type, technicien et source', async () => {
        const parType = await as(admin).get('/api/interventions?periode=annee&date=2026&types=DEPANNAGE');
        expect(parType.body.stats.total).toBe(1);
        const miennes = await as(admin2).get('/api/interventions?periode=annee&date=2026&technicien=moi');
        expect(miennes.body.stats.total).toBe(1);
        const tickets = await as(admin).get('/api/interventions?periode=annee&date=2026&source=TICKET');
        expect(tickets.body.stats.total).toBe(0);
    });

    it('compte et filtre les interventions où l\'utilisateur n\'a pas pu travailler', async () => {
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2026-11-20T10:00:00', utilisateur_bloque: true }));
        const tout = await as(admin).get('/api/interventions?periode=mois&date=2026-11');
        expect(tout.body.stats).toMatchObject({ total: 4, interventions_bloquantes: 1, utilisateurs_bloques: 1, temps_bloque: 45 });
        const bloquees = await as(admin).get('/api/interventions?periode=mois&date=2026-11&bloque=1');
        expect(bloquees.body.stats).toMatchObject({ total: 1, utilisateurs_bloques: 1 });
    });

    it('refuse une période ou une date invalide (400)', async () => {
        expect((await as(admin).get('/api/interventions?periode=semaine&date=2026-11')).status).toBe(400);
        expect((await as(admin).get('/api/interventions?periode=jour&date=2026-02-30')).status).toBe(400);
        expect((await as(admin).get('/api/interventions?periode=mois')).status).toBe(400);
    });

    it('plage libre courte : série par jour, bornes incluses', async () => {
        const res = await as(admin).get('/api/interventions?debut=2026-11-03&fin=2026-11-26');
        expect(res.status).toBe(200);
        expect(res.body.decoupage).toBe('jour');
        expect(res.body.stats.total).toBe(3);
        expect(res.body.stats.serie).toHaveLength(24);
        expect(res.body.stats.serie[0]).toMatchObject({ index: 0, date: '2026-11-03', total: 1 });
        expect(res.body.stats.serie[23]).toMatchObject({ date: '2026-11-26', total: 2 });
    });

    it('plage d\'un seul jour : série par heure', async () => {
        const res = await as(admin).get('/api/interventions?debut=2026-11-26&fin=2026-11-26');
        expect(res.body.decoupage).toBe('heure');
        expect(res.body.stats.serie).toHaveLength(24);
        expect(res.body.stats.serie[9].total).toBe(1);
    });

    it('plage longue : série par mois, à cheval sur deux années', async () => {
        const res = await as(admin).get('/api/interventions?debut=2025-12-15&fin=2026-11-30');
        expect(res.body.decoupage).toBe('mois');
        expect(res.body.stats.total).toBe(5);
        expect(res.body.stats.serie).toHaveLength(12);
        expect(res.body.stats.serie[0]).toMatchObject({ date: '2025-12-01', total: 1 });
        expect(res.body.stats.serie[2]).toMatchObject({ date: '2026-02-01', total: 1 });
        expect(res.body.stats.serie[11]).toMatchObject({ date: '2026-11-01', total: 3 });
    });

    it('refuse une plage invalide (400)', async () => {
        expect((await as(admin).get('/api/interventions?debut=2026-11-10&fin=2026-11-01')).status).toBe(400);
        expect((await as(admin).get('/api/interventions?debut=2026-11-01')).status).toBe(400);
        expect((await as(admin).get('/api/interventions?debut=2026-02-30&fin=2026-03-01')).status).toBe(400);
        expect((await as(admin).get('/api/interventions?debut=2000-01-01&fin=2026-01-01')).status).toBe(400);
    });
});

describe('Tableau de bord : période précédente', () => {
    const local = (...a) => new Date(...a);

    it('période passée : la période précédente entière', () => {
        const p = periodePrecedente('mois', bornesPeriode('mois', '2025-03'), local(2026, 10, 27));
        expect(p).toMatchObject({ debut: local(2025, 1, 1), fin: local(2025, 2, 1), aDate: false, aVenir: false });
    });

    it('période en cours : comparaison à date', () => {
        const maintenant = local(2026, 10, 27, 10, 30);
        expect(periodePrecedente('mois', bornesPeriode('mois', '2026-11'), maintenant))
            .toMatchObject({ debut: local(2026, 9, 1), fin: local(2026, 9, 27, 10, 30), aDate: true });
        expect(periodePrecedente('jour', bornesPeriode('jour', '2026-11-27'), maintenant))
            .toMatchObject({ debut: local(2026, 10, 26), fin: local(2026, 10, 26, 10, 30), aDate: true });
        expect(periodePrecedente('annee', bornesPeriode('annee', '2026'), maintenant))
            .toMatchObject({ debut: local(2025, 0, 1), fin: local(2025, 10, 27, 10, 30), aDate: true });
    });

    it('fin de mois et année bissextile ramenées au dernier jour', () => {
        expect(periodePrecedente('mois', bornesPeriode('mois', '2026-03'), local(2026, 2, 31, 9)).fin).toEqual(local(2026, 1, 28, 9));
        expect(periodePrecedente('annee', bornesPeriode('annee', '2028'), local(2028, 1, 29, 9)).fin).toEqual(local(2027, 1, 28, 9));
    });

    it('période à venir', () => {
        expect(periodePrecedente('mois', bornesPeriode('mois', '2026-12'), local(2026, 10, 27)).aVenir).toBe(true);
    });
});

// Le fuseau est imposé par timezone.js (tests/setup.js, server.js) : ces
// résultats ne dépendent pas du fuseau de la machine (essayer avec TZ=UTC).
describe('Fuseau de Madagascar (UTC+03)', () => {
    it('le processus tourne en Indian/Antananarivo', () => {
        expect(process.env.TZ).toBe('Indian/Antananarivo');
    });

    it('une journée commence à minuit heure de Madagascar (21:00 UTC la veille)', () => {
        const { debut, fin } = bornesPeriode('jour', '2026-11-28');
        expect(debut.toISOString()).toBe('2026-11-27T21:00:00.000Z');
        expect(fin.toISOString()).toBe('2026-11-28T21:00:00.000Z');
        expect(bornesPeriode('mois', '2026-12').debut.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    });

    it('heures de pointe et série par heure en heure de Madagascar', () => {
        // Vendredi 27/11 22:30 UTC = samedi 28/11 01:30 à Madagascar
        const it0 = { date_intervention: new Date('2026-11-27T22:30:00Z'), type: 'DEPANNAGE', duree_minutes: 15 };
        const { debut } = bornesPeriode('jour', '2026-11-28');
        const stats = statistiques([it0], 'jour', debut);
        expect(stats.par_jour_heure[5][1]).toBe(1); // samedi (5), 1 h
        expect(stats.serie[1].total).toBe(1);
    });
});

describe('GET /api/interventions/stats', () => {
    beforeEach(async () => {
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-10-05T09:00:00', duree_minutes: 30 }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-10-20T14:00:00', duree_minutes: 30, utilisateur_bloque: true }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-26T09:30:00', duree_minutes: 45, utilisateur_bloque: true }));
        await as(admin2).post('/api/interventions').send(intervention({ date_intervention: '2025-11-03T10:00:00', duree_minutes: 60 }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-04T10:00:00', duree_minutes: 15 }));
    });

    it('renvoie les statistiques sans la liste, avec la période précédente', async () => {
        const res = await as(admin).get('/api/interventions/stats?periode=mois&date=2025-11');
        expect(res.status).toBe(200);
        expect(res.body.interventions).toBeUndefined();
        expect(res.body.stats).toMatchObject({ total: 3, duree_totale: 120, utilisateurs_bloques: 1 });
        expect(res.body.stats.serie).toHaveLength(30);
        expect(res.body.precedent).toMatchObject({ total: 2, duree_totale: 60, utilisateurs_bloques: 1, a_date: false, a_venir: false });
    });

    it('répartit Dépannage et Installation par sous-type, non précisé à part', async () => {
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-06T10:00:00', type: 'DEPANNAGE', sous_type: 'MESSAGERIE' }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-07T10:00:00', type: 'DEPANNAGE', sous_type: 'MESSAGERIE' }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-08T10:00:00', type: 'DEPANNAGE' }));
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-09T10:00:00', sous_type: 'LOGICIEL' }));
        const { stats } = (await as(admin).get('/api/interventions/stats?periode=mois&date=2025-11')).body;

        expect(stats.par_sous_type.DEPANNAGE).toMatchObject({ MESSAGERIE: 2, NON_PRECISE: 1, RESEAU_CONNEXION: 0 });
        // 3 installations du beforeEach sans sous-type + 1 Logiciel
        expect(stats.par_sous_type.INSTALLATION).toMatchObject({ LOGICIEL: 1, NON_PRECISE: 3 });
        expect(stats.par_sous_type.PREVENTIF).toBeUndefined();

        // Filtre de l'historique (clic sur une ligne du tableau de bord)
        const url = '/api/interventions?periode=mois&date=2025-11&types=DEPANNAGE&sous_type=';
        expect((await as(admin).get(`${url}MESSAGERIE`)).body.interventions).toHaveLength(2);
        expect((await as(admin).get(`${url}NON_PRECISE`)).body.interventions).toHaveLength(1);
        expect((await as(admin).get(`${url}INCONNU`)).status).toBe(400);
    });

    it('détaille bloquées par point, jour × heure, durée moyenne par type et série précédente', async () => {
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-05T11:00:00', type: 'DEPANNAGE', duree_minutes: null }));
        const { stats, precedent } = (await as(admin).get('/api/interventions/stats?periode=mois&date=2025-11')).body;

        expect(stats.serie[25]).toMatchObject({ index: 26, total: 1, duree: 45, bloquees: 1 });
        expect(stats.serie[2].bloquees).toBe(0);
        // 3 nov. = lundi 10 h, 4 nov. = mardi 10 h, 5 nov. = mercredi 11 h, 26 nov. = mercredi 9 h
        expect(stats.par_jour_heure).toHaveLength(7);
        expect(stats.par_jour_heure[0][10]).toBe(1);
        expect(stats.par_jour_heure[1][10]).toBe(1);
        expect(stats.par_jour_heure[2][9]).toBe(1);
        expect(stats.par_jour_heure[2][11]).toBe(1);
        expect(stats.par_jour_heure.flat().reduce((s, n) => s + n, 0)).toBe(4);
        // Durée non renseignée : exclue de la moyenne
        expect(stats.duree_moyenne_par_type).toMatchObject({ INSTALLATION: 40, DEPANNAGE: null, AUTRE: null });

        expect(precedent.serie).toHaveLength(31);
        expect(precedent.serie[4]).toMatchObject({ index: 5, total: 1, bloquees: 0 });
        expect(precedent.serie[19]).toMatchObject({ index: 20, total: 1, bloquees: 1 });
    });

    it('utilisateurs bloqués distincts, temps de blocage, durées renseignées et récurrences', async () => {
        const posteAlice = alice.materiel.id_materiels;
        const depannage = (o) => intervention({ type: 'DEPANNAGE', id_materiels: posteAlice, ...o });
        await as(admin).post('/api/interventions').send(depannage({ date_intervention: '2025-11-10T10:00:00', duree_minutes: 30, utilisateur_bloque: true }));
        await as(admin).post('/api/interventions').send(depannage({ date_intervention: '2025-11-12T10:00:00', duree_minutes: 20, utilisateur_bloque: true }));
        // Installation : travail planifié, hors récurrences
        await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-13T10:00:00', id_materiels: posteAlice }));
        // Une seule intervention sur ce poste : pas une récurrence ; durée non renseignée
        await as(admin).post('/api/interventions').send(depannage({ date_intervention: '2025-11-14T10:00:00', id_materiels: admin2.materiel.id_materiels, duree_minutes: null }));

        const { stats, precedent } = (await as(admin).get('/api/interventions/stats?periode=mois&date=2025-11')).body;
        // Bloquantes : les 2 d'Alice + celle du 26 nov. sans bénéficiaire
        expect(stats).toMatchObject({
            total: 7, avec_duree: 6, interventions_bloquantes: 3, utilisateurs_bloques: 2, temps_bloque: 95,
        });
        expect(stats.recurrences.materiels).toEqual([
            { id: posteAlice, total: 2, duree: 50, bloquees: 2, libelle: alice.materiel.code_pc || `Matériel n°${posteAlice}`, detail: 'Utilisateur 10' },
        ]);
        expect(stats.recurrences.utilisateurs).toEqual([
            { id: 10, total: 2, duree: 50, bloquees: 2, libelle: 'Utilisateur 10', detail: alice.materiel.code_pc ?? null },
        ]);
        expect(precedent).toMatchObject({ interventions_bloquantes: 1, utilisateurs_bloques: 1, temps_bloque: 30 });

        // Liens du tableau de bord : historique filtré par matériel ou par bénéficiaire
        const parPoste = await as(admin).get(`/api/interventions?periode=mois&date=2025-11&materiel=${posteAlice}`);
        expect(parPoste.body.stats.total).toBe(3);
        const parPersonne = await as(admin).get('/api/interventions?periode=mois&date=2025-11&beneficiaire=10');
        expect(parPersonne.body.stats.total).toBe(3);
        expect((await as(admin).get('/api/interventions?periode=mois&date=2025-11&materiel=abc')).status).toBe(400);
    });

    it('mêmes chiffres que la page Historique', async () => {
        const stats = await as(admin).get('/api/interventions/stats?periode=annee&date=2025');
        const historique = await as(admin).get('/api/interventions?periode=annee&date=2025');
        expect(stats.body.stats).toEqual(historique.body.stats);
    });

    it('ignore les interventions supprimées, refuse une période invalide, interdit aux USER', async () => {
        const { body } = await as(admin).post('/api/interventions').send(intervention({ date_intervention: '2025-11-10T10:00:00' }));
        await as(admin).delete(`/api/interventions/${body.id_intervention}`);
        expect((await as(admin).get('/api/interventions/stats?periode=mois&date=2025-11')).body.stats.total).toBe(3);
        expect((await as(admin).get('/api/interventions/stats?periode=semaine&date=2025-11')).status).toBe(400);
        expect((await as(alice).get('/api/interventions/stats?periode=mois&date=2025-11')).status).toBe(403);
    });
});

describe('POST /api/interventions/import', () => {
    let local;
    let ticket;

    // Ligne telle que l'envoie la page (libellés déjà convertis par le navigateur)
    const ligne = (overrides = {}) => ({
        ligne: 2,
        date_intervention: '2026-11-25T08:44',
        type: 'DEPANNAGE',
        sous_type: 'RESEAU_CONNEXION',
        description: 'Wi-Fi qui se déconnecte',
        solution: 'Pilote mis à jour',
        duree_minutes: 23,
        code_pc: 'PCP-HP-0302',
        local: '',
        ticket: '',
        utilisateur_bloque: true,
        ...overrides,
    });
    const importer = (lignes, confirmer = false, user = admin) =>
        as(user).post('/api/interventions/import').send({ lignes, confirmer });

    beforeEach(async () => {
        local = await createLocal('BNI');
        await prisma.materiels.update({
            where: { id_materiels: alice.materiel.id_materiels },
            data: { code_pc: 'PCP-HP-0302', id_local: local.id_local },
        });
        ticket = await createTicket({ materielId: alice.materiel.id_materiels, demandeurIdN: 10 });
    });

    it('aperçu : rien n\'est enregistré, chaque ligne a un statut', async () => {
        const res = await importer([
            ligne(),
            ligne({ ligne: 3, code_pc: 'INCONNU' }),
            ligne({ ligne: 4, type: 'AUTRE', sous_type: '', description: 'Formation', code_pc: '', local: 'bni ' }),
        ]);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ total: 3, a_importer: 2, erreurs: 1, doublons: 0, importees: 0 });
        expect(res.body.lignes[1]).toEqual({ ligne: 3, statut: 'erreur', message: 'Matériel « INCONNU » introuvable.' });
        expect(await prisma.intervention.count()).toBe(0);
    });

    it('confirmation : crée les lignes valides au nom de l\'importateur, sans clôturer le ticket', async () => {
        const res = await importer([
            ligne({ ticket: ticket.numeroTicket }),
            ligne({ ligne: 3, description: '  ' }),
        ], true);
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ importees: 1, erreurs: 1 });

        const [it] = await prisma.intervention.findMany();
        expect(it).toMatchObject({
            source: 'IMPORT', id_technicien: 1, nom_technicien: '1 - Utilisateur 1',
            type: 'DEPANNAGE', sous_type: 'RESEAU_CONNEXION', duree_minutes: 23, utilisateur_bloque: true,
            id_materiels: alice.materiel.id_materiels, id_n_beneficiaire: 10, id_local: local.id_local,
            id_ticket: ticket.idTicket, cloture_ticket: false,
        });
        // Heure de Madagascar conservée
        expect(it.date_intervention.getHours()).toBe(8);
        expect(it.date_intervention.getMinutes()).toBe(44);
        expect((await prisma.ticket.findUnique({ where: { idTicket: ticket.idTicket } })).statut).toBe('NOUVEAU');
        expect(await prisma.ticketFermeture.count()).toBe(0);

        // Visible avec le filtre « Importées »
        const liste = await as(admin).get('/api/interventions?debut=2026-11-01&fin=2026-11-30&source=IMPORT');
        expect(liste.body.interventions).toHaveLength(1);
    });

    it('écarte les doublons : déjà en base, même ID, ou répétés dans le fichier', async () => {
        await importer([ligne()], true);
        const [existante] = await prisma.intervention.findMany();

        const res = await importer([
            ligne({ description: 'wi-fi qui se déconnecte' }), // même minute, matériel, description (casse ignorée)
            ligne({ ligne: 3, id_intervention: existante.id_intervention, description: 'Modifiée' }),
            ligne({ ligne: 4, date_intervention: '2026-11-26T10:00' }),
            ligne({ ligne: 5, date_intervention: '2026-11-26T10:00' }),
        ], true);
        expect(res.body).toMatchObject({ total: 4, doublons: 3, importees: 1 });
        expect(res.body.lignes.map(l => l.statut)).toEqual(['doublon', 'doublon', 'ok', 'doublon']);
        expect(res.body.lignes[3].message).toBe('Identique à la ligne 4 du fichier.');
        expect(await prisma.intervention.count()).toBe(2);
    });

    it('reprend les règles de la saisie : type, sous-type, durée, local, ticket', async () => {
        const res = await importer([
            ligne({ type: 'INCONNU' }),
            ligne({ ligne: 3, sous_type: 'NOUVEAU_POSTE' }),
            ligne({ ligne: 4, duree_minutes: 8 * 24 * 60 }),
            ligne({ ligne: 5, local: 'Nulle part' }),
            ligne({ ligne: 6, ticket: 'TICK-0000' }),
            ligne({ ligne: 7, date_intervention: '1990-01-01T10:00' }),
        ]);
        expect(res.body.erreurs).toBe(6);
        expect(res.body.lignes[3].message).toBe('Local « Nulle part » introuvable.');
        expect(res.body.lignes[4].message).toBe('Ticket « TICK-0000 » introuvable.');
    });

    it('technicien du fichier : numéro, « N°x », « x - Nom » ou nom ; vide = importateur', async () => {
        const res = await importer([
            ligne({ technicien: 'N°2' }),
            ligne({ ligne: 3, description: 'B', technicien: '2 - Utilisateur 2' }),
            ligne({ ligne: 4, description: 'C', technicien: 'utilisateur  2' }),
            ligne({ ligne: 5, description: 'D', technicien: '' }),
            ligne({ ligne: 6, description: 'E', technicien: '999' }),
            ligne({ ligne: 7, description: 'F', technicien: 'Inconnu' }),
        ], true);
        expect(res.body).toMatchObject({ importees: 4, erreurs: 2 });
        expect(res.body.lignes[0].avertissements).toEqual(['Technicien 2 - Utilisateur 2 : lui seul pourra modifier cette intervention.']);
        expect(res.body.lignes[3].avertissements).toBeUndefined();
        expect(res.body.lignes[4].message).toBe('Technicien « 999 » introuvable.');
        expect(res.body.lignes[5].message).toBe('Technicien « Inconnu » introuvable.');

        const rows = await prisma.intervention.findMany({ orderBy: { id_intervention: 'asc' } });
        expect(rows.map(r => [r.id_technicien, r.nom_technicien])).toEqual([
            [2, '2 - Utilisateur 2'], [2, '2 - Utilisateur 2'], [2, '2 - Utilisateur 2'], [1, '1 - Utilisateur 1'],
        ]);
    });

    it('utilisateur : celui du poste prime, la colonne sert sans poste', async () => {
        await prisma.materiels.create({ data: { utilisateur: 'Utilisateur 10', equipe: 'Equipe test', caracteristiques: 'Homonyme' } }); // sans id_n : ignoré
        const res = await importer([
            ligne({ utilisateur: 'Utilisateur 2' }),                                   // poste d'Alice : avertissement
            ligne({ ligne: 3, description: 'B', utilisateur: '10 - Utilisateur 10' }), // identique au poste : rien
            ligne({ ligne: 4, description: 'C', code_pc: '', utilisateur: 'N°2' }),
            ligne({ ligne: 5, description: 'D', code_pc: '', utilisateur: 'Personne' }),
        ], true);
        expect(res.body).toMatchObject({ importees: 3, erreurs: 1 });
        expect(res.body.lignes[0].avertissements).toEqual([
            'Utilisateur « Utilisateur 2 » ignoré : le poste PCP-HP-0302 est attribué à 10 - Utilisateur 10.',
        ]);
        expect(res.body.lignes[1].avertissements).toBeUndefined();
        expect(res.body.lignes[3].message).toBe('Utilisateur « Personne » introuvable.');
        const rows = await prisma.intervention.findMany({ orderBy: { id_intervention: 'asc' } });
        expect(rows.map(r => r.id_n_beneficiaire)).toEqual([10, 10, 2]);
    });

    it('nom porté par plusieurs personnes : numéro demandé', async () => {
        await prisma.materiels.update({ where: { id_materiels: admin2.materiel.id_materiels }, data: { utilisateur: 'Utilisateur 1' } });
        const res = await importer([ligne({ technicien: 'Utilisateur 1' })]);
        expect(res.body.lignes[0].message).toBe('Technicien « Utilisateur 1 » : plusieurs personnes portent ce nom, indiquez son numéro (1, 2).');
    });

    it('refuse une liste vide ou trop longue (400), interdit aux USER (403)', async () => {
        expect((await importer([])).status).toBe(400);
        expect((await importer(Array.from({ length: 2001 }, (_, i) => ligne({ ligne: i + 2 })))).status).toBe(400);
        expect((await importer([ligne()], 'oui')).status).toBe(400);
        expect((await importer([ligne()], true, alice)).status).toBe(403);
        expect(await prisma.intervention.count()).toBe(0);
    });
});
