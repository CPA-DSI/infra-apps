import React from 'react';
import { SOCIETES, libelleSociete } from '../../services/societe';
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

/**
 * Pastille de la barre du haut : rappelle la société choisie à la connexion
 * (IT_ADMIN et DIRECTION, seuls concernés par le filtre ; rien pour les autres).
 */
export const PastilleSociete = () => {
  const { societe, selecteurVisible } = useSociete();
  if (!selecteurVisible) return null;

  const libelle = societe ? libelleSociete(societe) : 'Toutes sociétés';
  return (
    <span
      className={`pastille-societe societe-${societe || 'tous'}`}
      title="Société choisie à la connexion. Déconnectez-vous pour en changer."
      aria-label={`Société affichée : ${libelle}`}
    >
      {libelle}
    </span>
  );
};

export default SelecteurSociete;
