// Délai cible des tickets et échéance des documents : textes courts et tonalités.
// La date limite d'un ticket (dateLimite) est calculée par l'API
// (backend-Prisma/constants/delaisTickets.js) ; ici, on ne fait que l'afficher.
import dayjs from 'dayjs';

const MINUTE = 60 * 1000;
const HEURE = 60 * MINUTE;
const JOUR = 24 * HEURE;
const BIENTOT_MS = 4 * HEURE;

/** Durée arrondie à une seule unité : « 25 min », « 5 h », « 3 j ». */
export const dureeCourte = (ms) => {
  if (ms < HEURE) return `${Math.max(1, Math.floor(ms / MINUTE))} min`;
  return ms < JOUR ? `${Math.floor(ms / HEURE)} h` : `${Math.floor(ms / JOUR)} j`;
};

/** Durée en jours et heures : « 45 min », « 5 h », « 1 j 2 h ». */
export const dureeJoursHeures = (ms) => {
  if (ms < HEURE) return dureeCourte(ms);
  const heures = Math.round(ms / HEURE);
  const [jours, reste] = [Math.floor(heures / 24), heures % 24];
  return [jours && `${jours} j`, reste && `${reste} h`].filter(Boolean).join(' ');
};

const estResolu = (ticket) => ticket.statut === 'RESOLU';

/** Retard d'un ticket ouvert, en ms (négatif : temps restant), ou null. */
export const retardTicket = (ticket, maintenant = Date.now()) => {
  if (!ticket.dateLimite || estResolu(ticket)) return null;
  return maintenant - new Date(ticket.dateLimite).getTime();
};

export const estEnRetard = (ticket, maintenant = Date.now()) => retardTicket(ticket, maintenant) > 0;

/** Suivi du délai d'un ticket : { texte, tone }, ou null s'il n'est pas connu. */
export const etatDelai = (ticket, maintenant = Date.now()) => {
  if (estResolu(ticket)) {
    if (typeof ticket.resoluDansDelai !== 'boolean') return null;
    return ticket.resoluDansDelai
      ? { texte: 'À temps', tone: 'success' }
      : { texte: 'Hors délai', tone: 'neutral' };
  }
  const retard = retardTicket(ticket, maintenant);
  if (retard === null) return null;
  if (retard > 0) return { texte: `Retard ${dureeCourte(retard)}`, tone: 'danger' };
  return { texte: `Reste ${dureeCourte(-retard)}`, tone: -retard < BIENTOT_MS ? 'warning' : 'neutral' };
};

/** Tri par urgence : le plus en retard d'abord, les tickets résolus à la fin. */
export const comparerDelais = (a, b) => {
  const rang = (ticket) => (retardTicket(ticket) === null ? Infinity : new Date(ticket.dateLimite).getTime());
  const [ra, rb] = [rang(a), rang(b)];
  return ra === rb ? 0 : ra - rb;
};

const PERIODE_SUIVI_JOURS = 30;

/** Part des tickets résolus à temps sur les 30 derniers jours : { total, aTemps, pourcentage }. */
export const resolusATemps = (tickets, maintenant = Date.now()) => {
  const debut = maintenant - PERIODE_SUIVI_JOURS * JOUR;
  const resolus = tickets.filter((t) => estResolu(t)
    && typeof t.resoluDansDelai === 'boolean'
    && new Date(t.fermeture?.dateFermeture).getTime() >= debut);
  const aTemps = resolus.filter((t) => t.resoluDansDelai).length;
  return { total: resolus.length, aTemps, pourcentage: resolus.length ? Math.round((aTemps / resolus.length) * 100) : null };
};

// --- Échéance d'un document (date sans heure) -------------------------------

/** Un document est « à surveiller » à partir du premier rappel envoyé par e-mail. */
export const ECHEANCE_PROCHE_JOURS = 60;

/** Nombre de jours avant l'échéance (négatif : dépassée), ou null. */
export const joursAvantEcheance = (dateEcheance, aujourdhui = dayjs()) => {
  if (!dateEcheance) return null;
  return dayjs(String(dateEcheance).slice(0, 10)).diff(dayjs(aujourdhui).startOf('day'), 'day');
};

export const echeanceAnnoncee = (doc, aujourdhui) => {
  const jours = joursAvantEcheance(doc.date_echeance, aujourdhui);
  return jours !== null && jours <= ECHEANCE_PROCHE_JOURS;
};

/** Échéance lisible : { texte, tone }, ou null sans échéance. */
export const etatEcheance = (dateEcheance, aujourdhui) => {
  const jours = joursAvantEcheance(dateEcheance, aujourdhui);
  if (jours === null) return null;
  if (jours < 0) return { texte: `Échu depuis ${-jours} j`, tone: 'danger' };
  if (jours === 0) return { texte: "Aujourd'hui", tone: 'danger' };
  const texte = `Dans ${jours} j`;
  if (jours <= 7) return { texte, tone: 'danger' };
  return { texte, tone: jours <= ECHEANCE_PROCHE_JOURS ? 'warning' : 'neutral' };
};

/** Tri par urgence : échéance la plus proche d'abord, documents sans échéance à la fin. */
export const comparerEcheances = (a, b) => {
  if (!a.date_echeance || !b.date_echeance) return Number(!a.date_echeance) - Number(!b.date_echeance);
  return String(a.date_echeance).localeCompare(String(b.date_echeance));
};
