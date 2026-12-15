// Mot de passe SMTP : chiffré en base, déchiffré seulement à l'envoi.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import nodemailer from 'nodemailer';
import { prisma, resetDatabase, createUser } from './helpers/db.js';
import { as, anonymous } from './helpers/http.js';
import { chiffrerMotsDePasseSmtp } from '../services/smtpService.js';
import { decryptSecret, encryptSecret, estChiffre } from '../services/passMailCrypto.js';

const SECRET = 'Smtp:Secret!1';
const ROBOTS = [
    ['quotidien', () => prisma.configEmailQuotidien],
    ['hebdomadaire', () => prisma.configEmailHebdomadaire],
    ['mensuel', () => prisma.configEmailMensuel],
];
const CONFIG = { email_dest: 'dest@test.local', email_exp: 'exp@test.local' };

let admin;
let createTransport;
const sendMail = vi.fn().mockResolvedValue({});

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    sendMail.mockClear();
    // Aucun e-mail réel : la connexion SMTP est simulée
    createTransport = vi.spyOn(nodemailer, 'createTransport')
        .mockReturnValue({ sendMail, verify: vi.fn().mockResolvedValue(true) });
});

afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.$disconnect();
});

const enBase = async (modele) => (await modele().findUnique({ where: { id: 1 } })).email_pass;

describe.each(ROBOTS)('Configuration %s', (type, modele) => {
    it('enregistre le mot de passe chiffré et ne le renvoie jamais', async () => {
        const res = await as(admin).post(`/api/config/${type}`).send({ ...CONFIG, objet_mail: 'O', message_mail: 'M', heure_envoi: '17:15', email_pass: SECRET });

        expect(res.status).toBe(200);
        expect(res.body.hasPassword).toBe(true);
        expect(res.body).not.toHaveProperty('email_pass');
        const stocke = await enBase(modele);
        expect(stocke).not.toContain(SECRET);
        expect(decryptSecret(stocke)).toBe(SECRET);
    });

    it('un mot de passe vide conserve celui enregistré', async () => {
        const stocke = encryptSecret(SECRET);
        await modele().create({ data: { id: 1, ...CONFIG, email_pass: stocke } });
        expect((await as(admin).post(`/api/config/${type}`).send({ ...CONFIG, email_pass: '' })).status).toBe(200);
        expect(await enBase(modele)).toBe(stocke);
    });

    it('déchiffre le mot de passe pour l\'envoi de test', async () => {
        await modele().create({ data: { id: 1, ...CONFIG, email_pass: encryptSecret(SECRET) } });
        expect((await as(admin).post(`/api/email/send-test-${type}`)).status).toBe(200);
        expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ auth: { user: 'exp@test.local', pass: SECRET } }));
        expect(sendMail).toHaveBeenCalledOnce();
    });
});

it('déchiffre le mot de passe pour le rapport et pour « mot de passe oublié »', async () => {
    await prisma.configEmailQuotidien.create({ data: { id: 1, ...CONFIG, email_pass: encryptSecret(SECRET) } });
    const attendu = expect.objectContaining({ auth: { user: 'exp@test.local', pass: SECRET } });

    expect((await as(admin).post('/api/email/send-report')).status).toBe(200);
    expect(createTransport).toHaveBeenLastCalledWith(attendu);

    createTransport.mockClear();
    sendMail.mockClear();
    await anonymous.post('/api/auth/forgot-password').send({ email: admin.email });
    await vi.waitFor(() => expect(sendMail).toHaveBeenCalledOnce()); // envoi non attendu par la route
    expect(createTransport).toHaveBeenLastCalledWith(attendu);
});

describe('chiffrerMotsDePasseSmtp (démarrage du serveur)', () => {
    it('chiffre les valeurs en clair, une seule fois, et ignore les mots de passe vides', async () => {
        await prisma.configEmailQuotidien.create({ data: { id: 1, ...CONFIG, email_pass: SECRET } });
        await prisma.configEmailHebdomadaire.create({ data: { id: 1, ...CONFIG, email_pass: '' } });
        await prisma.configEmailMensuel.create({ data: { id: 1, ...CONFIG, email_pass: SECRET } });

        expect(await chiffrerMotsDePasseSmtp(prisma)).toBe(2);
        const chiffre = await enBase(() => prisma.configEmailQuotidien);
        expect(estChiffre(chiffre)).toBe(true);
        expect(decryptSecret(chiffre)).toBe(SECRET);
        expect(await enBase(() => prisma.configEmailHebdomadaire)).toBe('');

        expect(await chiffrerMotsDePasseSmtp(prisma)).toBe(0);
        expect(await enBase(() => prisma.configEmailQuotidien)).toBe(chiffre);
    });

    it('une valeur encore en clair reste utilisable pour l\'envoi', async () => {
        await prisma.configEmailQuotidien.create({ data: { id: 1, ...CONFIG, email_pass: SECRET } });
        expect((await as(admin).post('/api/email/send-test-quotidien')).status).toBe(200);
        expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ auth: { user: 'exp@test.local', pass: SECRET } }));
    });
});
