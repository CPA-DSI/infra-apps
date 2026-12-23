// services/importService.js
// Import Excel de l'inventaire des matériels (POST /api/import) : création des
// marques, locaux et utilisateurs manquants, écriture groupée des matériels,
// puis ouverture des affectations et rattachement des écrans.
import prisma from '../prismaClient.js';
import { SITES_CPA, societeDuSite } from './societeService.js';
import { attribuerCodesPc } from './codeEquipementService.js';
import { describeRowError } from '../middleware/errorHandler.js';
import { genererMotDePasse, hacherMotDePasse } from './motDePasseService.js';
import { encryptSecret } from './passMailCrypto.js';
import {
    ETAT_PAR_DEFAUT, ETATS_STATUT_RETIRES, LIBELLE_STOCK, ouvrirAffectationInitiale, rangerEcranParCode, rattacherEcranParCode,
} from './affectationService.js';
import { analyserCaracteristiques, deduireSysteme, normaliserSysteme } from './etatParcService.js';
import {
    validateDate,
    convertBoolean,
    cleanString,
    truncate,
    findFieldValue,
    extractMarqueFromCaracteristiques,
    extractSiteFromItem,
} from './importParsing.js';

export class ImportError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = 'ImportError';
        this.status = status;
    }
}

// Système d'une fiche importée sans colonne Système, déduit de son processeur.
const systemeDeduit = (data) => deduireSysteme(analyserCaracteristiques(data.caracteristiques));

// « Stock », « STOCK », « En stock », « Stock RFC »… : libellé d'un PC en stock,
// pas une personne. Majuscules, accents et espaces ne comptent pas.
export const estLibelleStock = (valeur) => {
    if (typeof valeur !== 'string') return false;
    const texte = valeur.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
    const stock = LIBELLE_STOCK.toLowerCase();
    return texte === stock || texte === `en ${stock}` || texte.startsWith(`${stock} `);
};

// Forme comparable d'un code PC (la casse et les espaces autour ne comptent pas).
const cleCodePC = (code) => code.trim().toLowerCase();

// Génère un id_n via la séquence PostgreSQL dédiée (users_id_n_auto_seq),
// ce qui garantit l'atomicité entre imports concurrents contrairement à un
// calcul applicatif MAX(id_n)+1. La séquence ignore les matricules saisis à la
// main ou lus dans un fichier : un numéro déjà pris est passé, sinon la ligne
// écraserait la fiche de son titulaire.
const generateIdN = async (estReserve) => {
    for (;;) {
        const [{ next_id }] = await prisma.$queryRaw`SELECT nextval('users_id_n_auto_seq') AS next_id`;
        const id_n = Number(next_id);
        if (estReserve(id_n)) continue;
        // Compte créé depuis le début de l'import
        if (await prisma.users.findUnique({ where: { id_n }, select: { id_n: true } })) continue;
        return id_n;
    }
};

// Matricule d'une ligne, uniquement depuis une colonne matricule. Pas de repli
// sur « la première valeur numérique de la ligne » (id_local, année... pouvaient
// être pris pour un matricule et écraser la fiche d'un autre utilisateur).
// brut : valeur lue, pour signaler un matricule invalide (id_n null ou incorrect).
const CLES_MATRICULE = ['n° matricule', 'n°matricule', 'matricule', 'id_n', 'idn'];
const lireMatricule = (item) => {
    let brut = null;
    for (const key of Object.keys(item)) {
        if (!CLES_MATRICULE.includes(key.toLowerCase())) continue;
        const value = item[key];
        if (value === undefined || value === null || value === '') continue;
        brut = value;
        if (typeof value === 'number') return { id_n: value, brut };
        if (typeof value === 'string') {
            const parsed = parseInt(value.trim(), 10);
            if (!isNaN(parsed) && parsed > 0) return { id_n: parsed, brut };
        }
    }
    return { id_n: null, brut };
};

// Récupérer ou créer l'ID de la marque
// nom_marque porte une contrainte @unique en base (marque_nom_unique) : un
// upsert atomique évite les doublons entre imports concurrents, contrairement
// au pattern findFirst puis create utilisé précédemment.
const getOrCreateMarqueId = async (nomMarque) => {
    if (!nomMarque) return null;

    const nomMarqueNormalized = truncate(nomMarque.toUpperCase(), 100);

    try {
        const marque = await prisma.marques.upsert({
            where: { nom_marque: nomMarqueNormalized },
            update: { date_modification: new Date() },
            create: {
                nom_marque: nomMarqueNormalized,
                date_modification: new Date()
            }
        });

        return marque.id_marque;

    } catch (error) {
        console.error(`[ERREUR] Gestion marque ${nomMarqueNormalized}:`, error.message);
        return null;
    }
};

