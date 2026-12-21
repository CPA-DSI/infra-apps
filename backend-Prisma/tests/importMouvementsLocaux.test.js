// Import Excel des mouvements : anciens noms de locaux rattachés aux locaux de l'application.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createProduit, createLocal, createUser } from './helpers/db.js';
import { importerMouvements, nomLocalImport } from '../services/importMouvements.js';

afterAll(() => prisma.$disconnect());

describe('Import des mouvements : correspondance des locaux', () => {
    it('remplace les anciens noms ; EXPERTS CPA, CPA, STOCK suivent le bénéficiaire', () => {
        expect(nomLocalImport('RFC')).toBe('BNI');
        expect(nomLocalImport(' bni  recci ')).toBe('BNI');
        expect(nomLocalImport('Salle Ping')).toBe('MATURA');
        for (const nom of ['EXPERTS CPA', ' experts  cpa ', 'EXPERS CPA', 'CPA', 'Stock']) {
            expect(nomLocalImport(nom, 'MATURA')).toBe('MATURA');
            expect(nomLocalImport(nom)).toBe('MADAFIT');
        }
        // Un vrai local ne dépend pas du bénéficiaire
        expect(nomLocalImport(' ANTSIRABE ', 'MATURA')).toBe('ANTSIRABE');
        expect(nomLocalImport('RFC', 'MATURA')).toBe('BNI');
    });

    beforeEach(resetDatabase);

    it('rattache chaque mouvement au bon local', async () => {
        await createProduit({ nom: 'Souris', quantite: 0 });
        const bni = await createLocal('BNI');
        const madafit = await createLocal('MADAFIT');
        const matura = await createLocal('MATURA');
        // Bénéficiaire dont la fiche PC est à MATURA ; le 99 n'existe pas
        const alice = await createUser({ idN: 20, withMateriel: true });
        await prisma.materiels.update({ where: { id_materiels: alice.materiel.id_materiels }, data: { id_local: matura.id_local } });

        const ligne = (type, quantite, champs) => ({
            'Date du mouvement': '2026-03-02', 'Type de mouvement': type, Produit: 'Souris', 'Quantité': quantite,
            Utilisateur: 'Test', ...champs,
        });
        const resultat = await importerMouvements([
            ligne('ENTREE', 10, { 'Local destination': 'RFC' }),
            ligne('ENTREE', 5, { 'Local destination': 'EXPERTS CPA', 'id_materiels (matricule collaborateur)': '1' }),
            ligne('SORTIE', 2, { 'Local source': 'CPA', 'id_materiels (matricule collaborateur)': '20' }),
            ligne('SORTIE', 1, { 'Local source': 'STOCK', 'id_materiels (matricule collaborateur)': '99' }),
            ligne('SORTIE', 1, { 'Local source': 'BNI RECCI' }),
            ligne('SORTIE', 1, { 'Local source': 'SALLE PING' }),
        ]);
        expect(resultat).toMatchObject({ imported: 6, errors: 0 });

        const mouvements = await prisma.mouvement.findMany({ orderBy: { id_mouvement: 'asc' } });
        expect(mouvements.map((m) => [m.id_local_destination, m.id_local_source])).toEqual([
            [bni.id_local, null],
            [madafit.id_local, null],    // matricule sans fiche : MADAFIT
            [null, matura.id_local],     // fiche d'Alice
            [null, madafit.id_local],    // matricule inconnu : MADAFIT
            [null, bni.id_local],
            [null, matura.id_local],
        ]);
    });
});
