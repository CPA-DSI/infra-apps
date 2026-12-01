// Remplit le champ « Système » des fiches matériel existantes, d'après leur
// processeur (cf. services/systemeService.js). Sans effet sur les fiches déjà
// renseignées : peut être relancé sans risque.
// Usage : npm run systeme:remplir                (écrit en base)
//         npm run systeme:remplir -- --simulation (affiche seulement le bilan)
import 'dotenv/config';
import prisma from '../prismaClient.js';
import { remplirSystemes } from '../services/systemeService.js';

const simulation = process.argv.includes('--simulation');

try {
    const bilan = await remplirSystemes(prisma, { simulation });
    console.log(simulation ? 'Simulation (rien n\'est écrit) :' : 'Remplissage terminé :');
    console.log(`  fiches sans système : ${bilan.examines}`);
    for (const [systeme, n] of Object.entries(bilan.remplis)) {
        console.log(`  -> ${systeme} : ${n}`);
    }
} finally {
    await prisma.$disconnect();
}
