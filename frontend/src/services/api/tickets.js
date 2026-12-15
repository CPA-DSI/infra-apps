import { apiClient, getErrorMessage } from './client';

export const getTickets = async () => {
  try {
    const response = await apiClient.get('/tickets');
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const getTicketById = async (id) => {
  try {
    const response = await apiClient.get(`/tickets/${id}`);
    return response.data;
  } catch (error) {
    console.error('Erreur lors de la récupération du ticket:', error);
    throw error;
  }
};

export const createTicket = async (data) => {
  try {
    const response = await apiClient.post('/tickets', data);
    return response.data;
  } catch (error) {
    const userFriendlyErrorMessage = getErrorMessage(error);
    console.error("Détail de l'erreur d'API:", error.response?.data || error);
    throw new Error(userFriendlyErrorMessage);
  }
};

export const updateTicket = async (id, data) => {
  try {
    const response = await apiClient.put(`/tickets/${id}`, data);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

export const deleteTicket = async (id) => {
  try {
    const response = await apiClient.delete(`/tickets/${id}`);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// 'commentData' doit contenir : contenu, idTicket (l'auteur est l'utilisateur connecté, déduit côté serveur)
export const addCommentaire = async (commentData) => {
  const response = await apiClient.post('/commentaires', commentData);
  return response.data;
};

export const updateCommentaire = async (commentId, commentData) => {
  const response = await apiClient.put(`/commentaires/${commentId}`, commentData);
  return response.data;
};

export const deleteCommentaire = async (commentId) => {
  const response = await apiClient.delete(`/commentaires/${commentId}`);
  return response.data;
};

export const fetchCommentairesByTicket = async (ticketId) => {
  const response = await apiClient.get(`/commentaires/ticket/${ticketId}`);
  return response.data;
};

// Réservé IT_ADMIN/DIRECTION (permission tickets:close) ; 'fermé par' est déduit côté serveur.
// utilisateurBloque : case « l'utilisateur n'a pas pu travailler », reportée sur l'intervention créée.
export const closeTicket = async (ticketId, solution = '', motif = '', dureeResolution, utilisateurBloque = false) => {
  try {
    const response = await apiClient.put(`/tickets/${ticketId}/close`, { solution, motif, dureeResolution, utilisateurBloque });
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};

// Prise en charge, réservée IT_ADMIN/DIRECTION : technicien et priorité.
// Le serveur passe un ticket NOUVEAU en EN_COURS.
export const assignTicket = async (ticketId, { idAssigne, nomAssigne = '', priorite }) => {
  try {
    const response = await apiClient.put(`/tickets/${ticketId}/assign`, { idAssigne, nomAssigne, priorite });
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
};
