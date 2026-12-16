// Remplit les tables restées vides d'une base qui a déjà son parc : tickets
// (fermetures, commentaires, interventions de clôture), interventions manuelles
// et documents. Les postes et les utilisateurs existants ne sont pas modifiés.
//
// Usage : npm run demo:completer   remplit les tables vides
//         npm run demo:retirer     retire ces lignes, et elles seules
//
// Tout ce qui est créé commence par « [Démo] ». Une table qui contient déjà des
// lignes n'est pas touchée. Aucun e-mail : rien ne passe par l'API.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import prisma from '../prismaClient.js';
import { creerCommentaireFermeture, creerInterventionDepuisFermeture, nomTechnicien } from '../services/interventionService.js';
import { UPLOADS_DIR } from '../services/documentService.js';
import { todayDateOnly } from '../services/dateOnly.js';
import { lireTypeTicket } from '../services/ticketTypes.js';
import { COMMENTAIRES_SUIVI, MODELES_INTERVENTIONS, MODELES_TICKETS } from './demoModeles.js';

const MARQUE = '[Démo] ';
const PREFIXE_FICHIER = 'demo_';
const EQUIPE_DSI = 'Informatique DSI';
const HEURE_MS = 3600_000;
const JOUR_MS = 24 * HEURE_MS;
const MAINTENANT = new Date();

const entre = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const choisir = (liste) => liste[entre(0, liste.length - 1)];
const ilYAHeures = (heures) => new Date(MAINTENANT.getTime() - heures * HEURE_MS);
const plusTot = (date) => new Date(Math.min(date.getTime(), MAINTENANT.getTime() - 60_000));

// Jour ouvré à `jours` jours dans le passé, entre 8 h et 18 h
const ilYA = (jours) => {
    const d = new Date(MAINTENANT.getTime() - jours * JOUR_MS);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    d.setHours(entre(8, 17), entre(0, 59), 0, 0);
    return plusTot(d);
};

const NB_TICKETS_RESOLUS = 40;
const NB_INTERVENTIONS = 60;

// Tickets ouverts : [heures depuis la création, priorité, technicien ?]. De quoi
// voir chaque cas de l'accueil : hors délai, à finir aujourd'hui, sans technicien.
const TICKETS_OUVERTS = [
    [1, 'URGENTE', true], [2, 'HAUTE', false], [4, 'MOYENNE', false], [7, 'URGENTE', true], [21, 'MOYENNE', true],
    [23, 'HAUTE', true], [28, 'HAUTE', false], [46, 'BASSE', true], [50, 'MOYENNE', true], [72, 'BASSE', false],
];

// [nom, catégorie, échéance en jours, lien]
const DOCUMENTS = [
    ['Contrat de maintenance copieurs', 'CONTRAT_MAINTENANCE', 6, null],
    ['Licence antivirus', 'LICENCE_LOGICIELLE', 25, null],
    ['Licence Microsoft 365', 'LICENCE_LOGICIELLE', 52, null],
    ['Garantie PC portables', 'GARANTIE', 130, 'materiel'],
    ['Contrat lien internet', 'CONTRAT_MAINTENANCE', 210, null],
    ['Facture fournitures informatiques', 'FACTURE', null, 'produit'],
    ['Schéma réseau des bureaux', 'SCHEMA_RESEAU', null, null],
    ['Guide de connexion au VPN', 'MANUEL_TECHNIQUE', null, null],
];

