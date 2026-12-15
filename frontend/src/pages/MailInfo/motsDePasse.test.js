import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Swal from 'sweetalert2';
import DetailsMailModal from './DetailsMailModal';
import UserFormModal from './UserFormModal';
import JournalConsultationsModal from './JournalConsultationsModal';
import { useAuth } from '../../contexts/AuthContext';
import {
  addUser, fetchConsultationsMotsDePasse, fetchMailPassword, resetUserPassword, updateUser,
} from '../../services/api';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal()),
  addUser: vi.fn(),
  updateUser: vi.fn(),
  resetUserPassword: vi.fn(),
  fetchMailPassword: vi.fn(),
  fetchConsultationsMotsDePasse: vi.fn(),
}));

const ALICE = {
  id_user: 5, id_n: 10, role: 'USER', is_active: true,
  materiel: { utilisateur: 'Alice' },
  emails: [{ id_uEmail: 7, email: 'alice@test.local', is_primary: true, is_verified: true, a_pass_mail: true }],
};

// SweetAlert2 l'utilise à l'ouverture ; absent de jsdom
beforeAll(() => vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} })));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => useAuth.mockReturnValue({ user: { id_n: 1, role: 'IT_ADMIN' } }));
afterEach(() => {
  Swal.close();
  vi.clearAllMocks();
});

describe('Fiche utilisateur', () => {
  const afficher = () => render(<DetailsMailModal show handleClose={() => {}} mailData={ALICE} />);

  test('le mot de passe de la boîte mail est demandé au clic seulement', async () => {
    fetchMailPassword.mockResolvedValue('Secret-Mail');
    afficher();
    expect(fetchMailPassword).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Afficher : Mot de passe Principal Mail/ }));
    expect(await screen.findByText('Secret-Mail')).toBeInTheDocument();
    expect(fetchMailPassword).toHaveBeenCalledExactlyOnceWith(7);
  });

  test('réinitialiser : après confirmation, le mot de passe provisoire est affiché', async () => {
    resetUserPassword.mockResolvedValue('Provisoire12345');
    afficher();
    fireEvent.click(screen.getByRole('button', { name: /Réinitialiser le mot de passe/ }));
    const confirmer = await screen.findByRole('button', { name: 'Oui, réinitialiser' });
    expect(resetUserPassword).not.toHaveBeenCalled();
    fireEvent.click(confirmer);
    expect(await screen.findByText('Provisoire12345')).toBeInTheDocument();
    expect(resetUserPassword).toHaveBeenCalledExactlyOnceWith(5);
  });

  test('pas de réinitialisation sur son propre compte', () => {
    useAuth.mockReturnValue({ user: { id_n: 10, role: 'IT_ADMIN' } });
    afficher();
    expect(screen.queryByRole('button', { name: /Réinitialiser/ })).not.toBeInTheDocument();
  });
});

describe('Formulaire utilisateur', () => {
  const formulaire = (props) => render(
    <UserFormModal show handleClose={() => {}} availableMateriels={[{ id_n: 10, utilisateur: 'Alice' }]} {...props} />,
  );
  const enregistrer = (nom) => fireEvent.click(screen.getByRole('button', { name: nom }));

  test('modification : mot de passe laissé vide envoyé vide (inchangé), coché supprimé envoyé null', async () => {
    updateUser.mockResolvedValue({});
    const { unmount } = formulaire({ mode: 'edit', userData: ALICE });
    enregistrer(/Enregistrer/);
    await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1));
    const [, envoi] = updateUser.mock.calls[0];
    expect(envoi.emails[0]).toEqual({ id_uEmail: 7, email: 'alice@test.local', pass_mail: '', is_primary: true, is_verified: true });
    unmount();

    formulaire({ mode: 'edit', userData: ALICE });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Supprimer : Mot de passe messagerie' }));
    enregistrer(/Enregistrer/);
    await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(2));
    expect(updateUser.mock.calls[1][1].emails[0].pass_mail).toBeNull();
  });

  test('ajout : le mot de passe généré est affiché une fois', async () => {
    addUser.mockResolvedValue({ email_1: 'alice@test.local', motDePasseGenere: 'Provisoire12345' });
    formulaire({ mode: 'add' });
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: '10' } });
    fireEvent.change(screen.getByPlaceholderText("Entrez l'email principal"), { target: { value: 'alice@test.local' } });
    enregistrer(/Ajouter l'utilisateur/);
    expect(await screen.findByText('Provisoire12345')).toBeInTheDocument();
  });
});

test('Journal : qui a consulté quel mot de passe', async () => {
  fetchConsultationsMotsDePasse.mockResolvedValue([
    { id: 1, type: 'PC_ADMIN', cible: 'PC-010 - Alice', nom_auteur: '1 - DSI', date_consultation: '2026-12-15T08:00:00Z' },
  ]);
  render(<JournalConsultationsModal onClose={() => {}} />);
  expect(await screen.findByText('1 - DSI')).toBeInTheDocument();
  expect(screen.getByText('PC, administrateur')).toBeInTheDocument();
  expect(screen.getByText('PC-010 - Alice')).toBeInTheDocument();
});
