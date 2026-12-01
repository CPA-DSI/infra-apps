import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as } from './helpers/http.js';
import { construireDisques, libelleCapacite } from '../services/disquesService.js';

const poste = (id, caracteristiques) => ({ id_materiels: id, id_n: id, caracteristiques });

describe('construireDisques', () => {
    it('compte SSD, HDD, configurations et capacités', () => {
        const r = construireDisques([
            poste(1, 'ASUS / i5 4em Gen / 8Go RAM / 120Go SSD + 500Go HDD'),
            poste(2, 'HP / i5 8em Gen / 8Go RAM / 250Go SSD + 1To HDD'),
            poste(3, 'DELL / i5 8em Gen / 8Go RAM / 250Go SSD'),
            poste(4, 'Non spécifié'),
        ]);

        expect(r.total_pc).toBe(4);
        expect(r.indicateurs).toEqual({ ssd: 3, hdd: 2, disques: 5, a_verifier: 0 });
        expect(r.configurations).toEqual({ ssd_seul: 1, ssd_hdd: 2, hdd_seul: 0, inconnue: 1 });
        expect(r.capacites.map(c => [c.libelle, c.pc])).toEqual([
            ['SSD 120 Go', 1], ['SSD 250 Go', 2], ['HDD 500 Go', 1], ['HDD 1 To', 1],
        ]);
        expect(r.postes.find(p => p.id_n === 1)).toMatchObject({ ssd_go: 120, hdd_go: 500, configuration: 'ssd_hdd' });
    });

    it('signale une capacité improbable sans la compter dans les capacités', () => {
        const r = construireDisques([poste(26, 'DELL / i5 7em Gen / 8Go RAM / 250Go SSD + 500To HDD')]);

        expect(r.indicateurs).toMatchObject({ hdd: 1, a_verifier: 1 });
        expect(r.configurations.ssd_hdd).toBe(1);
        expect(r.capacites.map(c => c.libelle)).toEqual(['SSD 250 Go']);
        expect(r.postes[0].a_verifier).toEqual(['HDD de 500 To : capacité improbable, à vérifier']);
    });

    it('libellé des capacités en Go ou To', () => {
        expect(libelleCapacite(120)).toBe('120 Go');
        expect(libelleCapacite(1000)).toBe('1 To');
        expect(libelleCapacite(1500)).toBe('1,5 To');
    });
});

describe('GET /api/materiels/disques', () => {
    let admin;

    beforeEach(async () => {
        await resetDatabase();
        admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    });

    afterAll(async () => {
        await prisma.$disconnect();
    });

    it('compte les disques des postes réels uniquement', async () => {
        await prisma.materiels.update({
            where: { id_materiels: admin.materiel.id_materiels },
            data: { caracteristiques: 'ASUS / i5 4em Gen / 8Go RAM / 120Go SSD + 500Go HDD' },
        });
        await prisma.materiels.create({ data: { utilisateur: 'Supprimé', equipe: 'E', caracteristiques: '250Go SSD', date_suppression: new Date() } });
        await prisma.materiels.create({ data: { utilisateur: 'Vide', equipe: 'E', caracteristiques: '250Go SSD', est_vide: true } });

        const res = await as(admin).get('/api/materiels/disques');

        expect(res.status).toBe(200);
        expect(res.body.indicateurs).toEqual({ ssd: 1, hdd: 1, disques: 2, a_verifier: 0 });
        expect(res.body.postes).toHaveLength(1);
    });

    it('réservé à la DSI et à la direction', async () => {
        const user = await createUser({ idN: 10, role: 'USER', withMateriel: true });
        expect((await as(user).get('/api/materiels/disques')).status).toBe(403);
    });
});
