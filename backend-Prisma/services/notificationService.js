// services/notificationService.js
//
// E-mails automatiques : suivi des tickets (création, prise en charge,
// commentaire, résolution) et alertes à la DSI.
//
// Règles :
//  - un envoi ne bloque jamais l'action qui le déclenche : les fonctions
//    notifier… rendent la main aussitôt et ne lèvent jamais d'erreur ;
//  - l'auteur d'une action n'est pas prévenu de sa propre action ;
//  - un compte désactivé ne reçoit rien ;
//  - sans configuration SMTP (page E-mail), rien n'est envoyé.
import prisma from '../prismaClient.js';
import { creerTransporteurSmtp, listerConfigsSmtp } from './smtpService.js';

const LIBELLES_PRIORITE = { BASSE: 'Basse', MOYENNE: 'Moyenne', HAUTE: 'Haute', URGENTE: 'Urgente' };

// NOTIFICATIONS_EMAIL=off coupe tous ces envois (serveur de recette, par exemple).
const notificationsActives = () => String(process.env.NOTIFICATIONS_EMAIL ?? '').trim().toLowerCase() !== 'off';

const echapperHtml = (texte) => String(texte ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const multiligne = (texte) => echapperHtml(texte).replace(/\r?\n/g, '<br>');
// Un sujet d'e-mail tient sur une ligne
const uneLigne = (texte) => String(texte ?? '').replace(/\s+/g, ' ').trim();

export const lienApplication = (chemin) =>
    (process.env.APP_URL ? `${process.env.APP_URL.replace(/\/+$/, '')}${chemin}` : null);
const lienTicket = (ticket) => lienApplication(`/Tickets?ticket=${ticket.idTicket}`);

/**
 * Contenu d'un e-mail, en HTML et en texte brut.
 * @param {object} contenu
 * @param {string} contenu.titre
 * @param {string[]} [contenu.paragraphes]
 * @param {Array<[string, string]>} [contenu.details]   lignes « libellé : valeur »
 * @param {{ titre: string, texte: string }} [contenu.bloc] texte mis en avant
 * @param {string[]} [contenu.liste]
 * @param {{ texte: string, url: string|null }} [contenu.bouton]
 * @param {string} [contenu.note]
 */
export const composerMail = ({ titre, paragraphes = [], details = [], bloc, liste = [], bouton, note }) => {
    const p = (html) => `<p style="margin:0 0 14px;">${html}</p>`;
    const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:24px 12px;background:#f3f4f6;">
<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:28px;">
<h1 style="font-size:20px;line-height:1.3;margin:0 0 16px;color:#111827;">${echapperHtml(titre)}</h1>
${paragraphes.map((texte) => p(multiligne(texte))).join('\n')}
${details.length ? `<table role="presentation" style="border-collapse:collapse;margin:0 0 16px;">${details.map(([libelle, valeur]) => `<tr><td style="padding:3px 16px 3px 0;color:#6b7280;vertical-align:top;">${echapperHtml(libelle)}</td><td style="padding:3px 0;">${echapperHtml(valeur)}</td></tr>`).join('')}</table>` : ''}
${bloc ? `<div style="background:#f3f4f6;border-radius:6px;padding:14px 16px;margin:0 0 16px;"><strong>${echapperHtml(bloc.titre)}</strong><br>${multiligne(bloc.texte)}</div>` : ''}
${liste.length ? `<ul style="margin:0 0 16px;padding-left:20px;">${liste.map((ligne) => `<li style="margin-bottom:6px;">${echapperHtml(ligne)}</li>`).join('')}</ul>` : ''}
${note ? p(multiligne(note)) : ''}
${bouton?.url ? `<p style="margin:22px 0;"><a href="${echapperHtml(bouton.url)}" style="background:#1d4ed8;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:6px;display:inline-block;">${echapperHtml(bouton.texte)}</a></p>` : ''}
<p style="margin:22px 0 0;color:#6b7280;font-size:12px;">E-mail automatique, merci de ne pas y répondre.</p>
</div></body></html>`;
    const text = [
        titre,
        ...paragraphes,
        details.map(([libelle, valeur]) => `${libelle} : ${valeur}`).join('\n'),
        bloc && `${bloc.titre}\n${bloc.texte}`,
        liste.map((ligne) => `- ${ligne}`).join('\n'),
        note,
        bouton?.url && `${bouton.texte} : ${bouton.url}`,
    ].filter(Boolean).join('\n\n');
    return { html, text };
};

/**
 * Envoie un e-mail. Chaque boîte d'expédition configurée est essayée à son
 * tour : un mot de passe périmé sur l'une n'empêche pas l'envoi.
 * @returns {Promise<boolean>} true si l'e-mail est parti
 */
export const envoyerMail = async (destinataires, sujet, contenu) => {
    const adresses = [...new Set(destinataires.filter(Boolean))];
    if (!notificationsActives() || adresses.length === 0) return false;

    const { html, text } = composerMail(contenu);
    for (const config of await listerConfigsSmtp(prisma)) {
        try {
            await creerTransporteurSmtp(config).sendMail({
                from: `"Support IT" <${config.email_exp}>`,
                to: adresses.join(', '),
                subject: uneLigne(sujet),
                html,
                text,
            });
            return true;
        } catch (error) {
            console.error(`[notification] Échec d'envoi depuis ${config.email_exp} :`, error.message);
        }
    }
    return false;
};

