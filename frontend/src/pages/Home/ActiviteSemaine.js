// Tickets créés et résolus, jour par jour, depuis lundi.
import React from 'react';
import dayjs from 'dayjs';

const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const HAUTEUR_MAX_PX = 88;

/** Samedi et dimanche n'apparaissent que s'il s'y est passé quelque chose. */
export const activiteSemaine = (tickets, aujourdhui = dayjs()) => {
  const lundi = aujourdhui.startOf('day').subtract((aujourdhui.day() + 6) % 7, 'day');
  return JOURS.map((nom, i) => {
    const jour = lundi.add(i, 'day');
    const leJour = (date) => Boolean(date) && dayjs(date).isSame(jour, 'day');
    return {
      nom,
      aVenir: jour.isAfter(aujourdhui),
      crees: tickets.filter((t) => leJour(t.dateCreation)).length,
      resolus: tickets.filter((t) => leJour(t.fermeture?.dateFermeture)).length,
    };
  }).filter(({ crees, resolus }, i) => i < 5 || crees + resolus > 0);
};

// Un jour passé sans ticket affiche 0 ; un jour à venir reste vide
const Barre = ({ nombre, max, serie, aVenir }) => (
  <span className="act-serie">
    {!aVenir && <span className="act-valeur">{nombre}</span>}
    {nombre > 0 && (
      <span className={`act-barre act-barre--${serie}`} style={{ height: Math.max(4, (nombre / max) * HAUTEUR_MAX_PX) }} />
    )}
  </span>
);

const ActiviteSemaine = ({ tickets }) => {
  const jours = activiteSemaine(tickets);
  const max = Math.max(1, ...jours.flatMap(({ crees, resolus }) => [crees, resolus]));
  const total = (cle) => jours.reduce((somme, j) => somme + j[cle], 0);

  if (total('crees') + total('resolus') === 0) {
    return (
      <section className="syn-carte" aria-labelledby="act-titre">
        <h2 id="act-titre" className="syn-carte-titre">Cette semaine</h2>
        <p className="syn-vide">Aucun ticket créé ni résolu depuis lundi.</p>
      </section>
    );
  }

  return (
    <section className="syn-carte" aria-labelledby="act-titre">
      <h2 id="act-titre" className="syn-carte-titre">Cette semaine</h2>
      <p className="act-legende">
        <span><span className="act-pastille act-barre--crees" aria-hidden="true" /> Créés : {total('crees')}</span>
        <span><span className="act-pastille act-barre--resolus" aria-hidden="true" /> Résolus : {total('resolus')}</span>
      </p>
      <ul className="act-jours">
        {jours.map(({ nom, crees, resolus, aVenir }) => {
          const detail = aVenir ? `${nom} : à venir` : `${nom} : ${crees} créé${crees > 1 ? 's' : ''}, ${resolus} résolu${resolus > 1 ? 's' : ''}`;
          return (
            <li key={nom} title={detail}>
              <span className="visually-hidden">{detail}</span>
              <span className="act-barres" aria-hidden="true">
                <Barre nombre={crees} max={max} serie="crees" aVenir={aVenir} />
                <Barre nombre={resolus} max={max} serie="resolus" aVenir={aVenir} />
              </span>
              <span className="act-nom" aria-hidden="true">{nom.slice(0, 3)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default ActiviteSemaine;
