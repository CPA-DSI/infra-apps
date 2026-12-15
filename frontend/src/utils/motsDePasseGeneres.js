import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { MySwal, notify, swalButtons } from './swal';
import { escapeHtml } from './escapeHtml';
import { dateDuJour } from './dateDuJour';

// Mots de passe de connexion générés par le serveur : seul leur hachage est
// enregistré, ils ne peuvent donc être montrés qu'une fois, juste après leur création.
// Ni clic à côté ni Échap : la fenêtre ne doit pas se fermer par mégarde.
const FENETRE_UNIQUE = { allowOutsideClick: false, allowEscapeKey: false };

const copier = async (texte) => {
    try {
        await navigator.clipboard.writeText(texte);
        return true;
    } catch {
        return false;
    }
};

/**
 * Affiche une fois le mot de passe provisoire d'un compte.
 * @param {{ titre?: string, email?: string, motDePasse: string }} params
 */
export const afficherMotDePasseGenere = ({ titre = 'Mot de passe provisoire', email, motDePasse }) => MySwal.fire({
    ...swalButtons('primary'),
    ...FENETRE_UNIQUE,
    icon: 'success',
    title: titre,
    html: `${email ? `<p>${escapeHtml(email)}</p>` : ''}`
        + `<p><code style="font-size:1.4rem;user-select:all">${escapeHtml(motDePasse)}</code></p>`
        + '<p>Notez-le maintenant : il ne pourra plus être affiché. '
        + 'L\'utilisateur devra le changer à sa prochaine connexion.</p>',
    showDenyButton: true,
    denyButtonText: 'Copier',
    confirmButtonText: 'J\'ai noté le mot de passe',
    // « Copier » laisse la fenêtre ouverte
    preDeny: async () => {
        const copie = await copier(motDePasse);
        MySwal.getDenyButton().textContent = copie ? 'Copié' : 'Copie impossible';
        return false;
    },
});

/**
 * Après un import : propose une seule fois la liste des mots de passe provisoires.
 * @param {Array<{ id_n: number, nom?: string, email: string, motDePasse: string }>} comptes
 */
export const proposerListeMotsDePasse = async (comptes = []) => {
    if (comptes.length === 0) return;
    const { isConfirmed } = await MySwal.fire({
        ...swalButtons('primary'),
        ...FENETRE_UNIQUE,
        icon: 'warning',
        title: `${comptes.length} mot(s) de passe provisoire(s)`,
        text: 'Téléchargez la liste maintenant : elle ne pourra plus être obtenue ensuite. '
            + 'Supprimez le fichier une fois les mots de passe communiqués.',
        showCancelButton: true,
        confirmButtonText: 'Télécharger la liste',
        cancelButtonText: 'Continuer sans la liste',
    });
    if (!isConfirmed) return;

    const feuille = XLSX.utils.json_to_sheet(comptes.map((c) => ({
        'N°': c.id_n,
        ...(c.nom ? { Utilisateur: c.nom } : {}),
        Email: c.email,
        'Mot de passe provisoire': c.motDePasse,
    })));
    const classeur = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(classeur, feuille, 'Mots de passe');
    const contenu = XLSX.write(classeur, { bookType: 'xlsx', type: 'array' });
    saveAs(new Blob([contenu], { type: 'application/octet-stream' }), `mots_de_passe_provisoires_${dateDuJour()}.xlsx`);
    notify('Liste téléchargée.', 'success');
};
