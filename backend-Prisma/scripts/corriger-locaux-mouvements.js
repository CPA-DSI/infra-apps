// Renseigne le local des mouvements déjà importés depuis un export de l'ancien
// outil : RFC et BNI RECCI → BNI, SALLE PING → MATURA ; EXPERTS CPA, CPA, STOCK →
// local de la fiche PC du bénéficiaire, MADAFIT s'il n'en a pas (cf.
// services/importMouvements.js). Il faut le fichier Excel qui a servi à l'import.
// Seuls les locaux vides sont remplis : quantités et stock ne changent pas, et
// le script peut être relancé sans risque.
//
// Usage : npm run locaux:corriger -- "C:\chemin\import_mouvements.xlsx"              (simulation)
//         npm run locaux:corriger -- "C:\chemin\import_mouvements.xlsx" --appliquer  (écrit en base)
import 'dotenv/config';
import fs from 'fs';
import prisma from '../prismaClient.js';
import { corrigerLocauxMouvements, lireLignesExcel } from '../services/correctionLocauxMouvements.js';

const fichier = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const appliquer = process.argv.includes('--appliquer');

if (!fichier || !fs.existsSync(fichier)) {
    console.error('Indiquez le fichier Excel qui a servi à l\'import : npm run locaux:corriger -- "C:\\chemin\\fichier.xlsx" [--appliquer]');
    process.exit(1);
}

const liste = (objet) => Object.entries(objet).map(([nom, n]) => `${nom} : ${n}`).join(', ') || 'aucun';

try {
    const bilan = await corrigerLocauxMouvements(prisma, lireLignesExcel(fs.readFileSync(fichier)), { simulation: !appliquer });
    console.log(appliquer ? 'Correction appliquée :' : 'Simulation (rien n\'est écrit ; ajoutez --appliquer pour corriger) :');
    console.log(`  lignes du fichier               : ${bilan.lignes}`);
    console.log(`  lignes avec un local            : ${bilan.lignesAvecLocal}`);
    console.log(`  ${(appliquer ? 'mouvements corrigés' : 'mouvements à corriger').padEnd(31)} : ${bilan.aCorriger}`);
    console.log(`    local source renseigné        : ${liste(bilan.sources)}`);
    console.log(`    local destination renseigné   : ${liste(bilan.destinations)}`);
    console.log(`  EXPERTS CPA / CPA / STOCK       : ${bilan.selonBeneficiaire.fiche} d'après la fiche du bénéficiaire, ${bilan.selonBeneficiaire.parDefaut} en MADAFIT (bénéficiaire sans fiche)`);
    console.log(`  locaux déjà renseignés (gardés) : ${bilan.dejaRenseignes}`);
    console.log(`  locaux inconnus (non rattachés) : ${liste(bilan.locauxInconnus)}`);
    console.log(`  lignes sans mouvement en base   : ${bilan.introuvables.length}`);
    for (const ligne of bilan.introuvables.slice(0, 20)) console.log(`    - ${ligne}`);
    if (bilan.introuvables.length > 20) console.log(`    … et ${bilan.introuvables.length - 20} autres`);
} finally {
    await prisma.$disconnect();
}
