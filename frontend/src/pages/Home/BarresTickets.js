// Barres « créés / résolus » par jour, semaine ou mois, avec leur légende.
import React from 'react';

const HAUTEUR_MAX_PX = 88;

// Une période passée sans ticket affiche 0 ; une période à venir reste vide
const Barre = ({ nombre, max, serie, aVenir, hauteur }) => (
  <span className="act-serie">
    {!aVenir && <span className="act-valeur">{nombre}</span>}
    {nombre > 0 && (
      <span className={`act-barre act-barre--${serie}`} style={{ height: Math.max(4, (nombre / max) * hauteur) }} />
    )}
  </span>
);

const texteDetail = ({ nom, crees, resolus, aVenir }) => (aVenir
  ? `${nom} : à venir`
  : `${nom} : ${crees} créé${crees > 1 ? 's' : ''}, ${resolus} résolu${resolus > 1 ? 's' : ''}`);

/** points : [{ nom, court, crees, resolus, aVenir }] */
const BarresTickets = ({ points, hauteur = HAUTEUR_MAX_PX }) => {
  const max = Math.max(1, ...points.flatMap(({ crees, resolus }) => [crees, resolus]));
  const total = (cle) => points.reduce((somme, p) => somme + p[cle], 0);
  const serree = points.length > 7;
  return (
    <>
      <p className="act-legende">
        <span><span className="act-pastille act-barre--crees" aria-hidden="true" /> Créés : {total('crees')}</span>
        <span><span className="act-pastille act-barre--resolus" aria-hidden="true" /> Résolus : {total('resolus')}</span>
        {/* Sur téléphone, les nombres ne tiennent pas au-dessus des barres */}
        {serree && <span className="act-maximum">Barre la plus haute : {max}</span>}
      </p>
      <ul className={`act-jours ${serree ? 'act-jours--serree' : ''}`.trim()}>
        {points.map((p) => (
          <li key={p.nom} title={texteDetail(p)}>
            <span className="visually-hidden">{texteDetail(p)}</span>
            <span className="act-barres" style={{ height: hauteur + 22 }} aria-hidden="true">
              <Barre nombre={p.crees} max={max} serie="crees" aVenir={p.aVenir} hauteur={hauteur} />
              <Barre nombre={p.resolus} max={max} serie="resolus" aVenir={p.aVenir} hauteur={hauteur} />
            </span>
            <span className="act-nom" aria-hidden="true">{p.court}</span>
          </li>
        ))}
      </ul>
    </>
  );
};

export default BarresTickets;
