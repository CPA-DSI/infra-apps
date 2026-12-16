/** Vrai si l'adresse demande d'ouvrir un panneau à l'arrivée (/Materiels?importer=1). */
export const demandeDansUrl = (nom) => new URLSearchParams(window.location.search).get(nom) === '1';
