// État du parc : lit le texte libre « caracteristiques » d'un PC
// (ex. « DELL Latitude 5500 / i5-8365U (8e gén) / 8Go RAM / 250Go SSD + 1To HDD »)
// et en déduit une priorité de renouvellement.
//
// Règles (Windows 11 exige un Intel de 8e génération ou plus, un AMD Ryzen 2000 ou plus) :
//   remplacer          : Intel 5e génération ou plus ancien, ou 4 Go de RAM ou moins
//   remplacer_ensuite  : Intel 6e ou 7e génération
//   migrer_win11       : processeur compatible, mais encore sous Windows 10
//                        (plus de mises à jour de sécurité depuis octobre 2025)
//   mettre_a_niveau    : processeur compatible, mais SSD <= 128 Go ou RAM < 8 Go
//   a_completer        : processeur non identifié dans la fiche
//   ok                 : le reste

export const PRIORITES = ['remplacer', 'remplacer_ensuite', 'migrer_win11', 'mettre_a_niveau', 'a_completer', 'ok'];

// Valeurs du champ « systeme » d'une fiche matériel (NULL = non renseigné).
export const SYSTEMES = ['Windows 10', 'Windows 11', 'Autre'];
export const WINDOWS_10 = 'Windows 10';
export const WINDOWS_11 = 'Windows 11';
export const SYSTEME_AUTRE = 'Autre';

// Valeur libre (import Excel : « Win 10 », « W11 », « Windows 10 Pro »,
// « Linux »...) ramenée à une valeur de SYSTEMES ; null si vide.
export const normaliserSysteme = (valeur) => {
    const texte = valeur === undefined || valeur === null ? '' : String(valeur).trim();
    if (!texte) return null;
    const exacte = SYSTEMES.find(s => s.toLowerCase() === texte.toLowerCase());
    if (exacte) return exacte;
    const version = texte.match(/^(?:(?:microsoft\s*)?(?:windows|win|w)\s*-?\s*)?(10|11)\b/i);
    if (version) return version[1] === '10' ? WINDOWS_10 : WINDOWS_11;
    return SYSTEME_AUTRE;
};

// Intel de 12e génération ou plus : vendu avec Windows 11 (fin 2021 et après).
export const GENERATION_LIVREE_WIN11 = 12;

export const SEUIL_SSD_GO = 128;
export const SEUIL_RAM_GO = 8;
export const RAM_CRITIQUE_GO = 4;

export const ordinal = (n) => (n === 1 ? '1re' : `${n}e`);

const versGo = (valeur, unite) => {
    const n = parseFloat(String(valeur).replace(',', '.'));
    if (Number.isNaN(n)) return null;
    return /^t/i.test(unite) ? Math.round(n * 1000) : Math.round(n);
};

