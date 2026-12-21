// Correction ponctuelle : renseigne le local des mouvements déjà importés
// depuis un export de l'ancien outil, dont les noms de locaux (RFC, EXPERTS CPA,
// CPA, STOCK…) n'existaient pas dans l'application au moment de l'import.
// Même règle que l'import (services/importMouvements.js) : RFC et BNI RECCI →
// BNI, SALLE PING → MATURA ; EXPERTS CPA, CPA, STOCK → local de la fiche PC du
// bénéficiaire (matricule), MADAFIT s'il n'en a pas.
//
// Chaque ligne du fichier est rapprochée du mouvement en base qu'elle a créé,
// avec la même clé que la détection des doublons de l'import : produit, date,
// type, quantité, utilisateur et motif. Des lignes identiques sont appariées
// dans l'ordre aux mouvements identiques (du plus ancien au plus récent).
//
// Seuls id_local_source et id_local_destination sont écrits, et seulement
// s'ils sont vides : quantités, stock et historique ne changent pas, et un
// local déjà renseigné n'est jamais remplacé.
import * as XLSX from 'xlsx';
import { TYPES_MOUVEMENT } from './stockService.js';
import { formatDateOnly } from './dateOnly.js';
import {
    excelDateToJSDate, extractIdNFromMateriel, getNormalizedData, localSelonBeneficiaire, nomLocalImport,
} from './importMouvements.js';

/** Lignes de la première feuille, lues comme le fait l'import. */
export function lireLignesExcel(buffer) {
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, dateNF: 'yyyy-mm-dd hh:mm:ss' });
    const feuille = workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json(feuille, { defval: '', raw: true, dateNF: 'yyyy-mm-dd hh:mm:ss' });
}

const cle = (idProduit, date, type, quantite, utilisateur, motif) =>
    [idProduit, formatDateOnly(date), type, quantite, utilisateur, motif ?? ''].join('|');

const compter = (map, nom) => map.set(nom, (map.get(nom) || 0) + 1);

/**
 * @param client prisma
 * @param donnees lignes brutes du fichier (lireLignesExcel)
 * @param {{ simulation?: boolean }} options simulation : rien n'est écrit
 */
