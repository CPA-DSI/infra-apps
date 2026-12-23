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

// --- Code PC attribué automatiquement -------------------------------------
// Format du parc : PCP-<2 lettres de la marque>-<numéro sur 4 chiffres>-<société>,
// par exemple PCP-HP-0141-CPA. Chaque site a sa plage de numéros ; un local
// absent de cette liste (RESERVE ET HS…) ne reçoit pas de code automatique.
export const PLAGES_CODE_PC = {
    MADAFIT: { debut: 1, fin: 299, suffixe: 'CPA' },
    BNI: { debut: 300, fin: 499, suffixe: 'RFC' },
    MATURA: { debut: 500, fin: 799, suffixe: 'CPA' },
    ANTSIRABE: { debut: 800, fin: 1199, suffixe: 'CPA' },
};

// Verrou des attributions : deux ajouts simultanés ne prennent pas le même numéro
const VERROU_CODE_PC = 734001;

const sansAccents = (texte) => String(texte ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Plage du local (nom libre, majuscules et accents ignorés), ou null. */
export const plageDuLocal = (nomLocal) => PLAGES_CODE_PC[sansAccents(nomLocal).trim().toUpperCase()] ?? null;

/** 'HP' pour HP, 'DE' pour DELL, 'LE' pour LENOVO… ; null sans marque exploitable. */
export const prefixeMarque = (nomMarque) => {
    const lettres = sansAccents(nomMarque).toUpperCase().replace(/[^A-Z]/g, '');
    return lettres.length >= 2 ? lettres.slice(0, 2) : null;
};

/**
 * Numéro suivant le plus grand déjà pris dans la plage (codes PC, y compris des
 * fiches supprimées, et codes écran) : un numéro n'est jamais réattribué, une
 * ancienne étiquette ne peut donc pas désigner un autre PC. null si la plage est pleine.
 */
export const prochainNumero = (codes, plage) => {
    const motif = new RegExp(`^[A-Z]+-[A-Z]+-(\\d{4})-${plage.suffixe}$`, 'i');
    let max = plage.debut - 1;
    for (const code of codes) {
        const n = Number(motif.exec(String(code ?? '').trim())?.[1]);
        if (n >= plage.debut && n <= plage.fin && n > max) max = n;
    }
    return max < plage.fin ? max + 1 : null;
};

/**
 * Donne un code aux PC listés qui n'en ont pas (fiches « Sans poste » et
 * supprimées exclues). À appeler dans une transaction : le verrou est relâché
 * à sa fin. @returns {Promise<Array<{ id_materiels, code_pc, utilisateur }>>} codes attribués
 */
export const attribuerCodesPc = async (tx, idsMateriels) => {
    if (!idsMateriels.length) return [];
    const sansCode = await tx.materiels.findMany({
        where: {
            id_materiels: { in: idsMateriels },
            date_suppression: null,
            est_vide: false,
            OR: [{ code_pc: null }, { code_pc: '' }],
        },
        select: {
            id_materiels: true,
            utilisateur: true,
            local: { select: { nom_local: true } },
            marque: { select: { nom_marque: true } },
        },
        orderBy: { id_materiels: 'asc' },
    });
    if (!sansCode.length) return [];

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VERROU_CODE_PC})`;
    const [pcs, ecrans] = await Promise.all([
        tx.materiels.findMany({ where: { code_pc: { not: null } }, select: { code_pc: true } }),
        tx.ecran.findMany({ select: { code_ecran: true } }),
    ]);
    const codes = [...pcs.map((p) => p.code_pc), ...ecrans.map((e) => e.code_ecran)];

    const attribues = [];
    for (const pc of sansCode) {
        const plage = plageDuLocal(pc.local?.nom_local);
        const prefixe = prefixeMarque(pc.marque?.nom_marque);
        if (!plage || !prefixe) continue;
        const numero = prochainNumero(codes, plage);
        if (numero === null) continue;
        const code_pc = `PCP-${prefixe}-${String(numero).padStart(4, '0')}-${plage.suffixe}`;
        await tx.materiels.update({ where: { id_materiels: pc.id_materiels }, data: { code_pc } });
        codes.push(code_pc);
        attribues.push({ id_materiels: pc.id_materiels, code_pc, utilisateur: pc.utilisateur });
    }
    return attribues;
};
