import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';
import {
    analyserCaracteristiques, evaluerPC, construireEtatParc, deduireSysteme, normaliserSysteme, lireBatterie,
} from '../services/etatParcService.js';
import { remplirSystemes, AUTEUR_REMPLISSAGE } from '../services/systemeService.js';

const evaluer = (texte, systeme = null, fiche = {}) =>
    evaluerPC(analyserCaracteristiques(texte), { systeme, ...fiche });

// PC récent bien équipé, sous Windows 11 : OK sans autre critère.
const PC_OK = 'HP / i5 13em Gen / 8Go RAM / 500Go SSD';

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
    it('Intel 5e génération ou plus ancien : non compatible Windows 11', () => {
        const r = evaluer('ASUS / i5 4em Gen / 8Go RAM / 120Go SSD + 500Go HDD');
        expect(r).toMatchObject({ priorite: 'non_compatible_win11', compatible_win11: false });
        expect(r.raisons).toEqual([
            'Processeur Intel 4e génération, non pris en charge par Windows 11',
            'Sous Windows 10, plus mis à jour',
            'SSD de 120 Go',
        ]);
    });

    it('4 Go de RAM avec un processeur compatible : à mettre à niveau', () => {
        expect(evaluer('DELL / i5 8em Gen / 4Go RAM / 250Go SSD', 'Windows 11').priorite).toBe('mettre_a_niveau');
    });

    it('Intel 6e ou 7e génération : non compatible Windows 11', () => {
        expect(evaluer('DELL Latitude 5580 / i5 7em Gen / 8Go RAM / 250Go SSD'))
            .toMatchObject({ priorite: 'non_compatible_win11', compatible_win11: false });
    });

    it('processeur compatible mais SSD de 128 Go ou moins : à mettre à niveau', () => {
        expect(evaluer('HP / i5 8em Gen / 8Go RAM / 120Go SSD + 500Go HDD', 'Windows 11'))
            .toMatchObject({ priorite: 'mettre_a_niveau', compatible_win11: true, raisons: ['SSD de 120 Go'] });
    });

    it('processeur compatible avec 6 Go de RAM : à mettre à niveau', () => {
        expect(evaluer('HP / i5 8em Gen / 6Go RAM / 250Go SSD', 'Windows 11'))
            .toMatchObject({ priorite: 'mettre_a_niveau', raisons: ['6 Go de RAM'] });
    });

    it('processeur non identifié : à compléter', () => {
        expect(evaluer('Non spécifié')).toMatchObject({ priorite: 'a_completer', compatible_win11: null });
    });

    it('PC récent bien équipé, Intel ou AMD : OK', () => {
        expect(evaluer('HP 250 G10 Notebook / i5 13em Gen / 8Go RAM / 500Go SSD'))
            .toMatchObject({ priorite: 'ok', raisons: [] });
        expect(evaluer('HP / AMD R 5600U / 8Go RAM /500Go SSD', 'Windows 11'))
            .toMatchObject({ priorite: 'ok', compatible_win11: true, raisons: [] });
    });

    it('processeur compatible encore sous Windows 10 : à migrer vers Windows 11, avant le SSD', () => {
        expect(evaluer('HP / i5 8em Gen / 8Go RAM / 120Go SSD', 'Windows 10')).toMatchObject({
            priorite: 'migrer_win11',
            systeme: 'Windows 10',
            systeme_deduit: false,
            raisons: ['Encore sous Windows 10, plus mis à jour : migration gratuite vers Windows 11 possible', 'SSD de 120 Go'],
        });
    });

    it('système non renseigné : déduit du processeur', () => {
        expect(evaluer('DELL / i5 7em Gen / 8Go RAM / 250Go SSD'))
            .toMatchObject({ priorite: 'non_compatible_win11', systeme: 'Windows 10', systeme_deduit: true });
        expect(evaluer('HP / i5 13em Gen / 8Go RAM / 500Go SSD'))
            .toMatchObject({ priorite: 'ok', systeme: 'Windows 11', systeme_deduit: true, raisons: [] });
        expect(evaluer('HP / i5 8em Gen / 8Go RAM / 500Go SSD'))
            .toMatchObject({ priorite: 'migrer_win11', systeme: 'Windows 10', systeme_deduit: true });
    });

    it('le système saisi prime sur la déduction', () => {
        expect(evaluer('HP / i5 13em Gen / 8Go RAM / 500Go SSD', 'Windows 10'))
            .toMatchObject({ priorite: 'migrer_win11', systeme: 'Windows 10', systeme_deduit: false });
        expect(evaluer('HP / i5 8em Gen / 8Go RAM / 500Go SSD', 'Autre'))
            .toMatchObject({ priorite: 'ok', systeme: 'Autre', raisons: [] });
    });
});

