// services/affectationService.js
//
// Règles d'affectation des PC et des écrans. Toutes les fonctions exportées
// prennent un client de transaction Prisma (tx) : l'appelant les enveloppe dans
// prisma.$transaction pour que fermeture de l'ancienne affectation, mise à jour
// du matériel et ouverture de la nouvelle soient atomiques.
//
// Invariants (garantis aussi en base, cf. migration add_affectations_ecrans) :
// - une seule affectation en cours (date_fin null) par PC et par écran ;
// - un poste porte au plus un écran (ecrans.id_materiels unique) ;
// - materiels.ecran / code_ecran / date_ecran sont une copie de l'écran actuel.

import { codeEcranDejaPris, codePcDejaPris } from './codeEquipementService.js';

export const STATUTS_ECRAN = ['EN_STOCK', 'AFFECTE', 'EN_REPARATION', 'REFORME'];
const STATUTS_HORS_POSTE = ['EN_STOCK', 'EN_REPARATION', 'REFORME'];

const LIBELLES_STATUT = {
    EN_STOCK: 'Stock',
    EN_REPARATION: 'En réparation',
    REFORME: 'Réformé',
};

export const LIBELLE_STOCK = 'Stock';

// materiels.etat_pc ne porte que l'état physique du PC. Le statut se déduit
// de l'affectation : est_vide => « Sans poste », id_n null => « Stock »,
// sinon « Affecté ». Un PC garde donc son état physique en stock.
export const ETATS_PHYSIQUES = ['Très Bon', 'Bon', 'Moyen', 'Mauvais', 'HS'];
// État par défaut d'un PC créé par l'import sans colonne « État PC ».
export const ETAT_PAR_DEFAUT = 'Bon';
// Anciennes valeurs de etat_pc qui étaient des statuts : refusées en saisie.
export const ETATS_STATUT_RETIRES = ['Stock', 'Sans poste', 'Disponible'];

