// Veille : stock bas, échéances de documents, rapport non envoyé, contrôle de santé.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import nodemailer from 'nodemailer';
import { prisma, resetDatabase, createUser, createProduit } from './helpers/db.js';
import { anonymous } from './helpers/http.js';
import { verifierStocks, verifierEcheances } from '../services/veilleService.js';
import { renvoyerAlertesEnAttente } from '../services/notificationService.js';
import { envoyerRapport } from '../cron-worker.js';
import { encryptSecret } from '../services/passMailCrypto.js';

const CONFIG = { email_dest: 'rapport@test.local', email_exp: 'exp@test.local', email_pass: encryptSecret('x') };
const sendMail = vi.fn();
let admin;

beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ idN: 1, role: 'IT_ADMIN' });
    await prisma.configEmailQuotidien.create({ data: { id: 1, ...CONFIG } });
    sendMail.mockReset().mockResolvedValue({});
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => prisma.$disconnect());

const dernier = () => sendMail.mock.calls.at(-1)[0];

describe('Stock bas', () => {
    it('un e-mail groupé, une seule fois, puis de nouveau après réapprovisionnement', async () => {
        const souris = await createProduit({ nom: 'Souris', quantite: 2, seuil: 3 });
        await createProduit({ nom: 'Clavier', quantite: 0, seuil: 3 });
        await createProduit({ nom: 'Câble', quantite: 50, seuil: 3 });
        await createProduit({ nom: 'Sans seuil', quantite: 0, seuil: null });

        expect(await verifierStocks()).toBe(2);
        expect(dernier().to).toBe(admin.email);
        expect(dernier().text).toContain('Clavier : épuisé (seuil 3)');
        expect(dernier().text).toContain('Souris : 2 en stock (seuil 3)');
        expect(dernier().text).not.toContain('Câble');
        expect(await verifierStocks()).toBe(0);
        expect(sendMail).toHaveBeenCalledTimes(1);

        const quantite = (q) => prisma.produits.update({ where: { id_produit: souris.id_produit }, data: { quantite_en_stock: q } });
        await quantite(10);
        expect(await verifierStocks()).toBe(0);
        await quantite(3);
        expect(await verifierStocks()).toBe(1);
        expect(dernier().subject).toBe('Stock bas : Souris');
    });

    it('un envoi raté est retenté au passage suivant', async () => {
        await createProduit({ quantite: 0, seuil: 3 });
        sendMail.mockRejectedValueOnce(new Error('panne'));
        expect(await verifierStocks()).toBe(0);
        expect(await verifierStocks()).toBe(1);
    });
});

describe('Échéances', () => {
    const document = (nom, echeance) => prisma.document.create({
        data: {
            nom_fichier: nom, chemin_stockage: `/uploads/${nom}`, uploader: { connect: { id_n: 1 } },
            date_echeance: echeance && new Date(`${echeance}T00:00:00Z`),
        },
    });
    const le = (jour, heure = '09:00') => new Date(`${jour}T${heure}:00`);

    it('rappelle à 60, 30 et 7 jours, une fois par palier', async () => {
        await document('Garantie', '2027-03-31');
        await document('Sans échéance', null);

        expect(await verifierEcheances(le('2027-01-29'))).toBe(0); // J-61
        expect(await verifierEcheances(le('2027-01-30', '07:59'))).toBe(0); // trop tôt dans la journée
        expect(await verifierEcheances(le('2027-01-30'))).toBe(1); // J-60
        expect(dernier().subject).toBe('Échéance dans 60 jours : Garantie');
        expect(await verifierEcheances(le('2027-02-15'))).toBe(0);
        expect(await verifierEcheances(le('2027-03-02'))).toBe(1); // serveur arrêté à J-30 : rattrapé à J-29
        expect(await verifierEcheances(le('2027-03-24'))).toBe(1); // J-7
        expect(dernier().text).toContain('31 mars 2027 (dans 7 jours)');
        expect(await verifierEcheances(le('2027-03-31'))).toBe(0);
        expect(sendMail).toHaveBeenCalledTimes(3);
    });

    it('un document ajouté à J-3 reçoit un seul rappel ; une échéance passée, aucun', async () => {
        await document('Licence', '2027-03-31');
        await document('Vieux contrat', '2027-03-01');
        expect(await verifierEcheances(le('2027-03-28'))).toBe(1);
        expect(await verifierEcheances(le('2027-03-29'))).toBe(0);
    });
});

describe('Rapport non envoyé', () => {
    it('prévient la DSI par une autre boîte si celle du rapport est en panne', async () => {
        await prisma.configEmailMensuel.create({ data: { id: 1, ...CONFIG, email_exp: 'secours@test.local' } });
        sendMail.mockImplementation(({ from }) => (from.includes('exp@') ? Promise.reject(new Error('Authentification refusée')) : Promise.resolve({})));
        await envoyerRapport(prisma, 'quotidien', await prisma.configEmailQuotidien.findUnique({ where: { id: 1 } }));
        expect(dernier().subject).toBe("Le rapport quotidien n'est pas parti");
        expect(dernier().from).toContain('secours@');
        expect(dernier().to).toBe(admin.email);
    });

    it('garde l\'alerte et la renvoie quand l\'envoi remarche', async () => {
        sendMail.mockRejectedValue(new Error('panne'));
        await envoyerRapport(prisma, 'quotidien', await prisma.configEmailQuotidien.findUnique({ where: { id: 1 } }));
        sendMail.mockClear().mockResolvedValue({});
        await renvoyerAlertesEnAttente();
        await renvoyerAlertesEnAttente();
        expect(sendMail).toHaveBeenCalledTimes(1);
        expect(dernier().subject).toContain('quotidien');
    });
});

describe('GET /api/health', () => {
    it('200 sans authentification quand la base répond', async () => {
        const res = await anonymous.get('/api/health');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'ok', base: 'ok' });
    });

    it('503 sans détail technique quand la base est injoignable', async () => {
        vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('connect ECONNREFUSED secret-host'));
        const res = await anonymous.get('/api/health');
        expect(res.status).toBe(503);
        expect(JSON.stringify(res.body)).not.toContain('secret-host');
    });
});
