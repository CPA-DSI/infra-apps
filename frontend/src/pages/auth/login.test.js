import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Login from './login';
import { AuthProvider } from '../../contexts/AuthContext';
import { SocieteProvider } from '../../contexts/SocieteContext';
import { CLE_STOCKAGE } from '../../services/societe';
import { login, getCurrentUserProfile } from '../../services/api';

vi.mock('../../services/api', () => ({
  apiClient: { post: vi.fn() },
  login: vi.fn(),
  getCurrentUserProfile: vi.fn().mockRejectedValue(new Error('no session')),
}));

vi.mock('sweetalert2', () => {
  // Classe (et non objet simple) : AuthContext.js utilise withReactContent(Swal),
  // qui fait `class extends Swal`, et a donc besoin d'un vrai constructeur ici.
  class MockSwal {
    static fire = vi.fn().mockResolvedValue({});
    static close = vi.fn();
  }
  return { default: MockSwal };
});

vi.mock('react-parallax-tilt', () => ({ default: ({ children }) => <div>{children}</div> }));

const renderLogin = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <Login />
      </AuthProvider>
    </MemoryRouter>
  );

beforeEach(() => {
  login.mockReset();
});

const emailInput = () => screen.getByLabelText('Adresse e-mail');
const passwordInput = () => screen.getByLabelText('Mot de passe');

describe('Login - validation cote client', () => {
  test('les champs ont un libelle visible', () => {
    renderLogin();

    expect(emailInput()).toHaveAttribute('type', 'email');
    expect(passwordInput()).toHaveAttribute('autocomplete', 'current-password');
  });

  test('affiche une erreur si l\'email est invalide', () => {
    renderLogin();

    fireEvent.change(emailInput(), { target: { value: 'pas-un-email' } });
    fireEvent.change(passwordInput(), { target: { value: 'motdepasse123' } });
    fireEvent.click(screen.getByRole('button', { name: /se connecter/i }));

    expect(screen.getByText(/adresse e-mail valide/i)).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });

  test('n\'impose pas de longueur minimale au mot de passe a la connexion', async () => {
    login.mockResolvedValueOnce({ user: {} });
    renderLogin();

    fireEvent.change(emailInput(), { target: { value: 'user@example.com' } });
    fireEvent.change(passwordInput(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /se connecter/i }));

    expect(screen.queryByText(/caractères/i)).not.toBeInTheDocument();
    await waitFor(() => expect(login).toHaveBeenCalledWith('user@example.com', 'abc'));
  });

  test('bascule l\'affichage du mot de passe au clic sur l\'icone oeil', () => {
    renderLogin();

    expect(passwordInput()).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: /afficher le mot de passe/i }));
    expect(passwordInput()).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: /masquer le mot de passe/i }));
    expect(passwordInput()).toHaveAttribute('type', 'password');
  });

  test('avertit quand le verrouillage majuscules est actif', () => {
    renderLogin();

    fireEvent.keyDown(passwordInput(), { key: 'A', modifierCapsLock: true });
    expect(screen.getByText(/verrouillage majuscules activé/i)).toBeInTheDocument();

    fireEvent.keyDown(passwordInput(), { key: 'a', modifierCapsLock: false });
    expect(screen.queryByText(/verrouillage majuscules activé/i)).not.toBeInTheDocument();
  });

  test('n\'affiche plus la case "Se souvenir de moi"', () => {
    renderLogin();

    expect(screen.queryByLabelText(/se souvenir de moi/i)).not.toBeInTheDocument();
  });
});

describe('Login - apres connexion', () => {
  const connecter = async (state) => {
    getCurrentUserProfile.mockResolvedValue({ id_n: 1, role: 'USER' });
    login.mockResolvedValueOnce({ user: {} });
    render(
      <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/Home" element={<p>accueil</p>} />
            <Route path="/m/:id" element={<p>fiche</p>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );
    fireEvent.change(emailInput(), { target: { value: 'user@example.com' } });
    fireEvent.change(passwordInput(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /se connecter/i }));
  };

  test('ouvre la page demandee (QR scanne)', async () => {
    await connecter({ retour: '/m/12' });
    expect(await screen.findByText('fiche')).toBeInTheDocument();
  });

  test('ouvre l\'accueil sans page demandee', async () => {
    await connecter(undefined);
    expect(await screen.findByText('accueil')).toBeInTheDocument();
  });
});

describe('Login - echec de connexion', () => {
  test('affiche l\'erreur dans la page, garde l\'email et vide le mot de passe', async () => {
    login.mockRejectedValueOnce(new Error('Identifiants invalides.'));
    renderLogin();

    fireEvent.change(emailInput(), { target: { value: 'user@example.com' } });
    fireEvent.change(passwordInput(), { target: { value: 'mauvais' } });
    fireEvent.click(screen.getByRole('button', { name: /se connecter/i }));

    expect(await screen.findByText('Identifiants invalides.')).toBeInTheDocument();
    expect(emailInput()).toHaveValue('user@example.com');
    expect(passwordInput()).toHaveValue('');
  });
});

describe('Login - choix de la societe', () => {
  afterEach(() => window.localStorage.removeItem(CLE_STOCKAGE));

  const renderAvecSociete = () =>
    render(
      <MemoryRouter>
        <AuthProvider>
          <SocieteProvider>
            <Login />
          </SocieteProvider>
        </AuthProvider>
      </MemoryRouter>
    );

  test('affiche le selecteur avant connexion, sur le dernier choix memorise', () => {
    window.localStorage.setItem(CLE_STOCKAGE, 'CPA');
    renderAvecSociete();

    const groupe = screen.getByRole('radiogroup', { name: 'Société' });
    expect(groupe).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'EXPERTS CPA' })).toHaveAttribute('aria-checked', 'true');
  });

  test('memorise le choix pour l\'appliquer apres connexion', () => {
    renderAvecSociete();
    expect(screen.getByRole('radio', { name: 'Tous' })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('radio', { name: 'RFC' }));

    expect(screen.getByRole('radio', { name: 'RFC' })).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem(CLE_STOCKAGE)).toBe('RFC');
  });
});
