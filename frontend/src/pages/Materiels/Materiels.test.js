import React from 'react';
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react';
import Materiels from './Materiels';
import { useAuth } from '../../contexts/AuthContext';
import { apiClient } from '../../services/api';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
// Toutes les fonctions du service API sont simulées (listes vides) ; seul
// apiClient.get renvoie les postes de test.
vi.mock('../../services/api', async (importOriginal) => {
  const original = await importOriginal();
  const simule = Object.fromEntries(
    Object.entries(original)
      .filter(([, valeur]) => typeof valeur === 'function')
      .map(([nom]) => [nom, vi.fn().mockResolvedValue([])]),
  );
  return { ...simule, apiClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } };
});

// Deux postes : celui de l'utilisateur connecté (matricule 10) et un autre
const POSTES = [
  { id_materiels: 1, id_n: 10, utilisateur: 'Alice', equipe: 'Compta', code_pc: 'PC-ALICE', caracteristiques: 'Config-Alice', systeme: 'Windows 10' },
  { id_materiels: 2, id_n: 20, utilisateur: 'Bob', equipe: 'RH', code_pc: 'PC-BOB', caracteristiques: 'Config-Bob', systeme: 'Windows 11' },
];

const afficherAvecLeRole = async (role) => {
  useAuth.mockReturnValue({ user: { role, id_n: 10 } });
  apiClient.get.mockResolvedValue({ data: POSTES });
  render(<Materiels />);
  await waitFor(() => expect(screen.getAllByText(/Config-Alice/).length).toBeGreaterThan(0));
};

const BOUTONS_GESTION = [/Nouveau poste/, /Marques PC/, /Écrans/, /Corbeille/];

describe('Materiels : droits de l\'interface', () => {
  afterEach(() => vi.clearAllMocks());

  test('IT_ADMIN voit tout le parc et les boutons de gestion', async () => {
    await afficherAvecLeRole('IT_ADMIN');

    expect(screen.getAllByText(/Config-Bob/).length).toBeGreaterThan(0);
    BOUTONS_GESTION.forEach((nom) => expect(screen.getByRole('button', { name: nom })).toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: 'Modifier' }).length).toBeGreaterThan(0);
  });

  test('/Materiels?importer=1 ouvre l\'import, ?etiquettes=1 les étiquettes, selon les droits', async () => {
    const ouvrir = (recherche) => window.history.replaceState(null, '', `/Materiels${recherche}`);
    try {
      ouvrir('?importer=1');
      await afficherAvecLeRole('IT_ADMIN');
      expect(screen.getByText('Importer des matériels')).toBeInTheDocument();
      cleanup();
      ouvrir('?etiquettes=1');
      await afficherAvecLeRole('IT_ADMIN');
      expect(screen.getByText('Étiquettes QR des PC')).toBeInTheDocument();
      cleanup();
      ouvrir('?importer=1&etiquettes=1');
      await afficherAvecLeRole('USER');
      expect(screen.queryByText('Importer des matériels')).not.toBeInTheDocument();
      expect(screen.queryByText('Étiquettes QR des PC')).not.toBeInTheDocument();
    } finally {
      ouvrir('');
    }
  });

  test('/Materiels?marque=HP n\'affiche que les postes de cette marque (lien du Dashboard Marques)', async () => {
    window.history.replaceState(null, '', '/Materiels?marque=HP');
    try {
      useAuth.mockReturnValue({ user: { role: 'IT_ADMIN', id_n: 10 } });
      apiClient.get.mockResolvedValue({
        data: [{ ...POSTES[0], nom_marque: 'HP' }, { ...POSTES[1], nom_marque: 'Dell' }],
      });
      render(<Materiels />);

      await waitFor(() => expect(screen.getAllByText(/Config-Alice/).length).toBeGreaterThan(0));
      expect(screen.queryByText(/Config-Bob/)).not.toBeInTheDocument();
    } finally {
      window.history.replaceState(null, '', '/Materiels');
    }
  });

  test('le tableau affiche le système avec son badge (Windows 10 signalé)', async () => {
    await afficherAvecLeRole('IT_ADMIN');

    expect(screen.getByRole('columnheader', { name: /Système/ })).toBeInTheDocument();
    const win10 = screen.getByTitle('Windows 10 : plus mis à jour depuis octobre 2025');
    expect(win10).toHaveTextContent('Windows 10');
    expect(win10.className).toContain('tone--warning');
    expect(screen.getByTitle('Windows 11').className).toContain('tone--success');
  });

  test('le stock reste en fin de tableau, quel que soit le tri', async () => {
    useAuth.mockReturnValue({ user: { role: 'IT_ADMIN', id_n: 10 } });
    apiClient.get.mockResolvedValue({
      data: [{ id_materiels: 3, id_n: null, utilisateur: 'Stock', equipe: 'Stock', caracteristiques: 'Config-Stock' }, ...POSTES],
    });
    render(<Materiels />);
    await screen.findByText('Config-Stock');
    const ordre = () => screen.getAllByText(/^Config-/).map((e) => e.textContent);

    expect(ordre()).toEqual(['Config-Alice', 'Config-Bob', 'Config-Stock']);
    const equipe = screen.getByText('Équipe');
    fireEvent.click(equipe);
    expect(ordre()).toEqual(['Config-Alice', 'Config-Bob', 'Config-Stock']);
    fireEvent.click(equipe);
    expect(ordre()).toEqual(['Config-Bob', 'Config-Alice', 'Config-Stock']);
  });

  test('USER ne voit que son poste, sans bouton de gestion', async () => {
    await afficherAvecLeRole('USER');

    expect(screen.queryByText(/Config-Bob/)).not.toBeInTheDocument();
    BOUTONS_GESTION.forEach((nom) => expect(screen.queryByRole('button', { name: nom })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
  });

  test('un rôle inconnu obtient la vue restreinte, sans bouton de gestion (liste blanche)', async () => {
    await afficherAvecLeRole('ROLE_FUTUR');

    expect(screen.queryByText(/Config-Bob/)).not.toBeInTheDocument();
    expect(screen.getByText('Mon matériel')).toBeInTheDocument();
    BOUTONS_GESTION.forEach((nom) => expect(screen.queryByRole('button', { name: nom })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
  });
});
