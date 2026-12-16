// Délais cibles des tickets, échéance d'un document et fiche d'un poste (étiquette QR).
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { prisma, resetDatabase, createUser, createTicket } from './helpers/db.js';
import { as } from './helpers/http.js';
import { dateLimiteTicket } from '../constants/delaisTickets.js';
import { formatTicket } from '../services/ticketService.js';

let admin;
let user;
let autre;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    user = await createUser({ idN: 10, withMateriel: true });
    autre = await createUser({ idN: 11, withMateriel: true });
});
afterAll(() => prisma.$disconnect());

describe('Délais cibles', () => {
    const limite = (creation, priorite) => dateLimiteTicket({ dateCreation: new Date(creation), priorite });

    it('compte le délai de la priorité en sautant les week-ends', () => {
        // 2026-12-14 = lundi
        expect(limite('2026-12-14T09:00:00', 'URGENTE')).toEqual(new Date('2026-12-14T13:00:00'));
        expect(limite('2026-12-14T09:00:00', 'HAUTE')).toEqual(new Date('2026-12-15T09:00:00'));
        expect(limite('2026-12-17T09:00:00', 'MOYENNE')).toEqual(new Date('2026-12-22T09:00:00'));
        expect(limite('2026-12-14T09:00:00', 'BASSE')).toEqual(new Date('2026-12-21T09:00:00'));
        // Vendredi 22 h + 4 h : 2 h vendredi, 2 h lundi ; créé le samedi : compté dès lundi
        expect(limite('2026-12-18T22:00:00', 'URGENTE')).toEqual(new Date('2026-12-21T02:00:00'));
        expect(limite('2026-12-19T15:00:00', 'URGENTE')).toEqual(new Date('2026-12-21T04:00:00'));
        expect(limite('2026-12-14T09:00:00', 'INCONNUE')).toBeNull();
    });

    it('enRetard pour un ticket ouvert, resoluDansDelai pour un ticket résolu', () => {
        const base = { dateCreation: new Date('2026-01-05T09:00:00'), priorite: 'HAUTE' };
        expect(formatTicket({ ...base, statut: 'EN_COURS' })).toMatchObject({ enRetard: true, resoluDansDelai: null });
        const resolu = (date) => formatTicket({ ...base, statut: 'RESOLU', fermeture: { dateFermeture: new Date(date) } });
        expect(resolu('2026-01-06T08:00:00')).toMatchObject({ enRetard: false, resoluDansDelai: true });
        expect(resolu('2026-01-07T08:00:00')).toMatchObject({ enRetard: false, resoluDansDelai: false });
    });

    it('la liste des tickets renvoie le suivi du délai', async () => {
        await createTicket({ materielId: user.materiel.id_materiels, demandeurIdN: 10 });
        const [ticket] = (await as(admin).get('/api/tickets')).body;
        expect(ticket.enRetard).toBe(false);
        expect(new Date(ticket.dateLimite) > new Date()).toBe(true);
    });
});

describe('Échéance d\'un document', () => {
    it('s\'enregistre, se modifie et s\'efface ; les rappels repartent de zéro', async () => {
        const creation = await as(admin).post('/api/documents')
            .field('nom_fichier', 'Garantie').field('date_echeance', '2027-03-31')
            .attach('fichier', Buffer.from('texte'), 'garantie.txt');
        expect(creation.status).toBe(201);
        const { id, chemin_stockage, date_echeance } = creation.body;
        try {
            expect(date_echeance).toBe('2027-03-31T00:00:00.000Z');
            await prisma.document.update({ where: { id }, data: { dernier_rappel_jours: 60 } });
            const modifier = (valeur) => {
                const req = as(admin).put(`/api/documents/${id}`).field('nom_fichier', 'Garantie').field('categorie', 'AUTRE');
                return valeur === undefined ? req : req.field('date_echeance', valeur);
            };
            expect((await modifier('2027-03-31')).body.dernier_rappel_jours).toBe(60);
            expect((await modifier('2028-03-31')).body).toMatchObject({ date_echeance: '2028-03-31T00:00:00.000Z', dernier_rappel_jours: null });
            expect((await modifier(undefined)).body.date_echeance).toBe('2028-03-31T00:00:00.000Z');
            expect((await modifier('31/02/2027x')).status).toBe(400);
            expect((await modifier('')).body.date_echeance).toBeNull();
        } finally {
            fs.rmSync(path.join(process.cwd(), 'uploads', path.basename(chemin_stockage)), { force: true });
        }
    });
});

