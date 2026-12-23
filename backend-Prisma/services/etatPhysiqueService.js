// État physique des PC : usure du parc d'après le champ « État PC » (etat_pc),
// l'âge du PC (date_pc) et l'autonomie de la batterie (etat_batterie).
// Complète l'état du parc (etatParcService), centré sur le renouvellement.
//
// Indice de santé : moyenne des PC dont l'état est renseigné, pondérée par
// état (Très Bon 100, Bon 75, Moyen 50, Mauvais 25, HS 0) ; null si aucun.
//
// Hors service : PC « HS », plus les PC en stock (sans utilisateur) en état
// « Mauvais », à sortir du parc. La répartition par état garde l'état saisi.

import { ETATS_PHYSIQUES } from './affectationService.js';
import { lireBatterie, estEnStock } from './etatParcService.js';

// Clés des états, dans l'ordre d'affichage (même ordre que ETATS_PHYSIQUES),
// plus « non_renseigne » (vide ou ancienne valeur hors liste).
export const ETATS = ['tres_bon', 'bon', 'moyen', 'mauvais', 'hs', 'non_renseigne'];
const CLE_PAR_ETAT = Object.fromEntries(ETATS_PHYSIQUES.map((etat, i) => [etat.toLowerCase(), ETATS[i]]));

export const POIDS = { tres_bon: 100, bon: 75, moyen: 50, mauvais: 25, hs: 0 };

// Ordre de la liste : du plus urgent au moins urgent.
const GRAVITE = ['hs', 'mauvais', 'moyen', 'non_renseigne', 'bon', 'tres_bon'];

// Tranches d'âge (en années depuis date_pc), dans l'ordre d'affichage. Un PC
// sans date (ou à date future) est compté dans « 7 ans et plus » : à vérifier
// en priorité, comme un PC ancien.
export const TRANCHES_AGE = [
    { cle: 'moins_3', libelle: 'Moins de 3 ans', max: 3 },
    { cle: '3_5', libelle: '3 à 5 ans', max: 5 },
    { cle: '5_7', libelle: '5 à 7 ans', max: 7 },
    { cle: 'plus_7', libelle: '7 ans et plus', max: Infinity },
];
export const AGE_REMPLACEMENT_ANS = 7;

const ANNEE_MS = 365.25 * 24 * 3600 * 1000;
export const SANS_EQUIPE = 'Sans équipe';

export const cleEtat = (etatPc) => {
    const texte = typeof etatPc === 'string' ? etatPc.trim().toLowerCase() : '';
    return CLE_PAR_ETAT[texte] ?? 'non_renseigne';
};

// Âge en années (une décimale), ou null si la date est absente ou dans le futur.
export const ageEnAnnees = (datePc, maintenant = new Date()) => {
    if (!datePc) return null;
    const date = new Date(datePc);
    if (Number.isNaN(date.getTime())) return null;
    const ans = (maintenant.getTime() - date.getTime()) / ANNEE_MS;
    return ans < 0 ? null : Math.floor(ans * 10) / 10;
};

export const trancheAge = (age) => {
    if (age === null) return 'plus_7';
    return TRANCHES_AGE.find(t => age < t.max).cle;
};

// Action conseillée pour un PC ; null si rien à faire. Un PC en stock HS ou en
// mauvais état n'a personne à rééquiper : il sort simplement du parc.
export const actionConseillee = ({ etat, age, batterie, en_stock = false }) => {
    if (en_stock && (etat === 'hs' || etat === 'mauvais')) return 'Sortir du parc';
    if (etat === 'hs') return 'Sortir du parc et remplacer';
    if (etat === 'mauvais') {
        if (age !== null && age >= AGE_REMPLACEMENT_ANS) return 'Planifier le remplacement';
        if (batterie === 'hs') return 'Changer la batterie, puis réévaluer';
        return 'Faire diagnostiquer (réparation possible)';
    }
    if (etat === 'non_renseigne') return 'Renseigner l\'état sur la fiche';
    if (batterie === 'hs') return 'Changer la batterie';
    if (batterie === 'faible') return 'Surveiller la batterie';
    return null;
};

