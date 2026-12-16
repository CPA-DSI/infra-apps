// services/veilleService.js
//
// Veille : vérifie régulièrement le stock et les échéances de documents, et
// prévient la DSI par e-mail. L'état « déjà prévenu » est enregistré en base :
// un redémarrage n'envoie rien en double, et un envoi raté est retenté au
// passage suivant.
import prisma from '../prismaClient.js';
import { estSousSeuil } from '../constants/seuilsAlerte.js';
import { todayDateOnly } from './dateOnly.js';
import { adressesDsi, envoyerMail, lienApplication, renvoyerAlertesEnAttente } from './notificationService.js';

const JOUR_MS = 24 * 60 * 60 * 1000;
const INTERVALLE_MS = 5 * 60 * 1000;

/** Rappels d'échéance, en jours avant la date. */
export const PALIERS_RAPPEL = [60, 30, 7];
// Les rappels d'échéance ne partent pas la nuit
const HEURE_RAPPELS = 8;

/**
 * Un seul e-mail pour tous les produits passés sous leur seuil depuis la
 * dernière vérification. Couvre toutes les voies de sortie de stock
 * (mouvement, import, correction), une fois leur transaction validée.
 * @returns {Promise<number>} nombre de produits signalés
 */
export const verifierStocks = async (maintenant = new Date()) => {
    const produits = await prisma.produits.findMany({
        where: { OR: [{ seuil_alerte: { not: null } }, { alerte_stock_le: { not: null } }] },
        select: { id_produit: true, nom_produit: true, quantite_en_stock: true, seuil_alerte: true, alerte_stock_le: true },
        orderBy: { nom_produit: 'asc' },
    });
    const bas = (p) => estSousSeuil(p.quantite_en_stock, p.seuil_alerte);

    // Réapprovisionnés : la prochaine baisse sera de nouveau signalée
    const remontes = produits.filter((p) => p.alerte_stock_le && !bas(p)).map((p) => p.id_produit);
    if (remontes.length > 0) {
        await prisma.produits.updateMany({ where: { id_produit: { in: remontes } }, data: { alerte_stock_le: null } });
    }

    const nouveaux = produits.filter((p) => !p.alerte_stock_le && bas(p));
    if (nouveaux.length === 0) return 0;

    const sujet = nouveaux.length === 1
        ? `Stock bas : ${nouveaux[0].nom_produit}`
        : `Stock bas : ${nouveaux.length} produits`;
    const envoye = await envoyerMail(await adressesDsi(), sujet, {
        titre: 'Produits à réapprovisionner',
        liste: nouveaux.map((p) => {
            const quantite = p.quantite_en_stock ?? 0;
            return `${p.nom_produit} : ${quantite <= 0 ? 'épuisé' : `${quantite} en stock`} (seuil ${p.seuil_alerte})`;
        }),
        bouton: { texte: 'Ouvrir le stock', url: lienApplication('/ProduitLocaux') },
    });
    if (!envoye) return 0;

    await prisma.produits.updateMany({
        where: { id_produit: { in: nouveaux.map((p) => p.id_produit) } },
        data: { alerte_stock_le: maintenant },
    });
    return nouveaux.length;
};

const dateFr = (date) => date.toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const dansJours = (jours) => {
    if (jours === 0) return "aujourd'hui";
    return jours === 1 ? 'demain' : `dans ${jours} jours`;
};

/**
 * Rappels à 60, 30 et 7 jours de l'échéance d'un document (garantie, contrat,
 * licence). Un document ajouté tardivement reçoit seulement le rappel du palier
 * où il se trouve ; une échéance dépassée n'en reçoit plus.
 * @returns {Promise<number>} nombre de documents signalés
 */
export const verifierEcheances = async (maintenant = new Date()) => {
    if (maintenant.getHours() < HEURE_RAPPELS) return 0;

    const aujourdhui = todayDateOnly(maintenant);
    const documents = await prisma.document.findMany({
        where: { date_echeance: { gte: aujourdhui, lte: new Date(aujourdhui.getTime() + PALIERS_RAPPEL[0] * JOUR_MS) } },
        select: { id: true, nom_fichier: true, date_echeance: true, dernier_rappel_jours: true },
        orderBy: { date_echeance: 'asc' },
    });

    const aRappeler = documents.map((doc) => {
        const jours = Math.round((doc.date_echeance - aujourdhui) / JOUR_MS);
        return { ...doc, jours, palier: Math.min(...PALIERS_RAPPEL.filter((p) => jours <= p)) };
    }).filter((doc) => doc.dernier_rappel_jours === null || doc.palier < doc.dernier_rappel_jours);
    if (aRappeler.length === 0) return 0;

    const sujet = aRappeler.length === 1
        ? `Échéance ${dansJours(aRappeler[0].jours)} : ${aRappeler[0].nom_fichier}`
        : `Échéances à venir : ${aRappeler.length} documents`;
    const envoye = await envoyerMail(await adressesDsi(), sujet, {
        titre: 'Échéances à venir',
        paragraphes: ['Ces garanties, contrats ou licences arrivent à échéance :'],
        liste: aRappeler.map((doc) => `${doc.nom_fichier} : ${dateFr(doc.date_echeance)} (${dansJours(doc.jours)})`),
        bouton: { texte: 'Ouvrir les documents', url: lienApplication('/Documents?echeances=1') },
    });
    if (!envoye) return 0;

    await prisma.$transaction(aRappeler.map((doc) => prisma.document.updateMany({
        // Échéance dans le where : changée entre-temps, son rappel reste à faire
        where: { id: doc.id, date_echeance: doc.date_echeance },
        data: { dernier_rappel_jours: doc.palier },
    })));
    return aRappeler.length;
};

const VERIFICATIONS = [
    ['alertes en attente', renvoyerAlertesEnAttente],
    ['stock', verifierStocks],
    ['échéances', verifierEcheances],
];

/** Un passage complet ; l'échec d'une vérification n'empêche pas les autres. */
export const passerVeille = async () => {
    for (const [nom, verifier] of VERIFICATIONS) {
        try {
            await verifier();
        } catch (error) {
            console.error(`❌ Veille (${nom}) :`, error);
        }
    }
};

/**
 * Lance la veille toutes les 5 minutes (appelée une fois, au démarrage du serveur).
 * @returns {() => void} arrête la veille
 */
export const demarrerVeille = () => {
    let enCours = false;
    const passage = async () => {
        if (enCours) return; // un passage lent (SMTP) ne doit pas en chevaucher un autre
        enCours = true;
        try {
            await passerVeille();
        } finally {
            enCours = false;
        }
    };
    const minuterie = setInterval(passage, INTERVALLE_MS);
    minuterie.unref();
    passage();
    return () => clearInterval(minuterie);
};
