// Suppression définitive d'un compte utilisateur et de ses adresses e-mail.
// Commune à la page Utilisateurs (DELETE /api/users/:id) et à la suppression
// d'une fiche « Sans poste » (DELETE /api/materiels_all/:id?compte=1).
//
// Ce qui est conservé : tickets (détachés), fiches de fermeture, commentaires,
// affectations, mouvements, interventions (leurs clés passent à NULL, le nom
// reste en clair) et documents déposés (rattachés à l'auteur de la suppression).
// Ce qui disparaît : le compte, ses adresses e-mail et son journal de
// consultation des documents.

import { UserRole } from '../constants/roles.js';

export class SuppressionCompteError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

/**
 * Raison pour laquelle le compte ne se supprime pas avec une fiche « Sans
 * poste », ou null. Les comptes à droits (admin, direction) et le sien ne se
 * suppriment que depuis la page Utilisateurs.
 */
export const raisonCompteProtege = (user, demandeur) => {
    if (user.id_n === demandeur?.id_n) {
        return 'c\'est votre propre compte';
    }
    if (user.role !== UserRole.USER) {
        return `c'est un compte ${user.role}, à supprimer depuis la page Utilisateurs`;
    }
    return null;
};

/**
 * Supprime le compte `user` ({ id_user, id_n }) dans la transaction `tx`.
 * `auteurIdN` est le matricule de celui qui supprime : ses documents déposés
 * lui sont rattachés. Renvoie les adresses supprimées et le nombre de documents
 * rattachés.
 */
export const supprimerCompte = async (tx, user, auteurIdN) => {
    const poste = await tx.materiels.findUnique({
        where: { id_n: user.id_n },
        select: { code_pc: true, est_vide: true },
    });
    if (poste) {
        throw new SuppressionCompteError(
            poste.est_vide
                ? 'Cet utilisateur a encore une fiche « Sans poste » : supprimez-la depuis la page Matériels (le compte peut être supprimé en même temps).'
                : `Cet utilisateur a encore un PC${poste.code_pc ? ` (${poste.code_pc})` : ''} : mettez-le d'abord en stock depuis la page Matériels.`,
            409
        );
    }

    await tx.ticket.updateMany({ where: { idDemandeur: user.id_n }, data: { idDemandeur: null } });
    await tx.ticket.updateMany({ where: { idAssigne: user.id_n }, data: { idAssigne: null } });

    // Les documents (factures, contrats, garanties) restent : ils passent à
    // celui qui supprime le compte.
    const documents = await tx.document.count({ where: { upload_par: user.id_n } });
    if (documents > 0) {
        if (auteurIdN == null || auteurIdN === user.id_n) {
            throw new SuppressionCompteError('Impossible de rattacher les documents de cet utilisateur.', 409);
        }
        await tx.document.updateMany({ where: { upload_par: user.id_n }, data: { upload_par: auteurIdN } });
    }
    await tx.documentAcces.deleteMany({ where: { id_utilisateur: user.id_n } });

    const emails = await tx.userEmail.findMany({
        where: { user_id: user.id_user },
        select: { email: true },
        orderBy: [{ is_primary: 'desc' }, { email: 'asc' }],
    });
    await tx.userEmail.deleteMany({ where: { user_id: user.id_user } });
    await tx.users.delete({ where: { id_user: user.id_user } });

    return { emails: emails.map((e) => e.email), documentsRattaches: documents };
};
