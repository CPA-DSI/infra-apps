import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DetailsModal from './DetailsModal';
import { useAuth } from '../../contexts/AuthContext';
import { fetchMaterielPassword } from '../../services/api';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchAffectationsMateriel: vi.fn().mockResolvedValue([]),
  fetchMaterielPassword: vi.fn().mockResolvedValue('Secret-PC'),
}));

const afficher = (role, canManage) => {
  useAuth.mockReturnValue({ user: { role, id_n: 10 } });
  const data = { id_materiels: 1, id_n: 10, utilisateur: 'Alice', a_mdp_pc: true, a_mdp_admin: false };
  render(<MemoryRouter><DetailsModal isOpen onClose={() => {}} data={data} canManage={canManage} /></MemoryRouter>);
};

describe('DetailsModal : mots de passe du PC', () => {
  test('demandés au serveur au clic seulement, à la gestion du parc', async () => {
    afficher('IT_ADMIN', true);
    const bouton = await screen.findByRole('button', { name: 'Afficher : Mot de passe local' });
    expect(fetchMaterielPassword).not.toHaveBeenCalled();
    // Aucun mot de passe administrateur enregistré : rien à afficher
    expect(screen.getByText('Mot de passe Admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Afficher : Mot de passe Admin' })).not.toBeInTheDocument();

    fireEvent.click(bouton);
    expect(await screen.findByText('Secret-PC')).toBeInTheDocument();
    expect(fetchMaterielPassword).toHaveBeenCalledExactlyOnceWith(1, 'mdp_pc');

    fireEvent.click(screen.getByRole('button', { name: 'Masquer : Mot de passe local' }));
    expect(screen.queryByText('Secret-PC')).not.toBeInTheDocument();
  });

  test('absents pour un USER', async () => {
    afficher('USER', false);
    expect(await screen.findByText('Code PC')).toBeInTheDocument();
    expect(screen.queryByText('Mot de passe local')).not.toBeInTheDocument();
    expect(screen.queryByText('Mot de passe Admin')).not.toBeInTheDocument();
  });
});