export async function corrigerLocauxMouvements(client, donnees, { simulation = true } = {}) {
    const bilan = {
        lignes: donnees.length,
        lignesAvecLocal: 0,
        aCorriger: 0,
        sources: {},          // nom du local → mouvements dont la source est renseignée
        destinations: {},
        dejaRenseignes: 0,    // local déjà présent en base : conservé
        // EXPERTS CPA, CPA, STOCK : local trouvé sur la fiche du bénéficiaire, ou MADAFIT à défaut
        selonBeneficiaire: { fiche: 0, parDefaut: 0 },
        introuvables: [],     // ligne sans mouvement correspondant en base
        locauxInconnus: {},   // nom (après correspondance) → nombre de lignes
        simulation,
    };

    const locaux = await client.locaux.findMany({ select: { id_local: true, nom_local: true } });
    const localParNom = new Map(locaux.map((l) => [l.nom_local.trim().toUpperCase(), l]));
    const produits = await client.produits.findMany({ select: { id_produit: true, nom_produit: true } });
    const produitParNom = new Map(produits.filter((p) => p.nom_produit).map((p) => [p.nom_produit.trim().toUpperCase(), p.id_produit]));
    // Local de la fiche PC active de chaque matricule
    const fiches = await client.materiels.findMany({
        where: { id_n: { not: null }, date_suppression: null },
        select: { id_n: true, local: { select: { nom_local: true } } },
    });
    const localParMatricule = new Map(fiches.map((f) => [f.id_n, f.local?.nom_local ?? null]));

    const inconnus = new Map();
    const resoudre = (nom, localBeneficiaire) => {
        if (!nom) return null;
        if (localSelonBeneficiaire(nom)) bilan.selonBeneficiaire[localBeneficiaire ? 'fiche' : 'parDefaut']++;
        const nomFinal = nomLocalImport(nom, localBeneficiaire);
        const local = localParNom.get(nomFinal.toUpperCase());
        if (!local) compter(inconnus, nomFinal);
        return local || null;
    };

    // Lignes du fichier regroupées par clé, dans l'ordre du fichier
    const lignesParCle = new Map();
    for (const ligne of getNormalizedData(donnees)) {
        if (!ligne.produitNom || !TYPES_MOUVEMENT.includes(ligne.typeMouvement)) continue;
        if (!ligne.localSourceNom && !ligne.localDestinationNom) continue;
        bilan.lignesAvecLocal++;
        const date = excelDateToJSDate(ligne.dateMouvement, []);
        const idProduit = produitParNom.get(ligne.produitNom.trim().toUpperCase());
        const description = `${ligne.typeMouvement} - ${ligne.produitNom} (${date ? formatDateOnly(date) : 'date ?'}, qté ${ligne.quantiteBrute}, ${ligne.nomUtilisateur})`;
        if (!date || isNaN(date.getTime()) || !idProduit || !Number.isInteger(ligne.quantite)) {
            bilan.introuvables.push(description);
            continue;
        }
        const k = cle(idProduit, date, ligne.typeMouvement, ligne.quantite, ligne.nomUtilisateur, ligne.motif || null);
        const localBeneficiaire = localParMatricule.get(extractIdNFromMateriel(ligne.materielStr)) ?? null;
        if (!lignesParCle.has(k)) lignesParCle.set(k, []);
        lignesParCle.get(k).push({
            description,
            source: resoudre(ligne.localSourceNom, localBeneficiaire),
            destination: resoudre(ligne.localDestinationNom, localBeneficiaire),
        });
    }

    // Mouvements en base regroupés par la même clé, du plus ancien au plus récent
    const mouvements = await client.mouvement.findMany({
        select: {
            id_mouvement: true, id_produit: true, date_mouvement: true, type_mouvement: true, quantite: true,
            nom_utilisateur: true, motif: true, id_local_source: true, id_local_destination: true,
        },
        orderBy: { id_mouvement: 'asc' },
    });
    const mouvementsParCle = new Map();
    for (const m of mouvements) {
        const k = cle(m.id_produit, m.date_mouvement, m.type_mouvement, m.quantite, m.nom_utilisateur, m.motif);
        if (!mouvementsParCle.has(k)) mouvementsParCle.set(k, []);
        mouvementsParCle.get(k).push(m);
    }

    const miseAJour = [];
    for (const [k, lignes] of lignesParCle) {
        const candidats = mouvementsParCle.get(k) || [];
        lignes.forEach((ligne, i) => {
            const mouvement = candidats[i];
            if (!mouvement) {
                bilan.introuvables.push(ligne.description);
                return;
            }
            const data = {};
            for (const [champ, local, total] of [
                ['id_local_source', ligne.source, bilan.sources],
                ['id_local_destination', ligne.destination, bilan.destinations],
            ]) {
                if (!local) continue;
                if (mouvement[champ] !== null) {
                    bilan.dejaRenseignes++;
                    continue;
                }
                data[champ] = local.id_local;
                total[local.nom_local] = (total[local.nom_local] || 0) + 1;
            }
            if (Object.keys(data).length > 0) miseAJour.push({ id: mouvement.id_mouvement, data });
        });
    }

    bilan.aCorriger = miseAJour.length;
    bilan.locauxInconnus = Object.fromEntries(inconnus);

    if (!simulation && miseAJour.length > 0) {
        // Tout ou rien : une erreur annule toute la correction
        await client.$transaction(
            miseAJour.map(({ id, data }) => client.mouvement.update({ where: { id_mouvement: id }, data })),
        );
    }
    return bilan;
}
