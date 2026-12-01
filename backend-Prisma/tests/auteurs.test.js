// Noms enregistrés par le serveur, jamais repris tels quels du client :
// collaborateur des mouvements, auteur (« Modifié par ») de l'historique des matériels.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel, createProduit, createLocal } from './helpers/db.js';
import { as } from './helpers/http.js';

let admin;
let local;
let produit;
beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local', withMateriel: true });
    local = await createLocal('Magasin');
    produit = await createProduit({ quantite: 10 });
});

afterAll(async () => {
    await prisma.$disconnect();
});

const sortie = (overrides = {}) => ({
    type_mouvement: 'SORTIE', id_produit: produit.id_produit, id_local_source: local.id_local, quantite: 1, ...overrides,
});

describe('Mouvements : libellé du collaborateur calculé par le serveur', () => {
    it('ignore le libellé envoyé et enregistre « matricule - nom » du collaborateur choisi', async () => {
        await createUser({ idN: 20, email: 'rakoto@test.local', withMateriel: true });

        const res = await as(admin).post('/api/mouvements').send(sortie({ id_materiels: 20, nom_utilisateur: "999 - Quelqu'un d'autre" }));

        expect(res.status).toBe(201);
        expect(res.body.mouvement).toMatchObject({ id_materiels: 20, nom_utilisateur: '20 - Utilisateur 20' });
    });

    it('collaborateur sans fiche matériel : « matricule - Inconnu »', async () => {
        await createUser({ idN: 21, email: 'sansposte@test.local' });

        const res = await as(admin).post('/api/mouvements').send(sortie({ id_materiels: 21 }));

        expect(res.status).toBe(201);
        expect(res.body.mouvement.nom_utilisateur).toBe('21 - Inconnu');
    });

    it('refuse un mouvement sans collaborateur, avec un collaborateur invalide ou inconnu (400)', async () => {
        const sans = await as(admin).post('/api/mouvements').send(sortie({ nom_utilisateur: '' }));
        expect(sans.status).toBe(400);
        expect(sans.body.error).toBe('Le collaborateur est obligatoire.');

        const invalide = await as(admin).post('/api/mouvements').send(sortie({ id_materiels: 'abc' }));
        expect(invalide.status).toBe(400);
        expect(invalide.body.error).toBe('Le champ id_materiels est invalide.');

        const inconnu = await as(admin).post('/api/mouvements').send(sortie({ id_materiels: 404 }));
        expect(inconnu.status).toBe(400);
        expect(inconnu.body.error).toBe('Collaborateur introuvable.');

        expect(await prisma.mouvement.count()).toBe(0);
    });

    it('PUT : le libellé suit le collaborateur et ne peut pas être modifié directement', async () => {
        await createUser({ idN: 20, email: 'rakoto@test.local', withMateriel: true });
        const cree = await as(admin).post('/api/mouvements').send(sortie({ id_materiels: 1 }));
        const id = cree.body.mouvement.id_mouvement;

        const texte = await as(admin).put(`/api/mouvements/${id}`).send({ nom_utilisateur: 'Faux nom' });
        expect(texte.status).toBe(200);
        expect((await prisma.mouvement.findUnique({ where: { id_mouvement: id } })).nom_utilisateur).toBe('1 - Utilisateur 1');

        const change = await as(admin).put(`/api/mouvements/${id}`).send({ id_materiels: 20 });
        expect(change.status).toBe(200);
        expect(await prisma.mouvement.findUnique({ where: { id_mouvement: id } }))
            .toMatchObject({ id_materiels: 20, nom_utilisateur: '20 - Utilisateur 20' });

        const inconnu = await as(admin).put(`/api/mouvements/${id}`).send({ id_materiels: 404 });
        expect(inconnu.status).toBe(400);
        expect(inconnu.body.error).toBe('Collaborateur introuvable.');
    });

    it('PUT sans collaborateur (mouvement importé) conserve le nom existant', async () => {
        const importe = await prisma.mouvement.create({
            data: { id_produit: produit.id_produit, type_mouvement: 'SORTIE', quantite: 1, nom_utilisateur: 'Nom du fichier Excel' },
        });

        const res = await as(admin).put(`/api/mouvements/${importe.id_mouvement}`).send({ id_materiels: '', motif: 'Corrigé' });

        expect(res.status).toBe(200);
        expect(await prisma.mouvement.findUnique({ where: { id_mouvement: importe.id_mouvement } }))
            .toMatchObject({ id_materiels: null, nom_utilisateur: 'Nom du fichier Excel', motif: 'Corrigé' });
    });
});

