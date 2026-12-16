// backend-Prisma/constants/delaisTickets.js
//
// Délai cible de résolution d'un ticket selon sa priorité, compté depuis sa
// création. Les samedis et dimanches ne comptent pas (les jours fériés, si).
// Seul endroit à modifier pour changer un délai : l'API renvoie la date limite
// de chaque ticket, le navigateur ne fait que l'afficher.

const HEURE_MS = 60 * 60 * 1000;

/** Délai en heures ; 24 h = un jour ouvré. */
export const DELAIS_HEURES = {
    URGENTE: 4,
    HAUTE: 24,
    MOYENNE: 3 * 24,
    BASSE: 5 * 24,
};

const estWeekend = (date) => date.getDay() === 0 || date.getDay() === 6;
const lendemainMinuit = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);

/**
 * Ajoute une durée à une date en sautant les samedis et dimanches
 * (heure locale du serveur, cf. timezone.js).
 */
export const ajouterHeuresOuvrees = (debut, heures) => {
    let courant = new Date(debut);
    let reste = heures * HEURE_MS;
    for (;;) {
        const minuit = lendemainMinuit(courant);
        if (!estWeekend(courant)) {
            const disponible = minuit - courant;
            if (reste <= disponible) return new Date(courant.getTime() + reste);
            reste -= disponible;
        }
        courant = minuit;
    }
};

/** Date limite de résolution d'un ticket, ou null si sa priorité est inconnue. */
export const dateLimiteTicket = ({ dateCreation, priorite }) => {
    const heures = DELAIS_HEURES[priorite];
    if (!heures || !dateCreation) return null;
    return ajouterHeuresOuvrees(dateCreation, heures);
};
