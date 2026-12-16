// Prévient la DSI par e-mail qu'une sauvegarde a échoué.
// Appelé par deploy/sauvegarde.sh : node scripts/alerter-sauvegarde.js "détail"
//
// La configuration SMTP est lue en base : si PostgreSQL est arrêté, l'e-mail ne
// peut pas partir. La surveillance de /api/health couvre ce cas.
import 'dotenv/config';
import '../timezone.js';

const { default: prisma } = await import('../prismaClient.js');
const { alerterDsi } = await import('../services/notificationService.js');

const detail = process.argv.slice(2).join(' ').trim();
const envoye = await alerterDsi('La sauvegarde a échoué', {
    titre: 'La sauvegarde a échoué',
    paragraphes: [
        "La sauvegarde de la base et des documents ne s'est pas terminée. La dernière sauvegarde complète reste celle d'avant.",
        'À faire : se connecter au serveur, corriger la cause, puis relancer deploy/sauvegarde.sh.',
    ],
    ...(detail && { bloc: { titre: 'Détail', texte: detail } }),
});
await prisma.$disconnect();
console.log(envoye ? "E-mail d'alerte envoyé à la DSI." : "⚠️ E-mail d'alerte non envoyé (SMTP ou base indisponible).");
process.exitCode = envoye ? 0 : 1;
