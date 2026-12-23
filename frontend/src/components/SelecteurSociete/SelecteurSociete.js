import React from 'react';
import { SOCIETES } from '../../services/societe';
import { useSociete } from '../../contexts/SocieteContext';
import './SelecteurSociete.css';

// Sélecteur RFC / CPA de la page de connexion. Le rôle n'y est pas encore
// connu : le choix est mémorisé et ne s'applique qu'aux IT_ADMIN et DIRECTION
// une fois connectés. Il filtre les matériels, écrans, tickets, interventions,
// utilisateurs et tableaux de bord du parc ; le stock et les documents restent
// communs.
const SelecteurSociete = ({ ariaLabelledBy }) => {
  const { choix, choisirSociete } = useSociete();

  return (
    <div
      className="selecteur-societe"
      role="radiogroup"
      aria-label={ariaLabelledBy ? undefined : 'Société affichée'}
      aria-labelledby={ariaLabelledBy}
    >
      {SOCIETES.map(({ valeur, libelle }) => {
        const actif = choix === valeur;
        return (
          <button
            key={libelle}
            type="button"
            role="radio"
            aria-checked={actif}
            className={`selecteur-societe__choix${actif ? ` is-actif societe-${valeur || 'tous'}` : ''}`}
            onClick={() => !actif && choisirSociete(valeur)}
          >
            {libelle}
          </button>
        );
      })}
    </div>
  );
};

export default SelecteurSociete;
