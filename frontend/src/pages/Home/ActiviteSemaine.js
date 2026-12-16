// Tickets créés et résolus, jour par jour, depuis lundi.
import React from 'react';
import dayjs from 'dayjs';
import BarresTickets from './BarresTickets';

const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/** Samedi et dimanche n'apparaissent que s'il s'y est passé quelque chose. */
export const activiteSemaine = (tickets, aujourdhui = dayjs()) => {
  const lundi = aujourdhui.startOf('day').subtract((aujourdhui.day() + 6) % 7, 'day');
  return JOURS.map((nom, i) => {
    const jour = lundi.add(i, 'day');
    const leJour = (date) => Boolean(date) && dayjs(date).isSame(jour, 'day');
    return {
      nom,
      court: nom.slice(0, 3),
      aVenir: jour.isAfter(aujourdhui),
      crees: tickets.filter((t) => leJour(t.dateCreation)).length,
      resolus: tickets.filter((t) => leJour(t.fermeture?.dateFermeture)).length,
    };
  }).filter(({ crees, resolus }, i) => i < 5 || crees + resolus > 0);
};

const ActiviteSemaine = ({ tickets }) => {
  const jours = activiteSemaine(tickets);
  const vide = jours.every(({ crees, resolus }) => crees + resolus === 0);
  return (
    <section className="syn-carte" aria-labelledby="act-titre">
      <h2 id="act-titre" className="syn-carte-titre">Cette semaine</h2>
      {vide ? <p className="syn-vide">Aucun ticket créé ni résolu depuis lundi.</p> : <BarresTickets points={jours} />}
    </section>
  );
};

export default ActiviteSemaine;
