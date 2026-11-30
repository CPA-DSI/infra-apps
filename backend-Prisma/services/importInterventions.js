// services/importInterventions.js
// Import d'interventions depuis le fichier Excel de la page Historique des
// interventions (même format que son export).
//
// Le navigateur lit le fichier et convertit les libellés (type, sous-type,
// Oui / Non, durée hh:mm) ; le serveur reçoit des lignes déjà normalisées :
//   { ligne, id_intervention?, date_intervention: 'AAAA-MM-JJTHH:mm', type, sous_type,
//     description, solution, duree_minutes, code_pc, local, ticket, utilisateur_bloque }
// Il les valide avec les règles de la saisie manuelle (validerChamps), retrouve
// le matériel (code PC), le local (nom) et le ticket (numéro), écarte les doublons,
// puis, si confirmer = true, crée les lignes valides en une transaction.
//
// Choix volontaires :
//  - le technicien est l'utilisateur qui importe (il peut ensuite modifier ses lignes) ;
//  - source = 'IMPORT' ;
//  - un import ne clôture jamais de ticket (pas de fiche de fermeture créée) ;
//  - bénéficiaire et local viennent du poste, comme en saisie (local du fichier prioritaire).
import { InterventionError, validerChamps, nomTechnicien } from './interventionService.js';

export const MAX_LIGNES_IMPORT = 2000;
export const SOURCE_IMPORT = 'IMPORT';

const texte = v => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());
const cleNom = v => texte(v).toLowerCase();

// Doublon : même minute, même description (casse ignorée), même matériel
const cleDoublon = ({ date_intervention, description, id_materiels }) =>
    `${Math.floor(date_intervention.getTime() / 60000)}|${description.trim().toLowerCase()}|${id_materiels ?? ''}`;

const grouper = (liste, cle) => {
    const map = new Map();
    for (const el of liste) {
        const k = cle(el);
        map.set(k, [...(map.get(k) || []), el]);
    }
    return map;
};

// Référentiels des lignes lus en quelques requêtes (pas une par ligne)
const chargerReferences = async (tx, lignes) => {
    const codes = [...new Set(lignes.map(l => texte(l.code_pc)).filter(Boolean))];
    const tickets = [...new Set(lignes.map(l => texte(l.ticket)).filter(Boolean))];
    const ids = [...new Set(lignes.map(l => Number(l.id_intervention)).filter(n => Number.isInteger(n) && n > 0))];

    const [materiels, locaux, fichesTickets, existantes] = await Promise.all([
        codes.length ? tx.materiels.findMany({
            where: { code_pc: { in: codes }, date_suppression: null },
            select: { id_materiels: true, code_pc: true, id_n: true, id_local: true },
        }) : [],
        tx.locaux.findMany({ select: { id_local: true, nom_local: true } }),
        tickets.length ? tx.ticket.findMany({
            where: { numeroTicket: { in: tickets } },
            select: { idTicket: true, numeroTicket: true },
        }) : [],
        ids.length ? tx.intervention.findMany({
            where: { id_intervention: { in: ids }, date_suppression: null },
            select: { id_intervention: true },
        }) : [],
    ]);

    // Bénéficiaires par défaut (utilisateur du poste) : seulement ceux qui ont un compte
    const idsN = [...new Set(materiels.map(m => m.id_n).filter(n => n !== null))];
    const users = idsN.length ? await tx.users.findMany({ where: { id_n: { in: idsN } }, select: { id_n: true } }) : [];

    return {
        materiels: grouper(materiels, m => m.code_pc),
        locaux: grouper(locaux.filter(l => l.nom_local), l => cleNom(l.nom_local)),
        tickets: new Map(fichesTickets.map(t => [t.numeroTicket, t.idTicket])),
        existantes: new Set(existantes.map(e => e.id_intervention)),
        utilisateurs: new Set(users.map(u => u.id_n)),
    };
};

