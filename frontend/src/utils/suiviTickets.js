// Suivi des tickets ouverts : mêmes règles pour l'accueil (Home/HomeSynthese.js) et
// pour le filtre de la liste (/Tickets?suivi=…), pour que les chiffres concordent.
import { estEnRetard } from './delais';

const estOuvert = (ticket) => ticket.statut !== 'RESOLU' && !ticket.fermeture;

/** Ticket ouvert en attente de prise en charge par la DSI. */
export const estNonAssigne = (ticket) => !ticket.idAssigne && estOuvert(ticket);

/** Ticket ouvert dont la date limite tombe aujourd'hui, sans être dépassée. */
export const estAFinirAujourdhui = (ticket, maintenant = new Date()) => {
  if (!ticket.dateLimite || !estOuvert(ticket)) return false;
  const limite = new Date(ticket.dateLimite);
  return limite >= maintenant && limite.toDateString() === maintenant.toDateString();
};

const estAMoi = (ticket, idN) => Boolean(idN) && Number(ticket.idAssigne) === Number(idN) && estOuvert(ticket);

// Clé (dans l'adresse) : libellé du filtre et règle (ticket, matricule de l'utilisateur)
export const SUIVIS = {
  EN_RETARD: { libelle: 'En retard', garder: (t) => estEnRetard(t) },
  AUJOURDHUI: { libelle: "À finir aujourd'hui", garder: (t) => estAFinirAujourdhui(t) },
  NON_ASSIGNES: { libelle: 'Non assignés', garder: estNonAssigne },
  MES_TICKETS: { libelle: 'Mes tickets', garder: estAMoi },
  OUVERTS: { libelle: 'Tous les tickets ouverts', garder: estOuvert },
};

export const filtrerSuivi = (tickets, suivi, idN) => tickets.filter((t) => SUIVIS[suivi].garder(t, idN));
