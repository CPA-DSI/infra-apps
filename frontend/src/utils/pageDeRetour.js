// Page à ouvrir après la connexion : celle que la personne demandait (étiquette QR
// scannée, lien d'un e-mail), transmise dans l'état de navigation par AppLayout.
// Seul un chemin interne est accepté.
const PAGE_PAR_DEFAUT = '/Home';

export const pageDeRetour = (state) => {
  const retour = state?.retour;
  return typeof retour === 'string' && /^\/(?![/\\])/.test(retour) ? retour : PAGE_PAR_DEFAUT;
};