// Somme des disques d'un type (« 250Go SSD + 256 Go SSD » = 506).
const lireDisques = (texte, motsCles) => {
    const unite = '(go|gb|to|tb)';
    const apres = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${unite}\\s*(?:${motsCles})`, 'gi');
    const avant = new RegExp(`(?:${motsCles})\\s*(?:de\\s*)?(\\d+(?:[.,]\\d+)?)\\s*${unite}`, 'gi');
    let total = null;
    for (const re of [apres, avant]) {
        for (const m of texte.matchAll(re)) {
            const go = versGo(m[1], m[2]);
            if (go !== null) total = (total ?? 0) + go;
        }
        if (total !== null) return total;
    }
    return null;
};

// Génération d'un Intel Core à partir du numéro de modèle :
// 520M -> 1, 8365U -> 8, 1135G7 -> 11, 10210U -> 10, 12450H -> 12.
const generationDepuisModele = (modele) => {
    if (modele.length === 3) return 1;
    if (modele.length === 5) return parseInt(modele.slice(0, 2), 10);
    if (modele.length === 4) {
        return modele[0] === '1' ? parseInt(modele.slice(0, 2), 10) : parseInt(modele[0], 10);
    }
    return null;
};

const lireProcesseur = (texte) => {
    const amd = texte.match(/\b(?:amd|ryzen)\b[^/]*?\b(\d)(\d{3})[a-z]*\b/i);
    if (amd) return { marque: 'AMD', generation: null, serie_amd: parseInt(amd[1], 10) };
    if (/\b(?:amd|ryzen)\b/i.test(texte)) return { marque: 'AMD', generation: null, serie_amd: null };

    // i5-8365U, i7 10510U, i3 M 370
    const modele = texte.match(/\bi[3579]\s*-?\s*(?:m\s*)?(\d{3,5})[a-z]{0,2}\d?\b/i);
    if (modele) {
        const generation = generationDepuisModele(modele[1]);
        if (generation) return { marque: 'Intel', generation };
    }
    // « 8e gén », « 4em Gen », « 13em Gen », « 7 Gen », « 8ème génération »
    const gen = texte.match(/\b(\d{1,2})\s*(?:e|è|em|eme|ème|er|ère)?\s*(?:gen|gén)/i)
        // « i5 8eme » sans le mot « Gen »
        || texte.match(/\bi[3579]\s+(\d{1,2})\s*(?:e|è|em|eme|ème)\b/i);
    if (gen) return { marque: 'Intel', generation: parseInt(gen[1], 10) };

    return { marque: null, generation: null };
};

export const analyserCaracteristiques = (caracteristiques) => {
    const texte = typeof caracteristiques === 'string' ? caracteristiques : '';
    const ram = texte.match(/(\d+)\s*(?:go|gb)\s*(?:de\s*)?(?:ram|ddr\d?)\b/i);
    return {
        ...lireProcesseur(texte),
        ram_go: ram ? parseInt(ram[1], 10) : null,
        ssd_go: lireDisques(texte, 'ssd|nvme|m\\.2'),
        hdd_go: lireDisques(texte, 'hdd|disque dur'),
    };
};

// true / false, ou null si le processeur n'est pas identifiable.
const compatibleWindows11 = ({ marque, generation, serie_amd }) => {
    if (marque === 'Intel' && generation) return generation >= 8;
    if (marque === 'AMD' && serie_amd) return serie_amd >= 2;
    return null;
};

// Système probable d'un PC dont le champ « systeme » est vide, d'après son
// processeur : un Intel de 12e génération ou plus est livré sous Windows 11 ;
// tous les autres (non compatibles, Intel 8e à 11e, AMD, processeur non
// identifié) sont considérés sous Windows 10 jusqu'à saisie contraire.
export const deduireSysteme = (analyse) =>
    (analyse.marque === 'Intel' && analyse.generation >= GENERATION_LIVREE_WIN11 ? WINDOWS_11 : WINDOWS_10);

// systeme : valeur du champ de la fiche (null = non renseigné, déduit du processeur).
export const evaluerPC = (analyse, systeme = null) => {
    const raisons = [];
    const win11 = compatibleWindows11(analyse);
    const { marque, generation, ram_go, ssd_go } = analyse;
    const systemeEffectif = systeme ?? deduireSysteme(analyse);
    const sousWindows10 = systemeEffectif === WINDOWS_10;

    if (win11 === false) {
        raisons.push(marque === 'Intel'
            ? `Processeur Intel ${ordinal(generation)} génération, non pris en charge par Windows 11`
            : 'Processeur AMD non pris en charge par Windows 11');
    }
    if (sousWindows10) {
        raisons.push(win11 === true
            ? 'Encore sous Windows 10, plus mis à jour : migration gratuite vers Windows 11 possible'
            : 'Sous Windows 10, plus mis à jour');
    }
    if (ram_go !== null && ram_go < SEUIL_RAM_GO) raisons.push(`${ram_go} Go de RAM`);
    if (ssd_go !== null && ssd_go <= SEUIL_SSD_GO) raisons.push(`SSD de ${ssd_go} Go`);
    if (win11 === null) raisons.push('Processeur non identifié dans les caractéristiques');

    let priorite;
    if ((marque === 'Intel' && generation && generation <= 5) || (ram_go !== null && ram_go <= RAM_CRITIQUE_GO)) {
        priorite = 'remplacer';
    } else if (win11 === false) {
        priorite = 'remplacer_ensuite';
    } else if (win11 === null) {
        priorite = 'a_completer';
    } else if (sousWindows10) {
        priorite = 'migrer_win11';
    } else if ((ssd_go !== null && ssd_go <= SEUIL_SSD_GO) || (ram_go !== null && ram_go < SEUIL_RAM_GO)) {
        priorite = 'mettre_a_niveau';
    } else {
        priorite = 'ok';
    }

    return {
        priorite,
        raisons,
        compatible_win11: win11,
        systeme: systemeEffectif,
        systeme_deduit: systeme === null,
    };
};

// Libellé du groupe « processeur » du graphique.
export const groupeProcesseur = ({ marque, generation }) => {
    if (marque === 'Intel' && generation) return `Intel ${ordinal(generation)}`;
    if (marque === 'AMD') return 'AMD';
    return 'Non identifié';
};

const ordreGroupe = (groupe) => {
    const m = groupe.match(/^Intel (\d+)(?:re|e)$/);
    if (m) return parseInt(m[1], 10);
    return groupe === 'AMD' ? 100 : 200;
};

/**
 * postes : [{ id_materiels, id_n, utilisateur, code_pc, equipe, caracteristiques, systeme }]
 * Retourne les postes évalués, le résumé et la répartition par processeur.
 * Chaque poste porte le système retenu (saisi, sinon déduit : systeme_deduit).
 */
export const construireEtatParc = (postes) => {
    const evalues = postes.map((p) => {
        const analyse = analyserCaracteristiques(p.caracteristiques);
        return { ...p, ...analyse, ...evaluerPC(analyse, p.systeme ?? null), groupe: groupeProcesseur(analyse) };
    });

    const parPriorite = Object.fromEntries(PRIORITES.map(p => [p, 0]));
    const groupes = new Map();
    for (const pc of evalues) {
        parPriorite[pc.priorite] += 1;
        if (!groupes.has(pc.groupe)) {
            groupes.set(pc.groupe, { groupe: pc.groupe, total: 0, ...Object.fromEntries(PRIORITES.map(p => [p, 0])) });
        }
        const g = groupes.get(pc.groupe);
        g.total += 1;
        g[pc.priorite] += 1;
    }

    return {
        total: evalues.length,
        indicateurs: {
            non_compatibles_win11: evalues.filter(pc => pc.compatible_win11 === false).length,
            sous_windows10: evalues.filter(pc => pc.systeme === WINDOWS_10).length,
            ssd_petit: evalues.filter(pc => pc.ssd_go !== null && pc.ssd_go <= SEUIL_SSD_GO).length,
            ram_faible: evalues.filter(pc => pc.ram_go !== null && pc.ram_go <= RAM_CRITIQUE_GO).length,
            a_completer: parPriorite.a_completer,
        },
        par_priorite: parPriorite,
        par_processeur: [...groupes.values()].sort((a, b) => ordreGroupe(a.groupe) - ordreGroupe(b.groupe)),
        postes: evalues
            .map(({ serie_amd, ...pc }) => pc)
            .sort((a, b) => PRIORITES.indexOf(a.priorite) - PRIORITES.indexOf(b.priorite)
                || (a.generation ?? 99) - (b.generation ?? 99)
                || (a.id_n ?? Infinity) - (b.id_n ?? Infinity)),
    };
};
