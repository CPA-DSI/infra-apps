import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as, anonymous } from './helpers/http.js';
import { parseTrustProxy } from '../config/trustProxy.js';

// Les compteurs des limiteurs sont en mémoire et persistent d'un test à l'autre
// dans ce fichier : chaque test vise donc des comptes / utilisateurs distincts.

beforeEach(async () => {
    await resetDatabase();
});

afterAll(async () => {
    await prisma.$disconnect();
});

const login = (email, headers = {}) =>
    anonymous.post('/api/auth/login').set(headers).send({ email, password: 'mauvais' });

describe('parseTrustProxy (variable TRUST_PROXY)', () => {
    it('ne fait confiance à aucun proxy par défaut', () => {
        expect(parseTrustProxy(undefined)).toBe(false);
        expect(parseTrustProxy('')).toBe(false);
        expect(parseTrustProxy('  ')).toBe(false);
        expect(parseTrustProxy('false')).toBe(false);
    });

    it('accepte un nombre de proxys, true, ou des adresses', () => {
        expect(parseTrustProxy('1')).toBe(1);
        expect(parseTrustProxy(' 2 ')).toBe(2);
        expect(parseTrustProxy('TRUE')).toBe(true);
        expect(parseTrustProxy('loopback, 10.0.0.0/8')).toBe('loopback, 10.0.0.0/8');
    });
});

describe('Limite de connexion', () => {
    it('bloque un compte après 10 tentatives (429) sans bloquer les autres comptes de la même IP', async () => {
        await createUser({ idN: 1, email: 'cible@test.local' });
        await createUser({ idN: 2, email: 'collegue@test.local' });

        for (let i = 0; i < 10; i++) {
            expect((await login('cible@test.local')).status).toBe(401);
        }
        const bloque = await login('Cible@Test.local ');
        expect(bloque.status).toBe(429);
        expect(bloque.body.error).toMatch(/trop de tentatives/i);

        // Un collègue derrière la même adresse IP peut toujours se connecter
        expect((await login('collegue@test.local')).status).toBe(401);
    });

    it('ignore un X-Forwarded-For forgé quand aucun proxy n\'est déclaré', async () => {
        for (let i = 0; i < 10; i++) {
            await login('spoof@test.local', { 'X-Forwarded-For': `203.0.113.${i}` });
        }
        const res = await login('spoof@test.local', { 'X-Forwarded-For': '198.51.100.7' });
        expect(res.status).toBe(429);
    });
});

describe('Limite des imports', () => {
    it('bloque au-delà de 30 imports par utilisateur, sans toucher les autres utilisateurs', async () => {
        const admin = await createUser({ idN: 1, role: 'IT_ADMIN', email: 'admin@test.local' });
        const autre = await createUser({ idN: 2, role: 'IT_ADMIN', email: 'admin2@test.local' });

        for (let i = 0; i < 30; i++) {
            const res = await as(admin).post('/api/interventions/import').send({ lignes: [] });
            expect(res.status).not.toBe(429);
        }
        const bloque = await as(admin).post('/api/interventions/import').send({ lignes: [] });
        expect(bloque.status).toBe(429);
        expect(bloque.body.error).toMatch(/trop d'imports/i);

        // Même limiteur sur les autres imports, compteur propre à chaque utilisateur
        expect((await as(admin).post('/api/users/import').send({ items: [] })).status).toBe(429);
        expect((await as(autre).post('/api/users/import').send({ items: [] })).status).toBe(400);
    });
});