export class AffectationError extends Error {
    constructor(message, status = 400, details = undefined) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

const decrireBeneficiaire = (id_n, nom) => (id_n ? `${id_n} - ${nom}` : LIBELLE_STOCK);

const resoudreAuteur = async (tx, auteurIdN) => {
    if (!auteurIdN) return { affecte_par: null, nom_affecte_par: 'Système' };
    const fiche = await tx.materiels.findUnique({ where: { id_n: auteurIdN }, select: { utilisateur: true } });
    return {
        affecte_par: auteurIdN,
        nom_affecte_par: fiche?.utilisateur ? `${auteurIdN} - ${fiche.utilisateur}` : `N°${auteurIdN}`,
    };
};

const fermerAffectationEnCours = (tx, where, dateFin) =>
    tx.affectationMateriel.updateMany({
        where: { ...where, date_fin: null },
        data: { date_fin: dateFin },
    });

// Trace aussi l'opération dans historique_materiels pour qu'elle apparaisse
// dans l'onglet Historique existant.
const tracer = (tx, id_materiels, ancienne_valeur, nouvelle_valeur, auteur) =>
    tx.historiqueMateriel.create({
        data: { id_materiels, ancienne_valeur, nouvelle_valeur, nom_utilisateur: auteur.nom_affecte_par },
    });

// Correction du nom (faute de frappe, nom complet) de la personne déjà
// affectée : ce n'est pas une réaffectation, le matricule ne change pas.
export const tracerCorrectionNom = async (tx, id_materiels, ancienNom, nouveauNom, auteurIdN) =>
    tracer(tx, id_materiels, `Nom : ${ancienNom}`, `Nom corrigé : ${nouveauNom}`, await resoudreAuteur(tx, auteurIdN));

const avecMotif = (texte, motif) => (motif ? `${texte} — Motif : ${motif}` : texte);

const syncColonnesEcran = async (tx, id_materiels) => {
    const ecran = await tx.ecran.findUnique({ where: { id_materiels } });
    await tx.materiels.update({
        where: { id_materiels },
        data: {
            ecran: ecran?.modele ?? null,
            code_ecran: ecran?.code_ecran ?? null,
            date_ecran: ecran?.date_ecran ?? null,
        },
    });
};

/**
 * Corrige la fiche d'un écran (code, modèle, date, commentaire) sans le déplacer.
 * Le poste qui le porte reçoit la copie à jour et la trace du changement de code.
 */
export const modifierEcran = async (tx, id_ecran, data, auteurIdN) => {
    const actuel = await tx.ecran.findUnique({ where: { id_ecran } });
    if (!actuel) throw new AffectationError("Cet écran n'existe pas.", 404);

    const codeChange = data.code_ecran !== undefined && data.code_ecran !== actuel.code_ecran;
    if (codeChange) {
        const dejaPris = await codeEcranDejaPris(tx, data.code_ecran, id_ecran);
        if (dejaPris) throw new AffectationError(dejaPris, 409);
    }

    const ecran = await tx.ecran.update({ where: { id_ecran }, data });
    if (ecran.id_materiels) {
        await syncColonnesEcran(tx, ecran.id_materiels);
        if (codeChange) {
            await tracer(
                tx, ecran.id_materiels,
                `Code écran : ${actuel.code_ecran}`, `Code écran corrigé : ${ecran.code_ecran}`,
                await resoudreAuteur(tx, auteurIdN),
            );
        }
    }
    return ecran;
};

// Ferme l'affectation en cours de l'écran et en ouvre une nouvelle vers
// cibleId (ou hors poste si cibleId est null). Ne gère ni les conflits ni la
// copie dans materiels : c'est le rôle de affecterEcran.
const deplacerEcran = async (tx, ecran, cibleId, statut, ctx) => {
    await fermerAffectationEnCours(tx, { type_affectation: 'ECRAN', id_ecran: ecran.id_ecran }, ctx.now);

    const poste = cibleId
        ? await tx.materiels.findUnique({ where: { id_materiels: cibleId }, select: { id_n: true, utilisateur: true } })
        : null;

    await tx.ecran.update({
        where: { id_ecran: ecran.id_ecran },
        data: { id_materiels: cibleId, statut: cibleId ? 'AFFECTE' : statut },
    });

    await tx.affectationMateriel.create({
        data: {
            type_affectation: 'ECRAN',
            id_ecran: ecran.id_ecran,
            id_materiels: cibleId,
            id_n: poste?.id_n ?? null,
            nom_utilisateur: poste ? poste.utilisateur : LIBELLES_STATUT[statut],
            date_debut: ctx.now,
            motif: ctx.motif || null,
            etat_remise: ctx.etat_remise || null,
            commentaire: ctx.commentaire || null,
            ...ctx.auteur,
        },
    });
};

// Retire le poste vide d'un utilisateur qui reçoit un PC et libère son
// matricule. Renvoie l'écran qu'il portait, que l'appelant doit replacer.
const supprimerPosteVide = async (tx, posteVide, now, auteur) => {
    await fermerAffectationEnCours(tx, { type_affectation: 'PC', id_materiels: posteVide.id_materiels }, now);
    await tx.materiels.update({
        where: { id_materiels: posteVide.id_materiels },
        data: { est_actif: false, date_suppression: now, id_n: null, ecran: null, code_ecran: null, date_ecran: null },
    });
    await tracer(tx, posteVide.id_materiels, 'Poste vide', 'Remplacé par un PC réaffecté', auteur);
    return posteVide.ecran_actuel;
};

// Crée la fiche vide (« Sans poste ») de l'utilisateur qui perd son PC, pour
// qu'il reste visible dans la liste et puisse recevoir un autre PC.
const creerPosteVide = async (tx, materiel, now, auteur, description) => {
    const vide = await tx.materiels.create({
        data: {
            id_n: materiel.id_n,
            utilisateur: materiel.utilisateur,
            equipe: materiel.equipe,
            caracteristiques: '',
            id_local: materiel.id_local,
            est_vide: true,
            est_actif: false,
            // Pas de PC, donc pas d'état physique.
            etat_pc: null,
            date_modification: now,
        },
    });
    await tracer(tx, vide.id_materiels, null, description, auteur);
};

// Que faire quand le bénéficiaire a déjà un PC (cf. affecterPC).
export const MODES_CONFLIT_PC = ['refuser', 'stock', 'echanger'];

const libellePC = (materiel) => `PC ${materiel.code_pc || `#${materiel.id_materiels}`}`;

// Met en stock l'ancien PC du bénéficiaire, remplacé par pcNouveau. Libère son
// matricule et ses colonnes écran ; renvoie l'écran qu'il portait (celui du
// bénéficiaire), que l'appelant doit replacer.
const mettreAncienPCEnStock = async (tx, ancien, pcNouveau, { now, auteur, motif, etat }) => {
    await fermerAffectationEnCours(tx, { type_affectation: 'PC', id_materiels: ancien.id_materiels }, now);
    await tx.materiels.update({
        where: { id_materiels: ancien.id_materiels },
        data: {
            id_n: null,
            utilisateur: LIBELLE_STOCK,
            equipe: LIBELLE_STOCK,
            est_actif: false,
            ...(etat ? { etat_pc: etat } : {}),
            ecran: null,
            code_ecran: null,
            date_ecran: null,
            date_modification: now,
        },
    });
    const raison = `Remplacé par le ${libellePC(pcNouveau)}`;
    await tx.affectationMateriel.create({
        data: {
            type_affectation: 'PC',
            id_materiels: ancien.id_materiels,
            id_n: null,
            nom_utilisateur: LIBELLE_STOCK,
            date_debut: now,
            motif: motif ? `${raison} — ${motif}` : raison,
            etat_remise: etat || null,
            ...auteur,
        },
    });
    await tracer(
        tx,
        ancien.id_materiels,
        `Affecté à : ${decrireBeneficiaire(ancien.id_n, ancien.utilisateur)}`,
        avecMotif(`Affecté à : ${LIBELLE_STOCK} (${raison.toLowerCase()})`, motif),
        auteur
    );
    return ancien.ecran_actuel;
};

/**
 * Échange de PC entre le titulaire de pcA et le bénéficiaire, titulaire de
 * pcB. Chacun garde son écran, son local et son équipe : seuls les PC
 * changent de mains. Aucune fiche « Sans poste » n'est créée.
 */
const echangerPC = async (tx, pcA, pcB, { nom, equipe, motif, etat_remise, commentaire }, now, auteur) => {
    await fermerAffectationEnCours(tx, { type_affectation: 'PC', id_materiels: { in: [pcA.id_materiels, pcB.id_materiels] } }, now);

    // Le matricule est unique : pcA le libère avant que pcB ne le prenne.
    await tx.materiels.update({ where: { id_materiels: pcA.id_materiels }, data: { id_n: null } });
    await tx.materiels.update({
        where: { id_materiels: pcB.id_materiels },
        data: {
            id_n: pcA.id_n,
            utilisateur: pcA.utilisateur,
            equipe: pcA.equipe,
            id_local: pcA.id_local,
            date_modification: now,
        },
    });
    const misAJour = await tx.materiels.update({
        where: { id_materiels: pcA.id_materiels },
        data: {
            id_n: pcB.id_n,
            utilisateur: nom,
            equipe: equipe?.trim() || pcB.equipe,
            id_local: pcB.id_local,
            date_modification: now,
        },
    });

    const echanges = [
        { pc: pcA, autre: pcB, id_n: pcB.id_n, nom, remise: { etat_remise, commentaire } },
        { pc: pcB, autre: pcA, id_n: pcA.id_n, nom: pcA.utilisateur, remise: {} },
    ];
    for (const { pc, autre, id_n, nom: beneficiaire, remise } of echanges) {
        const raison = `Échange avec le ${libellePC(autre)}`;
        await tx.affectationMateriel.create({
            data: {
                type_affectation: 'PC',
                id_materiels: pc.id_materiels,
                id_n,
                nom_utilisateur: beneficiaire,
                date_debut: now,
                motif: motif ? `${raison} — ${motif}` : raison,
                etat_remise: remise.etat_remise || null,
                commentaire: remise.commentaire || null,
                ...auteur,
            },
        });
        await tracer(
            tx,
            pc.id_materiels,
            `Affecté à : ${decrireBeneficiaire(pc.id_n, pc.utilisateur)}`,
            avecMotif(`Affecté à : ${decrireBeneficiaire(id_n, beneficiaire)} (${raison.toLowerCase()})`, motif),
            auteur
        );
    }

    // Les écrans restent sur le bureau de leur utilisateur : ils changent de
    // fiche poste. ecrans.id_materiels est unique, on les détache d'abord.
    const ecranA = pcA.ecran_actuel;
    const ecranB = pcB.ecran_actuel;
    if (ecranA || ecranB) {
        const ids = [ecranA, ecranB].filter(Boolean).map(e => e.id_ecran);
        await tx.ecran.updateMany({ where: { id_ecran: { in: ids } }, data: { id_materiels: null } });
        const ctx = { now, auteur, motif: 'Reste avec son utilisateur (échange de PC)' };
        if (ecranA) await deplacerEcran(tx, ecranA, pcB.id_materiels, 'AFFECTE', ctx);
        if (ecranB) await deplacerEcran(tx, ecranB, pcA.id_materiels, 'AFFECTE', ctx);
        await syncColonnesEcran(tx, pcA.id_materiels);
        await syncColonnesEcran(tx, pcB.id_materiels);
    }

    return misAJour;
};

/**
 * Réaffecte un PC (la fiche poste) à un autre bénéficiaire, ou le met en stock
 * si id_n est null. L'écran rattaché au poste suit le PC, sauf en cas de mise
 * en stock : l'écran part alors en stock. Dans les deux cas l'ancien titulaire
 * garde une fiche vide (est_vide), remplacée dès qu'un PC lui est réaffecté.
 * Ses mouvements de stock référencent son matricule (users.id_n) et ne
 * bougent pas.
 *
 * Si le bénéficiaire a déjà un PC, mode_conflit décide :
 * - 'refuser' (défaut) : erreur 409 ;
 * - 'stock'            : son ancien PC part en stock (état physique etat_ancien_pc
 *                        si fourni) ; son écran reste avec lui (sur le nouveau PC
 *                        si celui-ci n'en a pas, sinon en stock) ;
 * - 'echanger'         : son ancien PC part chez le titulaire actuel du PC
 *                        réaffecté ; chacun garde son écran et son local.
 */
export const affecterPC = async (tx, {
    id_materiels, id_n, utilisateur, equipe, id_local, motif, etat_remise, commentaire,
    mode_conflit = 'refuser', etat_ancien_pc,
}, auteurIdN) => {
    if (!MODES_CONFLIT_PC.includes(mode_conflit)) {
        throw new AffectationError(`Mode de conflit invalide : ${mode_conflit}.`);
    }
    if (etat_ancien_pc && !ETATS_PHYSIQUES.includes(etat_ancien_pc)) {
        throw new AffectationError(`État physique invalide : ${etat_ancien_pc}. Valeurs possibles : ${ETATS_PHYSIQUES.join(', ')}.`);
    }

    const materiel = await tx.materiels.findUnique({
        where: { id_materiels },
        include: { ecran_actuel: true },
    });
    if (!materiel || materiel.date_suppression) {
        throw new AffectationError('Matériel introuvable.', 404);
    }
    if (materiel.est_vide) {
        throw new AffectationError('Ce poste est vide : il n\'y a pas de PC à réaffecter.');
    }

    const cibleIdN = id_n ?? null;
    if (cibleIdN === materiel.id_n) {
        throw new AffectationError(cibleIdN ? 'Ce PC est déjà affecté à cet utilisateur.' : 'Ce PC est déjà en stock.');
    }

    let posteVide = null;
    let ancienPC = null;
    if (cibleIdN !== null) {
        const user = await tx.users.findUnique({
            where: { id_n: cibleIdN },
            select: { id_n: true, materiel: { include: { ecran_actuel: true } } },
        });
        if (!user) {
            throw new AffectationError(`Aucun utilisateur avec le matricule ${cibleIdN}.`, 404);
        }
        if (user.materiel?.est_vide) {
            posteVide = user.materiel;
        } else if (user.materiel) {
            ancienPC = user.materiel;
            if (mode_conflit === 'refuser') {
                throw new AffectationError(
                    `L'utilisateur ${cibleIdN} a déjà le poste ${ancienPC.code_pc || `#${ancienPC.id_materiels}`}. Choisissez de le mettre en stock ou de l'échanger.`,
                    409,
                    { id_materiels: ancienPC.id_materiels, code_pc: ancienPC.code_pc }
                );
            }
            if (mode_conflit === 'echanger' && materiel.id_n === null) {
                throw new AffectationError('Ce PC est en stock : il n\'y a personne avec qui échanger. Mettez l\'ancien PC en stock.');
            }
        }
    }

    const nom = cibleIdN === null ? LIBELLE_STOCK : utilisateur?.trim();
    if (!nom) {
        throw new AffectationError('Le nom du bénéficiaire est requis.');
    }
    const equipeFinale = cibleIdN === null ? LIBELLE_STOCK : (equipe?.trim() || materiel.equipe);

    const now = new Date();
    const auteur = await resoudreAuteur(tx, auteurIdN);
    const miseEnStock = cibleIdN === null;

    if (ancienPC && mode_conflit === 'echanger') {
        return echangerPC(tx, materiel, ancienPC, { nom, equipe, motif, etat_remise, commentaire }, now, auteur);
    }

    // Le matricule est unique : le poste vide ou l'ancien PC du bénéficiaire
    // doit le libérer avant le PC. Son écran est replacé plus bas.
    const ecranRepris = posteVide
        ? await supprimerPosteVide(tx, posteVide, now, auteur)
        : ancienPC
            ? await mettreAncienPCEnStock(tx, ancienPC, materiel, { now, auteur, motif, etat: etat_ancien_pc })
            : null;

    await fermerAffectationEnCours(tx, { type_affectation: 'PC', id_materiels }, now);

    // Un PC en stock est inactif ; il redevient actif quand il est réaffecté.
    // Son état physique (etat_pc) n'est pas touché.
    const statutPC = miseEnStock
        ? { est_actif: false }
        : materiel.id_n === null
            ? { est_actif: true }
            : {};

    const misAJour = await tx.materiels.update({
        where: { id_materiels },
        data: {
            id_n: cibleIdN,
            utilisateur: nom,
            equipe: equipeFinale,
            ...(id_local !== undefined ? { id_local } : {}),
            ...statutPC,
            date_modification: now,
        },
    });

    await tx.affectationMateriel.create({
        data: {
            type_affectation: 'PC',
            id_materiels,
            id_n: cibleIdN,
            nom_utilisateur: nom,
            date_debut: now,
            motif: motif || null,
            etat_remise: etat_remise || null,
            commentaire: commentaire || null,
            ...auteur,
        },
    });

    if (materiel.ecran_actuel) {
        if (miseEnStock) {
            await deplacerEcran(tx, materiel.ecran_actuel, null, 'EN_STOCK', { now, auteur, motif: 'PC mis en stock' });
            await syncColonnesEcran(tx, id_materiels);
        } else {
            await deplacerEcran(tx, materiel.ecran_actuel, id_materiels, 'AFFECTE', {
                now, auteur, motif: 'Suit le PC',
            });
        }
    }

    // L'écran du bénéficiaire (poste vide ou ancien PC) rejoint le PC s'il n'en
    // a pas, sinon part en stock.
    if (ecranRepris) {
        const versPC = !materiel.ecran_actuel;
        const origine = posteVide ? 'du poste vide' : `de l'ancien ${libellePC(ancienPC)}`;
        await deplacerEcran(tx, ecranRepris, versPC ? id_materiels : null, versPC ? 'AFFECTE' : 'EN_STOCK', {
            now, auteur, motif: versPC ? `Repris ${origine}` : (posteVide ? 'Poste vide remplacé' : `Écran ${origine} : le nouveau PC a déjà un écran`),
        });
        if (versPC) await syncColonnesEcran(tx, id_materiels);
    }

    const remplace = ancienPC ? ` (remplace le ${libellePC(ancienPC)})` : '';
    await tracer(
        tx,
        id_materiels,
        `Affecté à : ${decrireBeneficiaire(materiel.id_n, materiel.utilisateur)}`,
        avecMotif(`Affecté à : ${decrireBeneficiaire(cibleIdN, nom)}${remplace}`, motif),
        auteur
    );

    // L'utilisateur qui perd son PC (mise en stock ou réaffectation) garde une
    // fiche vide. Créée après la mise à jour du PC, qui libère son matricule.
    if (materiel.id_n) {
        const pc = `PC ${materiel.code_pc || `#${id_materiels}`}`;
        const description = miseEnStock
            ? `Poste vide : ${pc} mis en stock`
            : `Poste vide : ${pc} réaffecté à ${decrireBeneficiaire(cibleIdN, nom)}`;
        await creerPosteVide(tx, materiel, now, auteur, avecMotif(description, motif));
    }

    return misAJour;
};

/**
 * Déplace un écran vers un poste (id_materiels) ou le sort du parc actif
 * (id_materiels null + statut EN_STOCK / EN_REPARATION / REFORME).
 *
 * Si le poste cible a déjà un écran, mode_conflit décide :
 * - 'refuser' (défaut) : erreur 409 ;
 * - 'echanger'         : l'écran du poste cible part sur l'ancien poste de l'écran déplacé ;
 * - 'stock'            : l'écran du poste cible sort du parc actif, avec le statut
 *                        statut_ancien_ecran (EN_STOCK par défaut, EN_REPARATION, REFORME).
 *
 * L'écran déplacé peut venir d'un autre poste : ce poste se retrouve sans écran.
 */
export const affecterEcran = async (tx, {
    id_ecran, id_materiels, statut, mode_conflit = 'refuser', statut_ancien_ecran, motif, etat_remise, commentaire,
}, auteurIdN) => {
    if (statut_ancien_ecran && !STATUTS_HORS_POSTE.includes(statut_ancien_ecran)) {
        throw new AffectationError(`Statut invalide pour l'ancien écran : ${statut_ancien_ecran}.`);
    }

    const ecran = await tx.ecran.findUnique({ where: { id_ecran } });
    if (!ecran) {
        throw new AffectationError('Écran introuvable.', 404);
    }

    const cibleId = id_materiels ?? null;
    const statutFinal = cibleId ? 'AFFECTE' : (statut || 'EN_STOCK');
    if (!cibleId && !STATUTS_HORS_POSTE.includes(statutFinal)) {
        throw new AffectationError(`Statut invalide : ${statutFinal}.`);
    }
    if (cibleId === ecran.id_materiels && (cibleId !== null || statutFinal === ecran.statut)) {
        throw new AffectationError('L\'écran est déjà à cet emplacement.');
    }

    let ecranCible = null;
    if (cibleId) {
        const poste = await tx.materiels.findUnique({
            where: { id_materiels: cibleId },
            include: { ecran_actuel: true },
        });
        if (!poste || poste.date_suppression) {
            throw new AffectationError('Poste cible introuvable.', 404);
        }
        ecranCible = poste.ecran_actuel;
        if (ecranCible) {
            if (mode_conflit === 'refuser') {
                throw new AffectationError(
                    `Le poste cible a déjà l'écran ${ecranCible.code_ecran}.`,
                    409,
                    { conflit: { id_ecran: ecranCible.id_ecran, code_ecran: ecranCible.code_ecran } }
                );
            }
            if (!['echanger', 'stock'].includes(mode_conflit)) {
                throw new AffectationError(`Mode de conflit invalide : ${mode_conflit}.`);
            }
        }
    }

    const now = new Date();
    const auteur = await resoudreAuteur(tx, auteurIdN);
    const ctx = { now, auteur, motif, etat_remise, commentaire };
    const ancienPoste = ecran.id_materiels;

    // Libère d'abord le poste cible : ecrans.id_materiels est unique.
    if (ecranCible) {
        await tx.ecran.update({ where: { id_ecran: ecranCible.id_ecran }, data: { id_materiels: null } });
    }

    await deplacerEcran(tx, ecran, cibleId, statutFinal, ctx);

    if (ecranCible) {
        if (mode_conflit === 'echanger') {
            await deplacerEcran(tx, ecranCible, ancienPoste, ancienPoste ? 'AFFECTE' : 'EN_STOCK', {
                ...ctx, motif: `Échange avec l'écran ${ecran.code_ecran}`,
            });
        } else {
            await deplacerEcran(tx, ecranCible, null, statut_ancien_ecran || 'EN_STOCK', {
                ...ctx, motif: motif ? `Remplacé par l'écran ${ecran.code_ecran} — ${motif}` : `Remplacé par l'écran ${ecran.code_ecran}`,
            });
        }
    }

    if (ancienPoste) {
        await syncColonnesEcran(tx, ancienPoste);
        const remplacant = mode_conflit === 'echanger' && ecranCible ? ecranCible.code_ecran : null;
        await tracer(
            tx,
            ancienPoste,
            `Écran : ${ecran.code_ecran}`,
            avecMotif(remplacant ? `Écran : ${remplacant} (échange)` : 'Écran : aucun', motif),
            auteur
        );
    }
    if (cibleId) {
        await syncColonnesEcran(tx, cibleId);
        await tracer(
            tx,
            cibleId,
            `Écran : ${ecranCible?.code_ecran || 'aucun'}`,
            avecMotif(`Écran : ${ecran.code_ecran}`, motif),
            auteur
        );
    }

    return tx.ecran.findUnique({ where: { id_ecran } });
};

/**
 * Rattache au poste l'écran portant ce code (création ou reprise du stock).
 * Utilisé par la création de matériel et l'import Excel, qui ne connaissent
 * que le code. Un code vide ne touche pas à l'écran actuel du poste.
 */
export const rattacherEcranParCode = async (tx, id_materiels, { code_ecran, modele, date_ecran }, auteurIdN, motif) => {
    const code = typeof code_ecran === 'string' ? code_ecran.trim() : code_ecran ? String(code_ecran).trim() : '';
    if (!code) return null;

    let ecran = await tx.ecran.findUnique({ where: { code_ecran: code } });

    if (ecran && ecran.id_materiels === id_materiels) {
        const maj = {};
        if (modele !== undefined && modele !== null && modele !== ecran.modele) maj.modele = modele;
        if (date_ecran && (!ecran.date_ecran || new Date(date_ecran).getTime() !== ecran.date_ecran.getTime())) maj.date_ecran = date_ecran;
        if (Object.keys(maj).length > 0) {
            await tx.ecran.update({ where: { id_ecran: ecran.id_ecran }, data: maj });
            await syncColonnesEcran(tx, id_materiels);
        }
        return ecran;
    }

    if (ecran && ecran.id_materiels) {
        const poste = await tx.materiels.findUnique({ where: { id_materiels: ecran.id_materiels }, select: { id_n: true, utilisateur: true } });
        throw new AffectationError(
            `L'écran ${code} est déjà sur le poste de ${decrireBeneficiaire(poste?.id_n, poste?.utilisateur)}. Utilisez « Déplacer l'écran ».`,
            409
        );
    }

    if (!ecran) {
        ecran = await tx.ecran.create({
            data: { code_ecran: code, modele: modele || null, date_ecran: date_ecran || null, statut: 'EN_STOCK' },
        });
    }

    return affecterEcran(tx, { id_ecran: ecran.id_ecran, id_materiels, mode_conflit: 'stock', motif }, auteurIdN);
};

/**
 * Range en stock l'écran portant ce code (ligne « Stock » de l'import Excel),
 * en le créant s'il n'existe pas. Un écran en réparation ou réformé garde son
 * statut ; un écran posé sur un autre poste n'est pas déplacé (409).
 * id_materiels : le PC en stock de la même ligne, dont l'écran est détaché.
 */
export const rangerEcranParCode = async (tx, id_materiels, { code_ecran, modele, date_ecran }, auteurIdN, motif) => {
    const code = code_ecran ? String(code_ecran).trim() : '';
    if (!code) return null;

    const ecran = await tx.ecran.findUnique({ where: { code_ecran: code } });
    if (!ecran) {
        return tx.ecran.create({
            data: { code_ecran: code, modele: modele || null, date_ecran: date_ecran || null, statut: 'EN_STOCK' },
        });
    }

    if (ecran.id_materiels && ecran.id_materiels !== id_materiels) {
        const poste = await tx.materiels.findUnique({ where: { id_materiels: ecran.id_materiels }, select: { id_n: true, utilisateur: true } });
        throw new AffectationError(
            `L'écran ${code} est sur le poste de ${decrireBeneficiaire(poste?.id_n, poste?.utilisateur)} : il n'a pas été mis en stock. Utilisez « Déplacer l'écran ».`,
            409
        );
    }

    const maj = {};
    if (modele) maj.modele = modele;
    if (date_ecran) maj.date_ecran = date_ecran;
    if (Object.keys(maj).length > 0) {
        await tx.ecran.update({ where: { id_ecran: ecran.id_ecran }, data: maj });
    }
    return ecran.id_materiels
        ? affecterEcran(tx, { id_ecran: ecran.id_ecran, id_materiels: null, statut: 'EN_STOCK', motif }, auteurIdN)
        : ecran;
};

/**
 * Ouvre l'affectation PC initiale d'un poste qui vient d'être créé.
 */
export const ouvrirAffectationInitiale = async (tx, materiel, auteurIdN, motif = 'Création') => {
    const auteur = await resoudreAuteur(tx, auteurIdN);
    await tx.affectationMateriel.create({
        data: {
            type_affectation: 'PC',
            id_materiels: materiel.id_materiels,
            id_n: materiel.id_n ?? null,
            nom_utilisateur: materiel.utilisateur,
            date_debut: new Date(),
            motif,
            ...auteur,
        },
    });
};

// Fiche « Sans poste » : poste vide créé par la mise en stock ou la réaffectation.
const estSansPoste = (materiel) => materiel.est_vide;

/**
 * Suppression logique d'une fiche « Sans poste » (utilisateur parti) ou d'un
 * PC en stock (sortie d'inventaire) : ferme son affectation, envoie son écran
 * en stock et libère le matricule (materiels.id_n est unique). L'historique
 * est conservé. Un PC encore affecté doit d'abord être mis en stock.
 */
export const retirerPoste = async (tx, id_materiels, auteurIdN) => {
    const materiel = await tx.materiels.findUnique({
        where: { id_materiels },
        include: { ecran_actuel: true },
    });
    if (!materiel || materiel.date_suppression) {
        throw new AffectationError('Matériel introuvable.', 404);
    }
    const sansPoste = estSansPoste(materiel);
    if (materiel.id_n != null && !sansPoste) {
        throw new AffectationError(
            'Ce PC est affecté à un utilisateur : mettez-le d\'abord en stock (« Réaffecter le PC » > « Mettre en stock »), puis supprimez-le.'
        );
    }

    const now = new Date();
    const auteur = await resoudreAuteur(tx, auteurIdN);

    const libelle = sansPoste ? 'Fiche « Sans poste » supprimée' : 'PC sorti de l\'inventaire';

    if (materiel.ecran_actuel) {
        await deplacerEcran(tx, materiel.ecran_actuel, null, 'EN_STOCK', { now, auteur, motif: libelle });
    }
    await fermerAffectationEnCours(tx, { type_affectation: 'PC', id_materiels }, now);

    await tx.materiels.update({
        where: { id_materiels },
        data: {
            est_actif: false,
            date_suppression: now,
            id_n: null,
            ecran: null,
            code_ecran: null,
            date_ecran: null,
        },
    });

    await tracer(
        tx,
        id_materiels,
        sansPoste ? `Sans poste : ${decrireBeneficiaire(materiel.id_n, materiel.utilisateur)}` : `Affecté à : ${LIBELLE_STOCK}`,
        libelle,
        auteur
    );
    return { sansPoste, id_n: materiel.id_n };
};

/**
 * Restaure en stock un PC sorti de l'inventaire. Une fiche « Sans poste » ne
 * se restaure pas : on réaffecte un PC à l'utilisateur, qui reste dans la
 * liste des bénéficiaires. Le PC revient sans écran ni bénéficiaire.
 */
export const restaurerPC = async (tx, id_materiels, auteurIdN) => {
    const materiel = await tx.materiels.findUnique({ where: { id_materiels } });
    if (!materiel || !materiel.date_suppression) {
        throw new AffectationError('Matériel introuvable dans la corbeille.', 404);
    }
    if (materiel.est_vide) {
        throw new AffectationError(
            'Une fiche « Sans poste » ne se restaure pas : réaffectez un PC à l\'utilisateur (« Réaffecter le PC »).'
        );
    }

    // Son code a pu être donné à un autre PC entre-temps
    const dejaPris = await codePcDejaPris(tx, materiel.code_pc, id_materiels);
    if (dejaPris) throw new AffectationError(`Restauration impossible. ${dejaPris}`, 409);

    const now = new Date();
    const auteur = await resoudreAuteur(tx, auteurIdN);

    const restaure = await tx.materiels.update({
        where: { id_materiels },
        data: {
            date_suppression: null,
            id_n: null,
            utilisateur: LIBELLE_STOCK,
            equipe: LIBELLE_STOCK,
            est_actif: false,
            date_modification: now,
        },
    });

    await tx.affectationMateriel.create({
        data: {
            type_affectation: 'PC',
            id_materiels,
            id_n: null,
            nom_utilisateur: LIBELLE_STOCK,
            date_debut: now,
            motif: 'Restauré depuis la corbeille',
            ...auteur,
        },
    });

    await tracer(tx, id_materiels, 'Supprimé', 'Restauré en stock', auteur);
    return restaure;
};

/**
 * Deux affectations simultanées du même PC / écran : la seconde transaction
 * bute sur un index unique (affectations_materiels_*_en_cours_key,
 * materiels_id_n_key, ecrans_id_materiels_key...) ou sur un conflit
 * d'écriture. On renvoie alors une AffectationError 409 lisible au lieu du
 * message Prisma brut. Renvoie null si l'erreur n'est pas un tel conflit.
 */
export const conflitConcurrent = (error) => {
    if (error?.code !== 'P2002' && error?.code !== 'P2034') return null;
    const cible = JSON.stringify(error.meta || {}).toLowerCase();
    const objet = cible.includes('ecran') ? 'Cet écran' : 'Ce matériel';
    return new AffectationError(
        `${objet} vient d'être affecté par quelqu'un d'autre, rechargez la page et réessayez.`,
        409
    );
};

/**
 * Réponse HTTP uniforme pour les erreurs du service.
 */
export const repondreErreurAffectation = (res, error) => {
    const conflit = conflitConcurrent(error);
    if (conflit) {
        console.warn('Conflit d\'affectation concurrente:', error.code, error.meta);
        return res.status(conflit.status).json({ error: conflit.message });
    }
    if (error instanceof AffectationError) {
        return res.status(error.status).json({ error: error.message, ...(error.details || {}) });
    }
    // Détail technique (message Prisma, chemins du serveur) dans les logs uniquement
    console.error('Erreur affectation:', error);
    return res.status(500).json({ error: "Erreur interne lors de l'affectation." });
};
