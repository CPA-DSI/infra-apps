// Disques SSD / HDD du parc, lus dans les caractéristiques des PC avec la même
// analyse que l'état du parc (cf. etatParcService.analyserCaracteristiques).
// Un disque de « 0 Go » compte comme absent.
//
// Capacités (rang) : le SSD est le premier disque ; le HDD d'un PC qui a aussi
// un SSD est le second disque ; le HDD d'un PC sans SSD est son premier disque
// (« HDD comme disque principal »).

import { analyserCaracteristiques } from './etatParcService.js';

// Au-delà, la capacité est sans doute une faute de frappe (« 500To HDD ») :
// elle est signalée et n'est pas comptée dans les capacités.
export const CAPACITE_MAX_GO = { SSD: 8000, HDD: 20000 };

export const CONFIGURATIONS = ['ssd_seul', 'ssd_hdd', 'hdd_seul', 'inconnue'];

export const libelleCapacite = (go) => (go >= 1000 ? `${String(go / 1000).replace('.', ',')} To` : `${go} Go`);

const ORDRE_CAPACITES = ['SSD-premier', 'HDD-premier', 'HDD-second'];

const configuration = (ssd, hdd) => {
    if (ssd && hdd) return 'ssd_hdd';
    if (ssd) return 'ssd_seul';
    if (hdd) return 'hdd_seul';
    return 'inconnue';
};

/**
 * postes : [{ id_materiels, id_n, utilisateur, code_pc, equipe, caracteristiques }]
 */
export const construireDisques = (postes) => {
    const evalues = postes.map((p) => {
        const { ssd_go, hdd_go } = analyserCaracteristiques(p.caracteristiques);
        const a_verifier = [];
        const verifier = (type, go) => {
            if (go !== null && go > CAPACITE_MAX_GO[type]) {
                a_verifier.push(`${type} de ${libelleCapacite(go)} : capacité improbable, à vérifier`);
                return true;
            }
            return false;
        };
        const ssdDouteux = verifier('SSD', ssd_go);
        const hddDouteux = verifier('HDD', hdd_go);
        return {
            ...p,
            ssd_go,
            hdd_go,
            // Le disque est présent même si sa capacité est douteuse.
            configuration: configuration(ssd_go !== null, hdd_go !== null),
            ssd_douteux: ssdDouteux,
            hdd_douteux: hddDouteux,
            a_verifier,
        };
    });

    const configurations = Object.fromEntries(CONFIGURATIONS.map(c => [c, 0]));
    const capacites = new Map();
    const ajouterCapacite = (type, rang, go) => {
        const cle = `${type}-${rang}-${go}`;
        if (!capacites.has(cle)) {
            capacites.set(cle, { type, rang, capacite_go: go, libelle: `${type} ${libelleCapacite(go)}`, pc: 0 });
        }
        capacites.get(cle).pc += 1;
    };

    for (const pc of evalues) {
        configurations[pc.configuration] += 1;
        if (pc.ssd_go !== null && !pc.ssd_douteux) ajouterCapacite('SSD', 'premier', pc.ssd_go);
        if (pc.hdd_go !== null && !pc.hdd_douteux) ajouterCapacite('HDD', pc.ssd_go !== null ? 'second' : 'premier', pc.hdd_go);
    }

    const ssd = evalues.filter(pc => pc.ssd_go !== null).length;
    const hdd = evalues.filter(pc => pc.hdd_go !== null).length;

    return {
        total_pc: evalues.length,
        indicateurs: {
            ssd,
            hdd,
            disques: ssd + hdd,
            a_verifier: evalues.filter(pc => pc.a_verifier.length > 0).length,
            hdd_principal: configurations.hdd_seul,
        },
        configurations,
        // SSD, puis HDD premier disque, puis HDD second disque ; par capacité.
        capacites: [...capacites.values()].sort((a, b) =>
            ORDRE_CAPACITES.indexOf(`${a.type}-${a.rang}`) - ORDRE_CAPACITES.indexOf(`${b.type}-${b.rang}`)
            || a.capacite_go - b.capacite_go),
        postes: evalues.sort((a, b) => (a.id_n ?? Infinity) - (b.id_n ?? Infinity)),
    };
};