describe('état physique et batterie', () => {
    it.each([
        ['0H', 'hs'],
        ['0 h', 'hs'],
        ['HS', 'hs'],
        ['Batterie morte', 'hs'],
        ['0 mn', 'hs'],
        ['Moins de 30 mn', 'faible'],
        ['20 min', 'faible'],
        ['0h20', 'faible'],
        ['0,25 H', 'faible'],
        ['30 mn', null],
        ['0h30', null],
        ['Plus de 1H', null],
        ['2h30', null],
        ['Plus de 3H', null],
        ['5H', null],
        ['Bon', null],
        ['', null],
        [null, null],
    ])('lireBatterie(« %s ») -> %s', (valeur, batterie) => {
        expect(lireBatterie(valeur)).toBe(batterie);
    });

    it('PC HS : à remplacer en priorité, même récent', () => {
        expect(evaluer(PC_OK, 'Windows 11', { etat_pc: 'HS' }))
            .toMatchObject({ priorite: 'remplacer', raisons: ['PC hors service (état HS)'] });
    });

    it('PC en mauvais état : à remplacer en priorité, même récent', () => {
        expect(evaluer(PC_OK, 'Windows 11', { etat_pc: 'Mauvais' }))
            .toMatchObject({ priorite: 'remplacer', raisons: ['PC en mauvais état'] });
    });

    it('PC en stock HS ou en mauvais état : hors service, pas à remplacer', () => {
        for (const etat_pc of ['HS', 'Mauvais']) {
            const r = evaluer(PC_OK, 'Windows 11', { etat_pc, en_stock: true });
            expect(r.priorite).toBe('hors_service');
            expect(r.raisons[0]).toBe('En stock : à sortir du parc');
        }
    });

    it('PC en stock en état moyen ou bon : classé comme les autres', () => {
        expect(evaluer(PC_OK, 'Windows 11', { etat_pc: 'Moyen', en_stock: true }).priorite).toBe('remplacer_ensuite');
        expect(evaluer(PC_OK, 'Windows 11', { etat_pc: 'Bon', en_stock: true }).priorite).toBe('ok');
    });

    it('PC en état moyen : à remplacer ensuite, même récent', () => {
        expect(evaluer(PC_OK, 'Windows 11', { etat_pc: 'Moyen' }))
            .toMatchObject({ priorite: 'remplacer_ensuite', raisons: ['PC en état moyen'] });
    });

    it('l\'état physique prime sur un processeur ancien', () => {
        const ancien = 'ASUS / i5 4em Gen / 4Go RAM / 120Go SSD';
        expect(evaluer(ancien, null, { etat_pc: 'Mauvais' }).priorite).toBe('remplacer');
        expect(evaluer(ancien, null, { etat_pc: 'Moyen' }).priorite).toBe('remplacer_ensuite');
        expect(evaluer(ancien, null, { etat_pc: 'Bon' }).priorite).toBe('non_compatible_win11');
    });

    it('états Très Bon et Bon : sans effet', () => {
        for (const etat_pc of ['Très Bon', 'Bon']) {
            expect(evaluer(PC_OK, 'Windows 11', { etat_pc })).toMatchObject({ priorite: 'ok', raisons: [] });
        }
    });

    it('batterie à 0H : à mettre à niveau (remplacer la batterie)', () => {
        expect(evaluer(PC_OK, 'Windows 11', { etat_batterie: '0H' })).toMatchObject({
            priorite: 'mettre_a_niveau', batterie: 'hs', raisons: ['Batterie à remplacer (0H)'],
        });
    });

    it('batterie faible : signalée sans changer la priorité', () => {
        expect(evaluer(PC_OK, 'Windows 11', { etat_batterie: 'Moins de 30 mn' })).toMatchObject({
            priorite: 'ok', batterie: 'faible', raisons: ['Batterie faible (Moins de 30 mn)'],
        });
    });

    it('une priorité plus urgente reste prioritaire sur la batterie', () => {
        expect(evaluer('DELL / i5 7em Gen / 8Go RAM / 250Go SSD', null, { etat_batterie: '0H' }))
            .toMatchObject({ priorite: 'non_compatible_win11', batterie: 'hs' });
    });
});

describe('normaliserSysteme', () => {
    it.each([
        ['Windows 10', 'Windows 10'],
        ['windows 11', 'Windows 11'],
        ['Windows 10 Pro', 'Windows 10'],
        ['Microsoft Windows 11 Professionnel', 'Windows 11'],
        ['Win10', 'Windows 10'],
        ['W11', 'Windows 11'],
        ['win-10', 'Windows 10'],
        ['10', 'Windows 10'],
        [11, 'Windows 11'],
        ['autre', 'Autre'],
        ['Linux', 'Autre'],
        ['Windows 7', 'Autre'],
        ['', null],
        ['   ', null],
        [null, null],
        [undefined, null],
    ])('« %s » -> %s', (valeur, systeme) => {
        expect(normaliserSysteme(valeur)).toBe(systeme);
    });
});

