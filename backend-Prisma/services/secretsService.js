// services/secretsService.js
// Mots de passe que la DSI doit pouvoir relire (boîtes mail, PC). Ils sont chiffrés
// en base et ne figurent dans aucune liste : on les demande un par un, et chaque
// consultation est enregistrée dans un journal.
import prisma from '../prismaClient.js';
import { decryptSecret, encryptSecret, estChiffre } from './passMailCrypto.js';
import { nomTechnicien } from './interventionService.js';

export const TYPE_SECRET = {
    BOITE_MAIL: 'BOITE_MAIL',
    PC_LOCAL: 'PC_LOCAL',
    PC_ADMIN: 'PC_ADMIN',
};

/**
 * Déchiffre un mot de passe et enregistre sa consultation. Si l'enregistrement
 * échoue, le mot de passe n'est pas renvoyé.
 * @param {{ valeur: string, type: string, cible: string, idCible: number, idNAuteur: number }} params
 * @returns {Promise<string>} mot de passe en clair
 */
export const consulterMotDePasse = async ({ valeur, type, cible, idCible, idNAuteur }) => {
    const motDePasse = decryptSecret(valeur);
    await prisma.consultationMotDePasse.create({
        data: {
            type,
            cible: cible.slice(0, 500),
            id_cible: idCible,
            id_n_auteur: idNAuteur,
            nom_auteur: (await nomTechnicien(prisma, idNAuteur)).slice(0, 300),
        },
    });
    return motDePasse;
};

/** Dernières consultations, de la plus récente à la plus ancienne. */
export const listerConsultations = () => prisma.consultationMotDePasse.findMany({
    orderBy: { id: 'desc' },
    take: 200,
});

/**
 * Chiffre les mots de passe de boîtes mail et de PC enregistrés en clair par les
 * anciennes versions. Appelé au démarrage du serveur ; sans effet s'ils le sont déjà.
 * @returns {Promise<number>} nombre de mots de passe chiffrés
 */
export const chiffrerMotsDePasseEnClair = async () => {
    const colonnes = [
        { modele: prisma.userEmail, cle: 'id_uEmail', champ: 'pass_mail' },
        { modele: prisma.materiels, cle: 'id_materiels', champ: 'mdp_pc' },
        { modele: prisma.materiels, cle: 'id_materiels', champ: 'mdp_admin' },
    ];
    let total = 0;
    for (const { modele, cle, champ } of colonnes) {
        const lignes = await modele.findMany({
            where: { [champ]: { not: null } },
            select: { [cle]: true, [champ]: true },
        });
        for (const ligne of lignes) {
            const valeur = ligne[champ];
            if (!valeur || estChiffre(valeur)) continue;
            // Ancienne valeur dans le where : ne pas écraser une saisie faite entre-temps
            const { count } = await modele.updateMany({
                where: { [cle]: ligne[cle], [champ]: valeur },
                data: { [champ]: encryptSecret(valeur) },
            });
            total += count;
        }
    }
    if (total > 0) console.log(`🔒 ${total} mot(s) de passe de boîte mail ou de PC chiffré(s).`);
    return total;
};
