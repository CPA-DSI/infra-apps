import React from 'react';
import { SOCIETES, libelleSociete } from '../../services/societe';
import { useSociete } from '../../contexts/SocieteContext';
import './SelecteurSociete.css';

// Sélecteur RFC / CPA de la barre du haut (IT_ADMIN et DIRECTION). Le choix
// filtre les matériels, écrans, tickets, interventions, utilisateurs et
// tableaux de bord du parc ; le stock et les documents restent communs.
const SelecteurSociete = () => {
  const { societe, choisirSociete, selecteurVisible } = useSociete();
  if (!selecteurVisible) return null;

  return (
    <div className="selecteur-societe" role="radiogroup" aria-label="Société affichée">
      {SOCIETES.map(({ valeur, libelle }) => {
        const actif = societe === valeur;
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

/** Rappel, en tête de page, de la société affichée (rien sous « Tous »). */
export const BandeauSociete = () => {
  const { societe } = useSociete();
  if (!societe) return null;

  return (
    <div className={`bandeau-societe societe-${societe}`} role="status">
      <strong>Données {libelleSociete(societe)} uniquement.</strong>{' '}
      <span>Le stock et les documents restent communs aux deux sociétés.</span>
    </div>
  );
};

export default SelecteurSociete;
