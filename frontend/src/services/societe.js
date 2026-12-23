// Société choisie dans le sélecteur RFC / CPA de la page de connexion.
// Gardée hors de React pour que l'intercepteur axios (services/api/client.js)
// l'ajoute à chaque requête dans l'en-tête X-Societe ; '' = toutes les sociétés.
// Le contexte (contexts/SocieteContext.js) la tient à jour.

export const SOCIETE_HEADER = 'X-Societe';
export const CLE_STOCKAGE = 'infra-apps:societe';

export const SOCIETES = [
  { valeur: '', libelle: 'Tous' },
  { valeur: 'RFC', libelle: 'RFC' },
  { valeur: 'CPA', libelle: 'EXPERTS CPA' },
];

const VALEURS = SOCIETES.map((s) => s.valeur);

/** 'RFC', 'CPA' ou '' (toutes). */
export const normaliserSociete = (valeur) => (VALEURS.includes(valeur) ? valeur : '');

/** Dernier choix de ce navigateur ('' si aucun ou stockage indisponible). */
export const lireChoixMemorise = () => {
  try {
    return normaliserSociete(window.localStorage.getItem(CLE_STOCKAGE));
  } catch {
    return '';
  }
};

export const memoriserChoix = (valeur) => {
  try {
    if (valeur) window.localStorage.setItem(CLE_STOCKAGE, valeur);
    else window.localStorage.removeItem(CLE_STOCKAGE);
  } catch {
    // Stockage refusé (navigation privée…) : le choix vaut pour cette session seulement
  }
};

let societeActive = '';

/** Société envoyée à l'API ('' = toutes). */
export const societeCourante = () => societeActive;

export const appliquerSociete = (valeur) => {
  societeActive = normaliserSociete(valeur);
};

/** En-têtes à ajouter à une requête : X-Societe si une société est choisie. */
export const entetesSociete = () => (societeActive ? { [SOCIETE_HEADER]: societeActive } : {});

/** Libellé affiché d'une société ('CPA' → 'EXPERTS CPA'), la valeur telle quelle sinon. */
export const libelleSociete = (valeur) => SOCIETES.find((s) => s.valeur === valeur)?.libelle ?? valeur;
