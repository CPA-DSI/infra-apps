// services/smtpService.js
// Connexion SMTP (IONOS) et mot de passe d'envoi. email_pass est chiffré en base
// (AES-256-GCM, PASS_MAIL_ENCRYPTION_KEY) et déchiffré ici seulement, à l'envoi.
import nodemailer from 'nodemailer';
import { decryptSecret, encryptSecret, estChiffre } from './passMailCrypto.js';

/** Transporteur nodemailer pour une config email lue en base. */
export const creerTransporteurSmtp = (config) => nodemailer.createTransport({
    host: 'smtp.ionos.fr',
    port: 465,
    secure: true,
    auth: { user: config.email_exp, pass: decryptSecret(config.email_pass) },
});

/**
 * Configurations SMTP utilisables, par ordre de préférence (quotidien, hebdomadaire,
 * mensuel), une seule par adresse d'expédition.
 */
export const listerConfigsSmtp = async (prisma) => {
    const configs = await Promise.all([
        prisma.configEmailQuotidien.findUnique({ where: { id: 1 } }),
        prisma.configEmailHebdomadaire.findUnique({ where: { id: 1 } }),
        prisma.configEmailMensuel.findUnique({ where: { id: 1 } }),
    ]);
    const vues = new Set();
    return configs.filter((config) => {
        if (!config?.email_exp || vues.has(config.email_exp)) return false;
        vues.add(config.email_exp);
        return true;
    });
};

/**
 * Chiffre les mots de passe SMTP enregistrés en clair avant la mise en place du
 * chiffrement. Appelé au démarrage du serveur ; sans effet s'ils sont déjà chiffrés.
 * @returns {Promise<number>} nombre de configurations chiffrées
 */
export const chiffrerMotsDePasseSmtp = async (prisma) => {
    const modeles = [prisma.configEmailQuotidien, prisma.configEmailHebdomadaire, prisma.configEmailMensuel];
    let total = 0;
    for (const modele of modeles) {
        const configs = await modele.findMany({ select: { id: true, email_pass: true } });
        for (const { id, email_pass } of configs) {
            if (!email_pass || estChiffre(email_pass)) continue;
            // email_pass dans le where : ne pas écraser une valeur enregistrée entre-temps
            const { count } = await modele.updateMany({
                where: { id, email_pass },
                data: { email_pass: encryptSecret(email_pass) },
            });
            total += count;
        }
    }
    if (total > 0) console.log(`🔒 ${total} mot(s) de passe SMTP chiffré(s).`);
    return total;
};
