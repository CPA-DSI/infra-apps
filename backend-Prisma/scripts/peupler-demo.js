// Remplit une base vide avec des données fictives de démonstration : locaux,
// marques, utilisateurs et leurs PC, écrans, stock, tickets (avec fermetures,
// commentaires et interventions de clôture) et interventions sur douze mois.
//
// Usage : npm run demo:peupler
//
// Le script refuse de tourner si la base contient déjà des matériels, des
// tickets ou des interventions : il ne mélange jamais démo et vraies données.
// Le compte administrateur existant (premier IT_ADMIN) est gardé ; il reçoit une
// fiche matériel dans l'équipe « Informatique DSI » s'il n'en a pas.
//
// Tous les comptes de démo ont des adresses en @demo.local et le même mot de
// passe de connexion : DEMO_PASSWORD (sinon « Demo*2026 »).
// Les données sont tirées d'un générateur pseudo-aléatoire à graine fixe : deux
// exécutions sur une base vide donnent le même résultat (à la date du jour près).
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma from '../prismaClient.js';
import { assertPassMailEncryptionKeyConfigured, encryptSecret } from '../services/passMailCrypto.js';
import {
    creerInterventionDepuisFermeture, creerCommentaireFermeture, nomTechnicien,
} from '../services/interventionService.js';
import { lireTypeTicket } from '../services/ticketTypes.js';

const MOT_DE_PASSE = process.env.DEMO_PASSWORD || 'Demo*2026';
const EQUIPE_DSI = 'Informatique DSI';

