// E-mails automatiques des tickets : qui est prévenu, quand, et jamais au prix du ticket.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import nodemailer from 'nodemailer';
import { prisma, resetDatabase, createUser, createTicket } from './helpers/db.js';
import { as } from './helpers/http.js';
import { attendreNotifications, composerMail } from '../services/notificationService.js';
import { encryptSecret } from '../services/passMailCrypto.js';

const CONFIG = { email_dest: 'rapport@test.local', email_exp: 'exp@test.local', email_pass: encryptSecret('x') };
const sendMail = vi.fn();
let admin;
let technicien;
let user;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN', withMateriel: true });
    technicien = await createUser({ idN: 2, role: 'IT_ADMIN', withMateriel: true });
    user = await createUser({ idN: 10, withMateriel: true });
    await prisma.configEmailQuotidien.create({ data: { id: 1, ...CONFIG } });
    sendMail.mockReset().mockResolvedValue({});
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    vi.stubEnv('APP_URL', 'https://infra.test/');
});

afterEach(async () => {
    await attendreNotifications();
    vi.unstubAllEnvs();
});

afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.$disconnect();
});

const envois = async () => {
    await attendreNotifications();
    return sendMail.mock.calls.map(([mail]) => mail);
};
const corps = { description: 'Écran <noir>', type: 'AUTRE' };
const creer = async (auteur, extra = {}) => {
    const res = await as(auteur).post('/api/tickets').send({
        ...corps, idMateriels: user.materiel.id_materiels, idDemandeur: user.id_n, ...extra,
    });
    expect(res.status).toBe(201);
    return res.body;
};
const ticketDe = (extra = {}) => createTicket({ materielId: user.materiel.id_materiels, demandeurIdN: user.id_n, ...extra });

describe('Création', () => {
    it('prévient les IT_ADMIN actifs, avec un lien vers le ticket', async () => {
        await createUser({ idN: 3, role: 'IT_ADMIN', isActive: false });
        const ticket = await creer(user);
        const [mail, ...autres] = await envois();
        expect(autres).toHaveLength(0);
        expect(mail.to).toBe(`${admin.email}, ${technicien.email}`);
        expect(mail.subject).toContain('Utilisateur 10');
        expect(mail.html).toContain(`https://infra.test/Tickets?ticket=${ticket.idTicket}`);
        expect(mail.html).toContain('Écran &lt;noir&gt;');
        expect(mail.html).not.toContain('<noir>');
    });

    it('ne prévient pas l\'auteur, et prévient le demandeur si le ticket est déjà assigné', async () => {
        await creer(admin, { idAssigne: 2 });
        const mails = await envois();
        expect(mails.map((m) => m.to)).toEqual([technicien.email, user.email]);
        expect(mails[1].subject).toContain('prise en charge');
    });

    it('ALERTES_EMAILS remplace la liste des IT_ADMIN', async () => {
        vi.stubEnv('ALERTES_EMAILS', 'support@test.local , dsi@test.local');
        await creer(user);
        expect((await envois())[0].to).toBe('support@test.local, dsi@test.local');
    });

    it('un envoi en échec ne gêne pas le ticket', async () => {
        sendMail.mockRejectedValue(new Error('SMTP en panne'));
        const ticket = await creer(user);
        await envois();
        expect(await prisma.ticket.count({ where: { idTicket: ticket.idTicket } })).toBe(1);
    });

    it('n\'envoie rien sans configuration SMTP, ni avec NOTIFICATIONS_EMAIL=off', async () => {
        vi.stubEnv('NOTIFICATIONS_EMAIL', 'off');
        await creer(user);
        expect(await envois()).toHaveLength(0);
        vi.stubEnv('NOTIFICATIONS_EMAIL', '');
        await prisma.configEmailQuotidien.deleteMany();
        await creer(user);
        expect(await envois()).toHaveLength(0);
    });

    it('essaie la boîte d\'expédition suivante si la première échoue', async () => {
        await prisma.configEmailMensuel.create({ data: { id: 1, ...CONFIG, email_exp: 'secours@test.local' } });
        sendMail.mockRejectedValueOnce(new Error('Mot de passe périmé'));
        await creer(user);
        expect((await envois()).map((m) => m.from)).toEqual(['"Support IT" <exp@test.local>', '"Support IT" <secours@test.local>']);
    });
});