describe('deduireSysteme', () => {
    it.each([
        ['ASUS / i3 M 370 / 4Go RAM', 'Windows 10'],
        ['DELL / i5 7em Gen / 8Go RAM', 'Windows 10'],
        ['HP / i5 8em Gen / 8Go RAM', 'Windows 10'],
        ['HP / i5-1135G7 / 16Go RAM', 'Windows 10'],
        ['HP / i7-12700H / 16Go RAM', 'Windows 11'],
        ['HP / AMD R 5600U / 8Go RAM', 'Windows 10'],
        ['Non spécifié', 'Windows 10'],
    ])('« %s » -> %s', (texte, systeme) => {
        expect(deduireSysteme(analyserCaracteristiques(texte))).toBe(systeme);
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
        expect(r.indicateurs).toEqual({
            non_compatibles_win11: 3, sous_windows10: 3, ssd_petit: 2, ram_faible: 1, batterie_faible: 0, a_completer: 0,
        });
        expect(r.par_priorite).toEqual({
            remplacer: 0, remplacer_ensuite: 0, non_compatible_win11: 3, migrer_win11: 0, mettre_a_niveau: 0, a_completer: 0, ok: 1, hors_service: 0,
        });
        expect(r.par_processeur.map(g => g.groupe)).toEqual(['Intel 1re', 'Intel 4e', 'Intel 7e', 'Intel 13e']);
        expect(r.postes.map(p => p.id_materiels)).toEqual([2, 4, 3, 1]);
    });

    it('tient compte du système saisi', () => {
        const r = construireEtatParc([
            { id_materiels: 1, caracteristiques: 'HP / i5 8em Gen / 8Go RAM / 500Go SSD', systeme: 'Windows 10' },
            { id_materiels: 2, caracteristiques: 'HP / i5 8em Gen / 8Go RAM / 500Go SSD', systeme: 'Windows 11' },
        ]);
        expect(r.par_priorite).toMatchObject({ migrer_win11: 1, ok: 1 });
        expect(r.indicateurs).toMatchObject({ sous_windows10: 1 });
        expect(r.postes[0]).toMatchObject({ id_materiels: 1, systeme: 'Windows 10', priorite: 'migrer_win11' });
    });

    it('tient compte de l\'état physique et de la batterie', () => {
        const r = construireEtatParc([
            { id_materiels: 1, caracteristiques: PC_OK, systeme: 'Windows 11', etat_pc: 'HS' },
            { id_materiels: 2, caracteristiques: PC_OK, systeme: 'Windows 11', etat_batterie: '0H' },
            { id_materiels: 3, caracteristiques: PC_OK, systeme: 'Windows 11', etat_batterie: 'Moins de 30 mn' },
            { id_materiels: 4, caracteristiques: PC_OK, systeme: 'Windows 11', etat_pc: 'Moyen', etat_batterie: 'Plus de 1H' },
        ]);
        expect(r.par_priorite).toMatchObject({ remplacer: 1, remplacer_ensuite: 1, mettre_a_niveau: 1, ok: 1 });
        expect(r.indicateurs.batterie_faible).toBe(2);
    });

    it('un PC en stock (id_n null) en mauvais état est hors service, pas à remplacer', () => {
        const r = construireEtatParc([
            { id_materiels: 1, id_n: 1, caracteristiques: PC_OK, systeme: 'Windows 11', etat_pc: 'Mauvais' },
            { id_materiels: 2, id_n: null, caracteristiques: PC_OK, systeme: 'Windows 11', etat_pc: 'Mauvais' },
            { id_materiels: 3, id_n: null, caracteristiques: PC_OK, systeme: 'Windows 11', etat_pc: 'HS' },
        ]);
        expect(r.par_priorite).toMatchObject({ remplacer: 1, hors_service: 2 });
        expect(r.postes.map(p => [p.id_materiels, p.priorite])).toEqual([[1, 'remplacer'], [2, 'hors_service'], [3, 'hors_service']]);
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
            id_n: 1, code_pc: 'PC-001', priorite: 'non_compatible_win11', generation: 4, groupe: 'Intel 4e',
            systeme: 'Windows 10', systeme_deduit: true,
        });
    });

    it('lit le système saisi sur la fiche', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { caracteristiques: 'HP / i5 8em Gen / 8Go RAM / 500Go SSD', systeme: 'Windows 10' },
        });
        const res = await as(admin).get('/api/materiels/etat-parc');
        expect(res.body.postes[0]).toMatchObject({ priorite: 'migrer_win11', systeme: 'Windows 10', systeme_deduit: false });
    });

    it('lit l\'état physique et la batterie de la fiche', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { caracteristiques: PC_OK, systeme: 'Windows 11', etat_pc: 'Bon', etat_batterie: '0H' },
        });
        const res = await as(admin).get('/api/materiels/etat-parc');
        expect(res.body.postes[0]).toMatchObject({ priorite: 'mettre_a_niveau', batterie: 'hs' });
        expect(res.body.indicateurs.batterie_faible).toBe(1);
    });

    it('?equipe= limite le calcul à une équipe ; equipes liste tout le parc', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { equipe: 'OPTIQUE', caracteristiques: 'ASUS / i5 4em Gen / 8Go RAM' },
        });
        await prisma.materiels.create({ data: { utilisateur: 'B', equipe: 'COMPTA', caracteristiques: PC_OK } });
        await prisma.materiels.create({ data: { utilisateur: 'C', equipe: 'COMPTA', caracteristiques: PC_OK } });

        const tout = await as(admin).get('/api/materiels/etat-parc');
        expect(tout.body).toMatchObject({ total: 3, equipes: ['COMPTA', 'OPTIQUE'] });

        const compta = await as(admin).get('/api/materiels/etat-parc').query({ equipe: 'COMPTA' });
        expect(compta.body).toMatchObject({ total: 2, equipes: ['COMPTA', 'OPTIQUE'] });
        expect(compta.body.par_priorite.non_compatible_win11).toBe(0);
        expect(compta.body.postes.every(p => p.equipe === 'COMPTA')).toBe(true);
    });

    it('réservé à la DSI et à la direction', async () => {
        const user = await createUser({ idN: 10, role: 'USER', withMateriel: true });
        const res = await as(user).get('/api/materiels/etat-parc');
        expect(res.status).toBe(403);
    });
});

