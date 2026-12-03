// Crée le premier compte administrateur (base vide après installation).
//
// Usage : npm run admin:creer -- --email dsi@exemple.fr --id-n 1
//         [--role IT_ADMIN|DIRECTION]   IT_ADMIN par défaut
//         [--sans-changement]           ne pas imposer le changement de mot de passe
//                                       à la première connexion
// --id-n : matricule (identifiant numérique unique de l'utilisateur).
//
// Les secrets se passent par variables d'environnement, jamais en argument
// (ils resteraient dans l'historique du shell et la liste des processus) :
//   ADMIN_PASSWORD   mot de passe de connexion choisi (sinon : généré et affiché)
//   ADMIN_PASS_MAIL  mot de passe de la boîte mail de l'utilisateur (facultatif)
// Le mot de passe de connexion est enregistré haché (bcrypt) et chiffré
// (AES-256-GCM, PASS_MAIL_ENCRYPTION_KEY) ; le mot de passe mail, en clair.
import 'dotenv/config';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '../prismaClient.js';
import { assertPassMailEncryptionKeyConfigured, encryptSecret } from '../services/passMailCrypto.js';

const option = (nom) => {
    const i = process.argv.indexOf(`--${nom}`);
    return i > -1 ? process.argv[i + 1] : undefined;
};

const email = option('email')?.trim().toLowerCase();
const idN = Number(option('id-n') ?? 1);
const role = option('role') ?? 'IT_ADMIN';
const sansChangement = process.argv.includes('--sans-changement');
const motDePasseChoisi = process.env.ADMIN_PASSWORD || '';
const passMail = process.env.ADMIN_PASS_MAIL || '';

const echec = (message) => {
    console.error(`❌ ${message}`);
    process.exitCode = 1;
};

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    echec('Adresse e-mail manquante ou invalide (--email).');
} else if (!Number.isInteger(idN) || idN <= 0) {
    echec('Matricule invalide (--id-n, entier positif).');
} else if (!['IT_ADMIN', 'DIRECTION'].includes(role)) {
    echec('Rôle invalide (--role IT_ADMIN ou DIRECTION).');
} else if (motDePasseChoisi && motDePasseChoisi.length < 7) {
    // Même règle que l'application (validatePassword côté frontend)
    echec('ADMIN_PASSWORD doit contenir au moins 7 caractères.');
} else {
    assertPassMailEncryptionKeyConfigured();
    try {
        const emailExistant = await prisma.userEmail.findFirst({
            where: { email: { equals: email, mode: 'insensitive' } },
        });
        const matriculeExistant = await prisma.users.findUnique({ where: { id_n: idN } });

        if (emailExistant) {
            echec(`L'adresse ${email} est déjà utilisée.`);
        } else if (matriculeExistant) {
            echec(`Le matricule ${idN} est déjà utilisé.`);
        } else {
            const motDePasse = motDePasseChoisi || crypto.randomBytes(9).toString('base64url');
            await prisma.users.create({
                data: {
                    id_n: idN,
                    role,
                    is_active: true,
                    must_change_password: !sansChangement,
                    emails: {
                        create: {
                            email,
                            password: await bcrypt.hash(motDePasse, 12),
                            password_enc: encryptSecret(motDePasse),
                            // Enregistré en clair (choix de la DSI) ; l'application le lit tel quel
                            pass_mail: passMail || null,
                            is_primary: true,
                            is_verified: true,
                        },
                    },
                },
            });
            console.log(`✅ Compte ${role} créé : ${email} (matricule ${idN})`);
            if (!motDePasseChoisi) {
                console.log(`   Mot de passe temporaire : ${motDePasse}`);
            }
            if (passMail) console.log('   Mot de passe de la boîte mail enregistré (en clair).');
            console.log(sansChangement
                ? '   Changement de mot de passe non imposé à la première connexion.'
                : '   Le mot de passe devra être changé à la première connexion.');
        }
    } finally {
        await prisma.$disconnect();
    }
}
