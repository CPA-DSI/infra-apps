import { apiClient, getErrorMessage } from './client';

export const fetchMaterielsWithUsers = async () => {
  try {
    const response = await apiClient.get('/materiels?includeUser=true');
    const sortedData = response.data.sort((a, b) => a.id_n - b.id_n);
    return sortedData;
  } catch (error) {
    throw new Error(getErrorMessage(error) || 'Erreur lors de fetchMaterielsWithUsers');
  }
};

export const fetchMaterielsByMarque = async () => {
  try {
    const response = await apiClient.get('/materiels');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchMaterielsByLocal = async () => {
  try {
    const response = await apiClient.get('/materiels/count-by-local');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchEcranStats = async () => {
  try {
    const response = await apiClient.get('/materiels/stats-ecrans');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchCountEquipe = async () => {
  try {
    const response = await apiClient.get('/materiels/count-equipe');
    return response.data;
  } catch (error) {
    if (error.response) {
      console.error("Réponse d'erreur du serveur:", error.response.data);
    }
    throw error;
  }
};

// Récupère les détails complets par équipe
export const fetchEquipeDetails = async () => {
  try {
    const response = await apiClient.get('/materiels/equipe-details');
    return response.data;
  } catch (error) {
    if (error.response) {
      console.error("Réponse d'erreur du serveur:", error.response.data);
    }
    throw error;
  }
};

export const fetchDisques = async () => {
  try {
    const response = await apiClient.get('/materiels/disques');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// equipe : limite l'état du parc à une équipe (vide = tout le parc).
export const fetchEtatParc = async (equipe = '') => {
  try {
    const response = await apiClient.get('/materiels/etat-parc', { params: equipe ? { equipe } : {} });
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// État physique des PC (etat_pc, âge, batterie) ; '' = tout le parc.
export const fetchEtatPhysique = async (equipe = '') => {
  try {
    const response = await apiClient.get('/materiels/etat-physique', { params: equipe ? { equipe } : {} });
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchAllMateriels = async () => {
  try {
    const response = await apiClient.get('/materiels_all');
    const sortedData = response.data.sort((a, b) => a.id_n - b.id_n);
    return sortedData;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchTechnicians = async () => {
  try {
    const response = await apiClient.get('/materiels_all/technicians');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchAllMaterielsIt = async () => {
  try {
    const response = await apiClient.get('/materiels_all');

    const sortedData = response.data
      // 1. Filtrer pour ne garder que l'équipe Informatique DSI uniquement
      .filter(item => item.equipe === 'Informatique DSI')
      // 2. Trier par id_n (ordre croissant)
      .sort((a, b) => (a.id_n || 0) - (b.id_n || 0));

    return sortedData;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchAllMaterielsByIdN = async () => {
  try {
    const response = await apiClient.get('/materiels_all');
    const sortedData = response.data.sort((a, b) => a.id_n - b.id_n);
    return sortedData;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchMateriels = async () => {
  // Liste simple (sans relations) ; un USER ne reçoit que ses propres matériels
  const response = await apiClient.get('/materiels_all/simple');
  return response.data;
};

export const addMateriel = async (materielData) => {
  try {
    const response = await apiClient.post('/materiels_all', materielData);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const updateMateriel = async (id, materielData) => {
  try {
    const response = await apiClient.put(`/materiels_all/${id}`, materielData);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// champ : 'mdp_pc' (session locale) ou 'mdp_admin'. Chaque appel est enregistré dans le journal.
export const fetchMaterielPassword = async (id, champ) => {
  try {
    const response = await apiClient.post(`/materiels_all/${id}/mot-de-passe`, { champ });
    return response.data.motDePasse;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// --- Affectations ---

export const fetchBeneficiaires = async () => {
  try {
    const response = await apiClient.get('/materiels_all/affectation/beneficiaires');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// data : { id_n (null = stock), utilisateur, equipe, id_local?, motif?, etat_remise?, commentaire?,
//          mode_conflit? (si le bénéficiaire a déjà un PC : 'stock' ou 'echanger'), etat_ancien_pc? }
export const affecterMateriel = async (id, data) => {
  try {
    const response = await apiClient.post(`/materiels_all/${id}/affecter`, data);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const fetchAffectationsMateriel = async (id) => {
  try {
    const response = await apiClient.get(`/materiels_all/${id}/affectations`);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const deleteMateriel = async (id) => {
  try {
    const response = await apiClient.delete(`/materiels_all/${id}`);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// --- Corbeille (fiches supprimées) ---

export const fetchCorbeille = async () => {
  try {
    const response = await apiClient.get('/materiels_all/corbeille');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// Seuls les PC sont restaurables : ils reviennent en stock.
export const restaurerMateriel = async (id) => {
  try {
    const response = await apiClient.post(`/materiels_all/${id}/restaurer`);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};


// Fiche d'un poste ouverte depuis son étiquette QR (page /m/:reference) :
// code PC, ou identifiant de la fiche
export const fetchFichePoste = async (reference) => {
  try {
    const response = await apiClient.get(`/materiels_all/fiche/${encodeURIComponent(reference)}`);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// --- Codes PC manquants (étiquettes QR) ---
const avecErreurLisible = async (requete) => {
  try {
    return (await requete).data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

/** PC sans code, avec le code proposé ou la raison de le saisir (aperçu). */
export const fetchCodesManquants = () => avecErreurLisible(apiClient.get('/materiels_all/codes-manquants'));

/** Attribue les codes proposés aux PC listés : { attribues: [{ id_materiels, code_pc, … }] }. */
export const attribuerCodesManquants = (ids) => avecErreurLisible(apiClient.post('/materiels_all/codes-manquants', { ids }));

/** Code proposé pour un PC : { code_pc } ou { code_pc: null, raison }. */
export const fetchCodePropose = (id) => avecErreurLisible(apiClient.get(`/materiels_all/${id}/code-propose`));

/** Attribue au PC le code de son site : { code_pc }. */
export const attribuerCodeAuto = (id) => avecErreurLisible(apiClient.post(`/materiels_all/${id}/code-auto`));