describe('Prise en charge', () => {
    it('dit au demandeur qui s\'en occupe, une seule fois', async () => {
        const { idTicket } = await ticketDe();
        for (let i = 0; i < 2; i++) {
            expect((await as(admin).put(`/api/tickets/${idTicket}/assign`).send({ idAssigne: 2 })).status).toBe(200);
        }
        const mails = await envois();
        expect(mails).toHaveLength(1);
        expect(mails[0].to).toBe(user.email);
        expect(mails[0].html).toContain('Utilisateur 2 s&#39;occupe');
    });

    it('aussi depuis la modification du ticket ; rien si l\'assignation est retirée', async () => {
        const { idTicket } = await ticketDe();
        await as(admin).put(`/api/tickets/${idTicket}`).send({ idAssigne: 2 });
        await as(admin).put(`/api/tickets/${idTicket}`).send({ idAssigne: null });
        expect(await envois()).toHaveLength(1);
    });
});

describe('Commentaire', () => {
    const commenter = (auteur, idTicket) => as(auteur).post('/api/commentaires').send({ contenu: 'Bonjour', idTicket });

    it('du demandeur : le technicien assigné, sinon la DSI', async () => {
        const assigne = await ticketDe({ assigneIdN: 2 });
        await commenter(user, assigne.idTicket);
        expect((await envois()).at(-1).to).toBe(technicien.email);

        const libre = await ticketDe();
        await commenter(user, libre.idTicket);
        expect((await envois()).at(-1).to).toBe(`${admin.email}, ${technicien.email}`);
    });

    it('de la DSI : le demandeur', async () => {
        const { idTicket } = await ticketDe({ assigneIdN: 2 });
        await commenter(technicien, idTicket);
        const mails = await envois();
        expect(mails.map((m) => m.to)).toEqual([user.email]);
        expect(mails[0].html).toContain('Bonjour');
    });

    it('rien pour un demandeur désactivé', async () => {
        const { idTicket } = await ticketDe();
        await prisma.users.update({ where: { id_n: 10 }, data: { is_active: false } });
        await commenter(admin, idTicket);
        expect(await envois()).toHaveLength(0);
    });
});

describe('Résolution', () => {
    it('envoie la solution au demandeur, sans e-mail pour le commentaire de clôture', async () => {
        const { idTicket } = await ticketDe();
        expect((await as(admin).put(`/api/tickets/${idTicket}/close`).send({ solution: 'Câble remplacé' })).status).toBe(200);
        const mails = await envois();
        expect(mails).toHaveLength(1);
        expect(mails[0].to).toBe(user.email);
        expect(mails[0].subject).toContain('résolue');
        expect(mails[0].html).toContain('Câble remplacé');
    });

    it('aussi quand le ticket est clôturé par une intervention', async () => {
        const { idTicket } = await ticketDe();
        const res = await as(admin).post('/api/interventions').send({
            date_intervention: new Date().toISOString(), type: 'ASSISTANCE', description: 'Passage', solution: 'Réglé',
            id_materiels: user.materiel.id_materiels, id_ticket: idTicket, cloturer_ticket: true,
        });
        expect(res.status).toBe(201);
        const mails = await envois();
        expect(mails).toHaveLength(1);
        expect(mails[0].html).toContain('Réglé');
    });
});

it('composerMail : sans APP_URL, pas de bouton', () => {
    const { html, text } = composerMail({ titre: 'Test', bouton: { texte: 'Ouvrir', url: null } });
    expect(html).not.toContain('<a ');
    expect(text).toBe('Test');
});
