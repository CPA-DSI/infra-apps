import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardMouvementsProduits from './DashboardMouvementsProduits';
import { fetchStatsMouvementsProduits, fetchHistoriqueProduit, fetchAnneesDisponibles } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({
  fetchStatsMouvementsProduits: vi.fn(),
  fetchHistoriqueProduit: vi.fn(),
  fetchAnneesDisponibles: vi.fn(),
}));

const ANNEE = new Date().getFullYear();
const mois = Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, entrees: 0, ajustements: 0, sorties: 0 }));
const produit = (id, nom, totaux, stock = 5) => ({ id_produit: id, nom_produit: nom, quantite_en_stock: stock, seuil_alerte: null, totaux, mois });

const historique = (id, nom, mouvements) => ({
  produit: { id_produit: id, nom_produit: nom, quantite_en_stock: 5 }, annee: ANNEE, stock_debut: 7,
  totaux: { entrees: 0, ajustements: 0, sorties: 0, solde: 0 }, mois, mouvements,
});

const mvt = (id, categorie, quantite, extra = {}) => ({
  id_mouvement: id, date_mouvement: `${ANNEE}-03-0${id}`, categorie, quantite, stock_apres: 5, nom_utilisateur: null, local: null, motif: null, nom_saisi_par: null, ...extra,
});

// Texte complet d'une valeur (chiffre + unité dans un <span>), espaces insécables compris
const valeur = (selecteur, texte) => (_, el) => el.matches(selecteur) && el.textContent.replace(/\s+/g, ' ') === texte;

const afficher = () => render(<MemoryRouter><DashboardMouvementsProduits /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  fetchAnneesDisponibles.mockResolvedValue({ minYear: ANNEE - 1, maxYear: ANNEE });
  fetchStatsMouvementsProduits.mockResolvedValue({
    annee: ANNEE,
    produits: [
      produit(1, 'Souris', { entrees: 10, ajustements: 5, sorties: 3 }, 12),
      produit(2, 'Clavier', { entrees: 0, ajustements: 0, sorties: 6 }),
    ],
  });
  fetchHistoriqueProduit.mockImplementation(async (id) => (id === 1
    ? historique(1, 'Souris', [mvt(2, 'sorties', 3, { nom_utilisateur: 'M. Durand' }), mvt(1, 'ajustements', 5, { motif: 'Réassort' })])
    : historique(2, 'Clavier', [mvt(3, 'sorties', 6)])));
});

describe('DashboardMouvementsProduits', () => {
  test('classe les produits et détaille le plus mouvementé avec ses trois types', async () => {
    afficher();

    const detail = await screen.findByRole('region', { name: 'Détail : Souris' });
    // Valeurs exactes, sans « + », avec l'unité
    const kpi = (texte) => within(detail).getByText(valeur('.dmp-kpi-valeur', texte));
    expect(kpi('10 pièces')).toBeTruthy();
    expect(kpi('5 pièces')).toBeTruthy();
    expect(kpi('−3 pièces')).toBeTruthy();
    expect(kpi('12 pièces')).toBeTruthy();
    expect(screen.getByText(valeur('.dmp-produit-resume', '15 / −3 pièces'))).toBeTruthy();
    expect(await within(detail).findByText('M. Durand')).toBeTruthy();
    expect(within(detail).getByText('Réassort')).toBeTruthy();
    expect(fetchStatsMouvementsProduits).toHaveBeenCalledWith(ANNEE, expect.anything());
    expect(fetchHistoriqueProduit).toHaveBeenCalledWith(1, ANNEE, expect.anything());
  });

  test('un clic sur un produit affiche ses mouvements', async () => {
    afficher();
    await screen.findByRole('region', { name: 'Détail : Souris' });

    fireEvent.click(screen.getByRole('button', { name: /Clavier/ }));

    const detail = await screen.findByRole('region', { name: 'Détail : Clavier' });
    await waitFor(() => expect(fetchHistoriqueProduit).toHaveBeenCalledWith(2, ANNEE, expect.anything()));
    expect(await within(detail).findByText('−6', { selector: 'td' })).toBeTruthy();
  });

  test('masquer un type le retire de la liste et du classement, sans pouvoir tout masquer', async () => {
    afficher();
    const detail = await screen.findByRole('region', { name: 'Détail : Souris' });
    await within(detail).findByText('M. Durand');

    fireEvent.click(screen.getByRole('button', { name: 'Sortie', pressed: true }));
    expect(within(detail).queryByText('M. Durand')).toBeNull();
    expect(within(detail).getByText('Réassort')).toBeTruthy();
    // Clavier n'a que des sorties : il sort du classement
    expect(screen.queryByRole('button', { name: /Clavier/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Entrée', pressed: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Correction', pressed: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Entrée ajustement', pressed: true }));
    // Le dernier type affiché reste actif
    expect(screen.getByRole('button', { name: 'Entrée ajustement', pressed: true })).toBeTruthy();
  });

  test('corrections de stock à part, stock au 1er janvier, pas de bénéficiaire pour une entrée', async () => {
    fetchStatsMouvementsProduits.mockResolvedValue({
      annee: ANNEE,
      produits: [produit(1, 'Câble réseau', { entrees: 1200, ajustements: 0, sorties: 1200, corrections: 900 }, 0)],
    });
    fetchHistoriqueProduit.mockResolvedValue({
      ...historique(1, 'Câble réseau', [
        mvt(3, 'corrections', 900, { motif: 'Correction de stock 22/12/2026' }),
        mvt(2, 'sorties', 400, { nom_utilisateur: 'Matura' }),
        mvt(1, 'entrees', 400, { nom_utilisateur: 'Inconnu' }),
      ]),
      stock_debut: 900,
    });
    afficher();

    const detail = await screen.findByRole('region', { name: 'Détail : Câble réseau' });
    // Sorties −1 200 et Corrections −900 séparées
    // Câble réseau : en mètres
    expect(within(detail).getByText('Corrections').nextSibling.textContent).toMatch(/^−900\sm$/);
    expect(within(detail).getByText('Sorties').nextSibling.textContent).toMatch(/^−1\s?200\sm$/);
    expect(within(detail).getByText('Entrées').nextSibling.textContent).toMatch(/^1\s?200\sm$/);
    expect((await within(detail).findByText('Stock au 1er janv.')).nextSibling.textContent).toMatch(/^900\sm$/);
    expect(within(detail).getByRole('columnheader', { name: 'Qté (m)' })).toBeTruthy();
    // Résumé du classement
    expect(screen.getByText(/corr\. −900/)).toBeTruthy();
    // Tableau : badge Correction, bénéficiaire masqué pour l'entrée
    const tableau = within(detail).getByRole('table');
    expect(within(tableau).getByText('Correction')).toBeTruthy();
    expect(within(tableau).getByText('Matura')).toBeTruthy();
    expect(within(tableau).queryByText('Inconnu')).toBeNull();
  });

  test('affiche un message quand aucune donnée', async () => {
    fetchStatsMouvementsProduits.mockResolvedValue({ annee: ANNEE, produits: [] });
    afficher();
    expect(await screen.findByText(`Aucun mouvement de ces types en ${ANNEE}.`)).toBeTruthy();
  });

  test('affiche l\'erreur de chargement', async () => {
    fetchStatsMouvementsProduits.mockRejectedValue(new Error('Serveur indisponible'));
    afficher();
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Erreur : Serveur indisponible');
  });
});