// Récupérer ou créer le local
// nom_local porte un index unique sur lower(trim(nom_local)) en base
// (migration add_unique_locaux_and_idn_sequence). Comme cet index est basé
// sur une expression, Prisma ne le connaît pas au niveau du schéma et ne peut
// pas faire d'upsert dessus : on retente une lecture en cas de violation
// (P2002), sur le même principe que getProduit dans services/importMouvements.js.
const getOrCreateLocalId = async (nomLocal) => {
    if (!nomLocal) return null;

    const nomLocalClean = truncate(nomLocal.toString().trim(), 200);

    const findExisting = () => prisma.locaux.findFirst({
        where: {
            nom_local: {
                equals: nomLocalClean,
                mode: 'insensitive'
            }
        }
    });

    try {
        let local = await findExisting();

        if (local) {
            return local.id_local;
        }

        try {
            local = await prisma.locaux.create({
                data: {
                    nom_local: nomLocalClean,
                    description: `Local importé automatiquement depuis l'inventaire`,
                    societe: societeDuSite(nomLocalClean),
                }
            });
            console.log(`[SUCCÈS] ✅ Local créé: "${local.nom_local}" (ID: ${local.id_local})`);
        } catch (error) {
            if (error.code === 'P2002') {
                // Un autre import concurrent vient de créer ce local
                // (contrainte unique locaux_nom_local_norm_key) : on récupère
                // la ligne qu'il vient de créer.
                local = await findExisting();
                console.log(`✅ Local créé entre-temps par un autre import: "${nomLocalClean}" (ID: ${local?.id_local})`);
            } else {
                throw error;
            }
        }

        return local ? local.id_local : null;

    } catch (error) {
        console.error(`[ERREUR] ❌ Gestion du local "${nomLocalClean}":`, error.message);
        return null;
    }
};

// Créer ou récupérer un utilisateur selon le nouveau schéma Prisma
async function findOrCreateUser(id_n, nomUtilisateur, equipe, localName, firstEmailState) {
    if (!id_n) {
        return null;
    }
    
    try {
        const id_n_int = typeof id_n === 'string' ? parseInt(id_n) : id_n;
        
        let user = await prisma.users.findUnique({
            where: { id_n: id_n_int }
        });
        
        if (user) {
            return { user, isNew: false };
        }
        
        const baseEmailRaw = nomUtilisateur 
            ? nomUtilisateur.toLowerCase().replace(/\s+/g, '.') 
            : `user${id_n_int}`;
        
        let baseEmail = baseEmailRaw
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9._-]/g, '.')
            .replace(/\.+/g, '.')
            .replace(/^\.|\.$/g, '');

        const isFirstEmail = firstEmailState && !firstEmailState.processed;

        const localUpper = localName ? localName.toString().trim().toUpperCase() : '';
        const isExpertSite = SITES_CPA.includes(localUpper);

        // Deux matricules différents peuvent normaliser vers le même nom (ex: homonymes) :
        // vérifier l'unicité (UserEmail.email @unique) et désambiguïser avec le matricule si besoin.
        const candidateEmail = isExpertSite ? `cpa_${baseEmail}@experts-cpa.com` : `${baseEmail}@rfc-production.com`;
        const emailExists = await prisma.userEmail.findUnique({ where: { email: candidateEmail } });
        if (emailExists) {
            baseEmail = `${baseEmail}.${id_n_int}`;
        }

        const rfcEmail = `${baseEmail}@rfc-production.com`;
        const expertEmail = `cpa_${baseEmail}@experts-cpa.com`;

        const primaryEmail = isExpertSite ? expertEmail : rfcEmail;
        const primaryVerified = isFirstEmail ? true : false;

        // Mot de passe de connexion : aléatoire et propre à chaque utilisateur,
        // renvoyé une seule fois, dans le rapport d'import. À changer à la
        // première connexion (must_change_password).
        // Celui de la boîte mail (pass_mail) n'est pas dans ce fichier : il reste
        // vide, à saisir sur la fiche de l'utilisateur.
        const primaryPlainPassword = genererMotDePasse();
        const emailsCreate = [
            {
                email: primaryEmail,
                password: await hacherMotDePasse(primaryPlainPassword),
                is_primary: true,
                is_verified: primaryVerified
            }
        ];
        
        try {
            user = await prisma.users.create({
                data: {
                    id_n: id_n_int,
                    role: 'USER',
                    is_active: false,
                    emails: {
                        create: emailsCreate
                    }
                }
            });
        } catch (error) {
            if (error.code === 'P2002') {
                // id_n déjà pris (matricule dupliqué dans le fichier, ou collision
                // avec un import concurrent qui a créé cet utilisateur entre-temps) :
                // on récupère l'utilisateur existant plutôt que d'échouer.
                const existingUser = await prisma.users.findUnique({ where: { id_n: id_n_int } });
                if (existingUser) {
                    return { user: existingUser, isNew: false };
                }
            }
            throw error;
        }

        if (firstEmailState) {
            firstEmailState.processed = true;
        }

        console.log(`[SUCCÈS] ✅ Utilisateur créé: ${nomUtilisateur} (ID: ${id_n_int}) - Site: ${localName || 'N/A'} - Email principal: ${primaryEmail}`);
        return {
            user,
            isNew: true,
            email: primaryEmail,
            password: primaryPlainPassword
        };

    } catch (error) {
        console.error(`[ERREUR] Création utilisateur ${id_n}:`, error.message);
        return null;
    }
};

// Liste de tous les locaux (GET /api/import/locaux)
export const listLocaux = () => prisma.locaux.findMany({
    orderBy: { nom_local: 'asc' }
});

// Ligne d'import en échec : message lisible pour le rapport client, détail
// technique (Prisma…) dans les logs serveur uniquement.
const erreurDeLigne = (row, error) => {
    console.error(`[ERREUR] Import matériel ligne ${row.index} (${row.utilisateur ?? '?'}):`, error);
    return { index: row.index, utilisateur: row.utilisateur, error: describeRowError(error) };
};

/**
 * Importe les lignes d'un fichier d'inventaire.
 * @param {unknown} items Lignes du fichier (objets colonne → valeur).
 * @param {number|undefined} idNAuteur Matricule de l'utilisateur connecté (traçabilité des affectations).
 * @returns {Promise<object>} Payload renvoyé tel quel au frontend.
 */