// Une ligne -> données Prisma (sans technicien ni source), ou InterventionError
const lireLigne = (ligne, refs) => {
    const data = validerChamps({
        date_intervention: ligne.date_intervention,
        type: ligne.type,
        sous_type: ligne.sous_type,
        description: ligne.description,
        solution: ligne.solution,
        duree_minutes: ligne.duree_minutes,
        utilisateur_bloque: ligne.utilisateur_bloque ?? false,
    });
    const annee = data.date_intervention.getFullYear();
    if (annee < 2000 || annee > 2100) throw new InterventionError('Date hors plage (2000-2100).');

    const codePc = texte(ligne.code_pc);
    if (codePc) {
        const trouves = refs.materiels.get(codePc) || [];
        if (!trouves.length) throw new InterventionError(`Matériel « ${codePc} » introuvable.`);
        if (trouves.length > 1) throw new InterventionError(`Matériel « ${codePc} » : plusieurs fiches portent ce code.`);
        const [m] = trouves;
        data.id_materiels = m.id_materiels;
        data.id_local = m.id_local;
        data.id_n_beneficiaire = refs.utilisateurs.has(m.id_n) ? m.id_n : null;
    }

    const local = texte(ligne.local);
    if (local) {
        const trouves = refs.locaux.get(cleNom(local)) || [];
        if (!trouves.length) throw new InterventionError(`Local « ${local} » introuvable.`);
        if (trouves.length > 1) throw new InterventionError(`Local « ${local} » : plusieurs locaux portent ce nom.`);
        data.id_local = trouves[0].id_local;
    }

    const ticket = texte(ligne.ticket);
    if (ticket) {
        if (!refs.tickets.has(ticket)) throw new InterventionError(`Ticket « ${ticket} » introuvable.`);
        data.id_ticket = refs.tickets.get(ticket);
    }
    return data;
};

// Interventions déjà enregistrées sur la plage de dates du fichier (détection des doublons)
const clesExistantes = async (tx, datas) => {
    if (!datas.length) return new Set();
    const temps = datas.map(d => d.date_intervention.getTime());
    const debut = new Date(Math.floor(Math.min(...temps) / 60000) * 60000);
    const fin = new Date(Math.floor(Math.max(...temps) / 60000) * 60000 + 60000);
    const existantes = await tx.intervention.findMany({
        where: { date_suppression: null, date_intervention: { gte: debut, lt: fin } },
        select: { date_intervention: true, description: true, id_materiels: true },
    });
    return new Set(existantes.map(cleDoublon));
};

/**
 * Analyse (confirmer = false) ou importe (confirmer = true) des lignes.
 * Renvoie { total, a_importer, doublons, erreurs, importees, lignes: [{ ligne, statut, message }] }
 * statut : 'ok' | 'doublon' | 'erreur'. Seules les lignes 'ok' sont créées.
 */
export const importerInterventions = async (prisma, lignes, { idN, confirmer = false }) => {
    if (!Array.isArray(lignes) || !lignes.length) throw new InterventionError('Aucune ligne à importer.');
    if (lignes.length > MAX_LIGNES_IMPORT) {
        throw new InterventionError(`Trop de lignes (${lignes.length}) : ${MAX_LIGNES_IMPORT} maximum par import.`);
    }
    if (lignes.some(l => !l || typeof l !== 'object')) throw new InterventionError('Lignes invalides.');
    if (confirmer && !idN) throw new InterventionError('Utilisateur non identifié.', 403);

    const refs = await chargerReferences(prisma, lignes);

    const resultats = lignes.map((l, i) => {
        const numero = Number.isInteger(l.ligne) ? l.ligne : i + 2;
        const id = Number(l.id_intervention);
        if (Number.isInteger(id) && refs.existantes.has(id)) {
            return { ligne: numero, statut: 'doublon', message: `Déjà présente (intervention n° ${id}).` };
        }
        try {
            return { ligne: numero, statut: 'ok', data: lireLigne(l, refs) };
        } catch (err) {
            if (!(err instanceof InterventionError)) throw err;
            return { ligne: numero, statut: 'erreur', message: err.message };
        }
    });

    // Doublons avec la base, puis à l'intérieur du fichier
    const enBase = await clesExistantes(prisma, resultats.filter(r => r.data).map(r => r.data));
    const vues = new Map();
    for (const r of resultats) {
        if (r.statut !== 'ok') continue;
        const cle = cleDoublon(r.data);
        if (enBase.has(cle)) {
            Object.assign(r, { statut: 'doublon', message: 'Déjà présente (même date, description et matériel).' });
        } else if (vues.has(cle)) {
            Object.assign(r, { statut: 'doublon', message: `Identique à la ligne ${vues.get(cle)} du fichier.` });
        } else {
            vues.set(cle, r.ligne);
        }
    }

    const aImporter = resultats.filter(r => r.statut === 'ok');
    let importees = 0;
    if (confirmer && aImporter.length) {
        importees = await prisma.$transaction(async (tx) => {
            const nom = await nomTechnicien(tx, idN);
            const { count } = await tx.intervention.createMany({
                data: aImporter.map(r => ({
                    ...r.data,
                    source: SOURCE_IMPORT,
                    cloture_ticket: false,
                    id_technicien: idN,
                    nom_technicien: nom,
                })),
            });
            return count;
        });
    }

    return {
        total: resultats.length,
        a_importer: aImporter.length,
        doublons: resultats.filter(r => r.statut === 'doublon').length,
        erreurs: resultats.filter(r => r.statut === 'erreur').length,
        importees,
        lignes: resultats.map(({ ligne, statut, message }) => ({ ligne, statut, ...(message && { message }) })),
    };
};
