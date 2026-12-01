import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';
import { analyserCaracteristiques, evaluerPC, construireEtatParc } from '../services/etatParcService.js';

const evaluer = (texte) => evaluerPC(analyserCaracteristiques(texte));

describe('analyserCaracteristiques', () => {
    it.each([
        ['DELL Latitude 5500 / i5-8365U (8e gén) / 8Go RAM / 250Go SSD', 8],
        ['ASUS / i5 4em Gen / 8Go RAM / 120Go SSD + 500Go HDD', 4],
        ['HP 250 G10 Notebook / i5 13em Gen / 8Go RAM / 500Go SSD', 13],
        ['HP Probook 450 G5 / i5 8eme / 8Go RAM / 120Go SSD', 8],
        ['HP Probook 650 G4 / i5 7 Gen / 8Go RAM / 120Go SSD + 500 Go HDD', 7],
        ['ASUS / i3 M 370 / 4Go RAM / 120Go SSD + 500Go HDD', 1],
        ['LENOVO / i5-10210U / 8Go RAM / 256Go SSD', 10],
        ['HP / i5-1135G7 / 16Go RAM / 512Go SSD', 11],
        ['HP / i7-12700H / 16Go RAM / 1To SSD', 12],
    ])('génération Intel de « %s »', (texte, generation) => {
        expect(analyserCaracteristiques(texte)).toMatchObject({ marque: 'Intel', generation });
    });

    it('lit RAM, SSD et HDD (Go et To, avec ou sans espace)', () => {
        expect(analyserCaracteristiques('HP / i5 8em Gen / 8go RAM / 120Go SSD + 1To HDD'))
            .toMatchObject({ ram_go: 8, ssd_go: 120, hdd_go: 1000 });
        expect(analyserCaracteristiques('HP / i5 8em Gen / 8Go RAM / 120Go SSD + 500 Go HDD'))
            .toMatchObject({ ssd_go: 120, hdd_go: 500 });
        expect(analyserCaracteristiques('PC / i5 8em Gen / 8 Go RAM / SSD 256 Go'))
            .toMatchObject({ ram_go: 8, ssd_go: 256, hdd_go: null });
    });

    it('reconnaît un AMD Ryzen', () => {
        expect(analyserCaracteristiques('HP Probook 455 G9/ AMD R 5600U / 8Go RAM / 500Go SSD'))
            .toMatchObject({ marque: 'AMD', generation: null, ram_go: 8, ssd_go: 500 });
    });

    it('texte vide ou inconnu : rien d\'identifié', () => {
        expect(analyserCaracteristiques('Non spécifié'))
            .toMatchObject({ marque: null, generation: null, ram_go: null, ssd_go: null, hdd_go: null });
        expect(analyserCaracteristiques(null)).toMatchObject({ marque: null });
    });
});

describe('evaluerPC', () => {
    it('Intel 5e génération ou plus ancien : à remplacer en priorité', () => {
        const r = evaluer('ASUS / i5 4em Gen / 8Go RAM / 120Go SSD + 500Go HDD');
        expect(r).toMatchObject({ priorite: 'remplacer', compatible_win11: false });
        expect(r.raisons).toEqual([
            'Processeur Intel 4e génération, non pris en charge par Windows 11',
            'SSD de 120 Go',
        ]);
    });

    it('4 Go de RAM : à remplacer en priorité, même avec un processeur récent', () => {
        expect(evaluer('DELL / i5 8em Gen / 4Go RAM / 250Go SSD').priorite).toBe('remplacer');
    });

    it('Intel 6e ou 7e génération : à remplacer ensuite', () => {
        expect(evaluer('DELL Latitude 5580 / i5 7em Gen / 8Go RAM / 250Go SSD'))
            .toMatchObject({ priorite: 'remplacer_ensuite', compatible_win11: false });
    });

    it('processeur compatible mais SSD de 128 Go ou moins : à mettre à niveau', () => {
        expect(evaluer('HP / i5 8em Gen / 8Go RAM / 120Go SSD + 500Go HDD'))
            .toMatchObject({ priorite: 'mettre_a_niveau', compatible_win11: true, raisons: ['SSD de 120 Go'] });
    });

    it('processeur compatible avec 6 Go de RAM : à mettre à niveau', () => {
        expect(evaluer('HP / i5 8em Gen / 6Go RAM / 250Go SSD'))
            .toMatchObject({ priorite: 'mettre_a_niveau', raisons: ['6 Go de RAM'] });
    });

    it('processeur non identifié : à compléter', () => {
        expect(evaluer('Non spécifié')).toMatchObject({ priorite: 'a_completer', compatible_win11: null });
    });

    it('PC récent bien équipé, Intel ou AMD : OK', () => {
        expect(evaluer('HP 250 G10 Notebook / i5 13em Gen / 8Go RAM / 500Go SSD'))
            .toMatchObject({ priorite: 'ok', raisons: [] });
        expect(evaluer('HP / AMD R 5600U / 8Go RAM /500Go SSD')).toMatchObject({ priorite: 'ok', compatible_win11: true });
    });
});

describe('construireEtatParc', () => {
    it('compte par priorité et par processeur, et trie la liste par urgence', () => {
        const postes = [
            { id_materiels: 1, id_n: 5, caracteristiques: 'HP / i5 13em Gen / 8Go RAM / 500Go SSD' },
            { id_materiels: 2, id_n: 4, caracteristiques: 'ASUS / i3 M 370 / 4Go RAM / 120Go SSD' },
            { id_materiels: 3, id_n: 3, caracteristiques: 'DELL / i5 7em Gen / 8Go RAM / 250Go SSD' },
            { id_materiels: 4, id_n: 2, caracteristiques: 'ASUS / i5 4em Gen / 8Go RAM / 120Go SSD' },
        ];
        const r = construireEtatParc(postes);

        expect(r.total).toBe(4);
        expect(r.indicateurs).toEqual({ non_compatibles_win11: 3, ssd_petit: 2, ram_faible: 1, a_completer: 0 });
        expect(r.par_priorite).toEqual({ remplacer: 2, remplacer_ensuite: 1, mettre_a_niveau: 0, a_completer: 0, ok: 1 });
        expect(r.par_processeur.map(g => g.groupe)).toEqual(['Intel 1re', 'Intel 4e', 'Intel 7e', 'Intel 13e']);
        expect(r.postes.map(p => p.id_materiels)).toEqual([2, 4, 3, 1]);
    });
});

describe('GET /api/materiels/etat-parc', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    it('évalue les postes réels, sans les supprimés ni les fiches « Sans poste »', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { caracteristiques: 'ASUS / i5 4em Gen / 8Go RAM / 120Go SSD', code_pc: 'PC-001' },
        });
        await prisma.materiels.create({ data: { utilisateur: 'Supprimé', equipe: 'E', caracteristiques: 'i5 4em Gen', date_suppression: new Date() } });
        await prisma.materiels.create({ data: { utilisateur: 'Vide', equipe: 'E', caracteristiques: 'i5 4em Gen', est_vide: true } });

        const res = await as(admin).get('/api/materiels/etat-parc');

        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        expect(res.body.postes[0]).toMatchObject({
            id_n: 1, code_pc: 'PC-001', priorite: 'remplacer', generation: 4, groupe: 'Intel 4e',
        });
    });

    it('réservé à la DSI et à la direction', async () => {
        const user = await createUser({ idN: 10, role: 'USER', withMateriel: true });
        const res = await as(user).get('/api/materiels/etat-parc');
        expect(res.status).toBe(403);
    });
});
