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

// PC à compléter : sans code, hors fiches « Sans poste » et supprimées
const SANS_CODE = { date_suppression: null, est_vide: false, OR: [{ code_pc: null }, { code_pc: '' }] };
const SELECT_SANS_CODE = {
    id_materiels: true,
    id_n: true,
    utilisateur: true,
    local: { select: { nom_local: true } },
    marque: { select: { nom_marque: true } },
};

/** PC sans code répondant à `where` (filtre de société, liste d'identifiants…). */
const pcSansCode = (db, where = {}) => db.materiels.findMany({
    where: { AND: [SANS_CODE, where] },
    select: SELECT_SANS_CODE,
    orderBy: { id_materiels: 'asc' },
});

/** Codes déjà pris : PC (fiches supprimées comprises) et écrans. */
const codesPris = async (db) => {
    const [pcs, ecrans] = await Promise.all([
        db.materiels.findMany({ where: { code_pc: { not: null } }, select: { code_pc: true } }),
        db.ecran.findMany({ select: { code_ecran: true } }),
    ]);
    return [...pcs.map((p) => p.code_pc), ...ecrans.map((e) => e.code_ecran)];
};

/** Code proposé pour un PC, ou la raison pour laquelle il faut le saisir. */
const proposer = (pc, codes) => {
    const nomLocal = pc.local?.nom_local?.trim();
    const plage = plageDuLocal(nomLocal);
    if (!nomLocal) return { code_pc: null, raison: 'Local non renseigné : choisissez le local du PC ou saisissez le code.' };
    if (!plage) return { code_pc: null, raison: `Le local ${nomLocal} n'a pas de plage de codes : saisissez le code.` };
    const prefixe = prefixeMarque(pc.marque?.nom_marque);
    if (!prefixe) return { code_pc: null, raison: 'Marque non renseignée : complétez la marque du PC ou saisissez le code.' };
    const numero = prochainNumero(codes, plage);
    if (numero === null) {
        return { code_pc: null, raison: `La plage de ${nomLocal} (${plage.debut}-${plage.fin}) est pleine : saisissez le code.` };
    }
    return { code_pc: `PCP-${prefixe}-${String(numero).padStart(4, '0')}-${plage.suffixe}`, raison: null };
};

/** Propositions dans l'ordre des PC : chaque code proposé compte pour le suivant. */
const proposerTous = (pcs, codesExistants) => {
    const codes = [...codesExistants];
    return pcs.map((pc) => {
        const proposition = proposer(pc, codes);
        if (proposition.code_pc) codes.push(proposition.code_pc);
        return {
            id_materiels: pc.id_materiels,
            id_n: pc.id_n,
            utilisateur: pc.utilisateur,
            nom_local: pc.local?.nom_local ?? null,
            ...proposition,
        };
    });
};

/**
 * Aperçu, sans rien enregistrer : PC sans code répondant à `where`, avec le
 * code qu'ils recevraient ou la raison pour laquelle il faut le saisir.
 */
export const proposerCodesPc = async (db, where = {}) => proposerTous(await pcSansCode(db, where), await codesPris(db));

/**
 * Donne un code aux PC listés qui n'en ont pas (fiches « Sans poste » et
 * supprimées exclues). À appeler dans une transaction : le verrou est relâché
 * à sa fin. @returns {Promise<Array<{ id_materiels, code_pc, utilisateur, ... }>>} codes attribués
 */
export const attribuerCodesPc = async (tx, idsMateriels) => {
    if (!idsMateriels.length) return [];
    // Verrou d'abord : un PC complété entre-temps n'est plus « sans code »
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VERROU_CODE_PC})`;
    const pcs = await pcSansCode(tx, { id_materiels: { in: idsMateriels } });
    if (!pcs.length) return [];
    const attribues = proposerTous(pcs, await codesPris(tx)).filter((p) => p.code_pc);
    for (const { id_materiels, code_pc } of attribues) {
        await tx.materiels.update({ where: { id_materiels }, data: { code_pc } });
    }
    return attribues;
};