describe('Champ « Système » de la fiche matériel', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    });

    const lireSysteme = async (id) => (await prisma.materiels.findUnique({ where: { id_materiels: id } })).systeme;

    it('se modifie, se vide, et refuse une valeur inconnue', async () => {
        const id = admin.materiel.id_materiels;

        let res = await as(admin).put(`/api/materiels_all/${id}`).send({ systeme: 'Windows 11' });
        expect(res.status).toBe(200);
        expect(await lireSysteme(id)).toBe('Windows 11');

        res = await as(admin).put(`/api/materiels_all/${id}`).send({ systeme: '' });
        expect(res.status).toBe(200);
        expect(await lireSysteme(id)).toBeNull();

        res = await as(admin).put(`/api/materiels_all/${id}`).send({ systeme: 'Windows 7' });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/Système invalide/);
    });
});

describe('remplirSystemes', () => {
    beforeEach(async () => {
        await resetDatabase();
    });

    const creer = (caracteristiques, extra = {}) =>
        prisma.materiels.create({ data: { utilisateur: 'U', equipe: 'E', caracteristiques, ...extra } });
    const lireSysteme = async (m) => (await prisma.materiels.findUnique({ where: { id_materiels: m.id_materiels } })).systeme;

    it("remplit d'après le processeur, sans écraser une saisie, et trace l'historique", async () => {
        const ancien = await creer('ASUS / i5 4em Gen / 8Go RAM');
        const recent = await creer('HP / i7-12700H / 16Go RAM');
        const compatible = await creer('HP / i5 8em Gen / 8Go RAM');
        const saisi = await creer('DELL / i5 7em Gen / 8Go RAM', { systeme: 'Autre' });
        const vide = await creer('i5 4em Gen', { est_vide: true });

        expect(await remplirSystemes(prisma, { simulation: true }))
            .toEqual({ examines: 3, remplis: { 'Windows 10': 2, 'Windows 11': 1 } });
        expect(await lireSysteme(ancien)).toBeNull();

        await remplirSystemes(prisma);
        expect(await lireSysteme(ancien)).toBe('Windows 10');
        expect(await lireSysteme(recent)).toBe('Windows 11');
        expect(await lireSysteme(compatible)).toBe('Windows 10');
        expect(await lireSysteme(saisi)).toBe('Autre');
        expect(await lireSysteme(vide)).toBeNull();

        const historique = await prisma.historiqueMateriel.findMany({ where: { id_materiels: ancien.id_materiels } });
        expect(historique).toEqual([expect.objectContaining({
            nouvelle_valeur: 'Système : Windows 10 (déduit du processeur)', nom_utilisateur: AUTEUR_REMPLISSAGE,
        })]);

        // Relancé : plus rien à remplir.
        expect(await remplirSystemes(prisma)).toEqual({ examines: 0, remplis: {} });
    });
});