const adressePrincipale = (user) => (user.emails.find((e) => e.is_primary) ?? user.emails[0])?.email ?? null;
const SELECT_ADRESSE = { id_n: true, emails: { select: { email: true, is_primary: true }, orderBy: { id_uEmail: 'asc' } } };

// Adresse d'une personne, ou rien si son compte est désactivé
const adressesDe = async (idN) => {
    if (!idN) return [];
    const user = await prisma.users.findFirst({ where: { id_n: idN, is_active: true }, select: SELECT_ADRESSE });
    return user ? [adressePrincipale(user)].filter(Boolean) : [];
};

/**
 * Adresses de la DSI : ALERTES_EMAILS (séparées par des virgules) si la variable
 * est définie, sinon tous les comptes IT_ADMIN actifs.
 * @param {number|null} [saufIdN] matricule à ne pas prévenir (auteur de l'action)
 */
export const adressesDsi = async (saufIdN = null) => {
    const imposees = (process.env.ALERTES_EMAILS ?? '').split(',').map((a) => a.trim()).filter(Boolean);
    if (imposees.length > 0) {
        const auteur = (await adressesDe(saufIdN)).map((a) => a.toLowerCase());
        return imposees.filter((a) => !auteur.includes(a.toLowerCase()));
    }
    const admins = await prisma.users.findMany({ where: { role: 'IT_ADMIN', is_active: true }, select: SELECT_ADRESSE });
    return admins.filter((u) => u.id_n !== saufIdN).map(adressePrincipale).filter(Boolean);
};

// --- Envois en arrière-plan ---------------------------------------------------

const enCours = new Set();
const enArrierePlan = (nom, travail) => {
    if (!notificationsActives()) return;
    const promesse = Promise.resolve()
        .then(travail)
        .catch((error) => console.error(`[notification] ${nom} :`, error))
        .finally(() => enCours.delete(promesse));
    enCours.add(promesse);
};
/** Attend la fin des envois lancés (tests, scripts). */
export const attendreNotifications = async () => {
    while (enCours.size > 0) await Promise.all(enCours);
};

// --- Tickets ------------------------------------------------------------------

const SELECT_TICKET = {
    idTicket: true, numeroTicket: true, titre: true, description: true, priorite: true, statut: true,
    idDemandeur: true, nomDemandeur: true, idAssigne: true, nomAssigne: true,
    materiels: { select: { code_pc: true, local: { select: { nom_local: true } } } },
    demandeur: { select: { materiel: { select: { utilisateur: true, equipe: true } } } },
    assigneA: { select: { materiel: { select: { utilisateur: true } } } },
    fermeture: { select: { solution: true, fermePar: true } },
};
const chargerTicket = (idTicket) => prisma.ticket.findUnique({ where: { idTicket }, select: SELECT_TICKET });
const nomDemandeur = (t) => t.demandeur?.materiel?.utilisateur || t.nomDemandeur || `N° ${t.idDemandeur ?? '—'}`;
const nomAssigne = (t) => t.assigneA?.materiel?.utilisateur || t.nomAssigne || 'La DSI';
const boutonTicket = (texte, ticket) => ({ texte, url: lienTicket(ticket) });

const mailPriseEnCharge = async (ticket, idAuteur) => {
    if (!ticket.idAssigne || ticket.idDemandeur === idAuteur || ticket.idDemandeur === ticket.idAssigne) return;
    await envoyerMail(await adressesDe(ticket.idDemandeur), `Votre demande est prise en charge : ${ticket.titre}`, {
        titre: 'Votre demande est prise en charge',
        paragraphes: [`${nomAssigne(ticket)} s'occupe de votre demande.`],
        details: [['Demande', ticket.titre], ['Numéro', ticket.numeroTicket]],
        bouton: boutonTicket('Voir ma demande', ticket),
    });
};

