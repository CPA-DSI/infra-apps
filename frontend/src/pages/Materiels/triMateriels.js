// Ordre du tableau des matériels : les PC en stock restent toujours à la fin,
// quels que soient la colonne triée et le sens du tri.

/** PC sans utilisateur (une fiche « Sans poste » n'a pas de PC : pas du stock). */
export const estEnStock = (materiel) => !materiel.est_vide && (materiel.id_n === null || materiel.id_n === undefined);

/** Place le stock à la fin, sans changer l'ordre à l'intérieur de chaque groupe. */
export const stockEnDernier = (materiels) => [
  ...materiels.filter((m) => !estEnStock(m)),
  ...materiels.filter(estEnStock),
];

const estVide = (valeur) => valeur === null || valeur === undefined || valeur === '';

const comparer = (a, b) => (typeof a === 'number' && typeof b === 'number'
  ? a - b
  : String(a).localeCompare(String(b), 'fr', { numeric: true, sensitivity: 'base' }));

/**
 * Tri d'une colonne (prop sortFunction du DataTable). Les valeurs vides viennent
 * après les autres dans les deux sens.
 */
export const trierMateriels = (materiels, selecteur, sens) => stockEnDernier(
  [...materiels].sort((ligneA, ligneB) => {
    const [a, b] = [selecteur(ligneA), selecteur(ligneB)];
    if (estVide(a) || estVide(b)) return Number(estVide(a)) - Number(estVide(b));
    return sens === 'desc' ? comparer(b, a) : comparer(a, b);
  }),
);
