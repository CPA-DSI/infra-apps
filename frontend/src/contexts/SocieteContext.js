import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { appliquerSociete, lireChoixMemorise, memoriserChoix, normaliserSociete } from '../services/societe';

// Rôles qui voient tout le parc : eux seuls ont le sélecteur RFC / CPA. Un
// utilisateur simple ne voit que ses propres données, sans filtre de société.
const ROLES_AVEC_SELECTEUR = ['IT_ADMIN', 'DIRECTION'];

const SocieteContext = createContext({ societe: '', choisirSociete: () => {}, selecteurVisible: false });

export const SocieteProvider = ({ children }) => {
  const { user } = useAuth();
  const [choix, setChoix] = useState(lireChoixMemorise);
  const selecteurVisible = ROLES_AVEC_SELECTEUR.includes(user?.role);
  const societe = selecteurVisible ? choix : '';

  // Appliqué pendant le rendu, pas dans un effet : les pages chargent leurs
  // données dans leurs propres effets, qui passent avant ceux de ce fournisseur.
  appliquerSociete(societe);

  const choisirSociete = useCallback((valeur) => {
    const v = normaliserSociete(valeur);
    appliquerSociete(v);
    memoriserChoix(v);
    setChoix(v);
  }, []);

  const value = useMemo(() => ({ societe, choisirSociete, selecteurVisible }), [societe, choisirSociete, selecteurVisible]);

  return <SocieteContext.Provider value={value}>{children}</SocieteContext.Provider>;
};

export const useSociete = () => useContext(SocieteContext);
