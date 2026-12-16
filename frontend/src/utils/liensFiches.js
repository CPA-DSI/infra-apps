// Adresse des fiches ouvertes par les étiquettes QR. Le code est préféré à
// l'identifiant : il ne change pas si la base est vidée puis réimportée.
const chemin = (prefixe, code, id) => `/${prefixe}/${encodeURIComponent(code?.trim() || id)}`;

export const cheminPoste = (poste) => chemin('m', poste.code_pc, poste.id_materiels);
export const cheminEcran = (ecran) => chemin('e', ecran.code_ecran, ecran.id_ecran);