describe('Fiche d\'un écran (QR)', () => {
    const creer = (data) => prisma.ecran.create({ data: { code_ecran: 'ECR-1', modele: 'HP E24', commentaire: 'note interne', ...data } });
    const fiche = (qui, id) => as(qui).get(`/api/ecrans/${id}/fiche`);

    it('la DSI voit le poste et l\'historique, l\'utilisateur son seul écran', async () => {
        const { id_ecran } = await creer({ id_materiels: user.materiel.id_materiels });
        await prisma.affectationMateriel.create({
            data: { type_affectation: 'ECRAN', id_ecran, id_materiels: user.materiel.id_materiels, id_n: 10, nom_utilisateur: 'Alice' },
        });
        const dsi = await fiche(admin, id_ecran);
        expect(dsi.status).toBe(200);
        expect(dsi.body.materiel.id_materiels).toBe(user.materiel.id_materiels);
        expect(dsi.body.affectations).toHaveLength(1);
        expect(dsi.body.commentaire).toBe('note interne');

        const proprietaire = await fiche(user, id_ecran);
        expect(proprietaire.status).toBe(200);
        expect(proprietaire.body.affectations).toEqual([]);
        expect(proprietaire.body).not.toHaveProperty('commentaire');
        expect((await fiche(autre, id_ecran)).status).toBe(403);
    });

    it('écran en stock : DSI seulement ; inconnu : 404 ; la liste reste réservée à la DSI', async () => {
        const { id_ecran } = await creer({ statut: 'EN_STOCK' });
        expect((await fiche(admin, id_ecran)).body.materiel).toBeNull();
        expect((await fiche(user, id_ecran)).status).toBe(403);
        expect((await fiche(admin, 9999)).status).toBe(404);
        expect((await as(user).get('/api/ecrans')).status).toBe(403);
        expect((await as(user).get(`/api/ecrans/${id_ecran}/affectations`)).status).toBe(403);
    });
});

describe('Fiche d\'un poste (QR)', () => {
    const fiche = (qui, poste) => as(qui).get(`/api/materiels_all/${poste.materiel.id_materiels}/fiche`);

    it('la DSI voit les tickets et interventions, jamais les mots de passe', async () => {
        await createTicket({ materielId: user.materiel.id_materiels, demandeurIdN: 10 });
        await prisma.intervention.create({
            data: { date_intervention: new Date(), type: 'DEPANNAGE', description: 'Nettoyage', id_materiels: user.materiel.id_materiels },
        });
        const { status, body } = await fiche(admin, user);
        expect(status).toBe(200);
        expect(body.tickets).toHaveLength(1);
        expect(body.interventions).toHaveLength(1);
        expect(body).not.toHaveProperty('mdp_pc');
        expect(body).not.toHaveProperty('mdp_admin');
    });

    it('un utilisateur voit son poste et ses tickets seulement', async () => {
        await createTicket({ materielId: user.materiel.id_materiels, demandeurIdN: 10 });
        await createTicket({ materielId: user.materiel.id_materiels, demandeurIdN: 11 });
        const { status, body } = await fiche(user, user);
        expect(status).toBe(200);
        expect(body.tickets).toHaveLength(1);
        expect(body.interventions).toEqual([]);
        expect((await fiche(autre, user)).status).toBe(403);
    });

    it('404 pour un poste inconnu ou supprimé', async () => {
        await prisma.materiels.update({ where: { id_materiels: user.materiel.id_materiels }, data: { date_suppression: new Date() } });
        expect((await fiche(admin, user)).status).toBe(404);
        expect((await as(admin).get('/api/materiels_all/9999/fiche')).status).toBe(404);
    });
});