export async function importMateriels(items, idNAuteur) {
    if (!items || !Array.isArray(items)) {
        throw new ImportError('Données invalides');
    }

    console.log(`Début de l'import de ${items.length} items`);
    if (items.length > 0) {
        // Uniquement les noms de colonnes (pas leur contenu, qui peut contenir
        // des données personnelles) : utile pour diagnostiquer un mapping de
        // colonnes qui échouerait.
        console.log('Colonnes détectées sur le premier item:', Object.keys(items[0]));
    }

    let successCount = 0;
    let userCreatedCount = 0;
    let localCreatedCount = 0;
    const errors = [];
    const firstEmailState = { processed: false };
    const marqueCache = new Map();
    const localCache = new Map();
    const userCache = new Map();
    const createdUsers = [];
    const preparedRows = [];
    // Lignes écartées avant écriture (doublons, matricule invalide, fiche
    // non identifiable) : renvoyées au frontend avec leur motif.
    // ligne = numéro de ligne Excel (en-tête en ligne 1).
    const skipped = [];
    const ignorer = (index, utilisateur, raison) => {
        console.warn(`[IGNORÉ] Item ${index}: ${raison}`);
        skipped.push({ index, ligne: index + 2, utilisateur, raison });
    };
    const idNsVus = new Map();
    const clesSansMatriculeVues = new Map();
    const postesRapprochesVus = new Map();
    const codesPCVus = new Map();
    let updatedCount = 0;
    let stockCount = 0;
    let sansPosteCount = 0;
    const warnings = [];

    // Amorçage des caches en 4 requêtes (au lieu d'une requête par nouvelle
    // valeur rencontrée pendant la boucle) : la grande majorité des lignes
    // d'un import référencent des marques/locaux/utilisateurs déjà connus.
    const [existingMarques, existingLocaux, existingUsers, existingFiches] = await Promise.all([
        prisma.marques.findMany({ select: { id_marque: true, nom_marque: true } }),
        prisma.locaux.findMany({ select: { id_local: true, nom_local: true } }),
        prisma.users.findMany({ select: { id_n: true, id_user: true } }),
        prisma.materiels.findMany({
            where: { date_suppression: null },
            select: { id_materiels: true, id_n: true, utilisateur: true, code_pc: true, est_vide: true }
        })
    ]);
    for (const m of existingMarques) marqueCache.set(m.nom_marque, m.id_marque);
    for (const l of existingLocaux) {
        if (l.nom_local) localCache.set(l.nom_local.trim().toUpperCase(), l.id_local);
    }
    for (const u of existingUsers) userCache.set(u.id_n, u.id_user);
    // Fiches par matricule, et par code PC (code_pc n'est pas unique en base).
    const ficheParIdN = new Map();
    const fichesParCode = new Map();
    for (const fiche of existingFiches) {
        if (fiche.id_n !== null) ficheParIdN.set(fiche.id_n, fiche);
        if (!fiche.code_pc) continue;
        const cle = cleCodePC(fiche.code_pc);
        fichesParCode.set(cle, [...(fichesParCode.get(cle) || []), fiche]);
    }

    // Matricules présents dans le fichier, y compris plus bas que la ligne en cours :
    // ils ne doivent pas être attribués à une ligne sans matricule.
    const idNsDuFichier = new Set(items.filter(Boolean).map(item => lireMatricule(item).id_n));
    const matriculeReserve = (id) => userCache.has(id) || idNsDuFichier.has(id);

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        try {
            const allKeys = Object.keys(item);

            // --- Local (site) ---
            let idLocal = null;
            const localName = extractSiteFromItem(item);
            if (localName) {
                const cacheKey = localName.toString().trim().toUpperCase();
                if (localCache.has(cacheKey)) {
                    idLocal = localCache.get(cacheKey);
                } else {
                    idLocal = await getOrCreateLocalId(localName);
                    if (idLocal) {
                        localCache.set(cacheKey, idLocal);
                        localCreatedCount++;
                    }
                }
            }

            // --- Utilisateur / équipe ---
            const ligneUtilisateur = item['Utilisateur'] || item.utilisateur || 'unknown';
            const nomLu = cleanString(findFieldValue(item, allKeys, ['Utilisateur', 'utilisateur', 'USER', 'User']));
            const nomUtilisateur = nomLu || 'Utilisateur inconnu';
            const equipeLue = cleanString(findFieldValue(item, allKeys, ['Équipe', 'equipe', 'TEAM', 'Team']));
            const equipe = equipeLue || 'Autres';
            const code_pc = cleanString(findFieldValue(item, allKeys, ['Code PC', 'Code_PC', 'code_pc', 'CodePc']));
            // PC en stock (Utilisateur, Équipe ou État PC / Statut) : ni matricule
            // (celui du fichier, 9000…, est fictif) ni compte utilisateur, donc
            // aucune adresse e-mail créée. La fiche est identifiée par son seul code PC.
            const etatLu = cleanString(findFieldValue(item, allKeys, ['État PC', 'Etat PC', 'etat_pc', 'EtatPc', 'Statut']));
            const enStock = estLibelleStock(equipe) || estLibelleStock(nomUtilisateur) || estLibelleStock(etatLu);

            // --- Matricule (id_n) ---
            const matricule = enStock ? { id_n: null, brut: null } : lireMatricule(item);
            let { id_n } = matricule;
            const matriculeBrut = matricule.brut;
            if (matriculeBrut !== null && !(Number.isInteger(id_n) && id_n > 0)) {
                ignorer(i, ligneUtilisateur, `Matricule invalide : « ${matriculeBrut} ».`);
                continue;
            }

            // --- Doublons et rapprochement ---
            // Avec matricule : un même matricule ne doit apparaître qu'une fois
            // dans le fichier (createMany/skipDuplicates ignorait les suivants
            // en silence). Sans matricule : on cherche la fiche existante par
            // code PC, sinon par nom + équipe, pour la mettre à jour au lieu de
            // créer un nouvel utilisateur à chaque ré-import.
            let posteRapproche = null;
            const cleCode = code_pc ? cleCodePC(code_pc) : null;
            // Matricule sans code PC ni caractéristiques : une personne sans PC,
            // enregistrée comme fiche « Sans poste » (est_vide).
            const caracteristiquesLues = cleanString(findFieldValue(item, allKeys, ['Caractéristiques', 'caracteristiques', 'Caracteristiques', 'SPECS', 'Specs']));
            const sansPoste = !enStock && Boolean(id_n) && !cleCode && !caracteristiquesLues;
            const fichesDuCode = (cleCode && fichesParCode.get(cleCode)) || [];
            if (enStock) {
                if (!cleCode) {
                    ignorer(i, ligneUtilisateur, 'PC en stock sans code PC : impossible de l\'identifier.');
                    continue;
                }
                if (codesPCVus.has(cleCode)) {
                    ignorer(i, ligneUtilisateur, `Code PC ${code_pc} en double dans le fichier (déjà présent ligne ${codesPCVus.get(cleCode) + 2}).`);
                    continue;
                }
                // Un fichier ancien ne doit pas retirer son PC à quelqu'un :
                // la mise en stock d'un PC affecté se fait depuis sa fiche.
                const affectee = fichesDuCode.find(f => f.id_n !== null);
                if (affectee) {
                    ignorer(i, ligneUtilisateur, `Le PC ${code_pc} est affecté à ${affectee.id_n} - ${affectee.utilisateur} : il n'a pas été mis en stock. Utilisez « Réaffecter le PC » > « Mettre en stock ».`);
                    continue;
                }
                if (fichesDuCode.length > 1) {
                    ignorer(i, ligneUtilisateur, `Plusieurs fiches en stock portent le code PC ${code_pc} : supprimez le doublon.`);
                    continue;
                }
                codesPCVus.set(cleCode, i);
                posteRapproche = fichesDuCode[0] ?? null;
            } else if (id_n) {
                if (idNsVus.has(id_n)) {
                    ignorer(i, ligneUtilisateur, `Matricule ${id_n} en double dans le fichier (déjà présent ligne ${idNsVus.get(id_n) + 2}).`);
                    continue;
                }
                idNsVus.set(id_n, i);

                // Une ligne vide ne doit pas effacer le PC que la personne a en base.
                const ficheActuelle = ficheParIdN.get(id_n);
                if (sansPoste && ficheActuelle && !ficheActuelle.est_vide) {
                    ignorer(i, ligneUtilisateur, `Ligne sans code PC ni caractéristiques, mais ${id_n} - ${ficheActuelle.utilisateur} a déjà ${ficheActuelle.code_pc ? `le PC ${ficheActuelle.code_pc}` : 'un PC'} : rien n'a été modifié. Pour libérer ce PC, utilisez « Réaffecter le PC » > « Mettre en stock ».`);
                    continue;
                }

                // Un autre PC que celui de la personne : écrire ce code sur sa fiche
                // ferait disparaître son PC actuel de l'inventaire.
                if (cleCode && ficheActuelle?.code_pc && !ficheActuelle.est_vide && cleCodePC(ficheActuelle.code_pc) !== cleCode) {
                    ignorer(i, ligneUtilisateur, `${id_n} - ${ficheActuelle.utilisateur} a déjà le PC ${ficheActuelle.code_pc}, le fichier indique ${code_pc} : rien n'a été modifié. Pour changer de PC, utilisez « Réaffecter le PC » (ou « Mettre en stock » puis relancez l'import) ; pour corriger le code, modifiez la fiche.`);
                    continue;
                }

                // Le PC existe déjà sur une autre fiche (en stock ou chez un
                // autre) : écrire ce code ici le créerait en double. Une fiche
                // qui porte déjà ce code reste mise à jour normalement.
                if (cleCode && !fichesDuCode.some(f => f.id_n === id_n)) {
                    if (codesPCVus.has(cleCode)) {
                        ignorer(i, ligneUtilisateur, `Code PC ${code_pc} en double dans le fichier (déjà présent ligne ${codesPCVus.get(cleCode) + 2}).`);
                        continue;
                    }
                    if (fichesDuCode.length > 0) {
                        const [autre] = fichesDuCode;
                        ignorer(i, ligneUtilisateur, `Le PC ${code_pc} existe déjà (${autre.id_n === null ? 'en stock' : `affecté à ${autre.id_n} - ${autre.utilisateur}`}). Pour le donner à ${id_n} - ${nomUtilisateur}, utilisez « Réaffecter le PC ».`);
                        continue;
                    }
                }
                if (cleCode) codesPCVus.set(cleCode, i);
            } else {
                const nomConnu = nomUtilisateur !== 'Utilisateur inconnu';
                if (!code_pc && !nomConnu) {
                    ignorer(i, ligneUtilisateur, 'Ni matricule, ni code PC, ni nom d\'utilisateur : impossible d\'identifier la fiche.');
                    continue;
                }
                const cleFichier = code_pc
                    ? `pc:${code_pc.toLowerCase()}`
                    : `nom:${nomUtilisateur.toLowerCase()}|${equipe.toLowerCase()}`;
                if (clesSansMatriculeVues.has(cleFichier)) {
                    ignorer(i, ligneUtilisateur, `${code_pc ? `Code PC ${code_pc}` : `${nomUtilisateur} (${equipe})`} en double dans le fichier (déjà présent ligne ${clesSansMatriculeVues.get(cleFichier) + 2}).`);
                    continue;
                }
                if (cleCode && codesPCVus.has(cleCode)) {
                    ignorer(i, ligneUtilisateur, `Code PC ${code_pc} en double dans le fichier (déjà présent ligne ${codesPCVus.get(cleCode) + 2}).`);
                    continue;
                }
                clesSansMatriculeVues.set(cleFichier, i);
                if (cleCode) codesPCVus.set(cleCode, i);

                const candidats = await prisma.materiels.findMany({
                    where: code_pc
                        ? { code_pc: { equals: code_pc, mode: 'insensitive' }, date_suppression: null }
                        : {
                            utilisateur: { equals: nomUtilisateur, mode: 'insensitive' },
                            equipe: { equals: equipe, mode: 'insensitive' },
                            date_suppression: null,
                        },
                    select: { id_materiels: true, id_n: true, utilisateur: true },
                    take: 2,
                });
                if (candidats.length > 1) {
                    ignorer(i, ligneUtilisateur, `Plusieurs fiches correspondent (${code_pc ? `code PC ${code_pc}` : `${nomUtilisateur} / ${equipe}`}) : renseignez le matricule.`);
                    continue;
                }
                if (candidats.length === 1) {
                    posteRapproche = candidats[0];
                    if (postesRapprochesVus.has(posteRapproche.id_materiels)) {
                        ignorer(i, ligneUtilisateur, `Fiche déjà mise à jour par la ligne ${postesRapprochesVus.get(posteRapproche.id_materiels) + 2} du fichier.`);
                        continue;
                    }
                    postesRapprochesVus.set(posteRapproche.id_materiels, i);
                    // La fiche existante garde son bénéficiaire (affectation).
                    id_n = posteRapproche.id_n;
                } else {
                    // Nouvelle fiche : matricule tiré de la séquence.
                    id_n = await generateIdN(matriculeReserve);
                }
            }

            // --- Création/récupération de l'utilisateur ---
            if (id_n && !posteRapproche && !userCache.has(id_n)) {
                const result = await findOrCreateUser(id_n, nomUtilisateur, equipe, localName, firstEmailState);
                if (result) {
                    userCache.set(id_n, result.user.id_user);
                    userCreatedCount++;
                    if (result.isNew) {
                        createdUsers.push({
                            id_n,
                            nomUtilisateur,
                            email: result.email,
                            password: result.password
                        });
                    }
                }
            }

            // Materiels.id_n est une FK vers Users.id_n : ne le renseigner que si
            // l'utilisateur correspondant existe réellement, pour éviter une violation de FK.
            const id_n_valide = (id_n && userCache.has(id_n)) ? id_n : null;

            // --- Dates ---
            const rawDatePC = findFieldValue(item, allKeys, ['Date PC', 'Date_PC', 'date_pc', 'DatePc', 'datePc', 'date']);
            const rawDateEcran = findFieldValue(item, allKeys, ['Date Écran', 'Date_Ecran', 'date_ecran', 'DateEcran', 'dateEcran']);
            const convertedDatePC = validateDate(rawDatePC);
            const convertedDateEcran = validateDate(rawDateEcran);

            // --- Caractéristiques / marque ---
            const caracteristiques = caracteristiquesLues || 'Non spécifié';

            let idMarque = null;
            if (caracteristiques !== 'Non spécifié') {
                const marqueExtraite = extractMarqueFromCaracteristiques(caracteristiques);
                if (marqueExtraite) {
                    if (marqueCache.has(marqueExtraite)) {
                        idMarque = marqueCache.get(marqueExtraite);
                    } else {
                        idMarque = await getOrCreateMarqueId(marqueExtraite);
                        if (idMarque) marqueCache.set(marqueExtraite, idMarque);
                    }
                }
            }

            // --- Autres champs ---
            const ecran = cleanString(findFieldValue(item, allKeys, ['Marque Écran', 'Marque_Ecran', 'marque_ecran', 'Ecran']));
            const code_ecran = cleanString(findFieldValue(item, allKeys, ['Code Écran', 'Code_Ecran', 'code_ecran', 'CodeEcran']));
            const hdmi = findFieldValue(item, allKeys, ['HDMI', 'hdmi']);
            const clavier = findFieldValue(item, allKeys, ['Clavier', 'clavier', 'Keyboard']);
            const lan = findFieldValue(item, allKeys, ['LAN', 'lan', 'Ethernet']);
            const usb = findFieldValue(item, allKeys, ['USB', 'usb']);
            // Colonne absente ou vide => undefined : une mise à jour garde l'état
            // en base, une création prend ETAT_PAR_DEFAUT (cf. createMany).
            // « Stock », « Sans poste », « Disponible » sont des statuts, pas des
            // états physiques : traités comme vides (le statut suit l'affectation).
            const etat_pc = etatLu && !ETATS_STATUT_RETIRES.includes(etatLu) && !estLibelleStock(etatLu) ? etatLu : undefined;
            const salle = cleanString(findFieldValue(item, allKeys, ['salle', 'Salle', 'SALL', 'Room']));
            // Colonne absente ou vide => undefined : le mot de passe en base est gardé
            // (les exports n'en contiennent pas, les réimporter ne doit rien effacer).
            const mdp_pc = cleanString(findFieldValue(item, allKeys, ['Password_Local', 'Password Local', 'password_local', 'mdp_pc', 'MdpLocal']));
            const mdp_admin = cleanString(findFieldValue(item, allKeys, ['Password_Admin', 'Password Admin', 'password_admin', 'mdp_admin', 'MdpAdmin']));
            const etat_batterie = cleanString(findFieldValue(item, allKeys, ['Etat de la batterie', 'État de la batterie', 'etat_batterie', 'EtatBatterie', 'Battery', 'Etat de la battérie']));
            const commentaire = cleanString(findFieldValue(item, allKeys, ['Commentaire', 'commentaire', 'Comment', 'Remarque']));
            // Système (Windows 10 / 11 / Autre). Colonne absente ou vide =>
            // undefined : une valeur déjà en base est gardée ; sinon le système
            // est déduit du processeur (cf. systemeDeduit).
            const systemeLu = normaliserSysteme(findFieldValue(item, allKeys, [
                'Système', 'Systeme', 'systeme', 'OS', 'Système d\'exploitation', 'Systeme d\'exploitation', 'Windows',
            ]));
            const systeme = systemeLu ?? undefined;

            // Est actif : colonne absente/vide => undefined. Prisma ignore alors
            // le champ : défaut true à la création, valeur inchangée en mise à
            // jour (un PC désactivé n'est pas réactivé par un réimport).
            const estActifValue = findFieldValue(item, allKeys, ['est_actif', 'Est_actif', 'EstActif', 'actif', 'Actif']);
            const est_actif = estActifValue !== null ? convertBoolean(estActifValue) : undefined;

            // --- Préparation des données (troncature pour respecter les limites @db.VarChar(n)) ---
            const data = {
                utilisateur: enStock ? LIBELLE_STOCK : truncate(nomUtilisateur, 255),
                equipe: enStock ? LIBELLE_STOCK : truncate(equipe, 200),
                caracteristiques,
                id_n: id_n_valide,
                date_pc: convertedDatePC,
                code_pc: truncate(code_pc, 200),
                hdmi: convertBoolean(hdmi),
                clavier: convertBoolean(clavier),
                lan: convertBoolean(lan),
                usb: convertBoolean(usb),
                etat_pc: etat_pc === undefined ? undefined : truncate(etat_pc, 200),
                salle: truncate(salle, 200),
                mdp_pc: encryptSecret(mdp_pc) ?? undefined,
                mdp_admin: encryptSecret(mdp_admin) ?? undefined,
                etat_batterie: truncate(etat_batterie, 200),
                systeme,
                commentaire,
                id_marque: idMarque,
                id_local: idLocal,
                est_actif: enStock ? false : est_actif
            };
            // Colonne absente ou cellule vide : data porte la valeur par défaut d'une
            // création, mais une mise à jour garde la valeur en base (cf. donneesMaj).
            const champsVides = Object.entries({
                utilisateur: nomLu, equipe: equipeLue, caracteristiques: caracteristiquesLues,
                date_pc: convertedDatePC, code_pc, hdmi, clavier, lan, usb, salle, etat_batterie,
                commentaire, id_marque: idMarque, id_local: idLocal,
            }).filter(([, valeur]) => valeur === null).map(([champ]) => champ);
            if (sansPoste) {
                // Pas de PC : aucun champ qui le décrit (mêmes valeurs que la
                // fiche vide laissée par une mise en stock, cf. creerPosteVide).
                Object.assign(data, {
                    est_vide: true, est_actif: false, caracteristiques: '', date_pc: null, etat_pc: null,
                    systeme: null, etat_batterie: null, id_marque: null,
                    mdp_pc: undefined, mdp_admin: undefined,
                });
            }

            if (enStock && nomUtilisateur !== 'Utilisateur inconnu' && !estLibelleStock(nomUtilisateur)) {
                const libelle = estLibelleStock(equipe) ? `équipe « ${equipe} »` : `état « ${etatLu} »`;
                warnings.push({ index: i, utilisateur: ligneUtilisateur, error: `PC ${code_pc} enregistré en stock (${libelle}) : ${nomUtilisateur} ne lui est pas affecté.` });
            }

            // L'écriture en base (create/update) est différée après la boucle
            // pour pouvoir grouper les créations en un seul aller-retour (cf. plus bas).
            // L'écran n'est pas écrit dans la fiche : il est rattaché via la
            // table ecrans après l'écriture des matériels (cf. plus bas).
            preparedRows.push({
                index: i,
                utilisateur: ligneUtilisateur,
                posteRapproche,
                enStock,
                sansPoste,
                data,
                champsVides,
                ecran: {
                    code_ecran: truncate(code_ecran, 200),
                    modele: truncate(ecran, 200),
                    date_ecran: convertedDateEcran
                }
            });

        } catch (individualError) {
            console.error(`[ERREUR] Item ${i} (${item['Utilisateur'] || item.utilisateur || 'unknown'}):`, individualError.message);
            errors.push({
                index: i,
                utilisateur: item['Utilisateur'] || item.utilisateur || 'unknown',
                error: individualError.message
            });
        }
    }

    // --- ÉCRITURE GROUPÉE DES MATÉRIELS ---
    // Sépare en une seule requête les lignes qui correspondent à un matériel
    // déjà existant (à mettre à jour) de celles à créer, puis crée toutes les
    // nouvelles lignes en un seul aller-retour au lieu d'un upsert par ligne.
    const idNsAVerifier = preparedRows
        .filter(r => !r.posteRapproche && !r.enStock)
        .map(r => r.data.id_n)
        .filter(id => id !== null && id !== undefined);

    const materielsExistants = idNsAVerifier.length > 0
        ? await prisma.materiels.findMany({
            where: { id_n: { in: idNsAVerifier } },
            select: { id_n: true }
        })
        : [];
    const idNsExistants = new Set(materielsExistants.map(m => m.id_n));

    const rowsACreer = [];
    const rowsAMettreAJour = [];
    const rowsRapprochees = [];
    const rowsStockACreer = [];
    for (const row of preparedRows) {
        if (row.posteRapproche) {
            rowsRapprochees.push(row);
        } else if (row.enStock) {
            rowsStockACreer.push(row);
        } else if (row.data.id_n !== null && idNsExistants.has(row.data.id_n)) {
            rowsAMettreAJour.push(row);
        } else {
            rowsACreer.push(row);
        }
    }

    // Une fiche créée sans état reçoit l'état par défaut, et sans système le
    // système déduit de son processeur.
    for (const row of [...rowsACreer, ...rowsStockACreer]) {
        if (row.data.etat_pc === undefined) row.data.etat_pc = ETAT_PAR_DEFAUT;
        if (row.data.systeme === undefined) row.data.systeme = systemeDeduit(row.data);
    }

    if (rowsACreer.length > 0) {
        try {
            // Les doublons de matricule sont écartés (et signalés) plus haut ;
            // skipDuplicates ne sert plus que de filet face à un import
            // concurrent : les lignes alors ignorées sont aussi signalées.
            const created = await prisma.materiels.createMany({
                data: rowsACreer.map(r => r.data),
                skipDuplicates: true
            });
            successCount += created.count;
            console.log(`[SUCCÈS] ✅ ${created.count} matériel(s) créé(s) en un lot`);
            if (created.count < rowsACreer.length) {
                const nbIgnorees = rowsACreer.length - created.count;
                console.warn(`[IGNORÉ] ${nbIgnorees} ligne(s) non créée(s) : matricule créé entre-temps.`);
                skipped.push({
                    index: null,
                    ligne: null,
                    utilisateur: null,
                    raison: `${nbIgnorees} ligne(s) non créée(s) : matricule déjà utilisé par un import simultané. Relancez l'import pour les mettre à jour.`
                });
            }
        } catch (batchError) {
            // Une ligne du lot est invalide : on retente une par une pour isoler
            // la ligne fautive plutôt que de perdre tout le lot.
            console.error(`[ERREUR] Création groupée des matériels échouée, reprise ligne par ligne:`, batchError.message);
            for (const row of rowsACreer) {
                try {
                    await prisma.materiels.create({ data: row.data });
                    successCount++;
                } catch (rowError) {
                    errors.push(erreurDeLigne(row, rowError));
                }
            }
        }
    }

    // PC en stock : créés un par un, car sans matricule createMany ne permet
    // pas de retrouver leur id_materiels (affectation ouverte plus bas).
    for (const row of rowsStockACreer) {
        try {
            row.posteCree = await prisma.materiels.create({
                data: row.data,
                select: { id_materiels: true }
            });
            successCount++;
            stockCount++;
        } catch (rowError) {
            errors.push(erreurDeLigne(row, rowError));
        }
    }

    // Données d'une mise à jour : sans les champs vides dans le fichier.
    const donneesMaj = (row) => Object.fromEntries(
        Object.entries(row.data).filter(([champ]) => !row.champsVides.includes(champ))
    );
    const devientPC = (row) => !row.sansPoste && Boolean(ficheParIdN.get(row.data.id_n)?.est_vide);

    for (const row of rowsAMettreAJour) {
        try {
            // Une ligne qui décrit un PC : un poste vide redevient un poste normal,
            // actif et avec un état physique, comme une fiche créée.
            const maj = { est_vide: false, ...donneesMaj(row) };
            if (devientPC(row)) {
                maj.caracteristiques ??= row.data.caracteristiques;
                maj.est_actif ??= true;
                maj.etat_pc ??= ETAT_PAR_DEFAUT;
            }
            await prisma.materiels.update({ where: { id_n: row.data.id_n }, data: maj });
            successCount++;
            updatedCount++;
        } catch (rowError) {
            errors.push(erreurDeLigne(row, rowError));
        }
    }

    // Lignes sans matricule rapprochées d'une fiche existante (code PC ou
    // nom + équipe) : mise à jour par id_materiels. Le bénéficiaire
    // (id_n, utilisateur) ne change que par l'affectation ; un PC en stock
    // garde aussi son équipe et son statut.
    for (const row of rowsRapprochees) {
        try {
            const maj = donneesMaj(row);
            delete maj.id_n;
            delete maj.utilisateur;
            if (row.posteRapproche.id_n === null) {
                delete maj.equipe;
                delete maj.est_actif;
            }
            await prisma.materiels.update({
                where: { id_materiels: row.posteRapproche.id_materiels, date_suppression: null },
                data: { ...maj, est_vide: false }
            });
            successCount++;
            updatedCount++;
            if (row.enStock) stockCount++;
        } catch (rowError) {
            errors.push(erreurDeLigne(row, rowError));
        }
    }

    // Fiches mises à jour sans colonne Système : celles dont le système est
    // encore vide le reçoivent, déduit du processeur ; une valeur déjà
    // saisie n'est jamais écrasée (systeme: null dans le where).
    for (const row of [...rowsAMettreAJour, ...rowsRapprochees]) {
        if (row.data.systeme !== undefined) continue;
        // Sans caractéristiques dans le fichier, il n'y a pas de processeur à analyser
        if (row.champsVides.includes('caracteristiques') && !devientPC(row)) continue;
        const where = row.posteRapproche
            ? { id_materiels: row.posteRapproche.id_materiels }
            : { id_n: row.data.id_n };
        try {
            await prisma.materiels.updateMany({
                where: { ...where, systeme: null, date_suppression: null },
                data: { systeme: systemeDeduit(row.data) },
            });
        } catch (rowError) {
            errors.push(erreurDeLigne(row, rowError));
        }
    }

    // --- AFFECTATIONS & ÉCRANS ---
    // Une transaction par ligne : un conflit d'écran (code déjà sur un autre
    // poste) n'est qu'un avertissement et n'annule pas l'import de la fiche.
    const idDuPoste = (row) => (row.posteRapproche ?? row.posteCree)?.id_materiels;
    const idNsImportes = preparedRows.filter(r => !idDuPoste(r)).map(r => r.data.id_n).filter(id => id !== null && id !== undefined);
    const idsRapproches = preparedRows.map(idDuPoste).filter(Boolean);
    const postesImportes = idNsImportes.length > 0 || idsRapproches.length > 0
        ? await prisma.materiels.findMany({
            where: {
                OR: [{ id_n: { in: idNsImportes } }, { id_materiels: { in: idsRapproches } }],
                date_suppression: null
            },
            select: { id_materiels: true, id_n: true, utilisateur: true }
        })
        : [];
    const posteParIdN = new Map(postesImportes.filter(m => m.id_n !== null).map(m => [m.id_n, m]));
    const posteParId = new Map(postesImportes.map(m => [m.id_materiels, m]));

    for (const row of preparedRows) {
        const poste = idDuPoste(row)
            ? posteParId.get(idDuPoste(row))
            : (row.data.id_n !== null ? posteParIdN.get(row.data.id_n) : null);
        if (!poste) {
            if (row.ecran.code_ecran) {
                warnings.push({ index: row.index, utilisateur: row.utilisateur, error: `Écran ${row.ecran.code_ecran} non rattaché : poste sans matricule.` });
            }
            continue;
        }
        if (row.sansPoste && !errors.some(e => e.index === row.index)) sansPosteCount++;
        try {
            await prisma.$transaction(async (tx) => {
                // Une fiche « Sans poste » n'a pas d'affectation : il n'y a pas de PC.
                const affectationExistante = row.sansPoste || await tx.affectationMateriel.findFirst({
                    where: { type_affectation: 'PC', id_materiels: poste.id_materiels },
                    select: { id_affectation: true }
                });
                if (!affectationExistante) {
                    await ouvrirAffectationInitiale(tx, poste, idNAuteur, 'Import Excel');
                }
                // L'écran d'une ligne « Stock » va en stock, pas sur le PC.
                const placerEcran = row.enStock ? rangerEcranParCode : rattacherEcranParCode;
                await placerEcran(tx, poste.id_materiels, row.ecran, idNAuteur, 'Import Excel');
            });
        } catch (ecranError) {
            warnings.push({ index: row.index, utilisateur: row.utilisateur, error: ecranError.message });
        }
    }

    // PC importés sans code : code du site (PCP-<marque>-<numéro>-<société>),
    // pour qu'ils aient tout de suite leur étiquette QR.
    let codesAttribues = [];
    try {
        codesAttribues = await prisma.$transaction((tx) => attribuerCodesPc(tx, postesImportes.map((m) => m.id_materiels)));
    } catch (codeError) {
        warnings.push({ index: null, utilisateur: null, error: `Codes PC non attribués : ${codeError.message}` });
    }

    let message;
    if (successCount === 0) {
        message = `Aucun élément importé sur ${items.length} (${errors.length} échec(s))`;
    } else if (errors.length > 0) {
        message = `${successCount}/${items.length} éléments importés avec succès, ${errors.length} échec(s) (${userCreatedCount} utilisateurs, ${localCreatedCount} locaux)`;
    } else {
        message = `${successCount}/${items.length} éléments importés avec succès (${userCreatedCount} utilisateurs, ${localCreatedCount} locaux)`;
    }
    if (stockCount > 0) {
        message += `, dont ${stockCount} PC en stock`;
    }
    if (sansPosteCount > 0) {
        message += `, ${sansPosteCount} personne(s) sans poste`;
    }
    if (skipped.length > 0) {
        message += `, ${skipped.length} ligne(s) ignorée(s)`;
    }
    if (codesAttribues.length > 0) {
        message += `, ${codesAttribues.length} code(s) PC attribué(s)`;
    }

    return {
        success: successCount > 0,
        stats: {
            success: successCount,
            created: successCount - updatedCount,
            updated: updatedCount,
            stock: stockCount,
            sansPoste: sansPosteCount,
            failed: errors.length,
            warnings: warnings.length,
            skipped: skipped.length
        },
        insertedCount: successCount,
        userCreatedCount: userCreatedCount,
        localCreatedCount: localCreatedCount,
        total: items.length,
        errors: errors,
        warnings: warnings,
        skipped: skipped,
        createdUsers: createdUsers,
        codesAttribues,
        message
    };
}
