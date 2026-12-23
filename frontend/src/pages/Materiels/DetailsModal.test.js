import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DetailsModal from './DetailsModal';
import { useAuth } from '../../contexts/AuthContext';
import { attribuerCodeAuto, fetchCodePropose, fetchMaterielPassword } from '../../services/api';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchAffectationsMateriel: vi.fn().mockResolvedValue([]),
  fetchMaterielPassword: vi.fn().mockResolvedValue('Secret-PC'),
  fetchCodePropose: vi.fn().mockResolvedValue({ code_pc: 'PCP-HP-0141-CPA', raison: null }),
  attribuerCodeAuto: vi.fn().mockResolvedValue({ code_pc: 'PCP-HP-0141-CPA' }),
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

describe('DetailsModal : étiquette QR', () => {
  const ouvrir = (role, data) => {
    useAuth.mockReturnValue({ user: { role, id_n: 10 } });
    render(<MemoryRouter><DetailsModal isOpen onClose={() => {}} data={{ id_materiels: 1, utilisateur: 'Alice', ...data }} /></MemoryRouter>);
  };

  test('PC avec code : QR et impression de son étiquette', () => {
    ouvrir('USER', { code_pc: 'PCP-HP-0007-CPA' });
    expect(screen.getByRole('img', { name: /Code QR : .*\/m\/PCP-HP-0007-CPA$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Imprimer l'étiquette" })).toBeInTheDocument();
    expect(fetchCodePropose).not.toHaveBeenCalled();
  });

  test('PC sans code : le code du site est proposé puis attribué', async () => {
    ouvrir('IT_ADMIN', { code_pc: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Attribuer PCP-HP-0141-CPA' }));

    expect(attribuerCodeAuto).toHaveBeenCalledWith(1);
    expect(await screen.findByRole('img', { name: /\/m\/PCP-HP-0141-CPA$/ })).toBeInTheDocument();
    expect(screen.getAllByText('PCP-HP-0141-CPA').length).toBeGreaterThan(0);
  });

  test('PC sans code possible : la raison est affichée', async () => {
    fetchCodePropose.mockResolvedValueOnce({ code_pc: null, raison: "Le local RESERVE ET HS n'a pas de plage de codes : saisissez le code." });
    ouvrir('IT_ADMIN', { code_pc: '' });
    expect(await screen.findByText(/RESERVE ET HS n'a pas de plage/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Attribuer/ })).not.toBeInTheDocument();
  });

  test('sans droit de gestion : rien n\'est proposé', () => {
    fetchCodePropose.mockClear();
    ouvrir('USER', { code_pc: null });
    expect(screen.getByText(/Demandez à la DSI/)).toBeInTheDocument();
    expect(fetchCodePropose).not.toHaveBeenCalled();
  });

  test('fiche « Sans poste » : pas de bloc d\'étiquette', () => {
    ouvrir('IT_ADMIN', { code_pc: null, est_vide: true });
    expect(screen.queryByText(/étiquette QR/i)).not.toBeInTheDocument();
  });
});
