import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import HistoriqueProduitModal from './HistoriqueProduitModal';
import { fetchHistoriqueProduit, fetchAnneesDisponibles } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({
  fetchHistoriqueProduit: vi.fn(),
  fetchAnneesDisponibles: vi.fn(),
}));

const ANNEE = new Date().getFullYear();
const mois = Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, entrees: 0, ajustements: 0, sorties: 0 }));
const mvt = (id, categorie, quantite, stock_apres, extra = {}) => ({
  id_mouvement: id, date_mouvement: `${ANNEE}-0${id}-15`, categorie, quantite, stock_apres,
  nom_utilisateur: null, local: 'Magasin', motif: null, nom_saisi_par: 'DSI', ...extra,
});

const afficher = () => render(
  <HistoriqueProduitModal show onClose={vi.fn()} produit={{ id_produit: 7, nom_produit: 'Souris' }} />,
);

// Texte complet d'une valeur (chiffre + unité dans un <span>), espaces insécables compris
const valeur = (selecteur, texte) => (_, el) => el.matches(selecteur) && el.textContent.replace(/\s+/g, ' ') === texte;

const lignes = () => screen.getAllByRole('row').slice(1);

beforeEach(() => {
  vi.clearAllMocks();
  fetchAnneesDisponibles.mockResolvedValue({ minYear: ANNEE - 1, maxYear: ANNEE });
  fetchHistoriqueProduit.mockResolvedValue({
    produit: { id_produit: 7, nom_produit: 'Souris', quantite_en_stock: 21 },
    annee: ANNEE,
    totaux: { entrees: 40, ajustements: 10, sorties: 29, solde: 21 },
    mois,
    mouvements: [
      mvt(3, 'sorties', 2, 21, { nom_utilisateur: 'M. Durand' }),
      mvt(2, 'ajustements', 10, 23),
      mvt(1, 'entrees', 40, 13, { motif: 'Stock initial' }),
    ],
  });
});

describe('HistoriqueProduitModal', () => {
  test('affiche les totaux, le solde, le stock et les mouvements avec le stock après chacun', async () => {
    afficher();

    expect(await screen.findByText(valeur('.hpm-kpi-valeur', '40 pièces'))).toBeTruthy();
    expect(screen.getByText(valeur('.hpm-kpi-valeur', '−29 pièces'))).toBeTruthy();
    // Solde et stock actuel : 21 pièces, sans « + »
    expect(screen.getAllByText(valeur('.hpm-kpi-valeur', '21 pièces'))).toHaveLength(2);
    expect(screen.getByRole('columnheader', { name: 'Qté (pièces)' })).toBeTruthy();
    expect(fetchHistoriqueProduit).toHaveBeenCalledWith(7, ANNEE, expect.anything());

    expect(lignes()).toHaveLength(3);
    const premiere = within(lignes()[0]);
    expect(premiere.getByText('Sortie')).toBeTruthy();
    expect(premiere.getByText('−2')).toBeTruthy();
    expect(premiere.getByText('21')).toBeTruthy();
    expect(premiere.getByText('M. Durand')).toBeTruthy();
  });

  test('les onglets filtrent la liste et affichent le nombre de mouvements', async () => {
    afficher();
    await screen.findByText(valeur('.hpm-kpi-valeur', '40 pièces'));

    expect(screen.getByRole('tab', { name: /Tous\s*3/ }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: /Entrées ajustement\s*1/ }));
    expect(lignes()).toHaveLength(1);
    expect(within(lignes()[0]).getByText('10')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /^Sorties/ }));
    expect(lignes()).toHaveLength(1);
    expect(within(lignes()[0]).getByText('M. Durand')).toBeTruthy();
  });

  test('changer d\'année recharge l\'historique', async () => {
    afficher();
    await screen.findByText(valeur('.hpm-kpi-valeur', '40 pièces'));
    await screen.findByRole('option', { name: String(ANNEE - 1) });

    fireEvent.change(screen.getByLabelText('Année'), { target: { value: String(ANNEE - 1) } });

    expect(fetchHistoriqueProduit).toHaveBeenLastCalledWith(7, ANNEE - 1, expect.anything());
  });

  test('sans mouvement sur l\'année : message, pas de tableau', async () => {
    fetchHistoriqueProduit.mockResolvedValue({
      produit: { id_produit: 7, nom_produit: 'Souris', quantite_en_stock: 0 }, annee: ANNEE,
      totaux: { entrees: 0, ajustements: 0, sorties: 0, solde: 0 }, mois, mouvements: [],
    });
    afficher();
    expect(await screen.findByText(`Aucun mouvement pour ce produit en ${ANNEE}.`)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
