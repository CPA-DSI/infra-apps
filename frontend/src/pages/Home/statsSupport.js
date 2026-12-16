// Chiffres de la vue d'ensemble du support, calculés à partir de la liste des tickets.
import dayjs from 'dayjs';
import { activiteSemaine } from './ActiviteSemaine';

const lundi = (date) => date.startOf('day').subtract((date.day() + 6) % 7, 'day');

// nombre : jours, semaines ou mois affichés, la période en cours comprise
export const PERIODES = [
  { cle: 'semaine', libelle: 'Semaine', nombre: 1, unite: 'week', par: 'jour' },
  { cle: '4-semaines', libelle: '4 semaines', nombre: 4, unite: 'week', par: 'semaine' },
  { cle: '3-mois', libelle: '3 mois', nombre: 13, unite: 'week', par: 'semaine' },
  { cle: '12-mois', libelle: '12 mois', nombre: 12, unite: 'month', par: 'mois' },
];

/**
 * Bornes de la période (jusqu'à aujourd'hui inclus) et de la précédente, arrêtée
 * au même avancement pour que la comparaison soit juste.
 */
export const bornesPeriode = ({ nombre, unite }, maintenant = dayjs()) => {
  const debutUnite = unite === 'week' ? lundi(maintenant) : maintenant.startOf('month');
  const debut = debutUnite.subtract(nombre - 1, unite);
  return {
    debut,
    fin: maintenant.endOf('day'),
    precedente: { debut: debut.subtract(nombre, unite), fin: maintenant.subtract(nombre, unite).endOf('day') },
  };
};

const entre = (date, debut, fin) => {
  if (!date) return false;
  const t = new Date(date).getTime();
  return t >= debut.valueOf() && t <= fin.valueOf();
};

const resolusEntre = (tickets, { debut, fin }) => tickets.filter((t) => entre(t.fermeture?.dateFermeture, debut, fin));

/** Tickets résolus : { total, aTemps, suivis, pourcentage, delaiMoyen (ms) } ; null sans donnée. */
export const resumeResolus = (tickets, bornes) => {
  const resolus = resolusEntre(tickets, bornes);
  const suivis = resolus.filter((t) => typeof t.resoluDansDelai === 'boolean');
  const aTemps = suivis.filter((t) => t.resoluDansDelai).length;
  const delais = resolus.map((t) => new Date(t.fermeture.dateFermeture) - new Date(t.dateCreation)).filter((ms) => ms >= 0);
  return {
    total: resolus.length,
    suivis: suivis.length,
    aTemps,
    pourcentage: suivis.length ? Math.round((aTemps / suivis.length) * 100) : null,
    delaiMoyen: delais.length ? delais.reduce((somme, ms) => somme + ms, 0) / delais.length : null,
  };
};

const nomPoint = (debut, unite) => (unite === 'week'
  ? { nom: `Semaine du ${debut.toDate().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`, court: debut.toDate().toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) }
  : { nom: debut.toDate().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }), court: debut.toDate().toLocaleDateString('fr-FR', { month: 'short' }) });

/** Tickets créés et résolus, point par point, pour BarresTickets. */
export const serieTickets = (tickets, periode, maintenant = dayjs()) => {
  if (periode.par === 'jour') return activiteSemaine(tickets, maintenant);
  const { debut } = bornesPeriode(periode, maintenant);
  return Array.from({ length: periode.nombre }, (_, i) => {
    const point = debut.add(i, periode.unite);
    const bornes = { debut: point, fin: point.add(1, periode.unite).subtract(1, 'millisecond') };
    return {
      ...nomPoint(point, periode.unite),
      crees: tickets.filter((t) => entre(t.dateCreation, bornes.debut, bornes.fin)).length,
      resolus: resolusEntre(tickets, bornes).length,
    };
  });
};
