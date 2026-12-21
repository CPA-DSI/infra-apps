// Correction ponctuelle du local des mouvements importés avant la correspondance des locaux.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as XLSX from 'xlsx';
import { prisma, resetDatabase, createProduit, createLocal, createUser } from './helpers/db.js';
import { importerMouvements } from '../services/importMouvements.js';
import { corrigerLocauxMouvements, lireLignesExcel } from '../services/correctionLocauxMouvements.js';

afterAll(() => prisma.$disconnect());

const ligne = (type, quantite, champs = {}) => ({
    'Date du mouvement': '2026-03-02', 'Type de mouvement': type, Produit: 'Souris', 'Quantité': quantite,
    Utilisateur: 'Test', ...champs,
});
const FICHIER = [
    ligne('ENTREE', 10, { 'Local destination': 'RFC', Motif: 'Entrée automatique' }),
    // Bénéficiaire 20 : fiche PC à MATURA
    ligne('SORTIE', 2, { 'Local source': 'EXPERTS CPA', 'id_materiels (matricule collaborateur)': '20' }),
    // Deux sorties identiques : appariées une à une
    ligne('SORTIE', 1, { 'Local source': 'CPA' }),
    ligne('SORTIE', 1, { 'Local source': 'STOCK' }),
    ligne('SORTIE', 1, { 'Local source': 'SALLE PING' }),
    ligne('SORTIE', 1, { 'Local source': 'ENTREPOT' }),
];
const locauxEnBase = async () => (await prisma.mouvement.findMany({ orderBy: { id_mouvement: 'asc' } }))
    .map((m) => [m.id_local_source, m.id_local_destination]);

describe('corrigerLocauxMouvements', () => {
    let bni;
    let madafit;
    let matura;

    beforeEach(async () => {
        await resetDatabase();
        await createProduit({ nom: 'Souris', quantite: 0 });
        const alice = await createUser({ idN: 20, withMateriel: true });
        // Import fait quand les locaux n'existaient pas : aucun local enregistré
        expect(await importerMouvements(FICHIER)).toMatchObject({ imported: 6 });
        bni = await createLocal('BNI');
        madafit = await createLocal('MADAFIT');
        matura = await createLocal('MATURA');
        await prisma.materiels.update({ where: { id_materiels: alice.materiel.id_materiels }, data: { id_local: matura.id_local } });
    });

    it('simule, puis renseigne les locaux vides sans toucher au stock ; relançable', async () => {
        const stockAvant = (await prisma.produits.findFirst()).quantite_en_stock;
        const simulation = await corrigerLocauxMouvements(prisma, FICHIER);
        expect(simulation).toMatchObject({
            lignes: 6, lignesAvecLocal: 6, aCorriger: 5, simulation: true,
            sources: { MATURA: 2, MADAFIT: 2 }, destinations: { BNI: 1 }, locauxInconnus: { ENTREPOT: 1 }, introuvables: [],
            selonBeneficiaire: { fiche: 1, parDefaut: 2 },
        });
        expect(await locauxEnBase()).toEqual(Array(6).fill([null, null]));

        expect(await corrigerLocauxMouvements(prisma, FICHIER, { simulation: false })).toMatchObject({ aCorriger: 5 });
        expect(await locauxEnBase()).toEqual([
            [null, bni.id_local], [matura.id_local, null], [madafit.id_local, null], [madafit.id_local, null],
            [matura.id_local, null], [null, null],
        ]);
        expect((await prisma.produits.findFirst()).quantite_en_stock).toBe(stockAvant);

        // Relance : plus rien à corriger, les locaux posés sont « déjà renseignés »
        expect(await corrigerLocauxMouvements(prisma, FICHIER, { simulation: false })).toMatchObject({ aCorriger: 0, dejaRenseignes: 5 });
    });

    it('ne remplace jamais un local déjà renseigné ; signale les lignes sans mouvement', async () => {
        const autre = await createLocal('ANTSIRABE');
        const premier = await prisma.mouvement.findFirst({ orderBy: { id_mouvement: 'asc' } });
        await prisma.mouvement.update({ where: { id_mouvement: premier.id_mouvement }, data: { id_local_destination: autre.id_local } });

        const bilan = await corrigerLocauxMouvements(prisma, [...FICHIER, ligne('SORTIE', 7, { 'Local source': 'RFC' })], { simulation: false });
        expect(bilan).toMatchObject({ aCorriger: 4, dejaRenseignes: 1 });
        expect(bilan.introuvables).toEqual(['SORTIE - Souris (2026-03-02, qté 7, Test)']);
        expect((await locauxEnBase())[0]).toEqual([null, autre.id_local]);
    });

    it('lit le fichier Excel comme l\'import', () => {
        const classeur = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(classeur, XLSX.utils.json_to_sheet(FICHIER), 'Mouvements');
        const lignes = lireLignesExcel(XLSX.write(classeur, { type: 'buffer', bookType: 'xlsx' }));
        expect(lignes).toHaveLength(6);
        expect(lignes[0]).toMatchObject({ Produit: 'Souris', 'Local destination': 'RFC' });
    });
});