const peuplerTickets = async (tx, { postes, techniciens }) => {
    const prevus = [
        ...TICKETS_OUVERTS.map(([heures, priorite, assigne]) => ({ date: ilYAHeures(heures), priorite, assigne, resolu: false })),
        // Quelques-uns cette semaine, les autres répartis sur six mois
        ...Array.from({ length: NB_TICKETS_RESOLUS }, (_, i) => ({
            date: ilYA(i < 8 ? entre(0, 6) : entre(7, 180)), priorite: choisir(['BASSE', 'MOYENNE', 'MOYENNE', 'HAUTE', 'URGENTE']), assigne: true, resolu: true,
        })),
    ].sort((a, b) => a.date - b.date);

    const numeros = {};
    for (const { date, priorite, assigne, resolu } of prevus) {
        const [type, sousType, texte, solution] = choisir(MODELES_TICKETS);
        const poste = choisir(postes);
        const technicien = assigne ? choisir(techniciens) : null;
        const annee = date.getFullYear();
        numeros[annee] = (numeros[annee] || 0) + 1;

        const ticket = await tx.ticket.create({
            data: {
                numeroTicket: `TICK-${annee}-${String(numeros[annee]).padStart(6, '0')}`,
                ...lireTypeTicket(type, sousType),
                description: MARQUE + texte,
                statut: technicien ? 'EN_COURS' : 'NOUVEAU',
                priorite, dateCreation: date,
                idMateriels: poste.id_materiels, idDemandeur: poste.id_n, nomDemandeur: poste.utilisateur,
                idAssigne: technicien?.id_n ?? null, nomAssigne: technicien?.nom ?? '',
            },
        });
        if (technicien && Math.random() < 0.6) {
            await tx.historiqueCommentaire.create({
                data: {
                    contenu: MARQUE + choisir(COMMENTAIRES_SUIVI), idTicket: ticket.idTicket,
                    datePubli: plusTot(new Date(date.getTime() + entre(10, 120) * 60_000)),
                    idAuteur: technicien.id_n, nomAuteur: technicien.nom,
                },
            });
        }
        if (!resolu) continue;

        const dateFermeture = plusTot(new Date(date.getTime() + entre(1, 60) * HEURE_MS));
        const fermeture = await tx.ticketFermeture.create({
            data: {
                ticketId: ticket.idTicket, solution: MARQUE + solution, dateFermeture, dureeResolution: choisir([10, 15, 20, 30, 45, 60, 90]),
                fermePar: technicien.id_n, nomFermePar: await nomTechnicien(tx, technicien.id_n),
            },
        });
        await creerInterventionDepuisFermeture(tx, { ticket, fermeture, utilisateurBloque: Math.random() < 0.2 });
        await creerCommentaireFermeture(tx, { idTicket: ticket.idTicket, solution: fermeture.solution, auteur: technicien.id_n });
        await tx.historiqueCommentaire.updateMany({
            where: { idTicket: ticket.idTicket, contenu: { startsWith: '🔒' } }, data: { datePubli: dateFermeture },
        });
        await tx.ticket.update({ where: { idTicket: ticket.idTicket }, data: { statut: 'RESOLU' } });
    }
    for (const [annee, dernierNumero] of Object.entries(numeros)) {
        await tx.ticketCounter.upsert({ where: { annee: Number(annee) }, update: { dernierNumero }, create: { annee: Number(annee), dernierNumero } });
    }
    return prevus.length;
};

const peuplerInterventions = async (tx, { postes, techniciens }) => {
    const groupes = (champ) => [...new Set(postes.map((p) => p[champ]).filter(Boolean))];
    for (let i = 0; i < NB_INTERVENTIONS; i++) {
        const [type, sousType, texte, solution, portee] = choisir(MODELES_INTERVENTIONS);
        const technicien = choisir(techniciens);
        const poste = portee === 'POSTE' ? choisir(postes) : null;
        const localisation = portee === 'LOCALISATION' ? choisir(groupes('salle')) : null;
        const equipe = portee === 'EQUIPE' ? choisir(groupes('equipe')) : null;
        const concernes = poste ? [] : postes.filter((p) => (!localisation || p.salle === localisation) && (!equipe || p.equipe === equipe));
        await tx.intervention.create({
            data: {
                date_intervention: ilYA(entre(0, 365)), type, sous_type: sousType, portee, localisation, equipe,
                description: MARQUE + texte, solution,
                duree_minutes: poste ? choisir([10, 15, 20, 30, 45, 60]) : choisir([60, 120, 180]),
                source: 'MANUELLE', id_technicien: technicien.id_n, nom_technicien: `${technicien.id_n} - ${technicien.nom}`,
                id_materiels: poste?.id_materiels, id_n_beneficiaire: poste?.id_n, id_local: poste?.id_local,
                utilisateur_bloque: Boolean(poste) && type === 'DEPANNAGE' && Math.random() < 0.3,
                postes: { create: concernes.map((p) => ({ id_materiels: p.id_materiels })) },
            },
        });
    }
    return NB_INTERVENTIONS;
};

