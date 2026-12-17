// Code PC et code écran : ils identifient l'équipement sur son étiquette QR
// (/m/<code PC>, /e/<code écran>). Majuscules et espaces autour ne comptent pas.
// Le code écran est unique en base ; l'unicité du code PC est vérifiée ici.

const cle = (code) => String(code ?? '').trim().toLowerCase();

/** Postes de l'inventaire qui portent ce code (hors fiches supprimées et « Sans poste »). */
export const postesParCode = async (db, code) => {
    if (!cle(code)) return [];
    const candidats = await db.materiels.findMany({
        where: { code_pc: { equals: String(code).trim(), mode: 'insensitive' }, date_suppression: null, est_vide: false },
        select: { id_materiels: true, code_pc: true, id_n: true, utilisateur: true },
        orderBy: { id_materiels: 'asc' },
    });
    // « insensitive » passe par ILIKE, où « _ » remplace n'importe quel caractère
    return candidats.filter((p) => cle(p.code_pc) === cle(code));
};

/** Message d'erreur si un autre poste porte déjà ce code, sinon null. */
export const codePcDejaPris = async (db, code, saufIdMateriels = null) => {
    const autre = (await postesParCode(db, code)).find((p) => p.id_materiels !== saufIdMateriels);
    if (!autre) return null;
    const ou = autre.id_n === null ? 'en stock' : `affecté à ${autre.id_n} - ${autre.utilisateur}`;
    return `Le code PC ${autre.code_pc} est déjà utilisé (PC ${ou}). Chaque PC doit avoir son propre code.`;
};

/** Message d'erreur si un autre écran porte déjà ce code (majuscules ignorées), sinon null. */
export const codeEcranDejaPris = async (db, code, saufIdEcran = null) => {
    const candidats = await db.ecran.findMany({
        where: { code_ecran: { equals: String(code).trim(), mode: 'insensitive' } },
        select: { id_ecran: true, code_ecran: true },
    });
    const autre = candidats.find((e) => e.id_ecran !== saufIdEcran && cle(e.code_ecran) === cle(code));
    return autre ? `Le code écran ${autre.code_ecran} est déjà utilisé. Chaque écran doit avoir son propre code.` : null;
};

// Référence d'étiquette : le code d'abord ; sinon l'identifiant de la fiche
// (poste sans code, étiquettes imprimées avant l'usage des codes).
const commeIdentifiant = (reference) => (/^\d{1,9}$/.test(reference.trim()) ? parseInt(reference, 10) : null);

/** @returns {Promise<{ id: number|null, doublon?: boolean }>} */
export const resoudrePoste = async (db, reference) => {
    const postes = await postesParCode(db, reference);
    if (postes.length > 1) return { id: null, doublon: true };
    return { id: postes[0]?.id_materiels ?? commeIdentifiant(reference) };
};

/** @returns {Promise<number|null>} id_ecran */
export const resoudreEcran = async (db, reference) => {
    const candidats = await db.ecran.findMany({
        where: { code_ecran: { equals: reference.trim(), mode: 'insensitive' } },
        select: { id_ecran: true, code_ecran: true },
    });
    // Deux codes ne différant que par la casse : l'écriture exacte l'emporte
    const ecran = candidats.find((e) => e.code_ecran === reference.trim())
        ?? candidats.find((e) => cle(e.code_ecran) === cle(reference));
    return ecran?.id_ecran ?? commeIdentifiant(reference);
};