// ─── Hasard reproductible ────────────────────────────────────────────────
let graine = 20261214;
const aleatoire = () => {
    graine = (graine + 0x6D2B79F5) | 0;
    let t = graine;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const entre = (min, max) => min + Math.floor(aleatoire() * (max - min + 1));
const choisir = (liste) => liste[Math.floor(aleatoire() * liste.length)];
const pondere = (couples) => {
    const total = couples.reduce((s, [, p]) => s + p, 0);
    let r = aleatoire() * total;
    for (const [valeur, p] of couples) {
        if ((r -= p) < 0) return valeur;
    }
    return couples[couples.length - 1][0];
};

// ─── Dates ───────────────────────────────────────────────────────────────
const MAINTENANT = new Date();
// Jour ouvré à `jours` jours dans le passé, entre 8 h et 18 h
const ilYA = (jours) => {
    const d = new Date(MAINTENANT);
    d.setDate(d.getDate() - jours);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    d.setHours(entre(8, 17), choisir([0, 10, 15, 20, 30, 40, 45, 50]), 0, 0);
    return d > MAINTENANT ? new Date(MAINTENANT.getTime() - 3600_000) : d;
};
const plusMinutes = (date, minutes) => new Date(date.getTime() + minutes * 60_000);
const dateSeule = (annee, mois, jour) => new Date(Date.UTC(annee, mois - 1, jour));

// ─── Référentiels ────────────────────────────────────────────────────────
const LOCAUX = [
    { nom_local: 'Open space BNI1', description: 'Rez-de-chaussée, comptabilité et audit' },
    { nom_local: 'Open space BNI2', description: '1er étage, social et juridique' },
    { nom_local: 'Bureaux BNI3', description: '2e étage, direction' },
    { nom_local: 'Salle serveur', description: 'Baie, NAS et onduleur' },
    { nom_local: 'Salle de réunion', description: 'Vidéoprojecteur et visioconférence' },
    { nom_local: 'Accueil', description: 'Standard et accueil des clients' },
];

const MARQUES = [
    { nom_marque: 'DELL', url: 'https://www.dell.com/support' },
    { nom_marque: 'HP', url: 'https://support.hp.com' },
    { nom_marque: 'LENOVO', url: 'https://pcsupport.lenovo.com' },
];

// Équipes : salle (localisation), local et effectif
const EQUIPES = [
    { equipe: 'Comptabilité', salle: 'BNI1', local: 'Open space BNI1', effectif: 12 },
    { equipe: 'Audit', salle: 'BNI1', local: 'Open space BNI1', effectif: 8 },
    { equipe: 'Social / Paie', salle: 'BNI2', local: 'Open space BNI2', effectif: 8 },
    { equipe: 'Juridique', salle: 'BNI2', local: 'Open space BNI2', effectif: 6 },
    { equipe: 'Direction', salle: 'BNI3', local: 'Bureaux BNI3', effectif: 3 },
    { equipe: 'Accueil', salle: 'BNI1', local: 'Accueil', effectif: 2 },
];

const PRENOMS = [
    'Camille', 'Julien', 'Sarah', 'Thomas', 'Léa', 'Nicolas', 'Manon', 'Antoine', 'Inès', 'Hugo',
    'Chloé', 'Maxime', 'Emma', 'Lucas', 'Clara', 'Mehdi', 'Julie', 'Alexandre', 'Yasmine', 'Romain',
    'Laura', 'Kevin', 'Pauline', 'Sofiane', 'Marine', 'Paul', 'Amandine', 'Karim', 'Élodie', 'Bastien',
    'Nadia', 'Quentin', 'Charlotte', 'Florian', 'Aïcha', 'Vincent', 'Margaux', 'Adrien', 'Lina', 'Damien',
];
const NOMS = [
    'Martin', 'Bernard', 'Dubois', 'Durand', 'Lefèvre', 'Moreau', 'Laurent', 'Simon', 'Michel', 'Garcia',
    'David', 'Bertrand', 'Roux', 'Vincent', 'Fournier', 'Morel', 'Girard', 'André', 'Mercier', 'Dupont',
    'Lambert', 'Bonnet', 'François', 'Martinez', 'Legrand', 'Garnier', 'Faure', 'Rousseau', 'Blanc', 'Guerin',
    'Muller', 'Henry', 'Roussel', 'Nicolas', 'Perrin', 'Morin', 'Mathieu', 'Clement', 'Gauthier', 'Chevalier',
];

// Configurations de PC, de la plus ancienne à la plus récente. Le texte suit le
// format lu par l'état du parc (processeur, génération, RAM, disques).
const CONFIGS_PC = [
    { annee: 2016, poids: 2, texte: (m) => `${m} / i5-4300U (4e gén) / 4Go RAM / 500Go HDD` },
    { annee: 2017, poids: 3, texte: (m) => `${m} / i5-6300U (6e gén) / 8Go RAM / 256Go SSD` },
    { annee: 2018, poids: 4, texte: (m) => `${m} / i5-7200U (7e gén) / 8Go RAM / 128Go SSD + 500Go HDD` },
    { annee: 2019, poids: 6, texte: (m) => `${m} / i5-8365U (8e gén) / 8Go RAM / 256Go SSD` },
    { annee: 2020, poids: 7, texte: (m) => `${m} / i5-10210U (10e gén) / 8Go RAM / 256Go SSD` },
    { annee: 2021, poids: 8, texte: (m) => `${m} / i5-1145G7 (11e gén) / 16Go RAM / 512Go SSD` },
    { annee: 2022, poids: 6, texte: (m) => `${m} / AMD Ryzen 5 5500U / 16Go RAM / 512Go SSD` },
    { annee: 2023, poids: 6, texte: (m) => `${m} / i5-1245U (12e gén) / 16Go RAM / 512Go SSD` },
    { annee: 2024, poids: 5, texte: (m) => `${m} / i7-1355U (13e gén) / 16Go RAM / 512Go SSD` },
    { annee: 2025, poids: 3, texte: (m) => `${m} / Core Ultra 5 125U / 16Go RAM / 1To SSD` },
];
const MODELES_PC = {
    DELL: ['Latitude 5420', 'Latitude 5440', 'OptiPlex 7090'],
    HP: ['EliteBook 840 G8', 'ProBook 450 G9', 'ProDesk 400 G7'],
    LENOVO: ['ThinkPad T14', 'ThinkPad L14', 'ThinkCentre M70q'],
};
const MODELES_ECRAN = ['Dell P2422H 24"', 'HP E24 G5 24"', 'Lenovo ThinkVision T24i', 'Samsung S24R350 24"', 'Dell P2723D 27"'];

const ETATS_PC = [['Très Bon', 4], ['Bon', 8], ['Moyen', 3], ['Mauvais', 1], ['HS', 0.3]];

// ─── Tickets : demandes et solutions par type / sous-type ────────────────
const MODELES_TICKETS = [
    ['DEPANNAGE', 'MATERIEL_POSTE', 'Le PC ne démarre plus depuis ce matin.', 'Barrette mémoire réinsérée, le PC démarre normalement.'],
    ['DEPANNAGE', 'MATERIEL_POSTE', "L'écran clignote et s'éteint par moments.", 'Câble DisplayPort remplacé.'],
    ['DEPANNAGE', 'MATERIEL_POSTE', 'Plusieurs touches du clavier ne répondent plus.', 'Clavier remplacé par un neuf du stock.'],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', "Bourrage papier sur l'imprimante de l'open space.", "Bourrage retiré, rouleau d'entraînement nettoyé."],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', 'Le scan vers mail ne fonctionne plus sur le copieur.', 'Mot de passe SMTP du copieur mis à jour.'],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', "Mes impressions restent bloquées dans la file d'attente.", "Spouleur d'impression redémarré, pilote réinstallé."],
    ['DEPANNAGE', 'RESEAU_CONNEXION', "Plus d'accès internet sur mon poste.", 'Câble réseau défectueux remplacé.'],
    ['DEPANNAGE', 'RESEAU_CONNEXION', 'Le VPN refuse la connexion en télétravail.', 'Certificat VPN renouvelé sur le poste.'],
    ['DEPANNAGE', 'RESEAU_CONNEXION', 'Le Wi-Fi décroche toutes les dix minutes en salle de réunion.', 'Borne Wi-Fi redémarrée et canal changé.'],
    ['DEPANNAGE', 'SYSTEME', 'Windows est très lent au démarrage.', 'Programmes au démarrage désactivés, disque nettoyé.'],
    ['DEPANNAGE', 'SYSTEME', 'Écran bleu à répétition depuis la dernière mise à jour.', 'Pilote graphique mis à jour.'],
    ['DEPANNAGE', 'SYSTEME', 'Les mises à jour Windows tournent en boucle.', 'Cache Windows Update vidé, mises à jour installées.'],
    ['DEPANNAGE', 'BUREAUTIQUE', "Excel se ferme tout seul à l'ouverture d'un classeur.", 'Réparation en ligne de la suite Office.'],
    ['DEPANNAGE', 'BUREAUTIQUE', "Impossible d'ouvrir les fichiers PDF joints aux mails.", 'Lecteur PDF réinstallé et associé aux fichiers PDF.'],
    ['DEPANNAGE', 'MESSAGERIE', "Outlook ne reçoit plus de mails depuis hier.", 'Profil Outlook recréé.'],
    ['DEPANNAGE', 'MESSAGERIE', 'Ma boîte mail est pleine, je ne peux plus envoyer.', 'Archivage automatique mis en place, 4 Go libérés.'],
    ['DEPANNAGE', 'COMPTE_ACCES', "J'ai oublié mon mot de passe Windows.", 'Mot de passe réinitialisé, changement imposé à la connexion.'],
    ['DEPANNAGE', 'COMPTE_ACCES', 'Je n\'ai pas accès au dossier partagé de mon équipe.', 'Utilisateur ajouté au groupe de droits du dossier.'],
    ['DEPANNAGE', 'COMPTE_ACCES', 'Mon compte est verrouillé après plusieurs essais.', 'Compte déverrouillé.'],
    ['DEPANNAGE', 'SERVEUR_PARTAGE', 'Le lecteur réseau S: est inaccessible.', 'Lecteur reconnecté, script de connexion corrigé.'],
    ['DEPANNAGE', 'SERVEUR_PARTAGE', 'La sauvegarde du NAS est signalée en échec.', "Espace libéré sur le NAS, sauvegarde relancée avec succès."],
    ['INSTALLATION', 'LOGICIEL', "Merci d'installer Adobe Acrobat Pro sur mon poste.", 'Acrobat Pro installé et licence activée.'],
    ['INSTALLATION', 'LOGICIEL', 'Besoin du logiciel de paie sur mon nouveau poste.', 'Logiciel de paie installé et connecté à la base.'],
    ['INSTALLATION', 'LOGICIEL', "Installer 7-Zip pour ouvrir les archives d'un client.", '7-Zip installé.'],
    ['INSTALLATION', 'LOGICIEL', 'Installer le client Teams sur mon poste.', 'Teams installé et compte configuré.'],
    ['AUTRE', null, "Demande d'un câble HDMI pour la salle de réunion.", 'Câble HDMI fourni depuis le stock.'],
    ['AUTRE', null, "Question sur l'achat d'un second écran.", 'Demande validée par la direction, écran commandé.'],
];

const COMMENTAIRES_SUIVI = [
    'Pris en charge, je passe dans la matinée.',
    'Pouvez-vous me dire à quelle heure vous êtes disponible ?',
    'Le problème est revenu ce matin.',
    'Merci, je reste joignable sur mon poste.',
    'Pièce commandée, livraison prévue sous 48 h.',
];

// ─── Interventions manuelles ─────────────────────────────────────────────
// [type, sous_type, description, solution, portée]
const MODELES_INTERVENTIONS = [
    ['DEPANNAGE', 'MATERIEL_POSTE', 'Ventilateur bruyant sur le portable', 'Ventilateur dépoussiéré', 'POSTE'],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', 'Copieur en erreur papier', 'Capteur nettoyé', 'POSTE'],
    ['DEPANNAGE', 'RESEAU_CONNEXION', 'Prise réseau murale sans lien', 'Brassage refait dans la baie', 'POSTE'],
    ['DEPANNAGE', 'SYSTEME', 'Profil Windows corrompu', 'Profil recréé, données restaurées', 'POSTE'],
    ['DEPANNAGE', 'MESSAGERIE', 'Synchronisation du calendrier bloquée', 'Cache Outlook reconstruit', 'POSTE'],
    ['INSTALLATION', 'NOUVEAU_POSTE', "Préparation d'un poste pour un nouvel arrivant", 'Poste masterisé, comptes créés', 'POSTE'],
    ['INSTALLATION', 'LOGICIEL', 'Installation du logiciel métier', 'Installé et testé avec l\'utilisateur', 'POSTE'],
    ['INSTALLATION', 'PERIPHERIQUE', "Installation d'un second écran", 'Écran installé et paramétré', 'POSTE'],
    ['INSTALLATION', 'MISE_A_JOUR', 'Mise à jour du logiciel comptable', 'Nouvelle version déployée', 'EQUIPE'],
    ['INSTALLATION', 'SECURITE', "Déploiement de l'antivirus", 'Antivirus à jour sur les postes', 'GLOBALE'],
    ['INSTALLATION', 'SALLE_REUNION', 'Installation du système de visioconférence', 'Caméra et micro opérationnels', 'POSTE'],
    ['PREVENTIF', null, 'Mises à jour Windows du mois', 'Postes à jour et redémarrés', 'LOCALISATION'],
    ['PREVENTIF', null, 'Dépoussiérage et contrôle des postes', 'Contrôle effectué, RAS', 'LOCALISATION'],
    ['PREVENTIF', null, 'Test de restauration des sauvegardes', 'Restauration test réussie', 'GLOBALE'],
    ['DEMENAGEMENT', null, "Déplacement d'un poste vers un autre bureau", 'Poste réinstallé et testé', 'POSTE'],
    ['PRESTATAIRE', null, 'Passage du technicien du copieur', 'Kit de maintenance remplacé', 'POSTE'],
    ['ASSISTANCE', 'AIDE_BUREAUTIQUE', 'Aide sur un publipostage Word', 'Publipostage réalisé avec l\'utilisateur', 'POSTE'],
    ['ASSISTANCE', 'AIDE_MESSAGERIE_AGENDA', "Partage d'un calendrier avec l'équipe", 'Calendrier partagé', 'POSTE'],
    ['ASSISTANCE', 'COLLABORATION_VISIO', "Prise en main du partage d'écran dans Teams", 'Démonstration faite', 'POSTE'],
    ['ASSISTANCE', 'FICHIERS_PARTAGES', "Restauration d'une version précédente d'un fichier", 'Version de la veille restaurée', 'POSTE'],
    ['ASSISTANCE', 'ACCUEIL_FORMATION', "Accueil d'un nouvel arrivant", 'Présentation des outils et des règles', 'POSTE'],
    ['ASSISTANCE', 'SENSIBILISATION_SECURITE', "Mail d'hameçonnage signalé", "Mail supprimé, utilisateur sensibilisé", 'POSTE'],
    ['AUTRE', null, 'Inventaire du matériel de la salle de réunion', 'Inventaire à jour', 'POSTE'],
];

// ─── Stock ───────────────────────────────────────────────────────────────
const PRODUITS = [
    ['Toner HP 59A', 6, 2], ['Toner Brother TN-2420', 5, 2], ['Souris USB', 15, 5], ['Clavier USB', 10, 3],
    ['Câble HDMI 2 m', 12, 4], ['Câble réseau RJ45 3 m', 25, 10], ['Casque USB', 6, 3],
    ['Adaptateur USB-C vers HDMI', 4, 2], ['Chargeur portable 65 W', 3, 2], ['Clé USB 32 Go', 8, 3],
];

// ─────────────────────────────────────────────────────────────────────────

const verifierBaseVide = async () => {
    const [materiels, tickets, interventions] = await Promise.all([
        prisma.materiels.count(), prisma.ticket.count(), prisma.intervention.count(),
    ]);
    if (materiels || tickets || interventions) {
        throw new Error(
            `La base n'est pas vide (${materiels} matériels, ${tickets} tickets, ${interventions} interventions). `
            + 'Le script de démo ne tourne que sur une base vide.'
        );
    }
};

const peupler = async (tx) => {

    const admin = await tx.users.findFirst({ where: { role: 'IT_ADMIN' }, orderBy: { id_n: 'asc' } });
    if (!admin) throw new Error("Aucun compte IT_ADMIN : créez-le d'abord avec npm run admin:creer.");

    const hash = await bcrypt.hash(MOT_DE_PASSE, 12);
    const motDePasseChiffre = encryptSecret(MOT_DE_PASSE);

    // Référentiels
    const locaux = {};
    for (const l of LOCAUX) locaux[l.nom_local] = await tx.locaux.create({ data: l });
    const marques = {};
    for (const m of MARQUES) marques[m.nom_marque] = await tx.marques.create({ data: m });

    // Personnes : l'admin, deux techniciens, puis les équipes
    const personnes = [{ id_n: admin.id_n, nom: 'Administrateur DSI', equipe: EQUIPE_DSI, salle: 'BNI3', local: 'Salle serveur', existant: true }];
    const nomsPris = new Set();
    const nouveauNom = () => {
        for (;;) {
            const nom = `${choisir(PRENOMS)} ${choisir(NOMS)}`;
            if (!nomsPris.has(nom)) { nomsPris.add(nom); return nom; }
        }
    };
    let prochainIdN = Math.max(admin.id_n, 1) + 1;
    for (let i = 0; i < 2; i++) {
        personnes.push({ id_n: prochainIdN++, nom: nouveauNom(), equipe: EQUIPE_DSI, salle: 'BNI3', local: 'Salle serveur', role: 'IT_ADMIN' });
    }
    prochainIdN = Math.max(prochainIdN, 10);
    for (const e of EQUIPES) {
        for (let i = 0; i < e.effectif; i++) {
            personnes.push({
                id_n: prochainIdN++, nom: nouveauNom(), equipe: e.equipe, salle: e.salle, local: e.local,
                role: e.equipe === 'Direction' && i === 0 ? 'DIRECTION' : 'USER',
            });
        }
    }

    const normaliser = (texte) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, '.');
    for (const p of personnes.filter(p => !p.existant)) {
        await tx.users.create({
            data: {
                id_n: p.id_n, role: p.role, is_active: true, must_change_password: false,
                emails: {
                    create: {
                        email: `${normaliser(p.nom)}@demo.local`,
                        password: hash, password_enc: motDePasseChiffre,
                        is_primary: true, is_verified: true,
                    },
                },
            },
        });
    }

    // PC et écrans
    const auteurAffectation = { affecte_par: admin.id_n, nom_affecte_par: `${admin.id_n} - Administrateur DSI` };
    let numPC = 0;
    let numEcran = 0;
    const nouveauPC = (annee) => {
        const marque = choisir(Object.keys(MODELES_PC));
        const modele = choisir(MODELES_PC[marque]);
        const config = CONFIGS_PC.find(c => c.annee === annee) || pondere(CONFIGS_PC.map(c => [c, c.poids]));
        const etat = pondere(ETATS_PC);
        const portable = !/OptiPlex|ProDesk|ThinkCentre/.test(modele);
        return {
            marque,
            caracteristiques: config.texte(`${marque} ${modele}`),
            date_pc: dateSeule(config.annee, entre(1, 12), entre(1, 28)),
            code_pc: `PC-${String(++numPC).padStart(3, '0')}`,
            etat_pc: etat,
            etat_batterie: portable ? pondere([['6h', 4], ['4h', 4], ['2h', 2], ['HS', 0.5]]) : null,
            // Système renseigné pour la plupart, déduit du processeur pour les autres
            systeme: config.annee >= 2019 ? pondere([['Windows 11', 6], ['Windows 10', 2], [null, 2]]) : pondere([['Windows 10', 6], [null, 4]]),
            hdmi: aleatoire() < 0.9, clavier: true, lan: aleatoire() < 0.85, usb: true,
        };
    };

    const materiels = [];
    for (const p of personnes) {
        const config = pondere(CONFIGS_PC.map(c => [c, c.poids]));
        const pc = nouveauPC(config.annee);
        const materiel = await tx.materiels.create({
            data: {
                utilisateur: p.nom, id_n: p.id_n, equipe: p.equipe, salle: p.salle,
                id_local: locaux[p.local].id_local, id_marque: marques[pc.marque].id_marque,
                caracteristiques: pc.caracteristiques, date_pc: pc.date_pc, code_pc: pc.code_pc,
                etat_pc: pc.etat_pc, etat_batterie: pc.etat_batterie, systeme: pc.systeme,
                hdmi: pc.hdmi, clavier: pc.clavier, lan: pc.lan, usb: pc.usb,
            },
        });
        await tx.affectationMateriel.create({
            data: {
                type_affectation: 'PC', id_materiels: materiel.id_materiels, id_n: p.id_n, nom_utilisateur: p.nom,
                date_debut: pc.date_pc, motif: 'Création', ...auteurAffectation,
            },
        });
        // Écran pour la plupart des postes
        if (aleatoire() < 0.85) {
            const ecran = await tx.ecran.create({
                data: {
                    code_ecran: `ECR-${String(++numEcran).padStart(3, '0')}`, modele: choisir(MODELES_ECRAN),
                    date_ecran: dateSeule(entre(2018, 2025), entre(1, 12), entre(1, 28)),
                    statut: 'AFFECTE', id_materiels: materiel.id_materiels,
                },
            });
            await tx.materiels.update({
                where: { id_materiels: materiel.id_materiels },
                data: { ecran: ecran.modele, code_ecran: ecran.code_ecran, date_ecran: ecran.date_ecran },
            });
            await tx.affectationMateriel.create({
                data: {
                    type_affectation: 'ECRAN', id_ecran: ecran.id_ecran, id_materiels: materiel.id_materiels,
                    id_n: p.id_n, nom_utilisateur: p.nom, date_debut: ecran.date_ecran, motif: 'Création', ...auteurAffectation,
                },
            });
        }
        materiels.push({ ...materiel, personne: p });
    }

    // PC et écrans en stock
    for (let i = 0; i < 4; i++) {
        const pc = nouveauPC(choisir([2017, 2019, 2020, 2021]));
        const materiel = await tx.materiels.create({
            data: {
                utilisateur: 'Stock', id_n: null, equipe: 'Stock', salle: 'BNI3', est_actif: false,
                id_local: locaux['Salle serveur'].id_local, id_marque: marques[pc.marque].id_marque,
                caracteristiques: pc.caracteristiques, date_pc: pc.date_pc, code_pc: pc.code_pc,
                etat_pc: choisir(['Bon', 'Moyen', 'Très Bon']), etat_batterie: pc.etat_batterie, systeme: pc.systeme,
                hdmi: pc.hdmi, clavier: pc.clavier, lan: pc.lan, usb: pc.usb,
            },
        });
        await tx.affectationMateriel.create({
            data: {
                type_affectation: 'PC', id_materiels: materiel.id_materiels, id_n: null, nom_utilisateur: 'Stock',
                date_debut: pc.date_pc, motif: 'Création', ...auteurAffectation,
            },
        });
    }
    for (const statut of ['EN_STOCK', 'EN_STOCK', 'EN_STOCK', 'EN_REPARATION']) {
        const ecran = await tx.ecran.create({
            data: {
                code_ecran: `ECR-${String(++numEcran).padStart(3, '0')}`, modele: choisir(MODELES_ECRAN),
                date_ecran: dateSeule(entre(2019, 2024), entre(1, 12), entre(1, 28)), statut,
                commentaire: statut === 'EN_REPARATION' ? 'Dalle rayée, retour fournisseur' : null,
            },
        });
        await tx.affectationMateriel.create({
            data: {
                type_affectation: 'ECRAN', id_ecran: ecran.id_ecran, id_n: null, nom_utilisateur: 'Stock',
                date_debut: ecran.date_ecran, motif: 'Création', ...auteurAffectation,
            },
        });
    }

    const techniciens = personnes.filter(p => p.equipe === EQUIPE_DSI).map(p => p.id_n);
    const postesUtilisateurs = materiels.filter(m => m.personne.equipe !== EQUIPE_DSI);

    // Tickets sur six mois, numérotés dans l'ordre chronologique
    const NB_TICKETS = 45;
    const datesTickets = Array.from({ length: NB_TICKETS }, () => ilYA(entre(0, 180))).sort((a, b) => a - b);
    const compteurs = {};
    let nbFermes = 0;
    for (const dateCreation of datesTickets) {
        const [type, sousType, description, solution] = choisir(MODELES_TICKETS);
        const { titre } = lireTypeTicket(type, sousType);
        const poste = choisir(postesUtilisateurs);
        const annee = dateCreation.getFullYear();
        compteurs[annee] = (compteurs[annee] || 0) + 1;
        const age = (MAINTENANT - dateCreation) / 86_400_000;
        // Les vieux tickets sont presque tous fermés, les récents plutôt ouverts
        const statut = age > 20
            ? pondere([['RESOLU', 8], ['FERME', 3], ['EN_COURS', 0.5]])
            : pondere([['NOUVEAU', 3], ['EN_COURS', 3], ['RESOLU', 3]]);
        const technicien = statut === 'NOUVEAU' && aleatoire() < 0.5 ? null : choisir(techniciens);
        const nomTech = technicien ? personnes.find(p => p.id_n === technicien).nom : '';

        const ticket = await tx.ticket.create({
            data: {
                numeroTicket: `TICK-${annee}-${String(compteurs[annee]).padStart(6, '0')}`,
                titre, type, sous_type: sousType, description,
                statut: ['RESOLU', 'FERME'].includes(statut) ? 'NOUVEAU' : statut,
                priorite: pondere([['BASSE', 2], ['MOYENNE', 5], ['HAUTE', 2], ['URGENTE', 0.7]]),
                dateCreation,
                idMateriels: poste.id_materiels, idDemandeur: poste.personne.id_n,
                nomDemandeur: ` Matricule N° ${poste.personne.id_n} : ${poste.personne.nom} (${poste.personne.local})`,
                idAssigne: technicien, nomAssigne: technicien ? `N° ${technicien} : ${nomTech}` : '',
            },
        });

        if (statut !== 'NOUVEAU' && aleatoire() < 0.6) {
            await tx.historiqueCommentaire.create({
                data: {
                    contenu: choisir(COMMENTAIRES_SUIVI), idTicket: ticket.idTicket,
                    datePubli: plusMinutes(dateCreation, entre(20, 240)),
                    idAuteur: technicien ?? poste.personne.id_n, nomAuteur: technicien ? nomTech : poste.personne.nom,
                },
            });
        }

        if (['RESOLU', 'FERME'].includes(statut)) {
            const duree = choisir([10, 15, 20, 30, 45, 60, 90, 120]);
            const dateFermeture = plusMinutes(dateCreation, entre(30, 60 * 24 * 3));
            {
                const fermeture = await tx.ticketFermeture.create({
                    data: {
                        ticketId: ticket.idTicket, solution, dateFermeture, dureeResolution: duree,
                        fermePar: technicien, nomFermePar: await nomTechnicien(tx, technicien),
                    },
                });
                await creerInterventionDepuisFermeture(tx, { ticket, fermeture, utilisateurBloque: aleatoire() < 0.2 });
                await creerCommentaireFermeture(tx, { idTicket: ticket.idTicket, solution, auteur: technicien });
                await tx.historiqueCommentaire.updateMany({
                    where: { idTicket: ticket.idTicket, contenu: { startsWith: '🔒' } },
                    data: { datePubli: dateFermeture },
                });
                await tx.ticket.update({ where: { idTicket: ticket.idTicket }, data: { statut } });
            }
            nbFermes++;
        }
    }
    for (const [annee, dernier] of Object.entries(compteurs)) {
        await tx.ticketCounter.create({ data: { annee: Number(annee), dernierNumero: dernier } });
    }

    // Interventions manuelles sur douze mois
    const NB_INTERVENTIONS = 110;
    const parSalle = (salle) => materiels.filter(m => m.salle === salle);
    const parEquipe = (equipe) => materiels.filter(m => m.equipe === equipe);
    for (let i = 0; i < NB_INTERVENTIONS; i++) {
        const [type, sousType, description, solution, portee] = choisir(MODELES_INTERVENTIONS);
        const technicien = choisir(techniciens);
        const date = ilYA(entre(0, 365));
        const base = {
            date_intervention: date, type, sous_type: sousType, portee, description, solution,
            duree_minutes: portee === 'POSTE' ? choisir([10, 15, 20, 30, 45, 60, 90]) : choisir([60, 120, 180, 240]),
            source: 'MANUELLE', id_technicien: technicien,
            nom_technicien: `${technicien} - ${personnes.find(p => p.id_n === technicien).nom}`,
        };
        let postes = [];
        if (portee === 'POSTE') {
            const poste = choisir(postesUtilisateurs);
            Object.assign(base, {
                id_materiels: poste.id_materiels, id_n_beneficiaire: poste.personne.id_n, id_local: poste.id_local,
                utilisateur_bloque: type === 'DEPANNAGE' && aleatoire() < 0.3,
            });
        } else if (portee === 'LOCALISATION') {
            base.localisation = choisir(['BNI1', 'BNI2', 'BNI3']);
            postes = parSalle(base.localisation);
        } else if (portee === 'EQUIPE') {
            base.equipe = choisir(['Comptabilité', 'Audit', 'Social / Paie']);
            postes = parEquipe(base.equipe);
        } else {
            postes = materiels;
        }
        await tx.intervention.create({
            data: {
                ...base,
                ...(postes.length ? { postes: { create: postes.map(m => ({ id_materiels: m.id_materiels })) } } : {}),
            },
        });
    }

    // Stock : création des produits, arrivages et sorties vers les utilisateurs
    const nomSaisie = `${admin.id_n} - Administrateur DSI`;
    let nbMouvements = 0;
    for (const [nom, quantiteInitiale, seuil] of PRODUITS) {
        const dateCreation = ilYA(entre(300, 360));
        let stock = quantiteInitiale;
        const produit = await tx.produits.create({
            data: { nom_produit: nom, quantite_en_stock: stock, seuil_alerte: seuil, last_date: dateCreation },
        });
        await tx.mouvement.create({
            data: {
                id_produit: produit.id_produit, date_mouvement: dateCreation, type_mouvement: 'ENTREE', quantite: quantiteInitiale,
                id_local_destination: locaux['Salle serveur'].id_local, motif: 'Stock initial',
                nom_utilisateur: nomSaisie, saisi_par: admin.id_n, nom_saisi_par: nomSaisie,
            },
        });
        nbMouvements++;
        // Événements datés : arrivages et sorties, dans l'ordre
        const evenements = Array.from({ length: entre(4, 9) }, () => ({ date: ilYA(entre(0, 290)), sortie: aleatoire() < 0.7 }))
            .sort((a, b) => a.date - b.date);
        for (const ev of evenements) {
            if (ev.sortie && stock > 0) {
                const quantite = Math.min(stock, entre(1, 2));
                const poste = choisir(postesUtilisateurs);
                stock -= quantite;
                await tx.mouvement.create({
                    data: {
                        id_produit: produit.id_produit, date_mouvement: ev.date, type_mouvement: 'SORTIE', quantite,
                        id_local_source: locaux['Salle serveur'].id_local, id_local_destination: poste.id_local,
                        id_materiels: poste.personne.id_n, motif: 'Remise à un utilisateur',
                        nom_utilisateur: poste.personne.nom, saisi_par: admin.id_n, nom_saisi_par: nomSaisie,
                    },
                });
            } else if (!ev.sortie) {
                const quantite = entre(3, 8);
                await tx.historiqueArrive.create({
                    data: {
                        id_produit: produit.id_produit, quantite_arrivee: quantite, date_arrivee: ev.date,
                        ancienne_quantite_stock: stock, remarque: 'Commande fournisseur',
                    },
                });
                await tx.mouvement.create({
                    data: {
                        id_produit: produit.id_produit, date_mouvement: ev.date, type_mouvement: 'ENTREE_QUANTITE', quantite,
                        id_local_destination: locaux['Salle serveur'].id_local, motif: 'Commande fournisseur',
                        nom_utilisateur: nomSaisie, saisi_par: admin.id_n, nom_saisi_par: nomSaisie,
                    },
                });
                stock += quantite;
            } else {
                continue;
            }
            nbMouvements++;
        }
        await tx.produits.update({
            where: { id_produit: produit.id_produit },
            data: { quantite_en_stock: stock, last_date: evenements.at(-1)?.date ?? dateCreation },
        });
    }

    // Bilan affiché après la validation de la transaction
    return () => {
        console.log('✅ Base peuplée avec des données de démonstration :');
        console.log(`   ${LOCAUX.length} locaux, ${MARQUES.length} marques`);
        console.log(`   ${personnes.length - 1} comptes créés (+ l'admin existant), ${materiels.length + 4} PC dont 4 en stock, ${numEcran} écrans`);
        console.log(`   ${NB_TICKETS} tickets dont ${nbFermes} fermés (avec leur intervention de clôture)`);
        console.log(`   ${NB_INTERVENTIONS} interventions manuelles`);
        console.log(`   ${PRODUITS.length} produits, ${nbMouvements} mouvements de stock`);
        console.log(`   Mot de passe des comptes @demo.local : ${process.env.DEMO_PASSWORD ? '(DEMO_PASSWORD)' : MOT_DE_PASSE}`);
    };
};

// Tout ou rien : une erreur en cours de route ne laisse pas une base à moitié remplie.
const main = async () => {
    assertPassMailEncryptionKeyConfigured();
    await verifierBaseVide();
    const afficherBilan = await prisma.$transaction(peupler, { timeout: 600_000, maxWait: 10_000 });
    afficherBilan();
};

main()
    .catch((error) => {
        console.error(`❌ ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
