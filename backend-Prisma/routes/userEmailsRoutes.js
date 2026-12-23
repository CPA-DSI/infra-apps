import express from 'express';
import prisma from '../prismaClient.js';
import bcrypt from 'bcryptjs';
import { authenticateToken, ensureActiveUser, renouvelerSession, requirePermission } from '../middleware/authMiddleware.js';
import { PERMISSIONS } from '../constants/roles.js';
import { encryptPassMail } from '../services/passMailCrypto.js';
import { annulerLiensReinitialisation, hacherMotDePasse, motDePasseNouvelleAdresse } from '../services/motDePasseService.js';
import { consulterMotDePasse, TYPE_SECRET } from '../services/secretsService.js';
import { validateIdParam } from '../middleware/validateIdParam.js';
import { sendError } from '../middleware/errorHandler.js';
import { avecFiltre, filtreUserEmails } from '../services/societeService.js';

const router = express.Router();
router.param('id', validateIdParam);

// Aucun mot de passe dans les réponses : seulement si celui de la boîte existe
// (il se lit par POST /:id/mot-de-passe-mail).
const serializeUserEmail = ({ password, pass_mail, ...email }) => ({ ...email, a_pass_mail: Boolean(pass_mail) });

router.get('/stats', authenticateToken, ensureActiveUser, requirePermission(PERMISSIONS.USERS_READ), async (req, res) => {
    try {
        // Adresses des utilisateurs de la société choisie (sélecteur RFC / CPA)
        const compter = (where = {}) => prisma.userEmail.count({ where: avecFiltre(where, filtreUserEmails(req.societe)) });
        const totalEmails = await compter();
        const primaryEmails = await compter({ is_primary: true });
        const secondaryEmails = await compter({ is_primary: false });
        const verifiedEmails = await compter({ is_verified: true });
        const nonVerifiedEmails = await compter({ is_verified: false });

        res.json({
            totalEmails,
            primaryEmails,
            secondaryEmails,
            verifiedEmails,
            nonVerifiedEmails,
            details: [
                { label: 'Mails Primaires', count: primaryEmails },
                { label: 'Mails Secondaires', count: secondaryEmails },
                { label: 'Mails Vérifiés', count: verifiedEmails },
                { label: 'Mails Non Vérifiés', count: nonVerifiedEmails },
            ],
        });
    } catch (error) {
        sendError(res, error, 'GET /api/user-emails/count', 'Erreur lors du comptage des emails utilisateur.');
    }
});

router.post('/', authenticateToken, ensureActiveUser, requirePermission(PERMISSIONS.USERS_WRITE), async (req, res) => {
    try {
        const { user_id, email, password, pass_mail, is_primary, is_verified } = req.body;

        if (!user_id || !email || !email.trim()) {
            return res.status(400).json({ error: "L'ID utilisateur et l'email sont requis." });
        }

        const trimmedEmail = email.trim().toLowerCase();

        const existingUser = await prisma.Users.findUnique({
            where: { id_user: parseInt(user_id) },
            include: { emails: true }
        });

        if (!existingUser) {
            return res.status(404).json({ error: "Utilisateur non trouvé." });
        }

        const alreadyExists = existingUser.emails.find(e => e.email === trimmedEmail);
        if (alreadyExists) {
            return res.status(400).json({ error: "Cet email est déjà associé à cet utilisateur." });
        }

        // Sans mot de passe saisi : celui du compte (adresse principale)
        const { hash, motDePasseGenere } = password && password.trim() !== ''
            ? { hash: await hacherMotDePasse(password.trim()), motDePasseGenere: null }
            : await motDePasseNouvelleAdresse(existingUser.emails);
        const willBePrimary = (is_primary ?? false) || existingUser.emails.length === 0;

        const operations = [];
        if (willBePrimary && existingUser.emails.length > 0) {
            operations.push(prisma.userEmail.updateMany({
                where: { user_id: existingUser.id_user },
                data: { is_primary: false }
            }));
        }
        // Compte sans adresse : mot de passe aléatoire, à changer à la première connexion
        if (motDePasseGenere) {
            operations.push(prisma.users.update({
                where: { id_user: existingUser.id_user },
                data: { must_change_password: true }
            }));
        }
        operations.push(prisma.userEmail.create({
            data: {
                email: trimmedEmail,
                password: hash,
                pass_mail: encryptPassMail(pass_mail || ''),
                is_primary: willBePrimary,
                is_verified: is_verified ?? false,
                user_id: existingUser.id_user
            },
            include: { user: { include: { materiel: true } } }
        }));
        const newEmail = (await prisma.$transaction(operations)).at(-1);

        // motDePasseGenere : lisible uniquement dans cette réponse
        res.status(201).json({ ...serializeUserEmail(newEmail), motDePasseGenere });
    } catch (error) {
        sendError(res, error, 'POST /api/user-emails', "Erreur lors de la création de l'email.");
    }
});

