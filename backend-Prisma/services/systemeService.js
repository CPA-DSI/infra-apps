// Remplissage du champ « systeme » des fiches existantes, déduit du processeur
// lu dans les caractéristiques (cf. deduireSysteme) :
//   - Intel de 12e génération ou plus : Windows 11
//   - tous les autres (Intel 11e ou plus ancien, AMD, non identifié) : Windows 10
// Seules les fiches dont le champ est vide sont touchées : une saisie n'est
// jamais écrasée. Chaque remplissage est tracé dans l'historique du matériel.

import { analyserCaracteristiques, deduireSysteme } from './etatParcService.js';

export const AUTEUR_REMPLISSAGE = 'Remplissage automatique';

/**
 * simulation : true pour seulement compter, sans rien écrire.
 * Retourne { examines, remplis: { 'Windows 10': n, 'Windows 11': n } }.
 */
export const remplirSystemes = async (prisma, { simulation = false } = {}) => {
    const fiches = await prisma.materiels.findMany({
        where: { systeme: null, est_vide: false },
        select: { id_materiels: true, caracteristiques: true },
    });

    const remplis = {};
    const aEcrire = fiches.map(({ id_materiels, caracteristiques }) => {
        const systeme = deduireSysteme(analyserCaracteristiques(caracteristiques));
        remplis[systeme] = (remplis[systeme] ?? 0) + 1;
        return { id_materiels, systeme };
    });

    if (!simulation && aEcrire.length) {
        await prisma.$transaction(aEcrire.flatMap(({ id_materiels, systeme }) => [
            // systeme: null dans le where : une saisie faite entre-temps est conservée.
            prisma.materiels.updateMany({ where: { id_materiels, systeme: null }, data: { systeme } }),
            prisma.historiqueMateriel.create({
                data: {
                    id_materiels,
                    ancienne_valeur: 'Système : non renseigné',
                    nouvelle_valeur: `Système : ${systeme} (déduit du processeur)`,
                    nom_utilisateur: AUTEUR_REMPLISSAGE,
                },
            }),
        ]));
    }

    return { examines: fiches.length, remplis };
};
