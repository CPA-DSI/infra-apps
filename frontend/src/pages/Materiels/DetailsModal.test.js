import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DetailsModal from './DetailsModal';
import { useAuth } from '../../contexts/AuthContext';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchAffectationsMateriel: vi.fn().mockResolvedValue([]),
}));

const afficher = (role, canManage) => {
  useAuth.mockReturnValue({ user: { role, id_n: 10 } });
  const data = { id_materiels: 1, id_n: 10, utilisateur: 'Alice', mdp_pc: 'x', mdp_admin: 'y' };
  render(<MemoryRouter><DetailsModal isOpen onClose={() => {}} data={data} canManage={canManage} /></MemoryRouter>);
};

describe('DetailsModal : mots de passe du PC', () => {
  test('affichés à la gestion du parc', async () => {
    afficher('IT_ADMIN', true);
    expect(await screen.findByText('Mot de passe local')).toBeInTheDocument();
    expect(screen.getByText('Mot de passe Admin')).toBeInTheDocument();
  });

  test('absents pour un USER', async () => {
    afficher('USER', false);
    expect(await screen.findByText('Code PC')).toBeInTheDocument();
    expect(screen.queryByText('Mot de passe local')).not.toBeInTheDocument();
    expect(screen.queryByText('Mot de passe Admin')).not.toBeInTheDocument();
  });
});