router.put('/:id', authenticateToken, ensureActiveUser, requirePermission(PERMISSIONS.USERS_WRITE), async (req, res) => {
    try {
        const { email, password, pass_mail, is_primary, is_verified } = req.body;
        const id_uEmail = parseInt(req.params.id);

        if (isNaN(id_uEmail)) {
            return res.status(400).json({ error: "ID email invalide." });
        }

        const existingEmail = await prisma.userEmail.findUnique({
            where: { id_uEmail },
            include: { user: { include: { emails: true } } }
        });

        if (!existingEmail) {
            return res.status(404).json({ error: "Email non trouvé." });
        }

        const updateData = {
            email,
            is_primary: is_primary ?? existingEmail.is_primary,
            is_verified: is_verified ?? existingEmail.is_verified,
        };

        // Absent ou vide = inchangé (le formulaire ne connaît pas l'actuel), null = supprimé
        if (pass_mail !== undefined && pass_mail !== '') {
            updateData.pass_mail = encryptPassMail(pass_mail);
        }

        // Mot de passe réellement changé (l'actuel peut être ressaisi) : il vaut
        // pour toutes les adresses du compte, sinon l'ancien resterait valable avec
        // les autres, et les sessions ouvertes sont révoquées avec la mise à jour.
        let nouveauHash = null;
        if (password && password.trim() !== '') {
            const dejaValable = await Promise.all(
                existingEmail.user.emails.map(e => bcrypt.compare(password.trim(), e.password))
            );
            if (dejaValable.includes(false)) {
                nouveauHash = await hacherMotDePasse(password.trim());
                updateData.user = { update: { token_version: { increment: 1 } } };
            }
        }

        const becomesPrimary = updateData.is_primary === true && !existingEmail.is_primary;

        const updated = await prisma.$transaction(async (tx) => {
            if (becomesPrimary) {
                await tx.userEmail.updateMany({
                    where: { user_id: existingEmail.user_id, id_uEmail: { not: id_uEmail } },
                    data: { is_primary: false }
                });
            }
            if (nouveauHash) {
                await tx.userEmail.updateMany({
                    where: { user_id: existingEmail.user_id },
                    data: { password: nouveauHash }
                });
                await annulerLiensReinitialisation(tx, existingEmail.user_id);
            }
            return tx.userEmail.update({
                where: { id_uEmail },
                data: updateData,
                include: { user: { include: { materiel: true } } }
            });
        });

        // Sur son propre compte, la session en cours continue
        if (updateData.user && updated.user_id === req.user?.userId) {
            renouvelerSession(req, res, { token_version: updated.user.token_version });
        }

        res.json(serializeUserEmail(updated));
    } catch (error) {
        sendError(res, error, 'PUT /api/user-emails/:id', "Erreur lors de la mise à jour de l'email.");
    }
});

// POST /api/user-emails/:id/mot-de-passe-mail : mot de passe de la boîte en clair.
// POST et non GET : chaque consultation est enregistrée dans le journal.
router.post('/:id/mot-de-passe-mail', authenticateToken, ensureActiveUser, requirePermission(PERMISSIONS.USERS_WRITE), async (req, res) => {
    try {
        const adresse = await prisma.userEmail.findUnique({
            where: { id_uEmail: parseInt(req.params.id) },
            select: { id_uEmail: true, email: true, pass_mail: true }
        });
        if (!adresse) {
            return res.status(404).json({ error: "Email non trouvé." });
        }
        if (!adresse.pass_mail) {
            return res.status(404).json({ error: "Aucun mot de passe enregistré." });
        }
        const motDePasse = await consulterMotDePasse({
            valeur: adresse.pass_mail,
            type: TYPE_SECRET.BOITE_MAIL,
            cible: adresse.email,
            idCible: adresse.id_uEmail,
            idNAuteur: req.user?.id_n
        });
        res.json({ motDePasse });
    } catch (error) {
        sendError(res, error, 'POST /api/user-emails/:id/mot-de-passe-mail', "Erreur lors de la lecture du mot de passe.");
    }
});

router.get('/:id', authenticateToken, ensureActiveUser, requirePermission(PERMISSIONS.USERS_READ), async (req, res) => {
    try {
        const id_uEmail = parseInt(req.params.id);

        if (isNaN(id_uEmail)) {
            return res.status(400).json({ error: "ID email invalide." });
        }

        const email = await prisma.userEmail.findUnique({
            where: { id_uEmail },
            include: { user: { include: { materiel: true } } }
        });
        if (!email) {
            return res.status(404).json({ error: "Email non trouvé." });
        }
        res.json(serializeUserEmail(email));
    } catch (error) {
        sendError(res, error, 'GET /api/user-emails/:id', "Erreur lors de la récupération de l'email.");
    }
});

export default router;