/** Ticket créé : la DSI est prévenue ; le demandeur aussi s'il est déjà pris en charge. */
export const notifierTicketCree = (idTicket, idAuteur) => enArrierePlan('ticket créé', async () => {
    const ticket = await chargerTicket(idTicket);
    if (!ticket) return;
    const { materiel } = ticket.demandeur ?? {};
    const poste = [ticket.materiels?.code_pc, ticket.materiels?.local?.nom_local].filter(Boolean).join(' · ');
    const prefixe = ticket.priorite === 'URGENTE' ? '[Urgent] ' : '';
    await envoyerMail(await adressesDsi(idAuteur), `${prefixe}Nouveau ticket de ${nomDemandeur(ticket)} : ${ticket.titre}`, {
        titre: `Nouveau ticket : ${ticket.titre}`,
        details: [
            ['Demandeur', [nomDemandeur(ticket), materiel?.equipe && `(${materiel.equipe})`].filter(Boolean).join(' ')],
            ...(poste ? [['Poste', poste]] : []),
            ['Priorité', LIBELLES_PRIORITE[ticket.priorite] ?? ticket.priorite],
            ['Numéro', ticket.numeroTicket],
        ],
        bloc: { titre: 'Description', texte: ticket.description },
        bouton: boutonTicket('Ouvrir le ticket', ticket),
    });
    await mailPriseEnCharge(ticket, idAuteur);
});

/** Ticket assigné à un technicien : le demandeur sait qui s'en occupe. */
export const notifierPriseEnCharge = (idTicket, idAuteur) => enArrierePlan('prise en charge', async () => {
    const ticket = await chargerTicket(idTicket);
    if (ticket) await mailPriseEnCharge(ticket, idAuteur);
});

/**
 * Commentaire : l'autre partie est prévenue. Le demandeur a écrit : le technicien
 * assigné, sinon la DSI. Quelqu'un d'autre a écrit : le demandeur.
 */
export const notifierCommentaire = (idCommentaire) => enArrierePlan('commentaire', async () => {
    const commentaire = await prisma.historiqueCommentaire.findUnique({ where: { idCommentaire } });
    const ticket = commentaire && await chargerTicket(commentaire.idTicket);
    if (!ticket) return;
    const { idAuteur } = commentaire;
    const parDemandeur = idAuteur === ticket.idDemandeur;
    let destinataires;
    if (!parDemandeur) destinataires = await adressesDe(ticket.idDemandeur);
    else {
        destinataires = ticket.idAssigne === idAuteur ? [] : await adressesDe(ticket.idAssigne);
        if (destinataires.length === 0) destinataires = await adressesDsi(idAuteur);
    }
    await envoyerMail(destinataires, `Nouveau commentaire : ${ticket.titre} (${ticket.numeroTicket})`, {
        titre: parDemandeur ? `Nouveau commentaire sur le ticket ${ticket.numeroTicket}` : 'Nouveau commentaire sur votre demande',
        details: [['Demande', ticket.titre], ['Numéro', ticket.numeroTicket]],
        bloc: { titre: `${commentaire.nomAuteur || 'DSI'} a écrit :`, texte: commentaire.contenu },
        bouton: boutonTicket(parDemandeur ? 'Ouvrir le ticket' : 'Voir ma demande', ticket),
    });
});

/** Ticket résolu : le demandeur reçoit la solution. */
export const notifierTicketResolu = (idTicket) => enArrierePlan('ticket résolu', async () => {
    const ticket = await chargerTicket(idTicket);
    if (!ticket?.fermeture || ticket.fermeture.fermePar === ticket.idDemandeur) return;
    await envoyerMail(await adressesDe(ticket.idDemandeur), `Votre demande est résolue : ${ticket.titre}`, {
        titre: 'Votre demande est résolue',
        details: [['Demande', ticket.titre], ['Numéro', ticket.numeroTicket]],
        bloc: { titre: 'Solution', texte: ticket.fermeture.solution },
        note: 'Le problème revient ? Créez une nouvelle demande en indiquant ce numéro.',
        bouton: boutonTicket('Voir ma demande', ticket),
    });
});

// --- Alertes à la DSI ---------------------------------------------------------

// Alertes pas encore parties (SMTP en panne) : retentées par la veille
// (services/veilleService.js). Gardées en mémoire seulement.
const ALERTES_MAX = 20;
const alertesEnAttente = [];

/**
 * Alerte la DSI. Si l'envoi échoue, l'alerte est gardée pour un nouvel essai.
 * Ne lève jamais d'erreur.
 * @returns {Promise<boolean>} true si l'e-mail est parti
 */
export const alerterDsi = async (sujet, contenu) => {
    if (!notificationsActives()) return false;
    try {
        if (await envoyerMail(await adressesDsi(), sujet, contenu)) return true;
    } catch (error) {
        console.error('[notification] alerte DSI :', error);
    }
    if (alertesEnAttente.length < ALERTES_MAX) alertesEnAttente.push({ sujet, contenu });
    return false;
};

/** Retente les alertes en attente, dans l'ordre ; s'arrête au premier échec. */
export const renvoyerAlertesEnAttente = async () => {
    while (alertesEnAttente.length > 0) {
        const { sujet, contenu } = alertesEnAttente[0];
        if (!await envoyerMail(await adressesDsi(), sujet, contenu)) return;
        alertesEnAttente.shift();
    }
};
