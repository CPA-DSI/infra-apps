import 'dotenv/config';
// Fuseau de l'entreprise imposé avant tout calcul de date (voir timezone.js)
import './timezone.js';
import prisma from './prismaClient.js';
import { reloadCronTasks } from './cron-worker.js';
import { demarrerVeille } from './services/veilleService.js';
import { assertPassMailEncryptionKeyConfigured } from './services/passMailCrypto.js';
import { chiffrerMotsDePasseSmtp } from './services/smtpService.js';
import { chiffrerMotsDePasseEnClair } from './services/secretsService.js';

// Échoue immédiatement au démarrage si PASS_MAIL_ENCRYPTION_KEY est absente/invalide,
// plutôt que de laisser le serveur démarrer et planter plus tard (login, gestion des
// utilisateurs/emails, création de matériel en dépendent tous).
try {
    assertPassMailEncryptionKeyConfigured();
} catch (error) {
    console.error(`❌ Configuration invalide : ${error.message}`);
    process.exit(1);
}

// Filet de sécurité : une promesse rejetée sans gestionnaire (route async non
// protégée, tâche cron…) arrêterait tout le processus Node, donc l'API pour
// tous les utilisateurs. On la journalise et le serveur continue.
// Les routes doivent tout de même passer par asyncHandler / try-catch pour
// répondre au client.
process.on('unhandledRejection', (reason) => {
    console.error('❌ Promesse rejetée non gérée :', reason);
});

// Import dynamique : les routes ne sont chargées qu'après la vérification ci-dessus.
const { default: app } = await import('./app.js');

const PORT = process.env.PORT || 4000;
// Machine locale seulement par défaut : l'API est jointe par le reverse proxy.
// Exposée en direct, un client pourrait forger X-Forwarded-For (TRUST_PROXY) et
// contourner les limites de débit.
const HOST = process.env.HOST || '127.0.0.1';

app.listen(PORT, HOST, async () => {
    try {
        await prisma.$connect();
        // Reprise des mots de passe enregistrés en clair par les anciennes versions
        await chiffrerMotsDePasseSmtp(prisma);
        await chiffrerMotsDePasseEnClair();
        // Planifier les robots d'envoi selon les configs en base
        await reloadCronTasks(prisma);
        // Alertes de stock bas et rappels d'échéance par e-mail
        demarrerVeille();
        console.log('✅ Base de données connectée.');
        console.log(`🚀 Serveur actif sur http://${HOST}:${PORT}`);
    } catch (error) {
        console.error('❌ Erreur de démarrage:', error);
        process.exit(1);
    }
});