const compteurs = () => Object.fromEntries(ETATS.map(e => [e, 0]));

export const indiceSante = (comptes) => {
    let somme = 0;
    let n = 0;
    for (const [etat, poids] of Object.entries(POIDS)) {
        somme += poids * comptes[etat];
        n += comptes[etat];
    }
    return n > 0 ? Math.round(somme / n) : null;
};

/**
 * postes : [{ id_materiels, id_n, utilisateur, code_pc, equipe, etat_pc, etat_batterie, date_pc }]
 * maintenant : date de référence pour l'âge (tests).
 */
export const construireEtatPhysique = (postes, maintenant = new Date()) => {
    const evalues = postes.map((p) => {
        const etat = cleEtat(p.etat_pc);
        const age = ageEnAnnees(p.date_pc, maintenant);
        const batterie = lireBatterie(p.etat_batterie);
        const enStock = estEnStock(p);
        return {
            id_materiels: p.id_materiels,
            id_n: p.id_n ?? null,
            utilisateur: p.utilisateur ?? null,
            code_pc: p.code_pc ?? null,
            equipe: p.equipe ?? null,
            etat_pc: p.etat_pc ?? null,
            etat_batterie: p.etat_batterie ?? null,
            etat,
            age,
            tranche_age: trancheAge(age),
            batterie,
            en_stock: enStock,
            hors_service: etat === 'hs' || (enStock && etat === 'mauvais'),
            action: actionConseillee({ etat, age, batterie, en_stock: enStock }),
        };
    });

    const parEtat = compteurs();
    const equipes = new Map();
    const ages = new Map(TRANCHES_AGE.map(t => [t.cle, { tranche: t.cle, libelle: t.libelle, total: 0, ...compteurs() }]));
    for (const pc of evalues) {
        parEtat[pc.etat] += 1;
        const nom = pc.equipe || SANS_EQUIPE;
        if (!equipes.has(nom)) equipes.set(nom, { equipe: nom, total: 0, ...compteurs() });
        const e = equipes.get(nom);
        e.total += 1;
        e[pc.etat] += 1;
        const a = ages.get(pc.tranche_age);
        a.total += 1;
        a[pc.etat] += 1;
    }

    // Équipes de la moins bonne à la meilleure (indice inconnu en dernier).
    const parEquipe = [...equipes.values()]
        .map(e => ({ ...e, indice: indiceSante(e) }))
        .sort((a, b) => (a.indice ?? Infinity) - (b.indice ?? Infinity) || a.equipe.localeCompare(b.equipe, 'fr'));

    return {
        total: evalues.length,
        indice_sante: indiceSante(parEtat),
        indicateurs: {
            a_intervenir: parEtat.hs + parEtat.mauvais,
            // PC HS et PC en stock en mauvais état ; hs_stock : dont en stock.
            hs: evalues.filter(pc => pc.hors_service).length,
            hs_stock: evalues.filter(pc => pc.hors_service && pc.en_stock).length,
            // PC affectés en mauvais état (ceux en stock sont hors service).
            mauvais: evalues.filter(pc => pc.etat === 'mauvais' && !pc.hors_service).length,
            batterie_hs: evalues.filter(pc => pc.batterie === 'hs').length,
            batterie_faible: evalues.filter(pc => pc.batterie === 'faible').length,
            non_renseigne: parEtat.non_renseigne,
        },
        par_etat: parEtat,
        par_equipe: parEquipe,
        par_age: [...ages.values()],
        postes: evalues.sort((a, b) => GRAVITE.indexOf(a.etat) - GRAVITE.indexOf(b.etat)
            || (b.age ?? -1) - (a.age ?? -1)
            || (a.id_n ?? Infinity) - (b.id_n ?? Infinity)),
    };
};
