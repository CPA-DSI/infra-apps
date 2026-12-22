import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { prisma, resetDatabase, createUser, createMateriel } from './helpers/db.js';
import { as } from './helpers/http.js';
import { describeRowError } from '../middleware/errorHandler.js';

beforeEach(async () => {
    await resetDatabase();
});

afterAll(async () => {
    await prisma.$disconnect();
});

// Exécute une écriture Prisma vouée à l'échec et renvoie l'erreur obtenue
const erreurDe = async (operation) => {
    try {
        await operation();
    } catch (error) {
        return error;
    }
    throw new Error("L'opération aurait dû échouer.");
};

describe('describeRowError : messages des lignes d\'import en échec', () => {
    it('traduit un champ obligatoire manquant (erreur de validation Prisma)', async () => {
        const error = await erreurDe(() => prisma.materiels.create({ data: { utilisateur: 'Test' } }));

        expect(describeRowError(error)).toBe('Champ obligatoire manquant : equipe.');
    });

    it('traduit une valeur de mauvais type sans recopier les données envoyées', async () => {
        const error = await erreurDe(() => prisma.materiels.create({ data: { id_n: 'abc', utilisateur: 'Test', equipe: 'IT', caracteristiques: 'PC' } }));

        const message = describeRowError(error);
        expect(message).toBe('Valeur invalide pour le champ id_n.');
        expect(message).not.toMatch(/prisma|invocation/i);
    });

    it('traduit une contrainte d\'unicité (P2002) en citant le champ', async () => {
        await createUser({ idN: 500, email: 'premier@test.local' });
        const error = await erreurDe(() => createUser({ idN: 500, email: 'second@test.local' }));

        expect(error.code).toBe('P2002');
        expect(describeRowError(error)).toBe('Valeur déjà utilisée par un autre enregistrement (id_n).');
    });

    it('conserve les messages métier et masque les erreurs JavaScript inattendues', () => {
        expect(describeRowError(new Error('Quantité invalide ("abc") pour "Souris"'))).toBe('Quantité invalide ("abc") pour "Souris"');
        expect(describeRowError(new TypeError("Cannot read properties of null (reading 'id_n')")))
            .toBe('Erreur inattendue : ligne non enregistrée.');
        expect(describeRowError('texte brut')).toBe('Erreur inattendue : ligne non enregistrée.');
    });
});

describe('Erreurs hors try : réponse propre au lieu d\'un arrêt du serveur', () => {
    it('POST /api/users/import refuse des lignes nulles (400)', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });

        const res = await as(admin).post('/api/users/import').send({ items: [null] });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Lignes d'import invalides.");
    });

    it('POST /api/users/import répond 500 si la base échoue avant la boucle d\'import', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const spy = vi.spyOn(prisma.userEmail, 'findMany').mockRejectedValueOnce(new Error('Base injoignable (simulée)'));
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const res = await as(admin).post('/api/users/import').send({ items: [{ id_n: 2, email_1: 'b@test.local' }] });

            expect(spy).toHaveBeenCalled();
            expect(res.status).toBe(500);
            expect(res.body.error).toBe('Erreur interne du serveur.');
        } finally {
            spy.mockRestore();
            consoleSpy.mockRestore();
        }
    });

    it('POST /api/mouvements refuse un nom de produit qui n\'est pas du texte (400)', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });

        const res = await as(admin).post('/api/mouvements').send({
            type_mouvement: 'ENTREE', quantite: 1, nom_produit: 5, id_local_destination: 1,
        });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('Le nom du produit est requis pour le type ENTREE.');
    });
});

describe('Saisies invalides : 400 au lieu de 500', () => {
    let admin;
    beforeEach(async () => {
        admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
    });

    it('GET /api/mouvements/stats/:year refuse une année invalide et accepte une année valide', async () => {
        for (const annee of ['abc', '20x6', '1500', '99999']) {
            const res = await as(admin).get(`/api/mouvements/stats/${annee}`);
            expect(res.status, annee).toBe(400);
            expect(res.body.error).toBe('Année invalide.');
        }
        const ok = await as(admin).get('/api/mouvements/stats/2026');
        expect(ok.status).toBe(200);
        expect(ok.body).toHaveLength(12);
    });

    it('les routes /api/marques/:id_marque refusent un identifiant non numérique', async () => {
        const reponses = await Promise.all([
            as(admin).get('/api/marques/abc'),
            as(admin).put('/api/marques/abc').send({ nom_marque: 'X' }),
            as(admin).delete('/api/marques/abc'),
            as(admin).delete('/api/marques/1/replace/abc'),
            as(admin).put('/api/marques/update-materiels/abc').send({}),
        ]);
        for (const res of reponses) {
            expect(res.status).toBe(400);
            expect(res.body.error).toBe('Identifiant invalide.');
        }
    });

    it('POST /api/materiels_all refuse une date ou un identifiant invalide, sans détail technique', async () => {
        const base = { utilisateur: 'U', equipe: 'E', caracteristiques: 'PC' };

        const date = await as(admin).post('/api/materiels_all').send({ ...base, date_pc: 'pas-une-date' });
        expect(date.status).toBe(400);
        expect(date.body.error).toBe('Date invalide (date_pc).');

        const id = await as(admin).post('/api/materiels_all').send({ ...base, id_marque: 'abc' });
        expect(id.status).toBe(400);
        expect(id.body.error).toBe('Identifiant invalide (id_marque).');

        // Date valide ou vide : toujours accepté
        const ok = await as(admin).post('/api/materiels_all').send({ ...base, date_pc: '2026-03-15', date_ecran: '' });
        expect(ok.status).toBe(201);
    });

    it("une erreur inattendue à la création d'un matériel ne renvoie ni message Prisma ni chemin serveur", async () => {
        const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            // salle est limitée à 200 caractères : erreur base non prévue par la route
            const res = await as(admin).post('/api/materiels_all')
                .send({ utilisateur: 'U', equipe: 'E', caracteristiques: 'PC', salle: 'x'.repeat(201) });

            expect(res.status).toBe(500);
            expect(res.body.error).toBe("Erreur interne lors de l'affectation.");
        } finally {
            consoleSpy.mockRestore();
        }
    });

    it('PUT /api/materiels_all/:id refuse une date invalide', async () => {
        const materiel = await createMateriel({ idN: null });

        const res = await as(admin).put(`/api/materiels_all/${materiel.id_materiels}`).send({ date_ecran: '32/13/2026' });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('Date invalide (date_ecran).');

        const ok = await as(admin).put(`/api/materiels_all/${materiel.id_materiels}`).send({ date_pc: '2026-03-15' });
        expect(ok.status).toBe(200);
    });

    it('POST /api/mouvements/import refuse un fichier au mauvais format (400)', async () => {
        const res = await as(admin).post('/api/mouvements/import').attach('file', Buffer.from('a;b'), 'notes.txt');

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('Format de fichier non supporté. Utilisez .xlsx, .xls ou .csv');
    });

    it('POST /api/mouvements/import refuse un fichier de plus de 20 Mo (400)', async () => {
        const res = await as(admin).post('/api/mouvements/import')
            .attach('file', Buffer.alloc(20 * 1024 * 1024 + 1), 'gros.xlsx');

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('Fichier trop volumineux (maximum 20 Mo).');
    });
});