// PDF d'une ligne, lisible dans l'aperçu
const pdf = (texte) => {
    const flux = `BT /F1 16 Tf 60 760 Td (${texte.replace(/[\\()]/g, '\\$&')}) Tj ET`;
    const objets = [
        '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        `<< /Length ${Buffer.byteLength(flux, 'latin1')} >>\nstream\n${flux}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ];
    let corps = '%PDF-1.4\n';
    const positions = objets.map((objet, i) => {
        const position = Buffer.byteLength(corps, 'latin1');
        corps += `${i + 1} 0 obj\n${objet}\nendobj\n`;
        return position;
    });
    const xref = Buffer.byteLength(corps, 'latin1');
    corps += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`
        + `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(corps, 'latin1');
};

const peuplerDocuments = async (tx, { admin, postes, fichiers }) => {
    const produit = await tx.produits.findFirst({ orderBy: { id_produit: 'asc' } });
    const deposer = (nom) => {
        const contenu = pdf(`${MARQUE}${nom}`);
        const chemin = `${PREFIXE_FICHIER}${Date.now()}_${fichiers.length + 1}.pdf`;
        fs.writeFileSync(path.join(UPLOADS_DIR, chemin), contenu);
        fichiers.push(chemin);
        return { nom_fichier: `${MARQUE}${nom}.pdf`, chemin_stockage: chemin, taille: contenu.length, type_mime: 'application/pdf' };
    };
    for (const [nom, categorie, jours, lien] of DOCUMENTS) {
        await tx.document.create({
            data: {
                ...deposer(nom), categorie, description: `${MARQUE}Document d'exemple.`, upload_par: admin.id_n, date_upload: ilYA(entre(5, 90)),
                date_echeance: jours === null ? null : new Date(todayDateOnly(MAINTENANT).getTime() + jours * JOUR_MS),
                // Rappels considérés comme envoyés : un document d'exemple n'alerte personne
                dernier_rappel_jours: jours === null ? null : 7,
                ...(lien === 'materiel' && { materiels_lies: { create: postes.slice(0, 3).map((p) => ({ id_materiels: p.id_materiels })) } }),
                ...(lien === 'produit' && produit && { produits_lies: { create: [{ id_produit: produit.id_produit }] } }),
                ...(categorie === 'CONTRAT_MAINTENANCE' && { pieces_jointes: { create: [deposer(`${nom} - annexe`)] } }),
            },
        });
    }
    return DOCUMENTS.length;
};

const completer = async (tx, fichiers) => {
    const admin = await tx.users.findFirst({ where: { role: 'IT_ADMIN', is_active: true }, orderBy: { id_n: 'asc' } });
    if (!admin) throw new Error('Aucun compte IT_ADMIN actif.');
    const postes = await tx.materiels.findMany({
        where: { date_suppression: null, est_vide: false, id_n: { not: null } },
        select: { id_materiels: true, id_n: true, utilisateur: true, equipe: true, salle: true, id_local: true },
    });
    if (postes.length === 0) throw new Error('Aucun poste affecté : importez les matériels, ou utilisez npm run demo:peupler.');

    const techniciens = postes.filter((p) => p.equipe === EQUIPE_DSI).map((p) => ({ id_n: p.id_n, nom: p.utilisateur }));
    if (!techniciens.some((t) => t.id_n === admin.id_n)) {
        techniciens.push({ id_n: admin.id_n, nom: postes.find((p) => p.id_n === admin.id_n)?.utilisateur ?? 'Administrateur DSI' });
    }
    const contexte = { admin, fichiers, techniciens, postes: postes.filter((p) => p.equipe !== EQUIPE_DSI) };

    // Comptés avant tout ajout : les tickets créent aussi des interventions
    const [tickets, interventions, documents] = [await tx.ticket.count(), await tx.intervention.count(), await tx.document.count()];
    const bilan = [];
    const remplir = async (nom, existants, peupler) => {
        bilan.push(existants > 0 ? `${nom} : ${existants} déjà présents, non touchés` : `${nom} : ${await peupler(tx, contexte)} créés`);
    };
    await remplir('Tickets', tickets, peuplerTickets);
    await remplir('Interventions manuelles', interventions, peuplerInterventions);
    await remplir('Documents', documents, peuplerDocuments);
    return bilan;
};

const retirer = async (tx) => {
    const marque = { startsWith: MARQUE };
    const documents = await tx.document.findMany({ where: { nom_fichier: marque }, include: { pieces_jointes: true } });
    const fichiers = documents.flatMap((d) => [d, ...d.pieces_jointes]).map((f) => f.chemin_stockage).filter((c) => c.startsWith(PREFIXE_FICHIER));
    const { count: nbDocuments } = await tx.document.deleteMany({ where: { nom_fichier: marque } });
    const { count: nbInterventions } = await tx.intervention.deleteMany({ where: { description: marque } });
    const { count: nbTickets } = await tx.ticket.deleteMany({ where: { description: marque } });
    // La numérotation repart de 1 s'il ne reste aucun vrai ticket
    if (nbTickets > 0 && await tx.ticket.count() === 0) await tx.ticketCounter.deleteMany();
    return { fichiers, bilan: [`Retirés : ${nbTickets} tickets, ${nbInterventions} interventions, ${nbDocuments} documents`] };
};

const supprimerFichiers = (fichiers) => fichiers.forEach((f) => fs.rmSync(path.join(UPLOADS_DIR, path.basename(f)), { force: true }));

const main = async () => {
    const options = { timeout: 600_000, maxWait: 10_000 };
    if (process.argv.includes('--retirer')) {
        const { fichiers, bilan } = await prisma.$transaction(retirer, options);
        supprimerFichiers(fichiers);
        return bilan;
    }
    const fichiers = [];
    try {
        return await prisma.$transaction((tx) => completer(tx, fichiers), options);
    } catch (error) {
        supprimerFichiers(fichiers); // la base est revenue en arrière, les fichiers aussi
        throw error;
    }
};

main()
    .then((bilan) => bilan.forEach((ligne) => console.log(`✅ ${ligne}`)))
    .catch((error) => {
        console.error(`❌ ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
