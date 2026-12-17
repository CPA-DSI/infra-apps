// Correction de la fiche d'un écran (PUT /api/ecrans/:id).
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';

let admin;
let user;
let idPoste;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    user = await createUser({ idN: 10, withMateriel: true });
    idPoste = user.materiel.id_materiels;
});
afterAll(() => prisma.$disconnect());

const creer = (code_ecran, data) => prisma.ecran.create({ data: { code_ecran, modele: 'HP', statut: 'EN_STOCK', ...data } });
const modifier = (id, body, qui = admin) => as(qui).put(`/api/ecrans/${id}`).send(body);
const relire = (id_ecran) => prisma.ecran.findUnique({ where: { id_ecran } });

describe('Modification d\'un écran', () => {
    it('écran sur un poste : la fiche du poste suit, le changement de code est tracé', async () => {
        const { id_ecran } = await creer('ECR-1', { statut: 'AFFECTE', id_materiels: idPoste });
        await prisma.affectationMateriel.create({
            data: { type_affectation: 'ECRAN', id_ecran, id_materiels: idPoste, id_n: 10, nom_utilisateur: 'Alice' },
        });

        const res = await modifier(id_ecran, { code_ecran: ' ECR-2 ', modele: 'DELL', date_ecran: '2026-01-15', commentaire: 'note' });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ code_ecran: 'ECR-2', modele: 'DELL', commentaire: 'note', statut: 'AFFECTE', id_materiels: idPoste });

        const poste = await prisma.materiels.findUnique({ where: { id_materiels: idPoste } });
        expect(poste).toMatchObject({ code_ecran: 'ECR-2', ecran: 'DELL', date_ecran: new Date('2026-01-15') });
        const traces = await prisma.historiqueMateriel.findMany({ where: { id_materiels: idPoste } });
        expect(traces).toHaveLength(1);
        expect(traces[0]).toMatchObject({ ancienne_valeur: 'Code écran : ECR-1', nouvelle_valeur: 'Code écran corrigé : ECR-2' });
        // L'affectation en cours n'est ni fermée ni doublée
        const affectations = await prisma.affectationMateriel.findMany({ where: { id_ecran } });
        expect(affectations).toHaveLength(1);
        expect(affectations[0].date_fin).toBeNull();
    });

    it('ne change que les champs envoyés, jamais le statut ni le poste', async () => {
        const { id_ecran } = await creer('ECR-1', { commentaire: 'note' });
        const res = await modifier(id_ecran, { modele: '', statut: 'REFORME', id_materiels: idPoste });
        expect(res.status).toBe(200);
        expect(await relire(id_ecran)).toMatchObject({
            code_ecran: 'ECR-1', modele: null, commentaire: 'note', statut: 'EN_STOCK', id_materiels: null,
        });
    });

    it('refuse un code déjà pris, majuscules ignorées ; accepte de changer la casse du sien', async () => {
        const { id_ecran } = await creer('ECR-1');
        await creer('ECR-2');
        expect((await modifier(id_ecran, { code_ecran: 'ecr-2' })).status).toBe(409);
        expect((await relire(id_ecran)).code_ecran).toBe('ECR-1');
        // « _ » n'est pas un joker
        expect((await modifier(id_ecran, { code_ecran: 'ECR_2' })).status).toBe(200);
        expect((await modifier(id_ecran, { code_ecran: 'ecr_2' })).body.code_ecran).toBe('ecr_2');
    });

    it('refuse une saisie invalide, un écran inconnu et un simple utilisateur', async () => {
        const { id_ecran } = await creer('ECR-1');
        expect((await modifier(id_ecran, { code_ecran: '  ' })).status).toBe(400);
        expect((await modifier(id_ecran, { code_ecran: 'X'.repeat(201) })).status).toBe(400);
        expect((await modifier(id_ecran, { date_ecran: 'pas une date' })).status).toBe(400);
        expect((await modifier(9999, { code_ecran: 'ECR-9' })).status).toBe(404);
        expect((await modifier(id_ecran, { code_ecran: 'ECR-9' }, user)).status).toBe(403);
        expect((await relire(id_ecran)).code_ecran).toBe('ECR-1');
    });
});