describe('Historique des matériels : « Modifié par » calculé par le serveur', () => {
    let poste;
    beforeEach(async () => {
        poste = await createMateriel();
    });

    it("enregistre l'utilisateur connecté et ignore un nom envoyé par le client", async () => {
        const res = await as(admin).post('/api/historique_materiels')
            .send({ id_materiels: poste.id_materiels, nouvelle_valeur: 'RAM 16 Go', nom_utilisateur: 'Directeur' });

        expect(res.status).toBe(201);
        expect(res.body.nom_utilisateur).toBe('1 - Utilisateur 1');
    });

    it('accepte id_materiels en texte et refuse un matériel invalide ou inconnu', async () => {
        const texte = await as(admin).post('/api/historique_materiels').send({ id_materiels: String(poste.id_materiels), nouvelle_valeur: 'x' });
        expect(texte.status).toBe(201);
        expect(texte.body.id_materiels).toBe(poste.id_materiels);

        const invalide = await as(admin).post('/api/historique_materiels').send({ id_materiels: 'abc', nouvelle_valeur: 'x' });
        expect(invalide.status).toBe(400);

        const inconnu = await as(admin).post('/api/historique_materiels').send({ id_materiels: 9999, nouvelle_valeur: 'x' });
        expect(inconnu.status).toBe(404);
    });

    it("enregistre le technicien DSI choisi, et refuse quelqu'un hors de l'équipe DSI", async () => {
        await createUser({ idN: 30, email: 'tech@test.local' });
        await prisma.materiels.create({ data: { id_n: 30, utilisateur: 'Rabe Tech', equipe: 'Informatique DSI', caracteristiques: 'PC' } });
        await createUser({ idN: 31, email: 'compta@test.local', withMateriel: true }); // équipe « Equipe test »

        const dsi = await as(admin).post('/api/historique_materiels').send({ id_materiels: poste.id_materiels, nouvelle_valeur: 'x', id_n_auteur: '30' });
        expect(dsi.status).toBe(201);
        expect(dsi.body.nom_utilisateur).toBe('30 - Rabe Tech');

        const horsDsi = await as(admin).post('/api/historique_materiels').send({ id_materiels: poste.id_materiels, nouvelle_valeur: 'x', id_n_auteur: 31 });
        expect(horsDsi.status).toBe(400);
        expect(horsDsi.body.error).toBe("L'auteur choisi n'est pas un membre de l'équipe Informatique DSI.");
    });
});

describe('Mouvements : « saisi par »', () => {
    it("enregistre l'utilisateur connecté à la création, sans le changer en modification", async () => {
        const autreAdmin = await createUser({ idN: 2, role: 'IT_ADMIN', email: 'admin2@test.local', withMateriel: true });

        const cree = await as(admin).post('/api/mouvements').send(sortie({ id_materiels: 1, saisi_par: 999, nom_saisi_par: 'Faux' }));
        expect(cree.status).toBe(201);
        expect(cree.body.mouvement).toMatchObject({ saisi_par: 1, nom_saisi_par: '1 - Utilisateur 1' });

        const modif = await as(autreAdmin).put(`/api/mouvements/${cree.body.mouvement.id_mouvement}`).send({ motif: 'Corrigé', saisi_par: 2 });
        expect(modif.status).toBe(200);
        expect(await prisma.mouvement.findUnique({ where: { id_mouvement: cree.body.mouvement.id_mouvement } }))
            .toMatchObject({ saisi_par: 1, nom_saisi_par: '1 - Utilisateur 1', motif: 'Corrigé' });

        const liste = await as(admin).get('/api/mouvements');
        expect(liste.body.mouvements.find((m) => m.id_mouvement === cree.body.mouvement.id_mouvement))
            .toMatchObject({ nom_saisi_par: '1 - Utilisateur 1' });
    });

    it("les mouvements importés sont « saisis par » la personne qui lance l'import", async () => {
        const XLSX = await import('xlsx');
        const feuille = XLSX.utils.aoa_to_sheet([
            ['Date', 'Produit', 'Type', 'Quantité', 'Utilisateur'],
            ['2026-11-15', produit.nom_produit, 'ENTREE_QUANTITE', 3, 'Nom du fichier'],
        ]);
        const classeur = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(classeur, feuille, 'Mouvements');
        const fichier = XLSX.write(classeur, { type: 'buffer', bookType: 'xlsx' });

        const res = await as(admin).post('/api/mouvements/import').attach('file', fichier, 'mouvements.xlsx');

        expect(res.status).toBe(200);
        const mouvements = await prisma.mouvement.findMany();
        expect(mouvements).toHaveLength(1);
        expect(mouvements[0]).toMatchObject({ nom_utilisateur: 'Nom du fichier', saisi_par: 1, nom_saisi_par: '1 - Utilisateur 1' });
    });

    it("supprimer l'utilisateur garde son nom sur les mouvements qu'il a saisis", async () => {
        const tech = await createUser({ idN: 2, role: 'IT_ADMIN', email: 'tech@test.local', withMateriel: true });
        const cree = await as(tech).post('/api/mouvements').send(sortie({ id_materiels: 1 }));
        expect(cree.status).toBe(201);

        await prisma.materiels.update({ where: { id_materiels: tech.materiel.id_materiels }, data: { id_n: null } });
        expect((await as(admin).delete(`/api/users/${tech.id_user}`)).status).toBe(200);

        expect(await prisma.mouvement.findUnique({ where: { id_mouvement: cree.body.mouvement.id_mouvement } }))
            .toMatchObject({ saisi_par: null, nom_saisi_par: '2 - Utilisateur 2' });
    });
});
