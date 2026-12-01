import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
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
